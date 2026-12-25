import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "app"))

import firebase_hosting_deploy as fhd

IBM_FONTS = (
    "ibm-plex-arabic-400.woff2",
    "ibm-plex-arabic-500.woff2",
    "ibm-plex-arabic-600.woff2",
    "ibm-plex-arabic-700.woff2",
)


class TestArabicTypographyAndLayout(unittest.TestCase):
    def test_ibm_plex_arabic_woff2_files_and_license_bundled_in_desktop_and_mobile(self):
        for folder in (ROOT / "app" / "ui", ROOT / "mobile"):
            self.assertTrue((folder / "LICENSE-IBMPlex.txt").is_file(), f"Missing LICENSE-IBMPlex.txt in {folder}")
            self.assertFalse((folder / "arabic.woff2").exists(), f"Obsolete arabic.woff2 still in {folder}")
            for fname in IBM_FONTS:
                fpath = folder / fname
                self.assertTrue(fpath.is_file(), f"Missing {fname} in {folder}")
                raw = fpath.read_bytes()
                self.assertGreater(len(raw), 10000, f"{fname} in {folder} unexpectedly small: {len(raw)} bytes")
                self.assertTrue(raw.startswith(b"wOF2"), f"{fname} in {folder} is not valid WOFF2")

    def test_deploy_allowlist_sw_shell_and_version_synced_to_v16(self):
        for fname in IBM_FONTS:
            self.assertIn(fname, fhd.ALLOWED_DEPLOY_FILES)
        self.assertNotIn("arabic.woff2", fhd.ALLOWED_DEPLOY_FILES)

        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        self.assertIn("const CACHE_NAME = 'masar-pwa-v29';", sw)
        for fname in ("ar.ttf", "arb.ttf", "en.ttf", "enb.ttf", "evening.svg", "masar-redesign.css", "masar-ui-core.js"):
            self.assertIn(fname, fhd.ALLOWED_DEPLOY_FILES)
            self.assertIn(f"'./{fname}'", sw)
        self.assertNotIn("'./arabic.woff2'", sw)

        ver_json = json.loads((ROOT / "mobile" / "version.json").read_text(encoding="utf-8"))
        self.assertEqual(ver_json.get("version"), "4.0.0")
        self.assertEqual(ver_json.get("build"), "2026.12.25.29")
        self.assertEqual(ver_json, fhd.LOCAL_VERSION_INFO)

        mobile_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        m_build = re.search(r"const APP_BUILD = '([^']+)';", mobile_js)
        self.assertIsNotNone(m_build)
        self.assertEqual(m_build.group(1), "2026.12.25.29")

    def test_style_css_declares_ibm_plex_and_removes_negative_letter_spacing(self):
        for css_path in (ROOT / "app" / "ui" / "style.css", ROOT / "mobile" / "style.css"):
            css = css_path.read_text(encoding="utf-8")
            self.assertIn("'IBM Plex Sans Arabic'", css, f"Missing IBM Plex Sans Arabic in {css_path}")
            for w in ("400", "500", "600", "700"):
                self.assertRegex(
                    css,
                    rf"font-family:'IBM Plex Sans Arabic'[^}}]*font-weight:{w}",
                    f"Missing weight {w} @font-face in {css_path}",
                )
            self.assertIsNone(
                re.search(r"letter-spacing:\s*-", css),
                f"Negative letter-spacing breaks Arabic ligatures in {css_path}",
            )
            self.assertIsNone(
                re.search(r"\.calitem\{[^}]*overflow:visible", css),
                f".calitem must not use overflow:visible in {css_path}",
            )

    def test_index_html_preloads_ibm_plex_arabic(self):
        for html_path in (ROOT / "app" / "ui" / "index.html", ROOT / "mobile" / "index.html"):
            html = html_path.read_text(encoding="utf-8")
            # Approved redesign bundles Noto Sans Arabic + Inter (.ttf) directly in app/ui and mobile
            self.assertIn('href="ar.ttf"', html, f"Missing ar.ttf preload in {html_path}")
            self.assertIn('href="arb.ttf"', html, f"Missing arb.ttf preload in {html_path}")
            self.assertIn('href="en.ttf"', html, f"Missing en.ttf preload in {html_path}")
            self.assertNotIn("arabic.woff2", html, f"Obsolete arabic.woff2 preload still in {html_path}")

    def test_mobile_desktop_extras_removes_broken_rail_important_override(self):
        css = (ROOT / "mobile" / "desktop-extras.css").read_text(encoding="utf-8")
        self.assertNotIn("#rail{display:flex!important", css)

    def test_desktop_and_mobile_containment_rules_present(self):
        for css_path in (ROOT / "app" / "ui" / "desktop-extras.css", ROOT / "mobile" / "mobile-pwa.css"):
            css = css_path.read_text(encoding="utf-8")
            for token in (
                "overflow-x:clip",
                "flex-wrap:wrap",
                "min-width:0",
                "white-space:normal",
                ".headtitle",
                ".tabbar",
                ".rail-account",
                ".metric",
            ):
                self.assertIn(token, css, f"Missing containment token {token} in {css_path}")

    def test_cloud_login_uses_ibm_plex_arabic(self):
        py = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        self.assertIn("ibm-plex-arabic-400.woff2", py)
        self.assertIn("IBM Plex Sans Arabic", py)


if __name__ == "__main__":
    unittest.main()
