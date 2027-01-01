#!/usr/bin/env python3
"""
TDD tests for Masar Friend-Ready Desktop Distribution, Shared Multi-Tenant Firebase,
and Easy Extension Setup:
- Public Firebase config extraction & allowlist sanitization
- Sanitized Friend Release ZIP builder (zero owner secrets, zero data/, zero __pycache__, zero tests/)
- Server defaults, Friend Mode gating, onboardingCompleted migration for legacy DBs
- Browser detection & new authenticated API routes (/api/extension/prepare-install,
  /api/extension/launch-browser-with-ext, /api/release/build-friends-zip,
  /api/release/download-friends-zip)
- Desktop UI onboarding wizard, easy extension actions, exact-path Firestore rules copy
- MasarLauncher.cs bundled portable Python lookup & .gitignore protection for cloud_defaults.json
"""

import json
import pathlib
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

ROOT = pathlib.Path(r"D:\gemini\Masar")
sys.path.insert(0, str(ROOT / "app"))

import release_builder  # noqa: E402
import masar_server  # noqa: E402


class TestReleaseBuilder(unittest.TestCase):
    def test_sanitize_public_firebase_config_strips_extra_keys_and_requires_core_fields(self):
        raw = {
            "apiKey": " AIzaTESTPUBLICKEY ",
            "authDomain": "masar-test.firebaseapp.com",
            "projectId": "masar-test",
            "storageBucket": "masar-test.appspot.com",
            "messagingSenderId": "123456789",
            "appId": "1:123456789:web:abcdef",
            "geminiApiKey": "SECRET_GEMINI",
            "telegramBotToken": "SECRET_TG",
            "syncToken": "msr_secret",
            "firebaseRefreshToken": "SECRET_REFRESH",
        }
        cleaned = release_builder.sanitize_public_firebase_config(raw)
        self.assertEqual(set(cleaned.keys()), set(release_builder.PUBLIC_FIREBASE_KEYS))
        self.assertEqual(cleaned["apiKey"], "AIzaTESTPUBLICKEY")
        self.assertEqual(cleaned["projectId"], "masar-test")
        # Missing apiKey or projectId returns {}
        self.assertEqual(release_builder.sanitize_public_firebase_config({"projectId": "only-id"}), {})
        self.assertEqual(release_builder.sanitize_public_firebase_config({"apiKey": "only-key"}), {})

    def test_extract_public_firebase_config_from_js(self):
        js_text = (
            "// Auto-generated\n"
            'window.MASAR_FIREBASE_CONFIG = {\n'
            '  "apiKey": "AIzaPublic123",\n'
            '  "authDomain": "masar-demo.firebaseapp.com",\n'
            '  "projectId": "masar-demo",\n'
            '  "extraSecret": "DO_NOT_KEEP"\n'
            "};\n"
        )
        extracted = release_builder.extract_public_firebase_config_from_js(js_text)
        self.assertEqual(extracted["apiKey"], "AIzaPublic123")
        self.assertEqual(extracted["projectId"], "masar-demo")
        self.assertNotIn("extraSecret", extracted)

        # Fallback regex when JS object isn't strict JSON (unquoted keys / single quotes)
        js_unquoted = (
            "window.MASAR_FIREBASE_CONFIG = {\n"
            "  apiKey: 'AIzaSingle',\n"
            "  projectId: 'masar-single',\n"
            "  authDomain: 'masar-single.firebaseapp.com'\n"
            "};"
        )
        extracted2 = release_builder.extract_public_firebase_config_from_js(js_unquoted)
        self.assertEqual(extracted2["apiKey"], "AIzaSingle")
        self.assertEqual(extracted2["projectId"], "masar-single")

        self.assertEqual(release_builder.extract_public_firebase_config_from_js("const x = 1;"), {})

    def test_load_default_cloud_config_priority_and_fallback(self):
        with tempfile.TemporaryDirectory() as td:
            app_dir = pathlib.Path(td) / "app"
            mobile_dir = pathlib.Path(td) / "mobile"
            app_dir.mkdir()
            mobile_dir.mkdir()

            # 1. Neither exists
            empty_res = release_builder.load_default_cloud_config(app_dir, mobile_dir)
            self.assertEqual(empty_res["firebaseConfig"], {})
            self.assertEqual(empty_res["firebaseHostingUrl"], "")
            self.assertEqual(empty_res["distributionMode"], "owner")

            # 2. Fallback to mobile/firebase-config.js
            (mobile_dir / "firebase-config.js").write_text(
                'window.MASAR_FIREBASE_CONFIG = {"apiKey": "AIzaFb", "projectId": "masar-fb"};\n',
                encoding="utf-8",
            )
            fb_res = release_builder.load_default_cloud_config(app_dir, mobile_dir)
            self.assertEqual(fb_res["firebaseConfig"]["projectId"], "masar-fb")
            self.assertEqual(fb_res["firebaseHostingUrl"], "https://masar-fb.web.app")
            self.assertEqual(fb_res["distributionMode"], "owner")

            # 3. app/cloud_defaults.json takes priority
            (app_dir / "cloud_defaults.json").write_text(
                json.dumps({
                    "firebaseConfig": {"apiKey": "AIzaDef", "projectId": "masar-def"},
                    "firebaseHostingUrl": "https://custom.masar.app",
                    "distributionMode": "friend",
                }),
                encoding="utf-8",
            )
            def_res = release_builder.load_default_cloud_config(app_dir, mobile_dir)
            self.assertEqual(def_res["firebaseConfig"]["projectId"], "masar-def")
            self.assertEqual(def_res["firebaseHostingUrl"], "https://custom.masar.app")
            self.assertEqual(def_res["distributionMode"], "friend")

    def test_build_friend_release_zip_is_fully_sanitized(self):
        fake_gemini = "FAKE_GEMINI_OWNER_KEY_999"
        fake_tg = "FAKE_TG_OWNER_TOKEN_888"
        fake_refresh = "FAKE_REFRESH_TOKEN_777"
        fake_sync_tok = "msr_owner_secret_token_666"

        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td) / "repo"
            (root / "app" / "ui").mkdir(parents=True)
            (root / "app" / "assets").mkdir(parents=True)
            (root / "app" / "__pycache__").mkdir(parents=True)
            (root / "data" / "files").mkdir(parents=True)
            (root / "mobile").mkdir(parents=True)
            (root / "extension").mkdir(parents=True)
            (root / "tests").mkdir(parents=True)

            # Required app files
            for py_name in release_builder.ALLOWED_APP_PY_FILES:
                (root / "app" / py_name).write_text(f"# {py_name}\n", encoding="utf-8")
            (root / "app" / "ui" / "index.html").write_text("<html></html>", encoding="utf-8")
            (root / "app" / "ui" / "app.js").write_text("console.log('ui');", encoding="utf-8")
            (root / "app" / "ui" / ".hidden").write_text("skip", encoding="utf-8")
            (root / "app" / "assets" / "masar.ico").write_bytes(b"\x00\x00\x01\x00")
            (root / "app" / "__pycache__" / "foo.pyc").write_bytes(b"pyc")
            (root / "Masar.exe").write_bytes(b"MZfakeexe")

            # Live owner secrets & data (MUST NEVER enter ZIP)
            (root / "data" / "masar_db.json").write_text(
                json.dumps({
                    "settings": {
                        "geminiApiKey": fake_gemini,
                        "telegramBotToken": fake_tg,
                        "firebaseRefreshToken": fake_refresh,
                        "syncToken": fake_sync_tok,
                    }
                }),
                encoding="utf-8",
            )
            (root / "data" / "masar.log").write_text(fake_sync_tok, encoding="utf-8")
            (root / "data" / "files" / "secret.pdf").write_bytes(b"%PDF-secret")
            (root / "tests" / "test_dummy.py").write_text("# test", encoding="utf-8")

            # Mobile files
            (root / "mobile" / "index.html").write_text("<html>mobile</html>", encoding="utf-8")
            (root / "mobile" / "firebase-config.js").write_text(
                'window.MASAR_FIREBASE_CONFIG = {"apiKey": "AIzaPublicKey", "projectId": "masar-c074a", "authDomain": "masar-c074a.firebaseapp.com"};',
                encoding="utf-8",
            )
            (root / "mobile" / "firestore.rules").write_text("rules_version = '2';", encoding="utf-8")

            # Owner extension config with secret token (MUST be overwritten cleanly)
            (root / "extension" / "masar-config.json").write_text(
                json.dumps({"syncToken": fake_sync_tok, "waGroups": "Secret College Group"}),
                encoding="utf-8",
            )

            out_zip = pathlib.Path(td) / "Masar-Friends-v4.0.0.zip"
            res = release_builder.build_friend_release_zip(
                root,
                out_zip,
                public_fb_config={
                    "apiKey": "AIzaPublicKey",
                    "projectId": "masar-c074a",
                    "authDomain": "masar-c074a.firebaseapp.com",
                    "geminiApiKey": fake_gemini,
                },
                hosting_url="https://masar-c074a.web.app",
                version="4.0.0",
            )
            self.assertTrue(res["ok"])
            self.assertTrue(res["sanitized"])
            self.assertTrue(res["hasSharedFirebase"])
            self.assertTrue(out_zip.exists())

            with zipfile.ZipFile(out_zip, "r") as zf:
                names = set(zf.namelist())
                # Required entries present
                for expected in (
                    "app/masar_server.py",
                    "app/release_builder.py",
                    "app/cloud_defaults.json",
                    "mobile/index.html",
                    "mobile/firebase-config.js",
                    "extension/manifest.json",
                    "extension/masar-config.json",
                    "ابدأ-مسار.bat",
                    "اقرأني-التثبيت.txt",
                    "Masar.exe",
                ):
                    self.assertIn(expected, names, f"Missing expected entry: {expected}")

                # Forbidden paths absent
                for n in names:
                    self.assertFalse(n.startswith("data/"), f"Forbidden data/ entry: {n}")
                    self.assertFalse(n.startswith("tests/"), f"Forbidden tests/ entry: {n}")
                    self.assertNotIn("masar_db.json", n)
                    self.assertNotIn("masar.log", n)
                    self.assertNotIn("__pycache__", n)
                    self.assertNotIn("firestore.rules", n)
                    self.assertNotIn(".hidden", n)

                # Verify cloud_defaults.json
                cd = json.loads(zf.read("app/cloud_defaults.json").decode("utf-8"))
                self.assertEqual(cd["distributionMode"], "friend")
                self.assertEqual(cd["firebaseHostingUrl"], "https://masar-c074a.web.app")
                self.assertEqual(set(cd["firebaseConfig"].keys()), {"apiKey", "projectId", "authDomain"})

                # Verify sanitized extension/masar-config.json
                ec = json.loads(zf.read("extension/masar-config.json").decode("utf-8"))
                self.assertEqual(ec["syncToken"], "")
                self.assertEqual(ec["waGroups"], "")

                # Verify zero owner secrets anywhere in ZIP contents
                for n in names:
                    raw = zf.read(n).decode("utf-8", errors="ignore")
                    for secret in (fake_gemini, fake_tg, fake_refresh, fake_sync_tok, "Secret College Group"):
                        self.assertNotIn(secret, raw, f"Leaked secret in {n}")


