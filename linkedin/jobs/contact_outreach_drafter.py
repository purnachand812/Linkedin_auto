#!/usr/bin/env python3
"""
contact_outreach_drafter.py - Automated Hiring Contact Finder & Email Outreach Drafter.

Whenever new jobs are fetched into jobs_radar.json, this module:
1. Extracts hiring managers, team leads, HR contacts, phone numbers, and emails
   directly from the job description / metadata when available.
2. Falls back to clearly labeled company recruiting email suggestions and a
   1-click LinkedIn People Search link for finding the exact team lead / HR manager.
3. Drafts a personalized outreach email containing:
   - Self-introduction & Berlin Werkstudent / internship work authorization
   - Current course (MSc Data Science at GISMA University Berlin) + B.Tech CS (AI & ML)
   - Specific job description alignment & matched tech stack
   - Projects built till now (ordered by relevance to the role)
   - Portfolio links (GitHub & LinkedIn)
   - Contact details (email, phone, Berlin location)
4. Saves all drafts strictly in DRAFT state to linkedin/jobs/email_drafts.json
   for human review. NEVER auto-sends emails.
"""

import json
import re
from datetime import datetime
from pathlib import Path
from urllib.parse import quote_plus, urlparse

BASE_DIR = Path(__file__).resolve().parent.parent.parent
JOBS_DIR = BASE_DIR / "linkedin" / "jobs"
RADAR_FILE = JOBS_DIR / "jobs_radar.json"
PROFILE_FILE = JOBS_DIR / "profile_master.json"
DRAFTS_FILE = JOBS_DIR / "email_drafts.json"

EMAIL_REGEX = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_REGEX = re.compile(r"(?:\+49|0049|0)\s*\d[\d\s\-/()]{6,18}\d")

IGNORED_EMAIL_TOKENS = (
    "noreply",
    "no-reply",
    "donotreply",
    "do-not-reply",
    "example.com",
    "sentry.io",
    "wixpress.com",
    "schema.org",
    "privacy@",
    "datenschutz@",
    "dpo@",
    "legal@",
    "impressum@",
    "press@",
    "abuse@",
)

COMPANY_SUFFIXES = (
    "gmbh", "ag", "se", "ug", "kg", "ohg", "inc", "ltd", "llc", "corp",
    "mbh", "co.", "& co", "holding", "group", "gruppe", "deutschland",
    "germany", "europe", "solutions", "technologies", "technology",
)

# Patterns for named contacts inside German and English job postings
NAMED_CONTACT_PATTERNS = [
    # e.g. "Benötigen Sie weitere Informationen zur Stelle? Juan Camilo Orozco (Fachbereich) +49 ..."
    re.compile(
        r"(?:weitere\s+informationen\s+zur\s+stelle|fragen\s+zur\s+stelle|ansprechpartner(?:in)?|"
        r"kontakt(?:person)?|your\s+contact|contact\s+person|hiring\s+manager|recruiter|"
        r"talent\s+acquisition(?:\s+partner|\s+manager|\s+lead)?|team\s+lead(?:er)?|"
        r"hr\s+manager|people\s+(?:partner|team|lead)|rückfragen\s+wendet?\s+dich\s+an|"
        r"bei\s+fragen\s+wende\s+dich\s+an|bei\s+fragen\s+steht\s+(?:dir|ihnen))"
        r"[\s:?–—-]{1,6}([A-ZÄÖÜ][a-zäöüß]+(?:\s+[A-ZÄÖÜ][a-zäöüß-]+){1,3})"
        r"(?:\s*\(([^)]{2,40})\))?",
        re.IGNORECASE,
    ),
]

NON_PERSON_FIRST_WORDS = {
    "bitte", "please", "deine", "ihre", "unsere", "das", "die", "der", "ein",
    "eine", "für", "for", "with", "mit", "the", "our", "your", "team", "hr",
    "recruiting", "talent", "career", "careers", "jobs", "bewerbung", "human",
    "people", "germany", "berlin", "munich", "email", "mail", "telefon", "phone",
    "street", "address", "additional", "information", "qualifications",
}


