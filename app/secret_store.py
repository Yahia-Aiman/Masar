#!/usr/bin/env python3
"""
Masar Secret Store & Sanitization (stdlib-only)
- Encrypts sensitive credentials at rest on Windows using native DPAPI
  (CryptProtectData / CryptUnprotectData, user-scoped, CRYPTPROTECT_UI_FORBIDDEN)
  encoded as `dpapi:v1:<base64>`.
- Transparently reads legacy plaintext secrets for 100% backward compatibility.
- Centralized scrubbing for logs, error payloads, activity events, and support reports.
"""

import base64
import ctypes
import os
import re
import sys

DPAPI_PREFIX = "dpapi:v1:"
CRYPTPROTECT_UI_FORBIDDEN = 0x1

SECRET_SETTING_KEYS = (
    "firebaseRefreshToken",
    "supabaseRefreshToken",
    "cloudflareApiToken",
    "geminiApiKey",
    "telegramBotToken",
    "syncToken",
)

REDACTED_KEYS_FOR_EXPORT = frozenset((
    "firebaseRefreshToken",
    "supabaseRefreshToken",
    "cloudflareApiToken",
    "geminiApiKey",
    "telegramBotToken",
    "syncToken",
    "adminPasscodeHash",
    "driveAccessToken",
    "hostingAccessToken",
    "accessToken",
    "idToken",
    "refreshToken",
    "password",
    "passcode",
    "authorization",
    "codeVerifier",
    "code_verifier",
    "client_secret",
    "clientSecret",
))

_IS_WINDOWS = sys.platform == "win32" or os.name == "nt"

if _IS_WINDOWS:
    from ctypes import wintypes

    class _DATA_BLOB(ctypes.Structure):
        _fields_ = [
            ("cbData", wintypes.DWORD),
            ("pbData", ctypes.POINTER(ctypes.c_char)),
        ]

    try:
        _c32 = ctypes.windll.crypt32
        _k32 = ctypes.windll.kernel32
        _c32.CryptProtectData.argtypes = [
            ctypes.POINTER(_DATA_BLOB), wintypes.LPCWSTR, ctypes.POINTER(_DATA_BLOB),
            ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(_DATA_BLOB),
        ]
        _c32.CryptProtectData.restype = wintypes.BOOL
        _c32.CryptUnprotectData.argtypes = [
            ctypes.POINTER(_DATA_BLOB), ctypes.POINTER(wintypes.LPWSTR), ctypes.POINTER(_DATA_BLOB),
            ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(_DATA_BLOB),
        ]
        _c32.CryptUnprotectData.restype = wintypes.BOOL
        _k32.LocalFree.argtypes = [ctypes.c_void_p]
        _k32.LocalFree.restype = ctypes.c_void_p
    except Exception:
        pass


def _dpapi_available() -> bool:
    if not _IS_WINDOWS:
        return False
    try:
        return hasattr(ctypes, "windll") and hasattr(ctypes.windll, "crypt32")
    except Exception:
        return False


def _dpapi_encrypt_bytes(raw: bytes) -> bytes:
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    buf_in = ctypes.create_string_buffer(raw, len(raw))
    blob_in = _DATA_BLOB(len(raw), ctypes.cast(buf_in, ctypes.POINTER(ctypes.c_char)))
    blob_out = _DATA_BLOB()
    ok = crypt32.CryptProtectData(
        ctypes.byref(blob_in),
        None,
        None,
        None,
        None,
        CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(blob_out),
    )
    if not ok:
        raise OSError("Windows DPAPI CryptProtectData failed")
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        kernel32.LocalFree(blob_out.pbData)


def _dpapi_decrypt_bytes(cipher: bytes) -> bytes:
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    buf_in = ctypes.create_string_buffer(cipher, len(cipher))
    blob_in = _DATA_BLOB(len(cipher), ctypes.cast(buf_in, ctypes.POINTER(ctypes.c_char)))
    blob_out = _DATA_BLOB()
    ok = crypt32.CryptUnprotectData(
        ctypes.byref(blob_in),
        None,
        None,
        None,
        None,
        CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(blob_out),
    )
    if not ok:
        raise OSError("Windows DPAPI CryptUnprotectData failed")
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        kernel32.LocalFree(blob_out.pbData)


def is_dpapi_supported() -> bool:
    """Returns True if Windows DPAPI encryption is usable in the current runtime."""
    return _dpapi_available()


def is_protected(value: str) -> bool:
    return isinstance(value, str) and value.startswith(DPAPI_PREFIX)


def protect_secret(value: str) -> str:
    """
    Encrypts a plaintext secret with Windows DPAPI (`dpapi:v1:<base64>`).
    Returns already-protected values unchanged; falls back safely on non-Windows.
    """
    if not isinstance(value, str):
        return ""
    if not value or is_protected(value):
        return value
    if not _dpapi_available():
        return value
    try:
        enc = _dpapi_encrypt_bytes(value.encode("utf-8"))
        return DPAPI_PREFIX + base64.b64encode(enc).decode("ascii")
    except Exception:
        return value


