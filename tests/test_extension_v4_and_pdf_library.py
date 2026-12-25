#!/usr/bin/env python3
"""
TDD tests for Masar Extension v4.0 (Option A + B) + Auto-PDF Library & Reader.
Covers:
- app/pdf_library.py (path safety, SHA-256 dedup, magic bytes, text index, deadline/schedule detection, search, rescan)
- app/sync_engine.py (ISO/WhatsApp/Arabic/relative parse_posted_header, Egyptian dialect cues, course matching, confidence scoring, externalMessageId dedup + deadlineHistory)
- app/masar_server.py (auth matrix, /api/sync/files/missing, /api/sync/files/upload, /api/sync/review-summary, /api/review-inbox/*, /api/pdfs/*, structuredItems & confidence routing)
- app/extension_builder.py (v4.0.0 manifest, contextMenus, teams-net-hook.js MAIN world, PdfDownloadQueue, MASAR_FETCH_PDF_BYTES, + مسار badges, externalMessageId)
- app/release_builder.py (bundles pdf_library.py)
"""

import base64
import datetime
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(r"D:\gemini\Masar")
sys.path.insert(0, str(ROOT / "app"))

import extension_builder  # noqa: E402
import masar_server  # noqa: E402
import pdf_library  # noqa: E402
import release_builder  # noqa: E402
import sync_engine  # noqa: E402


def _make_pdf_bytes(text_lines: list) -> bytes:
    """Generates a valid single-page PDF containing text_lines using PyMuPDF if available, else minimal raw PDF."""
    try:
        import pymupdf as fitz
    except Exception:
        try:
            import fitz
        except Exception:
            fitz = None

    if fitz is not None:
        doc = fitz.open()
        page = doc.new_page()
        y = 72
        for line in text_lines:
            page.insert_text((72, y), str(line), fontsize=11)
            y += 18
        data = doc.tobytes()
        doc.close()
        return data

    content_ops = ["BT", "/F1 11 Tf", "72 720 Td"]
    for i, line in enumerate(text_lines):
        esc = str(line).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        if i > 0:
            content_ops.append("0 -16 Td")
        content_ops.append(f"({esc}) Tj")
    content_ops.append("ET")
    stream = "\n".join(content_ops).encode("latin-1", errors="replace")
    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n",
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        f"5 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"\nendstream\nendobj\n",
    ]
    buf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(buf))
        buf.extend(obj)
    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(buf)


