#!/usr/bin/env python3
"""
Masar Centralized Intelligent Error & Persistent Alert Engine (stdlib-only)
- Classifies failures into 12 structured categories with user-friendly Arabic messages,
  sanitized technical details, severity, recoverability, and actionable recovery buttons.
- Parses Google API JSON error payloads (`error.errors[].reason`, `error.status`) so HTTP 403
  precisely distinguishes missing `drive.file` permission, disabled Drive API,
  storage quota exhaustion, per-file access restrictions, and rate limits.
- Manages persistent unresolved alerts (`db["systemAlerts"]`) so critical issues remain
  visible until actually resolved or explicitly dismissed.
"""

import datetime
import json
import re
import secrets
import socket
import urllib.error

import secret_store

ERROR_CATEGORIES = frozenset((
    "authentication",
    "authorization",
    "network",
    "api",
    "rate_limit",
    "database",
    "filesystem",
    "storage",
    "validation",
    "sync",
    "publication",
    "unexpected",
))

VALID_SEVERITIES = frozenset(("info", "warning", "error", "critical"))
MAX_SYSTEM_ALERTS = 40


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _new_error_id() -> str:
    return f"err_{secrets.token_hex(6)}"


def make_error(
    category: str,
    user_message: str,
    technical_detail: str = "",
    severity: str = "error",
    recoverable: bool = True,
    recovery_action=None,
    affected_operation: str = "",
    error_code: str = "",
    retry_after_seconds: int = 0,
) -> dict:
    """Creates a normalized, sanitized error record."""
    cat = category if category in ERROR_CATEGORIES else "unexpected"
    sev = severity if severity in VALID_SEVERITIES else "error"
    action = None
    if isinstance(recovery_action, dict) and recovery_action.get("type") and recovery_action.get("label"):
        action = {
            "type": str(recovery_action["type"])[:60],
            "label": str(recovery_action["label"])[:100],
            "target": str(recovery_action.get("target") or "")[:120],
        }
    out = {
        "errorId": _new_error_id(),
        "category": cat,
        "severity": sev,
        "recoverable": bool(recoverable),
        "userMessage": secret_store.scrub_sensitive_text(user_message, 320),
        "technicalDetail": secret_store.scrub_sensitive_text(technical_detail, 400),
        "recoveryAction": action,
        "affectedOperation": str(affected_operation or "")[:80],
        "errorCode": str(error_code or "")[:80],
        "timestamp": _iso_now(),
    }
    if retry_after_seconds and int(retry_after_seconds) > 0:
        out["retryAfterSeconds"] = min(3600, int(retry_after_seconds))
    return out


def parse_google_api_error(body_text: str) -> dict:
    """Extracts structured reason, status, and message from a Google API JSON error body."""
    raw = str(body_text or "").strip()
    if not raw:
        return {"reason": "", "status": "", "message": ""}
    try:
        data = json.loads(raw)
        err = data.get("error") if isinstance(data, dict) else None
        if isinstance(err, dict):
            reason = ""
            errors = err.get("errors")
            if isinstance(errors, list) and errors and isinstance(errors[0], dict):
                reason = str(errors[0].get("reason") or "").strip()
            if not reason:
                details = err.get("details")
                if isinstance(details, list):
                    for d in details:
                        if isinstance(d, dict) and d.get("reason"):
                            reason = str(d["reason"]).strip()
                            break
            return {
                "reason": reason,
                "status": str(err.get("status") or "").strip(),
                "message": str(err.get("message") or "").strip()[:240],
            }
        if isinstance(data, dict) and isinstance(data.get("error"), str):
            return {
                "reason": data["error"].strip(),
                "status": str(data.get("error_description") or "")[:120],
                "message": str(data.get("error_description") or data["error"])[:240],
            }
    except Exception:
        pass
    return {"reason": "", "status": "", "message": raw[:240]}


def _parse_retry_after(val: str) -> int:
    s = str(val or "").strip()
    if not s:
        return 0
    if s.isdigit():
        return max(1, min(3600, int(s)))
    return 0


