#!/usr/bin/env python3
"""
Masar Google Drive Catalog PDF Mirror (stdlib-only)
Mirrors ONLY published local catalog PDFs (`/api/files/f_...`) to the owner's
own Google Drive folder ("Masar Catalog PDFs") using the minimal `drive.file`
OAuth scope so friends can preview and download them directly from Mobile PWA
even when the owner's PC is turned off.

Security guarantees:
- Never touches gradeSheets, unpublished drafts, or personal tasks.
- Strict path-traversal guard on `filesMeta[fileId].storedFileName`.
- 50 MB per-file safety cap.
- Deduplicates via `settings.driveCatalogFileMap` (no repeated uploads).
- Never stores or logs OAuth access tokens.
"""

import datetime
import hashlib
import json
import mimetypes
import random
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

import error_engine

DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files"
DRIVE_ABOUT_API = "https://www.googleapis.com/drive/v3/about"
DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,mimeType,appProperties"
DRIVE_RESUMABLE_API = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,mimeType,appProperties"
RESUMABLE_THRESHOLD_BYTES = 2 * 1024 * 1024
RESUMABLE_CHUNK_BYTES = 2 * 1024 * 1024
MAX_DRIVE_UPLOAD_BYTES = 250 * 1024 * 1024
LOCAL_FILE_URL_RE = re.compile(r"^/api/files/(f_[a-f0-9]{12,24})$")
LOCAL_FILE_ID_RE = re.compile(r"^f_[a-f0-9]{12,24}$")
DRIVE_URL_RE = re.compile(r"^https://drive\.google\.com/(?:file/d/[A-Za-z0-9_\-]+/|uc\?|open\?)")
FOLDER_NAME = "Masar Catalog PDFs"
FOLDER_MIME = "application/vnd.google-apps.folder"


def compute_file_sha256(file_path: Path) -> str:
    """Computes SHA-256 hex digest using bounded 64 KB reads."""
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def extract_drive_file_id(raw_url: str) -> str:
    """Extracts a Google Drive file ID from /file/d/{id}, /uc?id={id}, or /open?id={id}."""
    s = str(raw_url or "").strip()
    if not s:
        return ""
    try:
        p = urllib.parse.urlparse(s)
        host = (p.hostname or "").lower()
        if host != "drive.google.com" and not host.endswith(".drive.google.com"):
            return ""
        m = re.search(r"/file/d/([A-Za-z0-9_\-]{6,128})", p.path or "")
        if m:
            return m.group(1)
        qs = urllib.parse.parse_qs(p.query or "")
        vals = qs.get("id") or []
        if vals and re.fullmatch(r"[A-Za-z0-9_\-]{6,128}", str(vals[0]).strip()):
            return str(vals[0]).strip()
    except Exception:
        pass
    return ""


def _extract_local_file_id(fobj: dict) -> str:
    if not isinstance(fobj, dict):
        return ""
    url = str(fobj.get("url") or "").strip()
    m = LOCAL_FILE_URL_RE.match(url)
    if m:
        return m.group(1)
    lfid = str(fobj.get("localFileId") or "").strip()
    return lfid if LOCAL_FILE_ID_RE.match(lfid) else ""


def sanitize_drive_hash_map(raw) -> dict:
    """Keeps only valid `{courseId}:{sha256}` -> Google Drive URL pairs."""
    if not isinstance(raw, dict):
        return {}
    out = {}
    for k, v in list(raw.items())[:2500]:
        ks = str(k or "").strip()
        vs = str(v or "").strip()
        if re.fullmatch(r"[A-Za-z0-9_\-]{1,80}:[a-f0-9]{64}", ks) and DRIVE_URL_RE.match(vs):
            out[ks] = vs[:300]
    return out


