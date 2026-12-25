import datetime
import io
import json
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import firebase_sync  # noqa: E402
import masar_server as srv  # noqa: E402
from test_p0_sync_and_large_zip import _IsolatedServerMixin  # noqa: E402


class _FakeHttpResp:
    def __init__(self, payload: dict):
        self._raw = json.dumps(payload).encode("utf-8")

    def read(self):
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class TestUserPresenceTelemetry(unittest.TestCase):
    def _sample_db(self):
        return {
            "settings": {
                "firebaseConfig": {"apiKey": "k_test", "projectId": "p_test"},
                "firebaseUid": "admin_uid_1",
                "firebaseRefreshToken": "rtok_test",
                "firebaseEmail": "admin@example.com",
            },
            "catalog": {
                "version": 8,
                "courses": [
                    {"id": "c1", "code": "MATH101", "name": "Linear Algebra"},
                    {"id": "c2", "code": "CS102", "name": "Discrete Math"},
                ],
            },
        }

    def test_firestore_list_docs_paginates_and_handles_403(self):
        calls = []

        def _fake_urlopen(req, timeout=15):
            calls.append(req.full_url)
            if "pageToken=pg2" in req.full_url:
                return _FakeHttpResp({"documents": [{"name": "p/d/user_presence/u2"}]})
            return _FakeHttpResp({"documents": [{"name": "p/d/user_presence/u1"}], "nextPageToken": "pg2"})

        with mock.patch.object(firebase_sync.urllib.request, "urlopen", side_effect=_fake_urlopen):
            docs = firebase_sync.firestore_list_docs("proj", "user_presence", "tok", page_size=50, max_pages=3)
        self.assertEqual(len(docs), 2)
        self.assertEqual(len(calls), 2)
        self.assertIn("pageToken=pg2", calls[1])

        def _fake_403(req, timeout=15):
            raise urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, io.BytesIO(b"PERMISSION_DENIED"))

        with mock.patch.object(firebase_sync.urllib.request, "urlopen", side_effect=_fake_403):
            with self.assertRaises(RuntimeError) as ctx:
                firebase_sync.firestore_list_docs("proj", "user_presence", "tok")
        self.assertIn("403", str(ctx.exception))

    def test_fetch_user_presence_list_summary_and_sorting(self):
        now = datetime.datetime.now(datetime.timezone.utc)
        t_2h = (now - datetime.timedelta(hours=2)).isoformat().replace("+00:00", "Z")
        t_3d = (now - datetime.timedelta(days=3)).isoformat().replace("+00:00", "Z")
        t_12d = (now - datetime.timedelta(days=12)).isoformat().replace("+00:00", "Z")

        raw_docs = [
            {
                "name": "projects/p/databases/(default)/documents/user_presence/u_old",
                "fields": {
                    "uid": {"stringValue": "u_old"},
                    "displayName": {"stringValue": "Old Student"},
                    "email": {"stringValue": "old@example.com"},
                    "appBuild": {"stringValue": "2026.12.25.29"},
                    "deviceType": {"stringValue": "Android PWA"},
                    "catalogVersion": {"integerValue": "6"},
                    "enrolledCount": {"integerValue": "0"},
                    "enrolledCourseIds": {"arrayValue": {"values": []}},
                    "enrolledCourseNames": {"arrayValue": {"values": []}},
                    "hasUniversityId": {"booleanValue": False},
                    "lastSeenAt": {"stringValue": t_12d},
                    "lastSyncAt": {"stringValue": t_12d},
                    "lastSyncError": {"stringValue": "network error"},
                    "diagNote": {"stringValue": "stuck on v29"},
                },
            },
            {
                "name": "projects/p/databases/(default)/documents/user_presence/u_mid",
                "fields": {
                    "uid": {"stringValue": "u_mid"},
                    "displayName": {"stringValue": "Mid Student"},
                    "email": {"stringValue": "mid@example.com"},
                    "appBuild": {"stringValue": "2026.12.25.32"},
                    "deviceType": {"stringValue": "iOS PWA"},
                    "catalogVersion": {"integerValue": "8"},
                    "enrolledCount": {"integerValue": "1"},
                    "enrolledCourseIds": {"arrayValue": {"values": [{"stringValue": "c1"}]}},
                    "enrolledCourseNames": {"arrayValue": {"values": []}},
                    "hasUniversityId": {"booleanValue": True},
                    "lastSeenAt": {"stringValue": t_3d},
                    "lastSyncAt": {"stringValue": t_3d},
                    "lastSyncError": {"stringValue": ""},
                    "diagNote": {"stringValue": ""},
                },
            },
            {
                "name": "projects/p/databases/(default)/documents/user_presence/u_new",
                "fields": {
                    "uid": {"stringValue": "u_new"},
                    "displayName": {"stringValue": "Active Friend"},
                    "email": {"stringValue": "friend@example.com"},
                    "appBuild": {"stringValue": "2026.12.25.32"},
                    "deviceType": {"stringValue": "Android PWA"},
                    "catalogVersion": {"integerValue": "8"},
                    "enrolledCount": {"integerValue": "2"},
                    "enrolledCourseIds": {"arrayValue": {"values": [{"stringValue": "c1"}, {"stringValue": "c2"}]}},
                    "enrolledCourseNames": {"arrayValue": {"values": [{"stringValue": "Linear Algebra"}, {"stringValue": "Discrete Math"}]}},
                    "hasUniversityId": {"booleanValue": True},
                    "lastSeenAt": {"stringValue": t_2h},
                    "lastSyncAt": {"stringValue": t_2h},
                    "lastSyncError": {"stringValue": ""},
                    "diagNote": {"stringValue": ""},
                },
            },
        ]

        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok_ok"), \
             mock.patch.object(firebase_sync, "firestore_list_docs", return_value=raw_docs):
            res = firebase_sync.fetch_user_presence_list(self._sample_db(), latest_build="2026.12.25.32")

        self.assertTrue(res["ok"])
        self.assertEqual([u["uid"] for u in res["users"]], ["u_new", "u_mid", "u_old"])
        self.assertEqual(res["users"][1]["enrolledCourseNames"], ["Linear Algebra"])
        s = res["summary"]
        self.assertEqual(s["totalUsers"], 3)
        self.assertEqual(s["activeToday"], 1)
        self.assertEqual(s["active7Days"], 2)
        self.assertEqual(s["errorUsers"], 1)
        self.assertEqual(s["zeroCourseUsers"], 1)
        self.assertEqual(s["outdatedUsers"], 1)
        self.assertEqual(s["courseCounts"][0]["id"], "c1")
        self.assertEqual(s["courseCounts"][0]["count"], 2)

    def test_fetch_user_presence_list_403_sets_needs_rules_update(self):
        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok_ok"), \
             mock.patch.object(firebase_sync, "firestore_list_docs", side_effect=RuntimeError("Firestore LIST 403: PERMISSION_DENIED")):
            res = firebase_sync.fetch_user_presence_list(self._sample_db(), latest_build="2026.12.25.32")
        self.assertFalse(res["ok"])
        self.assertTrue(res.get("needsRulesUpdate"))

    def test_rules_ui_and_mobile_wiring(self):
        app_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("match /user_presence/{userId}", app_js)
        self.assertIn("allow list: if request.auth != null", app_js)
        self.assertIn("get(/databases/$(database)/documents/public/catalog).data.ownerUid == request.auth.uid", app_js)
        self.assertIn("request.resource.data.uid == request.auth.uid", app_js)
        self.assertIn("'diagNote'", app_js)
        self.assertIn("window.addEventListener('masar:copy-firestore-rules'", app_js)

        studio_js = (ROOT / "app" / "ui" / "masar-admin-studio.js").read_text(encoding="utf-8")
        self.assertIn("['users', 'المستخدمون والتشخيص']", studio_js)
        self.assertIn("/api/admin/studio/users", studio_js)
        self.assertIn("copyRulesFromStudio", studio_js)
        self.assertIn("masar:copy-firestore-rules", studio_js)

        mob_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn("async function reportUserPresence(", mob_js)
        self.assertIn("fbModules.doc(fbDb, 'user_presence', currentUser.uid)", mob_js)
        self.assertIn("case 'sendAdminDiag':", mob_js)
        self.assertIn("btn('sendAdminDiag',", mob_js)

        rules_txt = (ROOT / "mobile" / "firestore.rules").read_text(encoding="utf-8")
        self.assertIn("match /user_presence/{userId}", rules_txt)

    def test_grade_push_supports_950_students_and_batches_commit(self):
        records = {f"260{i:04d}": {"score": 9.0, "name": f"Student {i}"} for i in range(950)}
        db = {
            "settings": {
                "firebaseConfig": {"apiKey": "k_test", "projectId": "p_test"},
                "firebaseUid": "admin_uid_1",
                "firebaseRefreshToken": "rtok_test",
            },
            "courses": [{"id": "c1", "code": "CRS100", "name": "Programming I fall 2026"}],
            "gradeSheets": [
                {
                    "id": "sh_1",
                    "courseId": "c1",
                    "courseName": "Programming I fall 2026",
                    "assessmentName": "Quiz 1",
                    "maxScore": 10.0,
                    "records": records,
                }
            ],
        }
        payloads = firebase_sync.build_per_student_grade_payloads(db)
        self.assertEqual(len(payloads), 950)
        self.assertIn("2600900", payloads)

        # 320 students -> 3 commit calls (150, 150, 20), preserving updateMask without claimedUid
        subset = [f"260{i:04d}" for i in range(320)]
        commit_calls = []

        def fake_commit(pid, tok, writes):
            commit_calls.append(writes)
            return {"writeResults": []}

        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok_ok"), \
             mock.patch.object(firebase_sync, "firestore_commit_writes", side_effect=fake_commit):
            res = firebase_sync.push_student_grades_to_cloud(db, target_student_ids=subset)
        self.assertTrue(res["ok"])
        self.assertEqual(res["pushedCount"], 320)
        self.assertEqual(res["totalCount"], 320)
        self.assertEqual([len(c) for c in commit_calls], [150, 150, 20])
        for batch in commit_calls:
            for w in batch:
                self.assertNotIn("claimedUid", w["update"]["fields"])
                self.assertNotIn("claimedUid", w["updateMask"]["fieldPaths"])

        # Fallback per-doc patch when one batch raises non-401 error
        patched = []
        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok_ok"), \
             mock.patch.object(firebase_sync, "firestore_commit_writes", side_effect=RuntimeError("Firestore COMMIT 500: boom")), \
             mock.patch.object(firebase_sync, "firestore_patch_doc", side_effect=lambda *a, **k: patched.append(a[1]) or {}):
            res2 = firebase_sync.push_student_grades_to_cloud(db, target_student_ids=subset[:8])
        self.assertTrue(res2["ok"])
        self.assertEqual(res2["pushedCount"], 8)
        self.assertEqual(len(patched), 8)

    def test_course_identity_prefers_real_names_over_crs_codes(self):
        import subprocess

        for rel in ("mobile/mobile-app.js", "app/ui/app.js"):
            txt = (ROOT / rel).read_text(encoding="utf-8")
            start = txt.index("const REF_PALETTE =")
            end = txt.index("const fullDate =", start)
            snippet = txt[start:end]
            node_code = (
                "const art = { computer: 1, matrix: 1, code: 1, chart: 1, network: 1, file: 1 };\n"
                "const safeHexColor = (c, f) => c || f;\n"
                + snippet +
                "\nconst cases = [\n"
                "  [{ id: '1', code: 'CRS100', name: 'Programming I fall 2026' }, 'Programming I'],\n"
                "  [{ id: '2', code: 'CRS101', name: 'ANU-Linear Algebra-Computer and Data sciences-Fall 2026' }, 'Linear Algebra'],\n"
                "  [{ id: '3', code: 'CRS103', name: 'Intro to Data Science Fall 26' }, 'Intro to Data Science'],\n"
                "  [{ id: '4', code: 'CS201', name: 'Algorithms' }, 'Algorithms'],\n"
                "];\n"
                "for (const [obj, exp] of cases) {\n"
                "  const res = getCourseIdentity(obj);\n"
                "  if (res.alias !== exp || res.shortName !== exp) {\n"
                "    throw new Error(obj.code + ': expected ' + exp + ', got alias=' + res.alias + ', shortName=' + res.shortName);\n"
                "  }\n"
                "}\n"
                "console.log('ALIAS_OK');\n"
            )
            proc = subprocess.run(["node", "-e", node_code], capture_output=True, text=True, check=False)
            self.assertEqual(proc.returncode, 0, f"{rel}: {proc.stderr or proc.stdout}")
            self.assertIn("ALIAS_OK", proc.stdout)


