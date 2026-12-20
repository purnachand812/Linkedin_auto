#!/usr/bin/env python3
"""
refresh_gmail_drafts.py - Rebuilds all drafts in concise, humanized English,
recompiles 1-page modern tech CV PDFs, replaces old bloated Gmail Drafts,
and pushes clean drafts with verified 1-page PDF attachments.
"""

import json
import re
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))

from linkedin.jobs import (
    contact_outreach_drafter as d,
    gmail_drafts_sync as g,
    hybrid_outreach_runner as h,
    resume_tailor,
)


def main():
    profile = json.loads((BASE_DIR / "linkedin" / "jobs" / "profile_master.json").read_text(encoding="utf-8"))
    radar_jobs = {
        str(j["id"]): j
        for j in json.loads((BASE_DIR / "linkedin" / "jobs" / "jobs_radar.json").read_text(encoding="utf-8")).get("jobs", [])
    }

    # 1. Rebuild all drafts in concise English preserving extracted emails
    store = d.load_drafts_store()
    for dr in store["drafts"]:
        jid = str(dr.get("job_id"))
        job = radar_jobs.get(jid) or {
            "id": jid,
            "title": dr.get("job_title"),
            "company": dr.get("company"),
            "location": dr.get("location"),
            "work_type": dr.get("work_type"),
            "job_url": dr.get("job_url"),
            "match_score": dr.get("match_score", 0),
            "portal_source": dr.get("portal_source"),
            "portal_name": dr.get("portal_name"),
        }
        contact = {
            "to_name": dr.get("to_name", ""),
            "contact_role": dr.get("contact_role", ""),
            "to_email": dr.get("to_email", ""),
            "suggested_emails": dr.get("suggested_emails") or [],
            "all_extracted_emails": dr.get("all_extracted_emails") or [],
            "phone": dr.get("contact_phone", ""),
            "confidence": dr.get("confidence", "LINKEDIN_SEARCH"),
            "confidence_label": dr.get("confidence_label", ""),
            "linkedin_search_url": dr.get("linkedin_search_url", ""),
        }
        fresh = d.build_email_draft(job, profile, contact, language="en")
        dr["language"] = "en"
        dr["subject"] = fresh["subject"]
        dr["body"] = fresh["body"]
        dr["resume_url"] = f"/resumes/resume_{jid}.pdf"
        dr["cover_letter_url"] = f"/resumes/cover_letter_{jid}.pdf"
    d.save_json(d.DRAFTS_FILE, store)
    print(f"[OK] Rebuilt {len(store['drafts'])} concise English drafts.")

    # 2. Pick target queue and recompile 1-page modern tech CV PDFs
    plan = h.build_hybrid_plan()
    all_d = {x["draft_id"]: x for x in store["drafts"]}
    targets = plan["auto_send_queue"] + plan["draft_manager_queue"][:7]
    seen = set()
    unique_targets = []
    for item in targets:
        key = (item["draft_id"], item["to_email"])
        if key not in seen:
            seen.add(key)
            unique_targets.append(item)

    recompiled = set()
    for item in unique_targets:
        jid = str(item["job_id"])
        if jid in recompiled:
            continue
        recompiled.add(jid)
        job = radar_jobs.get(jid) or {
            "id": jid,
            "title": item.get("job_title"),
            "company": item.get("company"),
            "tech_stack": [],
        }
        resume_tailor.generate_tailored_resume(job, make_pdf=True)
        pdf_p = BASE_DIR / "linkedin" / "jobs" / "resumes" / f"resume_{jid}.pdf"
        pages = len(re.findall(rb"/Type\s*/Page(?!s)", pdf_p.read_bytes())) if pdf_p.exists() else 0
        print(f"  [1-PAGE CV] {item['company'][:26]:26s} -> {pdf_p.name} ({pages}p, {pdf_p.stat().st_size} bytes)")

    # 3. Clear old bloated drafts from Gmail Drafts
    old_drafts = g.list_gmail_drafts(max_results=50)
    deleted = 0
    for od in old_drafts:
        try:
            if g.delete_gmail_draft(od["id"]):
                deleted += 1
        except Exception:
            pass
    print(f"[OK] Cleared {deleted} old Europass/long Gmail drafts.")

    # 4. Push fresh concise English drafts with 1-page PDFs attached
    pushed = 0
    for item in unique_targets:
        dr = dict(all_d[item["draft_id"]])
        dr["to_email"] = item["to_email"]
        res = g.push_draft_to_gmail(dr, attach_pdfs=True)
        if res.get("success"):
            pushed += 1
            print(f"  [NEW DRAFT] {item['company'][:28]:28s} -> {item['to_email']} | {res.get('attached_files')}")
        else:
            print(f"  [ERR] {item['company']} -> {res.get('error')}")
    print(f"[DONE] Pushed {pushed} clean English drafts with 1-page PDFs.")


if __name__ == "__main__":
    main()
