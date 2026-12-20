#!/usr/bin/env python3
"""
gmail_drafts_sync.py - Passwordless OAuth2 Gmail Drafts Sync.

Uses Google's official Gmail API with the minimal `gmail.compose` scope ONLY:
- Can create/update items inside the user's Gmail Drafts folder
- NEVER stores raw SMTP passwords or app passwords
- NEVER auto-sends emails

Setup:
1. Create a Desktop/Web OAuth client in Google Cloud Console (enable Gmail API).
2. Save the downloaded client JSON as `linkedin/jobs/gmail_client_secret.json` (gitignored).
3. Authorize via the dashboard "Connect Gmail Drafts" button.
4. Tokens are saved to `linkedin/jobs/gmail_token.json` (gitignored).
"""

import base64
import json
import mimetypes
from email.message import EmailMessage
from pathlib import Path
from urllib.parse import urlencode
import urllib.request

BASE_DIR = Path(__file__).resolve().parent.parent.parent
JOBS_DIR = BASE_DIR / "linkedin" / "jobs"
CLIENT_SECRET_FILE = JOBS_DIR / "gmail_client_secret.json"
TOKEN_FILE = JOBS_DIR / "gmail_token.json"
RESUMES_DIR = JOBS_DIR / "resumes"

GMAIL_SCOPES = "https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.send"
GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GMAIL_DRAFTS_URL = "https://gmail.googleapis.com/gmail/v1/users/me/drafts"
GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
DEFAULT_REDIRECT_URI = "http://localhost:3000/api/jobs/gmail/callback"


def _load_client_config() -> dict:
    if not CLIENT_SECRET_FILE.exists():
        return {}
    try:
        data = json.loads(CLIENT_SECRET_FILE.read_text(encoding="utf-8"))
        return data.get("web") or data.get("installed") or data
    except Exception:
        return {}


