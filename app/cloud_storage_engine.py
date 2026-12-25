#!/usr/bin/env python3
"""
Masar Persistent Google Drive Cloud Storage & Recovery Engine (stdlib-only)
Separates local file availability (`data/files/`) from permanent Google Drive storage:
- Normalizes rich persistent metadata (`driveFileId`, `driveFolderId`, `driveFolderPath`,
  `cloudAccountUid`, `sha256`, `cloudSha256`, `localAvailable`, `cloudAvailable`,
  `uploadedAt`, `lastVerifiedAt`, `cloudVersions[]`, `localChanged`).
- Classifies every academic file into one of 7 exact Arabic states.
- Safe «تحرير مساحة على الجهاز» (verifies remote existence & checksum/size before deleting
  ONLY Masar's local copy inside `data/files/`; NEVER deletes Drive or OneDrive originals).
- Downloads cloud copies back to `data/files/` and verifies checksums.
- Explicit version protection (flags local edits without silently overwriting cloud files).
- Private recoverable cloud catalog manifest (`build_private_cloud_manifest`,
  `merge_recovered_cloud_manifest`) — strictly excludes grade sheets, tokens, and private notes.
"""

import datetime
import hashlib
import mimetypes
import re
import tempfile
from pathlib import Path

import gdrive_catalog_mirror as gdm

ALLOWED_DOWNLOAD_EXTS = frozenset((
    ".pdf", ".pptx", ".ppt", ".docx", ".doc", ".xlsx", ".xls",
    ".csv", ".txt", ".zip", ".png", ".jpg", ".jpeg", ".webp",
))
SAFE_MANIFEST_ID_RE = re.compile(r"^[A-Za-z0-9_\-]{3,80}$")
SAFE_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

STORAGE_STATUS_LABELS_AR = {
    "local_only": "محفوظ على الجهاز",
    "cloud_only": "محفوظ على Google Drive",
    "both": "متاح على الجهاز والسحابة",
    "pending": "في انتظار الرفع",
    "failed": "فشل الرفع",
    "cloud_unavailable": "النسخة السحابية غير متاحة",
    "teams_link_only": "رابط Microsoft Teams فقط",
}

VALID_UPLOAD_STATUSES = frozenset(("none", "pending", "uploaded", "failed", "cloud_unavailable"))


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def enrich_file_meta(meta: dict, file_id: str, files_dir: Path = None) -> dict:
    """Non-destructively ensures a `filesMeta[fileId]` record carries all persistent storage fields."""
    m = dict(meta or {})
    m.setdefault("id", file_id)
    stored = str(m.get("storedFileName") or "").strip()
    local_ok = False
    if files_dir is not None and stored and Path(stored).name == stored and "/" not in stored and "\\" not in stored:
        try:
            cand = Path(files_dir) / stored
            local_ok = (not cand.is_symlink()) and cand.is_file() and cand.resolve().is_relative_to(Path(files_dir).resolve())
        except Exception:
            local_ok = False
    elif stored:
        local_ok = bool(m.get("localAvailable", True))

    drive_id = str(m.get("driveFileId") or gdm.extract_drive_file_id(str(m.get("driveUrl") or ""))).strip()
    if drive_id and not gdm.DRIVE_ID_RE.fullmatch(drive_id):
        drive_id = ""
    raw_up_status = str(m.get("uploadStatus") or m.get("syncState") or "").strip().lower()
    if raw_up_status == "cloud_unavailable":
        cloud_ok = False
    elif drive_id:
        cloud_ok = bool(m.get("cloudAvailable", True))
    else:
        cloud_ok = False

    versions = []
    if isinstance(m.get("cloudVersions"), list):
        for v in m["cloudVersions"][-20:]:
            if isinstance(v, dict) and gdm.DRIVE_ID_RE.fullmatch(str(v.get("driveFileId") or "")):
                versions.append({
                    "driveFileId": str(v["driveFileId"]),
                    "sha256": str(v.get("sha256") or "")[:64],
                    "uploadedAt": str(v.get("uploadedAt") or "")[:60],
                    "sizeBytes": max(0, int(v.get("sizeBytes") or 0)),
                })

    for bad_k in ("accessToken", "refreshToken", "driveAccessToken", "authorization", "idToken", "syncToken"):
        m.pop(bad_k, None)

    m["localAvailable"] = local_ok
    m["cloudAvailable"] = cloud_ok
    m["driveFileId"] = drive_id
    m["driveFolderId"] = str(m.get("driveFolderId") or "")[:128]
    m["driveFolderPath"] = str(m.get("driveFolderPath") or "")[:360]
    m["cloudAccountUid"] = str(m.get("cloudAccountUid") or "")[:160]
    m["sha256"] = str(m.get("sha256") or "")[:64]
    m["cloudSha256"] = str(m.get("cloudSha256") or (m["sha256"] if cloud_ok else ""))[:64]
    m["uploadedAt"] = str(m.get("uploadedAt") or "")[:60]
    m["lastVerifiedAt"] = str(m.get("lastVerifiedAt") or "")[:60]
    m["cloudVersions"] = versions
    m["localChanged"] = bool(local_ok and drive_id and m["sha256"] and m["cloudSha256"] and m["sha256"] != m["cloudSha256"])
    if raw_up_status in VALID_UPLOAD_STATUSES:
        m["uploadStatus"] = raw_up_status
    elif cloud_ok:
        m["uploadStatus"] = "uploaded"
    elif drive_id and not cloud_ok:
        m["uploadStatus"] = "cloud_unavailable"
    else:
        m["uploadStatus"] = "none"
    return m


