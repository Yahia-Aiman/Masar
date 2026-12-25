#!/usr/bin/env python3
"""
Masar Versioned Schema Migrations & Safe Backup/Restore Engine (stdlib-only)
- Versioned additive migrations (`SCHEMA_VERSION = 3`) with automatic pre-migration
  recovery backups; if a migration fails, the original DB is preserved untouched.
- Manual & configurable automatic backups stored in `data/backups/` with SHA-256
  checksum verification and strict secret stripping on portable exports.
- Pre-restore validation & impact preview + automatic `pre_restore` safety backup.
"""

import copy
import datetime
import hashlib
import json
import re
import shutil
import time
from pathlib import Path

import activity_engine
import auth_manager
import error_engine
import secret_store
import sync_queue_engine

SCHEMA_VERSION = 4
BACKUP_FORMAT = "masar-backup-v1"
SAFE_BACKUP_NAME_RE = re.compile(r"^[A-Za-z0-9._\-]{4,120}\.json$")


def default_backup_prefs() -> dict:
    return {
        "autoBackupEnabled": True,
        "intervalHours": 24,
        "maxKeep": 10,
        "lastAutoBackupAt": "",
    }


def normalize_backup_prefs(raw) -> dict:
    base = default_backup_prefs()
    if not isinstance(raw, dict):
        return base
    try:
        interval = max(1, min(168, int(raw.get("intervalHours") or 24)))
    except (TypeError, ValueError):
        interval = 24
    try:
        max_keep = max(2, min(50, int(raw.get("maxKeep") or 10)))
    except (TypeError, ValueError):
        max_keep = 10
    return {
        "autoBackupEnabled": bool(raw.get("autoBackupEnabled", True)),
        "intervalHours": interval,
        "maxKeep": max_keep,
        "lastAutoBackupAt": str(raw.get("lastAutoBackupAt") or "")[:60],
    }


def default_sync_prefs() -> dict:
    return {
        "mode": "auto",  # "auto" | "manual"
        "intervalMinutes": 5,
        "maxRetries": 4,
        "retryOnNetworkReturn": True,
    }


def normalize_sync_prefs(raw) -> dict:
    base = default_sync_prefs()
    if not isinstance(raw, dict):
        return base
    mode = "manual" if str(raw.get("mode") or "").lower() == "manual" else "auto"
    try:
        interval = max(1, min(120, int(raw.get("intervalMinutes") or 5)))
    except (TypeError, ValueError):
        interval = 5
    try:
        max_retries = max(1, min(6, int(raw.get("maxRetries") or 4)))
    except (TypeError, ValueError):
        max_retries = 4
    return {
        "mode": mode,
        "intervalMinutes": interval,
        "maxRetries": max_retries,
        "retryOnNetworkReturn": bool(raw.get("retryOnNetworkReturn", True)),
    }


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _ts_slug() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d_%H%M%S_%f")[:19]


def _sha256_canonical(obj: dict) -> str:
    raw = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _stats_for_db(db: dict) -> dict:
    cat = db.get("catalog") if isinstance(db.get("catalog"), dict) else {}
    return {
        "schemaVersion": int(db.get("schemaVersion") or db.get("version") or 2),
        "coursesCount": len(db.get("courses") or []) if isinstance(db.get("courses"), list) else 0,
        "tasksCount": len(db.get("tasks") or []) if isinstance(db.get("tasks"), list) else 0,
        "gradeSheetsCount": len(db.get("gradeSheets") or []) if isinstance(db.get("gradeSheets"), list) else 0,
        "catalogCoursesCount": len(cat.get("courses") or []) if isinstance(cat.get("courses"), list) else 0,
        "filesCount": len(db.get("filesMeta") or {}) if isinstance(db.get("filesMeta"), dict) else 0,
        "pendingQueueCount": sync_queue_engine.count_waiting_or_pending(db.get("syncQueue") or {}),
    }


