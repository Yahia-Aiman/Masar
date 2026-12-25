#!/usr/bin/env python3
"""Tests for per-course trusted Teams staff author learning & student reply/post filtering."""

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import extension_builder as eb
import masar_server as srv
import sync_engine
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class TestTrustedAuthorHelpers(unittest.TestCase):
    def test_is_system_author(self):
        for sys_name in (
            "",
            "  ",
            "ab",
            "SharePoint App",
            "sharepoint app",
            "System Account",
            "Microsoft Teams",
            "app@sharepoint",
            "Assignments",
            "Assignments Bot",
            "Mr. Bot",
            "SharePoint Online",
            "app@sharepoint.com",
            "Dr. X",
            "A. B.",
            "الواجبات",
            "Lec1.pdf",
            "12/20/2026",
            "---",
            "unknown",
        ):
            self.assertTrue(sync_engine.is_system_author(sys_name), f"expected system author: {sys_name!r}")

        for real_name in (
            "Ahmed Fathy Tayel",
            "د. أحمد محمد أحمد مخلوف",
            "Mayar Ali Mohamed Elrakhawi",
            "شيماء حسن ابراهيم",
        ):
            self.assertFalse(sync_engine.is_system_author(real_name), f"expected human author: {real_name!r}")

    def test_normalize_and_match_arabic_and_english_staff(self):
        trusted = [
            "Ahmed Fathy Tayel",
            "د. أحمد محمد أحمد مخلوف",
            "Mayar Ali Mohamed Elrakhawi",
            "أسماء حسن ابراهيم",
        ]
        # Exact + honorific stripping
        self.assertTrue(sync_engine.is_trusted_course_author("Dr. Ahmed Fathy Tayel", trusted))
        self.assertTrue(sync_engine.is_trusted_course_author("أحمد محمد أحمد مخلوف", trusted))
        self.assertTrue(sync_engine.is_trusted_course_author("أ.د. أحمد محمد أحمد مخلوف", trusted))
        # Arabic normalization (hamza / yaa / taa marbuta)
        self.assertTrue(sync_engine.is_trusted_course_author("اسماء حسن إبراهيم", trusted))
        # Truncated DOM prefix matching
        self.assertTrue(sync_engine.is_trusted_course_author("Mayar Ali Mohamed E", trusted))
        self.assertTrue(sync_engine.is_trusted_course_author("Mayar Ali Mohamed...", trusted))
        # Multi-token subset matching
        self.assertTrue(sync_engine.is_trusted_course_author("Ahmed Tayel", trusted))
        # Strict rejection of lone first names, 2-token collisions & unrelated students
        self.assertFalse(sync_engine.is_trusted_course_author("Ahmed", trusted))
        self.assertFalse(sync_engine.is_trusted_course_author("أحمد", trusted))
        self.assertFalse(sync_engine.is_trusted_course_author("Youssef Ahmed", trusted))
        self.assertFalse(sync_engine.is_trusted_course_author("Mohamed Ali Student", trusted))
        self.assertFalse(sync_engine.is_trusted_course_author("Mohamed Ali", ["Mohamed Ali Hassan"]))
        self.assertFalse(sync_engine.is_trusted_course_author("Ahmed Mohamed", ["Ahmed Mohamed Ali Hassan"]))
        self.assertFalse(sync_engine.is_trusted_course_author("Ahmed Mohamed Youssef", ["Dr. Ahmed Mohamed"]))
        self.assertFalse(sync_engine.is_trusted_course_author("Mohamed Ali S", ["Mohamed Ali Said"]))
        self.assertFalse(sync_engine.is_trusted_course_author("SharePoint App", trusted))
        # Ordered first+last 2-token match still works for real doctors
        self.assertTrue(sync_engine.is_trusted_course_author("Ahmed Tayel", ["Ahmed Fathy Tayel"]))

    def test_assignment_card_spoofing_blocked_for_students_and_replies(self):
        self.assertFalse(
            sync_engine.is_official_teams_assignment_card(
                "Youssef Student",
                "How many points possible in quiz 2?",
            )
        )
        self.assertFalse(
            sync_engine.is_official_teams_assignment_card(
                "Youssef Student",
                "Please click view assignment and tell me deadline",
            )
        )
        self.assertFalse(
            sync_engine.is_official_teams_assignment_card(
                "Assignments",
                "Assignment 4\nView assignment\n10 points possible",
                is_assignment_card=True,
                is_reply=True,
            )
        )
        self.assertTrue(
            sync_engine.is_official_teams_assignment_card(
                "Assignments",
                "Assignment 4\nView assignment\n10 points possible",
            )
        )

    def test_merge_trusted_authors_upgrades_truncated_without_mutation(self):
        original = ["Mayar Ali Mohamed E", "SharePoint App"]
        merged = sync_engine.merge_trusted_authors(
            original,
            ["Mayar Ali Mohamed Elrakhawi", "System Account", "Mayar Ali Mohamed E..."],
        )
        self.assertEqual(merged, ["Mayar Ali Mohamed Elrakhawi"])
        # Immutability check
        self.assertEqual(original, ["Mayar Ali Mohamed E", "SharePoint App"])

    def test_clean_teams_post_explicit_author_and_staff_reply(self):
        raw = (
            "[Posted: 2026-12-20T10:00:00Z]\n"
            "Dr. Ahmed Tayel\n"
            "Quiz 2 will be on Tuesday 29/12\n"
            "Student Youssef\n"
            "12/20 10:15 AM\n"
            "Does it include chapter 5?\n"
            "Mayar Ali Mohamed E\n"
            "12/20 10:20 AM\n"
            "Chapters 1 to 3 only."
        )
        cleaned = sync_engine.clean_teams_or_wa_post(
            raw,
            course_name="Discrete fall 2026",
            explicit_author="Dr. Ahmed Tayel",
            trusted_authors=["Mayar Ali Mohamed Elrakhawi"],
        )
        self.assertFalse(cleaned["isNoise"])
        self.assertEqual(cleaned["author"], "Dr. Ahmed Tayel")
        self.assertEqual(cleaned["title"], "Quiz 2 will be on Tuesday 29/12")
        self.assertNotIn("chapter 5", cleaned["body"].lower())
        self.assertIn("Chapters 1 to 3 only.", cleaned["body"])

    def test_extension_files_match_builder_normalized(self):
        files = eb.build_extension_files("http://127.0.0.1:47821", "msr_test", [])
        for name in ("teams-net-hook.js", "teams-content.js", "teams-scanners.js"):
            on_disk = (ROOT / "extension" / name).read_bytes().replace(b"\r\n", b"\n")
            generated = files[name].replace("\r\n", "\n").encode("utf-8")
            self.assertEqual(on_disk, generated, f"extension/{name} diverged from extension_builder.py")
        self.assertIn("isReply:", files["teams-net-hook.js"])
        self.assertIn("isAssignmentCard", files["teams-content.js"])
        self.assertIn("isAssignmentCard", files["teams-scanners.js"])
        self.assertNotIn("(m.author ? m.author + '\\n' : '')", files["teams-content.js"])