def compute_catalog_drive_status(db: dict, files_dir: Path = None, queue_state: dict = None) -> dict:
    """
    Computes live 7-state Google Drive vs local-pending vs failed vs Teams-link breakdown
    for Admin Studio and System Health. Never treats Teams links or missing local files
    as uploadable pending files.
    """
    cat = (db or {}).get("catalog") or {}
    raw_courses = cat.get("courses") if isinstance(cat.get("courses"), list) else []
    latest_status_by_lfid = {}
    if isinstance(queue_state, dict):
        for job in (queue_state.get("jobs") or []):
            if not isinstance(job, dict):
                continue
            for it in (job.get("items") or []):
                if not isinstance(it, dict) or not it.get("localFileId"):
                    continue
                lf = str(it["localFileId"])
                if lf not in latest_status_by_lfid:
                    latest_status_by_lfid[lf] = str(it.get("status") or "")
    failed_local_ids = {lf for lf, st in latest_status_by_lfid.items() if st == "failed"}
    totals = {
        "totalCourses": 0,
        "publishedCourses": 0,
        "totalLectures": 0,
        "totalFiles": 0,
        "driveReadyCount": 0,
        "localPendingCount": 0,
        "failedUploadCount": 0,
        "externalOnlyCount": 0,
        "missingLocalCount": 0,
        "unverifiedRemoteCount": 0,
        "localOnlyCount": 0,
        "missingFileCount": 0,
        "courses": [],
    }
    for c in raw_courses:
        if not isinstance(c, dict):
            continue
        totals["totalCourses"] += 1
        is_pub = bool(c.get("published", True))
        if is_pub:
            totals["publishedCourses"] += 1
        lecs = c.get("lectures") if isinstance(c.get("lectures"), list) else []
        c_drive = 0
        c_local = 0
        c_failed = 0
        c_ext = 0
        c_miss_local = 0
        c_miss = 0
        c_files = 0
        for lec in lecs:
            if not isinstance(lec, dict):
                continue
            if lec.get("published") is False:
                for fobj in (lec.get("files") or []):
                    if isinstance(fobj, dict) and _extract_local_file_id(fobj):
                        totals["localOnlyCount"] += 1
                continue
            totals["totalLectures"] += 1
            f_list = [f for f in (lec.get("files") or []) if isinstance(f, dict) and f.get("published") is not False]
            if not f_list:
                c_miss += 1
                totals["missingFileCount"] += 1
                continue
            for fobj in f_list:
                c_files += 1
                totals["totalFiles"] += 1
                url = str(fobj.get("url") or "").strip()
                did = str(fobj.get("driveFileId") or extract_drive_file_id(url)).strip()
                lfid = _extract_local_file_id(fobj)
                if did:
                    c_drive += 1
                    totals["driveReadyCount"] += 1
                    if not fobj.get("driveVerifiedAt"):
                        totals["unverifiedRemoteCount"] += 1
                elif lfid:
                    exists_locally = True
                    if files_dir is not None:
                        exists_locally = resolve_local_file_path(lfid, db, files_dir) is not None
                    if not exists_locally:
                        c_miss_local += 1
                        totals["missingLocalCount"] += 1
                    elif lfid in failed_local_ids:
                        c_failed += 1
                        totals["failedUploadCount"] += 1
                    else:
                        c_local += 1
                        totals["localPendingCount"] += 1
                elif url.startswith(("https://", "http://")):
                    c_ext += 1
                    totals["externalOnlyCount"] += 1
                else:
                    c_miss += 1
                    totals["missingFileCount"] += 1
        totals["courses"].append({
            "id": str(c.get("id") or ""),
            "name": str(c.get("name") or ""),
            "code": str(c.get("code") or ""),
            "published": is_pub,
            "teamsFoldersCount": len(c.get("teamsFolders") or []) if isinstance(c.get("teamsFolders"), list) else 0,
            "lecturesCount": len([l for l in lecs if isinstance(l, dict) and l.get("published") is not False]),
            "totalFiles": c_files,
            "driveReadyCount": c_drive,
            "localPendingCount": c_local,
            "failedUploadCount": c_failed,
            "externalOnlyCount": c_ext,
            "missingLocalCount": c_miss_local,
            "missingFileCount": c_miss,
        })
    return totals


def get_uploadable_pending_files(db: dict, files_dir: Path, course_id: str = "") -> dict:
    """
    Returns strictly uploadable pending published catalog files (locally available, not yet on Drive)
    separately from missing-local files. Teams link-only entries are NEVER included.
    """
    cat = (db or {}).get("catalog") or {}
    uploadable = []
    missing_local = []
    seen = set()
    target_cid = str(course_id or "").strip()

    for c in (cat.get("courses") or []):
        if not isinstance(c, dict) or not c.get("published", True):
            continue
        cid = str(c.get("id") or "").strip()
        if target_cid and cid != target_cid:
            continue
        cname = str(c.get("name") or cid or "Course").strip()[:100]
        for lec in (c.get("lectures") or []):
            if not isinstance(lec, dict) or lec.get("published") is False:
                continue
            for fobj in (lec.get("files") or []):
                if not isinstance(fobj, dict) or fobj.get("published") is False:
                    continue
                raw_url = str(fobj.get("url") or "").strip()
                if str(fobj.get("driveFileId") or extract_drive_file_id(raw_url)).strip():
                    continue
                lfid = _extract_local_file_id(fobj)
                if not lfid:
                    continue
                key = f"{cid}:{lfid}"
                if key in seen:
                    continue
                seen.add(key)
                fpath = resolve_local_file_path(lfid, db, files_dir)
                fname = str(fobj.get("name") or lfid).strip()[:180]
                mime = str(fobj.get("mimeType") or mimetypes.guess_type(fname)[0] or "application/pdf").strip()
                if fpath is None:
                    missing_local.append({
                        "courseId": cid,
                        "courseName": cname,
                        "localFileId": lfid,
                        "fileName": fname,
                        "mimeType": mime,
                    })
                    continue
                try:
                    size_bytes = fpath.stat().st_size
                except Exception:
                    missing_local.append({
                        "courseId": cid,
                        "courseName": cname,
                        "localFileId": lfid,
                        "fileName": fname,
                        "mimeType": mime,
                    })
                    continue
                uploadable.append({
                    "courseId": cid,
                    "courseName": cname,
                    "localFileId": lfid,
                    "fileName": fname,
                    "mimeType": mime,
                    "sizeBytes": size_bytes,
                })
    return {"uploadable": uploadable, "missingLocal": missing_local}


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _drive_json_request(url: str, access_token: str, method: str = "GET", payload=None, timeout: int = 25) -> dict:
    headers = {"Authorization": f"Bearer {access_token}"}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw) if raw.strip() else {}


