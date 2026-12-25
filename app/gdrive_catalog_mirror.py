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
import json
import mimetypes
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files"
DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,mimeType"
MAX_DRIVE_UPLOAD_BYTES = 50 * 1024 * 1024
LOCAL_FILE_URL_RE = re.compile(r"^/api/files/(f_[a-f0-9]{12,24})$")
DRIVE_URL_RE = re.compile(r"^https://drive\.google\.com/file/d/[A-Za-z0-9_\-]+/")
FOLDER_NAME = "Masar Catalog PDFs"
FOLDER_MIME = "application/vnd.google-apps.folder"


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
        detail = exc.read().decode("utf-8", errors="ignore")[:320]
    except Exception:
        pass
    low = detail.lower()
    if exc.code == 401:
        return "needsAuth", "انتهت صلاحية جلسة Google Drive — أعد التأكيد بحساب Google."
    if exc.code == 403 and ("accessnotconfigured" in low or "drive api has not been used" in low or "disabled" in low):
        return "driveApiDisabled", "فعّل Google Drive API مرة واحدة في Google Cloud Console لمشروع Firebase الخاص بك ثم أعد المحاولة."
    if exc.code == 403:
        return "needsAuth", "لم تُمنح صلاحية Google Drive (drive.file) — أعد التأكيد ووافق على الصلاحية."
    return "error", f"Google Drive HTTP {exc.code}"


def ensure_masar_folder(access_token: str, existing_folder_id: str = "") -> str:
    """Reuses existing non-trashed folder or creates 'Masar Catalog PDFs'."""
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
    created = _drive_json_request(
        f"{DRIVE_FILES_API}?fields=id",
        access_token,
        method="POST",
        payload={"name": FOLDER_NAME, "mimeType": FOLDER_MIME},
    )
    new_id = str(created.get("id") or "").strip()
    if not new_id:
        raise RuntimeError("تعذر إنشاء مجلد Masar Catalog PDFs على Google Drive.")
    return new_id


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


def upload_file_to_drive(
    access_token: str,
    file_path: Path,
    display_name: str,
    folder_id: str,
    mime_type: str = "application/pdf",
) -> dict:
    """Uploads a single file to Drive folder and grants unlisted read-only link sharing."""
    raw_bytes = file_path.read_bytes()
    if len(raw_bytes) > MAX_DRIVE_UPLOAD_BYTES:
        raise ValueError("الملف أكبر من الحد المسموح (50 MB).")
    safe_name = str(display_name or file_path.name).replace("\r", " ").replace("\n", " ").strip()[:180] or "lecture.pdf"
    safe_mime = str(mime_type or "").strip() or mimetypes.guess_type(safe_name)[0] or "application/pdf"
    if not re.match(r"^[a-z0-9.+\-]+/[a-z0-9.+\-]+$", safe_mime, re.I):
        safe_mime = "application/octet-stream"

    meta = {"name": safe_name}
    if folder_id:
        meta["parents"] = [folder_id]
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
    fid = str(data.get("id") or "").strip()
    if not fid:
        raise RuntimeError("لم يرجع Google Drive معرّف الملف بعد الرفع.")

    perm_url = f"{DRIVE_FILES_API}/{urllib.parse.quote(fid, safe='')}/permissions"
    _drive_json_request(perm_url, access_token, method="POST", payload={"role": "reader", "type": "anyone"})
    return {
        "driveFileId": fid,
        "url": f"https://drive.google.com/file/d/{fid}/view?usp=sharing",
        "sizeBytes": len(raw_bytes),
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
        course_changed = False
        for lec in (course.get("lectures") or []):
            if not isinstance(lec, dict) or lec.get("published") is False:
                continue
            for fobj in (lec.get("files") or []):
                if not isinstance(fobj, dict) or fobj.get("published") is False:
                    continue
                raw_url = str(fobj.get("url") or "").strip()
                m = LOCAL_FILE_URL_RE.match(raw_url)
                if not m:
                    skipped += 1
                    continue
                local_fid = m.group(1)
                if local_fid in drive_map:
                    fobj["url"] = drive_map[local_fid]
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
                    up = upload_file_to_drive(
                        tok,
                        fpath,
                        str(fobj.get("name") or fpath.name),
                        folder_id,
                        str(fobj.get("mimeType") or "application/pdf"),
                    )
                    drive_map[local_fid] = up["url"]
                    fobj["url"] = up["url"]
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