class TestAdminStudioUsersEndpoint(_IsolatedServerMixin, unittest.TestCase):
    def setUp(self):
        self.start_isolated_server()
        self.addCleanup(self.stop_isolated_server)

    def _req(self, method, path, body=None, extra_headers=None):
        import urllib.request

        url = f"http://127.0.0.1:{self._port}{path}"
        hdrs = {"Origin": f"http://127.0.0.1:{self._port}", "X-Masar-Session": srv.SESSION_TOKEN, "Content-Type": "application/json"}
        if extra_headers:
            hdrs.update(extra_headers)
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8") or "{}")

    def test_users_endpoint_requires_admin_auth_and_returns_payload(self):
        st_unauth, _ = self._req("GET", "/api/admin/studio/users")
        self.assertIn(st_unauth, (401, 403))

        st_set, setup_res = self._req("POST", "/api/catalog/admin/setup", {"passcode": "TestPass123!"})
        self.assertEqual(st_set, 200, setup_res)
        adm = {"X-Masar-Admin-Token": setup_res["token"]}

        fake_res = {
            "ok": True,
            "users": [{"uid": "u1", "displayName": "Ali", "enrolledCount": 6}],
            "summary": {"totalUsers": 1, "activeToday": 1, "active7Days": 1, "errorUsers": 0, "zeroCourseUsers": 0, "outdatedUsers": 0, "courseCounts": []},
            "fetchedAt": "2026-12-25T20:00:00Z",
        }
        with mock.patch.object(srv.firebase_sync, "fetch_user_presence_list", return_value=fake_res):
            st_ok, data = self._req("GET", "/api/admin/studio/users", extra_headers=adm)
        self.assertEqual(st_ok, 200, data)
        self.assertTrue(data["ok"])
        self.assertEqual(data["summary"]["totalUsers"], 1)


if __name__ == "__main__":
    unittest.main()
