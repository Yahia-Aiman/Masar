#!/usr/bin/env python3
"""
TDD & Live QA Integration Tests:
1. /cloud-login CSP fix (allows https://apis.google.com & https://*.web.app -> fixes auth/internal-error)
2. /cloud-login 127.0.0.1 -> localhost redirect (fixes auth/unauthorized-domain)
3. /cloud-login clean Friend Mode branding (hides Firebase & auto-deploy text)
4. Categorized Settings UI (5 categories: account, sync, appearance, alerts, data) & CSS
5. Mobile QA fixes (case 'pick', zero missing data-act handlers on Desktop & Mobile)
6. Live isolated ThreadingHTTPServer QA suite covering routes, auth, CRUD, validation & static assets
"""

import http.client
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "app"))

import masar_server  # noqa: E402


class _IsolatedServerMixin:
    """Spins up an isolated MasarHandler server on port 0 with temp data dir (never touches live DB)."""

    def start_isolated_server(self):
        self._td = tempfile.TemporaryDirectory()
        self._tmp = pathlib.Path(self._td.name)
        self._data_dir = self._tmp / "data"
        self._files_dir = self._data_dir / "files"
        self._backups_dir = self._data_dir / "backups"
        self._ext_dir = self._tmp / "extension"
        self._data_dir.mkdir(parents=True)
        self._files_dir.mkdir(parents=True)
        self._backups_dir.mkdir(parents=True)
        self._ext_dir.mkdir(parents=True)
        self._db_path = self._data_dir / "masar_db.json"

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), masar_server.MasarHandler)
        self._port = self._server.server_address[1]

        fresh_db = masar_server.default_db()
        fresh_db["settings"]["firebaseConfig"] = {
            "apiKey": "AIzaSyntheticTestKey1234567890",
            "authDomain": "masar-test.firebaseapp.com",
            "projectId": "masar-test",
        }
        fresh_db["settings"]["firebaseHostingUrl"] = "https://masar-test.web.app"

        self._patches = [
            mock.patch.object(masar_server, "PORT", self._port),
            mock.patch.object(masar_server, "DATA_DIR", self._data_dir),
            mock.patch.object(masar_server, "FILES_DIR", self._files_dir),
            mock.patch.object(masar_server, "BACKUPS_DIR", self._backups_dir),
            mock.patch.object(masar_server, "DB_PATH", self._db_path),
            mock.patch.object(masar_server, "EXTENSION_DIR", self._ext_dir),
            mock.patch.object(masar_server, "DB", fresh_db),
        ]
        for p in self._patches:
            p.start()

        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def stop_isolated_server(self):
        self._server.shutdown()
        self._server.server_close()
        self._thread.join(timeout=3)
        for p in reversed(self._patches):
            p.stop()
        self._td.cleanup()

    def http_req(self, method: str, path: str, body=None, headers=None, host_header=None):
        conn = http.client.HTTPConnection("127.0.0.1", self._port, timeout=5)
        hdrs = dict(headers or {})
        hdrs["Host"] = host_header or f"localhost:{self._port}"
        payload = None
        if body is not None:
            if isinstance(body, (dict, list)):
                payload = json.dumps(body).encode("utf-8")
                hdrs.setdefault("Content-Type", "application/json")
            elif isinstance(body, str):
                payload = body.encode("utf-8")
            else:
                payload = body
        conn.request(method, path, body=payload, headers=hdrs)
        resp = conn.getresponse()
        raw = resp.read()
        resp_headers = {k.lower(): v for k, v in resp.getheaders()}
        conn.close()
        return resp.status, resp_headers, raw


