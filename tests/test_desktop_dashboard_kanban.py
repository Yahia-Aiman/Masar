import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import masar_server as srv
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class TestDesktopDashboardKanbanStatic(unittest.TestCase):
    def test_index_html_has_new_sidebar_sections_and_celebrate_badge(self):
        html = (ROOT / "app" / "ui" / "index.html").read_text(encoding="utf-8")
        # Approved redesign uses clean #wall, #bar, #main, #overlay, #toast shell;
        # legacy sidebar shell is preserved at app/ui/legacy/index.html for /?legacy=1 fallback
        for token in (
            'id="wall"',
            'id="bar"',
            'id="main"',
            'id="overlay"',
            'id="toast"',
            'src="masar-ui-core.js"',
            'href="masar-redesign.css"',
        ):
            self.assertIn(token, html, f"Missing {token} in app/ui/index.html")
        legacy_html = (ROOT / "app" / "ui" / "legacy" / "index.html").read_text(encoding="utf-8")
        for token in ('id="quickTools"', 'id="upcoming"', 'id="celebrate"', 'id="overview"'):
            self.assertIn(token, legacy_html, f"Missing {token} in app/ui/legacy/index.html")

    def test_app_js_has_timeline_kanban_quicktools_and_drag_drop(self):
        js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        for token in (
            "msr.desktop.viewMode",
            "isInProgress",
            "function taskProgressPct(",
            "function dateStripHTML(",
            "function kanbanBoardHTML(",
            "function kanbanCardHTML(",
            "function quickToolsHTML(",
            "function upcomingDeadlinesHTML(",
            "function celebrateBadge(",
            "async function setTaskStatus(",
            "case 'viewMode':",
            "case 'setStatus':",
            "case 'pickMonth':",
            "case 'markAllDone':",
            "case 'dismissCelebrate':",
            "dragstart",
            "dragover",
            "drop",
            "data-drop-status",
            "course-wl",
            "hero-progress",
            'role="progressbar"',
            "Promise.allSettled",
            "encodeURIComponent(target.id)",
        ):
            self.assertIn(token, js, f"Missing {token} in app/ui/app.js")

    def test_app_js_syntax_valid(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        res = subprocess.run(
            ["node", "--check", str(ROOT / "app" / "ui" / "app.js")],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        self.assertEqual(res.returncode, 0, f"node --check failed:\n{res.stderr}\n{res.stdout}")

    def test_desktop_extras_css_has_kanban_strip_quicktools_and_pastel_theme(self):
        css = (ROOT / "app" / "ui" / "desktop-extras.css").read_text(encoding="utf-8")
        for token in (
            ".date-strip-wrap",
            ".month-strip",
            ".day-strip",
            ".day-pill",
            ".view-switch",
            ".kanban-grid",
            ".kanban-col",
            ".kanban-card",
            ".k-progress",
            ".quick-tools-grid",
            ".upcoming-list",
            ".date-chip",
            ".course-wl",
            ".celebrate-badge",
            ".hero-progress",
            ".course:has(.course-main)",
            "html.light",
        ):
            self.assertIn(token, css, f"Missing {token} in app/ui/desktop-extras.css")


class TestLiveTaskStatusTransitions(unittest.TestCase, _IsolatedServerMixin):
    def setUp(self):
        self.start_isolated_server()

    def tearDown(self):
        self.stop_isolated_server()

    def test_todo_to_in_progress_to_done_and_back_preserves_completed_at(self):
        hdrs = {"X-Masar-Session": srv.SESSION_TOKEN}
        st, _h, raw = self.http_req("POST", "/api/tasks", {"title": "مشروع Kanban تجريبي", "type": "project"}, headers=hdrs)
        self.assertEqual(st, 200, raw)
        created = json.loads(raw)
        tid = created["task"]["id"]
        self.assertEqual(created["task"]["status"], "todo")

        st, _h, raw = self.http_req("POST", f"/api/tasks/{tid}/update", {"status": "in_progress"}, headers=hdrs)
        self.assertEqual(st, 200, raw)
        upd1 = json.loads(raw)
        self.assertEqual(upd1["task"]["status"], "in_progress")
        self.assertEqual(upd1["task"].get("completedAt", ""), "")

        st, _h, raw = self.http_req("POST", f"/api/tasks/{tid}/update", {"status": "done"}, headers=hdrs)
        self.assertEqual(st, 200, raw)
        upd2 = json.loads(raw)
        self.assertEqual(upd2["task"]["status"], "done")
        self.assertTrue(bool(upd2["task"].get("completedAt")))

        st, _h, raw = self.http_req("POST", f"/api/tasks/{tid}/update", {"status": "in_progress"}, headers=hdrs)
        self.assertEqual(st, 200, raw)
        upd_back = json.loads(raw)
        self.assertEqual(upd_back["task"]["status"], "in_progress")
        self.assertEqual(upd_back["task"].get("completedAt", ""), "")

        # Invalid status value is ignored safely
        st, _h, raw = self.http_req("POST", f"/api/tasks/{tid}/update", {"status": "bogus_status"}, headers=hdrs)
        self.assertEqual(st, 200, raw)
        upd_bad = json.loads(raw)
        self.assertEqual(upd_bad["task"]["status"], "in_progress")

        st, _h, raw = self.http_req("POST", f"/api/tasks/{tid}/update", {"status": "todo"}, headers=hdrs)
        self.assertEqual(st, 200, raw)
        upd3 = json.loads(raw)
        self.assertEqual(upd3["task"]["status"], "todo")
        self.assertEqual(upd3["task"].get("completedAt", ""), "")


if __name__ == "__main__":
    unittest.main()
