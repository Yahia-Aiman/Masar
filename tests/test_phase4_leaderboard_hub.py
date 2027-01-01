#!/usr/bin/env python3
"""
Phase 4 Automated Verification Suite:
- Compact scrubbed leaderboard payload (dual-tier Official vs Provisional, distinct anonymous tokens,
  visible anonymous rows, coursework_only vs with_finals).
- GET /api/grades/leaderboard HTTP endpoint (auth required, query studentId ignored).
- firebase_sync.build_public_leaderboard_payload & mobile/firestore.rules `public/leaderboard`.
- Static UI/CSS/deep-link/allowlist/parity checks for MasarLeaderboardHub.
"""

import hashlib
import json
import re
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
UI_DIR = APP_DIR / "ui"
MOBILE_DIR = ROOT / "mobile"
sys.path.insert(0, str(APP_DIR))

import firebase_sync  # noqa: E402
import grading_leaderboard_engine  # noqa: E402
import masar_server  # noqa: E402


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _multi_course_sheets():
    return [
        {
            "id": "gs_la",
            "courseId": "cat_la",
            "courseName": "Linear Algebra",
            "courseCode": "CRS101",
            "assessmentName": "CW",
            "maxScore": 70,
            "records": {
                "1001": {"studentId": "1001", "studentName": "Alice Official", "score": 54, "absent": False},
                "1002": {"studentId": "1002", "studentName": "Secret Anon Name", "score": 70, "absent": False},
                "1003": {"studentId": "1003", "studentName": "Charlie Single", "score": 59, "absent": False},
            },
        },
        {
            "id": "gs_dm",
            "courseId": "cat_dm",
            "courseName": "Discrete Math",
            "courseCode": "CRS102",
            "assessmentName": "CW",
            "maxScore": 60,
            "records": {
                "1001": {"studentId": "1001", "studentName": "Alice Official", "score": 54, "absent": False},
                "1002": {"studentId": "1002", "studentName": "Secret Anon Name", "score": 50, "absent": False},
            },
        },
    ]


class Phase4CompactPayloadTests(unittest.TestCase):
    def test_compact_payload_dual_tier_and_anonymous_scrub(self):
        pkg = grading_leaderboard_engine.build_compact_leaderboard_payload(
            _multi_course_sheets(),
            anonymous_ids=["1002"],
            official_min_courses=2,
        )
        self.assertEqual(pkg["v"], 1)
        self.assertEqual(len(pkg["c"]), 2)
        serialized = json.dumps(pkg, ensure_ascii=False)
        self.assertNotIn("Secret Anon Name", serialized)
        self.assertNotIn('"1002"', serialized)
        self.assertNotIn("_realName", serialized)
        self.assertNotIn("_realId", serialized)

        ov_cw = pkg["overall"]["coursework_only"]
        official = ov_cw["official"]
        provisional = ov_cw["provisional"]
        self.assertEqual(len(official), 2)
        self.assertEqual(len(provisional), 1)
        self.assertEqual(official[0][1], 1)
        self.assertEqual(official[0][6], 1)
        self.assertAlmostEqual(official[0][5], 91.67, places=2)
        self.assertEqual(official[1][1], 0)
        self.assertEqual(official[1][6], 2)
        self.assertEqual(provisional[0][2], 1)
        self.assertAlmostEqual(provisional[0][5], 98.33, places=2)

        anon_overall_tok = official[0][0]
        la_course = next(x for x in pkg["c"] if x["id"] == "linear-algebra")
        dm_course = next(x for x in pkg["c"] if x["id"] == "discrete-math")
        la_anon_tok = next(r[0] for r in la_course["rows"] if r[1] == 1)
        dm_anon_tok = next(r[0] for r in dm_course["rows"] if r[1] == 1)
        self.assertEqual(len({anon_overall_tok, la_anon_tok, dm_anon_tok}), 3)

    def test_firebase_public_leaderboard_helper_and_rules(self):
        db = {
            "settings": {"courseGradeConfigs": {}, "anonymousStudentIds": ["1002"]},
            "courses": [{"id": "cat_la", "name": "Linear Algebra", "code": "CRS101"}],
            "gradeSheets": _multi_course_sheets(),
        }
        pub = firebase_sync.build_public_leaderboard_payload(db)
        self.assertEqual(pub["v"], 1)
        self.assertIn("generatedAt", pub)
        self.assertNotIn("Secret Anon Name", json.dumps(pub, ensure_ascii=False))

        rules = (MOBILE_DIR / "firestore.rules").read_text(encoding="utf-8")
        self.assertIn("match /public/leaderboard {", rules)
        seg = rules.split("match /public/leaderboard {", 1)[1].split("}", 1)[0]
        self.assertIn("allow get: if isSignedIn();", seg)
        self.assertIn("allow list: if false;", seg)
        self.assertIn("allow create, update: if isAdmin()", seg)


