#!/usr/bin/env python3
"""
job_health_and_funnel.py - Dead-Link Checker, Deduplicator & Application Funnel Analytics.

1. Checks job URLs in jobs_radar.json to detect expired / 404 / closed postings.
2. Deduplicates jobs cleanly by normalized company + title.
3. Computes funnel & reply-rate metrics across:
   Fetched -> Drafted -> Sent -> Replied -> Interview
   grouped by portal source and role category.
"""

import json
import re
import urllib.request
import urllib.error
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
JOBS_DIR = BASE_DIR / "linkedin" / "jobs"
RADAR_FILE = JOBS_DIR / "jobs_radar.json"
DRAFTS_FILE = JOBS_DIR / "email_drafts.json"
APPLIED_FILE = JOBS_DIR / "applied_history.json"

CLOSED_PHRASES = (
    "no longer accepting applications",
    "this job is no longer available",
    "stelle nicht mehr verfügbar",
    "stellenangebot ist leider nicht mehr",
    "position has been filled",
)

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"


def _load_json(path: Path, default):
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return default


def _save_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def _classify_role(title: str) -> str:
    t = (title or "").lower()
    if any(k in t for k in ("llm", "genai", "ki", "ai", "nlp", "machine learning", "ml")):
        return "AI / ML Engineering"
    if any(k in t for k in ("data scien", "predict", "statistic")):
        return "Data Science"
    if any(k in t for k in ("analytic", "bi ", "seo", "product", "business")):
        return "Analytics / BI"
    return "Software / Data Eng"


def compute_funnel_analytics() -> dict:
    radar = _load_json(RADAR_FILE, {"jobs": []})
    drafts_store = _load_json(DRAFTS_FILE, {"drafts": []})
    applied = _load_json(APPLIED_FILE, [])

    jobs = radar.get("jobs", [])
    drafts = drafts_store.get("drafts", [])

    fetched_count = len(jobs)
    drafted_count = len(drafts)
    reviewed_count = sum(1 for d in drafts if d.get("status") in ("REVIEWED", "SENT", "REPLIED", "INTERVIEW"))
    sent_count = sum(1 for d in drafts if d.get("status") in ("SENT", "REPLIED", "INTERVIEW"))
    replied_count = sum(1 for d in drafts if d.get("status") in ("REPLIED", "INTERVIEW"))
    interview_count = sum(1 for d in drafts if d.get("status") == "INTERVIEW")
    applied_portal_count = len(applied) if isinstance(applied, list) else 0

    by_portal = {}
    for d in drafts:
        portal = d.get("portal_name") or d.get("portal_source") or "Other"
        bucket = by_portal.setdefault(portal, {"fetched": 0, "sent": 0, "replied": 0, "interviews": 0})
        bucket["fetched"] += 1
        st = d.get("status", "")
        if st in ("SENT", "REPLIED", "INTERVIEW"):
            bucket["sent"] += 1
        if st in ("REPLIED", "INTERVIEW"):
            bucket["replied"] += 1
        if st == "INTERVIEW":
            bucket["interviews"] += 1

    by_role = {}
    for d in drafts:
        cat = _classify_role(d.get("job_title", ""))
        bucket = by_role.setdefault(cat, {"total": 0, "sent": 0, "replied": 0, "interviews": 0})
        bucket["total"] += 1
        st = d.get("status", "")
        if st in ("SENT", "REPLIED", "INTERVIEW"):
            bucket["sent"] += 1
        if st in ("REPLIED", "INTERVIEW"):
            bucket["replied"] += 1
        if st == "INTERVIEW":
            bucket["interviews"] += 1

    def pct(num, den):
        return round((num / den) * 100, 1) if den else 0.0

    return {
        "updated_at": datetime.now().isoformat(),
        "stages": {
            "fetched": fetched_count,
            "drafted": drafted_count,
            "reviewed": reviewed_count,
            "sent": sent_count,
            "replied": replied_count,
            "interviews": interview_count,
            "portal_applied_total": applied_portal_count,
        },
        "rates": {
            "draft_coverage_pct": pct(drafted_count, fetched_count),
            "send_rate_pct": pct(sent_count, drafted_count),
            "reply_rate_pct": pct(replied_count, sent_count),
            "interview_rate_pct": pct(interview_count, sent_count),
        },
        "by_portal": by_portal,
        "by_role": by_role,
    }


def _check_single_url(url: str) -> str:
    if not url or not url.startswith("http"):
        return "UNVERIFIED"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT}, method="GET")
        with urllib.request.urlopen(req, timeout=8) as resp:
            if resp.status >= 400:
                return "EXPIRED"
            snippet = resp.read(20000).decode("utf-8", errors="ignore").lower()
            if any(p in snippet for p in CLOSED_PHRASES):
                return "EXPIRED"
            return "LIVE"
    except urllib.error.HTTPError as e:
        if e.code in (404, 410):
            return "EXPIRED"
        return "UNVERIFIED"
    except Exception:
        return "UNVERIFIED"


def run_dedup_and_link_check(check_network: bool = True, max_checks: int = 16) -> dict:
    radar = _load_json(RADAR_FILE, {"jobs": []})
    jobs = radar.get("jobs", [])

    seen = set()
    unique = []
    removed_dupes = 0
    for j in jobs:
        comp = re.sub(r"[^a-z0-9]", "", (j.get("company") or "").lower())
        title = re.sub(r"[^a-z0-9]", "", (j.get("title") or "").lower()[:28])
        key = f"{comp}:{title}"
        if key in seen:
            removed_dupes += 1
            continue
        seen.add(key)
        unique.append(j)

    live_count = 0
    expired_count = 0
    unverified_count = 0
    now_iso = datetime.now().isoformat()

    for idx, j in enumerate(unique):
        if check_network and idx < max_checks:
            status = _check_single_url(j.get("job_url") or j.get("url") or "")
        else:
            status = j.get("link_status", "UNVERIFIED")
        j["link_status"] = status
        j["link_checked_at"] = now_iso
        if status == "LIVE":
            live_count += 1
        elif status == "EXPIRED":
            expired_count += 1
            if j.get("status") == "OPEN":
                j["status"] = "EXPIRED"
        else:
            unverified_count += 1

    radar["jobs"] = unique
    radar["last_health_check"] = now_iso
    _save_json(RADAR_FILE, radar)

    return {
        "checked_at": now_iso,
        "total_remaining": len(unique),
        "duplicates_removed": removed_dupes,
        "live": live_count,
        "expired": expired_count,
        "unverified": unverified_count,
    }
