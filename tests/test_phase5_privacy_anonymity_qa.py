#!/usr/bin/env python3
"""
Phase 5 Comprehensive QA & Verification Suite:
- Server-side Anonymous Mode toggle (`POST /api/grades/anonymity`): physically removes name/ID from JSON
  while keeping visible ranked row + distinct opaque tokens + `viewerTokenMap` for self-recognition.
- Admin Scrub endpoints (`/api/grades/admin/anonymous-ids` GET/POST + `/api/grades/admin/leaderboard-export`).
- Live Node VM rendering QA on `masar-leaderboard-hub.js`:
  * Privacy Mode ON + viewerId=null (peers hidden, stats/histogram/prompt visible).
  * Privacy Mode ON + viewerId set (self visible, peers hidden).
  * Search invariance (`Dave` stays `#4`; searching anonymous real name/ID returns 0 rows, Hub visible).
  * Mobile honest local preview banner (`معاينة محلية فقط — تواصل مع الأدمن لإخفاء اسمك في النسخة المنشورة`).
  * Deep-link URL cleanliness (zero studentId/viewerId).
  * XSS escaping on malicious student/OCR name (`<img src=x onerror=alert(1)>`).
- Static QA & full 15-pair SHA-256 parity check.
"""

import hashlib
import json
import re
import subprocess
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

import catalog_engine  # noqa: E402
import grading_leaderboard_engine  # noqa: E402
import masar_server  # noqa: E402


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _qa_sheets():
    return [
        {
            "id": "gs_la",
            "courseId": "cat_la",
            "courseName": "Linear Algebra",
            "courseCode": "CRS101",
            "assessmentName": "CW",
            "maxScore": 70,
            "records": {
                "2001": {"studentId": "2001", "studentName": "Alice One", "score": 70, "absent": False},
                "2002": {"studentId": "2002", "studentName": "Secret Bob", "score": 67, "absent": False},
                "2003": {"studentId": "2003", "studentName": "Carol Three", "score": 60, "absent": False},
                "2004": {"studentId": "2004", "studentName": "Dave Four", "score": 55, "absent": False},
                "2005": {"studentId": "2005", "studentName": "<img src=x onerror=alert(1)>", "score": 40, "absent": False},
            },
        }
    ]


class Phase5ServerAnonymityAndAdminScrubTests(unittest.TestCase):
    def setUp(self):
        self._orig_db = masar_server.DB
        self._orig_save = masar_server.save_db
        self._orig_port = masar_server.PORT
        masar_server.save_db = lambda *args, **kwargs: None
        pw_hash = catalog_engine.hash_admin_passcode("TestAdminPass12345")
        masar_server.DB = masar_server.normalize_db({
            "settings": {
                "activeSemesterId": "sem_t",
                "studentProfile": {"fullName": "Alice One", "universityId": "2001"},
                "adminPasscodeHash": pw_hash,
                "adminTokenEpoch": 1,
                "courseGradeConfigs": {},
                "anonymousStudentIds": ["2002"],
            },
            "semesters": [{"id": "sem_t", "name": "Test Sem", "status": "active"}],
            "courses": [{"id": "cat_la", "semesterId": "sem_t", "name": "Linear Algebra", "code": "CRS101"}],
            "gradeSheets": _qa_sheets(),
        })
        self.server = masar_server.ThreadingHTTPServer(("127.0.0.1", 0), masar_server.MasarHandler)
        self.port = self.server.server_address[1]
        masar_server.PORT = self.port
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.admin_tok = ""
        c_log, r_log = self._req("/api/catalog/admin/login", "POST", {"passcode": "TestAdminPass12345"})
        self.assertEqual(c_log, 200, r_log)
        self.admin_tok = json.loads(r_log)["token"]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        masar_server.DB = self._orig_db
        masar_server.save_db = self._orig_save
        masar_server.PORT = self._orig_port

    def _req(self, path, method="GET", body=None, admin=False):
        headers = {
            "X-Masar-Session": masar_server.SESSION_TOKEN,
            "X-Masar-CSRF": masar_server.CSRF_TOKEN,
        }
        if admin:
            headers["X-Masar-Admin-Token"] = self.admin_tok
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, resp.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode("utf-8")

    def test_self_anonymity_toggle_scrubs_and_restores(self):
        code, raw = self._req("/api/grades/anonymity", "POST", {"isAnonymous": True})
        self.assertEqual(code, 200)
        res = json.loads(raw)
        self.assertTrue(res["viewerIsAnonymous"])
        self.assertIn("overall", res["viewerTokenMap"])
        self.assertIn("linear-algebra", res["viewerTokenMap"])
        self.assertNotEqual(res["viewerTokenMap"]["overall"], res["viewerTokenMap"]["linear-algebra"])
        p_str = json.dumps(res["payload"], ensure_ascii=False)
        self.assertNotIn("Alice One", p_str)
        self.assertNotIn('"2001"', p_str)
        self.assertNotIn("Secret Bob", p_str)
        la_rows = res["payload"]["c"][0]["rows"]
        self.assertEqual(la_rows[0][0], res["viewerTokenMap"]["linear-algebra"])
        self.assertEqual(la_rows[0][1], 1)
        self.assertEqual(la_rows[0][7], 1)

        code2, raw2 = self._req("/api/grades/anonymity", "POST", {"isAnonymous": False})
        self.assertEqual(code2, 200)
        res2 = json.loads(raw2)
        self.assertFalse(res2["viewerIsAnonymous"])
        self.assertEqual(res2["viewerTokenMap"], {})
        self.assertIn("Alice One", json.dumps(res2["payload"], ensure_ascii=False))

    def test_admin_anonymous_ids_and_scrubbed_export(self):
        c1, _ = self._req("/api/grades/admin/anonymous-ids", "GET", admin=False)
        self.assertIn(c1, (401, 403))
        c2, _ = self._req("/api/grades/admin/leaderboard-export", "GET", admin=False)
        self.assertIn(c2, (401, 403))

        c3, raw_add = self._req("/api/grades/admin/anonymous-ids", "POST", {"add": "2003"}, admin=True)
        self.assertEqual(c3, 200)
        self.assertEqual(json.loads(raw_add)["anonymousIds"], ["2002", "2003"])

        c4, raw_exp = self._req("/api/grades/admin/leaderboard-export", "GET", admin=True)
        self.assertEqual(c4, 200)
        self.assertNotIn("Secret Bob", raw_exp)
        self.assertNotIn("Carol Three", raw_exp)
        self.assertIn("Alice One", raw_exp)
        exp_pkg = json.loads(raw_exp)
        self.assertEqual(len(exp_pkg["c"][0]["rows"]), 5)

        c5, raw_rm = self._req("/api/grades/admin/anonymous-ids", "POST", {"remove": "2003"}, admin=True)
        self.assertEqual(c5, 200)
        self.assertEqual(json.loads(raw_rm)["anonymousIds"], ["2002"])


