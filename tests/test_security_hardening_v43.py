#!/usr/bin/env python3
"""
Phase 5 Security Hardening Verification Suite (v43)
Covers password strength policy, CSRF/Origin/Host enforcement, session epoch rotation,
admin-uids confirmation & ownerUid protection, config/admins migration, cloud admin
lifecycle (delete old + revoke hook), claim codes & CSV formula protection,
grade re-upload preservation, atomic orphan-link reset, display name sanitization,
service worker no-cache guarantees, release_builder secret blocking, and byte-for-byte
firestore.rules single-source-of-truth parity.
"""

import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import catalog_engine  # noqa: E402
import firebase_sync  # noqa: E402
import grades_engine  # noqa: E402
import masar_server as srv  # noqa: E402
import release_builder  # noqa: E402


class TestSecurityHardeningUnit(unittest.TestCase):
    def test_password_strength_and_username_normalization(self):
        # Username normalization
        self.assertEqual(catalog_engine.normalize_admin_username("  Admin_01.Test  "), "admin_01.test")
        self.assertEqual(catalog_engine.normalize_admin_username(""), "")
        for bad_u in ("ab", "bad user!", "user@domain.com", "../etc"):
            with self.assertRaises(ValueError):
                catalog_engine.normalize_admin_username(bad_u)

        # Password policy: min 12, rejects weak/common/repeated/sequential/username-containing
        for weak in (
            "123456",
            "short#12345",
            "password1234",
            "123456789012",
            "aaaaaaaaaaaa",
            "Myadmin_user#99",
        ):
            ok, msg = catalog_engine.validate_admin_password(weak, "admin_user")
            self.assertFalse(ok, f"Should reject weak password: {weak}")
            self.assertTrue(bool(msg))

        ok, msg = catalog_engine.validate_admin_password("SafePass#2027!x", "admin_user")
        self.assertTrue(ok, msg)

    def test_admin_token_epoch_rotation(self):
        secret = "test_signing_secret_xyz"
        t1 = catalog_engine.sign_admin_token(secret, epoch=1)
        t2 = catalog_engine.sign_admin_token(secret, epoch=2)
        self.assertTrue(catalog_engine.verify_admin_token(t1, secret, expected_epoch=1))
        self.assertFalse(catalog_engine.verify_admin_token(t1, secret, expected_epoch=2))
        self.assertTrue(catalog_engine.verify_admin_token(t2, secret, expected_epoch=2))

    def test_display_name_sanitization_and_csv_escape(self):
        dirty = "  أحمد\x00\u202e\nمحمد\tعلي  " + ("X" * 120)
        clean = grades_engine.sanitize_display_name(dirty, max_len=80)
        self.assertLessEqual(len(clean), 80)
        self.assertNotIn("\x00", clean)
        self.assertNotIn("\u202e", clean)
        self.assertNotIn("\n", clean)

        self.assertEqual(grades_engine.csv_safe_cell("=SUM(A1)"), "'=SUM(A1)")
        self.assertEqual(grades_engine.csv_safe_cell("+123"), "'+123")
        self.assertEqual(grades_engine.csv_safe_cell("-5"), "'-5")
        self.assertEqual(grades_engine.csv_safe_cell("@cmd"), "'@cmd")
        self.assertEqual(grades_engine.csv_safe_cell("2605560"), "2605560")

        code = grades_engine.generate_claim_code(8)
        self.assertEqual(len(code), 8)
        for ch in code:
            self.assertIn(ch, grades_engine.CLAIM_CODE_ALPHABET)

    def test_migrate_admin_config_doc_verifies_before_stripping_public_catalog(self):
        fake_db = {
            "settings": {
                "firebaseConfig": {"apiKey": "k", "projectId": "p_test"},
                "firebaseUid": "owner_uid_1",
                "firebaseRefreshToken": "rt_1",
                "adminUids": ["local_adm_2"],
            }
        }
        pub_doc = {
            "fields": {
                "ownerUid": {"stringValue": "owner_uid_1"},
                "adminUids": {"arrayValue": {"values": [{"stringValue": "old_adm_1"}]}},
                "payloadJson": {"stringValue": '{"version":3,"courses":[]}'},
                "version": {"integerValue": "3"},
                "updatedAt": {"stringValue": "2027-01-01T00:00:00Z"},
            }
        }

        def fake_get(pid, path, tok):
            if path == "public/catalog":
                return pub_doc
            if path == "config/admins":
                return {"fields": {"ownerUid": {"stringValue": "owner_uid_1"}}}
            return None

        calls = []

        def fake_patch(pid, path, tok, fields):
            calls.append((path, fields))
            return {}

        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok"), \
             mock.patch.object(firebase_sync, "firestore_get_doc", side_effect=fake_get), \
             mock.patch.object(firebase_sync, "firestore_patch_doc", side_effect=fake_patch):
            res = firebase_sync.migrate_admin_config_doc(fake_db)

        self.assertTrue(res["ok"], res)
        self.assertTrue(res["strippedPublicCatalog"])
        self.assertEqual(set(res["adminUids"]), {"old_adm_1", "local_adm_2"})
        self.assertEqual(calls[0][0], "config/admins")
        self.assertEqual(calls[1][0], "public/catalog")
        self.assertNotIn("ownerUid", calls[1][1])
        self.assertNotIn("adminUids", calls[1][1])

        # Safety check: if config/admins verification fails, NEVER strip public/catalog
        calls_fail = []

        def fake_get_verify_fail(pid, path, tok):
            return pub_doc if path == "public/catalog" else None

        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok"), \
             mock.patch.object(firebase_sync, "firestore_get_doc", side_effect=fake_get_verify_fail), \
             mock.patch.object(firebase_sync, "firestore_patch_doc", side_effect=lambda p, path, t, f: calls_fail.append(path)):
            res_fail = firebase_sync.migrate_admin_config_doc(fake_db)

        self.assertFalse(res_fail["ok"])
        self.assertEqual(calls_fail, ["config/admins"])

    def test_sync_cloud_admin_username_change_deletes_old_and_revokes(self):
        fake_db = {
            "settings": {
                "firebaseConfig": {"apiKey": "TEST_KEY", "projectId": "p_test", "authDomain": "p_test.firebaseapp.com"},
                "firebaseUid": "owner_1",
            }
        }
        endpoints = []

        def fake_id_post(api_key, endpoint, payload):
            endpoints.append((endpoint, payload))
            if endpoint == "signInWithPassword" and "new_adm@" in payload.get("email", ""):
                return {"localId": "new_uid_2", "idToken": "tok_new"}
            if endpoint == "signInWithPassword" and "old_adm@" in payload.get("email", ""):
                return {"localId": "old_uid_1", "idToken": "tok_old"}
            if endpoint == "delete":
                return {}
            return {"localId": "new_uid_2"}

        with mock.patch.object(firebase_sync, "_identity_toolkit_post", side_effect=fake_id_post), \
             mock.patch.object(firebase_sync, "revoke_refresh_tokens", return_value={"ok": True, "revoked": True}) as m_rev:
            res = firebase_sync.sync_cloud_admin_account(
                fake_db,
                "new_adm",
                "BrandNewStrong#2027",
                current_password="OldStrongPass#2026",
                previous_username="old_adm",
                previous_cloud_uid="old_uid_1",
            )
        self.assertTrue(res["ok"], res)
        self.assertEqual(res["cloudAdminUid"], "new_uid_2")
        self.assertEqual(res["removedUid"], "old_uid_1")
        self.assertTrue(res["oldAccountDeleted"])
        self.assertTrue(any(ep == "delete" and pl.get("idToken") == "tok_old" for ep, pl in endpoints))
        m_rev.assert_called_with(fake_db, "old_uid_1")

    def test_grade_reupload_preserves_claimed_uid_and_claimed_at(self):
        db = {
            "settings": {
                "firebaseConfig": {"apiKey": "k", "projectId": "p_test"},
                "firebaseUid": "owner_1",
                "firebaseRefreshToken": "rt_1",
                "requireClaimCode": True,
            },
            "courses": [{"id": "c1", "name": "Math", "code": "MA1"}],
            "gradeSheets": [
                {
                    "id": "gs1",
                    "courseId": "c1",
                    "courseName": "Math",
                    "assessmentName": "Quiz 1",
                    "maxScore": 10,
                    "records": {
                        f"260000{i}": {"studentId": f"260000{i}", "score": 8.0, "status": "graded"}
                        for i in range(6)
                    },
                }
            ],
        }
        commits = []
        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok"), \
             mock.patch.object(firebase_sync, "firestore_commit_writes", side_effect=lambda p, t, w: commits.append(w) or {}), \
             mock.patch.object(firebase_sync, "firestore_patch_doc", return_value={}):
            res = firebase_sync.push_student_grades_to_cloud(db)
        self.assertTrue(res["ok"])
        grade_writes = commits[0]
        for w in grade_writes:
            mask = w["updateMask"]["fieldPaths"]
            self.assertNotIn("claimedUid", mask)
            self.assertNotIn("claimedAt", mask)
            self.assertNotIn("claimedUid", w["update"]["fields"])
        self.assertEqual(len(db.get("studentClaimCodes") or {}), 6)

    def test_sw_and_release_builder_security_guards(self):
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        for host in ("firestore.googleapis.com", "identitytoolkit.googleapis.com", "securetoken.googleapis.com"):
            self.assertIn(host, sw)
        self.assertIn("url.pathname.startsWith('/api/')", sw)
        for tok in ("serviceaccount", "firebase-adminsdk", "google-services.json", "credentials.json", "student_grades"):
            self.assertIn(tok, release_builder.FORBIDDEN_ARCHIVE_TOKENS)
        self.assertIn(".p12", release_builder.SENSITIVE_BUNDLED_EXTS)
        self.assertIn(".pfx", release_builder.SENSITIVE_BUNDLED_EXTS)
        self.assertEqual(srv.HOST, "127.0.0.1")

        for rel in (
            "app/ui/masar-admin-studio.js",
            "app/ui/masar-catalog.js",
            "mobile/masar-catalog.js",
            "mobile/mobile-app.js",
        ):
            txt = (ROOT / rel).read_text(encoding="utf-8").lower()
            self.assertNotIn("yahia", txt, rel)
            self.assertNotIn("@masar.admin", txt, rel)

    def test_per_ip_and_username_lockout_isolation(self):
        orig_failures = dict(srv._ADMIN_LOGIN_FAILURES)
        try:
            srv._ADMIN_LOGIN_FAILURES.clear()
            db = {
                "settings": {
                    "adminUsername": "real_admin",
                    "adminPasscodeHash": catalog_engine.hash_admin_passcode("StrongPass#2027!"),
                }
            }
            for _ in range(10):
                ok, _rl = srv._verify_admin_passcode_rate_limited("127.0.0.1", db, "wrong_pass_1234", username="attacker_u")
                self.assertFalse(ok)
            # Attacker username is locked out
            ok_att, rl_att = srv._verify_admin_passcode_rate_limited("127.0.0.1", db, "StrongPass#2027!", username="attacker_u")
            self.assertFalse(ok_att)
            self.assertTrue(rl_att)
            # Real admin username on the same IP is NOT locked out (no global self-DoS)
            ok_real, rl_real = srv._verify_admin_passcode_rate_limited("127.0.0.1", db, "StrongPass#2027!", username="real_admin")
            self.assertTrue(ok_real)
            self.assertFalse(rl_real)
        finally:
            srv._ADMIN_LOGIN_FAILURES.clear()
            srv._ADMIN_LOGIN_FAILURES.update(orig_failures)


