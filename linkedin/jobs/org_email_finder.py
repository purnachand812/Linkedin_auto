#!/usr/bin/env python3
"""
org_email_finder.py - Multi-Email Public Organization Contact Finder.

For every job organization, discovers ALL publicly published contact emails from:
1. The job posting text & official job URL itself (direct apply pages, Bundesagentur, ATS)
2. The company's official public website pages:
   /, /karriere, /careers, /jobs, /kontakt, /contact, /impressum, /team, /about
   (In Germany, §5 TMG/DDG Impressum mandates public contact emails.)
3. Filters out junk/system addresses (noreply, datenschutz, privacy, sentry, etc.)
4. Categorizes and prioritizes emails so hiring/recruiting addresses come first:
   RECRUITING -> CAREERS -> PERSONAL -> GENERAL

Zero login bypassing, zero CAPTCHA solving, zero private leak databases.
Only reads public pages with polite timeouts and deduplication.
"""

import html as html_lib
import re
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import quote_plus, unquote, urlparse

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,10}\b")
MAILTO_RE = re.compile(r"mailto:([^\"'?\s>]+)", re.IGNORECASE)

IGNORED_TOKENS = (
    "noreply", "no-reply", "donotreply", "do-not-reply", "mailer-daemon",
    "example.com", "example.org", "email.com", "mustermann@", "max.mustermann",
    "john.doe@", "jane.doe@", "name@", "test@", "demo@",
    "sentry.io", "wixpress.com", "schema.org",
    "cloudflare", "gstatic", "googleapis", "w3.org", "jsdelivr", "unpkg",
    "privacy@", "datenschutz@", "dpo@", "dsb@", "legal@", "abuse@", "impressum@",
    "security@", "webmaster@", "postmaster@", "newsletter@", "marketing@",
    "presse@", "press@", "media@", "billing@", "invoice@", "buchhaltung@",
    "rechnung@", "support@", "helpdesk@", "accessibility@", "barrierefreiheit@",
    "beschwerde@", "compliance@", "whistleblower@", "schaden@", "vertrag@",
)

BLOCKED_HOSTS = (
    "linkedin.com", "arbeitsagentur.de", "greenhouse.io", "lever.co",
    "indeed.com", "glassdoor.de", "stepstone.de", "xing.com",
    "facebook.com", "instagram.com", "twitter.com", "x.com", "youtube.com",
    "wikipedia.org", "github.com", "kununu.com", "crunchbase.com",
    "northdata.de", "northdata.com", "duckduckgo.com", "google.com",
)

COMPANY_SUFFIXES = (
    "gmbh & co. kg", "gmbh & co kg", "gmbh", "ag", "se", "ug", "kg", "ohg",
    "inc.", "inc", "ltd.", "ltd", "llc", "corp.", "corp", "mbh", "holding",
    "group", "gruppe", "deutschland", "germany", "europe", "solutions",
    "technologies", "technology", "services", "software", "digital",
    "real estate management", "management",
)

PUBLIC_PATHS = (
    "",
    "/karriere",
    "/careers",
    "/jobs",
    "/kontakt",
    "/contact",
    "/impressum",
    "/about",
    "/team",
)


def _fetch_html(url: str, timeout: int = 6) -> str:
    try:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "de,en;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status >= 400:
                return ""
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "text" not in ctype and "html" not in ctype and "json" not in ctype:
                return ""
            return resp.read(250_000).decode("utf-8", errors="ignore")
    except Exception:
        return ""


def _clean_email(raw: str) -> str:
    e = unquote(html_lib.unescape(raw or "")).strip().strip(".,;:<>\"'()[]{}")
    e = e.replace("[at]", "@").replace("(at)", "@").replace(" at ", "@")
    e = e.lower()
    if "@" not in e or "." not in e.split("@")[-1]:
        return ""
    if len(e) > 90 or len(e) < 6:
        return ""
    if any(tok in e for tok in IGNORED_TOKENS):
        return ""
    if e.endswith((".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".css", ".js", ".woff", ".woff2", ".pdf")):
        return ""
    # Reject obvious placeholder / hash emails
    local, domain = e.split("@", 1)
    if re.fullmatch(r"[0-9a-f]{16,}", local):
        return ""
    if re.search(r"\d{8,}", local):
        return ""
    return e


def extract_emails_from_html(html_text: str) -> list[str]:
    if not html_text:
        return []
    # Also decode simple obfuscations like "name [at] domain.de"
    normalized = html_lib.unescape(html_text)
    normalized = re.sub(r"\s*\[\s*at\s*\]\s*|\s*\(\s*at\s*\)\s*", "@", normalized, flags=re.IGNORECASE)
    normalized = re.sub(r"\s*\[\s*dot\s*\]\s*|\s*\(\s*dot\s*\)\s*", ".", normalized, flags=re.IGNORECASE)

    found = []
    seen = set()
    for raw in MAILTO_RE.findall(normalized) + EMAIL_RE.findall(normalized):
        clean = _clean_email(raw)
        if clean and clean not in seen:
            seen.add(clean)
            found.append(clean)
    return found


def classify_email(email: str) -> tuple[str, int]:
    """Returns (category, priority_score) — higher score = better outreach target."""
    local = email.split("@", 1)[0].lower()
    if any(k in local for k in ("recruit", "talent", "bewerb", "karriere", "career", "hiring", "hr", "people", "personal")):
        return "RECRUITING", 100
    if any(k in local for k in ("job", "jobs", "apply", "application", "team")):
        return "CAREERS", 90
    if "." in local and not any(k in local for k in ("info", "office", "contact", "kontakt", "hello", "mail", "hallo")):
        return "PERSONAL", 80
    if any(k in local for k in ("hello", "hallo", "kontakt", "contact", "info", "office", "mail", "berlin")):
        return "GENERAL", 50
    return "OTHER", 40


def _slug_candidates(company: str) -> list[str]:
    if not company:
        return []
    base = re.sub(r"\([^)]*\)", " ", company.lower())
    for suf in COMPANY_SUFFIXES:
        base = re.sub(rf"\b{re.escape(suf)}\b", " ", base)
    trans = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})
    base = base.translate(trans)
    words = [re.sub(r"[^a-z0-9]", "", w) for w in base.split()]
    words = [w for w in words if w]
    if not words:
        return []
    joined = "".join(words)
    hyphen = "-".join(words)
    first = words[0]
    cands = []
    for s in (joined, hyphen, first):
        if len(s) >= 3 and s not in cands:
            cands.append(s)
    return cands[:3]