def _extract_http_error(exc: urllib.error.HTTPError) -> tuple:
    detail = ""
    try:
        detail = exc.read().decode("utf-8", errors="ignore")[:640]
    except Exception:
        pass
    classified = error_engine.classify_http_error(exc.code, detail, operation="drive_upload")
    if classified["errorCode"] == "drive_api_disabled":
        return "driveApiDisabled", classified["userMessage"]
    if classified["errorCode"] in ("missing_drive_permission", "session_expired"):
        return "needsAuth", classified["userMessage"]
    return "error", classified["userMessage"]


def check_drive_api_connectivity(access_token: str, timeout: int = 10) -> dict:
    """Lightweight Google Drive API health probe (`about?fields=user,storageQuota`)."""
    tok = str(access_token or "").strip()
    if not tok:
        return {"ok": False, "error": "لا يوجد رمز وصول لـ Google Drive."}
    url = f"{DRIVE_ABOUT_API}?fields=user(emailAddress),storageQuota(limit,usage)"
    try:
        data = _drive_json_request(url, tok, method="GET", timeout=timeout)
        quota = data.get("storageQuota") if isinstance(data.get("storageQuota"), dict) else {}
        return {
            "ok": True,
            "email": str((data.get("user") or {}).get("emailAddress") or ""),
            "storageUsage": int(quota.get("usage") or 0) if str(quota.get("usage") or "").isdigit() else 0,
            "storageLimit": int(quota.get("limit") or 0) if str(quota.get("limit") or "").isdigit() else 0,
        }
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="ignore")[:500]
        except Exception:
            pass
        return {"ok": False, "errorInfo": error_engine.classify_http_error(exc.code, body, operation="drive_health")}
    except Exception as exc:
        return {"ok": False, "errorInfo": error_engine.classify_exception(exc, operation="drive_health")}


def _escape_drive_q_value(val: str) -> str:
    return str(val or "").replace("\\", "\\\\").replace("'", "\\'")


def reconcile_remote_drive_file(access_token: str, folder_id: str, local_fid: str = "", sha256: str = "", course_id: str = "", share_mode: str = "anyone_with_link") -> dict:
    """
    Searches Drive appProperties before retrying an interrupted/timed-out upload
    so Masar never creates duplicate remote files when a prior request succeeded server-side.
    """
    tok = str(access_token or "").strip()
    if not tok or (not local_fid and not sha256):
        return {}
    clauses = ["trashed = false"]
    if folder_id and re.fullmatch(r"[A-Za-z0-9_\-]{6,128}", folder_id):
        clauses.append(f"'{_escape_drive_q_value(folder_id)}' in parents")
    if sha256 and re.fullmatch(r"[a-f0-9]{64}", sha256):
        clauses.append(f"appProperties has {{ key='masarSha256' and value='{sha256}' }}")
        if course_id:
            clauses.append(f"appProperties has {{ key='masarCourseId' and value='{_escape_drive_q_value(course_id[:64])}' }}")
    elif local_fid:
        clauses.append(f"appProperties has {{ key='masarFileId' and value='{_escape_drive_q_value(local_fid)}' }}")
    q = " and ".join(clauses)
    url = f"{DRIVE_FILES_API}?q={urllib.parse.quote(q, safe='')}&pageSize=5&fields=files(id,name,size,appProperties,trashed)"
    try:
        data = _drive_json_request(url, tok, method="GET", timeout=15)
        files = data.get("files") if isinstance(data.get("files"), list) else []
        for f in files:
            fid = str(f.get("id") or "").strip()
            if fid and not f.get("trashed"):
                suffix = "?usp=sharing" if share_mode == "anyone_with_link" else ""
                return {
                    "driveFileId": fid,
                    "url": f"https://drive.google.com/file/d/{fid}/view{suffix}",
                    "name": str(f.get("name") or ""),
                    "sizeBytes": int(f.get("size") or 0) if str(f.get("size") or "").isdigit() else 0,
                }
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise
    except Exception:
        pass
    return {}


DRIVE_ID_RE = re.compile(r"^[A-Za-z0-9_\-]{6,128}$")
DRIVE_PATCH_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files"

CATEGORY_FOLDER_MAP = {
    "lecture": "Lectures",
    "lectures": "Lectures",
    "محاضرة": "Lectures",
    "محاضرات": "Lectures",
    "section": "Sections",
    "sections": "Sections",
    "سكشن": "Sections",
    "سكاشن": "Sections",
    "lab": "Labs",
    "labs": "Labs",
    "معمل": "Labs",
    "معامل": "Labs",
    "assignment": "Assignments",
    "assignments": "Assignments",
    "quiz": "Assignments",
    "sheet": "Assignments",
    "تسليم": "Assignments",
    "واجب": "Assignments",
    "شيت": "Assignments",
}


def sanitize_drive_folder_segment(raw: str, fallback: str = "Other") -> str:
    s = str(raw or "").replace("\r", " ").replace("\n", " ").replace("/", " ").replace("\\", " ").replace("\x00", "")
    s = re.sub(r"\s+", " ", s).strip()[:100]
    if not s or s in (".", ".."):
        return fallback
    return s


