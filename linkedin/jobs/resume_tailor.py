#!/usr/bin/env python3
"""
resume_tailor.py - Clean 1-Page Modern Single-Column ATS Tech CV Generator.
Built for Berlin tech startups, AI teams, and data roles (replaces the old 2-page Europass format).

Key principles:
- Strictly 1 A4 page, single-column, ATS-parseable HTML & vector PDF
- Concise work authorization line once in the header
- No Europass chrome, no Digital Competence grid, no "Mother tongue",
  no "living in Berlin since several months", no "References", no "ANNEXES"
- Full aligned tech stack matching every bullet & project (FastAPI, Pydantic,
  React, React Native, Supabase, LLM APIs, Django, Redis, PostgreSQL, AWS, Docker, etc.)
"""

import sys
import json
from html import escape
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

JOBS_DIR = BASE_DIR / "linkedin" / "jobs"
RESUMES_DIR = JOBS_DIR / "resumes"
PROFILE_FILE = JOBS_DIR / "profile_master.json"


def load_profile() -> dict:
    if PROFILE_FILE.exists():
        with open(PROFILE_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def _build_skills_rows(profile: dict) -> str:
    skills = profile.get("technical_skills", {})
    rows = [
        ("Languages", skills.get("languages", ["Python", "SQL", "JavaScript", "TypeScript"])),
        ("AI / ML & Data", skills.get("ml_ai", [])),
        ("Backend & Frontend", skills.get("backend_frontend", [])),
        ("Data, Cloud & Tools", skills.get("data_cloud_tools", [])),
    ]
    out = []
    for label, items in rows:
        if not items:
            continue
        out.append(
            f'<div class="skill-row"><span class="skill-label">{escape(label)}:</span> '
            f'<span class="skill-items">{escape(", ".join(items))}</span></div>'
        )
    return "\n      ".join(out)


def _rank_projects(profile: dict, tech_stack: list, max_projects: int = 4) -> list:
    projects = list(profile.get("verified_projects", []))
    target = [t.lower() for t in tech_stack]

    def score(p):
        p_tech = [t.lower() for t in p.get("technologies", [])]
        s = sum(2 for t in target if any(t in pt or pt in t for pt in p_tech))
        return s

    projects.sort(key=score, reverse=True)
    return projects[:max_projects]


def render_modern_cv_html(
    profile: dict,
    summary_text: str,
    target_subtitle: str,
    tech_stack: list,
    page_title: str,
    max_projects: int = 4,
) -> str:
    full_name = profile.get("full_name", "Dandu Purnachandra Madhukar")
    email = profile.get("email", "purnachand0812@gmail.com")
    phone = profile.get("phone", "+49 15511064761")
    location = profile.get("location", "Berlin, Germany")
    linkedin_url = profile.get("linkedin_url", "https://linkedin.com/in/purnachanddandu")
    github_url = profile.get("github_url", "https://github.com/purnachand812")
    portfolio_url = profile.get("portfolio_url", "https://purnachanddandu.netlify.app/")
    linkedin_disp = linkedin_url.replace("https://", "").replace("http://", "")
    github_disp = github_url.replace("https://", "").replace("http://", "")
    portfolio_disp = portfolio_url.replace("https://", "").replace("http://", "").rstrip("/")

    auth_line = f"{location} &bull; Student Visa (Werkstudent &amp; Internship eligible, no sponsorship needed)"

    # Skills
    skills_html = _build_skills_rows(profile)

    # Experience (real paid/official employment & internships only)
    exp_blocks = []
    for idx, exp in enumerate(profile.get("work_experience", [])):
        limit = 3
        bullets = exp.get("responsibilities", [])[:limit]
        b_html = "\n          ".join(f"<li>{escape(b)}</li>" for b in bullets)
        exp_blocks.append(
            f"""<div class="entry">
        <div class="entry-head">
          <div><strong>{escape(exp.get('position', ''))}</strong> &middot; <span class="company">{escape(exp.get('company', ''))}</span> <span class="loc">({escape(exp.get('locality', ''))})</span></div>
          <div class="date">{escape(exp.get('period', ''))}</div>
        </div>
        <ul>
          {b_html}
        </ul>
      </div>"""
        )
    exp_html = "\n      ".join(exp_blocks)

    # Projects ranked by job relevance
    projects = _rank_projects(profile, tech_stack, max_projects=max_projects)
    proj_blocks = []
    for p in projects:
        techs = ", ".join(p.get("technologies", []))
        proj_blocks.append(
            f"""<div class="proj-item">
        <div class="proj-head"><strong>{escape(p.get('name', ''))}</strong> <span class="tech-tag">{escape(techs)}</span></div>
        <p>{escape(p.get('description', ''))} {escape(p.get('impact', ''))}</p>
      </div>"""
        )
    proj_html = "\n      ".join(proj_blocks)

    # Education (concise, no module wall)
    edu_blocks = []
    for edu in profile.get("education", []):
        deg = escape(edu.get("degree", ""))
        inst = escape(edu.get("institution", ""))
        loc = escape(edu.get("location", ""))
        yr = escape(edu.get("year", ""))
        extra = ""
        if edu.get("module_pillars"):
            ds_mods = edu["module_pillars"].get("data_science_and_ai", [])[:4]
            if ds_mods:
                extra = f'<div class="edu-sub">Focus: {escape(", ".join(ds_mods))}</div>'
        elif edu.get("coursework"):
            extra = f'<div class="edu-sub">Coursework: {escape(edu["coursework"])}</div>'
        edu_blocks.append(
            f"""<div class="entry">
        <div class="entry-head">
          <div><strong>{deg}</strong> &middot; <span class="company">{inst}</span> <span class="loc">({loc})</span></div>
          <div class="date">{yr}</div>
        </div>
        {extra}
      </div>"""
        )
    edu_html = "\n      ".join(edu_blocks)

    # Concise Languages (no CEFR grid, no "Mother tongue") + Certifications on one bottom line
    other_langs = profile.get("languages", {}).get("other_languages", [])
    lang_parts = [f"{escape(l['language'])} ({escape(l['level'])})" for l in other_langs if l.get("language") in ("English", "German", "Hindi")]
    langs_str = ", ".join(lang_parts) if lang_parts else "English (B2), German (A2)"

    certs = [escape(c.get("name", "")) for c in profile.get("certifications", []) if c.get("name")]
    certs_str = ", ".join(certs)

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>{escape(page_title)}</title>
  <style>
    @page {{
      size: A4 portrait;
      margin: 10mm 12mm 9mm 12mm;
    }}
    * {{
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif;
      color: #111827;
      background: #f3f4f6;
      line-height: 1.34;
      font-size: 8.6pt;
      -webkit-font-smoothing: antialiased;
    }}
    .page {{
      width: 210mm;
      min-height: 297mm;
      max-height: 297mm;
      margin: 12px auto;
      padding: 10mm 12mm 9mm 12mm;
      background: #ffffff;
      box-shadow: 0 2px 14px rgba(0, 0, 0, 0.08);
      overflow: hidden;
    }}
    header {{
      border-bottom: 1.5px solid #111827;
      padding-bottom: 6px;
      margin-bottom: 8px;
    }}
    h1 {{
      font-size: 16.5pt;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #09090b;
      line-height: 1.15;
    }}
    .subtitle {{
      font-size: 9pt;
      font-weight: 600;
      color: #374151;
      margin-top: 2px;
    }}
    .auth-line {{
      font-size: 8.1pt;
      color: #1f2937;
      margin-top: 3px;
      font-weight: 500;
    }}
    .contact-row {{
      font-size: 7.9pt;
      color: #4b5563;
      margin-top: 2px;
    }}
    .contact-row a {{
      color: #111827;
      text-decoration: none;
      border-bottom: 1px solid #d1d5db;
    }}
    .summary {{
      font-size: 8.2pt;
      color: #374151;
      margin-bottom: 8px;
      line-height: 1.36;
    }}
    section {{
      margin-bottom: 7.5px;
    }}
    h2 {{
      font-size: 8.1pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: #111827;
      border-bottom: 1px solid #d1d5db;
      padding-bottom: 2px;
      margin-bottom: 5px;
    }}
    .skill-row {{
      font-size: 8pt;
      margin-bottom: 2.2px;
      color: #374151;
    }}
    .skill-label {{
      font-weight: 700;
      color: #111827;
      display: inline-block;
      min-width: 112px;
    }}
    .entry {{
      margin-bottom: 5.5px;
    }}
    .entry-head {{
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      font-size: 8.3pt;
    }}
    .company {{
      font-weight: 600;
      color: #1f2937;
    }}
    .loc {{
      color: #6b7280;
      font-size: 7.8pt;
    }}
    .date {{
      font-size: 7.7pt;
      color: #4b5563;
      font-weight: 600;
      white-space: nowrap;
    }}
    ul {{
      margin: 2px 0 0 14px;
      padding: 0;
    }}
    li {{
      font-size: 7.9pt;
      color: #374151;
      margin-bottom: 1.8px;
      line-height: 1.32;
    }}
    .proj-item {{
      margin-bottom: 4.5px;
    }}
    .proj-head {{
      font-size: 8.1pt;
      color: #111827;
      display: flex;
      justify-content: space-between;
      gap: 8px;
      align-items: baseline;
    }}
    .tech-tag {{
      font-size: 7.3pt;
      color: #4b5563;
      font-style: italic;
      text-align: right;
    }}
    .proj-item p {{
      font-size: 7.8pt;
      color: #374151;
      line-height: 1.3;
      margin-top: 1px;
    }}
    .edu-sub {{
      font-size: 7.7pt;
      color: #4b5563;
      margin-top: 1px;
    }}
    .meta-footer {{
      display: flex;
      justify-content: space-between;
      gap: 16px;
      font-size: 7.9pt;
      color: #374151;
      padding-top: 2px;
    }}
    @media print {{
      body {{
        background: #ffffff;
      }}
      .page {{
        width: auto;
        min-height: auto;
        max-height: none;
        margin: 0;
        padding: 0;
        box-shadow: none;
      }}
    }}
  </style>
</head>
<body>
  <div class="page">
    <header>
      <h1>{escape(full_name)}</h1>
      <div class="subtitle">{escape(target_subtitle)}</div>
      <div class="auth-line">{auth_line}</div>
      <div class="contact-row">
        <a href="mailto:{escape(email)}">{escape(email)}</a> &bull;
        {escape(phone)} &bull;
        <a href="{escape(portfolio_url)}" target="_blank">{escape(portfolio_disp)}</a> &bull;
        <a href="{escape(linkedin_url)}" target="_blank">{escape(linkedin_disp)}</a> &bull;
        <a href="{escape(github_url)}" target="_blank">{escape(github_disp)}</a>
      </div>
    </header>

    <p class="summary">{escape(summary_text)}</p>

    <section>
      <h2>Technical Skills</h2>
      {skills_html}
    </section>

    <section>
      <h2>Experience</h2>
      {exp_html}
    </section>

    <section>
      <h2>Selected Projects</h2>
      {proj_html}
    </section>

    <section>
      <h2>Education</h2>
      {edu_html}
    </section>

    <section style="margin-bottom: 0;">
      <h2>Languages &amp; Certifications</h2>
      <div class="meta-footer">
        <div><strong>Languages:</strong> {langs_str}</div>
        <div><strong>Certs:</strong> {certs_str}</div>
      </div>
    </section>
  </div>
</body>
</html>
"""


def generate_tailored_resume(job_info: dict, make_pdf: bool = False) -> Path:
    """Generates a tailored 1-page modern ATS tech CV HTML (and optional PDF) for a specific job."""
    RESUMES_DIR.mkdir(parents=True, exist_ok=True)
    profile = load_profile()

    job_id = job_info.get("id") or job_info.get("job_id", "job-generic")
    title = job_info.get("title", "Data Science & ML Engineer")
    company = job_info.get("company", "Tech Team")
    tech_stack = job_info.get("tech_stack", [])

    full_name = profile.get("full_name", "Dandu Purnachandra Madhukar")
    base_summary = profile.get("profile_summary", "")
    focus = f" Tailored for {title} at {company}." if company and title else ""
    html = render_modern_cv_html(
        profile=profile,
        summary_text=base_summary + focus,
        target_subtitle=f"{profile.get('title', 'Data Scientist & ML Engineer')} | Target: {title}",
        tech_stack=tech_stack,
        page_title=f"{full_name} - CV ({company})",
        max_projects=4,
    )

    file_path = RESUMES_DIR / f"resume_{job_id}.html"
    file_path.write_text(html, encoding="utf-8")

    if make_pdf:
        pdf_path = RESUMES_DIR / f"resume_{job_id}.pdf"
        try:
            from linkedin.jobs import pdf_converter
            pdf_converter.convert_html_to_pdf(file_path, pdf_path)
        except Exception as e:
            print(f"[Warning] Could not generate PDF: {e}")

    return file_path


def generate_master_and_track_cvs(make_pdf: bool = True):
    """Regenerates the master CV and 3 specialized tracks as clean 1-page modern tech CVs."""
    RESUMES_DIR.mkdir(parents=True, exist_ok=True)
    profile = load_profile()
    full_name = profile.get("full_name", "Dandu Purnachandra Madhukar")
    from linkedin.jobs import pdf_converter

    tracks = [
        (
            "europass_cv_purna",
            "Data Scientist & ML Engineer (Werkstudent / Intern)",
            profile.get("profile_summary", ""),
            ["Python", "FastAPI", "LLM APIs", "SQL", "Redis", "Scikit-learn"],
            True,
        ),
        (
            "europass_cv_datascience",
            "Data Science & Predictive Analytics (Werkstudent / Intern)",
            "MSc Data Science student at GISMA University Berlin specializing in predictive modeling, statistical inference, and SQL/Redis backend optimization (60% lower latency at Crack-ED; 82% ML classification accuracy).",
            ["Python", "Scikit-learn", "Pandas", "SQL", "Redis", "PostgreSQL"],
            False,
        ),
        (
            "europass_cv_ml_ai",
            "Machine Learning & Generative AI Engineering (Werkstudent / Intern)",
            "MSc Data Science student at GISMA University Berlin building applied ML, NLP, and LLM products (87% intent accuracy chatbot at Innomatics; React Native AI navigation assistant; autonomous Python API agents).",
            ["Python", "LLM APIs", "NLP", "NLTK", "FastAPI", "React Native"],
            False,
        ),
        (
            "europass_cv_bi_product",
            "Product Analytics, BI & Full-Stack Data (Werkstudent / Part-Time)",
            "MSc Data Science student at GISMA University Berlin combining analytics dashboards (10,000+ learners at Crack-ED) with full-stack delivery (React, Supabase, PostgreSQL, Django, CI/CD via GitHub Actions).",
            ["React", "Supabase", "PostgreSQL", "SQL", "Django", "Redis"],
            False,
        ),
    ]

    for stem, subtitle, summary, stack, also_root in tracks:
        html = render_modern_cv_html(
            profile=profile,
            summary_text=summary,
            target_subtitle=subtitle,
            tech_stack=stack,
            page_title=f"{full_name} - {subtitle}",
            max_projects=4,
        )
        out_html = RESUMES_DIR / f"{stem}.html"
        out_html.write_text(html, encoding="utf-8")
        if also_root:
            (JOBS_DIR / f"{stem}.html").write_text(html, encoding="utf-8")
        if make_pdf:
            out_pdf = RESUMES_DIR / f"{stem}.pdf"
            pdf_converter.convert_html_to_pdf(out_html, out_pdf)
            if also_root:
                import shutil
                shutil.copy(out_pdf, JOBS_DIR / f"{stem}.pdf")


if __name__ == "__main__":
    generate_master_and_track_cvs(make_pdf=True)
    print("[OK] Regenerated clean 1-page modern tech CVs (master + 3 tracks).")