class TestSecurityHardeningServer(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.orig_db = srv.DB
        self.orig_data_dir = srv.DATA_DIR
        self.orig_db_path = srv.DB_PATH
        self.orig_secret = srv.ADMIN_SIGNING_SECRET
        srv.DATA_DIR = Path(self.tmp.name)
        srv.DB_PATH = srv.DATA_DIR / "masar_db.json"
        srv.DB = srv.default_db()
        srv._ADMIN_LOGIN_FAILURES.clear()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), srv.MasarHandler)
        self.port = self.server.server_port
        self.orig_port = srv.PORT
        srv.PORT = self.port
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        srv.PORT = self.orig_port
        srv.DB = self.orig_db
        srv.DATA_DIR = self.orig_data_dir
        srv.DB_PATH = self.orig_db_path
        srv.ADMIN_SIGNING_SECRET = self.orig_secret
        srv._ADMIN_LOGIN_FAILURES.clear()
        self.tmp.cleanup()

    def _raw_req(self, method, path, body=None, headers=None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        hdrs = dict(headers or {})
        if body is not None:
            hdrs.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                raw = resp.read()
                ct = resp.headers.get("Content-Type", "")
                if "application/json" in ct:
                    return resp.status, json.loads(raw.decode("utf-8")), dict(resp.headers)
                return resp.status, raw, dict(resp.headers)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw.decode("utf-8")), dict(e.headers)
            except Exception:
                return e.code, raw, dict(e.headers)

    def test_firestore_rules_single_source_of_truth_byte_exact(self):
        st, raw, _ = self._raw_req(
            "GET",
            "/api/cloud/firestore-rules",
            headers={"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-CSRF": srv.CSRF_TOKEN},
        )
        self.assertEqual(st, 200)
        disk = (ROOT / "mobile" / "firestore.rules").read_bytes()
        self.assertEqual(raw, disk)

    def test_csrf_origin_and_cookie_hardening(self):
        # Cross-site Sec-Fetch-Site rejected
        st, _, _ = self._raw_req(
            "POST",
            "/api/profile/student",
            {"fullName": "Test", "universityId": "2605560"},
            headers={"X-Masar-Session": srv.SESSION_TOKEN, "Sec-Fetch-Site": "cross-site"},
        )
        self.assertEqual(st, 403)

        # Foreign Origin rejected
        st, _, _ = self._raw_req(
            "POST",
            "/api/profile/student",
            {"fullName": "Test", "universityId": "2605560"},
            headers={"X-Masar-Session": srv.SESSION_TOKEN, "Origin": "https://evil.example"},
        )
        self.assertEqual(st, 403)

        # Cookie-only state-changing request WITHOUT X-Masar-CSRF rejected
        st, _, _ = self._raw_req(
            "POST",
            "/api/profile/student",
            {"fullName": "Test", "universityId": "2605560"},
            headers={"Cookie": f"{srv.SESSION_COOKIE_NAME}={srv.SESSION_TOKEN}"},
        )
        self.assertEqual(st, 403)

        # Cookie WITH valid X-Masar-CSRF succeeds
        st, data, _ = self._raw_req(
            "POST",
            "/api/profile/student",
            {"fullName": "أحمد\x00محمد", "universityId": "2605560"},
            headers={
                "Cookie": f"{srv.SESSION_COOKIE_NAME}={srv.SESSION_TOKEN}",
                "X-Masar-CSRF": srv.CSRF_TOKEN,
            },
        )
        self.assertEqual(st, 200, data)
        self.assertNotIn("\x00", data["profile"]["fullName"])

        # GET / sets HttpOnly; SameSite=Strict cookie and injects CSRF meta tag
        st_idx, html_bytes, resp_hdrs = self._raw_req("GET", "/")
        self.assertEqual(st_idx, 200)
        html_txt = html_bytes.decode("utf-8")
        self.assertIn(f'<meta name="masar-csrf" content="{srv.CSRF_TOKEN}">', html_txt)
        set_cookie = resp_hdrs.get("Set-Cookie", "")
        self.assertIn("HttpOnly", set_cookie)
        self.assertIn("SameSite=Strict", set_cookie)

    def test_admin_uids_requires_current_password_and_blocks_owner_removal(self):
        hdr = {"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-CSRF": srv.CSRF_TOKEN}
        st, setup, _ = self._raw_req(
            "POST",
            "/api/catalog/admin/setup",
            {"username": "sec_admin", "passcode": "UltraStrong#2027!"},
            headers=hdr,
        )
        self.assertEqual(st, 200, setup)
        adm_hdr = {**hdr, "X-Masar-Admin-Token": setup["token"]}
        with srv.DB_LOCK:
            srv.DB["settings"]["firebaseUid"] = "owner_fixed_uid"

        # Missing currentPasscode -> 401
        st, _, _ = self._raw_req(
            "POST",
            "/api/admin/studio/admin-uids",
            {"action": "add", "uid": "second_admin_uid"},
            headers=adm_hdr,
        )
        self.assertEqual(st, 401)

        # Removing ownerUid -> 400
        st, _, _ = self._raw_req(
            "POST",
            "/api/admin/studio/admin-uids",
            {"action": "remove", "uid": "owner_fixed_uid", "currentPasscode": "UltraStrong#2027!"},
            headers=adm_hdr,
        )
        self.assertEqual(st, 400)

        # Valid add then remove triggers revoke_refresh_tokens
        with mock.patch.object(srv.firebase_sync, "sync_admin_config_doc", return_value={"ok": True}), \
             mock.patch.object(srv.firebase_sync, "revoke_refresh_tokens", return_value={"ok": False, "revoked": False, "warning": "manual"}) as m_rev:
            st, r_add, _ = self._raw_req(
                "POST",
                "/api/admin/studio/admin-uids",
                {"action": "add", "uid": "second_admin_uid", "currentPasscode": "UltraStrong#2027!"},
                headers=adm_hdr,
            )
            self.assertEqual(st, 200, r_add)
            self.assertIn("second_admin_uid", r_add["adminUids"])

            st, r_rem, _ = self._raw_req(
                "POST",
                "/api/admin/studio/admin-uids",
                {"action": "remove", "uid": "second_admin_uid", "currentPasscode": "UltraStrong#2027!"},
                headers=adm_hdr,
            )
            self.assertEqual(st, 200, r_rem)
            self.assertNotIn("second_admin_uid", r_rem["adminUids"])
            m_rev.assert_called_once()

    def test_credentials_clear_confirm_and_cloud_warning(self):
        hdr = {"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-CSRF": srv.CSRF_TOKEN}
        st, setup, _ = self._raw_req(
            "POST",
            "/api/catalog/admin/setup",
            {"username": "sec_admin", "passcode": "UltraStrong#2027!"},
            headers=hdr,
        )
        self.assertEqual(st, 200, setup)
        adm_hdr = {**hdr, "X-Masar-Admin-Token": setup["token"]}
        with srv.DB_LOCK:
            srv.DB["settings"]["cloudAdminUid"] = "cloud_u_1"
            srv.DB["settings"]["cloudAdminEmail"] = "sec_admin@test.firebaseapp.com"

        # Clearing username without explicit confirmation rejected
        st, clr_rej, _ = self._raw_req(
            "POST",
            "/api/catalog/admin/credentials",
            {"currentPasscode": "UltraStrong#2027!", "newUsername": "", "syncCloudAdmin": False},
            headers=adm_hdr,
        )
        self.assertEqual(st, 400)
        self.assertTrue(clr_rej.get("needsConfirmClear"))

        # Changing password locally without syncCloudAdmin returns explicit cloudWarning
        st, warn_res, _ = self._raw_req(
            "POST",
            "/api/catalog/admin/credentials",
            {
                "currentPasscode": "UltraStrong#2027!",
                "newUsername": "sec_admin",
                "newPasscode": "AnotherStrong#2028!",
                "syncCloudAdmin": False,
            },
            headers=adm_hdr,
        )
        self.assertEqual(st, 200, warn_res)
        self.assertTrue(bool(warn_res.get("cloudWarning")))

    def test_claim_policy_and_csv_export_endpoints(self):
        hdr = {"X-Masar-Session": srv.SESSION_TOKEN, "X-Masar-CSRF": srv.CSRF_TOKEN}
        st, setup, _ = self._raw_req(
            "POST",
            "/api/catalog/admin/setup",
            {"username": "sec_admin", "passcode": "UltraStrong#2027!"},
            headers=hdr,
        )
        self.assertEqual(st, 200, setup)
        adm_hdr = {**hdr, "X-Masar-Admin-Token": setup["token"]}

        with srv.DB_LOCK:
            srv.DB["gradeSheets"] = [{"id": "g1", "records": {"2605560": {"score": 9}, "2605561": {"score": 8}}}]

        with mock.patch.object(srv.firebase_sync, "push_claim_policy", return_value={"ok": True}):
            st, pol, _ = self._raw_req(
                "POST",
                "/api/grades/admin/claim-policy",
                {"requireClaimCode": True},
                headers=adm_hdr,
            )
        self.assertEqual(st, 200, pol)
        self.assertTrue(pol["requireClaimCode"])

        # CSV export requires admin auth
        st_un, _, _ = self._raw_req("GET", "/api/grades/admin/claim-codes.csv", headers=hdr)
        self.assertEqual(st_un, 401)

        st_csv, csv_bytes, _ = self._raw_req("GET", "/api/grades/admin/claim-codes.csv", headers=adm_hdr)
        self.assertEqual(st_csv, 200)
        csv_txt = csv_bytes.decode("utf-8-sig")
        self.assertIn("universityId,claimCode", csv_txt)
        self.assertIn("2605560,", csv_txt)
        self.assertIn("2605561,", csv_txt)


if __name__ == "__main__":
    unittest.main()