class TestServerDefaultsAndFriendMode(unittest.TestCase):
    def test_default_db_and_normalize_db_friend_mode_and_onboarding(self):
        friend_defaults = {
            "firebaseConfig": {"apiKey": "AIzaShared", "projectId": "masar-shared"},
            "firebaseHostingUrl": "https://masar-shared.web.app",
            "distributionMode": "friend",
        }
        with mock.patch.object(masar_server, "get_default_cloud_bundle", return_value=friend_defaults):
            db = masar_server.default_db()
            self.assertEqual(db["settings"]["firebaseConfig"]["projectId"], "masar-shared")
            self.assertEqual(db["settings"]["firebaseHostingUrl"], "https://masar-shared.web.app")
            self.assertFalse(db["settings"]["autoDeployWeb"])
            self.assertFalse(db["settings"]["onboardingCompleted"])
            self.assertTrue(masar_server.is_friend_distribution())

            # Legacy DB with existing courses/tasks/uid must auto-skip onboarding
            legacy = {
                "settings": {"firebaseUid": "uid_existing", "firebaseConfig": {}},
                "courses": [{"id": "c1", "name": "Math"}],
                "tasks": [],
            }
            norm = masar_server.normalize_db(legacy)
            self.assertTrue(norm["settings"]["onboardingCompleted"])
            self.assertEqual(norm["settings"]["firebaseConfig"]["projectId"], "masar-shared")
            self.assertEqual(norm["settings"]["firebaseHostingUrl"], "https://masar-shared.web.app")
            self.assertFalse(norm["settings"]["autoDeployWeb"])

            # Fresh DB without onboardingCompleted keeps it False
            fresh = {"settings": {}, "courses": [], "tasks": []}
            norm_fresh = masar_server.normalize_db(fresh)
            self.assertFalse(norm_fresh["settings"]["onboardingCompleted"])

    def test_detect_installed_browsers_only_returns_allowlisted_existing_keys(self):
        browsers = masar_server.detect_installed_browsers()
        self.assertIsInstance(browsers, dict)
        for k, p in browsers.items():
            self.assertIn(k, ("edge", "chrome"))
            self.assertTrue(pathlib.Path(p).exists())

    def test_new_routes_exist_and_require_session_auth(self):
        src = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        for route in (
            '"/api/extension/prepare-install"',
            '"/api/extension/launch-browser-with-ext"',
            '"/api/release/build-friends-zip"',
            '"/api/release/download-friends-zip"',
        ):
            self.assertIn(route, src)

        # Ensure strict SESSION_TOKEN enforcement on all 4 new routes
        for method, path in (
            ("POST", "/api/extension/prepare-install"),
            ("POST", "/api/extension/launch-browser-with-ext"),
            ("POST", "/api/release/build-friends-zip"),
            ("GET", "/api/release/download-friends-zip"),
        ):
            # Even with no Origin/Sec-Fetch-Site (native mimic), must reject without token
            self.assertFalse(masar_server.is_authorized_api_request(method, path, {}, {}), f"{path} bypassed auth!")
            # With valid session token, allowed
            self.assertTrue(
                masar_server.is_authorized_api_request(
                    method,
                    path,
                    {"X-Masar-Session": masar_server.SESSION_TOKEN},
                    {},
                ),
                f"{path} rejected valid token!",
            )

        # Friend mode guards release build/download endpoints
        self.assertIn("is_friend_distribution()", src)
        self.assertIn('"isFriendDistribution"', src)


