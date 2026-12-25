#!/usr/bin/env python3
"""Tests for:
1. Gemini 2.5 Flash Smart Reviewer (sync_engine.gemini_review_items, sanitization, auto-triage in /api/sync/ingest)
2. Desktop Review Inbox AI review/apply & Task Audit read-only preview + explicit apply endpoints
3. Explicit Upload Scope (catalog / personal / both) & Friend Desktop local-only General importer isolation
4. Simplified Mobile PWA v27 boundary (no OCR, no Admin Studio, no 'إضافة شرح'/'إضافة درجات', keeps core student features)
"""

import io
import json
import re
import sys
import unittest
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import catalog_engine
import firebase_hosting_deploy as fhd
import masar_server as srv
import sync_engine
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


def _make_fake_urlopen(payload_dict):
    body = json.dumps({
        "candidates": [{"content": {"parts": [{"text": json.dumps(payload_dict, ensure_ascii=False)}]}}]
    }).encode("utf-8")

    class _FakeResp:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self, n=-1):
            return body if n is None or n < 0 else body[:n]

    return lambda req, timeout=25: _FakeResp()


class TestGeminiSmartReviewer(unittest.TestCase):
    def test_gemini_review_items_sanitizes_verdicts_ids_and_material_dates(self):
        items = [
            {"id": "i1", "title": "Quiz 1", "type": "quiz", "textSnippet": "Quiz 1 next Sunday"},
            {"id": "i2", "title": "Hello everyone", "type": "announcement", "textSnippet": "good morning"},
            {"id": "i3", "title": "Lecture 4", "type": "material", "textSnippet": "Lec 4 PDF"},
        ]
        existing = [{"id": "t_old", "title": "Quiz 1", "type": "quiz", "courseName": "Math"}]
        fake_out = {
            "results": [
                {"id": "i1", "verdict": "duplicate", "confidence": 1.4, "reason": "مكرر مع كويز 1", "duplicateOfId": "t_old"},
                {"id": "i2", "verdict": "INVALID", "confidence": -0.2, "reason": "تحية فقط\x00"},
                {"id": "i3", "verdict": "keep", "confidence": 0.95, "reason": "محاضرة حقيقية", "suggestedType": "material", "suggestedDueAt": "2026-12-30T10:00:00Z"},
                {"id": "unknown_id", "verdict": "dismiss", "confidence": 0.99, "reason": "should drop"},
            ]
        }
        with mock.patch("urllib.request.urlopen", side_effect=_make_fake_urlopen(fake_out)):
            res = sync_engine.gemini_review_items("AIzaFakeKey", items, ["Math"], existing)
        self.assertTrue(res["ok"])
        by_id = {r["id"]: r for r in res["results"]}
        self.assertNotIn("unknown_id", by_id)
        self.assertEqual(by_id["i1"]["verdict"], "duplicate")
        self.assertEqual(by_id["i1"]["confidence"], 1.0)
        self.assertEqual(by_id["i1"]["duplicateOfId"], "t_old")
        self.assertEqual(by_id["i2"]["verdict"], "keep")
        self.assertEqual(by_id["i2"]["confidence"], 0.0)
        self.assertNotIn("\x00", by_id["i2"]["reason"])
        self.assertEqual(by_id["i3"]["suggestedDueAt"], "")

    def test_gemini_review_items_clamps_infinity_and_clears_material_due_when_type_blank(self):
        items = [{"id": "m1", "title": "Lecture 5 PDF", "type": "material", "textSnippet": "lec 5"}]
        fake_out = {
            "results": [
                {"id": "m1", "verdict": "keep", "confidence": float("inf"), "reason": "ok", "suggestedType": "", "suggestedDueAt": "2026-12-30T10:00:00Z"}
            ]
        }
        with mock.patch("urllib.request.urlopen", side_effect=_make_fake_urlopen(fake_out)):
            res = sync_engine.gemini_review_items("AIzaFakeKey", items, ["Math"], [])
        self.assertEqual(res["results"][0]["confidence"], 0.5)
        self.assertEqual(res["results"][0]["suggestedDueAt"], "")