def run_schema_migrations(raw_db: dict, db_path: Path = None, backups_dir: Path = None, fail_hook=None) -> tuple:
    """
    Runs versioned additive migrations up to `SCHEMA_VERSION` (3).
    Creates a pre-migration snapshot in `backups_dir` before mutating.
    If migration raises any exception, returns `(original_raw_db, report_with_error)`
    so existing user data is NEVER corrupted or lost.
    """
    if not isinstance(raw_db, dict):
        return raw_db, {"migrated": False, "fromVersion": 0, "toVersion": SCHEMA_VERSION, "ok": False}

    cur_ver = int(raw_db.get("schemaVersion") or raw_db.get("version") or 2)
    if cur_ver >= SCHEMA_VERSION:
        return raw_db, {"migrated": False, "fromVersion": cur_ver, "toVersion": cur_ver, "ok": True}

    snapshot_path = ""
    original_copy = copy.deepcopy(raw_db)
    try:
        if backups_dir is not None:
            backups_dir.mkdir(parents=True, exist_ok=True)
            snap_file = backups_dir / f"pre_migration_v{cur_ver}_to_v{SCHEMA_VERSION}_{_ts_slug()}.json"
            if db_path is not None and db_path.exists():
                shutil.copy2(db_path, snap_file)
            else:
                safe_snap = secret_store.encrypt_db_copy_for_disk(original_copy)
                snap_file.write_text(json.dumps(safe_snap, ensure_ascii=False, indent=2), encoding="utf-8")
            snapshot_path = str(snap_file)

        migrated = copy.deepcopy(original_copy)
        if cur_ver < 3:
            if callable(fail_hook):
                fail_hook()
            migrated.setdefault("authState", auth_manager.default_auth_state())
            migrated.setdefault("syncQueue", sync_queue_engine.default_sync_queue())
            migrated.setdefault("activityEvents", [])
            migrated.setdefault("systemAlerts", [])
            migrated.setdefault("backupPrefs", default_backup_prefs())
            migrated.setdefault("syncPrefs", default_sync_prefs())
            s = migrated.setdefault("settings", {})
            if isinstance(s, dict):
                s.setdefault("driveShareMode", "anyone_with_link")
                s.setdefault("driveCatalogHashMap", {})
            migrated["schemaVersion"] = 3
            migrated["version"] = max(int(migrated.get("version") or 2), 2)
            activity_engine.record_event(
                migrated,
                category="database",
                integration="system",
                action="schema_migrated",
                summary=f"تمت ترقية بنية قاعدة البيانات تلقائياً بأمان من v{cur_ver} إلى v{SCHEMA_VERSION}.",
                severity="info",
                details={"fromVersion": cur_ver, "toVersion": SCHEMA_VERSION, "snapshotCreated": bool(snapshot_path)},
            )
        if cur_ver < 4:
            if callable(fail_hook) and cur_ver >= 3:
                fail_hook()
            s = migrated.setdefault("settings", {})
            if isinstance(s, dict):
                s.setdefault("driveHierarchyFolders", {})
            migrated.setdefault("cloudManifestMeta", {"lastPushedAt": "", "lastRecoveredAt": "", "fileCount": 0})
            fm = migrated.get("filesMeta")
            if isinstance(fm, dict):
                for fid, meta in fm.items():
                    if isinstance(meta, dict):
                        has_stored = bool(str(meta.get("storedFileName") or "").strip())
                        has_drive = bool(str(meta.get("driveFileId") or meta.get("driveUrl") or "").strip())
                        meta.setdefault("localAvailable", has_stored)
                        meta.setdefault("cloudAvailable", has_drive)
                        meta.setdefault("cloudVersions", [])
            migrated["schemaVersion"] = 4
            activity_engine.record_event(
                migrated,
                category="database",
                integration="system",
                action="schema_migrated",
                summary=f"تمت ترقية بنية قاعدة البيانات تلقائياً بأمان إلى v{SCHEMA_VERSION} (دعم التخزين السحابي الدائم).",
                severity="info",
                details={"fromVersion": cur_ver, "toVersion": SCHEMA_VERSION, "snapshotCreated": bool(snapshot_path)},
            )
        return migrated, {
            "ok": True,
            "migrated": True,
            "fromVersion": cur_ver,
            "toVersion": SCHEMA_VERSION,
            "snapshotPath": snapshot_path,
        }
    except Exception as exc:
        return original_copy, {
            "ok": False,
            "migrated": False,
            "fromVersion": cur_ver,
            "toVersion": SCHEMA_VERSION,
            "snapshotPath": snapshot_path,
            "error": error_engine.make_error(
                "database",
                "فشلت ترقية قاعدة البيانات — تم الإبقاء على بياناتك الأصلية كما هي بدون أي تعديل.",
                f"{type(exc).__name__}: {exc}",
                severity="critical",
                recoverable=True,
                affected_operation="schema_migration",
                error_code="migration_failed",
            ),
        }


