#!/usr/bin/env python3
"""Unit tests for app/masar_ai_guardian.py."""

import os
import pathlib
import sys
import unittest
from unittest import mock

ROOT = pathlib.Path(r"D:\gemini\Masar")
sys.path.insert(0, str(ROOT / "app"))

import masar_ai_guardian  # noqa: E402


class TestMasarAiGuardian(unittest.TestCase):
    def test_grade_sensitive_items_bypass_gemini_locally(self):
        body = {
            "sourceType": "teams",
            "sourceName": "Linear Algebra",
            "items": [
                {"title": "كشف درجات الميدتيرم", "fileName": "midterm_grades.xlsx", "text": "Student scores"},
                {"title": "Lecture 1 Slides", "fileName": "lec1.pdf", "text": "Vectors"},
            ],
            "sharedFiles": [
                {"name": "quiz1_results.csv", "folder": "Grades"},
            ],
        }
        with mock.patch.dict(os.environ, {}, clear=True):
            res = masar_ai_guardian.verify_scraped_batch(body, [], {})
        self.assertTrue(res["ok"])
        self.assertTrue(res["skipped"])
        self.assertEqual(res["aiStatus"], "skipped")
        self.assertGreaterEqual(res["stats"]["privacyBypassed"], 2)
        self.assertEqual(len(res["items"]), 2)

    def test_all_grade_sensitive_returns_verified_without_calling_api(self):
        body = {
            "items": [
                {"title": "أعمال السنة", "fileName": "scores.xlsx", "text": "grades"},
            ],
            "sharedFiles": [],
        }
        with mock.patch.object(masar_ai_guardian, "_call_gemini_json", side_effect=AssertionError("Must not call Gemini")):
            res = masar_ai_guardian.verify_scraped_batch(body, [], {"geminiApiKey": "TEST_KEY"})
        self.assertTrue(res["ok"])
        self.assertEqual(res["aiStatus"], "verified")
        self.assertFalse(res["skipped"])
        self.assertEqual(res["stats"]["privacyBypassed"], 1)

    def test_disabled_mode_returns_untouched_items(self):
        items = [{"title": "Hello", "text": "Thanks!"}]
        res = masar_ai_guardian.verify_scraped_batch({"items": items, "enabled": False}, [], {"geminiApiKey": "TEST_KEY"})
        self.assertTrue(res["ok"])
        self.assertTrue(res["skipped"])
        self.assertEqual(res["aiStatus"], "disabled")
        self.assertEqual(res["items"], items)

    def test_safe_academic_download_url_allowlist(self):
        self.assertTrue(masar_ai_guardian.is_safe_academic_download_url("https://anu.sharepoint.com/sites/math/lec1.pdf"))
        self.assertTrue(masar_ai_guardian.is_safe_academic_download_url("https://drive.google.com/file/d/abc/view"))
        self.assertTrue(masar_ai_guardian.is_safe_academic_download_url("https://portal.alexu.edu.eg/files/syllabus.pdf"))
        self.assertFalse(masar_ai_guardian.is_safe_academic_download_url("http://anu.sharepoint.com/lec1.pdf"))
        self.assertFalse(masar_ai_guardian.is_safe_academic_download_url("https://localhost/secret"))
        self.assertFalse(masar_ai_guardian.is_safe_academic_download_url("https://127.0.0.1:47821/api/state"))
        self.assertFalse(masar_ai_guardian.is_safe_academic_download_url("https://192.168.1.5/file.pdf"))
        self.assertFalse(masar_ai_guardian.is_safe_academic_download_url("https://evil.example.com/payload.pdf"))

    def test_diagnose_download_failure_fallback_same_host(self):
        url = "https://anu.sharepoint.com/sites/cs/Shared%20Documents/lec2.pdf"
        with mock.patch.dict(os.environ, {}, clear=True):
            res = masar_ai_guardian.diagnose_download_failure(
                {"url": url, "httpStatus": 403, "contentType": "text/html"},
                {},
            )
        self.assertTrue(res["ok"])
        self.assertEqual(res["aiStatus"], "fallback")
        self.assertTrue(res["canAutoFix"])
        self.assertEqual(res["suggestedUrl"], url + "?download=1")

        # Non-academic host must never produce auto-fix retry URL
        res_bad = masar_ai_guardian.diagnose_download_failure(
            {"url": "https://evil.example.com/a.pdf", "httpStatus": 403, "contentType": "text/html"},
            {},
        )
        self.assertFalse(res_bad["canAutoFix"])
        self.assertNotIn("suggestedUrl", res_bad)

    def test_build_final_report_and_compat_aliases(self):
        res = masar_ai_guardian.build_final_report({
            "sessionLabel": "Teams Sync",
            "verifiedCount": 2,
            "fixedCount": 3,
            "removedNoiseCount": 4,
            "downloadAttempts": 2,
            "downloadSucceeded": 1,
            "unresolvedIssues": [
                {"category": "download", "item": "lec2.pdf", "reason": "403", "userAction": "افتح الملف داخل Teams"},
            ],
        })
        self.assertTrue(res["ok"])
        rep = res["report"]
        self.assertEqual(rep["status"], "warnings")
        self.assertIn("مراجعة 2 دفعة", rep["summary"])
        self.assertIn("تصحيح 3 عنصر", rep["summary"])
        self.assertEqual(rep["totals"]["unresolvedCount"], 1)

        san = masar_ai_guardian.sanitize_report({"sessionLabel": "Clean"})
        self.assertEqual(san["status"], "clean")

        with mock.patch.dict(os.environ, {}, clear=True):
            wrap = masar_ai_guardian.verify_extension_payload({"items": [{"title": "Lec 1"}]}, source="teams")
        self.assertTrue(wrap["ok"])
        self.assertEqual(wrap["aiStatus"], "skipped")


if __name__ == "__main__":
    unittest.main()