class TestPdfLibrary(unittest.TestCase):
    def test_sanitize_path_segment_and_resolve_library_dir(self):
        self.assertEqual(pdf_library.sanitize_path_segment("../../evil<>:file?.pdf"), "evil_file.pdf")
        self.assertNotIn("..", pdf_library.sanitize_path_segment(".."))
        self.assertNotIn("/", pdf_library.sanitize_path_segment("a/b\\c"))
        self.assertEqual(pdf_library.sanitize_path_segment("   ...   "), "General")

        with tempfile.TemporaryDirectory() as td:
            default_dir = pathlib.Path(td) / "default_pdfs"
            self.assertEqual(pdf_library.resolve_library_dir("", default_dir), default_dir.resolve())
            self.assertEqual(pdf_library.resolve_library_dir(r"\\evil-server\share\pdfs", default_dir), default_dir.resolve())
            self.assertEqual(pdf_library.resolve_library_dir("//evil-server/share", default_dir), default_dir.resolve())
            self.assertEqual(pdf_library.resolve_library_dir(r"..\escape", default_dir), default_dir.resolve())
            self.assertEqual(pdf_library.resolve_library_dir("bad\x00dir", default_dir), default_dir.resolve())
            custom = pathlib.Path(td) / "custom_pdfs"
            self.assertEqual(pdf_library.resolve_library_dir(str(custom), default_dir), custom.resolve())

    def test_save_pdf_validates_magic_dedups_and_handles_collisions(self):
        with tempfile.TemporaryDirectory() as td:
            base = pathlib.Path(td)
            files_dir = base / "files"
            lib_dir = base / "pdfs"
            text_dir = base / "pdf_text"
            files_dir.mkdir()
            lib_dir.mkdir()
            text_dir.mkdir()
            files_meta = {}

            bad = pdf_library.save_pdf_to_library(
                b"<html><body>Sign in</body></html>",
                "lecture1.pdf",
                "Linear Algebra",
                files_dir,
                lib_dir,
                text_dir,
                files_meta,
                "2026-12-23T12:00:00Z",
            )
            self.assertFalse(bad["ok"])

            pdf_a = _make_pdf_bytes(["Linear Algebra Lecture 1", "Eigenvalues and eigenvectors"])
            res1 = pdf_library.save_pdf_to_library(
                pdf_a,
                "Lecture_1.pdf",
                "Linear Algebra",
                files_dir,
                lib_dir,
                text_dir,
                files_meta,
                "2026-12-23T12:00:00Z",
                source_url="https://example.sharepoint.com/sites/LA/Lecture_1.pdf",
                source_type="teams",
            )
            self.assertTrue(res1["ok"])
            self.assertFalse(res1["deduplicated"])
            fid1 = res1["fileId"]
            files_meta[fid1] = res1["meta"]
            self.assertTrue((files_dir / res1["meta"]["storedFileName"]).exists())
            self.assertTrue(pathlib.Path(res1["mirrorPath"]).exists())
            self.assertTrue((text_dir / f"{fid1}.txt").exists())

            res2 = pdf_library.save_pdf_to_library(
                pdf_a,
                "Lecture_1_copy.pdf",
                "Linear Algebra",
                files_dir,
                lib_dir,
                text_dir,
                files_meta,
                "2026-12-23T12:05:00Z",
            )
            self.assertTrue(res2["ok"])
            self.assertTrue(res2["deduplicated"])
            self.assertEqual(res2["fileId"], fid1)

            pdf_b = _make_pdf_bytes(["Linear Algebra Lecture 1 Revised", "Matrix decomposition notes"])
            res3 = pdf_library.save_pdf_to_library(
                pdf_b,
                "Lecture_1.pdf",
                "Linear Algebra",
                files_dir,
                lib_dir,
                text_dir,
                files_meta,
                "2026-12-23T12:10:00Z",
            )
            self.assertTrue(res3["ok"])
            self.assertFalse(res3["deduplicated"])
            self.assertNotEqual(res3["fileId"], fid1)
            self.assertIn("(2)", pathlib.Path(res3["mirrorPath"]).name)

    def test_extract_pdf_intelligence_deadline_and_exam_schedule(self):
        anchor = datetime.datetime(2026, 12, 20, 10, 0, tzinfo=datetime.timezone.utc)
        courses = [{"id": "crs_la", "name": "Linear Algebra", "code": "MATH101"}]

        assign_pdf = _make_pdf_bytes([
            "Assignment 3 - Linear Algebra",
            "Solve problems 1 through 5.",
            "Deadline: 28 December 2026 11:59 PM",
        ])
        intel_a = pdf_library.extract_pdf_intelligence(assign_pdf, "Assignment_3.pdf", courses, anchor_dt=anchor)
        self.assertGreaterEqual(intel_a["pageCount"], 1)
        self.assertTrue(intel_a["hasText"])
        self.assertIn("2026-12-28", intel_a["extractedDueAt"])
        self.assertFalse(intel_a["isExamSchedule"])

        sched_pdf = _make_pdf_bytes([
            "Final Exam Schedule Fall 2026",
            "Date       Time            Course            Hall",
            "2027-01-10 09:00 - 11:00   Linear Algebra    Hall 3",
            "2027-01-12 09:00 - 11:00   Programming I     Hall 1",
        ])
        intel_s = pdf_library.extract_pdf_intelligence(sched_pdf, "Final_Exam_Schedule.pdf", courses, anchor_dt=anchor)
        self.assertTrue(intel_s["hasText"])
        self.assertTrue(intel_s["isExamSchedule"])
        self.assertGreaterEqual(len(intel_s["detectedExams"]), 1)

    def test_search_pdf_text_index_and_scan_library_folder(self):
        with tempfile.TemporaryDirectory() as td:
            base = pathlib.Path(td)
            files_dir = base / "files"
            lib_dir = base / "pdfs"
            text_dir = base / "pdf_text"
            (lib_dir / "Data Science").mkdir(parents=True)
            files_dir.mkdir()
            text_dir.mkdir()

            pdf_bytes = _make_pdf_bytes([
                "Data Science Chapter 4",
                "Gradient descent optimization algorithm",
                "Homework due on 2026-12-30",
            ])
            dropped = lib_dir / "Data Science" / "Chapter_4.pdf"
            dropped.write_bytes(pdf_bytes)

            files_meta = {}
            courses = [{"id": "crs_ds", "name": "Data Science", "code": "DS101"}]
            scan_res = pdf_library.scan_library_folder(
                lib_dir, files_dir, text_dir, files_meta, courses, "2026-12-23T12:00:00Z"
            )
            self.assertEqual(scan_res["indexedCount"], 1)
            for item in scan_res["newFiles"]:
                files_meta[item["fileId"]] = item["meta"]

            scan_res2 = pdf_library.scan_library_folder(
                lib_dir, files_dir, text_dir, files_meta, courses, "2026-12-23T12:05:00Z"
            )
            self.assertEqual(scan_res2["indexedCount"], 0)
            self.assertEqual(scan_res2["skippedCount"], 1)

            hits = pdf_library.search_pdf_text_index("gradient descent", files_meta, text_dir)
            self.assertEqual(len(hits), 1)
            self.assertIn("gradient", hits[0]["snippet"].lower())
            self.assertEqual(hits[0]["courseName"], "Data Science")


