#!/usr/bin/env python3
"""Unit & integration tests for Course Catalog, Admin auth, Offline Sync, and Extension v4.1 features."""

import base64
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import catalog_engine as ce
import extension_builder as eb
import firebase_sync as fsync
import masar_server as srv
import release_builder as rb
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class TestCatalogEngineUnit(unittest.TestCase):
    def test_default_catalog_is_empty_and_zero_sample_data(self):
        cat = ce.default_catalog()
        self.assertEqual(cat["version"], 1)
        self.assertEqual(cat["courses"], [])
        norm = ce.normalize_catalog({"version": 0, "courses": []})
        self.assertEqual(norm["courses"], [])
        self.assertEqual(norm["version"], 1)

    def test_normalize_catalog_filters_prototype_keys_and_bad_urls(self):
        raw = {
            "version": 3,
            "courses": [
                {"id": "__proto__", "name": "Evil"},
                {
                    "id": "cat_os",
                    "code": "cs301",
                    "name": "Operating Systems",
                    "color": "not-a-color",
                    "lectures": [
                        {
                            "id": "cat_lec_1",
                            "title": "Lecture 1",
                            "files": [
                                {"name": "ok.pdf", "url": "https://example.com/ok.pdf"},
                                {"name": "local.pdf", "url": "/api/files/f_123456abcdef"},
                                {"name": "bad.pdf", "url": "javascript:alert(1)"},
                            ],
                        }
                    ],
                    "schedule": [
                        {"id": "cat_sch_1", "title": "Midterm", "type": "exam", "dueAt": "2026-12-30T10:00"}
                    ],
                },
            ],
        }
        norm = ce.normalize_catalog(raw)
        self.assertEqual(len(norm["courses"]), 1)
        c = norm["courses"][0]
        self.assertEqual(c["code"], "CS301")
        self.assertTrue(c["color"].startswith("#"))
        urls = [f["url"] for f in c["lectures"][0]["files"]]
        self.assertEqual(urls, ["https://example.com/ok.pdf", "/api/files/f_123456abcdef", ""])

    def test_delta_and_non_destructive_merge(self):
        cat = {
            "version": 2,
            "updatedAt": "2026-12-24T12:00:00Z",
            "courses": [
                {
                    "id": "cat_t1",
                    "code": "EX101",
                    "name": "Test Course",
                    "color": "#7751ce",
                    "icon": "book",
                    "version": 2,
                    "updatedAt": "2026-12-24T12:00:00Z",
                    "lectures": [
                        {
                            "id": "cat_lec_t1",
                            "number": 1,
                            "title": "Week 1",
                            "notes": "Intro",
                            "files": [{"id": "cat_pdf_t1", "name": "w1.pdf", "url": "https://example.com/w1.pdf", "mimeType": "application/pdf", "sizeBytes": 1000}],
                            "updatedAt": "2026-12-24T12:00:00Z",
                        }
                    ],
                    "schedule": [
                        {
                            "id": "cat_sch_t1",
                            "title": "Quiz 1",
                            "type": "quiz",
                            "dueAt": "2026-12-29T10:00",
                            "location": "Room 2",
                            "notes": "",
                            "priority": "high",
                            "updatedAt": "2026-12-24T12:00:00Z",
                        }
                    ],
                }
            ],
        }
        delta = ce.compute_catalog_delta({"cat_t1": 1}, cat, ["cat_t1"])
        self.assertTrue(delta["needsUpdate"])
        self.assertEqual(delta["changedCourseIds"], ["cat_t1"])
        self.assertFalse(ce.compute_catalog_delta({"cat_t1": 2}, cat, ["cat_t1"])["needsUpdate"])

        db = srv.default_db()
        stats = ce.merge_catalog_into_user_state(db, cat, ["cat_t1"])
        self.assertEqual(stats["coursesAdded"], 1)
        self.assertEqual(stats["itemsAdded"], 2)

        # User marks quiz done -> subsequent catalog dueAt update must preserve status='done' & append deadlineHistory
        quiz = next(t for t in db["tasks"] if t.get("catalogItemId") == "cat_sch_t1")
        quiz["status"] = "done"
        quiz["completedAt"] = "2026-12-24T12:05:00Z"
        cat["courses"][0]["schedule"][0]["dueAt"] = "2026-12-31T10:00"
        cat["courses"][0]["version"] = 3
        stats2 = ce.merge_catalog_into_user_state(db, cat, ["cat_t1"])
        self.assertEqual(stats2["itemsAdded"], 0)
        self.assertEqual(quiz["status"], "done")
        self.assertEqual(quiz["completedAt"], "2026-12-24T12:05:00Z")
        self.assertEqual(quiz["dueAt"], "2026-12-31T10:00")
        self.assertEqual(len(quiz["deadlineHistory"]), 1)

    def test_unenroll_removes_course_items_and_reenroll_restores(self):
        cat = ce.normalize_catalog({
            "version": 1,
            "courses": [
                {
                    "id": "cat_1",
                    "code": "CS101",
                    "name": "Course One",
                    "published": True,
                    "lectures": [{"id": "lec_1", "title": "L1", "files": []}],
                    "schedule": [{"id": "sch_1", "title": "Exam 1", "type": "exam", "dueAt": "2026-12-30T10:00"}],
                },
                {
                    "id": "cat_2",
                    "code": "MA102",
                    "name": "Course Two",
                    "published": True,
                    "lectures": [{"id": "lec_2", "title": "L2", "files": []}],
                    "schedule": [{"id": "sch_2", "title": "Quiz 2", "type": "quiz", "dueAt": "2026-12-29T10:00"}],
                },
            ],
        })
        db = srv.default_db()
        db["courses"].append({"id": "crs_manual", "name": "My Manual Course", "semesterId": "sem_current"})
        db["tasks"].append({"id": "tsk_manual", "courseId": "crs_manual", "title": "Personal Task", "type": "assignment"})

        s_in = ce.merge_catalog_into_user_state(db, cat, ["cat_1", "cat_2"])
        self.assertEqual(s_in["coursesAdded"], 2)
        self.assertEqual(s_in["itemsAdded"], 4)

        # Unenroll cat_2 -> removes cat_2 course and all its items, keeps cat_1, manual course, and catalog intact
        s_out = ce.merge_catalog_into_user_state(db, cat, ["cat_1"])
        self.assertEqual(s_out["coursesRemoved"], 1)
        self.assertEqual(s_out["itemsRemoved"], 2)
        remaining_course_ids = {c.get("id") for c in db["courses"]}
        remaining_cat_refs = {c.get("catalogCourseId") for c in db["courses"] if c.get("catalogCourseId")}
        self.assertIn("crs_manual", remaining_course_ids)
        self.assertEqual(remaining_cat_refs, {"cat_1"})
        remaining_task_ids = {t.get("id") for t in db["tasks"]}
        self.assertIn("tsk_manual", remaining_task_ids)
        self.assertFalse(any(t.get("catalogCourseId") == "cat_2" for t in db["tasks"]))
        self.assertTrue(any(k.startswith("tsk_cat_") or k in db["deletedIds"] for k in db["deletedIds"]))
        # Catalog itself stays completely untouched for friends
        self.assertEqual(len(cat["courses"]), 2)

        # Re-enroll cat_2 -> clears tombstones and restores course + items cleanly
        s_re = ce.merge_catalog_into_user_state(db, cat, ["cat_1", "cat_2"])
        self.assertEqual(s_re["coursesAdded"], 1)
        self.assertEqual(s_re["itemsAdded"], 2)
        self.assertTrue(any(c.get("catalogCourseId") == "cat_2" for c in db["courses"]))
        self.assertTrue(any(t.get("catalogItemId") == "lec_2" for t in db["tasks"]))
        self.assertFalse(any(t.get("id") in db["deletedIds"] for t in db["tasks"]))

    def test_import_extension_courses_is_idempotent(self):
        cat = ce.default_catalog()
        incoming = [
            {
                "name": "CS390 - Cloud Computing",
                "lectures": [
                    {
                        "title": "Lecture 1 - Intro",
                        "folder": "Week 1",
                        "files": [{"name": "lec1.pdf", "url": "https://cdn.example.com/lec1.pdf", "sizeBytes": 42000}],
                    }
                ],
            }
        ]
        s1 = ce.import_extension_courses_to_catalog(cat, incoming)
        self.assertEqual(s1["coursesCreated"], 1)
        self.assertEqual(s1["lecturesAdded"], 1)
        self.assertEqual(s1["pdfsAdded"], 1)
        self.assertEqual(cat["version"], 2)

        s2 = ce.import_extension_courses_to_catalog(cat, incoming)
        self.assertEqual(s2["coursesCreated"], 0)
        self.assertEqual(s2["lecturesAdded"], 0)
        self.assertEqual(s2["pdfsAdded"], 0)
        self.assertEqual(cat["version"], 2)

    def test_scrypt_passcode_and_admin_token(self):
        h = ce.hash_admin_passcode("MyPass#2026")
        self.assertTrue(h.startswith("scrypt$"))
        self.assertTrue(ce.verify_admin_passcode("MyPass#2026", h))
        self.assertFalse(ce.verify_admin_passcode("WrongPass", h))

        secret = "test_signing_secret_xyz"
        tok = ce.sign_admin_token(secret, ttl_ms=10_000, now_ms=1_000_000)
        self.assertTrue(ce.verify_admin_token(tok, secret, now_ms=1_005_000))
        self.assertFalse(ce.verify_admin_token(tok, secret, now_ms=1_015_000))
        self.assertFalse(ce.verify_admin_token(tok, "wrong_secret", now_ms=1_005_000))

    def test_release_builder_includes_catalog_engine(self):
        self.assertIn("catalog_engine.py", rb.ALLOWED_APP_PY_FILES)

    def test_sanitize_url_blocks_traversal_and_embedded_credentials(self):
        self.assertEqual(ce._sanitize_url("/api/files/f_abcdef012345"), "/api/files/f_abcdef012345")
        self.assertEqual(ce._sanitize_url("/api/files/../backup/export"), "")
        self.assertEqual(ce._sanitize_url("https://user:pass@example.com/lec.pdf"), "")
        self.assertEqual(ce._sanitize_url("https://example.com/lec.pdf"), "https://example.com/lec.pdf")
        self.assertEqual(srv.sanitize_url("/api/files/f_abcdef012345"), "/api/files/f_abcdef012345")
        self.assertEqual(srv.sanitize_url("/api/files/../backup/export"), "")

    def test_publish_local_courses_respects_flags_and_is_idempotent(self):
        db = srv.default_db()
        db["courses"] = [
            {
                "id": "crs_local_1",
                "semesterId": "sem_current",
                "name": "Databases",
                "code": "CS220",
                "color": "#7751ce",
                "icon": "database",
            }
        ]
        db["tasks"] = [
            {
                "id": "tsk_mat_1",
                "courseId": "crs_local_1",
                "type": "material",
                "title": "Lecture 1 - ER Model",
                "notes": "Slides",
                "attachments": [{"id": "a1", "name": "er.pdf", "localFileId": "f_abcdef012345", "sizeBytes": 5000}],
            },
            {
                "id": "tsk_ex_1",
                "courseId": "crs_local_1",
                "type": "exam",
                "title": "DB Midterm",
                "dueAt": "2026-12-30T10:00",
                "location": "Hall 1",
                "priority": "high",
            },
        ]
        s1 = ce.publish_local_courses_to_catalog(
            db, ["crs_local_1"], include_materials=True, include_schedule=False, published=False
        )
        self.assertEqual(s1["coursesCreated"], 1)
        self.assertEqual(s1["lecturesAdded"], 1)
        self.assertEqual(s1["scheduleAdded"], 0)
        self.assertFalse(db["catalog"]["courses"][0]["published"])

        # Publish again with schedule enabled & live
        s2 = ce.publish_local_courses_to_catalog(
            db, ["crs_local_1"], include_materials=True, include_schedule=True, published=True
        )
        self.assertEqual(s2["coursesCreated"], 0)
        self.assertEqual(s2["lecturesAdded"], 0)
        self.assertEqual(s2["scheduleAdded"], 1)
        self.assertTrue(db["catalog"]["courses"][0]["published"])
        summary = ce.summarize_local_courses_for_catalog(db)
        self.assertEqual(len(summary), 1)
        self.assertTrue(summary[0]["alreadyInCatalog"])
        self.assertTrue(summary[0]["catalogPublished"])

    def test_firebase_sync_round_trips_catalog_without_admin_hash(self):
        loc = srv.default_db()
        loc["settings"]["adminPasscodeHash"] = ce.hash_admin_passcode("secret123")
        loc["catalog"] = {
            "version": 4,
            "updatedAt": "2026-12-24T20:00:00Z",
            "courses": [{"id": "cat_x", "code": "EX1", "name": "Example", "version": 2, "updatedAt": "2026-12-24T20:00:00Z", "lectures": [], "schedule": []}],
        }
        loc["enrolledCourseIds"] = ["cat_x"]
        snap = fsync.build_cloud_snapshot(loc)
        self.assertNotIn("adminPasscodeHash", snap["settings"])
        self.assertEqual(snap["catalog"]["version"], 4)
        self.assertEqual(snap["enrolledCourseIds"], ["cat_x"])

        fresh = srv.default_db()
        fresh["settings"]["updatedAt"] = loc["settings"]["updatedAt"]
        fresh["semesters"] = list(loc["semesters"])
        merged, pulled, need_push = fsync.merge_cloud_into_local(fresh, snap)
        self.assertGreaterEqual(pulled, 2)
        self.assertFalse(need_push)
        self.assertEqual(len(merged["catalog"]["courses"]), 1)
        self.assertEqual(merged["enrolledCourseIds"], ["cat_x"])