def load_json(path: Path, default):
    if path.exists():
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return default


def save_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)


def _guess_company_domain(company: str, job_url: str = "") -> str:
    """Best-effort domain inference for recruiting fallback emails."""
    # First check if job_url itself is on the company's own domain
    if job_url:
        try:
            host = urlparse(job_url).netloc.lower()
            host = host.replace("www.", "")
            skip_hosts = (
                "linkedin.com", "arbeitsagentur.de", "boards.greenhouse.io",
                "job-boards.greenhouse.io", "jobs.lever.co", "indeed.com",
                "glassdoor.de", "stepstone.de", "xing.com",
            )
            if host and not any(host.endswith(s) for s in skip_hosts):
                parts = host.split(".")
                if len(parts) >= 2:
                    return ".".join(parts[-2:])
        except Exception:
            pass

    if not company:
        return ""

    name = company.lower()
    # Strip parenthetical notes
    name = re.sub(r"\([^)]*\)", " ", name)
    for suf in COMPANY_SUFFIXES:
        name = re.sub(rf"\b{re.escape(suf)}\b", " ", name)
    # Handle umlauts cleanly
    trans = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})
    name = name.translate(trans)
    slug = re.sub(r"[^a-z0-9]+", "", name)
    if len(slug) < 2:
        return ""
    return f"{slug}.com"


def _is_valid_outreach_email(email: str) -> bool:
    e = email.lower().strip()
    if any(tok in e for tok in IGNORED_EMAIL_TOKENS):
        return False
    if e.endswith((".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp")):
        return False
    return True


def _clean_person_name(raw: str) -> str:
    if not raw:
        return ""
    cleaned = re.sub(r"\s+", " ", raw).strip(" .,:;-–—")
    parts = cleaned.split()
    if len(parts) < 2 or len(parts) > 4:
        return ""
    if parts[0].lower() in NON_PERSON_FIRST_WORDS:
        return ""
    # Every part should look capitalized
    if not all(p[0].isupper() for p in parts if p):
        return ""
    return cleaned


