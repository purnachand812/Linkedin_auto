#!/usr/bin/env python3
"""
db_client.py - Zero-dependency Supabase PostgREST Client.

Reads credentials strictly from environment variables (never hardcoded):
  SUPABASE_URL=https://<project-ref>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY=<service-role-secret>

If those env vars are not set, `is_configured()` returns False so callers
can gracefully fall back to local JSON files without crashing.
"""

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from typing import Any


def get_config() -> tuple[str, str]:
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("SUPABASE_KEY")
        or ""
    ).strip()
    return url, key


def is_configured() -> bool:
    url, key = get_config()
    return bool(url and key)


def _request(
    method: str,
    table: str,
    params: dict[str, str] | None = None,
    payload: Any = None,
    prefer: str = "",
) -> Any:
    url, key = get_config()
    if not url or not key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in environment.")

    qs = f"?{urllib.parse.urlencode(params)}" if params else ""
    endpoint = f"{url}/rest/v1/{table}{qs}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None

    req = urllib.request.Request(endpoint, data=data, method=method)
    req.add_header("apikey", key)
    req.add_header("Authorization", f"Bearer {key}")
    req.add_header("Content-Type", "application/json")
    if prefer:
        req.add_header("Prefer", prefer)

    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Supabase HTTP {exc.code} on {table}: {body}") from exc


def select(table: str, query: dict[str, str] | None = None) -> list[dict]:
    params = dict(query or {})
    params.setdefault("select", "*")
    return _request("GET", table, params=params) or []


def upsert(table: str, rows: list[dict] | dict, on_conflict: str = "id") -> Any:
    return _request(
        "POST",
        table,
        params={"on_conflict": on_conflict},
        payload=rows,
        prefer="resolution=merge-duplicates,return=representation",
    )


def delete(table: str, filters: dict[str, str]) -> Any:
    return _request("DELETE", table, params=filters, prefer="return=minimal")
