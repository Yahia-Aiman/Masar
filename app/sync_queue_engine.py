#!/usr/bin/env python3
"""
Masar Persistent Synchronization Queue Engine (stdlib-only)
- Durable, restart-safe queue stored inside `db["syncQueue"]`.
- Strict 10-state operation lifecycle:
  pending | preparing | uploading | verifying | completed | failed |
  paused | waiting_for_permission | waiting_for_network | canceled
- Handles:
  * Only verified locally available published files (never Teams link-only resources)
  * SHA-256 content-hash deduplication & `appProperties` remote reconciliation after timeouts
  * Bounded exponential backoff with jitter on HTTP 429 / 5xx (max 4 retries)
  * Pausing on missing `drive.file` permission (`waiting_for_permission`) + persistent alert
    so uploads resume automatically as soon as consent succeeds
  * Pausing on network drop (`waiting_for_network`) + auto-resume when connectivity returns
  * Startup recovery for interrupted `preparing`/`uploading`/`verifying` operations
  * Account-scoped jobs isolated by `firebaseUid`
"""

import datetime
import mimetypes
import random
import re
import secrets
import time
import urllib.error
from pathlib import Path

import error_engine
import gdrive_catalog_mirror

VALID_ITEM_STATUSES = frozenset((
    "pending",
    "preparing",
    "uploading",
    "verifying",
    "completed",
    "failed",
    "paused",
    "waiting_for_permission",
    "waiting_for_network",
    "canceled",
))

STATUS_LABELS_AR = {
    "pending": "في الانتظار",
    "preparing": "جاري التحضير",
    "uploading": "جاري الرفع",
    "verifying": "جاري التحقق",
    "completed": "مكتمل ✓",
    "failed": "فشل",
    "paused": "متوقف مؤقتًا",
    "waiting_for_permission": "بانتظار الصلاحية",
    "waiting_for_network": "بانتظار الإنترنت",
    "canceled": "ملغي",
}

ACTIVE_STATUSES = frozenset(("preparing", "uploading", "verifying"))
TERMINAL_STATUSES = frozenset(("completed", "canceled"))
MAX_ATTEMPTS_DEFAULT = 4
MAX_JOBS_KEPT = 20
MAX_ITEMS_PER_JOB = 300


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


def default_sync_queue() -> dict:
    return {"paused": False, "jobs": [], "updatedAt": ""}


def normalize_sync_queue(raw) -> dict:
    if not isinstance(raw, dict):
        return default_sync_queue()
    jobs_out = []
    for j in (raw.get("jobs") or [])[:MAX_JOBS_KEPT]:
        if not isinstance(j, dict):
            continue
        items_out = []
        for it in (j.get("items") or [])[:MAX_ITEMS_PER_JOB]:
            if not isinstance(it, dict):
                continue
            st = str(it.get("status") or "pending")
            if st not in VALID_ITEM_STATUSES:
                st = "pending"
            items_out.append({
                "itemId": str(it.get("itemId") or _new_id("qi"))[:64],
                "courseId": str(it.get("courseId") or "")[:80],
                "courseName": str(it.get("courseName") or "")[:120],
                "localFileId": str(it.get("localFileId") or "")[:64],
                "fileName": str(it.get("fileName") or "")[:180],
                "mimeType": str(it.get("mimeType") or "application/pdf")[:120],
                "sizeBytes": max(0, int(it.get("sizeBytes") or 0)),
                "bytesUploaded": max(0, int(it.get("bytesUploaded") or 0)),
                "contentSha256": str(it.get("contentSha256") or "")[:64],
                "remoteFileId": str(it.get("remoteFileId") or "")[:128],
                "remoteUrl": str(it.get("remoteUrl") or "")[:400],
                "status": st,
                "statusLabel": STATUS_LABELS_AR.get(st, st),
                "attempt": max(0, int(it.get("attempt") or 0)),
                "maxAttempts": max(1, min(6, int(it.get("maxAttempts") or MAX_ATTEMPTS_DEFAULT))),
                "nextRetryAt": float(it.get("nextRetryAt") or 0.0),
                "needsReconcile": bool(it.get("needsReconcile", False)),
                "lastError": it.get("lastError") if isinstance(it.get("lastError"), dict) else None,
                "createdAt": str(it.get("createdAt") or _iso_now())[:60],
                "updatedAt": str(it.get("updatedAt") or _iso_now())[:60],
            })
        jobs_out.append({
            "jobId": str(j.get("jobId") or _new_id("job"))[:64],
            "kind": str(j.get("kind") or "drive_catalog_upload")[:40],
            "accountUid": str(j.get("accountUid") or "")[:160],
            "courseFilter": str(j.get("courseFilter") or "")[:80],
            "createdAt": str(j.get("createdAt") or _iso_now())[:60],
            "updatedAt": str(j.get("updatedAt") or _iso_now())[:60],
            "items": items_out,
        })
    return {
        "paused": bool(raw.get("paused", False)),
        "jobs": jobs_out,
        "updatedAt": str(raw.get("updatedAt") or "")[:60],
    }


