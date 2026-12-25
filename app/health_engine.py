#!/usr/bin/env python3
"""
Masar System Health Diagnostics & Safe Repair Engine (stdlib-only)
Implements 14 real health checks returning `healthy | warning | failed | checking | unavailable`,
with actionable Arabic messages, one-click safe automated repairs, and a completely
sanitized diagnostic report exporter (zero secrets, zero student grade data).
"""

import datetime
import json
import shutil
import socket
from pathlib import Path

import auth_manager
import backup_engine
import gdrive_catalog_mirror
import secret_store
import sync_queue_engine

HEALTH_STATES = frozenset(("healthy", "warning", "failed", "checking", "unavailable"))


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _chk(
    cid: str,
    title: str,
    status: str,
    summary: str,
    detail: str = "",
    repair_action=None,
) -> dict:
    return {
        "id": cid,
        "title": title,
        "status": status if status in HEALTH_STATES else "unavailable",
        "summary": secret_store.scrub_sensitive_text(summary, 220),
        "detail": secret_store.scrub_sensitive_text(detail, 320),
        "repairAction": repair_action if isinstance(repair_action, dict) else None,
        "checkedAt": _iso_now(),
    }


def _default_internet_probe() -> bool:
    try:
        with socket.create_connection(("www.googleapis.com", 443), timeout=3):
            return True
    except Exception:
        return False


