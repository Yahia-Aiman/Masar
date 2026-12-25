#!/usr/bin/env python3
"""Parity, security, sync, and core logic tests for the approved Masar redesign."""

import json
import re
import shutil
import subprocess
import sys
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import firebase_hosting_deploy as fhd
import firebase_sync as fsync
import masar_server as srv
import release_builder as rb
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class TestApprovedRedesignAssetsAndSafety(unittest.TestCase):
    def test_shared_assets_identical_between_desktop_and_mobile(self):
        for fname in (
            "masar-redesign.css",
            "masar-ui-core.js",
            "masar-idb.js",
            "masar-catalog.js",
            "masar-teams-explorer.js",
            "masar-teams-explorer.css",
            "masar-personal-grades.js",
            "masar-personal-grades.css",
            "ar.ttf",
            "arb.ttf",
            "en.ttf",
            "enb.ttf",
            "evening.svg",
            "Noto-license.txt",
            "Inter-license.txt",
        ):
            desk = ROOT / "app" / "ui" / fname
            mob = ROOT / "mobile" / fname
            self.assertTrue(desk.is_file(), f"Missing {desk}")
            self.assertTrue(mob.is_file(), f"Missing {mob}")
            self.assertEqual(desk.read_bytes(), mob.read_bytes(), f"Mismatch between {desk} and {mob}")
            self.assertIn(fname, fhd.ALLOWED_DEPLOY_FILES, f"{fname} missing from ALLOWED_DEPLOY_FILES")

    def test_release_builder_allows_ttf_and_svg(self):
        self.assertIn(".ttf", rb.ALLOWED_UI_EXTS)
        self.assertIn(".svg", rb.ALLOWED_UI_EXTS)

    def test_zero_sample_data_and_zero_inline_handlers(self):
        targets = (
            ROOT / "app" / "ui" / "index.html",
            ROOT / "app" / "ui" / "app.js",
            ROOT / "app" / "ui" / "masar-ui-core.js",
            ROOT / "app" / "ui" / "masar-idb.js",
            ROOT / "app" / "ui" / "masar-catalog.js",
            ROOT / "app" / "ui" / "masar-teams-explorer.js",
            ROOT / "app" / "ui" / "masar-personal-grades.js",
            ROOT / "mobile" / "index.html",
            ROOT / "mobile" / "mobile-app.js",
            ROOT / "mobile" / "masar-ui-core.js",
            ROOT / "mobile" / "masar-idb.js",
            ROOT / "mobile" / "masar-catalog.js",
            ROOT / "mobile" / "masar-teams-explorer.js",
            ROOT / "mobile" / "masar-personal-grades.js",
        )
        inline_re = re.compile(r"\s(onclick|onchange|oninput|onsubmit|onerror|onload|onkeydown|onkeyup)=", re.I)
        for fp in targets:
            txt = fp.read_text(encoding="utf-8")
            self.assertNotIn("يحيى", txt, f"Sample name leaked into {fp}")
            self.assertNotIn("new Date(2026, 11, 24", txt, f"Fixed sample date leaked into {fp}")
            self.assertNotIn("simulate(", txt, f"simulate() leaked into {fp}")
            self.assertIsNone(inline_re.search(txt), f"Inline event handler found in {fp}")

    def test_csp_includes_media_src_and_sw_caches_redesign_assets(self):
        py = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        self.assertIn("media-src 'self' blob:", py)
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        self.assertIn("const CACHE_NAME = 'masar-pwa-v30';", sw)
        for asset in ("./masar-redesign.css", "./masar-ui-core.js", "./masar-idb.js", "./masar-catalog.js", "./masar-teams-explorer.js", "./masar-teams-explorer.css", "./masar-personal-grades.js", "./masar-personal-grades.css", "./ar.ttf", "./evening.svg"):
            self.assertIn(asset, sw)

    def test_no_duplicate_aside_and_all_desktop_and_mobile_js_valid(self):
        desk_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertEqual(len(re.findall(r"^function aside\(", desk_js, re.M)), 1)
        if not shutil.which("node"):
            self.skipTest("node not installed")
        for fp in (
            ROOT / "app" / "ui" / "masar-ui-core.js",
            ROOT / "app" / "ui" / "masar-idb.js",
            ROOT / "app" / "ui" / "masar-catalog.js",
            ROOT / "app" / "ui" / "masar-teams-explorer.js",
            ROOT / "app" / "ui" / "masar-personal-grades.js",
            ROOT / "app" / "ui" / "app.js",
            ROOT / "mobile" / "masar-ui-core.js",
            ROOT / "mobile" / "masar-idb.js",
            ROOT / "mobile" / "masar-catalog.js",
            ROOT / "mobile" / "masar-teams-explorer.js",
            ROOT / "mobile" / "masar-personal-grades.js",
            ROOT / "mobile" / "mobile-app.js",
            ROOT / "mobile" / "sw.js",
        ):
            res = subprocess.run(["node", "--check", str(fp)], capture_output=True, text=True, check=False)
            self.assertEqual(res.returncode, 0, f"node --check failed for {fp}: {res.stderr}")

    def test_cards_timeline_view_and_exam_title_wired_on_desktop_and_mobile(self):
        for fp in (ROOT / "app" / "ui" / "app.js", ROOT / "mobile" / "mobile-app.js"):
            txt = fp.read_text(encoding="utf-8")
            for tok in ("examDisplayTitle", "function timelineCardHTML(", "function renderTimelineCardsHTML(", "['cards', 'cards', 'بطاقات']", "msr.plannerView"):
                self.assertIn(tok, txt, f"Missing {tok} in {fp}")
        for css_fp in (ROOT / "app" / "ui" / "masar-redesign.css", ROOT / "mobile" / "masar-redesign.css"):
            css = css_fp.read_text(encoding="utf-8")
            for sel in (".tl-entry", ".tl-axis", ".tl-pin", ".tl-card.is-next", ".tl-waves"):
                self.assertIn(sel, css, f"Missing {sel} in {css_fp}")


