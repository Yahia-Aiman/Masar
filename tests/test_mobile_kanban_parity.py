#!/usr/bin/env python3
"""TDD tests verifying Mobile PWA parity with Desktop Dashboard, Timeline Strip & Kanban Board."""

import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "app") not in sys.path:
    sys.path.insert(0, str(ROOT / "app"))

import firebase_hosting_deploy as fhd  # noqa: E402


class TestMobileKanbanParity(unittest.TestCase):
    def test_mobile_index_html_has_parity_containers(self):
        html = (ROOT / "mobile" / "index.html").read_text(encoding="utf-8")
        for token in ('id="wall"', 'id="bar"', 'id="main"', 'id="overlay"', 'id="toast"', 'src="masar-ui-core.js"', 'href="masar-redesign.css"'):
            self.assertIn(token, html, f"Missing {token} in mobile/index.html")

    def test_mobile_js_has_dashboard_timeline_kanban_and_handlers(self):
        js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn("const APP_VERSION = '4.0.0';", js)
        self.assertIn("const APP_BUILD = '2026.12.25.26';", js)

        for sym in (
            "isInProgress",
            "taskProgressPct",
            "greetingText",
            "celebrateBadge",
            "dateStripHTML",
            "kanbanCardHTML",
            "kanbanBoardHTML",
            "quickToolsHTML",
            "upcomingDeadlinesHTML",
            "setTaskStatus",
            "viewMode",
            "draggingTaskId",
        ):
            self.assertIn(sym, js, f"Missing symbol {sym!r} in mobile/mobile-app.js")

        for case_name in ("viewMode", "pickMonth", "setStatus", "markAllDone", "dismissCelebrate"):
            self.assertIn(
                f"case '{case_name}':",
                js,
                f"Missing action case '{case_name}' in mobile/mobile-app.js",
            )

        for ev in ("dragstart", "dragover", "drop", "dragend"):
            self.assertRegex(
                js,
                rf"addEventListener\('{ev}'",
                f"Missing {ev} listener in mobile/mobile-app.js",
            )

        # Ensure every static data-act="..." in mobile index.html and mobile-app.js has a case handler
        html = (ROOT / "mobile" / "index.html").read_text(encoding="utf-8")
        defined_cases = set(re.findall(r"case\s+'([A-Za-z0-9_]+)'\s*:", js))
        used_acts = set(re.findall(r'data-act="([A-Za-z0-9_]+)"', html + "\n" + js))
        missing = sorted(used_acts - defined_cases)
        self.assertEqual(missing, [], f"Unhandled data-act values on mobile: {missing}")

        # Verify JS syntax for mobile-app.js and sw.js
        for script in (ROOT / "mobile" / "mobile-app.js", ROOT / "mobile" / "sw.js"):
            res = subprocess.run(
                ["node", "--check", str(script)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(res.returncode, 0, f"node --check failed for {script}: {res.stderr}")

    def test_mobile_css_has_kanban_timeline_quick_tools_and_responsive_collapse(self):
        css = (ROOT / "mobile" / "mobile-pwa.css").read_text(encoding="utf-8")
        for selector in (
            ".date-strip-wrap",
            ".month-strip",
            ".day-strip",
            ".day-pill",
            ".view-switch",
            ".kanban-grid",
            ".kanban-col",
            ".kanban-card",
            ".quick-tools-grid",
            ".qtool",
            ".upcoming-list",
            ".date-chip",
            ".course-wl",
            ".celebrate-badge",
            ".status-pill.in-progress",
            ".hero-progress",
        ):
            self.assertIn(selector, css, f"Missing CSS selector {selector!r} in mobile-pwa.css")

        # Verify Kanban grid collapses to single column below 920px
        self.assertRegex(
            css,
            r"@media\s*\(\s*max-width\s*:\s*920px\s*\)\s*\{[^}]*\.kanban-grid\s*\{\s*grid-template-columns\s*:\s*minmax\(0,\s*1fr\)",
        )

    def test_sw_cache_v17_and_version_json_synced(self):
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        self.assertIn("const CACHE_NAME = 'masar-pwa-v26';", sw)

        ver_json = json.loads((ROOT / "mobile" / "version.json").read_text(encoding="utf-8"))
        self.assertEqual(ver_json.get("version"), "4.0.0")
        self.assertEqual(ver_json.get("build"), "2026.12.25.26")
        self.assertEqual(ver_json, fhd.LOCAL_VERSION_INFO)


if __name__ == "__main__":
    unittest.main()
