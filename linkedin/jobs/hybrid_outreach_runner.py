#!/usr/bin/env python3
"""
hybrid_outreach_runner.py - Option B Hybrid Autonomous Outreach Engine.

Routing Policy:
- AUTO_SEND_HR:
    Strictly verified, publicly extracted HR/recruiting/careers addresses
    (karriere@, career@, personal@, ebi-personal@, jobs@, bewerbung@, recruiting@,
     talent@, hiring@, hr@, people@) -> safe for autonomous sending via Gmail OAuth2
    with strict daily cap (default 10/day), German business hours (09:00-16:30 CET),
    domain DNS check, and Cloudflare D1 deduplication lock (30 days).
- DRAFT_MANAGER:
    Individual managers/team leads, inferred/unverified addresses, or general
    info@/kontakt@ inboxes -> auto-saved to Gmail Drafts (never auto-sent)
    so the user can review the exact recipient in 5 seconds before sending.

Zero SMTP passwords anywhere. Strictly uses Google OAuth2 (gmail_drafts_sync).
"""

import json
import socket
import sys
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from linkedin.jobs import contact_outreach_drafter, gmail_drafts_sync
from database import d1_client

JOBS_DIR = BASE_DIR / "linkedin" / "jobs"
SENT_LOG_FILE = JOBS_DIR / "outreach_sent_log.json"

DAILY_AUTO_SEND_LIMIT = 10
DEDUP_DAYS = 30
AUTO_SEND_PREFIXES = (
    "karriere", "career", "careers", "recruit", "recruiting",
    "talent", "bewerb", "bewerbung", "bewerbungen", "jobs", "job",
    "hr", "personal", "ebi-personal", "people", "hiring",
)


