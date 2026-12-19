#!/usr/bin/env python3
"""
interview_prep.py - 1-Click Interview Prep Brief Generator.

Builds a crisp, role-specific interview cheat sheet for any job in jobs_radar.json:
- Likely technical & domain questions derived from the JD & tech stack
- Verified project talking points (STAR-ready) mapped to the role
- Key company/role notes & 3 sharp questions to ask the interviewer
Saves structured briefs to linkedin/jobs/prep/ for instant viewing in the dashboard.
"""

import json
import re
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
JOBS_DIR = BASE_DIR / "linkedin" / "jobs"
RADAR_FILE = JOBS_DIR / "jobs_radar.json"
PROFILE_FILE = JOBS_DIR / "profile_master.json"
PREP_DIR = JOBS_DIR / "prep"

QUESTION_BANK = {
    "python": [
        "How do you structure a production Python pipeline for reliability, typing, and testability?",
        "Explain how you profile and eliminate memory or CPU bottlenecks in Python data jobs.",
    ],
    "sql": [
        "Walk through a real SQL query optimization you performed — what changed in the execution plan?",
        "How do you decide between indexing, materialized views, and Redis caching for slow analytics endpoints?",
    ],
    "machine learning": [
        "How do you handle class imbalance, data leakage, and model drift in production?",
        "Why did Random Forest outperform your baseline in your student performance project?",
    ],
    "nlp": [
        "How did you evaluate intent classification accuracy and handle out-of-scope healthcare queries?",
        "What preprocessing trade-offs matter most when moving from classical NLTK pipelines to transformer embeddings?",
    ],
    "llm": [
        "How do you reduce hallucinations and enforce structured outputs when calling LLM APIs?",
        "Explain when you would choose deterministic rules over an LLM agent step.",
    ],
    "docker": [
        "How do you keep Python/ML Docker images slim, reproducible, and secure?",
    ],
    "analytics": [
        "How do you pick KPIs that actually drive action for non-technical stakeholders?",
        "Describe a dashboard you built and the concrete decision it helped someone make faster.",
    ],
    "fastapi": [
        "How do you validate request/response schemas and handle async I/O safely in FastAPI?",
    ],
    "redis": [
        "What cache invalidation strategy do you use with Redis so dashboards never show stale data?",
    ],
}


def _load_json(path: Path, default):
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return default


def generate_prep_brief(job_id: str) -> dict:
    radar = _load_json(RADAR_FILE, {"jobs": []})
    profile = _load_json(PROFILE_FILE, {})
    job = next((j for j in radar.get("jobs", []) if str(j.get("id")) == str(job_id)), None)
    if not job:
        raise ValueError(f"Job ID not found: {job_id}")

    title = job.get("title", "Role")
    company = job.get("company", "Company")
    tech_stack = job.get("tech_stack") or []
    combined = (
        f"{title} {' '.join(tech_stack)} {job.get('description', '')} {job.get('full_description', '')}"
    ).lower()

    # 1. Pick tailored technical questions
    questions = []
    for kw, qs in QUESTION_BANK.items():
        if kw in combined:
            for q in qs:
                if q not in questions:
                    questions.append(q)
    if len(questions) < 5:
        fallback = [
            f"Walk through the architecture of your most relevant project for {title}.",
            "How do you balance shipping speed with testing and data quality?",
            "Tell me about a tough bug or surprising data issue and how you diagnosed it.",
        ]
        for q in fallback:
            if q not in questions:
                questions.append(q)
    questions = questions[:7]

    # 2. Rank top 3 project talking points
    projects = list(profile.get("verified_projects", []))
    def proj_score(p):
        return sum(3 for t in p.get("technologies", []) if t.lower() in combined)
    projects.sort(key=proj_score, reverse=True)
    talking_points = [
        {
            "project": p.get("name", ""),
            "stack": ", ".join(p.get("technologies", [])),
            "pitch": p.get("description", ""),
            "metric": p.get("impact", ""),
        }
        for p in projects[:3]
    ]

    # 3. Smart questions to ask the interviewer
    ask_interviewer = [
        f"What does a successful first 90 days look like for this {title} role at {company}?",
        f"Which data or engineering bottleneck is taking up the most team time right now?",
        "How closely do students / interns collaborate with senior engineers on code reviews and production deploys?",
    ]

    # 4. 60-second self-intro script
    msc_line = "I am currently completing my MSc in Data Science at GISMA University in Berlin"
    intro = (
        f"{msc_line} (following my B.Tech in CS — AI & ML). Previously I interned at Crack-ED, "
        f"where I cut API latency by 60% via SQL tuning and Redis caching and built dashboards for 10,000+ students, "
        f"and at Innomatics Research Labs building an NLP chatbot at 87% intent accuracy. "
        f"I live in Berlin with full Werkstudent authorization (20 hrs/week semester, 40 hrs/week breaks) "
        f"and would love to bring that practical execution to {company}."
    )

    brief = {
        "job_id": str(job_id),
        "job_title": title,
        "company": company,
        "location": job.get("location", "Berlin, Germany"),
        "match_score": job.get("match_score", 0),
        "tech_stack": tech_stack,
        "generated_at": datetime.now().isoformat(),
        "self_intro_60s": intro,
        "likely_questions": questions,
        "project_talking_points": talking_points,
        "questions_to_ask": ask_interviewer,
        "german_note": "If the call starts in German, politely mention your A2 German and active improvement in Berlin while offering to switch to English for deep technical discussion.",
    }

    PREP_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r"[^a-zA-Z0-9_-]+", "_", str(job_id))
    out_file = PREP_DIR / f"prep_{safe_name}.json"
    out_file.write_text(json.dumps(brief, indent=2, ensure_ascii=False), encoding="utf-8")
    return brief


def list_prep_briefs() -> list:
    if not PREP_DIR.exists():
        return []
    items = []
    for p in sorted(PREP_DIR.glob("prep_*.json"), key=lambda x: x.stat().st_mtime, reverse=True):
        try:
            items.append(json.loads(p.read_text(encoding="utf-8")))
        except Exception:
            pass
    return items