class TestCloudLoginCspRedirectAndFriendBranding(unittest.TestCase, _IsolatedServerMixin):
    def setUp(self):
        self.start_isolated_server()

    def tearDown(self):
        self.stop_isolated_server()

    def test_cloud_login_redirects_127_to_localhost(self):
        st, hdrs, _ = self.http_req("GET", "/cloud-login", host_header=f"127.0.0.1:{self._port}")
        self.assertEqual(st, 302)
        self.assertEqual(hdrs.get("location"), f"http://localhost:{self._port}/cloud-login")

        # Preserves ?mode=deploy in owner mode
        with mock.patch.object(masar_server, "is_friend_distribution", return_value=False):
            st2, hdrs2, _ = self.http_req("GET", "/cloud-login?mode=deploy", host_header=f"127.0.0.1:{self._port}")
            self.assertEqual(st2, 302)
            self.assertEqual(hdrs2.get("location"), f"http://localhost:{self._port}/cloud-login?mode=deploy")

        # Strips mode=deploy in friend mode
        with mock.patch.object(masar_server, "is_friend_distribution", return_value=True):
            st3, hdrs3, _ = self.http_req("GET", "/cloud-login?mode=deploy", host_header=f"127.0.0.1:{self._port}")
            self.assertEqual(st3, 302)
            self.assertEqual(hdrs3.get("location"), f"http://localhost:{self._port}/cloud-login")

    def test_cloud_login_csp_allows_apis_google_and_web_app(self):
        st, hdrs, raw = self.http_req("GET", "/cloud-login", host_header=f"localhost:{self._port}")
        self.assertEqual(st, 200)
        csp = hdrs.get("content-security-policy", "")
        self.assertIn("https://apis.google.com", csp)
        self.assertIn("https://www.gstatic.com", csp)
        self.assertIn("https://masar-test.web.app", csp)
        self.assertNotIn("https://*.web.app", csp)
        self.assertIn("https://*.firebaseapp.com", csp)
        self.assertIn("https://accounts.google.com", csp)
        self.assertIn("object-src 'none'", csp)
        self.assertIn("base-uri 'none'", csp)
        self.assertIn("form-action 'none'", csp)
        directives = {part.strip().split()[0]: part.strip() for part in csp.split(";") if part.strip()}
        self.assertIn("https://apis.google.com", directives.get("script-src", ""))
        self.assertNotIn("'unsafe-inline'", directives.get("script-src", ""))
        self.assertIn("'nonce-", directives.get("script-src", ""))
        self.assertIn("https://masar-test.web.app", directives.get("frame-src", ""))
        self.assertIn("https://masar-test.web.app", directives.get("connect-src", ""))
        self.assertIn("https://apis.google.com", directives.get("frame-src", ""))
        self.assertIn("https://apis.google.com", directives.get("connect-src", ""))
        self.assertIn("https://*.googleusercontent.com", directives.get("img-src", ""))
        self.assertIn('nonce="', raw.decode("utf-8"))

    def test_cloud_login_friend_mode_hides_firebase_and_autodeploy_branding(self):
        with mock.patch.object(masar_server, "is_friend_distribution", return_value=True):
            st, _, raw = self.http_req("GET", "/cloud-login", host_header=f"localhost:{self._port}")
            self.assertEqual(st, 200)
            html_txt = raw.decode("utf-8")
            self.assertIn("تسجيل الدخول إلى مسار", html_txt)
            self.assertIn("المتابعة بحساب Google", html_txt)
            body_visible = html_txt.split("<script", 1)[0]
            self.assertNotIn("Firebase", body_visible)
            self.assertNotIn("النشر التلقائي", html_txt)
            self.assertNotIn("Firebase Hosting", html_txt)
            self.assertNotIn("/api/cloud/deploy-web", html_txt)
            self.assertIn("تعذّر تحميل إعدادات المزامنة السحابية", html_txt)
            self.assertIn("تم تسجيل الدخول والمزامنة بنجاح بحساب:", html_txt)
            if shutil.which("node"):
                m = re.search(r"<script[^>]*>(.*?)</script>", html_txt, re.S)
                self.assertIsNotNone(m)
                proc = subprocess.run(
                    ["node", "--input-type=module", "--check"],
                    input=m.group(1),
                    text=True,
                    encoding="utf-8",
                    capture_output=True,
                )
                self.assertEqual(proc.returncode, 0, f"Invalid inline JS in friend /cloud-login: {proc.stderr}")


