#!/usr/bin/env python3
"""
Masar Course Catalog, Delta Sync, Non-Destructive Merge, Extension Import,
and Admin Passcode/Token Security Engine (stdlib-only).

Zero sample data: default_catalog() starts empty.
"""

import datetime
import hashlib
import hmac
import mimetypes
import re
import secrets
import shutil
import time
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import sync_engine

COURSE_COLORS = (
    "#7751ce",
    "#2563eb",
    "#059669",
    "#d97706",
    "#dc2626",
    "#0891b2",
    "#be185d",
    "#4f46e5",
)

COURSE_ICONS = (
    "book",
    "computer",
    "code",
    "database",
    "cpu",
    "network",
    "sigma",
    "flask",
)

FORBIDDEN_KEYS = frozenset(("__proto__", "constructor", "prototype"))

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
SAFE_LOCAL_FILE_URL_RE = re.compile(r"^/api/files/(f_[a-f0-9]{12,24})$")
SAFE_LOCAL_FILE_ID_RE = re.compile(r"^f_[a-f0-9]{12,24}$")
SAFE_DRIVE_ID_RE = re.compile(r"^[A-Za-z0-9_\-]{6,128}$")
SCRYPT_HASH_RE = re.compile(r"^scrypt\$([0-9a-fA-F]{16,64})\$([0-9a-fA-F]{64})$")
COURSE_CODE_RE = re.compile(r"\b([A-Za-z]{2,5}\s?\d{2,4})\b")
CTRL_BIDI_RE = re.compile(r"[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]")
GENERAL_IMPORT_ALLOWED_EXTS = frozenset((
    ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif",
    ".mp4", ".webm",
    ".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls",
    ".csv", ".txt", ".zip",
))
GENERAL_IMPORT_MAX_FILE_BYTES = 250 * 1024 * 1024
GENERAL_IMPORT_MAX_FILES = 400
KNOWN_TEAMS_TOP_FOLDERS = frozenset((
    "general", "عامة", "class materials", "مواد الفئة", "recordings", "التسجيلات",
    "lectures", "محاضرات", "labs", "معامل", "sections", "سكاشن", "sheets", "شيتات",
))

ALLOWED_SCHEDULE_TYPES = frozenset(("exam", "quiz", "assignment", "project", "announcement"))
ALLOWED_PRIORITIES = frozenset(("low", "medium", "high"))

ADMIN_TOKEN_TTL_MS = 12 * 3600 * 1000
ADMIN_MIN_PASSWORD_LEN = 12
ADMIN_MAX_PASSWORD_LEN = 64
ADMIN_USERNAME_RE = re.compile(r"^[a-z0-9._\-]{3,32}$")
COMMON_WEAK_PASSWORDS = frozenset((
    "password1234", "password12345", "123456789012", "1234567890123",
    "qwerty123456", "qwertyuiop12", "admin1234567", "adminpassword",
    "masar1234567", "masaradmin12", "letmein12345", "welcome12345",
    "abc123456789", "000000000000", "111111111111", "iloveyou1234",
))
SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _safe_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