def unprotect_secret(value: str) -> str:
    """
    Decrypts a `dpapi:v1:` secret back to plaintext in memory.
    Legacy plaintext values are returned as-is for backward compatibility.
    Returns empty string if a DPAPI blob cannot be decrypted (e.g. different OS user).
    """
    if not isinstance(value, str):
        return ""
    if not value:
        return ""
    if not is_protected(value):
        return value
    if not _dpapi_available():
        return ""
    try:
        b64 = value[len(DPAPI_PREFIX):].strip()
        raw = base64.b64decode(b64.encode("ascii"))
        return _dpapi_decrypt_bytes(raw).decode("utf-8")
    except Exception:
        return ""


def encrypt_db_copy_for_disk(db: dict) -> dict:
    """
    Returns a shallow copy of `db` with sensitive `settings` fields DPAPI-encrypted
    for disk persistence WITHOUT mutating the in-memory `db` object.
    """
    if not isinstance(db, dict):
        return {}
    out = dict(db)
    raw_settings = db.get("settings")
    if isinstance(raw_settings, dict):
        s_copy = dict(raw_settings)
        for key in SECRET_SETTING_KEYS:
            val = s_copy.get(key)
            if isinstance(val, str) and val and not is_protected(val):
                s_copy[key] = protect_secret(val)
        out["settings"] = s_copy
    return out


def decrypt_db_secrets_inplace(db: dict) -> dict:
    """Transparently decrypts DPAPI-protected secret fields inside `db['settings']`."""
    if not isinstance(db, dict):
        return db
    raw_settings = db.get("settings")
    if isinstance(raw_settings, dict):
        for key in SECRET_SETTING_KEYS:
            val = raw_settings.get(key)
            if isinstance(val, str) and is_protected(val):
                raw_settings[key] = unprotect_secret(val)
    return db


def strip_secrets_from_settings(settings: dict) -> dict:
    """Returns a copy of settings with all sensitive credentials removed (for portable backups)."""
    if not isinstance(settings, dict):
        return {}
    out = {}
    for k, v in settings.items():
        if k in REDACTED_KEYS_FOR_EXPORT or k in SECRET_SETTING_KEYS:
            continue
        out[k] = v
    return out


_SCRUB_PATTERNS = (
    (re.compile(r"/bot[0-9]{6,}:[A-Za-z0-9_\-]+"), "/bot[REDACTED]"),
    (re.compile(r"(Bearer\s+)[A-Za-z0-9\-._~+/=]{12,}", re.I), r"\1[REDACTED]"),
    (re.compile(r"([?&](?:key|apikey|token|access_token|refresh_token|id_token|code|state|session)=)[A-Za-z0-9_\-\.%]+", re.I), r"\1[REDACTED]"),
    (re.compile(r"\bAIza[0-9A-Za-z_\-]{25,}\b"), "AIza[REDACTED]"),
    (re.compile(r"\bya29\.[0-9A-Za-z_\-\.]{16,}\b"), "ya29.[REDACTED]"),
    (re.compile(r"\b1//[0-9A-Za-z_\-]{20,}\b"), "1//[REDACTED]"),
    (re.compile(r"\bmsr_[a-f0-9]{16,}\b", re.I), "msr_[REDACTED]"),
    (re.compile(r"\badm_[A-Za-z0-9_\-\.]{12,}\b"), "adm_[REDACTED]"),
    (re.compile(r"dpapi:v1:[A-Za-z0-9+/=]{16,}"), "dpapi:v1:[REDACTED]"),
    (re.compile(r"((?:refresh_?token|access_?token|id_?token|passcode|password|api_?key|bot_?token|sync_?token|secret)\s*[\"']?\s*[:=]\s*[\"']?)([^\"'\s&,}]{8,})", re.I), r"\1[REDACTED]"),
)


def scrub_sensitive_text(text: str, max_len: int = 800) -> str:
    """Removes tokens, keys, passwords, and DPAPI blobs from any log/error string."""
    s = str(text or "")
    if not s:
        return ""
    for pat, repl in _SCRUB_PATTERNS:
        s = pat.sub(repl, s)
    return s[:max_len]


def sanitize_export_dict(obj, depth: int = 0):
    """Recursively scrubs secrets from a dict/list before exporting logs or diagnostics."""
    if depth > 8:
        return "[TRUNCATED]"
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            ks = str(k)
            low = ks.lower().replace("-", "_")
            if ks in REDACTED_KEYS_FOR_EXPORT or low in (
                "authorization", "cookie", "set_cookie",
                "x_masar_session", "x_masar_admin_token", "x_masar_admin_passcode",
            ):
                continue
            if any(tok in low for tok in (
                "refreshtoken", "refresh_token", "accesstoken", "access_token",
                "idtoken", "id_token", "passcodehash", "passcode_hash",
                "clientsecret", "client_secret", "bottoken", "bot_token",
                "synctoken", "sync_token", "geminiapikey", "gemini_api_key",
                "api_key", "apikey",
            )):
                continue
            out[ks] = sanitize_export_dict(v, depth + 1)
        return out
    if isinstance(obj, list):
        return [sanitize_export_dict(x, depth + 1) for x in obj[:500]]
    if isinstance(obj, str):
        return scrub_sensitive_text(obj, max_len=1200)
    return obj
