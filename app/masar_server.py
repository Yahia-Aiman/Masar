#!/usr/bin/env python3
"""
Masar Desktop Backend Server (مسار)
Zero-dependency Python 3 stdlib local server:
- Atomic local JSON persistence (data/masar_db.json)
- Local file attachment storage & native Windows open (os.startfile)
- Fixed multi-stage reminder engine + Windows System Tray notification queue
- Optional Telegram Bot & Gemini 2.5 Flash extraction + Smart Offline AR/EN parser
- Collision-free Time-Blocking & Task Deduplication
- Full JSON Backup/Restore & .ics Calendar export
- Windows Startup & Desktop Shortcut helpers
"""

import base64
import copy
import datetime
import hashlib
import html
import io
import json
import logging
from logging.handlers import RotatingFileHandler
import math
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import activity_engine  # noqa: E402
import admin_studio_engine  # noqa: E402
import auth_manager  # noqa: E402
import backup_engine  # noqa: E402
import catalog_engine  # noqa: E402
import cloud_backend  # noqa: E402
import cloud_storage_engine  # noqa: E402
import cloudflare_pages_deploy  # noqa: E402
import error_engine  # noqa: E402
import extension_builder  # noqa: E402
import firebase_hosting_deploy  # noqa: E402
import firebase_sync  # noqa: E402
import supabase_sync  # noqa: E402
import gdrive_catalog_mirror  # noqa: E402
import health_engine  # noqa: E402
import pdf_library  # noqa: E402
import pdf_schedule_parser  # noqa: E402
import release_builder  # noqa: E402
import secret_store  # noqa: E402
import sync_queue_engine  # noqa: E402
import grades_engine
import grading_leaderboard_engine  # noqa: E402
try:
    import masar_ai_guardian
except Exception:
    masar_ai_guardian = None  # noqa: E402
import onedrive_watcher  # noqa: E402
import sync_engine  # noqa: E402

PORT = int(os.environ.get("MASAR_PORT", "47821"))
HOST = "127.0.0.1"

APP_DIR = Path(__file__).resolve().parent
ROOT_DIR = APP_DIR.parent
UI_DIR = APP_DIR / "ui"
ASSETS_DIR = APP_DIR / "assets"
EXTENSION_DIR = ROOT_DIR / "extension"
MOBILE_DIR = ROOT_DIR / "mobile"
DATA_DIR = ROOT_DIR / "data"
FILES_DIR = DATA_DIR / "files"
PDFS_DIR = DATA_DIR / "pdfs"
PDF_TEXT_DIR = DATA_DIR / "pdf_text"
BACKUPS_DIR = DATA_DIR / "backups"
DB_PATH = DATA_DIR / "masar_db.json"

DATA_DIR.mkdir(parents=True, exist_ok=True)
FILES_DIR.mkdir(parents=True, exist_ok=True)
PDFS_DIR.mkdir(parents=True, exist_ok=True)
PDF_TEXT_DIR.mkdir(parents=True, exist_ok=True)
BACKUPS_DIR.mkdir(parents=True, exist_ok=True)

DB_LOCK = threading.RLock()
PDF_UPLOAD_LOCK = threading.Lock()
NOTIF_LOCK = threading.Lock()
CLOUD_SYNC_LOCK = threading.Lock()
CLOUD_SYNC_EVENT = threading.Event()
SYNC_QUEUE_EVENT = threading.Event()
WEB_DEPLOY_LOCK = threading.Lock()
HOSTING_OAUTH_TOKEN = {"token": "", "expiresAt": 0.0}
LAST_WEB_VERSION_CHECK = {}
LAST_HEALTH_RESULT = {}
PENDING_TRAY_NOTIFICATIONS = []
PENDING_UI_NOTIFICATIONS = []
SERVER_INSTANCE = None
SYNC_VERSION = 1
DB_MUTATION_SEQ = 0
ADMIN_SIGNING_SECRET = str(os.environ.get("MASAR_ADMIN_SIGNING_SECRET") or "").strip() or secrets.token_hex(32)
_ADMIN_LOGIN_FAILURES = {}
_ADMIN_AUTH_LOCK = threading.Lock()
_GRADE_PARSE_SEM = threading.Semaphore(2)
_PROFILE_ID_CHANGES = {}
_PROFILE_RL_LOCK = threading.Lock()
MAX_STORED_GRADE_SHEETS = 200

LOG_FILE = DATA_DIR / "masar.log"
_LOG_HANDLER = RotatingFileHandler(LOG_FILE, maxBytes=1_000_000, backupCount=3, encoding="utf-8")
_LOG_HANDLER.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
LOGGER = logging.getLogger("masar")
LOGGER.setLevel(logging.INFO)
if not LOGGER.handlers:
    LOGGER.addHandler(_LOG_HANDLER)

COURSE_COLORS = [
    "#c099ff",  # Computer Systems (Violet)
    "#86adff",  # Linear Algebra (Periwinkle)
    "#59daba",  # Programming I (Mint)
    "#ffb575",  # Data Science (Amber)
    "#eb91ce",  # Discrete Math (Pink)
    "#66cced",  # Technical Writing (Sky)
]

COURSE_ICONS = ["computer", "matrix", "code", "chart", "network", "file"]

VALID_TASK_TYPES = ("assignment", "exam", "quiz", "announcement", "project", "material", "grade", "wa_notice")


def default_reminder_rules() -> dict:
    """User-customizable multi-stage reminder cadence (synced PC <-> Mobile)."""
    return {
        "enabled": True,
        "stages": [
            {"id": "st_week", "label": "خلال أسبوع من الموعد", "withinDays": 7, "everyHours": 24, "enabled": True},
            {"id": "st_2days", "label": "قبل الموعد بيومين", "withinDays": 2, "everyHours": 12, "enabled": True},
            {"id": "st_sameday", "label": "في نفس اليوم (آخر 24 ساعة)", "withinDays": 1, "everyHours": 2, "enabled": True},
        ],
        "finalMinutes": [60, 15, 0],
    }


def utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def iso_now() -> str:
    return utc_now().isoformat().replace("+00:00", "Z")


def parse_iso(value: str):
    if not value or not isinstance(value, str):
        return None
    s = value.strip()
    if not s:
        return None
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.astimezone()
        return dt.astimezone(datetime.timezone.utc)
    except Exception:
        return None


def safe_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


SESSION_TOKEN = secrets.token_hex(24)
CSRF_TOKEN = secrets.token_hex(24)
SESSION_COOKIE_NAME = "masar_sid"
ADMIN_COOKIE_NAME = "masar_adm"
_DUMMY_PASSCODE_HASH = catalog_engine.hash_admin_passcode("MasarTimingGuard!99887766")

ALLOWED_UPLOAD_EXTS = {
    ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif",
    ".mp4", ".webm",
    ".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls",
    ".csv", ".txt", ".zip",
}

SAFE_INLINE_MIMES = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "video/mp4",
    "video/webm",
    "text/plain",
}

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def is_allowed_host(host_header: str) -> bool:
    h = str(host_header or "").strip().lower()
    return h in (f"{HOST}:{PORT}", f"localhost:{PORT}", f"127.0.0.1:{PORT}")


def _parse_cookie_header(cookie_header: str) -> dict:
    out = {}
    for chunk in str(cookie_header or "").split(";"):
        if "=" not in chunk:
            continue
        k, v = chunk.split("=", 1)
        ck = k.strip()
        if ck:
            out[ck] = v.strip()
    return out


def _build_strict_cookie(name: str, value: str, max_age: int = None) -> str:
    parts = [f"{name}={value}", "HttpOnly", "SameSite=Strict", "Path=/"]
    if max_age is not None:
        parts.append(f"Max-Age={int(max_age)}")
    return "; ".join(parts)


def is_authorized_api_request(method: str, path: str, headers: dict, query_params: dict) -> bool:
    """
    Enforces localhost API protection:
    - Native Masar.exe tray (no Origin AND no Sec-Fetch-Site) allowed ONLY on 3 minimal routes.
    - Extension Bearer routes validate their own syncToken in handler.
    - Rejects cross-site Sec-Fetch-Site and mismatched Origin/Referer on all other routes.
    - Requires per-process SESSION_TOKEN via X-Masar-Session or ?token=, OR HttpOnly SameSite=Strict
      `masar_sid` cookie paired with matching X-Masar-CSRF header on state-changing requests.
    """
    lower_hdrs = {str(k).lower(): str(v) for k, v in (headers or {}).items()}
    origin = lower_hdrs.get("origin", "").strip()
    referer = lower_hdrs.get("referer", "").strip()
    sfs = lower_hdrs.get("sec-fetch-site", "").strip().lower()
    is_native_no_browser = (not origin) and (not sfs)
    is_state_changing = str(method or "GET").upper() in ("POST", "PUT", "DELETE", "PATCH")
    allowed_local_origins = (f"http://{HOST}:{PORT}", f"http://localhost:{PORT}")

    if path == "/api/health" and method == "GET" and is_native_no_browser:
        return True
    if path == "/api/desktop/notifications" and method == "GET" and is_native_no_browser:
        consumer = ((query_params or {}).get("consumer") or ["tray"])[0]
        if consumer == "tray":
            return True
    if path == "/api/system/shutdown" and method == "POST" and is_native_no_browser:
        return True
    if path in (
        "/api/sync/config",
        "/api/sync/ingest",
        "/api/sync/files/missing",
        "/api/sync/files/upload",
        "/api/sync/review-summary",
        "/api/catalog",
        "/api/catalog/import-from-extension",
        "/api/sync/ai-verify",
        "/api/sync/ai-diagnose-download",
        "/api/sync/ai-report",
    ):
        return True
    if sfs == "cross-site":
        return False
    if origin and origin not in allowed_local_origins:
        if not (
            origin.startswith("chrome-extension://")
            or origin.startswith("edge-extension://")
            or origin.startswith("moz-extension://")
            or origin.startswith("extension://")
        ):
            return False
    if is_state_changing and referer and not origin:
        ref_ok = any(referer.startswith(ao + "/") or referer == ao for ao in allowed_local_origins)
        if not ref_ok:
            return False
    hdr_tok = lower_hdrs.get("x-masar-session", "").strip()
    qs_tok = ((query_params or {}).get("token") or [""])[0].strip()
    cand = hdr_tok or qs_tok
    if cand and secrets.compare_digest(cand, SESSION_TOKEN):
        csrf_hdr = lower_hdrs.get("x-masar-csrf", "").strip()
        if csrf_hdr and not secrets.compare_digest(csrf_hdr, CSRF_TOKEN):
            return False
        return True
    cookies = _parse_cookie_header(lower_hdrs.get("cookie", ""))
    cookie_sid = cookies.get(SESSION_COOKIE_NAME, "")
    if cookie_sid and secrets.compare_digest(cookie_sid, SESSION_TOKEN):
        if is_state_changing:
            csrf_hdr = lower_hdrs.get("x-masar-csrf", "").strip()
            return bool(csrf_hdr and secrets.compare_digest(csrf_hdr, CSRF_TOKEN))
        return True
    return False


def redact_settings_for_client(settings: dict) -> dict:
    s = dict(settings or {})
    gem = str(s.get("geminiApiKey") or "").strip()
    tg = str(s.get("telegramBotToken") or "").strip()
    rt = str(s.get("firebaseRefreshToken") or "").strip()
    s["hasGeminiApiKey"] = bool(gem)
    s["hasTelegramBotToken"] = bool(tg)
    s["hasAdminPasscode"] = bool(
        str(s.get("adminPasscodeHash") or "").strip() or _get_env_admin_passcode()
    )
    s["hasAdminUsername"] = bool(str(s.get("adminUsername") or "").strip())
    s["requireClaimCode"] = bool(s.get("requireClaimCode", False))
    s["adminUsername"] = ""
    s["cloudAdminEmail"] = ""
    s["cloudAdminUid"] = ""
    s["adminUids"] = []
    s["adminTokenEpoch"] = 0
    s["cloudConnected"] = bool(
        s.get("firebaseUid") and rt and (s.get("firebaseConfig") or {}).get("projectId")
    )
    s["driveShareMode"] = "private" if s.get("driveShareMode") == "private" else "anyone_with_link"
    s["dpapiProtected"] = secret_store.is_dpapi_supported()
    s["geminiApiKey"] = ""
    s["telegramBotToken"] = ""
    s["firebaseRefreshToken"] = ""
    s["syncToken"] = ""
    s["adminPasscodeHash"] = ""
    return s


def _get_env_admin_passcode() -> str:
    return str(os.environ.get("MASAR_ADMIN_PASSCODE") or "").strip()


def _is_admin_passcode_configured(db: dict) -> bool:
    settings = (db or {}).get("settings") or {}
    return bool(_get_env_admin_passcode() or str(settings.get("adminPasscodeHash") or "").strip())


def _verify_submitted_admin_passcode(db: dict, passcode: str) -> bool:
    env_pass = _get_env_admin_passcode()
    if env_pass:
        return catalog_engine.verify_constant_time_secret(passcode, env_pass)
    stored_hash = str(((db or {}).get("settings") or {}).get("adminPasscodeHash") or "").strip()
    if not stored_hash:
        return False
    return catalog_engine.verify_admin_passcode(passcode, stored_hash)


def _normalize_admin_username(raw: str) -> str:
    return catalog_engine.normalize_admin_username(raw)


def _get_admin_token_epoch(db: dict) -> int:
    try:
        return max(1, int(((db or {}).get("settings") or {}).get("adminTokenEpoch") or 1))
    except (TypeError, ValueError):
        return 1


def _rotate_admin_sessions(db: dict) -> int:
    """Increments adminTokenEpoch and rotates in-memory signing secret (unless env-managed)."""
    global ADMIN_SIGNING_SECRET
    s_adm = db.setdefault("settings", {})
    next_ep = _get_admin_token_epoch(db) + 1
    s_adm["adminTokenEpoch"] = next_ep
    if not str(os.environ.get("MASAR_ADMIN_SIGNING_SECRET") or "").strip():
        ADMIN_SIGNING_SECRET = secrets.token_hex(32)
    return next_ep


def _verify_admin_passcode_rate_limited(client_ip: str, db: dict, passcode: str, username: str = "") -> tuple:
    """
    Atomically enforces per-(IP + username) exponential backoff and 10-failure lockout
    (prevents global self-DoS). Uses constant-time comparison + dummy scrypt hash
    verification for nonexistent usernames to prevent timing side channels.
    Returns (ok: bool, rate_limited: bool).
    """
    ip = str(client_ip or "local")
    norm_u = str(username or "").strip().lower()[:64] or "__default__"
    bucket_key = f"{ip}|{norm_u}"
    now_ms = time.time() * 1000.0
    with _ADMIN_AUTH_LOCK:
        expired = [k for k, v in _ADMIN_LOGIN_FAILURES.items() if (v or {}).get("resetAt", 0) <= now_ms]
        for k in expired:
            _ADMIN_LOGIN_FAILURES.pop(k, None)
        rec = _ADMIN_LOGIN_FAILURES.get(bucket_key)
        if rec:
            if rec["count"] >= 10:
                return False, True
            if float(rec.get("lockedUntil") or 0) > now_ms:
                return False, True
        next_count = (rec["count"] + 1) if rec else 1
        backoff_ms = 0.0
        if next_count >= 5:
            backoff_ms = min(900_000.0, 15_000.0 * (2 ** (next_count - 5)))
        _ADMIN_LOGIN_FAILURES[bucket_key] = {
            "count": next_count,
            "lockedUntil": now_ms + backoff_ms,
            "resetAt": now_ms + 15 * 60 * 1000.0,
        }

    stored_user = str(((db or {}).get("settings") or {}).get("adminUsername") or "").strip().lower()
    user_ok = True
    if stored_user and not _get_env_admin_passcode():
        submitted_user = str(username or "").strip().lower()
        user_ok = bool(submitted_user and catalog_engine.verify_constant_time_secret(submitted_user, stored_user))

    # Always execute scrypt verification even if username is wrong/missing (constant-time defense)
    env_pass = _get_env_admin_passcode()
    if env_pass:
        pass_ok = bool(passcode and catalog_engine.verify_constant_time_secret(passcode, env_pass))
    else:
        stored_hash = str(((db or {}).get("settings") or {}).get("adminPasscodeHash") or "").strip()
        target_hash = stored_hash if (user_ok and stored_hash) else _DUMMY_PASSCODE_HASH
        verified = catalog_engine.verify_admin_passcode(passcode, target_hash)
        pass_ok = bool(user_ok and stored_hash and passcode and verified)

    if pass_ok:
        with _ADMIN_AUTH_LOCK:
            _ADMIN_LOGIN_FAILURES.pop(bucket_key, None)
        return True, False
    return False, False


def _is_request_admin_authenticated(headers, db: dict, client_ip: str = "local") -> tuple:
    """Returns (authenticated: bool, rate_limited: bool)."""
    lower = {str(k).lower(): str(v) for k, v in (headers or {}).items()}
    expected_ep = _get_admin_token_epoch(db)
    tok = lower.get("x-masar-admin-token", "").strip()
    if not tok:
        auth = lower.get("authorization", "")
        if auth.lower().startswith("bearer adm_"):
            tok = auth[7:].strip()
    if not tok:
        cookies = _parse_cookie_header(lower.get("cookie", ""))
        tok = cookies.get(ADMIN_COOKIE_NAME, "").strip()
    if tok and catalog_engine.verify_admin_token(tok, ADMIN_SIGNING_SECRET, expected_epoch=expected_ep):
        return True, False
    header_pass = lower.get("x-masar-admin-passcode", "").strip()
    if header_pass and _is_admin_passcode_configured(db):
        return _verify_admin_passcode_rate_limited(client_ip, db, header_pass)
    return False, False


def _check_admin_auth(headers, db: dict, client_ip: str = "local") -> tuple:
    if not _is_admin_passcode_configured(db):
        return False, 403, {"error": "لم يتم إعداد كلمة مرور الأدمن بعد", "needsAdminSetup": True}
    ok_adm, rate_limited = _is_request_admin_authenticated(headers, db, client_ip)
    if rate_limited:
        return False, 429, {"error": "محاولات كثيرة خاطئة — حاول مرة أخرى بعد دقائق.", "adminLocked": True}
    if not ok_adm:
        return False, 401, {"error": "مطلوب تسجيل دخول الأدمن لتعديل الكتالوج المركزي", "adminLocked": True}
    return True, 200, {}


def _save_uploaded_base64_file(file_name: str, b64: str, save_now: bool = True) -> tuple:
    """Validates and saves (or SHA-256 deduplicates) a base64 upload into FILES_DIR and DB['filesMeta']."""
    clean_name = str(file_name or "file.pdf").strip()[:160]
    b64_clean = str(b64 or "").strip()
    if not b64_clean or len(b64_clean) > 36_000_000:
        return False, "File must be between 1 byte and 25 MB"
    try:
        raw_bytes = base64.b64decode(b64_clean, validate=True)
    except Exception:
        return False, "Invalid file data"
    if not raw_bytes or len(raw_bytes) > 25 * 1024 * 1024:
        return False, "File must be between 1 byte and 25 MB"
    ext = Path(clean_name).suffix.lower()[:12]
    if not is_allowed_upload_filename(clean_name):
        return False, f"نوع الملف غير مسموح به لأسباب أمنية ({ext or 'unknown'})"
    if ext == ".pdf" and not raw_bytes.startswith(b"%PDF"):
        return False, "محتوى الملف لا يطابق صيغة PDF"
    digest = hashlib.sha256(raw_bytes).hexdigest()
    with DB_LOCK:
        for existing_meta in (DB.get("filesMeta") or {}).values():
            if (
                isinstance(existing_meta, dict)
                and existing_meta.get("sha256") == digest
                and existing_meta.get("originalName") == clean_name
                and safe_resolve_stored_file(existing_meta.get("storedFileName") or "") is not None
            ):
                return True, dict(existing_meta)
    mime_type = mimetypes.guess_type(f"file{ext}")[0] or "application/octet-stream"
    fid = f"f_{secrets.token_hex(10)}"
    stored = f"{fid}{ext}"
    (FILES_DIR / stored).write_bytes(raw_bytes)
    meta = {
        "id": fid,
        "originalName": clean_name,
        "mimeType": mime_type,
        "sizeBytes": len(raw_bytes),
        "storedFileName": stored,
        "sha256": digest,
        "uploadedAt": iso_now(),
    }
    with DB_LOCK:
        DB["filesMeta"][fid] = meta
        if save_now:
            save_db(DB)
    return True, meta


def is_allowed_upload_filename(file_name: str) -> bool:
    ext = Path(str(file_name or "")).suffix.lower()
    return ext in ALLOWED_UPLOAD_EXTS


def is_safe_inline_mime(mime_type: str) -> bool:
    base = str(mime_type or "").split(";", 1)[0].strip().lower()
    return base in SAFE_INLINE_MIMES


def safe_resolve_stored_file(stored_name: str, files_dir: Path = None):
    name = str(stored_name or "").strip()
    if not name or "\\" in name or "/" in name or Path(name).name != name:
        return None
    root = (files_dir or FILES_DIR).resolve()
    cand = (root / name).resolve()
    if not cand.is_relative_to(root) or not cand.exists() or not cand.is_file():
        return None
    return cand


def sanitize_hex_color(raw_color: str, default: str = "#5b6bf0") -> str:
    val = str(raw_color or "").strip()
    return val if HEX_COLOR_RE.match(val) else default


def is_valid_hosting_url(raw_url: str) -> bool:
    u = str(raw_url or "").strip()
    if not u:
        return True
    try:
        p = urlparse(u)
        return p.scheme == "https" and bool(p.hostname) and "." in p.hostname
    except Exception:
        return False


def sanitize_url(raw: str) -> str:
    if not isinstance(raw, str):
        return ""
    u = raw.strip()
    if catalog_engine.SAFE_LOCAL_FILE_URL_RE.match(u):
        return u
    if u.startswith("http://") or u.startswith("https://"):
        try:
            parsed = urlparse(u)
            if parsed.netloc and not parsed.username and not parsed.password:
                return u[:1024]
        except Exception:
            return ""
    return ""


def get_default_cloud_bundle() -> dict:
    return release_builder.load_default_cloud_config(APP_DIR, MOBILE_DIR)


def is_friend_distribution() -> bool:
    return get_default_cloud_bundle().get("distributionMode") == "friend"


def open_path_in_os(target_path: Path) -> bool:
    """Opens a file or folder safely across Windows, Linux, and macOS."""
    p_str = str(target_path)
    try:
        if os.name == "nt":
            os.startfile(p_str)
            return True
        opener = "xdg-open" if sys.platform.startswith("linux") else ("open" if sys.platform == "darwin" else "")
        opener_bin = shutil.which(opener) if opener else None
        if not opener_bin:
            return False
        resolved_p = os.path.realpath(p_str)
        proc = subprocess.Popen(
            [opener_bin, resolved_p],
            shell=False,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        threading.Thread(target=proc.wait, daemon=True).start()
        return True
    except OSError as exc:
        LOGGER.warning("open_path_in_os failed for %s: %s", p_str, exc)
        return False


def detect_installed_browsers() -> dict:
    """Detects installed Edge/Chrome executables on Windows and Linux using fixed allowlists."""
    found = {}
    if os.name == "nt":
        pf = os.environ.get("ProgramFiles", r"C:\Program Files")
        pf86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
        local_app = os.environ.get("LocalAppData", "")
        roots = [r for r in (pf86, pf, local_app) if r]
        specs = (
            ("edge", r"Microsoft\Edge\Application\msedge.exe"),
            ("chrome", r"Google\Chrome\Application\chrome.exe"),
        )
        for key, rel in specs:
            for base in roots:
                cand = Path(base) / rel
                if cand.exists() and cand.is_file():
                    found[key] = str(cand)
                    break
        return found
    if sys.platform.startswith("linux"):
        linux_specs = (
            ("chrome", ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser")),
            ("edge", ("microsoft-edge", "microsoft-edge-stable")),
        )
        for key, bins in linux_specs:
            for bname in bins:
                resolved = shutil.which(bname)
                if resolved:
                    found[key] = resolved
                    break
    return found


def get_friends_release_zip_path() -> Path:
    ver = str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("version") or "4.0.0").strip()
    safe_ver = re.sub(r"[^0-9A-Za-z._\-]", "", ver) or "4.0.0"
    return ROOT_DIR / f"Masar-Friends-v{safe_ver}.zip"


def get_ubuntu_release_tar_path() -> Path:
    ver = str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("version") or "4.0.0").strip()
    safe_ver = re.sub(r"[^0-9A-Za-z._\-]", "", ver) or "4.0.0"
    return ROOT_DIR / f"Masar-Ubuntu-v{safe_ver}.tar.gz"


# =========================================================
# 1. PERSISTENT ATOMIC DATABASE
# =========================================================
def default_ui_prefs() -> dict:
    return {
        "upcoming": True,
        "progress": True,
        "bigTimer": False,
        "bg": "glow",
        "density": "normal",
        "exam": True,
        "focus": True,
        "flip": False,
        "reverse": False,
        "listMode": "day",
    }


def normalize_ui_prefs(raw) -> dict:
    base = default_ui_prefs()
    if not isinstance(raw, dict):
        return base
    bg = str(raw.get("bg") or "glow").strip().lower()
    base["bg"] = bg if bg in ("plain", "glow", "aurora", "photo") else "glow"
    den = str(raw.get("density") or "normal").strip().lower()
    base["density"] = den if den in ("minimal", "normal", "compact") else "normal"
    lm = str(raw.get("listMode") or "day").strip().lower()
    base["listMode"] = lm if lm in ("day", "timeline") else "day"
    for bk in ("upcoming", "progress", "bigTimer", "exam", "focus", "flip", "reverse"):
        if bk in raw:
            base[bk] = bool(raw[bk])
    return base


def normalize_focus_duration(val) -> int:
    try:
        n = int(val)
    except Exception:
        return 25
    return n if n in (15, 25, 45, 60) else 25


def normalize_study_notes(raw) -> dict:
    if not isinstance(raw, dict):
        return {}
    forbidden = {"__proto__", "constructor", "prototype"}
    out = {}
    for k, v in list(raw.items())[:250]:
        ck = str(k or "").strip()[:180]
        if not ck or ck.lower() in forbidden:
            continue
        if isinstance(v, str):
            out[ck] = {"key": ck, "text": v[:20000], "courseId": "", "docKey": "", "updatedAt": iso_now()}
        elif isinstance(v, dict):
            out[ck] = {
                "key": ck,
                "text": str(v.get("text") or "")[:20000],
                "courseId": str(v.get("courseId") or "")[:80],
                "docKey": str(v.get("docKey") or "")[:120],
                "updatedAt": str(v.get("updatedAt") or "")[:60],
            }
    return out


_ACTIVITY_LOCK = threading.Lock()
_ACTIVITY_STATE = {"busy": False, "kind": "", "label": "", "updatedAt": "", "error": ""}


def set_activity_state(busy: bool, kind: str = "", label: str = "", error: str = "") -> None:
    with _ACTIVITY_LOCK:
        _ACTIVITY_STATE["busy"] = bool(busy)
        _ACTIVITY_STATE["kind"] = str(kind or "")[:40]
        _ACTIVITY_STATE["label"] = str(label or "")[:80]
        _ACTIVITY_STATE["error"] = str(error or "")[:160]
        _ACTIVITY_STATE["updatedAt"] = iso_now()


def get_activity_state() -> dict:
    with _ACTIVITY_LOCK:
        if not _ACTIVITY_STATE["busy"] and _ACTIVITY_STATE["kind"] == "sync_done":
            raw_ts = _ACTIVITY_STATE.get("updatedAt") or ""
            try:
                ts_dt = datetime.datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
                age = (datetime.datetime.now(datetime.timezone.utc) - ts_dt).total_seconds()
                if age > 8:
                    _ACTIVITY_STATE["kind"] = ""
                    _ACTIVITY_STATE["label"] = ""
            except ValueError:
                _ACTIVITY_STATE["kind"] = ""
                _ACTIVITY_STATE["label"] = ""
        return dict(_ACTIVITY_STATE)


def default_db() -> dict:
    now = iso_now()
    sem_id = "sem_current"
    cloud_defaults = get_default_cloud_bundle()
    is_friend = cloud_defaults.get("distributionMode") == "friend"
    return {
        "version": 2,
        "schemaVersion": backup_engine.SCHEMA_VERSION,
        "settings": {
            "language": "ar",
            "theme": "dark",
            "compact": False,
            "sort": "time",
            "seenAlertsDate": "",
            "focusSession": None,
            "displayName": "مسار",
            "studentProfile": {"fullName": "", "universityId": "", "updatedAt": ""},
            "courseGradeConfigs": {},
            "assessmentCategories": {},
            "anonymousStudentIds": [],
            "leaderboardPeersHidden": False,
            "cloudProvider": "firebase",
            "supabaseConfig": {"url": "", "publishableKey": ""},
            "supabaseUid": "",
            "supabaseEmail": "",
            "supabaseRefreshToken": "",
            "adminCloudUids": [],
            "cloudflarePagesConfig": {"accountId": "", "projectName": ""},
            "cloudflareApiToken": "",
            "activeSemesterId": sem_id,
            "soundEnabled": True,
            "desktopNotificationsEnabled": True,
            "geminiApiKey": "",
            "geminiAutoReview": True,
            "telegramBotToken": "",
            "telegramChatId": "",
            "telegramEnabled": False,
            "syncToken": f"msr_{secrets.token_hex(20)}",
            "monitoredWhatsAppGroups": [],
            "lastSyncAt": "",
            "firebaseConfig": dict(cloud_defaults.get("firebaseConfig") or {}),
            "firebaseUid": "",
            "firebaseEmail": "",
            "firebaseRefreshToken": "",
            "firebaseHostingUrl": str(cloud_defaults.get("firebaseHostingUrl") or ""),
            "lastCloudSyncAt": "",
            "lastCloudSyncError": "",
            "autoDeployWeb": False if is_friend else True,
            "lastWebDeployAt": "",
            "onboardingCompleted": False,
            "dailyDigestEnabled": False,
            "dailyDigestHour": 8,
            "lastDailyDigestDate": "",
            "pdfLibraryDir": "",
            "oneDriveWatchPath": "",
            "oneDriveAutoSync": False,
            "autoDownloadPdfs": True,
            "maxAutoPdfMb": 25,
            "reviewInboxThreshold": "medium",
            "focusDuration": 25,
            "adminPasscodeHash": "",
            "adminUsername": "",
            "adminTokenEpoch": 1,
            "requireClaimCode": False,
            "adminUids": [],
            "cloudAdminEmail": "",
            "cloudAdminUid": "",
            "driveShareMode": "anyone_with_link",
            "driveCatalogHashMap": {},
            "uiPrefs": default_ui_prefs(),
            "reminderRules": default_reminder_rules(),
            "freeSlots": [
                {"id": f"slot_def_{d}", "dayOfWeek": d, "startTime": "18:00", "endTime": "21:00"}
                for d in [0, 1, 2, 3, 4]
            ],
            "updatedAt": now,
        },
        "semesters": [
            {
                "id": sem_id,
                "name": "الفصل الدراسي الحالي",
                "status": "active",
                "startDate": now[:10],
                "createdAt": now,
                "updatedAt": now,
            }
        ],
        "courses": [],
        "tasks": [],
        "courseGrades": [],
        "gradeSheets": [],
        "studentClaimCodes": {},
        "myGradesCache": None,
        "reviewInbox": [],
        "whatsappChats": {},
        "catalog": catalog_engine.default_catalog(),
        "enrolledCourseIds": [],
        "enrolledUpdatedAt": "",
        "authState": auth_manager.default_auth_state(),
        "syncQueue": sync_queue_engine.default_sync_queue(),
        "activityEvents": [],
        "systemAlerts": [],
        "backupPrefs": backup_engine.default_backup_prefs(),
        "syncPrefs": backup_engine.default_sync_prefs(),
        "filesMeta": {},
        "deletedIds": {},
        "cloudSyncedFileIds": [],
    }


_WA_FORBIDDEN_KEYS = frozenset(("__proto__", "constructor", "prototype"))


def _safe_wa_members_count(val) -> int:
    if isinstance(val, bool) or val is None:
        return 0
    try:
        n = int(val)
    except (TypeError, ValueError):
        return 0
    return max(0, min(100000, n))


_WA_CSS_COLOR_RE = re.compile(
    r"^(?:#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))\Z"
)


def _sanitize_wa_css_color(val) -> str:
    s = str(val or "").strip()
    return s if _WA_CSS_COLOR_RE.match(s) else ""


def normalize_whatsapp_chats(raw_chats) -> dict:
    """Normalizes the DB['whatsappChats'] map cleanly (newest 25 groups, 150 msgs/group)."""
    if not isinstance(raw_chats, dict):
        return {}
    out = {}
    sorted_items = sorted(
        raw_chats.items(),
        key=lambda kv: str((kv[1] or {}).get("lastSyncedAt") or "") if isinstance(kv[1], dict) else "",
        reverse=True,
    )
    for gname, entry in sorted_items:
        if len(out) >= 25:
            break
        clean_g = str(gname or "").strip()[:120]
        if not clean_g or clean_g.lower() in _WA_FORBIDDEN_KEYS or not isinstance(entry, dict):
            continue
        msgs = []
        for m in (entry.get("messages") or [])[-200:]:
            if not isinstance(m, dict):
                continue
            direction = "out" if m.get("direction") == "out" else "in"
            status_raw = str(m.get("status") or "").lower()
            status = status_raw if (direction == "out" and status_raw in ("sent", "delivered", "read")) else ("delivered" if direction == "out" else "")
            text = str(m.get("text") or "").strip()[:3000]
            raw_atts = m.get("attachments") if isinstance(m.get("attachments"), list) else []
            clean_atts = []
            for a in raw_atts[:8]:
                if not isinstance(a, dict):
                    continue
                clean_atts.append({
                    "id": str(a.get("id") or safe_id("att"))[:60],
                    "name": str(a.get("name") or "مرفق").strip()[:140],
                    "originalUrl": sanitize_url(str(a.get("originalUrl") or "")),
                    **({"localFileId": str(a["localFileId"])[:80]} if a.get("localFileId") else {}),
                })
            if not text and not clean_atts:
                continue
            msgs.append({
                "id": str(m.get("id") or safe_id("wam"))[:80],
                "externalMessageId": str(m.get("externalMessageId") or "").strip()[:240],
                "groupName": clean_g,
                "sender": str(m.get("sender") or ("أنت" if direction == "out" else "عضو في الجروب")).strip()[:100],
                "senderColor": _sanitize_wa_css_color(m.get("senderColor")),
                "direction": direction,
                "status": status,
                "text": text,
                "timestamp": str(m.get("timestamp") or "").strip()[:60],
                "dateDivider": str(m.get("dateDivider") or "").strip()[:48],
                "quotedSender": str(m.get("quotedSender") or "").strip()[:100],
                "quotedText": str(m.get("quotedText") or "").strip()[:300],
                "attachments": clean_atts,
                "linkedTaskId": str(m.get("linkedTaskId") or "").strip()[:80],
            })
        out[clean_g] = {
            "groupName": clean_g,
            "subtitle": str(entry.get("subtitle") or "").strip()[:240],
            "membersCount": _safe_wa_members_count(entry.get("membersCount")),
            "lastSyncedAt": str(entry.get("lastSyncedAt") or "").strip()[:60],
            "messages": msgs,
        }
    return out


def _sanitize_course_grade_configs(raw) -> dict:
    """Validates per-course official split overrides (`{canonicalCourseId: {officialCourseworkMax, officialFinalMax}}`)."""
    if not isinstance(raw, dict):
        return {}
    out = {}
    for k, v in list(raw.items())[:50]:
        ck = re.sub(r"[^a-z0-9_-]+", "-", str(k or "").lower()).strip("-")[:80]
        if not ck or not isinstance(v, dict):
            continue
        try:
            cw = float(v.get("officialCourseworkMax"))
            fn = float(v.get("officialFinalMax"))
        except (TypeError, ValueError):
            continue
        if math.isfinite(cw) and 0 < cw <= 1000 and math.isfinite(fn) and 0 <= fn <= 1000:
            out[ck] = {
                "officialCourseworkMax": grading_leaderboard_engine.round2(cw),
                "officialFinalMax": grading_leaderboard_engine.round2(fn),
            }
    return out


def _sanitize_assessment_categories(raw) -> dict:
    """Maps `sheetId -> 'coursework' | 'final'` cleanly."""
    if not isinstance(raw, dict):
        return {}
    out = {}
    for k, v in list(raw.items())[:500]:
        sid = str(k or "").strip()[:80]
        cat = str(v or "").strip().lower()
        if sid and cat in ("coursework", "final"):
            out[sid] = cat
    return out


def _build_personal_course_analytics(db: dict, student_id: str, courses: list = None) -> tuple:
    """
    Computes privacy-strict per-course analytics for the active student ONLY:
    returns `(analytics_by_canonical_id, sanitized_overrides)` where each entry holds
    `config`, aggregate `stats` (incl. histogram/passCount/topTierCount), and `student`
    (ONLY the active student's normalized metrics — ZERO peer names/IDs/scores).
    """
    settings = (db or {}).get("settings") or {}
    overrides = _sanitize_course_grade_configs(settings.get("courseGradeConfigs"))
    cats = _sanitize_assessment_categories(settings.get("assessmentCategories"))
    lb = grading_leaderboard_engine.compute_leaderboard_from_masar_sheets(
        (db or {}).get("gradeSheets") or [],
        courses=courses,
        user_overrides=overrides,
        assessment_categories=cats,
    )
    norm_sid = grading_leaderboard_engine.normalize_student_id(student_id)
    analytics = {}
    for cres in (lb.get("courses") or []):
        cid = cres["canonicalCourseId"]
        stu_metrics = None
        if norm_sid:
            for rec in (cres.get("records") or []):
                rec_id = grading_leaderboard_engine.normalize_student_id(rec.get("_realId") or rec.get("studentId") or "")
                if rec_id == norm_sid or rec.get("studentKey") == norm_sid:
                    stu_metrics = {
                        "rawScore": rec.get("rawScore"),
                        "effectiveScore": rec.get("effectiveScore"),
                        "effectiveMax": rec.get("effectiveMax"),
                        "overflowBonus": rec.get("overflowBonus"),
                        "finalScore": rec.get("finalScore"),
                        "officialFinalScore": rec.get("officialFinalScore"),
                        "totalOfficialCourseScore": rec.get("totalOfficialCourseScore"),
                        "totalOfficialCourseMax": rec.get("totalOfficialCourseMax"),
                        "courseRank": rec.get("courseRank"),
                        "courseCohortSize": rec.get("courseCohortSize"),
                        "coursePercentile": rec.get("coursePercentile"),
                        "deltaFromEffectiveAvg": rec.get("deltaFromEffectiveAvg"),
                        "warnings": list(rec.get("warnings") or [])[:10],
                    }
                    break
        analytics[cid] = {
            "config": cres["config"],
            "stats": cres["stats"],
            "student": stu_metrics,
        }
    return analytics, overrides


def _sanitize_anonymous_student_ids(raw) -> list:
    """Normalizes, deduplicates, sorts, and caps the admin/server anonymous student ID list."""
    if not isinstance(raw, (list, tuple, set)):
        return []
    out = set()
    for item in raw:
        nid = grading_leaderboard_engine.normalize_student_id(item)
        if nid:
            out.add(nid)
        if len(out) >= 500:
            break
    return sorted(out)


def _build_viewer_token_map(viewer_id: str, payload: dict, anon_ids: list) -> dict:
    """
    Returns per-scope opaque tokens ONLY for the authenticated active viewer when anonymous,
    so the viewer can recognize their own row in Overall and Per-Course without revealing peers.
    """
    vid = grading_leaderboard_engine.normalize_student_id(viewer_id)
    if not vid:
        return {}
    anon_set = set(_sanitize_anonymous_student_ids(anon_ids))
    if vid not in anon_set:
        return {}
    tok_map = {"overall": grading_leaderboard_engine.make_opaque_course_token("overall", vid)}
    for c in ((payload or {}).get("c") or []):
        cid = str(c.get("id") or "").strip()
        if cid:
            tok_map[cid] = grading_leaderboard_engine.make_opaque_course_token(cid, vid)
    return tok_map


def normalize_db(data: dict) -> dict:
    base = default_db()
    if not isinstance(data, dict):
        return base
    raw_settings = data.get("settings") if isinstance(data.get("settings"), dict) else {}
    merged_settings = {**base["settings"], **raw_settings}
    semesters = data.get("semesters") if isinstance(data.get("semesters"), list) and data.get("semesters") else base["semesters"]
    courses = data.get("courses") if isinstance(data.get("courses"), list) else []
    tasks = data.get("tasks") if isinstance(data.get("tasks"), list) else []
    files_meta = data.get("filesMeta") if isinstance(data.get("filesMeta"), dict) else {}

    cloud_defaults = get_default_cloud_bundle()
    if not (isinstance(merged_settings.get("firebaseConfig"), dict) and merged_settings["firebaseConfig"].get("projectId")):
        if cloud_defaults.get("firebaseConfig"):
            merged_settings["firebaseConfig"] = dict(cloud_defaults["firebaseConfig"])
            if not merged_settings.get("firebaseHostingUrl"):
                merged_settings["firebaseHostingUrl"] = str(cloud_defaults.get("firebaseHostingUrl") or "")
    if cloud_defaults.get("distributionMode") == "friend":
        merged_settings["autoDeployWeb"] = False
    if "onboardingCompleted" not in raw_settings:
        merged_settings["onboardingCompleted"] = bool(courses or tasks or merged_settings.get("firebaseUid"))
    merged_settings["courseGradeConfigs"] = _sanitize_course_grade_configs(
        raw_settings.get("courseGradeConfigs")
    )
    merged_settings["assessmentCategories"] = _sanitize_assessment_categories(
        raw_settings.get("assessmentCategories")
    )
    merged_settings["anonymousStudentIds"] = _sanitize_anonymous_student_ids(
        raw_settings.get("anonymousStudentIds")
    )
    sb_cfg = merged_settings.get("supabaseConfig") if isinstance(merged_settings.get("supabaseConfig"), dict) else {}
    if not (str(sb_cfg.get("url") or "").strip() and str(sb_cfg.get("publishableKey") or sb_cfg.get("anonKey") or "").strip()):
        sb_defaults = supabase_sync.load_default_supabase_config()
        if sb_defaults.get("url") and sb_defaults.get("publishableKey"):
            merged_settings["supabaseConfig"] = {
                "url": str(sb_cfg.get("url") or "").strip() or sb_defaults["url"],
                "publishableKey": str(sb_cfg.get("publishableKey") or sb_cfg.get("anonKey") or "").strip() or sb_defaults["publishableKey"],
            }

    # Normalize task requirements (support both string[] and {id,text,done}[])
    for t in tasks:
        reqs = t.get("requirements") or []
        norm_reqs = []
        for idx, r in enumerate(reqs):
            if isinstance(r, str) and r.strip():
                norm_reqs.append({"id": f"req_{idx}_{secrets.token_hex(3)}", "text": r.strip(), "done": False})
            elif isinstance(r, dict) and str(r.get("text", "")).strip():
                norm_reqs.append({
                    "id": str(r.get("id") or safe_id("req")),
                    "text": str(r.get("text", "")).strip()[:240],
                    "done": bool(r.get("done", False)),
                })
        t["requirements"] = norm_reqs
        t.setdefault("priority", "high" if t.get("type") == "exam" else "medium")
        t.setdefault("notes", "")
        t.setdefault("deadlineHistory", [])
        t.setdefault("attachments", [])
        t.setdefault("studyBlocks", [])
        t.setdefault("sentReminderKeys", [])
        t.setdefault("sources", [])
        t.setdefault("estimatedMinutes", 240 if t.get("type") == "exam" else 120)
        if not t.get("source"):
            st_raw = str(t.get("sourceType") or "").strip().lower()
            if st_raw in ("teams", "whatsapp", "outlook"):
                t["source"] = st_raw
            elif t.get("whatsappGroup") or t.get("type") == "wa_notice":
                t["source"] = "whatsapp"
            elif "shared/" in str(t.get("sourceName") or "").lower() or str(t.get("folder") or "").strip():
                t["source"] = "teams"
            else:
                t["source"] = ""
        raw_fp = t.get("folderPath") if isinstance(t.get("folderPath"), list) else None
        norm_fstr, norm_fp = sync_engine.normalize_folder_path(str(t.get("folder") or ""), raw_fp)
        if raw_fp is not None:
            t["folderPath"] = norm_fp
            if norm_fstr:
                t["folder"] = norm_fstr
        else:
            t["folderPath"] = norm_fp
        t.setdefault("modifiedAt", "")
        t.setdefault("modifiedBy", str(t.get("author") or ""))
        first_a = (t.get("attachments") or [None])[0]
        first_aname = str(first_a.get("name") or "") if isinstance(first_a, dict) else ""
        t["fileType"] = sync_engine.sanitize_file_type(str(t.get("fileType") or ""), first_aname)

    if not any(s.get("id") == merged_settings.get("activeSemesterId") for s in semesters):
        active = next((s for s in semesters if s.get("status") == "active"), semesters[0])
        merged_settings["activeSemesterId"] = active["id"]

    for c in courses:
        raw_tfs = c.get("teamsFolders")
        if not isinstance(raw_tfs, list):
            c["teamsFolders"] = []
            continue
        clean_tfs = []
        seen_tf = set()
        for tf in raw_tfs[:200]:
            if not isinstance(tf, dict):
                continue
            tf_str, tf_path = sync_engine.normalize_folder_path(
                str(tf.get("folder") or ""),
                tf.get("path") if isinstance(tf.get("path"), list) else tf.get("folderPath"),
            )
            if not tf_path:
                continue
            if tf_path[0].lower() in ("class materials", "مواد الفئة"):
                tf_path = ["General", *tf_path][:8]
                tf_str = " / ".join(tf_path)[:300]
            tf_key = "/".join(tf_path).lower()
            if tf_key in seen_tf:
                continue
            seen_tf.add(tf_key)
            clean_tfs.append({
                "folder": tf_str,
                "path": tf_path,
                "modifiedAt": re.sub(r"[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", str(tf.get("modifiedAt") or "")).strip()[:80],
                "modifiedBy": re.sub(r"[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", str(tf.get("modifiedBy") or "")).strip()[:120],
            })
        c["teamsFolders"] = clean_tfs

    for c in courses:
        c["trustedAuthors"] = sync_engine.extract_trusted_authors_from_course(c, tasks)

    return {
        "version": 2,
        "schemaVersion": int(data.get("schemaVersion") or 2),
        "settings": merged_settings,
        "semesters": semesters,
        "courses": courses,
        "tasks": tasks,
        "courseGrades": data.get("courseGrades") if isinstance(data.get("courseGrades"), list) else [],
        "gradeSheets": [
            gs for gs in (grades_engine.normalize_grade_sheet(x) for x in (data.get("gradeSheets") or []))
            if gs is not None
        ] if isinstance(data.get("gradeSheets"), list) else [],
        "studentClaimCodes": {
            str(k).strip().upper(): str(v).strip().upper()[:16]
            for k, v in (data.get("studentClaimCodes") or {}).items()
            if str(k).strip() and str(v).strip()
        } if isinstance(data.get("studentClaimCodes"), dict) else {},
        "myGradesCache": grades_engine.sanitize_personal_grades_cache(data.get("myGradesCache")),
        "reviewInbox": data.get("reviewInbox") if isinstance(data.get("reviewInbox"), list) else [],
        "whatsappChats": normalize_whatsapp_chats(data.get("whatsappChats")),
        "studyNotes": normalize_study_notes(data.get("studyNotes")),
        "catalog": catalog_engine.normalize_catalog(data.get("catalog")),
        "enrolledCourseIds": catalog_engine.normalize_enrolled_course_ids(data.get("enrolledCourseIds")),
        "enrolledUpdatedAt": str(data.get("enrolledUpdatedAt") or "")[:60],
        "studio": admin_studio_engine.normalize_studio_state(data.get("studio")),
        "authState": auth_manager.normalize_auth_state(data.get("authState")),
        "syncQueue": sync_queue_engine.normalize_sync_queue(data.get("syncQueue")),
        "activityEvents": activity_engine.normalize_activity_events(data.get("activityEvents")),
        "systemAlerts": error_engine.normalize_system_alerts(data.get("systemAlerts")),
        "backupPrefs": backup_engine.normalize_backup_prefs(data.get("backupPrefs")),
        "syncPrefs": backup_engine.normalize_sync_prefs(data.get("syncPrefs")),
        "cloudManifestMeta": data.get("cloudManifestMeta") if isinstance(data.get("cloudManifestMeta"), dict) else {"lastPushedAt": "", "lastRecoveredAt": "", "fileCount": 0},
        "filesMeta": files_meta,
        "deletedIds": data.get("deletedIds") if isinstance(data.get("deletedIds"), dict) else {},
        "cloudSyncedFileIds": data.get("cloudSyncedFileIds") if isinstance(data.get("cloudSyncedFileIds"), list) else [],
    }


def load_db() -> dict:
    with DB_LOCK:
        if not DB_PATH.exists():
            db = default_db()
            save_db(db)
            return db
        raw_text = None
        last_perm = None
        for attempt in range(3):
            try:
                raw_text = DB_PATH.read_text(encoding="utf-8")
                break
            except PermissionError as pe:
                last_perm = pe
                time.sleep(0.15 * (attempt + 1))
        if raw_text is None:
            LOGGER.error("DB file temporarily locked/unreadable: %s", last_perm)
            raise last_perm if last_perm else PermissionError("Database file unreadable")
        try:
            raw = json.loads(raw_text)
            secret_store.decrypt_db_secrets_inplace(raw)
            migrated, mig_report = backup_engine.run_schema_migrations(raw, db_path=DB_PATH, backups_dir=BACKUPS_DIR)
            if not mig_report.get("ok") and mig_report.get("error"):
                LOGGER.error("Schema migration failed safely (original DB kept): %s", mig_report["error"].get("technicalDetail"))
            db = normalize_db(migrated)
            if not mig_report.get("ok") and mig_report.get("error"):
                error_engine.upsert_alert(db, "schema_migration_failed", mig_report["error"])
            recovered = sync_queue_engine.recover_interrupted_on_startup(db)
            if recovered:
                activity_engine.record_event(
                    db, "sync", "google_drive", "queue_recovered",
                    f"تمت استعادة {recovered} عملية رفع متقطعة بعد إعادة تشغيل مسار.",
                    severity="warning",
                )
            if mig_report.get("migrated") or recovered:
                save_db(db, trigger_cloud=False)
            return db
        except json.JSONDecodeError as je:
            LOGGER.error("Corrupted DB JSON: %s", je)
            backup_path = DATA_DIR / f"masar_db_corrupt_{int(time.time())}.json"
            shutil.copy2(DB_PATH, backup_path)
            db = default_db()
            save_db(db)
            return db


def save_db(db: dict, trigger_cloud: bool = True) -> None:
    global DB_MUTATION_SEQ
    with DB_LOCK:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        tmp = DATA_DIR / f"masar_db.{os.getpid()}.{threading.get_ident()}.tmp"
        disk_db = secret_store.encrypt_db_copy_for_disk(db)
        payload = json.dumps(disk_db, ensure_ascii=False, indent=2)
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        last_err = None
        for attempt in range(4):
            try:
                os.replace(tmp, DB_PATH)
                last_err = None
                break
            except PermissionError as pe:
                last_err = pe
                time.sleep(0.1 * (attempt + 1))
        if last_err is not None:
            try:
                tmp.unlink(missing_ok=True)
            except Exception:
                pass
            raise last_err
        DB_MUTATION_SEQ += 1
    if trigger_cloud:
        CLOUD_SYNC_EVENT.set()


def cleanup_orphan_files(db: dict, files_dir: Path, max_age_days: int = 7) -> dict:
    """Safely deletes unreferenced local files older than max_age_days, preserving task-referenced files & lastSchedulePdfId."""
    referenced = set()
    for t in (db.get("tasks") or []):
        for a in (t.get("attachments") or []):
            fid = str(a.get("localFileId") or "").strip()
            if fid:
                referenced.add(fid)
    last_pdf_id = str((db.get("settings") or {}).get("lastSchedulePdfId") or "").strip()
    if last_pdf_id:
        referenced.add(last_pdf_id)
    for rev in (db.get("reviewInbox") or []):
        rfid = str((rev or {}).get("fileId") or "").strip()
        if rfid:
            referenced.add(rfid)
    for fid_m, fm in (db.get("filesMeta") or {}).items():
        if isinstance(fm, dict) and str(fm.get("mirrorPath") or "").strip():
            referenced.add(fid_m)

    cutoff = time.time() - max(0, int(max_age_days)) * 86400
    files_meta = db.get("filesMeta") or {}
    deleted_count = 0
    freed_bytes = 0
    for fid in list(files_meta.keys()):
        if fid in referenced:
            continue
        meta = files_meta.get(fid) or {}
        stored = str(meta.get("storedFileName") or "").strip()
        if not stored:
            continue
        has_cloud = (
            bool(str(meta.get("driveFileId") or meta.get("driveUrl") or "").strip())
            and meta.get("cloudAvailable") is not False
            and str(meta.get("uploadStatus") or "") != "cloud_unavailable"
        )
        fpath = safe_resolve_stored_file(stored, files_dir)
        if not fpath:
            if not (files_dir / stored).exists():
                if has_cloud:
                    meta["storedFileName"] = ""
                    meta["localAvailable"] = False
                else:
                    del files_meta[fid]
                    deleted_count += 1
            continue
        try:
            st = fpath.stat()
            if st.st_mtime < cutoff:
                fpath.unlink()
                freed_bytes += st.st_size
                if has_cloud:
                    # NEVER delete Google Drive copy or lose cloud metadata when cleaning local disk!
                    meta["storedFileName"] = ""
                    meta["localAvailable"] = False
                else:
                    del files_meta[fid]
                deleted_count += 1
        except Exception as exc:
            LOGGER.warning("Failed removing orphan file %s: %s", stored, exc)
    return {"deletedCount": deleted_count, "freedBytes": freed_bytes}


def write_mobile_firebase_config(cfg: dict) -> None:
    """Auto-writes Firebase web config into D:\\gemini\\Masar\\mobile\\firebase-config.js for zero-edit mobile deployment."""
    try:
        if MOBILE_DIR.exists():
            clean_cfg = {
                k: str(cfg.get(k) or "").strip()
                for k in ("apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId")
                if str(cfg.get(k) or "").strip()
            }
            content = (
                "// Auto-generated by Masar Desktop (مسار) — pre-links your Android PWA to your Firebase project\n"
                "window.MASAR_FIREBASE_CONFIG = " + json.dumps(clean_cfg, ensure_ascii=False, indent=2) + ";\n"
            )
            (MOBILE_DIR / "firebase-config.js").write_text(content, encoding="utf-8")
    except Exception:
        pass


def write_mobile_supabase_config(cfg: dict) -> None:
    """Auto-writes public Supabase config (URL + publishable key only) into mobile/supabase-config.js."""
    try:
        if MOBILE_DIR.exists():
            clean_cfg = {
                "url": str((cfg or {}).get("url") or "").strip().rstrip("/"),
                "publishableKey": str((cfg or {}).get("publishableKey") or (cfg or {}).get("anonKey") or "").strip(),
            }
            content = (
                "// Auto-generated by Masar Desktop (مسار) — public Supabase config (protected by Postgres RLS)\n"
                "window.MASAR_SUPABASE_CONFIG = " + json.dumps(clean_cfg, ensure_ascii=False, indent=2) + ";\n"
            )
            (MOBILE_DIR / "supabase-config.js").write_text(content, encoding="utf-8")
    except Exception:
        pass


def _render_supabase_login_page(db_settings: dict, session_token: str) -> tuple:
    """Returns (html_bytes, extra_headers) for the local PKCE Supabase Google OAuth page."""
    sb_cfg = dict((db_settings or {}).get("supabaseConfig") or {})
    sb_url = str(sb_cfg.get("url") or "").strip().rstrip("/")
    sb_key = str(sb_cfg.get("publishableKey") or sb_cfg.get("anonKey") or "").strip()
    if not (sb_url and sb_key):
        cfg_js_path = MOBILE_DIR / "supabase-config.js"
        if cfg_js_path.is_file():
            raw_js = cfg_js_path.read_text(encoding="utf-8", errors="ignore")
            m_u = re.search(r'"url"\s*:\s*"([^"]+)"', raw_js)
            m_k = re.search(r'"publishableKey"\s*:\s*"([^"]+)"', raw_js)
            if m_u and m_k:
                sb_url = m_u.group(1).strip().rstrip("/")
                sb_key = m_k.group(1).strip()
    sb_cfg_json = json.dumps({"url": sb_url, "key": sb_key}, ensure_ascii=False).replace("<", "\\u003c")
    sb_origin = ""
    try:
        sp_u = urlparse(sb_url)
        if sp_u.scheme == "https" and sp_u.hostname:
            sb_origin = f" https://{sp_u.hostname.lower()}"
    except Exception:
        sb_origin = ""
    csp_nonce = secrets.token_urlsafe(16)
    sb_html = f"""<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>مسار — تسجيل الدخول إلى Supabase</title>
<style>
body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e1017;color:#f3f5fc;font-family:system-ui,-apple-system,sans-serif;padding:24px}}
.card{{max-width:440px;width:100%;background:#171a26;border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:28px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.45)}}
h1{{font-size:1.3rem;margin:0 0 10px}}
p{{color:#a5aec6;font-size:.92rem;line-height:1.65;margin:0 0 20px}}
button{{width:100%;height:46px;border:0;border-radius:12px;background:#3ecf8e;color:#081611;font-weight:800;font-size:.95rem;cursor:pointer}}
button:disabled{{opacity:.6;cursor:not-allowed}}
.status{{margin-top:16px;padding:12px;border-radius:10px;font-size:.86rem;line-height:1.55;white-space:pre-line;display:none}}
.status.ok{{display:block;background:rgba(62,207,142,.15);color:#7ef0be;border:1px solid rgba(62,207,142,.35)}}
.status.err{{display:block;background:rgba(248,113,113,.15);color:#fca5a5;border:1px solid rgba(248,113,113,.35)}}
.status.info{{display:block;background:rgba(96,165,250,.12);color:#93c5fd;border:1px solid rgba(96,165,250,.3)}}
</style></head><body><div class="card">
<h1>ربط مسار بحساب Supabase</h1>
<p>سجّل الدخول بحساب Google الخاص بك لتفعيل مزامنة Supabase وترحيل الكتالوج وجميع درجات الطلاب بأمان.</p>
<button id="loginBtn" type="button">تسجيل الدخول بحساب Google (Supabase)</button>
<div id="st" class="status"></div>
</div>
<script type="module" nonce="{csp_nonce}">
const cfg = {sb_cfg_json};
const btn = document.getElementById('loginBtn');
const st = document.getElementById('st');
function show(cls, txt) {{ st.className = 'status ' + cls; st.textContent = txt; }}
if (!cfg.url || !cfg.key) {{
  btn.disabled = true;
  show('err', 'إعدادات Supabase غير مكتملة — تأكد من url و publishableKey.');
}} else {{
  const {{ createClient }} = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
  const sb = createClient(cfg.url, cfg.key, {{
    auth: {{ persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }}
  }});
  async function syncSession(session) {{
    if (!session || !session.user || !session.refresh_token) return false;
    btn.disabled = true;
    show('info', 'جاري التحقق من صلاحيات الأدمن وحفظ الجلسة...');
    try {{ await sb.rpc('ensure_owner_bootstrap'); }} catch {{}}
    const resp = await fetch('/api/cloud/supabase/auth', {{
      method: 'POST',
      headers: {{ 'Content-Type': 'application/json', 'X-Masar-Session': '{session_token}' }},
      body: JSON.stringify({{
        uid: session.user.id,
        email: session.user.email || '',
        refreshToken: session.refresh_token
      }})
    }});
    const data = await resp.json().catch(() => ({{}}));
    if (!resp.ok || !data.ok) throw new Error(data.error || 'فشل حفظ جلسة Supabase');
    show('ok', 'تم ربط Supabase بنجاح ✓\\nالحساب: ' + (session.user.email || session.user.id) + '\\nارجع لنافذة مسار واضغط «ترحيل كل البيانات إلى Supabase الآن».');
    setTimeout(() => {{ try {{ window.close(); }} catch {{}} }}, 2600);
    return true;
  }}
  try {{
    const {{ data }} = await sb.auth.getSession();
    if (data && data.session) await syncSession(data.session);
  }} catch (err) {{
    btn.disabled = false;
    show('err', err.message || 'تعذر إتمام تسجيل الدخول.');
  }}
  btn.addEventListener('click', async () => {{
    btn.disabled = true;
    show('info', 'جاري فتح تسجيل الدخول بحساب Google...');
    const {{ error }} = await sb.auth.signInWithOAuth({{
      provider: 'google',
      options: {{ redirectTo: window.location.origin + '/cloud-login?provider=supabase' }}
    }});
    if (error) {{
      btn.disabled = false;
      show('err', error.message || 'فشل بدء تسجيل الدخول.');
    }}
  }});
}}
</script></body></html>"""
    headers = {
        "Cache-Control": "no-store",
        "Content-Security-Policy": (
            f"default-src 'none'; script-src 'nonce-{csp_nonce}' https://cdn.jsdelivr.net; "
            f"style-src 'unsafe-inline'; connect-src 'self' https://cdn.jsdelivr.net{sb_origin}; "
            "img-src 'self' data:; base-uri 'none'; form-action 'none'"
        ),
    }
    return sb_html.encode("utf-8"), headers


def run_cloud_sync_once() -> dict:
    """Executes one thread-safe bidirectional cloud sync cycle (Supabase or Firebase) with lost-update protection."""
    global SYNC_VERSION
    with CLOUD_SYNC_LOCK:
        with DB_LOCK:
            use_sb = cloud_backend.is_supabase_active(DB)
            if use_sb:
                sb_uid = str(DB["settings"].get("supabaseUid") or "").strip()
                sb_rt = str(DB["settings"].get("supabaseRefreshToken") or "").strip()
                if not (sb_uid and sb_rt):
                    return {"ok": False, "skipped": True, "error": "غير مسجل الدخول في Supabase"}
                db_copy = json.loads(json.dumps(DB, ensure_ascii=False))
            else:
                cfg = DB["settings"].get("firebaseConfig") or {}
                uid = str(DB["settings"].get("firebaseUid") or "").strip()
                rtok = str(DB["settings"].get("firebaseRefreshToken") or "").strip()
                if not (cfg.get("apiKey") and cfg.get("projectId") and uid and rtok):
                    return {"ok": False, "skipped": True, "error": "غير مسجل الدخول في Firebase"}
                seq_before = DB_MUTATION_SEQ
                uid_before = uid
                rtok_before = rtok
                db_copy = json.loads(json.dumps(DB, ensure_ascii=False))

        set_activity_state(True, "sync", "جاري المزامنة السحابية…")
        if use_sb:
            try:
                res = supabase_sync.perform_bidirectional_sync(db_copy, FILES_DIR)
            except Exception as e:
                err_msg = str(e)[:260]
                set_activity_state(False, "error", "تعذّرت المزامنة", err_msg)
                return {"ok": False, "error": err_msg}
            with DB_LOCK:
                if res.get("ok"):
                    DB["settings"]["lastCloudSyncAt"] = res.get("syncedAt") or iso_now()
                    DB["settings"]["lastCloudSyncError"] = ""
                    new_rt = str((db_copy.get("settings") or {}).get("supabaseRefreshToken") or "").strip()
                    if new_rt:
                        DB["settings"]["supabaseRefreshToken"] = new_rt
                    if res.get("changedLocal"):
                        DB["catalog"] = db_copy.get("catalog") or DB.get("catalog")
                        SYNC_VERSION += 1
                    save_db(DB, trigger_cloud=False)
                else:
                    DB["settings"]["lastCloudSyncError"] = str(res.get("error") or "")[:260]
                    save_db(DB, trigger_cloud=False)
            set_activity_state(False, "idle" if res.get("ok") else "error", "تمت المزامنة ✓" if res.get("ok") else "تعذّرت المزامنة")
            return res
        try:
            res = firebase_sync.perform_bidirectional_sync(db_copy, FILES_DIR)
        except Exception as e:
            err_msg = str(e)[:260]
            set_activity_state(False, "error", "تعذّرت المزامنة", err_msg)
            LOGGER.warning("Cloud sync failed: %s", err_msg)
            with DB_LOCK:
                if DB["settings"].get("lastCloudSyncError") != err_msg:
                    DB["settings"]["lastCloudSyncError"] = err_msg
                    save_db(DB, trigger_cloud=False)
            return {"ok": False, "error": err_msg}

        if not res.get("ok"):
            err_msg = str(res.get("error") or "")[:260]
            if err_msg:
                set_activity_state(False, "error", "تعذّرت المزامنة", err_msg)
                LOGGER.warning("Cloud sync aborted: %s", err_msg)
                with DB_LOCK:
                    if DB["settings"].get("lastCloudSyncError") != err_msg:
                        DB["settings"]["lastCloudSyncError"] = err_msg
                        save_db(DB, trigger_cloud=False)
            return res

        need_resync = False
        with DB_LOCK:
            if (
                str(DB["settings"].get("firebaseUid") or "").strip() != uid_before
                or str(DB["settings"].get("firebaseRefreshToken") or "").strip() != rtok_before
            ):
                return {"ok": False, "aborted": True, "error": "Cloud account changed during sync"}
            merged = res["mergedDb"]
            if DB_MUTATION_SEQ != seq_before:
                remerged, extra_pulled, need_resync = firebase_sync.merge_cloud_into_local(
                    DB, firebase_sync.build_cloud_snapshot(merged)
                )
                merged = remerged
                res["pulled"] = int(res.get("pulled", 0)) + extra_pulled

            DB["semesters"] = merged["semesters"]
            DB["courses"] = merged["courses"]
            DB["tasks"] = merged["tasks"]
            DB["courseGrades"] = merged.get("courseGrades") if isinstance(merged.get("courseGrades"), list) else []
            DB["whatsappChats"] = normalize_whatsapp_chats(merged.get("whatsappChats"))
            DB["studyNotes"] = normalize_study_notes(merged.get("studyNotes"))
            if isinstance(merged.get("myGradesCache"), dict):
                DB["myGradesCache"] = merged["myGradesCache"]
            DB["deletedIds"] = merged.get("deletedIds") or {}
            DB["cloudSyncedFileIds"] = list(dict.fromkeys([*(DB.get("cloudSyncedFileIds") or []), *(merged.get("cloudSyncedFileIds") or [])]))
            for k in firebase_sync.SYNCABLE_SETTINGS_KEYS:
                if k in merged["settings"]:
                    DB["settings"][k] = merged["settings"][k]

            prev_err = DB["settings"].get("lastCloudSyncError", "")
            DB["settings"]["lastCloudSyncAt"] = res["syncedAt"]
            DB["settings"]["lastCloudSyncError"] = ""
            rotated_rtok = str(res.get("rotatedRefreshToken") or "").strip()
            if rotated_rtok:
                DB["settings"]["firebaseRefreshToken"] = rotated_rtok

            pulled_n = int(res.get("pulled", 0))
            files_n = int(res.get("filesUploaded", 0))
            if pulled_n > 0:
                SYNC_VERSION += 1
            if pulled_n > 0 or files_n > 0 or rotated_rtok or prev_err:
                save_db(DB, trigger_cloud=False)

        if need_resync:
            CLOUD_SYNC_EVENT.set()
        set_activity_state(False, "sync_done", "تمت المزامنة" if (res.get("pulled") or res.get("pushed") or res.get("filesUploaded")) else "")

        return {
            "ok": True,
            "pulled": res.get("pulled", 0),
            "pushed": bool(res.get("pushed", False)),
            "filesUploaded": res.get("filesUploaded", 0),
            "lastCloudSyncAt": res["syncedAt"],
        }


def cloud_sync_worker_loop():
    """Background daemon that syncs PC <-> Firebase Firestore on local writes (1.5s debounce) & polls every 60s when idle."""
    time.sleep(3)
    while True:
        try:
            triggered = CLOUD_SYNC_EVENT.wait(timeout=60)
            if triggered:
                CLOUD_SYNC_EVENT.clear()
                time.sleep(1.5)
                CLOUD_SYNC_EVENT.clear()
            run_cloud_sync_once()
        except Exception as exc:
            LOGGER.exception("cloud_sync_worker_loop error: %s", exc)
            time.sleep(10)


def has_warm_hosting_token() -> bool:
    return bool(HOSTING_OAUTH_TOKEN.get("token")) and time.time() < float(HOSTING_OAUTH_TOKEN.get("expiresAt") or 0) - 60


def cache_hosting_token(token: str) -> None:
    tok = str(token or "").strip()
    if tok:
        HOSTING_OAUTH_TOKEN["token"] = tok
        HOSTING_OAUTH_TOKEN["expiresAt"] = time.time() + 3300.0


def get_effective_hosting_url() -> str:
    with DB_LOCK:
        u = str(DB["settings"].get("firebaseHostingUrl") or "").strip()
        if u:
            return u
        pid = str((DB["settings"].get("firebaseConfig") or {}).get("projectId") or "").strip()
        return f"https://{pid}.web.app" if pid else ""


def refresh_web_version_check() -> dict:
    global LAST_WEB_VERSION_CHECK
    hosting_url = get_effective_hosting_url()
    res = firebase_hosting_deploy.check_live_web_version(hosting_url)
    with DB_LOCK:
        res["autoDeployWeb"] = bool(DB["settings"].get("autoDeployWeb", True))
        res["lastWebDeployAt"] = str(DB["settings"].get("lastWebDeployAt") or "")
    res["hasWarmDeployToken"] = has_warm_hosting_token()
    LAST_WEB_VERSION_CHECK = res
    return res


def run_web_deploy(access_token: str = "", auto: bool = False) -> dict:
    global LAST_WEB_VERSION_CHECK, SYNC_VERSION
    if is_friend_distribution():
        return {"ok": False, "error": "متاح لمالك النسخة فقط"}
    with WEB_DEPLOY_LOCK:
        if access_token:
            cache_hosting_token(access_token)
        tok = str(access_token or "").strip() or (HOSTING_OAUTH_TOKEN["token"] if has_warm_hosting_token() else "")
        with DB_LOCK:
            cfg = DB["settings"].get("firebaseConfig") or {}
            project_id = str(cfg.get("projectId") or "").strip()
            write_mobile_firebase_config(cfg)
        if not project_id:
            return {"ok": False, "error": "أضف إعدادات مشروع Firebase (projectId) أولاً."}
        if not tok:
            return {
                "ok": False,
                "needsAuth": True,
                "authUrl": f"http://localhost:{PORT}/cloud-login?mode=deploy",
                "error": "يلزم تأكيد حساب جوجل لنشر التحديث على Firebase Hosting.",
            }
        try:
            res = firebase_hosting_deploy.deploy_mobile_to_firebase_hosting(project_id, tok, MOBILE_DIR)
        except Exception as e:
            msg = str(e)[:260]
            if "401" in msg or "403" in msg:
                HOSTING_OAUTH_TOKEN["token"] = ""
                HOSTING_OAUTH_TOKEN["expiresAt"] = 0.0
                return {
                    "ok": False,
                    "needsAuth": True,
                    "authUrl": f"http://localhost:{PORT}/cloud-login?mode=deploy",
                    "error": "انتهت صلاحية جلسة النشر أو الحساب المختار لا يملك صلاحية المشروع — أعد التأكيد بحساب مشروع Firebase.",
                }
            return {"ok": False, "error": msg}

        with DB_LOCK:
            DB["settings"]["lastWebDeployAt"] = res["deployedAt"]
            if not DB["settings"].get("firebaseHostingUrl"):
                DB["settings"]["firebaseHostingUrl"] = res["liveUrl"]
            SYNC_VERSION += 1
            save_db(DB, trigger_cloud=False)
            auto_pref = bool(DB["settings"].get("autoDeployWeb", True))

        LAST_WEB_VERSION_CHECK = {
            "ok": True,
            "hostingUrl": res["liveUrl"],
            "local": firebase_hosting_deploy.LOCAL_VERSION_INFO,
            "web": firebase_hosting_deploy.LOCAL_VERSION_INFO,
            "upToDate": True,
            "status": "up_to_date",
            "checkedAt": res["deployedAt"],
            "error": "",
            "autoDeployWeb": auto_pref,
            "lastWebDeployAt": res["deployedAt"],
            "hasWarmDeployToken": has_warm_hosting_token(),
        }
        prefix = "تلقائياً " if auto else ""
        enqueue_desktop_notification(
            f"مسار • تم تحديث موقع الموبايل {prefix}(v{res['version']}) ✓",
            f"تم نشر التحديث على {res['liveUrl']} ({res['uploadedFiles']} ملف محدّث).",
            "",
            False,
        )
        return {**res, "webVersionCheck": LAST_WEB_VERSION_CHECK}


def web_version_watcher_loop():
    """Checks PC vs live web version on startup & periodically; auto-deploys if outdated & token is warm."""
    try:
        firebase_hosting_deploy.write_local_version_json(MOBILE_DIR)
    except Exception:
        pass
    time.sleep(2.5)
    while True:
        try:
            if not is_friend_distribution():
                chk = refresh_web_version_check()
                if chk.get("status") == "outdated" and chk.get("autoDeployWeb") and has_warm_hosting_token():
                    run_web_deploy(auto=True)
        except Exception:
            pass
        time.sleep(1800)


DB = load_db()


# =========================================================
# 2. FIXED TIME-BLOCKING ENGINE
# =========================================================
def parse_hhmm(val: str) -> int:
    try:
        h, m = val.split(":")
        return int(h) * 60 + int(m)
    except Exception:
        return 0


def format_hhmm(total_min: int) -> str:
    clamped = max(0, min(23 * 60 + 59, int(round(total_min))))
    return f"{clamped // 60:02d}:{clamped % 60:02d}"


def js_day_of_week(dt: datetime.date) -> int:
    # Python: Mon=0..Sun=6 -> JS: Sun=0..Sat=6
    return (dt.weekday() + 1) % 7


def generate_task_study_blocks(task: dict, free_slots: list, occupied_by_date: dict = None) -> list:
    if occupied_by_date is None:
        occupied_by_date = {}
    if task.get("status") == "done" or not free_slots:
        return []
    due_utc = parse_iso(task.get("dueAt", ""))
    if not due_utc:
        return []
    now_local = datetime.datetime.now().astimezone()
    due_local = due_utc.astimezone()
    if due_local <= now_local:
        return []

    default_min = 240 if task.get("type") == "exam" else (120 if task.get("type") == "assignment" else 30)
    remaining = max(15, min(2400, int(task.get("estimatedMinutes") or default_min)))

    start_day = now_local.date()
    end_day = due_local.date()
    max_days = min(45, max(1, (end_day - start_day).days + 1))

    windows = []
    for offset in range(max_days):
        day = start_day + datetime.timedelta(days=offset)
        if day > end_day:
            break
        dow = js_day_of_week(day)
        date_str = day.isoformat()
        day_slots = sorted(
            [
                (parse_hhmm(s.get("startTime", "00:00")), parse_hhmm(s.get("endTime", "00:00")))
                for s in free_slots
                if int(s.get("dayOfWeek", -1)) == dow
            ],
            key=lambda pair: pair[0],
        )
        day_slots = [(s, e) for s, e in day_slots if e > s]
        occupied = occupied_by_date.get(date_str, [])

        for s_min, e_min in day_slots:
            if offset == 0:
                now_min = now_local.hour * 60 + now_local.minute
                rounded_now = ((now_min + 14) // 15) * 15
                s_min = max(s_min, rounded_now)
            if day == end_day:
                due_min = due_local.hour * 60 + due_local.minute
                e_min = min(e_min, max(0, due_min - 30))

            free_segments = [(s_min, e_min)] if (e_min - s_min) >= 15 else []
            for occ_s, occ_e in occupied:
                next_segs = []
                for seg_s, seg_e in free_segments:
                    if occ_e <= seg_s or occ_s >= seg_e:
                        next_segs.append((seg_s, seg_e))
                    else:
                        if occ_s > seg_s and (occ_s - seg_s) >= 15:
                            next_segs.append((seg_s, occ_s))
                        if occ_e < seg_e and (seg_e - occ_e) >= 15:
                            next_segs.append((occ_e, seg_e))
                free_segments = next_segs

            for seg_s, seg_e in free_segments:
                windows.append({"date": date_str, "start": seg_s, "end": seg_e, "cursor": seg_s})

    if not windows:
        return []

    blocks = []
    max_block = 90
    for _ in range(8):
        if remaining < 15:
            break
        allocated = False
        for w in windows:
            if remaining < 15:
                break
            avail = w["end"] - w["cursor"]
            if avail < 15:
                continue
            chunk = min(remaining, avail, max_block)
            if chunk < 15:
                continue
            b_start = w["cursor"]
            b_end = b_start + chunk
            w["cursor"] = b_end
            remaining -= chunk
            allocated = True
            occupied_by_date.setdefault(w["date"], []).append((b_start, b_end))
            blocks.append({
                "id": f"blk_{task['id']}_{w['date']}_{b_start}",
                "date": w["date"],
                "startTime": format_hhmm(b_start),
                "endTime": format_hhmm(b_end),
                "durationMinutes": chunk,
                "completed": False,
            })
        if not allocated:
            break

    blocks.sort(key=lambda b: f"{b['date']}T{b['startTime']}")
    return blocks


def rebuild_semester_schedules(db: dict, semester_id: str) -> None:
    free_slots = db["settings"].get("freeSlots") or []
    occupied = {}
    sem_tasks = [t for t in db["tasks"] if t.get("semesterId") == semester_id and t.get("status") != "done"]

    def sort_key(t):
        dt = parse_iso(t.get("dueAt", ""))
        ts = dt.timestamp() if dt else float("inf")
        # Exams get priority if within 24h of another deadline
        prio = 0 if t.get("type") == "exam" else (1 if t.get("priority") == "high" else 2)
        return (ts // 86400, prio, ts)

    sem_tasks.sort(key=sort_key)
    now = iso_now()
    for t in sem_tasks:
        # Preserve already-completed blocks if desired, or regenerate fresh clean schedule
        t["studyBlocks"] = generate_task_study_blocks(t, free_slots, occupied)
        t["updatedAt"] = now


# =========================================================
# 3. FIXED MULTI-STAGE REMINDER ENGINE + DESKTOP & TELEGRAM
# =========================================================
def normalize_reminder_rules(raw) -> dict:
    base = default_reminder_rules()
    if not isinstance(raw, dict):
        return base
    stages = []
    for idx, st in enumerate(raw.get("stages") or base["stages"]):
        if not isinstance(st, dict):
            continue
        try:
            wd = max(0.25, min(60.0, float(st.get("withinDays") or 1)))
            eh = max(0.25, min(168.0, float(st.get("everyHours") or 24)))
        except Exception:
            continue
        stages.append({
            "id": str(st.get("id") or f"st_{idx}")[:32],
            "label": str(st.get("label") or f"قبل {wd:g} يوم")[:80],
            "withinDays": wd,
            "everyHours": eh,
            "enabled": bool(st.get("enabled", True)),
        })
    final_mins = []
    for m in (raw.get("finalMinutes") if isinstance(raw.get("finalMinutes"), list) else base["finalMinutes"]):
        try:
            mi = max(0, min(1440, int(m)))
            if mi not in final_mins:
                final_mins.append(mi)
        except Exception:
            pass
    final_mins.sort(reverse=True)
    return {
        "enabled": bool(raw.get("enabled", True)),
        "stages": stages[:8],
        "finalMinutes": final_mins[:8],
    }


def build_reminder_timeline(task: dict, reminder_rules: dict = None) -> list:
    if task.get("status") == "done" or task.get("type") in ("material", "grade"):
        return []
    due_dt = parse_iso(task.get("dueAt", ""))
    if not due_dt:
        return []
    created_dt = parse_iso(task.get("createdAt", "")) or utc_now()
    if due_dt <= created_dt:
        return []

    rules = normalize_reminder_rules(reminder_rules)
    if not rules.get("enabled", True):
        return []

    reminders = []
    enabled_stages = sorted(
        [s for s in rules["stages"] if s.get("enabled", True)],
        key=lambda s: float(s["withinDays"]),
        reverse=True,
    )

    # Build exact cadence inside each user-defined stage window (e.g. 7d->2d every 24h, 2d->1d every 12h, 1d->0 every 2h)
    for i, st in enumerate(enabled_stages):
        win_start = due_dt - datetime.timedelta(days=float(st["withinDays"]))
        next_days = float(enabled_stages[i + 1]["withinDays"]) if (i + 1 < len(enabled_stages)) else 0.0
        win_end = due_dt - datetime.timedelta(days=next_days)
        step = datetime.timedelta(hours=float(st["everyHours"]))
        if step.total_seconds() < 900:
            step = datetime.timedelta(minutes=15)

        cursor = win_start
        idx = 0
        while cursor < (win_end - datetime.timedelta(minutes=5)) and idx < 48:
            if cursor > created_dt:
                reminders.append({
                    "key": f"rule_{st['id']}_{idx}",
                    "stage": st["label"],
                    "scheduledAt": cursor.isoformat().replace("+00:00", "Z"),
                    "urgent": float(st["withinDays"]) <= 2.0,
                })
            cursor += step
            idx += 1

    # Add user-selected final urgent lead reminders (e.g. 60m, 15m, at deadline)
    for mins in rules.get("finalMinutes") or []:
        trig = due_dt - datetime.timedelta(minutes=int(mins))
        if trig > created_dt:
            key = "at_deadline" if mins == 0 else f"before_{mins}m"
            stage_code = (
                "at_deadline" if mins == 0
                else ("before_1h" if mins == 60 else ("before_3h" if mins == 180 else f"before_{mins}m"))
            )
            reminders.append({
                "key": key,
                "stage": stage_code,
                "scheduledAt": trig.isoformat().replace("+00:00", "Z"),
                "urgent": True,
            })

    reminders.sort(key=lambda r: r["scheduledAt"])
    return reminders


def format_reminder_message(task: dict, course_name: str, stage: str, lang: str) -> tuple:
    due_dt = parse_iso(task.get("dueAt", ""))
    due_local = due_dt.astimezone().strftime("%Y-%m-%d %I:%M %p") if due_dt else ""
    if lang == "ar":
        if task.get("sourceType") == "whatsapp" or task.get("type") == "wa_notice":
            wa_grp = str(task.get("whatsappGroup") or task.get("sourceName") or "واتساب").strip()
            t_label = f"واتساب ({wa_grp})"
            title = f"مسار • {t_label}"
        else:
            t_label = "امتحان" if task.get("type") == "exam" else ("كويز" if task.get("type") == "quiz" else ("تكليف" if task.get("type") == "assignment" else "تنبيه"))
            title = f"مسار • {t_label}" + (f" ({course_name})" if course_name else "")
        stage_map = {
            "snooze_wakeup": "انتهت الغفوة — تذكير بالمهمة",
            "at_deadline": "وصل الموعد النهائي الآن!",
            "before_15m": "متبقي 15 دقيقة فقط!",
            "before_30m": "متبقي 30 دقيقة فقط!",
            "before_60m": "متبقي ساعة واحدة فقط",
            "before_1h": "متبقي ساعة واحدة فقط",
            "before_180m": "متبقي 3 ساعات",
            "before_3h": "متبقي 3 ساعات",
            "daily_last_5_days": "تذكير يومي",
            "every_2_days": "تذكير دوري",
        }
        if stage in stage_map:
            u_label = stage_map[stage]
        elif str(stage).startswith("before_") and str(stage).endswith("m"):
            u_label = f"متبقي {stage[7:-1]} دقيقة"
        else:
            u_label = f"تذكير ({stage})" if stage else "تذكير بالمهمة"
        body = f"{task.get('title', '')}\n{u_label}\nالموعد: {due_local}"
        return title, body
    else:
        t_label = "Exam" if task.get("type") == "exam" else ("Assignment" if task.get("type") == "assignment" else "Notice")
        u_label = stage or "Task reminder"
        title = f"Masar • {t_label}" + (f" ({course_name})" if course_name else "")
        body = f"{task.get('title', '')}\n{u_label}\nDue: {due_local}"
        return title, body


def enqueue_desktop_notification(title: str, body: str, task_id: str = "", urgent: bool = False) -> dict:
    notif = {
        "id": safe_id("ntf"),
        "taskId": task_id,
        "title": title,
        "body": body,
        "urgent": urgent,
        "createdAt": iso_now(),
    }
    with NOTIF_LOCK:
        PENDING_TRAY_NOTIFICATIONS.append(notif)
        PENDING_UI_NOTIFICATIONS.append(notif)
        # Keep queues bounded
        if len(PENDING_TRAY_NOTIFICATIONS) > 30:
            del PENDING_TRAY_NOTIFICATIONS[:-30]
        if len(PENDING_UI_NOTIFICATIONS) > 30:
            del PENDING_UI_NOTIFICATIONS[:-30]
    if sys.platform.startswith("linux"):
        ns_bin = shutil.which("notify-send")
        if ns_bin:
            try:
                urgency = "critical" if urgent else "normal"
                proc = subprocess.Popen(
                    [ns_bin, "-u", urgency, "-a", "Masar", "--", html.escape(str(title)[:120]), html.escape(str(body)[:400])],
                    shell=False,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                threading.Thread(target=proc.wait, daemon=True).start()
            except OSError:
                pass
    return notif


def send_telegram_direct(bot_token: str, chat_id: str, text: str) -> None:
    url = f"https://api.telegram.org/bot{bot_token.strip()}/sendMessage"
    payload = json.dumps({
        "chat_id": chat_id.strip(),
        "text": text,
        "disable_web_page_preview": True,
    }).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=12) as resp:
        if resp.status >= 400:
            raise RuntimeError(f"Telegram HTTP {resp.status}")


def run_reminder_tick() -> None:
    now = utc_now()
    dirty = False
    to_dispatch = []

    with DB_LOCK:
        settings = DB["settings"]
        lang = settings.get("language", "ar")
        course_map = {c["id"]: c.get("name", "") for c in DB["courses"]}
        desktop_on = bool(settings.get("desktopNotificationsEnabled", True))
        tg_on = bool(settings.get("telegramEnabled") and settings.get("telegramBotToken") and settings.get("telegramChatId"))
        tg_token = settings.get("telegramBotToken", "")
        tg_chat = settings.get("telegramChatId", "")

        for task in DB["tasks"]:
            if task.get("status") == "done" or task.get("type") in ("material", "grade"):
                continue
            due_dt = parse_iso(task.get("dueAt", ""))
            if not due_dt:
                continue

            # Handle Snooze cleanly!
            snooze_str = task.get("snoozedUntil")
            if snooze_str:
                snooze_dt = parse_iso(snooze_str)
                if snooze_dt:
                    if now < snooze_dt:
                        continue
                    # Snooze just expired -> fire wakeup reminder and clear snooze
                    task["snoozedUntil"] = ""
                    title, body = format_reminder_message(task, course_map.get(task.get("courseId", ""), ""), "snooze_wakeup", lang)
                    to_dispatch.append((task["id"], title, body, True))
                    dirty = True
                    continue

            # Stop firing brand-new reminders > 2h past deadline
            if now > due_dt + datetime.timedelta(hours=2):
                continue

            sent_keys = set(task.get("sentReminderKeys") or [])
            timeline = build_reminder_timeline(task, settings.get("reminderRules"))
            due_now = [r for r in timeline if r["key"] not in sent_keys and parse_iso(r["scheduledAt"]) <= now]
            if not due_now:
                continue

            latest = due_now[-1]
            title, body = format_reminder_message(task, course_map.get(task.get("courseId", ""), ""), latest["stage"], lang)
            to_dispatch.append((task["id"], title, body, bool(latest["urgent"])))

            for r in due_now:
                if r["key"] not in sent_keys:
                    task.setdefault("sentReminderKeys", []).append(r["key"])
                    sent_keys.add(r["key"])
            dirty = True

        if dirty:
            save_db(DB)

    for task_id, title, body, urgent in to_dispatch:
        if desktop_on:
            enqueue_desktop_notification(title, body, task_id, urgent)
        if tg_on:
            try:
                send_telegram_direct(tg_token, tg_chat, f"{title}\n{body}")
            except Exception:
                pass
    maybe_send_daily_digest()


def compute_course_grade_summary(entries: list, final_weight: float = 50.0, total_max: float = 100.0) -> dict:
    """Computes coursework earned/max/% and required Final exam score for A/B+/B/Pass targets."""
    earned = 0.0
    max_entered = 0.0
    for e in (entries or []):
        if not isinstance(e, dict):
            continue
        try:
            er = float(e.get("earned") or 0)
            mx = float(e.get("max") or 0)
        except Exception:
            continue
        if mx > 0:
            earned += max(0.0, er)
            max_entered += mx
    pct = round((earned / max_entered) * 100.0, 1) if max_entered > 0 else 0.0
    fw = max(0.0, 50.0 if final_weight is None else float(final_weight))
    tm = max(1.0, 100.0 if total_max is None else float(total_max))
    thresholds = [("A", 90.0), ("B+", 85.0), ("B", 80.0), ("Pass", 60.0)]
    targets = []
    for label, target_pct in thresholds:
        needed_total = (target_pct / 100.0) * tm
        needed_final = round(max(0.0, needed_total - earned), 1)
        targets.append({
            "label": label,
            "targetPercent": target_pct,
            "needed": needed_final,
            "possible": needed_final <= fw,
        })
    return {
        "earned": round(earned, 2),
        "maxEntered": round(max_entered, 2),
        "percent": pct,
        "finalWeight": fw,
        "totalMax": tm,
        "targets": targets,
    }


def build_daily_digest_text(db: dict, today_date: datetime.date = None) -> str:
    """Formats a concise Arabic Telegram daily digest of today's deadlines, overdue count, and upcoming exams."""
    today = today_date or datetime.datetime.now().astimezone().date()
    cmap = {c["id"]: c.get("name", "") for c in (db.get("courses") or [])}
    today_items = []
    exams = []
    overdue_count = 0
    for t in (db.get("tasks") or []):
        if t.get("status") == "done" or t.get("type") in ("material", "grade"):
            continue
        due_dt = parse_iso(t.get("dueAt") or "")
        if not due_dt:
            continue
        d_local = due_dt.astimezone().date()
        if d_local < today:
            overdue_count += 1
        elif d_local == today:
            today_items.append(t)
        if t.get("type") == "exam" and d_local >= today:
            exams.append(((d_local - today).days, t))
    exams.sort(key=lambda x: x[0])

    lines = [f"ملخص مسار اليومي — {today.isoformat()}"]
    if today_items:
        lines.append(f"\nمواعيد اليوم ({len(today_items)}):")
        for t in today_items[:6]:
            cn = cmap.get(t.get("courseId"), "")
            lines.append(f"• {t.get('title', '')}" + (f" ({cn})" if cn else ""))
    else:
        lines.append("\nلا توجد تسليمات مستحقة اليوم ✓")
    if overdue_count:
        lines.append(f"\nمتأخرات مفتوحة: {overdue_count}")
    if exams:
        lines.append("\nالامتحانات القادمة:")
        for days_left, t in exams[:5]:
            when = "اليوم!" if days_left == 0 else ("غداً" if days_left == 1 else f"بعد {days_left} يوم")
            cn = cmap.get(t.get("courseId"), "")
            lines.append(f"• {t.get('title', '')}" + (f" ({cn})" if cn else "") + f" — {when}")
    return "\n".join(lines)


def should_send_daily_digest(settings: dict, now_local: datetime.datetime = None) -> bool:
    if not settings or not settings.get("dailyDigestEnabled"):
        return False
    now_dt = now_local or datetime.datetime.now().astimezone()
    try:
        raw_hr = settings.get("dailyDigestHour")
        target_hour = max(0, min(23, int(8 if raw_hr is None or str(raw_hr).strip() == "" else raw_hr)))
    except Exception:
        target_hour = 8
    if now_dt.hour < target_hour:
        return False
    return str(settings.get("lastDailyDigestDate") or "") != now_dt.date().isoformat()


def maybe_send_daily_digest() -> bool:
    now_local = datetime.datetime.now().astimezone()
    with DB_LOCK:
        s = DB["settings"]
        if not should_send_daily_digest(s, now_local):
            return False
        token = str(s.get("telegramBotToken") or "").strip()
        chat_id = str(s.get("telegramChatId") or "").strip()
        if not (s.get("telegramEnabled") and token and chat_id):
            return False
        msg = build_daily_digest_text(DB, now_local.date())
    try:
        send_telegram_direct(token, chat_id, msg)
        with DB_LOCK:
            DB["settings"]["lastDailyDigestDate"] = now_local.date().isoformat()
            save_db(DB, trigger_cloud=False)
        return True
    except Exception as exc:
        LOGGER.warning("Daily digest failed: %s", exc)
        return False


def ensure_sync_token_and_extension():
    with DB_LOCK:
        tok = str(DB["settings"].get("syncToken") or "").strip()
        if not tok:
            tok = f"msr_{secrets.token_hex(20)}"
            DB["settings"]["syncToken"] = tok
            save_db(DB)
        groups = DB["settings"].get("monitoredWhatsAppGroups") or []
    try:
        extension_builder.write_unpacked_extension(
            EXTENSION_DIR,
            f"http://{HOST}:{PORT}",
            tok,
            groups,
        )
    except Exception:
        pass


def classify_academic_badge(title: str, t_type: str, notes: str = "") -> tuple:
    """Returns (short_badge, arabic_drop_verb) for desktop notifications."""
    hay = f"{title} {notes[:250]}".lower()
    if t_type == "grade":
        return "درجات", "نزلت درجات جديدة"
    if re.search(r"\b(?:lab|labs)\b|لاب|معمل", hay):
        return "لاب", "نزل لاب جديد"
    if re.search(r"\b(?:lecture|lectures|lec\s*\d*|slides?)\b|محاضرة|محاضرات|سلايدز", hay):
        return "محاضرة", "نزلت محاضرة جديدة"
    if re.search(r"\b(?:section|sections|sec\s*\d*)\b|سكشن|سكاشن", hay):
        return "سكشن", "نزل سكشن جديد"
    if re.search(r"\b(?:sheet|sheets|tutorial)\b|شيت|شيتات", hay):
        return "شيت", "نزل شيت جديد"
    if re.search(r"\b(?:report|reports)\b|ريبورت|تقرير", hay):
        return "ريبورت", "نزل ريبورت جديد"
    if t_type == "quiz" or re.search(r"\bquiz\b|كويز", hay):
        return "كويز", "نزل كويز جديد"
    if t_type == "exam" or re.search(r"\b(?:exam|midterm|final|practical)\b|امتحان|ميدتيرم|فاينال|عملي", hay):
        return "امتحان", "نزل امتحان جديد"
    if t_type == "project" or re.search(r"\bproject\b|مشروع|بروجكت", hay):
        return "مشروع", "نزل مشروع جديد"
    if t_type == "assignment" or re.search(r"\b(?:assignment|hw|homework|sheet|task|bonus)\b|تكليف|واجب|شيت|اسايمنت|أساينمنت", hay):
        return "تكليف", "نزل تكليف جديد"
    return "إعلان", "نزل إعلان جديد"


def get_effective_pdf_library_dir() -> Path:
    with DB_LOCK:
        raw_dir = str((DB.get("settings") or {}).get("pdfLibraryDir") or "").strip()
    return pdf_library.resolve_library_dir(raw_dir, PDFS_DIR)


def build_pdf_stats(files_meta: dict) -> dict:
    out = {}
    for fid, fm in (files_meta or {}).items():
        if not isinstance(fm, dict):
            continue
        mime = str(fm.get("mimeType") or "").lower()
        nm = str(fm.get("originalName") or "").lower()
        if "pdf" in mime or nm.endswith(".pdf"):
            out[fid] = {
                "pageCount": int(fm.get("pageCount") or 0),
                "sizeBytes": int(fm.get("sizeBytes") or 0),
                "mirrorPath": str(fm.get("mirrorPath") or ""),
                "hasText": bool(fm.get("hasText")),
                "isExamSchedule": bool(fm.get("isExamSchedule")),
                "courseName": str(fm.get("courseName") or ""),
                "extractedDueAt": str(fm.get("extractedDueAt") or ""),
            }
    return out


def queue_review_item(db: dict, item_dict: dict, now_iso: str) -> bool:
    """Queues an ambiguous item or detected exam schedule into db['reviewInbox'] with dedup & cap."""
    inbox = db.setdefault("reviewInbox", [])
    ext_id = str(item_dict.get("externalMessageId") or "").strip()
    c_hash = str(item_dict.get("contentHash") or "").strip()
    fid = str(item_dict.get("fileId") or "").strip()
    kind = str(item_dict.get("kind") or "task")

    for ex in inbox:
        if ex.get("status", "pending") != "pending":
            continue
        if kind == "exam_schedule" and fid and ex.get("fileId") == fid and ex.get("kind") == "exam_schedule":
            return False
        if ext_id and ex.get("externalMessageId") == ext_id:
            return False
        if c_hash and ex.get("contentHash") == c_hash:
            return False

    entry = {
        "id": safe_id("rev"),
        "kind": kind,
        "status": "pending",
        "createdAt": now_iso,
        **item_dict,
    }
    inbox.insert(0, entry)
    if len(inbox) > 100:
        del inbox[100:]
    return True


def import_exams_into_db(raw_exams: list, fid: str, file_name: str) -> tuple:
    """Shared exam schedule importer used by /api/schedule/import-exams and Review Inbox approve."""
    now = iso_now()
    added_count = 0
    updated_count = 0
    with DB_LOCK:
        sem_id = DB["settings"]["activeSemesterId"]
        valid_fid = fid if (fid and fid in DB["filesMeta"]) else ""
        free_slots = DB["settings"].get("freeSlots") or []
        for ex in (raw_exams or [])[:60]:
            if not isinstance(ex, dict):
                continue
            title = str(ex.get("title") or "").strip()[:180]
            date_s = str(ex.get("date") or "").strip()
            start_t = str(ex.get("startTime") or "09:00").strip() or "09:00"
            end_t = str(ex.get("endTime") or "").strip()
            building = str(ex.get("building") or "").strip()[:100]
            room = str(ex.get("room") or "").strip()[:120]
            cid = str(ex.get("courseId") or ex.get("matchedCourseId") or "").strip()
            extra_note = str(ex.get("notes") or "").strip()[:400]
            if not title or not re.match(r"^\d{4}-\d{2}-\d{2}$", date_s):
                continue
            if not re.match(r"^\d{2}:\d{2}$", start_t):
                start_t = "09:00"
            due_dt = parse_iso(f"{date_s}T{start_t}:00")
            due_iso = due_dt.isoformat().replace("+00:00", "Z") if due_dt else ""
            note_lines = []
            if building or room:
                note_lines.append("المبنى / القاعة: " + " — ".join(x for x in (building, room) if x))
            if start_t:
                time_ln = f"الوقت: من {start_t}" + (f" إلى {end_t}" if end_t else "")
                note_lines.append(time_ln)
            if extra_note:
                note_lines.append(extra_note)
            notes_str = "\n".join(note_lines)
            atts = [{"id": safe_id("att"), "name": file_name, "originalUrl": "", "localFileId": valid_fid}] if valid_fid else []

            existing = None
            for t in DB["tasks"]:
                if t.get("semesterId") != sem_id or t.get("type") != "exam":
                    continue
                if cid and t.get("courseId") == cid and due_iso and str(t.get("dueAt") or "")[:10] == due_iso[:10]:
                    existing = t
                    break
                if str(t.get("title") or "").strip().lower() == title.lower() and str(t.get("dueAt") or "")[:10] == due_iso[:10]:
                    existing = t
                    break

            if existing is not None:
                existing["title"] = title
                if cid:
                    existing["courseId"] = cid
                existing["dueAt"] = due_iso
                existing["notes"] = notes_str
                existing["sentReminderKeys"] = []
                if valid_fid and not any(a.get("localFileId") == valid_fid for a in (existing.get("attachments") or [])):
                    existing.setdefault("attachments", []).append(atts[0])
                existing["studyBlocks"] = generate_task_study_blocks(existing, free_slots)
                existing["updatedAt"] = now
                updated_count += 1
            else:
                new_task = {
                    "id": safe_id("task"),
                    "semesterId": sem_id,
                    "courseId": cid,
                    "author": "جدول الامتحانات PDF",
                    "title": title,
                    "type": "exam",
                    "priority": "high",
                    "status": "todo",
                    "dueAt": due_iso,
                    "deadlineHistory": [],
                    "originalMessage": notes_str,
                    "notes": notes_str,
                    "sourceType": "pdf_schedule",
                    "sourceName": file_name,
                    "sources": [{"sourceType": "pdf_schedule", "sourceName": file_name, "capturedAt": now}],
                    "requirements": [],
                    "attachments": atts,
                    "studyBlocks": [],
                    "estimatedMinutes": 240,
                    "snoozedUntil": "",
                    "sentReminderKeys": [],
                    "completedAt": "",
                    "createdAt": now,
                    "updatedAt": now,
                }
                new_task["studyBlocks"] = generate_task_study_blocks(new_task, free_slots)
                DB["tasks"].append(new_task)
                added_count += 1
    return added_count, updated_count


def _sanitize_attachments(raw_atts) -> list:
    if not isinstance(raw_atts, list):
        return []
    out = []
    for a in raw_atts[:25]:
        if not isinstance(a, dict):
            continue
        clean = dict(a)
        if "originalUrl" in clean:
            clean["originalUrl"] = sanitize_url(str(clean.get("originalUrl") or ""))
        if "previewUrl" in clean:
            clean["previewUrl"] = sanitize_url(str(clean.get("previewUrl") or ""))
        out.append(clean)
    return out


_GENERAL_ZIP_SEM = threading.BoundedSemaphore(1)


_CHUNKED_ZIP_UPLOADS = {}
_CHUNKED_ZIP_LOCK = threading.Lock()
CHUNKED_ZIP_TTL_SEC = 1800.0
CHUNKED_ZIP_CHUNK_BYTES = 4 * 1024 * 1024
CHUNKED_ZIP_MAX_CHUNK_BYTES = 8 * 1024 * 1024
MAX_GENERAL_ZIP_UPLOAD_BYTES = 1024 * 1024 * 1024  # 1 GB
MAX_GENERAL_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024  # 1 GB


def _tmp_uploads_root() -> Path:
    root = DATA_DIR / "tmp_uploads"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _prune_expired_chunked_uploads() -> None:
    now = time.time()
    stale_dirs = []
    with _CHUNKED_ZIP_LOCK:
        for uid, rec in list(_CHUNKED_ZIP_UPLOADS.items()):
            if now - float(rec.get("updatedAt") or rec.get("createdAt") or 0.0) > CHUNKED_ZIP_TTL_SEC:
                _CHUNKED_ZIP_UPLOADS.pop(uid, None)
                if rec.get("dir"):
                    stale_dirs.append(Path(rec["dir"]))
    for d in stale_dirs:
        try:
            shutil.rmtree(d, ignore_errors=True)
        except Exception:
            pass


def _extract_general_zip_file_to_staging(zip_path: Path, staging_dir: Path):
    """
    Disk-streaming safe ZIP extractor for General.zip archives up to 1 GB.
    Never loads the entire archive or any member into RAM.
    Blocks path traversal, symlinks, absolute paths, drive letters, and zip bombs.
    """
    import stat as _stat
    entries = []
    extra_folders = []
    total_uncompressed = 0
    max_uncompressed = MAX_GENERAL_UNCOMPRESSED_BYTES
    max_zip_entries = 2000
    skipped_oversized = 0
    truncated_limit = False
    staging_dir = Path(staging_dir)
    staging_dir.mkdir(parents=True, exist_ok=True)
    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            infos = zf.infolist()
            if len(infos) > max_zip_entries:
                return [], [], 0, False, "عدد العناصر داخل ملف الـ ZIP يتجاوز الحد المسموح (2000 عنصر).", 413
            for idx, zinfo in enumerate(infos):
                name = str(zinfo.filename or "").replace("\\", "/")
                if not name or "\x00" in name or name.startswith("/") or ".." in name.split("/") or ":" in name:
                    continue
                if name.startswith("__MACOSX/"):
                    continue
                if _stat.S_ISLNK(zinfo.external_attr >> 16):
                    continue
                if zinfo.is_dir():
                    if len(extra_folders) < 200:
                        extra_folders.append(name.rstrip("/"))
                    continue
                leaf = name.rsplit("/", 1)[-1]
                if not leaf or leaf.startswith((".", "~$")) or leaf.lower() in ("thumbs.db", "desktop.ini"):
                    continue
                ext = Path(leaf).suffix.lower()
                if ext not in catalog_engine.GENERAL_IMPORT_ALLOWED_EXTS:
                    continue
                if len(entries) >= catalog_engine.GENERAL_IMPORT_MAX_FILES:
                    truncated_limit = True
                    break
                if zinfo.file_size > catalog_engine.GENERAL_IMPORT_MAX_FILE_BYTES:
                    skipped_oversized += 1
                    continue
                remaining_budget = max_uncompressed - total_uncompressed
                if remaining_budget <= 0:
                    return [], [], 0, False, "الحجم الكلي بعد فك الضغط يتجاوز 1 GB — قسّم الملفات أو استخدم مسار المجلد المحلي.", 413
                per_entry_cap = min(catalog_engine.GENERAL_IMPORT_MAX_FILE_BYTES, remaining_budget)
                out_file = staging_dir / f"item_{idx}_{secrets.token_hex(4)}{ext}"
                h = hashlib.sha256()
                read_bytes = 0
                oversized_entry = False
                first_chunk = True
                bad_pdf = False
                comp_sz = max(1, int(zinfo.compress_size or 0))
                try:
                    with zf.open(zinfo, "r") as member_f, open(out_file, "wb") as out_f:
                        while True:
                            chunk = member_f.read(65536)
                            if not chunk:
                                break
                            if first_chunk:
                                first_chunk = False
                                if ext == ".pdf" and not chunk.startswith(b"%PDF-"):
                                    bad_pdf = True
                                    break
                            read_bytes += len(chunk)
                            # Guard against extreme zip-bomb expansion ratio (> 100x on > 1 MB compressed data)
                            if comp_sz > 1024 * 1024 and read_bytes > comp_sz * 100:
                                return [], [], 0, False, "تم رفض الأرشيف: نسبة فك ضغط غير طبيعية (حماية ضد Zip Bomb).", 413
                            if read_bytes > per_entry_cap:
                                oversized_entry = True
                                break
                            h.update(chunk)
                            out_f.write(chunk)
                except Exception:
                    if out_file.exists():
                        try:
                            out_file.unlink()
                        except OSError:
                            pass
                    continue
                if bad_pdf or oversized_entry:
                    if out_file.exists():
                        try:
                            out_file.unlink()
                        except OSError:
                            pass
                    if oversized_entry:
                        total_uncompressed += read_bytes
                        if total_uncompressed >= max_uncompressed:
                            return [], [], 0, False, "الحجم الكلي بعد فك الضغط يتجاوز 1 GB — قسّم الملفات أو استخدم مسار المجلد المحلي.", 413
                        skipped_oversized += 1
                    continue
                if read_bytes <= 0:
                    if out_file.exists():
                        try:
                            out_file.unlink()
                        except OSError:
                            pass
                    continue
                total_uncompressed += read_bytes
                dt = zinfo.date_time
                mod_str = f"{dt[0]:04d}-{dt[1]:02d}-{dt[2]:02d}" if dt and dt[0] >= 1980 else ""
                entries.append({
                    "relPath": name,
                    "stagedPath": str(out_file),
                    "ownedStaged": True,
                    "sizeBytes": read_bytes,
                    "sha256": h.hexdigest(),
                    "modifiedAt": mod_str,
                })
    except zipfile.BadZipFile:
        return [], [], 0, False, "الملف ليس أرشيف ZIP صالحاً.", 400
    return entries, extra_folders, skipped_oversized, truncated_limit, "", 200


def _extract_general_zip_entries(raw_zip: bytes):
    """Safely extracts allowed entries & folder list from a Teams General.zip without trusting header sizes."""
    import stat as _stat
    entries = []
    extra_folders = []
    total_uncompressed = 0
    max_uncompressed = 300 * 1024 * 1024
    max_zip_entries = 2000
    skipped_oversized = 0
    truncated_limit = False
    try:
        with zipfile.ZipFile(io.BytesIO(raw_zip), "r") as zf:
            infos = zf.infolist()
            if len(infos) > max_zip_entries:
                return [], [], 0, False, "عدد العناصر داخل ملف الـ ZIP يتجاوز الحد المسموح (2000 عنصر).", 413
            for zinfo in infos:
                name = str(zinfo.filename or "").replace("\\", "/")
                if not name or "\x00" in name or name.startswith("/") or ".." in name.split("/") or ":" in name:
                    continue
                if name.startswith("__MACOSX/"):
                    continue
                if _stat.S_ISLNK(zinfo.external_attr >> 16):
                    continue
                if zinfo.is_dir():
                    if len(extra_folders) < 200:
                        extra_folders.append(name.rstrip("/"))
                    continue
                leaf = name.rsplit("/", 1)[-1]
                if not leaf or leaf.startswith((".", "~$")) or leaf.lower() in ("thumbs.db", "desktop.ini"):
                    continue
                if Path(leaf).suffix.lower() not in catalog_engine.GENERAL_IMPORT_ALLOWED_EXTS:
                    continue
                if len(entries) >= catalog_engine.GENERAL_IMPORT_MAX_FILES:
                    truncated_limit = True
                    break
                if zinfo.file_size > catalog_engine.GENERAL_IMPORT_MAX_FILE_BYTES:
                    skipped_oversized += 1
                    continue
                remaining_budget = max_uncompressed - total_uncompressed
                if remaining_budget <= 0:
                    return [], [], 0, False, "الحجم الكلي بعد فك الضغط يتجاوز 300 MB — قسّم الملفات أو استخدم مسار المجلد المحلي.", 413
                per_entry_cap = min(catalog_engine.GENERAL_IMPORT_MAX_FILE_BYTES, remaining_budget)
                chunks = []
                read_bytes = 0
                oversized_entry = False
                with zf.open(zinfo, "r") as member_f:
                    while True:
                        chunk = member_f.read(65536)
                        if not chunk:
                            break
                        read_bytes += len(chunk)
                        if read_bytes > per_entry_cap:
                            oversized_entry = True
                            break
                        chunks.append(chunk)
                total_uncompressed += read_bytes
                if oversized_entry:
                    if total_uncompressed >= max_uncompressed:
                        return [], [], 0, False, "الحجم الكلي بعد فك الضغط يتجاوز 300 MB — قسّم الملفات أو استخدم مسار المجلد المحلي.", 413
                    skipped_oversized += 1
                    continue
                data_bytes = b"".join(chunks)
                dt = zinfo.date_time
                mod_str = f"{dt[0]:04d}-{dt[1]:02d}-{dt[2]:02d}" if dt and dt[0] >= 1980 else ""
                entries.append({
                    "relPath": name,
                    "fileBytes": data_bytes,
                    "modifiedAt": mod_str,
                })
    except zipfile.BadZipFile:
        return [], [], 0, False, "الملف ليس أرشيف ZIP صالحاً.", 400
    return entries, extra_folders, skipped_oversized, truncated_limit, "", 200


def _extract_general_folder_entries(body: dict):
    """Safely collects allowed entries from either a local Windows/POSIX folder path or browser base64 batch."""
    entries = []
    extra_folders = []
    skipped_oversized = 0
    folder_path_raw = str(body.get("folderPath") or "").strip()
    if folder_path_raw:
        try:
            root_p = Path(folder_path_raw).expanduser().resolve()
        except Exception:
            return [], [], 0, "مسار المجلد غير صالح.", 400
        if not root_p.is_dir() or len(root_p.parts) <= 1 or _is_forbidden_library_dir(root_p):
            return [], [], 0, "المسار غير مسموح به أو غير موجود كمجلد محلي.", 400
        if os.name == "nt" and any(part.lower() in ("programdata", "system32") for part in root_p.parts[:3]):
            return [], [], 0, "لا يمكن استيراد مجلدات النظام.", 400
        total_local_bytes = 0
        max_local_bytes = MAX_GENERAL_UNCOMPRESSED_BYTES
        for cur_dir, dirnames, filenames in os.walk(str(root_p), followlinks=False):
            cur_p = Path(cur_dir)
            try:
                if not cur_p.resolve().is_relative_to(root_p):
                    dirnames[:] = []
                    continue
                rel_dir = cur_p.relative_to(root_p)
            except (ValueError, OSError):
                dirnames[:] = []
                continue
            if len(rel_dir.parts) > 8:
                dirnames[:] = []
                continue
            safe_dirs = []
            for d in dirnames:
                if d.startswith(".") or d.lower() == "__macosx":
                    continue
                dp = cur_p / d
                try:
                    if dp.is_symlink() or not dp.resolve().is_relative_to(root_p):
                        continue
                except OSError:
                    continue
                safe_dirs.append(d)
            dirnames[:] = safe_dirs
            if rel_dir.parts and len(extra_folders) < 200:
                extra_folders.append("/".join(rel_dir.parts))
            for fn in filenames:
                if len(entries) >= catalog_engine.GENERAL_IMPORT_MAX_FILES:
                    break
                fp = cur_p / fn
                if fp.is_symlink() or not fp.is_file():
                    continue
                try:
                    if not fp.resolve().is_relative_to(root_p):
                        continue
                    st_info = fp.stat()
                except OSError:
                    continue
                if st_info.st_size > catalog_engine.GENERAL_IMPORT_MAX_FILE_BYTES:
                    skipped_oversized += 1
                    continue
                if fp.suffix.lower() not in catalog_engine.GENERAL_IMPORT_ALLOWED_EXTS:
                    continue
                rem_budget = max_local_bytes - total_local_bytes
                if rem_budget <= 0:
                    return [], [], 0, "الحجم الكلي للمجلد يتجاوز 300 MB — استورد كل مجلد فرعي على حدة.", 413
                per_cap = min(catalog_engine.GENERAL_IMPORT_MAX_FILE_BYTES, rem_budget)
                try:
                    file_sz = int(st_info.st_size)
                    if file_sz <= 0:
                        continue
                    if total_local_bytes + file_sz > max_local_bytes:
                        return [], [], 0, "الحجم الكلي للمجلد يتجاوز 1 GB — استورد كل مجلد فرعي على حدة.", 413
                    total_local_bytes += file_sz
                    rel_str = "/".join((*rel_dir.parts, fn))
                    mod_str = datetime.datetime.fromtimestamp(st_info.st_mtime, tz=datetime.timezone.utc).date().isoformat()
                    entries.append({
                        "relPath": rel_str,
                        "stagedPath": str(fp),
                        "ownedStaged": False,  # NEVER move/delete user's original local folder files!
                        "sizeBytes": file_sz,
                        "modifiedAt": mod_str,
                    })
                except OSError:
                    continue
    else:
        raw_files = body.get("files") if isinstance(body.get("files"), list) else []
        if not raw_files:
            return [], [], 0, "أدخل مسار مجلد محلي أو اختر ملفات المجلد.", 400
        for rf in raw_files[:50]:
            if not isinstance(rf, dict):
                continue
            rel_p = str(rf.get("relPath") or rf.get("name") or "").strip()
            b64 = str(rf.get("base64Data") or "").strip()
            if not rel_p or not b64 or len(b64) > 36_000_000:
                continue
            try:
                raw_b = base64.b64decode(b64, validate=True)
            except Exception:
                continue
            if len(raw_b) > 25 * 1024 * 1024:
                skipped_oversized += 1
                continue
            raw_mime = str(rf.get("mimeType") or "").strip()[:100]
            safe_mime = raw_mime if re.fullmatch(r"[A-Za-z0-9.+\-]+/[A-Za-z0-9.+\-]+", raw_mime) else ""
            entries.append({
                "relPath": rel_p,
                "fileBytes": raw_b,
                "mimeType": safe_mime,
                "modifiedAt": str(rf.get("modifiedAt") or "").strip()[:80],
            })
    return entries, extra_folders, skipped_oversized, "", 200


def _is_forbidden_library_dir(cand: Path) -> bool:
    try:
        res = cand.resolve()
        protected_roots = [FILES_DIR.resolve(), PDF_TEXT_DIR.resolve(), APP_DIR.resolve()]
        if "DATA_DIR" in globals():
            protected_roots.append(DATA_DIR.resolve())
        if "DB_PATH" in globals():
            protected_roots.append(DB_PATH.parent.resolve())
        for protected in protected_roots:
            if res == protected or res.is_relative_to(protected) or protected.is_relative_to(res):
                return True
        if os.name == "nt":
            for env_k in ("SystemRoot", "WINDIR", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"):
                ev = os.environ.get(env_k, "")
                if ev:
                    ep = Path(ev).resolve()
                    if res == ep or res.is_relative_to(ep):
                        return True
        else:
            for sys_root in ("/etc", "/usr", "/bin", "/sbin", "/var", "/proc", "/sys", "/dev", "/System", "/Library"):
                sp = Path(sys_root)
                if res == sp or res.is_relative_to(sp):
                    return True
        try:
            home_p = Path.home().resolve()
            if res == home_p or (home_p.parent != home_p and res == home_p.parent):
                return True
        except Exception:
            pass
        if any(part.lower() in (".ssh", ".aws", ".gnupg", ".kube", ".azure", ".config", ".docker", ".git", ".npm") for part in res.parts):
            return True
        low_parts = [part.lower() for part in res.parts]
        if "appdata" in low_parts:
            ai = low_parts.index("appdata")
            if ai + 1 >= len(low_parts):
                return True
            sub = low_parts[ai + 1]
            if sub in ("roaming", "locallow"):
                return True
            if sub == "local" and ai + 2 < len(low_parts) and low_parts[ai + 2] in (
                "google", "microsoft", "mozilla", "bravesoftware", "packages", "discord", "telegram desktop"
            ):
                return True
    except Exception:
        return True
    return False


def _norm_file_key(name: str) -> str:
    return re.sub(r"[\s_\-]+", "", str(name or "").strip().lower())


GENERIC_PDF_NAMES = {"document.pdf", "saved.pdf", "file.pdf", "attachment.pdf"}


def find_missing_pdfs(candidates: list) -> list:
    """Returns candidate PDFs that are not yet saved locally and fit within maxAutoPdfMb."""
    with DB_LOCK:
        settings = DB.get("settings") or {}
        if not settings.get("autoDownloadPdfs", True):
            return []
        max_mb = max(1, min(pdf_library.MAX_ALLOWED_PDF_MB, int(settings.get("maxAutoPdfMb") or pdf_library.DEFAULT_MAX_PDF_MB)))
        cap_bytes = max_mb * 1024 * 1024
        files_meta = DB.get("filesMeta") or {}
        existing_urls = set()
        existing_course_names = set()
        existing_shas = set()
        for fm in files_meta.values():
            if not isinstance(fm, dict):
                continue
            su = str(fm.get("sourceUrl") or "").rstrip("/").lower()
            if su:
                existing_urls.add(su)
            onm = _norm_file_key(fm.get("originalName") or "")
            cnm = _norm_file_key(fm.get("courseName") or "general")
            if onm and not su:
                existing_course_names.add((cnm, onm))
            sha = str(fm.get("sha256") or "").lower().strip()
            if sha:
                existing_shas.add(sha)

    missing = []
    seen = set()
    for c in (candidates or [])[:200]:
        if not isinstance(c, dict):
            continue
        nm = str(c.get("name") or "").strip()[:160]
        url = sanitize_url(str(c.get("url") or c.get("downloadUrl") or ""))
        size_b = int(c.get("sizeBytes") or 0)
        sha = str(c.get("sha256") or "").lower().strip()
        course_val = str(c.get("course") or c.get("courseGuess") or "").strip()[:120]
        if not nm and not url:
            continue
        if size_b > cap_bytes:
            continue
        if sha and sha in existing_shas:
            continue
        url_key = url.rstrip("/").lower() if url else ""
        nm_key = _norm_file_key(nm)
        c_key = _norm_file_key(course_val or "general")
        if url_key and url_key in existing_urls:
            continue
        if not url_key and nm_key and (c_key, nm_key) in existing_course_names:
            continue
        dedup_k = url_key or f"{c_key}|{nm_key}"
        if dedup_k in seen:
            continue
        seen.add(dedup_k)
        missing.append({
            "name": nm or "document.pdf",
            "url": url,
            "course": course_val,
            "taskId": str(c.get("taskId") or "").strip()[:80],
            "sizeBytes": size_b,
        })
    return missing


def process_synced_pdf_upload(payload: dict) -> dict:
    """Saves a single uploaded PDF into FILES_DIR + mirror library, extracts intelligence, links task & reviewInbox."""
    global SYNC_VERSION
    file_name = str(payload.get("fileName") or "document.pdf").strip()[:160]
    course_name = str(payload.get("courseName") or payload.get("course") or "General").strip()[:120]
    task_id = str(payload.get("taskId") or "").strip()[:80]
    source_url = sanitize_url(str(payload.get("sourceUrl") or ""))
    source_type = str(payload.get("sourceType") or "teams").strip()[:40]
    caption = str(payload.get("caption") or "").strip()[:1000]
    b64 = str(payload.get("base64Data") or "").strip()

    with DB_LOCK:
        settings = DB.get("settings") or {}
        max_cfg_mb = int(settings.get("maxAutoPdfMb") or pdf_library.DEFAULT_MAX_PDF_MB)
        upload_cap_mb = max(1, min(pdf_library.MAX_ALLOWED_PDF_MB, max_cfg_mb))
        sem_id = settings.get("activeSemesterId")
        sem_courses = [dict(c) for c in DB["courses"] if c.get("semesterId") == sem_id]
        api_key = str(settings.get("geminiApiKey") or "").strip()

    # Check encoded base64 length BEFORE decoding (4/3 expansion + padding margin)
    max_b64_len = int(upload_cap_mb * 1024 * 1024 * 4 / 3) + 1024
    if not b64 or len(b64) > max_b64_len:
        return {"ok": False, "error": f"حجم الملف يجب أن يكون أقل من {upload_cap_mb} MB", "status": 400}

    try:
        raw_bytes = base64.b64decode(b64, validate=True)
    except Exception:
        return {"ok": False, "error": "بيانات ملف الـ PDF غير صالحة", "status": 400}

    if not raw_bytes or len(raw_bytes) > upload_cap_mb * 1024 * 1024:
        return {"ok": False, "error": f"حجم الملف يجب أن يكون أقل من {upload_cap_mb} MB", "status": 400}
    if not raw_bytes.startswith(pdf_library.PDF_MAGIC):
        return {"ok": False, "error": "محتوى الملف ليس PDF صالحاً", "status": 400}

    # For WhatsApp PDFs, attempt to mirror under the matched course instead of the group name
    matched_wa_course = None
    if source_type == "whatsapp" and sem_courses:
        matched_wa_course = sync_engine.match_course_from_text(f"{file_name}\n{caption}", sem_courses)
        if matched_wa_course:
            course_name = str(matched_wa_course.get("name") or course_name)

    now = iso_now()
    lib_dir = get_effective_pdf_library_dir()
    intel = pdf_library.extract_pdf_intelligence(raw_bytes, file_name, sem_courses, api_key=api_key)

    with PDF_UPLOAD_LOCK:
        with DB_LOCK:
            files_meta_snapshot = dict(DB["filesMeta"])
        saved = pdf_library.save_pdf_to_library(
            raw_bytes,
            file_name,
            course_name,
            FILES_DIR,
            lib_dir,
            PDF_TEXT_DIR,
            files_meta_snapshot,
            now,
            source_url=source_url,
            source_type=source_type,
            intel=intel,
            max_mb=upload_cap_mb,
        )
        if not saved.get("ok"):
            return {"ok": False, "error": saved.get("error") or "تعذّر حفظ الملف", "status": 400}

        fid = saved["fileId"]
        linked_task_id = ""
        due_backfilled = False
        schedule_queued = False

        with DB_LOCK:
            DB["filesMeta"][fid] = saved["meta"]
            norm_fn = _norm_file_key(file_name)
            is_generic_name = file_name.strip().lower() in GENERIC_PDF_NAMES
            src_low = source_url.rstrip("/").lower() if source_url else ""
            course_low = _norm_file_key(course_name)
            course_ids_matching = {
                c.get("id") for c in DB["courses"]
                if c.get("semesterId") == sem_id and course_low and _norm_file_key(c.get("name") or "") == course_low
            }
            free_slots = DB["settings"].get("freeSlots") or []

            target_task = None
            if task_id:
                target_task = next((t for t in DB["tasks"] if t.get("id") == task_id), None)

            if target_task is not None:
                atts = target_task.setdefault("attachments", [])
                matched_att = next(
                    (a for a in atts if (src_low and str(a.get("originalUrl") or "").rstrip("/").lower() == src_low) or (not is_generic_name and _norm_file_key(a.get("name") or "") == norm_fn)),
                    None,
                )
                if matched_att is not None:
                    matched_att["localFileId"] = fid
                else:
                    atts.append({"id": safe_id("att"), "name": saved["meta"]["originalName"], "originalUrl": source_url, "localFileId": fid})
                linked_task_id = target_task["id"]
            else:
                # Pass 1: exact sourceUrl match across semester
                if src_low:
                    for t in DB["tasks"]:
                        if t.get("semesterId") != sem_id:
                            continue
                        for a in (t.get("attachments") or []):
                            if str(a.get("originalUrl") or "").rstrip("/").lower() == src_low:
                                a["localFileId"] = fid
                                target_task = t
                                linked_task_id = t["id"]
                                break
                        if target_task is not None:
                            break
                # Pass 2: same-course normalized filename match (skip generic fallback names)
                if target_task is None and norm_fn and not is_generic_name and course_ids_matching:
                    for t in DB["tasks"]:
                        if t.get("semesterId") != sem_id or t.get("courseId") not in course_ids_matching:
                            continue
                        for a in (t.get("attachments") or []):
                            if _norm_file_key(a.get("name") or "") == norm_fn:
                                a["localFileId"] = fid
                                target_task = t
                                linked_task_id = t["id"]
                                break
                        if target_task is not None:
                            break

            if target_task is not None:
                if intel.get("extractedDueAt") and not str(target_task.get("dueAt") or "").strip() and target_task.get("type") not in ("material", "grade"):
                    target_task["dueAt"] = intel["extractedDueAt"]
                    target_task["sentReminderKeys"] = []
                    if target_task.get("status") != "done":
                        target_task["studyBlocks"] = generate_task_study_blocks(target_task, free_slots)
                    due_backfilled = True
                target_task["updatedAt"] = now

            if intel.get("isExamSchedule") and intel.get("detectedExams"):
                queued = queue_review_item(
                    DB,
                    {
                        "kind": "exam_schedule",
                        "title": f"جدول امتحانات مكتشف: {saved['meta']['originalName']}",
                        "fileId": fid,
                        "fileName": saved["meta"]["originalName"],
                        "courseName": course_name,
                        "sourceType": source_type,
                        "sourceName": course_name or source_type,
                        "confidence": 0.92,
                        "exams": intel["detectedExams"][:60],
                        "tracks": intel.get("tracks") or [],
                        "notes": caption[:500],
                    },
                    now,
                )
                schedule_queued = bool(queued)
                if queued:
                    DB["settings"]["lastSchedulePdfId"] = fid
                    DB["settings"]["lastSchedulePdfName"] = saved["meta"]["originalName"]

            SYNC_VERSION += 1
            save_db(DB)

    if schedule_queued:
        enqueue_desktop_notification(
            "مسار • تم اكتشاف جدول امتحانات PDF",
            f"«{saved['meta']['originalName']}» جاهز في صندوق المراجعة لاعتماد {len(intel['detectedExams'])} امتحان بضغطة واحدة.",
            "",
            True,
        )

    return {
        "ok": True,
        "fileId": fid,
        "deduplicated": bool(saved.get("deduplicated")),
        "mirrorPath": saved["mirrorPath"],
        "pageCount": int(intel.get("pageCount") or 0),
        "hasText": bool(intel.get("hasText")),
        "extractedDueAt": str(intel.get("extractedDueAt") or ""),
        "dueBackfilled": due_backfilled,
        "linkedTaskId": linked_task_id,
        "isExamSchedule": bool(intel.get("isExamSchedule")),
        "detectedExamCount": len(intel.get("detectedExams") or []),
        "scheduleQueued": schedule_queued,
    }


def _extract_sender_from_pre_meta(pre_meta: str) -> str:
    s = str(pre_meta or "").strip()
    if not s:
        return ""
    m = re.search(r"\]\s*([^:\]]{1,80}):\s*$", s)
    if m:
        return m.group(1).strip()[:100]
    return ""


def upsert_whatsapp_chat_messages(
    db: dict,
    group_name: str,
    raw_messages: list,
    subtitle: str = "",
    members_count: int = 0,
    now_iso: str = "",
    skip_sig_dedup: bool = False,
    stats_out: dict = None,
) -> tuple:
    """Upserts WhatsApp chat messages into db['whatsappChats'][group_name] with deduplication.
    Returns (changes_count, chat_entry, last_message_or_none).
    """
    clean_g = str(group_name or "").strip()[:120]
    if not clean_g or clean_g.lower() in _WA_FORBIDDEN_KEYS:
        return 0, None, None
    now_s = now_iso or iso_now()
    chats = db.setdefault("whatsappChats", {})
    if not isinstance(chats, dict):
        chats = {}
        db["whatsappChats"] = chats

    # Case-insensitive reuse of existing group key
    actual_key = clean_g
    for k in list(chats.keys()):
        if str(k).strip().lower() == clean_g.lower():
            actual_key = k
            break

    entry = chats.get(actual_key)
    if not isinstance(entry, dict):
        entry = {
            "groupName": actual_key,
            "subtitle": "",
            "membersCount": 0,
            "lastSyncedAt": now_s,
            "messages": [],
        }
        chats[actual_key] = entry

    changes = 0
    clean_sub = str(subtitle or "").strip()[:240]
    if clean_sub and clean_sub != entry.get("subtitle"):
        entry["subtitle"] = clean_sub
        changes += 1
    mc_int = _safe_wa_members_count(members_count)
    if mc_int > 0 and mc_int != _safe_wa_members_count(entry.get("membersCount")):
        entry["membersCount"] = mc_int
        changes += 1

    msgs = list(entry.get("messages") or [])
    ext_idx = {}
    sig_idx = {}
    for i, ex in enumerate(msgs):
        ext_id = str(ex.get("externalMessageId") or "").strip()
        if ext_id:
            ext_idx[ext_id] = i
        sig = (
            str(ex.get("direction") or "in"),
            str(ex.get("sender") or "").strip().lower(),
            re.sub(r"\s+", " ", str(ex.get("text") or "")).strip().lower()[:120],
            str(ex.get("timestamp") or "")[:16],
        )
        sig_idx[sig] = i

    status_rank = {"sent": 1, "delivered": 2, "read": 3}
    last_msg = None
    added_msgs = 0
    dup_msgs = 0

    for raw in (raw_messages or [])[:200]:
        if not isinstance(raw, dict):
            continue
        direction = "out" if raw.get("direction") == "out" else "in"
        pre_meta = str(raw.get("preMeta") or "").strip()
        text = str(raw.get("text") or "").strip()
        if not text and raw.get("rawText"):
            rt = str(raw.get("rawText") or "").strip()
            m_pm = re.match(r"^\[Posted:\s*([^\]]+)\]\s*", rt, re.I)
            if m_pm:
                if not pre_meta:
                    pre_meta = m_pm.group(1).strip()
                text = rt[m_pm.end():].strip()
            else:
                text = rt
        text = text[:3000]

        raw_atts = raw.get("attachments") if isinstance(raw.get("attachments"), list) else []
        clean_atts = []
        for a in raw_atts[:8]:
            if not isinstance(a, dict):
                continue
            clean_atts.append({
                "id": str(a.get("id") or safe_id("att"))[:60],
                "name": str(a.get("name") or "مرفق").strip()[:140],
                "originalUrl": sanitize_url(str(a.get("originalUrl") or "")),
                **({"localFileId": str(a["localFileId"])[:80]} if a.get("localFileId") else {}),
            })
        if not text and not clean_atts:
            continue

        sender = str(raw.get("sender") or _extract_sender_from_pre_meta(pre_meta) or ("أنت" if direction == "out" else "عضو في الجروب")).strip()[:100]
        raw_status = str(raw.get("status") or "").lower()
        status = raw_status if (direction == "out" and raw_status in status_rank) else ("delivered" if direction == "out" else "")
        ts_raw = str(raw.get("timestamp") or "").strip()
        ts_parsed = parse_iso(ts_raw) if ts_raw else None
        if ts_parsed:
            ts_iso = ts_parsed.isoformat().replace("+00:00", "Z")
        elif pre_meta:
            ph_dt, _rest = sync_engine.parse_posted_header(f"[Posted: {pre_meta}] ")
            ts_iso = ph_dt.astimezone(datetime.timezone.utc).isoformat().replace("+00:00", "Z") if ph_dt else now_s
        else:
            ts_iso = now_s

        ext_id = str(raw.get("externalMessageId") or "").strip()[:240]
        sender_color = _sanitize_wa_css_color(raw.get("senderColor"))
        date_divider = str(raw.get("dateDivider") or "").strip()[:48]
        q_sender = str(raw.get("quotedSender") or "").strip()[:100]
        q_text = str(raw.get("quotedText") or "").strip()[:300]
        linked_tid = str(raw.get("linkedTaskId") or "").strip()[:80]
        sig = (direction, sender.lower(), re.sub(r"\s+", " ", text).strip().lower()[:120], ts_iso[:16])

        hit_i = None
        if not skip_sig_dedup:
            hit_i = ext_idx.get(ext_id) if (ext_id and ext_id in ext_idx) else sig_idx.get(sig)
        elif ext_id and ext_id in ext_idx:
            hit_i = ext_idx[ext_id]
        if hit_i is not None:
            ex = msgs[hit_i]
            updated = False
            if direction == "out" and status_rank.get(status, 0) > status_rank.get(str(ex.get("status") or ""), 0):
                ex["status"] = status
                updated = True
            if sender_color and not ex.get("senderColor"):
                ex["senderColor"] = sender_color
                updated = True
            if date_divider and not ex.get("dateDivider"):
                ex["dateDivider"] = date_divider
                updated = True
            if linked_tid and not ex.get("linkedTaskId"):
                ex["linkedTaskId"] = linked_tid
                updated = True
            if clean_atts and not ex.get("attachments"):
                ex["attachments"] = clean_atts
                updated = True
            if updated:
                changes += 1
            dup_msgs += 1
            last_msg = ex
            continue

        new_msg = {
            "id": str(raw.get("id") or safe_id("wam"))[:80],
            "externalMessageId": ext_id,
            "groupName": actual_key,
            "sender": sender,
            "senderColor": sender_color,
            "direction": direction,
            "status": status,
            "text": text,
            "timestamp": ts_iso,
            "dateDivider": date_divider,
            "quotedSender": q_sender,
            "quotedText": q_text,
            "attachments": clean_atts,
            "linkedTaskId": linked_tid,
        }
        new_idx = len(msgs)
        msgs.append(new_msg)
        if ext_id:
            ext_idx[ext_id] = new_idx
        sig_idx[sig] = new_idx
        changes += 1
        added_msgs += 1
        last_msg = new_msg

    # Keep chronologically sorted and capped at 200 latest messages per group
    msgs.sort(key=lambda x: str(x.get("timestamp") or ""))
    entry["messages"] = msgs[-200:]
    if changes > 0:
        entry["lastSyncedAt"] = now_s
    if isinstance(stats_out, dict):
        stats_out["added"] = added_msgs
        stats_out["duplicates"] = dup_msgs

    # Enforce max 25 groups
    if len(chats) > 25:
        keep_keys = sorted(chats.keys(), key=lambda k: str((chats[k] or {}).get("lastSyncedAt") or ""), reverse=True)[:25]
        db["whatsappChats"] = {k: chats[k] for k in keep_keys}

    return changes, entry, last_msg


def ingest_synced_payload(payload: dict) -> dict:
    """Core Auto-Sync ingest pipeline (used by Teams/WhatsApp Extension AND Telegram Polling)."""
    global SYNC_VERSION
    source_type = payload.get("sourceType") if payload.get("sourceType") in ("teams", "whatsapp", "telegram", "outlook") else "teams"
    active_course = str(payload.get("activeCourse") or "").strip()[:120]
    default_source_name = (
        "WhatsApp" if source_type == "whatsapp" else ("Outlook" if source_type == "outlook" else "Microsoft Teams")
    )
    source_name = str(payload.get("sourceName") or active_course or default_source_name)[:160]
    channel_url = sanitize_url(str(payload.get("channelUrl") or ""))
    confirmed_only = bool(payload.get("confirmedCoursesOnly", False))
    raw_courses = [str(c).strip()[:120] for c in (payload.get("courses") or []) if str(c).strip()][:40]
    raw_items = list(payload.get("items") or [])[:35]
    raw_structured = list(payload.get("structuredItems") or [])[:40]
    _raw_sf = payload.get("sharedFiles")
    raw_shared_files = _raw_sf[:600] if isinstance(_raw_sf, list) else []
    _raw_sfolders = payload.get("sharedFolders")
    raw_shared_folders = _raw_sfolders[:300] if isinstance(_raw_sfolders, list) else []
    skip_review = bool(payload.get("skipReview", False))
    page_text = str(payload.get("pageText") or "").strip()
    page_links = [sanitize_url(str(u)) for u in (payload.get("pageLinks") or []) if sanitize_url(str(u))][:35]

    # Collect human-readable labels captured by the extension
    captured_labels = {}
    for r in raw_items:
        for m in (r.get("attachmentMeta") or []):
            u = sanitize_url(str(m.get("url") or ""))
            nm = str(m.get("name") or "").strip()[:140]
            if u and nm and not sync_engine.is_cryptic_name(nm):
                captured_labels[u] = nm

    generic_course_names = {
        "microsoft teams", "teams", "whatsapp", "whatsapp web", "general",
        "shared", "files", "documents", "posts", "all teams", "عامة", "الملفات", "المشتركة",
    }

    def _slug_alnum_ro(s: str) -> str:
        return re.sub(r"[^a-z0-9\u0600-\u06ff]+", "", str(s or "").lower())

    def _match_existing_course_readonly(c_name: str, url_hint: str, sem_courses: list):
        clean = str(c_name or "").strip()[:120]
        if clean.lower() in generic_course_names:
            clean = ""
        slug_hint = ""
        if url_hint:
            m_site = re.search(r"/(?:sites|teams)/([^/?#]+)", str(url_hint), re.I)
            if m_site:
                slug_hint = urllib.parse.unquote(m_site.group(1)).strip()
        if slug_hint:
            sh_slug = _slug_alnum_ro(slug_hint)
            sh_spaced = re.sub(r"([a-z])([A-Z])", r"\1 \2", slug_hint)
            sh_toks = {t for t in re.sub(r"[^a-z0-9\u0600-\u06ff]+", " ", sh_spaced.lower()).split() if len(t) >= 3 and t not in ("fall", "spring", "summer", "anu", "fcds", "intro", "and", "the", "2025", "2026", "2027")}
            if len(sh_slug) >= 5:
                for c in sem_courses:
                    c_slug = _slug_alnum_ro(c.get("name", ""))
                    if c_slug and (sh_slug == c_slug or sh_slug in c_slug or c_slug in sh_slug):
                        return c
            if sh_toks:
                best_c = None
                best_hits = 0
                for c in sem_courses:
                    c_toks = {t for t in re.sub(r"[^a-z0-9\u0600-\u06ff]+", " ", c.get("name", "").lower()).split() if len(t) >= 3 and t not in ("fall", "spring", "summer", "anu", "fcds", "intro", "and", "the", "2025", "2026", "2027")}
                    hits = len(sh_toks & c_toks)
                    if hits > best_hits:
                        best_hits = hits
                        best_c = c
                if best_c and best_hits >= 1:
                    return best_c
        if clean:
            low = clean.lower()
            clean_slug = _slug_alnum_ro(clean)
            for c in sem_courses:
                cname_low = c.get("name", "").lower()
                if cname_low == low or (c.get("teamsChannel") and c["teamsChannel"].lower() == low) or (c.get("code") and c["code"].lower() in low):
                    return c
                if len(low) >= 4 and (low in cname_low or cname_low in low):
                    return c
                if len(clean_slug) >= 6 and clean_slug == _slug_alnum_ro(cname_low):
                    return c
        return None

    with DB_LOCK:
        sem_id = DB["settings"]["activeSemesterId"]
        api_key = str(DB["settings"].get("geminiApiKey") or "").strip()
        existing_sem_courses = [c for c in DB["courses"] if c.get("semesterId") == sem_id]
        existing_sem_tasks = [t for t in DB["tasks"] if t.get("semesterId") == sem_id]

    def _add_trusted_to_map(target_map: dict, keys: list, author_raw: str):
        clean_a = sync_engine.clean_author_display_name(author_raw)
        if sync_engine.is_system_author(clean_a):
            return
        for k in keys:
            kk = str(k or "").strip()
            if not kk:
                continue
            target_map[kk] = sync_engine.merge_trusted_authors(target_map.get(kk) or [], [clean_a])

    def _keys_for_course_name(c_obj, c_name_raw: str) -> list:
        keys = []
        if isinstance(c_obj, dict):
            if c_obj.get("id"):
                keys.append(str(c_obj["id"]))
            for fld in ("name", "teamsChannel"):
                val = str(c_obj.get(fld) or "").strip()
                if val and val.lower() not in generic_course_names:
                    keys.append(val.lower())
                    sl = _slug_alnum_ro(val)
                    if sl:
                        keys.append(sl)
        cn = str(c_name_raw or "").strip()
        if cn and cn.lower() not in generic_course_names:
            keys.append(cn.lower())
            sl = _slug_alnum_ro(cn)
            if sl:
                keys.append(sl)
        return keys

    def _lookup_trusted_map(target_map: dict, c_obj, c_name_raw: str) -> list:
        cands = []
        for k in _keys_for_course_name(c_obj, c_name_raw):
            if k in target_map:
                cands.extend(target_map[k])
        return sync_engine.merge_trusted_authors([], cands)

    trusted_by_course_key = {}
    if source_type == "teams":
        for ec in existing_sem_courses:
            ec_authors = sync_engine.extract_trusted_authors_from_course(ec, existing_sem_tasks)
            if ec_authors:
                ekeys = _keys_for_course_name(ec, "")
                for a in ec_authors:
                    _add_trusted_to_map(trusted_by_course_key, ekeys, a)

        # Pre-harvest staff authors from incoming Shared folders & files BEFORE filtering raw_items
        base_sf_course = active_course or (raw_courses[0] if raw_courses else "")
        base_mc = _match_existing_course_readonly(base_sf_course, channel_url, existing_sem_courses)
        for rf in raw_shared_folders:
            if not isinstance(rf, dict):
                continue
            rf_path = rf.get("path") if isinstance(rf.get("path"), list) else rf.get("folderPath")
            if not sync_engine.is_staff_learnable_folder(rf_path or rf.get("folder") or ""):
                continue
            mod_by_rf = sync_engine.clean_author_display_name(rf.get("modifiedBy") or "")
            if not sync_engine.is_system_author(mod_by_rf):
                _add_trusted_to_map(trusted_by_course_key, _keys_for_course_name(base_mc, base_sf_course), mod_by_rf)
        for sf in raw_shared_files:
            if not isinstance(sf, dict):
                continue
            sf_folder = sf.get("folderPath") or sf.get("folder") or ""
            if not sync_engine.is_staff_learnable_folder(sf_folder):
                continue
            mod_by_sf = sync_engine.clean_author_display_name(sf.get("modifiedBy") or "")
            if sync_engine.is_system_author(mod_by_sf):
                continue
            sf_c_raw = str(sf.get("courseGuess") or base_sf_course).strip()
            sf_url = sanitize_url(str(sf.get("downloadUrl") or sf.get("viewUrl") or channel_url))
            sf_mc = _match_existing_course_readonly(sf_c_raw, sf_url, existing_sem_courses)
            target_keys = _keys_for_course_name(sf_mc, "") if sf_mc else _keys_for_course_name(None, sf_c_raw)
            _add_trusted_to_map(trusted_by_course_key, target_keys, mod_by_sf)

    # Filter Microsoft Teams student posts & replies using learned per-course trusted staff authors
    filtered_student_count = 0
    had_raw_teams_items = bool(source_type == "teams" and raw_items)
    if source_type == "teams" and raw_items:
        kept_raw_items = []
        for r in raw_items:
            if not isinstance(r, dict):
                continue
            if r.get("manualClip"):
                kept_raw_items.append(r)
                continue
            cg = str(r.get("courseGuess") or active_course or (raw_courses[0] if raw_courses else "")).strip()
            raw_txt = str(r.get("rawText") or "")
            exp_author = sync_engine.clean_author_display_name(r.get("author") or "")
            if not exp_author:
                exp_author = sync_engine.clean_author_display_name(
                    sync_engine.clean_teams_or_wa_post(raw_txt, cg).get("author") or ""
                )
            is_reply = bool(r.get("isReply", False))
            if sync_engine.is_official_teams_assignment_card(exp_author, raw_txt, bool(r.get("isAssignmentCard")), is_reply=is_reply):
                kept_raw_items.append(r)
                continue
            mc = _match_existing_course_readonly(cg, channel_url, existing_sem_courses)
            trusted_list = _lookup_trusted_map(trusted_by_course_key, mc, cg)
            if trusted_list:
                if is_reply:
                    if not exp_author or not sync_engine.is_trusted_course_author(exp_author, trusted_list):
                        filtered_student_count += 1
                        continue
                elif exp_author and not sync_engine.is_trusted_course_author(exp_author, trusted_list):
                    filtered_student_count += 1
                    continue
            else:
                has_att = bool(r.get("attachmentMeta") or r.get("attachmentUrls"))
                if is_reply and not has_att:
                    filtered_student_count += 1
                    continue
            kept_raw_items.append(r)
        raw_items = kept_raw_items

    # Never pass unattributed raw Teams mainPane.innerText to Gemini/offline extraction
    # when student posts were filtered, structured items exist, or the course already has trustedAuthors.
    if source_type == "teams" and page_text:
        pg_mc = _match_existing_course_readonly(active_course or (raw_courses[0] if raw_courses else ""), channel_url, existing_sem_courses)
        pg_trusted = _lookup_trusted_map(trusted_by_course_key, pg_mc, active_course or (raw_courses[0] if raw_courses else ""))
        if filtered_student_count > 0 or had_raw_teams_items or bool(pg_trusted):
            page_text = ""

    # Build combined text for batch extraction
    post_chunks = []
    all_links = list(page_links)
    for r in raw_items:
        txt = str(r.get("rawText") or "").strip()
        if not txt:
            continue
        cg = str(r.get("courseGuess") or active_course).strip()
        hdr = f"--- COURSE: {cg} ---\n" if cg else ""
        r_urls = [sanitize_url(str(u)) for u in (r.get("attachmentUrls") or []) if sanitize_url(str(u))]
        for u in r_urls:
            if u not in all_links:
                all_links.append(u)
        lnks_line = ("\nLinks: " + " | ".join(r_urls)) if r_urls else ""
        post_chunks.append(f"{hdr}{txt}{lnks_line}")
    if page_text:
        post_chunks.append(page_text)
    combined_text = "\n===\n".join(post_chunks)[:14000]

    extracted_courses = []
    extracted_items = []

    if combined_text and len(combined_text) >= 15 and api_key:
        try:
            batch = sync_engine.gemini_extract_batch(
                api_key,
                combined_text,
                raw_courses or [c["name"] for c in existing_sem_courses],
                active_course,
                all_links,
            )
            extracted_courses = [str(c).strip() for c in (batch.get("courses") or []) if str(c).strip()]
            extracted_items = [it for it in (batch.get("items") or []) if it and it.get("isAcademicRelevant", True) and str(it.get("title") or "").strip()]
        except Exception:
            extracted_items = []

    if not extracted_items and (raw_items or len(page_text) >= 25):
        off_batch = sync_engine.offline_extract_batch(
            raw_items,
            page_text,
            existing_sem_courses,
            active_course,
            offline_extract_message,
            trusted_authors_by_course=trusted_by_course_key if source_type == "teams" else None,
        )
        extracted_items = off_batch.get("items") or []

    # Optional Gemini 2.5 Flash auto-triage on non-structured text items (fail-open)
    ai_dismissed_count = 0
    ai_duplicate_count = 0
    with DB_LOCK:
        auto_ai_review = bool((DB.get("settings") or {}).get("geminiAutoReview", True))
        existing_ctx = []
        if api_key and auto_ai_review and extracted_items:
            for et in DB.get("tasks") or []:
                if not isinstance(et, dict) or et.get("semesterId") != sem_id or et.get("completed"):
                    continue
                ec = next((c["name"] for c in existing_sem_courses if c.get("id") == et.get("courseId")), "")
                existing_ctx.append({
                    "id": str(et.get("id") or ""),
                    "title": str(et.get("title") or ""),
                    "type": str(et.get("type") or ""),
                    "courseName": ec,
                    "dueAt": str(et.get("dueAt") or ""),
                })
    if api_key and auto_ai_review and extracted_items:
        ai_candidates = []
        cand_map = {}
        for idx_i, it_i in enumerate(extracted_items):
            if not isinstance(it_i, dict) or it_i.get("_structured") or it_i.get("manualClip"):
                continue
            it_type_i = str(it_i.get("type") or "").lower()
            has_real_file = bool(it_i.get("mediaFiles") or it_i.get("attachmentUrls"))
            if it_type_i == "material" and has_real_file:
                continue
            if len(ai_candidates) >= 25:
                break
            cid_key = f"ing_{idx_i}"
            cand_map[cid_key] = idx_i
            ai_candidates.append({
                "id": cid_key,
                "title": str(it_i.get("title") or "")[:180],
                "type": it_type_i,
                "courseGuess": str(it_i.get("courseGuess") or active_course or "")[:100],
                "dueAt": str(it_i.get("dueAt") or "")[:40],
                "sourceType": source_type,
                "author": str(it_i.get("author") or "")[:80],
                "textSnippet": str(it_i.get("originalMessage") or it_i.get("notes") or "")[:350],
            })
        if ai_candidates:
            try:
                rev_out = sync_engine.gemini_review_items(
                    api_key,
                    ai_candidates,
                    existing_sem_courses,
                    existing_ctx[-40:],
                )
                if rev_out.get("ok"):
                    drop_indices = set()
                    for rr in rev_out.get("results") or []:
                        pos = cand_map.get(rr.get("id"))
                        if pos is None:
                            continue
                        target_it = extracted_items[pos]
                        v = rr.get("verdict")
                        cf = float(rr.get("confidence", 0.5))
                        orig_type_i = str(target_it.get("type") or "").lower()
                        high_stakes = orig_type_i in ("exam", "quiz", "assignment", "project")
                        if v == "dismiss" and cf >= 0.78 and not high_stakes:
                            drop_indices.add(pos)
                            ai_dismissed_count += 1
                        elif v == "duplicate" and cf >= 0.80 and rr.get("duplicateOfId"):
                            drop_indices.add(pos)
                            ai_duplicate_count += 1
                        elif (v == "keep" and cf < 0.72) or (v in ("dismiss", "duplicate")):
                            target_it["_forceReview"] = True
                            target_it["_aiReview"] = rr
                        else:
                            target_it["_aiReview"] = rr
                            if rr.get("suggestedTitle"):
                                target_it["title"] = rr["suggestedTitle"]
                            if rr.get("suggestedType"):
                                target_it["type"] = rr["suggestedType"]
                            eff_t = str(rr.get("suggestedType") or target_it.get("type") or "").lower()
                            if rr.get("suggestedDueAt") and eff_t not in ("material", "grade"):
                                target_it["dueAt"] = rr["suggestedDueAt"]
                    if drop_indices:
                        extracted_items = [x for j, x in enumerate(extracted_items) if j not in drop_indices]
            except Exception as _ai_exc:
                LOGGER.warning("Gemini auto-review failed open: %s", type(_ai_exc).__name__)

    # Merge structured JSON items (Teams Net-Hook / Assignments / Calendar / Context Clipper) directly
    for sit in raw_structured:
        if not isinstance(sit, dict):
            continue
        s_title = str(sit.get("title") or "").strip()[:200]
        if not s_title:
            continue
        extracted_items.append({
            **sit,
            "title": s_title,
            "isAcademicRelevant": True,
            "_structured": bool(sit.get("structured", True)),
        })

    # Resolve public link titles for Drive/Forms/YouTube URLs
    resolved_titles = {}
    urls_to_check = set()
    for it in extracted_items:
        for u in (it.get("attachmentUrls") or []):
            cu = sanitize_url(str(u))
            if cu and cu not in captured_labels:
                urls_to_check.add(cu)
    for u in list(urls_to_check)[:12]:
        t_res = sync_engine.resolve_public_link_title(u)
        if t_res:
            resolved_titles[u] = t_res

    merged_labels = {**resolved_titles, **captured_labels}
    now = iso_now()
    courses_added = 0
    added_count = 0
    updated_count = 0
    duplicate_count = 0
    review_queued_count = 0
    deadline_changed_notices = []
    duplicate_titles = []
    newly_added_items = []
    tg_notify_cfg = (False, "", "")

    with DB_LOCK:
        sem_id = DB["settings"]["activeSemesterId"]
        tg_notify_cfg = (
            bool(DB["settings"].get("telegramEnabled") and DB["settings"].get("telegramBotToken") and DB["settings"].get("telegramChatId")),
            str(DB["settings"].get("telegramBotToken") or ""),
            str(DB["settings"].get("telegramChatId") or ""),
        )
        target_courses = raw_courses if confirmed_only else list(dict.fromkeys([*raw_courses, *extracted_courses]))

        GENERIC_COURSE_NAMES = {
            "microsoft teams", "teams", "whatsapp", "whatsapp web", "general",
            "shared", "files", "documents", "posts", "all teams", "عامة", "الملفات", "المشتركة",
        }

        def _slug_alnum(s: str) -> str:
            return re.sub(r"[^a-z0-9\u0600-\u06ff]+", "", str(s or "").lower())

        def find_or_create_course(c_name: str, url_hint: str = ""):
            nonlocal courses_added
            clean = str(c_name or "").strip()[:120]
            if clean.lower() in GENERIC_COURSE_NAMES:
                clean = ""

            # Extract SharePoint site slug from URL (e.g. /sites/ProgrammingIfall2026) FIRST
            # so a stale iframe/channel header never contaminates another course!
            slug_hint = ""
            if url_hint:
                m_site = re.search(r"/(?:sites|teams)/([^/?#]+)", str(url_hint), re.I)
                if m_site:
                    slug_hint = urllib.parse.unquote(m_site.group(1)).strip()

            if slug_hint:
                sh_slug = _slug_alnum(slug_hint)
                sh_spaced = re.sub(r"([a-z])([A-Z])", r"\1 \2", slug_hint)
                sh_toks = {t for t in re.sub(r"[^a-z0-9\u0600-\u06ff]+", " ", sh_spaced.lower()).split() if len(t) >= 3 and t not in ("fall", "spring", "summer", "anu", "fcds", "intro", "and", "the", "2025", "2026", "2027")}
                if len(sh_slug) >= 5:
                    for c in DB["courses"]:
                        if c.get("semesterId") != sem_id:
                            continue
                        c_slug = _slug_alnum(c.get("name", ""))
                        if c_slug and (sh_slug == c_slug or sh_slug in c_slug or c_slug in sh_slug):
                            return c
                if sh_toks:
                    best_c = None
                    best_hits = 0
                    for c in DB["courses"]:
                        if c.get("semesterId") != sem_id:
                            continue
                        c_toks = {t for t in re.sub(r"[^a-z0-9\u0600-\u06ff]+", " ", c.get("name", "").lower()).split() if len(t) >= 3 and t not in ("fall", "spring", "summer", "anu", "fcds", "intro", "and", "the", "2025", "2026", "2027")}
                        hits = len(sh_toks & c_toks)
                        if hits > best_hits:
                            best_hits = hits
                            best_c = c
                    if best_c and best_hits >= 1:
                        return best_c

            if clean:
                low = clean.lower()
                clean_slug = _slug_alnum(clean)
                for c in DB["courses"]:
                    if c.get("semesterId") != sem_id:
                        continue
                    cname_low = c.get("name", "").lower()
                    if cname_low == low or (c.get("teamsChannel") and c["teamsChannel"].lower() == low) or (c.get("code") and c["code"].lower() in low):
                        return c
                    if len(low) >= 4 and (low in cname_low or cname_low in low):
                        return c
                    if len(clean_slug) >= 6 and clean_slug == _slug_alnum(cname_low):
                        return c

            if slug_hint and not clean and slug_hint.lower() not in GENERIC_COURSE_NAMES:
                clean = re.sub(r"([a-z])([A-Z])", r"\1 \2", slug_hint).replace("_", " ").replace("-", " ").strip()[:120]

            if not clean or clean.lower() in GENERIC_COURSE_NAMES:
                return None

            idx = len(DB["courses"])
            new_c = {
                "id": safe_id("crs"),
                "semesterId": sem_id,
                "name": clean,
                "code": "",
                "color": COURSE_COLORS[idx % len(COURSE_COLORS)],
                "icon": COURSE_ICONS[idx % len(COURSE_ICONS)],
                "teamsChannel": clean if source_type == "teams" else "",
                "whatsappGroup": clean if source_type == "whatsapp" else "",
                "createdAt": now,
                "updatedAt": now,
            }
            DB["courses"].append(new_c)
            courses_added += 1
            return new_c

        for cname in target_courses:
            find_or_create_course(cname)

        def _store_inline_preview_file(fname: str, b64_data: str, mime_hint: str = "") -> str:
            if not b64_data or len(b64_data) > 14_500_000:
                return ""
            try:
                raw_bytes = base64.b64decode(b64_data)
                if not raw_bytes or len(raw_bytes) > 10_500_000:
                    return ""
                ext = Path(fname).suffix.lower()[:10] or (".jpg" if "jpeg" in mime_hint else (".png" if "png" in mime_hint else ".pdf"))
                if ext not in ALLOWED_UPLOAD_EXTS:
                    return ""
                if ext == ".pdf" and not raw_bytes.startswith(b"%PDF"):
                    return ""
                fid = f"f_{secrets.token_hex(10)}"
                stored = f"{fid}{ext}"
                (FILES_DIR / stored).write_bytes(raw_bytes)
                mime_t = mimetypes.guess_type(f"file{ext}")[0] or "application/octet-stream"
                DB["filesMeta"][fid] = {
                    "id": fid,
                    "originalName": fname[:160],
                    "mimeType": mime_t,
                    "sizeBytes": len(raw_bytes),
                    "storedFileName": stored,
                    "uploadedAt": now,
                }
                return fid
            except Exception:
                return ""

        for it in extracted_items:
            guess = str(it.get("courseGuess") or active_course or (raw_courses[0] if raw_courses else "")).strip()
            wa_group = active_course or source_name if source_type == "whatsapp" else ""
            matched_c = None if source_type == "whatsapp" else (find_or_create_course(guess) if guess else None)
            if source_type == "whatsapp":
                sem_courses_now = [c for c in DB["courses"] if c.get("semesterId") == sem_id]
                match_hay = f"{it.get('title') or ''}\n{it.get('notes') or ''}\n{guess}"
                matched_c = sync_engine.match_course_from_text(match_hay, sem_courses_now)
            cid = matched_c["id"] if matched_c else ""

            if (
                source_type == "teams"
                and not bool(it.get("manualClip", False))
                and not bool(it.get("_structured", False))
                and not sync_engine.is_official_teams_assignment_card(
                    str(it.get("author") or ""),
                    str(it.get("originalMessage") or it.get("notes") or ""),
                    bool(it.get("isAssignmentCard", False)),
                    is_reply=bool(it.get("isReply", False)),
                )
            ):
                eff_trusted = sync_engine.merge_trusted_authors(
                    (matched_c.get("trustedAuthors") or []) if isinstance(matched_c, dict) else [],
                    _lookup_trusted_map(trusted_by_course_key, matched_c, guess),
                )
                if eff_trusted:
                    it_author = sync_engine.clean_author_display_name(it.get("author") or "")
                    if (it.get("isReply") and (not it_author or not sync_engine.is_trusted_course_author(it_author, eff_trusted))) or (
                        it_author and not sync_engine.is_trusted_course_author(it_author, eff_trusted)
                    ):
                        filtered_student_count += 1
                        continue

            in_type = str(it.get("type") or "assignment")
            due_parsed = None if in_type in ("material", "grade") else parse_iso(str(it.get("dueAt") or ""))
            clean_due = due_parsed.isoformat().replace("+00:00", "Z") if due_parsed else ""
            if source_type == "whatsapp" and not clean_due and in_type not in ("material", "grade"):
                in_type = "wa_notice"

            item_urls = list(dict.fromkeys([sanitize_url(str(u)) for u in (it.get("attachmentUrls") or []) if sanitize_url(str(u))]))
            atts = []
            seen_att_urls = set()
            seen_att_names = set()

            # 0. Embedded media files captured directly (e.g. WhatsApp schedule photo / PDF)
            upgraded_wa_existing = False
            if source_type == "whatsapp":
                for mf_obj in (it.get("mediaFiles") or [])[:6]:
                    if not isinstance(mf_obj, dict):
                        continue
                    mn = str(mf_obj.get("name") or "").strip()[:140]
                    mb64 = str(mf_obj.get("base64Data") or "").strip()
                    mmime = str(mf_obj.get("mimeType") or "").strip()
                    if not mn or not mb64:
                        continue
                    norm_mn = re.sub(r"[\s_\-]+", "", mn.lower())
                    for ex_t in DB["tasks"]:
                        if ex_t.get("semesterId") != sem_id:
                            continue
                        if ex_t.get("sourceType") != "whatsapp" and ex_t.get("type") != "wa_notice":
                            continue
                        ex_grp = str(ex_t.get("whatsappGroup") or ex_t.get("sourceName") or "").strip().lower()
                        if wa_group and ex_grp and ex_grp != wa_group.lower():
                            continue
                        for ex_a in (ex_t.get("attachments") or []):
                            ex_an = re.sub(r"[\s_\-]+", "", str(ex_a.get("name") or "").lower())
                            if ex_an and ex_an == norm_mn and not ex_a.get("localFileId"):
                                lfid = _store_inline_preview_file(mn, mb64, mmime)
                                if lfid:
                                    ex_a["localFileId"] = lfid
                                    ex_t["updatedAt"] = now
                                    updated_count += 1
                                    upgraded_wa_existing = True
                                break
                        if upgraded_wa_existing:
                            break
                    if upgraded_wa_existing:
                        break
            if upgraded_wa_existing:
                continue

            for mf_obj in (it.get("mediaFiles") or [])[:6]:
                if not isinstance(mf_obj, dict):
                    continue
                mn = str(mf_obj.get("name") or "ملف واتساب.jpg").strip()[:140]
                mb64 = str(mf_obj.get("base64Data") or "").strip()
                mmime = str(mf_obj.get("mimeType") or "").strip()
                if not mn or mn.lower() in seen_att_names:
                    continue
                lfid = _store_inline_preview_file(mn, mb64, mmime) if mb64 else ""
                att_o = {"id": safe_id("att"), "name": mn, "originalUrl": ""}
                if lfid:
                    att_o["localFileId"] = lfid
                atts.append(att_o)
                seen_att_names.add(mn.lower())

            # 1. Explicit attachmentMeta from DOM (including Teams Fluent UI file cards + optional inline PDF bytes)
            for m in (it.get("attachmentMeta") or [])[:12]:
                nm = str(m.get("name") or "").strip()[:140]
                u = sanitize_url(str(m.get("url") or ""))
                mb64 = str(m.get("base64Data") or "").strip()
                mmime = str(m.get("mimeType") or "").strip()
                if not nm and not u:
                    continue
                if nm and sync_engine.is_cryptic_name(nm):
                    nm = sync_engine.derive_smart_attachment_name("", u, str(it.get("title") or "")) if u else ""
                if not nm:
                    continue
                nm_low = nm.lower()
                u_low = u.rstrip("/").lower() if u else ""
                if nm_low in seen_att_names or (u_low and u_low != channel_url.rstrip("/").lower() and u_low in seen_att_urls):
                    continue
                att_obj = {
                    "id": safe_id("att"),
                    "name": nm,
                    "originalUrl": u or channel_url,
                }
                if mb64:
                    lfid = _store_inline_preview_file(nm, mb64, mmime)
                    if lfid:
                        att_obj["localFileId"] = lfid
                atts.append(att_obj)
                seen_att_names.add(nm_low)
                if u_low:
                    seen_att_urls.add(u_low)

            # 2. URL-backed attachments not already added above
            for u in item_urls[:10]:
                u_low = u.rstrip("/").lower()
                if u_low in seen_att_urls or (channel_url and u_low == channel_url.rstrip("/").lower()):
                    continue
                smart_name = sync_engine.derive_smart_attachment_name(merged_labels.get(u, ""), u, str(it.get("title") or ""))
                atts.append({
                    "id": safe_id("att"),
                    "name": smart_name,
                    "originalUrl": u,
                })
                seen_att_urls.add(u_low)
                seen_att_names.add(smart_name.lower())

            # 3. Explicitly mentioned files from the original post author (e.g. Report.pdf, Lab_06.mp4)
            for mf in (it.get("mentionedFiles") or [])[:10]:
                fname = str(mf or "").strip()[:140]
                if not fname:
                    continue
                fl = fname.lower()
                if fl in seen_att_names or any(fl in ex_nm or ex_nm in fl for ex_nm in seen_att_names if len(ex_nm) >= 5):
                    continue
                atts.append({
                    "id": safe_id("att"),
                    "name": fname,
                    "originalUrl": channel_url,
                })
                seen_att_names.add(fl)

            atts = atts[:15]
            ext_msg_id = str(it.get("externalMessageId") or "").strip()[:240]
            last_mod = str(it.get("lastModifiedAt") or "").strip()[:60]
            is_manual_clip = bool(it.get("manualClip", False))
            is_structured = bool(it.get("_structured", False))
            review_threshold = str(DB["settings"].get("reviewInboxThreshold") or "medium").lower()
            conf = sync_engine.compute_item_confidence(
                {
                    **it,
                    "type": in_type,
                    "dueAt": clean_due,
                    "courseId": cid,
                    "attachments": atts,
                    "manualClip": is_manual_clip,
                },
                source_type=source_type,
                structured=is_structured,
            )

            force_review = bool(it.get("_forceReview", False))
            ai_rev = it.get("_aiReview") if isinstance(it.get("_aiReview"), dict) else None
            if (
                (force_review or (
                    review_threshold != "off"
                    and not skip_review
                    and not is_manual_clip
                    and not is_structured
                    and conf["level"] == "medium"
                ))
                and not is_manual_clip
                and not is_structured
            ):
                c_hash = sync_engine.compute_post_fingerprint(source_name, str(it.get("author") or ""), str(it.get("notes") or ""), str(it.get("title") or ""))
                # Skip if already present as a task
                existing_t = sync_engine.find_duplicate_task(
                    DB["tasks"], sem_id, cid, in_type, str(it.get("title") or ""), c_hash, external_message_id=ext_msg_id
                )
                if existing_t is not None:
                    duplicate_count += 1
                    continue
                rev_payload = {
                    "kind": "task",
                    "title": str(it.get("title") or "")[:200],
                    "type": in_type,
                    "courseId": cid,
                    "courseName": matched_c["name"] if matched_c else "",
                    "dueAt": clean_due,
                    "author": str(it.get("author") or "")[:120],
                    "notes": str(it.get("notes") or "")[:3000],
                    "originalMessage": str(it.get("originalMessage") or "")[:3000],
                    "requirements": it.get("requirements") or [],
                    "attachments": atts,
                    "sourceType": source_type,
                    "sourceName": source_name,
                    "whatsappGroup": wa_group,
                    "externalMessageId": ext_msg_id,
                    "lastModifiedAt": last_mod,
                    "contentHash": c_hash,
                    "confidence": conf["score"],
                    "confidenceReasons": conf["reasons"],
                }
                if ai_rev:
                    rev_payload["aiVerdict"] = ai_rev.get("verdict") or "keep"
                    rev_payload["aiReason"] = ai_rev.get("reason") or ""
                    rev_payload["aiConfidence"] = float(ai_rev.get("confidence", 0.5))
                    rev_payload["aiSuggestedTitle"] = ai_rev.get("suggestedTitle") or ""
                    rev_payload["aiSuggestedType"] = ai_rev.get("suggestedType") or ""
                    rev_payload["aiSuggestedCourse"] = ai_rev.get("suggestedCourse") or ""
                    rev_payload["aiSuggestedDueAt"] = ai_rev.get("suggestedDueAt") or ""
                    rev_payload["aiDuplicateOfId"] = ai_rev.get("duplicateOfId") or ""
                    rev_payload["aiReviewedAt"] = now
                queued = queue_review_item(DB, rev_payload, now)
                if queued:
                    review_queued_count += 1
                else:
                    duplicate_count += 1
                continue

            if conf["level"] == "low" and not is_manual_clip and not is_structured:
                continue

            task_obj, outcome, deadline_changed = sync_engine.merge_or_create_task(
                DB,
                sem_id,
                cid,
                {
                    "title": it.get("title"),
                    "author": it.get("author") or "",
                    "externalMessageId": ext_msg_id,
                    "lastModifiedAt": last_mod,
                    "type": in_type,
                    "dueAt": clean_due,
                    "source": sync_engine.normalize_source_id(source_type, str(it.get("source") or "")),
                    "sourceType": source_type,
                    "sourceName": source_name,
                    "whatsappGroup": wa_group,
                    "completedHint": bool(it.get("completedHint", False)),
                    "originalMessage": str(it.get("originalMessage") or combined_text[:2500]),
                    "notes": str(it.get("notes") or "")[:3000],
                    "requirements": it.get("requirements") or [],
                    "attachments": atts,
                    "estimatedMinutes": it.get("estimatedMinutes") or 120,
                },
                generate_task_study_blocks,
                now,
            )
            if deadline_changed:
                deadline_changed_notices.append((task_obj.get("title") or "", matched_c["name"] if matched_c else source_name))
            if outcome == "created":
                added_count += 1
                badge, verb = classify_academic_badge(
                    str(task_obj.get("title") or ""),
                    str(task_obj.get("type") or ""),
                    str(task_obj.get("notes") or ""),
                )
                newly_added_items.append({
                    "id": task_obj.get("id", ""),
                    "course": matched_c["name"] if matched_c else source_name,
                    "badge": badge,
                    "verb": verb,
                    "title": str(task_obj.get("title") or ""),
                    "files": [str(a.get("name") or "") for a in (task_obj.get("attachments") or []) if a.get("name")],
                })
            elif outcome == "updated":
                updated_count += 1
            else:
                duplicate_count += 1
                if len(duplicate_titles) < 10:
                    duplicate_titles.append(task_obj.get("title") or str(it.get("title") or ""))

        def _clean_ctrl_bidi(raw_txt: str, max_len: int) -> str:
            return re.sub(r"[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", str(raw_txt or "")).strip()[:max_len]

        def _clean_att_display_name(raw_nm: str) -> str:
            s = _clean_ctrl_bidi(raw_nm, 260)
            s = re.sub(r"^the message has an attachment\.\s*", "", s, flags=re.I).strip()
            parts = s.split()
            if len(parts) >= 2 and len(parts) % 2 == 0:
                half = len(parts) // 2
                if " ".join(parts[:half]).lower() == " ".join(parts[half:]).lower():
                    s = " ".join(parts[:half])
            return s[:140]

        def _merge_course_teams_folder(course_obj, folder_raw: str, path_raw=None, mod_at: str = "", mod_by: str = "") -> bool:
            if not isinstance(course_obj, dict):
                return False
            tf_str, tf_path = sync_engine.normalize_folder_path(folder_raw, path_raw)
            if not tf_path:
                return False
            if tf_path[0].lower() in ("class materials", "مواد الفئة"):
                tf_path = ["General", *tf_path][:8]
                tf_str = " / ".join(tf_path)[:300]
            clean_mod_at = _clean_ctrl_bidi(mod_at, 80)
            clean_mod_by = _clean_ctrl_bidi(mod_by, 120)
            tfs = course_obj.get("teamsFolders")
            if not isinstance(tfs, list):
                tfs = []
                course_obj["teamsFolders"] = tfs
            tf_key = "/".join(tf_path).lower()
            is_iso_new = bool(re.match(r"^\d{4}-\d{2}-\d{2}", clean_mod_at))
            for ex in tfs:
                if not isinstance(ex, dict):
                    continue
                ex_key = "/".join(ex.get("path") or []).lower()
                if ex_key == tf_key:
                    ch = False
                    ex_mod_at = str(ex.get("modifiedAt") or "")
                    ex_is_iso = bool(re.match(r"^\d{4}-\d{2}-\d{2}", ex_mod_at))
                    if clean_mod_at and clean_mod_at != ex_mod_at and (not ex_mod_at or is_iso_new or not ex_is_iso):
                        ex["modifiedAt"] = clean_mod_at
                        ch = True
                    if clean_mod_by and not ex.get("modifiedBy"):
                        ex["modifiedBy"] = clean_mod_by
                        ch = True
                    if ch:
                        course_obj["updatedAt"] = now
                    return ch
            if len(tfs) >= 200:
                return False
            tfs.append({
                "folder": tf_str,
                "path": tf_path,
                "modifiedAt": clean_mod_at,
                "modifiedBy": clean_mod_by,
            })
            course_obj["updatedAt"] = now
            return True

        def _record_course_trusted_author(course_obj, raw_author: str, folder_raw=None) -> bool:
            if not isinstance(course_obj, dict):
                return False
            if folder_raw is not None and not sync_engine.is_staff_learnable_folder(folder_raw):
                return False
            clean_a = sync_engine.clean_author_display_name(raw_author)
            if sync_engine.is_system_author(clean_a):
                return False
            prev = list(course_obj.get("trustedAuthors") or [])
            merged = sync_engine.merge_trusted_authors(prev, [clean_a])
            if merged != prev:
                course_obj["trustedAuthors"] = merged
                course_obj["updatedAt"] = now
                return True
            return False

        teams_folders_changed = False
        if raw_shared_folders:
            base_fc = find_or_create_course(active_course or (raw_courses[0] if raw_courses else ""), channel_url)
            if base_fc:
                for rf in raw_shared_folders:
                    if not isinstance(rf, dict):
                        continue
                    rf_path = rf.get("path") if isinstance(rf.get("path"), list) else rf.get("folderPath")
                    rf_mod_by = str(rf.get("modifiedBy") or "").strip()[:120]
                    if _merge_course_teams_folder(
                        base_fc,
                        str(rf.get("folder") or ""),
                        rf_path,
                        str(rf.get("modifiedAt") or "").strip()[:80],
                        rf_mod_by,
                    ):
                        teams_folders_changed = True
                    if _record_course_trusted_author(base_fc, rf_mod_by, rf_path or rf.get("folder") or ""):
                        teams_folders_changed = True

        # Process Teams Shared / SharePoint Files (Lectures, Labs, Sections, Sheets, Grades, etc.)
        for sf in raw_shared_files:
            if not isinstance(sf, dict):
                continue
            fname = _clean_att_display_name(sf.get("name") or "")
            if not fname or fname.startswith(("~$", ".")) or fname.lower() in ("desktop.ini", "thumbs.db"):
                continue
            folder, folder_path = sync_engine.normalize_folder_path(str(sf.get("folder") or "General"), sf.get("folderPath"))
            if not folder:
                folder, folder_path = "General", ["General"]
            file_type = sync_engine.sanitize_file_type(str(sf.get("fileType") or ""), fname)
            dl_url = sanitize_url(str(sf.get("downloadUrl") or ""))
            view_url = sanitize_url(str(sf.get("viewUrl") or ""))
            best_url = dl_url or view_url or channel_url
            sf_course = str(sf.get("courseGuess") or active_course or (raw_courses[0] if raw_courses else "")).strip()
            matched_c = find_or_create_course(sf_course, dl_url or view_url or channel_url)
            cid = matched_c["id"] if matched_c else ""
            c_label = matched_c["name"] if matched_c else (sf_course if sf_course.lower() not in GENERIC_COURSE_NAMES else "عام")
            mod_by = _clean_ctrl_bidi(sf.get("modifiedBy") or "", 120)
            mod_at = _clean_ctrl_bidi(sf.get("modifiedAt") or "", 80)
            if matched_c and _merge_course_teams_folder(matched_c, folder, folder_path, mod_at, mod_by):
                teams_folders_changed = True
            if matched_c and _record_course_trusted_author(matched_c, mod_by, folder_path or folder):
                teams_folders_changed = True
            preview_b64 = str(sf.get("previewBase64") or "").strip()
            preview_mime = str(sf.get("previewMime") or "").strip()

            # 1. Prefer matching an existing Teams task in this course with the same file (never overwrite WhatsApp/manual tasks!)
            existing_file_owner = None
            existing_att = None
            norm_sf_name = re.sub(r"[\s_\-]+", "", fname.lower())
            if not norm_sf_name:
                continue
            for prefer_teams_only in (True, False):
                for t in DB["tasks"]:
                    if t.get("semesterId") != sem_id:
                        continue
                    if cid and t.get("courseId") and t.get("courseId") != cid:
                        continue
                    t_src = str(t.get("source") or t.get("sourceType") or "").strip().lower()
                    if prefer_teams_only and t_src != "teams":
                        continue
                    for a in (t.get("attachments") or []):
                        cleaned_aname = _clean_att_display_name(a.get("name") or "")
                        if re.sub(r"[\s_\-]+", "", cleaned_aname.lower()) == norm_sf_name:
                            existing_file_owner = t
                            existing_att = a
                            break
                    if existing_file_owner:
                        break
                if existing_file_owner:
                    break

            if existing_file_owner and existing_att is not None:
                att_changed = False
                owner_src = str(existing_file_owner.get("source") or existing_file_owner.get("sourceType") or "").strip().lower()
                is_teams_owner = owner_src == "teams"
                if is_teams_owner:
                    if str(existing_att.get("name") or "") != fname:
                        existing_att["name"] = fname
                        att_changed = True
                    # Deduplicate garbage-named duplicate attachments on the same Teams task (preserving localFileId & SharePoint URL)
                    deduped_atts = []
                    kept_for_norm = existing_att
                    for a in (existing_file_owner.get("attachments") or []):
                        if a is existing_att:
                            deduped_atts.append(a)
                            continue
                        a_norm = re.sub(r"[\s_\-]+", "", _clean_att_display_name(a.get("name") or "").lower())
                        if a_norm == norm_sf_name:
                            if a.get("localFileId") and not kept_for_norm.get("localFileId"):
                                kept_for_norm["localFileId"] = a["localFileId"]
                            a_url = str(a.get("originalUrl") or "")
                            k_url = str(kept_for_norm.get("originalUrl") or "")
                            if ("sharepoint.com" in a_url.lower() or "download.aspx" in a_url.lower()) and not ("sharepoint.com" in k_url.lower() or "download.aspx" in k_url.lower()):
                                kept_for_norm["originalUrl"] = a_url
                            if a.get("previewUrl") and not kept_for_norm.get("previewUrl"):
                                kept_for_norm["previewUrl"] = a["previewUrl"]
                            att_changed = True
                            continue
                        deduped_atts.append(a)
                    if len(deduped_atts) != len(existing_file_owner.get("attachments") or []):
                        existing_file_owner["attachments"] = deduped_atts
                old_u = str(existing_att.get("originalUrl") or "")
                is_old_generic = (not old_u) or bool(re.search(r"teams\.(microsoft|cloud\.microsoft|live)\.com", old_u, re.I))
                is_new_direct = bool(best_url) and ("sharepoint.com" in best_url.lower() or "download.aspx" in best_url.lower())
                if is_old_generic and is_new_direct and best_url != old_u:
                    existing_att["originalUrl"] = best_url
                    att_changed = True
                if view_url and not existing_att.get("previewUrl"):
                    existing_att["previewUrl"] = view_url
                    att_changed = True
                if preview_b64 and not existing_att.get("localFileId"):
                    new_fid = _store_inline_preview_file(fname, preview_b64, preview_mime)
                    if new_fid:
                        existing_att["localFileId"] = new_fid
                        att_changed = True
                if is_teams_owner:
                    ex_f_str, ex_fp = sync_engine.normalize_folder_path(
                        str(existing_file_owner.get("folder") or ""),
                        existing_file_owner.get("folderPath"),
                    )
                    if folder_path and (
                        not ex_fp
                        or len(folder_path) > len(ex_fp)
                        or (ex_f_str.lower() == "general" and folder.lower() != "general")
                    ):
                        existing_file_owner["folder"] = folder
                        existing_file_owner["folderPath"] = folder_path
                        att_changed = True
                    if mod_at and mod_at != str(existing_file_owner.get("modifiedAt") or ""):
                        existing_file_owner["modifiedAt"] = mod_at
                        att_changed = True
                    if mod_by and not existing_file_owner.get("modifiedBy"):
                        existing_file_owner["modifiedBy"] = mod_by
                        if not existing_file_owner.get("author"):
                            existing_file_owner["author"] = mod_by
                        att_changed = True
                    if file_type and not existing_file_owner.get("fileType"):
                        existing_file_owner["fileType"] = file_type
                        att_changed = True
                    if not existing_file_owner.get("source"):
                        existing_file_owner["source"] = "teams"
                        att_changed = True
                if att_changed:
                    existing_file_owner["updatedAt"] = now
                    updated_count += 1
                else:
                    duplicate_count += 1
                    if len(duplicate_titles) < 10:
                        duplicate_titles.append(fname)
                continue

            # 2. Classify new Shared file cleanly into Grades ('grade') or Lectures/Materials ('material')
            stem = re.sub(r"\.[A-Za-z0-9]{1,6}$", "", fname)
            clean_title = re.sub(r"[_\-]+", " ", stem).strip() or fname
            clean_title = re.sub(r"\s+", " ", clean_title)[:180]
            folder_context = f"المادة: {c_label}\nمجلد Teams (Shared): {folder}" + (f"\nآخر تعديل: {mod_at}" if mod_at else "")
            sf_type = "grade" if sync_engine.is_shared_grade_file(clean_title, folder, fname) else "material"
            sf_hash = sync_engine.compute_post_fingerprint(c_label, "shared_file", folder, fname)

            local_fid = _store_inline_preview_file(fname, preview_b64, preview_mime) if preview_b64 else ""
            att_entry = {
                "id": safe_id("att"),
                "name": fname,
                "originalUrl": best_url,
                "previewUrl": view_url or best_url,
            }
            if local_fid:
                att_entry["localFileId"] = local_fid

            task_obj, outcome, _ = sync_engine.merge_or_create_task(
                DB,
                sem_id,
                cid,
                {
                    "title": clean_title,
                    "author": mod_by,
                    "type": sf_type,
                    "source": "teams",
                    "folder": folder,
                    "folderPath": folder_path,
                    "modifiedAt": mod_at,
                    "modifiedBy": mod_by,
                    "fileType": file_type,
                    "dueAt": "",
                    "contentHash": sf_hash,
                    "exactMatchOnly": True,
                    "sourceType": "teams",
                    "sourceName": f"{c_label} · Shared/{folder}",
                    "completedHint": False,
                    "originalMessage": f"{c_label}/{folder}/{fname}",
                    "notes": folder_context,
                    "requirements": [],
                    "attachments": [att_entry],
                    "estimatedMinutes": 30,
                },
                generate_task_study_blocks,
                now,
            )
            if outcome == "created":
                added_count += 1
                badge, verb = classify_academic_badge(clean_title, sf_type, folder_context)
                newly_added_items.append({
                    "id": task_obj.get("id", ""),
                    "course": c_label,
                    "badge": badge,
                    "verb": verb,
                    "title": clean_title,
                    "files": [fname],
                })
            elif outcome == "updated":
                updated_count += 1
            else:
                duplicate_count += 1
                if len(duplicate_titles) < 10:
                    duplicate_titles.append(fname)

        wa_chat_changes = 0
        wa_chat_added = 0
        wa_chat_dups = 0
        if source_type == "whatsapp":
            wa_grp_name = active_course or source_name
            raw_chat_msgs = list(payload.get("chatMessages") or [])[:200]
            if not raw_chat_msgs and raw_items:
                for ri in raw_items:
                    if not isinstance(ri, dict):
                        continue
                    raw_chat_msgs.append({
                        "externalMessageId": ri.get("externalMessageId") or "",
                        "direction": "out" if ri.get("direction") == "out" else "in",
                        "status": ri.get("status") or "",
                        "sender": ri.get("sender") or ri.get("author") or "",
                        "senderColor": ri.get("senderColor") or "",
                        "dateDivider": ri.get("dateDivider") or "",
                        "preMeta": ri.get("preMeta") or "",
                        "rawText": ri.get("rawText") or "",
                        "timestamp": ri.get("timestamp") or "",
                    })
            if wa_grp_name and (raw_chat_msgs or payload.get("groupSubtitle") or payload.get("membersCount")):
                chat_stats = {}
                wa_chat_changes, _entry, _last = upsert_whatsapp_chat_messages(
                    DB,
                    wa_grp_name,
                    raw_chat_msgs,
                    subtitle=str(payload.get("groupSubtitle") or ""),
                    members_count=payload.get("membersCount") or 0,
                    now_iso=now,
                    stats_out=chat_stats,
                )
                wa_chat_added = int(chat_stats.get("added") or 0)
                wa_chat_dups = int(chat_stats.get("duplicates") or 0)

        if courses_added > 0 or added_count > 0 or updated_count > 0 or review_queued_count > 0 or wa_chat_changes > 0 or teams_folders_changed:
            DB["settings"]["lastSyncAt"] = now
            SYNC_VERSION += 1
            save_db(DB)
        elif duplicate_count > 0:
            # Persist newly backfilled contentHash if any
            save_db(DB)

    for dc_title, dc_course in deadline_changed_notices[:3]:
        enqueue_desktop_notification(
            f"مسار • تغيّر موعد التسليم ({dc_course})",
            f"تم تحديث موعد «{dc_title}» وحفظ الموعد السابق في السجل.",
            "",
            True,
        )

    if len(newly_added_items) == 1:
        it0 = newly_added_items[0]
        ntf_title = f"مسار • {it0['verb']} ({it0['course']})"
        file_line = f"\nالملفات: {'، '.join(it0['files'][:2])}" if it0["files"] else ""
        dup_note = f"\n(وتخطي {duplicate_count} مكرر)" if duplicate_count else ""
        ntf_body = f"{it0['title']}{file_line}{dup_note}"
        enqueue_desktop_notification(ntf_title, ntf_body, it0["id"], True)
        if tg_notify_cfg[0]:
            threading.Thread(
                target=lambda: send_telegram_direct(tg_notify_cfg[1], tg_notify_cfg[2], f"{ntf_title}\n{ntf_body}"),
                daemon=True,
            ).start()
    elif len(newly_added_items) > 1:
        ntf_title = f"مسار • نزل {added_count} جديد ({source_name})"
        bullet_lines = []
        for x in newly_added_items[:3]:
            f_hint = f" [{x['files'][0]}]" if x["files"] else ""
            bullet_lines.append(f"• {x['badge']}: {x['title']}{f_hint}")
        if len(newly_added_items) > 3:
            bullet_lines.append(f"و {len(newly_added_items) - 3} عناصر أخرى...")
        if duplicate_count:
            bullet_lines.append(f"(تم تخطي {duplicate_count} مكرر)")
        ntf_body = "\n".join(bullet_lines)
        enqueue_desktop_notification(ntf_title, ntf_body, "", True)
        if tg_notify_cfg[0] and len(newly_added_items) <= 5:
            threading.Thread(
                target=lambda: send_telegram_direct(tg_notify_cfg[1], tg_notify_cfg[2], f"{ntf_title}\n{ntf_body}"),
                daemon=True,
            ).start()
    elif courses_added > 0 or updated_count > 0:
        parts = []
        if courses_added:
            parts.append(f"{courses_added} مادة جديدة")
        if updated_count:
            parts.append(f"تحديث {updated_count} مهمة")
        dup_note = f" (وتخطي {duplicate_count} مكرر)" if duplicate_count else ""
        enqueue_desktop_notification(
            "مسار — تمت المزامنة التلقائية",
            f"تم سحب {' و '.join(parts)} من {source_name}{dup_note} ✓",
            "",
            False,
        )
    elif duplicate_count > 0:
        # Notify UI gently when manual re-scan found only already-synced duplicates
        enqueue_desktop_notification(
            "مسار — لا توجد مهام جديدة",
            f"تم فحص {source_name}: {duplicate_count} مهام مكررة (موجودة مسبقًا وتم تخطيها).",
            "",
            False,
        )

    return {
        "ok": True,
        "accepted": added_count + updated_count,
        "addedCount": added_count,
        "updatedCount": updated_count,
        "duplicateCount": duplicate_count,
        "chatAddedCount": wa_chat_added,
        "chatDuplicateCount": wa_chat_dups,
        "reviewQueuedCount": review_queued_count,
        "filteredStudentCount": filtered_student_count,
        "aiDismissedCount": ai_dismissed_count,
        "aiDuplicateCount": ai_duplicate_count,
        "duplicateTitles": duplicate_titles,
        "coursesAccepted": courses_added,
        "syncVersion": SYNC_VERSION,
    }


def telegram_polling_loop():
    """Polls Telegram Bot getUpdates locally (persists offset, logs errors, handles duplicate replies accurately)."""
    while True:
        try:
            with DB_LOCK:
                token = str(DB["settings"].get("telegramBotToken") or "").strip()
                saved_chat = str(DB["settings"].get("telegramChatId") or "").strip()
                offset = int(DB["settings"].get("telegramUpdateOffset") or 0)
            if not token or len(token) < 15:
                time.sleep(6)
                continue

            url = f"https://api.telegram.org/bot{token}/getUpdates?timeout=15&offset={offset}"
            req = urllib.request.Request(url, method="GET")
            with urllib.request.urlopen(req, timeout=22) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            if not data.get("ok"):
                time.sleep(5)
                continue

            new_offset = offset
            for upd in data.get("result") or []:
                new_offset = max(new_offset, int(upd.get("update_id", 0)) + 1)
                try:
                    msg = upd.get("message") or {}
                    chat_id = str((msg.get("chat") or {}).get("id") or "")
                    text = str(msg.get("text") or msg.get("caption") or "").strip()
                    if not chat_id or not text:
                        continue

                    if text.startswith("/start"):
                        parts = text.split(None, 1)
                        provided_code = parts[1].strip() if len(parts) > 1 else ""
                        if not saved_chat:
                            with DB_LOCK:
                                pairing_code = str(DB["settings"].get("telegramPairingCode") or "").strip()
                            if not pairing_code or not provided_code or not secrets.compare_digest(provided_code, pairing_code):
                                send_telegram_direct(
                                    token,
                                    chat_id,
                                    "مسار: أرسل رمز الإقران الصحيح مع الأمر: /start <code> (تجده في إعدادات مسار على جهازك).",
                                )
                                continue
                            with DB_LOCK:
                                DB["settings"]["telegramChatId"] = chat_id
                                DB["settings"]["telegramEnabled"] = True
                                DB["settings"]["telegramPairingCode"] = ""
                                save_db(DB)
                                saved_chat = chat_id
                        if chat_id == saved_chat:
                            send_telegram_direct(
                                token,
                                chat_id,
                                f"مسار ✅ تم ربط حسابك تلقائيًا!\nChat ID: {chat_id}\nحوّل أي إعلان من واتساب هنا وسأضيفه لبرنامج مسار على جهازك تلقائيًا.",
                            )
                        continue

                    if not saved_chat or chat_id != saved_chat:
                        continue

                    res = ingest_synced_payload({
                        "sourceType": "telegram",
                        "sourceName": "تحويل تليجرام",
                        "items": [{"rawText": text, "sourceName": "Telegram Forward", "courseGuess": ""}],
                        "confirmedCoursesOnly": False,
                    })
                    if res["accepted"] > 0:
                        send_telegram_direct(token, chat_id, f"مسار ✓ تم سحب وإضافة {res['accepted']} موعد/مهمة إلى جدولك وتفعيل التذكيرات!")
                    elif res.get("duplicateCount", 0) > 0:
                        send_telegram_direct(token, chat_id, "مسار: هذه المهمة مضافة مسبقاً في جدولك ✓")
                    else:
                        send_telegram_direct(token, chat_id, "مسار: لم تبدُ هذه الرسالة كواجب أو امتحان أو موعد دراسي.")
                except Exception as uexc:
                    LOGGER.warning("Telegram update handling error: %s", uexc)
            if new_offset != offset:
                with DB_LOCK:
                    DB["settings"]["telegramUpdateOffset"] = new_offset
                    save_db(DB, trigger_cloud=False)
        except Exception as exc:
            LOGGER.warning("telegram_polling_loop error: %s", str(exc)[:180])
            time.sleep(8)


def reminder_worker_loop():
    while True:
        try:
            run_reminder_tick()
        except Exception as exc:
            LOGGER.exception("reminder_worker_loop error: %s", exc)
        time.sleep(20)


# =========================================================
# 4. SMART PASTE EXTRACTOR (GEMINI 2.5 FLASH + OFFLINE AR/EN)
# =========================================================
def offline_extract_message(raw_text: str, courses: list) -> dict:
    parsed = sync_engine.parse_single_clean_post(raw_text, courses, "")
    if not parsed.get("isAcademicRelevant"):
        return {
            "isAcademicRelevant": False,
            "title": raw_text.strip().splitlines()[0][:120] if raw_text.strip() else "",
            "type": "announcement",
            "courseGuess": "",
            "dueAt": "",
            "requirements": [],
            "attachmentUrls": [],
            "estimatedMinutes": 30,
            "engine": "offline-v2",
        }
    return parsed


def gemini_extract_message(api_key: str, raw_text: str, courses: list) -> dict:
    now_local = datetime.datetime.now().astimezone()
    course_names = ", ".join([f"{c.get('code', '')} {c.get('name', '')}".strip() for c in courses]) or "(none)"
    sys_prompt = (
        "You are a strict academic task & deadline extractor for Masar. "
        "NEVER explain concepts or give advice. ONLY extract JSON with keys: "
        "isAcademicRelevant (bool), title (string), type ('assignment'|'exam'|'announcement'), "
        "courseGuess (string), dueAt (ISO 8601 with timezone offset or empty string if none), "
        "requirements (array of short bullet strings), attachmentUrls (array of http/https URLs), "
        "estimatedMinutes (integer 15..600). Parse ambiguous dates as DD/MM."
    )
    user_prompt = (
        f"Current local datetime: {now_local.isoformat()}\n"
        f"Known courses: {course_names}\n"
        f"--- MESSAGE ---\n{raw_text[:6000]}"
    )
    url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
    body = json.dumps({
        "system_instruction": {"parts": [{"text": sys_prompt}]},
        "contents": [{"parts": [{"text": user_prompt}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.1,
        },
    }).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key.strip()},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    raw_json = data["candidates"][0]["content"]["parts"][0]["text"].strip()
    parsed = json.loads(raw_json)
    due_parsed = parse_iso(str(parsed.get("dueAt") or ""))
    return {
        "isAcademicRelevant": bool(parsed.get("isAcademicRelevant", True)),
        "title": str(parsed.get("title") or "")[:200],
        "type": parsed.get("type") if parsed.get("type") in VALID_TASK_TYPES else "assignment",
        "courseGuess": str(parsed.get("courseGuess") or "")[:120],
        "dueAt": due_parsed.isoformat().replace("+00:00", "Z") if due_parsed else "",
        "requirements": [str(r)[:220] for r in (parsed.get("requirements") or []) if str(r).strip()][:10],
        "attachmentUrls": [sanitize_url(str(u)) for u in (parsed.get("attachmentUrls") or []) if sanitize_url(str(u))][:10],
        "estimatedMinutes": max(15, min(600, int(parsed.get("estimatedMinutes") or 120))),
        "engine": "gemini-2.5-flash",
    }


# =========================================================
# 5. ICS CALENDAR EXPORT
# =========================================================
def build_ics(tasks: list, courses: list) -> str:
    cmap = {c["id"]: c for c in courses}
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Masar Desktop//Academic Tracker//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
    ]
    stamp = utc_now().strftime("%Y%m%dT%H%M%SZ")

    def esc(s: str) -> str:
        return str(s or "").replace("\r\n", "\n").replace("\r", "\n").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")

    for t in tasks:
        if t.get("status") == "done":
            continue
        due_dt = parse_iso(t.get("dueAt", ""))
        if not due_dt:
            continue
        c = cmap.get(t.get("courseId"))
        c_label = f"{c.get('code', '')} {c.get('name', '')}".strip() if c else ""
        start_dt = due_dt - datetime.timedelta(minutes=30)
        notes_txt = str(t.get("notes") or t.get("originalMessage") or "")
        loc_parts = []
        for pat in (r"(?:المبنى|Building)\s*[:：]\s*([^|\n]+)", r"(?:القاعة|اللجنة|Room|Hall)\s*[:：]\s*([^|\n]+)"):
            m = re.search(pat, notes_txt, re.I)
            if m and m.group(1).strip():
                loc_parts.append(m.group(1).strip())
        location_str = str(t.get("location") or " — ".join(loc_parts)).strip()
        seat_str = str(t.get("seatNumber") or "").strip()
        if seat_str and seat_str not in location_str:
            location_str = f"{location_str} — مقعد {seat_str}" if location_str else f"مقعد {seat_str}"
        lines.extend([
            "BEGIN:VEVENT",
            f"UID:{t['id']}@masar.desktop",
            f"DTSTAMP:{stamp}",
            f"DTSTART:{start_dt.strftime('%Y%m%dT%H%M%SZ')}",
            f"DTEND:{due_dt.strftime('%Y%m%dT%H%M%SZ')}",
            f"SUMMARY:{esc(('[' + c_label + '] ' if c_label else '') + t.get('title', ''))}",
            f"DESCRIPTION:{esc(notes_txt)}",
        ])
        if location_str:
            lines.append(f"LOCATION:{esc(location_str)}")
        if t.get("type") == "exam":
            lines.extend([
                "BEGIN:VALARM",
                "TRIGGER:-PT24H",
                "ACTION:DISPLAY",
                f"DESCRIPTION:{esc('امتحان غداً: ' + t.get('title', ''))}",
                "END:VALARM",
                "BEGIN:VALARM",
                "TRIGGER:-PT2H",
                "ACTION:DISPLAY",
                f"DESCRIPTION:{esc('امتحان بعد ساعتين: ' + t.get('title', ''))}",
                "END:VALARM",
            ])
        else:
            lines.extend([
                "BEGIN:VALARM",
                "TRIGGER:-PT1H",
                "ACTION:DISPLAY",
                f"DESCRIPTION:{esc(t.get('title', ''))}",
                "END:VALARM",
            ])
        lines.append("END:VEVENT")

    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


# =========================================================
# 6. WINDOWS STARTUP & DESKTOP SHORTCUT HELPERS
# =========================================================
def get_exe_path() -> Path:
    return ROOT_DIR / "Masar.exe"


def _escape_desktop_exec_arg(val: str) -> str:
    s = str(val)
    if any(ch in s for ch in ("\r", "\n", "\x00")):
        raise ValueError("Invalid control character in desktop entry path")
    for a, b in (("\\", "\\\\"), ('"', '\\"'), ("`", "\\`"), ("$", "\\$"), ("%", "%%")):
        s = s.replace(a, b)
    return s


def _write_desktop_file_safe(path: Path, content: str, mode: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(str(path), flags, mode)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(content)
    try:
        os.chmod(path, mode)
    except OSError:
        pass


def _linux_desktop_entry(minimized: bool = False) -> str:
    start_sh = ROOT_DIR / "start-masar.sh"
    if start_sh.exists():
        exec_cmd = f'"{_escape_desktop_exec_arg(str(start_sh))}"' + (" --minimized" if minimized else "")
    else:
        py_bin = _escape_desktop_exec_arg(sys.executable or "python3")
        srv_path = _escape_desktop_exec_arg(str(APP_DIR / "masar_server.py"))
        exec_cmd = f'"{py_bin}" "{srv_path}"'
    icon_str = str(MOBILE_DIR / "icon-192.png")
    if any(ch in icon_str for ch in ("\r", "\n", "\x00")):
        raise ValueError("Invalid control character in desktop entry icon path")
    return (
        "[Desktop Entry]\n"
        "Type=Application\n"
        "Name=Masar (مسار)\n"
        "Comment=Masar Academic Deadline & Study Planner\n"
        f"Exec={exec_cmd}\n"
        f"Icon={icon_str}\n"
        "Terminal=false\n"
        "Categories=Education;Office;\n"
    )


def is_startup_enabled() -> bool:
    if sys.platform.startswith("linux"):
        return (Path.home() / ".config" / "autostart" / "masar.desktop").exists()
    if os.name != "nt":
        return False
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_READ) as key:
            val, _ = winreg.QueryValueEx(key, "MasarDesktop")
            return bool(val)
    except Exception:
        return False


def set_startup_enabled(enable: bool) -> bool:
    if sys.platform.startswith("linux"):
        autostart_path = Path.home() / ".config" / "autostart" / "masar.desktop"
        if enable:
            _write_desktop_file_safe(autostart_path, _linux_desktop_entry(minimized=True), 0o600)
        else:
            autostart_path.unlink(missing_ok=True)
        return is_startup_enabled()
    if os.name != "nt":
        return False
    import winreg
    exe = get_exe_path()
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_SET_VALUE) as key:
        if enable:
            winreg.SetValueEx(key, "MasarDesktop", 0, winreg.REG_SZ, f'"{exe}" --minimized')
        else:
            try:
                winreg.DeleteValue(key, "MasarDesktop")
            except FileNotFoundError:
                pass
    return is_startup_enabled()


def _create_linux_desktop_shortcut() -> str:
    apps_file = Path.home() / ".local" / "share" / "applications" / "masar.desktop"
    content = _linux_desktop_entry(minimized=False)
    _write_desktop_file_safe(apps_file, content, 0o644)
    desktop_dir = Path.home() / "Desktop"
    if desktop_dir.is_dir():
        desk_file = desktop_dir / "masar.desktop"
        _write_desktop_file_safe(desk_file, content, 0o700)
        gio_bin = shutil.which("gio")
        if gio_bin:
            try:
                subprocess.run(
                    [gio_bin, "set", str(desk_file), "metadata::trusted", "true"],
                    shell=False,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=3,
                    check=False,
                )
            except (OSError, subprocess.SubprocessError):
                pass
    return str(apps_file)


def create_desktop_shortcut() -> str:
    if sys.platform.startswith("linux"):
        return _create_linux_desktop_shortcut()
    if os.name != "nt":
        raise RuntimeError("Windows or Linux only")
    exe = str(get_exe_path())
    icon = str(ASSETS_DIR / "masar.ico")
    workdir = str(ROOT_DIR)
    env = os.environ.copy()
    env["MASAR_EXE"] = exe
    env["MASAR_WORKDIR"] = workdir
    env["MASAR_ICON"] = icon
    ps = (
        '$ws = New-Object -ComObject WScript.Shell; '
        '$desk = [Environment]::GetFolderPath("Desktop"); '
        '$sc = $ws.CreateShortcut((Join-Path $desk "Masar - مسار.lnk")); '
        '$sc.TargetPath = $env:MASAR_EXE; '
        '$sc.WorkingDirectory = $env:MASAR_WORKDIR; '
        '$sc.IconLocation = $env:MASAR_ICON; '
        '$sc.Description = "Masar Academic Deadline & Study Planner"; '
        '$sc.Save(); '
        'Write-Output $sc.FullName'
    )
    res = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, check=True, env=env)
    return res.stdout.strip()


# =========================================================
# 7. HTTP REQUEST HANDLER
# =========================================================
class MasarHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Quiet local server logs
        pass

    def _set_cors(self):
        origin = str(self.headers.get("Origin") or "")
        if (
            origin.startswith("chrome-extension://")
            or origin.startswith("edge-extension://")
            or origin.startswith("moz-extension://")
            or origin.startswith("extension://")
            or origin in (f"http://{HOST}:{PORT}", f"http://localhost:{PORT}")
        ):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
            self.send_header(
                "Access-Control-Allow-Headers",
                "Content-Type, Authorization, X-Masar-Session, X-Masar-CSRF, X-Masar-Admin-Token, X-Masar-Admin-Passcode",
            )

    def do_OPTIONS(self):
        if not is_allowed_host(self.headers.get("Host", "")):
            self.send_response(403)
            self.end_headers()
            return
        self.send_response(204)
        self._set_cors()
        self.end_headers()

    def _send_json(self, payload, status=200, extra_headers=None, cookies=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._set_cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        if cookies:
            for ck in cookies:
                self.send_header("Set-Cookie", ck)
        self.end_headers()
        self.wfile.write(body)

    def _send_bytes(self, data: bytes, content_type: str, status=200, extra_headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        if length > 45 * 1024 * 1024:
            raise ValueError("Payload too large")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_PUT(self):
        try:
            self._handle_admin_studio_write("PUT")
        except Exception:
            LOGGER.exception("Unhandled error in do_PUT %s", urlparse(self.path).path)
            try:
                self._send_json({"error": "Internal server error"}, 500)
            except Exception:
                pass

    def do_DELETE(self):
        try:
            self._handle_admin_studio_write("DELETE")
        except Exception:
            LOGGER.exception("Unhandled error in do_DELETE %s", urlparse(self.path).path)
            try:
                self._send_json({"error": "Internal server error"}, 500)
            except Exception:
                pass

    def _handle_admin_studio_write(self, method: str):
        global SYNC_VERSION
        parsed = urlparse(self.path)
        p = parsed.path
        if not is_allowed_host(self.headers.get("Host", "")):
            self._send_json({"error": "Forbidden host"}, 403)
            return
        if not p.startswith("/api/admin/studio/"):
            self._send_json({"error": "Method not allowed"}, 405)
            return
        if not is_authorized_api_request(method, p, dict(self.headers), parse_qs(parsed.query)):
            self._send_json({"error": "Unauthorized"}, 403)
            return
        client_ip = str(self.client_address[0] if self.client_address else "local")
        with DB_LOCK:
            db_snap = {"settings": dict(DB.get("settings") or {})}
        adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
        if not adm_ok:
            self._send_json(adm_err, adm_status)
            return
        try:
            body = self._read_json() if method in ("PUT", "POST") else {}
        except Exception:
            self._send_json({"error": "Invalid JSON body"}, 400)
            return
        if not isinstance(body, dict):
            self._send_json({"error": "JSON object expected"}, 400)
            return

        if method == "PUT" and p == "/api/admin/studio/autosave":
            with DB_LOCK:
                res = admin_studio_engine.save_autosave_buffer(DB, body.get("scope", "default"), body.get("data"))
                if res.get("ok"):
                    save_db(DB)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if method == "PUT" and p.startswith("/api/admin/studio/items/"):
            iid = p[len("/api/admin/studio/items/"):].strip("/")
            with DB_LOCK:
                res = admin_studio_engine.upsert_studio_item(DB, body, item_id=iid, actor="admin")
                if res.get("ok"):
                    SYNC_VERSION += 1
                    save_db(DB)
            self._send_json(res, int(res.get("status", 200 if res.get("ok") else 400)))
            return

        if p.startswith("/api/admin/studio/schedules/"):
            sid = p[len("/api/admin/studio/schedules/"):].strip("/")
            action = "cancel" if method == "DELETE" else str(body.get("action") or "reschedule")
            with DB_LOCK:
                res = admin_studio_engine.manage_schedule(DB, sid, action, str(body.get("scheduledAt") or ""), actor="admin")
                if res.get("ok"):
                    save_db(DB)
            self._send_json(res, int(res.get("status", 200 if res.get("ok") else 400)))
            return

        self._send_json({"error": "Not found"}, 404)

    def do_GET(self):
        try:
            self._handle_get()
        except Exception:
            LOGGER.exception("Unhandled error in do_GET %s", urlparse(self.path).path)
            try:
                self._send_json({"error": "Internal server error"}, 500)
            except Exception:
                pass

    def _handle_get(self):
        parsed = urlparse(self.path)
        p = parsed.path
        if not is_allowed_host(self.headers.get("Host", "")):
            self._send_json({"error": "Forbidden host"}, 403)
            return
        if p.startswith("/api/"):
            if not is_authorized_api_request("GET", p, dict(self.headers), parse_qs(parsed.query)):
                self._send_json({"error": "Unauthorized"}, 403)
                return

        if p == "/api/health":
            self._send_json({"ok": True, "port": PORT, "version": "2.1-desktop-autosync"})
            return

        if p == "/api/sync/version":
            with DB_LOCK:
                self._send_json({"syncVersion": SYNC_VERSION, "lastSyncAt": DB["settings"].get("lastSyncAt", "")})
            return

        if p == "/api/sync/ai-report":
            with DB_LOCK:
                s_ai = DB.get("settings") or {}
                rep = s_ai.get("extensionAiLastReport")
                enabled_ai = s_ai.get("extensionAiEnabled", True) is not False
                prompt_ai = str(s_ai.get("extensionAiPrompt") or "")
            self._send_json({
                "ok": True,
                "enabled": enabled_ai,
                "customPrompt": prompt_ai,
                "report": rep if isinstance(rep, dict) else None,
            })
            return

        if p == "/api/sync/config":
            auth = str(self.headers.get("Authorization") or "")
            bearer = auth[7:].strip() if auth.startswith("Bearer ") else ""
            with DB_LOCK:
                expected = str(DB["settings"].get("syncToken") or "")
                groups = DB["settings"].get("monitoredWhatsAppGroups") or []
                sem_id = DB["settings"]["activeSemesterId"]
                desktop_courses = [
                    str(c.get("name") or "").strip()
                    for c in DB["courses"]
                    if c.get("semesterId") == sem_id and str(c.get("name") or "").strip()
                ]
                auto_dl = bool(DB["settings"].get("autoDownloadPdfs", True))
                max_mb = int(DB["settings"].get("maxAutoPdfMb") or pdf_library.DEFAULT_MAX_PDF_MB)
                rev_cnt = sum(1 for r in (DB.get("reviewInbox") or []) if r.get("status", "pending") == "pending")
                pdf_cnt = len(pdf_library.list_library_pdfs(DB.get("filesMeta") or {}))
            if not expected or not bearer or not secrets.compare_digest(bearer, expected):
                self._send_json({"error": "رمز المزامنة غير صحيح — أعد تحميل الإضافة من برنامج مسار."}, 401)
                return
            self._send_json({
                "ok": True,
                "monitoredWhatsAppGroups": groups,
                "desktopCourses": desktop_courses,
                "autoDownloadPdfs": auto_dl,
                "maxAutoPdfMb": max_mb,
                "reviewPendingCount": rev_cnt,
                "pdfCount": pdf_cnt,
            })
            return

        if p == "/api/sync/review-summary":
            auth = str(self.headers.get("Authorization") or "")
            bearer = auth[7:].strip() if auth.startswith("Bearer ") else ""
            with DB_LOCK:
                expected = str(DB["settings"].get("syncToken") or "")
                pending = [r for r in (DB.get("reviewInbox") or []) if r.get("status", "pending") == "pending"]
                pdf_cnt = len(pdf_library.list_library_pdfs(DB.get("filesMeta") or {}))
            if not expected or not bearer or not secrets.compare_digest(bearer, expected):
                self._send_json({"error": "رمز المزامنة غير صحيح."}, 401)
                return
            summary = [
                {
                    "id": r.get("id", ""),
                    "kind": r.get("kind", "task"),
                    "title": r.get("title", ""),
                    "courseName": r.get("courseName", ""),
                    "sourceType": r.get("sourceType", ""),
                }
                for r in pending[:5]
            ]
            self._send_json({"ok": True, "pendingCount": len(pending), "items": summary, "pdfCount": pdf_cnt})
            return

        if p == "/api/whatsapp/chat":
            qs = parse_qs(parsed.query)
            grp = str((qs.get("group") or [""])[0] or "").strip()[:120]
            with DB_LOCK:
                chats = DB.get("whatsappChats") or {}
                found = None
                actual_grp = grp
                if grp and grp.lower() not in _WA_FORBIDDEN_KEYS:
                    if grp in chats:
                        found = chats[grp]
                    else:
                        low_g = grp.lower()
                        for k, v in chats.items():
                            if str(k).strip().lower() == low_g:
                                actual_grp = k
                                found = v
                                break
                self._send_json({
                    "ok": True,
                    "groupName": actual_grp,
                    "chat": found,
                    "groups": list(chats.keys()),
                })
            return

        if p == "/api/review-inbox":
            with DB_LOCK:
                items = [r for r in (DB.get("reviewInbox") or []) if r.get("status", "pending") == "pending"]
            self._send_json({"ok": True, "items": items})
            return

        if p == "/api/pdfs/library":
            qs = parse_qs(parsed.query)
            cf = (qs.get("course") or [""])[0]
            with DB_LOCK:
                items = pdf_library.list_library_pdfs(DB.get("filesMeta") or {}, course_filter=cf)
            self._send_json({"ok": True, "libraryDir": str(get_effective_pdf_library_dir()), "items": items})
            return

        if p == "/api/pdfs/search":
            qs = parse_qs(parsed.query)
            q = (qs.get("q") or [""])[0]
            cf = (qs.get("course") or [""])[0]
            with DB_LOCK:
                hits = pdf_library.search_pdf_text_index(q, DB.get("filesMeta") or {}, PDF_TEXT_DIR, course_filter=cf)
            self._send_json({"ok": True, "query": q, "results": hits})
            return

        if p == "/api/extension/download":
            ensure_sync_token_and_extension()
            with DB_LOCK:
                tok = str(DB["settings"].get("syncToken") or "")
                groups = DB["settings"].get("monitoredWhatsAppGroups") or []
            zbytes = extension_builder.build_extension_zip_bytes(f"http://{HOST}:{PORT}", tok, groups)
            self._send_bytes(
                zbytes,
                "application/zip",
                extra_headers={"Content-Disposition": 'attachment; filename="masar-auto-sync-extension.zip"'},
            )
            return

        if p == "/cloud-login":
            qs = parse_qs(parsed.query)
            mode = (qs.get("mode") or ["login"])[0]
            provider_param = str((qs.get("provider") or [""])[0]).strip().lower()
            oauth_state_param = re.sub(r"[^A-Za-z0-9_\-]", "", str((qs.get("state") or [""])[0]).strip())[:120]
            oauth_job_id = re.sub(r"[^A-Za-z0-9_\-]", "", str((qs.get("jobId") or [""])[0]).strip())[:80]
            friend_mode = is_friend_distribution()
            is_deploy_mode = (mode == "deploy") and (not friend_mode)
            is_drive_mode = (mode == "drive") and (not friend_mode)
            is_switch_mode = (mode == "switch")
            bound_port = getattr(self.server, "server_port", PORT) or PORT
            host_hdr = str(self.headers.get("Host") or "").strip().lower()
            if (provider_param == "supabase") or ((not is_drive_mode) and (not is_deploy_mode) and cloud_backend.is_supabase_active(DB)):
                if host_hdr == "127.0.0.1" or host_hdr.startswith("127.0.0.1:"):
                    self.send_response(302)
                    self.send_header("Location", f"http://localhost:{bound_port}/cloud-login?provider=supabase")
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                with DB_LOCK:
                    sb_bytes, sb_hdrs = _render_supabase_login_page(DB.get("settings") or {}, SESSION_TOKEN)
                self._send_bytes(sb_bytes, "text/html; charset=utf-8", extra_headers=sb_hdrs)
                return
            if host_hdr == "127.0.0.1" or host_hdr.startswith("127.0.0.1:"):
                q_parts = [f"mode={mode}"] if (is_deploy_mode or is_drive_mode or is_switch_mode) else []
                if oauth_state_param:
                    q_parts.append("state=" + oauth_state_param)
                if oauth_job_id:
                    q_parts.append("jobId=" + oauth_job_id)
                self.send_response(302)
                self.send_header("Location", f"http://localhost:{bound_port}/cloud-login" + ("?" + "&".join(q_parts) if q_parts else ""))
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if not oauth_state_param and (is_drive_mode or is_deploy_mode):
                oauth_state_param = auth_manager.create_oauth_state(mode="drive" if is_drive_mode else "deploy", job_id=oauth_job_id)["state"]
            with DB_LOCK:
                cfg = dict(DB["settings"].get("firebaseConfig") or {})
                hosting_url = str(DB["settings"].get("firebaseHostingUrl") or "").strip()
            cfg_json = json.dumps(cfg, ensure_ascii=False).replace("<", "\\u003c")
            ver_str = firebase_hosting_deploy.LOCAL_VERSION_INFO["version"]
            csp_nonce = secrets.token_urlsafe(16)

            extra_origins = []
            proj_id = str(cfg.get("projectId") or "").strip()
            if re.match(r"^[a-z0-9][a-z0-9\-]{4,62}$", proj_id):
                extra_origins.append(f"https://{proj_id}.web.app")
                extra_origins.append(f"https://{proj_id}.firebaseapp.com")
            auth_dom = str(cfg.get("authDomain") or "").strip().lower()
            if re.match(r"^[a-z0-9][a-z0-9.\-]{2,120}$", auth_dom):
                extra_origins.append(f"https://{auth_dom}")
            if hosting_url:
                try:
                    hp = urlparse(hosting_url)
                    if hp.scheme == "https" and hp.hostname and re.match(r"^[a-z0-9][a-z0-9.\-]{2,120}$", hp.hostname.lower()):
                        extra_origins.append(f"https://{hp.hostname.lower()}")
                except Exception:
                    pass
            extra_origin_str = " ".join(dict.fromkeys(extra_origins))
            if extra_origin_str:
                extra_origin_str = " " + extra_origin_str

            if is_deploy_mode:
                page_title = "مسار — نشر تحديث الموبايل على الويب"
                heading = f"نشر تحديث مسار (v{ver_str}) على الويب"
                desc = "اختر حساب جوجل الخاص بمشروع Firebase لرفع ملفات الموبايل المحدّثة مباشرة على موقعك في ثانيتين (بدون Cloud Shell)."
                btn_label = "تأكيد بحساب Google ونشر التحديث الآن"
            elif is_drive_mode:
                page_title = "مسار — رفع ملفات الكتالوج إلى Google Drive"
                heading = "رفع ملفات PDF المنشورة إلى Google Drive"
                desc = "يستخدم صلاحية drive.file فقط (يصل للملفات التي ينشئها مسار فقط، لا يلمس ملفاتك الشخصية) لكي تفتح الملفات وتحمل مباشرة عند أصحابك على الموبايل."
                btn_label = "تأكيد بحساب Google ورفع ملفات PDF الآن"
            elif friend_mode:
                page_title = "مسار — تسجيل الدخول بحساب Google"
                heading = "تسجيل الدخول إلى مسار"
                desc = "سجّل الدخول بحساب Google الخاص بك لمزامنة جدولك وموادك مع الموبايل — بياناتك معزولة وخاصة بك تماماً."
                btn_label = "المتابعة بحساب Google"
            else:
                page_title = "مسار — ربط حساب جوجل والموبايل"
                heading = "ربط مسار بحساب جوجل (Firebase)"
                desc = "سجّل الدخول بحساب جوجل نفسه الذي ستستخدمه على الموبايل لبدء المزامنة الفورية والنشر التلقائي لتحديثات الويب."
                btn_label = "تسجيل الدخول بحساب Google"

            missing_cfg_msg = (
                "تعذّر تحميل إعدادات المزامنة السحابية — أعد فتح برنامج مسار."
                if friend_mode
                else "يرجى حفظ إعدادات Firebase Config من برنامج مسار أولاً."
            )
            if friend_mode:
                auth_action_js = f"""      const resp = await fetch('/api/cloud/auth', {{
        method: 'POST',
        headers: {{ 'Content-Type': 'application/json', 'X-Masar-Session': '{SESSION_TOKEN}' }},
        body: JSON.stringify({{ uid: user.uid, email: user.email || '', refreshToken: rtok }})
      }});
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'فشل الحفظ');
      st.className = 'status ok';
      st.textContent = 'تم تسجيل الدخول والمزامنة بنجاح بحساب: ' + (user.email || user.uid) + ' ✓\\nيمكنك إغلاق هذه النافذة والعودة لمسار.';
      setTimeout(() => {{ try {{ window.close(); }} catch {{}} }}, 2400);"""
                scope_js = ""
                err_msg_js = """      const code = (err && err.code) || '';
      const friendly = {
        'auth/popup-closed-by-user': 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.',
        'auth/popup-blocked': 'المتصفح منع النافذة المنبثقة — اسمح بالـ Popups وأعد المحاولة.',
        'auth/unauthorized-domain': 'يرجى فتح تسجيل الدخول من http://localhost وإعادة المحاولة.',
        'auth/network-request-failed': 'تحقق من اتصال الإنترنت ثم أعد المحاولة.'
      }[code];
      st.textContent = friendly || 'تعذّر إتمام تسجيل الدخول — أعد المحاولة بعد لحظات.';"""
            else:
                state_js = json.dumps(oauth_state_param).replace("<", "\\u003c").replace(">", "\\u003e")
                job_js = json.dumps(oauth_job_id).replace("<", "\\u003c").replace(">", "\\u003e")
                scope_js = (
                    "  if (isDeployMode) {\n    provider.addScope('https://www.googleapis.com/auth/firebase.hosting');\n  }\n"
                    "  if (isDriveMode) {\n    provider.addScope('https://www.googleapis.com/auth/drive.file');\n    provider.setCustomParameters({ prompt: 'consent' });\n  }\n"
                    f"  if ({'true' if is_switch_mode else 'false'}) {{\n    provider.setCustomParameters({{ prompt: 'select_account' }});\n  }}\n"
                )
                auth_action_js = f"""      if (isDriveMode) {{
        if (!hostingToken) {{
          await fetch('/api/auth/drive-callback', {{
            method: 'POST',
            headers: {{ 'Content-Type': 'application/json', 'X-Masar-Session': '{SESSION_TOKEN}' }},
            body: JSON.stringify({{ canceled: true, state: {state_js}, jobId: {job_js}, reason: 'missing_token' }})
          }}).catch(() => {{}});
          throw new Error('لم يتم منح صلاحية Google Drive (drive.file) من جوجل. تم الاحتفاظ بالملفات المعلّقة.');
        }}
        st.textContent = 'تم التأكيد ✓ جاري التحقق من الصلاحيات واستكمال رفع الملفات في الخلفية...';
        const cbResp = await fetch('/api/auth/drive-callback', {{
          method: 'POST',
          headers: {{ 'Content-Type': 'application/json', 'X-Masar-Session': '{SESSION_TOKEN}' }},
          body: JSON.stringify({{ driveAccessToken: hostingToken, state: {state_js}, jobId: {job_js}, uid: user.uid, email: user.email || '' }})
        }});
        const cbData = await cbResp.json();
        if (!cbResp.ok || !cbData.ok) throw new Error((cbData.error && cbData.error.userMessage) || cbData.error || 'تعذر التحقق من صلاحية Google Drive');
        st.className = 'status ok';
        st.textContent = 'تم التحقق من صلاحية Google Drive بنجاح ✓\\n' + (cbData.resumedCount ? ('تم استئناف رفع ' + cbData.resumedCount + ' ملف تلقائياً في مسار.') : 'حساب Google Drive متصل وجاهز الآن.') + '\\nيمكنك إغلاق هذه النافذة والعودة لمسار.';
        setTimeout(() => {{ try {{ window.close(); }} catch {{}} }}, 2600);
      }} else if (isDeployMode) {{
        if (!hostingToken) throw new Error('لم يتم منح صلاحية النشر (Firebase Hosting) من جوجل.');
        st.textContent = 'تم التأكيد ✓ جاري رفع ملفات الإصدار الجديد على Firebase Hosting...';
        await fetch('/api/cloud/auth', {{
          method: 'POST',
          headers: {{ 'Content-Type': 'application/json', 'X-Masar-Session': '{SESSION_TOKEN}' }},
          body: JSON.stringify({{ uid: user.uid, email: user.email || '', refreshToken: rtok, hostingAccessToken: hostingToken, skipAutoDeploy: true }})
        }}).catch(() => {{}});
        const dResp = await fetch('/api/cloud/deploy-web', {{
          method: 'POST',
          headers: {{ 'Content-Type': 'application/json', 'X-Masar-Session': '{SESSION_TOKEN}' }},
          body: JSON.stringify({{ hostingAccessToken: hostingToken }})
        }});
        const dData = await dResp.json();
        if (!dResp.ok || !dData.ok) throw new Error(dData.error || 'فشل رفع التحديث');
        st.className = 'status ok';
        st.textContent = 'تم نشر الإصدار v' + dData.version + ' بنجاح على الويب ✓\\n' + dData.liveUrl + '\\n(تم رفع ' + dData.uploadedFiles + ' من ' + dData.totalFiles + ' ملف)\\nيمكنك إغلاق النافذة الآن.';
        setTimeout(() => {{ try {{ window.close(); }} catch {{}} }}, 2600);
      }} else {{
        const resp = await fetch('/api/cloud/auth', {{
          method: 'POST',
          headers: {{ 'Content-Type': 'application/json', 'X-Masar-Session': '{SESSION_TOKEN}' }},
          body: JSON.stringify({{ uid: user.uid, email: user.email || '', refreshToken: rtok, hostingAccessToken: hostingToken }})
        }});
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'فشل الحفظ');
        st.className = 'status ok';
        st.textContent = 'تم الربط والمزامنة بنجاح بحساب: ' + (user.email || user.uid) + ' ✓' + (data.autoDeployStarted ? '\\nوجاري رفع تحديث الويب تلقائياً في الخلفية...' : '') + '\\nيمكنك إغلاق هذه النافذة والعودة لمسار.';
        setTimeout(() => {{ try {{ window.close(); }} catch {{}} }}, 2400);
      }}"""
                err_msg_js = "      st.textContent = 'تعذر إتمام العملية: ' + (err.message || err);"

            mode_js = "true" if is_deploy_mode else "false"
            drive_mode_js = "true" if is_drive_mode else "false"
            html_doc = f"""<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{page_title}</title>
<style>
@font-face{{font-family:'IBM Plex Sans Arabic';src:url('/ibm-plex-arabic-400.woff2') format('woff2');font-weight:400;font-display:swap}}
@font-face{{font-family:'IBM Plex Sans Arabic';src:url('/ibm-plex-arabic-600.woff2') format('woff2');font-weight:600;font-display:swap}}
@font-face{{font-family:'IBM Plex Sans Arabic';src:url('/ibm-plex-arabic-700.woff2') format('woff2');font-weight:700;font-display:swap}}
body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#141321;color:#f9f6ff;font-family:'IBM Plex Sans Arabic',system-ui,'Segoe UI',Tahoma,sans-serif;padding:20px;-webkit-font-smoothing:antialiased}}
.card{{width:min(450px,100%);background:#1d1b2d;border:1px solid #37334e;border-radius:18px;padding:28px;text-align:center;overflow-wrap:break-word}}
h1{{margin:0 0 8px;font-size:1.25rem;line-height:1.45}}p{{color:#c1bad5;font-size:.9rem;line-height:1.7}}
button{{margin-top:16px;width:100%;min-height:46px;padding:10px 16px;border:0;border-radius:11px;background:#6746bf;color:#fff;font-family:inherit;font-size:1rem;font-weight:600;cursor:pointer;line-height:1.45;white-space:normal}}
button:hover{{background:#523399}}button:disabled{{opacity:.6;cursor:wait}}
.status{{margin-top:14px;padding:12px;border-radius:10px;background:#232137;font-size:.88rem;line-height:1.65;white-space:pre-line;overflow-wrap:anywhere}}
.ok{{background:#122b22;color:#7de6c3}}.err{{background:#2d1924;color:#ff94a2}}
</style></head><body><div class="card">
<h1>{heading}</h1>
<p>{desc}</p>
<button id="loginBtn">{btn_label}</button>
<div id="st" class="status">جاهز...</div>
</div>
<script type="module" nonce="{csp_nonce}">
import {{ initializeApp }} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js';
import {{ getAuth, GoogleAuthProvider, signInWithPopup }} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js';
const cfg = {cfg_json};
const isDeployMode = {mode_js};
const isDriveMode = {drive_mode_js};
const st = document.getElementById('st');
const btn = document.getElementById('loginBtn');
if (!cfg.apiKey || !cfg.projectId) {{
  st.className = 'status err';
  st.textContent = '{missing_cfg_msg}';
  btn.disabled = true;
}} else {{
  const app = initializeApp(cfg);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
{scope_js}  btn.addEventListener('click', async () => {{
    btn.disabled = true;
    st.className = 'status';
    st.textContent = 'جاري فتح نافذة اختيار حساب Google...';
    try {{
      const cred = await signInWithPopup(auth, provider);
      const user = cred.user;
      const rtok = user.refreshToken || (user.stsTokenManager && user.stsTokenManager.refreshToken) || '';
      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
      const hostingToken = (oauthCred && oauthCred.accessToken) ? oauthCred.accessToken : '';
{auth_action_js}
    }} catch (err) {{
      st.className = 'status err';
{err_msg_js}
      btn.disabled = false;
    }}
  }});
}}
</script></body></html>"""
            self._send_bytes(
                html_doc.encode("utf-8"),
                "text/html; charset=utf-8",
                extra_headers={
                    "X-Content-Type-Options": "nosniff",
                    "X-Frame-Options": "DENY",
                    "Referrer-Policy": "no-referrer",
                    "Cache-Control": "no-store",
                    "Content-Security-Policy": (
                        "default-src 'self'; "
                        f"script-src 'self' 'nonce-{csp_nonce}' https://www.gstatic.com https://apis.google.com; "
                        "style-src 'self' 'unsafe-inline'; "
                        "img-src 'self' data: https://*.googleusercontent.com; "
                        f"connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://apis.google.com{extra_origin_str}; "
                        f"frame-src https://*.firebaseapp.com https://accounts.google.com https://apis.google.com{extra_origin_str}; "
                        "object-src 'none'; "
                        "base-uri 'none'; "
                        "form-action 'none'; "
                        "frame-ancestors 'none'"
                    ),
                },
            )
            return

        if p == "/api/cloud/version-check":
            res = refresh_web_version_check()
            self._send_json(res)
            return

        if p == "/api/state":
            with DB_LOCK:
                safe_settings = redact_settings_for_client(DB["settings"])
                last_pdf = None
                lp_id = str(safe_settings.get("lastSchedulePdfId") or "").strip()
                if lp_id and lp_id in DB["filesMeta"]:
                    lm = DB["filesMeta"][lp_id]
                    last_pdf = {"fileId": lp_id, "fileName": str(lm.get("originalName") or "جدول الفاينال.pdf")}
                else:
                    # Fallback: most recently uploaded PDF whose filename looks like an exam timetable
                    cands = []
                    for fid_k, fm in DB["filesMeta"].items():
                        onm = str(fm.get("originalName") or "")
                        if onm.lower().endswith(".pdf") and re.search(r"final|exam|timetable|schedule|جدول|فاينال|امتحان", onm, re.I):
                            cands.append((str(fm.get("uploadedAt") or ""), fid_k, onm))
                    if cands:
                        cands.sort(reverse=True)
                        last_pdf = {"fileId": cands[0][1], "fileName": cands[0][2]}
                self._send_json({
                    "settings": safe_settings,
                    "semesters": DB["semesters"],
                    "courses": DB["courses"],
                    "tasks": DB["tasks"],
                    "courseGrades": DB.get("courseGrades") or [],
                    "myGradesCache": DB.get("myGradesCache") if isinstance(DB.get("myGradesCache"), dict) else None,
                    "reviewInbox": [r for r in (DB.get("reviewInbox") or []) if r.get("status", "pending") == "pending"],
                    "whatsappChats": DB.get("whatsappChats") or {},
                    "studyNotes": DB.get("studyNotes") or {},
                    "activeAlerts": error_engine.get_active_alerts(DB),
                    "authState": auth_manager.normalize_auth_state(DB.get("authState")),
                    "syncPrefs": backup_engine.normalize_sync_prefs(DB.get("syncPrefs")),
                    "backupPrefs": backup_engine.normalize_backup_prefs(DB.get("backupPrefs")),
                    "queueSummary": sync_queue_engine.summarize_queue(DB.get("syncQueue")),
                    "activity": get_activity_state(),
                    "pdfStats": build_pdf_stats(DB.get("filesMeta") or {}),
                    "system": {
                        "startupEnabled": is_startup_enabled(),
                        "dataDir": str(DATA_DIR),
                        "pdfLibraryDir": str(pdf_library.resolve_library_dir(str(DB["settings"].get("pdfLibraryDir") or ""), PDFS_DIR)),
                        "defaultPdfLibraryDir": str(PDFS_DIR),
                        "extensionDir": str(EXTENSION_DIR),
                        "mobileDir": str(MOBILE_DIR),
                        "exeExists": get_exe_path().exists(),
                        "syncVersion": SYNC_VERSION,
                        "localVersion": firebase_hosting_deploy.LOCAL_VERSION_INFO,
                        "webVersionCheck": LAST_WEB_VERSION_CHECK or None,
                        "hasWarmDeployToken": has_warm_hosting_token(),
                        "lastSchedulePdf": last_pdf,
                        "isFriendDistribution": is_friend_distribution(),
                        "hasSharedFirebaseDefaults": bool(get_default_cloud_bundle().get("firebaseConfig")),
                        "detectedBrowsers": list(detect_installed_browsers().keys()),
                    },
                })
            return

        if p == "/api/study-notes":
            with DB_LOCK:
                self._send_json({"ok": True, "studyNotes": DB.get("studyNotes") or {}})
            return

        if p == "/api/activity/status":
            self._send_json({"ok": True, "activity": get_activity_state()})
            return

        if p == "/api/auth/status":
            with DB_LOCK:
                s = DB.get("settings") or {}
                uid_str = str(s.get("firebaseUid") or "").strip()
                auth_st = auth_manager.normalize_auth_state(DB.get("authState"))
                d_cache = auth_manager.get_drive_cache_snapshot(uid_str)
                q_summary = sync_queue_engine.summarize_queue(DB.get("syncQueue"))
                drive_status = gdrive_catalog_mirror.compute_catalog_drive_status(DB, files_dir=FILES_DIR, queue_state=DB.get("syncQueue"))
                cat = DB.get("catalog") or {}
                teams_stats = {
                    "extensionReady": bool(EXTENSION_DIR.exists() and (EXTENSION_DIR / "manifest.json").exists()),
                    "lastSyncAt": str(s.get("lastSyncAt") or ""),
                    "teamsCoursesCount": len([c for c in (cat.get("courses") or []) if isinstance(c, dict) and (c.get("teamsFolders") or [])]),
                    "teamsLinksCount": int(drive_status.get("externalOnlyCount") or 0),
                }
                integrations = auth_manager.compute_integrations_summary(
                    DB, queue_summary=q_summary, web_version_check=LAST_WEB_VERSION_CHECK or {}, teams_stats=teams_stats
                )
                self._send_json({
                    "ok": True,
                    "authState": auth_st,
                    "driveCache": d_cache,
                    "hasDriveToken": bool(d_cache.get("hasDriveFile")),
                    "accountEmail": str(s.get("firebaseEmail") or ""),
                    "hasCredentials": bool(uid_str and s.get("firebaseRefreshToken") and (s.get("firebaseConfig") or {}).get("projectId")),
                    "integrations": integrations,
                    "activeAlerts": error_engine.get_active_alerts(DB),
                })
            return

        if p == "/api/alerts":
            with DB_LOCK:
                self._send_json({"ok": True, "alerts": error_engine.get_active_alerts(DB)})
            return

        if p == "/api/sync/queue":
            with DB_LOCK:
                self._send_json({
                    "ok": True,
                    "queue": sync_queue_engine.summarize_queue(DB.get("syncQueue")),
                    "driveStatus": gdrive_catalog_mirror.compute_catalog_drive_status(DB, files_dir=FILES_DIR, queue_state=DB.get("syncQueue")),
                })
            return

        if p == "/api/health/full":
            global LAST_HEALTH_RESULT
            with DB_LOCK:
                db_snap = copy.deepcopy(DB)
            res = health_engine.run_health_checks(
                db_snap, DB_PATH, FILES_DIR, BACKUPS_DIR,
                local_version=firebase_hosting_deploy.LOCAL_VERSION_INFO,
                web_version_check=LAST_WEB_VERSION_CHECK or {},
                extension_dir=EXTENSION_DIR,
                probe_network=True,
                verify_live_auth=False,
            )
            LAST_HEALTH_RESULT = res
            self._send_json(res)
            return

        if p == "/api/health/export-report":
            with DB_LOCK:
                db_snap = copy.deepcopy(DB)
            log_tail = ""
            if LOG_FILE.exists():
                try:
                    log_tail = "\n".join(LOG_FILE.read_text(encoding="utf-8", errors="ignore").splitlines()[-40:])
                except Exception:
                    pass
            h_res = LAST_HEALTH_RESULT or health_engine.run_health_checks(
                db_snap, DB_PATH, FILES_DIR, BACKUPS_DIR,
                local_version=firebase_hosting_deploy.LOCAL_VERSION_INFO,
                web_version_check=LAST_WEB_VERSION_CHECK or {},
                extension_dir=EXTENSION_DIR,
                probe_network=False,
            )
            report = health_engine.build_sanitized_diagnostic_report(db_snap, h_res, log_tail)
            raw = json.dumps(report, ensure_ascii=False, indent=2).encode("utf-8")
            self._send_bytes(
                raw,
                "application/json; charset=utf-8",
                extra_headers={
                    "Content-Disposition": f'attachment; filename="masar-diagnostics-{datetime.date.today().isoformat()}.json"',
                    "X-Content-Type-Options": "nosniff",
                    "Cache-Control": "no-store",
                },
            )
            return

        if p == "/api/activity/logs":
            qs = parse_qs(parsed.query)
            with DB_LOCK:
                events = activity_engine.query_events(
                    DB,
                    search=(qs.get("q") or [""])[0],
                    severity=(qs.get("severity") or [""])[0],
                    integration=(qs.get("integration") or [""])[0],
                    date_from=(qs.get("from") or [""])[0],
                    date_to=(qs.get("to") or [""])[0],
                    limit=int((qs.get("limit") or ["120"])[0] or 120) if str((qs.get("limit") or ["120"])[0]).isdigit() else 120,
                )
            self._send_json({"ok": True, "events": events})
            return

        if p == "/api/activity/export":
            with DB_LOCK:
                payload = activity_engine.export_sanitized_events(DB)
            raw = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
            self._send_bytes(
                raw,
                "application/json; charset=utf-8",
                extra_headers={
                    "Content-Disposition": f'attachment; filename="masar-activity-{datetime.date.today().isoformat()}.json"',
                    "X-Content-Type-Options": "nosniff",
                    "Cache-Control": "no-store",
                },
            )
            return

        if p == "/api/backup/list":
            with DB_LOCK:
                bp_cur = backup_engine.normalize_backup_prefs(DB.get("backupPrefs"))
            self._send_json({
                "ok": True,
                "backups": backup_engine.list_backups(BACKUPS_DIR, verify_checksum=True),
                "prefs": bp_cur,
            })
            return

        if p == "/api/system/updates":
            loc = firebase_hosting_deploy.LOCAL_VERSION_INFO
            web_chk = LAST_WEB_VERSION_CHECK or None
            self._send_json({
                "ok": True,
                "current": loc,
                "webVersionCheck": web_chk,
                "updateChannel": "manual-release-github",
                "remoteCheckSupported": False,
                "note": "التطبيق لا يقوم بالتحديث الثنائي الذاتي بدون خادم توزيع موقّع. يمكنك متابعة الإصدارات على GitHub أو تحديث موقع الموبايل مباشرة من هنا.",
                "releasesUrl": "https://github.com/Yahia-Aiman/Masar/releases",
            })
            return

        if p == "/api/profile/student":
            with DB_LOCK:
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
            self._send_json({"ok": True, "profile": prof})
            return

        if p == "/api/grades/me":
            # Privacy-First: STRICTLY ignore any query params; match ONLY the authenticated user's saved profile ID!
            with DB_LOCK:
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                res = grades_engine.build_student_personal_grades(DB.get("gradeSheets") or [], prof, sem_courses)
                analytics_map, cfg_overrides = _build_personal_course_analytics(DB, prof.get("universityId") or "", sem_courses)
                for card in (res.get("courses") or []):
                    card["canonicalCourseId"] = grading_leaderboard_engine.resolve_canonical_course_id(
                        card.get("courseName"), card.get("courseCode"), card.get("courseId")
                    )
                res["courseGradeConfigs"] = cfg_overrides
                res["assessmentCategories"] = _sanitize_assessment_categories(DB["settings"].get("assessmentCategories"))
                res["courseAnalytics"] = analytics_map
                if not res["needsOnboarding"]:
                    DB["myGradesCache"] = res
            self._send_json(res)
            return

        if p == "/api/grades/analytics":
            with DB_LOCK:
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                analytics_map, cfg_overrides = _build_personal_course_analytics(DB, prof.get("universityId") or "", sem_courses)
            self._send_json({
                "ok": True,
                "courseGradeConfigs": cfg_overrides,
                "assessmentCategories": _sanitize_assessment_categories(DB["settings"].get("assessmentCategories")),
                "courseAnalytics": analytics_map,
            })
            return

        if p == "/api/grades/leaderboard":
            # Privacy-First: ignores any arbitrary studentId query param; uses saved profile ID only
            with DB_LOCK:
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                overrides = _sanitize_course_grade_configs(DB["settings"].get("courseGradeConfigs"))
                anon_ids = _sanitize_anonymous_student_ids(DB["settings"].get("anonymousStudentIds"))
                cats = _sanitize_assessment_categories(DB["settings"].get("assessmentCategories"))
                peers_hidden = bool(DB["settings"].get("leaderboardPeersHidden", False))
                friend_mode = is_friend_distribution()
                payload = grading_leaderboard_engine.build_compact_leaderboard_payload(
                    DB.get("gradeSheets") or [],
                    courses=sem_courses,
                    user_overrides=overrides,
                    anonymous_ids=anon_ids,
                    assessment_categories=cats,
                )
                payload["generatedAt"] = iso_now()
                viewer_id = grading_leaderboard_engine.normalize_student_id(prof.get("universityId") or "")
                overall_rank_summary = None
                if peers_hidden and viewer_id:
                    lb_full = grading_leaderboard_engine.compute_leaderboard_from_masar_sheets(
                        DB.get("gradeSheets") or [],
                        courses=sem_courses,
                        user_overrides=overrides,
                        anonymous_ids=anon_ids,
                        assessment_categories=cats,
                    )
                    overall_rank_summary = grading_leaderboard_engine.build_student_overall_rank_summary(lb_full, viewer_id)
                if peers_hidden and friend_mode:
                    payload = grading_leaderboard_engine.strip_peers_from_leaderboard_payload(payload)
                else:
                    payload["peersHidden"] = peers_hidden
                viewer_is_anon = bool(viewer_id and viewer_id in set(anon_ids))
                viewer_tok_map = _build_viewer_token_map(viewer_id, payload, anon_ids)
            self._send_json({
                "ok": True,
                "viewerId": viewer_id,
                "viewerIsAnonymous": viewer_is_anon,
                "viewerTokenMap": viewer_tok_map,
                "peersHidden": peers_hidden,
                "canTogglePeersHidden": not friend_mode,
                "overallRankSummary": overall_rank_summary,
                "payload": payload,
            })
            return

        if p == "/api/grades/admin/anonymous-ids":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            with DB_LOCK:
                anon_ids = _sanitize_anonymous_student_ids(DB["settings"].get("anonymousStudentIds"))
            self._send_json({"ok": True, "anonymousIds": anon_ids})
            return

        if p == "/api/grades/admin/leaderboard-export":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            with DB_LOCK:
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                overrides = _sanitize_course_grade_configs(DB["settings"].get("courseGradeConfigs"))
                anon_ids = _sanitize_anonymous_student_ids(DB["settings"].get("anonymousStudentIds"))
                cats = _sanitize_assessment_categories(DB["settings"].get("assessmentCategories"))
                payload = grading_leaderboard_engine.build_compact_leaderboard_payload(
                    DB.get("gradeSheets") or [],
                    courses=sem_courses,
                    user_overrides=overrides,
                    anonymous_ids=anon_ids,
                    assessment_categories=cats,
                )
                payload["generatedAt"] = iso_now()
            export_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            self._send_bytes(
                export_bytes,
                "application/json; charset=utf-8",
                extra_headers={
                    "Cache-Control": "no-store",
                    "Content-Disposition": 'attachment; filename="masar-leaderboard-scrubbed.json"',
                    "X-Content-Type-Options": "nosniff",
                },
            )
            return

        if p == "/api/grades/admin/sheets":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            with DB_LOCK:
                qs_g = parse_qs(parsed.query)
                req_sid = str((qs_g.get("sheetId") or [""])[0]).strip()
                sheets = DB.get("gradeSheets") or []
                if req_sid:
                    found = next((s for s in sheets if s.get("id") == req_sid), None)
                    if not found:
                        self._send_json({"error": "الشيت غير موجود"}, 404)
                        return
                    self._send_json({"ok": True, "sheet": found})
                    return
                self._send_json({
                    "ok": True,
                    "sheets": [grades_engine.summarize_grade_sheet_meta(s) for s in sheets],
                    "requireClaimCode": bool((DB.get("settings") or {}).get("requireClaimCode", False)),
                    "claimCodeCount": len(DB.get("studentClaimCodes") or {}),
                })
            return

        if p == "/api/cloud/firestore-rules":
            if is_friend_distribution():
                self._send_json({"error": "متاح لمالك النسخة فقط"}, 403)
                return
            rules_file = MOBILE_DIR / "firestore.rules"
            if not rules_file.exists():
                self._send_json({"error": "ملف القواعد غير موجود"}, 404)
                return
            self._send_bytes(
                rules_file.read_bytes(),
                "text/plain; charset=utf-8",
                extra_headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )
            return

        if p == "/api/cloud/supabase-sql":
            if is_friend_distribution():
                self._send_json({"error": "متاح لمالك النسخة فقط"}, 403)
                return
            sql_file = ROOT_DIR / "supabase" / "migrations" / "001_masar_initial_schema.sql"
            if not sql_file.exists():
                self._send_json({"error": "ملف SQL غير موجود"}, 404)
                return
            self._send_bytes(
                sql_file.read_bytes(),
                "text/plain; charset=utf-8",
                extra_headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )
            return

        # --- Phase 1 Supabase-Native Endpoints ---
        if p == "/api/phase1/context":
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_get_context(snap)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/leaderboard/course":
            qs = parse_qs(parsed.query)
            offering_id = str(qs.get("offeringId", [""])[0] or "").strip()
            view_scope = str(qs.get("viewScope", [""])[0] or "").strip() or None
            sec_filter = str(qs.get("sectionFilter", [""])[0] or "").strip() or None
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_get_course_leaderboard(snap, offering_id, view_scope, sec_filter)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/leaderboard/overall":
            qs = parse_qs(parsed.query)
            term_id = str(qs.get("termId", [""])[0] or "").strip()
            view_scope = str(qs.get("viewScope", [""])[0] or "").strip() or None
            sec_filter = str(qs.get("sectionFilter", [""])[0] or "").strip() or None
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_get_overall_leaderboard(snap, term_id, view_scope, sec_filter)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/squads/mine":
            qs = parse_qs(parsed.query)
            term_id = str(qs.get("termId", [""])[0] or "").strip()
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_squad_list_mine(snap, term_id)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/squads/invites":
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_squad_my_invites(snap)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/squads/preview":
            qs = parse_qs(parsed.query)
            code = str(qs.get("code", [""])[0] or "").strip()
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_squad_preview(snap, code)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/squads/leaderboard":
            qs = parse_qs(parsed.query)
            squad_id = str(qs.get("squadId", [""])[0] or "").strip()
            term_id = str(qs.get("termId", [""])[0] or "").strip()
            off_id = str(qs.get("offeringId", [""])[0] or "").strip() or None
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_squad_leaderboard(snap, squad_id, term_id, off_id)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/admin/users":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح للأدمن فقط."}, 403)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            res = supabase_sync.phase1_list_users_and_identities(db_snap)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/admin/audit-logs":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح للأدمن فقط."}, 403)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            qs = parse_qs(parsed.query)
            act_f = str(qs.get("action", [""])[0] or "").strip()
            tbl_f = str(qs.get("table", [""])[0] or "").strip()
            res = supabase_sync.phase1_list_audit_logs(db_snap, act_f, tbl_f)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/admin/batches":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح للأدمن فقط."}, 403)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            qs = parse_qs(parsed.query)
            off_id = str(qs.get("offeringId", [""])[0] or "").strip()
            res = supabase_sync.phase1_list_grade_batches(db_snap, off_id)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/admin/backup":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح للأدمن فقط."}, 403)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            res = supabase_sync.phase1_export_backup_json(db_snap)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/cloud/supabase/status":
            with DB_LOCK:
                s = DB.get("settings") or {}
                sb_cfg = s.get("supabaseConfig") if isinstance(s.get("supabaseConfig"), dict) else {}
                sb_url = str(sb_cfg.get("url") or "").strip()
                sb_key = str(sb_cfg.get("publishableKey") or sb_cfg.get("anonKey") or "").strip()
                if not (sb_url and sb_key):
                    sb_def = supabase_sync.load_default_supabase_config()
                    sb_url = sb_url or sb_def.get("url", "")
                    sb_key = sb_key or sb_def.get("publishableKey", "")
                cf_cfg = s.get("cloudflarePagesConfig") if isinstance(s.get("cloudflarePagesConfig"), dict) else {}
                self._send_json({
                    "ok": True,
                    "cloudProvider": cloud_backend.get_cloud_provider(DB),
                    "supabaseUrl": sb_url,
                    "hasPublishableKey": bool(sb_key),
                    "supabaseSignedIn": bool(s.get("supabaseUid") and s.get("supabaseRefreshToken")),
                    "supabaseEmail": str(s.get("supabaseEmail") or ""),
                    "leaderboardPeersHidden": bool(s.get("leaderboardPeersHidden", False)),
                    "cloudflareAccountId": str(cf_cfg.get("accountId") or ""),
                    "cloudflareProjectName": str(cf_cfg.get("projectName") or ""),
                    "hasCloudflareToken": bool(s.get("cloudflareApiToken")),
                })
            return

        if p == "/api/grades/admin/claim-codes.csv":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            if is_friend_distribution():
                self._send_json({"error": "متاح لمالك النسخة فقط"}, 403)
                return
            import csv as _csv
            with DB_LOCK:
                all_sids = set()
                for sh in (DB.get("gradeSheets") or []):
                    if isinstance(sh, dict) and isinstance(sh.get("records"), dict):
                        all_sids.update(sh["records"].keys())
                res_codes = firebase_sync.ensure_student_claim_codes(DB, sorted(all_sids))
                if res_codes.get("created"):
                    save_db(DB, trigger_cloud=False)
                codes_map = dict(res_codes.get("codes") or {})
            buf = io.StringIO()
            writer = _csv.writer(buf)
            writer.writerow(["universityId", "claimCode"])
            for sid in sorted(codes_map.keys()):
                writer.writerow([
                    grades_engine.csv_safe_cell(sid),
                    grades_engine.csv_safe_cell(codes_map[sid]),
                ])
            csv_bytes = ("\ufeff" + buf.getvalue()).encode("utf-8")
            self._send_bytes(
                csv_bytes,
                "text/csv; charset=utf-8",
                extra_headers={
                    "Content-Disposition": 'attachment; filename="masar-student-claim-codes.csv"',
                    "Cache-Control": "no-store",
                    "X-Content-Type-Options": "nosniff",
                },
            )
            return

        if p == "/api/catalog/meta":
            with DB_LOCK:
                cat = DB.get("catalog") or catalog_engine.default_catalog()
                course_versions = {
                    str(c.get("id")): int(c.get("version") or 1)
                    for c in (cat.get("courses") or [])
                    if isinstance(c, dict) and c.get("id")
                }
                self._send_json({
                    "ok": True,
                    "version": int(cat.get("version") or 1),
                    "updatedAt": str(cat.get("updatedAt") or iso_now()),
                    "courseCount": len(cat.get("courses") or []),
                    "courseVersions": course_versions,
                    "enrolledCourseIds": list(DB.get("enrolledCourseIds") or []),
                })
            return

        if p == "/api/catalog":
            qs = parse_qs(parsed.query)
            auth = str(self.headers.get("Authorization") or "")
            bearer = auth[7:].strip() if auth.startswith("Bearer ") else ""
            hdr_tok = str(self.headers.get("X-Masar-Session") or "").strip()
            adm_tok = str(self.headers.get("X-Masar-Admin-Token") or "").strip()
            qs_tok = (qs.get("token") or [""])[0].strip()
            sess_tok = hdr_tok or qs_tok
            published_only_param = (qs.get("publishedOnly") or [""])[0].strip() == "1"
            adm_tok_ok = bool(adm_tok and catalog_engine.verify_admin_token(adm_tok, ADMIN_SIGNING_SECRET))
            with DB_LOCK:
                expected_sync = str(DB["settings"].get("syncToken") or "")
                sync_ok = bool(expected_sync and bearer and secrets.compare_digest(bearer, expected_sync))
                sess_ok = bool(sess_tok and secrets.compare_digest(sess_tok, SESSION_TOKEN))
                if not (sync_ok or sess_ok):
                    self._send_json({"error": "رمز المزامنة أو الجلسة غير صحيح"}, 401)
                    return
                ids_raw = (qs.get("ids") or [""])[0].strip()
            requested = {s.strip() for s in ids_raw.split(",") if s.strip()} if ids_raw else None
            can_see_hidden = (not published_only_param) and (adm_tok_ok or sync_ok)
            with DB_LOCK:
                cat = DB.get("catalog") or catalog_engine.default_catalog()
                courses = list(cat.get("courses") or [])
                if not can_see_hidden:
                    filtered_courses = []
                    for c in courses:
                        if not isinstance(c, dict) or not c.get("published", True):
                            continue
                        cc = dict(c)
                        cc["lectures"] = [
                            dict(l, files=[f for f in (l.get("files") or []) if isinstance(f, dict) and f.get("published") is not False])
                            for l in (c.get("lectures") or [])
                            if isinstance(l, dict) and l.get("published") is not False
                        ]
                        cc["schedule"] = [
                            catalog_engine.sanitize_public_schedule_item(s)
                            for s in (c.get("schedule") or [])
                            if isinstance(s, dict) and s.get("published") is not False
                        ]
                        filtered_courses.append(cc)
                    courses = filtered_courses
                if requested is not None:
                    courses = [c for c in courses if c.get("id") in requested]
                self._send_json({
                    "ok": True,
                    "version": int(cat.get("version") or 1),
                    "updatedAt": str(cat.get("updatedAt") or iso_now()),
                    "courses": courses,
                    "enrolledCourseIds": list(DB.get("enrolledCourseIds") or []),
                })
            return

        if p == "/api/catalog/local-sources":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = dict(DB)
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            with DB_LOCK:
                self._send_json({"ok": True, "courses": catalog_engine.summarize_local_courses_for_catalog(DB)})
            return

        if p == "/api/admin/studio/users":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            with DB_LOCK:
                db_copy = {
                    "settings": dict(DB.get("settings") or {}),
                    "catalog": dict(DB.get("catalog") or {}),
                }
            latest_build = str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("build") or "")
            res = cloud_backend.get_cloud_backend(db_copy).fetch_user_presence_list(db_copy, latest_build=latest_build)
            if isinstance(res, dict):
                fu_cur = (db_copy.get("settings") or {}).get("forceUpdate")
                if isinstance(fu_cur, dict) and fu_cur.get("token"):
                    res["forceUpdate"] = fu_cur
            self._send_json(res, 200)
            return

        if p == "/api/admin/studio/grade-claim":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            qs = parse_qs(parsed.query)
            student_id = str((qs.get("studentId") or [""])[0]).strip()
            with DB_LOCK:
                db_copy = {"settings": dict(DB.get("settings") or {})}
            res = cloud_backend.get_cloud_backend(db_copy).inspect_student_grade_claim(db_copy, student_id)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/admin/studio/cloud-status":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            with DB_LOCK:
                s = DB.get("settings") or {}
                fb_cfg = s.get("firebaseConfig") or {}
                cat = DB.get("catalog") or catalog_engine.default_catalog()
                q_summary = sync_queue_engine.summarize_queue(DB.get("syncQueue"))
                drive_status = gdrive_catalog_mirror.compute_catalog_drive_status(DB, files_dir=FILES_DIR, queue_state=DB.get("syncQueue"))
                sheets = DB.get("gradeSheets") or []
                uniq_students = set()
                for sh in sheets:
                    if isinstance(sh, dict) and isinstance(sh.get("records"), dict):
                        uniq_students.update(sh["records"].keys())
                uid_str = str(s.get("firebaseUid") or "").strip()
                auth_st = auth_manager.normalize_auth_state(DB.get("authState"))
                d_cache = auth_manager.get_drive_cache_snapshot(uid_str)
                teams_stats = {
                    "extensionReady": bool(EXTENSION_DIR.exists() and (EXTENSION_DIR / "manifest.json").exists()),
                    "lastSyncAt": str(s.get("lastSyncAt") or ""),
                    "teamsCoursesCount": len([c for c in (cat.get("courses") or []) if isinstance(c, dict) and (c.get("teamsFolders") or [])]),
                    "teamsLinksCount": int(drive_status.get("externalOnlyCount") or 0),
                }
                integrations = auth_manager.compute_integrations_summary(
                    DB, queue_summary=q_summary, web_version_check=LAST_WEB_VERSION_CHECK or {}, teams_stats=teams_stats
                )
                raw_studio_items = (DB.get("studio") or {}).get("items") if isinstance(DB.get("studio"), dict) else []
                studio_iter = raw_studio_items.values() if isinstance(raw_studio_items, dict) else (raw_studio_items if isinstance(raw_studio_items, list) else [])
                draft_cnt = sum(1 for it in studio_iter if isinstance(it, dict) and not it.get("trash") and not it.get("deleted") and it.get("status") == "draft")
                cloud_info = {
                    "signedIn": bool(fb_cfg.get("apiKey") and fb_cfg.get("projectId") and uid_str and s.get("firebaseRefreshToken")),
                    "sessionState": auth_st["sessionState"],
                    "drivePermissionState": "connected_ready" if d_cache["hasDriveFile"] else auth_st["drivePermissionState"],
                    "hasDriveToken": d_cache["hasDriveFile"],
                    "email": str(s.get("firebaseEmail") or ""),
                    "projectId": str(fb_cfg.get("projectId") or ""),
                    "lastCloudSyncAt": str(s.get("lastCloudSyncAt") or ""),
                    "hostingUrl": get_effective_hosting_url(),
                }
                self._send_json({
                    "ok": True,
                    "catalogVersion": int(cat.get("version") or 0),
                    "catalogUpdatedAt": str(cat.get("updatedAt") or ""),
                    "drive": drive_status,
                    "cloud": cloud_info,
                    "authStatus": auth_st,
                    "integrations": integrations,
                    "queueSummary": q_summary,
                    "activeAlerts": error_engine.get_active_alerts(DB),
                    "publishReadiness": {
                        "publishedVersion": int(cat.get("version") or 0),
                        "pendingDrafts": draft_cnt,
                        "lastPublishedAt": str(cat.get("updatedAt") or ""),
                        "drivePendingUploads": int(drive_status.get("localPendingCount") or 0),
                        "mobileWebStatus": str((LAST_WEB_VERSION_CHECK or {}).get("status") or "unknown"),
                    },
                    "grades": {
                        "sheetCount": len(sheets),
                        "totalStudents": len(uniq_students),
                    },
                    "localVersion": {
                        "version": str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("version") or ""),
                        "build": str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("build") or ""),
                    },
                })
            return

        if p in ("/api/admin/studio/state", "/api/admin/studio/schedules"):
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            with DB_LOCK:
                studio = admin_studio_engine.ensure_studio_state(DB)
                if p.endswith("/schedules"):
                    self._send_json({"ok": True, "schedules": studio.get("schedules") or []})
                else:
                    self._send_json({
                        "ok": True,
                        "studio": studio,
                        "catalogVersion": int((DB.get("catalog") or {}).get("version") or 0),
                    })
            return

        if p == "/api/catalog/admin/status":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = dict(DB)
            unlocked, _rl = _is_request_admin_authenticated(self.headers, db_snap, client_ip)
            with DB_LOCK:
                s_adm = DB.get("settings") or {}
                admin_user = str(s_adm.get("adminUsername") or "").strip()
                payload = {
                    "ok": True,
                    "hasPasscode": _is_admin_passcode_configured(DB),
                    "hasUsername": bool(admin_user),
                    "requireClaimCode": bool(s_adm.get("requireClaimCode", False)),
                    "envManaged": bool(_get_env_admin_passcode()),
                    "unlocked": unlocked,
                    "isFriendDistribution": is_friend_distribution(),
                }
                if unlocked:
                    payload["adminUsername"] = admin_user
                    payload["cloudAdminEmail"] = str(s_adm.get("cloudAdminEmail") or "").strip()
                    payload["cloudAdminUid"] = str(s_adm.get("cloudAdminUid") or "").strip()
                    payload["adminUids"] = firebase_sync._normalize_admin_uids(
                        s_adm.get("adminUids") or [],
                        str(s_adm.get("firebaseUid") or "").strip(),
                    )
                    payload["ownerUid"] = str(s_adm.get("firebaseUid") or "").strip()
                self._send_json(payload)
            return

        if p == "/api/catalog/onedrive/detect":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            paths = onedrive_watcher.detect_local_onedrive_paths() if hasattr(onedrive_watcher, "detect_local_onedrive_paths") else []
            self._send_json({"ok": True, "paths": paths})
            return

        if p == "/api/catalog/onedrive/status":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            with DB_LOCK:
                saved_path = str(DB["settings"].get("oneDriveWatchPath") or "")
                saved_enabled = bool(DB["settings"].get("oneDriveAutoSync"))
                saved_auto_grades = DB["settings"].get("oneDriveAutoGrades", True) is not False
            self._send_json({
                "ok": True,
                "status": ONEDRIVE_WATCHER.get_status(),
                "savedPath": saved_path,
                "savedEnabled": saved_enabled,
                "savedAutoGrades": saved_auto_grades,
                "detectedPaths": onedrive_watcher.detect_local_onedrive_paths() if hasattr(onedrive_watcher, "detect_local_onedrive_paths") else [],
            })
            return

        if p == "/api/system/diagnostics":
            with DB_LOCK:
                db_size = DB_PATH.stat().st_size if DB_PATH.exists() else 0
                fmeta = DB.get("filesMeta") or {}
                referenced = set()
                for t in (DB.get("tasks") or []):
                    for a in (t.get("attachments") or []):
                        fid_r = str(a.get("localFileId") or "").strip()
                        if fid_r:
                            referenced.add(fid_r)
                lp = str(DB["settings"].get("lastSchedulePdfId") or "").strip()
                if lp:
                    referenced.add(lp)
                for rev in (DB.get("reviewInbox") or []):
                    rfid = str((rev or {}).get("fileId") or "").strip()
                    if rfid:
                        referenced.add(rfid)
                for fid_m, fm in fmeta.items():
                    if isinstance(fm, dict) and str(fm.get("mirrorPath") or "").strip():
                        referenced.add(fid_m)
                orphan_count = 0
                orphan_bytes = 0
                for fid_k, fm in fmeta.items():
                    if fid_k in referenced:
                        continue
                    stored_k = str((fm or {}).get("storedFileName") or "").strip()
                    if not stored_k:
                        continue
                    fp = safe_resolve_stored_file(stored_k)
                    orphan_count += 1
                    if fp:
                        orphan_bytes += fp.stat().st_size
                def _scrub_log(txt: str) -> str:
                    s_out = re.sub(r"/bot[0-9]{6,}:[A-Za-z0-9_\-]+", "/bot[REDACTED]", str(txt or ""))
                    s_out = re.sub(r"([?&](?:key|token)=)[A-Za-z0-9_\-\.]+", r"\1[REDACTED]", s_out, flags=re.I)
                    s_out = re.sub(r"\bmsr_[a-f0-9]{16,}\b", "msr_[REDACTED]", s_out, flags=re.I)
                    return s_out
                log_tail = ""
                if LOG_FILE.exists():
                    try:
                        log_tail = _scrub_log("\n".join(LOG_FILE.read_text(encoding="utf-8", errors="ignore").splitlines()[-25:]))
                    except Exception:
                        pass
                safe_s = redact_settings_for_client(DB["settings"])
                diag = {
                    "ok": True,
                    "dbSizeBytes": db_size,
                    "taskCount": len(DB.get("tasks") or []),
                    "courseCount": len(DB.get("courses") or []),
                    "fileCount": len(fmeta),
                    "orphanFileCount": orphan_count,
                    "orphanBytes": orphan_bytes,
                    "cloudConnected": safe_s["cloudConnected"],
                    "lastCloudSyncAt": safe_s.get("lastCloudSyncAt") or "",
                    "lastCloudSyncError": _scrub_log(safe_s.get("lastCloudSyncError") or ""),
                    "localVersion": firebase_hosting_deploy.LOCAL_VERSION_INFO,
                    "logTail": log_tail,
                }
            self._send_json(diag)
            return

        if p == "/api/desktop/notifications":
            qs = parse_qs(parsed.query)
            consumer = (qs.get("consumer") or ["tray"])[0]
            with NOTIF_LOCK:
                if consumer == "ui":
                    items = list(PENDING_UI_NOTIFICATIONS)
                    PENDING_UI_NOTIFICATIONS.clear()
                else:
                    items = list(PENDING_TRAY_NOTIFICATIONS)
                    PENDING_TRAY_NOTIFICATIONS.clear()
            self._send_json({"notifications": items})
            return

        if p == "/api/release/download-friends-zip":
            if is_friend_distribution():
                self._send_json({"error": "متاح لمالك النسخة فقط"}, 403)
                return
            zip_path = get_friends_release_zip_path()
            if not zip_path.exists():
                with DB_LOCK:
                    fb_cfg = dict(DB["settings"].get("firebaseConfig") or {})
                    h_url = get_effective_hosting_url()
                ver = str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("version") or "4.0.0")
                release_builder.build_friend_release_zip(ROOT_DIR, zip_path, fb_cfg or None, h_url, version=ver)
            safe_fname = re.sub(r"[^0-9A-Za-z._\-]", "_", zip_path.name)
            self._send_bytes(
                zip_path.read_bytes(),
                "application/zip",
                extra_headers={
                    "Content-Disposition": f'attachment; filename="{safe_fname}"',
                    "X-Content-Type-Options": "nosniff",
                    "Referrer-Policy": "no-referrer",
                    "Cache-Control": "no-store",
                },
            )
            return

        if p == "/api/release/download-ubuntu-tar":
            if is_friend_distribution():
                self._send_json({"error": "متاح لمالك النسخة فقط"}, 403)
                return
            tar_path = get_ubuntu_release_tar_path()
            if not tar_path.exists():
                with DB_LOCK:
                    fb_cfg = dict(DB["settings"].get("firebaseConfig") or {})
                    h_url = get_effective_hosting_url()
                ver = str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("version") or "4.0.0")
                release_builder.build_ubuntu_release_tar_gz(ROOT_DIR, tar_path, fb_cfg or None, h_url, version=ver)
            safe_fname = re.sub(r"[^0-9A-Za-z._\-]", "_", tar_path.name)
            self._send_bytes(
                tar_path.read_bytes(),
                "application/gzip",
                extra_headers={
                    "Content-Disposition": f'attachment; filename="{safe_fname}"',
                    "X-Content-Type-Options": "nosniff",
                    "Referrer-Policy": "no-referrer",
                    "Cache-Control": "no-store",
                },
            )
            return

        if p == "/api/export/ics":
            qs = parse_qs(parsed.query)
            task_id = (qs.get("taskId") or [""])[0]
            with DB_LOCK:
                sem_id = DB["settings"]["activeSemesterId"]
                if task_id:
                    items = [t for t in DB["tasks"] if t["id"] == task_id]
                else:
                    items = [t for t in DB["tasks"] if t.get("semesterId") == sem_id]
                ics = build_ics(items, DB["courses"])
            self._send_bytes(
                ics.encode("utf-8"),
                "text/calendar; charset=utf-8",
                extra_headers={"Content-Disposition": 'attachment; filename="masar-schedule.ics"'},
            )
            return

        if p == "/api/backup/export":
            with DB_LOCK:
                export_db = dict(DB)
                export_db["settings"] = redact_settings_for_client(DB["settings"])
                # Never expose raw class-wide grade sheets in non-admin backup export
                client_ip = str(self.client_address[0] if self.client_address else "local")
                is_adm, _ = _is_request_admin_authenticated(self.headers, DB, client_ip)
                if not is_adm:
                    export_db.pop("gradeSheets", None)
                    export_db.pop("studio", None)
                raw = json.dumps(export_db, ensure_ascii=False, indent=2).encode("utf-8")
            self._send_bytes(
                raw,
                "application/json; charset=utf-8",
                extra_headers={"Content-Disposition": f'attachment; filename="masar-backup-{datetime.date.today().isoformat()}.json"'},
            )
            return

        if p == "/api/files/storage-status":
            with DB_LOCK:
                res = cloud_storage_engine.list_managed_files_status(DB, files_dir=FILES_DIR)
            self._send_json(res)
            return

        if p.startswith("/api/files/"):
            file_id = p.split("/api/files/", 1)[1].strip("/")
            if not re.match(r"^f_[a-f0-9]{12,24}$", file_id):
                self._send_json({"error": "Invalid file ID"}, 400)
                return
            with DB_LOCK:
                meta = dict(DB["filesMeta"].get(file_id) or {}) if file_id in DB["filesMeta"] else None
                uid_str = str((DB.get("settings") or {}).get("firebaseUid") or "")
            if not meta:
                self._send_json({"error": "File not found"}, 404)
                return
            qs = parse_qs(parsed.query)
            mime_val = str(meta.get("mimeType") or "application/octet-stream")
            force_dl = (qs.get("download") or ["0"])[0] == "1" or not is_safe_inline_mime(mime_val)
            disp = "attachment" if force_dl else "inline"
            safe_name = re.sub(r"[^a-zA-Z0-9._\- ]", "_", meta.get("originalName", "file"))
            file_headers = {
                "Content-Disposition": f'{disp}; filename="{safe_name}"',
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
            }
            if mime_val.split(";", 1)[0].strip().lower() != "application/pdf":
                file_headers["Content-Security-Policy"] = "sandbox"

            stored_name = str(meta.get("storedFileName") or "").strip()
            fpath = safe_resolve_stored_file(stored_name) if stored_name else None
            if fpath:
                self._send_bytes(fpath.read_bytes(), mime_val, extra_headers=file_headers)
                return

            # Fallback: retrieve permanently stored copy from Google Drive without requiring local file!
            did = str(meta.get("driveFileId") or gdrive_catalog_mirror.extract_drive_file_id(str(meta.get("driveUrl") or ""))).strip()
            if did and gdrive_catalog_mirror.DRIVE_ID_RE.fullmatch(did):
                drive_tok = auth_manager.get_cached_drive_token(uid_str)
                fallback_err_code = 0
                if drive_tok:
                    try:
                        cloud_bytes = gdrive_catalog_mirror.download_file_from_drive(drive_tok, did)
                        exp_sha = str(meta.get("cloudSha256") or "").strip().lower()
                        if exp_sha and re.fullmatch(r"[a-f0-9]{64}", exp_sha):
                            if hashlib.sha256(cloud_bytes).hexdigest() != exp_sha:
                                self._send_json({"error": "فشل التحقق من سلامة الملف السحابي (SHA-256 غير مطابق)."}, 502)
                                return
                        if (qs.get("cache") or ["0"])[0] == "1":
                            ext = Path(str(meta.get("originalName") or f"{file_id}.pdf")).suffix.lower()
                            if ext not in cloud_storage_engine.ALLOWED_DOWNLOAD_EXTS:
                                ext = ".pdf"
                            stored_c = f"{file_id}{ext}"
                            target_c = FILES_DIR / stored_c
                            if not target_c.is_symlink() and target_c.resolve().is_relative_to(FILES_DIR.resolve()):
                                target_c.write_bytes(cloud_bytes)
                                with DB_LOCK:
                                    if file_id in DB["filesMeta"]:
                                        DB["filesMeta"][file_id].update({"storedFileName": stored_c, "localAvailable": True, "cloudAvailable": True, "sizeBytes": len(cloud_bytes), "lastVerifiedAt": iso_now()})
                                        save_db(DB, trigger_cloud=False)
                        self._send_bytes(cloud_bytes, mime_val, extra_headers=file_headers)
                        return
                    except urllib.error.HTTPError as he:
                        fallback_err_code = he.code
                    except Exception:
                        pass
                if (qs.get("cloudRedirect") or ["0"])[0] == "1" and fallback_err_code != 404:
                    target_u = (
                        f"https://drive.google.com/uc?export=download&id={did}"
                        if force_dl
                        else f"https://drive.google.com/file/d/{did}/preview"
                    )
                    self.send_response(302)
                    self.send_header("Location", target_u)
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                if fallback_err_code == 404:
                    self._send_json({"error": "النسخة السحابية غير متاحة أو تم حذفها من Google Drive.", "cloudAvailable": False, "driveFileId": did}, 404)
                    return
                self._send_json({
                    "error": "النسخة المحلية غير موجودة، لكن الملف محفوظ على Google Drive.",
                    "cloudAvailable": True,
                    "needsAuth": (not bool(drive_tok)) or fallback_err_code in (401, 403),
                    "driveFileId": did,
                    "previewUrl": f"https://drive.google.com/file/d/{did}/preview",
                    "downloadUrl": f"https://drive.google.com/uc?export=download&id={did}",
                }, 404)
                return

            self._send_json({"error": "File missing on disk"}, 404)
            return

        # Static assets inside app/ui/ (reference fonts, CSS, JS, SVG, licenses)
        ui_static_mimes = {
            ".css": "text/css; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".svg": "image/svg+xml",
            ".woff2": "font/woff2",
            ".ttf": "font/ttf",
            ".txt": "text/plain; charset=utf-8",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".ico": "image/x-icon",
        }
        if p.startswith("/legacy/"):
            leg_name = p[len("/legacy/"):]
            if leg_name and "/" not in leg_name and "\\" not in leg_name and Path(leg_name).name == leg_name:
                leg_root = (UI_DIR / "legacy").resolve()
                cand = (leg_root / leg_name).resolve()
                if cand.is_relative_to(leg_root) and cand.is_file() and cand.suffix.lower() in ui_static_mimes:
                    self._send_bytes(cand.read_bytes(), ui_static_mimes[cand.suffix.lower()], extra_headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
                    return
            self._send_json({"error": "Not found"}, 404)
            return

        rel_name = p.lstrip("/")
        if rel_name and "/" not in rel_name and "\\" not in rel_name and Path(rel_name).name == rel_name:
            ui_root = UI_DIR.resolve()
            cand = (ui_root / rel_name).resolve()
            if cand.is_relative_to(ui_root) and cand.is_file() and cand.suffix.lower() in ui_static_mimes:
                cache_hdr = {"Cache-Control": "public, max-age=86400"} if cand.suffix.lower() in {".woff2", ".ttf", ".jpg", ".jpeg"} else {"Cache-Control": "no-store"}
                cache_hdr["X-Content-Type-Options"] = "nosniff"
                self._send_bytes(cand.read_bytes(), ui_static_mimes[cand.suffix.lower()], extra_headers=cache_hdr)
                return

        if p == "/assets/masar.png":
            img = ASSETS_DIR / "masar.png"
            if img.exists():
                self._send_bytes(img.read_bytes(), "image/png")
                return

        if p == "/assets/masar.ico" or p == "/favicon.ico":
            ico = ASSETS_DIR / "masar.ico"
            if ico.exists():
                self._send_bytes(ico.read_bytes(), "image/x-icon")
                return

        # Serve SPA UI (or temporary ?legacy=1 fallback) with per-process session token injected
        qs_root = parse_qs(parsed.query)
        use_legacy = (qs_root.get("legacy") or ["0"])[0] == "1" and (UI_DIR / "legacy" / "index.html").is_file()
        index_file = (UI_DIR / "legacy" / "index.html") if use_legacy else (UI_DIR / "index.html")
        if index_file.exists():
            html_txt = index_file.read_text(encoding="utf-8")
            meta_tag = (
                f'<meta name="masar-token" content="{SESSION_TOKEN}">\n'
                f'<meta name="masar-csrf" content="{CSRF_TOKEN}">'
            )
            if "</head>" in html_txt:
                html_txt = html_txt.replace("</head>", f"{meta_tag}\n</head>", 1)
            self._send_bytes(
                html_txt.encode("utf-8"),
                "text/html; charset=utf-8",
                extra_headers={
                    "Set-Cookie": _build_strict_cookie(SESSION_COOKIE_NAME, SESSION_TOKEN),
                    "X-Content-Type-Options": "nosniff",
                    "X-Frame-Options": "SAMEORIGIN",
                    "Referrer-Policy": "same-origin",
                    "Cache-Control": "no-store",
                    "Content-Security-Policy": (
                        "default-src 'self'; "
                        "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; "
                        "worker-src 'self' blob: https://cdn.jsdelivr.net; "
                        "connect-src 'self' https://cdn.jsdelivr.net data: blob:; "
                        "style-src 'self' 'unsafe-inline'; "
                        "img-src 'self' data: blob: https:; "
                        "media-src 'self' blob:; "
                        "font-src 'self' data:; "
                        "frame-src 'self' blob: https://drive.google.com https://docs.google.com https://*.sharepoint.com https://*.sharepoint-df.com; "
                        "object-src 'none'; "
                        "base-uri 'none'; "
                        "form-action 'self'; "
                        "frame-ancestors 'self'"
                    ),
                },
            )
        else:
            self._send_json({"error": "UI missing"}, 404)

    def do_POST(self):
        try:
            self._handle_post()
        except Exception:
            LOGGER.exception("Unhandled error in do_POST %s", urlparse(self.path).path)
            try:
                self._send_json({"error": "Internal server error"}, 500)
            except Exception:
                pass

    def _handle_post(self):
        global SYNC_VERSION
        parsed = urlparse(self.path)
        p = parsed.path
        if not is_allowed_host(self.headers.get("Host", "")):
            self._send_json({"error": "Forbidden host"}, 403)
            return
        if p.startswith("/api/"):
            if not is_authorized_api_request("POST", p, dict(self.headers), parse_qs(parsed.query)):
                self._send_json({"error": "Unauthorized"}, 403)
                return
        if p in (
            "/api/admin/import-general-zip/init",
            "/api/local/import-general-zip/init",
        ):
            is_local_route = p.startswith("/api/local/")
            if not is_local_route:
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                    return
                client_ip = str(self.client_address[0] if self.client_address else "local")
                with DB_LOCK:
                    db_snap = {"settings": dict(DB.get("settings") or {})}
                adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
                if not adm_ok:
                    self._send_json(adm_err, adm_status)
                    return
            try:
                init_body = self._read_json()
            except Exception as e:
                self._send_json({"ok": False, "error": f"Invalid JSON: {e}"}, 400)
                return
            course_key = str(init_body.get("courseId") or init_body.get("courseName") or "").strip()[:120]
            if not course_key:
                self._send_json({"ok": False, "error": "اختر مادة أو اكتب اسم مادة جديدة قبل الرفع."}, 400)
                return
            try:
                total_size = int(init_body.get("totalSize") or 0)
            except (TypeError, ValueError):
                total_size = 0
            if total_size <= 0 or total_size > MAX_GENERAL_ZIP_UPLOAD_BYTES:
                self._send_json(
                    {"ok": False, "error": "حجم ملف الـ ZIP يجب أن يكون بين 1 بايت و 1 GB."},
                    413 if total_size > MAX_GENERAL_ZIP_UPLOAD_BYTES else 400,
                )
                return
            _prune_expired_chunked_uploads()
            raw_scope = str(init_body.get("scope") or "catalog").strip().lower()
            scope = "personal" if is_local_route else (raw_scope if raw_scope in ("catalog", "personal", "both") else "catalog")
            pub_flag = bool(init_body.get("published", True))
            upload_id = f"zup_{secrets.token_hex(12)}"
            up_dir = _tmp_uploads_root() / upload_id
            up_dir.mkdir(parents=True, exist_ok=True)
            zip_path = up_dir / "archive.zip"
            zip_path.write_bytes(b"")
            now_ts = time.time()
            with _CHUNKED_ZIP_LOCK:
                _CHUNKED_ZIP_UPLOADS[upload_id] = {
                    "uploadId": upload_id,
                    "isLocal": is_local_route,
                    "courseKey": course_key,
                    "scope": scope,
                    "published": pub_flag,
                    "totalSize": total_size,
                    "receivedBytes": 0,
                    "dir": str(up_dir),
                    "zipPath": str(zip_path),
                    "createdAt": now_ts,
                    "updatedAt": now_ts,
                }
            self._send_json({
                "ok": True,
                "uploadId": upload_id,
                "chunkSize": CHUNKED_ZIP_CHUNK_BYTES,
                "maxTotalBytes": MAX_GENERAL_ZIP_UPLOAD_BYTES,
            })
            return

        if p in (
            "/api/admin/import-general-zip/chunk",
            "/api/local/import-general-zip/chunk",
        ):
            is_local_route = p.startswith("/api/local/")
            if not is_local_route:
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                    return
                client_ip = str(self.client_address[0] if self.client_address else "local")
                with DB_LOCK:
                    db_snap = {"settings": dict(DB.get("settings") or {})}
                adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
                if not adm_ok:
                    self._send_json(adm_err, adm_status)
                    return
            qs = parse_qs(parsed.query)
            upload_id = str((qs.get("uploadId") or [""])[0]).strip()
            try:
                offset = int((qs.get("offset") or ["-1"])[0])
            except ValueError:
                offset = -1
            try:
                content_len = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                content_len = 0
            if content_len <= 0 or content_len > CHUNKED_ZIP_MAX_CHUNK_BYTES:
                self._send_json({"ok": False, "error": "حجم الجزء غير صالح (الحد الأقصى للجزء 8 MB)."}, 413 if content_len > CHUNKED_ZIP_MAX_CHUNK_BYTES else 400)
                return
            with _CHUNKED_ZIP_LOCK:
                sess = _CHUNKED_ZIP_UPLOADS.get(upload_id)
                if not sess or bool(sess.get("isLocal")) != is_local_route:
                    self._send_json({"ok": False, "error": "جلسة الرفع غير موجودة أو منتهية الصلاحية."}, 404)
                    return
                expected = int(sess["receivedBytes"])
                total_sz = int(sess["totalSize"])
                if offset != expected:
                    self._send_json({"ok": False, "error": "عدم تطابق موضع الجزء — أعد المزامنة من الإزاحة الصحيحة.", "expectedOffset": expected}, 409)
                    return
                if expected + content_len > total_sz:
                    self._send_json({"ok": False, "error": "حجم الأجزاء تجاوز الحجم المعلن للملف."}, 400)
                    return
                zip_path = Path(sess["zipPath"])
            read_total = 0
            with open(zip_path, "ab") as zfh:
                rem = content_len
                while rem > 0:
                    buf = self.rfile.read(min(65536, rem))
                    if not buf:
                        break
                    zfh.write(buf)
                    read_total += len(buf)
                    rem -= len(buf)
            with _CHUNKED_ZIP_LOCK:
                sess = _CHUNKED_ZIP_UPLOADS.get(upload_id)
                if not sess:
                    self._send_json({"ok": False, "error": "أُلغيت جلسة الرفع أثناء الإرسال."}, 404)
                    return
                sess["receivedBytes"] = int(sess["receivedBytes"]) + read_total
                sess["updatedAt"] = time.time()
                rec_now = int(sess["receivedBytes"])
            self._send_json({"ok": True, "uploadId": upload_id, "receivedBytes": rec_now, "totalSize": total_sz})
            return

        if p in (
            "/api/admin/import-general-zip/complete",
            "/api/local/import-general-zip/complete",
        ):
            is_local_route = p.startswith("/api/local/")
            if not is_local_route:
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                    return
                client_ip = str(self.client_address[0] if self.client_address else "local")
                with DB_LOCK:
                    db_snap = {"settings": dict(DB.get("settings") or {})}
                adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
                if not adm_ok:
                    self._send_json(adm_err, adm_status)
                    return
            try:
                comp_body = self._read_json()
            except Exception as e:
                self._send_json({"ok": False, "error": f"Invalid JSON: {e}"}, 400)
                return
            upload_id = str(comp_body.get("uploadId") or "").strip()
            with _CHUNKED_ZIP_LOCK:
                sess = _CHUNKED_ZIP_UPLOADS.get(upload_id)
                if not sess or bool(sess.get("isLocal")) != is_local_route:
                    self._send_json({"ok": False, "error": "جلسة الرفع غير موجودة أو منتهية الصلاحية."}, 404)
                    return
                if int(sess["receivedBytes"]) != int(sess["totalSize"]):
                    self._send_json({"ok": False, "error": "لم يكتمل رفع جميع أجزاء الملف بعد.", "receivedBytes": int(sess["receivedBytes"]), "totalSize": int(sess["totalSize"])}, 400)
                    return
                sess = _CHUNKED_ZIP_UPLOADS.pop(upload_id)
            if not _GENERAL_ZIP_SEM.acquire(blocking=False):
                shutil.rmtree(Path(sess["dir"]), ignore_errors=True)
                self._send_json({"ok": False, "error": "هناك عملية استيراد ZIP جارية حالياً — انتظر لحظة وأعد المحاولة."}, 429)
                return
            up_dir = Path(sess["dir"])
            try:
                zip_path = Path(sess["zipPath"])
                staging_dir = up_dir / "extracted"
                entries, extra_folders, skipped_oversized, truncated_limit, zip_err, zip_status = _extract_general_zip_file_to_staging(zip_path, staging_dir)
                if zip_err:
                    self._send_json({"ok": False, "error": zip_err}, zip_status)
                    return
                course_key = str(sess["courseKey"])
                scope = str(sess["scope"])
                pub_flag = bool(sess["published"])
                with DB_LOCK:
                    if scope == "personal":
                        res = catalog_engine.import_general_files_to_personal_workspace(
                            DB, course_key, entries, FILES_DIR, extra_folders=extra_folders
                        )
                    else:
                        res = catalog_engine.import_general_files_to_catalog(
                            DB, course_key, entries, FILES_DIR, published=pub_flag, extra_folders=extra_folders
                        )
                        if res.get("ok") and scope != "personal" and res.get("courseId"):
                            if scope == "both" and not pub_flag:
                                catalog_engine.import_general_files_to_personal_workspace(
                                    DB, str(res.get("courseName") or course_key), entries, FILES_DIR, extra_folders=extra_folders
                                )
                            elif pub_flag:
                                _merge_enrolled_catalog_if_needed(DB, str(res["courseId"]), force_enroll=(scope == "both"))
                    if res.get("ok"):
                        res["scope"] = scope
                        res["skippedOversized"] = int(res.get("skippedOversized") or 0) + skipped_oversized
                        if truncated_limit:
                            res["truncatedLimit"] = True
                        if scope != "personal":
                            admin_studio_engine.ensure_studio_state(DB)
                        SYNC_VERSION += 1
                        save_db(DB)
                if res.get("ok") and scope != "personal":
                    _trigger_public_catalog_push_async()
                self._send_json(res, 200 if res.get("ok") else 400)
            finally:
                shutil.rmtree(up_dir, ignore_errors=True)
                _GENERAL_ZIP_SEM.release()
            return

        if p in ("/api/admin/import-general-zip", "/api/local/import-general-zip"):
            is_local_route = (p == "/api/local/import-general-zip")
            if not is_local_route:
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                    return
                client_ip = str(self.client_address[0] if self.client_address else "local")
                with DB_LOCK:
                    db_snap = {"settings": dict(DB.get("settings") or {})}
                adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
                if not adm_ok:
                    self._send_json(adm_err, adm_status)
                    return
            try:
                content_len = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                content_len = 0
            if content_len <= 0 or content_len > MAX_GENERAL_ZIP_UPLOAD_BYTES:
                self._send_json({"ok": False, "error": "حجم ملف الـ ZIP يجب أن يكون بين 1 بايت و 1 GB."}, 413 if content_len > MAX_GENERAL_ZIP_UPLOAD_BYTES else 400)
                return
            if not _GENERAL_ZIP_SEM.acquire(blocking=False):
                self._send_json({"ok": False, "error": "هناك عملية استيراد ZIP جارية حالياً — انتظر لحظة وأعد المحاولة."}, 429)
                return
            up_dir = _tmp_uploads_root() / f"zup_{secrets.token_hex(12)}"
            up_dir.mkdir(parents=True, exist_ok=True)
            try:
                zip_path = up_dir / "archive.zip"
                with open(zip_path, "wb") as zfh:
                    rem = content_len
                    while rem > 0:
                        chunk = self.rfile.read(min(65536, rem))
                        if not chunk:
                            break
                        zfh.write(chunk)
                        rem -= len(chunk)
                qs = parse_qs(parsed.query)
                course_key = str((qs.get("courseId") or [""])[0] or (qs.get("courseName") or [""])[0]).strip()
                pub_flag = str((qs.get("published") or ["1"])[0]).strip().lower() not in ("0", "false", "no")
                raw_scope = str((qs.get("scope") or ["catalog"])[0]).strip().lower()
                scope = "personal" if is_local_route else (raw_scope if raw_scope in ("catalog", "personal", "both") else "catalog")
                if not course_key:
                    self._send_json({"ok": False, "error": "اختر مادة أو اكتب اسم مادة جديدة قبل الرفع."}, 400)
                    return
                entries, extra_folders, skipped_oversized, truncated_limit, zip_err, zip_status = _extract_general_zip_file_to_staging(zip_path, up_dir / "extracted")
                if zip_err:
                    self._send_json({"ok": False, "error": zip_err}, zip_status)
                    return
                with DB_LOCK:
                    if scope == "personal":
                        res = catalog_engine.import_general_files_to_personal_workspace(
                            DB, course_key, entries, FILES_DIR, extra_folders=extra_folders
                        )
                    else:
                        res = catalog_engine.import_general_files_to_catalog(
                            DB, course_key, entries, FILES_DIR, published=pub_flag, extra_folders=extra_folders
                        )
                        if res.get("ok") and scope != "personal" and res.get("courseId"):
                            if scope == "both" and not pub_flag:
                                catalog_engine.import_general_files_to_personal_workspace(
                                    DB, str(res.get("courseName") or course_key), entries, FILES_DIR, extra_folders=extra_folders
                                )
                            elif pub_flag:
                                _merge_enrolled_catalog_if_needed(DB, str(res["courseId"]), force_enroll=(scope == "both"))
                    if res.get("ok"):
                        res["scope"] = scope
                        res["skippedOversized"] = int(res.get("skippedOversized") or 0) + skipped_oversized
                        if truncated_limit:
                            res["truncatedLimit"] = True
                        if scope != "personal":
                            admin_studio_engine.ensure_studio_state(DB)
                        SYNC_VERSION += 1
                        save_db(DB)
                if res.get("ok") and scope != "personal":
                    _trigger_public_catalog_push_async()
                self._send_json(res, 200 if res.get("ok") else 400)
            finally:
                shutil.rmtree(up_dir, ignore_errors=True)
                _GENERAL_ZIP_SEM.release()
            return

        try:
            body = self._read_json()
        except Exception as e:
            self._send_json({"error": f"Invalid JSON: {e}"}, 400)
            return

        # --- Settings update ---
        if p == "/api/settings":
            with DB_LOCK:
                allowed = {
                    "language", "theme", "compact", "sort", "seenAlertsDate", "focusSession",
                    "displayName", "activeSemesterId", "soundEnabled",
                    "desktopNotificationsEnabled", "geminiApiKey", "geminiAutoReview",
                    "telegramBotToken", "telegramChatId", "telegramEnabled",
                    "monitoredWhatsAppGroups", "freeSlots", "reminderRules", "autoDeployWeb",
                    "dailyDigestEnabled", "dailyDigestHour", "onboardingCompleted",
                    "pdfLibraryDir", "autoDownloadPdfs", "maxAutoPdfMb", "reviewInboxThreshold",
                    "uiPrefs", "focusDuration", "driveShareMode",
                }
                free_slots_changed = "freeSlots" in body
                wa_changed = "monitoredWhatsAppGroups" in body
                rules_changed = "reminderRules" in body
                if isinstance(body.get("syncPrefs"), dict):
                    DB["syncPrefs"] = backup_engine.normalize_sync_prefs(body["syncPrefs"])
                if isinstance(body.get("backupPrefs"), dict):
                    prev_bp = backup_engine.normalize_backup_prefs(DB.get("backupPrefs"))
                    nxt_bp = backup_engine.normalize_backup_prefs({**prev_bp, **body["backupPrefs"]})
                    DB["backupPrefs"] = nxt_bp
                for k, v in body.items():
                    if k in allowed:
                        if k == "driveShareMode":
                            DB["settings"][k] = "private" if str(v or "") == "private" else "anyone_with_link"
                            continue
                        if k in ("geminiApiKey", "telegramBotToken") and not str(v or "").strip():
                            # Write-only secret fields: empty input preserves stored secret unless explicitly cleared
                            continue
                        if k in ("onboardingCompleted", "autoDownloadPdfs", "geminiAutoReview"):
                            DB["settings"][k] = bool(v)
                        elif k == "pdfLibraryDir":
                            raw_pd = str(v or "").strip()
                            if not raw_pd:
                                DB["settings"][k] = ""
                            else:
                                resolved_pd = pdf_library.resolve_library_dir(raw_pd, PDFS_DIR)
                                if _is_forbidden_library_dir(resolved_pd):
                                    self._send_json({"error": "لا يمكن اختيار هذا المجلد كمكتبة للـ PDF لأسباب أمنية."}, 400)
                                    return
                                resolved_pd.mkdir(parents=True, exist_ok=True)
                                DB["settings"][k] = str(resolved_pd) if resolved_pd != PDFS_DIR.resolve() else ""
                        elif k == "maxAutoPdfMb":
                            try:
                                DB["settings"][k] = max(1, min(pdf_library.MAX_ALLOWED_PDF_MB, int(v)))
                            except Exception:
                                DB["settings"][k] = pdf_library.DEFAULT_MAX_PDF_MB
                        elif k == "reviewInboxThreshold":
                            DB["settings"][k] = "off" if str(v or "").lower() == "off" else "medium"
                        elif k == "uiPrefs":
                            DB["settings"][k] = normalize_ui_prefs(v)
                        elif k == "focusDuration":
                            DB["settings"][k] = normalize_focus_duration(v)
                        elif k == "autoDeployWeb" and is_friend_distribution():
                            DB["settings"][k] = False
                        elif k == "dailyDigestHour":
                            try:
                                DB["settings"][k] = max(0, min(23, int(8 if v is None or str(v).strip() == "" else v)))
                            except Exception:
                                DB["settings"][k] = 8
                        else:
                            DB["settings"][k] = normalize_reminder_rules(v) if k == "reminderRules" else v
                if body.get("clearGeminiApiKey"):
                    DB["settings"]["geminiApiKey"] = ""
                if body.get("clearTelegramBotToken"):
                    DB["settings"]["telegramBotToken"] = ""
                    DB["settings"]["telegramPairingCode"] = ""
                if str(DB["settings"].get("telegramBotToken") or "").strip() and not str(DB["settings"].get("telegramChatId") or "").strip():
                    if not str(DB["settings"].get("telegramPairingCode") or "").strip():
                        DB["settings"]["telegramPairingCode"] = secrets.token_hex(4).upper()
                DB["settings"]["updatedAt"] = iso_now()
                if rules_changed:
                    # Reset sent keys on unfinished future tasks so new custom cadence takes effect cleanly
                    for t in DB["tasks"]:
                        if t.get("status") != "done" and t.get("dueAt"):
                            t["sentReminderKeys"] = []
                if free_slots_changed:
                    rebuild_semester_schedules(DB, DB["settings"]["activeSemesterId"])
                save_db(DB)
                if wa_changed:
                    ensure_sync_token_and_extension()
                self._send_json({"ok": True, "settings": redact_settings_for_client(DB["settings"]), "tasks": DB["tasks"]})
            return

        # --- Study Mode Autosaved Notes (conflict-safe, atomic persistence) ---
        if p == "/api/study-notes":
            key = str(body.get("key") or "").strip()[:180]
            if not key or key.lower() in ("__proto__", "constructor", "prototype"):
                self._send_json({"error": "Invalid note key"}, 400)
                return
            text = str(body.get("text") if body.get("text") is not None else "")[:20000]
            course_id = str(body.get("courseId") or "").strip()[:80]
            doc_key = str(body.get("docKey") or "").strip()[:120]
            expected_upd = str(body.get("expectedUpdatedAt") or "").strip()
            force = bool(body.get("force", False))
            with DB_LOCK:
                notes_map = DB.setdefault("studyNotes", {})
                existing = notes_map.get(key)
                if (
                    existing
                    and not force
                    and expected_upd
                    and str(existing.get("updatedAt") or "")
                    and str(existing.get("updatedAt") or "") != expected_upd
                    and str(existing.get("text") or "") != text
                ):
                    self._send_json({"error": "تم تحديث الملاحظة من جلسة أخرى", "conflict": True, "note": existing}, 409)
                    return
                note = {
                    "key": key,
                    "text": text,
                    "courseId": course_id,
                    "docKey": doc_key,
                    "updatedAt": iso_now(),
                }
                notes_map[key] = note
                if len(notes_map) > 250:
                    oldest_keys = sorted(
                        notes_map.keys(),
                        key=lambda k: str((notes_map.get(k) or {}).get("updatedAt") or ""),
                    )
                    for old_k in oldest_keys[: len(notes_map) - 250]:
                        notes_map.pop(old_k, None)
                save_db(DB)
            self._send_json({"ok": True, "note": note})
            return

        if p in ("/api/admin/import-general-folder", "/api/local/import-general-folder"):
            is_local_route = (p == "/api/local/import-general-folder")
            if not is_local_route:
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                    return
                client_ip = str(self.client_address[0] if self.client_address else "local")
                with DB_LOCK:
                    db_snap = {"settings": dict(DB.get("settings") or {})}
                adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
                if not adm_ok:
                    self._send_json(adm_err, adm_status)
                    return
            course_key = str(body.get("courseId") or body.get("courseName") or "").strip()
            pub_flag = bool(body.get("published", True))
            raw_scope = str(body.get("scope") or "catalog").strip().lower()
            scope = "personal" if is_local_route else (raw_scope if raw_scope in ("catalog", "personal", "both") else "catalog")
            if not course_key:
                self._send_json({"ok": False, "error": "اختر مادة أو اكتب اسم مادة جديدة."}, 400)
                return
            entries, extra_folders, skipped_oversized, fld_err, fld_status = _extract_general_folder_entries(body)
            if fld_err:
                self._send_json({"ok": False, "error": fld_err}, fld_status)
                return
            with DB_LOCK:
                if scope == "personal":
                    res = catalog_engine.import_general_files_to_personal_workspace(
                        DB, course_key, entries, FILES_DIR, extra_folders=extra_folders
                    )
                else:
                    res = catalog_engine.import_general_files_to_catalog(
                        DB, course_key, entries, FILES_DIR, published=pub_flag, extra_folders=extra_folders
                    )
                    if res.get("ok") and scope != "personal" and res.get("courseId"):
                        if scope == "both" and not pub_flag:
                            catalog_engine.import_general_files_to_personal_workspace(
                                DB, str(res.get("courseName") or course_key), entries, FILES_DIR, extra_folders=extra_folders
                            )
                        elif pub_flag:
                            _merge_enrolled_catalog_if_needed(DB, str(res["courseId"]), force_enroll=(scope == "both"))
                if res.get("ok"):
                    res["scope"] = scope
                    res["skippedOversized"] = int(res.get("skippedOversized") or 0) + skipped_oversized
                    if scope != "personal":
                        admin_studio_engine.ensure_studio_state(DB)
                    SYNC_VERSION += 1
                    save_db(DB)
            if res.get("ok") and scope != "personal":
                _trigger_public_catalog_push_async()
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        # --- Admin-Curated Course Catalog & Offline Delta Sync ---
        if p == "/api/catalog/mirror-drive":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                return
            drive_tok = str(body.get("driveAccessToken") or "").strip()[:4096]
            if not drive_tok:
                bound_port = getattr(self.server, "server_port", PORT) or PORT
                self._send_json({
                    "ok": False,
                    "needsAuth": True,
                    "authUrl": f"http://localhost:{bound_port}/cloud-login?mode=drive",
                    "error": "يلزم تأكيد صلاحية Google Drive (drive.file) لرفع ملفات الكتالوج.",
                }, 401)
                return
            with DB_LOCK:
                work_db = {
                    "settings": {
                        "driveCatalogFolderId": str((DB.get("settings") or {}).get("driveCatalogFolderId") or ""),
                        "driveShareMode": "private" if (DB.get("settings") or {}).get("driveShareMode") == "private" else "anyone_with_link",
                        "driveCatalogFileMap": gdrive_catalog_mirror.sanitize_drive_file_map(
                            (DB.get("settings") or {}).get("driveCatalogFileMap")
                        ),
                        "driveCatalogCourseFolders": dict((DB.get("settings") or {}).get("driveCatalogCourseFolders") or {}),
                    },
                    "filesMeta": dict(DB.get("filesMeta") or {}),
                    "catalog": json.loads(json.dumps(DB.get("catalog") or catalog_engine.default_catalog())),
                }
            res = gdrive_catalog_mirror.mirror_local_catalog_files_to_drive(work_db, drive_tok, FILES_DIR)
            if res.get("uploaded", 0) > 0 or res.get("reused", 0) > 0 or work_db["settings"].get("driveCatalogFolderId"):
                with DB_LOCK:
                    s_cur = DB.setdefault("settings", {})
                    if work_db["settings"].get("driveCatalogFolderId"):
                        s_cur["driveCatalogFolderId"] = work_db["settings"]["driveCatalogFolderId"]
                    merged_cf = dict(s_cur.get("driveCatalogCourseFolders") or {})
                    merged_cf.update(work_db["settings"].get("driveCatalogCourseFolders") or {})
                    s_cur["driveCatalogCourseFolders"] = merged_cf
                    merged_map = gdrive_catalog_mirror.sanitize_drive_file_map(s_cur.get("driveCatalogFileMap"))
                    merged_map.update(gdrive_catalog_mirror.sanitize_drive_file_map(work_db["settings"].get("driveCatalogFileMap")))
                    s_cur["driveCatalogFileMap"] = merged_map
                    if res.get("uploaded", 0) > 0 or res.get("reused", 0) > 0:
                        cat_cur = DB.setdefault("catalog", catalog_engine.default_catalog())
                        changed_any = False
                        for c_cur in (cat_cur.get("courses") or []):
                            if not isinstance(c_cur, dict) or not c_cur.get("published", True):
                                continue
                            c_changed = False
                            for l_cur in (c_cur.get("lectures") or []):
                                if not isinstance(l_cur, dict) or l_cur.get("published") is False:
                                    continue
                                for f_cur in (l_cur.get("files") or []):
                                    if not isinstance(f_cur, dict):
                                        continue
                                    m_loc = gdrive_catalog_mirror.LOCAL_FILE_URL_RE.match(str(f_cur.get("url") or "").strip())
                                    raw_lfid = str(f_cur.get("localFileId") or "").strip()
                                    lfid = m_loc.group(1) if m_loc else (raw_lfid if gdrive_catalog_mirror.LOCAL_FILE_ID_RE.match(raw_lfid) else "")
                                    if lfid and lfid in merged_map:
                                        drive_url = merged_map[lfid]
                                        f_cur["url"] = drive_url
                                        f_cur["localFileId"] = lfid
                                        did = gdrive_catalog_mirror.extract_drive_file_id(drive_url)
                                        if did:
                                            f_cur["driveFileId"] = did
                                        f_cur.pop("pendingDriveUpload", None)
                                        c_changed = True
                                        changed_any = True
                            if c_changed:
                                c_cur["version"] = int(c_cur.get("version") or 1) + 1
                                c_cur["updatedAt"] = iso_now()
                        if changed_any:
                            cat_cur["version"] = int(cat_cur.get("version") or 1) + 1
                            cat_cur["updatedAt"] = iso_now()
                            admin_studio_engine.sync_catalog_urls_into_studio(DB)
                            SYNC_VERSION += 1
                    save_db(DB)
                if res.get("uploaded", 0) > 0 or res.get("reused", 0) > 0:
                    _trigger_public_catalog_push_async()
            status_code = 200 if (res.get("ok") or res.get("uploaded", 0) > 0 or res.get("reused", 0) > 0) else (401 if res.get("needsAuth") else (403 if res.get("driveApiDisabled") else 502))
            self._send_json(res, status_code)
            return

        if p == "/api/catalog/sync-public":
            include_grades = bool(body.get("includeGrades", False))
            push_local = bool(body.get("pushLocal", False))
            if push_local or include_grades:
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                    return
                client_ip = str(self.client_address[0] if self.client_address else "local")
                with DB_LOCK:
                    db_snap = {"settings": dict(DB.get("settings") or {})}
                adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
                if not adm_ok:
                    self._send_json(adm_err, adm_status)
                    return
            with DB_LOCK:
                s = DB.get("settings") or {}
                use_sb = cloud_backend.is_supabase_active(DB)
                cfg = dict(s.get("firebaseConfig") or {})
                api_key = str(cfg.get("apiKey") or "").strip()
                project_id = str(cfg.get("projectId") or "").strip()
                uid = str(s.get("supabaseUid") if use_sb else s.get("firebaseUid") or "").strip()
                refresh_token = str(s.get("supabaseRefreshToken") if use_sb else s.get("firebaseRefreshToken") or "").strip()
                db_copy = json.loads(json.dumps(DB)) if (use_sb or push_local or include_grades) else None
            if use_sb:
                if not (uid and refresh_token):
                    self._send_json({"ok": False, "skipped": True, "error": "سجّل الدخول بحساب Supabase أولاً لمزامنة الكتالوج المشترك."}, 200)
                    return
                if push_local:
                    cat_push_res = supabase_sync.push_public_catalog(db_copy)
                    grades_res = supabase_sync.push_student_grades_to_cloud(db_copy, include_leaderboard=True) if include_grades else None
                    if grades_res and int(grades_res.get("pushedCount") or 0) > 0:
                        with DB_LOCK:
                            DB.setdefault("settings", {})["lastGradesPushAt"] = supabase_sync.utc_now_iso()
                            DB["settings"]["lastGradesPushCount"] = int(grades_res["pushedCount"])
                            save_db(DB)
                    ok_all = bool(cat_push_res.get("ok")) and (grades_res is None or bool(grades_res.get("ok") or grades_res.get("skipped")))
                    self._send_json({
                        "ok": ok_all,
                        "pushed": True,
                        "version": cat_push_res.get("version", 0),
                        "courseCount": cat_push_res.get("courseCount", 0),
                        "gradesResult": grades_res,
                        "error": cat_push_res.get("error") or ((grades_res or {}).get("error") if grades_res and not grades_res.get("ok") else ""),
                    }, 200 if ok_all else 502)
                    return
                try:
                    sb_url, sb_key = supabase_sync._supabase_creds(db_copy)
                    sb_tok = supabase_sync.exchange_refresh_token(sb_url, sb_key, refresh_token)
                    pub_cat, _owner = supabase_sync.pull_public_catalog(sb_url, sb_key, sb_tok)
                except Exception:
                    self._send_json({"ok": False, "error": "تعذر الاتصال بكتالوج Supabase الآن."}, 502)
                    return
                with DB_LOCK:
                    pulled = False
                    if pub_cat and pub_cat.get("courses"):
                        merged_cat, pulled = firebase_sync.merge_public_catalog_into_local(DB.get("catalog"), pub_cat)
                        if pulled:
                            DB["catalog"] = merged_cat
                            SYNC_VERSION += 1
                            save_db(DB)
                    cat_now = DB.get("catalog") or catalog_engine.default_catalog()
                    ver = int(cat_now.get("version") or 1)
                    cnt = len([c for c in (cat_now.get("courses") or []) if isinstance(c, dict) and c.get("published", True)])
                grades_res = supabase_sync.push_student_grades_to_cloud(db_copy, include_leaderboard=True) if include_grades else None
                self._send_json({"ok": True, "pulled": pulled, "version": ver, "courseCount": cnt, "gradesResult": grades_res})
                return
            if not (api_key and project_id and uid and refresh_token):
                self._send_json({"ok": False, "skipped": True, "error": "سجّل الدخول بحساب Google أولاً لمزامنة الكتالوج المشترك."}, 200)
                return
            if push_local:
                cat_push_res = firebase_sync.push_public_catalog(db_copy)
                grades_res = firebase_sync.push_student_grades_to_cloud(db_copy, include_leaderboard=True) if include_grades else None
                if grades_res and int(grades_res.get("pushedCount") or 0) > 0:
                    with DB_LOCK:
                        DB.setdefault("settings", {})["lastGradesPushAt"] = firebase_sync.utc_now_iso()
                        DB["settings"]["lastGradesPushCount"] = int(grades_res["pushedCount"])
                        save_db(DB)
                ok_all = bool(cat_push_res.get("ok")) and (grades_res is None or bool(grades_res.get("ok") or grades_res.get("skipped")))
                self._send_json({
                    "ok": ok_all,
                    "pushed": True,
                    "version": cat_push_res.get("version", 0),
                    "courseCount": cat_push_res.get("courseCount", 0),
                    "gradesResult": grades_res,
                    "error": cat_push_res.get("error") or ((grades_res or {}).get("error") if grades_res and not grades_res.get("ok") else ""),
                }, 200 if ok_all else 502)
                return
            try:
                id_token = firebase_sync.exchange_refresh_token(api_key, refresh_token)
                pub_cat, _owner = firebase_sync.pull_public_catalog(project_id, id_token)
            except Exception:
                self._send_json({"ok": False, "error": "تعذر الاتصال بكتالوج السحابة الآن."}, 502)
                return
            with DB_LOCK:
                pulled = False
                if pub_cat and pub_cat.get("courses"):
                    merged_cat, pulled = firebase_sync.merge_public_catalog_into_local(DB.get("catalog"), pub_cat)
                    if pulled:
                        DB["catalog"] = merged_cat
                        SYNC_VERSION += 1
                        save_db(DB)
                cat_now = DB.get("catalog") or catalog_engine.default_catalog()
                ver = int(cat_now.get("version") or 1)
                cnt = len([c for c in (cat_now.get("courses") or []) if isinstance(c, dict) and c.get("published", True)])
            grades_res = firebase_sync.push_student_grades_to_cloud(db_copy, include_leaderboard=True) if include_grades else None
            self._send_json({"ok": True, "pulled": pulled, "version": ver, "courseCount": cnt, "gradesResult": grades_res})
            return

        if p == "/api/catalog/delta":
            loc_vers = body.get("courseVersions") if isinstance(body.get("courseVersions"), dict) else {}
            with DB_LOCK:
                cat = DB.get("catalog") or catalog_engine.default_catalog()
                enrolled = (
                    catalog_engine.normalize_enrolled_course_ids(body.get("enrolledCourseIds"))
                    if isinstance(body.get("enrolledCourseIds"), list)
                    else list(DB.get("enrolledCourseIds") or [])
                )
                delta = catalog_engine.compute_catalog_delta(loc_vers, cat, enrolled)
                changed_set = set(delta["changedCourseIds"])
                changed_courses = [c for c in (cat.get("courses") or []) if c.get("id") in changed_set]
            self._send_json({"ok": True, **delta, "courses": changed_courses})
            return

        if p == "/api/catalog/enroll":
            raw_ids = body.get("enrolledCourseIds") if isinstance(body.get("enrolledCourseIds"), list) else []
            with DB_LOCK:
                cat = DB.setdefault("catalog", catalog_engine.default_catalog())
                stats = catalog_engine.merge_catalog_into_user_state(
                    DB, cat, raw_ids, generate_blocks_fn=generate_task_study_blocks
                )
                DB["enrolledUpdatedAt"] = iso_now()
                SYNC_VERSION += 1
                save_db(DB)
                self._send_json({
                    "ok": True,
                    "stats": stats,
                    "enrolledCourseIds": list(DB.get("enrolledCourseIds") or []),
                    "enrolledUpdatedAt": DB["enrolledUpdatedAt"],
                    "courses": DB.get("courses") or [],
                    "tasksCount": len(DB.get("tasks") or []),
                })
            return

        if p == "/api/catalog/admin/setup":
            with DB_LOCK:
                if _is_admin_passcode_configured(DB):
                    self._send_json({"error": "تم تعيين كلمة مرور الأدمن مسبقاً — سجّل الدخول بها."}, 409)
                    return
                try:
                    username = _normalize_admin_username(body.get("username") or "")
                except ValueError as ve:
                    self._send_json({"error": str(ve)}, 400)
                    return
                passcode = str(body.get("passcode") or "").strip()
                pw_ok, pw_err = catalog_engine.validate_admin_password(passcode, username)
                if not pw_ok:
                    self._send_json({"error": pw_err}, 400)
                    return
                DB["settings"]["adminPasscodeHash"] = catalog_engine.hash_admin_passcode(passcode)
                DB["settings"]["adminUsername"] = username
                ep = _get_admin_token_epoch(DB)
                DB["settings"]["adminTokenEpoch"] = ep
                DB["settings"]["updatedAt"] = iso_now()
                save_db(DB)
            tok = catalog_engine.sign_admin_token(ADMIN_SIGNING_SECRET, epoch=ep)
            self._send_json(
                {"ok": True, "token": tok, "hasPasscode": True, "hasUsername": bool(username), "adminUsername": username, "unlocked": True},
                cookies=[_build_strict_cookie(ADMIN_COOKIE_NAME, tok, max_age=12 * 3600)],
            )
            return

        if p == "/api/profile/student":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            full_name = grades_engine.sanitize_display_name(body.get("fullName") or "", max_len=80)
            raw_uid = str(body.get("universityId") or "").strip()
            uid = grades_engine.normalize_university_id(raw_uid)
            if not uid:
                self._send_json({"error": "أدخل رقم جامعي صحيح (4 إلى 15 خانة، أرقام أساسية)."}, 400)
                return
            if not full_name:
                # Resolve official roster name automatically from uploaded grade sheets
                with DB_LOCK:
                    best_name = ""
                    for sh in (DB.get("gradeSheets") or []):
                        recs = (sh or {}).get("records") or {}
                        rec = recs.get(uid)
                        if isinstance(rec, dict):
                            cand = grades_engine.sanitize_display_name(rec.get("studentName") or "", max_len=80)
                            if cand and not cand.isdigit() and len(cand) > len(best_name):
                                best_name = cand
                    full_name = best_name or f"طالب #{uid}"
            with DB_LOCK:
                prev_uid = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))["universityId"]
            if is_friend_distribution() and prev_uid and prev_uid != uid:
                self._send_json({
                    "ok": False,
                    "error": "الرقم الجامعي مرتبط بحسابك نهائياً ولا يمكن تغييره — تواصل مع الأدمن لفك الربط.",
                }, 403)
                return
            if prev_uid != uid:
                now_ts = time.time()
                with _PROFILE_RL_LOCK:
                    hits = [ts for ts in _PROFILE_ID_CHANGES.get(client_ip, []) if now_ts - ts < 600]
                    if len(hits) >= 10:
                        self._send_json({"error": "محاولات تغيير الرقم الجامعي كثيرة — حاول بعد دقائق."}, 429)
                        return
                    hits.append(now_ts)
                    _PROFILE_ID_CHANGES[client_ip] = hits
            now = iso_now()
            with DB_LOCK:
                prof = {"fullName": full_name, "universityId": uid, "updatedAt": now}
                DB["settings"]["studentProfile"] = prof
                DB["settings"]["updatedAt"] = now
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                personal = grades_engine.build_student_personal_grades(DB.get("gradeSheets") or [], prof, sem_courses)
                analytics_map, cfg_overrides = _build_personal_course_analytics(DB, uid, sem_courses)
                for card in (personal.get("courses") or []):
                    card["canonicalCourseId"] = grading_leaderboard_engine.resolve_canonical_course_id(
                        card.get("courseName"), card.get("courseCode"), card.get("courseId")
                    )
                personal["courseGradeConfigs"] = cfg_overrides
                personal["assessmentCategories"] = _sanitize_assessment_categories(DB["settings"].get("assessmentCategories"))
                personal["courseAnalytics"] = analytics_map
                DB["myGradesCache"] = personal
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({"ok": True, "profile": prof, "personalGrades": personal})
            return

        if p == "/api/grades/course-config":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "تعديل تقسيمة الدرجات وتصنيف التقييمات متاح للأدمن فقط لتوحيد الحسبة للجميع."}, 403)
                return
            reset_req = bool(body.get("reset"))
            raw_cid = str(body.get("canonicalCourseId") or "").strip()
            clean_cid = re.sub(r"[^a-z0-9_-]+", "-", raw_cid.lower()).strip("-")[:80] if raw_cid else ""
            if reset_req:
                with DB_LOCK:
                    cur = _sanitize_course_grade_configs(DB["settings"].get("courseGradeConfigs"))
                    if clean_cid:
                        cur.pop(clean_cid, None)
                    else:
                        cur = {}
                    DB["settings"]["courseGradeConfigs"] = cur
                    DB["settings"]["updatedAt"] = iso_now()
                    sem_id = DB["settings"].get("activeSemesterId")
                    sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                    prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                    analytics_map, cfg_overrides = _build_personal_course_analytics(DB, prof.get("universityId") or "", sem_courses)
                    if isinstance(DB.get("myGradesCache"), dict):
                        DB["myGradesCache"]["courseGradeConfigs"] = cfg_overrides
                        DB["myGradesCache"]["courseAnalytics"] = analytics_map
                    SYNC_VERSION += 1
                    save_db(DB)
                self._send_json({
                    "ok": True,
                    "reset": True,
                    "courseGradeConfigs": cfg_overrides,
                    "courseAnalytics": analytics_map,
                })
                return

            if not clean_cid:
                self._send_json({"ok": False, "error": "معرّف المادة غير صالح."}, 400)
                return
            try:
                cw_val = float(body.get("officialCourseworkMax"))
                fn_val = float(body.get("officialFinalMax"))
            except (TypeError, ValueError):
                self._send_json({"ok": False, "error": "قيم التقسيمة يجب أن تكون أرقاماً صالحة."}, 400)
                return
            if not (math.isfinite(cw_val) and 0 < cw_val <= 1000):
                self._send_json({"ok": False, "error": "أعمال السنة يجب أن تكون أكبر من 0 وحتى 1000."}, 400)
                return
            if not (math.isfinite(fn_val) and 0 <= fn_val <= 1000):
                self._send_json({"ok": False, "error": "درجة الفاينال يجب أن تكون 0 أو أكثر وحتى 1000."}, 400)
                return
            cw_r = grading_leaderboard_engine.round2(cw_val)
            fn_r = grading_leaderboard_engine.round2(fn_val)
            custom_total = grading_leaderboard_engine.round2(cw_r + fn_r)
            custom_note = f"مجموع مخصّص: {grading_leaderboard_engine.format_score(custom_total)}" if custom_total != 100 else None
            with DB_LOCK:
                cur = _sanitize_course_grade_configs(DB["settings"].get("courseGradeConfigs"))
                cur[clean_cid] = {
                    "officialCourseworkMax": cw_r,
                    "officialFinalMax": fn_r,
                }
                DB["settings"]["courseGradeConfigs"] = _sanitize_course_grade_configs(cur)
                DB["settings"]["updatedAt"] = iso_now()
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                analytics_map, cfg_overrides = _build_personal_course_analytics(DB, prof.get("universityId") or "", sem_courses)
                if isinstance(DB.get("myGradesCache"), dict):
                    DB["myGradesCache"]["courseGradeConfigs"] = cfg_overrides
                    DB["myGradesCache"]["courseAnalytics"] = analytics_map
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({
                "ok": True,
                "canonicalCourseId": clean_cid,
                "customTotal": custom_total,
                "customTotalNote": custom_note,
                "courseGradeConfigs": cfg_overrides,
                "courseAnalytics": analytics_map,
            })
            return

        if p == "/api/grades/assessment-category":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "تعديل تقسيمة الدرجات وتصنيف التقييمات متاح للأدمن فقط لتوحيد الحسبة للجميع."}, 403)
                return
            raw_cid = str(body.get("canonicalCourseId") or "").strip()
            clean_cid = re.sub(r"[^a-z0-9_-]+", "-", raw_cid.lower()).strip("-")[:80] if raw_cid else ""
            auto_split = bool(body.get("autoUpdateSplit"))
            with DB_LOCK:
                cats = _sanitize_assessment_categories(DB["settings"].get("assessmentCategories"))
                if isinstance(body.get("categories"), dict):
                    for k, v in list(body["categories"].items())[:200]:
                        sid = str(k or "").strip()[:80]
                        cv = str(v or "").strip().lower()
                        if sid and cv in ("coursework", "final"):
                            cats[sid] = cv
                elif body.get("sheetId"):
                    sid = str(body.get("sheetId") or "").strip()[:80]
                    cv = str(body.get("category") or "").strip().lower()
                    if not sid or cv not in ("coursework", "final"):
                        self._send_json({"ok": False, "error": "بيانات التصنيف غير صالحة."}, 400)
                        return
                    cats[sid] = cv
                DB["settings"]["assessmentCategories"] = cats
                cur_cfgs = _sanitize_course_grade_configs(DB["settings"].get("courseGradeConfigs"))
                if auto_split and clean_cid:
                    cw_sum = 0.0
                    fn_sum = 0.0
                    found_any = False
                    for sh in (DB.get("gradeSheets") or []):
                        if not isinstance(sh, dict):
                            continue
                        scid = grading_leaderboard_engine.resolve_canonical_course_id(
                            sh.get("courseName"), sh.get("courseCode"), sh.get("courseId")
                        )
                        if scid != clean_cid:
                            continue
                        found_any = True
                        ms = float(grading_leaderboard_engine.parse_locale_number(sh.get("maxScore")) or 0.0)
                        if cats.get(str(sh.get("id") or "").strip(), "coursework") == "final":
                            fn_sum += max(0.0, ms)
                        else:
                            cw_sum += max(0.0, ms)
                    if found_any:
                        cur_cfgs[clean_cid] = {
                            "officialCourseworkMax": grading_leaderboard_engine.round2(cw_sum if cw_sum > 0 else 1.0),
                            "officialFinalMax": grading_leaderboard_engine.round2(fn_sum),
                        }
                        DB["settings"]["courseGradeConfigs"] = _sanitize_course_grade_configs(cur_cfgs)
                DB["settings"]["updatedAt"] = iso_now()
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                analytics_map, cfg_overrides = _build_personal_course_analytics(DB, prof.get("universityId") or "", sem_courses)
                if isinstance(DB.get("myGradesCache"), dict):
                    DB["myGradesCache"]["assessmentCategories"] = cats
                    DB["myGradesCache"]["courseGradeConfigs"] = cfg_overrides
                    DB["myGradesCache"]["courseAnalytics"] = analytics_map
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({
                "ok": True,
                "assessmentCategories": cats,
                "courseGradeConfigs": cfg_overrides,
                "courseAnalytics": analytics_map,
            })
            return

        if p == "/api/grades/anonymity":
            is_anon_req = bool(body.get("isAnonymous"))
            with DB_LOCK:
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                viewer_id = grading_leaderboard_engine.normalize_student_id(prof.get("universityId") or "")
                if not viewer_id:
                    self._send_json({"ok": False, "error": "اربط رقمك الجامعي أولاً لتفعيل الوضع المجهول."}, 400)
                    return
                anon_set = set(_sanitize_anonymous_student_ids(DB["settings"].get("anonymousStudentIds")))
                if is_anon_req:
                    anon_set.add(viewer_id)
                else:
                    anon_set.discard(viewer_id)
                anon_ids = sorted(anon_set)
                DB["settings"]["anonymousStudentIds"] = anon_ids
                DB["settings"]["updatedAt"] = iso_now()
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                overrides = _sanitize_course_grade_configs(DB["settings"].get("courseGradeConfigs"))
                payload = grading_leaderboard_engine.build_compact_leaderboard_payload(
                    DB.get("gradeSheets") or [],
                    courses=sem_courses,
                    user_overrides=overrides,
                    anonymous_ids=anon_ids,
                )
                payload["generatedAt"] = iso_now()
                viewer_tok_map = _build_viewer_token_map(viewer_id, payload, anon_ids)
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({
                "ok": True,
                "isAnonymous": is_anon_req,
                "viewerId": viewer_id,
                "viewerIsAnonymous": is_anon_req,
                "viewerTokenMap": viewer_tok_map,
                "payload": payload,
            })
            return

        if p == "/api/grades/admin/anonymous-ids":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            with DB_LOCK:
                if "anonymousIds" in body and isinstance(body.get("anonymousIds"), list):
                    updated = _sanitize_anonymous_student_ids(body.get("anonymousIds"))
                else:
                    cur = set(_sanitize_anonymous_student_ids(DB["settings"].get("anonymousStudentIds")))
                    if body.get("add"):
                        nid = grading_leaderboard_engine.normalize_student_id(body.get("add"))
                        if not nid:
                            self._send_json({"ok": False, "error": "الرقم الجامعي غير صالح."}, 400)
                            return
                        cur.add(nid)
                    if body.get("remove"):
                        nid = grading_leaderboard_engine.normalize_student_id(body.get("remove"))
                        if nid:
                            cur.discard(nid)
                    updated = sorted(cur)
                DB["settings"]["anonymousStudentIds"] = updated
                DB["settings"]["updatedAt"] = iso_now()
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({"ok": True, "anonymousIds": updated})
            return

        if p == "/api/grades/admin/parse":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            b64_data = str(body.get("base64Data") or "").strip()
            filename = str(body.get("fileName") or "grades.pdf").strip()[:160]
            default_assessment = str(body.get("assessmentName") or "").strip()[:100]
            default_max = body.get("maxScore")
            if not b64_data or len(b64_data) > 21_000_000:
                self._send_json({"error": "ملف الدرجات فارغ أو أكبر من 15 ميجابايت."}, 400)
                return
            if not _GRADE_PARSE_SEM.acquire(blocking=False):
                self._send_json({"error": "جاري تحليل ملفات أخرى حالياً — حاول بعد لحظات."}, 429)
                return
            try:
                try:
                    raw_bytes = base64.b64decode(b64_data, validate=True)
                except Exception:
                    self._send_json({"error": "بيانات الملف غير صالحة (Base64)."}, 400)
                    return
                try:
                    parsed_res = grades_engine.parse_grade_file(raw_bytes, filename, default_assessment, default_max)
                except (ValueError, RuntimeError) as exc:
                    self._send_json({"error": str(exc)}, 400)
                    return
                except Exception as exc:
                    LOGGER.warning("Grade file parse failed: %s", exc)
                    self._send_json({"error": "تعذر قراءة جدول الدرجات من الملف."}, 400)
                    return
            finally:
                _GRADE_PARSE_SEM.release()
            # Raw bytes stay strictly in RAM and are NEVER written to disk!
            self._send_json(parsed_res, 200 if parsed_res.get("ok") else 400)
            return

        if p == "/api/grades/admin/publish":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            replace_all = bool(body.get("replaceAll"))
            with DB_LOCK:
                course_id = str(body.get("courseId") or "").strip()[:80]
                course_name = str(body.get("courseName") or "").strip()[:160]
                course_code = str(body.get("courseCode") or "").strip()[:32]
                if course_id and not course_name:
                    cobj = next((c for c in (DB.get("courses") or []) if c.get("id") == course_id), None)
                    if not cobj:
                        cobj = next((c for c in ((DB.get("catalog") or {}).get("courses") or []) if c.get("id") == course_id), None)
                    if cobj:
                        course_name = str(cobj.get("name") or "")
                        course_code = course_code or str(cobj.get("code") or "")
                if not course_name:
                    self._send_json({"error": "اختر المادة أولاً."}, 400)
                    return
                incoming_sheets = body.get("sheets")
                if not isinstance(incoming_sheets, list) or not incoming_sheets:
                    self._send_json({"error": "لا توجد تقييمات للنشر."}, 400)
                    return
                now = iso_now()
                db_sheets = DB.setdefault("gradeSheets", [])
                published_meta = []
                for raw_sh in incoming_sheets[:20]:
                    if not isinstance(raw_sh, dict):
                        continue
                    try:
                        norm_sh = grades_engine.normalize_grade_sheet({
                            "courseId": course_id,
                            "courseName": course_name,
                            "courseCode": course_code,
                            "assessmentName": raw_sh.get("assessmentName") or "",
                            "maxScore": raw_sh.get("maxScore") or 10,
                            "records": raw_sh.get("rows") or raw_sh.get("records") or [],
                            "rejectDuplicates": not bool(body.get("ignoreIssues")),
                        "allowOverMax": bool(body.get("allowOverMax") or body.get("ignoreIssues")),
                            "updatedAt": now,
                        }, now)
                    except ValueError as ve:
                        self._send_json({"error": str(ve)}, 400)
                        return
                    if not norm_sh or not norm_sh["records"]:
                        continue
                    existing = next(
                        (
                            s for s in db_sheets
                            if (
                                (course_id and s.get("courseId") == course_id)
                                or str(s.get("courseName") or "").strip().lower() == course_name.strip().lower()
                            )
                            and str(s.get("assessmentName") or "").strip().lower() == norm_sh["assessmentName"].lower()
                        ),
                        None,
                    )
                    if existing is not None:
                        if replace_all:
                            existing["records"] = norm_sh["records"]
                        else:
                            merged_recs = dict(existing.get("records") or {})
                            merged_recs.update(norm_sh["records"])
                            existing["records"] = merged_recs
                        existing["maxScore"] = norm_sh["maxScore"]
                        existing["courseName"] = course_name
                        if course_code:
                            existing["courseCode"] = course_code
                        existing["updatedAt"] = now
                        published_meta.append(grades_engine.summarize_grade_sheet_meta(existing))
                    else:
                        if len(db_sheets) >= MAX_STORED_GRADE_SHEETS:
                            self._send_json({"error": f"تم بلوغ الحد الأقصى لعدد شيتات الدرجات ({MAX_STORED_GRADE_SHEETS})."}, 400)
                            return
                        db_sheets.append(norm_sh)
                        published_meta.append(grades_engine.summarize_grade_sheet_meta(norm_sh))
                if not published_meta:
                    self._send_json({"error": "لا توجد صفوف درجات صالحة للنشر."}, 400)
                    return
                # Refresh local user's personal grades cache if they already saved their University ID
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                if prof["universityId"]:
                    sem_id = DB["settings"].get("activeSemesterId")
                    sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                    DB["myGradesCache"] = grades_engine.build_student_personal_grades(db_sheets, prof, sem_courses)
                SYNC_VERSION += 1
                save_db(DB)
                affected_pub_sids = set()
                for _sh in db_sheets:
                    if isinstance(_sh, dict) and any(pm.get("id") == _sh.get("id") for pm in published_meta):
                        affected_pub_sids.update((_sh.get("records") or {}).keys())
            _trigger_student_grades_push_async(affected_pub_sids)
            self._send_json({"ok": True, "publishedCount": len(published_meta), "sheets": published_meta})
            return

        if p.startswith("/api/grades/admin/sheets/") and p.endswith("/update"):
            client_ip = str(self.client_address[0] if self.client_address else "local")
            sid = p[len("/api/grades/admin/sheets/"):-len("/update")].strip("/")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", sid):
                self._send_json({"error": "معرف الشيت غير صالح"}, 400)
                return
            if not isinstance(body, dict):
                self._send_json({"error": "صيغة الطلب غير صالحة"}, 400)
                return
            for meta_key in ("courseId", "courseName", "courseCode", "assessmentName"):
                if meta_key in body and body[meta_key] is not None and not isinstance(body[meta_key], str):
                    self._send_json({"error": f"الحقل {meta_key} يجب أن يكون نصاً"}, 400)
                    return
            with DB_LOCK:
                sheets = DB.get("gradeSheets") or []
                target = next((s for s in sheets if s.get("id") == sid), None)
                if target is None:
                    self._send_json({"error": "الشيت غير موجود"}, 404)
                    return
                course_id = str((body["courseId"] if body.get("courseId") is not None else "") if "courseId" in body else (target.get("courseId") or "")).strip()[:80]
                course_name = str((body["courseName"] if body.get("courseName") is not None else "") if "courseName" in body else (target.get("courseName") or "")).strip()[:160]
                course_code = str((body["courseCode"] if body.get("courseCode") is not None else "") if "courseCode" in body else (target.get("courseCode") or "")).strip()[:32]
                assessment_name = str((body["assessmentName"] if body.get("assessmentName") is not None else "") if "assessmentName" in body else (target.get("assessmentName") or "")).strip()[:100]
                max_score_raw = body["maxScore"] if "maxScore" in body else target.get("maxScore")
                if isinstance(max_score_raw, bool) or max_score_raw is None:
                    self._send_json({"error": "الدرجة العظمى غير صالحة (يجب أن تكون رقماً أكبر من 0 وحتى 1000)."}, 400)
                    return
                try:
                    max_score_val = float(str(max_score_raw).strip())
                except (ValueError, TypeError):
                    self._send_json({"error": "الدرجة العظمى غير صالحة (يجب أن تكون رقماً أكبر من 0 وحتى 1000)."}, 400)
                    return
                if not math.isfinite(max_score_val) or max_score_val <= 0 or max_score_val > 1000:
                    self._send_json({"error": "تأكد من الدرجة العظمى (أكبر من 0 وحتى 1000)."}, 400)
                    return
                if course_id and not course_name:
                    cobj = next((c for c in (DB.get("courses") or []) if c.get("id") == course_id), None)
                    if not cobj:
                        cobj = next((c for c in ((DB.get("catalog") or {}).get("courses") or []) if c.get("id") == course_id), None)
                    if cobj:
                        course_name = str(cobj.get("name") or "")
                        course_code = course_code or str(cobj.get("code") or "")
                has_rows_payload = "rows" in body or "records" in body
                raw_rows = body.get("rows") if "rows" in body else body.get("records")
                if has_rows_payload:
                    if not isinstance(raw_rows, (list, dict)):
                        self._send_json({"error": "صيغة صفوف الدرجات غير صالحة."}, 400)
                        return
                    iter_rows = raw_rows.values() if isinstance(raw_rows, dict) else raw_rows
                    for row in iter_rows:
                        if not isinstance(row, dict):
                            self._send_json({"error": "يوجد صف درجات غير صالح."}, 400)
                            return
                        sc = row.get("score")
                        if isinstance(sc, bool):
                            self._send_json({"error": "درجة الطالب يجب أن تكون رقماً صالحاً أو فارغة."}, 400)
                            return
                        if sc is not None and str(sc).strip() != "":
                            try:
                                sc_val = float(str(sc).strip().replace(",", "."))
                            except (ValueError, TypeError):
                                self._send_json({"error": "درجة الطالب يجب أن تكون رقماً صالحاً أو فارغة."}, 400)
                                return
                            if not math.isfinite(sc_val) or sc_val < 0 or sc_val > 1000:
                                self._send_json({"error": "درجة الطالب خارج النطاق المسموح (0 إلى 1000)."}, 400)
                                return
                else:
                    raw_rows = target.get("records") or {}
                now = iso_now()
                try:
                    norm_sh = grades_engine.normalize_grade_sheet({
                        "id": target["id"],
                        "courseId": course_id,
                        "courseName": course_name,
                        "courseCode": course_code,
                        "assessmentName": assessment_name,
                        "maxScore": max_score_val,
                        "records": raw_rows,
                        "rejectDuplicates": not bool(body.get("ignoreIssues")),
                        "allowOverMax": bool(body.get("allowOverMax") or body.get("ignoreIssues")),
                        "updatedAt": now,
                    }, now)
                except ValueError as ve:
                    self._send_json({"error": str(ve)}, 400)
                    return
                if not norm_sh:
                    self._send_json({"error": "تأكد من اسم المادة والتقييم والدرجة العظمى (أكبر من 0 وحتى 1000)."}, 400)
                    return
                if not norm_sh["records"]:
                    self._send_json({"error": "لا توجد صفوف درجات صالحة للحفظ."}, 400)
                    return
                target["courseId"] = norm_sh["courseId"]
                target["courseName"] = norm_sh["courseName"]
                old_sids = set((target.get("records") or {}).keys())
                target["courseCode"] = norm_sh["courseCode"]
                target["assessmentName"] = norm_sh["assessmentName"]
                target["maxScore"] = norm_sh["maxScore"]
                target["records"] = norm_sh["records"]
                target["updatedAt"] = now
                new_sids = set((norm_sh.get("records") or {}).keys())
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                if prof["universityId"]:
                    sem_id = DB["settings"].get("activeSemesterId")
                    sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                    DB["myGradesCache"] = grades_engine.build_student_personal_grades(sheets, prof, sem_courses)
                SYNC_VERSION += 1
                save_db(DB)
                meta = grades_engine.summarize_grade_sheet_meta(target)
            _trigger_student_grades_push_async(old_sids | new_sids)
            self._send_json({"ok": True, "sheet": meta})
            return

        if p.startswith("/api/admin/studio/") and p not in (
            "/api/admin/studio/admin-uids",
            "/api/admin/studio/migrate-admin-config",
        ):
            if not isinstance(body, dict):
                self._send_json({"error": "JSON object expected"}, 400)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            if p == "/api/admin/studio/users/force-update":
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "Admin only"}, 403)
                    return
                mode_raw = str(body.get("mode") or "outdated").strip()
                fu_mode = mode_raw if mode_raw in ("outdated", "all", "uids") else "outdated"
                raw_uids = body.get("targetUids") if isinstance(body.get("targetUids"), list) else []
                fu_uids = [str(u or "").strip()[:128] for u in raw_uids if str(u or "").strip()][:200]
                latest_b = str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("build") or "").strip()
                target_b = str(body.get("targetBuild") or latest_b or "").strip()[:40]
                now_fu = iso_now()
                fu_policy = {
                    "targetBuild": target_b,
                    "token": f"fu_{int(time.time() * 1000)}",
                    "mode": fu_mode,
                    "targetUids": fu_uids,
                    "issuedAt": now_fu,
                    "reason": str(body.get("reason") or "").strip()[:160],
                }
                with DB_LOCK:
                    DB.setdefault("settings", {})["forceUpdate"] = fu_policy
                    DB["settings"]["updatedAt"] = now_fu
                    cat_obj = DB.setdefault("catalog", catalog_engine.default_catalog())
                    cat_obj["updatedAt"] = now_fu
                    db_push_snap = {
                        "settings": dict(DB.get("settings") or {}),
                        "catalog": dict(cat_obj),
                    }
                    save_db(DB, trigger_cloud=False)
                push_res = cloud_backend.get_cloud_backend(db_push_snap).push_public_catalog(db_push_snap)
                if not push_res.get("ok"):
                    self._send_json({"ok": False, "error": push_res.get("error") or "Failed to push force update to cloud"}, 502)
                    return
                web_deploy_triggered = False
                needs_web_deploy = False
                try:
                    chk_web = refresh_web_version_check()
                    if chk_web.get("status") == "outdated":
                        cached_ht = get_cached_hosting_token() if "get_cached_hosting_token" in globals() else ""
                        if cached_ht:
                            threading.Thread(target=lambda: run_web_deploy(cached_ht, auto=True), daemon=True).start()
                            web_deploy_triggered = True
                        else:
                            needs_web_deploy = True
                except Exception:
                    pass
                self._send_json({
                    "ok": True,
                    "forceUpdate": fu_policy,
                    "pushedToCloud": True,
                    "webDeployTriggered": web_deploy_triggered,
                    "needsWebDeploy": needs_web_deploy,
                    "catalogVersion": int(push_res.get("version") or 1),
                })
                return

            if p == "/api/admin/studio/grade-claim/reset":
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                    return
                student_id = str(body.get("studentId") or "").strip()
                with DB_LOCK:
                    db_copy = {"settings": dict(DB.get("settings") or {})}
                if cloud_backend.is_supabase_active(db_copy):
                    res = supabase_sync.admin_unlink_student_grade_claim(db_copy, student_id)
                else:
                    res = firebase_sync.reset_student_grade_claim(db_copy, student_id)
                if res.get("ok"):
                    with DB_LOCK:
                        activity_engine.record_event(
                            DB,
                            "admin",
                            "firebase",
                            "grade_claim_reset",
                            f"تم فك ربط الرقم الجامعي {res['studentId']} من الحساب السابق ✓",
                            severity="info",
                            actor="admin",
                        )
                        save_db(DB, trigger_cloud=False)
                self._send_json(res, 200 if res.get("ok") else (404 if res.get("notFound") else 400))
                return
            with DB_LOCK:
                if p == "/api/admin/studio/items":
                    res = admin_studio_engine.upsert_studio_item(DB, body, actor="admin")
                elif p.startswith("/api/admin/studio/items/"):
                    iid = p[len("/api/admin/studio/items/"):].strip("/")
                    res = admin_studio_engine.upsert_studio_item(DB, body, item_id=iid, actor="admin")
                elif p == "/api/admin/studio/bulk":
                    res = admin_studio_engine.bulk_edit_studio_items(DB, body.get("ids") or [], body.get("patch") or {}, actor="admin")
                elif p == "/api/admin/studio/paste":
                    res = admin_studio_engine.parse_studio_paste(body.get("kind") or "", body.get("text") or "")
                elif p == "/api/admin/studio/publish":
                    res = admin_studio_engine.publish_studio_items(DB, body.get("ids") or [], actor="admin", schedule_at_iso=str(body.get("scheduledAt") or ""))
                elif p == "/api/admin/studio/rollback":
                    res = admin_studio_engine.rollback_studio_version(DB, str(body.get("versionId") or ""), actor="admin")
                elif p == "/api/admin/studio/trash":
                    res = admin_studio_engine.soft_delete_studio_items(DB, body.get("ids") or [], actor="admin")
                elif p == "/api/admin/studio/restore":
                    res = admin_studio_engine.restore_studio_items(DB, body.get("ids") or [], actor="admin")
                elif p == "/api/admin/studio/autosave":
                    res = admin_studio_engine.save_autosave_buffer(DB, body.get("scope", "default"), body.get("data"))
                elif p == "/api/admin/studio/preview-student":
                    res = admin_studio_engine.build_student_safe_preview(DB, body.get("ids"))
                elif p.startswith("/api/admin/studio/schedules/"):
                    sid = p[len("/api/admin/studio/schedules/"):].strip("/")
                    res = admin_studio_engine.manage_schedule(DB, sid, str(body.get("action") or "cancel"), str(body.get("scheduledAt") or ""), actor="admin")
                else:
                    self._send_json({"error": "Not found"}, 404)
                    return
                if res.get("ok") and p == "/api/admin/studio/publish" and not str(body.get("scheduledAt") or "").strip():
                    _merge_enrolled_catalog_if_needed(DB)
                if res.get("ok") and p not in ("/api/admin/studio/paste", "/api/admin/studio/preview-student"):
                    SYNC_VERSION += 1
                    save_db(DB)
            if res.get("ok") and p in (
                "/api/admin/studio/publish",
                "/api/admin/studio/rollback",
                "/api/admin/studio/trash",
                "/api/admin/studio/restore",
            ):
                _trigger_public_catalog_push_async()
            self._send_json(res, int(res.get("status", 200 if res.get("ok") else 400)))
            return

        if p.startswith("/api/grades/admin/sheets/") and p.endswith("/delete"):
            client_ip = str(self.client_address[0] if self.client_address else "local")
            sid = p[len("/api/grades/admin/sheets/"):-len("/delete")].strip("/")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return
            with DB_LOCK:
                sheets = DB.get("gradeSheets") or []
                deleted_sids = set()
                new_sheets = []
                for s in sheets:
                    if s.get("id") == sid:
                        deleted_sids.update((s.get("records") or {}).keys())
                    else:
                        new_sheets.append(s)
                if len(new_sheets) == len(sheets):
                    self._send_json({"error": "الشيت غير موجود"}, 404)
                    return
                DB["gradeSheets"] = new_sheets
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                if prof["universityId"]:
                    sem_id = DB["settings"].get("activeSemesterId")
                    sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                    DB["myGradesCache"] = grades_engine.build_student_personal_grades(new_sheets, prof, sem_courses)
                SYNC_VERSION += 1
                save_db(DB)
            _trigger_student_grades_push_async(deleted_sids)
            self._send_json({"ok": True})
            return

        if p == "/api/catalog/admin/login":
            with DB_LOCK:
                configured = _is_admin_passcode_configured(DB)
                if not configured:
                    self._send_json({"error": "لم يتم إعداد كلمة مرور الأدمن بعد", "needsAdminSetup": True}, 400)
                    return
                db_snap = dict(DB)
                stored_user = str((DB.get("settings") or {}).get("adminUsername") or "").strip()
                ep = _get_admin_token_epoch(DB)
            client_ip = str(self.client_address[0] if self.client_address else "local")
            passcode = str(body.get("passcode") or "").strip()
            username = str(body.get("username") or "").strip().lower()
            ok_pass, rate_limited = _verify_admin_passcode_rate_limited(client_ip, db_snap, passcode, username=username)
            if rate_limited:
                self._send_json({"error": "محاولات كثيرة خاطئة — حاول مرة أخرى بعد دقائق."}, 429)
                return
            if not ok_pass:
                self._send_json({"error": "بيانات دخول الأدمن غير صحيحة"}, 401)
                return
            tok = catalog_engine.sign_admin_token(ADMIN_SIGNING_SECRET, epoch=ep)
            self._send_json(
                {"ok": True, "token": tok, "unlocked": True, "adminUsername": stored_user, "hasUsername": bool(stored_user)},
                cookies=[_build_strict_cookie(ADMIN_COOKIE_NAME, tok, max_age=12 * 3600)],
            )
            return

        if p == "/api/catalog/admin/logout":
            self._send_json(
                {"ok": True, "unlocked": False},
                cookies=[_build_strict_cookie(ADMIN_COOKIE_NAME, "", max_age=0)],
            )
            return

        if p == "/api/catalog/admin/credentials":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            if _get_env_admin_passcode():
                self._send_json({"ok": False, "error": "كلمة مرور الأدمن تُدار عبر متغير البيئة MASAR_ADMIN_PASSCODE."}, 400)
                return
            current_pass = str(body.get("currentPasscode") or "").strip()
            new_pass = str(body.get("newPasscode") or "").strip()
            prev_user = str(db_snap["settings"].get("adminUsername") or "").strip().lower()
            prev_cloud_uid = str(db_snap["settings"].get("cloudAdminUid") or "").strip()
            has_new_user_field = "newUsername" in body
            raw_new_user = body.get("newUsername") if has_new_user_field else prev_user
            try:
                new_user = _normalize_admin_username(raw_new_user)
            except ValueError as ve:
                self._send_json({"ok": False, "error": str(ve)}, 400)
                return
            clearing_username = bool(prev_user and has_new_user_field and not new_user)
            if clearing_username and not bool(body.get("confirmClearUsername")):
                self._send_json({
                    "ok": False,
                    "needsConfirmClear": True,
                    "error": "أكد إزالة اسم المستخدم لتعطيل حساب السحابة والعودة للدخول بكلمة المرور فقط.",
                }, 400)
                return
            if not current_pass or not _verify_submitted_admin_passcode(db_snap, current_pass):
                self._send_json({"ok": False, "error": "كلمة المرور الحالية غير صحيحة."}, 401)
                return
            if new_pass:
                pw_ok, pw_err = catalog_engine.validate_admin_password(new_pass, new_user or prev_user)
                if not pw_ok:
                    self._send_json({"ok": False, "error": pw_err}, 400)
                    return
            sync_cloud = bool(body.get("syncCloudAdmin"))
            if not new_pass and new_user == prev_user and not sync_cloud and not clearing_username:
                self._send_json({"ok": False, "error": "اكتب اسم مستخدم جديد أو كلمة مرور جديدة."}, 400)
                return

            cloud_res = None
            cloud_warning = ""
            if not is_friend_distribution():
                if clearing_username and prev_cloud_uid:
                    cloud_res = firebase_sync.sync_cloud_admin_account(
                        db_snap,
                        "",
                        "",
                        current_password=current_pass,
                        previous_username=prev_user,
                        previous_cloud_uid=prev_cloud_uid,
                        clear_username=True,
                    )
                elif sync_cloud and new_user:
                    cloud_res = firebase_sync.sync_cloud_admin_account(
                        db_snap,
                        new_user,
                        new_pass or current_pass,
                        current_password=current_pass,
                        previous_username=prev_user,
                        previous_cloud_uid=prev_cloud_uid,
                    )
                elif new_pass and not sync_cloud and (prev_cloud_uid or db_snap["settings"].get("cloudAdminEmail")):
                    cloud_warning = "تم تغيير كلمة المرور محلياً فقط — كلمة مرور الأدمن القديمة على السحابة ما زالت فعالة حتى تفعّل «مزامنة الحساب على السحابة»."

            with DB_LOCK:
                s_adm = DB.setdefault("settings", {})
                owner_uid = str(s_adm.get("firebaseUid") or "").strip()
                s_adm["adminUsername"] = new_user
                if new_pass:
                    s_adm["adminPasscodeHash"] = catalog_engine.hash_admin_passcode(new_pass)
                if isinstance(cloud_res, dict) and cloud_res.get("ok"):
                    removed_uid = str(cloud_res.get("removedUid") or "").strip()
                    cur_uids = [u for u in (s_adm.get("adminUids") or []) if u and u != removed_uid]
                    if clearing_username:
                        s_adm["cloudAdminUid"] = ""
                        s_adm["cloudAdminEmail"] = ""
                        s_adm["adminUids"] = firebase_sync._normalize_admin_uids(cur_uids, owner_uid)
                    else:
                        c_uid = str(cloud_res.get("cloudAdminUid") or "").strip()
                        c_email = str(cloud_res.get("cloudAdminEmail") or "").strip()
                        s_adm["cloudAdminUid"] = c_uid
                        s_adm["cloudAdminEmail"] = c_email
                        if c_uid:
                            s_adm["adminUids"] = firebase_sync._normalize_admin_uids(cur_uids + [c_uid], owner_uid)
                new_epoch = _rotate_admin_sessions(DB)
                s_adm["updatedAt"] = iso_now()
                db_push_snap = {"settings": dict(s_adm), "catalog": dict(DB.get("catalog") or {})}
                save_db(DB, trigger_cloud=False)

            if isinstance(cloud_res, dict) and cloud_res.get("ok") and (cloud_res.get("cloudAdminUid") or cloud_res.get("removedUid")):
                cfg_res = firebase_sync.sync_admin_config_doc(db_push_snap)
                cloud_res["adminConfigSynced"] = bool(cfg_res.get("ok"))

            tok = catalog_engine.sign_admin_token(ADMIN_SIGNING_SECRET, epoch=new_epoch)
            self._send_json(
                {
                    "ok": True,
                    "token": tok,
                    "adminUsername": new_user,
                    "hasUsername": bool(new_user),
                    "cloudSync": cloud_res,
                    "cloudWarning": cloud_warning,
                    "sessionsRotated": True,
                },
                cookies=[_build_strict_cookie(ADMIN_COOKIE_NAME, tok, max_age=12 * 3600)],
            )
            return

        if p == "/api/admin/studio/admin-uids":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة (الأدمن) فقط."}, 403)
                return
            if not _get_env_admin_passcode():
                confirm_pass = str(body.get("currentPasscode") or "").strip()
                ok_pw, rl_pw = _verify_admin_passcode_rate_limited(
                    client_ip,
                    db_snap,
                    confirm_pass,
                    username=str(db_snap["settings"].get("adminUsername") or ""),
                )
                if rl_pw:
                    self._send_json({"ok": False, "error": "محاولات كثيرة خاطئة — حاول مرة أخرى بعد دقائق."}, 429)
                    return
                if not ok_pw:
                    self._send_json({"ok": False, "error": "تأكيد كلمة مرور الأدمن الحالية مطلوب لتعديل حسابات الأدمن."}, 401)
                    return
            act_u = str(body.get("action") or "add").strip().lower()
            target_uid = str(body.get("uid") or "").strip()
            if not target_uid or len(target_uid) > 128 or not re.match(r"^[A-Za-z0-9_\-]{6,128}$", target_uid):
                self._send_json({"ok": False, "error": "معرّف UID غير صالح."}, 400)
                return
            owner_uid = str(db_snap["settings"].get("firebaseUid") or "").strip()
            if act_u == "remove" and owner_uid and target_uid == owner_uid:
                self._send_json({"ok": False, "error": "لا يمكن إزالة حساب المالك الأساسي (ownerUid)."}, 400)
                return
            revoke_res = None
            with DB_LOCK:
                s_adm = DB.setdefault("settings", {})
                owner_uid = str(s_adm.get("firebaseUid") or "").strip()
                cur_uids = list(s_adm.get("adminUids") or [])
                if act_u == "remove":
                    next_uids = [u for u in cur_uids if u != target_uid]
                else:
                    if len(firebase_sync._normalize_admin_uids(cur_uids + [target_uid], owner_uid)) > 5:
                        self._send_json({"ok": False, "error": "الحد الأقصى 5 حسابات أدمن إضافية."}, 400)
                        return
                    next_uids = firebase_sync._normalize_admin_uids(cur_uids + [target_uid], owner_uid)
                s_adm["adminUids"] = next_uids
                s_adm["updatedAt"] = iso_now()
                db_push_snap = {"settings": dict(s_adm), "catalog": dict(DB.get("catalog") or {})}
                save_db(DB, trigger_cloud=False)
            if act_u == "remove":
                revoke_res = firebase_sync.revoke_refresh_tokens(db_push_snap, target_uid)
            cfg_res = firebase_sync.sync_admin_config_doc(db_push_snap)
            self._send_json({
                "ok": True,
                "adminUids": next_uids,
                "pushedToCloud": bool(cfg_res.get("ok")),
                "pushError": "" if cfg_res.get("ok") else str(cfg_res.get("error") or ""),
                "tokensRevocation": revoke_res,
            })
            return

        if p == "/api/admin/studio/migrate-admin-config":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط."}, 403)
                return
            mig = firebase_sync.migrate_admin_config_doc(db_snap)
            if mig.get("ok"):
                with DB_LOCK:
                    DB.setdefault("settings", {})["adminUids"] = mig.get("adminUids") or []
                    save_db(DB, trigger_cloud=False)
            self._send_json(mig, 200 if mig.get("ok") else 400)
            return

        if p == "/api/grades/admin/claim-policy":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط."}, 403)
                return
            req_flag = bool(body.get("requireClaimCode"))
            with DB_LOCK:
                DB.setdefault("settings", {})["requireClaimCode"] = req_flag
                DB["settings"]["updatedAt"] = iso_now()
                all_sids = set()
                for sh in (DB.get("gradeSheets") or []):
                    if isinstance(sh, dict) and isinstance(sh.get("records"), dict):
                        all_sids.update(sh["records"].keys())
                if req_flag and all_sids:
                    firebase_sync.ensure_student_claim_codes(DB, sorted(all_sids))
                snap = {
                    "settings": dict(DB["settings"]),
                    "studentClaimCodes": dict(DB.get("studentClaimCodes") or {}),
                }
                save_db(DB, trigger_cloud=False)
            backend = cloud_backend.get_cloud_backend(snap)
            pol_res = backend.push_claim_policy(snap)
            if req_flag and snap["studentClaimCodes"]:
                backend.push_student_claim_secrets(snap, list(snap["studentClaimCodes"].keys()))
            self._send_json({
                "ok": True,
                "requireClaimCode": req_flag,
                "pushedToCloud": bool(pol_res.get("ok")),
                "pushError": "" if pol_res.get("ok") else str(pol_res.get("error") or ""),
            })
            return

        if p == "/api/catalog/import-from-extension":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            auth = str(self.headers.get("Authorization") or "")
            bearer = auth[7:].strip() if auth.startswith("Bearer ") else ""
            sess_tok = str(self.headers.get("X-Masar-Session") or "").strip()
            with DB_LOCK:
                expected_sync = str(DB["settings"].get("syncToken") or "")
                sync_ok = bool(expected_sync and bearer and secrets.compare_digest(bearer, expected_sync))
                sess_ok = bool(sess_tok and secrets.compare_digest(sess_tok, SESSION_TOKEN))
                if not (sync_ok or sess_ok):
                    self._send_json({"error": "رمز المزامنة أو الجلسة غير صحيح"}, 401)
                    return
                db_snap = dict(DB)
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            raw_courses = body.get("courses") if isinstance(body.get("courses"), list) else []
            if not raw_courses:
                self._send_json({"error": "لا توجد مواد أو محاضرات للاستيراد"}, 400)
                return
            normalized_courses = []
            rejected_uploads = []
            for rc in raw_courses[:40]:
                if not isinstance(rc, dict):
                    continue
                lecs_out = []
                for rl in (rc.get("lectures") if isinstance(rc.get("lectures"), list) else [])[:120]:
                    if not isinstance(rl, dict):
                        continue
                    files_out = []
                    for rf in (rl.get("files") if isinstance(rl.get("files"), list) else [])[:10]:
                        if not isinstance(rf, dict):
                            continue
                        fname = str(rf.get("name") or "").strip()[:160]
                        if not fname:
                            continue
                        if rf.get("base64Data") and isinstance(rf.get("base64Data"), str):
                            ok_up, up_res = _save_uploaded_base64_file(fname, rf["base64Data"], save_now=False)
                            if ok_up:
                                files_out.append({
                                    "name": up_res["originalName"],
                                    "url": f"/api/files/{up_res['id']}",
                                    "sizeBytes": up_res["sizeBytes"],
                                    "mimeType": up_res["mimeType"],
                                })
                            else:
                                rejected_uploads.append({"name": fname, "reason": up_res})
                            continue
                        safe_u = sanitize_url(rf.get("url"))
                        if safe_u:
                            files_out.append({
                                "name": fname,
                                "url": safe_u,
                                "sizeBytes": max(0, int(rf.get("sizeBytes") or 0)) if str(rf.get("sizeBytes") or "").isdigit() else 0,
                                "mimeType": str(rf.get("mimeType") or "application/pdf").strip()[:100],
                            })
                    lecs_out.append({
                        "title": str(rl.get("title") or "").strip()[:200],
                        "folder": str(rl.get("folder") or "").strip()[:120],
                        "notes": str(rl.get("notes") or "").strip()[:1000],
                        "files": files_out,
                    })
                normalized_courses.append({
                    "name": str(rc.get("name") or "").strip()[:120],
                    "code": str(rc.get("code") or "").strip()[:24],
                    "teamsChannel": str(rc.get("teamsChannel") or rc.get("name") or "").strip()[:120],
                    "lectures": lecs_out,
                })
            default_pub = bool(body.get("defaultPublished", True))
            with DB_LOCK:
                cat = DB.setdefault("catalog", catalog_engine.default_catalog())
                stats = catalog_engine.import_extension_courses_to_catalog(
                    cat, normalized_courses, default_published=default_pub
                )
                save_db(DB)
                cat_ver = int(cat.get("version") or 1)
            _trigger_public_catalog_push_async()
            self._send_json({
                "ok": True,
                "stats": stats,
                "rejectedUploads": rejected_uploads,
                "catalogVersion": cat_ver,
            })
            return

        if p == "/api/sync/ai-verify":
            with DB_LOCK:
                s_ai = dict(DB.get("settings") or {})
                courses_snap = list(DB.get("courses") or []) or list((DB.get("catalog") or {}).get("courses") or [])
                enabled_ai = s_ai.get("extensionAiEnabled", True) is not False
                saved_prompt = str(s_ai.get("extensionAiPrompt") or "").strip()
            req_body = dict(body) if isinstance(body, dict) else {}
            if isinstance(req_body.get("payload"), dict) and "items" not in req_body:
                merged_payload = dict(req_body["payload"])
                for k_ov in ("customPrompt", "enabled"):
                    if k_ov in req_body:
                        merged_payload[k_ov] = req_body[k_ov]
                if "source" in req_body and "sourceType" not in merged_payload:
                    merged_payload["sourceType"] = req_body["source"]
                req_body = merged_payload
            if not req_body.get("customPrompt") and saved_prompt:
                req_body["customPrompt"] = saved_prompt
            if not enabled_ai and "enabled" not in req_body and not bool(body.get("forceRun")):
                req_body["enabled"] = False
            if masar_ai_guardian is None:
                raw_items = [x for x in (req_body.get("items") or []) if isinstance(x, dict)]
                raw_files = [x for x in (req_body.get("sharedFiles") or []) if isinstance(x, dict)]
                self._send_json({
                    "ok": True,
                    "aiStatus": "skipped",
                    "skipped": True,
                    "skipReason": "guardian_module_missing",
                    "items": raw_items,
                    "sharedFiles": raw_files,
                    "downloadActions": [],
                    "issues": [],
                    "stats": {
                        "inputItems": len(raw_items),
                        "keptItems": len(raw_items),
                        "removedNoise": 0,
                        "fixedItems": 0,
                        "privacyBypassed": 0,
                        "recommendedDownloads": 0,
                    },
                }, 200)
                return
            res_ai = masar_ai_guardian.verify_scraped_batch(req_body, courses_snap, s_ai)
            self._send_json(res_ai, 200)
            return

        if p == "/api/sync/ai-diagnose-download":
            with DB_LOCK:
                s_ai = dict(DB.get("settings") or {})
            if masar_ai_guardian is None:
                self._send_json({"ok": True, "aiStatus": "skipped", "skipped": True, "skipReason": "guardian_module_missing", "canAutoFix": False, "strategy": "none", "cause": "AI guardian module missing"}, 200)
                return
            res_diag = masar_ai_guardian.diagnose_download_failure(body if isinstance(body, dict) else {}, s_ai)
            self._send_json(res_diag, 200)
            return

        if p == "/api/sync/ai-report":
            with DB_LOCK:
                s_ai = dict(DB.get("settings") or {})
            rep_in = body.get("report") if isinstance(body.get("report"), dict) else (body if isinstance(body, dict) else {})
            if masar_ai_guardian is not None:
                built = masar_ai_guardian.build_final_report(rep_in, s_ai)
                rep_clean = built.get("report") or {}
            else:
                rep_clean = rep_in
                built = {"ok": True, "report": rep_clean}
            with DB_LOCK:
                DB.setdefault("settings", {})["extensionAiLastReport"] = rep_clean
                DB["settings"]["updatedAt"] = iso_now()
                save_db(DB, trigger_cloud=False)
            self._send_json(built, 200)
            return

        if p == "/api/catalog/onedrive/config":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            folder_path = str(body.get("folderPath") or "").strip()[:500]
            enabled = bool(body.get("enabled"))
            res = ONEDRIVE_WATCHER.configure(folder_path, enabled)
            if not res["ok"]:
                self._send_json({"ok": False, "error": res["error"] or "تعذر تفعيل مراقبة المجلد", "status": res["status"]}, 400)
                return
            auto_grades = body.get("autoGrades", True) is not False
            with DB_LOCK:
                DB["settings"]["oneDriveWatchPath"] = folder_path
                DB["settings"]["oneDriveAutoSync"] = enabled
                DB["settings"]["oneDriveAutoGrades"] = auto_grades
                DB["settings"]["updatedAt"] = iso_now()
                cat_ver = int((DB.get("catalog") or {}).get("version") or 1)
                save_db(DB)
            self._send_json({"ok": True, "status": res["status"], "catalogVersion": cat_ver})
            return

        if p == "/api/catalog/onedrive/scan-now":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            req_folder = str(body.get("folderPath") or "").strip()[:500]
            res = ONEDRIVE_WATCHER.scan_now(req_folder) if req_folder else ONEDRIVE_WATCHER.scan_now()
            if not res["ok"]:
                self._send_json({"ok": False, "error": res["error"] or "تعذر فحص مجلد OneDrive", "status": res["status"]}, 400)
                return
            with DB_LOCK:
                cat_ver = int((DB.get("catalog") or {}).get("version") or 1)
            self._send_json({"ok": True, "status": res["status"], "catalogVersion": cat_ver})
            return

        if p == "/api/catalog/publish-from-local":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = dict(DB)
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            raw_ids = body.get("courseIds") if isinstance(body.get("courseIds"), list) else []
            course_ids = [str(x or "").strip() for x in raw_ids if str(x or "").strip()]
            if not course_ids:
                self._send_json({"error": "اختر مادة واحدة على الأقل للنشر."}, 400)
                return
            inc_mat = bool(body.get("includeMaterials", True))
            inc_sched = bool(body.get("includeSchedule", True))
            pub_flag = bool(body.get("published", True))
            task_ids = body.get("taskIds") if isinstance(body.get("taskIds"), list) else None
            with DB_LOCK:
                stats = catalog_engine.publish_local_courses_to_catalog(
                    DB,
                    course_ids,
                    include_materials=inc_mat,
                    include_schedule=inc_sched,
                    published=pub_flag,
                    task_ids=task_ids,
                )
                save_db(DB)
                cat_ver = stats["catalogVersion"]
            _trigger_public_catalog_push_async()
            self._send_json({"ok": True, "stats": stats, "catalogVersion": cat_ver})
            return

        if p.startswith("/api/catalog/courses/") and p.endswith("/visibility"):
            cid = p[len("/api/catalog/courses/"):-len("/visibility")].strip("/")
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = dict(DB)
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            pub_flag = bool(body.get("published", True))
            now = iso_now()
            with DB_LOCK:
                cat = DB.setdefault("catalog", catalog_engine.default_catalog())
                course = next((c for c in (cat.get("courses") or []) if c.get("id") == cid), None)
                if course is None:
                    self._send_json({"error": "المادة غير موجودة في الكتالوج"}, 404)
                    return
                course["published"] = pub_flag
                course["version"] = int(course.get("version") or 1) + 1
                course["updatedAt"] = now
                cat["version"] = int(cat.get("version") or 1) + 1
                cat["updatedAt"] = now
                save_db(DB)
                cat_ver = cat["version"]
            _trigger_public_catalog_push_async()
            self._send_json({"ok": True, "course": course, "catalogVersion": cat_ver})
            return

        if p == "/api/catalog/courses":
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = dict(DB)
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            with DB_LOCK:
                name = str(body.get("name") or "").strip()[:120]
                if not name:
                    self._send_json({"error": "اسم المادة مطلوب"}, 400)
                    return
                now = iso_now()
                cat = DB.setdefault("catalog", catalog_engine.default_catalog())
                courses = cat.setdefault("courses", [])
                existing_id = str(body.get("id") or "").strip()
                existing = next((c for c in courses if c.get("id") == existing_id), None) if existing_id else None
                if existing is not None:
                    existing["name"] = name
                    if "code" in body:
                        existing["code"] = str(body.get("code") or "").strip().upper()[:24]
                    if "instructor" in body:
                        existing["instructor"] = str(body.get("instructor") or "").strip()[:120]
                    if "department" in body:
                        existing["department"] = str(body.get("department") or "").strip()[:120]
                    if "scheduleSummary" in body:
                        existing["scheduleSummary"] = str(body.get("scheduleSummary") or "").strip()[:240]
                    if "color" in body:
                        existing["color"] = sanitize_hex_color(body.get("color"), existing.get("color") or "#7751ce")
                    if "teamsChannel" in body:
                        existing["teamsChannel"] = str(body.get("teamsChannel") or "").strip()[:120]
                    if "whatsappGroup" in body:
                        existing["whatsappGroup"] = str(body.get("whatsappGroup") or "").strip()[:120]
                    if "published" in body:
                        existing["published"] = bool(body.get("published", True))
                    existing["version"] = int(existing.get("version") or 1) + 1
                    existing["updatedAt"] = now
                    cat["version"] = int(cat.get("version") or 1) + 1
                    cat["updatedAt"] = now
                    save_db(DB)
                    course_out = existing
                    cat_ver = cat["version"]
                else:
                    code = str(body.get("code") or "").strip().upper()[:24]
                    clean_slug = re.sub(r"[^a-z0-9]+", "", code.lower())
                    cid = f"cat_{clean_slug}_{secrets.token_hex(2)}" if clean_slug else safe_id("cat")
                    idx = len(courses)
                    course = {
                        "id": cid,
                        "code": code or f"CRS{100 + idx}",
                        "name": name,
                        "instructor": str(body.get("instructor") or "").strip()[:120],
                        "department": str(body.get("department") or "الكتالوج المركزي").strip()[:120],
                        "color": sanitize_hex_color(body.get("color"), catalog_engine.COURSE_COLORS[idx % len(catalog_engine.COURSE_COLORS)]),
                        "icon": str(body.get("icon") or catalog_engine.COURSE_ICONS[idx % len(catalog_engine.COURSE_ICONS)]).strip()[:40],
                        "teamsChannel": str(body.get("teamsChannel") or "").strip()[:120],
                        "whatsappGroup": str(body.get("whatsappGroup") or "").strip()[:120],
                        "scheduleSummary": str(body.get("scheduleSummary") or "").strip()[:240],
                        "published": bool(body.get("published", True)),
                        "version": 1,
                        "updatedAt": now,
                        "lectures": [],
                        "schedule": [],
                    }
                    courses.append(course)
                    cat["version"] = int(cat.get("version") or 1) + 1
                    cat["updatedAt"] = now
                    save_db(DB)
                    course_out = course
                    cat_ver = cat["version"]
            _trigger_public_catalog_push_async()
            self._send_json({"ok": True, "course": course_out, "catalogVersion": cat_ver})
            return

        if p.startswith("/api/catalog/courses/") and p.endswith("/delete"):
            cid = p[len("/api/catalog/courses/"):-len("/delete")].strip("/")
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = dict(DB)
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            with DB_LOCK:
                cat = DB.setdefault("catalog", catalog_engine.default_catalog())
                before = len(cat.get("courses") or [])
                cat["courses"] = [c for c in (cat.get("courses") or []) if c.get("id") != cid]
                if len(cat["courses"]) == before:
                    self._send_json({"error": "المادة غير موجودة في الكتالوج"}, 404)
                    return
                DB["enrolledCourseIds"] = [x for x in (DB.get("enrolledCourseIds") or []) if x != cid]
                cat["version"] = int(cat.get("version") or 1) + 1
                cat["updatedAt"] = iso_now()
                save_db(DB)
                cat_ver = cat["version"]
            _trigger_public_catalog_push_async()
            self._send_json({"ok": True, "catalogVersion": cat_ver})
            return

        if p.startswith("/api/catalog/courses/") and p.endswith("/materials"):
            cid = p[len("/api/catalog/courses/"):-len("/materials")].strip("/")
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = dict(DB)
            adm_ok, adm_status, adm_err = _check_admin_auth(self.headers, db_snap, client_ip)
            if not adm_ok:
                self._send_json(adm_err, adm_status)
                return
            with DB_LOCK:
                cat = DB.setdefault("catalog", catalog_engine.default_catalog())
                course = next((c for c in (cat.get("courses") or []) if c.get("id") == cid), None)
                if course is None:
                    self._send_json({"error": "المادة غير موجودة في الكتالوج"}, 404)
                    return
                course_code_hint = str(course.get("code") or "Lecture")
                course_lec_count = len(course.get("lectures") or [])
            kind = str(body.get("kind") or "lecture").strip().lower()
            title = str(body.get("title") or "").strip()[:200]
            if not title:
                self._send_json({"error": "العنوان مطلوب"}, 400)
                return
            now = iso_now()
            if kind in ("schedule", "exam", "quiz", "assignment", "project"):
                raw_type = str(body.get("type") or "").strip().lower()
                if raw_type in ("exam", "quiz", "project", "announcement", "assignment"):
                    item_type = raw_type
                elif kind in ("exam", "quiz", "project"):
                    item_type = kind
                else:
                    item_type = "assignment"
                raw_prio = str(body.get("priority") or "").strip().lower()
                prio = raw_prio if raw_prio in ("low", "medium", "high") else ("high" if item_type == "exam" else "medium")
                sched = {
                    "id": safe_id("cat_sch"),
                    "title": title,
                    "type": item_type,
                    "dueAt": str(body.get("dueAt") or "").strip()[:60],
                    "location": str(body.get("location") or "").strip()[:200],
                    "notes": str(body.get("notes") or "").strip()[:2000],
                    "priority": prio,
                    "updatedAt": now,
                }
                with DB_LOCK:
                    cat = DB.setdefault("catalog", catalog_engine.default_catalog())
                    course = next((c for c in (cat.get("courses") or []) if c.get("id") == cid), None)
                    if course is None:
                        self._send_json({"error": "المادة غير موجودة في الكتالوج"}, 404)
                        return
                    course.setdefault("schedule", []).append(sched)
                    course["version"] = int(course.get("version") or 1) + 1
                    course["updatedAt"] = now
                    cat["version"] = int(cat.get("version") or 1) + 1
                    cat["updatedAt"] = now
                    save_db(DB)
                    self._send_json({"ok": True, "scheduleItem": sched, "course": course, "catalogVersion": cat["version"]})
                return

            files_list = []
            if body.get("pdfBase64") and body.get("pdfFileName"):
                ok_up, up_res = _save_uploaded_base64_file(str(body.get("pdfFileName")), str(body.get("pdfBase64")))
                if not ok_up:
                    self._send_json({"error": up_res}, 400)
                    return
                files_list.append({
                    "id": up_res["id"],
                    "name": up_res["originalName"],
                    "url": f"/api/files/{up_res['id']}",
                    "mimeType": up_res["mimeType"],
                    "sizeBytes": up_res["sizeBytes"],
                    "addedAt": now,
                })
            elif body.get("pdfUrl"):
                clean_u = sanitize_url(body.get("pdfUrl"))
                if clean_u:
                    raw_sz = body.get("sizeBytes")
                    files_list.append({
                        "id": safe_id("cat_pdf"),
                        "name": str(body.get("pdfFileName") or f"{course_code_hint}_{course_lec_count + 1}.pdf").strip()[:160],
                        "url": clean_u,
                        "mimeType": "application/pdf",
                        "sizeBytes": max(0, int(raw_sz)) if str(raw_sz or "").isdigit() else 0,
                        "addedAt": now,
                    })
            with DB_LOCK:
                cat = DB.setdefault("catalog", catalog_engine.default_catalog())
                course = next((c for c in (cat.get("courses") or []) if c.get("id") == cid), None)
                if course is None:
                    self._send_json({"error": "المادة غير موجودة في الكتالوج"}, 404)
                    return
                lecs = course.setdefault("lectures", [])
                lecture = {
                    "id": safe_id("cat_lec"),
                    "number": len(lecs) + 1,
                    "title": title,
                    "notes": str(body.get("notes") or "").strip()[:2000],
                    "files": files_list,
                    "updatedAt": now,
                }
                lecs.append(lecture)
                course["version"] = int(course.get("version") or 1) + 1
                course["updatedAt"] = now
                cat["version"] = int(cat.get("version") or 1) + 1
                cat["updatedAt"] = now
                save_db(DB)
                self._send_json({"ok": True, "lecture": lecture, "course": course, "catalogVersion": cat["version"]})
            return

        # --- Auto-Sync Extension Ingest, Token Rotation & Folder Open ---
        if p == "/api/sync/ingest":
            auth = str(self.headers.get("Authorization") or "")
            bearer = auth[7:].strip() if auth.startswith("Bearer ") else ""
            with DB_LOCK:
                expected = str(DB["settings"].get("syncToken") or "")
            if not expected or not bearer or not secrets.compare_digest(bearer, expected):
                self._send_json({"error": "رمز المزامنة غير صحيح أو قديم — أعد تحميل الإضافة من مسار."}, 401)
                return
            try:
                res = ingest_synced_payload(body)
                self._send_json(res)
            except Exception:
                LOGGER.exception("ingest_synced_payload failed")
                self._send_json({"error": "تعذّر معالجة بيانات المزامنة."}, 500)
            return

        if p == "/api/sync/files/missing":
            auth = str(self.headers.get("Authorization") or "")
            bearer = auth[7:].strip() if auth.startswith("Bearer ") else ""
            with DB_LOCK:
                expected = str(DB["settings"].get("syncToken") or "")
                max_mb = int(DB["settings"].get("maxAutoPdfMb") or pdf_library.DEFAULT_MAX_PDF_MB)
                auto_dl = bool(DB["settings"].get("autoDownloadPdfs", True))
            if not expected or not bearer or not secrets.compare_digest(bearer, expected):
                self._send_json({"error": "رمز المزامنة غير صحيح."}, 401)
                return
            missing = find_missing_pdfs(body.get("files") or [])
            self._send_json({"ok": True, "missing": missing, "maxAutoPdfMb": max_mb, "autoDownloadPdfs": auto_dl})
            return

        if p == "/api/sync/files/upload":
            auth = str(self.headers.get("Authorization") or "")
            bearer = auth[7:].strip() if auth.startswith("Bearer ") else ""
            sess_tok = str(self.headers.get("X-Masar-Session") or "").strip()
            with DB_LOCK:
                expected = str(DB["settings"].get("syncToken") or "")
            bearer_ok = bool(expected and bearer and secrets.compare_digest(bearer, expected))
            sess_ok = bool(sess_tok and secrets.compare_digest(sess_tok, SESSION_TOKEN))
            if not bearer_ok and not sess_ok:
                self._send_json({"error": "غير مصرح برفع الملف."}, 401)
                return
            res = process_synced_pdf_upload(body)
            status = int(res.pop("status", 200)) if not res.get("ok") else 200
            self._send_json(res, status)
            return

        if p == "/api/review-inbox/approve-all":
            now = iso_now()
            approved = 0
            with DB_LOCK:
                inbox = DB.get("reviewInbox") or []
                pending = [r for r in inbox if r.get("status", "pending") == "pending"]
                sem_id = DB["settings"]["activeSemesterId"]
                free_slots = DB["settings"].get("freeSlots") or []
                for rev in pending:
                    if rev.get("kind") == "exam_schedule":
                        a_cnt, u_cnt = import_exams_into_db(rev.get("exams") or [], str(rev.get("fileId") or ""), str(rev.get("fileName") or "جدول الامتحانات.pdf"))
                        approved += max(1, a_cnt + u_cnt)
                    else:
                        sync_engine.merge_or_create_task(
                            DB,
                            sem_id,
                            str(rev.get("courseId") or ""),
                            {
                                "title": rev.get("title"),
                                "author": rev.get("author") or "",
                                "externalMessageId": rev.get("externalMessageId") or "",
                                "lastModifiedAt": rev.get("lastModifiedAt") or "",
                                "type": rev.get("type") or "announcement",
                                "dueAt": rev.get("dueAt") or "",
                                "sourceType": rev.get("sourceType") or "teams",
                                "sourceName": rev.get("sourceName") or "Auto-Sync",
                                "whatsappGroup": rev.get("whatsappGroup") or "",
                                "originalMessage": rev.get("originalMessage") or "",
                                "notes": rev.get("notes") or "",
                                "requirements": rev.get("requirements") or [],
                                "attachments": rev.get("attachments") or [],
                            },
                            generate_task_study_blocks,
                            now,
                        )
                        approved += 1
                    rev["status"] = "approved"
                    rev["resolvedAt"] = now
                DB["reviewInbox"] = [r for r in inbox if r.get("status", "pending") == "pending"]
                if approved:
                    SYNC_VERSION += 1
                    save_db(DB)
            self._send_json({"ok": True, "approvedCount": approved})
            return

        if p.startswith("/api/review-inbox/") and p.endswith("/approve"):
            rid = p.split("/")[3]
            now = iso_now()
            with DB_LOCK:
                inbox = DB.get("reviewInbox") or []
                rev = next((r for r in inbox if r.get("id") == rid and r.get("status", "pending") == "pending"), None)
                if not rev:
                    self._send_json({"error": "العنصر غير موجود في صندوق المراجعة"}, 404)
                    return
                if rev.get("kind") == "exam_schedule":
                    selected_exams = body.get("exams") if isinstance(body.get("exams"), list) else (rev.get("exams") or [])
                    a_cnt, u_cnt = import_exams_into_db(selected_exams, str(rev.get("fileId") or ""), str(rev.get("fileName") or "جدول الامتحانات.pdf"))
                    DB["reviewInbox"] = [r for r in inbox if r.get("id") != rid]
                    SYNC_VERSION += 1
                    save_db(DB)
                    self._send_json({"ok": True, "addedCount": a_cnt, "updatedCount": u_cnt})
                    return
                sem_id = DB["settings"]["activeSemesterId"]
                t_obj, _, _ = sync_engine.merge_or_create_task(
                    DB,
                    sem_id,
                    str(body.get("courseId") if "courseId" in body else (rev.get("courseId") or "")),
                    {
                        "title": body.get("title") or rev.get("title"),
                        "author": rev.get("author") or "",
                        "externalMessageId": rev.get("externalMessageId") or "",
                        "lastModifiedAt": rev.get("lastModifiedAt") or "",
                        "type": body.get("type") or rev.get("type") or "announcement",
                        "dueAt": body.get("dueAt") if "dueAt" in body else (rev.get("dueAt") or ""),
                        "sourceType": rev.get("sourceType") or "teams",
                        "sourceName": rev.get("sourceName") or "Auto-Sync",
                        "whatsappGroup": rev.get("whatsappGroup") or "",
                        "originalMessage": rev.get("originalMessage") or "",
                        "notes": rev.get("notes") or "",
                        "requirements": rev.get("requirements") or [],
                        "attachments": rev.get("attachments") or [],
                    },
                    generate_task_study_blocks,
                    now,
                )
                DB["reviewInbox"] = [r for r in inbox if r.get("id") != rid]
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({"ok": True, "task": t_obj})
            return

        if p.startswith("/api/review-inbox/") and p.endswith("/dismiss"):
            rid = p.split("/")[3]
            with DB_LOCK:
                before = len(DB.get("reviewInbox") or [])
                DB["reviewInbox"] = [r for r in (DB.get("reviewInbox") or []) if r.get("id") != rid]
                if len(DB["reviewInbox"]) != before:
                    SYNC_VERSION += 1
                    save_db(DB)
            self._send_json({"ok": True})
            return

        if p == "/api/review-inbox/ai-review":
            with DB_LOCK:
                api_key = str((DB.get("settings") or {}).get("geminiApiKey") or "").strip()
                if not api_key:
                    self._send_json({"ok": False, "error": "أضف مفتاح Gemini API أولاً من الإعدادات."}, 400)
                    return
                sem_id = DB["settings"]["activeSemesterId"]
                courses_ctx = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                inbox = DB.get("reviewInbox") or []
                pending = [r for r in inbox if r.get("status", "pending") == "pending" and r.get("kind") != "exam_schedule"][:25]
                if not pending:
                    self._send_json({"ok": True, "reviewedCount": 0, "items": inbox})
                    return
                existing_ctx = [
                    {
                        "id": str(t.get("id") or ""),
                        "title": str(t.get("title") or ""),
                        "type": str(t.get("type") or ""),
                        "courseName": next((c["name"] for c in courses_ctx if c.get("id") == t.get("courseId")), ""),
                        "dueAt": str(t.get("dueAt") or ""),
                    }
                    for t in (DB.get("tasks") or [])
                    if isinstance(t, dict) and t.get("semesterId") == sem_id and not t.get("completed")
                ][-40:]
                ai_items = [
                    {
                        "id": str(r.get("id") or ""),
                        "title": str(r.get("title") or ""),
                        "type": str(r.get("type") or ""),
                        "courseName": str(r.get("courseName") or ""),
                        "dueAt": str(r.get("dueAt") or ""),
                        "sourceType": str(r.get("sourceType") or ""),
                        "author": str(r.get("author") or ""),
                        "textSnippet": str(r.get("originalMessage") or r.get("notes") or "")[:500],
                    }
                    for r in pending
                ]
            try:
                out = sync_engine.gemini_review_items(api_key, ai_items, courses_ctx, existing_ctx)
            except Exception as exc:
                LOGGER.warning("Gemini review-inbox error: %s", type(exc).__name__)
                self._send_json({"ok": False, "error": "تعذر الاتصال بـ Gemini Flash حالياً — تأكد من مفتاح API واتصال الإنترنت."}, 502)
                return
            if not out.get("ok"):
                self._send_json(out, 400)
                return
            by_id = {rr["id"]: rr for rr in (out.get("results") or []) if isinstance(rr, dict)}
            now = iso_now()
            reviewed_count = 0
            with DB_LOCK:
                for r in (DB.get("reviewInbox") or []):
                    rr = by_id.get(str(r.get("id") or ""))
                    if not rr:
                        continue
                    r["aiVerdict"] = rr["verdict"]
                    r["aiReason"] = rr["reason"]
                    r["aiConfidence"] = rr["confidence"]
                    r["aiSuggestedTitle"] = rr["suggestedTitle"]
                    r["aiSuggestedType"] = rr["suggestedType"]
                    r["aiSuggestedCourse"] = rr["suggestedCourse"]
                    r["aiSuggestedDueAt"] = rr["suggestedDueAt"]
                    r["aiDuplicateOfId"] = rr["duplicateOfId"]
                    r["aiReviewedAt"] = now
                    reviewed_count += 1
                if reviewed_count:
                    SYNC_VERSION += 1
                    save_db(DB)
                items_out = list(DB.get("reviewInbox") or [])
            self._send_json({"ok": True, "reviewedCount": reviewed_count, "items": items_out})
            return

        if p == "/api/review-inbox/ai-apply":
            raw_app = body.get("approveIds") if isinstance(body.get("approveIds"), list) else []
            raw_dis = body.get("dismissIds") if isinstance(body.get("dismissIds"), list) else []
            approve_ids = {str(x) for x in raw_app[:50] if str(x).strip()}
            dismiss_ids = {str(x) for x in raw_dis[:50] if str(x).strip()}
            now = iso_now()
            approved_count = 0
            dismissed_count = 0
            with DB_LOCK:
                inbox = DB.get("reviewInbox") or []
                sem_id = DB["settings"]["activeSemesterId"]
                courses_ctx = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                kept = []
                for rev in inbox:
                    rid = str(rev.get("id") or "")
                    if rid in dismiss_ids:
                        dismissed_count += 1
                        continue
                    if rid in approve_ids and rev.get("status", "pending") == "pending":
                        if rev.get("kind") == "exam_schedule":
                            a_cnt, u_cnt = import_exams_into_db(rev.get("exams") or [], str(rev.get("fileId") or ""), str(rev.get("fileName") or "جدول الامتحانات.pdf"))
                            approved_count += max(1, a_cnt + u_cnt)
                        else:
                            cid = str(rev.get("courseId") or "")
                            if not cid and rev.get("aiSuggestedCourse"):
                                mc = sync_engine.match_course_from_text(str(rev["aiSuggestedCourse"]), courses_ctx)
                                if mc:
                                    cid = mc["id"]
                            eff_type = str(rev.get("aiSuggestedType") or rev.get("type") or "announcement")
                            eff_due = "" if eff_type in ("material", "grade") else str(rev.get("aiSuggestedDueAt") or rev.get("dueAt") or "")
                            sync_engine.merge_or_create_task(
                                DB,
                                sem_id,
                                cid,
                                {
                                    "title": rev.get("aiSuggestedTitle") or rev.get("title"),
                                    "author": rev.get("author") or "",
                                    "externalMessageId": rev.get("externalMessageId") or "",
                                    "lastModifiedAt": rev.get("lastModifiedAt") or "",
                                    "type": eff_type,
                                    "dueAt": eff_due,
                                    "sourceType": rev.get("sourceType") or "teams",
                                    "sourceName": rev.get("sourceName") or "Auto-Sync",
                                    "whatsappGroup": rev.get("whatsappGroup") or "",
                                    "originalMessage": rev.get("originalMessage") or "",
                                    "notes": rev.get("notes") or "",
                                    "requirements": rev.get("requirements") or [],
                                    "attachments": rev.get("attachments") or [],
                                },
                                generate_task_study_blocks,
                                now,
                            )
                            approved_count += 1
                        continue
                    kept.append(rev)
                if approved_count or dismissed_count:
                    DB["reviewInbox"] = kept
                    SYNC_VERSION += 1
                    save_db(DB)
            self._send_json({"ok": True, "approvedCount": approved_count, "dismissedCount": dismissed_count})
            return

        if p == "/api/ai/audit-tasks":
            include_all = bool(body.get("includeAll", False))
            with DB_LOCK:
                api_key = str((DB.get("settings") or {}).get("geminiApiKey") or "").strip()
                if not api_key:
                    self._send_json({"ok": False, "error": "أضف مفتاح Gemini API أولاً من الإعدادات."}, 400)
                    return
                sem_id = DB["settings"]["activeSemesterId"]
                courses_ctx = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                c_name_map = {str(c.get("id") or ""): str(c.get("name") or "") for c in courses_ctx}
                candidates = []
                all_active = []
                for t in (DB.get("tasks") or []):
                    if not isinstance(t, dict) or t.get("semesterId") != sem_id or t.get("completed"):
                        continue
                    ttype = str(t.get("type") or "").lower()
                    all_active.append({
                        "id": str(t.get("id") or ""),
                        "title": str(t.get("title") or ""),
                        "type": ttype,
                        "courseName": c_name_map.get(str(t.get("courseId") or ""), ""),
                        "dueAt": str(t.get("dueAt") or ""),
                    })
                    if ttype in ("material", "grade"):
                        continue
                    src = str(t.get("sourceType") or t.get("source") or "").lower()
                    if not include_all and src not in ("teams", "whatsapp"):
                        continue
                    candidates.append(t)
                candidates = sorted(candidates, key=lambda x: str(x.get("updatedAt") or x.get("createdAt") or ""), reverse=True)[:25]
                if not candidates:
                    self._send_json({"ok": True, "scannedCount": 0, "suggestions": []})
                    return
                t_by_id = {str(t.get("id") or ""): t for t in candidates}
                ai_items = [
                    {
                        "id": str(t.get("id") or ""),
                        "title": str(t.get("title") or ""),
                        "type": str(t.get("type") or ""),
                        "courseName": c_name_map.get(str(t.get("courseId") or ""), ""),
                        "dueAt": str(t.get("dueAt") or ""),
                        "sourceType": str(t.get("sourceType") or ""),
                        "author": str(t.get("author") or ""),
                        "textSnippet": str(t.get("originalMessage") or t.get("notes") or "")[:500],
                    }
                    for t in candidates
                ]
            try:
                out = sync_engine.gemini_review_items(api_key, ai_items, courses_ctx, all_active[-40:])
            except Exception as exc:
                LOGGER.warning("Gemini audit-tasks error: %s", type(exc).__name__)
                self._send_json({"ok": False, "error": "تعذر الاتصال بـ Gemini Flash حالياً — تأكد من مفتاح API واتصال الإنترنت."}, 502)
                return
            if not out.get("ok"):
                self._send_json(out, 400)
                return
            suggestions = []
            for rr in (out.get("results") or []):
                t = t_by_id.get(rr.get("id"))
                if not t:
                    continue
                suggestions.append({
                    **rr,
                    "title": str(t.get("title") or ""),
                    "type": str(t.get("type") or ""),
                    "dueAt": str(t.get("dueAt") or ""),
                    "sourceType": str(t.get("sourceType") or ""),
                    "courseName": c_name_map.get(str(t.get("courseId") or ""), ""),
                })
            self._send_json({"ok": True, "scannedCount": len(candidates), "suggestions": suggestions})
            return

        if p == "/api/ai/audit-tasks/apply":
            raw_del = body.get("deleteIds") if isinstance(body.get("deleteIds"), list) else []
            delete_ids = {str(x) for x in raw_del[:50] if str(x).strip()}
            raw_updates = body.get("updates") if isinstance(body.get("updates"), list) else []
            now = iso_now()
            deleted_count = 0
            updated_count = 0
            with DB_LOCK:
                del_map = DB.setdefault("deletedIds", {})
                kept_tasks = []
                for t in (DB.get("tasks") or []):
                    tid = str(t.get("id") or "")
                    if tid in delete_ids:
                        del_map[tid] = now
                        deleted_count += 1
                        continue
                    kept_tasks.append(t)
                DB["tasks"] = kept_tasks
                t_map = {str(t.get("id") or ""): t for t in DB["tasks"]}
                for upd in raw_updates[:50]:
                    if not isinstance(upd, dict):
                        continue
                    t = t_map.get(str(upd.get("id") or ""))
                    if not t:
                        continue
                    ch = False
                    if upd.get("title"):
                        t["title"] = sync_engine._clean_ai_str(upd["title"], 180)
                        ch = True
                    utype = str(upd.get("type") or "").strip().lower()
                    if utype in ("assignment", "exam", "quiz", "project", "announcement", "material", "grade"):
                        t["type"] = utype
                        ch = True
                    if "dueAt" in upd:
                        dp = None if t.get("type") in ("material", "grade") else parse_iso(str(upd.get("dueAt") or ""))
                        t["dueAt"] = dp.isoformat().replace("+00:00", "Z") if dp else ""
                        ch = True
                    if ch:
                        t["updatedAt"] = now
                        updated_count += 1
                if deleted_count or updated_count:
                    SYNC_VERSION += 1
                    save_db(DB)
            self._send_json({"ok": True, "deletedCount": deleted_count, "updatedCount": updated_count})
            return

        if p == "/api/whatsapp/chat/message":
            grp = str(body.get("groupName") or "").strip()[:120]
            txt = str(body.get("text") or "").strip()[:2000]
            if not grp or grp.lower() in _WA_FORBIDDEN_KEYS:
                self._send_json({"error": "Valid groupName is required"}, 400)
                return
            if not txt:
                self._send_json({"error": "Message text cannot be empty"}, 400)
                return
            now = iso_now()
            msg_id = safe_id("wam")
            with DB_LOCK:
                chg, entry, last_msg = upsert_whatsapp_chat_messages(
                    DB,
                    grp,
                    [{
                        "id": msg_id,
                        "externalMessageId": f"local:{msg_id}",
                        "sender": "أنت",
                        "direction": "out",
                        "status": "read",
                        "text": txt,
                        "timestamp": now,
                    }],
                    now_iso=now,
                    skip_sig_dedup=True,
                )
                if chg > 0:
                    SYNC_VERSION += 1
                    save_db(DB)
            self._send_json({"ok": True, "message": last_msg, "chat": entry})
            return

        if p == "/api/pdfs/open-folder":
            lib_dir = get_effective_pdf_library_dir()
            lib_dir.mkdir(parents=True, exist_ok=True)
            open_path_in_os(lib_dir)
            self._send_json({"ok": True, "path": str(lib_dir)})
            return

        if p == "/api/pdfs/rescan-folder":
            lib_dir = get_effective_pdf_library_dir()
            lib_dir.mkdir(parents=True, exist_ok=True)
            now = iso_now()
            with DB_LOCK:
                sem_id = DB["settings"]["activeSemesterId"]
                sem_courses = [dict(c) for c in DB["courses"] if c.get("semesterId") == sem_id]
                api_key = str(DB["settings"].get("geminiApiKey") or "").strip()
                files_meta_snap = dict(DB.get("filesMeta") or {})
                max_mb = int(DB["settings"].get("maxAutoPdfMb") or pdf_library.DEFAULT_MAX_PDF_MB)
            scan_res = pdf_library.scan_library_folder(
                lib_dir, FILES_DIR, PDF_TEXT_DIR, files_meta_snap, sem_courses, now, max_mb=max_mb, api_key=api_key
            )
            sched_queued = 0
            with DB_LOCK:
                for item in scan_res["newFiles"]:
                    DB["filesMeta"][item["fileId"]] = item["meta"]
                for sched in scan_res["detectedSchedules"]:
                    if queue_review_item(
                        DB,
                        {
                            "kind": "exam_schedule",
                            "title": f"جدول امتحانات مكتشف: {sched['fileName']}",
                            "fileId": sched["fileId"],
                            "fileName": sched["fileName"],
                            "courseName": sched["courseName"],
                            "sourceType": "folder_scan",
                            "sourceName": "مكتبة الـ PDF",
                            "confidence": 0.92,
                            "exams": sched["exams"][:60],
                            "tracks": sched.get("tracks") or [],
                        },
                        now,
                    ):
                        sched_queued += 1
                if scan_res["indexedCount"] > 0 or sched_queued > 0:
                    SYNC_VERSION += 1
                    save_db(DB)
            self._send_json({
                "ok": True,
                "indexedCount": scan_res["indexedCount"],
                "skippedCount": scan_res["skippedCount"],
                "schedulesQueued": sched_queued,
                "libraryDir": str(lib_dir),
            })
            return

        if p == "/api/sync/token":
            with DB_LOCK:
                tok = f"msr_{secrets.token_hex(20)}"
                DB["settings"]["syncToken"] = tok
                save_db(DB)
            ensure_sync_token_and_extension()
            self._send_json({"ok": True, "token": tok})
            return

        if p == "/api/extension/open-folder":
            ensure_sync_token_and_extension()
            if EXTENSION_DIR.exists():
                open_path_in_os(EXTENSION_DIR)
            self._send_json({"ok": True, "path": str(EXTENSION_DIR)})
            return

        if p == "/api/extension/prepare-install":
            ensure_sync_token_and_extension()
            req_browser = str(body.get("browser") or "").strip().lower()
            open_folder = bool(body.get("openFolder", True))
            browsers = detect_installed_browsers()
            if open_folder and EXTENSION_DIR.exists():
                open_path_in_os(EXTENSION_DIR)
            chosen_browser = req_browser if req_browser in browsers else next(iter(browsers.keys()), "")
            browser_opened = ""
            if chosen_browser:
                ext_page = f"{chosen_browser}://extensions"
                try:
                    subprocess.Popen(
                        [browsers[chosen_browser], ext_page],
                        shell=False,
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    browser_opened = chosen_browser
                except OSError as exc:
                    LOGGER.warning("prepare-install browser launch failed: %s", exc)
            self._send_json({
                "ok": True,
                "extensionDir": str(EXTENSION_DIR),
                "browserOpened": browser_opened,
                "detectedBrowsers": list(browsers.keys()),
            })
            return

        if p == "/api/extension/launch-browser-with-ext":
            ensure_sync_token_and_extension()
            browsers = detect_installed_browsers()
            req_browser = str(body.get("browser") or "").strip().lower()
            chosen_browser = req_browser if req_browser in browsers else (next(iter(browsers.keys()), ""))
            if not chosen_browser:
                self._send_json({"error": "لم يتم العثور على متصفح Edge أو Chrome على الجهاز."}, 400)
                return
            target_map = {
                "teams": "https://teams.microsoft.com",
                "whatsapp": "https://web.whatsapp.com",
            }
            req_target = str(body.get("target") or "teams").strip().lower()
            target_url = target_map.get(req_target, target_map["teams"])
            profile_dir = DATA_DIR / "browser_sync_profile"
            profile_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            try:
                os.chmod(profile_dir, 0o700)
            except OSError:
                pass
            try:
                subprocess.Popen(
                    [
                        browsers[chosen_browser],
                        f"--user-data-dir={profile_dir}",
                        f"--load-extension={EXTENSION_DIR}",
                        "--no-first-run",
                        "--no-default-browser-check",
                        target_url,
                    ],
                    shell=False,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            except OSError as exc:
                LOGGER.warning("launch-browser-with-ext failed: %s", exc)
                self._send_json({"error": "تعذر تشغيل المتصفح المحدد."}, 500)
                return
            self._send_json({
                "ok": True,
                "browser": chosen_browser,
                "targetUrl": target_url,
                "extensionDir": str(EXTENSION_DIR),
            })
            return

        if p == "/api/release/build-friends-zip":
            if is_friend_distribution():
                self._send_json({"error": "متاح لمالك النسخة فقط"}, 403)
                return
            with DB_LOCK:
                fb_cfg = dict(DB["settings"].get("firebaseConfig") or {})
                h_url = get_effective_hosting_url()
            ver = str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("version") or "4.0.0")
            zip_path = get_friends_release_zip_path()
            res = release_builder.build_friend_release_zip(ROOT_DIR, zip_path, fb_cfg or None, h_url, version=ver)
            self._send_json({**res, "downloadUrl": "/api/release/download-friends-zip"})
            return

        if p == "/api/release/build-ubuntu-tar":
            if is_friend_distribution():
                self._send_json({"error": "متاح لمالك النسخة فقط"}, 403)
                return
            with DB_LOCK:
                fb_cfg = dict(DB["settings"].get("firebaseConfig") or {})
                h_url = get_effective_hosting_url()
            ver = str(firebase_hosting_deploy.LOCAL_VERSION_INFO.get("version") or "4.0.0")
            tar_path = get_ubuntu_release_tar_path()
            res = release_builder.build_ubuntu_release_tar_gz(ROOT_DIR, tar_path, fb_cfg or None, h_url, version=ver)
            self._send_json({**res, "downloadUrl": "/api/release/download-ubuntu-tar"})
            return

        # --- Semesters ---
        if p == "/api/semesters":
            name = str(body.get("name") or "").strip()[:120]
            if not name:
                self._send_json({"error": "Semester name required"}, 400)
                return
            now = iso_now()
            sem = {
                "id": safe_id("sem"),
                "name": name,
                "status": "active",
                "startDate": now[:10],
                "createdAt": now,
                "updatedAt": now,
            }
            with DB_LOCK:
                DB["semesters"].append(sem)
                DB["settings"]["activeSemesterId"] = sem["id"]
                save_db(DB)
            self._send_json({"ok": True, "semester": sem})
            return

        if p.startswith("/api/semesters/") and p.endswith("/toggle-archive"):
            sem_id = p.split("/")[3]
            with DB_LOCK:
                sem = next((s for s in DB["semesters"] if s["id"] == sem_id), None)
                if not sem:
                    self._send_json({"error": "Not found"}, 404)
                    return
                sem["status"] = "active" if sem.get("status") == "archived" else "archived"
                sem["updatedAt"] = iso_now()
                save_db(DB)
                self._send_json({"ok": True, "semester": sem})
            return

        # --- Courses CRUD ---
        if p == "/api/courses":
            name = str(body.get("name") or "").strip()[:120]
            if not name:
                self._send_json({"error": "Course name required"}, 400)
                return
            now = iso_now()
            with DB_LOCK:
                sem_id = body.get("semesterId") or DB["settings"]["activeSemesterId"]
                course = {
                    "id": safe_id("crs"),
                    "semesterId": sem_id,
                    "name": name,
                    "code": str(body.get("code") or "").strip().upper()[:24],
                    "color": sanitize_hex_color(body.get("color") or COURSE_COLORS[len(DB["courses"]) % len(COURSE_COLORS)]),
                    "icon": str(body.get("icon") or COURSE_ICONS[len(DB["courses"]) % len(COURSE_ICONS)]),
                    "teamsChannel": str(body.get("teamsChannel") or "").strip()[:120],
                    "whatsappGroup": str(body.get("whatsappGroup") or "").strip()[:120],
                    "createdAt": now,
                    "updatedAt": now,
                }
                DB["courses"].append(course)
                save_db(DB)
            self._send_json({"ok": True, "course": course})
            return

        if p.startswith("/api/courses/") and p.endswith("/update"):
            cid = p.split("/")[3]
            with DB_LOCK:
                c = next((x for x in DB["courses"] if x["id"] == cid), None)
                if not c:
                    self._send_json({"error": "Course not found"}, 404)
                    return
                for f in ("name", "code", "color", "icon", "teamsChannel", "whatsappGroup"):
                    if f in body:
                        val = str(body[f] or "").strip()
                        if f == "color":
                            c[f] = sanitize_hex_color(val, c.get("color") or "#5b6bf0")
                        else:
                            c[f] = val.upper()[:24] if f == "code" else val[:120]
                c["updatedAt"] = iso_now()
                save_db(DB)
                self._send_json({"ok": True, "course": c})
            return

        if p.startswith("/api/courses/") and p.endswith("/delete"):
            cid = p.split("/")[3]
            mode = body.get("mode", "unassign")  # 'unassign' | 'delete_tasks'
            now = iso_now()
            with DB_LOCK:
                DB["courses"] = [c for c in DB["courses"] if c["id"] != cid]
                DB.setdefault("deletedIds", {})[cid] = now
                if mode == "delete_tasks":
                    for t in DB["tasks"]:
                        if t.get("courseId") == cid:
                            DB["deletedIds"][t["id"]] = now
                    DB["tasks"] = [t for t in DB["tasks"] if t.get("courseId") != cid]
                else:
                    for t in DB["tasks"]:
                        if t.get("courseId") == cid:
                            t["courseId"] = ""
                            t["updatedAt"] = now
                save_db(DB)
            self._send_json({"ok": True})
            return

        # --- Tasks CRUD ---
        if p == "/api/tasks":
            title = str(body.get("title") or "").strip()[:200]
            if not title:
                self._send_json({"error": "Task title required"}, 400)
                return
            now = iso_now()
            t_type = body.get("type") if body.get("type") in VALID_TASK_TYPES else "assignment"
            priority = body.get("priority") if body.get("priority") in ("low", "medium", "high") else ("high" if t_type == "exam" else "medium")

            raw_reqs = body.get("requirements") or []
            norm_reqs = []
            for r in raw_reqs:
                if isinstance(r, str) and r.strip():
                    norm_reqs.append({"id": safe_id("req"), "text": r.strip()[:240], "done": False})
                elif isinstance(r, dict) and str(r.get("text", "")).strip():
                    norm_reqs.append({"id": str(r.get("id") or safe_id("req")), "text": str(r["text"]).strip()[:240], "done": bool(r.get("done", False))})

            with DB_LOCK:
                sem_id = body.get("semesterId") or DB["settings"]["activeSemesterId"]
                task = {
                    "id": safe_id("task"),
                    "semesterId": sem_id,
                    "courseId": str(body.get("courseId") or ""),
                    "author": str(body.get("author") or "").strip()[:120],
                    "title": title,
                    "type": t_type,
                    "priority": priority,
                    "status": "todo",
                    "dueAt": "" if t_type in ("material", "grade") else str(body.get("dueAt") or ""),
                    "location": str(body.get("location") or "").strip()[:240],
                    "seatNumber": str(body.get("seatNumber") or "").strip()[:40],
                    "deadlineHistory": [],
                    "originalMessage": str(body.get("originalMessage") or "")[:8000],
                    "notes": str(body.get("notes") or "")[:4000],
                    "sourceType": str(body.get("sourceType") or "manual"),
                    "sourceName": str(body.get("sourceName") or "إدخال مباشر")[:160],
                    "sources": [{"sourceType": str(body.get("sourceType") or "manual"), "sourceName": str(body.get("sourceName") or "إدخال مباشر")[:160], "capturedAt": now}],
                    "requirements": norm_reqs,
                    "attachments": _sanitize_attachments(body.get("attachments")),
                    "studyBlocks": [],
                    "estimatedMinutes": max(15, min(2400, int(body.get("estimatedMinutes") or (240 if t_type == "exam" else 120)))),
                    "snoozedUntil": "",
                    "sentReminderKeys": [],
                    "completedAt": "",
                    "createdAt": now,
                    "updatedAt": now,
                }
                task["studyBlocks"] = generate_task_study_blocks(task, DB["settings"].get("freeSlots") or [])
                DB["tasks"].append(task)
                save_db(DB)
            self._send_json({"ok": True, "task": task})
            return

        if p.startswith("/api/tasks/") and p.endswith("/update"):
            tid = p.split("/")[3]
            with DB_LOCK:
                task = next((t for t in DB["tasks"] if t["id"] == tid), None)
                if not task:
                    self._send_json({"error": "Task not found"}, 404)
                    return
                now = iso_now()

                # Track deadline history & ALWAYS reset sentReminderKeys when deadline changes!
                if "dueAt" in body and str(body["dueAt"] or "") != str(task.get("dueAt") or ""):
                    prev_due = str(task.get("dueAt") or "")
                    new_due = str(body["dueAt"] or "")
                    if prev_due and new_due:
                        task.setdefault("deadlineHistory", []).append({
                            "previousDueAt": prev_due,
                            "newDueAt": new_due,
                            "changedAt": now,
                            "sourceName": "تعديل يدوي",
                        })
                    task["dueAt"] = new_due
                    task["sentReminderKeys"] = []  # BUG FIX: never keep stale reminder keys!
                    task["snoozedUntil"] = ""
                    if task.get("status") != "done":
                        task["studyBlocks"] = generate_task_study_blocks(task, DB["settings"].get("freeSlots") or [])

                if "status" in body and body["status"] in ("todo", "in_progress", "done"):
                    task["status"] = body["status"]
                    if body["status"] == "done":
                        task["completedAt"] = now
                        task["snoozedUntil"] = ""
                    else:
                        task["completedAt"] = ""

                for field in ("title", "author", "courseId", "type", "priority", "notes", "originalMessage", "sourceType", "sourceName", "snoozedUntil"):
                    if field in body:
                        task[field] = body[field]
                if "location" in body:
                    task["location"] = str(body.get("location") or "").strip()[:240]
                if "seatNumber" in body:
                    task["seatNumber"] = str(body.get("seatNumber") or "").strip()[:40]
                if "reviewed" in body:
                    task["reviewed"] = bool(body["reviewed"])
                if task.get("type") in ("material", "grade"):
                    task["dueAt"] = ""
                    task["sentReminderKeys"] = []
                    task["snoozedUntil"] = ""
                    task["studyBlocks"] = []

                if "estimatedMinutes" in body:
                    task["estimatedMinutes"] = max(15, min(2400, int(body["estimatedMinutes"] or 60)))

                if "requirements" in body and isinstance(body["requirements"], list):
                    task["requirements"] = body["requirements"]

                if "attachments" in body and isinstance(body["attachments"], list):
                    task["attachments"] = _sanitize_attachments(body["attachments"])

                if "studyBlocks" in body and isinstance(body["studyBlocks"], list):
                    task["studyBlocks"] = body["studyBlocks"]

                if body.get("regenerateBlocks"):
                    task["studyBlocks"] = generate_task_study_blocks(task, DB["settings"].get("freeSlots") or [])

                task["updatedAt"] = now
                save_db(DB)
                self._send_json({"ok": True, "task": task})
            return

        if p.startswith("/api/tasks/") and p.endswith("/delete"):
            tid = p.split("/")[3]
            with DB_LOCK:
                DB["tasks"] = [t for t in DB["tasks"] if t["id"] != tid]
                DB.setdefault("deletedIds", {})[tid] = iso_now()
                save_db(DB)
            self._send_json({"ok": True})
            return

        if p == "/api/schedule/rebuild":
            with DB_LOCK:
                sem_id = body.get("semesterId") or DB["settings"]["activeSemesterId"]
                rebuild_semester_schedules(DB, sem_id)
                save_db(DB)
                self._send_json({"ok": True, "tasks": DB["tasks"]})
            return

        # --- Finals / Exam Schedule PDF Auto-Parser & Importer ---
        if p == "/api/schedule/parse-pdf":
            file_name = str(body.get("fileName") or "finals-schedule.pdf").strip()[:160]
            b64 = str(body.get("base64Data") or "").strip()
            try:
                raw_bytes = base64.b64decode(b64)
            except Exception:
                self._send_json({"error": "بيانات ملف الـ PDF غير صالحة"}, 400)
                return
            if not raw_bytes or len(raw_bytes) > 20 * 1024 * 1024:
                self._send_json({"error": "حجم الملف يجب أن يكون أقل من 20 ميجابايت"}, 400)
                return
            if not raw_bytes.startswith(b"%PDF"):
                self._send_json({"error": "الملف المرفوع ليس ملف PDF صالحاً"}, 400)
                return
            fid = f"f_{secrets.token_hex(10)}"
            stored = f"{fid}.pdf"
            now = iso_now()
            meta = {
                "id": fid,
                "originalName": file_name,
                "mimeType": "application/pdf",
                "sizeBytes": len(raw_bytes),
                "storedFileName": stored,
                "uploadedAt": now,
            }
            with DB_LOCK:
                sem_id = DB["settings"]["activeSemesterId"]
                sem_courses = [c for c in DB["courses"] if c.get("semesterId") == sem_id]
                api_key = str(DB["settings"].get("geminiApiKey") or "").strip()
            try:
                parsed = pdf_schedule_parser.extract_schedule_from_pdf_bytes(raw_bytes, sem_courses, api_key)
            except Exception as exc:
                LOGGER.exception("parse-pdf failed: %s", exc)
                self._send_json({"error": "تعذّر تحليل ملف الـ PDF."}, 422)
                return
            if not parsed.get("ok"):
                self._send_json({"error": parsed.get("error") or "تعذّر قراءة جدول الامتحانات من الملف"}, 422)
                return
            (FILES_DIR / stored).write_bytes(raw_bytes)
            with DB_LOCK:
                DB["filesMeta"][fid] = meta
                DB["settings"]["lastSchedulePdfId"] = fid
                DB["settings"]["lastSchedulePdfName"] = file_name
                save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True, "fileId": fid, "fileName": file_name, **parsed})
            return

        if p == "/api/schedule/reparse-pdf":
            req_fid = str(body.get("fileId") or "").strip()
            with DB_LOCK:
                fid = req_fid if (req_fid and req_fid in DB["filesMeta"]) else str(DB["settings"].get("lastSchedulePdfId") or "").strip()
                if not fid or fid not in DB["filesMeta"]:
                    cands = []
                    for fid_k, fm in DB["filesMeta"].items():
                        onm = str(fm.get("originalName") or "")
                        if onm.lower().endswith(".pdf") and re.search(r"final|exam|timetable|schedule|جدول|فاينال|امتحان", onm, re.I):
                            cands.append((str(fm.get("uploadedAt") or ""), fid_k))
                    if cands:
                        cands.sort(reverse=True)
                        fid = cands[0][1]
                meta = DB["filesMeta"].get(fid) if fid else None
                sem_id = DB["settings"]["activeSemesterId"]
                sem_courses = [c for c in DB["courses"] if c.get("semesterId") == sem_id]
                api_key = str(DB["settings"].get("geminiApiKey") or "").strip()
            if not meta:
                self._send_json({"error": "لا يوجد ملف جدول PDF محفوظ لإعادة قراءته."}, 404)
                return
            fpath = safe_resolve_stored_file(meta.get("storedFileName") or "")
            if not fpath:
                self._send_json({"error": "ملف الـ PDF المحفوظ غير موجود على الجهاز."}, 404)
                return
            raw_bytes = fpath.read_bytes()
            parsed = pdf_schedule_parser.extract_schedule_from_pdf_bytes(raw_bytes, sem_courses, api_key)
            if not parsed.get("ok"):
                self._send_json({"error": parsed.get("error") or "تعذّر قراءة جدول الامتحانات من الملف"}, 422)
                return
            self._send_json({"ok": True, "fileId": fid, "fileName": str(meta.get("originalName") or "جدول الفاينال.pdf"), **parsed})
            return

        if p == "/api/schedule/import-exams":
            fid = str(body.get("fileId") or "").strip()
            file_name = str(body.get("fileName") or "جدول الفاينال.pdf").strip()[:160]
            raw_exams = body.get("exams") or []
            if not isinstance(raw_exams, list) or not raw_exams:
                self._send_json({"error": "لا توجد امتحانات محددة للإضافة"}, 400)
                return
            added_count, updated_count = import_exams_into_db(raw_exams, fid, file_name)
            with DB_LOCK:
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({"ok": True, "addedCount": added_count, "updatedCount": updated_count})
            return

        # --- Smart Extraction (Gemini 2.5 Flash + Offline fallback) ---
        if p == "/api/extract":
            raw_text = str(body.get("text") or "").strip()
            if len(raw_text) < 4:
                self._send_json({"error": "النص قصير جداً"}, 400)
                return
            with DB_LOCK:
                api_key = str(DB["settings"].get("geminiApiKey") or "").strip()
                sem_id = DB["settings"]["activeSemesterId"]
                courses = [c for c in DB["courses"] if c.get("semesterId") == sem_id]
            if api_key:
                try:
                    extracted = gemini_extract_message(api_key, raw_text, courses)
                    self._send_json(extracted)
                    return
                except Exception as e:
                    fallback = offline_extract_message(raw_text, courses)
                    fallback["geminiWarning"] = str(e)
                    self._send_json(fallback)
                    return
            self._send_json(offline_extract_message(raw_text, courses))
            return

        # --- Local File Upload & Open ---
        if p == "/api/files/upload":
            ok_up, up_res = _save_uploaded_base64_file(
                str(body.get("fileName") or "file.pdf"),
                str(body.get("base64Data") or ""),
            )
            if not ok_up:
                self._send_json({"error": up_res}, 400)
                return
            self._send_json({"ok": True, "fileId": up_res["id"], "url": f"/api/files/{up_res['id']}", "meta": up_res})
            return

        if p.startswith("/api/files/open/"):
            fid = p.split("/api/files/open/", 1)[1].strip("/")
            with DB_LOCK:
                meta = DB["filesMeta"].get(fid)
            if not meta:
                self._send_json({"error": "File not found"}, 404)
                return
            fpath = safe_resolve_stored_file(meta.get("storedFileName") or "")
            if not fpath:
                self._send_json({"error": "File missing"}, 404)
                return
            open_path_in_os(fpath)
            self._send_json({"ok": True})
            return

        # --- Notifications & Telegram Test ---
        if p == "/api/reminders/test-desktop":
            lang = DB["settings"].get("language", "ar")
            title = "مسار — اختبار التنبيهات" if lang == "ar" else "Masar — Test Notification"
            body_txt = (
                "ممتاز! التنبيهات شغالة على جهازك وهتوصلك حتى لو قفلت النافذة."
                if lang == "ar"
                else "Desktop notifications are active and will alert you even when minimized to tray."
            )
            ntf = enqueue_desktop_notification(title, body_txt, "", False)
            self._send_json({"ok": True, "notification": ntf})
            return

        if p == "/api/reminders/test-telegram":
            token = str(body.get("telegramBotToken") or DB["settings"].get("telegramBotToken") or "").strip()
            chat_id = str(body.get("telegramChatId") or DB["settings"].get("telegramChatId") or "").strip()
            if not token or not chat_id:
                self._send_json({"error": "أدخل Bot Token و Chat ID أولاً"}, 400)
                return
            try:
                send_telegram_direct(token, chat_id, "مسار ✅ تم ربط بوت تليجرام بنجاح! ستصلك تذكيرات مواعيدك هنا.")
                self._send_json({"ok": True})
            except Exception as e:
                self._send_json({"error": str(e)}, 502)
            return

        # --- Backup Restore ---
        if p == "/api/backup/import":
            incoming = body.get("data")
            if not isinstance(incoming, dict):
                self._send_json({"error": "ملف النسخة الاحتياطية غير صالح"}, 400)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            allow_grade_sheets = False
            if isinstance(incoming.get("gradeSheets"), list) and incoming.get("gradeSheets"):
                with DB_LOCK:
                    db_snap = {"settings": dict(DB.get("settings") or {})}
                ok_adm, _st, _err = _check_admin_auth(self.headers, db_snap, client_ip)
                allow_grade_sheets = bool(ok_adm)
            with DB_LOCK:
                restored = normalize_db(incoming)
                # Preserve existing server-only gradeSheets and studio unless caller is authenticated as Admin
                if not allow_grade_sheets:
                    restored["gradeSheets"] = list(DB.get("gradeSheets") or [])
                elif not restored.get("gradeSheets") and DB.get("gradeSheets"):
                    restored["gradeSheets"] = list(DB.get("gradeSheets") or [])
                allow_studio = allow_grade_sheets
                if not allow_studio:
                    with_studio_ok, _st2, _err2 = _check_admin_auth(self.headers, {"settings": dict(DB.get("settings") or {})}, client_ip)
                    allow_studio = bool(with_studio_ok)
                if not allow_studio:
                    restored["studio"] = admin_studio_engine.normalize_studio_state(DB.get("studio"))
                for sk in ("geminiApiKey", "telegramBotToken", "firebaseRefreshToken", "syncToken", "adminPasscodeHash"):
                    if sk == "adminPasscodeHash" and str(DB["settings"].get(sk) or "").strip():
                        restored["settings"][sk] = DB["settings"].get(sk, "")
                    elif not str(restored["settings"].get(sk) or "").strip():
                        restored["settings"][sk] = DB["settings"].get(sk, "")
                # Sanitize imported filesMeta storedFileName against path traversal
                safe_fm = {}
                for fk, fv in (restored.get("filesMeta") or {}).items():
                    if isinstance(fv, dict):
                        sn = str(fv.get("storedFileName") or "").strip()
                        if sn and Path(sn).name == sn and "/" not in sn and "\\" not in sn:
                            clean_fv = dict(fv)
                            clean_fv["mirrorPath"] = ""
                            safe_fm[fk] = clean_fv
                restored["filesMeta"] = safe_fm
                for rtask in (restored.get("tasks") or []):
                    if isinstance(rtask, dict) and isinstance(rtask.get("attachments"), list):
                        rtask["attachments"] = _sanitize_attachments(rtask["attachments"])
                if not is_valid_hosting_url(restored["settings"].get("firebaseHostingUrl") or ""):
                    restored["settings"]["firebaseHostingUrl"] = ""
                for crs in (restored.get("courses") or []):
                    if isinstance(crs, dict):
                        crs["color"] = sanitize_hex_color(crs.get("color") or "#5b6bf0")
                DB.clear()
                DB.update(restored)
                SYNC_VERSION += 1
                save_db(DB)
            ensure_sync_token_and_extension()
            self._send_json({"ok": True})
            return

        # --- Cloud Sync (Firebase PC <-> Android PWA) ---
        if p == "/api/cloud/config":
            cfg = body.get("firebaseConfig")
            hosting_url = str(body.get("firebaseHostingUrl") or "").strip()[:300]
            with DB_LOCK:
                if isinstance(cfg, dict):
                    clean_cfg = {
                        k: str(cfg.get(k) or "").strip()
                        for k in ("apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId")
                        if str(cfg.get(k) or "").strip()
                    }
                    DB["settings"]["firebaseConfig"] = clean_cfg
                    write_mobile_firebase_config(clean_cfg)
                if "firebaseHostingUrl" in body:
                    if not is_valid_hosting_url(hosting_url):
                        self._send_json({"error": "رابط استضافة الموبايل يجب أن يبدأ بـ https://"}, 400)
                        return
                    DB["settings"]["firebaseHostingUrl"] = hosting_url
                save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True})
            return

        if p == "/api/cloud/auth":
            uid = str(body.get("uid") or "").strip()[:160]
            email = str(body.get("email") or "").strip()[:180]
            rtok = str(body.get("refreshToken") or "").strip()[:2048]
            hosting_tok = str(body.get("hostingAccessToken") or "").strip()[:4096]
            skip_auto_deploy = bool(body.get("skipAutoDeploy", False))
            if not uid or not rtok:
                self._send_json({"error": "بيانات تسجيل الدخول ناقصة"}, 400)
                return
            with DB_LOCK:
                prev_uid = str(DB["settings"].get("firebaseUid") or "").strip()
                if prev_uid and prev_uid != uid:
                    auth_manager.prepare_account_switch(DB)
                DB["settings"]["firebaseUid"] = uid
                DB["settings"]["firebaseEmail"] = email
                DB["settings"]["firebaseRefreshToken"] = rtok
                DB["settings"]["lastCloudSyncError"] = ""
                ast = auth_manager.normalize_auth_state(DB.get("authState"))
                ast["sessionState"] = "signed_in"
                ast["lastVerifiedEmail"] = email or ast.get("lastVerifiedEmail") or ""
                ast["lastAuthError"] = ""
                DB["authState"] = ast
                auto_deploy_on = bool(DB["settings"].get("autoDeployWeb", True))
                SYNC_VERSION += 1
                save_db(DB, trigger_cloud=False)
            if hosting_tok and not is_friend_distribution():
                cache_hosting_token(hosting_tok)
            sync_res = run_cloud_sync_once()
            auto_deploy_started = False
            if hosting_tok and auto_deploy_on and (not skip_auto_deploy) and (not is_friend_distribution()):
                def _maybe_auto_deploy():
                    chk = refresh_web_version_check()
                    if chk.get("status") == "outdated":
                        run_web_deploy(hosting_tok, auto=True)
                threading.Thread(target=_maybe_auto_deploy, daemon=True).start()
                auto_deploy_started = True
            self._send_json({"ok": True, "sync": sync_res, "autoDeployStarted": auto_deploy_started})
            return

        if p == "/api/cloud/deploy-web":
            if is_friend_distribution():
                self._send_json({"error": "متاح لمالك النسخة فقط"}, 403)
                return
            tok = str(body.get("hostingAccessToken") or "").strip()[:4096]
            res = run_web_deploy(tok, auto=False)
            self._send_json(res, 200 if (res.get("ok") or res.get("needsAuth")) else 502)
            return

        if p == "/api/cloud/sync-now":
            res = run_cloud_sync_once()
            if res.get("ok") and not is_friend_distribution():
                _trigger_student_grades_push_async(None)
            self._send_json(res, 200 if res.get("ok") else 502)
            return

        if p == "/api/cloud/disconnect":
            with DB_LOCK:
                auth_manager.disconnect_account(DB)
                activity_engine.record_event(DB, "authentication", "google_auth", "account_disconnected", "تم فصل حساب Google بأمان دون حذف بياناتك المحلية.", severity="info", actor="user")
                SYNC_VERSION += 1
                save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True})
            return

        # --- Admin Global Leaderboard Privacy Toggle ---
        if p == "/api/grades/leaderboard-privacy":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "إعداد وضع الخصوصية العام متاح للأدمن فقط."}, 403)
                return
            hidden_req = bool(body.get("peersHidden"))
            with DB_LOCK:
                DB["settings"]["leaderboardPeersHidden"] = hidden_req
                DB["settings"]["updatedAt"] = iso_now()
                SYNC_VERSION += 1
                save_db(DB, trigger_cloud=False)
                sem_id = DB["settings"].get("activeSemesterId")
                sem_courses = [c for c in (DB.get("courses") or []) if c.get("semesterId") == sem_id]
                prof = grades_engine.normalize_student_profile(DB["settings"].get("studentProfile"))
                overrides = _sanitize_course_grade_configs(DB["settings"].get("courseGradeConfigs"))
                anon_ids = _sanitize_anonymous_student_ids(DB["settings"].get("anonymousStudentIds"))
                cats = _sanitize_assessment_categories(DB["settings"].get("assessmentCategories"))
                payload = grading_leaderboard_engine.build_compact_leaderboard_payload(
                    DB.get("gradeSheets") or [],
                    courses=sem_courses,
                    user_overrides=overrides,
                    anonymous_ids=anon_ids,
                    assessment_categories=cats,
                )
                payload["generatedAt"] = iso_now()
                payload["peersHidden"] = hidden_req
                viewer_id = grading_leaderboard_engine.normalize_student_id(prof.get("universityId") or "")
                viewer_is_anon = bool(viewer_id and viewer_id in set(anon_ids))
                viewer_tok_map = _build_viewer_token_map(viewer_id, payload, anon_ids)
                push_snap = {
                    "settings": dict(DB.get("settings") or {}),
                    "gradeSheets": list(DB.get("gradeSheets") or []),
                    "courses": list(DB.get("courses") or []),
                    "catalog": dict(DB.get("catalog") or {}),
                }
            def _push_privacy():
                try:
                    backend = cloud_backend.get_cloud_backend(push_snap)
                    backend.push_public_leaderboard_to_cloud(push_snap)
                    if hasattr(backend, "push_leaderboard_privacy_policy"):
                        backend.push_leaderboard_privacy_policy(push_snap)
                except Exception:
                    LOGGER.exception("leaderboard privacy cloud push error")
            threading.Thread(target=_push_privacy, daemon=True).start()
            self._send_json({
                "ok": True,
                "peersHidden": hidden_req,
                "canTogglePeersHidden": True,
                "viewerId": viewer_id,
                "viewerIsAnonymous": viewer_is_anon,
                "viewerTokenMap": viewer_tok_map,
                "payload": payload,
            })
            return

        # --- Phase 1 Supabase-Native Write Endpoints ---
        if p == "/api/phase1/bind":
            prog_id = str(body.get("programId") or body.get("program_id") or "").strip()
            univ_id = str(body.get("universityId") or body.get("university_id") or "").strip()
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_bind_student_id(snap, prog_id, univ_id)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p == "/api/phase1/anonymity":
            is_anon = bool(body.get("isAnonymous") if "isAnonymous" in body else body.get("is_anonymous"))
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            res = supabase_sync.phase1_set_anonymity(snap, is_anon)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p.startswith("/api/phase1/squads/"):
            with DB_LOCK:
                snap = {"settings": dict(DB.get("settings") or {})}
            if p == "/api/phase1/squads/create":
                res = supabase_sync.phase1_squad_create(snap, body.get("name") or "", body.get("term_id") or body.get("termId") or "")
            elif p == "/api/phase1/squads/join":
                res = supabase_sync.phase1_squad_join(snap, body.get("invite_code") or body.get("code") or "")
            elif p == "/api/phase1/squads/invite":
                res = supabase_sync.phase1_squad_invite_by_id(snap, body.get("squad_id") or body.get("squadId") or "", body.get("university_id") or body.get("universityId") or "")
            elif p == "/api/phase1/squads/respond-invite":
                res = supabase_sync.phase1_squad_respond_invite(snap, body.get("invite_id") or body.get("inviteId") or "", body.get("action") or "")
            elif p == "/api/phase1/squads/leave":
                res = supabase_sync.phase1_squad_leave(snap, body.get("squad_id") or body.get("squadId") or "")
            elif p == "/api/phase1/squads/remove-member":
                res = supabase_sync.phase1_squad_remove_member(snap, body.get("squad_id") or body.get("squadId") or "", body.get("target_identity_id") or body.get("targetIdentityId") or "")
            elif p == "/api/phase1/squads/regen-code":
                res = supabase_sync.phase1_squad_regen_code(snap, body.get("squad_id") or body.get("squadId") or "")
            elif p == "/api/phase1/squads/toggle-invites":
                res = supabase_sync.phase1_squad_toggle_invites(snap, body.get("squad_id") or body.get("squadId") or "", bool(body.get("enabled")))
            elif p == "/api/phase1/squads/delete":
                res = supabase_sync.phase1_squad_delete(snap, body.get("squad_id") or body.get("squadId") or "")
            else:
                self._send_json({"ok": False, "error": "Unknown squad endpoint"}, 404)
                return
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        if p.startswith("/api/phase1/admin/"):
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح للأدمن فقط."}, 403)
                return
            client_ip = str(self.client_address[0] if self.client_address else "local")
            with DB_LOCK:
                db_snap = {"settings": dict(DB.get("settings") or {})}
            ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
            if not ok_adm:
                self._send_json(err_body, st_code)
                return

            if p == "/api/phase1/admin/course-config":
                off_id = str(body.get("course_offering_id") or body.get("offeringId") or "").strip()
                res = supabase_sync.phase1_update_course_config(db_snap, off_id, body)
                canon = re.sub(r"[^a-z0-9_-]+", "-", str(body.get("canonical_id") or "").lower()).strip("-")[:80]
                if res.get("ok") and canon:
                    try:
                        cw_m = float(body.get("official_coursework_max"))
                        fn_m = float(body.get("official_final_max"))
                        with DB_LOCK:
                            cur = _sanitize_course_grade_configs(DB["settings"].get("courseGradeConfigs"))
                            cur[canon] = {"officialCourseworkMax": cw_m, "officialFinalMax": fn_m}
                            DB["settings"]["courseGradeConfigs"] = cur
                            DB["settings"]["updatedAt"] = iso_now()
                            save_db(DB, trigger_cloud=False)
                    except (TypeError, ValueError):
                        pass
                self._send_json(res, 200 if res.get("ok") else 400)
                return

            if p == "/api/phase1/admin/app-settings":
                sid = str(body.get("id") or "").strip()
                cid = str(body.get("cohort_id") or "").strip()
                res = supabase_sync.phase1_update_app_settings(db_snap, sid, cid, body)
                self._send_json(res, 200 if res.get("ok") else 400)
                return

            if p == "/api/phase1/admin/unbind":
                si_id = str(body.get("student_identity_id") or body.get("studentIdentityId") or "").strip()
                reason = str(body.get("reason") or "").strip()
                res = supabase_sync.phase1_unbind_student_identity(db_snap, si_id, reason)
                self._send_json(res, 200 if res.get("ok") else 400)
                return

            if p == "/api/phase1/admin/inspect":
                si_id = str(body.get("target_identity_id") or body.get("studentIdentityId") or "").strip()
                term_id = str(body.get("term_id") or body.get("termId") or "").strip()
                res = supabase_sync.phase1_inspect_student(db_snap, si_id, term_id)
                self._send_json(res, 200 if res.get("ok") else 400)
                return

            if p == "/api/phase1/admin/stage-batch":
                off_id = str(body.get("course_offering_id") or body.get("offeringId") or "").strip()
                rows = body.get("rows") if isinstance(body.get("rows"), list) else []
                res = supabase_sync.phase1_stage_grade_batch(db_snap, off_id, rows)
                self._send_json(res, 200 if res.get("ok") else 400)
                return

            if p == "/api/phase1/admin/publish-batch":
                bid = str(body.get("batch_id") or body.get("batchId") or "").strip()
                res = supabase_sync.phase1_publish_grade_batch(db_snap, bid)
                self._send_json(res, 200 if res.get("ok") else 400)
                return

            if p == "/api/phase1/admin/rollback-batch":
                bid = str(body.get("batch_id") or body.get("batchId") or "").strip()
                res = supabase_sync.phase1_rollback_grade_batch(db_snap, bid)
                self._send_json(res, 200 if res.get("ok") else 400)
                return

            self._send_json({"ok": False, "error": "Unknown Phase 1 admin endpoint"}, 404)
            return

        # --- Supabase Cloud Provider & Migration Endpoints ---
        if p == "/api/cloud/supabase/config":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط"}, 403)
                return
            sb_url = str(body.get("url") or "").strip().rstrip("/")[:240]
            sb_key = str(body.get("publishableKey") or body.get("anonKey") or "").strip()[:400]
            provider = str(body.get("cloudProvider") or "").strip().lower()
            if sb_url and not sb_url.startswith("https://"):
                self._send_json({"ok": False, "error": "رابط Supabase يجب أن يبدأ بـ https://"}, 400)
                return
            with DB_LOCK:
                if sb_url or sb_key:
                    cur_sb = dict(DB["settings"].get("supabaseConfig") or {})
                    if sb_url:
                        cur_sb["url"] = sb_url
                    if sb_key:
                        cur_sb["publishableKey"] = sb_key
                    DB["settings"]["supabaseConfig"] = cur_sb
                    write_mobile_supabase_config(cur_sb)
                if provider in ("firebase", "supabase"):
                    DB["settings"]["cloudProvider"] = provider
                save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True, "cloudProvider": cloud_backend.get_cloud_provider(DB)})
            return

        if p == "/api/cloud/supabase/password-login":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط"}, 403)
                return
            email = str(body.get("email") or "").strip()[:180]
            password = str(body.get("password") or "")
            if not email or not password:
                self._send_json({"ok": False, "error": "أدخل الإيميل وكلمة المرور."}, 400)
                return
            with DB_LOCK:
                sb_cfg = dict(DB["settings"].get("supabaseConfig") or {})
            sb_url = str(sb_cfg.get("url") or "").strip()
            sb_key = str(sb_cfg.get("publishableKey") or sb_cfg.get("anonKey") or "").strip()
            if not (sb_url and sb_key):
                self._send_json({"ok": False, "error": "اضبط رابط ومفتاح Supabase أولاً."}, 400)
                return
            try:
                auth_res = supabase_sync.sign_in_with_password(sb_url, sb_key, email, password)
            except Exception as exc:
                self._send_json({"ok": False, "error": f"تعذر تسجيل الدخول: {str(exc)[:180]}"}, 401)
                return
            if not auth_res.get("ok") or not auth_res.get("refreshToken"):
                self._send_json({"ok": False, "error": "بيانات الدخول غير صحيحة."}, 401)
                return
            with DB_LOCK:
                DB["settings"]["supabaseUid"] = auth_res["uid"]
                DB["settings"]["supabaseEmail"] = auth_res["email"]
                DB["settings"]["supabaseRefreshToken"] = auth_res["refreshToken"]
                DB["settings"]["cloudProvider"] = "supabase"
                save_db(DB, trigger_cloud=False)
                snap_adm = dict(DB)
            adm_res = supabase_sync.sync_admin_config_doc(snap_adm, id_token=auth_res.get("accessToken") or "")
            self._send_json({
                "ok": True,
                "uid": auth_res["uid"],
                "email": auth_res["email"],
                "adminConfig": adm_res,
            })
            return

        if p == "/api/cloud/supabase/auth":
            uid = str(body.get("uid") or "").strip()[:160]
            email = str(body.get("email") or "").strip()[:180]
            rtok = str(body.get("refreshToken") or "").strip()[:2048]
            if not uid or not rtok:
                self._send_json({"ok": False, "error": "بيانات تسجيل دخول Supabase ناقصة."}, 400)
                return
            with DB_LOCK:
                DB["settings"]["supabaseUid"] = uid
                DB["settings"]["supabaseEmail"] = email
                DB["settings"]["supabaseRefreshToken"] = rtok
                DB["settings"]["cloudProvider"] = "supabase"
                save_db(DB, trigger_cloud=False)
                snap_adm = dict(DB)
            adm_res = supabase_sync.sync_admin_config_doc(snap_adm) if not is_friend_distribution() else {"ok": True}
            self._send_json({"ok": True, "uid": uid, "email": email, "adminConfig": adm_res})
            return

        if p == "/api/cloud/supabase/migrate-now":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط"}, 403)
                return
            with DB_LOCK:
                snap = json.loads(json.dumps(DB, ensure_ascii=False))
            adm_res = supabase_sync.sync_admin_config_doc(snap)
            if not adm_res.get("ok"):
                self._send_json({"ok": False, "error": adm_res.get("error") or "سجّل الدخول إلى Supabase أولاً."}, 400)
                return
            cat_res = supabase_sync.push_public_catalog(snap)
            pol_res = supabase_sync.push_claim_policy(snap)
            priv_res = supabase_sync.push_leaderboard_privacy_policy(snap)
            grades_res = supabase_sync.push_student_grades_to_cloud(snap, include_leaderboard=True)
            sec_res = supabase_sync.push_student_claim_secrets(snap)
            sync_res = supabase_sync.perform_bidirectional_sync(snap, FILES_DIR)
            # Load latest Firebase email migration map from data/backups if present
            mig_res = {"ok": True, "upserted": 0}
            try:
                exports = sorted(BACKUPS_DIR.glob("firebase_cloud_export_*.json"), reverse=True)
                if exports:
                    exp_data = json.loads(exports[0].read_text(encoding="utf-8"))
                    mmap = exp_data.get("emailMigrationMap") or {}
                    mig_res = supabase_sync.push_legacy_migration_map(snap, mmap)
            except Exception as exc:
                mig_res = {"ok": False, "error": str(exc)[:180]}
            with DB_LOCK:
                new_rt = str((snap.get("settings") or {}).get("supabaseRefreshToken") or "").strip()
                if new_rt:
                    DB["settings"]["supabaseRefreshToken"] = new_rt
                DB["settings"]["lastCloudSyncAt"] = iso_now()
                save_db(DB, trigger_cloud=False)
            self._send_json({
                "ok": bool(grades_res.get("ok") and cat_res.get("ok")),
                "admin": adm_res,
                "catalog": cat_res,
                "claimPolicy": pol_res,
                "leaderboardPrivacy": priv_res,
                "grades": grades_res,
                "claimSecrets": sec_res,
                "stateSync": sync_res,
                "legacyMigration": mig_res,
            })
            return

        if p == "/api/cloud/cloudflare/config":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط"}, 403)
                return
            acc_id = str(body.get("accountId") or "").strip()[:120]
            proj_name = str(body.get("projectName") or "").strip().lower()[:120]
            api_tok = str(body.get("apiToken") or "").strip()[:400]
            with DB_LOCK:
                cur_cf = dict(DB["settings"].get("cloudflarePagesConfig") or {})
                if acc_id:
                    cur_cf["accountId"] = acc_id
                if proj_name:
                    cur_cf["projectName"] = proj_name
                DB["settings"]["cloudflarePagesConfig"] = cur_cf
                if api_tok:
                    DB["settings"]["cloudflareApiToken"] = api_tok
                if proj_name:
                    DB["settings"]["firebaseHostingUrl"] = f"https://{proj_name}.pages.dev"
                save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True, "hostingUrl": f"https://{proj_name}.pages.dev" if proj_name else ""})
            return

        if p == "/api/cloud/cloudflare/deploy-web":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط"}, 403)
                return
            with DB_LOCK:
                cf_cfg = dict(DB["settings"].get("cloudflarePagesConfig") or {})
                cf_tok = str(DB["settings"].get("cloudflareApiToken") or "").strip()
            res = cloudflare_pages_deploy.deploy_mobile_to_cloudflare_pages(
                MOBILE_DIR,
                cf_cfg.get("accountId") or "",
                cf_cfg.get("projectName") or "",
                cf_tok,
            )
            if res.get("ok"):
                with DB_LOCK:
                    DB["settings"]["lastWebDeployAt"] = res.get("deployedAt") or iso_now()
                    if res.get("hostingUrl"):
                        DB["settings"]["firebaseHostingUrl"] = res["hostingUrl"]
                    save_db(DB, trigger_cloud=False)
            self._send_json(res, 200 if res.get("ok") else 400)
            return

        # --- Auth Lifecycle, Permission Repair & Persistent Alerts ---
        if p == "/api/auth/verify":
            with DB_LOCK:
                res = auth_manager.verify_firebase_session(DB)
                d_tok = auth_manager.get_cached_drive_token(str((DB.get("settings") or {}).get("firebaseUid") or ""))
                drive_check = None
                if d_tok:
                    drive_check = auth_manager.verify_google_access_token_scopes(d_tok)
                    if drive_check.get("ok") and not drive_check.get("hasDriveFile"):
                        auth_manager.clear_drive_token()
                activity_engine.record_event(
                    DB, "authentication", "google_auth", "session_verified",
                    f"تم التحقق من حالة الجلسة: {res.get('state')}",
                    severity="info" if res.get("ok") else "warning",
                )
                save_db(DB, trigger_cloud=False)
                self._send_json({
                    "ok": True,
                    "session": res,
                    "driveCheck": drive_check,
                    "authState": auth_manager.normalize_auth_state(DB.get("authState")),
                    "activeAlerts": error_engine.get_active_alerts(DB),
                })
            return

        if p == "/api/auth/open-browser":
            bound_port = getattr(self.server, "server_port", PORT) or PORT
            mode = str(body.get("mode") or "drive").strip()
            if mode not in ("login", "drive", "deploy", "switch"):
                self._send_json({"ok": False, "error": "وضع تأكيد غير صالح"}, 400)
                return
            if is_friend_distribution() and mode in ("drive", "deploy"):
                self._send_json({"ok": False, "error": "هذه الميزة متاحة لمالك النسخة فقط"}, 403)
                return
            job_id = str(body.get("jobId") or "").strip()[:80]
            with DB_LOCK:
                acc_uid = str((DB.get("settings") or {}).get("firebaseUid") or "")
            st_obj = auth_manager.create_oauth_state(mode=mode, job_id=job_id, account_uid=acc_uid)
            q_parts = [f"mode={mode}", f"state={urllib.parse.quote(st_obj['state'], safe='')}"]
            if job_id:
                q_parts.append(f"jobId={urllib.parse.quote(job_id, safe='')}")
            auth_url = f"http://localhost:{bound_port}/cloud-login?" + "&".join(q_parts)
            opened_res = auth_manager.open_local_auth_in_browser(auth_url, bound_port)
            self._send_json({
                "ok": True,
                "authUrl": auth_url,
                "state": st_obj["state"],
                "openedInSystemBrowser": bool(opened_res.get("openedInSystemBrowser")),
            })
            return

        if p == "/api/auth/drive-callback":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط"}, 403)
                return
            state_tok = str(body.get("state") or "").strip()
            job_id = str(body.get("jobId") or "").strip()[:80]
            canceled = bool(body.get("canceled", False))
            st_res = auth_manager.consume_oauth_state(state_tok, expected_mode="drive")
            if not st_res.get("ok"):
                self._send_json({"ok": False, "error": error_engine.make_error("authorization", st_res.get("error") or "رمز تحقق غير صالح", error_code="invalid_oauth_state")}, 400)
                return
            if not job_id:
                job_id = str(st_res.get("jobId") or "")
            if canceled:
                with DB_LOCK:
                    activity_engine.record_event(DB, "authorization", "google_drive", "permission_canceled", "ألغى المستخدم نافذة منح صلاحية Google Drive — تم الاحتفاظ بالملفات المعلّقة دون حذف.", severity="warning", operation_id=job_id)
                    save_db(DB, trigger_cloud=False)
                    q_sum = sync_queue_engine.summarize_queue(DB.get("syncQueue"))
                self._send_json({"ok": False, "canceled": True, "queueSummary": q_sum, "message": "تم إلغاء التأكيد مع الاحتفاظ بجميع الملفات في الانتظار."}, 200)
                return
            drive_tok = str(body.get("driveAccessToken") or "").strip()[:4096]
            with DB_LOCK:
                cur_uid = str((DB.get("settings") or {}).get("firebaseUid") or "").strip()
                st_uid = str(st_res.get("accountUid") or "").strip()
                if st_uid and cur_uid and st_uid != cur_uid:
                    self._send_json({"ok": False, "error": error_engine.make_error("authorization", "تغير الحساب النشط أثناء التأكيد — أعد المحاولة بالحساب الحالي.", error_code="account_mismatch")}, 409)
                    return
                ver_res = auth_manager.store_verified_drive_token(DB, drive_tok, expected_uid=cur_uid)
                resumed = 0
                if ver_res.get("ok"):
                    resumed = sync_queue_engine.resume_waiting_permission_jobs(DB, job_id=job_id)
                    activity_engine.record_event(
                        DB, "authorization", "google_drive", "permission_granted",
                        f"تم التحقق من صلاحية Google Drive (drive.file) بنجاح ✓ واستئناف {resumed} ملف في الطابور.",
                        severity="info", operation_id=job_id,
                    )
                else:
                    err_obj = ver_res.get("error")
                    if isinstance(err_obj, dict):
                        error_engine.upsert_alert(DB, "drive_missing_permission", err_obj)
                    activity_engine.record_event(
                        DB, "authorization", "google_drive", "permission_missing",
                        "لم تُمنح صلاحية Google Drive (drive.file) — بقيت الملفات محفوظة بانتظار الصلاحية.",
                        severity="warning", operation_id=job_id,
                    )
                save_db(DB, trigger_cloud=False)
                q_sum = sync_queue_engine.summarize_queue(DB.get("syncQueue"))
            if ver_res.get("ok") and resumed > 0:
                SYNC_QUEUE_EVENT.set()
            self._send_json({**ver_res, "resumedCount": resumed, "queueSummary": q_sum}, 200 if ver_res.get("ok") else 403)
            return

        if p == "/api/auth/switch-account":
            bound_port = getattr(self.server, "server_port", PORT) or PORT
            with DB_LOCK:
                auth_manager.prepare_account_switch(DB)
                activity_engine.record_event(DB, "authentication", "google_auth", "account_switch_started", "بدأ المستخدم تبديل حساب Google (تم مسح التوكنات المؤقتة بأمان).", severity="info", actor="user")
                save_db(DB, trigger_cloud=False)
            auth_url = f"http://localhost:{bound_port}/cloud-login?mode=switch"
            opened = auth_manager.open_local_auth_in_browser(auth_url, bound_port)
            self._send_json({"ok": True, "authUrl": auth_url, "openedInSystemBrowser": bool(opened.get("openedInSystemBrowser"))})
            return

        if p == "/api/alerts/dismiss":
            aid = str(body.get("alertId") or body.get("alertKey") or "").strip()
            with DB_LOCK:
                changed = error_engine.dismiss_alert(DB, aid)
                if changed:
                    save_db(DB, trigger_cloud=False)
                self._send_json({"ok": True, "alerts": error_engine.get_active_alerts(DB)})
            return

        # --- Durable Synchronization Queue API ---
        if p == "/api/sync/queue/start-drive":
            if is_friend_distribution():
                self._send_json({"ok": False, "error": "متاح لمالك النسخة فقط."}, 403)
                return
            course_id = str(body.get("courseId") or "").strip()[:80]
            bound_port = getattr(self.server, "server_port", PORT) or PORT
            with DB_LOCK:
                s = DB.get("settings") or {}
                uid_str = str(s.get("firebaseUid") or "")
                max_retries = int((DB.get("syncPrefs") or {}).get("maxRetries") or 4)
                has_perm = bool(auth_manager.get_cached_drive_token(uid_str))
                enq = sync_queue_engine.enqueue_drive_upload_job(
                    DB, FILES_DIR, account_uid=uid_str, course_id=course_id,
                    has_permission=has_perm, max_attempts=max_retries,
                )
                auth_url = ""
                if enq.get("needsPermission"):
                    st_obj = auth_manager.create_oauth_state(mode="drive", job_id=enq.get("jobId") or "", account_uid=uid_str)
                    auth_url = f"http://localhost:{bound_port}/cloud-login?mode=drive&state={urllib.parse.quote(st_obj['state'], safe='')}&jobId={urllib.parse.quote(enq.get('jobId') or '', safe='')}"
                    activity_engine.record_event(DB, "authorization", "google_drive", "upload_waiting_permission", f"تم تجهيز {enq.get('enqueuedCount')} ملفًا في الطابور بانتظار صلاحية Google Drive.", severity="warning", operation_id=enq.get("jobId") or "")
                elif enq.get("enqueuedCount", 0) > 0:
                    activity_engine.record_event(DB, "sync", "google_drive", "upload_job_started", f"بدأ رفع {enq.get('enqueuedCount')} ملفًا في الخلفية إلى Google Drive.", severity="info", operation_id=enq.get("jobId") or "")
                save_db(DB, trigger_cloud=False)
            if has_perm and enq.get("enqueuedCount", 0) > 0:
                SYNC_QUEUE_EVENT.set()
            self._send_json({**enq, "needsAuth": bool(enq.get("needsPermission")), "authUrl": auth_url})
            return

        if p == "/api/sync/queue/pause":
            with DB_LOCK:
                qs = sync_queue_engine.pause_queue(DB)
                activity_engine.record_event(DB, "sync", "google_drive", "queue_paused", "تم إيقاف طابور الرفع مؤقتاً بأمر المستخدم.", severity="info", actor="user")
                save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True, "queue": qs})
            return

        if p == "/api/sync/queue/resume":
            with DB_LOCK:
                qs = sync_queue_engine.resume_queue(DB)
                activity_engine.record_event(DB, "sync", "google_drive", "queue_resumed", "تم استئناف طابور الرفع.", severity="info", actor="user")
                save_db(DB, trigger_cloud=False)
            SYNC_QUEUE_EVENT.set()
            self._send_json({"ok": True, "queue": qs})
            return

        if p == "/api/sync/queue/retry-failed":
            with DB_LOCK:
                retried = sync_queue_engine.retry_failed_items(DB, job_id=str(body.get("jobId") or ""))
                qs = sync_queue_engine.summarize_queue(DB.get("syncQueue"))
                activity_engine.record_event(DB, "sync", "google_drive", "queue_retry", f"إعادة جدولة {retried} ملفًا فاشلًا أو معلّقًا.", severity="info", actor="user")
                save_db(DB, trigger_cloud=False)
            if retried > 0:
                SYNC_QUEUE_EVENT.set()
            self._send_json({"ok": True, "retried": retried, "queue": qs})
            return

        if p == "/api/sync/queue/cancel":
            with DB_LOCK:
                canceled = sync_queue_engine.cancel_job(DB, job_id=str(body.get("jobId") or ""))
                qs = sync_queue_engine.summarize_queue(DB.get("syncQueue"))
                activity_engine.record_event(DB, "sync", "google_drive", "queue_canceled", f"تم إلغاء {canceled} عملية في الطابور.", severity="warning", actor="user")
                save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True, "canceled": canceled, "queue": qs})
            return

        if p == "/api/sync/queue/clear-completed":
            with DB_LOCK:
                removed = sync_queue_engine.clear_completed_jobs(DB)
                qs = sync_queue_engine.summarize_queue(DB.get("syncQueue"))
                save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True, "removed": removed, "queue": qs})
            return

        # --- System Health Run & Safe Repairs ---
        if p == "/api/health/run":
            global LAST_HEALTH_RESULT
            verify_live = bool(body.get("verifyLiveAuth", True))
            with DB_LOCK:
                snap_uid = str((DB.get("settings") or {}).get("firebaseUid") or "")
                db_snap = copy.deepcopy(DB)
            res = health_engine.run_health_checks(
                db_snap, DB_PATH, FILES_DIR, BACKUPS_DIR,
                local_version=firebase_hosting_deploy.LOCAL_VERSION_INFO,
                web_version_check=refresh_web_version_check() if body.get("checkWeb") else (LAST_WEB_VERSION_CHECK or {}),
                extension_dir=EXTENSION_DIR,
                probe_network=True,
                verify_live_auth=verify_live,
            )
            LAST_HEALTH_RESULT = res
            with DB_LOCK:
                cur_uid = str((DB.get("settings") or {}).get("firebaseUid") or "")
                if cur_uid == snap_uid and "authState" in db_snap:
                    DB["authState"] = db_snap["authState"]
                save_db(DB, trigger_cloud=False)
            self._send_json(res)
            return

        if p == "/api/health/repair":
            repair_id = str(body.get("repairId") or "").strip()
            if repair_id == "repair_clean_orphans":
                with DB_LOCK:
                    r = cleanup_orphan_files(DB, FILES_DIR, max_age_days=1)
                    activity_engine.record_event(DB, "system", "system", "repair_clean_orphans", f"تنظيف الملفات اليتيمة: حذف {r.get('deletedCount', 0)} ملف.", severity="info", actor="user")
                    save_db(DB, trigger_cloud=False)
                self._send_json({"ok": True, "repairId": repair_id, "result": r})
                return
            if repair_id == "repair_retry_queue":
                with DB_LOCK:
                    n = sync_queue_engine.retry_failed_items(DB)
                    save_db(DB, trigger_cloud=False)
                if n > 0:
                    SYNC_QUEUE_EVENT.set()
                self._send_json({"ok": True, "repairId": repair_id, "retried": n})
                return
            if repair_id == "repair_verify_auth":
                with DB_LOCK:
                    r = auth_manager.verify_firebase_session(DB)
                    save_db(DB, trigger_cloud=False)
                self._send_json({"ok": True, "repairId": repair_id, "session": r})
                return
            if repair_id == "repair_create_backup":
                with DB_LOCK:
                    r = backup_engine.create_backup(DB, BACKUPS_DIR, reason="health_repair", portable=True)
                    activity_engine.record_event(DB, "backup", "backup", "backup_created", f"تم إنشاء نسخة احتياطية آمنة: {r.get('fileName')}", severity="info", actor="user")
                    save_db(DB, trigger_cloud=False)
                self._send_json({"ok": True, "repairId": repair_id, "backup": r})
                return
            self._send_json({"ok": False, "error": "إجراء الإصلاح غير مدعوم"}, 400)
            return

        # --- Safe Backup & Restore Manager ---
        if p == "/api/backup/create":
            reason = str(body.get("reason") or "manual").strip()[:24]
            with DB_LOCK:
                prefs = backup_engine.normalize_backup_prefs(DB.get("backupPrefs"))
                res = backup_engine.create_backup(DB, BACKUPS_DIR, reason=reason, portable=True, max_keep=prefs["maxKeep"])
                activity_engine.record_event(DB, "backup", "backup", "backup_created", f"تم إنشاء نسخة احتياطية يدوية ({res.get('fileName')}) مع تحقق SHA-256.", severity="info", actor="user")
                save_db(DB, trigger_cloud=False)
            self._send_json(res)
            return

        if p == "/api/backup/validate":
            file_name = str(body.get("fileName") or "").strip()
            incoming = body.get("data")
            if file_name and incoming is None:
                fpath = backup_engine.resolve_backup_file(BACKUPS_DIR, file_name)
                if not fpath:
                    self._send_json({"ok": False, "valid": False, "errors": ["ملف النسخة الاحتياطية غير موجود."]}, 404)
                    return
                try:
                    incoming = json.loads(fpath.read_text(encoding="utf-8"))
                except Exception:
                    self._send_json({"ok": False, "valid": False, "errors": ["ملف النسخة الاحتياطية تالف ولا يمكن قراءته."]}, 400)
                    return
            with DB_LOCK:
                val = backup_engine.validate_backup_payload(incoming, DB)
            val.pop("data", None)
            self._send_json(val, 200 if val.get("valid") else 400)
            return

        if p == "/api/backup/restore":
            file_name = str(body.get("fileName") or "").strip()
            incoming = body.get("data")
            if not body.get("confirmed"):
                self._send_json({"ok": False, "error": "يلزم تأكيد الاستعادة صراحة قبل استبدال البيانات."}, 400)
                return
            if file_name and incoming is None:
                fpath = backup_engine.resolve_backup_file(BACKUPS_DIR, file_name)
                if not fpath:
                    self._send_json({"ok": False, "error": "ملف النسخة الاحتياطية غير موجود."}, 404)
                    return
                try:
                    incoming = json.loads(fpath.read_text(encoding="utf-8"))
                except Exception:
                    self._send_json({"ok": False, "error": "ملف النسخة الاحتياطية تالف ولا يمكن قراءته."}, 400)
                    return
            with DB_LOCK:
                val = backup_engine.validate_backup_payload(incoming, DB)
                if not val.get("valid") or not isinstance(val.get("data"), dict):
                    self._send_json({"ok": False, "error": (val.get("errors") or ["نسخة غير صالحة"])[0], "errors": val.get("errors")}, 400)
                    return
                # Always take a pre-restore safety snapshot of current data first!
                safety = backup_engine.create_backup(DB, BACKUPS_DIR, reason="pre_restore", portable=False, max_keep=15)
                client_ip = str(self.client_address[0] if self.client_address else "local")
                ok_adm, _st, _err = _check_admin_auth(self.headers, {"settings": dict(DB.get("settings") or {})}, client_ip)
                data_in = copy.deepcopy(val["data"])
                secret_store.decrypt_db_secrets_inplace(data_in)
                restored = normalize_db(data_in)
                if not ok_adm:
                    restored["gradeSheets"] = list(DB.get("gradeSheets") or [])
                    restored["studio"] = admin_studio_engine.normalize_studio_state(DB.get("studio"))
                # Always preserve active credentials atomically (never pair Account A UID with Account B token!)
                cur_s = DB.get("settings") or {}
                rest_s = restored["settings"]
                rest_s["firebaseUid"] = str(cur_s.get("firebaseUid") or "")
                rest_s["firebaseEmail"] = str(cur_s.get("firebaseEmail") or "")
                for sk in ("geminiApiKey", "telegramBotToken", "firebaseRefreshToken", "syncToken", "adminPasscodeHash"):
                    rest_s[sk] = cur_s.get(sk, "")
                # Apply the same URL / color / attachment sanitizers as /api/backup/import
                if not is_valid_hosting_url(rest_s.get("firebaseHostingUrl") or ""):
                    rest_s["firebaseHostingUrl"] = ""
                for rtask in (restored.get("tasks") or []):
                    if isinstance(rtask, dict) and isinstance(rtask.get("attachments"), list):
                        rtask["attachments"] = _sanitize_attachments(rtask["attachments"])
                for crs in (restored.get("courses") or []):
                    if isinstance(crs, dict):
                        crs["color"] = sanitize_hex_color(crs.get("color") or "#5b6bf0")
                # Sanitize imported filesMeta against traversal
                safe_fm = {}
                for fk, fv in (restored.get("filesMeta") or {}).items():
                    if isinstance(fv, dict):
                        sn = str(fv.get("storedFileName") or "").strip()
                        if sn and Path(sn).name == sn and "/" not in sn and "\\" not in sn:
                            safe_fm[fk] = {**fv, "mirrorPath": ""}
                restored["filesMeta"] = safe_fm
                activity_engine.record_event(
                    restored, "backup", "backup", "backup_restored",
                    f"تمت استعادة النسخة الاحتياطية بأمان (نسخة أمان سابقة: {safety['fileName']}).",
                    severity="warning", actor="user",
                )
                DB.clear()
                DB.update(restored)
                SYNC_VERSION += 1
                save_db(DB)
            ensure_sync_token_and_extension()
            self._send_json({"ok": True, "safetyBackup": safety["fileName"]})
            return

        if p == "/api/cloud/open-mobile-folder":
            MOBILE_DIR.mkdir(parents=True, exist_ok=True)
            open_path_in_os(MOBILE_DIR)
            self._send_json({"ok": True, "path": str(MOBILE_DIR)})
            return

        # --- Windows Startup & Desktop Shortcut ---
        if p == "/api/files/cleanup-orphans":
            with DB_LOCK:
                res = cleanup_orphan_files(DB, FILES_DIR, max_age_days=0)
                if res.get("deletedCount", 0) > 0:
                    save_db(DB, trigger_cloud=False)
            self._send_json({"ok": True, **res})
            return

        # --- Persistent Google Drive File Storage Actions ---
        m_fcloud = re.match(r"^/api/files/(f_[a-f0-9]{12,24})/(verify-cloud|download-cloud|free-local|update-cloud-version|delete-cloud)$", p)
        if m_fcloud:
            fid, sub_act = m_fcloud.group(1), m_fcloud.group(2)
            with DB_LOCK:
                uid_str = str((DB.get("settings") or {}).get("firebaseUid") or "")
            drive_tok = auth_manager.get_cached_drive_token(uid_str)
            if sub_act == "delete-cloud":
                if is_friend_distribution():
                    self._send_json({"ok": False, "error": "متاح لمالك النسخة (الأدمن) فقط."}, 403)
                    return
                client_ip = str(self.client_address[0] if self.client_address else "local")
                with DB_LOCK:
                    db_snap = {"settings": dict(DB.get("settings") or {})}
                ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
                if not ok_adm:
                    self._send_json(err_body, st_code)
                    return
                if not body.get("confirmed"):
                    self._send_json({"ok": False, "error": "يلزم تأكيد الحذف السحابي صراحة."}, 400)
                    return
                if not drive_tok:
                    self._send_json({"ok": False, "needsAuth": True, "error": "يلزم منح صلاحية Google Drive لإتمام الحذف السحابي."}, 401)
                    return
                with DB_LOCK:
                    fm_rec = (DB.get("filesMeta") or {}).get(fid) or {}
                    did = str(fm_rec.get("driveFileId") or gdrive_catalog_mirror.extract_drive_file_id(str(fm_rec.get("driveUrl") or ""))).strip()
                if not did:
                    self._send_json({"ok": False, "error": "لا توجد نسخة سحابية لهذا الملف."}, 404)
                    return
                try:
                    gdrive_catalog_mirror.delete_drive_file_explicit(drive_tok, did)
                except Exception as exc:
                    err_info = error_engine.classify_exception(exc, operation="drive_delete")
                    self._send_json({"ok": False, "error": err_info["userMessage"]}, 502)
                    return
                with DB_LOCK:
                    if fid in (DB.get("filesMeta") or {}):
                        DB["filesMeta"][fid]["driveFileId"] = ""
                        DB["filesMeta"][fid]["driveUrl"] = ""
                        DB["filesMeta"][fid]["cloudAvailable"] = False
                        DB["filesMeta"][fid]["uploadStatus"] = "none"
                    s_dc = DB.setdefault("settings", {})
                    if isinstance(s_dc.get("driveCatalogFileMap"), dict):
                        s_dc["driveCatalogFileMap"].pop(fid, None)
                    if isinstance(s_dc.get("driveCatalogHashMap"), dict):
                        s_dc["driveCatalogHashMap"] = {k: v for k, v in s_dc["driveCatalogHashMap"].items() if did not in str(v)}
                    for c_dc in ((DB.get("catalog") or {}).get("courses") or []):
                        if isinstance(c_dc, dict):
                            for l_dc in (c_dc.get("lectures") or []):
                                if isinstance(l_dc, dict):
                                    for f_dc in (l_dc.get("files") or []):
                                        if isinstance(f_dc, dict) and (f_dc.get("driveFileId") == did or gdrive_catalog_mirror._extract_local_file_id(f_dc) == fid):
                                            f_dc.pop("driveFileId", None)
                                            f_dc["cloudAvailable"] = False
                    activity_engine.record_event(DB, "sync", "google_drive", "cloud_file_deleted", f"تم حذف النسخة السحابية للملف {fid} بأمر صريح من الأدمن.", severity="warning", actor="admin")
                    SYNC_VERSION += 1
                    save_db(DB)
                _trigger_public_catalog_push_async()
                _trigger_private_cloud_manifest_push_async()
                self._send_json({"ok": True, "deletedDriveFileId": did})
                return

            if not drive_tok:
                bound_port = getattr(self.server, "server_port", PORT) or PORT
                st_obj = auth_manager.create_oauth_state(mode="drive", account_uid=uid_str)
                auth_u = f"http://localhost:{bound_port}/cloud-login?mode=drive&state={urllib.parse.quote(st_obj['state'], safe='')}"
                self._send_json({"ok": False, "needsAuth": True, "authUrl": auth_u, "error": "يلزم تأكيد صلاحية Google Drive (drive.file) لتنفيذ هذا الإجراء."}, 401)
                return

            try:
                if sub_act == "verify-cloud":
                    with DB_LOCK:
                        fm_snap = dict((DB.get("filesMeta") or {}).get(fid) or {})
                        work = {"filesMeta": {fid: fm_snap}} if fm_snap else {"filesMeta": {}}
                    res = cloud_storage_engine.verify_single_cloud_file(work, fid, drive_tok)
                    with DB_LOCK:
                        if fid in (DB.get("filesMeta") or {}) and fid in work["filesMeta"]:
                            DB["filesMeta"][fid].update(work["filesMeta"][fid])
                            if work["filesMeta"][fid].get("driveFileId"):
                                cloud_storage_engine._sync_catalog_file_cloud_fields(
                                    DB, fid, work["filesMeta"][fid]["driveFileId"],
                                    cloud_available=bool(work["filesMeta"][fid].get("cloudAvailable")),
                                    verified_at=str(work["filesMeta"][fid].get("lastVerifiedAt") or ""),
                                )
                            save_db(DB, trigger_cloud=False)
                elif sub_act == "download-cloud":
                    with DB_LOCK:
                        fm_snap = dict((DB.get("filesMeta") or {}).get(fid) or {})
                        work = {"filesMeta": {fid: fm_snap}} if fm_snap else {"filesMeta": {}}
                    res = cloud_storage_engine.download_cloud_copy_to_local(work, fid, FILES_DIR, drive_tok)
                    if res.get("ok"):
                        with DB_LOCK:
                            if fid in (DB.get("filesMeta") or {}) and fid in work["filesMeta"]:
                                DB["filesMeta"][fid].update(work["filesMeta"][fid])
                            activity_engine.record_event(DB, "sync", "google_drive", "cloud_downloaded", f"تم تحميل نسخة محلية من Google Drive ({fid}).", severity="info", actor="user")
                            save_db(DB, trigger_cloud=False)
                elif sub_act == "free-local":
                    with DB_LOCK:
                        fm_snap = dict((DB.get("filesMeta") or {}).get(fid) or {})
                        work = {"filesMeta": {fid: fm_snap}} if fm_snap else {"filesMeta": {}}
                    res = cloud_storage_engine.free_local_storage(work, fid, FILES_DIR, drive_tok, confirmed=bool(body.get("confirmed")))
                    if res.get("ok") or res.get("mutated"):
                        with DB_LOCK:
                            if fid in (DB.get("filesMeta") or {}) and fid in work["filesMeta"]:
                                DB["filesMeta"][fid].update(work["filesMeta"][fid])
                            if res.get("ok"):
                                activity_engine.record_event(DB, "storage", "google_drive", "local_space_freed", f"تم تحرير مساحة محلية للملف {fid} مع إبقاء النسخة السحابية آمنة ✓.", severity="info", actor="user")
                            save_db(DB, trigger_cloud=False)
                else:  # update-cloud-version
                    mode = "overwrite" if str(body.get("mode") or "") == "overwrite" else "new_version"
                    if mode == "overwrite":
                        if not body.get("confirmed"):
                            self._send_json({"ok": False, "error": "يلزم تأكيد استبدال النسخة السحابية صراحة."}, 400)
                            return
                        client_ip = str(self.client_address[0] if self.client_address else "local")
                        with DB_LOCK:
                            db_snap = {"settings": dict(DB.get("settings") or {})}
                        ok_adm, st_code, err_body = _check_admin_auth(self.headers, db_snap, client_ip)
                        if not ok_adm:
                            self._send_json(err_body, st_code)
                            return
                    with DB_LOCK:
                        fm_snap = dict((DB.get("filesMeta") or {}).get(fid) or {})
                        s_snap = {
                            "driveShareMode": (DB.get("settings") or {}).get("driveShareMode", "anyone_with_link"),
                            "driveCatalogFolderId": (DB.get("settings") or {}).get("driveCatalogFolderId", ""),
                            "driveCatalogFileMap": dict((DB.get("settings") or {}).get("driveCatalogFileMap") or {}),
                            "driveCatalogHashMap": dict((DB.get("settings") or {}).get("driveCatalogHashMap") or {}),
                        }
                        work = {"filesMeta": {fid: fm_snap} if fm_snap else {}, "settings": s_snap, "catalog": {}}
                    res = cloud_storage_engine.update_cloud_version(work, fid, FILES_DIR, drive_tok, mode=mode)
                    if res.get("ok"):
                        with DB_LOCK:
                            if fid in (DB.get("filesMeta") or {}) and fid in work["filesMeta"]:
                                DB["filesMeta"][fid].update(work["filesMeta"][fid])
                            s_cur = DB.setdefault("settings", {})
                            s_cur["driveCatalogFileMap"] = work["settings"].get("driveCatalogFileMap", {})
                            s_cur["driveCatalogHashMap"] = work["settings"].get("driveCatalogHashMap", {})
                            cloud_storage_engine._sync_catalog_file_cloud_fields(
                                DB, fid, res["driveFileId"], cloud_available=True,
                                verified_at=str(work["filesMeta"].get(fid, {}).get("lastVerifiedAt") or ""),
                                drive_url=res["url"], sha256=str(work["filesMeta"].get(fid, {}).get("sha256") or ""),
                            )
                            activity_engine.record_event(DB, "sync", "google_drive", "cloud_version_updated", f"تم تحديث إصدار الملف {fid} على Google Drive ({mode}).", severity="info", actor="user")
                            SYNC_VERSION += 1
                            save_db(DB)
                        _trigger_public_catalog_push_async()
                        _trigger_private_cloud_manifest_push_async()
                self._send_json(res, 200 if res.get("ok") else 400)
            except Exception as exc:
                err_info = error_engine.classify_exception(exc, operation="drive_" + sub_act)
                self._send_json({"ok": False, "error": err_info["userMessage"], "errorInfo": err_info}, 502)
            return

        if p == "/api/cloud/manifest/push":
            with DB_LOCK:
                manifest = cloud_storage_engine.build_private_cloud_manifest(DB)
                fb_snap = {"settings": dict(DB.get("settings") or {})}
            res = cloud_backend.get_cloud_backend(fb_snap).push_private_cloud_manifest(fb_snap, manifest)
            if res.get("ok"):
                with DB_LOCK:
                    prev_mm = dict(DB.get("cloudManifestMeta") or {})
                    prev_mm.update({"lastPushedAt": res.get("updatedAt") or iso_now(), "fileCount": res.get("fileCount", 0)})
                    DB["cloudManifestMeta"] = prev_mm
                    activity_engine.record_event(DB, "sync", "google_drive", "manifest_pushed", f"تم حفظ بيان الكتالوج السحابي الخاص ({res.get('fileCount', 0)} ملف).", severity="info")
                    save_db(DB, trigger_cloud=False)
            self._send_json(res, 200 if res.get("ok") else 502)
            return

        if p == "/api/cloud/manifest/recover":
            with DB_LOCK:
                fb_snap = {"settings": dict(DB.get("settings") or {})}
            pulled = cloud_backend.get_cloud_backend(fb_snap).pull_private_cloud_manifest(fb_snap)
            if not pulled.get("ok"):
                self._send_json(pulled, 404 if pulled.get("notFound") else 502)
                return
            with DB_LOCK:
                merge_res = cloud_storage_engine.merge_recovered_cloud_manifest(DB, pulled["manifest"])
                if merge_res.get("ok"):
                    DB["cloudManifestMeta"] = {
                        **(DB.get("cloudManifestMeta") or {}),
                        "lastRecoveredAt": iso_now(),
                        "fileCount": len(pulled["manifest"].get("files") or []),
                    }
                    activity_engine.record_event(DB, "sync", "google_drive", "manifest_recovered", f"تمت استعادة {merge_res.get('filesRecovered', 0)} ملف و{merge_res.get('coursesAdded', 0)} مادة من البيان السحابي الخاص بدون المساس ببياناتك الشخصية.", severity="info", actor="user")
                    SYNC_VERSION += 1
                    save_db(DB)
            self._send_json(merge_res, 200 if merge_res.get("ok") else 400)
            return

        if p == "/api/course-grades":
            cid = str(body.get("courseId") or "").strip()
            title = str(body.get("title") or "").strip()[:120]
            try:
                earned = float(body.get("earned"))
                mx = float(body.get("max"))
            except Exception:
                self._send_json({"error": "أدخل أرقام درجات صحيحة"}, 400)
                return
            if not (math.isfinite(earned) and math.isfinite(mx)) or not title or mx <= 0 or earned < 0:
                self._send_json({"error": "تأكد من عنوان التقييم وأن الدرجة العظمى أكبر من صفر"}, 400)
                return
            now = iso_now()
            entry = {
                "id": safe_id("cg"),
                "courseId": cid,
                "title": title,
                "earned": round(earned, 2),
                "max": round(mx, 2),
                "createdAt": now,
                "updatedAt": now,
            }
            with DB_LOCK:
                DB.setdefault("courseGrades", []).append(entry)
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({"ok": True, "entry": entry})
            return

        if p.startswith("/api/course-grades/") and p.endswith("/delete"):
            gid = p.split("/")[3]
            now = iso_now()
            with DB_LOCK:
                DB["courseGrades"] = [g for g in (DB.get("courseGrades") or []) if g.get("id") != gid]
                DB.setdefault("deletedIds", {})[gid] = now
                SYNC_VERSION += 1
                save_db(DB)
            self._send_json({"ok": True})
            return

        if p == "/api/system/startup":
            enable = bool(body.get("enabled", False))
            try:
                status = set_startup_enabled(enable)
                self._send_json({"ok": True, "startupEnabled": status})
            except Exception:
                LOGGER.exception("ingest_synced_payload failed")
                self._send_json({"error": "تعذّر معالجة بيانات المزامنة."}, 500)
            return

        if p == "/api/system/shortcut":
            try:
                sc_path = create_desktop_shortcut()
                self._send_json({"ok": True, "path": sc_path})
            except Exception:
                LOGGER.exception("ingest_synced_payload failed")
                self._send_json({"error": "تعذّر معالجة بيانات المزامنة."}, 500)
            return

        if p == "/api/system/shutdown":
            self._send_json({"ok": True})
            threading.Thread(target=lambda: (time.sleep(0.2), os._exit(0)), daemon=True).start()
            return

        self._send_json({"error": "Not found"}, 404)


MAX_ONEDRIVE_FILE_BYTES = 40 * 1024 * 1024
MAX_ONEDRIVE_SCAN_BYTES = 300 * 1024 * 1024


def _import_onedrive_courses_into_catalog(mapped_courses: list, seen_fingerprints: dict, real_root: str = "") -> dict:
    """MASAR_ONEDRIVE_MATCH_V3: Matches university OneDrive/SharePoint folders to existing Masar courses, pulls PDFs/docs, isolates grade sheets, and merges into enrolled workspace."""
    global SYNC_VERSION
    to_import = []
    grade_candidates = []
    course_mappings = []
    pdfs_added = 0
    grades_added = 0
    courses_matched = 0
    courses_created = 0
    total_ingested_bytes = 0
    with DB_LOCK:
        auto_grades_on = DB.get("settings", {}).get("oneDriveAutoGrades", True) is not False
        cat_courses_snap = list((DB.get("catalog") or {}).get("courses") or [])
        local_courses_snap = list(DB.get("courses") or [])

    matcher = getattr(onedrive_watcher, "match_onedrive_course_to_existing", None)
    for c in (mapped_courses or []):
        raw_cname = str(c.get("name") or "OneDrive Materials")[:120]
        raw_folder = str(c.get("rawFolder") or raw_cname)[:160]
        matched_cat = matcher(raw_cname, cat_courses_snap) if callable(matcher) else None
        matched_loc = (matcher(raw_cname, local_courses_snap) if callable(matcher) else None) if not matched_cat else None
        resolved_obj = matched_cat or matched_loc
        resolved_name = str(resolved_obj.get("name") or raw_cname)[:120] if isinstance(resolved_obj, dict) else raw_cname
        resolved_id = str(resolved_obj.get("id") or "") if isinstance(resolved_obj, dict) else ""
        is_existing = isinstance(resolved_obj, dict)
        c_files = list(c.get("files") or [])
        if is_existing:
            courses_matched += 1
        elif c_files:
            courses_created += 1

        pdfs_in_course = 0
        grades_in_course = 0
        lectures = []
        for f in c_files:
            f_kind = str(f.get("fileKind") or "lecture")
            f_mime = str(f.get("mimeType") or "application/octet-stream")
            if f_mime == "application/pdf" and f_kind != "grade":
                pdfs_in_course += 1
            if f_kind == "grade":
                grades_in_course += 1
            if total_ingested_bytes >= MAX_ONEDRIVE_SCAN_BYTES:
                continue
            rel_key = str(f.get("relativePath") or "").lower()
            fp = f"{f.get('sizeBytes', 0)}:{f.get('mtimeMs', 0)}"
            if rel_key and seen_fingerprints.get(rel_key) == fp:
                continue
            abs_p = str(f.get("absolutePath") or "")
            saved_url = ""
            saved_name = str(f.get("fileName") or "file.pdf")[:160]
            saved_size = int(f.get("sizeBytes") or 0)
            saved_mime = f_mime
            if not abs_p:
                continue
            try:
                real_p = onedrive_watcher._strip_win_extended_prefix(os.path.realpath(abs_p))
                if real_root and not onedrive_watcher._is_within_root(real_p, real_root):
                    continue
                if not os.path.isfile(real_p):
                    continue
                with open(real_p, "rb") as fh:
                    raw = fh.read(MAX_ONEDRIVE_FILE_BYTES + 1)
                if not raw or len(raw) > MAX_ONEDRIVE_FILE_BYTES:
                    continue
                if total_ingested_bytes + len(raw) > MAX_ONEDRIVE_SCAN_BYTES:
                    continue
                if f_kind == "grade":
                    if rel_key:
                        seen_fingerprints[rel_key] = fp
                    if auto_grades_on:
                        grade_candidates.append((resolved_name, saved_name, raw))
                    continue
                b64 = base64.b64encode(raw).decode("ascii")
                ok_f, info_f = _save_uploaded_base64_file(saved_name, b64, save_now=False)
                if ok_f and isinstance(info_f, dict):
                    saved_url = f"/api/files/{info_f['id']}"
                    saved_size = int(info_f.get("sizeBytes") or len(raw))
                    saved_mime = str(info_f.get("mimeType") or saved_mime)
                    total_ingested_bytes += len(raw)
                    if saved_mime == "application/pdf":
                        pdfs_added += 1
            except OSError as exc:
                LOGGER.warning("OneDrive watcher failed to read %s: %s", saved_name, exc)
                continue
            if not saved_url:
                continue
            if rel_key:
                seen_fingerprints[rel_key] = fp
            lectures.append({
                "title": str(f.get("lectureTitle") or saved_name)[:200],
                "folder": str(f.get("folder") or "General")[:120],
                "notes": f"OneDrive Sync ({f.get('folder') or 'General'})",
                "files": [{"name": saved_name, "url": saved_url, "sizeBytes": saved_size, "mimeType": saved_mime}],
            })
        course_mappings.append({
            "folderName": raw_folder,
            "normalizedName": raw_cname,
            "matchedCourseName": resolved_name,
            "matchedCourseId": resolved_id,
            "isExisting": is_existing,
            "filesCount": len(c_files),
            "pdfsCount": pdfs_in_course,
            "gradesCount": grades_in_course,
        })
        if lectures:
            to_import.append({
                "name": resolved_name,
                "teamsChannel": str(c.get("teamsChannel") or raw_folder)[:120],
                "lectures": lectures,
            })

    parsed_grade_sheets = []
    for g_cname, g_fname, g_raw in grade_candidates:
        try:
            def_assess = os.path.splitext(g_fname)[0][:120]
            parsed_res = grades_engine.parse_grade_file(g_raw, g_fname, def_assess, 10)
            for sh in (parsed_res.get("sheets") or []):
                if sh.get("rows"):
                    parsed_grade_sheets.append((g_cname, sh))
        except Exception as gexc:
            LOGGER.warning("OneDrive auto-grade parse skipped for %s: %s", g_fname, gexc)

    with DB_LOCK:
        cat = DB.setdefault("catalog", catalog_engine.default_catalog())
        lec_added = 0
        if to_import:
            stats = catalog_engine.import_extension_courses_to_catalog(cat, to_import, default_published=True)
            lec_added = int(stats.get("lecturesAdded") or 0)
            try:
                _merge_enrolled_catalog_if_needed(DB)
            except Exception:
                pass
        if parsed_grade_sheets:
            now_g = iso_now()
            db_sheets = DB.setdefault("gradeSheets", [])
            for g_cname, raw_sh in parsed_grade_sheets:
                matched_c = matcher(g_cname, list(cat.get("courses") or [])) if callable(matcher) else None
                cid = str(matched_c.get("id") or "") if isinstance(matched_c, dict) else ""
                ccode = str(matched_c.get("code") or "") if isinstance(matched_c, dict) else ""
                try:
                    norm_sh = grades_engine.normalize_grade_sheet({
                        "courseId": cid,
                        "courseName": g_cname,
                        "courseCode": ccode,
                        "assessmentName": raw_sh.get("assessmentName") or "Grades",
                        "maxScore": raw_sh.get("maxScore") or 10,
                        "records": raw_sh.get("rows") or [],
                        "rejectDuplicates": False,
                        "allowOverMax": True,
                        "updatedAt": now_g,
                    }, now_g)
                except Exception:
                    norm_sh = None
                if not norm_sh or not norm_sh.get("records"):
                    continue
                existing = next((s for s in db_sheets if str(s.get("courseName") or "").strip().lower() == g_cname.strip().lower() and str(s.get("assessmentName") or "").strip().lower() == norm_sh["assessmentName"].lower()), None)
                if existing is not None:
                    merged_r = dict(existing.get("records") or {})
                    merged_r.update(norm_sh["records"])
                    existing["records"] = merged_r
                    existing["maxScore"] = norm_sh["maxScore"]
                    existing["updatedAt"] = now_g
                else:
                    db_sheets.append(norm_sh)
                grades_added += 1
        if to_import or grades_added:
            SYNC_VERSION += 1
            save_db(DB)
        return {
            "lecturesAdded": lec_added,
            "pdfsAdded": pdfs_added,
            "gradesAdded": grades_added,
            "coursesMatched": courses_matched,
            "coursesCreated": courses_created,
            "courseMappings": course_mappings,
            "catalogVersion": int(cat.get("version") or 1),
        }

ONEDRIVE_WATCHER = onedrive_watcher.OneDriveAutoWatcher(
    _import_onedrive_courses_into_catalog,
    forbidden_roots=[str(ROOT_DIR), str(DATA_DIR), str(FILES_DIR), str(PDFS_DIR), str(APP_DIR)],
)


def _merge_enrolled_catalog_if_needed(db: dict, target_course_id: str = "", force_enroll: bool = False):
    """Merges published catalog updates into already-enrolled student courses without enrolling unrelated courses."""
    enr = list(db.get("enrolledCourseIds") or [])
    cid = str(target_course_id or "").strip()
    if force_enroll and cid and cid not in enr:
        enr.append(cid)
        db["enrolledCourseIds"] = enr
        db["enrolledUpdatedAt"] = iso_now()
    if not enr:
        return None
    if cid and cid not in enr:
        return None
    cat = db.get("catalog")
    if not isinstance(cat, dict) or not (cat.get("courses") or []):
        return None
    return catalog_engine.merge_catalog_into_user_state(db, cat, enr)


def _trigger_public_catalog_push_async() -> None:
    """Best-effort background push of published-only catalog to active cloud backend."""
    if is_friend_distribution():
        return
    with DB_LOCK:
        s = DB.get("settings") or {}
        use_sb = cloud_backend.is_supabase_active(DB)
        if use_sb:
            if not (s.get("supabaseUid") and s.get("supabaseRefreshToken")):
                return
        elif not (s.get("firebaseUid") and s.get("firebaseRefreshToken") and (s.get("firebaseConfig") or {}).get("projectId")):
            return
        snap = {
            "settings": {
                "cloudProvider": cloud_backend.get_cloud_provider(DB),
                "firebaseConfig": dict(s.get("firebaseConfig") or {}),
                "firebaseUid": str(s.get("firebaseUid") or ""),
                "firebaseRefreshToken": str(s.get("firebaseRefreshToken") or ""),
                "supabaseConfig": dict(s.get("supabaseConfig") or {}),
                "supabaseUid": str(s.get("supabaseUid") or ""),
                "supabaseRefreshToken": str(s.get("supabaseRefreshToken") or ""),
            },
            "catalog": dict(DB.get("catalog") or {}),
        }

    def _run():
        try:
            res = cloud_backend.get_cloud_backend(snap).push_public_catalog(snap)
            if not res.get("ok") and not res.get("skipped"):
                LOGGER.warning("public/catalog push skipped/failed: %s", res.get("error"))
        except Exception:
            LOGGER.exception("public/catalog background push error")

    threading.Thread(target=_run, daemon=True).start()


def _trigger_student_grades_push_async(target_ids=None) -> None:
    """Best-effort background push of strictly isolated per-student grades to active cloud backend."""
    if is_friend_distribution():
        return
    with DB_LOCK:
        s = DB.get("settings") or {}
        use_sb = cloud_backend.is_supabase_active(DB)
        if use_sb:
            if not (s.get("supabaseUid") and s.get("supabaseRefreshToken")):
                return
        elif not (s.get("firebaseUid") and s.get("firebaseRefreshToken") and (s.get("firebaseConfig") or {}).get("projectId")):
            return
        if target_ids is None and not (DB.get("gradeSheets") or []):
            return
        snap = {
            "settings": {
                "cloudProvider": cloud_backend.get_cloud_provider(DB),
                "firebaseConfig": dict(s.get("firebaseConfig") or {}),
                "firebaseUid": str(s.get("firebaseUid") or ""),
                "firebaseRefreshToken": str(s.get("firebaseRefreshToken") or ""),
                "supabaseConfig": dict(s.get("supabaseConfig") or {}),
                "supabaseUid": str(s.get("supabaseUid") or ""),
                "supabaseRefreshToken": str(s.get("supabaseRefreshToken") or ""),
                "adminUids": list(s.get("adminUids") or []),
                "adminCloudUids": list(s.get("adminCloudUids") or []),
                "requireClaimCode": bool(s.get("requireClaimCode", False)),
                "courseGradeConfigs": dict(s.get("courseGradeConfigs") or {}),
                "assessmentCategories": dict(s.get("assessmentCategories") or {}),
                "anonymousStudentIds": list(s.get("anonymousStudentIds") or []),
                "leaderboardPeersHidden": bool(s.get("leaderboardPeersHidden", False)),
            },
            "gradeSheets": list(DB.get("gradeSheets") or []),
            "studentClaimCodes": dict(DB.get("studentClaimCodes") or {}),
            "courses": list(DB.get("courses") or []),
            "catalog": dict(DB.get("catalog") or {}),
        }
        t_ids = list(target_ids) if target_ids is not None else None

    def _run():
        try:
            backend = cloud_backend.get_cloud_backend(snap)
            res = backend.push_student_grades_to_cloud(snap, t_ids, include_leaderboard=True)
            if snap.get("studentClaimCodes"):
                with DB_LOCK:
                    cur = DB.setdefault("studentClaimCodes", {})
                    before = len(cur)
                    cur.update(snap["studentClaimCodes"])
                    if len(cur) != before:
                        save_db(DB, trigger_cloud=False)
            if not res.get("ok") and not res.get("skipped"):
                LOGGER.warning("student_grades push partial/failed: %s", res.get("error"))
        except Exception:
            LOGGER.exception("student_grades background push error")

    threading.Thread(target=_run, daemon=True).start()


def sync_queue_worker_loop():
    """
    Background worker that drains persistent Google Drive upload queue items,
    auto-resumes `waiting_for_network` items when internet returns, and runs
    scheduled automatic backups without blocking HTTP requests or the UI.
    """
    last_net_probe = 0.0
    last_auto_bk = 0.0
    while True:
        try:
            SYNC_QUEUE_EVENT.wait(timeout=15)
            SYNC_QUEUE_EVENT.clear()

            now = time.time()
            # 1. Auto-resume waiting_for_network items when online
            if now - last_net_probe >= 30:
                last_net_probe = now
                with DB_LOCK:
                    q_sum = sync_queue_engine.summarize_queue(DB.get("syncQueue"))
                    retry_net = bool((DB.get("syncPrefs") or {}).get("retryOnNetworkReturn", True))
                if retry_net and q_sum.get("waitingNetworkCount", 0) > 0:
                    if health_engine._default_internet_probe():
                        with DB_LOCK:
                            resumed = sync_queue_engine.resume_waiting_network_jobs(DB)
                            if resumed > 0:
                                activity_engine.record_event(DB, "sync", "google_drive", "network_recovered", f"عاد الإنترنت — استُؤنف رفع {resumed} ملف تلقائياً.", severity="info")
                                save_db(DB, trigger_cloud=False)

            # 2. Drain up to 8 queued items per cycle
            def _get_tok():
                with DB_LOCK:
                    uid_s = str((DB.get("settings") or {}).get("firebaseUid") or "")
                return auth_manager.get_cached_drive_token(uid_s)

            def _save():
                save_db(DB, trigger_cloud=False)

            def _on_cat_changed():
                with DB_LOCK:
                    admin_studio_engine.sync_catalog_urls_into_studio(DB)
                    _merge_enrolled_catalog_if_needed(DB)
                    global SYNC_VERSION
                    SYNC_VERSION += 1
                    save_db(DB)
                _trigger_public_catalog_push_async()
                _trigger_private_cloud_manifest_push_async()

            def _log(cat, integ, act, summary, sev="info", op_id="", details=None):
                with DB_LOCK:
                    activity_engine.record_event(DB, cat, integ, act, summary, severity=sev, operation_id=op_id, details=details)

            for _ in range(8):
                res = sync_queue_engine.process_one_item(
                    DB, DB_LOCK, FILES_DIR,
                    get_drive_token_fn=_get_tok,
                    save_db_fn=_save,
                    on_catalog_changed_fn=_on_cat_changed,
                    log_event_fn=_log,
                )
                if not res.get("processed"):
                    break
                if res.get("status") in ("waiting_for_permission", "waiting_for_network"):
                    break

            # 3. Periodic automatic backup check (every 10 min)
            if now - last_auto_bk >= 600:
                last_auto_bk = now
                with DB_LOCK:
                    bk_res = backup_engine.maybe_run_auto_backup(DB, BACKUPS_DIR)
                    if bk_res.get("ran"):
                        activity_engine.record_event(DB, "backup", "backup", "auto_backup_created", f"نسخة احتياطية تلقائية: {bk_res.get('fileName')}", severity="info")
                        save_db(DB, trigger_cloud=False)
        except Exception:
            LOGGER.exception("sync_queue_worker_loop error")
            time.sleep(10)


def _trigger_private_cloud_manifest_push_async() -> None:
    """Best-effort push of private recoverable cloud manifest to active cloud backend."""
    def _run():
        try:
            with DB_LOCK:
                s = DB.get("settings") or {}
                use_sb = cloud_backend.is_supabase_active(DB)
                if use_sb:
                    if not (s.get("supabaseUid") and s.get("supabaseRefreshToken")):
                        return
                elif not (s.get("firebaseUid") and s.get("firebaseRefreshToken") and (s.get("firebaseConfig") or {}).get("projectId")):
                    return
                manifest = cloud_storage_engine.build_private_cloud_manifest(DB)
                snap = {"settings": dict(s)}
            res = cloud_backend.get_cloud_backend(snap).push_private_cloud_manifest(snap, manifest)
            if res.get("ok"):
                with DB_LOCK:
                    prev_mm = dict(DB.get("cloudManifestMeta") or {})
                    prev_mm.update({"lastPushedAt": res.get("updatedAt") or iso_now(), "fileCount": res.get("fileCount", 0)})
                    DB["cloudManifestMeta"] = prev_mm
                    save_db(DB, trigger_cloud=False)
        except Exception:
            LOGGER.exception("private cloud manifest push error")
    threading.Thread(target=_run, daemon=True).start()


def studio_scheduler_loop():
    """Executes due persistent Admin Studio scheduled publications every 30s."""
    while True:
        time.sleep(30)
        try:
            fired = 0
            with DB_LOCK:
                if isinstance(DB.get("studio"), dict) and any(
                    isinstance(s, dict) and s.get("status") == "pending"
                    for s in (DB["studio"].get("schedules") or [])
                ):
                    fired = admin_studio_engine.process_due_schedules(DB)
                    if fired > 0:
                        _merge_enrolled_catalog_if_needed(DB)
                        global SYNC_VERSION
                        SYNC_VERSION += 1
                        save_db(DB)
            if fired > 0:
                _trigger_public_catalog_push_async()
        except Exception:
            LOGGER.exception("studio_scheduler_loop error")


def main():
    global SERVER_INSTANCE, SYNC_VERSION
    ensure_sync_token_and_extension()
    with DB_LOCK:
        dirty_startup = False
        deduped_courses, dedup_changed = firebase_sync._deduplicate_courses_by_catalog_id(
            DB.get("courses") or [], DB.get("tasks") or [], DB.get("deletedIds")
        )
        if dedup_changed:
            DB["courses"] = deduped_courses
            dirty_startup = True
        if DB.get("enrolledCourseIds") and not str(DB.get("enrolledUpdatedAt") or "").strip():
            DB["enrolledUpdatedAt"] = iso_now()
            dirty_startup = True
        if DB.get("enrolledCourseIds") and ((DB.get("catalog") or {}).get("courses") or []):
            teams_before = sum(1 for t in (DB.get("tasks") or []) if isinstance(t, dict) and t.get("source") == "teams")
            rec_stats = _merge_enrolled_catalog_if_needed(DB)
            teams_after = sum(1 for t in (DB.get("tasks") or []) if isinstance(t, dict) and t.get("source") == "teams")
            if teams_after != teams_before or (rec_stats and (int(rec_stats.get("coursesAdded") or 0) + int(rec_stats.get("itemsAdded") or 0) > 0)):
                dirty_startup = True
        if dirty_startup:
            SYNC_VERSION += 1
            save_db(DB, trigger_cloud=True)
        od_auto = bool(DB["settings"].get("oneDriveAutoSync"))
        od_path = str(DB["settings"].get("oneDriveWatchPath") or "").strip()
    if od_path:
        try:
            ONEDRIVE_WATCHER.configure(od_path, od_auto)
        except Exception:
            pass
    t = threading.Thread(target=reminder_worker_loop, daemon=True)
    t.start()
    tg_t = threading.Thread(target=telegram_polling_loop, daemon=True)
    tg_t.start()
    cloud_t = threading.Thread(target=cloud_sync_worker_loop, daemon=True)
    cloud_t.start()
    ver_t = threading.Thread(target=web_version_watcher_loop, daemon=True)
    ver_t.start()
    sched_t = threading.Thread(target=studio_scheduler_loop, daemon=True)
    sched_t.start()
    sq_t = threading.Thread(target=sync_queue_worker_loop, daemon=True)
    sq_t.start()
    SERVER_INSTANCE = ThreadingHTTPServer((HOST, PORT), MasarHandler)
    print(f"Masar Desktop Backend listening on http://{HOST}:{PORT}", flush=True)
    try:
        SERVER_INSTANCE.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        SERVER_INSTANCE.server_close()


if __name__ == "__main__":
    main()
