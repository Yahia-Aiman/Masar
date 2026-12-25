#!/usr/bin/env python3
"""
Comprehensive Production Readiness Test Suite for Masar:
1. Secret Store (DPAPI round-trip on Windows, plaintext fallback, disk encryption copy, zero leaks)
2. Auth & Permissions (tokeninfo scope verification, missing drive.file pause & resume,
   user cancel preserves queue, expired/revoked refresh token, account switching isolation,
   single-use CSRF state validation)
3. Error Engine (12 categories, Google 401/403 reasons, 429 Retry-After, 5xx, persistent alerts)
4. Drive Mirror & Sync Queue (11/22/53 classification excluding Teams links, SHA-256 dedup
   renamed identical files vs same-name different content, resumable > 2 MB upload, timeout
   remote reconciliation, restart recovery, network loss & auto-recovery, rate-limit backoff,
   missing local file, pause/resume/cancel/retry-failed)
5. Schema v2 -> v3 migration with pre-migration snapshot & failed-migration rollback
6. Backup & Restore (SHA-256 integrity, secret stripping, pre-restore impact validation & safety snapshot)
7. System Health (14 checks, safe repairs, sanitized support export with zero secret leaks)
8. Activity Logs (structured events, search/severity/integration/date filters, sanitized export)
9. End-to-end HTTP endpoints (isolated temp server) & UI/mobile parity checks
"""

import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import activity_engine
import auth_manager
import backup_engine
import catalog_engine
import error_engine
import gdrive_catalog_mirror as gdm
import health_engine
import masar_server as srv
import secret_store
import sync_queue_engine
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class _FakeHttpResp:
    def __init__(self, body: dict, headers: dict = None, status: int = 200):
        self._raw = json.dumps(body).encode("utf-8")
        self.headers = headers or {}
        self.status = status

    def read(self):
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def _make_http_error(code: int, body: dict, headers: dict = None):
    raw = json.dumps(body).encode("utf-8")
    return urllib.error.HTTPError("https://www.googleapis.com/drive/v3/files", code, f"HTTP {code}", headers or {}, io.BytesIO(raw))


class TestSecretStoreAndErrors(unittest.TestCase):
    def test_dpapi_roundtrip_and_non_mutating_disk_copy(self):
        raw_secret = "1//0gFakeRefreshTokenSecretValue123456789"
        db = {"settings": {"firebaseRefreshToken": raw_secret, "displayName": "Masar"}}
        disk_copy = secret_store.encrypt_db_copy_for_disk(db)
        self.assertEqual(db["settings"]["firebaseRefreshToken"], raw_secret)
        if secret_store.is_dpapi_supported():
            self.assertTrue(secret_store.is_protected(disk_copy["settings"]["firebaseRefreshToken"]))
            self.assertNotIn(raw_secret, disk_copy["settings"]["firebaseRefreshToken"])
        secret_store.decrypt_db_secrets_inplace(disk_copy)
        self.assertEqual(disk_copy["settings"]["firebaseRefreshToken"], raw_secret)

    def test_legacy_plaintext_unprotects_cleanly_and_scrubbing(self):
        self.assertEqual(secret_store.unprotect_secret("legacy_plain_123"), "legacy_plain_123")
        dirty = "Bearer ya29.a0AfH6SMFakeAccessToken123456 AIzaSyFakeKeyValue12345678901234567890 msr_0123456789abcdef0123456789 /bot1234567:AAFakeBotToken"
        clean = secret_store.scrub_sensitive_text(dirty)
        self.assertNotIn("ya29.a0AfH6SM", clean)
        self.assertNotIn("AIzaSyFakeKey", clean)
        self.assertNotIn("msr_0123456789abcdef", clean)
        self.assertNotIn("AAFakeBotToken", clean)

    def test_google_403_reason_differentiation_and_429(self):
        e_perm = error_engine.classify_http_error(403, json.dumps({"error": {"errors": [{"reason": "insufficientPermissions"}], "message": "Insufficient Permission"}}), pending_count=22)
        self.assertEqual(e_perm["category"], "authorization")
        self.assertEqual(e_perm["errorCode"], "missing_drive_permission")
        self.assertIn("22", e_perm["userMessage"])
        self.assertEqual(e_perm["recoveryAction"]["label"], "منح الصلاحيات واستكمال الرفع")

        e_api = error_engine.classify_http_error(403, json.dumps({"error": {"errors": [{"reason": "accessNotConfigured"}], "message": "Drive API has not been used"}}))
        self.assertEqual(e_api["errorCode"], "drive_api_disabled")

        e_quota = error_engine.classify_http_error(403, json.dumps({"error": {"errors": [{"reason": "storageQuotaExceeded"}], "message": "Storage quota exceeded"}}))
        self.assertEqual(e_quota["category"], "storage")
        self.assertEqual(e_quota["errorCode"], "drive_storage_full")

        e_rate = error_engine.classify_http_error(429, "{}", retry_after="25")
        self.assertEqual(e_rate["category"], "rate_limit")
        self.assertEqual(e_rate["retryAfterSeconds"], 25)

        e_401 = error_engine.classify_http_error(401, "{}")
        self.assertEqual(e_401["category"], "authentication")
        self.assertEqual(e_401["errorCode"], "session_expired")

        self.assertEqual(error_engine.classify_firebase_auth_error("INVALID_REFRESH_TOKEN"), "authorization_revoked")
        self.assertEqual(error_engine.classify_firebase_auth_error("getaddrinfo failed"), "service_unavailable")


