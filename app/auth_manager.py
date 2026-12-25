#!/usr/bin/env python3
"""
Masar Authentication & OAuth Permission Lifecycle Manager (stdlib-only)
- Verifies real Firebase sessions and actual Google OAuth scopes via Google's
  tokeninfo endpoint (`https://oauth2.googleapis.com/tokeninfo`).
- Never assumes a requested scope was granted or reports "connected & ready"
  solely because an email or local token string exists.
- Manages short-lived in-memory Drive/Hosting access tokens keyed to the
  active `firebaseUid` (never written to disk).
- Issues single-use CSRF `state` nonces + optional PKCE (S256) verifiers for
  system-browser OAuth callbacks.
- Builds accurate Arabic integration cards for Google Drive, Microsoft Teams,
  and the Mobile Website (Firebase Hosting).
"""

import base64
import datetime
import hashlib
import hmac
import json
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser

import error_engine
import firebase_sync

DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file"
HOSTING_SCOPE = "https://www.googleapis.com/auth/firebase.hosting"
TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"

OAUTH_STATE_TTL_SEC = 900.0
DEFAULT_TOKEN_TTL_SEC = 3300.0

_AUTH_LOCK = threading.Lock()
_DRIVE_TOKEN_CACHE = {
    "token": "",
    "expiresAt": 0.0,
    "scopes": [],
    "email": "",
    "uid": "",
    "verifiedAt": "",
    "hasDriveFile": False,
}
_HOSTING_TOKEN_CACHE = {
    "token": "",
    "expiresAt": 0.0,
    "scopes": [],
    "uid": "",
    "verifiedAt": "",
    "hasHosting": False,
}
_OAUTH_STATES = {}


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def default_auth_state() -> dict:
    return {
        "sessionState": "disconnected",
        "drivePermissionState": "disconnected",
        "driveScopes": [],
        "driveVerifiedAt": "",
        "hostingVerifiedAt": "",
        "lastSessionVerifiedAt": "",
        "lastVerifiedEmail": "",
        "lastAuthError": "",
        "lastDriveError": "",
    }


def normalize_auth_state(raw) -> dict:
    base = default_auth_state()
    if not isinstance(raw, dict):
        return base
    valid_states = {
        "disconnected",
        "signed_in",
        "connected_ready",
        "missing_permissions",
        "session_expired",
        "authorization_revoked",
        "service_unavailable",
    }
    ss = str(raw.get("sessionState") or "disconnected")
    dp = str(raw.get("drivePermissionState") or "disconnected")
    scopes = [str(s)[:160] for s in (raw.get("driveScopes") or []) if isinstance(s, str)][:20]
    return {
        "sessionState": ss if ss in valid_states else "disconnected",
        "drivePermissionState": dp if dp in valid_states else "disconnected",
        "driveScopes": scopes,
        "driveVerifiedAt": str(raw.get("driveVerifiedAt") or "")[:60],
        "hostingVerifiedAt": str(raw.get("hostingVerifiedAt") or "")[:60],
        "lastSessionVerifiedAt": str(raw.get("lastSessionVerifiedAt") or "")[:60],
        "lastVerifiedEmail": str(raw.get("lastVerifiedEmail") or "")[:180],
        "lastAuthError": str(raw.get("lastAuthError") or "")[:300],
        "lastDriveError": str(raw.get("lastDriveError") or "")[:300],
    }


