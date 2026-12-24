import datetime
import json
import os
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(r"D:\gemini\Masar")
APP_DIR = ROOT / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import firebase_sync  # noqa: E402
import pdf_schedule_parser  # noqa: E402
import sync_engine  # noqa: E402
import masar_server  # noqa: E402


class TestPackageAFirebaseSync(unittest.TestCase):
    def setUp(self):
        firebase_sync._CACHED_ID_TOKEN.update({"token": "", "expiresAt": 0.0, "refreshToken": ""})
        if hasattr(firebase_sync, "_OVERSIZED_FILE_IDS"):
            firebase_sync._OVERSIZED_FILE_IDS.clear()

    def test_no_infinite_repush_when_original_message_truncated(self):
        now_iso = firebase_sync.utc_now_iso()
        local_db = {
            "settings": {"activeSemesterId": "sem_1", "updatedAt": now_iso},
            "semesters": [{"id": "sem_1", "name": "Fall", "updatedAt": now_iso}],
            "courses": [{"id": "crs_1", "semesterId": "sem_1", "name": "CS101", "updatedAt": now_iso}],
            "tasks": [
                {
                    "id": "t_long",
                    "semesterId": "sem_1",
                    "courseId": "crs_1",
                    "title": "Long post",
                    "type": "assignment",
                    "status": "todo",
                    "originalMessage": "A" * 2500,
                    "studyBlocks": [{"id": "sb1"}],
                    "sentReminderKeys": ["rk1"],
                    "seenHashes": ["h1"],
                    "updatedAt": now_iso,
                }
            ],
            "deletedIds": {},
        }
        snap = firebase_sync.build_cloud_snapshot(local_db)
        self.assertNotIn("studyBlocks", snap["tasks"][0])
        self.assertNotIn("sentReminderKeys", snap["tasks"][0])
        self.assertNotIn("seenHashes", snap["tasks"][0])
        merged, pulled, need_push = firebase_sync.merge_cloud_into_local(local_db, snap)
        self.assertEqual(pulled, 0)
        self.assertFalse(need_push, "Truncated originalMessage or stripped local fields must NOT force infinite re-push")
        self.assertEqual(len(merged["tasks"][0]["originalMessage"]), 2500)

    def test_corrupt_remote_json_aborts_without_overwriting_cloud(self):
        db = {
            "settings": {
                "firebaseConfig": {"apiKey": "k", "projectId": "p"},
                "firebaseUid": "u1",
                "firebaseRefreshToken": "rt1",
                "activeSemesterId": "sem_1",
            },
            "semesters": [{"id": "sem_1", "name": "Fall"}],
            "courses": [],
            "tasks": [{"id": "t1", "title": "Local task"}],
            "deletedIds": {},
            "filesMeta": {},
        }
        corrupt_doc = {"fields": {"payloadJson": {"stringValue": "{corrupted json..."}}}
        with tempfile.TemporaryDirectory() as td, \
             mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok1"), \
             mock.patch.object(firebase_sync, "firestore_get_doc", return_value=corrupt_doc), \
             mock.patch.object(firebase_sync, "firestore_patch_doc") as m_patch:
            res = firebase_sync.perform_bidirectional_sync(db, pathlib.Path(td))
            self.assertFalse(res["ok"], "Corrupt remote payloadJson must abort with ok=False")
            m_patch.assert_not_called()

    def test_401_triggers_forced_token_refresh_and_retries(self):
        db = {
            "settings": {
                "firebaseConfig": {"apiKey": "k", "projectId": "p"},
                "firebaseUid": "u1",
                "firebaseRefreshToken": "rt_old",
                "activeSemesterId": "sem_1",
            },
            "semesters": [{"id": "sem_1", "name": "Fall"}],
            "courses": [],
            "tasks": [],
            "deletedIds": {},
            "filesMeta": {},
        }
        calls = []

        def fake_exchange(api_key, rtok, force=False):
            calls.append(force)
            return "tok_new" if force else "tok_stale"

        get_calls = {"n": 0}

        def fake_get(pid, path, tok):
            get_calls["n"] += 1
            if get_calls["n"] == 1:
                raise RuntimeError("Firestore GET 401: UNAUTHENTICATED")
            return None

        with tempfile.TemporaryDirectory() as td, \
             mock.patch.object(firebase_sync, "exchange_refresh_token", side_effect=fake_exchange), \
             mock.patch.object(firebase_sync, "firestore_get_doc", side_effect=fake_get), \
             mock.patch.object(firebase_sync, "firestore_patch_doc", return_value={}):
            res = firebase_sync.perform_bidirectional_sync(db, pathlib.Path(td))
            self.assertTrue(res["ok"])
            self.assertEqual(calls, [False, True], "Expected forced refresh retry after HTTP 401")

    def test_sync_small_local_files_filters_before_slice_and_skips_oversized_without_read(self):
        with tempfile.TemporaryDirectory() as td:
            fdir = pathlib.Path(td)
            synced = [f"f_old_{i}" for i in range(30)]
            tasks = [{"id": f"t_{i}", "attachments": [{"localFileId": f"f_old_{i}"}]} for i in range(30)]
            files_meta = {fid: {"storedFileName": f"{fid}.pdf", "originalName": f"{fid}.pdf"} for fid in synced}

            small_id = "f_new_small"
            big_id = "f_new_big"
            (fdir / f"{small_id}.pdf").write_bytes(b"%PDF-1.4 small")
            (fdir / f"{big_id}.pdf").write_bytes(b"X" * 700_000)
            tasks.append({"id": "t_small", "attachments": [{"localFileId": small_id}]})
            tasks.append({"id": "t_big", "attachments": [{"localFileId": big_id}]})
            files_meta[small_id] = {"storedFileName": f"{small_id}.pdf", "originalName": "small.pdf", "mimeType": "application/pdf"}
            files_meta[big_id] = {"storedFileName": f"{big_id}.pdf", "originalName": "big.pdf", "mimeType": "application/pdf"}

            db = {"tasks": tasks, "filesMeta": files_meta, "cloudSyncedFileIds": synced}
            orig_read = pathlib.Path.read_bytes

            def guarded_read(self):
                if self.name == f"{big_id}.pdf":
                    raise AssertionError("Oversized file must NOT be read_bytes() before stat size check")
                return orig_read(self)

            uploaded_paths = []
            with mock.patch.object(pathlib.Path, "read_bytes", guarded_read), \
                 mock.patch.object(firebase_sync, "firestore_patch_doc", side_effect=lambda p, path, tok, fields: uploaded_paths.append(path)):
                cnt = firebase_sync.sync_small_local_files("proj", "uid", "tok", db, fdir)
                self.assertEqual(cnt, 1)
                self.assertIn(f"users/uid/files/{small_id}", uploaded_paths)

    def test_deleted_ids_same_length_different_keys_triggers_push(self):
        now_iso = firebase_sync.utc_now_iso()
        local_db = {
            "settings": {"activeSemesterId": "sem_1", "updatedAt": now_iso},
            "semesters": [{"id": "sem_1", "name": "Fall", "updatedAt": now_iso}],
            "courses": [],
            "tasks": [],
            "deletedIds": {"task_A": now_iso},
        }
        cloud_snap = {
            "settings": {"activeSemesterId": "sem_1", "updatedAt": now_iso},
            "semesters": [{"id": "sem_1", "name": "Fall", "updatedAt": now_iso}],
            "courses": [],
            "tasks": [],
            "deletedIds": {"task_B": now_iso},
        }
        merged, _, need_push = firebase_sync.merge_cloud_into_local(local_db, cloud_snap)
        self.assertIn("task_A", merged["deletedIds"])
        self.assertIn("task_B", merged["deletedIds"])
        self.assertTrue(need_push, "Same-length deletedIds with different keys must push merged tombstones")