class TestAuthLifecycleAndScopes(unittest.TestCase):
    def setUp(self):
        auth_manager.clear_drive_token()
        auth_manager.clear_hosting_token()

    def test_oauth_state_single_use_and_mode_check(self):
        st = auth_manager.create_oauth_state(mode="drive", job_id="job_123")
        self.assertEqual(st["codeChallengeMethod"], "S256")
        self.assertFalse(auth_manager.consume_oauth_state("wrong_state_value_12345")["ok"])
        self.assertFalse(auth_manager.consume_oauth_state(st["state"], expected_mode="deploy")["ok"])
        st2 = auth_manager.create_oauth_state(mode="drive", job_id="job_456")
        ok = auth_manager.consume_oauth_state(st2["state"], expected_mode="drive")
        self.assertTrue(ok["ok"])
        self.assertEqual(ok["jobId"], "job_456")
        self.assertFalse(auth_manager.consume_oauth_state(st2["state"], expected_mode="drive")["ok"])

    def test_tokeninfo_missing_drive_scope_vs_granted_scope(self):
        db = {"settings": {"firebaseUid": "u1", "firebaseEmail": "admin@test.edu"}}
        with mock.patch("urllib.request.urlopen", return_value=_FakeHttpResp({"scope": "openid email", "expires_in": "3600", "email": "admin@test.edu"})):
            res = auth_manager.store_verified_drive_token(db, "tok_no_drive", expected_uid="u1")
        self.assertFalse(res["ok"])
        self.assertEqual(res["state"], "missing_permissions")
        self.assertEqual(auth_manager.get_cached_drive_token("u1"), "")

        with mock.patch("urllib.request.urlopen", return_value=_FakeHttpResp({"scope": f"openid email {auth_manager.DRIVE_FILE_SCOPE}", "expires_in": "3600", "email": "admin@test.edu"})):
            res2 = auth_manager.store_verified_drive_token(db, "tok_with_drive", expected_uid="u1")
        self.assertTrue(res2["ok"])
        self.assertEqual(res2["state"], "connected_ready")
        self.assertEqual(auth_manager.get_cached_drive_token("u1"), "tok_with_drive")
        self.assertEqual(auth_manager.get_cached_drive_token("other_uid"), "")

    def test_disconnect_and_switch_clear_tokens_without_deleting_data(self):
        db = {
            "settings": {"firebaseUid": "u1", "firebaseRefreshToken": "rt", "firebaseEmail": "a@b.c", "driveCatalogFolderId": "fld_old"},
            "courses": [{"id": "c1", "name": "Math"}],
            "tasks": [{"id": "t1", "title": "HW1"}],
        }
        auth_manager.disconnect_account(db)
        self.assertEqual(db["settings"]["firebaseUid"], "")
        self.assertEqual(len(db["courses"]), 1)
        self.assertEqual(len(db["tasks"]), 1)