def classify_file_storage_status(file_rec: dict, queue_status: str = "") -> dict:
    """Returns exact 1-of-7 Arabic storage status + available safe user actions."""
    local_ok = bool(file_rec.get("localAvailable"))
    cloud_ok = bool(file_rec.get("cloudAvailable"))
    drive_id = str(file_rec.get("driveFileId") or "").strip()
    orig_url = str(file_rec.get("originalUrl") or file_rec.get("url") or "").strip()
    up_status = str(file_rec.get("uploadStatus") or "").strip()
    q_st = str(queue_status or "").strip()
    local_changed = bool(file_rec.get("localChanged"))

    if up_status == "cloud_unavailable" or (drive_id and not cloud_ok):
        code = "cloud_unavailable"
    elif local_ok and cloud_ok and drive_id:
        code = "both"
    elif (not local_ok) and cloud_ok and drive_id:
        code = "cloud_only"
    elif q_st == "failed" or up_status == "failed":
        code = "failed"
    elif q_st in ("pending", "preparing", "uploading", "verifying", "waiting_for_permission", "waiting_for_network", "paused"):
        code = "pending"
    elif local_ok:
        code = "local_only"
    elif orig_url.startswith(("https://", "http://")) and not gdm.extract_drive_file_id(orig_url):
        code = "teams_link_only"
    else:
        code = "cloud_unavailable" if drive_id else "local_only"

    actions = []
    if local_ok:
        actions.append("open_local")
    if cloud_ok and drive_id:
        actions.append("preview_drive")
        if not local_ok:
            actions.append("download_local")
        actions.append("verify_cloud")
    if local_ok and cloud_ok and drive_id and not local_changed:
        actions.append("free_local")
    if local_ok and local_changed and drive_id:
        actions.append("update_cloud_version")
    if code == "failed":
        actions.append("retry_upload")
    return {
        "code": code,
        "label": STORAGE_STATUS_LABELS_AR[code],
        "localAvailable": local_ok,
        "cloudAvailable": cloud_ok,
        "driveFileId": drive_id,
        "localChanged": local_changed,
        "actions": actions,
    }