def _generate_pkce_pair() -> tuple:
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode("ascii")
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def create_oauth_state(mode: str = "drive", job_id: str = "", account_uid: str = "") -> dict:
    """Issues a cryptographically strong, single-use OAuth CSRF state + PKCE S256 pair."""
    state = secrets.token_urlsafe(24)
    verifier, challenge = _generate_pkce_pair()
    now = time.time()
    rec = {
        "state": state,
        "mode": str(mode or "drive")[:24],
        "jobId": str(job_id or "")[:80],
        "accountUid": str(account_uid or "")[:160],
        "codeVerifier": verifier,
        "codeChallenge": challenge,
        "createdAt": now,
        "expiresAt": now + OAUTH_STATE_TTL_SEC,
    }
    with _AUTH_LOCK:
        # Prune expired states
        expired = [k for k, v in _OAUTH_STATES.items() if float(v.get("expiresAt") or 0) < now]
        for k in expired:
            _OAUTH_STATES.pop(k, None)
        if len(_OAUTH_STATES) > 100:
            oldest = sorted(_OAUTH_STATES.items(), key=lambda kv: kv[1].get("createdAt", 0))[:20]
            for k, _ in oldest:
                _OAUTH_STATES.pop(k, None)
        _OAUTH_STATES[state] = rec
    return {
        "state": state,
        "mode": rec["mode"],
        "jobId": rec["jobId"],
        "codeChallenge": challenge,
        "codeChallengeMethod": "S256",
    }


def consume_oauth_state(state: str, expected_mode: str = "") -> dict:
    """Validates and consumes a single-use OAuth CSRF state using constant-time comparison."""
    cand = str(state or "").strip()
    if not cand or len(cand) < 16:
        return {"ok": False, "error": "رمز التحقق (OAuth state) مفقود أو غير صالح."}
    now = time.time()
    with _AUTH_LOCK:
        matched_key = None
        for k in list(_OAUTH_STATES.keys()):
            if hmac.compare_digest(k, cand):
                matched_key = k
                break
        if not matched_key:
            return {"ok": False, "error": "انتهت صلاحية جلسة التأكيد أو سبق استخدامها — أعد المحاولة."}
        rec = _OAUTH_STATES.pop(matched_key)
    if now > float(rec.get("expiresAt") or 0):
        return {"ok": False, "error": "انتهت صلاحية جلسة التأكيد — أعد المحاولة."}
    if expected_mode and rec.get("mode") and rec["mode"] != expected_mode:
        return {"ok": False, "error": "نوع عملية التأكيد غير متطابق."}
    return {"ok": True, **rec}