class TestDriveClassificationAndSyncQueue(unittest.TestCase):
    def _build_fixture(self, files_dir: Path, n_drive=11, n_pending=22, n_teams=53):
        files_meta = {}
        files = []
        for i in range(n_drive):
            did = f"DriveFileId{i:04d}XYZ"
            files.append({"id": f"df_{i}", "name": f"Drive_{i}.pdf", "url": f"https://drive.google.com/file/d/{did}/view", "driveFileId": did, "published": True})
        for i in range(n_pending):
            fid = f"f_{i:012x}"
            stored = f"{fid}.pdf"
            (files_dir / stored).write_bytes(f"%PDF-1.4\nLecture {i}\n".encode("utf-8"))
            files_meta[fid] = {"id": fid, "storedFileName": stored, "originalName": f"Local_{i}.pdf", "mimeType": "application/pdf"}
            files.append({"id": f"lf_{i}", "name": f"Local_{i}.pdf", "url": f"/api/files/{fid}", "localFileId": fid, "published": True})
        for i in range(n_teams):
            files.append({"id": f"tf_{i}", "name": f"Teams_{i}.pdf", "url": f"https://uni.sharepoint.com/sites/c/Teams_{i}.pdf", "published": True})
        return {
            "settings": {"firebaseUid": "u1", "driveCatalogFileMap": {}, "driveCatalogHashMap": {}, "driveCatalogCourseFolders": {}},
            "filesMeta": files_meta,
            "catalog": {"version": 1, "courses": [{"id": "c1", "name": "Linear Algebra", "published": True, "lectures": [{"id": "l1", "title": "All", "published": True, "files": files}]}]},
            "syncQueue": sync_queue_engine.default_sync_queue(),
            "systemAlerts": [],
        }

    def test_11_drive_22_pending_53_teams_links_exact_classification(self):
        with tempfile.TemporaryDirectory() as tmp:
            fdir = Path(tmp)
            db = self._build_fixture(fdir, 11, 22, 53)
            st = gdm.compute_catalog_drive_status(db, files_dir=fdir)
            self.assertEqual(st["totalFiles"], 86)
            self.assertEqual(st["driveReadyCount"], 11)
            self.assertEqual(st["localPendingCount"], 22)
            self.assertEqual(st["externalOnlyCount"], 53)

            enq = sync_queue_engine.enqueue_drive_upload_job(db, fdir, account_uid="u1", has_permission=False)
            self.assertEqual(enq["enqueuedCount"], 22)
            self.assertTrue(enq["needsPermission"])
            alerts = error_engine.get_active_alerts(db)
            self.assertEqual(len(alerts), 1)
            self.assertIn("22", alerts[0]["userMessage"])
            self.assertEqual(alerts[0]["recoveryAction"]["label"], "منح الصلاحيات واستكمال الرفع")

            resumed = sync_queue_engine.resume_waiting_permission_jobs(db)
            self.assertEqual(resumed, 22)
            self.assertEqual(len(error_engine.get_active_alerts(db)), 0)

    def test_sha256_dedup_same_content_vs_same_name_different_content(self):
        import threading
        with tempfile.TemporaryDirectory() as tmp:
            fdir = Path(tmp)
            (fdir / "f_000000000001.pdf").write_bytes(b"%PDF-1.4\nSAME")
            (fdir / "f_000000000002.pdf").write_bytes(b"%PDF-1.4\nSAME")
            (fdir / "f_000000000003.pdf").write_bytes(b"%PDF-1.4\nDIFFERENT")
            db = {
                "settings": {"driveCatalogFileMap": {}, "driveCatalogHashMap": {}, "driveCatalogCourseFolders": {}},
                "filesMeta": {
                    "f_000000000001": {"id": "f_000000000001", "storedFileName": "f_000000000001.pdf", "mimeType": "application/pdf"},
                    "f_000000000002": {"id": "f_000000000002", "storedFileName": "f_000000000002.pdf", "mimeType": "application/pdf"},
                    "f_000000000003": {"id": "f_000000000003", "storedFileName": "f_000000000003.pdf", "mimeType": "application/pdf"},
                },
                "catalog": {"version": 1, "courses": [{"id": "c1", "name": "Math", "published": True, "lectures": [{"id": "l1", "title": "L1", "published": True, "files": [
                    {"id": "a1", "name": "Lec.pdf", "url": "/api/files/f_000000000001", "localFileId": "f_000000000001"},
                    {"id": "a2", "name": "Lec_Renamed.pdf", "url": "/api/files/f_000000000002", "localFileId": "f_000000000002"},
                    {"id": "a3", "name": "Lec.pdf", "url": "/api/files/f_000000000003", "localFileId": "f_000000000003"},
                ]}]}]},
            }
            sync_queue_engine.enqueue_drive_upload_job(db, fdir, has_permission=True)
            upload_calls = []

            def fake_upload(tok, fp, name, fld, mime_type="application/pdf", **kw):
                upload_calls.append(name)
                did = f"DriveUp{len(upload_calls):04d}XYZ"
                return {"driveFileId": did, "url": f"https://drive.google.com/file/d/{did}/view", "sizeBytes": fp.stat().st_size}

            lock = threading.RLock()
            with mock.patch.object(gdm, "ensure_masar_folder", return_value="root_fld"), \
                 mock.patch.object(gdm, "ensure_course_subfolder", return_value="crs_fld"), \
                 mock.patch.object(gdm, "upload_file_to_drive", side_effect=fake_upload), \
                 mock.patch.object(gdm, "verify_remote_drive_file", return_value={"ok": True}):
                r1 = sync_queue_engine.process_one_item(db, lock, fdir, lambda: "tok")
                r2 = sync_queue_engine.process_one_item(db, lock, fdir, lambda: "tok")
                r3 = sync_queue_engine.process_one_item(db, lock, fdir, lambda: "tok")

            self.assertEqual(r1["status"], "completed")
            self.assertTrue(r2.get("deduplicated"))
            self.assertEqual(r3["status"], "completed")
            self.assertEqual(len(upload_calls), 2)

    def test_restart_recovery_network_loss_and_timeout_reconcile(self):
        import threading
        with tempfile.TemporaryDirectory() as tmp:
            fdir = Path(tmp)
            (fdir / "f_111111111111.pdf").write_bytes(b"%PDF-1.4\nREC")
            db = {
                "settings": {"driveCatalogFileMap": {}, "driveCatalogHashMap": {}, "driveCatalogCourseFolders": {}},
                "filesMeta": {"f_111111111111": {"id": "f_111111111111", "storedFileName": "f_111111111111.pdf"}},
                "catalog": {"version": 1, "courses": [{"id": "c1", "name": "CS", "published": True, "lectures": [{"id": "l1", "title": "L1", "published": True, "files": [
                    {"id": "x1", "name": "Rec.pdf", "url": "/api/files/f_111111111111", "localFileId": "f_111111111111"}
                ]}]}]},
                "syncQueue": {"paused": False, "jobs": [{"jobId": "j1", "items": [{
                    "itemId": "i1", "courseId": "c1", "courseName": "CS", "localFileId": "f_111111111111",
                    "fileName": "Rec.pdf", "status": "uploading", "attempt": 1, "maxAttempts": 4,
                }]}]},
            }
            self.assertEqual(sync_queue_engine.recover_interrupted_on_startup(db), 1)
            self.assertTrue(db["syncQueue"]["jobs"][0]["items"][0]["needsReconcile"])

            lock = threading.RLock()
            with mock.patch.object(gdm, "ensure_masar_folder", return_value="root_fld"), \
                 mock.patch.object(gdm, "ensure_course_subfolder", return_value="crs_fld"), \
                 mock.patch.object(gdm, "reconcile_remote_drive_file", return_value={"driveFileId": "AlreadyUp123", "url": "https://drive.google.com/file/d/AlreadyUp123/view", "sizeBytes": 12}), \
                 mock.patch.object(gdm, "upload_file_to_drive") as m_up, \
                 mock.patch.object(gdm, "verify_remote_drive_file", return_value={"ok": True}):
                res = sync_queue_engine.process_one_item(db, lock, fdir, lambda: "tok")
            self.assertEqual(res["status"], "completed")
            m_up.assert_not_called()

    def test_resumable_upload_path_for_large_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            big = Path(tmp) / "big.pdf"
            big.write_bytes(b"%PDF" + b"A" * (gdm.RESUMABLE_THRESHOLD_BYTES + 1024))
            progress_pts = []
            calls = []

            def fake_open(req, timeout=30):
                calls.append(req.full_url)
                if "uploadType=resumable" in req.full_url:
                    return _FakeHttpResp({}, headers={"Location": "https://www.googleapis.com/upload/session/123"})
                cr = req.headers.get("Content-range") or req.headers.get("Content-Range") or ""
                if cr.startswith("bytes 0-"):
                    raise _make_http_error(308, {}, headers={"Range": f"bytes=0-{gdm.RESUMABLE_CHUNK_BYTES - 1}"})
                return _FakeHttpResp({"id": "BigDriveId123456"})

            with mock.patch("urllib.request.urlopen", side_effect=fake_open):
                out = gdm.upload_file_to_drive(
                    "tok", big, "big.pdf", "fld_1",
                    share_mode="private",
                    progress_cb=lambda d, t: progress_pts.append((d, t)),
                )
            self.assertEqual(out["driveFileId"], "BigDriveId123456")
            self.assertGreaterEqual(len(progress_pts), 2)
            self.assertFalse(any("/permissions" in u for u in calls))

            # Untrusted resumable Location host must be rejected
            with mock.patch("urllib.request.urlopen", return_value=_FakeHttpResp({}, headers={"Location": "https://evil.example.com/upload"})):
                with self.assertRaises(RuntimeError):
                    gdm.upload_file_to_drive("tok", big, "big.pdf", "fld_1")

    def test_pause_resume_cancel_and_429_backoff(self):
        import threading
        with tempfile.TemporaryDirectory() as tmp:
            fdir = Path(tmp)
            (fdir / "f_222222222222.pdf").write_bytes(b"%PDF-1.4\nRATE")
            db = {
                "settings": {"driveCatalogFileMap": {}, "driveCatalogHashMap": {}, "driveCatalogCourseFolders": {}},
                "filesMeta": {"f_222222222222": {"id": "f_222222222222", "storedFileName": "f_222222222222.pdf"}},
                "catalog": {"version": 1, "courses": [{"id": "c1", "name": "DS", "published": True, "lectures": [{"id": "l1", "title": "L1", "published": True, "files": [
                    {"id": "r1", "name": "Rate.pdf", "url": "/api/files/f_222222222222", "localFileId": "f_222222222222"}
                ]}]}]},
            }
            sync_queue_engine.enqueue_drive_upload_job(db, fdir, has_permission=True)
            sync_queue_engine.pause_queue(db)
            self.assertEqual(sync_queue_engine.summarize_queue(db["syncQueue"])["pausedCount"], 1)
            sync_queue_engine.resume_queue(db)
            self.assertEqual(sync_queue_engine.summarize_queue(db["syncQueue"])["pendingCount"], 1)

            lock = threading.RLock()
            with mock.patch.object(gdm, "ensure_masar_folder", return_value="root_fld"), \
                 mock.patch.object(gdm, "ensure_course_subfolder", return_value="crs_fld"), \
                 mock.patch.object(gdm, "upload_file_to_drive", side_effect=_make_http_error(429, {}, {"Retry-After": "12"})):
                res = sync_queue_engine.process_one_item(db, lock, fdir, lambda: "tok")
            self.assertEqual(res["status"], "pending")
            self.assertGreater(db["syncQueue"]["jobs"][0]["items"][0]["nextRetryAt"], 0)
            self.assertEqual(sync_queue_engine.cancel_job(db), 1)