def run_health_checks(
    db: dict,
    db_path: Path,
    files_dir: Path,
    backups_dir: Path,
    local_version: dict = None,
    web_version_check: dict = None,
    extension_dir: Path = None,
    probe_network: bool = True,
    verify_live_auth: bool = False,
    internet_probe_fn=None,
    drive_about_fn=None,
) -> dict:
    """Runs all 14 System Health checks and returns structured overall status."""
    checks = []
    s = db.get("settings") or {}
    now_iso = _iso_now()

    # 1. Local database availability
    db_ok = db_path is not None and db_path.exists() and db_path.is_file()
    db_size = db_path.stat().st_size if db_ok else 0
    checks.append(_chk(
        "db_availability",
        "توفر قاعدة البيانات المحلية",
        "healthy" if db_ok else "failed",
        f"متاحة وتعمل ({db_size // 1024} KB)" if db_ok else "ملف قاعدة البيانات غير موجود أو غير قابل للقراءة",
        str(db_path.name) if db_path else "",
    ))

    # 2. Database integrity & schema version
    s_ver = int(db.get("schemaVersion") or db.get("version") or 2)
    valid_types = (
        isinstance(db.get("courses"), list)
        and isinstance(db.get("tasks"), list)
        and isinstance(db.get("catalog"), dict)
    )
    if valid_types and s_ver >= backup_engine.SCHEMA_VERSION:
        checks.append(_chk("db_integrity", "سلامة البيانات وإصدار المخطط", "healthy", f"سليمة · المخطط v{s_ver}"))
    elif valid_types:
        checks.append(_chk(
            "db_integrity", "سلامة البيانات وإصدار المخطط", "warning",
            f"سليمة لكن المخطط قديم (v{s_ver})",
            "سيتم الترقية تلقائياً مع إنشاء نسخة أمان",
        ))
    else:
        checks.append(_chk("db_integrity", "سلامة البيانات وإصدار المخطط", "failed", "بنية قاعدة البيانات تحتاج مراجعة", repair_action={"id": "repair_create_backup", "label": "إنشاء نسخة أمان الآن"}))

    # 3. File storage availability & free disk space
    try:
        files_dir.mkdir(parents=True, exist_ok=True)
        usage = shutil.disk_usage(str(files_dir))
        free_mb = usage.free // (1024 * 1024)
        st_disk = "healthy" if free_mb >= 500 else ("warning" if free_mb >= 100 else "failed")
        checks.append(_chk(
            "file_storage",
            "مساحة تخزين الملفات المحلية",
            st_disk,
            f"متاح · {free_mb} MB مساحة حرة",
            "ينصح بتوفير 500 MB على الأقل" if free_mb < 500 else "",
            repair_action={"id": "repair_clean_orphans", "label": "تنظيف الملفات اليتيمة"} if st_disk != "healthy" else None,
        ))
    except Exception as exc:
        checks.append(_chk("file_storage", "مساحة تخزين الملفات المحلية", "failed", "تعذر الوصول لمجلد الملفات", str(exc)[:140]))

    # 4. Internet connectivity
    online = None
    if probe_network:
        probe = internet_probe_fn or _default_internet_probe
        online = bool(probe())
        checks.append(_chk(
            "internet",
            "الاتصال بالإنترنت",
            "healthy" if online else "warning",
            "متصل بالإنترنت" if online else "لا يوجد اتصال بالإنترنت حالياً",
            "العمليات المعلقة ستستأنف تلقائياً عند عودة الاتصال" if not online else "",
        ))
    else:
        checks.append(_chk("internet", "الاتصال بالإنترنت", "unavailable", "لم يُفحص في هذا الوضع"))

    # 5. Google authentication status
    auth_st = auth_manager.normalize_auth_state(db.get("authState"))
    has_fb_creds = bool(s.get("firebaseUid") and s.get("firebaseRefreshToken") and (s.get("firebaseConfig") or {}).get("projectId"))
    if verify_live_auth and online is not False and has_fb_creds:
        auth_manager.verify_firebase_session(db)
        auth_st = auth_manager.normalize_auth_state(db.get("authState"))
    ss = auth_st["sessionState"]
    if not has_fb_creds:
        checks.append(_chk("google_auth", "جلسة حساب Google", "unavailable", "لم يتم ربط حساب Google بعد"))
    elif ss in ("signed_in", "connected_ready"):
        checks.append(_chk("google_auth", "جلسة حساب Google", "healthy", f"متصل بحساب {s.get('firebaseEmail') or 'Google'}"))
    elif ss in ("session_expired", "authorization_revoked"):
        checks.append(_chk(
            "google_auth", "جلسة حساب Google", "failed",
            "انتهت صلاحية الجلسة أو أُلغيت الصلاحية — يلزم إعادة تسجيل الدخول",
            auth_st["lastAuthError"],
            repair_action={"id": "repair_verify_auth", "label": "التحقق من الجلسة"},
        ))
    else:
        checks.append(_chk(
            "google_auth", "جلسة حساب Google", "warning",
            "الحساب محفوظ ولم يتم التحقق الحي من الجلسة بعد",
            auth_st["lastAuthError"],
            repair_action={"id": "repair_verify_auth", "label": "اختبار الجلسة الآن"},
        ))

    # 6. Google Drive permission status (`drive.file`)
    uid = str(s.get("firebaseUid") or "")
    d_cache = auth_manager.get_drive_cache_snapshot(uid)
    if d_cache["hasDriveFile"]:
        checks.append(_chk(
            "drive_permission", "صلاحية Google Drive (drive.file)", "healthy",
            "تم التحقق من صلاحية ملفات التطبيق فقط (drive.file) ✓",
        ))
    elif not has_fb_creds:
        checks.append(_chk("drive_permission", "صلاحية Google Drive (drive.file)", "unavailable", "غير مربوط بحساب Google"))
    elif auth_st["drivePermissionState"] == "missing_permissions":
        checks.append(_chk(
            "drive_permission", "صلاحية Google Drive (drive.file)", "warning",
            "صلاحية drive.file غير مفعّلة — اضغط منح الصلاحيات للاستكمال",
            auth_st["lastDriveError"],
        ))
    else:
        checks.append(_chk(
            "drive_permission", "صلاحية Google Drive (drive.file)", "warning",
            "يتطلب تأكيد صلاحية drive.file عند أول رفع ملفات",
        ))

    # 7. Google Drive API connectivity
    tok = auth_manager.get_cached_drive_token(uid)
    if not tok:
        checks.append(_chk(
            "drive_api", "اتصال Google Drive API", "unavailable",
            "لا توجد جلسة Drive مفعّلة حالياً للفحص المباشر",
            "اضغط منح الصلاحيات لبدء فحص Drive API الفعلي",
        ))
    else:
        fn = drive_about_fn or gdrive_catalog_mirror.check_drive_api_connectivity
        api_res = fn(tok)
        if api_res.get("ok"):
            checks.append(_chk("drive_api", "اتصال Google Drive API", "healthy", "خدمة Drive API تستجيب بنجاح ✓"))
        else:
            ei = api_res.get("errorInfo") or {}
            checks.append(_chk(
                "drive_api", "اتصال Google Drive API", "failed",
                ei.get("userMessage") or api_res.get("error") or "تعذر الاتصال بـ Google Drive API",
                ei.get("technicalDetail") or "",
            ))

    # 8. Synchronization queue status
    qs = sync_queue_engine.summarize_queue(db.get("syncQueue"))
    if qs["failedCount"] > 0:
        checks.append(_chk(
            "sync_queue", "طابور المزامنة الدائم", "warning",
            f"يوجد {qs['failedCount']} عملية فاشلة تحتاج مراجعة أو إعادة محاولة",
            repair_action={"id": "repair_retry_queue", "label": "إعادة محاولة الفاشل"},
        ))
    elif qs["waitingPermissionCount"] > 0:
        checks.append(_chk(
            "sync_queue", "طابور المزامنة الدائم", "warning",
            f"{qs['waitingPermissionCount']} ملفًا بانتظار صلاحية Google Drive",
        ))
    elif qs["paused"]:
        checks.append(_chk("sync_queue", "طابور المزامنة الدائم", "warning", "الطابور متوقف مؤقتًا بأمر المستخدم"))
    else:
        checks.append(_chk("sync_queue", "طابور المزامنة الدائم", "healthy", f"جاهز · مكتمل: {qs['completedCount']} · جاري: {qs['activeCount'] + qs['pendingCount']}"))

    # 9. Pending and failed uploads breakdown
    ds = gdrive_catalog_mirror.compute_catalog_drive_status(db, files_dir=files_dir, queue_state=db.get("syncQueue"))
    if ds["missingLocalCount"] > 0:
        checks.append(_chk(
            "pending_uploads", "حالة الملفات والرفع", "warning",
            f"على Drive: {ds['driveReadyCount']} · بانتظار الرفع: {ds['localPendingCount']} · مفقود محلياً: {ds['missingLocalCount']} · روابط Teams: {ds['externalOnlyCount']}",
        ))
    elif ds["localPendingCount"] > 0:
        checks.append(_chk(
            "pending_uploads", "حالة الملفات والرفع", "warning",
            f"على Drive: {ds['driveReadyCount']} · متاح محلياً بانتظار الرفع: {ds['localPendingCount']} · روابط Teams: {ds['externalOnlyCount']}",
        ))
    else:
        checks.append(_chk(
            "pending_uploads", "حالة الملفات والرفع", "healthy",
            f"كل الملفات المحلية المتاحة مرفوعة ({ds['driveReadyCount']} على Drive · {ds['externalOnlyCount']} رابط Teams)",
        ))

    # 10. Microsoft Teams integration
    ext_ok = bool(extension_dir is not None and extension_dir.exists() and (extension_dir / "manifest.json").exists())
    has_sync_tok = bool(str(s.get("syncToken") or "").strip())
    if ext_ok and has_sync_tok:
        checks.append(_chk("teams_integration", "تكامل Microsoft Teams والإضافة", "healthy", "مجلد الإضافة ورمز المزامنة جاهزان"))
    elif ext_ok:
        checks.append(_chk("teams_integration", "تكامل Microsoft Teams والإضافة", "warning", "رمز المزامنة المحلي غير موجود"))
    else:
        checks.append(_chk("teams_integration", "تكامل Microsoft Teams والإضافة", "warning", "الإضافة غير مبنية محلياً — استيراد مجلد General متاح دائماً"))

    # 11. Catalog publication status
    cat = db.get("catalog") if isinstance(db.get("catalog"), dict) else {}
    raw_studio_items = (db.get("studio") or {}).get("items") if isinstance(db.get("studio"), dict) else []
    studio_iter = raw_studio_items.values() if isinstance(raw_studio_items, dict) else (raw_studio_items if isinstance(raw_studio_items, list) else [])
    draft_cnt = sum(1 for it in studio_iter if isinstance(it, dict) and not it.get("trash") and not it.get("deleted") and it.get("status") == "draft")
    checks.append(_chk(
        "catalog_publication",
        "حالة نشر الكتالوج",
        "warning" if draft_cnt > 0 else "healthy",
        f"الإصدار المنشور: v{int(cat.get('version') or 1)}" + (f" · {draft_cnt} مسودة غير منشورة" if draft_cnt > 0 else " · لا توجد مسودات معلّقة"),
        str(cat.get("updatedAt") or ""),
    ))

    # 12. Mobile website connectivity
    wchk = web_version_check if isinstance(web_version_check, dict) else {}
    if not wchk.get("hostingUrl"):
        checks.append(_chk("mobile_website", "موقع الموبايل (Firebase Hosting)", "unavailable", "رابط الاستضافة غير مضبوط"))
    elif wchk.get("status") == "up_to_date":
        checks.append(_chk("mobile_website", "موقع الموبايل (Firebase Hosting)", "healthy", f"متصل ومطابق للكمبيوتر (build {(wchk.get('web') or {}).get('build') or ''})"))
    elif wchk.get("status") == "outdated":
        checks.append(_chk("mobile_website", "موقع الموبايل (Firebase Hosting)", "warning", "يوجد تحديث على الكمبيوتر لم يُنشر للموبايل بعد"))
    elif wchk.get("status") == "error":
        checks.append(_chk("mobile_website", "موقع الموبايل (Firebase Hosting)", "warning", "تعذر التحقق من موقع الموبايل", str(wchk.get("error") or "")))
    else:
        checks.append(_chk("mobile_website", "موقع الموبايل (Firebase Hosting)", "unavailable", "لم يُفحص إصدار الموبايل بعد"))

    # 13. Application version
    lv = local_version or {}
    checks.append(_chk(
        "app_version",
        "إصدار تطبيق مسار",
        "healthy",
        f"v{lv.get('version') or '4.0.0'} · بناء {lv.get('build') or 'dev'}",
    ))

    # 14. Configuration & security posture
    dpapi_on = secret_store.is_dpapi_supported()
    has_fb_cfg = bool((s.get("firebaseConfig") or {}).get("projectId") and (s.get("firebaseConfig") or {}).get("apiKey"))
    backups = backup_engine.list_backups(backups_dir, verify_checksum=False) if backups_dir else []
    cfg_issues = []
    if not has_fb_cfg:
        cfg_issues.append("إعدادات Firebase ناقصة")
    if not backups:
        cfg_issues.append("لم تُنشأ نسخة احتياطية بعد")
    checks.append(_chk(
        "configuration",
        "الإعدادات وحماية الأسرار",
        "warning" if cfg_issues else "healthy",
        (" · ".join(cfg_issues)) if cfg_issues else ("الأسرار محمية بـ Windows DPAPI ✓" if dpapi_on else "الإعدادات مكتملة"),
        f"حماية التخزين: {'DPAPI' if dpapi_on else 'OS-standard'} · عدد النسخ: {len(backups)}",
        repair_action={"id": "repair_create_backup", "label": "إنشاء نسخة احتياطية الآن"} if not backups else None,
    ))

    statuses = [c["status"] for c in checks]
    if "failed" in statuses:
        overall = "failed"
    elif "warning" in statuses:
        overall = "warning"
    else:
        overall = "healthy"

    return {
        "ok": True,
        "overallStatus": overall,
        "checkedAt": now_iso,
        "summary": {
            "healthy": statuses.count("healthy"),
            "warning": statuses.count("warning"),
            "failed": statuses.count("failed"),
            "unavailable": statuses.count("unavailable"),
            "total": len(checks),
        },
        "checks": checks,
    }