def list_managed_files_status(db: dict, files_dir: Path = None) -> dict:
    """Produces unified persistent status list for all managed files & Teams link-only entries."""
    q_state = db.get("syncQueue") if isinstance(db.get("syncQueue"), dict) else {}
    latest_q = {}
    for job in (q_state.get("jobs") or []):
        if not isinstance(job, dict):
            continue
        for it in (job.get("items") or []):
            if isinstance(it, dict) and it.get("localFileId") and str(it["localFileId"]) not in latest_q:
                latest_q[str(it["localFileId"])] = str(it.get("status") or "")

    course_by_lfid = {}
    teams_links = []
    cat = db.get("catalog") if isinstance(db.get("catalog"), dict) else {}
    for c in (cat.get("courses") or []):
        if not isinstance(c, dict):
            continue
        cid = str(c.get("id") or "")
        cname = str(c.get("name") or "")
        for lec in (c.get("lectures") or []):
            if not isinstance(lec, dict):
                continue
            for fobj in (lec.get("files") or []):
                if not isinstance(fobj, dict):
                    continue
                lfid = gdm._extract_local_file_id(fobj)
                if lfid:
                    course_by_lfid[lfid] = {
                        "courseId": cid,
                        "courseName": cname,
                        "lectureTitle": str(lec.get("title") or ""),
                        "folder": str(fobj.get("folder") or lec.get("folder") or ""),
                        "driveFileId": str(fobj.get("driveFileId") or gdm.extract_drive_file_id(str(fobj.get("url") or ""))),
                    }
                else:
                    raw_u = str(fobj.get("url") or "").strip()
                    if raw_u.startswith(("https://", "http://")) and not gdm.extract_drive_file_id(raw_u):
                        teams_links.append({
                            "id": str(fobj.get("id") or ""),
                            "name": str(fobj.get("name") or ""),
                            "courseId": cid,
                            "courseName": cname,
                            "url": raw_u,
                            "status": classify_file_storage_status({"originalUrl": raw_u, "localAvailable": False, "cloudAvailable": False}),
                        })

    files_out = []
    counts = {k: 0 for k in STORAGE_STATUS_LABELS_AR}
    local_bytes = 0
    fm = db.get("filesMeta") if isinstance(db.get("filesMeta"), dict) else {}
    for fid, raw_m in fm.items():
        if not isinstance(raw_m, dict):
            continue
        em = enrich_file_meta(raw_m, fid, files_dir=files_dir)
        cinfo = course_by_lfid.get(fid, {})
        if not em["driveFileId"] and cinfo.get("driveFileId"):
            em["driveFileId"] = cinfo["driveFileId"]
            em["cloudAvailable"] = True
        st = classify_file_storage_status(em, queue_status=latest_q.get(fid, ""))
        counts[st["code"]] = counts.get(st["code"], 0) + 1
        if em["localAvailable"]:
            local_bytes += max(0, int(em.get("sizeBytes") or 0))
        files_out.append({
            "id": fid,
            "name": str(em.get("originalName") or em.get("name") or fid),
            "courseId": cinfo.get("courseId") or str(em.get("courseId") or ""),
            "courseName": cinfo.get("courseName") or "",
            "folder": cinfo.get("folder") or "",
            "driveFileId": em["driveFileId"],
            "driveFolderId": em["driveFolderId"],
            "driveFolderPath": em["driveFolderPath"],
            "sizeBytes": int(em.get("sizeBytes") or 0),
            "mimeType": str(em.get("mimeType") or "application/pdf"),
            "sha256": em["sha256"],
            "cloudSha256": em["cloudSha256"],
            "localAvailable": em["localAvailable"],
            "cloudAvailable": em["cloudAvailable"],
            "localChanged": em["localChanged"],
            "uploadedAt": em["uploadedAt"],
            "lastVerifiedAt": em["lastVerifiedAt"],
            "cloudVersionsCount": len(em["cloudVersions"]),
            "status": st,
        })

    counts["teams_link_only"] += len(teams_links)
    return {
        "ok": True,
        "summary": {
            "totalManaged": len(files_out),
            "localBytes": local_bytes,
            "counts": counts,
            "teamsLinksCount": len(teams_links),
        },
        "files": files_out,
        "teamsLinks": teams_links[:200],
    }


def verify_single_cloud_file(db: dict, file_id: str, access_token: str) -> dict:
    """Verifies a single managed file's Google Drive copy and persists status."""
    fm = db.setdefault("filesMeta", {})
    raw_m = fm.get(file_id)
    if not isinstance(raw_m, dict):
        return {"ok": False, "error": "الملف غير موجود."}
    did = str(raw_m.get("driveFileId") or gdm.extract_drive_file_id(str(raw_m.get("driveUrl") or ""))).strip()
    if not did:
        return {"ok": False, "error": "لا توجد نسخة سحابية مرتبطة بهذا الملف."}
    ver = gdm.verify_remote_drive_file(access_token, did)
    now = _iso_now()
    if ver.get("ok"):
        raw_m["cloudAvailable"] = True
        raw_m["uploadStatus"] = "uploaded"
        raw_m["lastVerifiedAt"] = now
        raw_m["driveFileId"] = did
        if (ver.get("appProperties") or {}).get("masarSha256"):
            raw_m["cloudSha256"] = str(ver["appProperties"]["masarSha256"])[:64]
        _sync_catalog_file_cloud_fields(db, file_id, did, cloud_available=True, verified_at=now)
        return {"ok": True, "cloudAvailable": True, "driveFileId": did, "lastVerifiedAt": now, "remote": ver}
    if ver.get("notFound"):
        raw_m["cloudAvailable"] = False
        raw_m["uploadStatus"] = "cloud_unavailable"
        raw_m["lastVerifiedAt"] = now
        _sync_catalog_file_cloud_fields(db, file_id, did, cloud_available=False, verified_at=now)
        return {"ok": False, "cloudAvailable": False, "driveFileId": did, "label": STORAGE_STATUS_LABELS_AR["cloud_unavailable"], "error": "النسخة السحابية غير متاحة أو تم حذفها من Google Drive."}
    return {"ok": False, "error": ver.get("error") or "تعذر التحقق من Google Drive حالياً."}


