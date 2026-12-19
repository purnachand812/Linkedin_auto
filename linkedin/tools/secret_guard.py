#!/usr/bin/env python3
"""
secret_guard.py - Git Pre-Commit Secret & Credential Scanner.
Blocks any commit containing:
- Forbidden files (email_config.json, credentials.json, gmail_token.json, gmail_client_secret.json, .env)
- SMTP / Gmail app password patterns (16-char space-separated tokens, smtp_password values)
- OAuth / API secrets (client_secret, private keys, GitHub/OpenAI/Slack tokens)
"""

import re
import subprocess
import sys

BLOCKED_FILENAMES = (
    "email_config.json",
    "credentials.json",
    "gmail_token.json",
    "gmail_client_secret.json",
    ".env",
    ".env.local",
)

SECRET_PATTERNS = [
    (re.compile(r'"smtp_password"\s*:\s*"[^"]{4,}"', re.IGNORECASE), "Non-empty smtp_password in JSON"),
    (re.compile(r"(?:GMAIL_APP_PASSWORD|SMTP_PASSWORD|SMTP_PASS)\s*=\s*['\"]?[A-Za-z0-9 ]{8,}", re.IGNORECASE), "Hardcoded SMTP/Gmail password"),
    (re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"), "Private key material"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"), "GitHub personal access token"),
    (re.compile(r"\bsk-[A-Za-z0-9]{20,}\b"), "API secret key (sk-...)"),
    (re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{20,}\b"), "Slack token"),
    (re.compile(r"(?:smtp|gmail|app.?pass|password|secret).{0,40}\b[a-z]{4} [a-z]{4} [a-z]{4} [a-z]{4}\b", re.IGNORECASE), "Possible 16-char Gmail App Password"),
]


def main() -> int:
    try:
        staged = subprocess.check_output(
            ["git", "diff", "--cached", "--name-only", "--diff-filter=ACM"],
            text=True,
        ).splitlines()
    except Exception as exc:
        print(f"[SECRET GUARD] Unable to inspect staged files: {exc}")
        return 0

    violations = []
    for path in staged:
        norm = path.replace("\\", "/").lower()
        name = norm.rsplit("/", 1)[-1]
        if name in BLOCKED_FILENAMES:
            violations.append(f"Blocked secret file staged: {path}")
            continue
        if norm.endswith((".png", ".jpg", ".jpeg", ".pdf", ".gif", ".webp", ".ico", ".woff", ".woff2")):
            continue
        try:
            diff_text = subprocess.check_output(
                ["git", "diff", "--cached", "--unified=0", "--", path],
                text=True,
                errors="ignore",
            )
        except Exception:
            continue
        added_lines = "\n".join(
            line[1:] for line in diff_text.splitlines()
            if line.startswith("+") and not line.startswith("+++")
        )
        for pat, label in SECRET_PATTERNS:
            if pat.search(added_lines):
                violations.append(f"{label} in {path}")

    if violations:
        print("\n[SECRET GUARD] COMMIT BLOCKED — Possible credentials detected:")
        for v in violations:
            print(f"  - {v}")
        print("\nRemove secrets (use .env or GitHub Secrets) before committing.\n")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