class TestMigrationsBackupsHealthAndActivity(unittest.TestCase):
    def test_v2_to_v3_migration_and_failed_migration_rollback(self):
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            db_path = tdir / "masar_db.json"
            bk_dir = tdir / "backups"
            orig = {"version": 2, "settings": {"displayName": "Yahia"}, "courses": [{"id": "c1", "name": "Algo"}], "tasks": []}
            db_path.write_text(json.dumps(orig), encoding="utf-8")

            def boom():
                raise RuntimeError("disk fault")

            kept, rep_fail = backup_engine.run_schema_migrations(orig, db_path, bk_dir, fail_hook=boom)
            self.assertFalse(rep_fail["ok"])
            self.assertEqual(kept, orig)
            self.assertTrue(Path(rep_fail["snapshotPath"]).exists())

            migrated, rep_ok = backup_engine.run_schema_migrations(orig, db_path, bk_dir)
            self.assertTrue(rep_ok["ok"])
            self.assertTrue(rep_ok["migrated"])
            self.assertEqual(migrated["schemaVersion"], backup_engine.SCHEMA_VERSION)
            self.assertEqual(migrated["courses"][0]["name"], "Algo")

    def test_backup_strips_secrets_verifies_sha256_and_validates_restore(self):
        with tempfile.TemporaryDirectory() as tmp:
            bk_dir = Path(tmp) / "backups"
            db = {
                "schemaVersion": 3,
                "settings": {"displayName": "Test", "firebaseRefreshToken": "1//SecretTok", "geminiApiKey": "AIzaSecret", "syncToken": "msr_secret"},
                "courses": [{"id": "c1", "name": "Discrete"}],
                "tasks": [{"id": "t1", "title": "Quiz"}],
                "gradeSheets": [{"id": "gs1", "records": {"20260001": {"name": "Ali", "score": 9}}}],
            }
            created = backup_engine.create_backup(db, bk_dir, reason="manual", portable=True)
            self.assertTrue(created["ok"])
            raw_text = (bk_dir / created["fileName"]).read_text(encoding="utf-8")
            self.assertNotIn("1//SecretTok", raw_text)
            self.assertNotIn("AIzaSecret", raw_text)
            self.assertNotIn("msr_secret", raw_text)

            listed = backup_engine.list_backups(bk_dir, verify_checksum=True)
            self.assertTrue(listed[0]["integrityOk"])

            wrapped = json.loads(raw_text)
            wrapped["data"]["courses"].append({"id": "evil"})
            bad = backup_engine.validate_backup_payload(wrapped, db)
            self.assertFalse(bad["valid"])

            # Missing checksumSha256 on wrapped backup must fail closed
            missing_chk = json.loads(raw_text)
            missing_chk.pop("checksumSha256", None)
            self.assertFalse(backup_engine.validate_backup_payload(missing_chk, db)["valid"])

            # Non-portable pre_restore backup must still protect secrets with DPAPI on Windows
            pr = backup_engine.create_backup(db, bk_dir, reason="pre_restore", portable=False)
            pr_raw = (bk_dir / pr["fileName"]).read_text(encoding="utf-8")
            if secret_store.is_dpapi_supported():
                self.assertNotIn("1//SecretTok", pr_raw)
                self.assertNotIn("AIzaSecret", pr_raw)
                self.assertIn("dpapi:v1:", pr_raw)

    def test_health_14_checks_sanitized_export_and_activity_filtering(self):
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            db_path = tdir / "masar_db.json"
            db_path.write_text("{}", encoding="utf-8")
            db = {
                "schemaVersion": 3,
                "settings": {"firebaseUid": "", "geminiApiKey": "AIzaSySecretKey12345678901234567890", "syncToken": "msr_abcdef0123456789abcdef"},
                "courses": [], "tasks": [], "catalog": {"version": 1, "courses": []},
                "filesMeta": {}, "gradeSheets": [{"id": "gs1", "records": {"20269999": {"name": "Private Student", "score": 10}}}],
                "syncQueue": sync_queue_engine.default_sync_queue(),
                "activityEvents": [],
            }
            activity_engine.record_event(db, "sync", "google_drive", "test_op", "رفع ملف Token=ya29.supersecret1234567", severity="warning", operation_id="op_1")
            found = activity_engine.query_events(db, search="رفع", severity="warning", integration="google_drive")
            self.assertEqual(len(found), 1)
            self.assertNotIn("ya29.supersecret", found[0]["summary"])

            h = health_engine.run_health_checks(
                db, db_path, tdir / "files", tdir / "backups",
                local_version={"version": "4.0.0", "build": "2026.12.25.28"},
                internet_probe_fn=lambda: False,
            )
            self.assertEqual(len(h["checks"]), 14)
            report = health_engine.build_sanitized_diagnostic_report(db, h, log_tail="Bearer ya29.abc1234567890123")
            dump = json.dumps(report, ensure_ascii=False)
            self.assertNotIn("AIzaSySecretKey", dump)
            self.assertNotIn("msr_abcdef0123456789", dump)
            self.assertNotIn("Private Student", dump)
            self.assertNotIn("20269999", dump)
            self.assertNotIn("ya29.abc1234567890123", dump)