def verify_google_access_token_scopes(access_token: str, timeout: int = 10) -> dict:
    """
    Calls Google's official tokeninfo endpoint to verify token validity and
    inspect the exact OAuth scopes granted by Google.
    """
    tok = str(access_token or "").strip()
    if not tok:
        return {
            "ok": False,
            "valid": False,
            "scopes": [],
            "hasDriveFile": False,
            "hasHosting": False,
            "email": "",
            "expiresIn": 0,
            "error": "لا يوجد رمز وصول للتحقق منه.",
        }
    body = urllib.parse.urlencode({"access_token": tok}).encode("utf-8")
    req = urllib.request.Request(
        TOKENINFO_URL,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        return {
            "ok": False,
            "valid": False,
            "httpCode": exc.code,
            "scopes": [],
            "hasDriveFile": False,
            "hasHosting": False,
            "email": "",
            "expiresIn": 0,
            "error": f"Tokeninfo HTTP {exc.code}: {body[:120]}",
        }
    except Exception as exc:
        return {
            "ok": False,
            "valid": False,
            "networkError": True,
            "scopes": [],
            "hasDriveFile": False,
            "hasHosting": False,
            "email": "",
            "expiresIn": 0,
            "error": str(exc)[:180],
        }

    scope_str = str(data.get("scope") or "").strip()
    scopes = sorted(set(s for s in scope_str.split() if s))
    try:
        expires_in = max(0, int(data.get("expires_in") or 0))
    except (TypeError, ValueError):
        expires_in = 0
    has_drive = DRIVE_FILE_SCOPE in scopes or "https://www.googleapis.com/auth/drive" in scopes
    has_hosting = HOSTING_SCOPE in scopes or "https://www.googleapis.com/auth/cloud-platform" in scopes
    return {
        "ok": True,
        "valid": True,
        "scopes": scopes,
        "hasDriveFile": has_drive,
        "hasHosting": has_hosting,
        "email": str(data.get("email") or "").strip(),
        "expiresIn": expires_in,
        "error": "",
    }


def store_verified_drive_token(db: dict, access_token: str, expected_uid: str = "") -> dict:
    """
    Verifies a Drive access token with Google tokeninfo before caching it in memory.
    Updates `db["authState"]` metadata (WITHOUT ever writing the access token to disk).
    """
    auth_st = normalize_auth_state(db.get("authState"))
    s = db.get("settings") or {}
    uid = str(expected_uid or s.get("firebaseUid") or "").strip()
    info = verify_google_access_token_scopes(access_token)
    now_iso = _iso_now()

    if not info.get("ok"):
        if info.get("networkError"):
            auth_st["drivePermissionState"] = "service_unavailable"
            auth_st["lastDriveError"] = "تعذر التحقق من صلاحية Google Drive حالياً بسبب الاتصال."
            db["authState"] = auth_st
            return {
                "ok": False,
                "state": "service_unavailable",
                "hasDriveFile": False,
                "error": error_engine.make_error(
                    "network",
                    "تعذر الاتصال بخادم التحقق من Google — أعد المحاولة عند استقرار الإنترنت.",
                    info.get("error", ""),
                    severity="warning",
                    affected_operation="drive_auth_verify",
                ),
            }
        clear_drive_token()
        auth_st["drivePermissionState"] = "session_expired"
        auth_st["driveScopes"] = []
        auth_st["lastDriveError"] = "انتهت صلاحية جلسة Google Drive أو الرمز غير صالح."
        db["authState"] = auth_st
        return {
            "ok": False,
            "state": "session_expired",
            "hasDriveFile": False,
            "error": error_engine.make_error(
                "authentication",
                "انتهت صلاحية جلسة Google Drive — أعد تأكيد الصلاحية بحساب Google.",
                info.get("error", ""),
                severity="warning",
                recovery_action={"type": "grant_drive_permission", "label": "منح الصلاحيات واستكمال الرفع", "target": "drive"},
                affected_operation="drive_auth_verify",
                error_code="invalid_drive_token",
            ),
        }

    expected_email = str(s.get("firebaseEmail") or "").strip().lower()
    token_email = str(info.get("email") or "").strip().lower()
    if expected_email and token_email and token_email != expected_email:
        clear_drive_token()
        auth_st["drivePermissionState"] = "missing_permissions"
        auth_st["lastDriveError"] = "تم اختيار حساب Google مختلف عن الحساب المربوط في مسار."
        db["authState"] = auth_st
        return {
            "ok": False,
            "state": "missing_permissions",
            "hasDriveFile": False,
            "error": error_engine.make_error(
                "authorization",
                "تم اختيار حساب Google مختلف عن الحساب المربوط في مسار — اختر نفس الحساب أو استخدم تبديل الحساب أولاً.",
                "tokeninfo email mismatch",
                severity="warning",
                recovery_action={"type": "switch_account", "label": "تبديل الحساب", "target": "account"},
                affected_operation="drive_auth_verify",
                error_code="account_mismatch",
            ),
        }

    ttl = min(DEFAULT_TOKEN_TTL_SEC, max(60, info["expiresIn"] - 60)) if info["expiresIn"] else DEFAULT_TOKEN_TTL_SEC
    auth_st["driveScopes"] = info["scopes"]
    auth_st["driveVerifiedAt"] = now_iso
    if info.get("email"):
        auth_st["lastVerifiedEmail"] = info["email"]

    if not info["hasDriveFile"]:
        clear_drive_token()
        auth_st["drivePermissionState"] = "missing_permissions"
        auth_st["lastDriveError"] = "لم تُمنح صلاحية Google Drive (drive.file) في نافذة التأكيد."
        db["authState"] = auth_st
        return {
            "ok": False,
            "state": "missing_permissions",
            "scopes": info["scopes"],
            "hasDriveFile": False,
            "error": error_engine.make_error(
                "authorization",
                "لم يتم تفعيل صلاحية الوصول إلى ملفات مسار على Google Drive — اضغط الزر للموافقة واستكمال الرفع.",
                f"missing required scope: {DRIVE_FILE_SCOPE}",
                severity="warning",
                recovery_action={"type": "grant_drive_permission", "label": "منح الصلاحيات واستكمال الرفع", "target": "drive"},
                affected_operation="drive_auth_verify",
                error_code="missing_drive_permission",
            ),
        }

    with _AUTH_LOCK:
        _DRIVE_TOKEN_CACHE.update({
            "token": str(access_token).strip(),
            "expiresAt": time.time() + ttl,
            "scopes": list(info["scopes"]),
            "email": info.get("email") or str(s.get("firebaseEmail") or ""),
            "uid": uid,
            "verifiedAt": now_iso,
            "hasDriveFile": True,
        })
        if info["hasHosting"]:
            _HOSTING_TOKEN_CACHE.update({
                "token": str(access_token).strip(),
                "expiresAt": time.time() + ttl,
                "scopes": list(info["scopes"]),
                "uid": uid,
                "verifiedAt": now_iso,
                "hasHosting": True,
            })
            auth_st["hostingVerifiedAt"] = now_iso

    auth_st["drivePermissionState"] = "connected_ready"
    auth_st["lastDriveError"] = ""
    if auth_st["sessionState"] in ("signed_in", "disconnected") and s.get("firebaseUid"):
        auth_st["sessionState"] = "connected_ready"
    db["authState"] = auth_st
    error_engine.resolve_alert(db, "drive_missing_permission")
    error_engine.resolve_alert(db, "drive_session_expired")
    return {
        "ok": True,
        "state": "connected_ready",
        "scopes": info["scopes"],
        "hasDriveFile": True,
        "hasHosting": info["hasHosting"],
        "email": info.get("email") or "",
        "verifiedAt": now_iso,
    }


def get_cached_drive_token(expected_uid: str = "") -> str:
    with _AUTH_LOCK:
        tok = _DRIVE_TOKEN_CACHE.get("token") or ""
        exp = float(_DRIVE_TOKEN_CACHE.get("expiresAt") or 0)
        uid = str(_DRIVE_TOKEN_CACHE.get("uid") or "")
        if not tok or not _DRIVE_TOKEN_CACHE.get("hasDriveFile"):
            return ""
        if time.time() >= exp - 30:
            return ""
        if expected_uid and uid != expected_uid:
            return ""
        return tok


def get_drive_cache_snapshot(expected_uid: str = "") -> dict:
    with _AUTH_LOCK:
        valid = bool(
            _DRIVE_TOKEN_CACHE.get("token")
            and _DRIVE_TOKEN_CACHE.get("hasDriveFile")
            and time.time() < float(_DRIVE_TOKEN_CACHE.get("expiresAt") or 0) - 30
            and (not expected_uid or _DRIVE_TOKEN_CACHE.get("uid") == expected_uid)
        )
        return {
            "hasValidToken": valid,
            "scopes": list(_DRIVE_TOKEN_CACHE.get("scopes") or []) if valid else [],
            "verifiedAt": str(_DRIVE_TOKEN_CACHE.get("verifiedAt") or ""),
            "email": str(_DRIVE_TOKEN_CACHE.get("email") or ""),
            "hasDriveFile": valid and bool(_DRIVE_TOKEN_CACHE.get("hasDriveFile")),
        }


def clear_drive_token() -> None:
    with _AUTH_LOCK:
        _DRIVE_TOKEN_CACHE.update({
            "token": "",
            "expiresAt": 0.0,
            "scopes": [],
            "email": "",
            "uid": "",
            "verifiedAt": "",
            "hasDriveFile": False,
        })


def clear_hosting_token() -> None:
    with _AUTH_LOCK:
        _HOSTING_TOKEN_CACHE.update({
            "token": "",
            "expiresAt": 0.0,
            "scopes": [],
            "uid": "",
            "verifiedAt": "",
            "hasHosting": False,
        })


def verify_firebase_session(db: dict) -> dict:
    """Validates the stored Firebase refresh token with Google Secure Token API."""
    s = db.get("settings") or {}
    cfg = s.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    uid = str(s.get("firebaseUid") or "").strip()
    rtok = str(s.get("firebaseRefreshToken") or "").strip()
    email = str(s.get("firebaseEmail") or "").strip()
    auth_st = normalize_auth_state(db.get("authState"))
    now_iso = _iso_now()

    if not (api_key and project_id and uid and rtok):
        auth_st["sessionState"] = "disconnected"
        auth_st["lastAuthError"] = ""
        db["authState"] = auth_st
        return {"ok": False, "state": "disconnected", "email": "", "uid": "", "verifiedAt": now_iso}

    try:
        id_tok = firebase_sync.exchange_refresh_token(api_key, rtok, force=False)
        if id_tok:
            auth_st["lastSessionVerifiedAt"] = now_iso
            auth_st["lastVerifiedEmail"] = email or auth_st.get("lastVerifiedEmail") or ""
            auth_st["lastAuthError"] = ""
            d_snap = get_drive_cache_snapshot(uid)
            auth_st["sessionState"] = "connected_ready" if d_snap["hasDriveFile"] else "signed_in"
            db["authState"] = auth_st
            error_engine.resolve_alert(db, "google_session_expired")
            return {
                "ok": True,
                "state": auth_st["sessionState"],
                "email": email,
                "uid": uid,
                "verifiedAt": now_iso,
            }
    except Exception as exc:
        st_kind = error_engine.classify_firebase_auth_error(str(exc))
        auth_st["sessionState"] = st_kind
        auth_st["lastAuthError"] = (
            "تم إلغاء صلاحية الدخول أو انتهت الجلسة — أعد ربط حساب Google."
            if st_kind in ("authorization_revoked", "session_expired")
            else "تعذر التحقق من جلسة Google حالياً بسبب اتصال الشبكة أو توفر الخدمة."
        )
        db["authState"] = auth_st
        if st_kind in ("authorization_revoked", "session_expired"):
            err = error_engine.make_error(
                "authentication",
                auth_st["lastAuthError"],
                str(exc),
                severity="warning",
                recoverable=True,
                recovery_action={"type": "reconnect_account", "label": "إعادة ربط حساب Google", "target": "account"},
                affected_operation="firebase_session_verify",
                error_code=st_kind,
            )
            error_engine.upsert_alert(db, "google_session_expired", err)
        return {"ok": False, "state": st_kind, "email": email, "uid": uid, "verifiedAt": now_iso, "error": auth_st["lastAuthError"]}

    auth_st["sessionState"] = "session_expired"
    db["authState"] = auth_st
    return {"ok": False, "state": "session_expired", "email": email, "uid": uid, "verifiedAt": now_iso}


def disconnect_account(db: dict) -> None:
    """Safely disconnects the active Google account without deleting courses, tasks, or local files."""
    s = db.setdefault("settings", {})
    s["firebaseUid"] = ""
    s["firebaseEmail"] = ""
    s["firebaseRefreshToken"] = ""
    s["lastCloudSyncError"] = ""
    clear_drive_token()
    clear_hosting_token()
    firebase_sync.clear_cached_id_token() if hasattr(firebase_sync, "clear_cached_id_token") else None
    db["authState"] = default_auth_state()
    error_engine.resolve_alert(db, "google_session_expired")
    error_engine.resolve_alert(db, "drive_missing_permission")


def prepare_account_switch(db: dict) -> None:
    """Clears short-lived tokens & per-account Drive caches before switching Google accounts."""
    s = db.setdefault("settings", {})
    clear_drive_token()
    clear_hosting_token()
    s["driveCatalogFolderId"] = ""
    s["driveCatalogCourseFolders"] = {}
    auth_st = default_auth_state()
    db["authState"] = auth_st


def open_local_auth_in_browser(url: str, bound_port: int) -> dict:
    """Validates a strict local /cloud-login URL and opens it in the OS default system browser."""
    raw = str(url or "").strip()
    try:
        p = urllib.parse.urlparse(raw)
        host = (p.hostname or "").lower()
        if p.scheme != "http" or host not in ("localhost", "127.0.0.1") or p.path != "/cloud-login" or p.username or p.password:
            return {"ok": False, "error": "رابط التأكيد غير مصرح به."}
        if not p.port or int(p.port) != int(bound_port):
            return {"ok": False, "error": "منفذ رابط التأكيد غير متطابق."}
        qs = urllib.parse.parse_qs(p.query or "")
        mode = (qs.get("mode") or ["login"])[0]
        if mode not in ("login", "drive", "deploy", "switch"):
            return {"ok": False, "error": "وضع التأكيد غير صالح."}
        opened = bool(webbrowser.open(raw, new=2))
        return {"ok": opened, "url": raw, "openedInSystemBrowser": opened}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:160]}