class TestPackageAServerReliability(unittest.TestCase):
    def test_load_db_preserves_file_on_permission_error(self):
        with tempfile.TemporaryDirectory() as td:
            db_path = pathlib.Path(td) / "masar_db.json"
            original = {"version": 2, "settings": {"activeSemesterId": "sem_1"}, "semesters": [{"id": "sem_1", "name": "KeepMe"}], "courses": [], "tasks": [{"id": "t_keep", "title": "Important"}], "filesMeta": {}}
            db_path.write_text(json.dumps(original), encoding="utf-8")

            with mock.patch.object(masar_server, "DB_PATH", db_path), \
                 mock.patch.object(masar_server, "DATA_DIR", pathlib.Path(td)), \
                 mock.patch.object(pathlib.Path, "read_text", side_effect=PermissionError("AV lock")):
                with self.assertRaises(PermissionError):
                    masar_server.load_db()

            self.assertIn("t_keep", db_path.read_text(encoding="utf-8"), "DB file must NOT be wiped on PermissionError")

    def test_cleanup_orphan_files_keeps_referenced_and_last_pdf(self):
        with tempfile.TemporaryDirectory() as td:
            fdir = pathlib.Path(td)
            old_ts = datetime.datetime.now().timestamp() - 10 * 86400

            for fn in ("f_ref.pdf", "f_last.pdf", "f_orphan_old.pdf", "f_orphan_new.pdf"):
                p = fdir / fn
                p.write_bytes(b"%PDF-1.4 data")
                if fn != "f_orphan_new.pdf":
                    os.utime(p, (old_ts, old_ts))

            db = {
                "settings": {"lastSchedulePdfId": "f_last"},
                "tasks": [{"id": "t1", "attachments": [{"localFileId": "f_ref"}]}],
                "filesMeta": {
                    "f_ref": {"storedFileName": "f_ref.pdf"},
                    "f_last": {"storedFileName": "f_last.pdf"},
                    "f_orphan_old": {"storedFileName": "f_orphan_old.pdf"},
                    "f_orphan_new": {"storedFileName": "f_orphan_new.pdf"},
                },
            }
            res = masar_server.cleanup_orphan_files(db, fdir, max_age_days=7)
            self.assertEqual(res["deletedCount"], 1)
            self.assertTrue((fdir / "f_ref.pdf").exists())
            self.assertTrue((fdir / "f_last.pdf").exists())
            self.assertTrue((fdir / "f_orphan_new.pdf").exists())
            self.assertFalse((fdir / "f_orphan_old.pdf").exists())
            self.assertNotIn("f_orphan_old", db["filesMeta"])

    def test_run_cloud_sync_once_preserves_concurrent_local_write(self):
        orig_db = masar_server.default_db()
        orig_db["settings"].update({
            "firebaseConfig": {"apiKey": "k", "projectId": "p"},
            "firebaseUid": "u1",
            "firebaseRefreshToken": "rt1",
        })
        orig_db["tasks"] = [{"id": "t_old", "title": "Old", "updatedAt": "2026-12-22T10:00:00Z"}]

        def fake_sync(snapshot, fdir):
            with masar_server.DB_LOCK:
                masar_server.DB["tasks"].append({
                    "id": "t_concurrent",
                    "title": "Added during sync",
                    "updatedAt": "2026-12-22T12:00:00Z",
                })
                masar_server.DB_MUTATION_SEQ += 1
            return {
                "ok": True,
                "mergedDb": snapshot,
                "pulled": 0,
                "pushed": True,
                "filesUploaded": 0,
                "syncedAt": "2026-12-22T12:00:01Z",
                "error": "",
            }

        with mock.patch.object(masar_server, "DB", orig_db), \
             mock.patch.object(masar_server, "save_db"), \
             mock.patch.object(firebase_sync, "perform_bidirectional_sync", side_effect=fake_sync):
            masar_server.run_cloud_sync_once()
            task_ids = {t["id"] for t in masar_server.DB["tasks"]}
            self.assertIn("t_concurrent", task_ids, "Concurrent local write during cloud sync must NOT be lost")