def free_local_storage(db: dict, file_id: str, files_dir: Path, access_token: str, confirmed: bool = False) -> dict:
    """
    Safely frees Masar-managed local disk copy inside `data/files/` ONLY after:
    1. Explicit user confirmation (`confirmed=True`).
    2. Live Google Drive verification confirming the cloud copy exists & is not trashed.
    3. Content checksum / size match confirming no un-uploaded local edits will be lost.
    Preserves ALL metadata, course association, and Google Drive references.
    NEVER touches OneDrive folders or deletes the Google Drive file.
    """
    if not confirmed:
        return {"ok": False, "error": "يلزم تأكيد المستخدم قبل تحرير المساحة على الجهاز."}
    if not str(access_token or "").strip():
        return {"ok": False, "needsAuth": True, "error": "يلزم تأكيد صلاحية Google Drive للتحقق من النسخة السحابية أولاً."}

    fm = db.setdefault("filesMeta", {})
    raw_m = fm.get(file_id)
    if not isinstance(raw_m, dict):
        return {"ok": False, "error": "الملف غير موجود."}
    did = str(raw_m.get("driveFileId") or gdm.extract_drive_file_id(str(raw_m.get("driveUrl") or ""))).strip()
    if not did:
        return {"ok": False, "error": "لا يمكن حذف النسخة المحلية لأنه لا توجد نسخة محفوظة على Google Drive."}

    fpath = gdm.resolve_local_file_path(file_id, db, files_dir)
    if fpath is None:
        raw_m["localAvailable"] = False
        return {"ok": False, "error": "الملف غير موجود محلياً داخل مجلد مسار."}

    local_sha = gdm.compute_file_sha256(fpath)
    local_size = fpath.stat().st_size

    ver = gdm.verify_remote_drive_file(access_token, did)
    if not ver.get("ok"):
        if ver.get("notFound"):
            raw_m["cloudAvailable"] = False
            raw_m["uploadStatus"] = "cloud_unavailable"
            return {"ok": False, "mutated": True, "error": "تم إلغاء الحذف المحلي لأن النسخة السحابية غير متاحة أو تعذر التحقق منها."}
        return {"ok": False, "error": "تم إلغاء الحذف المحلي لأن النسخة السحابية غير متاحة أو تعذر التحقق منها."}

    remote_sha = str((ver.get("appProperties") or {}).get("masarSha256") or "").strip().lower()
    if remote_sha and remote_sha != local_sha.lower():
        raw_m["sha256"] = local_sha
        raw_m["cloudSha256"] = remote_sha
        raw_m["localChanged"] = True
        return {"ok": False, "mutated": True, "error": "النسخة المحلية معدّلة وتختلف عن النسخة على Google Drive — حدّث النسخة السحابية أولاً حتى لا تفقد تعديلاتك."}
    remote_size = int(ver.get("size") or 0)
    if not remote_sha:
        if remote_size <= 0 or (local_size > 0 and remote_size != local_size):
            return {"ok": False, "error": "تعذر التحقق من تطابق محتوى أو حجم النسخة على Google Drive — تم الاحتفاظ بالنسخة المحلية لحماية بياناتك."}

    fpath.unlink()
    now = _iso_now()
    raw_m["storedFileName"] = ""
    raw_m["localAvailable"] = False
    raw_m["cloudAvailable"] = True
    raw_m["sha256"] = local_sha
    raw_m["cloudSha256"] = remote_sha or local_sha
    raw_m["lastVerifiedAt"] = now
    raw_m["uploadStatus"] = "uploaded"
    raw_m["localChanged"] = False
    _sync_catalog_file_cloud_fields(db, file_id, did, cloud_available=True, verified_at=now)
    return {"ok": True, "freedBytes": local_size, "driveFileId": did, "localAvailable": False, "cloudAvailable": True}


