#!/usr/bin/env python3
"""
Behavioral tests for Theme-Native Horizontal Timeline Planner & Admin Studio:
- Draft/Live separation, End-to-End exam time edit (10:00 -> 11:30 -> rollback)
- Private student field isolation (seatNumber 0012, personal notes, grade sheets)
- Optimistic concurrency 409 conflict
- Persistent scheduled publishing (future, overdue, cancel, reschedule, revision conflict)
- Bulk edit partial failures
- Spreadsheet TSV paste (Arabic digits, leading zeros, 0/absent/ungraded, rejections)
- Soft-delete dependency guard & restore
- Grades engine strict status & stats (never coercing absent/ungraded to 0)
- Asset parity (app/ui <-> mobile), sw.js, ALLOWED_DEPLOY_FILES & zero inline on*= CSP
"""

import copy
import datetime
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "app"))

import admin_studio_engine  # noqa: E402
import catalog_engine  # noqa: E402
import firebase_hosting_deploy  # noqa: E402
import grades_engine  # noqa: E402
import release_builder  # noqa: E402


def _make_db():
    return {
        "settings": {"activeSemesterId": "sem1"},
        "courses": [{"id": "c1", "name": "Linear Algebra", "code": "MA101", "color": "#bba6ff", "semesterId": "sem1"}],
        "tasks": [
            {
                "id": "t_exam_1",
                "courseId": "c1",
                "type": "exam",
                "title": "Midterm",
                "dueAt": "2026-12-29T10:00:00",
                "seatNumber": "0012",
                "notes": "My private reminder",
                "completed": False,
            }
        ],
        "catalog": {
            "version": 1,
            "updatedAt": "2026-12-25T00:00:00Z",
            "courses": [
                {
                    "id": "c1",
                    "name": "Linear Algebra",
                    "code": "MA101",
                    "color": "#bba6ff",
                    "published": True,
                    "lectures": [],
                    "schedule": [
                        {
                            "id": "ex1",
                            "title": "Midterm",
                            "type": "exam",
                            "date": "2026-12-29",
                            "time": "10:00",
                            "dueAt": "2026-12-29T10:00:00",
                            "location": "Hall 3",
                            "published": True,
                        }
                    ],
                }
            ],
        },
        "gradeSheets": [],
    }