def extract_contact_info(job: dict) -> dict:
    """
    Extracts real contact info from the job payload/description where available,
    plus suggests fallback recruiting email & LinkedIn people search URL.
    """
    text = f"{job.get('full_description', '')}\n{job.get('description', '')}"
    company = (job.get("company") or "the company").strip()
    title = (job.get("title") or "").strip()
    job_url = (job.get("job_url") or job.get("url") or "").strip()

    # 1. Explicit fields if scraper provided them
    explicit_email = (job.get("contact_email") or job.get("recruiter_email") or "").strip()
    explicit_name = (job.get("contact_name") or job.get("recruiter_name") or "").strip()

    # 2. Extract emails from description
    found_emails = []
    for match in EMAIL_REGEX.findall(text):
        if _is_valid_outreach_email(match) and match.lower() not in [x.lower() for x in found_emails]:
            found_emails.append(match)
    if explicit_email and _is_valid_outreach_email(explicit_email):
        if explicit_email.lower() not in [x.lower() for x in found_emails]:
            found_emails.insert(0, explicit_email)

    # 3. Extract named contact / hiring manager / team lead
    contact_name = explicit_name
    contact_role = (job.get("contact_role") or "").strip()
    if not contact_name:
        for pat in NAMED_CONTACT_PATTERNS:
            for m in pat.finditer(text):
                candidate = _clean_person_name(m.group(1))
                if candidate:
                    contact_name = candidate
                    if m.lastindex and m.lastindex >= 2 and m.group(2):
                        contact_role = m.group(2).strip()
                    break
            if contact_name:
                break

    # 4. Extract phone number near contact or anywhere in text
    phones = []
    for pm in PHONE_REGEX.findall(text):
        norm = re.sub(r"\s+", " ", pm).strip()
        if len(re.sub(r"\D", "", norm)) >= 9 and norm not in phones:
            phones.append(norm)

    # 5. Domain inference for suggested recruiting email(s)
    domain = _guess_company_domain(company, job_url)
    suggested_emails = []
    if found_emails:
        suggested_emails = list(found_emails)
    elif domain:
        if contact_name:
            parts = contact_name.lower().split()
            trans = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})
            first = re.sub(r"[^a-z]", "", parts[0].translate(trans))
            last = re.sub(r"[^a-z]", "", parts[-1].translate(trans))
            if first and last:
                suggested_emails.append(f"{first}.{last}@{domain}")
        suggested_emails.extend([
            f"recruiting@{domain}",
            f"careers@{domain}",
            f"jobs@{domain}",
        ])

    # Determine confidence level
    if found_emails:
        confidence = "EXTRACTED_EMAIL"
        primary_email = found_emails[0]
        confidence_label = "Direct Email Extracted"
    elif contact_name:
        confidence = "NAMED_CONTACT"
        primary_email = suggested_emails[0] if suggested_emails else ""
        confidence_label = "Named Contact Found (Verify Email)"
    elif suggested_emails:
        confidence = "INFERRED_DOMAIN"
        primary_email = suggested_emails[0]
        confidence_label = "Suggested Recruiting Email (Verify)"
    else:
        confidence = "LINKEDIN_SEARCH"
        primary_email = ""
        confidence_label = "Find Contact via LinkedIn"

    # Build LinkedIn People Search URL targeting HR / Recruiting / Team Lead at company
    clean_comp = re.sub(r"\b(?:GmbH|AG|SE|UG|Inc\.?|Ltd\.?)\b", "", company, flags=re.IGNORECASE).strip()
    role_hint = "Data Science" if any(k in title.lower() for k in ("data", "ml", "ai", "ki", "analytics")) else "Engineering"
    li_query = f"{clean_comp} recruiter OR hiring manager OR {role_hint} lead"
    linkedin_search_url = f"https://www.linkedin.com/search/results/people/?keywords={quote_plus(li_query.strip())}"

    # Direct LinkedIn profile search if a specific person was named
    if contact_name:
        person_search_url = f"https://www.linkedin.com/search/results/people/?keywords={quote_plus(f'{contact_name} {clean_comp}'.strip())}"
    else:
        person_search_url = linkedin_search_url

    return {
        "to_name": contact_name or f"{company} Recruiting / Hiring Team",
        "contact_role": contact_role or "Hiring Manager / Talent Acquisition",
        "to_email": primary_email,
        "all_extracted_emails": found_emails,
        "suggested_emails": suggested_emails[:4],
        "phone": phones[0] if phones else "",
        "confidence": confidence,
        "confidence_label": confidence_label,
        "company_domain": domain,
        "linkedin_search_url": person_search_url,
    }


def _summarize_jd(job: dict, max_chars: int = 260) -> str:
    """Produces a clean 1-2 sentence summary of the job description."""
    raw = job.get("full_description") or job.get("description") or ""
    if not raw:
        return f"{job.get('title', 'the role')} position at {job.get('company', 'your team')}"
    clean = re.sub(r"\*+", "", raw)
    clean = re.sub(r"\s+", " ", clean).strip()
    # Skip boilerplate "Job Title: ... Job Description:" prefix
    clean = re.sub(r"^Job Title:.*?Job Description:\s*", "", clean, flags=re.IGNORECASE)
    if len(clean) <= max_chars:
        return clean
    cutoff = clean[:max_chars].rsplit(" ", 1)[0]
    return cutoff.rstrip(".,;:") + "..."


def _select_relevant_projects(profile: dict, job: dict, limit: int = 6) -> list:
    """Orders all verified projects by relevance to the job's tech stack and title."""
    projects = list(profile.get("verified_projects", []))
    target_text = (
        f"{job.get('title', '')} {' '.join(job.get('tech_stack', []))} "
        f"{job.get('description', '')} {job.get('full_description', '')}"
    ).lower()

    def score(proj):
        s = 0
        for tech in proj.get("technologies", []):
            if tech.lower() in target_text:
                s += 3
        for word in re.findall(r"[a-z]{3,}", proj.get("name", "").lower()):
            if word in target_text:
                s += 1
        return s

    projects.sort(key=score, reverse=True)
    return projects[:limit]