class TestLiveQaEndToEndApiAndStatic(unittest.TestCase, _IsolatedServerMixin):
    def setUp(self):
        self.start_isolated_server()
        self.auth_hdr = {"X-Masar-Session": masar_server.SESSION_TOKEN}

    def tearDown(self):
        self.stop_isolated_server()

    def test_static_ui_assets_and_auth_boundaries(self):
        st, _, raw = self.http_req("GET", "/")
        self.assertEqual(st, 200)
        self.assertIn(masar_server.SESSION_TOKEN, raw.decode("utf-8"))

        for asset in ("/style.css", "/desktop-extras.css", "/app.js", "/masar.svg"):
            ast, _, abody = self.http_req("GET", asset)
            self.assertEqual(ast, 200, f"Asset failed: {asset}")
            self.assertGreater(len(abody), 10)

        st_h, _, _ = self.http_req("GET", "/api/health")
        self.assertEqual(st_h, 200)
        st_unauth, _, _ = self.http_req("GET", "/api/state")
        self.assertEqual(st_unauth, 403)
        st_auth, _, state_raw = self.http_req("GET", "/api/state", headers=self.auth_hdr)
        self.assertEqual(st_auth, 200)
        state = json.loads(state_raw.decode("utf-8"))
        self.assertIn("settings", state)
        self.assertIn("system", state)

        st_bad_host, _, _ = self.http_req("GET", "/api/health", host_header="evil.com:47821")
        self.assertEqual(st_bad_host, 403)

    def test_full_crud_validation_diagnostics_ics_and_backup(self):
        st_bad_json, _, _ = self.http_req("POST", "/api/courses", body="{not-json", headers=self.auth_hdr)
        self.assertEqual(st_bad_json, 400)
        st_empty_c, _, _ = self.http_req("POST", "/api/courses", body={"name": "   "}, headers=self.auth_hdr)
        self.assertEqual(st_empty_c, 400)

        st, _, raw = self.http_req("POST", "/api/courses", body={"name": "Algorithms", "code": "CS201"}, headers=self.auth_hdr)
        self.assertEqual(st, 200)
        cid = json.loads(raw)["course"]["id"]

        st_empty_t, _, _ = self.http_req("POST", "/api/tasks", body={"title": ""}, headers=self.auth_hdr)
        self.assertEqual(st_empty_t, 400)
        st, _, raw = self.http_req(
            "POST",
            "/api/tasks",
            body={"title": "Final Exam", "type": "exam", "courseId": cid, "dueAt": "2027-01-15T09:00:00Z"},
            headers=self.auth_hdr,
        )
        self.assertEqual(st, 200)
        tid = json.loads(raw)["task"]["id"]
        st, _, raw = self.http_req("POST", f"/api/tasks/{tid}/update", body={"reviewed": True}, headers=self.auth_hdr)
        self.assertEqual(st, 200)
        self.assertTrue(json.loads(raw)["task"]["reviewed"])

        st_bad_g, _, _ = self.http_req(
            "POST", "/api/course-grades", body={"courseId": cid, "title": "Quiz", "earned": -1, "max": 10}, headers=self.auth_hdr
        )
        self.assertEqual(st_bad_g, 400)
        st, _, raw = self.http_req(
            "POST", "/api/course-grades", body={"courseId": cid, "title": "Midterm", "earned": 25, "max": 30}, headers=self.auth_hdr
        )
        self.assertEqual(st, 200)
        gid = json.loads(raw)["entry"]["id"]
        st, _, _ = self.http_req("POST", f"/api/course-grades/{gid}/delete", body={}, headers=self.auth_hdr)
        self.assertEqual(st, 200)

        st_ics, _, ics_raw = self.http_req("GET", "/api/export/ics", headers=self.auth_hdr)
        self.assertEqual(st_ics, 200)
        self.assertIn("BEGIN:VCALENDAR", ics_raw.decode("utf-8"))
        self.assertIn("TRIGGER:-PT24H", ics_raw.decode("utf-8"))

        st_bak, _, bak_raw = self.http_req("GET", "/api/backup/export", headers=self.auth_hdr)
        self.assertEqual(st_bak, 200)
        bak_json = json.loads(bak_raw.decode("utf-8"))
        self.assertEqual(bak_json["settings"]["syncToken"], "")

        st_diag, _, diag_raw = self.http_req("GET", "/api/system/diagnostics", headers=self.auth_hdr)
        self.assertEqual(st_diag, 200)
        self.assertTrue(json.loads(diag_raw)["ok"])

        st_cln, _, _ = self.http_req("POST", "/api/files/cleanup-orphans", body={}, headers=self.auth_hdr)
        self.assertEqual(st_cln, 200)

        st_404, _, _ = self.http_req("POST", "/api/does-not-exist", body={}, headers=self.auth_hdr)
        self.assertEqual(st_404, 404)

    def test_friend_mode_blocks_release_and_deploy_over_http(self):
        with mock.patch.object(masar_server, "is_friend_distribution", return_value=True):
            for method, route in (
                ("POST", "/api/release/build-friends-zip"),
                ("GET", "/api/release/download-friends-zip"),
                ("POST", "/api/release/build-ubuntu-tar"),
                ("GET", "/api/release/download-ubuntu-tar"),
                ("POST", "/api/cloud/deploy-web"),
            ):
                st, _, _ = self.http_req(method, route, body={} if method == "POST" else None, headers=self.auth_hdr)
                self.assertEqual(st, 403, f"Friend mode failed to block {method} {route}")