def classify_http_error(
    status_code: int,
    body_text: str = "",
    operation: str = "drive_upload",
    pending_count: int = 0,
    retry_after: str = "",
) -> dict:
    """Classifies HTTP status codes and Google API error reasons into actionable Masar errors."""
    code = int(status_code or 0)
    parsed = parse_google_api_error(body_text)
    reason = parsed["reason"]
    low_reason = reason.lower()
    low_msg = f"{parsed['message']} {parsed['status']} {body_text[:400]}".lower()
    tech = f"HTTP {code}" + (f" ({reason})" if reason else "") + (f": {parsed['message']}" if parsed["message"] else "")
    wait_sec = _parse_retry_after(retry_after)

    if code == 401:
        msg = (
            f"يوجد {pending_count} ملفًا في انتظار الرفع. انتهت صلاحية جلسة Google ويحتاج مسار إلى إعادة التأكيد للاستكمال."
            if pending_count > 0 and "drive" in operation
            else "انتهت صلاحية جلسة الدخول إلى Google — أعد تسجيل الدخول أو تأكيد الصلاحية للاستمرار."
        )
        action = (
            {"type": "grant_drive_permission", "label": "منح الصلاحيات واستكمال الرفع", "target": "drive"}
            if "drive" in operation
            else {"type": "reconnect_account", "label": "إعادة ربط الحساب", "target": "account"}
        )
        return make_error(
            "authentication", msg, tech, severity="warning", recoverable=True,
            recovery_action=action, affected_operation=operation, error_code="session_expired",
        )

    if code == 403:
        if "accessnotconfigured" in low_reason or "drive api has not been used" in low_msg or "service_disabled" in low_reason:
            return make_error(
                "api",
                "خدمة Google Drive API غير مفعّلة في مشروع Google Cloud بعد. يجب على المطوّر تفعيلها مرة واحدة ثم إعادة المحاولة.",
                tech, severity="error", recoverable=False,
                recovery_action={"type": "open_health", "label": "عرض التفاصيل في صحة النظام", "target": "health"},
                affected_operation=operation, error_code="drive_api_disabled",
            )
        if "storagequotaexceeded" in low_reason or "quotaexceeded" in low_reason or "storage quota" in low_msg:
            return make_error(
                "storage",
                "مساحة Google Drive ممتلئة — حرّر مساحة في حساب Google ثم أعد محاولة الرفع.",
                tech, severity="error", recoverable=False,
                recovery_action={"type": "retry_queue", "label": "إعادة المحاولة لاحقاً", "target": "sync"},
                affected_operation=operation, error_code="drive_storage_full",
            )
        if "ratelimitexceeded" in low_reason or "userratelimitexceeded" in low_reason or "dailylimitexceeded" in low_reason:
            return make_error(
                "rate_limit",
                "تم الوصول لحد الطلبات المؤقت من Google Drive — سيعيد مسار المحاولة تلقائياً بعد قليل.",
                tech, severity="warning", recoverable=True,
                recovery_action={"type": "retry_queue", "label": "إعادة المحاولة", "target": "sync"},
                affected_operation=operation, error_code="rate_limit_exceeded",
                retry_after_seconds=wait_sec or 15,
            )
        if "insufficient" in low_reason or "scope" in low_msg or "insufficientpermissions" in low_reason or "access_denied" in low_reason:
            msg = (
                f"يوجد {pending_count} ملفًا في انتظار الرفع. يحتاج مسار إلى إذن الوصول إلى Google Drive لاستكمال العملية."
                if pending_count > 0
                else "يحتاج مسار إلى إذن الوصول إلى Google Drive (صلاحية ملفات مسار فقط) لاستكمال العملية."
            )
            return make_error(
                "authorization", msg, tech, severity="warning", recoverable=True,
                recovery_action={"type": "grant_drive_permission", "label": "منح الصلاحيات واستكمال الرفع", "target": "drive"},
                affected_operation=operation, error_code="missing_drive_permission",
            )
        if "cannotmodify" in low_reason or "forbidden" in low_reason or "notauthorized" in low_reason:
            return make_error(
                "authorization",
                "لا يمكن تعديل هذا الملف تحت صلاحية ملفات التطبيق فقط (drive.file) لأنه أُنشئ خارج مسار أو بحساب مختلف.",
                tech, severity="warning", recoverable=True,
                recovery_action={"type": "switch_account", "label": "تبديل الحساب أو منح الصلاحية", "target": "drive"},
                affected_operation=operation, error_code="drive_file_access_restricted",
            )
        msg = (
            f"يوجد {pending_count} ملفًا في انتظار الرفع. يحتاج مسار إلى إذن الوصول إلى Google Drive لاستكمال العملية."
            if pending_count > 0 and "drive" in operation
            else "تعذر تنفيذ العملية بسبب نقص صلاحيات الحساب الحالي — راجع الصلاحيات وأعد المحاولة."
        )
        return make_error(
            "authorization", msg, tech, severity="warning", recoverable=True,
            recovery_action={"type": "grant_drive_permission", "label": "منح الصلاحيات واستكمال الرفع", "target": "drive"},
            affected_operation=operation, error_code="missing_drive_permission",
        )

    if code == 404:
        return make_error(
            "authorization" if "drive" in operation else "api",
            "الملف أو المجلد غير موجود على Google Drive أو لم يعد متاحاً لهذا الحساب.",
            tech, severity="warning", recoverable=True,
            recovery_action={"type": "retry_queue", "label": "إعادة المحاولة", "target": "sync"},
            affected_operation=operation, error_code="remote_not_found",
        )

    if code == 429:
        return make_error(
            "rate_limit",
            "الخادم طلب تهدئة معدل الطلبات مؤقتاً — سيعيد مسار المحاولة تلقائياً بعد فترة انتظار آمنة.",
            tech, severity="warning", recoverable=True,
            recovery_action={"type": "retry_queue", "label": "إعادة المحاولة", "target": "sync"},
            affected_operation=operation, error_code="http_429",
            retry_after_seconds=wait_sec or 15,
        )

    if 500 <= code <= 599:
        return make_error(
            "api",
            "الخدمة السحابية غير متاحة مؤقتاً — سيعيد مسار المحاولة تلقائياً عند استقرار الخدمة.",
            tech, severity="warning", recoverable=True,
            recovery_action={"type": "retry_queue", "label": "إعادة المحاولة", "target": "sync"},
            affected_operation=operation, error_code=f"http_{code}",
            retry_after_seconds=wait_sec or 8,
        )

    return make_error(
        "api",
        "تعذر إتمام الطلب مع الخدمة الخارجية — راجع التفاصيل في صحة النظام ثم أعد المحاولة.",
        tech, severity="error", recoverable=True,
        recovery_action={"type": "open_health", "label": "فحص النظام", "target": "health"},
        affected_operation=operation, error_code=f"http_{code}" if code else "api_error",
    )