def detect_job_language(job: dict) -> str:
    """Detects whether a posting is primarily German ('de') or English ('en')."""
    text = f"{job.get('title', '')} {job.get('full_description', '')} {job.get('description', '')}".lower()
    de_hits = sum(
        1 for w in (
            "m/w/d", "w/m/div", "aufgaben", "profil", "das erwartet dich",
            "das bringst du mit", "das bieten wir", "studium", "bewerbung",
            "praktikum", "kenntnisse", "erfahrung", "und", "für", "wir suchen",
        )
        if w in text
    )
    en_hits = sum(
        1 for w in (
            "responsibilities", "requirements", "qualifications", "what you",
            "we are looking", "about the role", "your profile", "benefits",
            "experience with", "you will", "the team",
        )
        if w in text
    )
    return "de" if de_hits > en_hits else "en"


def build_email_draft(job: dict, profile: dict, contact: dict, language: str = "auto") -> dict:
    """Builds a full outreach email draft tailored to the job and grounded in profile_master.json."""
    full_name = profile.get("full_name", "Dandu Purnachandra Madhukar")
    preferred_name = profile.get("preferred_name", "Purnachandra Madhukar")
    email = profile.get("email", "purnachand0812@gmail.com")
    phone = profile.get("phone", "+49 15511064761")
    location = profile.get("location", "Berlin, Germany")
    linkedin_url = profile.get("linkedin_url", "https://linkedin.com/in/purnachanddandu")
    github_url = profile.get("github_url", "https://github.com/purnachand812")
    portfolio_url = profile.get("portfolio_url", "https://purnachanddandu.netlify.app/")

    title = (job.get("title") or "Data Science / ML Role").strip()
    company = (job.get("company") or "your company").strip()
    job_location = (job.get("location") or "Berlin, Germany").strip()
    work_type = (job.get("work_type") or "Werkstudent / Internship").strip()
    job_url = (job.get("job_url") or job.get("url") or "").strip()
    tech_stack = job.get("tech_stack") or ["Python", "SQL", "Machine Learning"]
    tech_str = ", ".join(tech_stack[:6])
    jd_summary = _summarize_jd(job)
    detected_lang = detect_job_language(job)
    use_lang = detected_lang if language == "auto" else language

    # Education / Course info
    edu_list = profile.get("education", [])
    msc = edu_list[0] if edu_list else {}
    msc_degree = msc.get("degree", "MSc Data Science")
    msc_school = msc.get("institution", "GISMA University of Applied Sciences")
    msc_loc = msc.get("location", "Berlin, Germany")
    msc_year = msc.get("year", "2025 – Present")
    ds_modules = msc.get("module_pillars", {}).get("data_science_and_ai", [])
    modules_str = ", ".join(ds_modules[:5]) if ds_modules else "AI & Machine Learning, Methods of Prediction, Big Data Analytics, Data Visualisation"

    btech_line = ""
    if len(edu_list) > 1:
        btech = edu_list[1]
        btech_line = f" (following my {btech.get('degree', 'B.Tech in Computer Science')} from {btech.get('institution', '')})"

    # Relevant projects (include all verified projects, sorted most-relevant first)
    projects = _select_relevant_projects(profile, job, limit=6)
    project_lines = []
    for p in projects:
        techs = ", ".join(p.get("technologies", []))
        project_lines.append(
            f"- {p.get('name')} ({techs}): {p.get('description')} Impact: {p.get('impact')}"
        )
    projects_block = "\n".join(project_lines)

    # Greeting
    to_name = contact.get("to_name", "")
    is_named = contact.get("confidence") in ("EXTRACTED_EMAIL", "NAMED_CONTACT") and "Recruiting" not in to_name and "Team" not in to_name

    if use_lang == "de":
        greeting = f"Sehr geehrte(r) {to_name}," if is_named else f"Sehr geehrtes {company} Recruiting-Team,"
        subject = f"Bewerbung / Anfrage: {title} | {preferred_name} ({msc_degree}, Berlin)"
        body = f"""{greeting}

mein Name ist {full_name} ({preferred_name}) und ich bin Data Science & ML Masterstudent in {location}. Mit großem Interesse habe ich Ihre Ausschreibung für die Position {title} ({work_type}) bei {company} ({job_location}) gelesen.

Studium & Arbeitserlaubnis:
Ich studiere aktuell {msc_degree} an der {msc_school}, {msc_loc} ({msc_year}){btech_line}. Zu meinen Schwerpunkten zählen {modules_str}. Ich wohne in Berlin und besitze die volle Werkstudenten-Arbeitserlaubnis (bis 20 Std./Woche im Semester, 40 Std./Woche in den Semesterferien; kein Visum-Sponsoring erforderlich). Englisch: B2, Deutsch: A2 (aktiv im Ausbau in Berlin).

Bezug zur Stellenbeschreibung:
Aus der Ausschreibung ({job_url or title}):
"{jd_summary}"
Passende Schwerpunkte: {tech_str}.
Praktische Erfahrung konnte ich als Software & Data Engineering Intern bei Crack-ED (15+ SQL-Abfragen + Redis-Caching für 60% geringere API-Latenz, Dashboards für 10.000+ Studierende) sowie als Data Science & ML Intern bei Innomatics Research Labs (NLP-Chatbot mit 87% Intent-Genauigkeit über 50.000+ Datensätze) sammeln.

Relevante Projekte:
{projects_block}

Portfolio & Links:
- Portfolio: {portfolio_url}
- GitHub: {github_url}
- LinkedIn: {linkedin_url}

Kontakt:
- Name: {full_name}
- E-Mail: {email}
- Telefon: {phone}
- Standort: {location}

Meinen aktuellen Europass-Lebenslauf und ein passendes Anschreiben sende ich Ihnen sehr gerne zu. Ich freue mich über eine kurze Rückmeldung oder ein Kennenlerngespräch.

Mit freundlichen Grüßen
{preferred_name}
{msc_degree}, {msc_school}
{phone} | {email}
{linkedin_url} | {github_url}"""
    else:
        greeting = f"Dear {to_name}," if is_named else f"Dear {company} Hiring Team,"
        subject = f"Application Inquiry: {title} | {preferred_name} ({msc_degree}, Berlin)"
        body = f"""{greeting}

My name is {full_name} ({preferred_name}), and I am a Data Science & ML engineer based in {location}. I am writing to introduce myself regarding the {title} ({work_type}) opportunity at {company} ({job_location}).

Current Course & Background:
I am currently pursuing my {msc_degree} at {msc_school}, {msc_loc} ({msc_year}){btech_line}. My core coursework includes {modules_str}. I am resident in Berlin with full Werkstudent / student work eligibility (up to 20 hrs/week during the semester, 40 hrs/week during breaks; no visa sponsorship required). English: B2 (professional working proficiency), German: A2 (actively improving in Berlin).

Role & Job Description Fit:
Based on the posting ({job_url or title}):
"{jd_summary}"
Key alignment areas: {tech_str}.
Previously, I completed internships at Crack-ED (Software & Data Engineering Intern: optimized 15+ SQL queries + Redis caching for 60% lower API latency, built dashboards for 10,000+ students) and Innomatics Research Labs (Data Science & ML Intern: NLP healthcare chatbot with 87% intent accuracy across 50,000+ records).

Projects Built So Far:
{projects_block}

Portfolio & Links:
- Portfolio: {portfolio_url}
- GitHub: {github_url}
- LinkedIn: {linkedin_url}

Contact Details:
- Name: {full_name}
- Email: {email}
- Phone: {phone}
- Location: {location}

I have prepared a tailored Europass CV and cover letter for this position and would be glad to share them or have a brief chat at your convenience.

Best regards,
{preferred_name}
{msc_degree}, {msc_school}
{phone} | {email}
{linkedin_url} | {github_url}"""

    now_iso = datetime.now().isoformat()
    job_id = str(job.get("id", f"job-{abs(hash(company + title))}"))

    return {
        "draft_id": f"draft-{job_id}",
        "job_id": job_id,
        "job_title": title,
        "company": company,
        "location": job_location,
        "work_type": work_type,
        "language": use_lang,
        "detected_language": detected_lang,
        "portal_source": job.get("portal_source", "JOB_RADAR"),
        "portal_name": job.get("portal_name", "Job Radar"),
        "match_score": job.get("match_score", 0),
        "job_url": job_url,
        "resume_url": job.get("resume_url", ""),
        "cover_letter_url": job.get("cover_letter_url", ""),
        "to_name": contact["to_name"],
        "contact_role": contact["contact_role"],
        "to_email": contact["to_email"],
        "suggested_emails": contact["suggested_emails"],
        "all_extracted_emails": contact["all_extracted_emails"],
        "contact_phone": contact["phone"],
        "confidence": contact["confidence"],
        "confidence_label": contact["confidence_label"],
        "linkedin_search_url": contact["linkedin_search_url"],
        "subject": subject,
        "body": body,
        "status": "DRAFT",
        "sent_at": "",
        "follow_up_count": 0,
        "follow_up_draft": "",
        "notes": "",
        "created_at": now_iso,
        "updated_at": now_iso,
    }