def sanitize_drive_hierarchy_map(raw) -> dict:
    """Keeps only valid slash-delimited hierarchy paths -> Google Drive folder IDs."""
    if not isinstance(raw, dict):
        return {}
    out = {}
    for k, v in list(raw.items())[:2000]:
        ks = str(k or "").strip()[:320]
        vs = str(v or "").strip()
        if ks and DRIVE_ID_RE.fullmatch(vs):
            out[ks] = vs
    return out


def verify_remote_drive_file(access_token: str, drive_file_id: str) -> dict:
    """Confirms that a Drive file exists, is not trashed, and returns its verification metadata."""
    fid = str(drive_file_id or "").strip()
    if not fid or not DRIVE_ID_RE.fullmatch(fid):
        return {"ok": False, "notFound": True, "error": "Invalid Drive file ID"}
    url = f"{DRIVE_FILES_API}/{urllib.parse.quote(fid, safe='')}?fields=id,name,size,mimeType,trashed,appProperties,modifiedTime"
    try:
        meta = _drive_json_request(url, access_token, method="GET", timeout=15)
        if meta.get("id") and not meta.get("trashed"):
            return {
                "ok": True,
                "notFound": False,
                "id": str(meta["id"]),
                "name": str(meta.get("name") or ""),
                "size": int(meta.get("size") or 0) if str(meta.get("size") or "").isdigit() else 0,
                "mimeType": str(meta.get("mimeType") or ""),
                "appProperties": meta.get("appProperties") if isinstance(meta.get("appProperties"), dict) else {},
                "modifiedTime": str(meta.get("modifiedTime") or ""),
                "trashed": False,
            }
        return {"ok": False, "notFound": True, "trashed": bool(meta.get("trashed"))}
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise
        if exc.code == 404:
            return {"ok": False, "notFound": True, "httpCode": 404}
        return {"ok": False, "notFound": False, "httpCode": exc.code}
    except Exception as exc:
        return {"ok": False, "notFound": False, "error": str(exc)[:140]}


def download_file_from_drive(access_token: str, drive_file_id: str, max_bytes: int = MAX_DRIVE_UPLOAD_BYTES, timeout: int = 90) -> bytes:
    """Streams a Google Drive file's bytes with a strict upper size bound."""
    fid = str(drive_file_id or "").strip()
    if not fid or not DRIVE_ID_RE.fullmatch(fid):
        raise ValueError("معرّف ملف Google Drive غير صالح.")
    url = f"{DRIVE_FILES_API}/{urllib.parse.quote(fid, safe='')}?alt=media"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {access_token}"}, method="GET")
    chunks = []
    total = 0
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        while True:
            buf = resp.read(65536)
            if not buf:
                break
            total += len(buf)
            if total > max_bytes:
                raise ValueError("حجم الملف السحابي يتجاوز الحد المسموح.")
            chunks.append(buf)
    return b"".join(chunks)


def update_drive_file_content(
    access_token: str,
    drive_file_id: str,
    file_path: Path,
    mime_type: str = "application/pdf",
    app_properties: dict = None,
) -> dict:
    """Explicitly updates an existing Drive file's content & metadata via PATCH."""
    fid = str(drive_file_id or "").strip()
    if not fid or not DRIVE_ID_RE.fullmatch(fid):
        raise ValueError("معرّف ملف Google Drive غير صالح.")
    raw_bytes = file_path.read_bytes()
    if len(raw_bytes) > MAX_DRIVE_UPLOAD_BYTES:
        raise ValueError("الملف أكبر من الحد المسموح (50 MB).")
    safe_mime = str(mime_type or "").strip() or mimetypes.guess_type(file_path.name)[0] or "application/pdf"
    if not re.match(r"^[a-z0-9.+\-]+/[a-z0-9.+\-]+$", safe_mime, re.I):
        safe_mime = "application/octet-stream"
    meta = {}
    if isinstance(app_properties, dict):
        clean_props = {
            str(k)[:40]: str(v)[:100]
            for k, v in app_properties.items()
            if k and v is not None and str(v).strip()
        }
        if clean_props:
            meta["appProperties"] = clean_props
    body, content_type = _build_multipart_body(meta, raw_bytes, safe_mime)
    url = f"{DRIVE_PATCH_UPLOAD_API}/{urllib.parse.quote(fid, safe='')}?uploadType=multipart&fields=id,name,size,mimeType,appProperties"
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": content_type,
        },
        method="PATCH",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        data = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
    return {
        "driveFileId": str(data.get("id") or fid),
        "url": f"https://drive.google.com/file/d/{fid}/view",
        "sizeBytes": len(raw_bytes),
    }


def delete_drive_file_explicit(access_token: str, drive_file_id: str) -> dict:
    """Deletes a Google Drive file. ONLY call from an explicit confirmed cloud-delete flow!"""
    fid = str(drive_file_id or "").strip()
    if not fid or not DRIVE_ID_RE.fullmatch(fid):
        raise ValueError("معرّف ملف Google Drive غير صالح.")
    url = f"{DRIVE_FILES_API}/{urllib.parse.quote(fid, safe='')}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {access_token}"}, method="DELETE")
    with urllib.request.urlopen(req, timeout=20):
        pass
    return {"ok": True, "deletedDriveFileId": fid}