def classify_firebase_auth_error(raw_message: str) -> str:
    """Distinguishes revoked/expired refresh tokens from temporary service/network errors."""
    low = str(raw_message or "").lower()
    if any(k in low for k in ("invalid_refresh_token", "token_expired", "user_disabled", "user_not_found", "invalid_grant")):
        return "authorization_revoked"
    if any(k in low for k in ("timeout", "timed out", "getaddrinfo", "connection", "unreachable", "temporarily")):
        return "service_unavailable"
    if re.search(r"\b5\d\d\b", low):
        return "service_unavailable"
    if re.search(r"\b40[013]\b", low):
        return "session_expired"
    return "service_unavailable"


def classify_exception(exc: Exception, operation: str = "", pending_count: int = 0) -> dict:
    """Converts any Python exception into a structured, sanitized Masar error."""
    if isinstance(exc, urllib.error.HTTPError):
        body = ""
        retry_after = ""
        try:
            body = exc.read().decode("utf-8", errors="ignore")[:800]
        except Exception:
            pass
        try:
            retry_after = str((exc.headers or {}).get("Retry-After") or "")
        except Exception:
            pass
        return classify_http_error(exc.code, body, operation=operation, pending_count=pending_count, retry_after=retry_after)

    if isinstance(exc, (TimeoutError, socket.timeout)):
        return make_error(
            "network",
            "انتهت مهلة الاتصال بالشبكة — سيتحقق مسار من حالة الملف عن بُعد قبل إعادة المحاولة لتجنب التكرار.",
            f"{type(exc).__name__}: {exc}", severity="warning", recoverable=True,
            recovery_action={"type": "retry_queue", "label": "إعادة المحاولة", "target": "sync"},
            affected_operation=operation, error_code="network_timeout",
        )

    if isinstance(exc, urllib.error.URLError):
        return make_error(
            "network",
            "تعذر الاتصال بالإنترنت حالياً — تم الاحتفاظ بالعملية وسيستأنفها مسار عند عودة الاتصال.",
            f"URLError: {getattr(exc, 'reason', exc)}", severity="warning", recoverable=True,
            recovery_action={"type": "retry_queue", "label": "إعادة المحاولة عند توفر الإنترنت", "target": "sync"},
            affected_operation=operation, error_code="network_offline",
        )

    if isinstance(exc, FileNotFoundError):
        return make_error(
            "filesystem",
            "الملف المحلي غير موجود على الجهاز — أعد تحديد الملف أو استيراده لاستكمال الرفع.",
            f"FileNotFoundError: {exc}", severity="warning", recoverable=True,
            recovery_action={"type": "locate_file", "label": "إعادة استيراد الملف", "target": "import_general"},
            affected_operation=operation, error_code="local_file_missing",
        )

    if isinstance(exc, PermissionError):
        return make_error(
            "filesystem",
            "تعذر الوصول إلى الملف أو المجلد على الجهاز بسبب صلاحيات النظام.",
            f"PermissionError: {exc}", severity="error", recoverable=True,
            recovery_action={"type": "open_health", "label": "فحص النظام", "target": "health"},
            affected_operation=operation, error_code="filesystem_permission",
        )

    if isinstance(exc, OSError):
        errno_val = getattr(exc, "errno", None)
        if errno_val == 28 or "no space" in str(exc).lower():
            return make_error(
                "storage",
                "مساحة القرص المحلي ممتلئة — حرّر مساحة على الجهاز ثم أعد المحاولة.",
                f"OSError: {exc}", severity="critical", recoverable=False,
                recovery_action={"type": "open_health", "label": "عرض مساحة التخزين", "target": "health"},
                affected_operation=operation, error_code="disk_full",
            )
        return make_error(
            "filesystem",
            "حدث خطأ أثناء قراءة أو كتابة الملف على الجهاز.",
            f"OSError: {exc}", severity="error", recoverable=True,
            recovery_action={"type": "open_health", "label": "فحص النظام", "target": "health"},
            affected_operation=operation, error_code="os_io_error",
        )

    if isinstance(exc, json.JSONDecodeError):
        return make_error(
            "database",
            "تعذر قراءة بيانات بصيغة JSON صالحة — لم يتم تغيير بياناتك الحالية.",
            f"JSONDecodeError: {exc}", severity="error", recoverable=True,
            recovery_action={"type": "open_health", "label": "فحص سلامة البيانات", "target": "health"},
            affected_operation=operation, error_code="invalid_json",
        )

    if isinstance(exc, ValueError):
        return make_error(
            "validation",
            secret_store.scrub_sensitive_text(str(exc), 220) or "البيانات المدخلة غير صالحة.",
            f"ValueError: {exc}", severity="warning", recoverable=True,
            recovery_action=None, affected_operation=operation, error_code="validation_error",
        )

    return make_error(
        "unexpected",
        "حدث خطأ غير متوقع — تم حفظ حالة البيانات بأمان. يمكنك فحص النظام أو إعادة المحاولة.",
        f"{type(exc).__name__}: {exc}", severity="error", recoverable=True,
        recovery_action={"type": "open_health", "label": "فحص النظام", "target": "health"},
        affected_operation=operation, error_code="unexpected_error",
    )