def load_drafts_store() -> dict:
    data = load_json(DRAFTS_FILE, {"updated_at": "", "drafts": []})
    if not isinstance(data, dict) or "drafts" not in data:
        return {"updated_at": "", "drafts": []}
    return data


def _compute_summary(drafts: list) -> dict:
    return {
        "total": len(drafts),
        "draft": sum(1 for d in drafts if d.get("status") == "DRAFT"),
        "reviewed": sum(1 for d in drafts if d.get("status") == "REVIEWED"),
        "sent": sum(1 for d in drafts if d.get("status") == "SENT"),
        "skipped": sum(1 for d in drafts if d.get("status") == "SKIPPED"),
        "direct_email_count": sum(1 for d in drafts if d.get("confidence") == "EXTRACTED_EMAIL"),
        "named_contact_count": sum(1 for d in drafts if d.get("confidence") == "NAMED_CONTACT"),
    }


def get_all_drafts() -> dict:
    store = load_drafts_store()
    drafts = store.get("drafts", [])
    return {
        "updated_at": store.get("updated_at", ""),
        "counts": _compute_summary(drafts),
        "drafts": drafts,
    }


def sync_drafts_for_jobs(jobs: list, force_regenerate: bool = False) -> dict:
    """
    Ensures every job in `jobs` has a corresponding outreach email draft.
    Preserves any existing drafts (unless force_regenerate=True) so user edits
    and SENT/SKIPPED statuses are never overwritten.
    """
    profile = load_json(PROFILE_FILE, {})
    store = load_drafts_store()
    existing = {str(d.get("job_id")): d for d in store.get("drafts", [])}
    created_count = 0
    updated_count = 0

    for job in jobs:
        jid = str(job.get("id", ""))
        if not jid:
            continue
        if jid in existing and not force_regenerate:
            continue
        contact = extract_contact_info(job)
        draft = build_email_draft(job, profile, contact)
        if jid in existing and force_regenerate:
            # Keep user-marked SENT/REVIEWED status if regenerating
            prev = existing[jid]
            if prev.get("status") in ("SENT", "REVIEWED"):
                draft["status"] = prev["status"]
            draft["created_at"] = prev.get("created_at", draft["created_at"])
            updated_count += 1
        else:
            created_count += 1
        existing[jid] = draft

    # Sort: extracted direct emails & named contacts first, then match_score desc
    priority = {
        "EXTRACTED_EMAIL": 3,
        "NAMED_CONTACT": 2,
        "INFERRED_DOMAIN": 1,
        "LINKEDIN_SEARCH": 0,
    }
    drafts_list = list(existing.values())
    drafts_list.sort(
        key=lambda d: (
            0 if d.get("status") == "SKIPPED" else 1,
            priority.get(d.get("confidence", ""), 0),
            d.get("match_score", 0),
        ),
        reverse=True,
    )

    store["updated_at"] = datetime.now().isoformat()
    store["drafts"] = drafts_list
    save_json(DRAFTS_FILE, store)

    print(
        f"[OUTREACH DRAFTER] Synced {len(drafts_list)} email drafts "
        f"(+{created_count} new, {updated_count} updated)."
    )
    return {
        "created": created_count,
        "updated": updated_count,
        "counts": _compute_summary(drafts_list),
        "drafts": drafts_list,
    }


