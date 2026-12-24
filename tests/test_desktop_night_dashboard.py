#!/usr/bin/env python3
"""Tests verifying the approved Masar Desktop UI dashboard hooks and assets."""

import sys
import threading
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "app") not in sys.path:
    sys.path.insert(0, str(ROOT / "app"))

import masar_server  # noqa: E402
import release_builder  # noqa: E402


class TestDesktopNightDashboard(unittest.TestCase):
    def test_masar_night_asset_exists_and_matches_jpeg_magic(self):
        desk_img = ROOT / "app" / "ui" / "masar-night.jpg"
        mob_img = ROOT / "mobile" / "masar-night.jpg"
        self.assertTrue(desk_img.is_file(), f"Missing {desk_img}")
        data = desk_img.read_bytes()
        self.assertTrue(data.startswith(b"\xff\xd8\xff"), "masar-night.jpg must start with JPEG magic bytes")
        if mob_img.is_file():
            self.assertEqual(data, mob_img.read_bytes(), "Desktop and Mobile masar-night.jpg should match")

    def test_release_builder_includes_jpg_ui_extensions(self):
        self.assertIn(".jpg", release_builder.ALLOWED_UI_EXTS)
        self.assertIn(".jpeg", release_builder.ALLOWED_UI_EXTS)

    def test_server_serves_masar_night_jpg(self):
        server = masar_server.ThreadingHTTPServer(("127.0.0.1", 0), masar_server.MasarHandler)
        port = server.server_address[1]
        th = threading.Thread(target=server.serve_forever, daemon=True)
        th.start()
        try:
            with mock.patch.object(masar_server, "PORT", port):
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/masar-night.jpg", timeout=5) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("image/jpeg", resp.headers.get("Content-Type", ""))
                    self.assertEqual(resp.read(), (ROOT / "app" / "ui" / "masar-night.jpg").read_bytes())
        finally:
            server.shutdown()
            server.server_close()

    def test_desktop_ui_contains_night_dashboard_hooks(self):
        html = (ROOT / "app" / "ui" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        css = (ROOT / "app" / "ui" / "masar-redesign.css").read_text(encoding="utf-8")

        # Approved redesign uses #101016 theme, floating #bar, Dynamic Island, 61-tick dial, evening.svg
        self.assertIn('content="#101016"', html)
        self.assertIn('id="bar"', html)
        self.assertIn('id="wall"', html)
        self.assertIn('id="overlay"', html)

        for token in ("renderPlannerHome", "renderStudyMode", "focusTimerCardHTML", "upcomingPanelHTML", "coursesProgressPanelHTML", "appearanceDrawer", "evening.svg"):
            self.assertIn(token, js, f"Missing {token} in app/ui/app.js")
        self.assertNotIn("const plannerArt =", js)

        for token in (".island", ".planner", ".deadlineBox", ".coursesBox", ".dial", ".exam", "dialog.side"):
            self.assertIn(token, css, f"Missing {token} in app/ui/masar-redesign.css")


if __name__ == "__main__":
    unittest.main()