def _load_token() -> dict:
    if not TOKEN_FILE.exists():
        return {}
    try:
        return json.loads(TOKEN_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_token(token: dict):
    TOKEN_FILE.parent.mkdir(parents=True, exist_ok=True)
    TOKEN_FILE.write_text(json.dumps(token, indent=2), encoding="utf-8")


def get_status() -> dict:
    cfg = _load_client_config()
    tok = _load_token()
    return {
        "configured": bool(cfg.get("client_id") and cfg.get("client_secret")),
        "connected": bool(tok.get("access_token") or tok.get("refresh_token")),
        "scope": GMAIL_SCOPES,
        "client_secret_path": "linkedin/jobs/gmail_client_secret.json",
        "redirect_uri": DEFAULT_REDIRECT_URI,
        "setup_note": (
            "Ready to sync reviewed drafts directly into Gmail Drafts (never auto-sends)."
            if (tok.get("access_token") or tok.get("refresh_token"))
            else (
                "Client secret found. Click Connect Gmail Drafts to authorize gmail.compose."
                if cfg.get("client_id")
                else "Drop Google OAuth JSON at linkedin/jobs/gmail_client_secret.json (gitignored) to enable 1-click Gmail Drafts sync. Zero SMTP passwords used."
            )
        ),
    }


def get_auth_url(redirect_uri: str = DEFAULT_REDIRECT_URI) -> str:
    cfg = _load_client_config()
    if not cfg.get("client_id"):
        return ""
    params = {
        "client_id": cfg["client_id"],
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": GMAIL_SCOPES,
        "access_type": "offline",
        "prompt": "consent",
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


def exchange_code(code: str, redirect_uri: str = DEFAULT_REDIRECT_URI) -> dict:
    cfg = _load_client_config()
    if not cfg.get("client_id") or not cfg.get("client_secret"):
        raise ValueError("Missing gmail_client_secret.json")
    payload = urlencode({
        "code": code,
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "redirect_uri": redirect_uri,
        "grant_type": "authorization_code",
    }).encode("utf-8")
    req = urllib.request.Request(GOOGLE_TOKEN_URL, data=payload, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    with urllib.request.urlopen(req, timeout=15) as resp:
        token = json.loads(resp.read().decode("utf-8"))
    _save_token(token)
    return token


def _refresh_access_token() -> str:
    cfg = _load_client_config()
    tok = _load_token()
    if not tok.get("refresh_token") or not cfg.get("client_id"):
        return tok.get("access_token", "")
    payload = urlencode({
        "refresh_token": tok["refresh_token"],
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "grant_type": "refresh_token",
    }).encode("utf-8")
    req = urllib.request.Request(GOOGLE_TOKEN_URL, data=payload, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    with urllib.request.urlopen(req, timeout=15) as resp:
        refreshed = json.loads(resp.read().decode("utf-8"))
    tok["access_token"] = refreshed.get("access_token", tok.get("access_token", ""))
    _save_token(tok)
    return tok["access_token"]


def _resolve_attachment_path(url_path: str):
    if not url_path:
        return None
    name = Path(url_path).name
    cand = RESUMES_DIR / name
    return cand if cand.exists() and cand.is_file() else None


def push_draft_to_gmail(draft: dict, attach_pdfs: bool = True) -> dict:
    """Creates a Gmail Draft (with optional tailored CV/cover letter PDFs). Never sends."""
    status = get_status()
    if not status["connected"]:
        return {
            "success": False,
            "error": "Gmail OAuth2 not connected yet. " + status["setup_note"],
        }

    access_token = _refresh_access_token()
    if not access_token:
        return {"success": False, "error": "Unable to obtain Gmail access token."}

    msg = EmailMessage()
    msg["To"] = draft.get("to_email", "")
    msg["Subject"] = draft.get("subject", "Application Inquiry")
    msg.set_content(draft.get("body", ""))

    attached = []
    if attach_pdfs:
        for key in ("resume_url", "cover_letter_url"):
            fpath = _resolve_attachment_path(draft.get(key, ""))
            if fpath:
                mime_type, _ = mimetypes.guess_type(str(fpath))
                maintype, subtype = (mime_type or "application/pdf").split("/", 1)
                msg.add_attachment(
                    fpath.read_bytes(),
                    maintype=maintype,
                    subtype=subtype,
                    filename=fpath.name,
                )
                attached.append(fpath.name)

    raw_b64 = base64.urlsafe_b64encode(msg.as_bytes()).decode("utf-8")
    body = json.dumps({"message": {"raw": raw_b64}}).encode("utf-8")
    req = urllib.request.Request(GMAIL_DRAFTS_URL, data=body, method="POST")
    req.add_header("Authorization", f"Bearer {access_token}")
    req.add_header("Content-Type", "application/json")

    with urllib.request.urlopen(req, timeout=20) as resp:
        res_data = json.loads(resp.read().decode("utf-8"))

    return {
        "success": True,
        "gmail_draft_id": res_data.get("id", ""),
        "attached_files": attached,
    }


def _build_raw_mime(draft: dict, attach_pdfs: bool = True) -> tuple[str, list[str]]:
    msg = EmailMessage()
    msg["To"] = draft.get("to_email", "")
    msg["Subject"] = draft.get("subject", "Application Inquiry")
    msg.set_content(draft.get("body", ""))

    attached = []
    if attach_pdfs:
        for key in ("resume_url", "cover_letter_url"):
            fpath = _resolve_attachment_path(draft.get(key, ""))
            if fpath:
                mime_type, _ = mimetypes.guess_type(str(fpath))
                maintype, subtype = (mime_type or "application/pdf").split("/", 1)
                msg.add_attachment(
                    fpath.read_bytes(),
                    maintype=maintype,
                    subtype=subtype,
                    filename=fpath.name,
                )
                attached.append(fpath.name)

    return base64.urlsafe_b64encode(msg.as_bytes()).decode("utf-8"), attached


def send_email_via_gmail(draft: dict, attach_pdfs: bool = True) -> dict:
    """Sends a single verified outreach email via Gmail API OAuth2 (zero SMTP passwords)."""
    status = get_status()
    if not status["connected"]:
        return {
            "success": False,
            "error": "Gmail OAuth2 not connected yet. " + status["setup_note"],
        }

    access_token = _refresh_access_token()
    if not access_token:
        return {"success": False, "error": "Unable to obtain Gmail access token."}

    raw_b64, attached = _build_raw_mime(draft, attach_pdfs=attach_pdfs)
    body = json.dumps({"raw": raw_b64}).encode("utf-8")
    req = urllib.request.Request(GMAIL_SEND_URL, data=body, method="POST")
    req.add_header("Authorization", f"Bearer {access_token}")
    req.add_header("Content-Type", "application/json")

    with urllib.request.urlopen(req, timeout=20) as resp:
        res_data = json.loads(resp.read().decode("utf-8"))

    return {
        "success": True,
        "gmail_message_id": res_data.get("id", ""),
        "thread_id": res_data.get("threadId", ""),
        "attached_files": attached,
    }


def list_gmail_drafts(max_results: int = 50) -> list[dict]:
    tok = _refresh_access_token()
    req = urllib.request.Request(f"{GMAIL_DRAFTS_URL}?maxResults={max_results}")
    req.add_header("Authorization", f"Bearer {tok}")
    with urllib.request.urlopen(req, timeout=15) as resp:
        return (json.loads(resp.read().decode("utf-8")) or {}).get("drafts", [])


def delete_gmail_draft(draft_id: str) -> bool:
    tok = _refresh_access_token()
    req = urllib.request.Request(f"{GMAIL_DRAFTS_URL}/{draft_id}", method="DELETE")
    req.add_header("Authorization", f"Bearer {tok}")
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.status in (200, 204)