def _recompute_status_label(it: dict, new_status: str) -> None:
    st = new_status if new_status in VALID_ITEM_STATUSES else "pending"
    it["status"] = st
    it["statusLabel"] = STATUS_LABELS_AR.get(st, st)
    it["updatedAt"] = _iso_now()


def recover_interrupted_on_startup(db: dict) -> int:
    """
    Transitions any operation left in `preparing`/`uploading`/`verifying` from an
    unclean shutdown back to `pending` with `needsReconcile=True` so remote Drive
    is queried before re-uploading (zero duplicate risk!).
    """
    q = normalize_sync_queue(db.get("syncQueue"))
    recovered = 0
    for j in q["jobs"]:
        for it in j["items"]:
            if it["status"] in ACTIVE_STATUSES:
                _recompute_status_label(it, "pending")
                it["needsReconcile"] = True
                it["nextRetryAt"] = 0.0
                recovered += 1
        j["updatedAt"] = _iso_now() if recovered else j["updatedAt"]
    if recovered:
        q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    return recovered


def _update_catalog_links_for_file(db: dict, local_fid: str, drive_url: str, drive_file_id: str, sha256: str = "", verified_at: str = "") -> bool:
    """Updates all published catalog references matching `local_fid` in place."""
    cat = db.setdefault("catalog", {"version": 1, "updatedAt": "", "courses": []})
    now = _iso_now()
    changed_any = False
    for c in (cat.get("courses") or []):
        if not isinstance(c, dict) or not c.get("published", True):
            continue
        c_changed = False
        for lec in (c.get("lectures") or []):
            if not isinstance(lec, dict) or lec.get("published") is False:
                continue
            for fobj in (lec.get("files") or []):
                if not isinstance(fobj, dict):
                    continue
                cand_lfid = gdrive_catalog_mirror._extract_local_file_id(fobj)
                if cand_lfid == local_fid:
                    fobj["url"] = drive_url
                    fobj["localFileId"] = local_fid
                    fobj["driveFileId"] = drive_file_id
                    if sha256:
                        fobj["contentSha256"] = sha256
                    if verified_at:
                        fobj["driveVerifiedAt"] = verified_at
                    fobj.pop("pendingDriveUpload", None)
                    c_changed = True
                    changed_any = True
        if c_changed:
            c["version"] = int(c.get("version") or 1) + 1
            c["updatedAt"] = now
    if changed_any:
        cat["version"] = int(cat.get("version") or 1) + 1
        cat["updatedAt"] = now
    return changed_any