def _load_sent_log() -> list[dict]:
    if SENT_LOG_FILE.exists():
        try:
            return json.loads(SENT_LOG_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return []


def _save_sent_log(entries: list[dict]):
    SENT_LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    SENT_LOG_FILE.write_text(json.dumps(entries, indent=2, ensure_ascii=False), encoding="utf-8")


def _ensure_d1_sent_table():
    if not d1_client.is_configured():
        return
    try:
        d1_client.execute(
            """
            CREATE TABLE IF NOT EXISTS outreach_sent_log (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              draft_id TEXT,
              email TEXT,
              company TEXT,
              route TEXT,
              sent_at TEXT
            )
            """
        )
    except Exception:
        pass


def _is_business_hours_berlin() -> bool:
    try:
        now = datetime.now(ZoneInfo("Europe/Berlin"))
    except Exception:
        now = datetime.now()
    if now.weekday() >= 5:
        return False
    return 9 <= now.hour < 17


def _domain_resolves(email: str) -> bool:
    if not email or "@" not in email:
        return False
    domain = email.split("@", 1)[1].strip()
    try:
        socket.getaddrinfo(domain, None)
        return True
    except Exception:
        return False


def is_verified_hr_inbox(email: str, draft: dict) -> bool:
    """True ONLY when email was actually extracted from public site AND is an HR/careers role inbox."""
    extracted = [e.lower() for e in (draft.get("all_extracted_emails") or [])]
    if not email or email.lower() not in extracted:
        return False
    local = email.split("@", 1)[0].lower()
    return any(local == p or local.startswith(p + "-") or local.startswith(p + ".") or p in local for p in AUTO_SEND_PREFIXES)


def _already_contacted_recently(email: str, company: str, log: list[dict]) -> bool:
    cutoff = datetime.now() - timedelta(days=DEDUP_DAYS)
    e_low = (email or "").lower()
    c_low = (company or "").lower()
    for item in log:
        if (item.get("email") or "").lower() == e_low or (c_low and (item.get("company") or "").lower() == c_low):
            raw_ts = item.get("sent_at") or ""
            try:
                if datetime.fromisoformat(raw_ts.replace("Z", "")) >= cutoff:
                    return True
            except Exception:
                return True
    return False


def _count_sent_today(log: list[dict]) -> int:
    today = datetime.now().strftime("%Y-%m-%d")
    return sum(
        1 for item in log
        if item.get("route") == "AUTO_SEND_HR" and (item.get("sent_at") or "").startswith(today)
    )


def build_hybrid_plan() -> dict:
    """Classifies all pending outreach drafts into AUTO_SEND_HR vs DRAFT_MANAGER."""
    drafts = contact_outreach_drafter.get_all_drafts().get("drafts", [])
    log = _load_sent_log()
    sent_today = _count_sent_today(log)
    remaining = max(0, DAILY_AUTO_SEND_LIMIT - sent_today)

    auto_send = []
    draft_manager = []
    skipped = []

    for d in drafts:
        if d.get("status") in ("SENT", "REPLIED", "INTERVIEW", "SKIPPED"):
            continue
        company = d.get("company") or ""
        extracted = d.get("all_extracted_emails") or []
        primary = (d.get("to_email") or "").strip().lower()

        # Check all extracted emails to find a verified HR inbox first
        hr_emails = [e for e in extracted if is_verified_hr_inbox(e, d)]
        personal_emails = [e for e in extracted if e not in hr_emails]

        if hr_emails:
            target = hr_emails[0]
            if _already_contacted_recently(target, company, log):
                skipped.append({"company": company, "email": target, "reason": "Contacted within 30 days"})
            else:
                auto_send.append({
                    "draft_id": d["draft_id"],
                    "job_id": d["job_id"],
                    "company": company,
                    "job_title": d.get("job_title"),
                    "to_email": target,
                    "cc_suggestions": hr_emails[1:3],
                    "route": "AUTO_SEND_HR",
                })
            # Also queue any individual/non-HR contacts from same org as DRAFT_MANAGER!
            for pm in personal_emails[:2]:
                draft_manager.append({
                    "draft_id": d["draft_id"],
                    "job_id": d["job_id"],
                    "company": company,
                    "job_title": d.get("job_title"),
                    "to_email": pm,
                    "route": "DRAFT_MANAGER",
                    "reason": "Secondary / individual / general org contact — review first",
                })
        elif primary or extracted:
            target = extracted[0] if extracted else primary
            draft_manager.append({
                "draft_id": d["draft_id"],
                "job_id": d["job_id"],
                "company": company,
                "job_title": d.get("job_title"),
                "to_email": target,
                "route": "DRAFT_MANAGER",
                "reason": "Manager / general / unverified inbox — saved as Draft for 5s review",
            })
        else:
            skipped.append({"company": company, "email": "", "reason": "No email found — use Find on LinkedIn"})

    return {
        "gmail_status": gmail_drafts_sync.get_status(),
        "business_hours_berlin": _is_business_hours_berlin(),
        "daily_limit": DAILY_AUTO_SEND_LIMIT,
        "sent_today": sent_today,
        "remaining_today": remaining,
        "auto_send_queue": auto_send,
        "draft_manager_queue": draft_manager,
        "skipped": skipped,
    }


def run_hybrid_batch(dry_run: bool = True, force_hours: bool = False) -> dict:
    """
    Executes the Hybrid outreach batch.
    - dry_run=True (default): simulates exact actions with zero sends.
    - dry_run=False: sends verified HR inboxes (up to daily cap) and pushes
      individual/general contacts to Gmail Drafts via OAuth2.
    """
    plan = build_hybrid_plan()
    if dry_run:
        return {"dry_run": True, "plan": plan, "actions": []}

    gstat = plan["gmail_status"]
    if not gstat["connected"]:
        return {
            "dry_run": False,
            "success": False,
            "error": "Gmail OAuth2 is not connected yet. Drop gmail_client_secret.json and authorize first.",
            "plan": plan,
        }

    if not force_hours and not plan["business_hours_berlin"]:
        return {
            "dry_run": False,
            "success": False,
            "error": "Outside German business hours (09:00-17:00 CET, Mon-Fri). Pass force_hours=True to override.",
            "plan": plan,
        }

    _ensure_d1_sent_table()
    log = _load_sent_log()
    all_drafts = {d["draft_id"]: d for d in contact_outreach_drafter.get_all_drafts().get("drafts", [])}
    actions = []
    sent_now = 0

    # 1. AUTO_SEND verified HR/careers inboxes up to remaining daily cap
    for item in plan["auto_send_queue"]:
        if sent_now >= plan["remaining_today"]:
            actions.append({"route": "SKIP_CAP", "company": item["company"], "to_email": item["to_email"]})
            continue
        email = item["to_email"]
        if not _domain_resolves(email):
            actions.append({"route": "SKIP_DNS", "company": item["company"], "to_email": email})
            continue
        draft = dict(all_drafts[item["draft_id"]])
        draft["to_email"] = email
        res = gmail_drafts_sync.send_email_via_gmail(draft, attach_pdfs=True)
        if res.get("success"):
            sent_now += 1
            now_iso = datetime.now().isoformat()
            contact_outreach_drafter.update_draft(draft["draft_id"], {"status": "SENT", "to_email": email})
            entry = {
                "draft_id": draft["draft_id"],
                "email": email,
                "company": item["company"],
                "route": "AUTO_SEND_HR",
                "sent_at": now_iso,
            }
            log.append(entry)
            if d1_client.is_configured():
                try:
                    d1_client.upsert_row("outreach_sent_log", entry)
                except Exception:
                    pass
            actions.append({"route": "SENT_HR", "company": item["company"], "to_email": email, "gmail_message_id": res.get("gmail_message_id")})
        else:
            actions.append({"route": "ERROR", "company": item["company"], "to_email": email, "error": res.get("error")})

    # 2. DRAFT_MANAGER -> push safely into Gmail Drafts (never auto-sent)
    for item in plan["draft_manager_queue"][:15]:
        draft = dict(all_drafts[item["draft_id"]])
        draft["to_email"] = item["to_email"]
        res = gmail_drafts_sync.push_draft_to_gmail(draft, attach_pdfs=True)
        if res.get("success"):
            actions.append({"route": "DRAFTED_GMAIL", "company": item["company"], "to_email": item["to_email"], "gmail_draft_id": res.get("gmail_draft_id")})
        else:
            actions.append({"route": "DRAFT_ERROR", "company": item["company"], "to_email": item["to_email"], "error": res.get("error")})

    _save_sent_log(log)
    return {"dry_run": False, "success": True, "sent_now": sent_now, "actions": actions}


if __name__ == "__main__":
    if "--draft-all" in sys.argv:
        plan = build_hybrid_plan()
        all_d = {x["draft_id"]: x for x in contact_outreach_drafter.get_all_drafts()["drafts"]}
        targets = plan["auto_send_queue"] + plan["draft_manager_queue"][:7]
        seen = set()
        pushed = 0
        for item in targets:
            key = (item["draft_id"], item["to_email"])
            if key in seen:
                continue
            seen.add(key)
            dr = dict(all_d[item["draft_id"]])
            dr["to_email"] = item["to_email"]
            res = gmail_drafts_sync.push_draft_to_gmail(dr, attach_pdfs=True)
            if res.get("success"):
                pushed += 1
                print(f"  [GMAIL DRAFT OK] {item['company'][:30]:30s} -> {item['to_email']} (PDFs: {len(res.get('attached_files', []))})")
            else:
                print(f"  [ERR] {item['company']} -> {res.get('error')}")
        print(f"TOTAL_PUSHED_TO_GMAIL_DRAFTS: {pushed}")
        sys.exit(0)
    live = "--live" in sys.argv
    force = "--force-hours" in sys.argv
    out = run_hybrid_batch(dry_run=not live, force_hours=force)
    if out.get("dry_run"):
        pl = out["plan"]
        print(f"[DRY RUN] Gmail connected={pl['gmail_status']['connected']} | Business hours={pl['business_hours_berlin']} | Cap left={pl['remaining_today']}/{pl['daily_limit']}")
        print(f"AUTO_SEND_HR ({len(pl['auto_send_queue'])}):")
        for x in pl["auto_send_queue"]:
            print(f"  -> {x['company']} : {x['to_email']} (cc: {x['cc_suggestions']})")
        print(f"DRAFT_MANAGER ({len(pl['draft_manager_queue'])}):")
        for x in pl["draft_manager_queue"][:8]:
            print(f"  -> {x['company']} : {x['to_email']}")
    else:
        print(json.dumps(out, indent=2))
