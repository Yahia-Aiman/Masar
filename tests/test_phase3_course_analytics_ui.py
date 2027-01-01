#!/usr/bin/env python3
"""
Phase 3 Automated Verification Suite:
- Backend courseGradeConfigs persistence, GET /api/grades/analytics, enriched GET /api/grades/me,
  POST /api/grades/course-config (presets 60/40 & 50/50, custom sum != 100 allowed, invalid rejected, reset).
- Privacy isolation: ZERO peer names/IDs/scores in /api/grades/me, /api/grades/analytics,
  firebase_sync.build_per_student_grade_payloads, and grades_engine.sanitize_personal_grades_cache.
- Static UI/CSS/allowlist/parity checks for Phase 3 deliverables.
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
import grades_engine  # noqa: E402
import grading_leaderboard_engine  # noqa: E402
import masar_server  # noqa: E402


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _sample_sheets():
    return [
        {
            "id": "gs_la_mid",
            "courseId": "cat_la",
            "courseName": "Linear Algebra",
            "courseCode": "CRS101",
            "assessmentName": "Midterm",
            "maxScore": 40,
            "records": {
                "2500001": {"studentId": "2500001", "studentName": "Alice Secret", "score": 40, "absent": False},
                "2500002": {"studentId": "2500002", "studentName": "Bob Peer", "score": 37, "absent": False},
                "2500003": {"studentId": "2500003", "studentName": "Carol Peer", "score": 30, "absent": False},
                "2500004": {"studentId": "2500004", "studentName": "Dave Peer", "score": 25, "absent": False},
                "2500005": {"studentId": "2500005", "studentName": "Eve Peer", "score": 10, "absent": False},
            },
        },
        {
            "id": "gs_la_cw",
            "courseId": "cat_la",
            "courseName": "MATH101",
            "courseCode": "CRS101",
            "assessmentName": "Quiz Total",
            "maxScore": 30,
            "records": {
                "2500001": {"studentId": "2500001", "studentName": "Alice Secret", "score": 30, "absent": False},
                "2500002": {"studentId": "2500002", "studentName": "Bob Peer", "score": 30, "absent": False},
                "2500003": {"studentId": "2500003", "studentName": "Carol Peer", "score": 30, "absent": False},
                "2500004": {"studentId": "2500004", "studentName": "Dave Peer", "score": 30, "absent": False},
                "2500005": {"studentId": "2500005", "studentName": "Eve Peer", "score": 10, "absent": False},
            },
        },
    ]


class Phase3EngineAndSyncTests(unittest.TestCase):
    def test_stats_include_pass_and_top_tier_and_stats_only_summary_works(self):
        lb = grading_leaderboard_engine.compute_leaderboard_from_masar_sheets(_sample_sheets())
        la = lb["courses"][0]
        st = la["stats"]
        self.assertEqual(st["cohortSize"], 5)
        self.assertEqual(st["passCount"], 4)     # 60,60,60,55 >= 30; 20 < 30
        self.assertEqual(st["topTierCount"], 4)  # 60,60,60,55 >= 54; 20 < 54

        stats_only = {"config": la["config"], "stats": st}
        ar_txt = grading_leaderboard_engine.build_shareable_course_summary(stats_only, "ar")
        en_txt = grading_leaderboard_engine.build_shareable_course_summary(stats_only, "en")
        self.assertIn("الناجحون (≥50%): 4", ar_txt)
        self.assertIn("المتميزون (≥90%): 4", ar_txt)
        self.assertIn("Pass (>=50%): 4", en_txt)
        self.assertIn("Top Tier (>=90%): 4", en_txt)
        for forbidden in ("Alice", "Bob", "Carol", "Dave", "Eve", "2500001", "2500002"):
            self.assertNotIn(forbidden, ar_txt)
            self.assertNotIn(forbidden, en_txt)

    def test_firebase_payloads_include_analytics_with_zero_peer_pii(self):
        db = {
            "settings": {"courseGradeConfigs": {"linear-algebra": {"officialCourseworkMax": 60, "officialFinalMax": 40}}},
            "courses": [{"id": "cat_la", "name": "Linear Algebra", "code": "CRS101"}],
            "gradeSheets": _sample_sheets(),
        }
        payloads = firebase_sync.build_per_student_grade_payloads(db)
        self.assertIn("2500001", payloads)
        p1 = payloads["2500001"]
        self.assertIn("courseAnalytics", p1)
        self.assertIn("courseGradeConfigs", p1)
        self.assertIn("linear-algebra", p1["courseAnalytics"])
        self.assertEqual(p1["courses"][0]["canonicalCourseId"], "linear-algebra")

        stu = p1["courseAnalytics"]["linear-algebra"]["student"]
        self.assertEqual(stu["rawScore"], 70)
        self.assertEqual(stu["effectiveScore"], 60)
        self.assertEqual(stu["overflowBonus"], 10)
        self.assertEqual(stu["courseRank"], 1)

        serialized = json.dumps(p1, ensure_ascii=False)
        for peer in ("Bob Peer", "Carol Peer", "Dave Peer", "Eve Peer", "2500002", "2500003", "2500004", "2500005", "_realName", "_realId"):
            self.assertNotIn(peer, serialized)

    def test_sanitize_cache_preserves_analytics_and_strips_records(self):
        raw = {
            "ok": True,
            "needsOnboarding": False,
            "profile": {"fullName": "Alice", "universityId": "2500001"},
            "courses": [{
                "courseId": "cat_la",
                "canonicalCourseId": "linear-algebra",
                "courseName": "Linear Algebra",
                "courseCode": "CRS101",
                "color": "#6874ee",
                "assessments": [{"sheetId": "s1", "name": "Mid", "score": 30, "maxScore": 40, "absent": False, "percentage": 75}],
                "earnedTotal": 30,
                "gradedMaxTotal": 40,
                "percentage": 75,
                "hasPublishedGrades": True,
            }],
            "summary": {"totalEarned": 30, "totalGradedMax": 40, "percentage": 75, "assessmentCount": 1, "courseCount": 1},
            "courseGradeConfigs": {"linear-algebra": {"officialCourseworkMax": 50, "officialFinalMax": 50}},
            "courseAnalytics": {
                "linear-algebra": {
                    "config": {"officialCourseworkMax": 50, "officialFinalMax": 50, "_secret": 1},
                    "stats": {"cohortSize": 5, "effectiveAvg": 44, "records": [{"studentName": "LEAK"}]},
                    "student": {"rawScore": 70, "effectiveScore": 50, "studentName": "LEAK", "studentId": "2500002"},
                }
            },
        }
        cleaned = grades_engine.sanitize_personal_grades_cache(raw)
        self.assertEqual(cleaned["courses"][0]["canonicalCourseId"], "linear-algebra")
        self.assertEqual(cleaned["courseGradeConfigs"]["linear-algebra"]["officialCourseworkMax"], 50.0)
        an = cleaned["courseAnalytics"]["linear-algebra"]
        self.assertNotIn("_secret", an["config"])
        self.assertNotIn("records", an["stats"])
        self.assertNotIn("studentName", an["student"])
        self.assertNotIn("studentId", an["student"])
        self.assertEqual(an["student"]["effectiveScore"], 50)


class Phase3HttpEndpointTests(unittest.TestCase):
    def setUp(self):
        self._orig_db = masar_server.DB
        self._orig_save = masar_server.save_db
        self._orig_port = masar_server.PORT
        masar_server.save_db = lambda *args, **kwargs: None
        masar_server.DB = masar_server.normalize_db({
            "settings": {
                "activeSemesterId": "sem_t",
                "studentProfile": {"fullName": "Alice", "universityId": "2500001"},
                "courseGradeConfigs": {},
            },
            "semesters": [{"id": "sem_t", "name": "Test Sem", "status": "active"}],
            "courses": [{"id": "cat_la", "semesterId": "sem_t", "name": "Linear Algebra", "code": "CRS101"}],
            "gradeSheets": _sample_sheets(),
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

    def _req(self, path, method="GET", body=None):
        headers = {
            "X-Masar-Session": masar_server.SESSION_TOKEN,
            "X-Masar-CSRF": masar_server.CSRF_TOKEN,
        }
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))

    def test_analytics_and_course_config_lifecycle(self):
        # 1. GET /api/grades/me includes courseAnalytics with zero peer PII
        code, me = self._req("/api/grades/me")
        self.assertEqual(code, 200)
        self.assertIn("courseAnalytics", me)
        la = me["courseAnalytics"]["linear-algebra"]
        self.assertEqual(la["config"]["configSource"], "default_fallback")
        self.assertEqual(la["student"]["rawScore"], 70)
        self.assertEqual(la["student"]["effectiveScore"], 60)
        self.assertEqual(la["student"]["overflowBonus"], 10)
        me_str = json.dumps(me, ensure_ascii=False)
        for peer in ("Bob Peer", "Carol Peer", "2500002", "2500003"):
            self.assertNotIn(peer, me_str)

        # 2. GET /api/grades/analytics ignores arbitrary query params
        code, an = self._req("/api/grades/analytics?studentId=2500002")
        self.assertEqual(code, 200)
        self.assertEqual(an["courseAnalytics"]["linear-algebra"]["student"]["rawScore"], 70)

        # 3. POST invalid split rejected
        code, bad1 = self._req("/api/grades/course-config", "POST", {
            "canonicalCourseId": "linear-algebra", "officialCourseworkMax": 0, "officialFinalMax": 40,
        })
        self.assertEqual(code, 400)
        code, bad2 = self._req("/api/grades/course-config", "POST", {
            "canonicalCourseId": "linear-algebra", "officialCourseworkMax": 60, "officialFinalMax": -5,
        })
        self.assertEqual(code, 400)

        # 4. POST preset 50/50 immediately recomputes effectiveScore & overflow
        code, p50 = self._req("/api/grades/course-config", "POST", {
            "canonicalCourseId": "linear-algebra", "officialCourseworkMax": 50, "officialFinalMax": 50,
        })
        self.assertEqual(code, 200)
        la50 = p50["courseAnalytics"]["linear-algebra"]
        self.assertEqual(la50["config"]["configSource"], "user_override")
        self.assertEqual(la50["student"]["effectiveScore"], 50)
        self.assertEqual(la50["student"]["overflowBonus"], 20)
        self.assertIsNone(p50["customTotalNote"])

        # 5. POST custom sum != 100 (40/30 = 70) allowed with note
        code, p70 = self._req("/api/grades/course-config", "POST", {
            "canonicalCourseId": "linear-algebra", "officialCourseworkMax": 40, "officialFinalMax": 30,
        })
        self.assertEqual(code, 200)
        self.assertEqual(p70["customTotal"], 70)
        self.assertIn("70", p70["customTotalNote"])
        self.assertEqual(p70["courseAnalytics"]["linear-algebra"]["student"]["effectiveScore"], 40)

        # 6. POST reset restores default_fallback
        code, rst = self._req("/api/grades/course-config", "POST", {"reset": True})
        self.assertEqual(code, 200)
        self.assertEqual(rst["courseGradeConfigs"], {})
        self.assertEqual(rst["courseAnalytics"]["linear-algebra"]["config"]["configSource"], "default_fallback")
        self.assertEqual(rst["courseAnalytics"]["linear-algebra"]["student"]["effectiveScore"], 60)

        # 7. POST /api/grades/assessment-category moves Midterm (40) to Final & auto-updates split (30/40)
        code, mv = self._req("/api/grades/assessment-category", "POST", {
            "sheetId": "gs_la_mid",
            "canonicalCourseId": "linear-algebra",
            "category": "final",
            "autoUpdateSplit": True,
        })
        self.assertEqual(code, 200)
        self.assertEqual(mv["assessmentCategories"]["gs_la_mid"], "final")
        self.assertEqual(mv["courseGradeConfigs"]["linear-algebra"]["officialCourseworkMax"], 30)
        self.assertEqual(mv["courseGradeConfigs"]["linear-algebra"]["officialFinalMax"], 40)
        stu_after = mv["courseAnalytics"]["linear-algebra"]["student"]
        self.assertEqual(stu_after["rawScore"], 30)
        self.assertEqual(stu_after["finalScore"], 40)
        self.assertEqual(stu_after["officialFinalScore"], 40)
        self.assertEqual(stu_after["totalOfficialCourseScore"], 70)

        # 8. Friend/Student distribution MUST get 403 on both config-mutation routes
        orig_friend = masar_server.is_friend_distribution
        try:
            masar_server.is_friend_distribution = lambda: True
            c_fc, _ = self._req("/api/grades/course-config", "POST", {
                "canonicalCourseId": "linear-algebra", "officialCourseworkMax": 90, "officialFinalMax": 10,
            })
            c_fa, _ = self._req("/api/grades/assessment-category", "POST", {
                "sheetId": "gs_la_mid", "category": "coursework",
            })
            self.assertEqual(c_fc, 403)
            self.assertEqual(c_fa, 403)
        finally:
            masar_server.is_friend_distribution = orig_friend


class Phase3StaticUiAndParityTests(unittest.TestCase):
    def test_script_wiring_and_allowlists(self):
        ui_html = (UI_DIR / "index.html").read_text(encoding="utf-8")
        mob_html = (MOBILE_DIR / "index.html").read_text(encoding="utf-8")
        self.assertLess(ui_html.index("masar-grading-engine.js"), ui_html.index("masar-personal-grades.js"))
        self.assertLess(mob_html.index("masar-grading-engine.js"), mob_html.index("masar-personal-grades.js"))
        self.assertIn("'./masar-grading-engine.js'", (MOBILE_DIR / "sw.js").read_text(encoding="utf-8"))
        self.assertIn('"masar-grading-engine.js"', (APP_DIR / "firebase_hosting_deploy.py").read_text(encoding="utf-8"))

    def test_ui_guardrails_rtl_and_required_phase3_strings(self):
        js_txt = (UI_DIR / "masar-personal-grades.js").read_text(encoding="utf-8")
        css_txt = (UI_DIR / "masar-personal-grades.css").read_text(encoding="utf-8")

        # Zero inline event handlers
        self.assertIsNone(re.search(r"\bon(?:click|change|input|submit|keydown|mouseover|focus)\s*=", js_txt, re.I))

        # RTL/bidi & tabular numerals + responsive min-width
        self.assertIn('<bdi dir="ltr" class="tabular-nums">', js_txt)
        self.assertIn("font-variant-numeric: tabular-nums", css_txt)
        self.assertIn("min-width: 0", css_txt)
        self.assertIn("@media (max-width: 420px)", css_txt)
        self.assertIn("@media (max-width: 768px)", css_txt)

        # Required Phase 3 labels & colorblind-safe symbols
        for token in (
            "تقسيمة افتراضية",
            "لا يُرحّل للفاينال",
            "قيد الرصد",
            "نسخ الملخص",
            "إعادة ضبط التقسيمات",
            "محفوظ محلياً على هذا الجهاز",
            "▲", "▼", "●", "⚠",
        ):
            self.assertIn(token, js_txt)

        # Light theme parity
        self.assertIn(':root[data-theme="light"] .pg-stats-card', css_txt)
        self.assertIn("html.light .pg-stats-card", css_txt)

    def test_paired_files_byte_identical(self):
        pairs = (
            "masar-grading-engine.js",
            "masar-personal-grades.js",
            "masar-personal-grades.css",
        )
        for name in pairs:
            self.assertEqual(_sha256(UI_DIR / name), _sha256(MOBILE_DIR / name), f"Parity drift: {name}")

    def test_overflow_bin_alias_and_resolve_config_dual_signature(self):
        import subprocess
        pg_js = (UI_DIR / "masar-personal-grades.js").read_text(encoding="utf-8")
        lb_js = (UI_DIR / "masar-leaderboard-hub.js").read_text(encoding="utf-8")
        self.assertIn("b.isOverflow || b.isOverflowBin", pg_js)
        self.assertIn("b.isOverflow || b.isOverflowBin", lb_js)
        self.assertIn("بدون فاينال", pg_js)
        self.assertIn("بدون فاينال", lb_js)
        self.assertIn("data-pg-drop-bucket", pg_js)
        self.assertIn("moveAssessmentBucket", pg_js)
        self.assertIn("toggleCourseStats", pg_js)
        self.assertIn("expandedStatsCids", pg_js)

        # Auto-cap below 60 when no explicit override exists (e.g., 50-mark Technical Writing -> 41/50 = 82%)
        tw_sheets = [{
            "id": "gs_tw",
            "courseName": "Technical Writing Fall 2026",
            "courseCode": "CRS107",
            "assessmentName": "Total",
            "maxScore": 50,
            "records": {"2605560": {"studentId": "2605560", "studentName": "Student A", "score": 41}},
        }]
        tw_lb = grading_leaderboard_engine.compute_leaderboard_from_masar_sheets(tw_sheets)
        tw_c = tw_lb["courses"][0]
        self.assertEqual(tw_c["config"]["officialCourseworkMax"], 50.0)
        self.assertEqual(tw_c["config"]["officialFinalMax"], 50.0)
        self.assertEqual(tw_c["records"][0]["effectiveScore"], 41.0)
        self.assertEqual(tw_c["records"][0]["effectiveMax"], 50.0)

        check = subprocess.run(
            [
                "node", "-e",
                "const e=require(process.argv[1]);"
                "const ov={'programming-1':{officialCourseworkMax:65,officialFinalMax:40},'technical-writing':{officialCourseworkMax:50,officialFinalMax:0}};"
                "const a=e.resolveCourseGradeConfig('programming-1','Programming I','CRS100',ov);"
                "const b=e.resolveCourseGradeConfig('programming-1',{displayName:'Programming I',courseCode:'CRS100',userOverrides:ov});"
                "const c=e.resolveCourseGradeConfig('technical-writing',{displayName:'Tech Writing',courseCode:'CRS107',userOverrides:ov});"
                "if(a.officialCourseworkMax!==65||b.officialCourseworkMax!==65||b.configSource!=='user_override'||c.officialCourseworkMax!==50||c.officialFinalMax!==0) process.exit(1);"
                "console.log('DUAL_SIG_OK');",
                str(UI_DIR / "masar-grading-engine.js"),
            ],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(check.returncode, 0, check.stderr)
        self.assertIn("DUAL_SIG_OK", check.stdout)

    def test_student_mobile_mode_is_readonly_and_ignores_tampered_local_overrides(self):
        import subprocess
        js_vm = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const store = {
  'masar.courseGradeConfigs.v1': JSON.stringify({ 'programming-1': { officialCourseworkMax: 999, officialFinalMax: 0 } }),
};
const ctx = {
  console,
  location: { hostname: 'masar-c074a.web.app', protocol: 'https:' },
  localStorage: {
    getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  },
  document: { querySelector: () => null, addEventListener: () => {} },
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('D:/gemini/Masar/mobile/masar-grading-engine.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync('D:/gemini/Masar/mobile/masar-personal-grades.js', 'utf8'), ctx);
const html = ctx.MasarPersonalGrades.renderSection({
  courses: [],
  studentProfile: { fullName: 'Student A', universityId: '2600001' },
  myGradesCache: {
    ok: true,
    needsOnboarding: false,
    profile: { fullName: 'Student A', universityId: '2600001' },
    courseGradeConfigs: { 'programming-1': { officialCourseworkMax: 65, officialFinalMax: 35 } },
    assessmentCategories: {},
    courses: [{
      courseId: 'c1', canonicalCourseId: 'programming-1', courseName: 'Programming I', courseCode: 'CRS100',
      color: '#6874ee', hasPublishedGrades: true, earnedTotal: 58, gradedMaxTotal: 65, percentage: 89.2,
      assessments: [{ sheetId: 's1', name: 'Midterm', score: 58, maxScore: 65, absent: false, percentage: 89.2 }],
    }],
    summary: { totalEarned: 58, totalGradedMax: 65, percentage: 89.2, assessmentCount: 1, courseCount: 1 },
  },
});
assert.ok(html.includes('65 / 35'), 'Must display Admin official split 65/35');
assert.ok(!html.includes('999'), 'Must ignore tampered localStorage override');
assert.ok(!html.includes('toggleSplitEditor'), 'Students must NOT see split editor trigger');
assert.ok(!html.includes('moveAssessmentBucket'), 'Students must NOT see move buttons');
assert.ok(!html.includes('draggable="true"'), 'Students must NOT drag assessments');
assert.ok(!html.includes('resetAllSplits'), 'Students must NOT see reset button');
console.log('READONLY_UNIFIED_OK');
"""
        proc = subprocess.run(["node", "-e", js_vm], capture_output=True, text=True, encoding="utf-8", check=False)
        self.assertEqual(proc.returncode, 0, f"{proc.stdout}\n{proc.stderr}")
        self.assertIn("READONLY_UNIFIED_OK", proc.stdout)


if __name__ == "__main__":
    unittest.main()