def enqueue_drive_upload_job(
    db: dict,
    files_dir: Path,
    account_uid: str = "",
    course_id: str = "",
    has_permission: bool = True,
    max_attempts: int = MAX_ATTEMPTS_DEFAULT,
) -> dict:
    """
    Creates (or reuses pending items for) a durable Google Drive upload job.
    Strictly skips Teams link-only resources. Missing local files are recorded
    as recoverable `failed` items without blocking available uploads.
    """
    q = normalize_sync_queue(db.get("syncQueue"))
    found = gdrive_catalog_mirror.get_uploadable_pending_files(db, files_dir, course_id=course_id)
    uploadable = found["uploadable"]
    missing_local = found["missingLocal"]

    # Avoid duplicating files that are already actively queued in a non-terminal state
    already_queued = set()
    for j in q["jobs"]:
        for it in j["items"]:
            if it["status"] not in TERMINAL_STATUSES:
                already_queued.add(f"{it['courseId']}:{it['localFileId']}")

    now = _iso_now()
    new_items = []
    for f in uploadable:
        k = f"{f['courseId']}:{f['localFileId']}"
        if k in already_queued:
            continue
        init_status = "pending" if has_permission else "waiting_for_permission"
        new_items.append({
            "itemId": _new_id("qi"),
            "courseId": f["courseId"],
            "courseName": f["courseName"],
            "localFileId": f["localFileId"],
            "fileName": f["fileName"],
            "mimeType": f["mimeType"],
            "sizeBytes": int(f.get("sizeBytes") or 0),
            "bytesUploaded": 0,
            "contentSha256": "",
            "remoteFileId": "",
            "remoteUrl": "",
            "status": init_status,
            "statusLabel": STATUS_LABELS_AR[init_status],
            "attempt": 0,
            "maxAttempts": max(1, min(6, int(max_attempts or MAX_ATTEMPTS_DEFAULT))),
            "nextRetryAt": 0.0,
            "needsReconcile": False,
            "lastError": None,
            "createdAt": now,
            "updatedAt": now,
        })

    for mf in missing_local:
        k = f"{mf['courseId']}:{mf['localFileId']}"
        if k in already_queued:
            continue
        err = error_engine.make_error(
            "filesystem",
            f"الملف المحلي «{mf['fileName']}» غير موجود على الجهاز — أعد استيراده لاستكمال الرفع.",
            f"missing localFileId={mf['localFileId']}",
            severity="warning",
            recoverable=True,
            recovery_action={"type": "locate_file", "label": "إعادة استيراد مجلد General", "target": "import_general"},
            affected_operation="drive_upload",
            error_code="local_file_missing",
        )
        new_items.append({
            "itemId": _new_id("qi"),
            "courseId": mf["courseId"],
            "courseName": mf["courseName"],
            "localFileId": mf["localFileId"],
            "fileName": mf["fileName"],
            "mimeType": mf["mimeType"],
            "sizeBytes": 0,
            "bytesUploaded": 0,
            "contentSha256": "",
            "remoteFileId": "",
            "remoteUrl": "",
            "status": "failed",
            "statusLabel": STATUS_LABELS_AR["failed"],
            "attempt": 0,
            "maxAttempts": max_attempts,
            "nextRetryAt": 0.0,
            "needsReconcile": False,
            "lastError": err,
            "createdAt": now,
            "updatedAt": now,
        })

    job_id = ""
    if new_items:
        job_id = _new_id("job")
        q["jobs"].insert(0, {
            "jobId": job_id,
            "kind": "drive_catalog_upload",
            "accountUid": str(account_uid or "")[:160],
            "courseFilter": str(course_id or "")[:80],
            "createdAt": now,
            "updatedAt": now,
            "items": new_items[:MAX_ITEMS_PER_JOB],
        })
        q["jobs"] = q["jobs"][:MAX_JOBS_KEPT]
        q["updatedAt"] = now
    else:
        # Reuse most recent job with waiting/pending items if any
        for j in q["jobs"]:
            if any(it["status"] in ("pending", "waiting_for_permission", "waiting_for_network") for it in j["items"]):
                job_id = j["jobId"]
                break

    db["syncQueue"] = q
    pending_total = count_waiting_or_pending(q)
    if not has_permission and pending_total > 0:
        err = error_engine.make_error(
            "authorization",
            f"يوجد {pending_total} ملفًا في انتظار الرفع. يحتاج مسار إلى إذن الوصول إلى Google Drive لاستكمال العملية.",
            "missing oauth scope: https://www.googleapis.com/auth/drive.file",
            severity="warning",
            recoverable=True,
            recovery_action={"type": "grant_drive_permission", "label": "منح الصلاحيات واستكمال الرفع", "target": "drive"},
            affected_operation="drive_upload",
            error_code="missing_drive_permission",
        )
        error_engine.upsert_alert(db, "drive_missing_permission", err)

    return {
        "ok": True,
        "jobId": job_id,
        "enqueuedCount": len([x for x in new_items if x["status"] != "failed"]),
        "missingLocalCount": len(missing_local),
        "totalUploadableFound": len(uploadable),
        "needsPermission": not has_permission and pending_total > 0,
        "queueSummary": summarize_queue(q),
    }


def count_waiting_or_pending(q: dict) -> int:
    n = 0
    for j in (q.get("jobs") or []):
        for it in (j.get("items") or []):
            if it.get("status") in ("pending", "waiting_for_permission", "waiting_for_network", "paused", "preparing", "uploading", "verifying"):
                n += 1
    return n


