#!/usr/bin/env python3
"""
Package (ب) TDD tests: Security hardening across localhost server auth, secret redaction,
file upload/serving/path containment, XSS/SSRF/URL/color sanitization, Telegram pairing,
Gemini header auth, extension origin/token isolation, Firestore rules, and mobile PWA.
"""

import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(r"D:\gemini\Masar")
sys.path.insert(0, str(ROOT / "app"))

import masar_server  # noqa: E402
import sync_engine  # noqa: E402
import pdf_schedule_parser  # noqa: E402
import firebase_sync  # noqa: E402
import firebase_hosting_deploy  # noqa: E402
import extension_builder  # noqa: E402


class TestPackageBServerSecurity(unittest.TestCase):
    def test_host_header_allowlist(self):
        self.assertTrue(masar_server.is_allowed_host("127.0.0.1:47821"))
        self.assertTrue(masar_server.is_allowed_host("localhost:47821"))
        self.assertFalse(masar_server.is_allowed_host("evil.com"))
        self.assertFalse(masar_server.is_allowed_host("127.0.0.1.evil.com:47821"))
        self.assertFalse(masar_server.is_allowed_host("attacker.local:47821"))

    def test_request_authorization_matrix(self):
        tok = masar_server.SESSION_TOKEN
        self.assertTrue(masar_server.is_authorized_api_request("GET", "/api/state", {"X-Masar-Session": tok}, {}))
        self.assertTrue(masar_server.is_authorized_api_request("GET", "/api/files/f_1234567890ab", {}, {"token": [tok]}))
        self.assertFalse(masar_server.is_authorized_api_request("GET", "/api/state", {}, {}))
        self.assertFalse(masar_server.is_authorized_api_request("POST", "/api/settings", {"Origin": "https://evil.com"}, {}))
        # Native Masar.exe tray polling allowed ONLY with no Origin AND no Sec-Fetch-Site
        self.assertTrue(masar_server.is_authorized_api_request("GET", "/api/health", {}, {}))
        self.assertTrue(masar_server.is_authorized_api_request("GET", "/api/desktop/notifications", {}, {"consumer": ["tray"]}))
        self.assertTrue(masar_server.is_authorized_api_request("POST", "/api/system/shutdown", {}, {}))
        # Browser request with Origin or Sec-Fetch-Site cannot impersonate tray
        self.assertFalse(masar_server.is_authorized_api_request("POST", "/api/system/shutdown", {"Origin": "https://evil.com"}, {}))
        self.assertFalse(masar_server.is_authorized_api_request("GET", "/api/desktop/notifications", {"Sec-Fetch-Site": "cross-site"}, {"consumer": ["tray"]}))

    def test_secret_redaction_helper(self):
        raw = {
            "language": "ar",
            "geminiApiKey": "AIzaSecretValueForTest",
            "telegramBotToken": "12345678:AASecretTelegramToken",
            "firebaseRefreshToken": "AMf-SecretRefreshToken",
            "syncToken": "msr_secret_sync_token",
            "firebaseUid": "uid_123",
            "firebaseConfig": {"projectId": "masar-test", "apiKey": "pub"},
        }
        red = masar_server.redact_settings_for_client(raw)
        self.assertEqual(red["geminiApiKey"], "")
        self.assertEqual(red["telegramBotToken"], "")
        self.assertEqual(red["firebaseRefreshToken"], "")
        self.assertEqual(red["syncToken"], "")
        self.assertTrue(red["hasGeminiApiKey"])
        self.assertTrue(red["hasTelegramBotToken"])
        self.assertTrue(red["cloudConnected"])

    def test_upload_extension_allowlist_and_safe_inline_mime(self):
        for good in ("notes.pdf", "photo.png", "scan.jpg", "sheet.xlsx", "slides.pptx", "archive.zip", "readme.txt"):
            self.assertTrue(masar_server.is_allowed_upload_filename(good), f"Should allow {good}")
        for bad in ("run.exe", "setup.msi", "evil.bat", "pwn.ps1", "script.js", "page.html", "pic.svg", "x.htm", "x.cmd", "x.vbs"):
            self.assertFalse(masar_server.is_allowed_upload_filename(bad), f"Should reject {bad}")
        self.assertTrue(masar_server.is_safe_inline_mime("application/pdf"))
        self.assertTrue(masar_server.is_safe_inline_mime("image/png"))
        self.assertFalse(masar_server.is_safe_inline_mime("text/html"))
        self.assertFalse(masar_server.is_safe_inline_mime("image/svg+xml"))
        self.assertFalse(masar_server.is_safe_inline_mime("application/javascript"))

    def test_stored_filename_containment(self):
        with tempfile.TemporaryDirectory() as td:
            fdir = pathlib.Path(td)
            ok_file = fdir / "f_1234567890ab.pdf"
            ok_file.write_bytes(b"%PDF-1.4")
            self.assertIsNotNone(masar_server.safe_resolve_stored_file("f_1234567890ab.pdf", fdir))
            self.assertIsNone(masar_server.safe_resolve_stored_file("../masar_db.json", fdir))
            self.assertIsNone(masar_server.safe_resolve_stored_file("sub/evil.pdf", fdir))
            self.assertIsNone(masar_server.safe_resolve_stored_file("C:\\Windows\\win.ini", fdir))

    def test_color_url_and_hosting_url_validation(self):
        self.assertEqual(masar_server.sanitize_hex_color("#5b6bf0"), "#5b6bf0")
        self.assertEqual(masar_server.sanitize_hex_color("red;background:url(x)"), "#5b6bf0")
        self.assertEqual(masar_server.sanitize_url("javascript:alert(1)"), "")
        self.assertEqual(masar_server.sanitize_url("data:text/html,hi"), "")
        self.assertEqual(masar_server.sanitize_url("https://example.com/a.pdf"), "https://example.com/a.pdf")
        self.assertTrue(masar_server.is_valid_hosting_url("https://masar-c074a.web.app"))
        self.assertFalse(masar_server.is_valid_hosting_url("http://evil.com"))
        self.assertFalse(masar_server.is_valid_hosting_url("javascript:alert(1)"))

    def test_create_desktop_shortcut_uses_env_not_interpolation(self):
        src = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        idx = src.index("def create_desktop_shortcut")
        block = src[idx:idx + 1200]
        self.assertIn("MASAR_EXE", block)
        self.assertNotIn('f\'$sc.TargetPath = "{exe}"; \'', block)

    def test_telegram_start_requires_pairing_code(self):
        src = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        idx = src.index("def telegram_polling_loop")
        block = src[idx:idx + 3500]
        self.assertIn("telegramPairingCode", block)
        self.assertIn("if not saved_chat or chat_id != saved_chat:", block)

    def test_cloud_login_escapes_script_breakout_and_scopes_hosting_to_deploy(self):
        src = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        idx = src.index('if p == "/cloud-login":')
        block = src[idx:idx + 6500]
        self.assertIn("\\u003c", block)
        self.assertIn("if (isDeployMode)", block)
        self.assertIn("X-Masar-Session", block)