def build_sanitized_diagnostic_report(db: dict, health_result: dict, log_tail: str = "") -> dict:
    """
    Produces a completely scrubbed support diagnostic JSON report.
    Contains ZERO secrets, tokens, passwords, student names/IDs, or grade rows.
    """
    s = db.get("settings") or {}
    app_ver_check = next(
        (c for c in ((health_result or {}).get("checks") or []) if isinstance(c, dict) and c.get("id") == "app_version"),
        {},
    )
    sanitized_health = json.loads(json.dumps(health_result or {}))
    for chk in (sanitized_health.get("checks") or []):
        if isinstance(chk, dict) and chk.get("id") == "google_auth":
            if "@" in str(chk.get("summary") or ""):
                chk["summary"] = "متصل بحساب Google (البريد مخفي للخصوصية)"
    payload = {
        "reportFormat": "masar-diagnostic-report-v1",
        "generatedAt": _iso_now(),
        "schemaVersion": int(db.get("schemaVersion") or 2),
        "appVersion": app_ver_check,
        "health": sanitized_health,
        "queueSummary": sync_queue_engine.summarize_queue(db.get("syncQueue")),
        "activeAlertsCount": len([a for a in (db.get("systemAlerts") or []) if isinstance(a, dict) and not a.get("resolved")]),
        "recentActivityCount": len(db.get("activityEvents") or []),
        "counts": {
            "courses": len(db.get("courses") or []),
            "tasks": len(db.get("tasks") or []),
            "filesMeta": len(db.get("filesMeta") or {}),
            "gradeSheets": len(db.get("gradeSheets") or []),
        },
        "flags": {
            "hasFirebaseConfig": bool((s.get("firebaseConfig") or {}).get("projectId")),
            "hasFirebaseAccount": bool(s.get("firebaseUid")),
            "dpapiSupported": secret_store.is_dpapi_supported(),
            "driveShareMode": str(s.get("driveShareMode") or "anyone_with_link"),
        },
        "logTail": secret_store.scrub_sensitive_text(log_tail or "", max_len=4000),
    }
    return secret_store.sanitize_export_dict(payload)