def mark_active_jobs_waiting_for_permission(db: dict, job_id: str = "", err_dict: dict = None) -> int:
    """Transitions pending/active items to `waiting_for_permission` without losing progress."""
    q = normalize_sync_queue(db.get("syncQueue"))
    count = 0
    for j in q["jobs"]:
        if job_id and j["jobId"] != job_id:
            continue
        for it in j["items"]:
            if it["status"] in ("pending", "preparing", "uploading", "verifying"):
                _recompute_status_label(it, "waiting_for_permission")
                if err_dict:
                    it["lastError"] = err_dict
                count += 1
        j["updatedAt"] = _iso_now()
    q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    if count > 0:
        total_w = count_waiting_or_pending(q)
        alert_err = err_dict or error_engine.make_error(
            "authorization",
            f"يوجد {total_w} ملفًا في انتظار الرفع. يحتاج مسار إلى إذن الوصول إلى Google Drive لاستكمال العملية.",
            "drive.file scope required",
            severity="warning",
            recoverable=True,
            recovery_action={"type": "grant_drive_permission", "label": "منح الصلاحيات واستكمال الرفع", "target": "drive"},
            affected_operation="drive_upload",
            error_code="missing_drive_permission",
        )
        error_engine.upsert_alert(db, "drive_missing_permission", alert_err)
    return count


def resume_waiting_permission_jobs(db: dict, job_id: str = "") -> int:
    """Resumes all items paused in `waiting_for_permission` after Google grants `drive.file`."""
    q = normalize_sync_queue(db.get("syncQueue"))
    resumed = 0
    for j in q["jobs"]:
        if job_id and j["jobId"] != job_id:
            continue
        for it in j["items"]:
            if it["status"] == "waiting_for_permission":
                _recompute_status_label(it, "pending")
                it["nextRetryAt"] = 0.0
                it["lastError"] = None
                resumed += 1
        j["updatedAt"] = _iso_now()
    q["paused"] = False
    q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    error_engine.resolve_alert(db, "drive_missing_permission")
    error_engine.resolve_alert(db, "drive_session_expired")
    return resumed


def resume_waiting_network_jobs(db: dict) -> int:
    q = normalize_sync_queue(db.get("syncQueue"))
    resumed = 0
    for j in q["jobs"]:
        for it in j["items"]:
            if it["status"] == "waiting_for_network":
                _recompute_status_label(it, "pending")
                it["nextRetryAt"] = 0.0
                it["needsReconcile"] = True
                resumed += 1
        j["updatedAt"] = _iso_now()
    if resumed:
        q["updatedAt"] = _iso_now()
        error_engine.resolve_alert(db, "network_offline")
    db["syncQueue"] = q
    return resumed


def pause_queue(db: dict) -> dict:
    q = normalize_sync_queue(db.get("syncQueue"))
    q["paused"] = True
    for j in q["jobs"]:
        for it in j["items"]:
            if it["status"] == "pending":
                _recompute_status_label(it, "paused")
    q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    return summarize_queue(q)


def resume_queue(db: dict) -> dict:
    q = normalize_sync_queue(db.get("syncQueue"))
    q["paused"] = False
    for j in q["jobs"]:
        for it in j["items"]:
            if it["status"] == "paused":
                _recompute_status_label(it, "pending")
                it["nextRetryAt"] = 0.0
    q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    return summarize_queue(q)


def retry_failed_items(db: dict, job_id: str = "") -> int:
    q = normalize_sync_queue(db.get("syncQueue"))
    retried = 0
    for j in q["jobs"]:
        if job_id and j["jobId"] != job_id:
            continue
        for it in j["items"]:
            if it["status"] in ("failed", "waiting_for_network"):
                _recompute_status_label(it, "pending")
                it["attempt"] = 0
                it["nextRetryAt"] = 0.0
                it["needsReconcile"] = True
                it["lastError"] = None
                retried += 1
        j["updatedAt"] = _iso_now()
    q["paused"] = False
    q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    return retried


def cancel_job(db: dict, job_id: str = "") -> int:
    q = normalize_sync_queue(db.get("syncQueue"))
    canceled = 0
    for j in q["jobs"]:
        if job_id and j["jobId"] != job_id:
            continue
        for it in j["items"]:
            if it["status"] not in TERMINAL_STATUSES:
                _recompute_status_label(it, "canceled")
                canceled += 1
        j["updatedAt"] = _iso_now()
    q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    if count_waiting_or_pending(q) == 0:
        error_engine.resolve_alert(db, "drive_missing_permission")
    return canceled