def download_cloud_copy_to_local(db: dict, file_id: str, files_dir: Path, access_token: str) -> dict:
    """Downloads a verified Google Drive copy back into `data/files/` and restores `localAvailable=True`."""
    if not gdm.LOCAL_FILE_ID_RE.fullmatch(str(file_id or "")):
        return {"ok": False, "error": "معرّف الملف المحلي غير صالح."}
    fm = db.setdefault("filesMeta", {})
    raw_m = fm.get(file_id)
    if not isinstance(raw_m, dict):
        return {"ok": False, "error": "الملف غير موجود."}
    did = str(raw_m.get("driveFileId") or gdm.extract_drive_file_id(str(raw_m.get("driveUrl") or ""))).strip()
    if not did:
        return {"ok": False, "error": "لا توجد نسخة سحابية مرتبطة بهذا الملف."}
    raw_bytes = gdm.download_file_from_drive(access_token, did)
    actual_sha = hashlib.sha256(raw_bytes).hexdigest()
    expected_sha = str(raw_m.get("cloudSha256") or "").strip().lower()
    if expected_sha and re.fullmatch(r"[a-f0-9]{64}", expected_sha) and actual_sha != expected_sha:
        return {"ok": False, "error": "فشل التحقق من سلامة الملف المحمّل (SHA-256 غير مطابق)."}

    orig_name = str(raw_m.get("originalName") or f"{file_id}.pdf")
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_DOWNLOAD_EXTS:
        ext = ".pdf"
    stored_name = f"{file_id}{ext}"
    files_dir.mkdir(parents=True, exist_ok=True)
    base = files_dir.resolve()
    target = files_dir / stored_name
    if target.is_symlink() or not target.resolve().is_relative_to(base):
        return {"ok": False, "error": "مسار حفظ الملف غير آمن."}
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(dir=str(files_dir), prefix=f".{file_id}_", suffix=".tmp", delete=False) as tf:
            tmp_path = Path(tf.name)
            tf.write(raw_bytes)
        tmp_path.replace(target)
    except Exception:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)
        raise

    now = _iso_now()
    raw_m["storedFileName"] = stored_name
    raw_m["sizeBytes"] = len(raw_bytes)
    raw_m["sha256"] = actual_sha
    raw_m["localAvailable"] = True
    raw_m["cloudAvailable"] = True
    raw_m["lastVerifiedAt"] = now
    raw_m["localChanged"] = False
    _sync_catalog_file_cloud_fields(db, file_id, did, cloud_available=True, verified_at=now)
    return {"ok": True, "fileId": file_id, "storedFileName": stored_name, "sizeBytes": len(raw_bytes), "sha256": actual_sha}


def update_cloud_version(
    db: dict,
    file_id: str,
    files_dir: Path,
    access_token: str,
    mode: str = "new_version",
) -> dict:
    """
    Explicit version update when a local file's content hash differs from its cloud copy.
    - `mode="new_version"` (default): preserves old Drive file & records it in `cloudVersions[]`.
    - `mode="overwrite"`: explicitly patches existing Drive file content after recording old hash.
    """
    fm = db.setdefault("filesMeta", {})
    raw_m = fm.get(file_id)
    if not isinstance(raw_m, dict):
        return {"ok": False, "error": "الملف غير موجود."}
    fpath = gdm.resolve_local_file_path(file_id, db, files_dir)
    if fpath is None:
        return {"ok": False, "error": "الملف المحلي غير موجود للتحديث."}

    new_sha = gdm.compute_file_sha256(fpath)
    old_did = str(raw_m.get("driveFileId") or "").strip()
    old_sha = str(raw_m.get("cloudSha256") or "").strip()
    old_size = int(raw_m.get("sizeBytes") or 0)
    old_up = str(raw_m.get("uploadedAt") or "")
    mime = str(raw_m.get("mimeType") or mimetypes.guess_type(fpath.name)[0] or "application/pdf")
    now = _iso_now()
    share_mode = "private" if (db.get("settings") or {}).get("driveShareMode") == "private" else "anyone_with_link"

    versions = list(raw_m.get("cloudVersions") or [])
    if mode == "overwrite" and old_did:
        up = gdm.update_drive_file_content(
            access_token, old_did, fpath, mime_type=mime,
            app_properties={"masarFileId": file_id, "masarSha256": new_sha},
        )
    else:
        if old_did:
            versions.append({"driveFileId": old_did, "sha256": old_sha, "uploadedAt": old_up, "sizeBytes": old_size})
        folder_id = str(raw_m.get("driveFolderId") or (db.get("settings") or {}).get("driveCatalogFolderId") or "")
        up = gdm.upload_file_to_drive(
            access_token, fpath, str(raw_m.get("originalName") or fpath.name), folder_id,
            mime_type=mime,
            app_properties={"masarFileId": file_id, "masarSha256": new_sha},
            share_mode=share_mode,
        )

    new_did = up["driveFileId"]
    raw_m["driveFileId"] = new_did
    raw_m["driveUrl"] = up["url"]
    raw_m["sha256"] = new_sha
    raw_m["cloudSha256"] = new_sha
    raw_m["sizeBytes"] = up["sizeBytes"]
    raw_m["uploadedAt"] = now
    raw_m["lastVerifiedAt"] = now
    raw_m["cloudAvailable"] = True
    raw_m["localChanged"] = False
    raw_m["uploadStatus"] = "uploaded"
    raw_m["cloudVersions"] = versions[-20:]
    # Update dedup caches so sync_queue_engine won't revert to old_did
    s_cur = db.setdefault("settings", {})
    dmap = gdm.sanitize_drive_file_map(s_cur.get("driveCatalogFileMap"))
    dmap[file_id] = up["url"]
    s_cur["driveCatalogFileMap"] = dmap
    cid_meta = str(raw_m.get("courseId") or "").strip()
    if cid_meta and re.fullmatch(r"[a-f0-9]{64}", new_sha):
        hmap = gdm.sanitize_drive_hash_map(s_cur.get("driveCatalogHashMap"))
        hmap[f"{cid_meta}:{new_sha}"] = up["url"]
        s_cur["driveCatalogHashMap"] = hmap
    _sync_catalog_file_cloud_fields(db, file_id, new_did, cloud_available=True, verified_at=now, drive_url=up["url"], sha256=new_sha)
    return {"ok": True, "driveFileId": new_did, "url": up["url"], "versionsCount": len(raw_m["cloudVersions"])}