class Phase4HttpEndpointTests(unittest.TestCase):
    def setUp(self):
        self._orig_db = masar_server.DB
        self._orig_save = masar_server.save_db
        self._orig_port = masar_server.PORT
        masar_server.save_db = lambda *args, **kwargs: None
        masar_server.DB = masar_server.normalize_db({
            "settings": {
                "activeSemesterId": "sem_t",
                "studentProfile": {"fullName": "Alice Official", "universityId": "1001"},
                "courseGradeConfigs": {},
                "anonymousStudentIds": ["1002"],
            },
            "semesters": [{"id": "sem_t", "name": "Test Sem", "status": "active"}],
            "courses": [
                {"id": "cat_la", "semesterId": "sem_t", "name": "Linear Algebra", "code": "CRS101"},
                {"id": "cat_dm", "semesterId": "sem_t", "name": "Discrete Math", "code": "CRS102"},
            ],
            "gradeSheets": _multi_course_sheets(),
        })
        self.server = masar_server.ThreadingHTTPServer(("127.0.0.1", 0), masar_server.MasarHandler)
        self.port = self.server.server_address[1]
        masar_server.PORT = self.port
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        masar_server.DB = self._orig_db
        masar_server.save_db = self._orig_save
        masar_server.PORT = self._orig_port

    def _get(self, path, authed=True):
        headers = {}
        if authed:
            headers["X-Masar-Session"] = masar_server.SESSION_TOKEN
            headers["X-Masar-CSRF"] = masar_server.CSRF_TOKEN
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))

    def test_leaderboard_endpoint_auth_and_query_guard(self):
        unauth_code, _ = self._get("/api/grades/leaderboard", authed=False)
        self.assertEqual(unauth_code, 403)

        code, body = self._get("/api/grades/leaderboard?studentId=1003")
        self.assertEqual(code, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["viewerId"], "1001")
        self.assertEqual(body["payload"]["v"], 1)
        self.assertNotIn("Secret Anon Name", json.dumps(body, ensure_ascii=False))


class Phase4StaticUiAndParityTests(unittest.TestCase):
    def test_wiring_and_allowlists(self):
        ui_html = (UI_DIR / "index.html").read_text(encoding="utf-8")
        mob_html = (MOBILE_DIR / "index.html").read_text(encoding="utf-8")
        self.assertIn("masar-leaderboard-hub.js", ui_html)
        self.assertIn("masar-leaderboard-hub.css", ui_html)
        self.assertIn("masar-leaderboard-hub.js", mob_html)
        self.assertIn("masar-leaderboard-hub.css", mob_html)

        sw_txt = (MOBILE_DIR / "sw.js").read_text(encoding="utf-8")
        self.assertIn("'./masar-leaderboard-hub.js'", sw_txt)
        self.assertIn("'./masar-leaderboard-hub.css'", sw_txt)

        dep_txt = (APP_DIR / "firebase_hosting_deploy.py").read_text(encoding="utf-8")
        self.assertIn('"masar-leaderboard-hub.js"', dep_txt)
        self.assertIn('"masar-leaderboard-hub.css"', dep_txt)

        app_js = (UI_DIR / "app.js").read_text(encoding="utf-8")
        mob_js = (MOBILE_DIR / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn("MasarLeaderboardHub", app_js)
        self.assertIn("MasarLeaderboardHub", mob_js)
        self.assertIn("pullPublicLeaderboardFromCloud", mob_js)

    def test_hub_ui_guardrails_deep_links_and_required_tokens(self):
        js_txt = (UI_DIR / "masar-leaderboard-hub.js").read_text(encoding="utf-8")
        css_txt = (UI_DIR / "masar-leaderboard-hub.css").read_text(encoding="utf-8")

        self.assertIsNone(re.search(r"\bon(?:click|change|input|submit|keydown|mouseover|focus)\s*=", js_txt, re.I))
        self.assertIn('<bdi dir="ltr" class="tabular-nums">', js_txt)
        self.assertIn("min-width: 0", css_txt)
        self.assertIn("@media (max-width: 420px)", css_txt)
        self.assertIn(':root[data-theme="light"] .lb-row-card', css_txt)
        self.assertIn("html.light .lb-row-card", css_txt)

        for token in (
            "الترتيب الرسمي",
            "ترتيب مؤقت (حمل جزئي)",
            "أعمال السنة فقط",
            "الإجمالي بالفاينال",
            "تفاصيل المواد",
            "نسخ الرابط",
            "نسخ الملخص",
            "25 صف",
            "50 صف",
            "ملاحظة شفافية",
            "طالب مجهول",
        ):
            self.assertIn(token, js_txt)

        self.assertNotIn("sp.set('studentId'", js_txt)
        self.assertNotIn("sp.set('currentUserId'", js_txt)

    def test_paired_files_byte_identical(self):
        for name in (
            "masar-grading-engine.js",
            "masar-personal-grades.js",
            "masar-personal-grades.css",
            "masar-leaderboard-hub.js",
            "masar-leaderboard-hub.css",
        ):
            self.assertEqual(_sha256(UI_DIR / name), _sha256(MOBILE_DIR / name), f"Parity drift: {name}")


if __name__ == "__main__":
    unittest.main()