def clear_completed_jobs(db: dict) -> int:
    q = normalize_sync_queue(db.get("syncQueue"))
    before = len(q["jobs"])
    kept = []
    for j in q["jobs"]:
        if all(it["status"] in TERMINAL_STATUSES for it in j["items"]):
            continue
        kept.append(j)
    q["jobs"] = kept
    q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    return before - len(kept)


def summarize_queue(raw_queue) -> dict:
    q = normalize_sync_queue(raw_queue)
    counts = {st: 0 for st in VALID_ITEM_STATUSES}
    total_bytes = 0
    uploaded_bytes = 0
    items_flat = []
    for j in q["jobs"]:
        for it in j["items"]:
            counts[it["status"]] = counts.get(it["status"], 0) + 1
            total_bytes += int(it.get("sizeBytes") or 0)
            if it["status"] == "completed":
                uploaded_bytes += int(it.get("sizeBytes") or 0)
            else:
                uploaded_bytes += int(it.get("bytesUploaded") or 0)
            items_flat.append({**it, "jobId": j["jobId"]})
    active_cnt = counts["preparing"] + counts["uploading"] + counts["verifying"]
    total_cnt = len(items_flat)
    pct = int(round((counts["completed"] / total_cnt) * 100)) if total_cnt > 0 else 0
    return {
        "paused": q["paused"],
        "updatedAt": q["updatedAt"],
        "jobCount": len(q["jobs"]),
        "totalCount": total_cnt,
        "pendingCount": counts["pending"],
        "activeCount": active_cnt,
        "completedCount": counts["completed"],
        "failedCount": counts["failed"],
        "pausedCount": counts["paused"],
        "waitingPermissionCount": counts["waiting_for_permission"],
        "waitingNetworkCount": counts["waiting_for_network"],
        "canceledCount": counts["canceled"],
        "progressPct": pct,
        "totalBytes": total_bytes,
        "uploadedBytes": uploaded_bytes,
        "counts": counts,
        "items": items_flat[:120],
    }


def _find_next_eligible_item(q: dict):
    if q.get("paused"):
        return None, None
    now = time.time()
    for j in q.get("jobs") or []:
        for it in j.get("items") or []:
            if it["status"] == "pending" and float(it.get("nextRetryAt") or 0.0) <= now:
                return j, it
    return None, None


def _compute_backoff_seconds(attempt: int, retry_after_sec: int = 0) -> float:
    if retry_after_sec and retry_after_sec > 0:
        return min(120.0, float(retry_after_sec))
    base = min(60.0, float(2 ** max(1, attempt)))
    jitter = random.uniform(0.25, 1.5)
    return base + jitter