def normalize_system_alerts(raw_alerts) -> list:
    if not isinstance(raw_alerts, list):
        return []
    out = []
    seen_keys = set()
    for a in raw_alerts[:MAX_SYSTEM_ALERTS]:
        if not isinstance(a, dict):
            continue
        key = str(a.get("alertKey") or a.get("errorId") or "").strip()[:100]
        if not key or key in seen_keys:
            continue
        seen_keys.add(key)
        out.append({
            "alertId": str(a.get("alertId") or a.get("errorId") or _new_error_id())[:64],
            "alertKey": key,
            "errorId": str(a.get("errorId") or "")[:64],
            "category": str(a.get("category") or "unexpected") if a.get("category") in ERROR_CATEGORIES else "unexpected",
            "severity": str(a.get("severity") or "warning") if a.get("severity") in VALID_SEVERITIES else "warning",
            "recoverable": bool(a.get("recoverable", True)),
            "userMessage": secret_store.scrub_sensitive_text(a.get("userMessage") or "", 320),
            "technicalDetail": secret_store.scrub_sensitive_text(a.get("technicalDetail") or "", 400),
            "recoveryAction": a.get("recoveryAction") if isinstance(a.get("recoveryAction"), dict) else None,
            "affectedOperation": str(a.get("affectedOperation") or "")[:80],
            "errorCode": str(a.get("errorCode") or "")[:80],
            "timestamp": str(a.get("timestamp") or _iso_now())[:60],
            "resolved": bool(a.get("resolved", False)),
            "dismissed": bool(a.get("dismissed", False)),
            "count": max(1, int(a.get("count") or 1)),
        })
    return out