class TestCatalogHttpApi(unittest.TestCase, _IsolatedServerMixin):
    def setUp(self):
        self.start_isolated_server()

    def tearDown(self):
        with srv._ADMIN_AUTH_LOCK:
            srv._ADMIN_LOGIN_FAILURES.clear()
        self.stop_isolated_server()

    def _req(self, method: str, path: str, payload=None, headers=None):
        hdrs = {"X-Masar-Session": srv.SESSION_TOKEN} if headers is None else dict(headers)
        status, _resp_hdrs, raw = self.http_req(method, path, body=payload, headers=hdrs)
        return status, json.loads(raw.decode("utf-8"))

    def test_catalog_admin_crud_extension_import_and_redaction(self):
        with srv._ADMIN_AUTH_LOCK:
            srv._ADMIN_LOGIN_FAILURES.clear()

        st, meta = self._req("GET", "/api/catalog/meta")
        self.assertEqual(st, 200)
        self.assertEqual(meta["courseCount"], 0)

        # Cannot create course before admin setup
        st, body = self._req("POST", "/api/catalog/courses", {"name": "Blocked"})
        self.assertEqual(st, 403)
        self.assertTrue(body.get("needsAdminSetup"))

        # Setup admin passcode (12+ chars required in v43)
        st, setup = self._req("POST", "/api/catalog/admin/setup", {"passcode": "AdminPass#2026"})
        self.assertEqual(st, 200)
        adm_tok = setup["token"]
        self.assertTrue(adm_tok.startswith("adm_"))

        # Duplicate setup rejected
        st, _ = self._req("POST", "/api/catalog/admin/setup", {"passcode": "OtherPass#9999"})
        self.assertEqual(st, 409)

        # /api/state never leaks adminPasscodeHash
        st, state_resp = self._req("GET", "/api/state")
        self.assertEqual(st, 200)
        self.assertEqual(state_resp["settings"]["adminPasscodeHash"], "")
        self.assertTrue(state_resp["settings"]["hasAdminPasscode"])

        # Wrong login -> 401; valid login -> 200
        st, _ = self._req("POST", "/api/catalog/admin/login", {"passcode": "nope"})
        self.assertEqual(st, 401)
        st, login = self._req("POST", "/api/catalog/admin/login", {"passcode": "AdminPass#2026"})
        self.assertEqual(st, 200)
        self.assertTrue(login["unlocked"])

        # Create catalog course
        adm_hdr = {"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-Admin-Token": adm_tok}
        st, created = self._req("POST", "/api/catalog/courses", {"code": "EX200", "name": "Algorithms"}, headers=adm_hdr)
        self.assertEqual(st, 200)
        cid = created["course"]["id"]

        # Reject non-PDF disguised as .pdf
        fake_b64 = base64.b64encode(b"NOT_A_PDF").decode("ascii")
        st, _ = self._req(
            "POST",
            f"/api/catalog/courses/{cid}/materials",
            {"kind": "lecture", "title": "Bad", "pdfFileName": "bad.pdf", "pdfBase64": fake_b64},
            headers=adm_hdr,
        )
        self.assertEqual(st, 400)

        # Accept valid %PDF upload
        pdf_b64 = base64.b64encode(b"%PDF-1.4\n%%EOF\n").decode("ascii")
        st, mat = self._req(
            "POST",
            f"/api/catalog/courses/{cid}/materials",
            {"kind": "lecture", "title": "Lec 1", "pdfFileName": "lec1.pdf", "pdfBase64": pdf_b64},
            headers=adm_hdr,
        )
        self.assertEqual(st, 200)
        self.assertTrue(mat["lecture"]["files"][0]["url"].startswith("/api/files/f_"))

        # Enroll & check delta
        st, enr = self._req("POST", "/api/catalog/enroll", {"enrolledCourseIds": [cid]})
        self.assertEqual(st, 200)
        self.assertEqual(enr["stats"]["coursesAdded"], 1)
        st, delta = self._req("POST", "/api/catalog/delta", {"courseVersions": {cid: 1}, "enrolledCourseIds": [cid]})
        self.assertEqual(st, 200)
        self.assertTrue(delta["needsUpdate"])

        # Extension import auth matrix (no Origin/session, only syncToken + admin passcode)
        sync_tok = srv.DB["settings"]["syncToken"]
        st, _ = self._req(
            "POST",
            "/api/catalog/import-from-extension",
            {"courses": [{"name": "AI101"}]},
            headers={"Authorization": "Bearer wrong_token", "X-Masar-Admin-Passcode": "AdminPass#2026"},
        )
        self.assertEqual(st, 401)
        st, _ = self._req(
            "POST",
            "/api/catalog/import-from-extension",
            {"courses": [{"name": "AI101"}]},
            headers={"Authorization": f"Bearer {sync_tok}", "X-Masar-Admin-Passcode": "wrong"},
        )
        self.assertEqual(st, 401)
        st, imp = self._req(
            "POST",
            "/api/catalog/import-from-extension",
            {"courses": [{"name": "AI101 - Intro", "lectures": [{"title": "L1", "files": [{"name": "l1.pdf", "url": "https://example.com/l1.pdf"}]}]}]},
            headers={"Authorization": f"Bearer {sync_tok}", "X-Masar-Admin-Passcode": "AdminPass#2026"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(imp["stats"]["coursesCreated"], 1)

        # GET /api/catalog requires session OR Bearer syncToken
        st, _ = self._req("GET", "/api/catalog", headers={})
        self.assertEqual(st, 401)
        st, _ = self._req("GET", "/api/catalog", headers={"Authorization": "Bearer wrong_token"})
        self.assertEqual(st, 401)
        st, cat_sync = self._req("GET", "/api/catalog", headers={"Authorization": f"Bearer {sync_tok}"})
        self.assertEqual(st, 200)
        self.assertTrue(cat_sync["ok"])

        # Delete course
        st, _ = self._req("POST", f"/api/catalog/courses/{cid}/delete", {}, headers=adm_hdr)
        self.assertEqual(st, 200)
        st, _ = self._req("POST", f"/api/catalog/courses/{cid}/delete", {}, headers=adm_hdr)
        self.assertEqual(st, 404)

    def test_admin_login_rate_limiting_returns_429(self):
        st, _ = self._req("POST", "/api/catalog/admin/setup", {"passcode": "LimitPass#2026"})
        self.assertEqual(st, 200)
        for _ in range(10):
            st, _ = self._req("POST", "/api/catalog/admin/login", {"passcode": "wrong"})
            self.assertIn(st, (401, 429))
        st, _ = self._req("POST", "/api/catalog/admin/login", {"passcode": "LimitPass#2026"})
        self.assertEqual(st, 429)

    def test_header_passcode_rate_limiting_and_backup_preserves_admin_hash(self):
        st, _ = self._req("POST", "/api/catalog/admin/setup", {"passcode": "short"})
        self.assertEqual(st, 400)
        st, _ = self._req("POST", "/api/catalog/admin/setup", {"passcode": "StrongPass#99"})
        self.assertEqual(st, 200)
        orig_hash = srv.DB["settings"]["adminPasscodeHash"]
        self.assertTrue(orig_hash.startswith("scrypt$"))

        # Importing a redacted backup (empty adminPasscodeHash) must preserve existing hash
        st, _ = self._req("POST", "/api/backup/import", {"data": {"settings": {"adminPasscodeHash": ""}, "semesters": [], "courses": [], "tasks": []}})
        self.assertEqual(st, 200)
        self.assertEqual(srv.DB["settings"]["adminPasscodeHash"], orig_hash)

        # Even a crafted hash in backup must not overwrite an existing admin hash
        st, _ = self._req("POST", "/api/backup/import", {"data": {"settings": {"adminPasscodeHash": "scrypt$0000000000000000$" + "a" * 64}, "semesters": [], "courses": [], "tasks": []}})
        self.assertEqual(st, 200)
        self.assertEqual(srv.DB["settings"]["adminPasscodeHash"], orig_hash)

        # Header passcode brute-force must be rate-limited (429 after backoff/limit)
        for _ in range(10):
            st, _ = self._req(
                "POST",
                "/api/catalog/courses",
                {"name": "Blocked"},
                headers={"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-Admin-Passcode": "wrongpass1"},
            )
            self.assertIn(st, (401, 429))
        st, _ = self._req(
            "POST",
            "/api/catalog/courses",
            {"name": "Blocked"},
            headers={"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-Admin-Passcode": "StrongPass#99"},
        )
        self.assertEqual(st, 429)

    def test_admin_credentials_username_and_strong_password_change(self):
        st, setup = self._req("POST", "/api/catalog/admin/setup", {"passcode": "VeryLongInitialPass#2027"})
        self.assertEqual(st, 200, setup)
        tok = setup["token"]
        adm_hdr = {"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-Admin-Token": tok}

        # Wrong current password rejected
        st, _ = self._req(
            "POST",
            "/api/catalog/admin/credentials",
            {"currentPasscode": "WrongPass", "newUsername": "admin1", "newPasscode": "NewStrong#9876"},
            headers=adm_hdr,
        )
        self.assertEqual(st, 401)

        # Too-short (< 12 chars) new password rejected
        st, _ = self._req(
            "POST",
            "/api/catalog/admin/credentials",
            {"currentPasscode": "VeryLongInitialPass#2027", "newUsername": "admin1", "newPasscode": "Short#12345"},
            headers=adm_hdr,
        )
        self.assertEqual(st, 400)

        # Update username + strong 12+ char password succeeds and rotates old token
        st, upd = self._req(
            "POST",
            "/api/catalog/admin/credentials",
            {"currentPasscode": "VeryLongInitialPass#2027", "newUsername": "admin_user", "newPasscode": "RotatedPass#2027!", "syncCloudAdmin": False},
            headers=adm_hdr,
        )
        self.assertEqual(st, 200, upd)
        self.assertEqual(upd["adminUsername"], "admin_user")
        self.assertTrue(upd["hasUsername"])
        self.assertTrue(upd.get("sessionsRotated"))

        # Old token must be rejected after rotation
        st, _ = self._req("GET", "/api/catalog/admin/status", headers=adm_hdr)
        self.assertEqual(st, 200)
        # Check unlocked flag is False with old token
        self.assertFalse(_["unlocked"])

        # Login without username or with wrong username fails with identical error message
        st, err1 = self._req("POST", "/api/catalog/admin/login", {"passcode": "RotatedPass#2027!"})
        self.assertEqual(st, 401)
        st, err2 = self._req("POST", "/api/catalog/admin/login", {"username": "other_user", "passcode": "RotatedPass#2027!"})
        self.assertEqual(st, 401)
        self.assertEqual(err1["error"], err2["error"])

        # Login with correct username (case-insensitive) + new 12+ char password succeeds
        st, ok_log = self._req("POST", "/api/catalog/admin/login", {"username": "Admin_User", "passcode": "RotatedPass#2027!"})
        self.assertEqual(st, 200, ok_log)
        self.assertTrue(ok_log["unlocked"])

    def test_extension_import_dedups_identical_base64_pdf_and_reports_rejects(self):
        import base64
        st, _ = self._req("POST", "/api/catalog/admin/setup", {"passcode": "DedupPass#999"})
        self.assertEqual(st, 200)
        sync_tok = srv.DB["settings"]["syncToken"]
        pdf_b64 = base64.b64encode(b"%PDF-1.4\n%dedup\n%%EOF\n").decode("ascii")
        bad_b64 = base64.b64encode(b"NOT_A_PDF").decode("ascii")
        payload = {
            "courses": [
                {
                    "name": "CS404 - Compilers",
                    "lectures": [
                        {
                            "title": "L1",
                            "files": [
                                {"name": "l1.pdf", "base64Data": pdf_b64},
                                {"name": "bad.pdf", "base64Data": bad_b64, "url": "https://evil.example/fallback.pdf"},
                            ],
                        }
                    ],
                }
            ]
        }
        hdrs = {"Authorization": f"Bearer {sync_tok}", "X-Masar-Admin-Passcode": "DedupPass#999"}
        st, r1 = self._req("POST", "/api/catalog/import-from-extension", payload, headers=hdrs)
        self.assertEqual(st, 200)
        self.assertEqual(r1["stats"]["pdfsAdded"], 1)
        self.assertEqual(len(r1["rejectedUploads"]), 1)
        v1 = r1["catalogVersion"]
        files_count_1 = len(srv.DB["filesMeta"])

        st, r2 = self._req("POST", "/api/catalog/import-from-extension", payload, headers=hdrs)
        self.assertEqual(st, 200)
        self.assertEqual(r2["stats"]["pdfsAdded"], 0)
        self.assertEqual(r2["catalogVersion"], v1)
        self.assertEqual(len(srv.DB["filesMeta"]), files_count_1)

    def test_local_sources_publish_from_local_and_visibility_api(self):
        st, setup = self._req("POST", "/api/catalog/admin/setup", {"passcode": "VisPass#2026!"})
        self.assertEqual(st, 200)
        adm_tok = setup["token"]
        adm_hdr = {"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-Admin-Token": adm_tok}
        sync_tok = srv.DB["settings"]["syncToken"]

        # Seed a local course & material in isolated DB
        with srv.DB_LOCK:
            srv.DB["courses"].append({"id": "crs_u1", "semesterId": "sem_current", "name": "Networks", "code": "CS330", "color": "#2563eb"})
            srv.DB["tasks"].append({"id": "tsk_u1", "courseId": "crs_u1", "type": "material", "title": "OSI Model", "attachments": []})

        st, srcs = self._req("GET", "/api/catalog/local-sources", headers=adm_hdr)
        self.assertEqual(st, 200)
        self.assertEqual(len(srcs["courses"]), 1)

        # Publish as DB-only draft
        st, pub = self._req(
            "POST",
            "/api/catalog/publish-from-local",
            {"courseIds": ["crs_u1"], "includeMaterials": True, "includeSchedule": True, "published": False},
            headers=adm_hdr,
        )
        self.assertEqual(st, 200)
        self.assertEqual(pub["stats"]["coursesCreated"], 1)
        cid = srv.DB["catalog"]["courses"][0]["id"]

        # Student session cannot see draft; admin token and syncToken (for extension diff) can
        st, stu_cat = self._req("GET", "/api/catalog")
        self.assertEqual(st, 200)
        self.assertEqual(len(stu_cat["courses"]), 0)
        st, adm_cat = self._req("GET", "/api/catalog", headers=adm_hdr)
        self.assertEqual(st, 200)
        self.assertEqual(len(adm_cat["courses"]), 1)
        st, ext_cat = self._req("GET", "/api/catalog", headers={"Authorization": f"Bearer {sync_tok}"})
        self.assertEqual(st, 200)
        self.assertEqual(len(ext_cat["courses"]), 1)

        # Toggle visibility to published -> student now sees it
        st, vis = self._req("POST", f"/api/catalog/courses/{cid}/visibility", {"published": True}, headers=adm_hdr)
        self.assertEqual(st, 200)
        self.assertTrue(vis["course"]["published"])
        st, stu_cat2 = self._req("GET", "/api/catalog")
        self.assertEqual(st, 200)
        self.assertEqual(len(stu_cat2["courses"]), 1)

        # Extension import with defaultPublished=False creates draft course
        st, _ = self._req(
            "POST",
            "/api/catalog/import-from-extension",
            {"defaultPublished": False, "courses": [{"name": "CS999 - Extra", "lectures": [{"title": "Intro", "files": []}]}]},
            headers={"Authorization": f"Bearer {sync_tok}", "X-Masar-Admin-Passcode": "VisPass#2026!"},
        )
        self.assertEqual(st, 200)
        extra = next(c for c in srv.DB["catalog"]["courses"] if c["code"] == "CS999")
        self.assertFalse(extra["published"])


class TestExtensionCatalogUpgrades(unittest.TestCase):
    def test_extension_builder_and_generated_js_valid(self):
        files = eb.build_extension_files("http://127.0.0.1:47821", "msr_test", [])
        self.assertIn("MASAR_PUBLISH_CATALOG", files["background.js"])
        self.assertIn("isAuthorizedPopupSender", files["background.js"])
        self.assertIn("if (cfg.syncToken && isAllowedLocalAppUrl(targetBase))", files["background.js"])
        self.assertIn("delete safeCfg.adminPasscode", files["background.js"])
        self.assertIn("publishAllCatalogBtn", files["popup.html"])
        self.assertIn("catalogUrl", files["popup.html"])
        self.assertIn("adminPasscode", files["popup.html"])
        self.assertIn("catalogDraftOnly", files["popup.html"])
        self.assertIn("catalogCourses", files["background.js"])
        self.assertIn("defaultPublished", files["background.js"])
        self.assertIn("catalogSet", files["popup.js"])
        self.assertIn("teams-scanners.js", files)
        self.assertIn("restValueUrl", files["teams-scanners.js"])
        self.assertIn("history.pushState", files["teams-content.js"])
        self.assertIn("restValueUrl", files["teams-content.js"])

        if not shutil.which("node"):
            self.skipTest("node not installed")
        for fname in (
            "background.js",
            "popup.js",
            "teams-scanners.js",
            "teams-content.js",
            "teams-net-hook.js",
            "whatsapp-content.js",
            "whatsapp-blob-hook.js",
        ):
            res = subprocess.run(
                ["node", "--check", str(ROOT / "extension" / fname)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(res.returncode, 0, f"node --check failed for extension/{fname}: {res.stderr}")

    def test_extension_teams_cloud_microsoft_fixes(self):
        files = eb.build_extension_files("http://127.0.0.1:47821", "msr_test", [])
        popup_js = files["popup.js"]
        bg_js = files["background.js"]
        scanners_js = files["teams-scanners.js"]
        content_js = files["teams-content.js"]

        # Step 2 auto-switches to Posts tab before scanning
        posts_handler_idx = popup_js.index("scanOpenPostsBtn.addEventListener")
        shared_handler_idx = popup_js.index("scanOpenSharedBtn.addEventListener")
        self.assertIn("ensurePostsTabSelectedOnly", popup_js[posts_handler_idx:shared_handler_idx])
        self.assertIn("لم تُرصد منشورات أكاديمية", popup_js[posts_handler_idx:shared_handler_idx])

        # Step 3 open-channel scan runs as resilient background job
        self.assertIn("startBackgroundJob('scan_shared_open', false)", popup_js[shared_handler_idx:])
        self.assertIn("kind === 'scan_shared_open'", bg_js)
        self.assertIn("kind !== 'scan_shared_open'", bg_js)
        self.assertIn("ensureSharedTabOpen, args: [false]", bg_js)

        # Modern teams.cloud.microsoft / Fluent UI v9 Shared listview & isolated-world SP resolution
        self.assertIn("onedrive.cloud.microsoft", scanners_js)
        self.assertIn("performance.getEntriesByType('resource')", scanners_js)
        self.assertIn("GetFolderByServerRelativeUrl", scanners_js)
        self.assertIn("isSpHost", scanners_js)
        self.assertIn("resp.status === 400 || resp.status === 404 || resp.status === 501", scanners_js)
        self.assertIn("node.parentElement.closest(postSelectorStr)", scanners_js)
        self.assertIn('[role="rowheader"]', scanners_js)
        self.assertIn("LinkFilename", scanners_js)

        # Explicit Microsoft hosts allowed in PDF fetch allowlist (no wildcard *.cloud.microsoft)
        self.assertIn("h === 'onedrive.cloud.microsoft'", bg_js)
        self.assertNotIn("h.endsWith('.cloud.microsoft')", bg_js)
        self.assertIn("h === 'onedrive.cloud.microsoft'", content_js)
        self.assertNotIn("h.endsWith('.cloud.microsoft')", content_js)
        self.assertIn('[role="rowheader"]', content_js)
        self.assertIn("LinkFilename", content_js)


if __name__ == "__main__":
    unittest.main()