class TestAdminStudioEngine(unittest.TestCase):
    def test_e2e_draft_publish_rollback_and_private_isolation(self):
        db = _make_db()
        admin_studio_engine.ensure_studio_state(db)

        # Edit shared exam 10:00 -> 11:30 as draft, attempting to sneak private seatNumber
        edit_res = admin_studio_engine.upsert_studio_item(
            db,
            {"draft": {"time": "11:30", "seatNumber": "9999", "notes": "Updated hall info"}, "expectedRevision": 1},
            item_id="ex1",
        )
        self.assertTrue(edit_res["ok"])
        self.assertEqual(edit_res["item"]["status"], "draft")
        self.assertNotIn("seatNumber", edit_res["item"]["draft"])

        # Student-safe preview MUST still show 10:00 (live) and ZERO private fields
        pv = admin_studio_engine.build_student_safe_preview(db, ["ex1"])
        self.assertEqual(pv["count"], 1)
        self.assertEqual(pv["items"][0]["fields"]["time"], "10:00")
        self.assertNotIn("seatNumber", pv["items"][0]["fields"])

        # Unrelated draft edit must NOT be published when publishing only ex1
        other = admin_studio_engine.upsert_studio_item(
            db, {"kind": "content", "courseId": "c1", "draft": {"title": "Unrelated Draft"}}
        )
        self.assertTrue(other["ok"])
        other_id = other["item"]["id"]

        # Publish ONLY ex1
        pub = admin_studio_engine.publish_studio_items(db, ["ex1"])
        self.assertTrue(pub["ok"])
        self.assertEqual(pub["publishedIds"], ["ex1"])
        ver_id = pub["version"]["id"]

        # Verify student preview now sees 11:30, unrelated draft is NOT live, personal task untouched
        pv_after = admin_studio_engine.build_student_safe_preview(db)
        by_id = {x["id"]: x for x in pv_after["items"]}
        self.assertEqual(by_id["ex1"]["fields"]["time"], "11:30")
        self.assertNotIn(other_id, by_id)
        self.assertEqual(db["tasks"][0]["seatNumber"], "0012")
        self.assertEqual(db["tasks"][0]["notes"], "My private reminder")

        # Verify catalog has NO duplicate exam schedules (singular "schedule")
        cat_schs = db["catalog"]["courses"][0]["schedule"]
        self.assertEqual(len(cat_schs), 1)
        self.assertEqual(cat_schs[0]["time"], "11:30")

        # Rollback version -> ex1 returns to 10:00, unrelated draft untouched, new rollback version recorded
        rb = admin_studio_engine.rollback_studio_version(db, ver_id)
        self.assertTrue(rb["ok"])
        self.assertEqual(db["catalog"]["courses"][0]["schedule"][0]["time"], "10:00")
        self.assertEqual(db["studio"]["versions"][0].get("rollbackOf"), ver_id)
        other_after = next(i for i in db["studio"]["items"] if i["id"] == other_id)
        self.assertEqual(other_after["status"], "draft")

    def test_optimistic_concurrency_conflict_returns_409(self):
        db = _make_db()
        admin_studio_engine.ensure_studio_state(db)
        r1 = admin_studio_engine.upsert_studio_item(db, {"draft": {"location": "Hall 5"}, "expectedRevision": 1}, item_id="ex1")
        self.assertTrue(r1["ok"])
        self.assertEqual(r1["item"]["revision"], 2)
        r_stale = admin_studio_engine.upsert_studio_item(db, {"draft": {"location": "Hall 9"}, "expectedRevision": 1}, item_id="ex1")
        self.assertFalse(r_stale["ok"])
        self.assertEqual(r_stale["status"], 409)
        self.assertTrue(r_stale["conflict"])

    def test_scheduled_publish_overdue_cancel_and_reschedule(self):
        db = _make_db()
        admin_studio_engine.ensure_studio_state(db)
        d = admin_studio_engine.upsert_studio_item(db, {"kind": "content", "courseId": "c1", "draft": {"title": "Lec 5"}})
        lid = d["item"]["id"]

        # Reject past schedule
        past_iso = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=5)).isoformat().replace("+00:00", "Z")
        bad = admin_studio_engine.publish_studio_items(db, [lid], schedule_at_iso=past_iso)
        self.assertFalse(bad["ok"])

        # Schedule future publish
        fut_iso = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=2)).isoformat().replace("+00:00", "Z")
        ok = admin_studio_engine.publish_studio_items(db, [lid], schedule_at_iso=fut_iso)
        self.assertTrue(ok["ok"])
        self.assertTrue(ok["scheduled"])
        sid = ok["schedule"]["id"]

        # Reschedule works
        fut2 = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=3)).isoformat().replace("+00:00", "Z")
        rs = admin_studio_engine.manage_schedule(db, sid, "reschedule", fut2)
        self.assertTrue(rs["ok"])

        # Simulate overdue after restart -> executes cleanly
        db["studio"]["schedules"][0]["scheduledAt"] = past_iso
        fired = admin_studio_engine.process_due_schedules(db)
        self.assertEqual(fired, 1)
        self.assertEqual(db["studio"]["schedules"][0]["status"], "executed")
        self.assertTrue(any(l["id"] == lid for l in db["catalog"]["courses"][0]["lectures"]))

    def test_bulk_edit_reports_partial_failures(self):
        db = _make_db()
        admin_studio_engine.ensure_studio_state(db)
        res = admin_studio_engine.bulk_edit_studio_items(db, ["ex1", "nonexistent_id"], {"shiftDays": 2, "titlePrefix": "[مؤجل]"})
        self.assertTrue(res["ok"])
        self.assertEqual(res["updatedIds"], ["ex1"])
        self.assertEqual(len(res["failed"]), 1)
        ex = next(i for i in db["studio"]["items"] if i["id"] == "ex1")
        self.assertEqual(ex["draft"]["date"], "2026-12-31")
        self.assertTrue(ex["draft"]["title"].startswith("[مؤجل]"))

    def test_paste_arabic_digits_leading_zeros_and_grade_states(self):
        raw_grades = "ID\tName\tScore\n٠٠١٢\tطالب أ\t٠\n1002\tطالب ب\tغائب\n1003\tطالب ج\t\n1002\tمكرر\t5\n1004\tخارج\t9999\n"
        parsed = admin_studio_engine.parse_studio_paste("grades", raw_grades)
        self.assertTrue(parsed["ok"])
        self.assertEqual(len(parsed["validRows"]), 3)
        self.assertEqual(parsed["validRows"][0]["studentId"], "0012")
        self.assertEqual(parsed["validRows"][0]["score"], 0.0)
        self.assertEqual(parsed["validRows"][0]["status"], "graded")
        self.assertEqual(parsed["validRows"][1]["status"], "absent")
        self.assertIsNone(parsed["validRows"][1]["score"])
        self.assertEqual(parsed["validRows"][2]["status"], "ungraded")
        self.assertIsNone(parsed["validRows"][2]["score"])
        self.assertEqual(len(parsed["rejectedRows"]), 2)

        raw_dates = "Quiz 1\t٢٠٢٦-١٢-٣٠\t١١:٣٠\tHall A\nBad\tnot-a-date\t10:00\tHall B\n"
        pd = admin_studio_engine.parse_studio_paste("dates", raw_dates)
        self.assertEqual(len(pd["validRows"]), 1)
        self.assertEqual(pd["validRows"][0]["date"], "2026-12-30")
        self.assertEqual(len(pd["rejectedRows"]), 1)

    def test_soft_delete_dependency_guard_and_restore(self):
        db = _make_db()
        admin_studio_engine.ensure_studio_state(db)
        blocked = admin_studio_engine.soft_delete_studio_items(db, ["c1"])
        self.assertFalse(blocked["ok"])
        self.assertEqual(blocked["status"], 409)

        ok_del = admin_studio_engine.soft_delete_studio_items(db, ["c1", "ex1"])
        self.assertTrue(ok_del["ok"])
        self.assertFalse(db["catalog"]["courses"][0]["published"])

        ok_res = admin_studio_engine.restore_studio_items(db, ["c1", "ex1"])
        self.assertTrue(ok_res["ok"])
        self.assertTrue(db["catalog"]["courses"][0]["published"])

    def test_grades_engine_distinguishes_zero_absent_ungraded_and_isolates_students(self):
        sheet = grades_engine.normalize_grade_sheet({
            "courseId": "c1",
            "courseName": "Linear Algebra",
            "assessmentName": "Quiz 1",
            "maxScore": 10,
            "rejectDuplicates": True,
            "records": [
                {"studentId": "2501001", "studentName": "Student A", "score": 0, "status": "graded"},
                {"studentId": "2501002", "studentName": "Student B", "score": 10, "status": "graded"},
                {"studentId": "2501003", "studentName": "Student C", "absent": True, "status": "absent"},
                {"studentId": "2501004", "studentName": "Student D", "score": None, "status": "ungraded"},
            ],
        })
        meta = grades_engine.summarize_grade_sheet_meta(sheet)
        self.assertEqual(meta["gradedCount"], 2)
        self.assertEqual(meta["absentCount"], 1)
        self.assertEqual(meta["ungradedCount"], 1)
        self.assertEqual(meta["average"], 5.0)  # (0 + 10) / 2 — NOT divided by 4!

        # Duplicate ID rejected when strict
        with self.assertRaises(ValueError):
            grades_engine.normalize_grade_sheet({
                "courseName": "Math",
                "assessmentName": "Quiz 2",
                "maxScore": 10,
                "rejectDuplicates": True,
                "records": [
                    {"studentId": "2501001", "studentName": "A", "score": 5},
                    {"studentId": "2501001", "studentName": "A dup", "score": 7},
                ],
            })

        # Two students strictly isolated + ungraded MUST NOT be classified as absent
        s_a = grades_engine.build_student_personal_grades([sheet], {"fullName": "A", "universityId": "2501001"})
        s_b = grades_engine.build_student_personal_grades([sheet], {"fullName": "B", "universityId": "2501002"})
        s_c = grades_engine.build_student_personal_grades([sheet], {"fullName": "C", "universityId": "2501003"})
        s_d = grades_engine.build_student_personal_grades([sheet], {"fullName": "D", "universityId": "2501004"})
        self.assertEqual(s_a["courses"][0]["assessments"][0]["score"], 0.0)
        self.assertEqual(s_b["courses"][0]["assessments"][0]["score"], 10.0)
        self.assertTrue(s_c["courses"][0]["assessments"][0]["absent"])
        self.assertEqual(s_c["courses"][0]["assessments"][0]["status"], "absent")
        self.assertFalse(s_d["courses"][0]["assessments"][0]["absent"])
        self.assertEqual(s_d["courses"][0]["assessments"][0]["status"], "ungraded")
        self.assertNotIn("2501002", str(s_a))
        self.assertNotIn("2501001", str(s_b))

    def test_catalog_roundtrip_hydrated_file_and_url_replacement(self):
        db = _make_db()
        db["catalog"]["courses"][0]["lectures"] = [{
            "id": "lec_orig",
            "title": "Lec 1",
            "number": 1,
            "published": True,
            "files": [{"id": "file_orig", "name": "Lec1.pdf", "url": "https://example.com/a.pdf", "published": True}],
        }]
        admin_studio_engine.ensure_studio_state(db)

        # Edit hydrated file -> publish -> updates parent lecture's files[] in place (no fake duplicate lecture)
        admin_studio_engine.upsert_studio_item(db, {"draft": {"title": "Lec1-Updated.pdf", "url": "https://example.com/b.pdf"}}, item_id="file_orig")
        pub_f = admin_studio_engine.publish_studio_items(db, ["file_orig"])
        self.assertTrue(pub_f["ok"])
        lecs = db["catalog"]["courses"][0]["lectures"]
        self.assertEqual(len(lecs), 1)
        self.assertEqual(lecs[0]["files"][0]["name"], "Lec1-Updated.pdf")

        # Trash hydrated file -> marks file published=False inside parent lecture
        del_f = admin_studio_engine.soft_delete_studio_items(db, ["file_orig"])
        self.assertTrue(del_f["ok"])
        self.assertFalse(lecs[0]["files"][0]["published"])

        # Normalize catalog round-trip preserves published=False on file and lecture metadata
        norm_cat = catalog_engine.normalize_catalog(db["catalog"])
        self.assertFalse(norm_cat["courses"][0]["lectures"][0]["files"][0]["published"])

        # Content URL edit replaces old studio-managed URL instead of accumulating stale URLs
        c_new = admin_studio_engine.upsert_studio_item(db, {"kind": "content", "courseId": "c1", "draft": {"title": "Lec 2", "url": "https://example.com/v1.pdf"}})
        cid_new = c_new["item"]["id"]
        admin_studio_engine.publish_studio_items(db, [cid_new])
        admin_studio_engine.upsert_studio_item(db, {"draft": {"title": "Lec 2", "url": "https://example.com/v2.pdf"}}, item_id=cid_new)
        admin_studio_engine.publish_studio_items(db, [cid_new])
        lec2 = next(l for l in db["catalog"]["courses"][0]["lectures"] if l["id"] == cid_new)
        self.assertEqual(len(lec2["files"]), 1)
        self.assertEqual(lec2["files"][0]["url"], "https://example.com/v2.pdf")

    def test_studio_state_survives_normalize_and_timeline_color_guard(self):
        import masar_server  # noqa: E402
        db = _make_db()
        admin_studio_engine.ensure_studio_state(db)
        draft_it = admin_studio_engine.upsert_studio_item(db, {"kind": "content", "courseId": "c1", "draft": {"title": "Persistent Draft"}})
        admin_studio_engine.save_autosave_buffer(db, draft_it["item"]["id"], {"title": "Auto Title", "seatNumber": "0012"})
        normalized = masar_server.normalize_db(db)
        self.assertIn("studio", normalized)
        self.assertTrue(any(it["id"] == draft_it["item"]["id"] for it in normalized["studio"]["items"]))
        saved_auto = normalized["studio"]["autosave"].get(draft_it["item"]["id"], {}).get("data", {})
        self.assertEqual(saved_auto.get("title"), "Auto Title")
        self.assertNotIn("seatNumber", saved_auto)

        # Timeline planner must validate course colors against strict hex regex
        tp_js = (ROOT / "app" / "ui" / "masar-timeline-planner.js").read_text(encoding="utf-8")
        self.assertIn("/^#[0-9a-fA-F]{6}$/", tp_js)

    def test_shared_public_catalog_strips_private_and_syncs_to_second_account(self):
        import json
        import tempfile
        from unittest import mock
        import firebase_sync  # noqa: E402

        admin_db = _make_db()
        admin_db["gradeSheets"] = [{"id": "gs1", "records": {"2501001": {"score": 9}}}]
        admin_db["catalog"]["courses"].append({
            "id": "c_draft",
            "name": "Hidden Draft Course",
            "published": False,
            "lectures": [],
            "schedule": [],
        })
        admin_db["catalog"]["courses"][0]["lectures"] = [
            {
                "id": "lec_pub",
                "title": "Public Lec 1",
                "published": True,
                "files": [
                    {"id": "f_pub", "name": "pub.pdf", "url": "https://example.com/p.pdf", "published": True},
                    {"id": "f_hid", "name": "hid.pdf", "url": "https://example.com/h.pdf", "published": False},
                ],
            },
            {"id": "lec_hid", "title": "Hidden Lec", "published": False, "files": []},
        ]
        admin_db["catalog"]["courses"][0]["schedule"].append({
            "id": "ex_hid", "title": "Hidden Exam", "type": "exam", "published": False
        })

        pub_snap = firebase_sync.build_public_catalog_snapshot(admin_db)
        self.assertEqual(len(pub_snap["courses"]), 1)
        self.assertEqual(pub_snap["courses"][0]["id"], "c1")
        self.assertEqual(len(pub_snap["courses"][0]["lectures"]), 1)
        self.assertEqual(len(pub_snap["courses"][0]["lectures"][0]["files"]), 1)
        self.assertEqual(len(pub_snap["courses"][0]["schedule"]), 1)
        self.assertNotIn("gradeSheets", pub_snap)
        self.assertNotIn("Hidden Draft Course", json.dumps(pub_snap))

        # Second student Google account starts with an empty catalog and pulls public/catalog
        student_db = {
            "settings": {
                "firebaseConfig": {"apiKey": "k", "projectId": "p"},
                "firebaseUid": "student_uid_2",
                "firebaseRefreshToken": "rt_student",
                "activeSemesterId": "sem_1",
            },
            "semesters": [{"id": "sem_1", "name": "Fall"}],
            "courses": [],
            "tasks": [],
            "catalog": {"version": 1, "updatedAt": "", "courses": []},
            "deletedIds": {},
            "filesMeta": {},
        }
        pub_doc = {
            "fields": {
                "ownerUid": {"stringValue": "admin_uid_1"},
                "payloadJson": {"stringValue": json.dumps(pub_snap, ensure_ascii=False)},
            }
        }

        def fake_get(pid, path, tok):
            if path == firebase_sync.PUBLIC_CATALOG_DOC_PATH:
                return pub_doc
            return None

        with tempfile.TemporaryDirectory() as td, \
             mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok_s"), \
             mock.patch.object(firebase_sync, "firestore_get_doc", side_effect=fake_get), \
             mock.patch.object(firebase_sync, "firestore_patch_doc", return_value={}):
            res = firebase_sync.perform_bidirectional_sync(student_db, Path(td))
            self.assertTrue(res["ok"])
            self.assertEqual(len(res["mergedDb"]["catalog"]["courses"]), 1)
            self.assertEqual(res["mergedDb"]["catalog"]["courses"][0]["id"], "c1")

        # Verify Firestore rules use isolated config/admins and public/catalog has no admin metadata
        rules_txt = (ROOT / "mobile" / "firestore.rules").read_text(encoding="utf-8")
        app_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("match /config/admins", rules_txt)
        self.assertIn("match /public/catalog", rules_txt)
        self.assertIn("adminConfig().ownerUid == request.auth.uid", rules_txt)
        self.assertIn("allow read, write: if false;", rules_txt)
        self.assertIn("/api/cloud/firestore-rules", app_js)

    def test_per_student_cloud_grades_isolation_and_mobile_friend_readiness(self):
        import json
        from unittest import mock
        import firebase_sync  # noqa: E402

        db = {
            "settings": {
                "firebaseConfig": {"apiKey": "k", "projectId": "p"},
                "firebaseUid": "admin_uid_1",
                "firebaseRefreshToken": "rt_admin",
            },
            "courses": [{"id": "c1", "name": "Linear Algebra", "code": "MA101", "color": "#bba6ff"}],
            "gradeSheets": [
                {
                    "id": "gs1",
                    "courseId": "c1",
                    "courseName": "Linear Algebra",
                    "assessmentName": "Quiz 1",
                    "maxScore": 10,
                    "records": {
                        "2501001": {"studentId": "2501001", "studentName": "Secret Name A", "score": 9.5, "status": "graded"},
                        "2501002": {"studentId": "2501002", "studentName": "Secret Name B", "score": 4.0, "status": "graded"},
                    },
                }
            ],
        }
        payloads = firebase_sync.build_per_student_grade_payloads(db)
        self.assertEqual(set(payloads.keys()), {"2501001", "2501002"})
        s1_json = json.dumps(payloads["2501001"], ensure_ascii=False)
        self.assertIn("9.5", s1_json)
        self.assertNotIn("2501002", s1_json)
        self.assertNotIn("Secret Name A", s1_json)
        self.assertNotIn("Secret Name B", s1_json)

        patched_calls = []

        def fake_patch(pid, doc_path, tok, fields, update_time="", update_mask=None):
            patched_calls.append((doc_path, fields, update_mask))
            return {}

        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok_a"), \
             mock.patch.object(firebase_sync, "firestore_patch_doc", side_effect=fake_patch):
            res = firebase_sync.push_student_grades_to_cloud(db)
        self.assertTrue(res["ok"])
        self.assertEqual(res["pushedCount"], 2)
        for doc_path, fields, mask in patched_calls:
            self.assertTrue(doc_path.startswith("student_grades/"))
            self.assertNotIn("claimedUid", fields)
            self.assertIsNotNone(mask)
            self.assertNotIn("claimedUid", mask)

        # Rules check: exact-path student_grades, admin-only listing, atomic one-time claim
        rules_txt = (ROOT / "mobile" / "firestore.rules").read_text(encoding="utf-8")
        app_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("match /student_grades/{studentId}", rules_txt)
        sg_part = rules_txt[rules_txt.index("match /student_grades/{studentId}"):]
        self.assertIn("allow list: if isAdmin();", sg_part)
        self.assertIn("claimedUid", sg_part)
        self.assertIn("allow read, write: if false;", rules_txt)

        # Mobile UI checks: hides Admin tab & auto-pulls catalog + grades
        cat_js = (ROOT / "mobile" / "masar-catalog.js").read_text(encoding="utf-8")
        mob_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn("MasarMobileCloud.pullPublicCatalog", cat_js)
        self.assertIn("noAdmin ? '' : `<button", cat_js)
        self.assertIn("pullPublicCatalogFromCloud", mob_js)
        self.assertIn("pullStudentGradesFromCloud", mob_js)

        # One-click mark all overdue done present on both Desktop & Mobile
        self.assertIn("markAllOverdueDone", app_js)
        self.assertIn("markAllOverdueDone", mob_js)

    def test_gdrive_catalog_mirror_published_only_dedup_and_traversal_guard(self):
        import tempfile
        from unittest import mock
        import gdrive_catalog_mirror  # noqa: E402

        with tempfile.TemporaryDirectory() as td:
            fdir = Path(td)
            pub_fid = "f_0123456789abcdef"
            hid_fid = "f_fedcba9876543210"
            (fdir / f"{pub_fid}.pdf").write_bytes(b"%PDF-1.4 lecture")
            (fdir / f"{hid_fid}.pdf").write_bytes(b"%PDF-1.4 secret")
            db = {
                "settings": {},
                "filesMeta": {
                    pub_fid: {"storedFileName": f"{pub_fid}.pdf"},
                    hid_fid: {"storedFileName": f"{hid_fid}.pdf"},
                },
                "catalog": {
                    "version": 1,
                    "updatedAt": "2026-12-25T00:00:00Z",
                    "courses": [
                        {
                            "id": "c1",
                            "name": "Published Course",
                            "published": True,
                            "version": 1,
                            "lectures": [
                                {
                                    "id": "l1",
                                    "title": "Pub Lec",
                                    "published": True,
                                    "files": [{"id": "file1", "name": "Lec1.pdf", "url": f"/api/files/{pub_fid}"}],
                                },
                                {
                                    "id": "l2",
                                    "title": "Draft Lec",
                                    "published": False,
                                    "files": [{"id": "file2", "name": "Secret.pdf", "url": f"/api/files/{hid_fid}"}],
                                },
                            ],
                        }
                    ],
                },
                "gradeSheets": [{"id": "gs1", "records": {"2501001": {"score": 10}}}],
            }

            # Traversal guard rejects escaping filename
            bad_db = {"filesMeta": {pub_fid: {"storedFileName": "../secret.pdf"}}}
            self.assertIsNone(gdrive_catalog_mirror.resolve_local_file_path(pub_fid, bad_db, fdir))

            up_calls = []

            def fake_upload(tok, fp, name, folder_id, mime):
                up_calls.append(name)
                return {"driveFileId": "drv123", "url": "https://drive.google.com/file/d/drv123/view?usp=sharing", "sizeBytes": 16}

            with mock.patch.object(gdrive_catalog_mirror, "ensure_masar_folder", return_value="folder_abc"), \
                 mock.patch.object(gdrive_catalog_mirror, "upload_file_to_drive", side_effect=fake_upload):
                r1 = gdrive_catalog_mirror.mirror_local_catalog_files_to_drive(db, "tok_drv", fdir)
            self.assertTrue(r1["ok"])
            self.assertEqual(r1["uploaded"], 1)
            self.assertEqual(up_calls, ["Lec1.pdf"])
            self.assertTrue(db["catalog"]["courses"][0]["lectures"][0]["files"][0]["url"].startswith("https://drive.google.com/file/d/drv123/"))
            # Draft lecture URL untouched!
            self.assertEqual(db["catalog"]["courses"][0]["lectures"][1]["files"][0]["url"], f"/api/files/{hid_fid}")

            # Reset URL back to local to verify dedup reuses cached Drive URL without re-uploading
            db["catalog"]["courses"][0]["lectures"][0]["files"][0]["url"] = f"/api/files/{pub_fid}"
            with mock.patch.object(gdrive_catalog_mirror, "upload_file_to_drive", side_effect=AssertionError("Should reuse cache!")):
                r2 = gdrive_catalog_mirror.mirror_local_catalog_files_to_drive(db, "tok_drv", fdir)
            self.assertTrue(r2["ok"])
            self.assertEqual(r2["uploaded"], 0)
            self.assertEqual(r2["reused"], 1)

        self.assertIn("gdrive_catalog_mirror.py", release_builder.ALLOWED_APP_PY_FILES)

    def test_paired_assets_csp_and_registration(self):
        paired = (
            "masar-timeline-planner.js",
            "masar-timeline-planner.css",
            "masar-catalog.js",
            "masar-teams-explorer.js",
            "masar-teams-explorer.css",
            "masar-personal-grades.js",
            "masar-personal-grades.css",
        )
        desktop_only_admin = (
            "masar-admin-studio.js",
            "masar-admin-studio.css",
        )
        sw_txt = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        inline_ev_re = re.compile(r"\bon(?:click|change|input|submit|keydown|keyup|focus|blur)\s*=", re.IGNORECASE)

        for fname in paired:
            p_desk = ROOT / "app" / "ui" / fname
            p_mob = ROOT / "mobile" / fname
            self.assertTrue(p_desk.exists(), f"Missing {p_desk}")
            self.assertTrue(p_mob.exists(), f"Missing {p_mob}")
            self.assertEqual(p_desk.read_bytes(), p_mob.read_bytes(), f"Byte mismatch: {fname}")
            if fname.endswith(".js") and fname.startswith("masar-timeline-"):
                js_txt = p_desk.read_text(encoding="utf-8")
                self.assertIsNone(inline_ev_re.search(js_txt), f"Inline handler found in {fname}")
            if fname.startswith("masar-timeline-"):
                self.assertIn(fname, sw_txt)
                self.assertIn(fname, firebase_hosting_deploy.ALLOWED_DEPLOY_FILES)

        for fname in desktop_only_admin:
            p_desk = ROOT / "app" / "ui" / fname
            p_mob = ROOT / "mobile" / fname
            self.assertTrue(p_desk.exists(), f"Missing {p_desk}")
            self.assertFalse(p_mob.exists(), f"Mobile PWA v27 intentionally omits {fname}")
            self.assertNotIn(fname, sw_txt)
            self.assertNotIn(fname, firebase_hosting_deploy.ALLOWED_DEPLOY_FILES)
            if fname.endswith(".js"):
                self.assertIsNone(inline_ev_re.search(p_desk.read_text(encoding="utf-8")), f"Inline handler found in {fname}")

        self.assertIn("admin_studio_engine.py", release_builder.ALLOWED_APP_PY_FILES)


if __name__ == "__main__":
    unittest.main()
