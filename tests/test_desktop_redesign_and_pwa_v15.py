import json
import re
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "app"))

import firebase_hosting_deploy as fhd


class TestDesktopRedesignAndPwaV15(unittest.TestCase):
    def test_desktop_index_html_has_figma_make_structure(self):
        html = (ROOT / "app" / "ui" / "index.html").read_text(encoding="utf-8")
        for token in (
            'class="skip-link"',
            'id="wall"',
            'id="bar"',
            'id="main"',
            'id="overlay"',
            'id="toast"',
            'href="masar-redesign.css"',
        ):
            self.assertIn(token, html, f"Missing {token} in app/ui/index.html")

    def test_desktop_app_js_has_redesign_and_rtl_settings_keyboard_nav(self):
        js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        for token in (
            "renderPlannerHome",
            "renderStudyMode",
            "appearanceDrawer",
            "profileMenuDialog",
            "plannerToolsDialog",
            "overviewStatsDialog",
            "islandDialog",
            "case 'more':",
            'meta[name="theme-color"]',
            "webUpdateBannerHTML()",
            '.settings-cats [role="tab"]',
            "ArrowLeft",
            "ArrowRight",
            "Home",
            "End",
            "#stab-",
            "isFriendDistribution",
        ):
            self.assertIn(token, js, f"Missing {token} in app/ui/app.js")
        # Verify RTL arrow mapping directions explicitly
        self.assertRegex(js, r"if \(e\.key === 'ArrowLeft'\) nextIdx = \(curIdx \+ 1\) % len;")
        self.assertRegex(js, r"else if \(e\.key === 'ArrowRight'\) nextIdx = \(curIdx - 1 \+ len\) % len;")

    def test_desktop_app_js_syntax_valid(self):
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

    def test_desktop_extras_css_has_figma_tokens_and_preserves_desktop_classes(self):
        css = (ROOT / "app" / "ui" / "desktop-extras.css").read_text(encoding="utf-8")
        for token in (
            "--railW:216px",
            ".planner-hero",
            ".hero-clock",
            ".dot-digits",
            ".dot-chart",
            ".metrics",
            ".metric",
            ".agenda-board",
            "#workspace-footer",
            ".rail-account",
            ".rail-label",
            ".side-caption",
            ".empty-emblem",
            # Desktop-specific classes preserved
            ".settings-cats",
            ".finals-countdown",
            ".cg-panel",
            ".pdf-exam-row",
            ".ver-banner",
            ".preview-modal",
            # Responsive cascade invariants
            "display:grid;grid-template-columns:minmax(0,1fr)",
            ".side{grid-template-columns:minmax(0,1fr)}",
            "dialog.settings-dlg{width:100%;max-width:100%}",
            "@media(max-width:355px)",
        ):
            self.assertIn(token, css, f"Missing {token} in app/ui/desktop-extras.css")

    def test_mobile_pwa_sw_version_and_build_metadata_synced_to_v15(self):
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        self.assertRegex(sw, r"const CACHE_NAME = 'masar-pwa-v1[5-9]';")

        ver_json = json.loads((ROOT / "mobile" / "version.json").read_text(encoding="utf-8"))
        self.assertEqual(ver_json.get("version"), "4.0.0")
        self.assertEqual(ver_json, fhd.LOCAL_VERSION_INFO)

        legacy_html = (ROOT / "app" / "ui" / "legacy" / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="desktopVerPill"', legacy_html)
        self.assertIn(">v4.0.0</button>", legacy_html)
        desktop_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("MasarUiCore", desktop_js)

        mobile_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        m_ver = re.search(r"const APP_VERSION = '([^']+)';", mobile_js)
        self.assertIsNotNone(m_ver)
        self.assertEqual(m_ver.group(1), "4.0.0")
        m_build = re.search(r"const APP_BUILD = '([^']+)';", mobile_js)
        self.assertIsNotNone(m_build)
        self.assertEqual(m_build.group(1), ver_json.get("build"))

        if not shutil.which("node"):
            self.skipTest("node not installed")
        res = subprocess.run(
            ["node", "--check", str(ROOT / "mobile" / "mobile-app.js")],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        self.assertEqual(res.returncode, 0, f"node --check failed:\n{res.stderr}\n{res.stdout}")


if __name__ == "__main__":
    unittest.main()