def generate_draft_for_job_id(job_id: str, force_regenerate: bool = True) -> dict:
    radar = load_json(RADAR_FILE, {"jobs": []})
    for job in radar.get("jobs", []):
        if str(job.get("id")) == str(job_id):
            sync_drafts_for_jobs([job], force_regenerate=force_regenerate)
            store = load_drafts_store()
            for d in store.get("drafts", []):
                if str(d.get("job_id")) == str(job_id):
                    return d
    return {}


def update_draft(draft_id: str, updates: dict) -> dict:
    store = load_drafts_store()
    allowed = {"to_name", "to_email", "contact_role", "subject", "body", "status", "notes", "language"}
    updated = None
    for d in store.get("drafts", []):
        if d.get("draft_id") == draft_id or str(d.get("job_id")) == str(draft_id):
            prev_status = d.get("status", "")
            for k in allowed:
                if k in updates and updates[k] is not None:
                    d[k] = str(updates[k])
            if d.get("status") == "SENT" and prev_status != "SENT" and not d.get("sent_at"):
                d["sent_at"] = datetime.now().isoformat()
            d["updated_at"] = datetime.now().isoformat()
            updated = d
            break
    if updated is not None:
        store["updated_at"] = datetime.now().isoformat()
        save_json(DRAFTS_FILE, store)
    return updated


