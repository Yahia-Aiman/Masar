#!/usr/bin/env python3
"""
TDD tests for Ubuntu / Linux cross-platform support and sanitized
Masar-Ubuntu-v4.0.0.tar.gz release builder.
"""

import io
import json
import pathlib
import sys
import tarfile
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "app"))

import release_builder  # noqa: E402
import masar_server  # noqa: E402


class TestUbuntuReleaseBuilder(unittest.TestCase):
    def test_ubuntu_scripts_and_readme_are_pure_lf_and_complete(self):
        start_sh = release_builder.build_ubuntu_start_script()
        install_sh = release_builder.build_ubuntu_install_script()
        readme = release_builder.build_ubuntu_readme("4.0.0", "https://masar-c074a.web.app")

        self.assertTrue(start_sh.startswith("#!/usr/bin/env bash\n"))
        self.assertNotIn("\r", start_sh)
        self.assertIn("--stop", start_sh)
        self.assertIn("--minimized", start_sh)
        self.assertIn("python3", start_sh)
        self.assertIn("/api/health", start_sh)
        self.assertIn("xdg-open", start_sh)
        self.assertIn("google-chrome", start_sh)

        self.assertTrue(install_sh.startswith("#!/usr/bin/env bash\n"))
        self.assertNotIn("\r", install_sh)
        self.assertIn("chmod 755", install_sh)
        self.assertIn(".local/share/applications/masar.desktop", install_sh)
        self.assertIn("libnotify-bin", install_sh)
        self.assertIn("python3", install_sh)

        self.assertNotIn("\r", readme)
        self.assertIn("4.0.0", readme)
        self.assertIn("https://masar-c074a.web.app", readme)

    def test_verify_tar_sanitized_rejects_bad_paths(self):
        bad_names = [
            "Masar-Ubuntu-v4.0.0/data/masar_db.json",
            "Masar-Ubuntu-v4.0.0/Data/state.json",
            "Masar-Ubuntu-v4.0.0/../outside.py",
            "/etc/passwd",
            "C:\\Windows\\win.ini",
            "Masar-Ubuntu-v4.0.0/app/.env",
            "Masar-Ubuntu-v4.0.0/app/MASAR_DB.JSON",
            "Masar-Ubuntu-v4.0.0/app/key.pem",
            "Masar-Ubuntu-v4.0.0/tests/test_x.py",
        ]
        for bad in bad_names:
            with tempfile.TemporaryDirectory() as td:
                tp = pathlib.Path(td) / "bad.tar.gz"
                with tarfile.open(tp, "w:gz") as tf:
                    info = tarfile.TarInfo(name=bad)
                    payload = b"x"
                    info.size = len(payload)
                    tf.addfile(info, io.BytesIO(payload))
                with self.assertRaises(RuntimeError, msg=f"Should reject {bad}"):
                    release_builder._verify_tar_sanitized(tp)

    def test_build_ubuntu_release_tar_gz_is_sanitized_and_executable(self):
        fake_gemini = "FAKE_GEMINI_UBUNTU_999"
        fake_tg = "FAKE_TG_UBUNTU_888"
        fake_refresh = "FAKE_REFRESH_UBUNTU_777"
        fake_sync_tok = "msr_ubuntu_owner_secret_666"

        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td) / "repo"
            (root / "app" / "ui").mkdir(parents=True)
            (root / "app" / "assets").mkdir(parents=True)
            (root / "app" / "__pycache__").mkdir(parents=True)
            (root / "data" / "files").mkdir(parents=True)
            (root / "mobile").mkdir(parents=True)
            (root / "extension").mkdir(parents=True)
            (root / "tests").mkdir(parents=True)

            for py_name in release_builder.ALLOWED_APP_PY_FILES:
                (root / "app" / py_name).write_text(f"# {py_name}\n", encoding="utf-8")
            (root / "app" / "ui" / "index.html").write_text("<html></html>", encoding="utf-8")
            (root / "app" / "ui" / "app.js").write_text("// ui", encoding="utf-8")
            (root / "app" / "assets" / "masar.svg").write_text("<svg/>", encoding="utf-8")
            (root / "app" / "__pycache__" / "foo.pyc").write_bytes(b"pyc")
            (root / "Masar.exe").write_bytes(b"MZfakeexe")
            (root / "run.bat").write_text("@echo off\r\n", encoding="utf-8")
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
            (root / "tests" / "test_dummy.py").write_text("# test", encoding="utf-8")
            (root / "mobile" / "index.html").write_text("<html>mobile</html>", encoding="utf-8")
            (root / "mobile" / "icon-192.png").write_bytes(b"\x89PNG")
            (root / "mobile" / "firebase-config.js").write_text(
                'window.MASAR_FIREBASE_CONFIG = {"apiKey": "AIzaPublicUbuntu", "projectId": "masar-c074a"};',
                encoding="utf-8",
            )
            (root / "mobile" / "firestore.rules").write_text("rules_version = '2';", encoding="utf-8")
            (root / "extension" / "masar-config.json").write_text(
                json.dumps({"syncToken": fake_sync_tok, "waGroups": "Private Group"}),
                encoding="utf-8",
            )

            out_tar = pathlib.Path(td) / "Masar-Ubuntu-v4.0.0.tar.gz"
            res = release_builder.build_ubuntu_release_tar_gz(
                root,
                out_tar,
                public_fb_config={},  # must fall back to mobile/firebase-config.js
                version="4.0.0",
            )
            self.assertTrue(res["ok"])
            self.assertEqual(res["platform"], "ubuntu")
            self.assertTrue(res["sanitized"])
            self.assertTrue(res["hasSharedFirebase"])
            self.assertTrue(out_tar.exists())

            prefix = "Masar-Ubuntu-v4.0.0/"
            with tarfile.open(out_tar, "r:gz") as tf:
                members = {m.name: m for m in tf.getmembers()}
                names = set(members.keys())
                # No tarbomb: everything under top-level prefix
                for n in names:
                    self.assertTrue(n.startswith(prefix), f"Entry outside top-level folder: {n}")

                # Required files & executable modes
                for req in (
                    f"{prefix}start-masar.sh",
                    f"{prefix}install-ubuntu.sh",
                    f"{prefix}README-UBUNTU.txt",
                    f"{prefix}app/masar_server.py",
                    f"{prefix}app/cloud_defaults.json",
                    f"{prefix}mobile/index.html",
                    f"{prefix}mobile/firebase-config.js",
                    f"{prefix}extension/manifest.json",
                    f"{prefix}extension/masar-config.json",
                ):
                    self.assertIn(req, names, f"Missing {req}")

                self.assertEqual(members[f"{prefix}start-masar.sh"].mode & 0o777, 0o755)
                self.assertEqual(members[f"{prefix}install-ubuntu.sh"].mode & 0o777, 0o755)
                self.assertNotIn(b"\r", tf.extractfile(f"{prefix}start-masar.sh").read())
                self.assertNotIn(b"\r", tf.extractfile(f"{prefix}install-ubuntu.sh").read())

                # No Windows binaries, bats, data, tests, __pycache__, firestore.rules
                for n in names:
                    self.assertFalse(n.endswith("Masar.exe"), f"Unexpected Windows exe: {n}")
                    self.assertFalse(n.endswith(".bat"), f"Unexpected bat file: {n}")
                    self.assertNotIn("/data/", n)
                    self.assertNotIn("/tests/", n)
                    self.assertNotIn("__pycache__", n)
                    self.assertNotIn("firestore.rules", n)

                cd = json.loads(tf.extractfile(f"{prefix}app/cloud_defaults.json").read().decode("utf-8"))
                self.assertEqual(cd["distributionMode"], "friend")
                self.assertEqual(cd["firebaseConfig"]["projectId"], "masar-c074a")

                ec = json.loads(tf.extractfile(f"{prefix}extension/masar-config.json").read().decode("utf-8"))
                self.assertEqual(ec["syncToken"], "")
                self.assertEqual(ec["waGroups"], "")

                for n, m in members.items():
                    if m.isfile():
                        raw = tf.extractfile(m).read().decode("utf-8", errors="ignore")
                        for secret in (fake_gemini, fake_tg, fake_refresh, fake_sync_tok, "Private Group"):
                            self.assertNotIn(secret, raw, f"Secret leaked in {n}")