_STATUS_LABELS = {
    "connected_ready": "متصل وجاهز",
    "missing_permissions": "صلاحيات ناقصة",
    "needs_reauth": "يحتاج إعادة تسجيل الدخول",
    "disconnected": "غير متصل",
    "syncing": "جاري المزامنة",
    "paused": "متوقف مؤقتًا",
    "attention": "توجد مشكلة تحتاج مراجعة",
}


def compute_integrations_summary(
    db: dict,
    queue_summary: dict = None,
    web_version_check: dict = None,
    teams_stats: dict = None,
) -> list:
    """Builds the 3 verified Integration Management Center cards (Drive, Teams, Mobile Web)."""
    s = db.get("settings") or {}
    auth_st = normalize_auth_state(db.get("authState"))
    uid = str(s.get("firebaseUid") or "").strip()
    email = str(s.get("firebaseEmail") or auth_st.get("lastVerifiedEmail") or "").strip()
    has_creds = bool(uid and s.get("firebaseRefreshToken") and (s.get("firebaseConfig") or {}).get("projectId"))
    d_cache = get_drive_cache_snapshot(uid)
    qs = queue_summary or {}
    pending_q = int(qs.get("pendingCount") or 0) + int(qs.get("activeCount") or 0)
    waiting_perm = int(qs.get("waitingPermissionCount") or 0)
    failed_q = int(qs.get("failedCount") or 0)
    q_paused = bool(qs.get("paused", False))

    # --- Google Drive Card ---
    if not has_creds and not d_cache["hasDriveFile"]:
        dr_code = "disconnected"
        dr_perm = "غير مربوط"
    elif auth_st["sessionState"] in ("session_expired", "authorization_revoked"):
        dr_code = "needs_reauth"
        dr_perm = "تحتاج إعادة تسجيل الدخول"
    elif q_paused and pending_q > 0:
        dr_code = "paused"
        dr_perm = "متوقف مؤقتًا"
    elif int(qs.get("activeCount") or 0) > 0:
        dr_code = "syncing"
        dr_perm = "صلاحية drive.file مفعّلة"
    elif d_cache["hasDriveFile"]:
        dr_code = "attention" if failed_q > 0 else "connected_ready"
        dr_perm = "صلاحية drive.file متحقّق منها ✓"
    elif waiting_perm > 0 or auth_st["drivePermissionState"] == "missing_permissions":
        dr_code = "missing_permissions"
        dr_perm = "تنقص صلاحية drive.file"
    elif auth_st["drivePermissionState"] == "session_expired":
        dr_code = "needs_reauth"
        dr_perm = "انتهت جلسة Google Drive"
    else:
        dr_code = "missing_permissions"
        dr_perm = "يلزم تأكيد صلاحية drive.file قبل الرفع"

    drive_card = {
        "id": "google_drive",
        "name": "Google Drive",
        "statusCode": dr_code,
        "statusLabel": _STATUS_LABELS[dr_code],
        "account": email or ("حساب Google" if has_creds else ""),
        "permissionStatus": dr_perm,
        "grantedScopes": d_cache["scopes"] or auth_st["driveScopes"],
        "lastVerifiedAt": d_cache["verifiedAt"] or auth_st["driveVerifiedAt"],
        "lastSyncAt": str(s.get("lastCloudSyncAt") or ""),
        "pendingCount": waiting_perm + pending_q,
        "failedCount": failed_q,
        "warning": auth_st["lastDriveError"] if dr_code in ("missing_permissions", "needs_reauth") else (f"يوجد {failed_q} ملفًا فشل رفعه ويحتاج مراجعة" if failed_q > 0 else ""),
        "actions": [
            {"id": "grantDrive", "label": "منح الصلاحيات واستكمال الرفع" if waiting_perm > 0 else "منح صلاحية Google Drive", "primary": dr_code in ("missing_permissions", "needs_reauth")},
            {"id": "testDrive", "label": "اختبار الاتصال"},
            {"id": "syncDrive", "label": "مزامنة الآن"},
            {"id": "switchAccount", "label": "تبديل الحساب"},
        ] + ([{"id": "disconnectAccount", "label": "فصل الحساب", "danger": True}] if has_creds else []),
    }

    # --- Microsoft Teams Card ---
    ts = teams_stats or {}
    ext_ready = bool(ts.get("extensionReady", False))
    last_teams = str(ts.get("lastSyncAt") or s.get("lastExtensionSyncAt") or "")
    teams_courses = int(ts.get("teamsCoursesCount") or 0)
    teams_links = int(ts.get("teamsLinksCount") or 0)
    if ext_ready and (last_teams or teams_courses > 0):
        tm_code = "connected_ready"
    elif ext_ready:
        tm_code = "attention"
    else:
        tm_code = "disconnected"
    teams_card = {
        "id": "microsoft_teams",
        "name": "Microsoft Teams",
        "statusCode": tm_code,
        "statusLabel": _STATUS_LABELS[tm_code] if tm_code != "attention" else "جاهز — بانتظار أول مزامنة أو استيراد",
        "account": f"{teams_courses} مادة مرتبطة" if teams_courses else "",
        "permissionStatus": "قراءة عبر الإضافة أو استيراد General",
        "lastVerifiedAt": last_teams,
        "lastSyncAt": last_teams,
        "pendingCount": 0,
        "failedCount": 0,
        "warning": (f"{teams_links} مورد عبارة عن روابط Teams فقط (لا تُرفع تلقائياً إلى Drive)." if teams_links > 0 else ""),
        "actions": [
            {"id": "openImportGeneral", "label": "استيراد مجلد General", "primary": True},
            {"id": "openLegacyCatalog", "label": "إعدادات OneDrive والإضافة"},
        ],
    }

    # --- Mobile Website (Firebase Hosting) Card ---
    chk = web_version_check or {}
    hosting_url = str(chk.get("hostingUrl") or s.get("firebaseHostingUrl") or "").strip()
    if not hosting_url:
        mw_code = "disconnected"
    elif chk.get("status") == "error":
        mw_code = "attention"
    elif chk.get("status") == "outdated":
        mw_code = "attention"
    elif chk.get("status") == "up_to_date":
        mw_code = "connected_ready"
    else:
        mw_code = "connected_ready" if has_creds else "disconnected"
    mw_warn = ""
    if chk.get("status") == "outdated":
        mw_warn = f"نسخة الموبايل ({(chk.get('web') or {}).get('build') or 'قديمة'}) تحتاج نشر أحدث إصدار."
    elif chk.get("status") == "error":
        mw_warn = str(chk.get("error") or "تعذر فحص حالة موقع الموبايل.")
    mobile_card = {
        "id": "mobile_website",
        "name": "موقع الموبايل (Firebase)",
        "statusCode": mw_code,
        "statusLabel": _STATUS_LABELS[mw_code],
        "account": hosting_url.replace("https://", "") if hosting_url else "",
        "permissionStatus": "يتطلب حساب مالك مشروع Firebase للنشر",
        "lastVerifiedAt": str(chk.get("checkedAt") or ""),
        "lastSyncAt": str(s.get("lastWebDeployAt") or ""),
        "pendingCount": 1 if chk.get("status") == "outdated" else 0,
        "failedCount": 1 if chk.get("status") == "error" else 0,
        "warning": mw_warn,
        "actions": [
            {"id": "deployWeb", "label": "تحديث موقع الموبايل", "primary": chk.get("status") == "outdated"},
            {"id": "checkMobileWeb", "label": "اختبار الاتصال"},
            {"id": "pushCloudAll", "label": "نشر الكتالوج للسحابة"},
        ],
    }

    return [drive_card, teams_card, mobile_card]
