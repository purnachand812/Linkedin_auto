#!/usr/bin/env python3
"""
morning_gmail_drafter.py - Automated Daily Morning Gmail Draft Builder.

Runs every morning (locally or via GitHub Actions at 08:00 CET):
1. Restores Gmail OAuth files from env vars if running in CI (never committed to Git).
2. Crawls public company sites for any new jobs missing verified org emails.
3. Builds concise, humanized English email drafts (with Linkedin_auto mention).
4. Recompiles fresh 1-page modern tech CV PDFs for any new jobs.
5. Pushes ONLY new (not-yet-drafted) emails straight into Gmail Drafts (with 1-page PDF attached).
6. Logs every pushed (job_id, email) in linkedin/jobs/gmail_draft_log.json (and D1 if configured)
   so it NEVER creates duplicate Gmail drafts.
"""

import json
import os
import sys
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))

from linkedin.jobs import (
    contact_outreach_drafter as drafter,
    gmail_drafts_sync as gmail,
    hybrid_outreach_runner as hybrid,
    resume_tailor,
)

JOBS_DIR = BASE_DIR / "linkedin" / "jobs"
RADAR_FILE = JOBS_DIR / "jobs_radar.json"
DRAFT_LOG_FILE = JOBS_DIR / "gmail_draft_log.json"
MAX_NEW_DRAFTS_PER_MORNING = int(os.environ.get("MAX_MORNING_DRAFTS", "8"))


def _restore_oauth_from_env():
    """Restores gitignored OAuth JSON files from GitHub Secrets when running in Actions."""
    cs_env = os.environ.get("GMAIL_CLIENT_SECRET_JSON", "").strip()
    tk_env = os.environ.get("GMAIL_TOKEN_JSON", "").strip()
    if cs_env and not gmail.CLIENT_SECRET_FILE.exists():
        gmail.CLIENT_SECRET_FILE.write_text(cs_env, encoding="utf-8")
        try:
            os.chmod(gmail.CLIENT_SECRET_FILE, 0o600)
        except Exception:
            pass
    if tk_env and not gmail.TOKEN_FILE.exists():
        gmail.TOKEN_FILE.write_text(tk_env, encoding="utf-8")
        try:
            os.chmod(gmail.TOKEN_FILE, 0o600)
        except Exception:
            pass


def _load_draft_log() -> dict:
    if DRAFT_LOG_FILE.exists():
        try:
            return json.loads(DRAFT_LOG_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"pushed_keys": [], "history": []}


def _save_draft_log(data: dict):
    DRAFT_LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    DRAFT_LOG_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def main() -> int:
    _restore_oauth_from_env()
    dry_run = "--dry-run" in sys.argv

    # 1. Load latest radar jobs and sync any new drafts (crawls org emails for NEW jobs only)
    radar_jobs = []
    if RADAR_FILE.exists():
        radar_jobs = json.loads(RADAR_FILE.read_text(encoding="utf-8")).get("jobs", [])
    if radar_jobs:
        drafter.sync_drafts_for_jobs(radar_jobs, force_regenerate=False)

    # 2. Pick top verified / named targets not already pushed to Gmail Drafts
    plan = hybrid.build_hybrid_plan()
    all_drafts = {d["draft_id"]: d for d in drafter.get_all_drafts()["drafts"]}
    log = _load_draft_log()
    pushed_set = set(log.get("pushed_keys", []))

    candidates = plan["auto_send_queue"] + plan["draft_manager_queue"]
    queue = []
    seen = set()
    for item in candidates:
        key = f"{item['job_id']}::{item['to_email'].lower()}"
        if key in pushed_set or key in seen:
            continue
        seen.add(key)
        queue.append((key, item))
        if len(queue) >= MAX_NEW_DRAFTS_PER_MORNING:
            break

    print(f"[MORNING DRAFTER] {len(queue)} new draft(s) queued (cap={MAX_NEW_DRAFTS_PER_MORNING}, dry_run={dry_run}).")
    if dry_run:
        for _, item in queue:
            print(f"  [WOULD DRAFT] {item['company'][:30]:30s} -> {item['to_email']} ({item['route']})")
        return 0

    gstat = gmail.get_status()
    if not gstat["connected"]:
        print("[MORNING DRAFTER] Gmail OAuth2 not connected. Set GMAIL_CLIENT_SECRET_JSON and GMAIL_TOKEN_JSON secrets.")
        return 1

    radar_by_id = {str(j["id"]): j for j in radar_jobs}
    created = 0
    for key, item in queue:
        jid = str(item["job_id"])
        job = radar_by_id.get(jid) or {
            "id": jid,
            "title": item.get("job_title"),
            "company": item.get("company"),
            "tech_stack": [],
        }
        # Ensure fresh 1-page modern tech CV PDF exists
        try:
            resume_tailor.generate_tailored_resume(job, make_pdf=True)
        except Exception as exc:
            print(f"  [CV WARN] {jid}: {exc}")

        dr = dict(all_drafts[item["draft_id"]])
        dr["to_email"] = item["to_email"]
        dr["resume_url"] = f"/resumes/resume_{jid}.pdf"
        dr["cover_letter_url"] = f"/resumes/cover_letter_{jid}.pdf"

        res = gmail.push_draft_to_gmail(dr, attach_pdfs=True)
        if res.get("success"):
            created += 1
            pushed_set.add(key)
            log.setdefault("history", []).append({
                "key": key,
                "company": item["company"],
                "to_email": item["to_email"],
                "gmail_draft_id": res.get("gmail_draft_id"),
                "created_at": datetime.now().isoformat(),
            })
            print(f"  [DRAFT OK] {item['company'][:30]:30s} -> {item['to_email']}")
        else:
            print(f"  [DRAFT ERR] {item['company']} -> {res.get('error')}")

    log["pushed_keys"] = sorted(pushed_set)
    _save_draft_log(log)
    print(f"[DONE] Created {created} new Gmail draft(s) this morning.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