def _norm_text(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip().lower()


def _sanitize_hex_color(raw_color, default: str = "#7751ce") -> str:
    c = str(raw_color or "").strip()
    return c if HEX_COLOR_RE.match(c) else default


def _sanitize_url(raw_url) -> str:
    u = str(raw_url or "").strip()
    if not u:
        return ""
    if SAFE_LOCAL_FILE_URL_RE.match(u):
        return u
    try:
        parsed = urlparse(u)
        if (
            parsed.scheme in ("http", "https")
            and parsed.netloc
            and not parsed.username
            and not parsed.password
        ):
            return u[:1200]
    except Exception:
        pass
    return ""


def _parse_iso_ts(val: str) -> float:
    s = str(val or "").strip()
    if not s:
        return 0.0
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt.timestamp()
    except Exception:
        return 0.0


def _is_finite_num(val) -> bool:
    if isinstance(val, bool) or val is None:
        return False
    try:
        n = float(val)
        return n == n and abs(n) != float("inf")
    except (ValueError, TypeError):
        return False


def default_catalog() -> dict:
    """Returns an empty Course Catalog (zero sample data)."""
    return {
        "version": 1,
        "updatedAt": _iso_now(),
        "courses": [],
    }


def _safe_entity_id(raw_id, prefix: str) -> str:
    cand = str(raw_id or "").strip()[:80]
    if not cand or cand.lower() in FORBIDDEN_KEYS:
        return _safe_id(prefix)
    return cand


def extract_drive_file_id(raw_url) -> str:
    """Extracts Google Drive file ID from /file/d/{id}, /uc?id={id}, or /open?id={id}."""
    s = str(raw_url or "").strip()
    if not s:
        return ""
    try:
        p = urlparse(s)
        host = (p.hostname or "").lower()
        if host != "drive.google.com" and not host.endswith(".drive.google.com"):
            return ""
        m = re.search(r"/file/d/([A-Za-z0-9_\-]{6,128})", p.path or "")
        if m:
            return m.group(1)
        qs = parse_qs(p.query or "")
        vals = qs.get("id") or []
        if vals and SAFE_DRIVE_ID_RE.match(str(vals[0]).strip()):
            return str(vals[0]).strip()
    except Exception:
        pass
    return ""


def _url_rank(raw_url: str) -> int:
    u = str(raw_url or "").strip()
    if not u:
        return 0
    if extract_drive_file_id(u):
        return 4
    try:
        host = (urlparse(u).hostname or "").lower()
    except Exception:
        host = ""
    if (
        host in ("sharepoint.com", "sharepoint-df.com", "onedrive.live.com")
        or host.endswith((".sharepoint.com", ".sharepoint-df.com", ".onedrive.live.com"))
    ):
        return 3
    if u.lower().startswith(("https://", "http://")):
        return 2
    if SAFE_LOCAL_FILE_URL_RE.match(u):
        return 1
    return 0


def _norm_file_key(name: str) -> str:
    return re.sub(r"[\s_\-]+", "", str(name or "").strip().lower())


def _clean_ctrl(raw, max_len: int = 120) -> str:
    return CTRL_BIDI_RE.sub("", str(raw or "")).strip()[:max_len]


def _normalize_teams_folders(raw) -> list:
    if not isinstance(raw, list):
        return []
    out = []
    seen = set()
    for tf in raw[:200]:
        if isinstance(tf, str):
            tf_str, tf_path = sync_engine.normalize_folder_path(tf, None)
            mod_at = ""
            mod_by = ""
        elif isinstance(tf, dict):
            raw_fp = tf.get("path") if isinstance(tf.get("path"), list) else tf.get("folderPath")
            raw_folder = str(tf.get("folder") or (raw_fp if isinstance(raw_fp, str) else "") or "")
            tf_str, tf_path = sync_engine.normalize_folder_path(
                raw_folder,
                raw_fp if isinstance(raw_fp, list) else None,
            )
            mod_at = _clean_ctrl(tf.get("modifiedAt"), 80)
            mod_by = _clean_ctrl(tf.get("modifiedBy"), 120)
        else:
            continue
        if not tf_path:
            continue
        if tf_path[0].lower() in ("class materials", "مواد الفئة"):
            tf_path = ["General", *tf_path][:8]
            tf_str = " / ".join(tf_path)[:300]
        key = "/".join(tf_path).lower()
        if key in seen:
            continue
        seen.add(key)
        out.append({
            "folder": tf_str,
            "path": tf_path,
            "modifiedAt": mod_at,
            "modifiedBy": mod_by,
        })
    return out


def _merge_catalog_folder_list(existing, incoming) -> tuple:
    base = _normalize_teams_folders(existing)
    inc = _normalize_teams_folders(incoming)
    if not inc:
        return base, False
    by_key = {"/".join(f["path"]).lower(): dict(f) for f in base}
    order = ["/".join(f["path"]).lower() for f in base]
    changed = False
    for f in inc:
        k = "/".join(f["path"]).lower()
        if k in by_key:
            ex = by_key[k]
            if f["modifiedAt"] and not ex["modifiedAt"]:
                ex["modifiedAt"] = f["modifiedAt"]
                changed = True
            if f["modifiedBy"] and not ex["modifiedBy"]:
                ex["modifiedBy"] = f["modifiedBy"]
                changed = True
        elif len(order) < 200:
            by_key[k] = dict(f)
            order.append(k)
            changed = True
    return [by_key[k] for k in order], changed


def _merge_file_entries(existing_files: list, incoming_files: list) -> tuple:
    out = [dict(f) for f in (existing_files or []) if isinstance(f, dict)]
    by_name = {}
    by_url = {}
    for idx, f in enumerate(out):
        nk = _norm_file_key(f.get("name") or "")
        if nk:
            by_name[nk] = idx
        u = str(f.get("url") or "").strip()
        if u:
            by_url[u] = idx
    changed = False
    added = 0
    for nf in (incoming_files or []):
        if not isinstance(nf, dict):
            continue
        nk = _norm_file_key(nf.get("name") or "")
        nu = str(nf.get("url") or "").strip()
        hit = by_name.get(nk) if nk and nk in by_name else (by_url.get(nu) if nu and nu in by_url else None)
        if hit is not None:
            ex = out[hit]
            old_u = str(ex.get("url") or "").strip()
            if _url_rank(nu) > _url_rank(old_u):
                ex["url"] = nu
                if nu:
                    by_url[nu] = hit
                changed = True
            if nf.get("localFileId") and not ex.get("localFileId"):
                ex["localFileId"] = nf["localFileId"]
                changed = True
            if nf.get("driveFileId") and not ex.get("driveFileId"):
                ex["driveFileId"] = nf["driveFileId"]
                changed = True
            if extract_drive_file_id(ex.get("url") or "") and ex.get("pendingDriveUpload"):
                ex.pop("pendingDriveUpload", None)
                changed = True
            if int(nf.get("sizeBytes") or 0) > 0 and not int(ex.get("sizeBytes") or 0):
                ex["sizeBytes"] = int(nf["sizeBytes"])
                changed = True
            continue
        out.append(dict(nf))
        new_idx = len(out) - 1
        if nk:
            by_name[nk] = new_idx
        if nu:
            by_url[nu] = new_idx
        added += 1
        changed = True
    return out, changed, added


def _normalize_file(rf: dict, now_iso: str):
    if not isinstance(rf, dict):
        return None
    name = str(rf.get("name") or "").strip()[:160]
    if not name:
        return None
    safe_url = _sanitize_url(rf.get("url"))
    out = {
        "id": _safe_entity_id(rf.get("id"), "cat_pdf"),
        "name": name,
        "url": safe_url,
        "mimeType": str(rf.get("mimeType") or "application/pdf").strip()[:100],
        "sizeBytes": max(0, int(rf.get("sizeBytes") or 0)) if _is_finite_num(rf.get("sizeBytes")) else 0,
        "addedAt": str(rf.get("addedAt") or now_iso).strip()[:60],
        "published": bool(rf.get("published", True)),
    }
    raw_lfid = str(rf.get("localFileId") or "").strip()
    if not raw_lfid:
        m_loc = SAFE_LOCAL_FILE_URL_RE.match(safe_url)
        if m_loc:
            raw_lfid = m_loc.group(1)
    if SAFE_LOCAL_FILE_ID_RE.match(raw_lfid):
        out["localFileId"] = raw_lfid
    raw_did = str(rf.get("driveFileId") or "").strip() or extract_drive_file_id(safe_url)
    if SAFE_DRIVE_ID_RE.match(raw_did):
        out["driveFileId"] = raw_did
    if rf.get("pendingDriveUpload") and not out.get("driveFileId"):
        out["pendingDriveUpload"] = True
    if rf.get("source"):
        out["source"] = str(rf.get("source") or "").strip()[:60]
    raw_fp_f = rf.get("folderPath")
    raw_f_f = str(rf.get("folder") or (raw_fp_f if isinstance(raw_fp_f, str) else "") or "")
    f_str_f, f_path_f = sync_engine.normalize_folder_path(
        raw_f_f,
        raw_fp_f if isinstance(raw_fp_f, list) else None,
    )
    if f_path_f:
        if f_path_f[0].lower() in ("class materials", "مواد الفئة"):
            f_path_f = ["General", *f_path_f][:8]
            f_str_f = " / ".join(f_path_f)[:300]
        out["folder"] = f_str_f
        out["folderPath"] = f_path_f
    elif rf.get("folder"):
        out["folder"] = _clean_ctrl(rf.get("folder"), 300)
    if rf.get("modifiedAt"):
        out["modifiedAt"] = _clean_ctrl(rf.get("modifiedAt"), 80)
    if rf.get("modifiedBy"):
        out["modifiedBy"] = _clean_ctrl(rf.get("modifiedBy"), 120)
    ftype_f = sync_engine.sanitize_file_type(str(rf.get("fileType") or ""), name)
    if ftype_f:
        out["fileType"] = ftype_f
    if rf.get("studioItemId"):
        out["studioItemId"] = _safe_entity_id(rf.get("studioItemId"), "sl")
    if "cloudAvailable" in rf:
        out["cloudAvailable"] = bool(rf.get("cloudAvailable"))
    if rf.get("driveVerifiedAt"):
        out["driveVerifiedAt"] = _clean_ctrl(rf.get("driveVerifiedAt"), 60)
    if rf.get("driveFolderId") and SAFE_DRIVE_ID_RE.match(str(rf.get("driveFolderId") or "").strip()):
        out["driveFolderId"] = str(rf["driveFolderId"]).strip()
    if rf.get("driveFolderPath"):
        out["driveFolderPath"] = _clean_ctrl(rf.get("driveFolderPath"), 360)
    if rf.get("contentSha256") and re.fullmatch(r"[a-f0-9]{64}", str(rf.get("contentSha256") or "").strip().lower()):
        out["contentSha256"] = str(rf["contentSha256"]).strip().lower()
    return out


def _normalize_lecture(rl: dict, idx: int, now_iso: str):
    if not isinstance(rl, dict):
        return None
    title = str(rl.get("title") or "").strip()[:200]
    if not title:
        return None
    raw_files = rl.get("files") if isinstance(rl.get("files"), list) else []
    files = []
    for rf in raw_files[:12]:
        nf = _normalize_file(rf, now_iso)
        if nf is not None:
            files.append(nf)
    raw_num = rl.get("number")
    number = int(raw_num) if _is_finite_num(raw_num) and int(raw_num) >= 1 else idx + 1
    out = {
        "id": _safe_entity_id(rl.get("id"), "cat_lec"),
        "title": title,
        "number": number,
        "notes": str(rl.get("notes") or "").strip()[:2000],
        "files": files,
        "published": bool(rl.get("published", True)),
        "updatedAt": str(rl.get("updatedAt") or now_iso).strip()[:60],
    }
    for extra_k, max_len in (("type", 40), ("instructor", 120)):
        if rl.get(extra_k):
            out[extra_k] = str(rl.get(extra_k) or "").strip()[:max_len]
    raw_fp_l = rl.get("folderPath")
    raw_f_l = str(rl.get("folder") or (raw_fp_l if isinstance(raw_fp_l, str) else "") or "")
    f_str, f_path = sync_engine.normalize_folder_path(
        raw_f_l,
        raw_fp_l if isinstance(raw_fp_l, list) else None,
    )
    if f_path:
        if f_path[0].lower() in ("class materials", "مواد الفئة"):
            f_path = ["General", *f_path][:8]
            f_str = " / ".join(f_path)[:300]
        out["folder"] = f_str
        out["folderPath"] = f_path
    elif rl.get("folder"):
        out["folder"] = _clean_ctrl(rl.get("folder"), 300)
    raw_src = str(rl.get("source") or "").strip().lower()
    if raw_src:
        out["source"] = sync_engine.normalize_source_id("", raw_src)
    elif out.get("folder") or out.get("folderPath"):
        out["source"] = "teams"
    if rl.get("modifiedAt"):
        out["modifiedAt"] = _clean_ctrl(rl.get("modifiedAt"), 80)
    if rl.get("modifiedBy"):
        out["modifiedBy"] = _clean_ctrl(rl.get("modifiedBy"), 120)
    first_fname = files[0]["name"] if files else ""
    ftype = sync_engine.sanitize_file_type(str(rl.get("fileType") or ""), first_fname)
    if ftype:
        out["fileType"] = ftype
    if "pinned" in rl:
        out["pinned"] = bool(rl.get("pinned"))
    return out


def _normalize_schedule_item(rs: dict, now_iso: str):
    if not isinstance(rs, dict):
        return None
    title = str(rs.get("title") or "").strip()[:200]
    if not title:
        return None
    s_type = str(rs.get("type") or "assignment").strip().lower()
    if s_type not in ALLOWED_SCHEDULE_TYPES:
        s_type = "assignment"
    prio = str(rs.get("priority") or "medium").strip().lower()
    if prio not in ALLOWED_PRIORITIES:
        prio = "medium"
    out = {
        "id": _safe_entity_id(rs.get("id"), "cat_sch"),
        "title": title,
        "type": s_type,
        "dueAt": str(rs.get("dueAt") or "").strip()[:60],
        "location": str(rs.get("location") or "").strip()[:200],
        "notes": str(rs.get("notes") or "").strip()[:2000],
        "priority": prio,
        "published": bool(rs.get("published", True)),
        "updatedAt": str(rs.get("updatedAt") or now_iso).strip()[:60],
    }
    for extra_k, max_len in (("date", 16), ("endDate", 16), ("time", 12)):
        if rs.get(extra_k):
            out[extra_k] = str(rs.get(extra_k) or "").strip()[:max_len]
    return out


_PERSONAL_EXAM_SEG_RE = re.compile(
    r"^(?:رقم\s*المقعد|المقعد|مقعد|القاعة|قاعة|المدرج|مدرج|اللجنة|لجنة|المعمل|معمل|الغرفة|غرفة|الدور|الطابق|"
    r"seat(?:\s*(?:no\.?|number|#))?|room|hall|lab|committee|floor)\s*(?:[:：\-]|\s+\S|$)",
    re.IGNORECASE,
)
_BUILDING_PREFIX_RE = re.compile(r"^(المبنى|مبنى|building|bldg)\s*[:：]\s*(.+)$", re.IGNORECASE)
_BUILDING_DETAIL_TAIL_RE = re.compile(
    r"\s*[-–—,/·]\s*(?:(?:first|second|third|fourth|fifth|ground|\d+(?:st|nd|rd|th)?)\s+floor|"
    r"floor\s*[-–—:#]?\s*\w*|room\b|hall\b|lab\b|auditorium\b|theat(?:re|er)\b|seat\b|committee\b|"
    r"الدور\b|الطابق\b|قاعة\b|مدرج\b|معمل\b|لجنة\b|غرفة\b|مقعد\b).*$",
    re.IGNORECASE,
)
_INLINE_SEAT_RE = re.compile(
    r"(?:\s*[|·\-–—,]?\s*(?:رقم\s*المقعد|المقعد|seat(?:\s*(?:no\.?|number|#))?)\s*[:：#]?\s*[A-Za-z0-9\-]+)",
    re.IGNORECASE,
)
_HAS_PERSONAL_EXAM_MARKER_RE = re.compile(r"رقم\s*المقعد|القاعة\s*[:：]|seatnumber|seat\s*(?:no\.?|number|#)\s*[:：]?", re.IGNORECASE)


def _extract_building_only(raw_val: str) -> str:
    txt = str(raw_val or "").strip()
    if not txt:
        return ""
    kept_parts = []
    for seg in txt.split("|"):
        s = seg.strip()
        if not s:
            continue
        if _PERSONAL_EXAM_SEG_RE.match(s):
            continue
        m_b = _BUILDING_PREFIX_RE.match(s)
        if m_b:
            s = m_b.group(2).strip()
        s = _INLINE_SEAT_RE.sub("", s).strip()
        s = _BUILDING_DETAIL_TAIL_RE.sub("", s).strip(" -–—,/·|:")
        if not s or _PERSONAL_EXAM_SEG_RE.match(s):
            continue
        kept_parts.append(s)
    return " | ".join(kept_parts).strip()[:200]


def sanitize_public_schedule_item(item: dict) -> dict:
    """
    Returns a student-safe copy of a catalog schedule item with personal exam
    seat/room/hall/floor details removed, keeping only the Building name, date,
    time, term, and course code. Never mutates `item`.
    """
    if not isinstance(item, dict):
        return item
    out = dict(item)
    had_seat_key = "seatNumber" in out
    out.pop("seatNumber", None)
    s_type = str(out.get("type") or "").strip().lower()
    raw_loc = str(out.get("location") or "")
    raw_notes = str(out.get("notes") or "")
    should_strip = (
        s_type == "exam"
        or had_seat_key
        or bool(_HAS_PERSONAL_EXAM_MARKER_RE.search(raw_loc))
        or bool(_HAS_PERSONAL_EXAM_MARKER_RE.search(raw_notes))
    )
    if not should_strip:
        return out

    out["location"] = _extract_building_only(raw_loc)
    new_lines = []
    for line in raw_notes.splitlines():
        kept_segs = []
        for seg in line.split("|"):
            s = seg.strip()
            if not s:
                continue
            if _PERSONAL_EXAM_SEG_RE.match(s):
                continue
            m_b = _BUILDING_PREFIX_RE.match(s)
            if m_b:
                bldg_only = _extract_building_only(m_b.group(2))
                if bldg_only:
                    kept_segs.append(f"{m_b.group(1)}: {bldg_only}")
                continue
            cleaned = _INLINE_SEAT_RE.sub("", s).strip()
            if cleaned:
                kept_segs.append(cleaned)
        if kept_segs:
            new_lines.append(" | ".join(kept_segs))
    out["notes"] = "\n".join(new_lines).strip()[:2000]
    return out


_SCRAPER_NOISE_NAME_RE = re.compile(r"^the\s+message\s+has\s+(?:an|\d+)\s+attachments?\.", re.IGNORECASE)
_EXT_TEAMS_HOSTS = ("teams.cloud.microsoft", "teams.microsoft.com", "sharepoint.com", "onedrive.live.com")


def _norm_dedup_file_key(raw_name: str) -> str:
    s = str(raw_name or "").strip()
    s = _SCRAPER_NOISE_NAME_RE.sub("", s).strip()
    parts = s.split()
    if len(parts) >= 2 and len(parts) % 2 == 0:
        half = len(parts) // 2
        if " ".join(parts[:half]).lower() == " ".join(parts[half:]).lower():
            s = " ".join(parts[:half])
    return re.sub(r"[\s_\-]+", "", s.lower())


def _is_drive_file_entry(f: dict) -> bool:
    if not isinstance(f, dict):
        return False
    if str(f.get("driveFileId") or "").strip():
        return True
    u = str(f.get("url") or "").strip()
    if not u.startswith(("http://", "https://")):
        return False
    try:
        h = (urlparse(u).hostname or "").lower()
    except Exception:
        return False
    return h in ("drive.google.com", "docs.google.com") or h.endswith(".drive.google.com")


def _is_teams_or_sp_only_entry(f: dict) -> bool:
    if not isinstance(f, dict):
        return False
    if _is_drive_file_entry(f) or str(f.get("localFileId") or "").strip():
        return False
    u = str(f.get("url") or "").strip()
    if not u.startswith(("http://", "https://")):
        return False
    try:
        h = (urlparse(u).hostname or "").lower()
    except Exception:
        return False
    return any(h == dom or h.endswith("." + dom) for dom in _EXT_TEAMS_HOSTS)


def cleanup_duplicate_teams_links(courses: list) -> list:
    """
    Removes scraper-noise Teams attachments (`The message has [N] attachment(s).`)
    and ghost Teams/SharePoint-only duplicates whenever a verified Google Drive copy
    for the same normalized filename exists inside the same course.
    Files that do NOT yet have a Drive copy (e.g. pending SharePoint PDFs) are preserved.
    """
    cleaned_courses = []
    for c in courses:
        if not isinstance(c, dict):
            continue
        lecs = c.get("lectures") if isinstance(c.get("lectures"), list) else []
        drive_keys = set()
        for lec in lecs:
            if not isinstance(lec, dict):
                continue
            for f in (lec.get("files") or []):
                if _is_drive_file_entry(f):
                    nk = _norm_dedup_file_key(str(f.get("name") or ""))
                    if nk:
                        drive_keys.add(nk)
        new_lecs = []
        for lec in lecs:
            if not isinstance(lec, dict):
                continue
            orig_files = lec.get("files") if isinstance(lec.get("files"), list) else []
            kept_files = []
            removed_any = False
            for f in orig_files:
                fname = str((f or {}).get("name") or "").strip() if isinstance(f, dict) else ""
                if _is_teams_or_sp_only_entry(f) and (
                    _SCRAPER_NOISE_NAME_RE.match(fname)
                    or (_norm_dedup_file_key(fname) in drive_keys)
                ):
                    removed_any = True
                    continue
                kept_files.append(f)
            if orig_files and not kept_files:
                if removed_any or _SCRAPER_NOISE_NAME_RE.match(str(lec.get("title") or "").strip()):
                    continue
            if len(kept_files) != len(orig_files):
                lec = dict(lec)
                lec["files"] = kept_files
            new_lecs.append(lec)
        if len(new_lecs) != len(lecs):
            c = dict(c)
            c["lectures"] = new_lecs
        cleaned_courses.append(c)
    return cleaned_courses


def normalize_catalog(raw) -> dict:
    """Sanitizes a catalog dict while preserving empty courses list (zero sample data)."""
    now_iso = _iso_now()
    if not isinstance(raw, dict):
        return default_catalog()
    raw_courses = raw.get("courses") if isinstance(raw.get("courses"), list) else []
    courses = []
    for rc in raw_courses[:80]:
        if not isinstance(rc, dict):
            continue
        cid = str(rc.get("id") or _safe_id("cat")).strip()[:64]
        name = str(rc.get("name") or "").strip()[:120]
        if not cid or not name or cid.lower() in FORBIDDEN_KEYS:
            continue
        raw_lectures = rc.get("lectures") if isinstance(rc.get("lectures"), list) else []
        lectures = []
        for idx, rl in enumerate(raw_lectures[:80]):
            nl = _normalize_lecture(rl, idx, now_iso)
            if nl is not None:
                lectures.append(nl)
        raw_sched = rc.get("schedule") if isinstance(rc.get("schedule"), list) else []
        schedule = []
        for rs in raw_sched[:60]:
            ns = _normalize_schedule_item(rs, now_iso)
            if ns is not None:
                schedule.append(ns)
        raw_ver = rc.get("version")
        c_ver = max(1, int(raw_ver)) if _is_finite_num(raw_ver) else 1
        idx_c = len(courses)
        courses.append({
            "id": cid,
            "code": str(rc.get("code") or "").strip().upper()[:24],
            "name": name,
            "instructor": str(rc.get("instructor") or "").strip()[:120],
            "department": str(rc.get("department") or "").strip()[:120],
            "color": _sanitize_hex_color(rc.get("color"), COURSE_COLORS[idx_c % len(COURSE_COLORS)]),
            "icon": str(rc.get("icon") or COURSE_ICONS[idx_c % len(COURSE_ICONS)]).strip()[:40],
            "teamsChannel": str(rc.get("teamsChannel") or "").strip()[:120],
            "whatsappGroup": str(rc.get("whatsappGroup") or "").strip()[:120],
            "scheduleSummary": str(rc.get("scheduleSummary") or "").strip()[:240],
            "teamsFolders": _normalize_teams_folders(rc.get("teamsFolders")),
            "published": bool(rc.get("published", True)),
            "version": c_ver,
            "updatedAt": str(rc.get("updatedAt") or now_iso).strip()[:60],
            "lectures": lectures,
            "schedule": schedule,
        })

    courses = cleanup_duplicate_teams_links(courses)
    raw_cat_ver = raw.get("version")
    cat_ver = max(1, int(raw_cat_ver)) if _is_finite_num(raw_cat_ver) else 1
    return {
        "version": cat_ver,
        "updatedAt": str(raw.get("updatedAt") or now_iso).strip()[:60],
        "courses": courses,
    }


def normalize_enrolled_course_ids(raw) -> list:
    if not isinstance(raw, list):
        return []
    out = []
    seen = set()
    for item in raw[:100]:
        cid = str(item or "").strip()[:64]
        if not cid or cid.lower() in FORBIDDEN_KEYS or cid in seen:
            continue
        seen.add(cid)
        out.append(cid)
    return out


def compute_catalog_delta(local_course_versions: dict, catalog: dict, enrolled_course_ids: list) -> dict:
    """Computes which enrolled courses have a newer version in the central catalog."""
    cat = catalog if isinstance(catalog, dict) else default_catalog()
    loc_vers = local_course_versions if isinstance(local_course_versions, dict) else {}
    enrolled_set = set(normalize_enrolled_course_ids(enrolled_course_ids))
    changed_ids = []
    for course in cat.get("courses") or []:
        cid = str(course.get("id") or "")
        if cid not in enrolled_set:
            continue
        local_ver_raw = loc_vers.get(cid, 0)
        local_ver = int(local_ver_raw) if _is_finite_num(local_ver_raw) else 0
        remote_ver = int(course.get("version") or 1) if _is_finite_num(course.get("version")) else 1
        if remote_ver > local_ver:
            changed_ids.append(cid)
    return {
        "needsUpdate": len(changed_ids) > 0,
        "changedCourseIds": changed_ids,
        "catalogVersion": int(cat.get("version") or 1),
        "updatedAt": str(cat.get("updatedAt") or _iso_now()),
    }


def _find_or_create_user_course(db: dict, cat_course: dict, sem_id: str, now_iso: str) -> tuple:
    courses = db.setdefault("courses", [])
    cat_id = cat_course["id"]
    cat_code = _norm_text(cat_course.get("code"))
    cat_name = _norm_text(cat_course.get("name"))
    user_course = None
    for c in courses:
        if not isinstance(c, dict):
            continue
        if (
            c.get("catalogCourseId") == cat_id
            or (cat_code and _norm_text(c.get("code")) == cat_code)
            or (cat_name and _norm_text(c.get("name")) == cat_name)
        ):
            user_course = c
            break
    if user_course is None:
        idx = len(courses)
        user_course = {
            "id": _safe_id("crs"),
            "semesterId": sem_id,
            "name": cat_course["name"],
            "code": cat_course.get("code") or "",
            "color": cat_course.get("color") or COURSE_COLORS[idx % len(COURSE_COLORS)],
            "icon": cat_course.get("icon") or COURSE_ICONS[idx % len(COURSE_ICONS)],
            "teamsChannel": cat_course.get("teamsChannel") or "",
            "whatsappGroup": cat_course.get("whatsappGroup") or "",
            "teamsFolders": _normalize_teams_folders(cat_course.get("teamsFolders")),
            "catalogCourseId": cat_id,
            "catalogVersion": int(cat_course.get("version") or 1),
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }
        courses.append(user_course)
        return user_course, True
    user_course["catalogCourseId"] = cat_id
    user_course["catalogVersion"] = int(cat_course.get("version") or 1)
    if cat_course.get("teamsFolders"):
        merged_tfs, _ = _merge_catalog_folder_list(user_course.get("teamsFolders"), cat_course.get("teamsFolders"))
        user_course["teamsFolders"] = merged_tfs
    if not user_course.get("teamsChannel") and cat_course.get("teamsChannel"):
        user_course["teamsChannel"] = cat_course["teamsChannel"]
    if not user_course.get("whatsappGroup") and cat_course.get("whatsappGroup"):
        user_course["whatsappGroup"] = cat_course["whatsappGroup"]
    user_course["updatedAt"] = now_iso
    return user_course, False


def _merge_lecture(tasks: list, user_course: dict, cat_course: dict, lec: dict, sem_id: str, now_iso: str) -> str:
    lec_id = lec.get("id") or ""
    lec_folder, lec_folder_path = sync_engine.normalize_folder_path(
        str(lec.get("folder") or ""),
        lec.get("folderPath") if isinstance(lec.get("folderPath"), list) else None,
    )
    if lec_folder_path and lec_folder_path[0].lower() in ("class materials", "مواد الفئة"):
        lec_folder_path = ["General", *lec_folder_path][:8]
        lec_folder = " / ".join(lec_folder_path)[:300]
    lec_source = str(lec.get("source") or "").strip().lower()
    if not lec_source:
        def _is_teams_or_drive_file(fobj) -> bool:
            if not isinstance(fobj, dict):
                return False
            if fobj.get("driveFileId") or fobj.get("localFileId"):
                return True
            u = str(fobj.get("url") or "").strip().lower()
            if not u:
                return False
            try:
                h = (urlparse(u).hostname or "").lower()
            except Exception:
                return False
            return (
                h in ("teams.cloud.microsoft", "teams.microsoft.com", "sharepoint.com", "onedrive.live.com", "drive.google.com", "docs.google.com")
                or h.endswith((".sharepoint.com", ".onedrive.live.com", ".drive.google.com"))
            )
        has_teams_signal = bool(
            lec_folder
            or lec_folder_path
            or cat_course.get("teamsFolders")
            or user_course.get("teamsFolders")
            or cat_course.get("teamsChannel")
            or any(_is_teams_or_drive_file(f) for f in (lec.get("files") or []))
        )
        lec_source = "teams" if has_teams_signal else "manual"
    lec_source_type = "teams" if lec_source == "teams" else "catalog"
    lec_mod_at = _clean_ctrl(lec.get("modifiedAt"), 80)
    lec_mod_by = _clean_ctrl(lec.get("modifiedBy") or cat_course.get("instructor") or "", 120)

    cat_atts = []
    for f in (lec.get("files") or []):
        f_url = str(f.get("url") or "").strip()
        att_o = {
            "id": f.get("id") or _safe_id("att"),
            "name": f.get("name") or "file.pdf",
            "originalUrl": f_url,
            "mimeType": f.get("mimeType") or "application/pdf",
            "sizeBytes": int(f.get("sizeBytes") or 0),
        }
        if f.get("localFileId") and SAFE_LOCAL_FILE_ID_RE.match(str(f["localFileId"])):
            att_o["localFileId"] = str(f["localFileId"])
        did = str(f.get("driveFileId") or extract_drive_file_id(f_url) or "").strip()
        if did and SAFE_DRIVE_ID_RE.match(did):
            att_o["driveFileId"] = did
        if f.get("pendingDriveUpload") and not did:
            att_o["pendingDriveUpload"] = True
        ft_a = sync_engine.sanitize_file_type(str(f.get("fileType") or ""), att_o["name"])
        if ft_a:
            att_o["fileType"] = ft_a
        if f.get("source"):
            att_o["source"] = sync_engine.normalize_source_id("", str(f.get("source") or ""))
        if f.get("folder"):
            att_o["folder"] = _clean_ctrl(f.get("folder"), 300)
        if isinstance(f.get("folderPath"), list) and f.get("folderPath"):
            att_o["folderPath"] = list(f["folderPath"])[:8]
        if f.get("modifiedAt"):
            att_o["modifiedAt"] = _clean_ctrl(f.get("modifiedAt"), 80)
        if f.get("modifiedBy"):
            att_o["modifiedBy"] = _clean_ctrl(f.get("modifiedBy"), 120)
        cat_atts.append(att_o)

    first_att_name = cat_atts[0]["name"] if cat_atts else ""
    lec_file_type = sync_engine.sanitize_file_type(str(lec.get("fileType") or ""), first_att_name)

    existing = None
    for t in tasks:
        if not isinstance(t, dict):
            continue
        if (lec_id and t.get("catalogItemId") == lec_id) or (
            t.get("courseId") == user_course["id"]
            and t.get("type") == "material"
            and t.get("title") == lec.get("title")
        ):
            existing = t
            break

    def _merge_atts_upgrade(ex_atts: list, in_atts: list):
        by_name = {}
        for idx_a, a in enumerate(ex_atts):
            if isinstance(a, dict):
                nk = _norm_file_key(a.get("name") or "")
                if nk:
                    by_name[nk] = idx_a
        for na in in_atts:
            nk = _norm_file_key(na.get("name") or "")
            if nk and nk in by_name:
                ex_a = ex_atts[by_name[nk]]
                if _url_rank(na.get("originalUrl") or "") > _url_rank(ex_a.get("originalUrl") or ""):
                    ex_a["originalUrl"] = na["originalUrl"]
                if na.get("localFileId") and not ex_a.get("localFileId"):
                    ex_a["localFileId"] = na["localFileId"]
                if na.get("driveFileId") and not ex_a.get("driveFileId"):
                    ex_a["driveFileId"] = na["driveFileId"]
                if extract_drive_file_id(ex_a.get("originalUrl") or ""):
                    ex_a.pop("pendingDriveUpload", None)
                if int(na.get("sizeBytes") or 0) > 0 and not int(ex_a.get("sizeBytes") or 0):
                    ex_a["sizeBytes"] = int(na["sizeBytes"])
            else:
                ex_atts.append(na)
                if nk:
                    by_name[nk] = len(ex_atts) - 1

    if existing is not None:
        existing["catalogCourseId"] = cat_course["id"]
        existing["catalogItemId"] = lec_id
        existing["title"] = lec.get("title") or existing.get("title") or ""
        if lec.get("notes") and not existing.get("notes"):
            existing["notes"] = lec["notes"]
        if lec_source and (not existing.get("source") or existing.get("source") == "manual" or lec_source == "teams"):
            existing["source"] = lec_source
        if lec_source == "teams" and existing.get("sourceType") in ("", None, "catalog"):
            existing["sourceType"] = "teams"
        if lec_folder_path:
            ex_f_str, ex_f_path = sync_engine.normalize_folder_path(
                str(existing.get("folder") or ""),
                existing.get("folderPath") if isinstance(existing.get("folderPath"), list) else None,
            )
            if not ex_f_path or len(lec_folder_path) >= len(ex_f_path) or ex_f_str.lower() == "general":
                existing["folder"] = lec_folder
                existing["folderPath"] = lec_folder_path
        if lec_mod_at:
            existing["modifiedAt"] = lec_mod_at
        if lec_mod_by and not existing.get("modifiedBy"):
            existing["modifiedBy"] = lec_mod_by
        if lec_file_type and not existing.get("fileType"):
            existing["fileType"] = lec_file_type
        atts = existing.setdefault("attachments", [])
        _merge_atts_upgrade(atts, cat_atts)
        existing["updatedAt"] = now_iso
        return "updated"

    src_name = (
        f"{cat_course.get('name')} · Shared/{lec_folder}"
        if (lec_source == "teams" and lec_folder)
        else f"كتالوج {cat_course.get('code') or cat_course.get('name')}"
    )
    tasks.append({
        "id": _safe_id("tsk"),
        "semesterId": user_course.get("semesterId") or sem_id,
        "courseId": user_course["id"],
        "title": lec.get("title") or "",
        "author": lec_mod_by or cat_course.get("instructor") or "كتالوج مسار",
        "type": "material",
        "status": "todo",
        "priority": "low",
        "dueAt": "",
        "location": "",
        "seatNumber": "",
        "reviewed": False,
        "notes": lec.get("notes") or "",
        "originalMessage": "",
        "source": lec_source,
        "sourceType": lec_source_type,
        "sourceName": src_name,
        "folder": lec_folder,
        "folderPath": lec_folder_path,
        "modifiedAt": lec_mod_at,
        "modifiedBy": lec_mod_by,
        "fileType": lec_file_type,
        "whatsappGroup": cat_course.get("whatsappGroup") or "",
        "externalMessageId": f"catalog:{lec_id}",
        "catalogCourseId": cat_course["id"],
        "catalogItemId": lec_id,
        "sources": [{"sourceType": lec_source_type, "sourceName": src_name, "capturedAt": now_iso}],
        "requirements": [],
        "attachments": cat_atts,
        "studyBlocks": [],
        "estimatedMinutes": 60,
        "snoozedUntil": "",
        "sentReminderKeys": [],
        "completedAt": "",
        "createdAt": now_iso,
        "updatedAt": now_iso,
    })
    return "added"


def _merge_schedule_item(
    tasks: list,
    user_course: dict,
    cat_course: dict,
    item: dict,
    sem_id: str,
    free_slots: list,
    now_iso: str,
    generate_blocks_fn=None,
) -> str:
    item_id = item.get("id") or ""
    existing = next((t for t in tasks if isinstance(t, dict) and item_id and t.get("catalogItemId") == item_id), None)
    if existing is not None:
        existing["title"] = item.get("title") or existing.get("title") or ""
        if user_course.get("id"):
            existing["courseId"] = user_course["id"]
        if cat_course.get("id"):
            existing["catalogCourseId"] = cat_course["id"]
        if item.get("type"):
            existing["type"] = item["type"]
        if item.get("location"):
            existing["location"] = item["location"]
        if item.get("notes") and not existing.get("notes"):
            existing["notes"] = item["notes"]
        new_due = str(item.get("dueAt") or "").strip()
        old_due = str(existing.get("dueAt") or "").strip()
        if new_due and new_due != old_due:
            if old_due:
                hist = existing.setdefault("deadlineHistory", [])
                hist.append({
                    "previousDueAt": old_due,
                    "newDueAt": new_due,
                    "changedAt": now_iso,
                    "sourceName": "تحديث كتالوج مسار",
                })
            existing["dueAt"] = new_due
            if existing.get("status") != "done" and callable(generate_blocks_fn):
                existing["studyBlocks"] = generate_blocks_fn(existing, free_slots)
        existing["updatedAt"] = now_iso
        return "updated"

    # MASAR_NOISE_AND_MIDSEM_V1
    raw_t = str(item.get("title") or "").strip()
    if not raw_t or len(raw_t) < 3 or raw_t.lower() in ("general", "files", "class materials", "recordings", "ok", "thanks", "done", "test", "untitled", "\u062a\u0645\u0627\u0645", "\u0634\u0643\u0631\u0627", "\u0634\u0643\u0631\u0627\u064b", "\u0627\u0644\u0633\u0644\u0627\u0645 \u0639\u0644\u064a\u0643\u0645", "\u062d\u0627\u0636\u0631"):
        return "skipped_noise"
    due_raw = str(item.get("dueAt") or "").strip()
    is_past_due = False
    if due_raw:
        due_ts = _parse_iso_ts(due_raw)
        now_ts = _parse_iso_ts(now_iso)
        if due_ts > 0 and now_ts > 0 and due_ts < now_ts:
            is_past_due = True

    item_type = item.get("type") or "assignment"
    prio = item.get("priority") or ("high" if item_type in ("exam", "quiz") else "medium")
    src_name = f"كتالوج {cat_course.get('code') or cat_course.get('name')}"
    new_task = {
        "id": _safe_id("tsk"),
        "semesterId": user_course.get("semesterId") or sem_id,
        "courseId": user_course["id"],
        "title": item.get("title") or "",
        "author": cat_course.get("instructor") or "كتالوج مسار",
        "type": item_type,
        "status": "done" if is_past_due else "todo",
        "priority": prio,
        "dueAt": item.get("dueAt") or "",
        "location": item.get("location") or "",
        "seatNumber": "",
        "reviewed": False,
        "notes": item.get("notes") or "",
        "originalMessage": "",
        "sourceType": "catalog",
        "sourceName": src_name,
        "whatsappGroup": cat_course.get("whatsappGroup") or "",
        "externalMessageId": f"catalog:{item_id}",
        "catalogCourseId": cat_course["id"],
        "catalogItemId": item_id,
        "sources": [{"sourceType": "catalog", "sourceName": src_name, "capturedAt": now_iso}],
        "requirements": [],
        "attachments": [],
        "deadlineHistory": [],
        "studyBlocks": [],
        "estimatedMinutes": 240 if item_type == "exam" else 120,
        "snoozedUntil": "",
        "sentReminderKeys": [],
        "completedAt": now_iso if is_past_due else "",
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }
    if new_task["dueAt"] and not is_past_due and callable(generate_blocks_fn):
        new_task["studyBlocks"] = generate_blocks_fn(new_task, free_slots)
    tasks.append(new_task)
    return "added"


def merge_catalog_into_user_state(
    db: dict,
    catalog: dict,
    enrolled_course_ids: list,
    generate_blocks_fn=None,
) -> dict:
    """
    Non-destructively merges enrolled catalog courses, lectures, PDFs, and schedules
    into db. NEVER overwrites personal progress (reviewed, status, completedAt,
    studyNotes, courseGrades, or user-created tasks/attachments).
    """
    now_iso = _iso_now()
    settings = db.get("settings") or {}
    semesters = db.get("semesters") or []
    default_sem = semesters[0]["id"] if semesters and isinstance(semesters[0], dict) else "sem_current"
    sem_id = settings.get("activeSemesterId") or default_sem
    free_slots = settings.get("freeSlots") or []

    prev_enrolled = set(normalize_enrolled_course_ids(db.get("enrolledCourseIds")))
    clean_enrolled = normalize_enrolled_course_ids(enrolled_course_ids)
    enrolled_set = set(clean_enrolled)
    db["enrolledCourseIds"] = clean_enrolled

    catalog_by_id = {
        c["id"]: c
        for c in ((catalog or {}).get("courses") or [])
        if isinstance(c, dict) and c.get("id")
    }
    unenrolled_cat_ids = (prev_enrolled | set(catalog_by_id.keys())) - enrolled_set
    unenrolled_course_id_hints = {f"crs_cat_{cid}" for cid in unenrolled_cat_ids}

    deleted_ids = db.get("deletedIds")
    if not isinstance(deleted_ids, dict):
        deleted_ids = {}
        db["deletedIds"] = deleted_ids

    courses_list = db.setdefault("courses", [])
    removed_course_ids = set()
    kept_courses = []
    courses_removed = 0
    for c in courses_list:
        if not isinstance(c, dict):
            continue
        cid_val = str(c.get("id") or "")
        cat_ref = str(c.get("catalogCourseId") or "")
        if (cat_ref and cat_ref in unenrolled_cat_ids) or (cid_val in unenrolled_course_id_hints):
            if cid_val:
                removed_course_ids.add(cid_val)
                deleted_ids[cid_val] = now_iso
            courses_removed += 1
        else:
            kept_courses.append(c)
    db["courses"] = kept_courses

    tasks = db.setdefault("tasks", [])
    kept_tasks = []
    items_removed = 0
    for t in tasks:
        if not isinstance(t, dict):
            continue
        tid_val = str(t.get("id") or "")
        t_cat_ref = str(t.get("catalogCourseId") or "")
        t_cid = str(t.get("courseId") or "")
        if (t_cat_ref and t_cat_ref in unenrolled_cat_ids) or (t_cid and t_cid in removed_course_ids):
            if tid_val:
                deleted_ids[tid_val] = now_iso
            items_removed += 1
        else:
            kept_tasks.append(t)
    db["tasks"] = kept_tasks
    tasks = db["tasks"]

    courses_added = 0
    courses_updated = 0
    items_added = 0
    items_updated = 0

    for cat_id in clean_enrolled:
        cat_course = catalog_by_id.get(cat_id)
        if not cat_course:
            continue
        user_course, created = _find_or_create_user_course(db, cat_course, sem_id, now_iso)
        if user_course.get("id"):
            deleted_ids.pop(str(user_course["id"]), None)
        if created:
            courses_added += 1
        else:
            courses_updated += 1

        for lec in cat_course.get("lectures") or []:
            if not isinstance(lec, dict) or lec.get("published") is False:
                continue
            pub_lec = dict(lec)
            pub_lec["files"] = [
                f for f in (lec.get("files") or [])
                if isinstance(f, dict) and f.get("published") is not False
            ]
            res = _merge_lecture(tasks, user_course, cat_course, pub_lec, sem_id, now_iso)
            lec_id = str(pub_lec.get("id") or "")
            if lec_id:
                deleted_ids.pop(f"tsk_cat_{lec_id}", None)
                for mt in tasks:
                    if isinstance(mt, dict) and mt.get("catalogItemId") == lec_id and mt.get("id"):
                        deleted_ids.pop(str(mt["id"]), None)
            if res == "added":
                items_added += 1
            else:
                items_updated += 1

        for item in cat_course.get("schedule") or []:
            if not isinstance(item, dict) or item.get("published") is False:
                continue
            res = _merge_schedule_item(
                tasks, user_course, cat_course, item, sem_id, free_slots, now_iso, generate_blocks_fn
            )
            if res == "skipped_overdue":
                continue
            sch_id = str(item.get("id") or "")
            if sch_id:
                deleted_ids.pop(f"tsk_cat_{sch_id}", None)
                for mt in tasks:
                    if isinstance(mt, dict) and mt.get("catalogItemId") == sch_id and mt.get("id"):
                        deleted_ids.pop(str(mt["id"]), None)
            if res == "added":
                items_added += 1
            elif res == "updated":
                items_updated += 1

    if courses_removed > 0 or items_removed > 0 or prev_enrolled != enrolled_set:
        db.setdefault("settings", {})["updatedAt"] = now_iso

    return {
        "coursesAdded": courses_added,
        "coursesUpdated": courses_updated,
        "coursesRemoved": courses_removed,
        "itemsAdded": items_added,
        "itemsUpdated": items_updated,
        "itemsRemoved": items_removed,
        "totalEnrolled": len(clean_enrolled),
    }


def merge_catalog_objects(local_catalog, cloud_catalog) -> tuple:
    """
    Merges two catalog objects, preferring higher version, then newer updatedAt.
    Returns (merged_catalog, pulled_bool, local_newer_bool).
    """
    loc = normalize_catalog(local_catalog)
    cld = normalize_catalog(cloud_catalog) if isinstance(cloud_catalog, dict) else None
    if cld is None:
        return loc, False, bool(loc.get("courses"))

    loc_has = bool(loc.get("courses"))
    cld_has = bool(cld.get("courses"))
    if loc_has and not cld_has:
        return loc, False, True
    if cld_has and not loc_has:
        return cld, True, False

    loc_ver = int(loc.get("version") or 1)
    cld_ver = int(cld.get("version") or 1)
    if cld_ver > loc_ver:
        return cld, True, False
    if loc_ver > cld_ver:
        return loc, False, True

    loc_ts = _parse_iso_ts(loc.get("updatedAt") or "")
    cld_ts = _parse_iso_ts(cld.get("updatedAt") or "")
    if cld_ts > loc_ts + 0.5:
        return cld, True, False
    if loc_ts > cld_ts + 0.5:
        return loc, False, True
    return loc, False, False


def _match_catalog_course(courses: list, raw_name: str, code: str):
    n_name = _norm_text(raw_name)
    n_code = _norm_text(code)
    for c in courses:
        if (
            _norm_text(c.get("name")) == n_name
            or (n_code and _norm_text(c.get("code")) == n_code)
            or (c.get("teamsChannel") and _norm_text(c.get("teamsChannel")) == n_name)
        ):
            return c
    return None


def import_extension_courses_to_catalog(
    catalog: dict,
    incoming_courses: list,
    default_published: bool = True,
) -> dict:
    """
    Idempotently imports courses/lectures/files pulled by the browser extension into catalog.
    Mutates catalog in place and bumps version only on change.
    """
    now_iso = _iso_now()
    courses = catalog.setdefault("courses", [])
    courses_created = 0
    courses_updated = 0
    lectures_added = 0
    pdfs_added = 0
    catalog_mutated = False

    for raw_course in (incoming_courses or [])[:40]:
        if not isinstance(raw_course, dict):
            continue
        raw_name = str(raw_course.get("name") or "").strip()[:120]
        if not raw_name:
            continue
        raw_code = str(raw_course.get("code") or "").strip().upper()[:24]
        match = COURSE_CODE_RE.search(raw_name)
        code = raw_code or (re.sub(r"\s+", "", match.group(1)).upper() if match else "")

        target = _match_catalog_course(courses, raw_name, code)
        course_created_now = False
        course_changed = False

        if target is None:
            idx = len(courses)
            slug = (
                f"cat_{re.sub(r'[^a-z0-9]+', '', code.lower())}_{secrets.token_hex(2)}"
                if code
                else _safe_id("cat")
            )
            target = {
                "id": slug,
                "code": code or f"CRS{100 + idx}",
                "name": raw_name,
                "instructor": "",
                "department": "مزامنة من إضافة Teams",
                "color": COURSE_COLORS[idx % len(COURSE_COLORS)],
                "icon": COURSE_ICONS[idx % len(COURSE_ICONS)],
                "teamsChannel": str(raw_course.get("teamsChannel") or raw_name).strip()[:120],
                "whatsappGroup": "",
                "scheduleSummary": "",
                "teamsFolders": _normalize_teams_folders(raw_course.get("teamsFolders")),
                "published": bool(default_published),
                "version": 1,
                "updatedAt": now_iso,
                "lectures": [],
                "schedule": [],
            }
            courses.append(target)
            courses_created += 1
            course_created_now = True
            course_changed = True
        elif raw_course.get("teamsFolders"):
            merged_tfs, tfs_ch = _merge_catalog_folder_list(target.get("teamsFolders"), raw_course.get("teamsFolders"))
            if tfs_ch:
                target["teamsFolders"] = merged_tfs
                course_changed = True

        target_lectures = target.setdefault("lectures", [])
        for raw_lec in (raw_course.get("lectures") or [])[:120]:
            if not isinstance(raw_lec, dict):
                continue
            lec_title = str(raw_lec.get("title") or "").strip()[:200]
            if not lec_title:
                continue
            incoming_files = []
            for rf in (raw_lec.get("files") or [])[:10]:
                if not isinstance(rf, dict):
                    continue
                fname = str(rf.get("name") or "").strip()[:160]
                if not fname:
                    continue
                safe_u = _sanitize_url(rf.get("url"))
                if not safe_u:
                    continue
                default_mime = "application/pdf" if fname.lower().endswith(".pdf") else "application/octet-stream"
                f_entry = {
                    "id": _safe_id("cat_pdf"),
                    "name": fname,
                    "url": safe_u,
                    "mimeType": str(rf.get("mimeType") or default_mime).strip()[:100],
                    "sizeBytes": max(0, int(rf.get("sizeBytes") or 0)) if _is_finite_num(rf.get("sizeBytes")) else 0,
                    "addedAt": now_iso,
                }
                did = extract_drive_file_id(safe_u)
                if did:
                    f_entry["driveFileId"] = did
                incoming_files.append(f_entry)

            f_str, f_path = sync_engine.normalize_folder_path(
                str(raw_lec.get("folder") or ""),
                raw_lec.get("folderPath") if isinstance(raw_lec.get("folderPath"), list) else None,
            )
            if f_path and f_path[0].lower() in ("class materials", "مواد الفئة"):
                f_path = ["General", *f_path][:8]
                f_str = " / ".join(f_path)[:300]
            lec_src = str(raw_lec.get("source") or ("teams" if f_path else "")).strip().lower()
            lec_mod_at = _clean_ctrl(raw_lec.get("modifiedAt"), 80)
            lec_mod_by = _clean_ctrl(raw_lec.get("modifiedBy"), 120)
            first_fn = incoming_files[0]["name"] if incoming_files else ""
            lec_ftype = sync_engine.sanitize_file_type(str(raw_lec.get("fileType") or ""), first_fn)

            existing_lec = next(
                (l for l in target_lectures if _norm_text(l.get("title")) == _norm_text(lec_title)),
                None,
            )
            if existing_lec is not None:
                merged_f, f_ch, f_add = _merge_file_entries(existing_lec.get("files") or [], incoming_files)
                lec_changed = f_ch
                if f_ch:
                    existing_lec["files"] = merged_f
                    pdfs_added += f_add
                    course_changed = True
                if f_path and (not existing_lec.get("folderPath") or len(f_path) > len(existing_lec.get("folderPath") or [])):
                    existing_lec["folder"] = f_str
                    existing_lec["folderPath"] = f_path
                    lec_changed = True
                    course_changed = True
                if lec_src and not existing_lec.get("source"):
                    existing_lec["source"] = lec_src
                    lec_changed = True
                    course_changed = True
                if lec_mod_at and not existing_lec.get("modifiedAt"):
                    existing_lec["modifiedAt"] = lec_mod_at
                    lec_changed = True
                if lec_mod_by and not existing_lec.get("modifiedBy"):
                    existing_lec["modifiedBy"] = lec_mod_by
                    lec_changed = True
                if lec_ftype and not existing_lec.get("fileType"):
                    existing_lec["fileType"] = lec_ftype
                    lec_changed = True
                if lec_changed:
                    existing_lec["updatedAt"] = now_iso
            else:
                notes = str(raw_lec.get("notes") or (f"المجلد: {f_str}" if f_str else "")).strip()[:1000]
                new_lec = {
                    "id": _safe_id("cat_lec"),
                    "number": len(target_lectures) + 1,
                    "title": lec_title,
                    "notes": notes,
                    "files": incoming_files,
                    "updatedAt": now_iso,
                }
                if f_str:
                    new_lec["folder"] = f_str
                    new_lec["folderPath"] = f_path
                if lec_src:
                    new_lec["source"] = lec_src
                if lec_mod_at:
                    new_lec["modifiedAt"] = lec_mod_at
                if lec_mod_by:
                    new_lec["modifiedBy"] = lec_mod_by
                if lec_ftype:
                    new_lec["fileType"] = lec_ftype
                target_lectures.append(new_lec)
                lectures_added += 1
                pdfs_added += len(incoming_files)
                course_changed = True

        if course_changed:
            if not course_created_now:
                target["version"] = int(target.get("version") or 1) + 1
                courses_updated += 1
            target["updatedAt"] = now_iso
            catalog_mutated = True

    if catalog_mutated:
        catalog["version"] = int(catalog.get("version") or 1) + 1
        catalog["updatedAt"] = now_iso

    return {
        "coursesCreated": courses_created,
        "coursesUpdated": courses_updated,
        "lecturesAdded": lectures_added,
        "pdfsAdded": pdfs_added,
        "catalogVersion": int(catalog.get("version") or 1),
    }


def _match_catalog_for_user_course(courses: list, user_course: dict):
    cat_id = str(user_course.get("catalogCourseId") or "").strip()
    if cat_id:
        found = next((c for c in courses if c.get("id") == cat_id), None)
        if found is not None:
            return found
    return _match_catalog_course(courses, user_course.get("name") or "", user_course.get("code") or "")


def _attachment_to_catalog_file(att: dict, now_iso: str):
    if not isinstance(att, dict):
        return None
    name = str(att.get("name") or "").strip()[:160]
    if not name:
        return None
    raw_lfid = str(att.get("localFileId") or "").strip()
    local_fid = raw_lfid if SAFE_LOCAL_FILE_ID_RE.match(raw_lfid) else ""
    orig_u = _sanitize_url(att.get("originalUrl"))
    did = str(att.get("driveFileId") or extract_drive_file_id(orig_u) or "").strip()
    if did and orig_u:
        safe_u = orig_u
    elif local_fid:
        safe_u = f"/api/files/{local_fid}"
    else:
        safe_u = orig_u
    if not safe_u:
        return None
    default_mime = "application/pdf" if name.lower().endswith(".pdf") else "application/octet-stream"
    out = {
        "id": _safe_id("cat_pdf"),
        "name": name,
        "url": safe_u,
        "mimeType": str(att.get("mimeType") or default_mime).strip()[:100],
        "sizeBytes": max(0, int(att.get("sizeBytes") or 0)) if _is_finite_num(att.get("sizeBytes")) else 0,
        "addedAt": now_iso,
    }
    if local_fid:
        out["localFileId"] = local_fid
    if did and SAFE_DRIVE_ID_RE.match(did):
        out["driveFileId"] = did
    raw_fp_a = att.get("folderPath")
    raw_f_a = str(att.get("folder") or (raw_fp_a if isinstance(raw_fp_a, str) else "") or "")
    f_str_a, f_path_a = sync_engine.normalize_folder_path(
        raw_f_a,
        raw_fp_a if isinstance(raw_fp_a, list) else None,
    )
    if f_path_a:
        if f_path_a[0].lower() in ("class materials", "مواد الفئة"):
            f_path_a = ["General", *f_path_a][:8]
            f_str_a = " / ".join(f_path_a)[:300]
        out["folder"] = f_str_a
        out["folderPath"] = f_path_a
    elif att.get("folder"):
        out["folder"] = _clean_ctrl(att.get("folder"), 300)
    if att.get("source"):
        out["source"] = sync_engine.normalize_source_id("", str(att.get("source") or ""))
    if att.get("modifiedAt"):
        out["modifiedAt"] = _clean_ctrl(att.get("modifiedAt"), 80)
    if att.get("modifiedBy"):
        out["modifiedBy"] = _clean_ctrl(att.get("modifiedBy"), 120)
    ftype_a = sync_engine.sanitize_file_type(str(att.get("fileType") or ""), name)
    if ftype_a:
        out["fileType"] = ftype_a
    return out


def summarize_local_courses_for_catalog(db: dict) -> list:
    """Summarizes user's local courses so Admin can publish them in one click."""
    catalog_courses = ((db or {}).get("catalog") or {}).get("courses") or []
    tasks = (db or {}).get("tasks") or []
    out = []
    for uc in (db or {}).get("courses") or []:
        if not isinstance(uc, dict) or not uc.get("id"):
            continue
        uid = str(uc["id"])
        c_tasks = [t for t in tasks if isinstance(t, dict) and str(t.get("courseId") or "") == uid]
        mat_count = 0
        pdf_count = 0
        sched_count = 0
        for t in c_tasks:
            t_type = str(t.get("type") or "").lower()
            atts = t.get("attachments") if isinstance(t.get("attachments"), list) else []
            if t_type == "material" or atts:
                mat_count += 1
                pdf_count += sum(
                    1 for a in atts
                    if isinstance(a, dict) and str(a.get("name") or "").lower().endswith(".pdf")
                )
            if t_type in ALLOWED_SCHEDULE_TYPES:
                sched_count += 1
        matched = _match_catalog_for_user_course(catalog_courses, uc)
        out.append({
            "id": uid,
            "semesterId": str(uc.get("semesterId") or ""),
            "code": str(uc.get("code") or ""),
            "name": str(uc.get("name") or ""),
            "color": _sanitize_hex_color(uc.get("color"), "#7751ce"),
            "materialsCount": mat_count,
            "pdfsCount": pdf_count,
            "scheduleCount": sched_count,
            "alreadyInCatalog": matched is not None,
            "catalogCourseId": str(matched.get("id") or "") if matched else "",
            "catalogPublished": bool(matched.get("published", True)) if matched else False,
        })
    return out


def publish_local_courses_to_catalog(
    db: dict,
    course_ids: list,
    include_materials: bool = True,
    include_schedule: bool = True,
    published: bool = True,
    task_ids: list = None,
) -> dict:
    """
    Publishes selected local user courses (with optional materials/PDFs & schedule items)
    into the central catalog idempotently. Never mutates user's personal progress.
    """
    now_iso = _iso_now()
    catalog = db.setdefault("catalog", default_catalog())
    cat_courses = catalog.setdefault("courses", [])
    user_courses = db.get("courses") or []
    all_tasks = db.get("tasks") or []
    wanted_course_ids = {str(x or "").strip() for x in (course_ids or []) if str(x or "").strip()}
    wanted_task_ids = (
        {str(x or "").strip() for x in task_ids if str(x or "").strip()}
        if isinstance(task_ids, list) and len(task_ids) > 0
        else None
    )

    courses_created = 0
    courses_updated = 0
    lectures_added = 0
    pdfs_added = 0
    schedule_added = 0
    catalog_mutated = False

    for uc in user_courses:
        if not isinstance(uc, dict):
            continue
        uid = str(uc.get("id") or "")
        if uid not in wanted_course_ids:
            continue
        target = _match_catalog_for_user_course(cat_courses, uc)
        created_now = False
        changed = False
        if target is None:
            idx = len(cat_courses)
            code = str(uc.get("code") or "").strip().upper()[:24]
            clean_slug = re.sub(r"[^a-z0-9]+", "", code.lower())
            cid = f"cat_{clean_slug}_{secrets.token_hex(2)}" if clean_slug else _safe_id("cat")
            target = {
                "id": cid,
                "code": code or f"CRS{100 + idx}",
                "name": str(uc.get("name") or "").strip()[:120],
                "instructor": "",
                "department": "نُشر من موادي",
                "color": _sanitize_hex_color(uc.get("color"), COURSE_COLORS[idx % len(COURSE_COLORS)]),
                "icon": str(uc.get("icon") or COURSE_ICONS[idx % len(COURSE_ICONS)]).strip()[:40],
                "teamsChannel": str(uc.get("teamsChannel") or "").strip()[:120],
                "whatsappGroup": str(uc.get("whatsappGroup") or "").strip()[:120],
                "scheduleSummary": "",
                "teamsFolders": _normalize_teams_folders(uc.get("teamsFolders")),
                "published": bool(published),
                "version": 1,
                "updatedAt": now_iso,
                "lectures": [],
                "schedule": [],
            }
            cat_courses.append(target)
            courses_created += 1
            created_now = True
            changed = True
        elif bool(target.get("published", True)) != bool(published):
            target["published"] = bool(published)
            changed = True

        if uc.get("teamsFolders"):
            merged_tfs, tfs_ch = _merge_catalog_folder_list(target.get("teamsFolders"), uc.get("teamsFolders"))
            if tfs_ch:
                target["teamsFolders"] = merged_tfs
                changed = True

        uc["catalogCourseId"] = target["id"]
        target_lecs = target.setdefault("lectures", [])
        target_sched = target.setdefault("schedule", [])

        for t in all_tasks:
            if not isinstance(t, dict) or str(t.get("courseId") or "") != uid:
                continue
            tid = str(t.get("id") or "")
            if wanted_task_ids is not None and tid not in wanted_task_ids:
                continue
            t_type = str(t.get("type") or "").lower()
            title = str(t.get("title") or "").strip()[:200]
            if not title:
                continue
            atts = t.get("attachments") if isinstance(t.get("attachments"), list) else []

            if include_materials and (t_type == "material" or atts):
                cat_files = [
                    cf for cf in (_attachment_to_catalog_file(a, now_iso) for a in atts[:12])
                    if cf is not None
                ]
                t_f_str, t_f_path = sync_engine.normalize_folder_path(
                    str(t.get("folder") or ""),
                    t.get("folderPath") if isinstance(t.get("folderPath"), list) else None,
                )
                if t_f_path and t_f_path[0].lower() in ("class materials", "مواد الفئة"):
                    t_f_path = ["General", *t_f_path][:8]
                    t_f_str = " / ".join(t_f_path)[:300]
                t_src = str(t.get("source") or "").strip().lower()
                if not t_src:
                    t_src = "teams" if (t_f_path or str(t.get("sourceType") or "").lower() == "teams") else str(t.get("sourceType") or "manual").lower()
                t_src = sync_engine.normalize_source_id("", t_src)
                t_mod_at = _clean_ctrl(t.get("modifiedAt"), 80)
                t_mod_by = _clean_ctrl(t.get("modifiedBy") or t.get("author") or "", 120)
                first_cf_name = cat_files[0]["name"] if cat_files else ""
                t_ftype = sync_engine.sanitize_file_type(str(t.get("fileType") or ""), first_cf_name)

                existing_lec = next(
                    (l for l in target_lecs if _norm_text(l.get("title")) == _norm_text(title)),
                    None,
                )
                if existing_lec is not None:
                    merged_f, f_ch, f_add = _merge_file_entries(existing_lec.get("files") or [], cat_files)
                    lec_changed = f_ch
                    if f_ch:
                        existing_lec["files"] = merged_f
                        pdfs_added += f_add
                        changed = True
                    if t_f_path and (not existing_lec.get("folderPath") or len(t_f_path) > len(existing_lec.get("folderPath") or [])):
                        existing_lec["folder"] = t_f_str
                        existing_lec["folderPath"] = t_f_path
                        lec_changed = True
                        changed = True
                    if t_src and existing_lec.get("source") != t_src and (not existing_lec.get("source") or t_src == "teams"):
                        existing_lec["source"] = t_src
                        lec_changed = True
                        changed = True
                    if t_mod_at and not existing_lec.get("modifiedAt"):
                        existing_lec["modifiedAt"] = t_mod_at
                        lec_changed = True
                    if t_mod_by and not existing_lec.get("modifiedBy"):
                        existing_lec["modifiedBy"] = t_mod_by
                        lec_changed = True
                    if t_ftype and not existing_lec.get("fileType"):
                        existing_lec["fileType"] = t_ftype
                        lec_changed = True
                    if lec_changed:
                        existing_lec["updatedAt"] = now_iso
                else:
                    new_lec = {
                        "id": _safe_id("cat_lec"),
                        "number": len(target_lecs) + 1,
                        "title": title,
                        "notes": str(t.get("notes") or "").strip()[:2000],
                        "files": cat_files,
                        "source": t_src,
                        "updatedAt": now_iso,
                    }
                    if t_f_str:
                        new_lec["folder"] = t_f_str
                        new_lec["folderPath"] = t_f_path
                    if t_mod_at:
                        new_lec["modifiedAt"] = t_mod_at
                    if t_mod_by:
                        new_lec["modifiedBy"] = t_mod_by
                    if t_ftype:
                        new_lec["fileType"] = t_ftype
                    target_lecs.append(new_lec)
                    lectures_added += 1
                    pdfs_added += len(cat_files)
                    changed = True

            if include_schedule and t_type in ALLOWED_SCHEDULE_TYPES:
                cat_item_id = str(t.get("catalogItemId") or "").strip()
                existing_s = next(
                    (
                        s for s in target_sched
                        if (cat_item_id and s.get("id") == cat_item_id)
                        or (s.get("type") == t_type and _norm_text(s.get("title")) == _norm_text(title))
                    ),
                    None,
                )
                new_due = str(t.get("dueAt") or "").strip()[:60]
                new_loc = str(t.get("location") or "").strip()[:200]
                new_notes = str(t.get("notes") or "").strip()[:2000]
                if existing_s is not None:
                    if new_due and new_due != str(existing_s.get("dueAt") or ""):
                        existing_s["dueAt"] = new_due
                        existing_s["updatedAt"] = now_iso
                        changed = True
                    if new_loc and new_loc != str(existing_s.get("location") or ""):
                        existing_s["location"] = new_loc
                        existing_s["updatedAt"] = now_iso
                        changed = True
                else:
                    prio = str(t.get("priority") or "").lower()
                    if prio not in ALLOWED_PRIORITIES:
                        prio = "high" if t_type == "exam" else "medium"
                    target_sched.append({
                        "id": _safe_id("cat_sch"),
                        "title": title,
                        "type": t_type,
                        "dueAt": new_due,
                        "location": new_loc,
                        "notes": new_notes,
                        "priority": prio,
                        "updatedAt": now_iso,
                    })
                    schedule_added += 1
                    changed = True

        if changed:
            if not created_now:
                target["version"] = int(target.get("version") or 1) + 1
                courses_updated += 1
            target["updatedAt"] = now_iso
            catalog_mutated = True
        uc["catalogVersion"] = int(target.get("version") or 1)

    if catalog_mutated:
        catalog["version"] = int(catalog.get("version") or 1) + 1
        catalog["updatedAt"] = now_iso

    return {
        "coursesCreated": courses_created,
        "coursesUpdated": courses_updated,
        "lecturesAdded": lectures_added,
        "pdfsAdded": pdfs_added,
        "scheduleAdded": schedule_added,
        "catalogVersion": int(catalog.get("version") or 1),
    }


def _normalize_general_rel_parts(rel_path: str) -> list:
    raw = str(rel_path or "").replace("\\", "/")
    parts = [p.strip() for p in raw.split("/") if p.strip() and p.strip() != "."]
    if not parts or any(p == ".." or ":" in p for p in parts):
        return []
    if parts[0].lower() in ("__macosx",):
        return []
    return parts


def _strip_general_wrapper_prefix(folder_parts_list: list) -> str:
    """Finds a single redundant outer wrapper folder (e.g. 'OneDrive_1_12-25') to strip."""
    if not folder_parts_list:
        return ""
    firsts = {fp[0] for fp in folder_parts_list if fp}
    if len(firsts) == 1:
        sole = next(iter(firsts))
        if sole.lower() not in KNOWN_TEAMS_TOP_FOLDERS and sole.lower() not in ("documents", "shared documents", "المستندات"):
            return sole
    return ""


def _build_general_folder_path(dir_parts: list, wrapper_prefix: str) -> tuple:
    segs = list(dir_parts or [])
    if wrapper_prefix and segs and segs[0] == wrapper_prefix:
        segs = segs[1:]
    while segs and segs[0].lower() in ("documents", "shared documents", "المستندات"):
        segs.pop(0)
    if not segs:
        segs = ["General"]
    elif segs[0].lower() not in ("general", "عامة"):
        segs = ["General", *segs]
    segs = [_clean_ctrl(s, 80) for s in segs if _clean_ctrl(s, 80)][:8]
    if not segs:
        return "General", ["General"]
    return " / ".join(segs)[:300], segs


def _compute_file_sha256_streaming(file_path: Path) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as fh:
        while True:
            chunk = fh.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _ingest_general_entry_to_files_dir(
    entry: dict,
    fname: str,
    ext: str,
    files_dir: Path,
    files_meta: dict,
    sha_index: dict,
    now_iso: str,
) -> tuple:
    """
    Stores a single General import entry into `files_dir` & `files_meta` using
    bounded streaming I/O when `stagedPath` is supplied (backward-compatible
    with legacy `fileBytes`). Never moves/deletes external originals.
    Returns (status, fid, size_bytes) where status in
    ('imported', 'deduplicated', 'oversized', 'unsupported').
    """
    staged_raw = entry.get("stagedPath")
    owned_staged = bool(entry.get("ownedStaged", False))
    if staged_raw:
        sp = Path(staged_raw)
        if not sp.is_file():
            return "unsupported", "", 0
        try:
            sz = int(entry.get("sizeBytes") or sp.stat().st_size)
        except OSError:
            return "unsupported", "", 0
        if sz <= 0:
            if owned_staged:
                try:
                    sp.unlink()
                except OSError:
                    pass
            return "unsupported", "", 0
        if sz > GENERAL_IMPORT_MAX_FILE_BYTES:
            if owned_staged:
                try:
                    sp.unlink()
                except OSError:
                    pass
            return "oversized", "", sz
        if ext == ".pdf":
            try:
                with open(sp, "rb") as fh:
                    if not fh.read(5).startswith(b"%PDF-"):
                        if owned_staged:
                            try:
                                sp.unlink()
                            except OSError:
                                pass
                        return "unsupported", "", 0
            except OSError:
                return "unsupported", "", 0
        digest = str(entry.get("sha256") or "").strip().lower()
        if not re.fullmatch(r"[a-f0-9]{64}", digest):
            digest = _compute_file_sha256_streaming(sp)
        existing_fid = sha_index.get((digest, fname))
        if existing_fid:
            if owned_staged:
                try:
                    sp.unlink()
                except OSError:
                    pass
            return "deduplicated", existing_fid, sz
        fid = f"f_{secrets.token_hex(10)}"
        stored = f"{fid}{ext}"
        dest = files_dir / stored
        if owned_staged:
            shutil.move(str(sp), str(dest))
        else:
            shutil.copy2(str(sp), str(dest))
        raw_mime_e = str(entry.get("mimeType") or "").strip()[:100]
        valid_mime_e = raw_mime_e if re.fullmatch(r"[A-Za-z0-9.+\-]+/[A-Za-z0-9.+\-]+", raw_mime_e) else ""
        mime_t = mimetypes.guess_type(fname)[0] or valid_mime_e or "application/octet-stream"
        files_meta[fid] = {
            "id": fid,
            "originalName": fname,
            "mimeType": mime_t,
            "sizeBytes": sz,
            "storedFileName": stored,
            "sha256": digest,
            "uploadedAt": now_iso,
        }
        sha_index[(digest, fname)] = fid
        return "imported", fid, sz

    raw_bytes = entry.get("fileBytes")
    if not isinstance(raw_bytes, (bytes, bytearray)) or len(raw_bytes) == 0:
        return "unsupported", "", 0
    raw_bytes = bytes(raw_bytes)
    sz = len(raw_bytes)
    if sz > GENERAL_IMPORT_MAX_FILE_BYTES:
        return "oversized", "", sz
    if ext == ".pdf" and not raw_bytes.startswith(b"%PDF-"):
        return "unsupported", "", 0
    digest = hashlib.sha256(raw_bytes).hexdigest()
    existing_fid = sha_index.get((digest, fname))
    if existing_fid:
        return "deduplicated", existing_fid, sz
    fid = f"f_{secrets.token_hex(10)}"
    stored = f"{fid}{ext}"
    (files_dir / stored).write_bytes(raw_bytes)
    raw_mime_e = str(entry.get("mimeType") or "").strip()[:100]
    valid_mime_e = raw_mime_e if re.fullmatch(r"[A-Za-z0-9.+\-]+/[A-Za-z0-9.+\-]+", raw_mime_e) else ""
    mime_t = mimetypes.guess_type(fname)[0] or valid_mime_e or "application/octet-stream"
    files_meta[fid] = {
        "id": fid,
        "originalName": fname,
        "mimeType": mime_t,
        "sizeBytes": sz,
        "storedFileName": stored,
        "sha256": digest,
        "uploadedAt": now_iso,
    }
    sha_index[(digest, fname)] = fid
    return "imported", fid, sz


def import_general_files_to_catalog(
    db: dict,
    course_id_or_name: str,
    entries: list,
    files_dir: Path,
    published: bool = True,
    extra_folders: list = None,
) -> dict:
    """
    Imports a downloaded Microsoft Teams 'General' folder/ZIP directly into DB['catalog']
    WITHOUT modifying the Admin's personal Student Mode courses/tasks/enrollments.
    Deduplicates bytes via SHA-256 into files_dir & db['filesMeta'].
    """
    now_iso = _iso_now()
    files_dir = Path(files_dir)
    files_dir.mkdir(parents=True, exist_ok=True)
    catalog = db.setdefault("catalog", default_catalog())
    cat_courses = catalog.setdefault("courses", [])
    files_meta = db.setdefault("filesMeta", {})
    drive_map = (db.get("settings") or {}).get("driveCatalogFileMap") or {}

    target_key = _clean_ctrl(course_id_or_name, 120)
    if not target_key:
        return {"ok": False, "error": "يرجى اختيار مادة أو كتابة اسم مادة جديدة."}

    target = next((c for c in cat_courses if isinstance(c, dict) and str(c.get("id") or "") == target_key), None)
    if target is None:
        m_code = COURSE_CODE_RE.search(target_key)
        guess_code = re.sub(r"\s+", "", m_code.group(1)).upper() if m_code else ""
        target = _match_catalog_course(cat_courses, target_key, guess_code)

    created_course = False
    if target is None:
        idx = len(cat_courses)
        m_code = COURSE_CODE_RE.search(target_key)
        code = re.sub(r"\s+", "", m_code.group(1)).upper() if m_code else f"CRS{100 + idx}"
        cid = f"cat_{re.sub(r'[^a-z0-9]+', '', code.lower())}_{secrets.token_hex(2)}" if m_code else _safe_id("cat")
        target = {
            "id": cid,
            "code": code[:24],
            "name": target_key,
            "instructor": "",
            "department": "استيراد مجلد General",
            "color": COURSE_COLORS[idx % len(COURSE_COLORS)],
            "icon": COURSE_ICONS[idx % len(COURSE_ICONS)],
            "teamsChannel": target_key,
            "whatsappGroup": "",
            "scheduleSummary": "",
            "teamsFolders": [],
            "published": bool(published),
            "version": 1,
            "updatedAt": now_iso,
            "lectures": [],
            "schedule": [],
        }
        cat_courses.append(target)
        created_course = True

    # Build index of existing files by (sha256, originalName) for dedup
    sha_index = {}
    for fid_k, meta_v in files_meta.items():
        if isinstance(meta_v, dict) and meta_v.get("sha256") and meta_v.get("originalName"):
            stored = str(meta_v.get("storedFileName") or "").strip()
            if stored and Path(stored).name == stored and (files_dir / stored).is_file():
                sha_index[(meta_v["sha256"], meta_v["originalName"])] = fid_k

    # Collect relative parts to detect a redundant single wrapper prefix
    raw_dir_lists = []
    for e in (entries or []):
        if isinstance(e, dict):
            rp = _normalize_general_rel_parts(e.get("relPath") or "")
            if len(rp) >= 2:
                raw_dir_lists.append(rp[:-1])
    for ef in (extra_folders or []):
        rp = _normalize_general_rel_parts(ef)
        if rp:
            raw_dir_lists.append(rp)
    wrapper = _strip_general_wrapper_prefix(raw_dir_lists)

    discovered_folders = []
    for ef in (extra_folders or [])[:200]:
        rp = _normalize_general_rel_parts(ef)
        if not rp:
            continue
        f_str, f_path = _build_general_folder_path(rp, wrapper)
        discovered_folders.append({"folder": f_str, "path": f_path, "modifiedAt": "", "modifiedBy": ""})

    files_imported = 0
    files_deduplicated = 0
    skipped_unsupported = 0
    skipped_oversized = 0
    folders_before = len(_normalize_teams_folders(target.get("teamsFolders")))
    course_changed = created_course
    target_lecs = target.setdefault("lectures", [])

    for e in (entries or [])[:GENERAL_IMPORT_MAX_FILES]:
        if not isinstance(e, dict):
            continue
        rp = _normalize_general_rel_parts(e.get("relPath") or "")
        if not rp:
            skipped_unsupported += 1
            continue
        fname = _clean_ctrl(rp[-1], 160)
        if not fname or fname.startswith((".", "~$")) or fname.lower() in ("thumbs.db", "desktop.ini"):
            skipped_unsupported += 1
            continue
        ext = Path(fname).suffix.lower()
        if ext not in GENERAL_IMPORT_ALLOWED_EXTS:
            skipped_unsupported += 1
            continue
        ingest_st, fid, entry_size = _ingest_general_entry_to_files_dir(
            e, fname, ext, files_dir, files_meta, sha_index, now_iso
        )
        if ingest_st == "unsupported":
            skipped_unsupported += 1
            continue
        if ingest_st == "oversized":
            skipped_oversized += 1
            continue
        if ingest_st == "deduplicated":
            files_deduplicated += 1

        f_str, f_path = _build_general_folder_path(rp[:-1], wrapper)
        mod_at = _clean_ctrl(e.get("modifiedAt"), 80)
        mod_by = _clean_ctrl(e.get("modifiedBy"), 120)
        discovered_folders.append({"folder": f_str, "path": f_path, "modifiedAt": mod_at, "modifiedBy": mod_by})

        drive_url = str(drive_map.get(fid) or "").strip()
        did = extract_drive_file_id(drive_url) if drive_url else ""
        file_url = drive_url if did else f"/api/files/{fid}"
        mime_t = str(files_meta[fid].get("mimeType") or mimetypes.guess_type(fname)[0] or "application/octet-stream")
        f_entry = {
            "id": _safe_id("cat_pdf"),
            "name": fname,
            "url": file_url,
            "localFileId": fid,
            "mimeType": mime_t,
            "sizeBytes": entry_size,
            "addedAt": now_iso,
            "published": bool(published),
        }
        if did:
            f_entry["driveFileId"] = did

        stem = re.sub(r"\.[A-Za-z0-9]{1,6}$", "", fname)
        clean_title = re.sub(r"[_\-]+", " ", stem).strip() or fname
        clean_title = re.sub(r"\s+", " ", clean_title)[:180]
        f_type = sync_engine.sanitize_file_type("", fname)

        existing_lec = next(
            (l for l in target_lecs if _norm_text(l.get("title")) == _norm_text(clean_title) and _norm_text(l.get("folder") or "") == _norm_text(f_str)),
            None,
        ) or (
            next(
                (l for l in target_lecs if _norm_text(l.get("title")) == _norm_text(clean_title) and _norm_text(l.get("folder") or "") in ("", "general")),
                None,
            )
            if _norm_text(f_str) not in ("", "general")
            else None
        )
        if existing_lec is not None:
            merged_f, f_ch, _ = _merge_file_entries(existing_lec.get("files") or [], [f_entry])
            if f_ch:
                existing_lec["files"] = merged_f
                files_imported += 1
                course_changed = True
            if f_path and (not existing_lec.get("folderPath") or len(f_path) > len(existing_lec.get("folderPath") or [])):
                if existing_lec.get("folder") != f_str or existing_lec.get("folderPath") != f_path:
                    existing_lec["folder"] = f_str
                    existing_lec["folderPath"] = f_path
                    course_changed = True
            if existing_lec.get("source") != "teams":
                existing_lec["source"] = "teams"
                course_changed = True
            if mod_at and not existing_lec.get("modifiedAt"):
                existing_lec["modifiedAt"] = mod_at
            if mod_by and not existing_lec.get("modifiedBy"):
                existing_lec["modifiedBy"] = mod_by
            if f_type and not existing_lec.get("fileType"):
                existing_lec["fileType"] = f_type
            existing_lec["updatedAt"] = now_iso
        else:
            target_lecs.append({
                "id": _safe_id("cat_lec"),
                "number": len(target_lecs) + 1,
                "title": clean_title,
                "notes": f"مجلد Teams (General): {f_str}",
                "source": "teams",
                "folder": f_str,
                "folderPath": f_path,
                "modifiedAt": mod_at,
                "modifiedBy": mod_by,
                "fileType": f_type,
                "files": [f_entry],
                "published": bool(published),
                "updatedAt": now_iso,
            })
            files_imported += 1
            course_changed = True

    merged_tfs, tfs_ch = _merge_catalog_folder_list(target.get("teamsFolders"), discovered_folders)
    target["teamsFolders"] = merged_tfs
    if tfs_ch:
        course_changed = True
    folders_added = max(0, len(merged_tfs) - folders_before)

    if course_changed:
        if not created_course:
            target["version"] = int(target.get("version") or 1) + 1
        target["updatedAt"] = now_iso
        catalog["version"] = int(catalog.get("version") or 1) + 1
        catalog["updatedAt"] = now_iso

    return {
        "ok": True,
        "courseId": target["id"],
        "courseName": target["name"],
        "createdCourse": created_course,
        "foldersAdded": folders_added,
        "filesImported": files_imported,
        "filesDeduplicated": files_deduplicated,
        "skippedUnsupported": skipped_unsupported,
        "skippedOversized": skipped_oversized,
        "catalogVersion": int(catalog.get("version") or 1),
    }


def _build_disk_checked_sha_index(files_meta: dict, files_dir: Path) -> dict:
    sha_index = {}
    for fid_k, meta_v in (files_meta or {}).items():
        if isinstance(meta_v, dict) and meta_v.get("sha256") and meta_v.get("originalName"):
            stored = str(meta_v.get("storedFileName") or "").strip()
            if stored and Path(stored).name == stored and (files_dir / stored).is_file():
                sha_index[(str(meta_v["sha256"]), str(meta_v["originalName"]))] = str(fid_k)
    return sha_index


def import_general_files_to_personal_workspace(
    db: dict,
    course_id_or_name: str,
    entries: list,
    files_dir: Path,
    extra_folders: list = None,
) -> dict:
    """
    Imports downloaded Microsoft Teams General folder files/subfolders strictly into
    the user's personal local workspace (`db['courses']` + `db['tasks']` + `db['filesMeta']`).
    NEVER mutates `db['catalog']`, `db['enrolledCourseIds']`, or `public/catalog`.
    """
    clean_key = _clean_ctrl(course_id_or_name, 120)
    if not clean_key:
        return {"ok": False, "error": "اختر مادة أو اكتب اسم مادة جديدة."}

    settings = db.setdefault("settings", {})
    sem_id = str(settings.get("activeSemesterId") or "")
    sems = db.setdefault("semesters", [])
    if not sem_id and sems:
        sem_id = str(sems[0].get("id") or "sem_default")
        settings["activeSemesterId"] = sem_id
    elif not sem_id:
        sem_id = "sem_default"
        sems.append({"id": sem_id, "name": "الفصل الحالي"})
        settings["activeSemesterId"] = sem_id

    courses = db.setdefault("courses", [])
    tasks = db.setdefault("tasks", [])
    files_meta = db.setdefault("filesMeta", {})
    files_dir = Path(files_dir)
    files_dir.mkdir(parents=True, exist_ok=True)
    now_iso = _iso_now()

    cat_courses = ((db.get("catalog") or {}).get("courses") or []) if isinstance(db.get("catalog"), dict) else []
    cat_match = next((cc for cc in cat_courses if isinstance(cc, dict) and str(cc.get("id") or "") == clean_key), None)
    resolved_name = _clean_ctrl(cat_match.get("name"), 120) if cat_match is not None and cat_match.get("name") else clean_key
    resolved_code = _clean_ctrl(cat_match.get("code"), 24).upper() if cat_match is not None and cat_match.get("code") else ""

    target = next(
        (
            c for c in courses
            if isinstance(c, dict)
            and (str(c.get("id") or "") == clean_key or str(c.get("catalogCourseId") or "") == clean_key)
        ),
        None,
    )
    if target is None:
        nk = _norm_text(resolved_name)
        ck = _norm_text(resolved_code)
        target = next(
            (
                c for c in courses
                if isinstance(c, dict)
                and c.get("semesterId") == sem_id
                and (
                    _norm_text(c.get("name") or "") == nk
                    or (ck and _norm_text(c.get("code") or "") == ck)
                )
            ),
            None,
        )
    created_course = False
    if target is None:
        idx = len(courses)
        target = {
            "id": _safe_id("crs"),
            "semesterId": sem_id,
            "name": resolved_name[:120],
            "code": resolved_code,
            "color": _sanitize_hex_color(cat_match.get("color") if cat_match else None, COURSE_COLORS[idx % len(COURSE_COLORS)]),
            "icon": str((cat_match.get("icon") if cat_match else None) or COURSE_ICONS[idx % len(COURSE_ICONS)])[:40],
            "teamsFolders": [],
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }
        if cat_match is not None:
            target["catalogCourseId"] = str(cat_match["id"])
        courses.append(target)
        created_course = True

    sha_index = _build_disk_checked_sha_index(files_meta, files_dir)

    folder_lists = []
    for ef in (extra_folders or []):
        rp = _normalize_general_rel_parts(ef)
        if rp:
            folder_lists.append(rp)
    for e in (entries or []):
        if isinstance(e, dict):
            rp = _normalize_general_rel_parts(e.get("relPath") or "")
            if len(rp) > 1:
                folder_lists.append(rp[:-1])
    wrapper = _strip_general_wrapper_prefix(folder_lists)

    discovered_folders = []
    for ef in (extra_folders or [])[:200]:
        rp = _normalize_general_rel_parts(ef)
        if not rp:
            continue
        f_str, f_path = _build_general_folder_path(rp, wrapper)
        discovered_folders.append({"folder": f_str, "path": f_path, "modifiedAt": "", "modifiedBy": ""})

    files_imported = 0
    files_deduplicated = 0
    skipped_unsupported = 0
    skipped_oversized = 0
    folders_before = len(_normalize_teams_folders(target.get("teamsFolders")))
    course_changed = created_course
    cid = str(target["id"])

    for e in (entries or [])[:GENERAL_IMPORT_MAX_FILES]:
        if not isinstance(e, dict):
            continue
        rp = _normalize_general_rel_parts(e.get("relPath") or "")
        if not rp:
            skipped_unsupported += 1
            continue
        fname = _clean_ctrl(rp[-1], 160)
        if not fname or fname.startswith((".", "~$")) or fname.lower() in ("thumbs.db", "desktop.ini"):
            skipped_unsupported += 1
            continue
        ext = Path(fname).suffix.lower()
        if ext not in GENERAL_IMPORT_ALLOWED_EXTS:
            skipped_unsupported += 1
            continue
        ingest_st, fid, entry_size = _ingest_general_entry_to_files_dir(
            e, fname, ext, files_dir, files_meta, sha_index, now_iso
        )
        if ingest_st == "unsupported":
            skipped_unsupported += 1
            continue
        if ingest_st == "oversized":
            skipped_oversized += 1
            continue
        if ingest_st == "deduplicated":
            files_deduplicated += 1

        f_str, f_path = _build_general_folder_path(rp[:-1], wrapper)
        mod_at = _clean_ctrl(e.get("modifiedAt"), 80)
        mod_by = _clean_ctrl(e.get("modifiedBy"), 120)
        discovered_folders.append({"folder": f_str, "path": f_path, "modifiedAt": mod_at, "modifiedBy": mod_by})

        mime_t = str(files_meta[fid].get("mimeType") or mimetypes.guess_type(fname)[0] or "application/octet-stream")
        f_type = sync_engine.sanitize_file_type("", fname)
        att_obj = {
            "id": _safe_id("att"),
            "name": fname,
            "localFileId": fid,
            "originalUrl": "",
            "mimeType": mime_t,
            "sizeBytes": entry_size,
            "source": "teams",
            "folder": f_str,
            "folderPath": f_path,
            "modifiedAt": mod_at,
            "modifiedBy": mod_by,
            "fileType": f_type,
        }
        stem = re.sub(r"\.[A-Za-z0-9]{1,6}$", "", fname)
        clean_title = re.sub(r"[_\-]+", " ", stem).strip() or fname
        clean_title = re.sub(r"\s+", " ", clean_title)[:180]

        existing_task = next(
            (
                t for t in tasks
                if isinstance(t, dict)
                and str(t.get("courseId") or "") == cid
                and t.get("type") == "material"
                and _norm_text(t.get("title") or "") == _norm_text(clean_title)
                and _norm_text(t.get("folder") or "") == _norm_text(f_str)
            ),
            None,
        ) or (
            next(
                (
                    t for t in tasks
                    if isinstance(t, dict)
                    and str(t.get("courseId") or "") == cid
                    and t.get("type") == "material"
                    and _norm_text(t.get("title") or "") == _norm_text(clean_title)
                    and _norm_text(t.get("folder") or "") in ("", "general")
                ),
                None,
            )
            if _norm_text(f_str) not in ("", "general")
            else None
        )
        if existing_task is not None:
            atts = existing_task.setdefault("attachments", [])
            nk = _norm_file_key(fname)
            matched_att = next((a for a in atts if isinstance(a, dict) and _norm_file_key(a.get("name") or "") == nk), None)
            if matched_att is not None:
                if not matched_att.get("localFileId"):
                    matched_att["localFileId"] = fid
                    files_imported += 1
                    course_changed = True
                matched_att["folder"] = f_str
                matched_att["folderPath"] = f_path
            else:
                atts.append(att_obj)
                files_imported += 1
                course_changed = True
            if f_path and (not existing_task.get("folderPath") or len(f_path) > len(existing_task.get("folderPath") or [])):
                existing_task["folder"] = f_str
                existing_task["folderPath"] = f_path
                course_changed = True
            existing_task["source"] = "teams"
            existing_task["sourceType"] = "teams"
            existing_task["updatedAt"] = now_iso
        else:
            tasks.append({
                "id": _safe_id("tsk"),
                "semesterId": str(target.get("semesterId") or sem_id),
                "courseId": cid,
                "type": "material",
                "title": clean_title,
                "notes": f"مجلد Teams (General): {f_str}",
                "source": "teams",
                "sourceType": "teams",
                "sourceName": "General (محلي)",
                "folder": f_str,
                "folderPath": f_path,
                "modifiedAt": mod_at,
                "modifiedBy": mod_by,
                "fileType": f_type,
                "dueAt": "",
                "status": "todo",
                "completed": False,
                "attachments": [att_obj],
                "requirements": [],
                "createdAt": now_iso,
                "updatedAt": now_iso,
            })
            files_imported += 1
            course_changed = True

    merged_tfs, tfs_ch = _merge_catalog_folder_list(target.get("teamsFolders"), discovered_folders)
    target["teamsFolders"] = merged_tfs
    if tfs_ch:
        course_changed = True
    folders_added = max(0, len(merged_tfs) - folders_before)

    if course_changed:
        target["updatedAt"] = now_iso

    return {
        "ok": True,
        "scope": "personal",
        "courseId": cid,
        "courseName": target["name"],
        "createdCourse": created_course,
        "foldersAdded": folders_added,
        "filesImported": files_imported,
        "filesDeduplicated": files_deduplicated,
        "skippedUnsupported": skipped_unsupported,
        "skippedOversized": skipped_oversized,
    }


# =========================================================
# ADMIN PASSCODE SECURITY (SCRYPT + HMAC BEARER TOKENS)
# =========================================================

def normalize_admin_username(raw: str) -> str:
    """Normalizes admin username via strip().lower() and enforces ^[a-z0-9._-]{3,32}$."""
    s = str(raw or "").strip().lower()
    if not s:
        return ""
    if not ADMIN_USERNAME_RE.match(s):
        raise ValueError("اسم المستخدم يجب أن يكون من 3 إلى 32 حرفاً إنجليزياً صغيراً أو أرقاماً (._-).")
    return s


def validate_admin_password(password: str, username: str = "") -> tuple:
    """
    Validates admin password strength (12..64 chars, rejects common weak passwords,
    repeated/sequential chars, and passwords matching or containing the username).
    Returns (ok: bool, error_message: str).
    """
    pwd = str(password or "").strip()
    if len(pwd) < ADMIN_MIN_PASSWORD_LEN or len(pwd) > ADMIN_MAX_PASSWORD_LEN:
        return False, f"كلمة المرور يجب أن تكون بين {ADMIN_MIN_PASSWORD_LEN} و {ADMIN_MAX_PASSWORD_LEN} حرفاً/رقماً."
    low = pwd.lower()
    if low in COMMON_WEAK_PASSWORDS:
        return False, "كلمة المرور شائعة وضعيفة — اختر كلمة مرور أقوى."
    if len(set(low)) <= 2:
        return False, "كلمة المرور ضعيفة جداً (أحرف متكررة) — اختر كلمة مرور أكثر تنوعاً."
    if low.isdigit() and (low in "01234567890123456789" or low in "98765432109876543210"):
        return False, "كلمة المرور لا يمكن أن تكون أرقاماً متسلسلة فقط."
    uname = str(username or "").strip().lower()
    if uname and len(uname) >= 3 and uname in low:
        return False, "كلمة المرور لا يمكن أن تحتوي على اسم المستخدم."
    return True, ""


def hash_admin_passcode(passcode: str, salt_hex: str = None) -> str:
    clean = str(passcode or "")
    salt = salt_hex if salt_hex else secrets.token_hex(16)
    derived = hashlib.scrypt(
        clean.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    ).hex()
    return f"scrypt${salt}${derived}"


def verify_admin_passcode(passcode: str, stored_hash: str) -> bool:
    m = SCRYPT_HASH_RE.match(str(stored_hash or "").strip())
    if not m:
        return False
    salt, expected_hex = m.group(1), m.group(2)
    try:
        derived = hashlib.scrypt(
            str(passcode or "").encode("utf-8"),
            salt=salt.encode("utf-8"),
            n=SCRYPT_N,
            r=SCRYPT_R,
            p=SCRYPT_P,
            dklen=SCRYPT_DKLEN,
        )
        expected = bytes.fromhex(expected_hex)
        return hmac.compare_digest(derived, expected)
    except Exception:
        return False


def verify_constant_time_secret(candidate: str, expected: str) -> bool:
    a = hashlib.sha256(str(candidate or "").encode("utf-8")).digest()
    b = hashlib.sha256(str(expected or "").encode("utf-8")).digest()
    return hmac.compare_digest(a, b)


def sign_admin_token(secret: str, ttl_ms: int = ADMIN_TOKEN_TTL_MS, now_ms: int = None, epoch: int = 1) -> str:
    sec = str(secret or "")
    if not sec:
        raise ValueError("Admin signing secret must not be empty")
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    exp = now + int(ttl_ms)
    ep = max(1, int(epoch or 1))
    nonce = secrets.token_hex(12)
    payload = f"{exp}.{nonce}.{ep}"
    sig = hmac.new(sec.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"adm_{payload}.{sig}"


def verify_admin_token(token: str, secret: str, now_ms: int = None, expected_epoch: int = None) -> bool:
    sec = str(secret or "")
    if not sec:
        return False
    raw = str(token or "").strip()
    if not raw.startswith("adm_"):
        return False
    parts = raw[4:].split(".")
    if len(parts) == 4:
        exp_str, nonce, epoch_str, sig_hex = parts
        try:
            tok_epoch = int(epoch_str)
        except ValueError:
            return False
        if expected_epoch is not None and tok_epoch != int(expected_epoch):
            return False
        payload = f"{exp_str}.{nonce}.{epoch_str}"
    elif len(parts) == 3:
        if expected_epoch is not None and int(expected_epoch) != 1:
            return False
        exp_str, nonce, sig_hex = parts
        payload = f"{exp_str}.{nonce}"
    else:
        return False
    if not nonce or len(sig_hex) != 64:
        return False
    try:
        exp = int(exp_str)
    except ValueError:
        return False
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    if exp <= now:
        return False
    try:
        expected_hex = hmac.new(
            str(secret).encode("utf-8"),
            payload.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        return hmac.compare_digest(bytes.fromhex(sig_hex), bytes.fromhex(expected_hex))
    except Exception:
        return False