def create_backup(db: dict, backups_dir: Path, reason: str = "manual", portable: bool = True, max_keep: int = 20) -> dict:
    """Writes a checksummed backup JSON to `backups_dir`. Strips all secrets when `portable=True`."""
    backups_dir.mkdir(parents=True, exist_ok=True)
    safe_reason = re.sub(r"[^a-zA-Z0-9_\-]", "_", str(reason or "manual"))[:32] or "manual"
    fname = f"masar_backup_{safe_reason}_{_ts_slug()}.json"
    fpath = backups_dir / fname

    data_copy = copy.deepcopy(db)
    if portable:
        data_copy["settings"] = secret_store.strip_secrets_from_settings(data_copy.get("settings") or {})
        data_copy.pop("authState", None)
    else:
        data_copy = secret_store.encrypt_db_copy_for_disk(data_copy)

    stats = _stats_for_db(data_copy)
    checksum = _sha256_canonical(data_copy)
    wrapped = {
        "backupFormat": BACKUP_FORMAT,
        "createdAt": _iso_now(),
        "reason": safe_reason,
        "portable": bool(portable),
        "schemaVersion": int(data_copy.get("schemaVersion") or SCHEMA_VERSION),
        "checksumSha256": checksum,
        "stats": stats,
        "data": data_copy,
    }
    raw_bytes = json.dumps(wrapped, ensure_ascii=False, indent=2).encode("utf-8")
    tmp = backups_dir / f".{fname}.tmp"
    tmp.write_bytes(raw_bytes)
    tmp.replace(fpath)

    _prune_old_backups(backups_dir, max_keep=max_keep, prefix="masar_backup_")
    return {
        "ok": True,
        "fileName": fname,
        "sizeBytes": len(raw_bytes),
        "createdAt": wrapped["createdAt"],
        "reason": safe_reason,
        "checksumSha256": checksum,
        "stats": stats,
        "integrityOk": True,
    }