def _host_from_url(url: str) -> str:
    if not url or not url.startswith("http"):
        return ""
    try:
        host = urlparse(url).netloc.lower().replace("www.", "")
        if not host or any(host.endswith(b) for b in BLOCKED_HOSTS):
            return ""
        return host
    except Exception:
        return ""


def _discover_official_domain(company: str, job_url: str = "") -> str:
    # 1. Job URL itself if it's on the employer's own domain
    direct = _host_from_url(job_url)
    if direct:
        return direct

    # 2. Try direct .de / .com / .io / .ai probes (fast & reliable for Berlin firms)
    for slug in _slug_candidates(company):
        for tld in (".de", ".com", ".io", ".ai"):
            domain = f"{slug}{tld}"
            html_home = _fetch_html(f"https://{domain}", timeout=4)
            if html_home and len(html_home) > 500:
                # Sanity check: first word of company appears somewhere in title/body
                first_tok = slug[:4]
                if first_tok in html_home.lower()[:20000]:
                    return domain

    # 3. Fallback: DuckDuckGo HTML search for official site
    try:
        q = quote_plus(f"{company} official site karriere impressum")
        ddg_html = _fetch_html(f"https://html.duckduckgo.com/html/?q={q}", timeout=6)
        for m in re.findall(r'uddg=([^&"]+)', ddg_html):
            target = unquote(m)
            host = _host_from_url(target)
            if host:
                return host
    except Exception:
        pass

    return ""


def discover_all_org_emails(company: str, job_url: str = "", extra_text: str = "") -> dict:
    """
    Discovers all publicly published emails for a job organization.
    Returns:
      {
        "domain": "example.de",
        "emails": [{"email": "...", "category": "RECRUITING", "source": "..."}],
        "email_list": ["recruiting@example.de", "info@example.de", ...],
        "pages_checked": [...]
      }
    """
    found: dict[str, dict] = {}
    pages_checked = []

    def _add(email: str, source: str):
        clean = _clean_email(email)
        if not clean:
            return
        cat, score = classify_email(clean)
        if clean not in found:
            found[clean] = {"email": clean, "category": cat, "priority": score, "source": source}

    # 1. From job description text already in hand
    for em in extract_emails_from_html(extra_text):
        _add(em, "job_description")

    # 2. From the job posting page itself (when public & non-login)
    if job_url and job_url.startswith("http") and "linkedin.com" not in job_url.lower():
        pages_checked.append(job_url)
        job_html = _fetch_html(job_url, timeout=6)
        for em in extract_emails_from_html(job_html):
            _add(em, "job_posting_page")

    # 3. Discover company's official domain & crawl key public pages in parallel
    domain = _discover_official_domain(company, job_url)
    if domain:
        urls = [f"https://{domain}{p}" for p in PUBLIC_PATHS]
        with ThreadPoolExecutor(max_workers=5) as pool:
            futs = {pool.submit(_fetch_html, u, 5): u for u in urls}
            for fut in as_completed(futs):
                u = futs[fut]
                pages_checked.append(u)
                try:
                    html_page = fut.result()
                    if not html_page:
                        continue
                    for em in extract_emails_from_html(html_page):
                        # Keep only company-domain emails (or explicit recruiting addresses)
                        # so third-party web agencies / placeholder domains are ignored.
                        em_dom = em.split("@", 1)[1]
                        if domain in em_dom or em_dom in domain:
                            _add(em, u)
                        elif any(k in em.split("@", 1)[0] for k in ("karriere", "career", "recruit", "jobs", "bewerb", "talent", "hiring")):
                            _add(em, u)
                except Exception:
                    pass

    ordered = sorted(found.values(), key=lambda x: (-x["priority"], x["email"]))
    return {
        "domain": domain,
        "emails": ordered,
        "email_list": [x["email"] for x in ordered],
        "pages_checked": pages_checked,
    }


if __name__ == "__main__":
    import json
    sample = discover_all_org_emails("HMS Analytical Software GmbH", "https://www.arbeitsagentur.de/jobsuche/jobdetail/12811-2383886-S")
    print(json.dumps(sample, indent=2))