class TestCategorizedSettingsAndMobileQa(unittest.TestCase):
    def test_settings_categories_and_localhost_login_in_app_js(self):
        js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        css = (ROOT / "app" / "ui" / "desktop-extras.css").read_text(encoding="utf-8")
        for token in (
            "settingsTab",
            "setSettingsTab",
            "SETTINGS_CATEGORIES",
            "settings-cats",
            "settings-cat",
            "onboardingDialog",
        ):
            self.assertIn(token, js, f"Missing categorized settings token in app.js: {token}")
        for cat_id in ("'account'", "'sync'", "'appearance'", "'alerts'", "'data'"):
            self.assertIn(cat_id, js, f"Missing settings category {cat_id}")
        self.assertIn("http://localhost", js)
        self.assertIn("if (popup === 'onboarding') onboardingDialog()", js)
        self.assertIn("if (popup === 'setting' && settingsTab === 'account') settingsDialog()", js)
        self.assertIn(".settings-cats", css)
        self.assertIn(".settings-cat", css)

    def test_zero_missing_data_act_handlers_on_desktop_and_mobile(self):
        for label, js_rel, html_rel in (
            ("DESKTOP", "app/ui/app.js", "app/ui/index.html"),
            ("MOBILE", "mobile/mobile-app.js", "mobile/index.html"),
        ):
            src = (ROOT / js_rel).read_text(encoding="utf-8")
            hsrc = (ROOT / html_rel).read_text(encoding="utf-8")
            acts = set(re.findall(r'data-act=["\']([a-zA-Z0-9_]+)["\']', src + hsrc))
            acts |= set(re.findall(r'\b(?:btn|ib)\(\s*["\']([a-zA-Z0-9_]+)["\']', src))
            cases = set(re.findall(r'\bcase\s+["\']([a-zA-Z0-9_]+)["\']\s*:', src))
            missing = sorted(acts - cases)
            self.assertEqual(missing, [], f"{label} has dead data-act handlers: {missing}")

        m_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn("case 'pick':", m_js)
        self.assertIn("const metaTheme = $('meta[name=\"theme-color\"]')", m_js)


if __name__ == "__main__":
    unittest.main()