class TestTrustedAuthorIngestIntegration(_IsolatedServerMixin, unittest.TestCase):
    def setUp(self):
        self.start_isolated_server()

    def tearDown(self):
        self.stop_isolated_server()

    def _req(self, method: str, path: str, payload=None, headers=None):
        hdrs = {"X-Masar-Session": srv.SESSION_TOKEN} if headers is None else dict(headers)
        status, _resp_hdrs, raw = self.http_req(method, path, body=payload, headers=hdrs)
        return status, json.loads(raw.decode("utf-8"))

    def test_same_payload_learns_staff_filters_students_keeps_assignment_cards(self):
        with srv.DB_LOCK:
            sync_tok = srv.DB["settings"]["syncToken"]

        st, res = self._req(
            "POST",
            "/api/sync/ingest",
            {
                "sourceType": "teams",
                "activeCourse": "Discrete fall 2026",
                "confirmedCoursesOnly": True,
                "courses": ["Discrete fall 2026"],
                "sharedFolders": [{
                    "folder": "General / Class Materials",
                    "path": ["General", "Class Materials"],
                    "modifiedBy": "SharePoint App",
                }],
                "sharedFiles": [{
                    "name": "Discrete_Lec1.pdf",
                    "folder": "General / Class Materials",
                    "folderPath": ["General", "Class Materials"],
                    "courseGuess": "Discrete fall 2026",
                    "modifiedBy": "Mayar Ali Mohamed Elrakhawi",
                    "downloadUrl": "https://example.sharepoint.com/sites/discrete/lec1.pdf",
                }],
                "items": [
                    {
                        "courseGuess": "Discrete fall 2026",
                        "author": "Youssef Student",
                        "rawText": "[Posted: 2026-12-20T10:00:00Z]\nAssignment 99 deadline tomorrow 26/12 submit PDF",
                    },
                    {
                        "courseGuess": "Discrete fall 2026",
                        "author": "Karim Student",
                        "isReply": True,
                        "rawText": "[Posted: 2026-12-20T10:05:00Z]\nHere is my quiz 3 pdf submission link",
                    },
                    {
                        "courseGuess": "Discrete fall 2026",
                        "author": "Mayar Ali Mohamed E",
                        "rawText": "[Posted: 2026-12-20T11:00:00Z]\nQuiz 2 on 29/12 at 10:00 AM room 105",
                    },
                    {
                        "courseGuess": "Discrete fall 2026",
                        "author": "Assignments",
                        "isAssignmentCard": True,
                        "rawText": "[Posted: 2026-12-20T12:00:00Z]\nAssignment 4 due 30/12\nView assignment\n10 points possible",
                    },
                    {
                        "courseGuess": "Discrete fall 2026",
                        "author": "Random Student",
                        "manualClip": True,
                        "rawText": "[Posted: 2026-12-20T13:00:00Z]\nImportant summary report deadline 31/12",
                    },
                ],
                "structuredItems": [{
                    "courseGuess": "Discrete fall 2026",
                    "title": "Official Teams Lab 5",
                    "type": "assignment",
                    "dueAt": "2026-12-30T21:59:00Z",
                    "structured": True,
                }],
            },
            headers={"Authorization": f"Bearer {sync_tok}"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(res["filteredStudentCount"], 2)
        self.assertEqual(res["reviewQueuedCount"], 0)

        courses = [c for c in srv.DB["courses"] if c.get("name") == "Discrete fall 2026"]
        self.assertEqual(len(courses), 1)
        self.assertEqual(courses[0]["trustedAuthors"], ["Mayar Ali Mohamed Elrakhawi"])

        titles = [t.get("title", "") for t in srv.DB["tasks"]]
        self.assertFalse(any("Assignment 99" in t for t in titles))
        self.assertFalse(any("quiz 3 pdf" in t.lower() for t in titles))
        self.assertTrue(any("Quiz 2" in t for t in titles))
        self.assertTrue(any("Assignment 4" in t for t in titles))
        self.assertTrue(any("summary report" in t.lower() for t in titles))
        self.assertTrue(any("Official Teams Lab 5" in t for t in titles))

    def test_persists_trusted_authors_when_shared_file_is_duplicate(self):
        with srv.DB_LOCK:
            sync_tok = srv.DB["settings"]["syncToken"]
            srv.DB["courses"].append({
                "id": "crs_ds_dup",
                "semesterId": "sem_current",
                "name": "Intro to Data Science Fall 26",
                "code": "DS",
                "color": "#55c6e8",
                "teamsFolders": [],
                "trustedAuthors": [],
            })
            srv.DB["tasks"].append({
                "id": "tsk_ds_lec1",
                "semesterId": "sem_current",
                "courseId": "crs_ds_dup",
                "title": "DS 1",
                "type": "material",
                "source": "teams",
                "sourceType": "teams",
                "folder": "General",
                "folderPath": ["General"],
                "attachments": [{"id": "a1", "name": "DS-1.pdf", "originalUrl": "https://example.sharepoint.com/sites/ds/DS-1.pdf"}],
                "dueAt": "",
                "status": "todo",
            })

        st, _ = self._req(
            "POST",
            "/api/sync/ingest",
            {
                "sourceType": "teams",
                "activeCourse": "Intro to Data Science Fall 26",
                "confirmedCoursesOnly": True,
                "courses": ["Intro to Data Science Fall 26"],
                "sharedFiles": [{
                    "name": "DS-1.pdf",
                    "folder": "General",
                    "courseGuess": "Intro to Data Science Fall 26",
                    "modifiedBy": "شيماء حسن ابراهيم",
                    "downloadUrl": "https://example.sharepoint.com/sites/ds/DS-1.pdf",
                }],
            },
            headers={"Authorization": f"Bearer {sync_tok}"},
        )
        self.assertEqual(st, 200)
        ds_course = next(c for c in srv.DB["courses"] if c["id"] == "crs_ds_dup")
        self.assertIn("شيماء حسن ابراهيم", ds_course["trustedAuthors"])

    def test_graceful_fallback_before_shared_scanned_and_whatsapp_unaffected(self):
        with srv.DB_LOCK:
            sync_tok = srv.DB["settings"]["syncToken"]

        # Teams course with NO trustedAuthors yet
        st, r1 = self._req(
            "POST",
            "/api/sync/ingest",
            {
                "sourceType": "teams",
                "activeCourse": "New Course Fall 2026",
                "confirmedCoursesOnly": True,
                "courses": ["New Course Fall 2026"],
                "items": [
                    {
                        "courseGuess": "New Course Fall 2026",
                        "author": "Unknown Doctor",
                        "rawText": "[Posted: 2026-12-20T09:00:00Z]\nMidterm exam on 28/12 at 11:00 AM",
                    },
                    {
                        "courseGuess": "New Course Fall 2026",
                        "author": "Someone Replying",
                        "isReply": True,
                        "rawText": "[Posted: 2026-12-20T09:10:00Z]\nIs assignment 1 due tomorrow 21/12?",
                    },
                ],
            },
            headers={"Authorization": f"Bearer {sync_tok}"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(r1["filteredStudentCount"], 1)
        self.assertTrue(any("Midterm exam" in t.get("title", "") for t in srv.DB["tasks"]))
        self.assertFalse(any("assignment 1" in t.get("title", "").lower() for t in srv.DB["tasks"]))

        # WhatsApp message with arbitrary sender MUST NOT be filtered
        st, r2 = self._req(
            "POST",
            "/api/sync/ingest",
            {
                "sourceType": "whatsapp",
                "activeCourse": "FCDS News Level 1",
                "items": [{
                    "courseGuess": "FCDS News Level 1",
                    "author": "Random Class Rep",
                    "rawText": "[Posted: [10:00 AM, 12/20/2026] Random Class Rep:] Exam schedule announced for 30/12",
                }],
            },
            headers={"Authorization": f"Bearer {sync_tok}"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(r2["filteredStudentCount"], 0)
        self.assertEqual(r2["addedCount"] + r2["reviewQueuedCount"], 1)

    def test_normalize_db_backfills_trusted_authors(self):
        raw_db = {
            "version": 2,
            "settings": {"activeSemesterId": "sem_1"},
            "semesters": [{"id": "sem_1", "name": "Fall 2026", "status": "active"}],
            "courses": [{
                "id": "crs_la",
                "semesterId": "sem_1",
                "name": "Linear Algebra",
                "instructor": "Dr. Tamer Essam",
                "teamsFolders": [
                    {"folder": "General / Class Materials", "path": ["General", "Class Materials"], "modifiedBy": "SharePoint App"},
                    {"folder": "General / Student Submissions", "path": ["General", "Student Submissions"], "modifiedBy": "Some Student Uploader"},
                    {"folder": "General / Sheets", "path": ["General", "Sheets"], "modifiedBy": "Mayar Ali Mohamed E"},
                ],
            }],
            "tasks": [{
                "id": "t1",
                "semesterId": "sem_1",
                "courseId": "crs_la",
                "title": "Lec 1",
                "type": "material",
                "source": "teams",
                "sourceType": "teams",
                "folder": "General / Class Materials",
                "modifiedBy": "Mayar Ali Mohamed Elrakhawi",
                "author": "Mayar Ali Mohamed Elrakhawi",
            }],
        }
        norm = srv.normalize_db(raw_db)
        la = norm["courses"][0]
        self.assertEqual(la["trustedAuthors"], ["Dr. Tamer Essam", "Mayar Ali Mohamed Elrakhawi"])

    def test_page_text_cleared_and_no_cross_course_preharvest_pollution(self):
        with srv.DB_LOCK:
            sync_tok = srv.DB["settings"]["syncToken"]
            srv.DB["courses"].extend([
                {
                    "id": "crs_a",
                    "semesterId": "sem_current",
                    "name": "Course Alpha Fall 2026",
                    "teamsFolders": [],
                    "trustedAuthors": ["Dr. Alpha"],
                },
                {
                    "id": "crs_b",
                    "semesterId": "sem_current",
                    "name": "Course Beta Fall 2026",
                    "teamsFolders": [],
                    "trustedAuthors": [],
                },
            ])

        st, res = self._req(
            "POST",
            "/api/sync/ingest",
            {
                "sourceType": "teams",
                "activeCourse": "Course Alpha Fall 2026",
                "confirmedCoursesOnly": True,
                "courses": ["Course Alpha Fall 2026"],
                "sharedFiles": [{
                    "name": "Beta_Lec1.pdf",
                    "folder": "General",
                    "courseGuess": "",
                    "modifiedBy": "Dr. Beta Only",
                    "downloadUrl": "https://example.sharepoint.com/sites/CourseBetaFall2026/Beta_Lec1.pdf",
                }],
                "items": [
                    {
                        "courseGuess": "Course Alpha Fall 2026",
                        "author": "Dr. Beta Only",
                        "rawText": "[Posted: 2026-12-20T10:00:00Z]\nFake leaked quiz 88 on 29/12",
                    },
                    {
                        "courseGuess": "Course Alpha Fall 2026",
                        "author": "Dr. Alpha",
                        "rawText": "[Posted: 2026-12-20T11:00:00Z]\nReal Alpha Quiz 1 on 29/12",
                    },
                ],
                "pageText": "Student chatter\nAssignment 777 deadline tomorrow 26/12 submit PDF",
            },
            headers={"Authorization": f"Bearer {sync_tok}"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(res["filteredStudentCount"], 1)
        titles = [t.get("title", "") for t in srv.DB["tasks"]]
        self.assertTrue(any("Real Alpha Quiz 1" in t for t in titles))
        self.assertFalse(any("Fake leaked quiz 88" in t for t in titles))
        self.assertFalse(any("Assignment 777" in t for t in titles))
        alpha_c = next(c for c in srv.DB["courses"] if c["id"] == "crs_a")
        beta_c = next(c for c in srv.DB["courses"] if c["id"] == "crs_b")
        self.assertNotIn("Dr. Beta Only", alpha_c["trustedAuthors"])
        self.assertIn("Dr. Beta Only", beta_c["trustedAuthors"])


if __name__ == "__main__":
    unittest.main()