def process_one_item(
    db: dict,
    db_lock,
    files_dir: Path,
    get_drive_token_fn,
    save_db_fn=None,
    on_catalog_changed_fn=None,
    log_event_fn=None,
) -> dict:
    """
    Processes a single eligible `pending` queue item safely.
    ALWAYS releases `db_lock` before performing filesystem hashing or HTTP I/O.
    """
    with db_lock:
        q = normalize_sync_queue(db.get("syncQueue"))
        db["syncQueue"] = q
        job, item = _find_next_eligible_item(q)
        if not item:
            return {"processed": False}
        job_id = job["jobId"]
        item_id = item["itemId"]
        local_fid = item["localFileId"]
        course_id = item["courseId"]
        course_name = item["courseName"]
        file_name = item["fileName"]
        mime_type = item["mimeType"]
        needs_reconcile = bool(item.get("needsReconcile"))
        attempt = int(item.get("attempt") or 0) + 1
        max_attempts = int(item.get("maxAttempts") or MAX_ATTEMPTS_DEFAULT)
        settings_snap = db.get("settings") or {}
        share_mode = "private" if settings_snap.get("driveShareMode") == "private" else "anyone_with_link"
        account_uid = str(settings_snap.get("firebaseUid") or item.get("accountUid") or "").strip()
        active_sem_id = str(settings_snap.get("activeSemesterId") or "")
        sem_obj = next((sm for sm in (db.get("semesters") or []) if isinstance(sm, dict) and sm.get("id") == active_sem_id), None)
        semester_name = str((sem_obj or {}).get("name") or "Current Semester")
        hierarchy_snap = gdrive_catalog_mirror.sanitize_drive_hierarchy_map(settings_snap.get("driveHierarchyFolders"))
        cat_folder_path = ""
        cat_content_type = ""
        for _cc in ((db.get("catalog") or {}).get("courses") or []):
            if isinstance(_cc, dict) and str(_cc.get("id") or "") == course_id:
                for _ll in (_cc.get("lectures") or []):
                    if isinstance(_ll, dict) and any(isinstance(_ff, dict) and gdrive_catalog_mirror._extract_local_file_id(_ff) == local_fid for _ff in (_ll.get("files") or [])):
                        cat_folder_path = _ll.get("folderPath") or _ll.get("folder") or ""
                        cat_content_type = str(_ll.get("type") or "")
                        break
        drive_map_snap = gdrive_catalog_mirror.sanitize_drive_file_map(settings_snap.get("driveCatalogFileMap"))
        hash_map_snap = gdrive_catalog_mirror.sanitize_drive_hash_map(settings_snap.get("driveCatalogHashMap"))
        files_meta_snap = {local_fid: dict((db.get("filesMeta") or {}).get(local_fid) or {})}
        item["attempt"] = attempt
        _recompute_status_label(item, "preparing")
        if save_db_fn:
            save_db_fn()

    # Check token before doing network work
    tok = str(get_drive_token_fn() or "").strip()
    if not tok:
        with db_lock:
            mark_active_jobs_waiting_for_permission(db, job_id="")
            if save_db_fn:
                save_db_fn()
        if log_event_fn:
            log_event_fn("authorization", "google_drive", "permission_required", f"تم إيقاف رفع «{file_name}» بانتظار منح صلاحية Google Drive", "warning", job_id)
        return {"processed": True, "status": "waiting_for_permission", "itemId": item_id}

    # Resolve local file & compute SHA-256 outside lock
    tmp_db = {"filesMeta": files_meta_snap}
    fpath = gdrive_catalog_mirror.resolve_local_file_path(local_fid, tmp_db, files_dir)
    if fpath is None:
        err = error_engine.make_error(
            "filesystem",
            f"الملف المحلي «{file_name}» غير موجود على الجهاز — أعد استيراده لاستكمال الرفع.",
            f"missing localFileId={local_fid}",
            severity="warning",
            recoverable=True,
            recovery_action={"type": "locate_file", "label": "إعادة استيراد مجلد General", "target": "import_general"},
            affected_operation="drive_upload",
            error_code="local_file_missing",
        )
        with db_lock:
            _set_item_state(db, job_id, item_id, "failed", last_error=err)
            if save_db_fn:
                save_db_fn()
        return {"processed": True, "status": "failed", "itemId": item_id}

    sha256 = gdrive_catalog_mirror.compute_file_sha256(fpath)
    file_size = fpath.stat().st_size
    hash_key = f"{course_id}:{sha256}"

    # Local dedup cache hit (by localFileId or same-course SHA-256 content hash)
    reused_url = drive_map_snap.get(local_fid) or hash_map_snap.get(hash_key) or ""
    if reused_url:
        reused_did = gdrive_catalog_mirror.extract_drive_file_id(reused_url)
        if reused_did:
            now_iso = _iso_now()
            with db_lock:
                _record_uploaded_success(db, job_id, item_id, local_fid, hash_key, reused_did, reused_url, sha256, file_size, now_iso)
                if save_db_fn:
                    save_db_fn()
            if on_catalog_changed_fn:
                on_catalog_changed_fn()
            if log_event_fn:
                log_event_fn("sync", "google_drive", "file_deduplicated", f"تم ربط «{file_name}» بنسخته المطابقة على Google Drive بدون تكرار", "info", job_id)
            return {"processed": True, "status": "completed", "deduplicated": True, "itemId": item_id}

    # Execute remote reconciliation + upload + verification outside DB_LOCK
    try:
        work_settings = {"driveHierarchyFolders": dict(hierarchy_snap)}
        course_fld, folder_display_path = gdrive_catalog_mirror.ensure_academic_folder_hierarchy(
            tok, work_settings, semester_name, course_name, folder_path=cat_folder_path, content_type=cat_content_type
        )
        root_fld = work_settings["driveHierarchyFolders"].get("Masar", course_fld)

        with db_lock:
            s_cur = db.setdefault("settings", {})
            if root_fld:
                s_cur["driveCatalogFolderId"] = root_fld
            merged_h = gdrive_catalog_mirror.sanitize_drive_hierarchy_map(s_cur.get("driveHierarchyFolders"))
            merged_h.update(gdrive_catalog_mirror.sanitize_drive_hierarchy_map(work_settings.get("driveHierarchyFolders")))
            s_cur["driveHierarchyFolders"] = merged_h
            if course_id and course_fld:
                cf_map = dict(s_cur.get("driveCatalogCourseFolders") or {})
                cf_map[course_id] = course_fld
                s_cur["driveCatalogCourseFolders"] = cf_map
            _set_item_state(db, job_id, item_id, "uploading", sha256=sha256, size_bytes=file_size)

        found_remote = {}
        if needs_reconcile or attempt > 1:
            found_remote = gdrive_catalog_mirror.reconcile_remote_drive_file(
                tok, course_fld, local_fid=local_fid, sha256=sha256, course_id=course_id, share_mode=share_mode
            )

        if found_remote.get("driveFileId"):
            up_res = found_remote
        else:
            def _progress(done_bytes, total_b):
                with db_lock:
                    _set_item_state(db, job_id, item_id, "uploading", bytes_uploaded=done_bytes, size_bytes=total_b)

            up_res = gdrive_catalog_mirror.upload_file_to_drive(
                tok,
                fpath,
                file_name,
                course_fld,
                mime_type=mime_type,
                app_properties={"masarFileId": local_fid, "masarSha256": sha256, "masarCourseId": course_id},
                share_mode=share_mode,
                progress_cb=_progress,
            )

        with db_lock:
            _set_item_state(db, job_id, item_id, "verifying", remote_file_id=up_res["driveFileId"])

        ver = gdrive_catalog_mirror.verify_remote_drive_file(tok, up_res["driveFileId"])
        verified_at = _iso_now() if ver.get("ok") else ""
        if not ver.get("ok"):
            raise RuntimeError("لم يتم تأكيد وجود الملف على Google Drive بعد الرفع.")

        with db_lock:
            _record_uploaded_success(
                db, job_id, item_id, local_fid, hash_key,
                up_res["driveFileId"], up_res["url"], sha256, file_size, verified_at,
                drive_folder_id=course_fld, drive_folder_path=folder_display_path, account_uid=account_uid,
            )
            if save_db_fn:
                save_db_fn()
        if on_catalog_changed_fn:
            on_catalog_changed_fn()
        if log_event_fn:
            log_event_fn("sync", "google_drive", "file_uploaded", f"تم رفع والتحقق من «{file_name}» على Google Drive ✓", "info", job_id)
        return {"processed": True, "status": "completed", "itemId": item_id, "driveFileId": up_res["driveFileId"]}

    except Exception as exc:
        with db_lock:
            q_cur = normalize_sync_queue(db.get("syncQueue"))
            pending_cnt = count_waiting_or_pending(q_cur)
        err = error_engine.classify_exception(exc, operation="drive_upload", pending_count=pending_cnt)
        code = err.get("errorCode", "")

        with db_lock:
            if code in ("missing_drive_permission", "session_expired"):
                mark_active_jobs_waiting_for_permission(db, job_id="", err_dict=err)
                final_status = "waiting_for_permission"
            elif code == "drive_api_disabled" or code == "drive_storage_full":
                _set_item_state(db, job_id, item_id, "failed", last_error=err)
                error_engine.upsert_alert(db, code, err)
                final_status = "failed"
            elif code in ("network_offline", "network_timeout"):
                _set_item_state(db, job_id, item_id, "waiting_for_network", last_error=err, needs_reconcile=True)
                error_engine.upsert_alert(db, "network_offline", err)
                final_status = "waiting_for_network"
            elif code in ("rate_limit_exceeded", "http_429") or err.get("category") == "api" and code.startswith("http_5"):
                if attempt < max_attempts:
                    delay = _compute_backoff_seconds(attempt, int(err.get("retryAfterSeconds") or 0))
                    _set_item_state(db, job_id, item_id, "pending", last_error=err, next_retry_at=time.time() + delay, needs_reconcile=True)
                    final_status = "pending"
                else:
                    _set_item_state(db, job_id, item_id, "failed", last_error=err)
                    final_status = "failed"
            else:
                _set_item_state(db, job_id, item_id, "failed", last_error=err)
                final_status = "failed"
            if save_db_fn:
                save_db_fn()

        if log_event_fn:
            log_event_fn(err["category"], "google_drive", "upload_" + final_status, f"{file_name}: {err['userMessage']}", err["severity"], job_id, {"errorCode": code, "attempt": attempt})
        return {"processed": True, "status": final_status, "itemId": item_id, "error": err}