def upsert_alert(db: dict, alert_key: str, err_dict: dict) -> dict:
    """Adds or updates a persistent unresolved alert keyed by `alert_key`."""
    alerts = normalize_system_alerts(db.get("systemAlerts"))
    key = str(alert_key or "").strip()[:100] or str(err_dict.get("errorCode") or "general")
    existing = next((a for a in alerts if a["alertKey"] == key), None)
    now = _iso_now()
    if existing:
        existing.update({
            "errorId": str(err_dict.get("errorId") or existing["errorId"]),
            "category": err_dict.get("category", existing["category"]),
            "severity": err_dict.get("severity", existing["severity"]),
            "recoverable": bool(err_dict.get("recoverable", True)),
            "userMessage": secret_store.scrub_sensitive_text(err_dict.get("userMessage") or "", 320),
            "technicalDetail": secret_store.scrub_sensitive_text(err_dict.get("technicalDetail") or "", 400),
            "recoveryAction": err_dict.get("recoveryAction") if isinstance(err_dict.get("recoveryAction"), dict) else None,
            "affectedOperation": str(err_dict.get("affectedOperation") or ""),
            "errorCode": str(err_dict.get("errorCode") or ""),
            "timestamp": now,
            "resolved": False,
            "dismissed": False,
            "count": existing["count"] + 1,
        })
        item = existing
    else:
        item = {
            "alertId": str(err_dict.get("errorId") or _new_error_id()),
            "alertKey": key,
            "errorId": str(err_dict.get("errorId") or _new_error_id()),
            "category": str(err_dict.get("category") or "unexpected"),
            "severity": str(err_dict.get("severity") or "warning"),
            "recoverable": bool(err_dict.get("recoverable", True)),
            "userMessage": secret_store.scrub_sensitive_text(err_dict.get("userMessage") or "", 320),
            "technicalDetail": secret_store.scrub_sensitive_text(err_dict.get("technicalDetail") or "", 400),
            "recoveryAction": err_dict.get("recoveryAction") if isinstance(err_dict.get("recoveryAction"), dict) else None,
            "affectedOperation": str(err_dict.get("affectedOperation") or ""),
            "errorCode": str(err_dict.get("errorCode") or ""),
            "timestamp": now,
            "resolved": False,
            "dismissed": False,
            "count": 1,
        }
        alerts.insert(0, item)
    db["systemAlerts"] = alerts[:MAX_SYSTEM_ALERTS]
    return item


def resolve_alert(db: dict, alert_key: str) -> bool:
    """Marks an alert resolved when the underlying problem is fixed."""
    alerts = normalize_system_alerts(db.get("systemAlerts"))
    changed = False
    for a in alerts:
        if a["alertKey"] == alert_key and not a["resolved"]:
            a["resolved"] = True
            a["resolvedAt"] = _iso_now()
            changed = True
    if changed:
        db["systemAlerts"] = [a for a in alerts if not a["resolved"]][:MAX_SYSTEM_ALERTS]
    return changed


def dismiss_alert(db: dict, alert_id: str) -> bool:
    alerts = normalize_system_alerts(db.get("systemAlerts"))
    changed = False
    target = str(alert_id or "").strip()
    for a in alerts:
        if a["alertId"] == target or a["alertKey"] == target:
            a["dismissed"] = True
            changed = True
    db["systemAlerts"] = alerts
    return changed


def get_active_alerts(db: dict) -> list:
    """Returns unresolved, non-dismissed alerts ordered by severity then recency."""
    sev_order = {"critical": 0, "error": 1, "warning": 2, "info": 3}
    alerts = [a for a in normalize_system_alerts(db.get("systemAlerts")) if not a["resolved"] and not a["dismissed"]]
    alerts.sort(key=lambda a: (sev_order.get(a["severity"], 9), a["timestamp"]), reverse=False)
    return alerts