class TestAiEndpointsAndUploadScopesServer(_IsolatedServerMixin, unittest.TestCase):
    def setUp(self):
        self.start_isolated_server()
        self.addCleanup(self.stop_isolated_server)
        with srv.DB_LOCK:
            s = srv.DB.setdefault("settings", {})
            s["adminPasscodeHash"] = catalog_engine.hash_admin_passcode("secret1234")
            s["geminiApiKey"] = "AIzaSyntheticTestKey"
            s["geminiAutoReview"] = True
            srv.DB["courses"] = [{"id": "c_math", "semesterId": s["activeSemesterId"], "name": "Linear Algebra", "color": "#5b6bf0"}]
            srv.DB["tasks"] = []
            srv.DB["reviewInbox"] = []
            srv.DB["enrolledCourseIds"] = []
            srv.DB["catalog"] = catalog_engine.default_catalog()
        st, data = self._req("POST", "/api/catalog/admin/login", {"passcode": "secret1234"})
        self.assertEqual(st, 200, data)
        self.admin_token = data["token"]

    def _req(self, method, path, body=None, headers=None, raw_bytes=None):
        url = f"http://127.0.0.1:{self._port}{path}"
        hdrs = {
            "Origin": f"http://127.0.0.1:{self._port}",
            "X-Masar-Session": srv.SESSION_TOKEN,
        }
        data = None
        if raw_bytes is not None:
            data = raw_bytes
            hdrs["Content-Type"] = "application/zip"
        elif body is not None:
            data = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        if headers:
            hdrs.update(headers)
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", errors="replace")
            try:
                return e.code, json.loads(raw)
            except Exception:
                return e.code, {"raw": raw}

    def test_review_inbox_ai_review_and_apply(self):
        with srv.DB_LOCK:
            srv.DB["reviewInbox"] = [
                {"id": "rv_keep", "kind": "task", "title": "Assignment 2", "type": "assignment", "courseId": "c_math", "status": "pending", "notes": "Submit Friday"},
                {"id": "rv_noise", "kind": "task", "title": "تمام يا شباب", "type": "announcement", "courseId": "c_math", "status": "pending", "notes": "casual chat"},
            ]
        fake_rev = {
            "ok": True,
            "engine": "gemini-2.5-flash",
            "results": [
                {"id": "rv_keep", "verdict": "keep", "confidence": 0.94, "reason": "تسليم حقيقي", "suggestedTitle": "Assignment 2 (Linear)", "suggestedType": "assignment", "suggestedCourse": "Linear Algebra", "suggestedDueAt": "2026-12-30T21:59:00Z", "duplicateOfId": ""},
                {"id": "rv_noise", "verdict": "dismiss", "confidence": 0.91, "reason": "كلام دردشة فقط", "suggestedTitle": "", "suggestedType": "", "suggestedCourse": "", "suggestedDueAt": "", "duplicateOfId": ""},
            ],
        }
        with mock.patch.object(sync_engine, "gemini_review_items", return_value=fake_rev):
            st, res = self._req("POST", "/api/review-inbox/ai-review", {})
        self.assertEqual(st, 200, res)
        self.assertEqual(res["reviewedCount"], 2)

        st2, res2 = self._req("POST", "/api/review-inbox/ai-apply", {"approveIds": ["rv_keep"], "dismissIds": ["rv_noise"]})
        self.assertEqual(st2, 200, res2)
        self.assertEqual(res2["approvedCount"], 1)
        self.assertEqual(res2["dismissedCount"], 1)
        with srv.DB_LOCK:
            self.assertEqual(srv.DB["reviewInbox"], [])
            titles = [t["title"] for t in srv.DB["tasks"]]
            self.assertIn("Assignment 2 (Linear)", titles)

    def test_audit_tasks_is_read_only_until_explicit_apply(self):
        with srv.DB_LOCK:
            sem_id = srv.DB["settings"]["activeSemesterId"]
            srv.DB["tasks"] = [
                {"id": "t_noise", "semesterId": sem_id, "courseId": "c_math", "title": "صباح الخير", "type": "announcement", "sourceType": "teams", "completed": False},
                {"id": "t_real", "semesterId": sem_id, "courseId": "c_math", "title": "Midterm Exam", "type": "exam", "sourceType": "teams", "completed": False},
            ]
        fake_rev = {
            "ok": True,
            "engine": "gemini-2.5-flash",
            "results": [
                {"id": "t_noise", "verdict": "dismiss", "confidence": 0.95, "reason": "تحية غير مهمة", "suggestedTitle": "", "suggestedType": "", "suggestedCourse": "", "suggestedDueAt": "", "duplicateOfId": ""},
                {"id": "t_real", "verdict": "keep", "confidence": 0.99, "reason": "امتحان حقيقي", "suggestedTitle": "", "suggestedType": "", "suggestedCourse": "", "suggestedDueAt": "", "duplicateOfId": ""},
            ],
        }
        with mock.patch.object(sync_engine, "gemini_review_items", return_value=fake_rev):
            st, res = self._req("POST", "/api/ai/audit-tasks", {})
        self.assertEqual(st, 200, res)
        self.assertEqual(res["scannedCount"], 2)
        with srv.DB_LOCK:
            self.assertEqual(len(srv.DB["tasks"]), 2)

        st2, res2 = self._req("POST", "/api/ai/audit-tasks/apply", {"deleteIds": ["t_noise"], "updates": []})
        self.assertEqual(st2, 200, res2)
        self.assertEqual(res2["deletedCount"], 1)
        with srv.DB_LOCK:
            self.assertEqual([t["id"] for t in srv.DB["tasks"]], ["t_real"])
            self.assertIn("t_noise", srv.DB.get("deletedIds") or {})

    def test_personal_scope_resolves_catalog_course_id_without_bogus_name(self):
        with srv.DB_LOCK:
            srv.DB["catalog"] = {
                "version": 1,
                "courses": [{"id": "cat_crs_99", "name": "Data Structures", "code": "CS201", "published": True, "lectures": [], "schedule": []}],
            }
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("General/Lec1.pdf", b"%PDF-1.4\nDS Lec 1\n")
        qs_p = urllib.parse.urlencode({"courseId": "cat_crs_99", "scope": "personal"})
        st, res = self._req("POST", f"/api/admin/import-general-zip?{qs_p}", raw_bytes=buf.getvalue(), headers={"X-Masar-Admin-Token": self.admin_token})
        self.assertEqual(st, 200, res)
        with srv.DB_LOCK:
            names = [c["name"] for c in srv.DB["courses"]]
            self.assertIn("Data Structures", names)
            self.assertNotIn("cat_crs_99", names)

    def test_ingest_auto_triage_does_not_drop_duplicate_without_id_or_high_stakes_exam(self):
        fake_rev = {
            "ok": True,
            "engine": "gemini-2.5-flash",
            "results": [
                {"id": "ing_0", "verdict": "duplicate", "confidence": 0.99, "reason": "fake dup", "suggestedTitle": "", "suggestedType": "", "suggestedCourse": "", "suggestedDueAt": "", "duplicateOfId": ""},
                {"id": "ing_1", "verdict": "dismiss", "confidence": 0.99, "reason": "uncertain exam", "suggestedTitle": "", "suggestedType": "", "suggestedCourse": "", "suggestedDueAt": "", "duplicateOfId": ""},
            ],
        }
        payload = {
            "sourceType": "teams",
            "sourceName": "Teams Test",
            "activeCourse": "Linear Algebra",
            "skipReview": True,
            "items": [
                {"title": "Quiz 3", "type": "quiz", "courseGuess": "Linear Algebra", "rawText": "Quiz 3 tomorrow at 10am in room A1", "manualClip": False},
                {"title": "Final Exam Notice", "type": "exam", "courseGuess": "Linear Algebra", "rawText": "Final Exam scheduled on 2027-01-10 at 09:00", "manualClip": False},
            ],
        }
        with mock.patch.object(sync_engine, "gemini_extract_batch", return_value={"courses": ["Linear Algebra"], "items": [
            {"isAcademicRelevant": True, "title": "Quiz 3", "type": "quiz", "courseGuess": "Linear Algebra", "dueAt": "2026-12-28T10:00:00+02:00"},
            {"isAcademicRelevant": True, "title": "Final Exam Notice", "type": "exam", "courseGuess": "Linear Algebra", "dueAt": "2027-01-10T09:00:00+02:00"},
        ]}), mock.patch.object(sync_engine, "gemini_review_items", return_value=fake_rev):
            out = srv.ingest_synced_payload(payload)
        self.assertTrue(out.get("ok"), out)
        self.assertEqual(out.get("aiDismissedCount"), 0)
        self.assertEqual(out.get("aiDuplicateCount"), 0)
        with srv.DB_LOCK:
            self.assertGreaterEqual(len(srv.DB["reviewInbox"]), 2)

    def test_upload_scopes_personal_catalog_both_and_friend_desktop_isolation(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("General/Class Materials/Week 1/Lec1.pdf", b"%PDF-1.4\nlecture one\n")
            zf.writestr("General/Empty Notes/", b"")
        zip_bytes = buf.getvalue()

        qs_p = urllib.parse.urlencode({"courseName": "Private Course", "scope": "personal"})
        st, res = self._req("POST", f"/api/admin/import-general-zip?{qs_p}", raw_bytes=zip_bytes, headers={"X-Masar-Admin-Token": self.admin_token})
        self.assertEqual(st, 200, res)
        self.assertEqual(res["scope"], "personal")
        with srv.DB_LOCK:
            self.assertEqual(srv.DB["catalog"]["courses"], [])
            self.assertTrue(any(c["name"] == "Private Course" for c in srv.DB["courses"]))
            self.assertTrue(any(t["type"] == "material" and t["source"] == "teams" for t in srv.DB["tasks"]))

        qs_b = urllib.parse.urlencode({"courseName": "Shared Plus Mine", "scope": "both"})
        st, res = self._req("POST", f"/api/admin/import-general-zip?{qs_b}", raw_bytes=zip_bytes, headers={"X-Masar-Admin-Token": self.admin_token})
        self.assertEqual(st, 200, res)
        self.assertEqual(res["scope"], "both")
        with srv.DB_LOCK:
            self.assertTrue(any(c["name"] == "Shared Plus Mine" for c in srv.DB["catalog"]["courses"]))
            self.assertTrue(any(c["name"] == "Shared Plus Mine" for c in srv.DB["courses"]))
            self.assertIn(res["courseId"], srv.DB["enrolledCourseIds"])

        with mock.patch.object(srv, "is_friend_distribution", return_value=True):
            tiny_zip = b"PK\x05\x06" + b"\x00" * 18
            st_adm, _ = self._req("POST", f"/api/admin/import-general-zip?{qs_b}", raw_bytes=tiny_zip, headers={"X-Masar-Admin-Token": self.admin_token})
            self.assertEqual(st_adm, 403)
            qs_f = urllib.parse.urlencode({"courseName": "Friend Local Course"})
            st_loc, res_loc = self._req("POST", f"/api/local/import-general-zip?{qs_f}", raw_bytes=zip_bytes)
            self.assertEqual(st_loc, 200, res_loc)
            self.assertEqual(res_loc["scope"], "personal")
            with srv.DB_LOCK:
                self.assertTrue(any(c["name"] == "Friend Local Course" for c in srv.DB["courses"]))
                self.assertFalse(any(c["name"] == "Friend Local Course" for c in srv.DB["catalog"]["courses"]))


class TestMobilePwaV27Simplified(unittest.TestCase):
    def test_mobile_removes_ocr_admin_and_upload_buttons_while_keeping_student_features(self):
        self.assertFalse((ROOT / "mobile" / "image-ocr.js").exists())
        self.assertFalse((ROOT / "mobile" / "masar-admin-studio.js").exists())
        self.assertFalse((ROOT / "mobile" / "masar-admin-studio.css").exists())
        for tok in ("image-ocr.js", "masar-admin-studio.js", "masar-admin-studio.css"):
            self.assertNotIn(tok, fhd.ALLOWED_DEPLOY_FILES)

        mob_html = (ROOT / "mobile" / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("image-ocr.js", mob_html)
        self.assertNotIn("masar-admin-studio", mob_html)

        mob_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertNotIn('data-act="imageOcr"', mob_js)
        self.assertNotIn("openAdminStudio", mob_js)
        self.assertNotIn("إضافة شرح", mob_js)
        self.assertNotIn("إضافة درجات", mob_js)
        for keep in ("openCatalogPicker", "previewModal", "MasarTeamsExplorer", "MasarPersonalGrades", "إضافة مهمة شخصية"):
            self.assertIn(keep, mob_js, f"Missing student feature {keep!r} in mobile-app.js")

        defined = set(re.findall(r"case\s+'([A-Za-z0-9_]+)'\s*:", mob_js))
        used = set(re.findall(r'data-act="([A-Za-z0-9_]+)"', mob_html + "\n" + mob_js))
        self.assertEqual(sorted(used - defined), [])

        desk_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("aiReviewInbox", desk_js)
        self.assertIn("aiAuditTasks", desk_js)
        self.assertIn("localImportGeneral", desk_js)
        self.assertIn("window.MASAR_IS_FRIEND_DIST", desk_js)
        cat_js = (ROOT / "app" / "ui" / "masar-catalog.js").read_text(encoding="utf-8")
        self.assertIn("isFriendDesktop", cat_js)


if __name__ == "__main__":
    unittest.main()