def _set_item_state(
    db: dict,
    job_id: str,
    item_id: str,
    status: str,
    last_error=None,
    next_retry_at: float = 0.0,
    needs_reconcile: bool = False,
    bytes_uploaded: int = None,
    size_bytes: int = None,
    sha256: str = "",
    remote_file_id: str = "",
) -> None:
    q = db.get("syncQueue")
    if not isinstance(q, dict) or not isinstance(q.get("jobs"), list):
        q = normalize_sync_queue(q)
        db["syncQueue"] = q
    now = _iso_now()
    for j in q["jobs"]:
        if not isinstance(j, dict) or j.get("jobId") != job_id:
            continue
        for it in (j.get("items") or []):
            if not isinstance(it, dict) or it.get("itemId") != item_id:
                continue
            _recompute_status_label(it, status)
            it["lastError"] = last_error
            it["nextRetryAt"] = float(next_retry_at or 0.0)
            if needs_reconcile:
                it["needsReconcile"] = True
            if bytes_uploaded is not None:
                it["bytesUploaded"] = max(0, int(bytes_uploaded))
            if size_bytes is not None:
                it["sizeBytes"] = max(0, int(size_bytes))
            if sha256:
                it["contentSha256"] = sha256[:64]
            if remote_file_id:
                it["remoteFileId"] = remote_file_id[:128]
            break
        j["updatedAt"] = now
        break
    q["updatedAt"] = now