class Phase5RenderedJsQaTests(unittest.TestCase):
    def test_live_node_vm_privacy_search_honest_anon_deeplink_and_xss(self):
        pkg = grading_leaderboard_engine.build_compact_leaderboard_payload(
            _qa_sheets(),
            anonymous_ids=["2002"],
        )
        js_script = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const pkg = JSON.parse(process.argv[1]);
const store = {};
const ctx = {
  URLSearchParams,
  console,
  location: { protocol: 'https:', hostname: 'masar-c074a.web.app', origin: 'https://masar-c074a.web.app', pathname: '/', search: '?tab=leaderboard&studentId=LEAK999' },
  history: { replaceState: () => {} },
  localStorage: {
    getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  },
  document: { querySelector: () => null, addEventListener: () => {} },
};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('D:/gemini/Masar/app/ui/masar-grading-engine.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync('D:/gemini/Masar/app/ui/masar-leaderboard-hub.js', 'utf8'), ctx);

const Hub = ctx.MasarLeaderboardHub;
Hub.setPayload(pkg, { offline: false, viewerId: '' });

// 1. XSS escaping check
Hub.state.scope = 'linear-algebra';
Hub.state.privacyMode = false;
const xssHtml = Hub.renderHub({});
assert.ok(xssHtml.includes('&lt;img src=x onerror=alert(1)&gt;'), 'XSS name must be HTML-escaped');
assert.ok(!xssHtml.includes('<img src=x'), 'Raw <img> tag must never appear');
assert.ok(!xssHtml.includes('Secret Bob'), 'Anonymous real name must never appear');
assert.ok(xssHtml.includes('طالب مجهول'), 'Anonymous row must stay visible');

// 2. Search invariance: Dave Four keeps #4; searching anonymous real name yields 0 rows while Hub stays visible
Hub.state.searchQuery = 'Dave Four';
const daveHtml = Hub.renderHub({});
assert.ok(daveHtml.includes('Dave Four') && daveHtml.includes('#4'), 'Dave must keep exact rank #4');
Hub.state.searchQuery = 'Secret Bob';
const anonSearchHtml = Hub.renderHub({});
assert.ok(anonSearchHtml.includes('لا توجد نتائج مطابقة'), 'Peer search must never match anonymous real name');
assert.ok(anonSearchHtml.includes('وضع الخصوصية') && anonSearchHtml.includes('lb-scopes'), 'Hub & toggles stay visible with 0 rows');

// 3. Privacy Mode ON + viewerId=null -> hide all peers; graphs hidden by default behind toggle, visible when expanded
Hub.state.searchQuery = '';
Hub.state.privacyMode = true;
const privCollapsedHtml = Hub.renderHub({});
assert.ok(!privCollapsedHtml.includes('Alice One') && !privCollapsedHtml.includes('Dave Four'), 'All peers hidden');
assert.ok(privCollapsedHtml.includes('اختر ملفك الشخصي'), 'Friendly prompt shown when viewerId=null');
assert.ok(privCollapsedHtml.includes('toggleCourseGraphs') && !privCollapsedHtml.includes('class="lb-hist"'), 'Graphs hidden by default');
Hub.state.expandedGraphsCids.add('linear-algebra');
const privNullHtml = Hub.renderHub({});
assert.ok(privNullHtml.includes('lb-stats-strip') && privNullHtml.includes('lb-hist'), 'Stats & histogram stay visible when expanded');

// 4. Privacy Mode ON + viewerId='2004' -> only Dave visible, peers hidden
const privSelfHtml = Hub.renderHub({ studentProfile: { universityId: '2004' } });
assert.ok(privSelfHtml.includes('Dave Four') && privSelfHtml.includes('#4'), 'Viewer row visible');
assert.ok(!privSelfHtml.includes('Alice One') && !privSelfHtml.includes('Carol Three'), 'Peers hidden');

// 5. Mobile honest local anonymous preview
Hub.state.localAnonPreview = true;
const honestHtml = Hub.renderHub({ studentProfile: { universityId: '2004' } });
assert.ok(honestHtml.includes('معاينة محلية فقط — تواصل مع الأدمن لإخفاء اسمك في النسخة المنشورة'), 'Honest mobile preview note required');
assert.ok(!honestHtml.includes('Dave Four'), 'Local preview masks own rendered name');

// 6. Deep link cleanliness (zero studentId)
const dlUrl = Hub.buildDeepLinkUrl('linear-algebra');
assert.ok(dlUrl.includes('course=linear-algebra') && dlUrl.includes('tab=leaderboard'), 'Clean deep link params');
assert.ok(!dlUrl.includes('studentId') && !dlUrl.includes('2004') && !dlUrl.includes('LEAK999'), 'Never leak studentId in URL');

console.log('NODE_VM_QA_OK');
"""
        proc = subprocess.run(
            ["node", "-e", js_script, json.dumps(pkg, ensure_ascii=False)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=f"Node VM QA failed:\nSTDOUT: {proc.stdout}\nSTDERR: {proc.stderr}")
        self.assertIn("NODE_VM_QA_OK", proc.stdout)


class Phase5StaticParityAndGuardrailTests(unittest.TestCase):
    def test_no_inline_handlers_and_theme_parity(self):
        for name in ("masar-personal-grades.js", "masar-leaderboard-hub.js"):
            txt = (UI_DIR / name).read_text(encoding="utf-8")
            self.assertIsNone(re.search(r"\bon(?:click|change|input|submit|keydown|mouseover|focus)\s*=", txt, re.I), name)
        css_txt = (UI_DIR / "masar-leaderboard-hub.css").read_text(encoding="utf-8")
        self.assertIn(':root[data-theme="light"] .lb-toggle-btn', css_txt)
        self.assertIn("html.light .lb-toggle-btn", css_txt)
        self.assertIn("min-width: 0", css_txt)
        self.assertIn("@media (max-width: 420px)", css_txt)

    def test_all_15_paired_files_byte_identical(self):
        pairs = (
            "masar-grading-engine.js",
            "masar-personal-grades.js",
            "masar-personal-grades.css",
            "masar-leaderboard-hub.js",
            "masar-leaderboard-hub.css",
            "masar-ui-core.js",
            "masar-idb.js",
            "masar-catalog.js",
            "masar-teams-explorer.js",
            "masar-teams-explorer.css",
            "masar-timeline-planner.js",
            "masar-timeline-planner.css",
            "whatsapp-chat.js",
            "whatsapp-chat.css",
            "masar-redesign.css",
        )
        for name in pairs:
            self.assertEqual(_sha256(UI_DIR / name), _sha256(MOBILE_DIR / name), f"Parity drift: {name}")

    def test_force_update_does_not_burn_token_while_still_outdated(self):
        mob_txt = (MOBILE_DIR / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn("sessionStorage.getItem('masar_fu_attempt') === token", mob_txt)
        self.assertIn("sessionStorage.setItem('masar_fu_attempt', token)", mob_txt)
        self.assertIn("const landedFu = String(curUrl.searchParams.get('fu') || '').trim();", mob_txt)
        self.assertIn("localStorage.setItem('masar_applied_fu_token', landedFu)", mob_txt)


if __name__ == "__main__":
    unittest.main()