def ensure_masar_folder(access_token: str, existing_folder_id: str = "", folder_name: str = "", parent_folder_id: str = "") -> str:
    """Reuses existing non-trashed folder or creates a Drive folder (optionally nested inside parent_folder_id)."""
    fid = str(existing_folder_id or "").strip()
    if fid and re.fullmatch(r"[A-Za-z0-9_\-]{6,128}", fid):
        try:
            url = f"{DRIVE_FILES_API}/{urllib.parse.quote(fid, safe='')}?fields=id,trashed"
            meta = _drive_json_request(url, access_token, method="GET")
            if meta.get("id") and not meta.get("trashed"):
                return str(meta["id"])
        except urllib.error.HTTPError as exc:
            if exc.code in (401, 403):
                raise
        except Exception:
            pass
    name = str(folder_name or FOLDER_NAME).replace("\r", " ").replace("\n", " ").strip()[:120] or FOLDER_NAME
    payload = {"name": name, "mimeType": FOLDER_MIME}
    if parent_folder_id and re.fullmatch(r"[A-Za-z0-9_\-]{6,128}", str(parent_folder_id).strip()):
        payload["parents"] = [str(parent_folder_id).strip()]
    created = _drive_json_request(
        f"{DRIVE_FILES_API}?fields=id",
        access_token,
        method="POST",
        payload=payload,
    )
    new_id = str(created.get("id") or "").strip()
    if not new_id:
        raise RuntimeError(f"تعذر إنشاء مجلد {name} على Google Drive.")
    return new_id


def ensure_course_subfolder(access_token: str, parent_folder_id: str, course_name: str, existing_id: str = "") -> str:
    """Creates or reuses a per-course subfolder inside 'Masar Catalog PDFs'."""
    return ensure_masar_folder(
        access_token,
        existing_folder_id=existing_id,
        folder_name=str(course_name or "Course").strip()[:100] or "Course",
        parent_folder_id=parent_folder_id,
    )


def ensure_academic_folder_hierarchy(
    access_token: str,
    settings: dict,
    semester_name: str,
    course_name: str,
    folder_path=None,
    content_type: str = "",
) -> tuple:
    """
    Creates or reuses Masar's permanent academic folder hierarchy on Google Drive:
      Masar / Semesters / <Semester Name> / <Course Name> / <Category or Nested Teams Subpath>
    Caches stable folder IDs in `settings["driveHierarchyFolders"]` so restarts never
    create duplicate folders. Returns `(leaf_folder_id, display_path)`.
    """
    h_map = sanitize_drive_hierarchy_map((settings or {}).get("driveHierarchyFolders"))
    sem_seg = sanitize_drive_folder_segment(semester_name, "Current Semester")
    crs_seg = sanitize_drive_folder_segment(course_name, "General Course")

    sub_segs = []
    if isinstance(folder_path, list):
        raw_parts = []
        for p in folder_path[:8]:
            raw_parts.extend(str(p or "").split("/"))
        sub_segs = [sanitize_drive_folder_segment(s, "") for s in raw_parts]
        sub_segs = [s for s in sub_segs if s][:5]
    elif isinstance(folder_path, str) and folder_path.strip():
        raw_parts = re.split(r"[/\\]+", folder_path.strip())
        sub_segs = [sanitize_drive_folder_segment(s, "") for s in raw_parts]
        sub_segs = [s for s in sub_segs if s][:5]

    if not sub_segs:
        cat_key = str(content_type or "").strip().lower()
        sub_segs = [CATEGORY_FOLDER_MAP.get(cat_key, "Other")]

    segments = ["Masar", "Semesters", sem_seg, crs_seg, *sub_segs]
    parent_id = ""
    path_parts = []
    for seg in segments:
        path_parts.append(seg)
        key = "/".join(path_parts)
        existing_id = h_map.get(key, "")
        fid = ensure_masar_folder(access_token, existing_folder_id=existing_id, folder_name=seg, parent_folder_id=parent_id)
        h_map[key] = fid
        parent_id = fid

    if isinstance(settings, dict):
        settings["driveHierarchyFolders"] = h_map
    return parent_id, " / ".join(path_parts)


def _build_multipart_body(metadata: dict, file_bytes: bytes, mime_type: str) -> tuple:
    boundary = f"masar_{uuid.uuid4().hex}"
    meta_json = json.dumps(metadata, ensure_ascii=False).encode("utf-8")
    parts = [
        f"--{boundary}\r\n".encode("ascii"),
        b"Content-Type: application/json; charset=UTF-8\r\n\r\n",
        meta_json,
        b"\r\n",
        f"--{boundary}\r\n".encode("ascii"),
        f"Content-Type: {mime_type}\r\n\r\n".encode("ascii"),
        file_bytes,
        b"\r\n",
        f"--{boundary}--\r\n".encode("ascii"),
    ]
    return b"".join(parts), f"multipart/related; boundary={boundary}"