def _record_uploaded_success(
    db: dict,
    job_id: str,
    item_id: str,
    local_fid: str,
    hash_key: str,
    drive_file_id: str,
    drive_url: str,
    sha256: str,
    file_size: int,
    verified_at: str,
    drive_folder_id: str = "",
    drive_folder_path: str = "",
    account_uid: str = "",
) -> None:
    s = db.setdefault("settings", {})
    dmap = gdrive_catalog_mirror.sanitize_drive_file_map(s.get("driveCatalogFileMap"))
    dmap[local_fid] = drive_url
    s["driveCatalogFileMap"] = dmap
    hmap = gdrive_catalog_mirror.sanitize_drive_hash_map(s.get("driveCatalogHashMap"))
    if hash_key and re.fullmatch(r"[A-Za-z0-9_\-]{1,80}:[a-f0-9]{64}", hash_key):
        hmap[hash_key] = drive_url
    s["driveCatalogHashMap"] = hmap
    fm = db.get("filesMeta")
    if isinstance(fm, dict) and isinstance(fm.get(local_fid), dict):
        meta = fm[local_fid]
        meta["sha256"] = sha256
        meta["cloudSha256"] = sha256
        meta["driveFileId"] = drive_file_id
        meta["driveUrl"] = drive_url
        if drive_folder_id:
            meta["driveFolderId"] = drive_folder_id[:128]
        if drive_folder_path:
            meta["driveFolderPath"] = drive_folder_path[:360]
        if account_uid:
            meta["cloudAccountUid"] = account_uid[:160]
        meta["sizeBytes"] = file_size
        meta["uploadedAt"] = verified_at or _iso_now()
        meta["lastVerifiedAt"] = verified_at or _iso_now()
        meta["localAvailable"] = True
        meta["cloudAvailable"] = True
        meta["localChanged"] = False
        meta["uploadStatus"] = "uploaded"
        meta["syncState"] = "uploaded"

    _update_catalog_links_for_file(db, local_fid, drive_url, drive_file_id, sha256=sha256, verified_at=verified_at)

    q = normalize_sync_queue(db.get("syncQueue"))
    for j in q["jobs"]:
        if j["jobId"] != job_id:
            continue
        for it in j["items"]:
            if it["itemId"] != item_id:
                continue
            _recompute_status_label(it, "completed")
            it["bytesUploaded"] = file_size
            it["sizeBytes"] = file_size
            it["contentSha256"] = sha256
            it["remoteFileId"] = drive_file_id
            it["remoteUrl"] = drive_url
            it["needsReconcile"] = False
            it["lastError"] = None
            break
        j["updatedAt"] = _iso_now()
        break
    q["updatedAt"] = _iso_now()
    db["syncQueue"] = q
    if count_waiting_or_pending(q) == 0:
        error_engine.resolve_alert(db, "drive_missing_permission")