class TestSyncEngineV4(unittest.TestCase):
    def test_parse_posted_header_iso_whatsapp_arabic_and_relative(self):
        dt_iso, rest_iso = sync_engine.parse_posted_header("[Posted: 2026-12-20T19:28:15.123Z]\nHello class")
        self.assertIsNotNone(dt_iso)
        self.assertEqual((dt_iso.year, dt_iso.month, dt_iso.day), (2026, 12, 20))
        self.assertEqual(rest_iso.strip(), "Hello class")

        dt_iso_tz, _ = sync_engine.parse_posted_header("[Posted: 2026-12-20T21:28:00+02:00]\nTask")
        self.assertIsNotNone(dt_iso_tz)
        self.assertEqual(dt_iso_tz.day, 20)

        dt_wa, _ = sync_engine.parse_posted_header("[Posted: [9:28 PM, 12/20/2026] Dr. Ali: ] Exam update")
        self.assertIsNotNone(dt_wa)
        self.assertEqual((dt_wa.year, dt_wa.month, dt_wa.day, dt_wa.hour, dt_wa.minute), (2026, 12, 20, 21, 28))

        dt_ar, _ = sync_engine.parse_posted_header("[Posted: 20 ديسمبر 2026 9:28 م]\nتنبيه مهم")
        self.assertIsNotNone(dt_ar)
        self.assertEqual((dt_ar.year, dt_ar.month, dt_ar.day, dt_ar.hour, dt_ar.minute), (2026, 12, 20, 21, 28))

        dt_yest, _ = sync_engine.parse_posted_header("[Posted: أمس 5:12 م]\nتأجيل")
        self.assertIsNotNone(dt_yest)
        expected_yest = (datetime.datetime.now().astimezone() - datetime.timedelta(days=1)).date()
        self.assertEqual(dt_yest.date(), expected_yest)
        self.assertEqual((dt_yest.hour, dt_yest.minute), (17, 12))

        dt_yest_en, _ = sync_engine.parse_posted_header("[Posted: Yesterday 5:12 PM]\nUpdate")
        self.assertIsNotNone(dt_yest_en)
        self.assertEqual(dt_yest_en.date(), expected_yest)

        dt_today, _ = sync_engine.parse_posted_header("[Posted: اليوم 9:00 ص]\nNotice")
        self.assertIsNotNone(dt_today)
        self.assertEqual(dt_today.date(), datetime.datetime.now().astimezone().date())
        self.assertEqual((dt_today.hour, dt_today.minute), (9, 0))

        dt_wd, _ = sync_engine.parse_posted_header("[Posted: الأربعاء 9:28 م]\nNotice")
        self.assertIsNotNone(dt_wd)
        self.assertEqual(dt_wd.weekday(), 2)
        self.assertLessEqual(dt_wd.date(), datetime.datetime.now().astimezone().date())

    def test_egyptian_dialect_cues_and_relative_postponement_dates(self):
        for phrase in ("مفيش محاضرة بكرة", "السكشن اتلغت", "التسليم اتأجل أسبوع", "اللي مسلّمش الشيت", "مدرج 3", "معمل 2"):
            self.assertIsNotNone(sync_engine.ACADEMIC_SIGNAL_RE.search(phrase), f"Missing signal match for: {phrase}")

        anchor = datetime.datetime(2026, 12, 20, 10, 0, tzinfo=datetime.timezone.utc)
        d_week = sync_engine.extract_explicit_date_and_time("التسليم اتأجل أسبوع", "assignment", anchor)
        self.assertIn("2026-12-27", d_week)
        d_2d = sync_engine.extract_explicit_date_and_time("بعد بكرة في مدرج 1", "exam", anchor)
        self.assertIn("2026-12-22", d_2d)
        d_nd = sync_engine.extract_explicit_date_and_time("التسليم بعد 3 أيام", "assignment", anchor)
        self.assertIn("2026-12-23", d_nd)

    def test_match_course_from_text_arabic_english_and_code(self):
        courses = [
            {"id": "crs_1", "name": "Linear Algebra", "code": "MATH101"},
            {"id": "crs_2", "name": "Programming I", "code": "CS101"},
            {"id": "crs_3", "name": "Data Science", "code": "DS201"},
        ]
        m_ar = sync_engine.match_course_from_text("دكتور الجبر الخطي نزل شيت جديد", courses)
        self.assertIsNotNone(m_ar)
        self.assertEqual(m_ar["id"], "crs_1")

        m_code = sync_engine.match_course_from_text("Quiz CS101 tomorrow morning", courses)
        self.assertIsNotNone(m_code)
        self.assertEqual(m_code["id"], "crs_2")

        m_none = sync_engine.match_course_from_text("صباح الخير يا شباب حد فاضي؟", courses)
        self.assertIsNone(m_none)

    def test_compute_item_confidence(self):
        c_struct = sync_engine.compute_item_confidence(
            {"title": "Assignment 2", "type": "assignment", "dueAt": "2026-12-29T21:59:00Z"},
            source_type="teams",
            structured=True,
        )
        self.assertEqual(c_struct["level"], "high")
        self.assertGreaterEqual(c_struct["score"], 0.9)

        c_manual = sync_engine.compute_item_confidence(
            {"title": "Selected note", "type": "announcement", "manualClip": True},
            source_type="teams",
        )
        self.assertEqual(c_manual["level"], "high")

        c_wa_ambig = sync_engine.compute_item_confidence(
            {"title": "احتمال يكون في مراجعة الاسبوع ده", "type": "wa_notice", "dueAt": "", "courseId": ""},
            source_type="whatsapp",
        )
        self.assertEqual(c_wa_ambig["level"], "medium")

        c_low = sync_engine.compute_item_confidence(
            {"title": "ok", "type": "announcement", "dueAt": ""},
            source_type="whatsapp",
        )
        self.assertEqual(c_low["level"], "low")

    def test_external_message_id_dedup_and_deadline_history(self):
        db = {"tasks": [], "settings": {"freeSlots": []}}
        t1, out1, chg1 = sync_engine.merge_or_create_task(
            db,
            "sem_1",
            "crs_1",
            {
                "title": "Assignment 1",
                "type": "assignment",
                "dueAt": "2026-12-25T21:59:00Z",
                "externalMessageId": "teams:msg:19:abc123",
                "lastModifiedAt": "2026-12-20T10:00:00Z",
                "sourceType": "teams",
                "sourceName": "Programming I",
            },
            lambda t, s: [],
            "2026-12-20T10:00:00Z",
        )
        self.assertEqual(out1, "created")
        self.assertFalse(chg1)
        self.assertEqual(t1["externalMessageId"], "teams:msg:19:abc123")

        t2, out2, chg2 = sync_engine.merge_or_create_task(
            db,
            "sem_1",
            "crs_1",
            {
                "title": "Assignment 1 (Extended Deadline)",
                "type": "assignment",
                "dueAt": "2026-12-30T21:59:00Z",
                "externalMessageId": "teams:msg:19:abc123",
                "lastModifiedAt": "2026-12-22T12:00:00Z",
                "sourceType": "teams",
                "sourceName": "Programming I",
            },
            lambda t, s: [],
            "2026-12-22T12:00:00Z",
        )
        self.assertEqual(len(db["tasks"]), 1)
        self.assertEqual(t2["id"], t1["id"])
        self.assertEqual(out2, "updated")
        self.assertTrue(chg2)
        self.assertEqual(t2["dueAt"], "2026-12-30T21:59:00Z")
        self.assertEqual(len(t2["deadlineHistory"]), 1)
        self.assertEqual(t2["deadlineHistory"][0]["previousDueAt"], "2026-12-25T21:59:00Z")


