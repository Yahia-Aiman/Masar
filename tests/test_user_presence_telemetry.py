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
        rules_txt = (ROOT / "mobile" / "firestore.rules").read_text(encoding="utf-8")
        self.assertIn("/api/cloud/firestore-rules", app_js)
        self.assertIn("window.addEventListener('masar:copy-firestore-rules'", app_js)
        self.assertIn("match /user_presence/{userId}", rules_txt)
        self.assertIn("allow list: if isAdmin();", rules_txt)
        self.assertIn("adminConfig().ownerUid == request.auth.uid", rules_txt)
        self.assertIn("request.resource.data.uid == request.auth.uid", rules_txt)
        self.assertIn("'diagNote'", rules_txt)

        studio_js = (ROOT / "app" / "ui" / "masar-admin-studio.js").read_text(encoding="utf-8")
        self.assertIn("users: { page: 'grades', subTab: 'users' }", studio_js)
        self.assertIn("['users', 'المستخدمون والتشخيص',", studio_js)
        self.assertIn("/api/admin/studio/users", studio_js)
        self.assertIn("copyRulesFromStudio", studio_js)
        self.assertIn("masar:copy-firestore-rules", studio_js)

        mob_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn("async function reportUserPresence(", mob_js)
        self.assertIn("fbModules.doc(fbDb, 'user_presence', currentUser.uid)", mob_js)
        self.assertIn("case 'sendAdminDiag':", mob_js)
        self.assertIn("btn('sendAdminDiag',", mob_js)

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

    def test_cleanup_duplicate_teams_links_preserves_non_drive_files(self):
        import catalog_engine

        raw_cat = {
            "version": 9,
            "courses": [
                {
                    "id": "cat_ds",
                    "name": "Intro to Data Science",
                    "lectures": [
                        {
                            "id": "l_noise",
                            "title": "The message has an attachment. DS-1.pdf",
                            "files": [
                                {"id": "f1", "name": "The message has an attachment. DS-1.pdf", "url": "https://teams.cloud.microsoft/l/message/abc"}
                            ],
                        },
                        {
                            "id": "l_noise2",
                            "title": "The message has 2 attachments. Technical writing Lec 11.pdfTechnical writing Lec 12.pdf",
                            "files": [
                                {"id": "f2", "name": "The message has 2 attachments. Technical writing Lec 11.pdfTechnical writing Lec 12.pdf", "url": "https://teams.cloud.microsoft/l/message/def"}
                            ],
                        },
                        {
                            "id": "l_dup",
                            "title": "DS-1.pdf",
                            "files": [
                                {"id": "f3", "name": "DS-1.pdf", "url": "https://teams.cloud.microsoft/l/message/dup"}
                            ],
                        },
                        {
                            "id": "l_drv",
                            "title": "DS-1.pdf",
                            "folder": "General / Class Materials",
                            "files": [
                                {"id": "f4", "name": "DS-1.pdf", "url": "https://drive.google.com/file/d/DrvId123456789/view", "driveFileId": "DrvId123456789"}
                            ],
                        },
                    ],
                },
                {
                    "id": "cat_prog",
                    "name": "Programming I fall 2026",
                    "lectures": [
                        {
                            "id": "l_sp",
                            "title": "Lecture_1.pdf",
                            "files": [
                                {"id": "f5", "name": "Lecture_1.pdf", "url": "https://alexnationaluniv.sharepoint.com/sites/prog/Lecture_1.pdf"}
                            ],
                        }
                    ],
                },
            ],
        }
        cleaned = catalog_engine.normalize_catalog(raw_cat)
        ds_files = [f for lec in cleaned["courses"][0]["lectures"] for f in lec["files"]]
        self.assertEqual(len(ds_files), 1)
        self.assertEqual(ds_files[0]["driveFileId"], "DrvId123456789")
        prog_files = [f for lec in cleaned["courses"][1]["lectures"] for f in lec["files"]]
        self.assertEqual(len(prog_files), 1)
        self.assertIn("sharepoint.com", prog_files[0]["url"])

    def test_teams_explorer_prefers_drive_and_honest_external_buttons(self):
        import subprocess

        exp_txt = (ROOT / "mobile" / "masar-teams-explorer.js").read_text(encoding="utf-8")
        self.assertEqual(
            (ROOT / "app" / "ui" / "masar-teams-explorer.js").read_bytes(),
            (ROOT / "mobile" / "masar-teams-explorer.js").read_bytes(),
        )
        self.assertIn("فتح في Teams", exp_txt)
        self.assertIn("isInAppPreview", exp_txt)
        self.assertIn("courseDriveKeys", exp_txt)

        # Verify Google Drive copy wins over SharePoint/Teams copy AND ghost root link is hidden
        node_code = (
            "const fs = require('fs');\n"
            "const vm = require('vm');\n"
            "const src = fs.readFileSync('D:/gemini/Masar/mobile/masar-teams-explorer.js', 'utf8');\n"
            "const sandbox = { window: {}, URL, console, Set, Map, Array, Object, String, Number, Boolean, RegExp, Math, JSON, decodeURIComponent, encodeURIComponent };\n"
            "vm.runInNewContext(src, sandbox);\n"
            "const E = sandbox.window.MasarTeamsExplorer;\n"
            "const items = [\n"
            "  { id: 't1', title: 'DS-1.pdf', source: 'teams', folderPath: ['General'], attachments: [{ id: 'a1', name: 'DS-1.pdf', originalUrl: 'https://teams.cloud.microsoft/l/msg/1' }] },\n"
            "  { id: 't2', title: 'DS-1.pdf', source: 'teams', folderPath: ['General', 'Class Materials'], attachments: [{ id: 'a2', name: 'DS-1.pdf', originalUrl: 'https://drive.google.com/file/d/DrvDS11234567/view', driveFileId: 'DrvDS11234567' }] },\n"
            "  { id: 't3', title: 'Lecture_1.pdf', source: 'teams', folderPath: ['General'], attachments: [{ id: 'a3', name: 'Lecture_1.pdf', originalUrl: 'https://alexnationaluniv.sharepoint.com/Lecture_1.pdf' }] },\n"
            "];\n"
            "const html = E.renderTeamsExplorer({\n"
            "  courses: [{ id: 'c1', name: 'Test Course', color: '#7751ce' }],\n"
            "  items,\n"
            "  activeCourseId: 'c1',\n"
            "  currentPath: ['General'],\n"
            "  fileTypeFilter: 'all',\n"
            "  searchQuery: '',\n"
            "  isMobile: true,\n"
            "  buildPreview: (a) => a.driveFileId ? { mode: 'drive', url: 'x' } : { mode: 'external', url: a.originalUrl },\n"
            "});\n"
            "if (html.includes('teams.cloud.microsoft')) throw new Error('Ghost Teams link should be hidden');\n"
            "if (!html.includes('فتح في Teams')) throw new Error('Expected فتح في Teams for SharePoint-only file');\n"
            "if (html.includes('title=\"معاينة PDF\"')) throw new Error('Root should not show in-app preview for SharePoint-only file');\n"
            "const htmlSub = E.renderTeamsExplorer({\n"
            "  courses: [{ id: 'c1', name: 'Test Course', color: '#7751ce' }],\n"
            "  items,\n"
            "  activeCourseId: 'c1',\n"
            "  currentPath: ['General', 'Class Materials'],\n"
            "  fileTypeFilter: 'all',\n"
            "  searchQuery: '',\n"
            "  isMobile: true,\n"
            "  buildPreview: (a) => a.driveFileId ? { mode: 'drive', url: 'x' } : { mode: 'external', url: a.originalUrl },\n"
            "});\n"
            "if (!htmlSub.includes('uc?export=download&amp;id=DrvDS11234567') && !htmlSub.includes('uc?export=download&id=DrvDS11234567')) throw new Error('Expected Drive direct download link');\n"
            "if (!htmlSub.includes('معاينة')) throw new Error('Expected preview button for Drive file');\n"
            "console.log('EXPLORER_OK');\n"
        )
        proc = subprocess.run(["node", "-e", node_code], capture_output=True, text=True, check=False)
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
        self.assertIn("EXPLORER_OK", proc.stdout)

    def test_mobile_catalog_auto_heals_moved_and_reclassified_schedule_items(self):
        import subprocess

        cat_txt = (ROOT / "mobile" / "masar-catalog.js").read_text(encoding="utf-8")
        fn_start = cat_txt.index("function mergeCatalogIntoMobileLocalStorage(")
        fn_end = cat_txt.index("async function refreshOfflineFiles()", fn_start)
        fn_code = cat_txt[fn_start:fn_end]
        node_script = (
            "const initial = {\n"
            "  settings: { activeSemesterId: 'sem_current' },\n"
            "  semesters: [{ id: 'sem_current', name: 'Fall' }],\n"
            "  courses: [\n"
            "    { id: 'c_prog', catalogCourseId: 'cat_prog', name: 'Programming I' },\n"
            "    { id: 'c_tw', catalogCourseId: 'cat_tw', name: 'Technical Writing' },\n"
            "  ],\n"
            "  tasks: [\n"
            "    { id: 't_tw_final', courseId: 'c_prog', catalogCourseId: 'cat_prog', catalogItemId: 'sch_tw', type: 'exam', title: 'امتحان الفاينال — Technical Writing', dueAt: '2026-12-29T09:30:00Z' },\n"
            "    { id: 't_noise', courseId: 'c_prog', catalogCourseId: 'cat_prog', catalogItemId: 'sch_noise', type: 'exam', title: 'امتحان الاسبوع القادم ان شاء الله', dueAt: '2026-12-31T07:00:00Z' },\n"
            "    { id: 'tsk_cat_sch_tw', courseId: 'c_tw', catalogCourseId: 'cat_tw', catalogItemId: 'sch_tw', type: 'exam', title: 'Dup', dueAt: '2026-12-29T09:30:00Z' },\n"
            "  ],\n"
            "  deletedIds: {},\n"
            "  enrolledCourseIds: ['cat_prog', 'cat_tw'],\n"
            "};\n"
            "const store = new Map([['masar.pwa.state.v3', JSON.stringify(initial)]]);\n"
            "const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };\n"
            "const LS_MOBILE_STATE = 'masar.pwa.state.v3';\n"
            "const isMobileApp = () => true;\n"
            "const state = { catalog: { version: 10, courses: [] } };\n"
            + fn_code +
            "\nconst catalogCourses = [\n"
            "  { id: 'cat_prog', name: 'Programming I', version: 2, lectures: [], schedule: [{ id: 'sch_noise', title: 'امتحان الاسبوع القادم ان شاء الله', type: 'announcement', dueAt: '2026-12-31T07:00:00Z' }] },\n"
            "  { id: 'cat_tw', name: 'Technical Writing', version: 2, lectures: [], schedule: [{ id: 'sch_tw', title: 'امتحان الفاينال — Technical Writing', type: 'exam', dueAt: '2026-12-29T09:30:00Z' }] },\n"
            "];\n"
            "mergeCatalogIntoMobileLocalStorage(catalogCourses, ['cat_prog', 'cat_tw'], { explicitEdit: false });\n"
            "const out = JSON.parse(store.get(LS_MOBILE_STATE));\n"
            "const twTasks = out.tasks.filter((t) => t.catalogItemId === 'sch_tw');\n"
            "if (twTasks.length !== 1) throw new Error('Expected 1 deduplicated tw task, got ' + twTasks.length);\n"
            "if (twTasks[0].id !== 't_tw_final') throw new Error('Expected canonical task ID kept');\n"
            "if (twTasks[0].courseId !== 'c_tw' || twTasks[0].catalogCourseId !== 'cat_tw') throw new Error('Expected course moved to c_tw');\n"
            "const noise = out.tasks.find((t) => t.catalogItemId === 'sch_noise');\n"
            "if (!noise || noise.type !== 'announcement') throw new Error('Expected noise reclassified to announcement');\n"
            "console.log('AUTO_HEAL_OK');\n"
        )
        proc = subprocess.run(["node", "-e", node_script], capture_output=True, text=True, check=False)
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
        self.assertIn("AUTO_HEAL_OK", proc.stdout)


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

    def test_grade_claim_endpoints_auth_friend_guard_and_flow(self):
        st_unauth_get, _ = self._req("GET", "/api/admin/studio/grade-claim?studentId=2605560")
        self.assertIn(st_unauth_get, (401, 403))
        st_unauth_post, _ = self._req("POST", "/api/admin/studio/grade-claim/reset", {"studentId": "2605560"})
        self.assertIn(st_unauth_post, (401, 403))

        st_set, setup_res = self._req("POST", "/api/catalog/admin/setup", {"passcode": "TestPass123!"})
        self.assertEqual(st_set, 200, setup_res)
        adm = {"X-Masar-Admin-Token": setup_res["token"]}

        with mock.patch.object(srv, "is_friend_distribution", return_value=True):
            st_fg, _ = self._req("GET", "/api/admin/studio/grade-claim?studentId=2605560", extra_headers=adm)
            self.assertEqual(st_fg, 403)
            st_fp, _ = self._req("POST", "/api/admin/studio/grade-claim/reset", {"studentId": "2605560"}, extra_headers=adm)
            self.assertEqual(st_fp, 403)

        inspect_fake = {
            "ok": True, "exists": True, "studentId": "2605560",
            "claimed": True, "claimedUid": "u_test", "claimedEmail": "test@example.com",
            "claimedName": "Test User", "syncedAt": "2026-12-25T20:00:00Z",
        }
        with mock.patch.object(srv.firebase_sync, "inspect_student_grade_claim", return_value=inspect_fake):
            st_i, res_i = self._req("GET", "/api/admin/studio/grade-claim?studentId=2605560", extra_headers=adm)
        self.assertEqual(st_i, 200, res_i)
        self.assertTrue(res_i["claimed"])
        self.assertNotIn("payloadJson", res_i)

        reset_fake = {
            "ok": True, "studentId": "2605560",
            "previousClaimedUid": "u_test", "claimed": False, "claimedUid": "", "wasClaimed": True,
        }
        with mock.patch.object(srv.firebase_sync, "reset_student_grade_claim", return_value=reset_fake):
            st_r, res_r = self._req("POST", "/api/admin/studio/grade-claim/reset", {"studentId": "2605560"}, extra_headers=adm)
        self.assertEqual(st_r, 200, res_r)
        self.assertFalse(res_r["claimed"])
        self.assertEqual(res_r["claimedUid"], "")

    def test_firebase_grade_claim_helpers_and_admin_studio_ui(self):
        fake_db = {
            "settings": {
                "firebaseConfig": {"apiKey": "key", "projectId": "proj"},
                "firebaseUid": "owner_1",
                "firebaseRefreshToken": "rtok",
            }
        }
        # Invalid ID rejected
        self.assertFalse(firebase_sync.inspect_student_grade_claim(fake_db, "12")["ok"])
        self.assertFalse(firebase_sync.reset_student_grade_claim(fake_db, "12")["ok"])

        # Missing doc
        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok"), \
             mock.patch.object(firebase_sync, "firestore_get_doc", return_value=None):
            r_miss = firebase_sync.inspect_student_grade_claim(fake_db, "2605560")
            self.assertTrue(r_miss["ok"])
            self.assertFalse(r_miss["exists"])
            r_rmiss = firebase_sync.reset_student_grade_claim(fake_db, "2605560")
            self.assertFalse(r_rmiss["ok"])
            self.assertTrue(r_rmiss["notFound"])

        # Claimed doc lookup resolves user_presence email/name & NEVER leaks payloadJson
        def _fake_get(proj, path, tok):
            if path == "student_grades/2605560":
                return {
                    "fields": {
                        "universityId": {"stringValue": "2605560"},
                        "ownerUid": {"stringValue": "owner_1"},
                        "claimedUid": {"stringValue": "friend_test_uid"},
                        "syncedAt": {"stringValue": "2026-12-25T20:00:00Z"},
                        "payloadJson": {"stringValue": '{"secret":"100"}'},
                    }
                }
            if path == "user_presence/friend_test_uid":
                return {
                    "fields": {
                        "email": {"stringValue": "tester@example.com"},
                        "displayName": {"stringValue": "Tester"},
                    }
                }
            return None

        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok"), \
             mock.patch.object(firebase_sync, "firestore_get_doc", side_effect=_fake_get), \
             mock.patch.object(firebase_sync, "firestore_run_query", return_value=[{"name": "projects/p_test/databases/(default)/documents/student_grade_links/orphan_uid"}]), \
             mock.patch.object(firebase_sync, "firestore_commit_writes", return_value={}) as m_commit:
            info = firebase_sync.inspect_student_grade_claim(fake_db, "٢٦٠٥٥٦٠")
            self.assertTrue(info["ok"])
            self.assertTrue(info["claimed"])
            self.assertEqual(info["claimedEmail"], "tester@example.com")
            self.assertEqual(info["claimedName"], "Tester")
            self.assertNotIn("secret", json.dumps(info))
            self.assertNotIn("payloadJson", info)

            rst = firebase_sync.reset_student_grade_claim(fake_db, "2605560")
            self.assertTrue(rst["ok"])
            self.assertTrue(rst["wasClaimed"])
            self.assertEqual(rst["previousClaimedUid"], "friend_test_uid")
            self.assertFalse(rst["claimed"])
            self.assertTrue(rst["linkDeleted"])
            self.assertEqual(set(rst["deletedLinkUids"]), {"friend_test_uid", "orphan_uid"})
            m_commit.assert_called_once()
            writes = m_commit.call_args.args[2]
            self.assertEqual(writes[0]["updateMask"]["fieldPaths"], ["claimedUid", "claimedAt"])
            del_paths = {w["delete"] for w in writes if "delete" in w}
            self.assertTrue(any(p.endswith("student_grade_links/friend_test_uid") for p in del_paths))
            self.assertTrue(any(p.endswith("student_grade_links/orphan_uid") for p in del_paths))

        # Non-owner doc rejected
        other_doc = {"fields": {"ownerUid": {"stringValue": "other_owner"}, "claimedUid": {"stringValue": "u2"}}}
        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok"), \
             mock.patch.object(firebase_sync, "firestore_get_doc", return_value=other_doc):
            r_other = firebase_sync.reset_student_grade_claim(fake_db, "2605560")
            self.assertFalse(r_other["ok"])

        # Admin Studio UI contains claim unbind controls with zero inline handlers
        studio_js = (ROOT / "app" / "ui" / "masar-admin-studio.js").read_text(encoding="utf-8")
        for token in ('data-mas-claim-id="1"', 'data-mas="checkGradeClaim"', 'data-mas="resetGradeClaim"'):
            self.assertIn(token, studio_js)

    def test_firestore_rules_enforce_permanent_1to1_grade_binding(self):
        rules_txt = (ROOT / "mobile" / "firestore.rules").read_text(encoding="utf-8")
        app_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        self.assertIn("/api/cloud/firestore-rules", app_js)
        self.assertIn("function isAdmin()", rules_txt)
        self.assertIn("function isStudentAuth()", rules_txt)
        self.assertIn("match /config/admins", rules_txt)
        self.assertIn("adminUids", rules_txt)
        self.assertIn("match /student_grade_links/{userId}", rules_txt)
        self.assertIn("allow update: if false;", rules_txt)
        self.assertIn("existsAfter(/databases/$(database)/documents/student_grade_links/$(request.auth.uid))", rules_txt)
        self.assertIn("get(/databases/$(database)/documents/student_grade_links/$(request.auth.uid)).data.universityId == studentId", rules_txt)
        sg_start = rules_txt.index("match /student_grades/{studentId}")
        sg_get_end = rules_txt.index("allow create:", sg_start)
        sg_get_block = rules_txt[sg_start:sg_get_end]
        self.assertNotIn("!('claimedUid' in resource.data)", sg_get_block)

    def test_cloud_admin_uids_push_and_identity_toolkit_sync(self):
        # 1. push_public_catalog writes ONLY public fields to public/catalog & syncs config/admins separately
        fake_db = {
            "settings": {
                "firebaseConfig": {"apiKey": "TEST_KEY", "projectId": "masar-test", "authDomain": "masar-test.firebaseapp.com"},
                "firebaseUid": "owner_1",
                "firebaseRefreshToken": "rt_1",
                "adminUids": ["cloud_admin_uid_1", "owner_1", "bad uid!"],
            },
            "catalog": {"version": 2, "courses": []},
        }
        with mock.patch.object(firebase_sync, "exchange_refresh_token", return_value="tok"), \
             mock.patch.object(firebase_sync, "firestore_patch_doc", return_value={}) as m_patch:
            res = firebase_sync.push_public_catalog(fake_db)
        self.assertTrue(res["ok"])
        self.assertEqual(res["adminUids"], ["cloud_admin_uid_1"])
        # public/catalog must NOT contain ownerUid or adminUids
        pub_fields = m_patch.call_args_list[0].args[3]
        self.assertNotIn("ownerUid", pub_fields)
        self.assertNotIn("adminUids", pub_fields)
        # config/admins gets ownerUid & adminUids
        cfg_path = m_patch.call_args_list[1].args[1]
        cfg_fields = m_patch.call_args_list[1].args[3]
        self.assertEqual(cfg_path, "config/admins")
        self.assertEqual(cfg_fields["adminUids"]["arrayValue"]["values"], [{"stringValue": "cloud_admin_uid_1"}])

        # 2. format_admin_cloud_email uses authDomain instead of hardcoded @masar.admin
        self.assertEqual(
            firebase_sync.format_admin_cloud_email("Admin_User", "masar-test.firebaseapp.com"),
            "admin_user@masar-test.firebaseapp.com",
        )
        self.assertEqual(firebase_sync.format_admin_cloud_email("boss@example.com"), "boss@example.com")
        self.assertEqual(firebase_sync.format_admin_cloud_email("x"), "")

        # 3. sync_cloud_admin_account creates/updates via mocked Identity Toolkit REST API (12+ char password)
        with mock.patch.object(
            firebase_sync,
            "_identity_toolkit_post",
            side_effect=[
                {"localId": "cloud_admin_1", "idToken": "idt_1"},
                {"localId": "cloud_admin_1"},
            ],
        ) as m_id:
            s_res = firebase_sync.sync_cloud_admin_account(fake_db, "admin_user", "StrongPass#9876", current_password="OldStrongPass#1")
        self.assertTrue(s_res["ok"])
        self.assertEqual(s_res["cloudAdminUid"], "cloud_admin_1")
        self.assertEqual(s_res["cloudAdminEmail"], "admin_user@masar-test.firebaseapp.com")
        self.assertEqual(m_id.call_count, 2)

        # 4. OPERATION_NOT_ALLOWED returns actionable Arabic message
        import io as _io
        import urllib.error as _ue
        http_err = _ue.HTTPError("https://example.com", 400, "Bad Request", {}, _io.BytesIO(b'{"error":{"message":"OPERATION_NOT_ALLOWED"}}'))
        with mock.patch.object(firebase_sync, "_identity_toolkit_post", side_effect=http_err):
            s_dis = firebase_sync.sync_cloud_admin_account(fake_db, "admin_user", "StrongPass#9876")
        self.assertFalse(s_dis["ok"])
        self.assertTrue(s_dis.get("needsEnableEmailAuth"))

        # 5. Mobile Admin unlocks University ID editing in shared masar-personal-grades.js
        pg_js = (ROOT / "mobile" / "masar-personal-grades.js").read_text(encoding="utf-8")
        self.assertIn("if (global.MASAR_IS_MOBILE_ADMIN) return false;", pg_js)


if __name__ == "__main__":
    unittest.main()
