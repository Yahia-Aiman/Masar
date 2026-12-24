#!/usr/bin/env python3
"""
Package (ج) TDD tests: High-value Finals & Productivity features:
- courseGrades synced bidirectionally in Firestore
- compute_course_grade_summary (earned/max/percent + Final needed for A/B+/B/Pass)
- build_ics enhanced with LOCATION and -PT24H/-PT2H VALARMs for exams
- Telegram Daily Digest formatter & once-per-day scheduling helper
- Diagnostics endpoint & orphan cleanup endpoint + courseGrades CRUD + task reviewed flag
- Desktop & Mobile UI presence checks (Finals countdown, lecture reviewed checklist, grade tracker, mobile ICS)
- Version bump to 4.0.0 / masar-pwa-v14
"""

import datetime
import pathlib
import sys
import unittest

ROOT = pathlib.Path(r"D:\gemini\Masar")
sys.path.insert(0, str(ROOT / "app"))

import masar_server  # noqa: E402
import firebase_sync  # noqa: E402
import firebase_hosting_deploy  # noqa: E402


class TestPackageCBackendFeatures(unittest.TestCase):
    def test_course_grades_in_default_db_and_bidirectional_sync(self):
        db = masar_server.default_db()
        self.assertIn("courseGrades", db)
        self.assertIsInstance(db["courseGrades"], list)

        entry = {
            "id": "cg_1",
            "courseId": "crs_1",
            "title": "Midterm",
            "earned": 24,
            "max": 30,
            "updatedAt": "2026-12-22T12:00:00Z",
        }
        loc = {**db, "courseGrades": [entry]}
        snap = firebase_sync.build_cloud_snapshot(loc)
        self.assertIn("courseGrades", snap)
        self.assertEqual(len(snap["courseGrades"]), 1)

        merged, pulled, _ = firebase_sync.merge_cloud_into_local(db, snap)
        self.assertEqual(len(merged["courseGrades"]), 1)
        self.assertEqual(merged["courseGrades"][0]["id"], "cg_1")
        self.assertGreaterEqual(pulled, 1)

    def test_compute_course_grade_summary_and_impossible_target(self):
        entries = [
            {"title": "Quiz 1", "earned": 8, "max": 10},
            {"title": "Midterm", "earned": 22, "max": 30},
            {"title": "Lab", "earned": 9, "max": 10},
        ]
        summary = masar_server.compute_course_grade_summary(entries, final_weight=50, total_max=100)
        self.assertEqual(summary["earned"], 39.0)
        self.assertEqual(summary["maxEntered"], 50.0)
        self.assertAlmostEqual(summary["percent"], 78.0, places=1)
        by_label = {t["label"]: t for t in summary["targets"]}
        self.assertEqual(by_label["A"]["needed"], 51.0)
        self.assertFalse(by_label["A"]["possible"])  # 51 > 50
        self.assertEqual(by_label["B+"]["needed"], 46.0)
        self.assertTrue(by_label["B+"]["possible"])
        self.assertEqual(by_label["Pass"]["needed"], 21.0)
        self.assertTrue(by_label["Pass"]["possible"])

    def test_build_ics_adds_location_and_dual_valarm_for_exams(self):
        courses = [{"id": "crs_1", "code": "CS101", "name": "Programming 1"}]
        tasks = [{
            "id": "t_exam1",
            "courseId": "crs_1",
            "title": "Final Exam",
            "type": "exam",
            "status": "todo",
            "dueAt": "2027-01-10T09:00:00Z",
            "notes": "المبنى: Building B | القاعة: Hall 204",
        }]
        ics = masar_server.build_ics(tasks, courses)
        self.assertIn("LOCATION:", ics)
        self.assertIn("Hall 204", ics)
        self.assertIn("TRIGGER:-PT24H", ics)
        self.assertIn("TRIGGER:-PT2H", ics)

    def test_daily_digest_text_and_once_per_day_guard(self):
        today = datetime.date(2026, 12, 22)
        db = masar_server.default_db()
        db["courses"] = [{"id": "crs_1", "name": "Algebra", "code": "MATH101"}]
        db["tasks"] = [
            {
                "id": "t1", "courseId": "crs_1", "title": "Sheet 5", "type": "assignment",
                "status": "todo", "dueAt": "2026-12-22T18:00:00Z",
            },
            {
                "id": "t2", "courseId": "crs_1", "title": "Final Exam", "type": "exam",
                "status": "todo", "dueAt": "2026-12-30T09:00:00Z",
            },
            {
                "id": "t3", "courseId": "crs_1", "title": "Old HW", "type": "assignment",
                "status": "todo", "dueAt": "2026-12-20T09:00:00Z",
            },
        ]
        msg = masar_server.build_daily_digest_text(db, today)
        self.assertIn("ملخص مسار اليومي", msg)
        self.assertIn("Sheet 5", msg)
        self.assertIn("Final Exam", msg)
        self.assertIn("1", msg)  # overdue count

        db["settings"]["dailyDigestEnabled"] = True
        db["settings"]["dailyDigestHour"] = 8
        db["settings"]["lastDailyDigestDate"] = "2026-12-22"
        self.assertFalse(masar_server.should_send_daily_digest(db["settings"], datetime.datetime(2026, 12, 22, 9, 0)))
        db["settings"]["lastDailyDigestDate"] = "2026-12-21"
        self.assertTrue(masar_server.should_send_daily_digest(db["settings"], datetime.datetime(2026, 12, 22, 9, 0)))
        self.assertFalse(masar_server.should_send_daily_digest(db["settings"], datetime.datetime(2026, 12, 22, 6, 0)))

    def test_diagnostics_cleanup_and_course_grades_routes_exist(self):
        src = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        self.assertIn('"/api/system/diagnostics"', src)
        self.assertIn('"/api/files/cleanup-orphans"', src)
        self.assertIn("max_age_days=0", src)
        self.assertNotIn("max_age_hours=0", src)
        self.assertIn("math.isfinite", src)
        self.assertIn('"/api/course-grades"', src)
        self.assertIn('"reviewed"', src)
        self.assertIn("maybe_send_daily_digest", src)
        zero_fw = masar_server.compute_course_grade_summary([{"earned": 39, "max": 50}], final_weight=0, total_max=100)
        self.assertEqual(zero_fw["finalWeight"], 0.0)
        self.assertFalse(any(t["possible"] for t in zero_fw["targets"]))
        bad_hour = {"dailyDigestEnabled": True, "dailyDigestHour": "not-a-number", "lastDailyDigestDate": ""}
        self.assertTrue(masar_server.should_send_daily_digest(bad_hour, datetime.datetime(2026, 12, 22, 10, 0)))


class TestPackageCFrontendAndVersion(unittest.TestCase):
    def test_desktop_ui_features_present(self):
        js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("finalsCountdown", js)
        self.assertIn("toggleReviewed", js)
        self.assertIn("courseGrades", js)
        self.assertIn("systemDiagnostics", js)
        self.assertIn("cleanupOrphans", js)
        self.assertIn("dailyDigestEnabled", js)

    def test_mobile_ui_features_present(self):
        js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        self.assertIn("exportMobileIcs", js)
        self.assertIn("finalsCountdown", js)
        self.assertIn("toggleReviewed", js)
        self.assertIn("courseGrades", js)
        self.assertRegex(sw, r"masar-pwa-v(1[4-9]|[2-9]\d)")

    def test_version_bumped_to_4_0_0(self):
        self.assertEqual(firebase_hosting_deploy.LOCAL_VERSION_INFO["version"], "4.0.0")
        ver_json = (ROOT / "mobile" / "version.json").read_text(encoding="utf-8")
        m_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn('"4.0.0"', ver_json)
        self.assertIn("'4.0.0'", m_js)


if __name__ == "__main__":
    unittest.main()