def _sync_catalog_file_cloud_fields(db: dict, local_fid: str, drive_id: str, cloud_available: bool = True, verified_at: str = "", drive_url: str = "", sha256: str = "") -> None:
    cat = db.get("catalog") if isinstance(db.get("catalog"), dict) else {}
    for c in (cat.get("courses") or []):
        if not isinstance(c, dict):
            continue
        for lec in (c.get("lectures") or []):
            if not isinstance(lec, dict):
                continue
            for fobj in (lec.get("files") or []):
                if not isinstance(fobj, dict):
                    continue
                if gdm._extract_local_file_id(fobj) == local_fid:
                    fobj["driveFileId"] = drive_id
                    fobj["cloudAvailable"] = bool(cloud_available)
                    if verified_at:
                        fobj["driveVerifiedAt"] = verified_at
                    if drive_url:
                        fobj["url"] = drive_url
                    if sha256:
                        fobj["contentSha256"] = sha256


def build_private_cloud_manifest(db: dict) -> dict:
    """
    Builds a private, recoverable cloud catalog manifest stored ONLY under
    `users/{uid}/masar/drive_manifest` (NEVER in `public/catalog`).
    Strictly excludes gradeSheets, OAuth tokens, API keys, sync tokens, and private notes.
    """
    s = db.get("settings") or {}
    cat = db.get("catalog") if isinstance(db.get("catalog"), dict) else {}
    fm = db.get("filesMeta") if isinstance(db.get("filesMeta"), dict) else {}

    semesters = [
        {"id": str(sm.get("id") or ""), "name": str(sm.get("name") or ""), "status": str(sm.get("status") or "active")}
        for sm in (db.get("semesters") or [])
        if isinstance(sm, dict) and sm.get("id")
    ]
    courses_out = []
    files_out = []
    seen_fids = set()

    for c in (cat.get("courses") or []):
        if not isinstance(c, dict) or not c.get("id"):
            continue
        cid = str(c["id"])
        courses_out.append({
            "id": cid,
            "name": str(c.get("name") or ""),
            "code": str(c.get("code") or ""),
            "color": str(c.get("color") or "#6874ee"),
            "semesterId": str(c.get("semesterId") or ""),
            "published": bool(c.get("published", True)),
            "teamsFolders": list(c.get("teamsFolders") or [])[:200],
        })
        for lec in (c.get("lectures") or []):
            if not isinstance(lec, dict):
                continue
            lid = str(lec.get("id") or "")
            ltitle = str(lec.get("title") or "")
            lfolder = str(lec.get("folder") or "General")
            for fobj in (lec.get("files") or []):
                if not isinstance(fobj, dict):
                    continue
                lfid = gdm._extract_local_file_id(fobj)
                did = str(fobj.get("driveFileId") or gdm.extract_drive_file_id(str(fobj.get("url") or ""))).strip()
                if not did:
                    continue
                rec_id = lfid or str(fobj.get("id") or did)
                if rec_id in seen_fids:
                    continue
                seen_fids.add(rec_id)
                em = enrich_file_meta(fm.get(lfid) or {}, rec_id) if lfid else {}
                files_out.append({
                    "id": rec_id,
                    "originalName": str(fobj.get("name") or em.get("originalName") or rec_id)[:180],
                    "driveFileId": did,
                    "driveFolderId": str(em.get("driveFolderId") or fobj.get("driveFolderId") or "")[:128],
                    "driveFolderPath": str(em.get("driveFolderPath") or fobj.get("driveFolderPath") or "")[:360],
                    "courseId": cid,
                    "lectureId": lid,
                    "lectureTitle": ltitle[:180],
                    "folder": str(fobj.get("folder") or lfolder)[:300],
                    "folderPath": list(fobj.get("folderPath") or [])[:8],
                    "sizeBytes": int(em.get("sizeBytes") or fobj.get("sizeBytes") or 0),
                    "mimeType": str(em.get("mimeType") or fobj.get("mimeType") or "application/pdf")[:120],
                    "sha256": str(em.get("cloudSha256") or em.get("sha256") or fobj.get("contentSha256") or "")[:64],
                    "uploadedAt": str(em.get("uploadedAt") or "")[:60],
                    "lastVerifiedAt": str(em.get("lastVerifiedAt") or fobj.get("driveVerifiedAt") or "")[:60],
                    "source": str(fobj.get("source") or lec.get("source") or "teams")[:32],
                    "cloudVersions": list(em.get("cloudVersions") or [])[:10],
                })

    return {
        "manifestVersion": 1,
        "updatedAt": _iso_now(),
        "accountUid": str(s.get("firebaseUid") or "")[:160],
        "semesters": semesters[:20],
        "hierarchyFolders": gdm.sanitize_drive_hierarchy_map(s.get("driveHierarchyFolders")),
        "courses": courses_out[:60],
        "files": files_out[:1000],
    }