class TestFrontendLauncherAndGitignore(unittest.TestCase):
    def test_app_js_onboarding_easy_ext_friend_gating_and_hardened_rules(self):
        js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        for token in (
            "onboardingDialog",
            "prepareExtInstall",
            "launchBrowserWithExt",
            "buildFriendsRelease",
            "isFriendDistribution",
            "completeOnboarding",
            "openOnboarding",
        ):
            self.assertIn(token, js, f"Missing UI token: {token}")

        # copyFirestoreRules fetches from single source of truth (/api/cloud/firestore-rules -> mobile/firestore.rules)
        self.assertIn("/api/cloud/firestore-rules", js)
        rules_txt = (ROOT / "mobile" / "firestore.rules").read_text(encoding="utf-8")
        self.assertIn("users/{userId}/masar/state", rules_txt)
        self.assertIn("950000", rules_txt)
        self.assertIn("850000", rules_txt)

    def test_launcher_checks_bundled_portable_python(self):
        cs = (ROOT / "app" / "MasarLauncher.cs").read_text(encoding="utf-8")
        self.assertIn('Path.Combine(_rootDir, "python", "pythonw.exe")', cs)
        self.assertIn('Path.Combine(_rootDir, "python", "python.exe")', cs)

    def test_sanitize_public_firebase_config_rejects_malformed_project_id(self):
        self.assertEqual(
            release_builder.sanitize_public_firebase_config({"apiKey": "AIzaKey", "projectId": "bad/project@evil"}),
            {},
        )
        self.assertEqual(
            release_builder.sanitize_public_firebase_config({"apiKey": "AIzaKey", "projectId": "ab"}),
            {},
        )

    def test_verify_archive_sanitized_rejects_case_traversal_nested_data_and_env(self):
        bad_names = [
            "Data/secret.txt",
            "python/data/state.json",
            "app/../outside.py",
            "/etc/passwd",
            "C:\\Windows\\win.ini",
            "python/.env",
            "app/MASAR_DB.JSON",
            "app/cert.pem",
        ]
        for bad in bad_names:
            with tempfile.TemporaryDirectory() as td:
                zp = pathlib.Path(td) / "bad.zip"
                with zipfile.ZipFile(zp, "w") as zf:
                    zf.writestr(bad, "x")
                with self.assertRaises(RuntimeError, msg=f"Should reject {bad}"):
                    release_builder._verify_archive_sanitized(zp)

    def test_build_friend_release_zip_empty_cfg_fallback_and_bundled_python_filters(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td) / "repo"
            (root / "app").mkdir(parents=True)
            (root / "mobile").mkdir(parents=True)
            (root / "python" / "__pycache__").mkdir(parents=True)
            (root / "python" / "data").mkdir(parents=True)
            (root / "mobile" / "firebase-config.js").write_text(
                'window.MASAR_FIREBASE_CONFIG = {"apiKey": "AIzaFallback", "projectId": "masar-fallback"};\n',
                encoding="utf-8",
            )
            (root / "python" / "pythonw.exe").write_bytes(b"py")
            (root / "python" / ".env").write_text("SECRET=1", encoding="utf-8")
            (root / "python" / "__pycache__" / "x.pyc").write_bytes(b"pyc")
            (root / "python" / "data" / "leak.json").write_text("{}", encoding="utf-8")

            out_zip = pathlib.Path(td) / "out.zip"
            res = release_builder.build_friend_release_zip(
                root,
                out_zip,
                public_fb_config={},  # must fall back to mobile/firebase-config.js
                include_bundled_python=True,
            )
            self.assertTrue(res["hasSharedFirebase"])
            with zipfile.ZipFile(out_zip, "r") as zf:
                names = set(zf.namelist())
                self.assertIn("python/pythonw.exe", names)
                self.assertNotIn("python/.env", names)
                self.assertNotIn("python/__pycache__/x.pyc", names)
                self.assertNotIn("python/data/leak.json", names)
                cd = json.loads(zf.read("app/cloud_defaults.json").decode("utf-8"))
                self.assertEqual(cd["firebaseConfig"]["projectId"], "masar-fallback")

    def test_safe_source_file_blocks_outside_resolution(self):
        with tempfile.TemporaryDirectory() as td:
            base = pathlib.Path(td) / "base"
            outside = pathlib.Path(td) / "outside.txt"
            base.mkdir()
            inside = base / "ok.txt"
            inside.write_text("ok", encoding="utf-8")
            outside.write_text("no", encoding="utf-8")
            self.assertTrue(release_builder._safe_source_file(inside, base))
            self.assertFalse(release_builder._safe_source_file(outside, base))

    def test_friend_mode_blocks_run_web_deploy_and_settings_autodeploy(self):
        friend_defaults = {
            "firebaseConfig": {"apiKey": "AIzaShared", "projectId": "masar-shared"},
            "firebaseHostingUrl": "https://masar-shared.web.app",
            "distributionMode": "friend",
        }
        with mock.patch.object(masar_server, "get_default_cloud_bundle", return_value=friend_defaults):
            res = masar_server.run_web_deploy("fake-token", auto=False)
            self.assertFalse(res["ok"])
            srv_src = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
            self.assertIn('elif k == "autoDeployWeb" and is_friend_distribution():', srv_src)
            self.assertIn("if hosting_tok and not is_friend_distribution():", srv_src)
            self.assertIn("Content-Security-Policy", srv_src)
            self.assertIn("stdin=subprocess.DEVNULL", srv_src)

    def test_gitignore_excludes_cloud_defaults(self):
        gi = (ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn("app/cloud_defaults.json", gi)
        self.assertIn("python/", gi)
        self.assertIn("_masar_backup_*/", gi)

    def test_release_builder_allowlist_covers_all_app_py_modules(self):
        disk_py = {p.name for p in (ROOT / "app").glob("*.py")}
        allowlisted = set(release_builder.ALLOWED_APP_PY_FILES)
        missing = sorted(disk_py - allowlisted)
        self.assertEqual(missing, [], f"Missing app/*.py files in release_builder.ALLOWED_APP_PY_FILES: {missing}")


if __name__ == "__main__":
    unittest.main()
