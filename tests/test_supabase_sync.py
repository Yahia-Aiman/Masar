#!/usr/bin/env python3
"""
Verification Suite for Supabase Migration, Cloud Backend Router, Cloudflare Pages Deployer,
DPAPI Secret Redaction, and Global Leaderboard Privacy Mode (`leaderboardPeersHidden`).
"""

import json
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import cloud_backend  # noqa: E402
import cloudflare_pages_deploy  # noqa: E402
import firebase_sync  # noqa: E402
import secret_store  # noqa: E402
import supabase_sync  # noqa: E402


class TestSupabaseMigrationAndGlobalPrivacy(unittest.TestCase):
    def _sample_sheets(self):
        return [
            {
                "id": "s1",
                "courseId": "c_math",
                "courseName": "Linear Algebra",
                "assessmentName": "Mid",
                "maxScore": 30,
                "records": {
                    "2605001": {"studentId": "2605001", "studentName": "Student One", "score": 28},
                    "2605002": {"studentId": "2605002", "studentName": "Student Two", "score": 25},
                    "2605003": {"studentId": "2605003", "studentName": "Student Three", "score": 20},
                },
            }
        ]

    def test_01_cloud_backend_routing_defaults_safely_to_firebase(self):
        self.assertEqual(cloud_backend.get_cloud_provider({"settings": {}}), "firebase")
        self.assertIs(cloud_backend.get_cloud_backend({"settings": {}}), firebase_sync)
        with mock.patch.object(supabase_sync, "load_default_supabase_config", return_value={"url": "", "publishableKey": ""}):
            self.assertEqual(
                cloud_backend.get_cloud_provider({"settings": {"cloudProvider": "supabase", "supabaseConfig": {"url": "https://x.supabase.co"}}}),
                "firebase",
            )
        sb_db = {
            "settings": {
                "cloudProvider": "supabase",
                "supabaseConfig": {"url": "https://x.supabase.co", "publishableKey": "sb_publishable_demo"},
            }
        }
        self.assertEqual(cloud_backend.get_cloud_provider(sb_db), "supabase")
        self.assertIs(cloud_backend.get_cloud_backend(sb_db), supabase_sync)

    def test_02_global_privacy_strips_every_peer_row_and_identity(self):
        db = {
            "settings": {"leaderboardPeersHidden": True},
            "gradeSheets": self._sample_sheets(),
            "courses": [],
        }
        pub = firebase_sync.build_public_leaderboard_payload(db)
        self.assertTrue(pub["peersHidden"])
        self.assertEqual(pub["s"], {})
        self.assertEqual(pub["overall"]["coursework_only"]["official"], [])
        self.assertEqual(pub["overall"]["coursework_only"]["provisional"], [])
        self.assertEqual(pub["overall"]["officialCount"], 3)
        self.assertTrue(all(c["rows"] == [] for c in pub["c"]))
        raw = json.dumps(pub)
        self.assertNotIn("Student One", raw)
        self.assertNotIn("Student Two", raw)
        self.assertNotIn("2605001", raw)
        self.assertNotIn("2605002", raw)

    def test_03_overall_rank_summary_is_strictly_self_only(self):
        db = {
            "settings": {"leaderboardPeersHidden": True},
            "gradeSheets": self._sample_sheets(),
            "courses": [],
        }
        payloads = firebase_sync.build_per_student_grade_payloads(db, ["2605002"])
        p2 = payloads["2605002"]
        ov = p2["overallRankSummary"]
        self.assertIsNotNone(ov)
        self.assertEqual(ov["rank"], 2)
        self.assertEqual(ov["tierTotal"], 3)
        raw = json.dumps(p2)
        self.assertNotIn("Student One", raw)
        self.assertNotIn("2605001", raw)
        self.assertNotIn("2605003", raw)

    def test_04_secret_store_protects_supabase_and_cloudflare_tokens(self):
        self.assertIn("supabaseRefreshToken", secret_store.SECRET_SETTING_KEYS)
        self.assertIn("cloudflareApiToken", secret_store.SECRET_SETTING_KEYS)
        self.assertIn("supabaseRefreshToken", secret_store.REDACTED_KEYS_FOR_EXPORT)
        self.assertIn("cloudflareApiToken", secret_store.REDACTED_KEYS_FOR_EXPORT)
        stripped = secret_store.strip_secrets_from_settings({
            "theme": "dark",
            "supabaseRefreshToken": "rt_secret",
            "cloudflareApiToken": "cf_secret",
        })
        self.assertEqual(stripped, {"theme": "dark"})

    def test_05_supabase_sync_bulk_upsert_preserves_claimed_uid(self):
        captured = []

        def fake_http(url, method="GET", headers=None, body_obj=None, timeout=20, allow_empty=False):
            captured.append((url, method, body_obj))
            if "/auth/v1/token" in url:
                return {"access_token": "jwt_ok", "refresh_token": "rt_new", "expires_in": 3600}
            return {}

        db = {
            "settings": {
                "cloudProvider": "supabase",
                "supabaseConfig": {"url": "https://demo.supabase.co", "publishableKey": "sb_pub"},
                "supabaseUid": "00000000-0000-0000-0000-000000000001",
                "supabaseRefreshToken": "rt_old",
            },
            "gradeSheets": self._sample_sheets(),
            "courses": [],
        }
        supabase_sync.clear_cached_id_token()
        with mock.patch.object(supabase_sync, "_http_json", side_effect=fake_http):
            res = supabase_sync.push_student_grades_to_cloud(db, include_leaderboard=False)
        self.assertTrue(res["ok"])
        self.assertEqual(res["pushedCount"], 3)
        grade_calls = [c for c in captured if "/rest/v1/student_grades" in c[0]]
        self.assertEqual(len(grade_calls), 1)
        for row in grade_calls[0][2]:
            self.assertNotIn("claimed_uid", row)
            self.assertNotIn("claimed_at", row)
        self.assertEqual(db["settings"]["supabaseRefreshToken"], "rt_new")

    def test_06_supabase_leaderboard_push_separates_public_and_admin_tables(self):
        calls = {}

        def fake_http(url, method="GET", headers=None, body_obj=None, timeout=20, allow_empty=False):
            if "/auth/v1/token" in url:
                return {"access_token": "jwt_ok", "refresh_token": "rt_old", "expires_in": 3600}
            calls[url] = body_obj
            return {}

        db = {
            "settings": {
                "cloudProvider": "supabase",
                "supabaseConfig": {"url": "https://demo.supabase.co", "publishableKey": "sb_pub"},
                "supabaseUid": "00000000-0000-0000-0000-000000000001",
                "supabaseRefreshToken": "rt_old",
                "leaderboardPeersHidden": True,
            },
            "gradeSheets": self._sample_sheets(),
            "courses": [],
        }
        supabase_sync.clear_cached_id_token()
        with mock.patch.object(supabase_sync, "_http_json", side_effect=fake_http):
            res = supabase_sync.push_public_leaderboard_to_cloud(db)
        self.assertTrue(res["ok"])
        self.assertTrue(res["peersHidden"])
        pub_key = next(k for k in calls if "/rest/v1/public_leaderboard" in k)
        adm_key = next(k for k in calls if "/rest/v1/admin_leaderboard" in k)
        pub_row = calls[pub_key][0]
        adm_row = calls[adm_key][0]
        self.assertTrue(pub_row["peers_hidden"])
        self.assertEqual(pub_row["payload"]["s"], {})
        self.assertEqual(len(adm_row["payload"]["s"]), 3)

    def test_07_cloudflare_pages_collector_uses_allowlist_and_includes_supabase_config(self):
        files = cloudflare_pages_deploy._collect_mobile_files(ROOT / "mobile")
        names = {f[1] for f in files}
        self.assertIn("index.html", names)
        self.assertIn("supabase-config.js", names)
        self.assertIn("masar-supabase-adapter.js", names)
        self.assertIn("mobile-app.js", names)
        self.assertNotIn("firestore.rules", names)


if __name__ == "__main__":
    unittest.main()