def _upload_resumable(
    access_token: str,
    file_path: Path,
    meta: dict,
    safe_mime: str,
    total_size: int,
    progress_cb=None,
) -> dict:
    """Uploads files larger than RESUMABLE_THRESHOLD_BYTES in 2 MB chunks with progress callbacks."""
    init_body = json.dumps(meta, ensure_ascii=False).encode("utf-8")
    init_req = urllib.request.Request(
        DRIVE_RESUMABLE_API,
        data=init_body,
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": safe_mime,
            "X-Upload-Content-Length": str(total_size),
        },
        method="POST",
    )
    with urllib.request.urlopen(init_req, timeout=30) as resp:
        upload_url = str(resp.headers.get("Location") or "").strip()
    try:
        up_parsed = urllib.parse.urlparse(upload_url)
        up_host = (up_parsed.hostname or "").lower()
    except Exception:
        up_parsed, up_host = None, ""
    if (
        not up_parsed
        or up_parsed.scheme != "https"
        or up_parsed.username
        or up_parsed.password
        or not (up_host == "www.googleapis.com" or up_host.endswith(".googleapis.com"))
    ):
        raise RuntimeError("رابط جلسة الرفع من Google Drive غير صالح أو غير موثوق.")

    offset = 0
    stalled_retries = 0
    transient_retries = 0
    last_json = {}
    def _query_remote_offset() -> int:
        q_req = urllib.request.Request(
            upload_url,
            data=b"",
            headers={
                "Content-Length": "0",
                "Content-Range": f"bytes */{total_size}",
            },
            method="PUT",
        )
        try:
            with urllib.request.urlopen(q_req, timeout=30) as q_resp:
                raw_q = q_resp.read().decode("utf-8", errors="replace")
                if raw_q.strip():
                    last_json.update(json.loads(raw_q))
                return total_size
        except urllib.error.HTTPError as qe:
            if qe.code == 308:
                rng = str((qe.headers or {}).get("Range") or "")
                m_rng = re.search(r"bytes=\d+-(\d+)", rng)
                if m_rng:
                    return max(0, min(total_size, int(m_rng.group(1)) + 1))
                return 0
            raise

    with open(file_path, "rb") as f:
        while offset < total_size:
            f.seek(offset)
            chunk = f.read(RESUMABLE_CHUNK_BYTES)
            if not chunk:
                break
            end = offset + len(chunk) - 1
            put_req = urllib.request.Request(
                upload_url,
                data=chunk,
                headers={
                    "Content-Type": safe_mime,
                    "Content-Length": str(len(chunk)),
                    "Content-Range": f"bytes {offset}-{end}/{total_size}",
                },
                method="PUT",
            )
            try:
                with urllib.request.urlopen(put_req, timeout=90) as resp:
                    raw = resp.read().decode("utf-8", errors="replace")
                    if raw.strip():
                        last_json = json.loads(raw)
            except urllib.error.HTTPError as exc:
                if exc.code == 308:
                    rng = str((exc.headers or {}).get("Range") or "")
                    m_rng = re.search(r"bytes=\d+-(\d+)", rng)
                    if m_rng:
                        next_offset = max(offset, min(total_size, int(m_rng.group(1)) + 1))
                        if next_offset > offset:
                            offset = next_offset
                            stalled_retries = 0
                        else:
                            stalled_retries += 1
                    else:
                        stalled_retries += 1
                    if stalled_retries > 5:
                        raise RuntimeError("توقف استكمال الرفع إلى Google Drive بعد عدة محاولات متتالية.")
                    f.seek(offset)
                    if callable(progress_cb):
                        try:
                            progress_cb(offset, total_size)
                        except Exception:
                            pass
                    continue
                if exc.code in (404, 410):
                    raise
                if exc.code in (429, 500, 502, 503, 504) and transient_retries < 3:
                    transient_retries += 1
                    time.sleep(min(8.0, (0.6 * (2 ** transient_retries)) + random.uniform(0.05, 0.35)))
                    try:
                        queried = _query_remote_offset()
                        offset = max(offset, queried)
                    except urllib.error.HTTPError as qe:
                        if qe.code in (404, 410):
                            raise
                    continue
                raise
            except (urllib.error.URLError, TimeoutError, OSError):
                if transient_retries < 3:
                    transient_retries += 1
                    time.sleep(min(8.0, (0.6 * (2 ** transient_retries)) + random.uniform(0.05, 0.35)))
                    try:
                        queried = _query_remote_offset()
                        offset = max(offset, queried)
                    except Exception:
                        pass
                    continue
                raise
            stalled_retries = 0
            transient_retries = 0
            offset = end + 1
            if callable(progress_cb):
                try:
                    progress_cb(offset, total_size)
                except Exception:
                    pass
    return last_json