class TestServerV4EndpointsAndRouting(unittest.TestCase):
    def setUp(self):
        self.td = tempfile.TemporaryDirectory()
        self.base = pathlib.Path(self.td.name)
        self.files_dir = self.base / "files"
        self.pdfs_dir = self.base / "pdfs"
        self.text_dir = self.base / "pdf_text"
        self.files_dir.mkdir()
        self.pdfs_dir.mkdir()
        self.text_dir.mkdir()

        self.db_snapshot = masar_server.DB
        self.test_db = masar_server.default_db()
        self.test_db["settings"]["syncToken"] = "msr_test_v4_token"
        self.test_db["courses"].append({
            "id": "crs_la",
            "semesterId": self.test_db["settings"]["activeSemesterId"],
            "name": "Linear Algebra",
            "code": "MATH101",
            "color": "#86adff",
            "icon": "matrix",
            "teamsChannel": "Linear Algebra",
            "whatsappGroup": "",
        })
        masar_server.DB = self.test_db
        self.patches = [
            mock.patch.object(masar_server, "FILES_DIR", self.files_dir),
            mock.patch.object(masar_server, "PDFS_DIR", self.pdfs_dir),
            mock.patch.object(masar_server, "PDF_TEXT_DIR", self.text_dir),
            mock.patch.object(masar_server, "save_db", lambda db, trigger_cloud=True: None),
            mock.patch.object(masar_server, "enqueue_desktop_notification", lambda *a, **kw: {"ok": True}),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        masar_server.DB = self.db_snapshot
        self.td.cleanup()

    def test_auth_matrix_for_new_routes(self):
        tok = masar_server.SESSION_TOKEN
        for route, method in (
            ("/api/sync/files/missing", "POST"),
            ("/api/sync/files/upload", "POST"),
            ("/api/sync/review-summary", "GET"),
        ):
            self.assertTrue(masar_server.is_authorized_api_request(method, route, {}, {}))

        for route, method in (
            ("/api/review-inbox", "GET"),
            ("/api/review-inbox/rev_1/approve", "POST"),
            ("/api/review-inbox/rev_1/dismiss", "POST"),
            ("/api/review-inbox/approve-all", "POST"),
            ("/api/pdfs/library", "GET"),
            ("/api/pdfs/search", "GET"),
            ("/api/pdfs/open-folder", "POST"),
            ("/api/pdfs/rescan-folder", "POST"),
        ):
            self.assertFalse(masar_server.is_authorized_api_request(method, route, {}, {}), f"Should deny {route}")
            self.assertTrue(masar_server.is_authorized_api_request(method, route, {"X-Masar-Session": tok}, {}), f"Should allow {route}")

    def test_structured_items_and_confidence_review_routing(self):
        res = masar_server.ingest_synced_payload({
            "sourceType": "teams",
            "sourceName": "Linear Algebra",
            "activeCourse": "Linear Algebra",
            "confirmedCoursesOnly": True,
            "courses": ["Linear Algebra"],
            "structuredItems": [
                {
                    "externalMessageId": "assign:123",
                    "title": "Assignment 2 Matrices",
                    "type": "assignment",
                    "courseGuess": "Linear Algebra",
                    "dueAt": "2026-12-29T21:59:00Z",
                    "author": "Dr. Sara",
                    "notes": "Solve all matrix problems",
                    "attachmentMeta": [{"name": "Assignment_2.pdf", "url": "https://example.sharepoint.com/Assignment_2.pdf"}],
                }
            ],
            "items": [],
        })
        self.assertTrue(res["ok"])
        self.assertEqual(res["addedCount"], 1)
        self.assertEqual(len(self.test_db["tasks"]), 1)
        self.assertEqual(self.test_db["tasks"][0]["externalMessageId"], "assign:123")

        res_wa = masar_server.ingest_synced_payload({
            "sourceType": "whatsapp",
            "sourceName": "دفعة حاسبات 2026",
            "activeCourse": "دفعة حاسبات 2026",
            "confirmedCoursesOnly": True,
            "courses": [],
            "items": [
                {
                    "rawText": "[Posted: 2026-12-22T18:00:00Z]\nيا جماعة احتمال في كلام عن تغيير ميعاد السكشن الأسبوع ده",
                    "courseGuess": "دفعة حاسبات 2026",
                    "attachmentUrls": [],
                }
            ],
        })
        self.assertTrue(res_wa["ok"])
        self.assertEqual(res_wa["reviewQueuedCount"], 1)
        self.assertEqual(len(self.test_db["reviewInbox"]), 1)

    def test_upload_missing_pdf_backfills_due_and_queues_exam_schedule(self):
        task = {
            "id": "task_assign_1",
            "semesterId": self.test_db["settings"]["activeSemesterId"],
            "courseId": "crs_la",
            "title": "Assignment 3",
            "type": "assignment",
            "status": "todo",
            "dueAt": "",
            "attachments": [{"id": "att_1", "name": "Assignment_3.pdf", "originalUrl": "https://example.sharepoint.com/Assignment_3.pdf"}],
            "sentReminderKeys": [],
            "studyBlocks": [],
        }
        self.test_db["tasks"].append(task)

        missing = masar_server.find_missing_pdfs([
            {"name": "Assignment_3.pdf", "url": "https://example.sharepoint.com/Assignment_3.pdf", "course": "Linear Algebra", "sizeBytes": 1000},
            {"name": "TooBig.pdf", "url": "https://example.sharepoint.com/TooBig.pdf", "course": "Linear Algebra", "sizeBytes": 99 * 1024 * 1024},
        ])
        self.assertEqual(len(missing), 1)
        self.assertEqual(missing[0]["name"], "Assignment_3.pdf")

        assign_pdf = _make_pdf_bytes([
            "Assignment 3 Linear Algebra",
            "Details are attached here.",
            "Deadline: 28 December 2026 11:59 PM",
        ])
        up1 = masar_server.process_synced_pdf_upload({
            "fileName": "Assignment_3.pdf",
            "courseName": "Linear Algebra",
            "taskId": "task_assign_1",
            "sourceUrl": "https://example.sharepoint.com/Assignment_3.pdf",
            "sourceType": "teams",
            "base64Data": base64.b64encode(assign_pdf).decode("ascii"),
        })
        self.assertTrue(up1["ok"])
        self.assertTrue(up1["fileId"].startswith("f_"))
        self.assertEqual(task["attachments"][0]["localFileId"], up1["fileId"])
        self.assertIn("2026-12-28", task["dueAt"])

        sched_pdf = _make_pdf_bytes([
            "Final Exam Schedule Fall 2026",
            "Date       Time            Course            Hall",
            "2027-01-10 09:00 - 11:00   Linear Algebra    Hall 3",
        ])
        up2 = masar_server.process_synced_pdf_upload({
            "fileName": "Final_Exam_Schedule.pdf",
            "courseName": "Linear Algebra",
            "sourceType": "teams",
            "base64Data": base64.b64encode(sched_pdf).decode("ascii"),
        })
        self.assertTrue(up2["ok"])
        self.assertTrue(up2["isExamSchedule"])
        self.assertTrue(any(it.get("kind") == "exam_schedule" for it in self.test_db["reviewInbox"]))


class TestExtensionV4AndReleaseBundle(unittest.TestCase):
    def test_extension_v4_manifest_and_modules(self):
        files = extension_builder.build_extension_files("http://127.0.0.1:47821", "msr_test", ["CS101"])
        manifest = json.loads(files["manifest.json"])
        self.assertEqual(manifest["version"], "4.3.0")
        self.assertIn("contextMenus", manifest["permissions"])
        self.assertIn("sidePanel", manifest["permissions"])
        self.assertIn("notifications", manifest["permissions"])

        hook_entry = next(
            (cs for cs in manifest["content_scripts"] if "teams-net-hook.js" in (cs.get("js") or [])),
            None,
        )
        self.assertIsNotNone(hook_entry)
        self.assertEqual(hook_entry.get("world"), "MAIN")
        self.assertEqual(hook_entry.get("run_at"), "document_start")
        self.assertIn("https://*.cloud.microsoft/*", hook_entry.get("matches") or [])

        for icon_name in ("icon16.png", "icon48.png", "icon128.png"):
            self.assertIn(icon_name, files)
            self.assertIsInstance(files[icon_name], bytes)
            self.assertTrue(files[icon_name].startswith(b"\x89PNG\r\n\x1a\n"))

        self.assertIn("teams-net-hook.js", files)
        self.assertIn("teams-scanners.js", files)
        self.assertIn("PdfDownloadQueue", files["background.js"])
        self.assertIn("chrome.contextMenus", files["background.js"])
        self.assertIn("setBadgeText", files["background.js"])
        self.assertIn("externalMessageId", files["background.js"])
        self.assertIn("CATALOG_READ_ERROR", files["background.js"])
        self.assertIn("pendingDiffBatch", files["background.js"])
        self.assertIn("MASAR_FETCH_PDF_BYTES", files["teams-content.js"])
        self.assertIn("+ مسار", files["teams-content.js"])
        self.assertIn("+ مسار", files["whatsapp-content.js"])
        self.assertIn("waLastSig", files["whatsapp-content.js"])
        self.assertIn("MASAR_UPLOAD_PDF", files["whatsapp-content.js"])
        self.assertIn("مزامنة ذكية شاملة", files["popup.html"])
        self.assertIn("diagBtn", files["popup.html"])
        self.assertIn("exportCfgBtn", files["popup.html"])

    def test_release_builder_includes_pdf_library(self):
        self.assertIn("pdf_library.py", release_builder.ALLOWED_APP_PY_FILES)


if __name__ == "__main__":
    unittest.main()