def _prune_old_backups(backups_dir: Path, max_keep: int = 10, prefix: str = "masar_backup_") -> None:
    try:
        files = sorted(
            [p for p in backups_dir.iterdir() if p.is_file() and p.name.startswith(prefix) and p.name.endswith(".json")],
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for old_p in files[max(2, int(max_keep)):]:
            old_p.unlink(missing_ok=True)
    except Exception:
        pass


def list_backups(backups_dir: Path, verify_checksum: bool = True) -> list:
    if not backups_dir or not backups_dir.exists():
        return []
    out = []
    files = sorted(
        [p for p in backups_dir.iterdir() if p.is_file() and SAFE_BACKUP_NAME_RE.match(p.name) and not p.name.startswith(".")],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for p in files[:40]:
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            is_wrapped = isinstance(raw, dict) and raw.get("backupFormat") == BACKUP_FORMAT and isinstance(raw.get("data"), dict)
            if is_wrapped:
                chk_ok = True
                if verify_checksum:
                    chk_ok = _sha256_canonical(raw["data"]) == str(raw.get("checksumSha256") or "")
                out.append({
                    "fileName": p.name,
                    "sizeBytes": p.stat().st_size,
                    "createdAt": str(raw.get("createdAt") or ""),
                    "reason": str(raw.get("reason") or "backup"),
                    "schemaVersion": int(raw.get("schemaVersion") or 2),
                    "stats": raw.get("stats") if isinstance(raw.get("stats"), dict) else _stats_for_db(raw["data"]),
                    "integrityOk": chk_ok,
                    "checksumSha256": str(raw.get("checksumSha256") or "")[:16],
                })
            elif isinstance(raw, dict):
                out.append({
                    "fileName": p.name,
                    "sizeBytes": p.stat().st_size,
                    "createdAt": datetime.datetime.fromtimestamp(p.stat().st_mtime, datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
                    "reason": "snapshot",
                    "schemaVersion": int(raw.get("schemaVersion") or raw.get("version") or 2),
                    "stats": _stats_for_db(raw),
                    "integrityOk": True,
                    "checksumSha256": "",
                })
        except Exception:
            out.append({
                "fileName": p.name,
                "sizeBytes": p.stat().st_size if p.exists() else 0,
                "createdAt": "",
                "reason": "corrupt",
                "schemaVersion": 0,
                "stats": {},
                "integrityOk": False,
                "checksumSha256": "",
            })
    return out


def resolve_backup_file(backups_dir: Path, file_name: str):
    """Path-traversal safe resolver for backup files strictly inside `backups_dir`."""
    name = str(file_name or "").strip()
    if not SAFE_BACKUP_NAME_RE.match(name) or Path(name).name != name or "/" in name or "\\" in name:
        return None
    try:
        base = backups_dir.resolve()
        cand = backups_dir / name
        if cand.is_symlink() or not cand.is_file():
            return None
        res = cand.resolve()
        if not res.is_relative_to(base):
            return None
        return res
    except Exception:
        return None


def validate_backup_payload(payload: dict, current_db: dict = None) -> dict:
    """
    Validates a wrapped `masar-backup-v1` or legacy raw DB backup JSON and computes
    exact compatibility & impact preview before restoration.
    """
    errors = []
    warnings = []
    if not isinstance(payload, dict):
        return {"ok": False, "valid": False, "errors": ["صيغة ملف النسخة الاحتياطية غير صالحة."], "warnings": [], "impact": {}}

    is_wrapped = payload.get("backupFormat") == BACKUP_FORMAT and isinstance(payload.get("data"), dict)
    data = payload["data"] if is_wrapped else payload
    if is_wrapped:
        expected = str(payload.get("checksumSha256") or "").strip()
        if not re.fullmatch(r"[a-f0-9]{64}", expected):
            errors.append("النسخة الاحتياطية لا تحتوي على توقيع سلامة SHA-256 صالح.")
        else:
            actual = _sha256_canonical(data)
            if actual != expected:
                errors.append("فشل التحقق من سلامة النسخة الاحتياطية (SHA-256 غير مطابق) — قد يكون الملف تالفاً أو معدّلاً.")
    else:
        warnings.append("نسخة احتياطية قديمة بدون توقيع SHA-256 — سيتم التحقق من بنيتها فقط.")

    if not any(k in data for k in ("courses", "tasks", "settings", "catalog")):
        errors.append("الملف لا يحتوي على بيانات مسار صالحة.")

    try:
        ver = int(data.get("schemaVersion") or data.get("version") or 2)
    except (TypeError, ValueError):
        ver = 2
        warnings.append("قيمة إصدار المخطط غير قياسية.")
    if ver > SCHEMA_VERSION:
        errors.append(f"إصدار النسخة (v{ver}) أحدث من إصدار البرنامج الحالي (v{SCHEMA_VERSION}) — حدّث البرنامج أولاً.")

    incoming_stats = _stats_for_db(data)
    current_stats = _stats_for_db(current_db) if isinstance(current_db, dict) else {}
    if current_stats and incoming_stats["coursesCount"] == 0 and current_stats["coursesCount"] > 0:
        warnings.append(f"هذه النسخة تحتوي على 0 مادة بينما لديك حالياً {current_stats['coursesCount']} مادة.")
    if current_stats and incoming_stats["tasksCount"] == 0 and current_stats["tasksCount"] > 0:
        warnings.append(f"هذه النسخة تحتوي على 0 مهمة بينما لديك حالياً {current_stats['tasksCount']} مهمة.")

    return {
        "ok": len(errors) == 0,
        "valid": len(errors) == 0,
        "wrapped": is_wrapped,
        "schemaVersion": ver,
        "errors": errors,
        "warnings": warnings,
        "impact": {
            "incoming": incoming_stats,
            "current": current_stats,
        },
        "data": data if len(errors) == 0 else None,
    }


def maybe_run_auto_backup(db: dict, backups_dir: Path) -> dict:
    """Runs automatic backup when enabled and the configured interval has elapsed."""
    prefs = normalize_backup_prefs(db.get("backupPrefs"))
    db["backupPrefs"] = prefs
    if not prefs["autoBackupEnabled"]:
        return {"ran": False}
    last_str = prefs.get("lastAutoBackupAt") or ""
    due = True
    if last_str:
        try:
            s = last_str[:-1] + "+00:00" if last_str.endswith("Z") else last_str
            last_ts = datetime.datetime.fromisoformat(s).timestamp()
            due = (time.time() - last_ts) >= (prefs["intervalHours"] * 3600)
        except Exception:
            due = True
    if not due:
        return {"ran": False}
    res = create_backup(db, backups_dir, reason="auto", portable=True, max_keep=prefs["maxKeep"])
    prefs["lastAutoBackupAt"] = res["createdAt"]
    db["backupPrefs"] = prefs
    return {"ran": True, **res}