class TestPackageBExternalAndClientSecurity(unittest.TestCase):
    def test_ssrf_redirect_handler_blocks_private_ips(self):
        handler = sync_engine._SafeRedirectHandler()
        req = mock.MagicMock()
        self.assertIsNone(handler.redirect_request(req, None, 302, "Found", {}, "http://127.0.0.1:47821/api/state"))
        self.assertIsNone(handler.redirect_request(req, None, 302, "Found", {}, "https://169.254.169.254/latest/meta-data/"))

    def test_gemini_uses_header_not_query_key(self):
        pdf_src = (ROOT / "app" / "pdf_schedule_parser.py").read_text(encoding="utf-8")
        srv_src = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        se_src = (ROOT / "app" / "sync_engine.py").read_text(encoding="utf-8")
        self.assertNotIn("?key=", pdf_src)
        self.assertNotIn("?key=", srv_src)
        self.assertNotIn("?key=", se_src)
        self.assertIn("x-goog-api-key", pdf_src)
        self.assertIn("x-goog-api-key", srv_src)
        self.assertIn("x-goog-api-key", se_src)

    def test_hosting_deploy_uses_allowlist_and_excludes_zip(self):
        self.assertTrue(hasattr(firebase_hosting_deploy, "ALLOWED_DEPLOY_FILES"))
        self.assertNotIn("masar-mobile.zip", firebase_hosting_deploy.ALLOWED_DEPLOY_FILES)
        self.assertNotIn("firestore.rules", firebase_hosting_deploy.ALLOWED_DEPLOY_FILES)
        self.assertIn("index.html", firebase_hosting_deploy.ALLOWED_DEPLOY_FILES)
        self.assertIn("inter-regular.woff2", firebase_hosting_deploy.ALLOWED_DEPLOY_FILES)
        self.assertIn(firebase_hosting_deploy.LOCAL_VERSION_INFO["version"], ("3.10.0", "4.0.0"))

    def test_extension_hardening_v350(self):
        files = extension_builder.build_extension_files("http://127.0.0.1:47821", "msr_test", [])
        self.assertIn('"4.5.3"', files["manifest.json"])
        self.assertNotIn("u.includes('teams')", files["popup.js"])
        self.assertIn("isAllowedLocalAppUrl(cfg.appUrl)", files["background.js"])
        self.assertIn("delete safeCfg.syncToken", files["background.js"])
        self.assertIn("delete safeCfg.adminPasscode", files["background.js"])
        self.assertIn("'https://web.whatsapp.com'", files["whatsapp-blob-hook.js"])
        self.assertIn("startsWith('blob:')", files["whatsapp-content.js"])
        self.assertIn("e.origin !== 'https://web.whatsapp.com'", files["whatsapp-content.js"])

    def test_firestore_rules_restricts_exact_paths(self):
        rules = (ROOT / "mobile" / "firestore.rules").read_text(encoding="utf-8")
        # Wildcard match is allowed ONLY as the explicit default-deny fallback
        self.assertEqual(rules.count("{document=**}"), 1)
        self.assertIn("match /{document=**} {\n      allow read, write: if false;\n    }", rules)
        self.assertIn("/users/{userId}/masar/state", rules)
        self.assertIn("/users/{userId}/files/{fileId}", rules)
        self.assertIn("/catalog_courses/{courseId}", rules)
        self.assertIn("/catalog_meta/{docId}", rules)
        self.assertIn("/config/admins", rules)

    def test_mobile_pwa_security_hardening(self):
        js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        fbj = (ROOT / "mobile" / "firebase.json").read_text(encoding="utf-8")
        self.assertRegex(sw, r"masar-pwa-v(1[3-9]|[2-9]\d)")
        self.assertIn("confirm(", js)
        self.assertIn("localStorage.removeItem(LS_STATE)", js)
        self.assertIn("safeHttpUrl", js)
        self.assertIn("X-Content-Type-Options", fbj)


if __name__ == "__main__":
    unittest.main()