def switch_draft_language(draft_id: str, language: str) -> dict:
    """Regenerates a draft in 'de' or 'en' while preserving user contact edits and status."""
    radar = load_json(RADAR_FILE, {"jobs": []})
    profile = load_json(PROFILE_FILE, {})
    store = load_drafts_store()
    target = next(
        (d for d in store.get("drafts", []) if d.get("draft_id") == draft_id or str(d.get("job_id")) == str(draft_id)),
        None,
    )
    if not target:
        return {}
    job = next((j for j in radar.get("jobs", []) if str(j.get("id")) == str(target.get("job_id"))), None)
    if not job:
        job = {
            "id": target.get("job_id"),
            "title": target.get("job_title"),
            "company": target.get("company"),
            "location": target.get("location"),
            "work_type": target.get("work_type"),
            "job_url": target.get("job_url"),
        }
    contact = {
        "to_name": target.get("to_name", ""),
        "contact_role": target.get("contact_role", ""),
        "to_email": target.get("to_email", ""),
        "suggested_emails": target.get("suggested_emails", []),
        "all_extracted_emails": target.get("all_extracted_emails", []),
        "phone": target.get("contact_phone", ""),
        "confidence": target.get("confidence", "LINKEDIN_SEARCH"),
        "confidence_label": target.get("confidence_label", ""),
        "linkedin_search_url": target.get("linkedin_search_url", ""),
    }
    fresh = build_email_draft(job, profile, contact, language="de" if language == "de" else "en")
    target["language"] = fresh["language"]
    target["subject"] = fresh["subject"]
    target["body"] = fresh["body"]
    target["updated_at"] = datetime.now().isoformat()
    store["updated_at"] = datetime.now().isoformat()
    save_json(DRAFTS_FILE, store)
    return target


