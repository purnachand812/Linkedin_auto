#!/usr/bin/env python3
"""
migrate_json_to_d1.py - Idempotent migration from local JSON files to Cloudflare D1.

Usage:
  1. Create a D1 database in Cloudflare Dashboard (or `npx wrangler d1 create linkedin-jobs-db`).
  2. Apply schema:
       npx wrangler d1 execute linkedin-jobs-db --remote --file=database/d1_schema.sql
  3. Set environment variables (do NOT commit them):
       $env:CLOUDFLARE_ACCOUNT_ID="<account-id>"
       $env:CLOUDFLARE_D1_DATABASE_ID="<database-uuid>"
       $env:CLOUDFLARE_API_TOKEN="<d1-edit-token>"
  4. Run:
       python database/migrate_json_to_d1.py
"""

import json
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from database import d1_client

JOBS_DIR = BASE_DIR / "linkedin" / "jobs"
RADAR_FILE = JOBS_DIR / "jobs_radar.json"
DRAFTS_FILE = JOBS_DIR / "email_drafts.json"
PREP_DIR = JOBS_DIR / "prep"


def load_json(path: Path, default):
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return default


def migrate() -> int:
    if not d1_client.is_configured():
        print("[ERROR] CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, and CLOUDFLARE_API_TOKEN are not set.")
        return 1

    # 1. Jobs
    radar = load_json(RADAR_FILE, {"jobs": []})
    jobs = radar.get("jobs", [])
    for j in jobs:
        d1_client.upsert_row("jobs", {
            "id": str(j.get("id")),
            "numeric_id": j.get("numeric_id"),
            "portal_source": j.get("portal_source"),
            "portal_name": j.get("portal_name"),
            "title": j.get("title", ""),
            "company": j.get("company", ""),
            "location": j.get("location"),
            "work_type": j.get("work_type"),
            "match_score": int(j.get("match_score") or 0),
            "salary_range": j.get("salary_range"),
            "job_url": j.get("job_url") or j.get("url"),
            "tech_stack": j.get("tech_stack") or [],
            "description": j.get("description"),
            "full_description": j.get("full_description"),
            "status": j.get("status", "OPEN"),
            "link_status": j.get("link_status", "UNVERIFIED"),
            "link_checked_at": j.get("link_checked_at"),
            "resume_url": j.get("resume_url"),
            "cover_letter_url": j.get("cover_letter_url"),
            "posted_days": int(j.get("posted_days") or 1),
        })
    print(f"[OK] Migrated {len(jobs)} jobs to Cloudflare D1.")

    # 2. Email Drafts
    drafts = load_json(DRAFTS_FILE, {"drafts": []}).get("drafts", [])
    for d in drafts:
        d1_client.upsert_row("email_drafts", {
            "draft_id": d.get("draft_id"),
            "job_id": str(d.get("job_id")),
            "job_title": d.get("job_title"),
            "company": d.get("company"),
            "location": d.get("location"),
            "work_type": d.get("work_type"),
            "language": d.get("language", "en"),
            "detected_language": d.get("detected_language", "en"),
            "portal_source": d.get("portal_source"),
            "portal_name": d.get("portal_name"),
            "match_score": int(d.get("match_score") or 0),
            "job_url": d.get("job_url"),
            "resume_url": d.get("resume_url"),
            "cover_letter_url": d.get("cover_letter_url"),
            "to_name": d.get("to_name"),
            "contact_role": d.get("contact_role"),
            "to_email": d.get("to_email"),
            "suggested_emails": d.get("suggested_emails") or [],
            "all_extracted_emails": d.get("all_extracted_emails") or [],
            "contact_phone": d.get("contact_phone"),
            "confidence": d.get("confidence"),
            "confidence_label": d.get("confidence_label"),
            "linkedin_search_url": d.get("linkedin_search_url"),
            "subject": d.get("subject"),
            "body": d.get("body"),
            "status": d.get("status", "DRAFT"),
            "sent_at": d.get("sent_at") or None,
            "follow_up_count": int(d.get("follow_up_count") or 0),
            "notes": d.get("notes", ""),
        })
    print(f"[OK] Migrated {len(drafts)} email drafts to Cloudflare D1.")

    # 3. Interview Prep Briefs
    prep_count = 0
    if PREP_DIR.exists():
        for p in PREP_DIR.glob("prep_*.json"):
            b = load_json(p, {})
            if b.get("job_id"):
                d1_client.upsert_row("interview_prep_briefs", {
                    "job_id": str(b["job_id"]),
                    "job_title": b.get("job_title"),
                    "company": b.get("company"),
                    "match_score": int(b.get("match_score") or 0),
                    "self_intro_60s": b.get("self_intro_60s"),
                    "likely_questions": b.get("likely_questions") or [],
                    "project_talking_points": b.get("project_talking_points") or [],
                    "questions_to_ask": b.get("questions_to_ask") or [],
                    "german_note": b.get("german_note"),
                })
                prep_count += 1
    print(f"[OK] Migrated {prep_count} interview prep briefs to Cloudflare D1.")

    print("[DONE] Cloudflare D1 migration complete.")
    return 0


if __name__ == "__main__":
    sys.exit(migrate())