class TestMasarUiCoreNodeVM(unittest.TestCase):
    def test_calendar_progress_summary_and_dial_invariants(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        core_path = str((ROOT / "app" / "ui" / "masar-ui-core.js").resolve()).replace("\\", "/")
        script = f"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync('{core_path}', 'utf8');
const ctx = {{ window: null, Date, Math, Number, String, Array, Map, Set, Object, JSON }};
ctx.window = ctx;
vm.runInNewContext(code, ctx);
const C = ctx.MasarUiCore;
const assert = (cond, msg) => {{ if (!cond) throw new Error(msg); }};

// 1. Week starts on Saturday
const wk = C.getWeekRange('2026-12-24'); // Thursday
assert(wk.length === 7, 'Week length != 7');
assert(wk[0] === '2026-12-19', 'Expected Sat 2026-12-19, got ' + wk[0]);
assert(wk[6] === '2026-12-25', 'Expected Fri 2026-12-25, got ' + wk[6]);

// 2. Leap day 2028-02-29 & Dec->Jan rollover
const feb28 = C.getMonthGridCells(2028, 1);
assert(feb28.some(c => c.key === '2028-02-29' && c.inMonth), 'Missing leap day 2028-02-29');
assert(C.addDays('2026-12-31', 1) === '2027-01-01', 'Dec->Jan rollover failed');
assert(C.calendarDayDiff('2026-12-31', '2027-01-02') === 2, 'calendarDayDiff rollover failed');

// 3. Course progress with 0/0 and non-deliverables excluded
const courses = [
  {{ id: 'c1', name: 'Math' }},
  {{ id: 'c2', name: 'Empty Course' }},
];
const tasks = [
  {{ id: 't1', courseId: 'c1', type: 'assignment', status: 'done', dueAt: '2026-12-24T12:00:00Z' }},
  {{ id: 't2', courseId: 'c1', type: 'assignment', status: 'todo', dueAt: '2026-12-25T12:00:00Z' }},
  {{ id: 'm1', courseId: 'c1', type: 'material', status: 'todo' }},
  {{ id: 'w1', courseId: 'c1', type: 'wa_notice', sourceType: 'whatsapp', status: 'todo' }},
];
const prog = C.getCourseProgressList(courses, tasks);
assert(prog[0].done === 1 && prog[0].total === 2 && prog[0].pct === 50, 'Math progress wrong: ' + JSON.stringify(prog[0]));
assert(prog[1].done === 0 && prog[1].total === 0 && prog[1].fractionLabel === '—', 'Empty course 0/0 wrong');

// 4. Featured exam not duplicated in summary upcoming; same-day visible when viewing another day
const nowMs = Date.parse('2026-12-24T09:00:00Z');
const sched = [
  {{ id: 'ex1', courseId: 'c1', type: 'exam', status: 'todo', dueAt: '2026-12-29T10:00:00Z' }},
  {{ id: 'td1', courseId: 'c1', type: 'assignment', status: 'todo', dueAt: '2026-12-24T18:00:00Z' }},
  {{ id: 'tm1', courseId: 'c1', type: 'assignment', status: 'todo', dueAt: '2026-12-25T18:00:00Z' }},
  {{ id: 'lt1', courseId: 'c1', type: 'assignment', status: 'todo', dueAt: '2026-12-27T18:00:00Z' }},
];
const feat = C.getFeaturedExam(sched, nowMs);
assert(feat && feat.id === 'ex1', 'Featured exam wrong');
const onToday = C.getSummaryUpcoming(sched, feat, '2026-12-24', nowMs, '2026-12-24');
assert(!onToday.some(x => x.id === 'ex1'), 'Featured exam duplicated on today!');
const onOther = C.getSummaryUpcoming(sched, feat, '2026-12-28', nowMs, '2026-12-24');
assert(!onOther.some(x => x.id === 'ex1'), 'Featured exam duplicated on other day!');
assert(onOther[0].id === 'td1', 'Same-day remaining task hidden when viewing another day!');

// 5. 61-tick dial SVG & duration normalization
const ticks = C.renderDialTicksSvg(1500, 1500);
const pathCount = (ticks.match(/<path /g) || []).length;
assert(pathCount === 61, 'Expected 61 dial ticks, got ' + pathCount);
assert(C.normalizeDuration(45) === 45 && C.normalizeDuration(999) === 25, 'normalizeDuration wrong');
assert(C.formatTimerClock(65) === '01:05', 'formatTimerClock wrong');

// 6. examDisplayTitle strips generic prefixes & falls back to courseName when bare
assert(C.examDisplayTitle({{ title: 'امتحان الفاينال — Technical Writing' }}, 'Programming I fall 2026') === 'Technical Writing', 'Arabic exam prefix strip failed');
assert(C.examDisplayTitle({{ title: 'Final Exam — Discrete Structures' }}, 'Wrong Course') === 'Discrete Structures', 'English exam prefix strip failed');
assert(C.examDisplayTitle({{ title: 'امتحان' }}, 'Linear Algebra') === 'Linear Algebra', 'Bare exam fallback failed');
assert(C.examDisplayTitle({{ title: 'Quiz 2 — Matrices' }}, 'Linear Algebra') === 'Quiz 2 — Matrices', 'Non-prefixed title mutated');
assert(typeof C.ICONS.cards === 'string' && C.ICONS.cards.length > 10, 'Missing cards icon');
console.log('CORE_VM_PASS');
"""
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=False, encoding="utf-8")
        self.assertEqual(res.returncode, 0, f"Core VM test failed:\n{res.stdout}\n{res.stderr}")
        self.assertIn("CORE_VM_PASS", res.stdout)


class TestApprovedRedesignServerEndpoints(unittest.TestCase, _IsolatedServerMixin):
    def setUp(self):
        self.start_isolated_server()

    def tearDown(self):
        self.stop_isolated_server()

    def _req(self, method, path, body=None, auth=True):
        headers = {}
        data = None
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if auth:
            headers["X-Masar-Session"] = srv.SESSION_TOKEN
        req = urllib.request.Request(f"http://127.0.0.1:{self._port}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return resp.status, (json.loads(raw) if raw.strip().startswith("{") else raw)
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", errors="replace")
            try:
                return e.code, json.loads(raw)
            except Exception:
                return e.code, raw

    def test_static_ttf_svg_and_legacy_traversal_protection(self):
        for path, mime_part in (
            ("/ar.ttf", "font/ttf"),
            ("/evening.svg", "image/svg+xml"),
            ("/masar-redesign.css", "text/css"),
            ("/masar-ui-core.js", "javascript"),
            ("/?legacy=1", "text/html"),
            ("/legacy/app.js", "javascript"),
            ("/legacy/style.css", "text/css"),
        ):
            with urllib.request.urlopen(f"http://127.0.0.1:{self._port}{path}", timeout=5) as resp:
                self.assertEqual(resp.status, 200, f"Failed GET {path}")
                self.assertIn(mime_part, resp.headers.get("Content-Type", "").lower())

        # Direct /legacy/index.html must NOT bypass /?legacy=1 session-token injection
        code_raw_leg, _ = self._req("GET", "/legacy/index.html", auth=False)
        self.assertEqual(code_raw_leg, 404)

        for bad in ("/legacy/../../masar_server.py", "/legacy/%2e%2e/app.js"):
            code, _ = self._req("GET", bad, auth=False)
            self.assertIn(code, (400, 403, 404))

    def test_study_notes_auth_save_conflict_and_prototype_guard(self):
        code, _ = self._req("GET", "/api/study-notes", auth=False)
        self.assertIn(code, (401, 403))

        code, res = self._req("POST", "/api/study-notes", {
            "key": "local::c1::doc1",
            "courseId": "c1",
            "docKey": "doc1",
            "text": "أهم نقطة في المحاضرة",
            "expectedUpdatedAt": "",
        })
        self.assertEqual(code, 200, res)
        ts1 = res["note"]["updatedAt"]
        self.assertEqual(res["note"]["text"], "أهم نقطة في المحاضرة")

        code, conflict = self._req("POST", "/api/study-notes", {
            "key": "local::c1::doc1",
            "courseId": "c1",
            "docKey": "doc1",
            "text": "تعديل متأخر",
            "expectedUpdatedAt": "2020-01-01T00:00:00Z",
        })
        self.assertEqual(code, 409, conflict)

        code, res2 = self._req("POST", "/api/study-notes", {
            "key": "local::c1::doc1",
            "courseId": "c1",
            "docKey": "doc1",
            "text": "تحديث سليم",
            "expectedUpdatedAt": ts1,
        })
        self.assertEqual(code, 200, res2)

        code, bad_res = self._req("POST", "/api/study-notes", {"key": "__proto__", "text": "boom"})
        self.assertIn(code, (400, 403), bad_res)

    def test_settings_ui_prefs_focus_duration_and_activity_status(self):
        code, res = self._req("POST", "/api/settings", {
            "focusDuration": 45,
            "uiPrefs": {"bg": "aurora", "density": "compact", "flip": True, "bigTimer": False},
        })
        self.assertEqual(code, 200, res)
        code, state = self._req("GET", "/api/state")
        self.assertEqual(code, 200)
        self.assertEqual(state["settings"]["focusDuration"], 45)
        self.assertEqual(state["settings"]["uiPrefs"]["bg"], "aurora")
        self.assertEqual(state["settings"]["uiPrefs"]["density"], "compact")
        self.assertTrue(state["settings"]["uiPrefs"]["flip"])

        code, act = self._req("GET", "/api/activity/status")
        self.assertEqual(code, 200, act)
        self.assertIn("activity", act)

    def test_partial_task_edit_preserves_omitted_fields(self):
        code, created = self._req("POST", "/api/tasks", {
            "title": "Final Exam",
            "type": "exam",
            "location": "D-2-L4",
            "seatNumber": "8177",
            "notes": "Bring calculator",
        })
        self.assertEqual(code, 200, created)
        tid = created["task"]["id"]
        code, patched = self._req("POST", f"/api/tasks/{tid}/update", {"title": "Final Exam Updated"})
        self.assertEqual(code, 200, patched)
        self.assertEqual(patched["task"]["location"], "D-2-L4")
        self.assertEqual(patched["task"]["seatNumber"], "8177")
        self.assertEqual(patched["task"]["notes"], "Bring calculator")


class TestFirebaseSyncRedesignFields(unittest.TestCase):
    def test_uiprefs_sanitizes_photo_on_push_and_preserves_on_pull(self):
        local_db = srv.default_db()
        local_db["settings"]["updatedAt"] = "2026-12-24T12:00:00Z"
        local_db["settings"]["uiPrefs"] = {
            "bg": "photo", "density": "compact", "exam": True, "upcoming": True,
            "progress": True, "focus": True, "bigTimer": False, "flip": False,
            "reverse": False, "listMode": "day",
        }
        local_db["settings"]["focusDuration"] = 60
        local_db["studyNotes"] = {
            "u1::c1::d1": {
                "key": "u1::c1::d1", "text": "ملاحظة محلية أحدث",
                "courseId": "c1", "docKey": "d1", "updatedAt": "2026-12-24T12:00:00Z",
            },
        }
        snap = fsync.build_cloud_snapshot(local_db)
        self.assertEqual(snap["settings"]["uiPrefs"]["bg"], "glow")
        self.assertEqual(snap["settings"]["focusDuration"], 60)
        self.assertIn("u1::c1::d1", snap["studyNotes"])

        long_text = "م" * 15000
        local_db["studyNotes"]["u1::c3::long"] = {
            "key": "u1::c3::long", "text": long_text,
            "courseId": "c3", "docKey": "long", "updatedAt": "2026-12-24T12:30:00Z",
        }
        cloud_snap = {
            "schemaVersion": 3,
            "updatedAt": "2026-12-24T15:00:00Z",
            "settings": {
                "updatedAt": "2026-12-24T15:00:00Z",
                "uiPrefs": {"bg": "glow", "density": "invalid_val"},
                "focusDuration": 999,
            },
            "studyNotes": {
                "u1::c1::d1": {
                    "key": "u1::c1::d1", "text": "", "courseId": "c1", "docKey": "d1",
                    "updatedAt": "2026-12-24T16:00:00Z",
                },
                "u1::c2::d2": {
                    "key": "u1::c2::d2", "text": "ملاحظة من الموبايل", "courseId": "c2", "docKey": "d2",
                    "updatedAt": "2026-12-24T14:00:00Z",
                },
            },
        }
        merged, _pulled, _need_push = fsync.merge_cloud_into_local(local_db, cloud_snap)
        self.assertEqual(merged["settings"]["uiPrefs"]["bg"], "photo")
        self.assertEqual(merged["settings"]["uiPrefs"]["density"], "normal")
        self.assertIn("listMode", merged["settings"]["uiPrefs"])
        self.assertEqual(merged["settings"]["focusDuration"], 25)
        # Newer empty cloud note clears older local note
        self.assertEqual(merged["studyNotes"]["u1::c1::d1"]["text"], "")
        # Local note > 12,000 chars is NOT truncated during merge
        self.assertEqual(len(merged["studyNotes"]["u1::c3::long"]["text"]), 15000)
        self.assertEqual(merged["studyNotes"]["u1::c2::d2"]["text"], "ملاحظة من الموبايل")

    def test_sync_done_activity_state_expires_after_ttl(self):
        srv.set_activity_state(False, "sync_done", "تمت المزامنة")
        self.assertEqual(srv.get_activity_state()["kind"], "sync_done")
        with srv._ACTIVITY_LOCK:
            srv._ACTIVITY_STATE["updatedAt"] = "2020-01-01T00:00:00Z"
        expired = srv.get_activity_state()
        self.assertEqual(expired["kind"], "")
        self.assertEqual(expired["label"], "")


if __name__ == "__main__":
    unittest.main()