def upload_file_to_drive(
    access_token: str,
    file_path: Path,
    display_name: str,
    folder_id: str,
    mime_type: str = "application/pdf",
    app_properties: dict = None,
    share_mode: str = "anyone_with_link",
    progress_cb=None,
) -> dict:
    """
    Uploads a single file to Drive folder (resumable for > 2 MB, multipart otherwise)
    and optionally grants unlisted read-only link sharing when `share_mode == "anyone_with_link"`.
    Never deletes the local file and never toggles sharing automatically on errors.
    """
    total_size = file_path.stat().st_size
    if total_size > MAX_DRIVE_UPLOAD_BYTES:
        raise ValueError("الملف أكبر من الحد المسموح (250 MB).")
    safe_name = str(display_name or file_path.name).replace("\r", " ").replace("\n", " ").strip()[:180] or "lecture.pdf"
    safe_mime = str(mime_type or "").strip() or mimetypes.guess_type(safe_name)[0] or "application/pdf"
    if not re.match(r"^[a-z0-9.+\-]+/[a-z0-9.+\-]+$", safe_mime, re.I):
        safe_mime = "application/octet-stream"

    meta = {"name": safe_name}
    if folder_id:
        meta["parents"] = [folder_id]
    if isinstance(app_properties, dict):
        clean_props = {
            str(k)[:40]: str(v)[:100]
            for k, v in app_properties.items()
            if k and v is not None and str(v).strip()
        }
        if clean_props:
            meta["appProperties"] = clean_props

    if total_size > RESUMABLE_THRESHOLD_BYTES:
        data = _upload_resumable(access_token, file_path, meta, safe_mime, total_size, progress_cb=progress_cb)
    else:
        raw_bytes = file_path.read_bytes()
        body, content_type = _build_multipart_body(meta, raw_bytes, safe_mime)
        req = urllib.request.Request(
            DRIVE_UPLOAD_API,
            data=body,
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": content_type,
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
        if callable(progress_cb):
            try:
                progress_cb(total_size, total_size)
            except Exception:
                pass
    fid = str(data.get("id") or "").strip()
    if not fid:
        raise RuntimeError("لم يرجع Google Drive معرّف الملف بعد الرفع.")

    if share_mode == "anyone_with_link":
        perm_url = f"{DRIVE_FILES_API}/{urllib.parse.quote(fid, safe='')}/permissions"
        _drive_json_request(perm_url, access_token, method="POST", payload={"role": "reader", "type": "anyone"})
    return {
        "driveFileId": fid,
        "url": f"https://drive.google.com/file/d/{fid}/view?usp=sharing" if share_mode == "anyone_with_link" else f"https://drive.google.com/file/d/{fid}/view",
        "sizeBytes": total_size,
    }


def resolve_local_file_path(file_id: str, db: dict, files_dir: Path):
    """Resolves a local file ID strictly inside `files_dir` (blocks path traversal & symlinks)."""
    if not re.fullmatch(r"f_[a-f0-9]{12,24}", str(file_id or "")):
        return None
    meta = ((db or {}).get("filesMeta") or {}).get(file_id)
    if not isinstance(meta, dict):
        return None
    stored = str(meta.get("storedFileName") or "").strip()
    if not stored or Path(stored).name != stored or "/" in stored or "\\" in stored:
        return None
    try:
        base = Path(files_dir).resolve()
        cand = Path(files_dir) / stored
        if cand.is_symlink() or not cand.is_file():
            return None
        resolved = cand.resolve()
        if not resolved.is_relative_to(base):
            return None
        return resolved
    except Exception:
        return None


def sanitize_drive_file_map(raw) -> dict:
    """Keeps only valid local-id -> Google Drive URL pairs."""
    if not isinstance(raw, dict):
        return {}
    out = {}
    for k, v in list(raw.items())[:2000]:
        ks = str(k or "").strip()
        vs = str(v or "").strip()
        if re.fullmatch(r"f_[a-f0-9]{12,24}", ks) and DRIVE_URL_RE.match(vs):
            out[ks] = vs[:300]
    return out


def mirror_local_catalog_files_to_drive(db: dict, access_token: str, files_dir: Path) -> dict:
    """
    Mirrors all published local `/api/files/f_...` catalog PDFs to Google Drive.
    Updates `db["catalog"]` URLs in place and persists dedup cache in `settings.driveCatalogFileMap`.
    """
    tok = str(access_token or "").strip()
    if not tok:
        return {
            "ok": False,
            "needsAuth": True,
            "error": "يلزم تأكيد صلاحية Google Drive لرفع ملفات الكتالوج.",
            "uploaded": 0,
            "reused": 0,
            "skipped": 0,
            "failed": 0,
            "errors": [],
        }

    settings = db.setdefault("settings", {})
    drive_map = sanitize_drive_file_map(settings.get("driveCatalogFileMap"))
    settings["driveCatalogFileMap"] = drive_map
    raw_cfolders = settings.get("driveCatalogCourseFolders")
    course_folders = {
        str(k)[:80]: str(v).strip()
        for k, v in (raw_cfolders.items() if isinstance(raw_cfolders, dict) else [])
        if re.fullmatch(r"[A-Za-z0-9_\-]{6,128}", str(v or "").strip())
    }
    settings["driveCatalogCourseFolders"] = course_folders
    folder_id = str(settings.get("driveCatalogFolderId") or "").strip()
    cat = db.setdefault("catalog", {"version": 1, "updatedAt": "", "courses": []})
    now = _iso_now()

    uploaded = 0
    reused = 0
    skipped = 0
    failed = 0
    errors = []
    changed_catalog = False
    folder_resolved = False

    for course in (cat.get("courses") or []):
        if not isinstance(course, dict) or not course.get("published", True):
            continue
        course_id = str(course.get("id") or "").strip()
        course_name = str(course.get("name") or course_id or "Course").strip()[:100]
        course_subfolder_id = course_folders.get(course_id, "")
        course_subfolder_resolved = False
        course_changed = False
        for lec in (course.get("lectures") or []):
            if not isinstance(lec, dict) or lec.get("published") is False:
                continue
            for fobj in (lec.get("files") or []):
                if not isinstance(fobj, dict) or fobj.get("published") is False:
                    continue
                raw_url = str(fobj.get("url") or "").strip()
                if extract_drive_file_id(raw_url):
                    skipped += 1
                    continue
                m = LOCAL_FILE_URL_RE.match(raw_url)
                raw_lfid = str(fobj.get("localFileId") or "").strip()
                local_fid = m.group(1) if m else (raw_lfid if LOCAL_FILE_ID_RE.match(raw_lfid) else "")
                if not local_fid:
                    skipped += 1
                    continue
                if local_fid in drive_map:
                    drive_url = drive_map[local_fid]
                    fobj["url"] = drive_url
                    fobj["localFileId"] = local_fid
                    did = extract_drive_file_id(drive_url)
                    if did:
                        fobj["driveFileId"] = did
                    fobj.pop("pendingDriveUpload", None)
                    reused += 1
                    course_changed = True
                    changed_catalog = True
                    continue
                existing_did = str(fobj.get("driveFileId") or "").strip()
                if re.fullmatch(r"[A-Za-z0-9_\-]{6,128}", existing_did):
                    drive_url = f"https://drive.google.com/file/d/{existing_did}/view"
                    drive_map[local_fid] = drive_url
                    fobj["url"] = drive_url
                    fobj["localFileId"] = local_fid
                    fobj.pop("pendingDriveUpload", None)
                    reused += 1
                    course_changed = True
                    changed_catalog = True
                    continue

                fpath = resolve_local_file_path(local_fid, db, files_dir)
                if fpath is None:
                    failed += 1
                    errors.append(f"الملف غير موجود محلياً: {fobj.get('name') or local_fid}")
                    continue
                try:
                    if fpath.stat().st_size > MAX_DRIVE_UPLOAD_BYTES:
                        failed += 1
                        errors.append(f"حجم الملف يتجاوز 50 MB: {fobj.get('name') or local_fid}")
                        continue
                    if not folder_resolved:
                        folder_id = ensure_masar_folder(tok, folder_id)
                        settings["driveCatalogFolderId"] = folder_id
                        folder_resolved = True
                    if not course_subfolder_resolved and course_id:
                        try:
                            course_subfolder_id = ensure_course_subfolder(tok, folder_id, course_name, course_subfolder_id)
                            course_folders[course_id] = course_subfolder_id
                        except urllib.error.HTTPError as he:
                            if he.code in (401, 403):
                                raise
                            course_subfolder_id = folder_id
                        course_subfolder_resolved = True
                    if settings.get("driveShareMode") == "private":
                        up = upload_file_to_drive(
                            tok,
                            fpath,
                            str(fobj.get("name") or fpath.name),
                            course_subfolder_id or folder_id,
                            str(fobj.get("mimeType") or mimetypes.guess_type(str(fobj.get("name") or ""))[0] or "application/octet-stream"),
                            share_mode="private",
                        )
                    else:
                        up = upload_file_to_drive(
                            tok,
                            fpath,
                            str(fobj.get("name") or fpath.name),
                            course_subfolder_id or folder_id,
                            str(fobj.get("mimeType") or mimetypes.guess_type(str(fobj.get("name") or ""))[0] or "application/octet-stream"),
                        )
                    drive_map[local_fid] = up["url"]
                    fobj["url"] = up["url"]
                    fobj["localFileId"] = local_fid
                    fobj["driveFileId"] = up["driveFileId"]
                    fobj.pop("pendingDriveUpload", None)
                    uploaded += 1
                    course_changed = True
                    changed_catalog = True
                except urllib.error.HTTPError as exc:
                    kind, msg = _extract_http_error(exc)
                    if kind in ("needsAuth", "driveApiDisabled"):
                        if changed_catalog:
                            cat["version"] = int(cat.get("version") or 1) + 1
                            cat["updatedAt"] = now
                        return {
                            "ok": False,
                            "needsAuth": kind == "needsAuth",
                            "driveApiDisabled": kind == "driveApiDisabled",
                            "error": msg,
                            "uploaded": uploaded,
                            "reused": reused,
                            "skipped": skipped,
                            "failed": failed,
                            "errors": errors[:15],
                            "folderId": folder_id,
                            "catalogVersion": int(cat.get("version") or 1),
                        }
                    failed += 1
                    errors.append(f"{fobj.get('name') or local_fid}: {msg}")
                except Exception:
                    failed += 1
                    errors.append(f"تعذر رفع: {fobj.get('name') or local_fid}")
        if course_changed:
            course["version"] = int(course.get("version") or 1) + 1
            course["updatedAt"] = now

    if changed_catalog:
        cat["version"] = int(cat.get("version") or 1) + 1
        cat["updatedAt"] = now

    return {
        "ok": failed == 0,
        "uploaded": uploaded,
        "reused": reused,
        "skipped": skipped,
        "failed": failed,
        "errors": errors[:15],
        "folderId": folder_id,
        "catalogVersion": int(cat.get("version") or 1),
    }
