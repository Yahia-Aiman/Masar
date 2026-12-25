#!/usr/bin/env python3
"""
Masar Structured Activity & Monitoring Engine (stdlib-only)
- Persists sanitized application events inside `db["activityEvents"]` (capped at 500).
- Supports search, date-range, severity, and integration filtering.
- Strictly scrubs passwords, OAuth tokens, authorization codes, and API keys.
"""

import datetime
import secrets

import secret_store

MAX_ACTIVITY_EVENTS = 500
VALID_SEVERITIES = frozenset(("info", "warning", "error", "critical"))
VALID_INTEGRATIONS = frozenset((
    "google_drive", "google_auth", "teams", "mobile_web", "catalog", "backup", "system", "sync",
))


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def normalize_activity_events(raw) -> list:
    if not isinstance(raw, list):
        return []
    out = []
    for ev in raw[:MAX_ACTIVITY_EVENTS]:
        if not isinstance(ev, dict):
            continue
        sev = str(ev.get("severity") or "info")
        integ = str(ev.get("integration") or "system")
        out.append({
            "id": str(ev.get("id") or f"ev_{secrets.token_hex(5)}")[:48],
            "timestamp": str(ev.get("timestamp") or _iso_now())[:60],
            "operationId": str(ev.get("operationId") or "")[:64],
            "category": str(ev.get("category") or "system")[:40],
            "integration": integ if integ in VALID_INTEGRATIONS else "system",
            "severity": sev if sev in VALID_SEVERITIES else "info",
            "action": str(ev.get("action") or "")[:80],
            "summary": secret_store.scrub_sensitive_text(ev.get("summary") or "", 320),
            "details": secret_store.sanitize_export_dict(ev.get("details") or {}) if isinstance(ev.get("details"), dict) else {},
            "actor": str(ev.get("actor") or "system")[:80],
        })
    return out


def record_event(
    db: dict,
    category: str,
    integration: str,
    action: str,
    summary: str,
    severity: str = "info",
    operation_id: str = "",
    details: dict = None,
    actor: str = "system",
) -> dict:
    """Appends a sanitized structured event to `db["activityEvents"]` (newest first)."""
    events = normalize_activity_events(db.get("activityEvents"))
    sev = severity if severity in VALID_SEVERITIES else "info"
    integ = integration if integration in VALID_INTEGRATIONS else "system"
    ev = {
        "id": f"ev_{secrets.token_hex(5)}",
        "timestamp": _iso_now(),
        "operationId": str(operation_id or "")[:64],
        "category": str(category or "system")[:40],
        "integration": integ,
        "severity": sev,
        "action": str(action or "")[:80],
        "summary": secret_store.scrub_sensitive_text(summary, 320),
        "details": secret_store.sanitize_export_dict(details) if isinstance(details, dict) else {},
        "actor": str(actor or "system")[:80],
    }
    events.insert(0, ev)
    db["activityEvents"] = events[:MAX_ACTIVITY_EVENTS]
    return ev


def query_events(
    db: dict,
    search: str = "",
    severity: str = "",
    integration: str = "",
    date_from: str = "",
    date_to: str = "",
    limit: int = 100,
) -> list:
    events = normalize_activity_events(db.get("activityEvents"))
    q = str(search or "").strip().lower()
    sev = str(severity or "").strip().lower()
    integ = str(integration or "").strip().lower()
    df = str(date_from or "").strip()[:10]
    dt = str(date_to or "").strip()[:10]
    out = []
    for ev in events:
        if sev and ev["severity"] != sev:
            continue
        if integ and ev["integration"] != integ:
            continue
        ts_day = ev["timestamp"][:10]
        if df and ts_day < df:
            continue
        if dt and ts_day > dt:
            continue
        if q:
            hay = f"{ev['summary']} {ev['action']} {ev['category']} {ev['integration']} {ev['operationId']}".lower()
            if q not in hay:
                continue
        out.append(ev)
        if len(out) >= max(1, min(500, int(limit or 100))):
            break
    return out


def export_sanitized_events(db: dict) -> dict:
    return {
        "exportFormat": "masar-activity-log-v1",
        "exportedAt": _iso_now(),
        "eventCount": len(normalize_activity_events(db.get("activityEvents"))),
        "events": normalize_activity_events(db.get("activityEvents")),
    }