class TestLinuxCrossPlatformServer(unittest.TestCase):
    def test_detect_installed_browsers_on_linux(self):
        def fake_which(cmd):
            return {"google-chrome": "/usr/bin/google-chrome", "microsoft-edge": "/usr/bin/microsoft-edge"}.get(cmd)

        with mock.patch.object(masar_server.os, "name", "posix"), \
             mock.patch.object(masar_server.sys, "platform", "linux"), \
             mock.patch.object(masar_server.shutil, "which", side_effect=fake_which):
            found = masar_server.detect_installed_browsers()
            self.assertEqual(found.get("chrome"), "/usr/bin/google-chrome")
            self.assertEqual(found.get("edge"), "/usr/bin/microsoft-edge")

    def test_open_path_in_os_on_linux_uses_xdg_open_safely(self):
        with mock.patch.object(masar_server.os, "name", "posix"), \
             mock.patch.object(masar_server.sys, "platform", "linux"), \
             mock.patch.object(masar_server.shutil, "which", return_value="/usr/bin/xdg-open"), \
             mock.patch.object(masar_server.subprocess, "Popen") as popen_mock:
            ok = masar_server.open_path_in_os(pathlib.Path("/tmp/masar"))
            self.assertTrue(ok)
            args, kwargs = popen_mock.call_args
            self.assertEqual(args[0][0], "/usr/bin/xdg-open")
            self.assertFalse(kwargs.get("shell", True))
            self.assertEqual(kwargs.get("stdin"), masar_server.subprocess.DEVNULL)

    def test_enqueue_desktop_notification_fires_notify_send_on_linux(self):
        with mock.patch.object(masar_server.sys, "platform", "linux"), \
             mock.patch.object(masar_server.shutil, "which", return_value="/usr/bin/notify-send"), \
             mock.patch.object(masar_server.subprocess, "Popen") as popen_mock:
            masar_server.enqueue_desktop_notification("Masar", "Test body", "t_1", urgent=True)
            args, kwargs = popen_mock.call_args
            cmd = args[0]
            self.assertEqual(cmd[0], "/usr/bin/notify-send")
            self.assertIn("--", cmd)
            self.assertIn("Masar", cmd)
            self.assertFalse(kwargs.get("shell", True))

    def test_linux_startup_and_desktop_shortcut_in_temp_home(self):
        with tempfile.TemporaryDirectory() as td:
            home = pathlib.Path(td) / "home"
            fake_root = pathlib.Path(td) / "masar"
            (home / "Desktop").mkdir(parents=True)
            fake_root.mkdir()
            (fake_root / "start-masar.sh").write_text("#!/usr/bin/env bash\n", encoding="utf-8")
            with mock.patch.object(masar_server, "ROOT_DIR", fake_root), \
                 mock.patch.object(masar_server.os, "name", "posix"), \
                 mock.patch.object(masar_server.sys, "platform", "linux"), \
                 mock.patch.object(pathlib.Path, "home", return_value=home):
                self.assertFalse(masar_server.is_startup_enabled())
                self.assertTrue(masar_server.set_startup_enabled(True))
                self.assertTrue(masar_server.is_startup_enabled())
                autostart_file = home / ".config" / "autostart" / "masar.desktop"
                self.assertTrue(autostart_file.exists())
                self.assertIn("--minimized", autostart_file.read_text(encoding="utf-8"))

                self.assertFalse(masar_server.set_startup_enabled(False))
                self.assertFalse(autostart_file.exists())

                sc_path = pathlib.Path(masar_server.create_desktop_shortcut())
                self.assertTrue(sc_path.exists())
                self.assertTrue((home / "Desktop" / "masar.desktop").exists())

    def test_verify_tar_sanitized_rejects_symlink_exe_and_tarbomb(self):
        with tempfile.TemporaryDirectory() as td:
            tp = pathlib.Path(td) / "sym.tar.gz"
            with tarfile.open(tp, "w:gz") as tf:
                info = tarfile.TarInfo(name="Masar-Ubuntu-v4.0.0/evil")
                info.type = tarfile.SYMTYPE
                info.linkname = "/etc/passwd"
                tf.addfile(info)
            with self.assertRaises(RuntimeError):
                release_builder._verify_tar_sanitized(tp, expected_prefix="Masar-Ubuntu-v4.0.0")

            tp2 = pathlib.Path(td) / "exe.tar.gz"
            with tarfile.open(tp2, "w:gz") as tf:
                release_builder._tar_add_bytes(tf, "Masar-Ubuntu-v4.0.0/Masar.exe", b"MZ")
            with self.assertRaises(RuntimeError):
                release_builder._verify_tar_sanitized(tp2, expected_prefix="Masar-Ubuntu-v4.0.0")

            tp3 = pathlib.Path(td) / "bomb.tar.gz"
            with tarfile.open(tp3, "w:gz") as tf:
                release_builder._tar_add_bytes(tf, "outside.txt", b"x")
            with self.assertRaises(RuntimeError):
                release_builder._verify_tar_sanitized(tp3, expected_prefix="Masar-Ubuntu-v4.0.0")

    def test_linux_desktop_entry_escapes_special_chars(self):
        self.assertEqual(masar_server._escape_desktop_exec_arg("a%b$c\"d`e\\f"), 'a%%b\\$c\\"d\\`e\\\\f')
        with self.assertRaises(ValueError):
            masar_server._escape_desktop_exec_arg("bad\npath")

    def test_ubuntu_release_routes_require_session_auth_and_friend_guard(self):
        src = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        self.assertIn('"/api/release/build-ubuntu-tar"', src)
        self.assertIn('"/api/release/download-ubuntu-tar"', src)
        for method, path in (
            ("POST", "/api/release/build-ubuntu-tar"),
            ("GET", "/api/release/download-ubuntu-tar"),
        ):
            self.assertFalse(masar_server.is_authorized_api_request(method, path, {}, {}))
            self.assertTrue(
                masar_server.is_authorized_api_request(
                    method,
                    path,
                    {"X-Masar-Session": masar_server.SESSION_TOKEN},
                    {},
                )
            )


class TestUiAndGitignoreUbuntu(unittest.TestCase):
    def test_ui_has_ubuntu_release_button_and_gitignore_has_tar_gz(self):
        js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        gi = (ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn("buildUbuntuRelease", js)
        self.assertIn("/api/release/build-ubuntu-tar", js)
        self.assertIn("*.tar.gz", gi)


if __name__ == "__main__":
    unittest.main()