class TestPackageAParserAndDates(unittest.TestCase):
    def test_pdf_parser_year_rollover_for_yearless_january_date_in_december(self):
        class FakeDate(datetime.date):
            @classmethod
            def today(cls):
                return cls(2026, 12, 22)

        with mock.patch.object(pdf_schedule_parser.datetime, "date", FakeDate):
            iso, _ = pdf_schedule_parser._parse_date_str("05 Jan")
            self.assertEqual(iso, "2027-01-05")

    def test_corrupt_pdf_returns_error_dict_instead_of_crashing(self):
        res = pdf_schedule_parser.extract_schedule_from_pdf_bytes(b"%PDF-1.7 totally broken bytes", [])
        self.assertFalse(res["ok"])
        self.assertTrue(res.get("error"))

    def test_sync_engine_rejects_score_ratio_and_chapter_range_as_dates(self):
        anchor = datetime.datetime(2026, 12, 22, 12, 0, tzinfo=datetime.timezone.utc)
        d1 = sync_engine.extract_explicit_date_and_time("Quiz grade: 10/10 well done everyone", "assignment", anchor)
        d2 = sync_engine.extract_explicit_date_and_time("Study Chapters 1-4 for practice", "assignment", anchor)
        d3 = sync_engine.extract_explicit_date_and_time("امتحان شابتر 3 يوم 25/12", "exam", anchor)
        d4 = sync_engine.extract_explicit_date_and_time("راجع شابتر 1-4 قبل الامتحان", "assignment", anchor)
        self.assertEqual(d1, "", "Score ratio 10/10 must NOT parse as Oct 10")
        self.assertEqual(d2, "", "Chapter range 1-4 must NOT parse as Apr 1")
        self.assertIn("2026-12-25", d3, "Arabic exam date after شابتر must still parse!")
        self.assertEqual(d4, "", "Arabic chapter range 1-4 must NOT parse as Apr 1")


class TestPackageAStaticClickPaths(unittest.TestCase):
    def test_desktop_preview_local_handled_and_audio_singleton(self):
        js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("case 'previewLocal':", js)
        self.assertNotIn("http://localhost:47821/cloud-login", js)
        self.assertIn("sharedAudioCtx", js)

    def test_mobile_timer_preset_sync_status_blob_revoke_and_cache_preservation(self):
        js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        self.assertIn("timerPresetMins", js)
        self.assertNotIn("const dur = focusSession && focusSession.id === target.id ? remaining() : 25 * 60;", js)
        self.assertIn("revokeObjectURL(activePreviewBlobUrl)", js)
        self.assertIn("ALERTS_CACHE_NAME", js)
        self.assertIn("sharedAudioCtx", js)
        self.assertIn("ignoreSearch", sw)
        self.assertRegex(sw, r"masar-pwa-v(1[2-9]|[2-9]\d)")

    def test_extension_odata_escape_and_magic_bytes_check(self):
        eb = (ROOT / "app" / "extension_builder.py").read_text(encoding="utf-8")
        self.assertIn(".replace(/'/g, \"''\")", eb)
        self.assertIn("text/html", eb)
        self.assertIn("content-length", eb.lower())


if __name__ == "__main__":
    unittest.main()