def get_follow_up_reminders() -> list:
    """Returns sent drafts eligible for a Day 5 or Day 10 polite follow-up."""
    store = load_drafts_store()
    now = datetime.now()
    reminders = []
    for d in store.get("drafts", []):
        if d.get("status") != "SENT":
            continue
        sent_raw = d.get("sent_at") or d.get("updated_at")
        if not sent_raw:
            continue
        try:
            sent_dt = datetime.fromisoformat(sent_raw.replace("Z", ""))
        except Exception:
            continue
        days_since = (now - sent_dt).days
        stage = 10 if days_since >= 10 else (5 if days_since >= 5 else 0)
        if stage:
            reminders.append({
                "draft_id": d.get("draft_id"),
                "job_title": d.get("job_title"),
                "company": d.get("company"),
                "to_email": d.get("to_email"),
                "to_name": d.get("to_name"),
                "days_since_sent": days_since,
                "stage": stage,
                "follow_up_draft": generate_follow_up_text(d, stage),
            })
    reminders.sort(key=lambda r: r["days_since_sent"], reverse=True)
    return reminders


def generate_follow_up_text(draft: dict, stage: int = 5) -> str:
    """Generates a polite, concise Day 5 or Day 10 follow-up email."""
    name = "Purnachandra Madhukar"
    company = draft.get("company", "your team")
    title = draft.get("job_title", "the role")
    to_name = draft.get("to_name", "")
    lang = draft.get("language", "en")
    is_named = draft.get("confidence") in ("EXTRACTED_EMAIL", "NAMED_CONTACT") and "Team" not in to_name

    if lang == "de":
        greet = f"Sehr geehrte(r) {to_name}," if is_named else f"Sehr geehrtes {company} Team,"
        if stage >= 10:
            return (
                f"{greet}\n\n"
                f"ich wollte mich noch einmal kurz zu meiner Anfrage bezüglich der Stelle {title} melden. "
                f"Ich verstehe, dass Sie viele Bewerbungen erhalten — mein Interesse an {company} besteht weiterhin sehr. "
                f"Falls noch Unterlagen fehlen, sende ich diese gerne umgehend zu.\n\n"
                f"Mit freundlichen Grüßen\n{name}\n+49 15511064761 | purnachand0812@gmail.com"
            )
        return (
            f"{greet}\n\n"
            f"kurzes Follow-up zu meiner Nachricht bezüglich der Position {title} bei {company}. "
            f"Ich bin als MSc Data Science Student in Berlin sofort verfügbar (Werkstudent / Praktikum) "
            f"und freue mich über eine kurze Rückmeldung.\n\n"
            f"Mit freundlichen Grüßen\n{name}\n+49 15511064761 | purnachand0812@gmail.com"
        )

    greet = f"Hi {to_name.split()[0]}," if is_named else f"Hi {company} Hiring Team,"
    if stage >= 10:
        return (
            f"{greet}\n\n"
            f"Circling back one last time regarding the {title} opening at {company}. "
            f"I know recruiting pipelines get busy, so if the role has moved forward no worries at all — "
            f"otherwise I would still be very glad to share my CV or jump on a quick 10-minute intro.\n\n"
            f"Best regards,\n{name}\n+49 15511064761 | purnachand0812@gmail.com"
        )
    return (
        f"{greet}\n\n"
        f"Following up briefly on my note about the {title} position at {company}. "
        f"I am based in Berlin (MSc Data Science, GISMA; full Werkstudent eligibility) and would be happy "
        f"to share my tailored CV or answer any questions.\n\n"
        f"Best regards,\n{name}\n+49 15511064761 | purnachand0812@gmail.com"
    )


def delete_draft(draft_id: str) -> bool:
    store = load_drafts_store()
    before = len(store.get("drafts", []))
    store["drafts"] = [
        d for d in store.get("drafts", [])
        if d.get("draft_id") != draft_id and str(d.get("job_id")) != str(draft_id)
    ]
    if len(store["drafts"]) < before:
        store["updated_at"] = datetime.now().isoformat()
        save_json(DRAFTS_FILE, store)
        return True
    return False


if __name__ == "__main__":
    radar_data = load_json(RADAR_FILE, {"jobs": []})
    result = sync_drafts_for_jobs(radar_data.get("jobs", []), force_regenerate=False)
    print(f"Summary: {result['counts']}")