def merge_recovered_cloud_manifest(db: dict, manifest: dict) -> dict:
    """
    Safely merges a recovered private cloud catalog manifest into `db` (e.g. after reinstall
    or moving to a new computer). NEVER overwrites unrelated local tasks, studyNotes,
    courseGrades, gradeSheets, or personal settings.
    """
    if not isinstance(manifest, dict) or not isinstance(manifest.get("files"), list):
        return {"ok": False, "error": "بيان السحابة غير صالح للاستعادة."}

    s = db.setdefault("settings", {})
    cur_hm = gdm.sanitize_drive_hierarchy_map(s.get("driveHierarchyFolders"))
    cur_hm.update(gdm.sanitize_drive_hierarchy_map(manifest.get("hierarchyFolders")))
    s["driveHierarchyFolders"] = cur_hm

    cat = db.setdefault("catalog", {"version": 1, "updatedAt": "", "courses": []})
    cat_courses = cat.setdefault("courses", [])
    course_idx = {str(c.get("id")): c for c in cat_courses if isinstance(c, dict) and c.get("id")}

    courses_added = 0
    for mc in (manifest.get("courses") or []):
        if not isinstance(mc, dict) or not mc.get("id"):
            continue
        cid = str(mc["id"]).strip()
        if not SAFE_MANIFEST_ID_RE.fullmatch(cid):
            continue
        if cid not in course_idx:
            raw_col = str(mc.get("color") or "#6874ee").strip()
            new_c = {
                "id": cid,
                "name": str(mc.get("name") or cid)[:140],
                "code": str(mc.get("code") or "")[:40],
                "color": raw_col if SAFE_HEX_COLOR_RE.fullmatch(raw_col) else "#6874ee",
                "semesterId": str(mc.get("semesterId") or "")[:64],
                "published": bool(mc.get("published", True)),
                "teamsFolders": list(mc.get("teamsFolders") or [])[:200],
                "lectures": [],
            }
            cat_courses.append(new_c)
            course_idx[cid] = new_c
            courses_added += 1

    fm = db.setdefault("filesMeta", {})
    files_recovered = 0
    for mf in (manifest.get("files") or []):
        if not isinstance(mf, dict):
            continue
        did = str(mf.get("driveFileId") or "").strip()
        fid = str(mf.get("id") or "").strip()
        if not did or not gdm.DRIVE_ID_RE.fullmatch(did) or not SAFE_MANIFEST_ID_RE.fullmatch(fid):
            continue
        clean_folder_id = str(mf.get("driveFolderId") or "").strip()
        if clean_folder_id and not gdm.DRIVE_ID_RE.fullmatch(clean_folder_id):
            clean_folder_id = ""
        clean_versions = [
            {
                "driveFileId": str(v["driveFileId"]).strip(),
                "sha256": str(v.get("sha256") or "")[:64],
                "uploadedAt": str(v.get("uploadedAt") or "")[:60],
                "sizeBytes": max(0, int(v.get("sizeBytes") or 0)),
            }
            for v in (mf.get("cloudVersions") or [])[:20]
            if isinstance(v, dict) and gdm.DRIVE_ID_RE.fullmatch(str(v.get("driveFileId") or "").strip())
        ]
        clean_mime = str(mf.get("mimeType") or "application/pdf").strip()[:120]
        if not re.match(r"^[a-z0-9.+\-]+/[a-z0-9.+\-]+$", clean_mime, re.I):
            clean_mime = "application/pdf"

        existing_m = fm.get(fid) if isinstance(fm.get(fid), dict) else {}
        if existing_m:
            # Never overwrite an active local copy's different driveFileId silently
            if existing_m.get("localAvailable") and existing_m.get("driveFileId") and existing_m.get("driveFileId") != did:
                continue
            existing_m.setdefault("originalName", str(mf.get("originalName") or fid))
            existing_m["driveFileId"] = did
            existing_m["driveFolderId"] = clean_folder_id or str(existing_m.get("driveFolderId") or "")
            existing_m["driveFolderPath"] = str(mf.get("driveFolderPath") or existing_m.get("driveFolderPath") or "")[:360]
            existing_m["cloudSha256"] = str(mf.get("sha256") or existing_m.get("cloudSha256") or "")[:64]
            existing_m["cloudAvailable"] = True
            existing_m["lastVerifiedAt"] = str(mf.get("lastVerifiedAt") or "")[:60]
            existing_m["uploadStatus"] = "uploaded"
            if clean_versions:
                existing_m["cloudVersions"] = clean_versions
        else:
            fm[fid] = {
                "id": fid,
                "originalName": str(mf.get("originalName") or fid)[:180],
                "storedFileName": "",
                "driveFileId": did,
                "driveFolderId": clean_folder_id,
                "driveFolderPath": str(mf.get("driveFolderPath") or "")[:360],
                "driveUrl": f"https://drive.google.com/file/d/{did}/view",
                "sizeBytes": max(0, int(mf.get("sizeBytes") or 0)),
                "mimeType": clean_mime,
                "sha256": str(mf.get("sha256") or "")[:64],
                "cloudSha256": str(mf.get("sha256") or "")[:64],
                "localAvailable": False,
                "cloudAvailable": True,
                "uploadStatus": "uploaded",
                "uploadedAt": str(mf.get("uploadedAt") or "")[:60],
                "lastVerifiedAt": str(mf.get("lastVerifiedAt") or "")[:60],
                "cloudVersions": clean_versions,
            }
            files_recovered += 1

        cid = str(mf.get("courseId") or "")
        target_c = course_idx.get(cid)
        if target_c is not None:
            lecs = target_c.setdefault("lectures", [])
            lid = str(mf.get("lectureId") or f"lec_rec_{cid}_{fid}")[:80]
            lec = next((l for l in lecs if isinstance(l, dict) and l.get("id") == lid), None)
            if lec is None:
                lec = {
                    "id": lid,
                    "title": str(mf.get("lectureTitle") or mf.get("originalName") or "Recovered"),
                    "source": str(mf.get("source") or "teams"),
                    "folder": str(mf.get("folder") or "General"),
                    "folderPath": list(mf.get("folderPath") or []),
                    "published": True,
                    "files": [],
                }
                lecs.append(lec)
            flist = lec.setdefault("files", [])
            if not any(isinstance(x, dict) and (x.get("driveFileId") == did or x.get("localFileId") == fid) for x in flist):
                flist.append({
                    "id": fid,
                    "name": str(mf.get("originalName") or fid),
                    "url": f"https://drive.google.com/file/d/{did}/view",
                    "localFileId": fid if re.fullmatch(r"f_[a-f0-9]{12,24}", fid) else "",
                    "driveFileId": did,
                    "driveFolderId": str(mf.get("driveFolderId") or ""),
                    "driveFolderPath": str(mf.get("driveFolderPath") or ""),
                    "cloudAvailable": True,
                    "contentSha256": str(mf.get("sha256") or ""),
                    "folder": str(mf.get("folder") or "General"),
                    "folderPath": list(mf.get("folderPath") or []),
                    "mimeType": str(mf.get("mimeType") or "application/pdf"),
                    "source": str(mf.get("source") or "teams"),
                    "published": True,
                })

    cat["version"] = int(cat.get("version") or 1) + 1
    cat["updatedAt"] = _iso_now()
    return {"ok": True, "coursesAdded": courses_added, "filesRecovered": files_recovered}