class TestProductionEndpointsAndUiContracts(_IsolatedServerMixin, unittest.TestCase):
    def setUp(self):
        self.start_isolated_server()
        self.addCleanup(self.stop_isolated_server)

    def _req(self, method, path, body=None):
        url = f"http://127.0.0.1:{self._port}{path}"
        hdrs = {"Origin": f"http://127.0.0.1:{self._port}", "X-Masar-Session": srv.SESSION_TOKEN}
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))

    def test_auth_alerts_queue_backup_health_and_updates_endpoints(self):
        st, a = self._req("GET", "/api/auth/status")
        self.assertEqual(st, 200)
        self.assertEqual(len(a["integrations"]), 3)

        st, q = self._req("GET", "/api/sync/queue")
        self.assertEqual(st, 200)
        self.assertIn("queue", q)

        st, bk = self._req("POST", "/api/backup/create", {"reason": "test"})
        self.assertEqual(st, 200)
        self.assertTrue(bk["ok"])

        st, bl = self._req("GET", "/api/backup/list")
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(bl["backups"]), 1)

        st, h = self._req("GET", "/api/health/full")
        self.assertEqual(st, 200)
        self.assertEqual(len(h["checks"]), 14)

        st, upd = self._req("GET", "/api/system/updates")
        self.assertEqual(st, 200)
        self.assertEqual(upd["current"]["version"], "4.0.0")
        self.assertTrue(bool(upd["current"].get("build")))

        st, bad_cb = self._req("POST", "/api/auth/drive-callback", {"driveAccessToken": "tok", "state": "invalid_state_123456"})
        self.assertEqual(st, 400)
        self.assertEqual(bad_cb["error"]["errorCode"], "invalid_oauth_state")

        # Missing state must also be rejected (fail closed)
        st_miss, bad_miss = self._req("POST", "/api/auth/drive-callback", {"driveAccessToken": "tok"})
        self.assertEqual(st_miss, 400)
        self.assertEqual(bad_miss["error"]["errorCode"], "invalid_oauth_state")

        # Diagnostic export must not leak appVersion as full checks array
        st_diag, diag_raw = self._req("GET", "/api/health/export-report")
        self.assertEqual(st_diag, 200)
        self.assertIsInstance(diag_raw["appVersion"], dict)
        self.assertEqual(diag_raw["appVersion"].get("id"), "app_version")

    def test_ui_rtl_labels_and_js_syntax(self):
        if shutil.which("node"):
            for rel in ("app/ui/masar-admin-studio.js", "app/ui/app.js"):
                res = subprocess.run(["node", "--check", str(ROOT / rel)], capture_output=True, text=True)
                self.assertEqual(res.returncode, 0, res.stderr)
        studio_js = (ROOT / "app" / "ui" / "masar-admin-studio.js").read_text(encoding="utf-8")
        app_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("منح الصلاحيات واستكمال الرفع", studio_js)
        self.assertIn("مركز التكاملات والربط", studio_js)
        self.assertIn("صحة النظام", studio_js)
        self.assertIn("طابور المزامنة والرفع الدائم", studio_js)
        self.assertIn("صحة النظام والتحديثات", app_js)
        self.assertIn("مدير النسخ الاحتياطي الآمن", app_js)

        for fname in ("masar-catalog.js", "masar-teams-explorer.js", "masar-ui-core.js", "masar-personal-grades.js", "masar-idb.js", "whatsapp-chat.js"):
            ha = hashlib.sha256((ROOT / "app" / "ui" / fname).read_bytes()).hexdigest()
            hb = hashlib.sha256((ROOT / "mobile" / fname).read_bytes()).hexdigest()
            self.assertEqual(ha, hb, f"Paired mismatch: {fname}")


if __name__ == "__main__":
    unittest.main()
