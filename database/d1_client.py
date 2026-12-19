#!/usr/bin/env python3
"""
d1_client.py - Zero-dependency Cloudflare D1 HTTP REST Client.

Reads credentials strictly from environment variables (never hardcoded):
  CLOUDFLARE_ACCOUNT_ID=<your-account-id>
  CLOUDFLARE_D1_DATABASE_ID=<your-d1-database-uuid>
  CLOUDFLARE_API_TOKEN=<token-with-D1-Edit-permission>

Uses parameterized SQL queries (`?`) to prevent SQL injection.
"""

import json
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ENV_FILES = [
    Path(__file__).resolve().parent / ".env",
    Path(__file__).resolve().parent.parent / ".env",
]


def _load_dotenv_if_present() -> None:
    for env_file in ENV_FILES:
        if not env_file.exists():
            continue
        try:
            for line in env_file.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
        except Exception:
            pass


def get_config() -> tuple[str, str, str]:
    _load_dotenv_if_present()
    account_id = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    db_id = os.environ.get("CLOUDFLARE_D1_DATABASE_ID", "").strip()
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    return account_id, db_id, token


def is_configured() -> bool:
    account_id, db_id, token = get_config()
    return bool(account_id and db_id and token)


def execute(sql: str, params: list[Any] | None = None) -> list[dict]:
    """Executes a single parameterized SQL query against Cloudflare D1."""
    account_id, db_id, token = get_config()
    if not (account_id and db_id and token):
        raise RuntimeError(
            "CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, and CLOUDFLARE_API_TOKEN must be set."
        )

    endpoint = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/d1/database/{db_id}/query"
    payload = json.dumps({"sql": sql, "params": params or []}).encode("utf-8")

    req = urllib.request.Request(endpoint, data=payload, method="POST")
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Content-Type", "application/json")

    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Cloudflare D1 HTTP {exc.code}: {body}") from exc

    if not data.get("success"):
        raise RuntimeError(f"Cloudflare D1 error: {data.get('errors')}")

    results = data.get("result") or []
    if results and isinstance(results, list):
        return results[0].get("results") or []
    return []


def upsert_row(table: str, row: dict[str, Any]) -> None:
    """Idempotent INSERT OR REPLACE helper for a single row."""
    cols = list(row.keys())
    placeholders = ", ".join(["?"] * len(cols))
    col_sql = ", ".join(cols)
    sql = f"INSERT OR REPLACE INTO {table} ({col_sql}) VALUES ({placeholders})"
    values = [
        json.dumps(v, ensure_ascii=False) if isinstance(v, (list, dict)) else v
        for v in row.values()
    ]
    execute(sql, values)
