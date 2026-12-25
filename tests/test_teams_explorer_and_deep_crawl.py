#!/usr/bin/env python3
"""Tests for:
1. Human-paced recursive deep Teams folder crawler & 401/429 circuit breaker (extension_builder.py)
2. Backend nested folderPath / modifiedAt / modifiedBy / fileType / extensible source schema & Firebase round-trip
3. Shared MasarTeamsExplorer JS module (folder tree, breadcrumbs, filtering, source separation, XSS safety) in Node VM
"""

import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import extension_builder as eb
import firebase_sync as fsync
import masar_server as srv
import sync_engine
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class TestExtensionDeepCrawlAndSafety(unittest.TestCase):
    def test_human_paced_concurrency_delays_recursive_dfs_and_breaker(self):
        files = eb.build_extension_files("http://127.0.0.1:47821", "msr_test", [])
        bg = files["background.js"]
        scanners = files["teams-scanners.js"]
        content = files["teams-content.js"]

        # Human-paced stealth constants
        self.assertIn("const PDF_CONCURRENCY = 1;", bg)
        self.assertIn("const FOLDER_MIN_DELAY_MS = 3000;", bg)
        self.assertIn("const FOLDER_MAX_DELAY_MS = 5000;", bg)
        self.assertIn("const humanDelay =", bg)
        self.assertIn("const MAX_CRAWL_DEPTH = 8;", bg)
        self.assertIn("const MAX_FOLDERS_PER_COURSE = 120;", bg)

        # Shared circuit breaker on 401/429 & auth redirect
        self.assertIn("const TeamsSafetyBreaker =", bg)
        self.assertIn("resp.status === 401 || resp.status === 429", bg)
        self.assertIn("resp.status === 401 || resp.status === 429", scanners)
        self.assertIn("resp.status === 401 || resp.status === 429", content)
        self.assertIn("circuitBroken: true", content)
        self.assertIn("TeamsSafetyBreaker.trip", bg)
        self.assertIn("TeamsSafetyBreaker.isTripped()", bg)

        # Recursive DFS traversal & Teams Education 'Class Materials' separate library discovery
        self.assertIn("async crawlSharedFolderTree(", bg)
        self.assertIn("await this.crawlSharedFolderTree(", bg)
        self.assertIn("function navigateBackFromSharedFolder(", scanners)
        self.assertIn("navigateBackFromSharedFolder", bg)
        self.assertIn("REST_MAX_DEPTH = 8;", scanners)
        self.assertIn("REST_MAX_FOLDERS = 120;", scanners)
        self.assertIn("BaseTemplate eq 101", scanners)
        self.assertIn("hasClassMaterialsRest", scanners)
        self.assertIn("hasClassMaterialsRest", bg)
        self.assertIn("isAtLibraryRoot", bg)
        self.assertIn("sharedFolders:", bg)
        self.assertIn("scrollHost", scanners)
        self.assertIn("const rows = document.querySelectorAll('[role=\"row\"]", scanners)
        # v4.5 multi-course sweep hardening
        self.assertIn("switchedToGeneral", scanners)
        self.assertIn("switchedToGeneral", bg)
        self.assertIn("allowUnseenFallback", scanners)
        self.assertIn("allowUnseenFallback", bg)
        self.assertIn("skipReason", bg)
        self.assertIn("stripEllipsis", scanners)
        self.assertIn("isSystemLib", scanners)
        self.assertNotIn("anyFileExtRe", scanners)
        self.assertIn("isSafeSpRelPath", scanners)
        # v4.5.1 stale cross-course Teams iframe guard
        self.assertIn("staleOtherCourse", scanners)
        self.assertIn("skippedHidden", scanners)
        self.assertIn("bounceTeamsSharedTab", scanners)
        self.assertIn("bounceTeamsSharedTab", bg)
        self.assertIn("getKnownCourseNames", bg)
        self.assertIn("otherCourseNames", bg)
        if shutil.which("node"):
            vm_script = r"""
const fs = require('fs');
const assert = require('assert');
const src = fs.readFileSync(process.argv[1], 'utf8');
const start = src.indexOf('const stopWords = new Set(');
const end = src.indexOf('const results = {', start);
const snippet = src.slice(start, end) + '\nmodule.exports = { courseMatchesStrict, courseMatchesSp };';
const m = { exports: {} };
new Function('module', snippet)(m);
const { courseMatchesStrict, courseMatchesSp } = m.exports;
const target = 'Discrete fall 2026';
const others = ['ANU-Linear Algebra-Computer and Data sciences-Fall 2026', 'Intro to Data Science Fall 26'];
// Reproduce exact Image-2 bug: Linear Algebra SharePoint iframe stuck inside Discrete
const spTitle = 'ANU-Linear Algebra-Computer and Data sciences';
const spPath = '/sites/ANU-LinearAlgebra-ComputerandDatasciences';
assert.strictEqual(courseMatchesStrict(target, spTitle, spPath, true), false);
const hitOther = others.find((oc) => courseMatchesStrict(oc, spTitle, spPath, true));
assert.strictEqual(hitOther, 'ANU-Linear Algebra-Computer and Data sciences-Fall 2026');
// Unrelated site code NOT matching any other course still allowed after settle
assert.strictEqual(courseMatchesStrict(target, 'MATH101', '/sites/MATH101', true), false);
assert.strictEqual(others.find((oc) => courseMatchesStrict(oc, 'MATH101', '/sites/MATH101', true)), undefined);
assert.strictEqual(courseMatchesSp(target, 'MATH101', '/sites/MATH101', true, true), true);
console.log('STALE_GUARD_OK');
"""
            res = subprocess.run(["node", "-e", vm_script, str(ROOT / "extension" / "teams-scanners.js")], capture_output=True, text=True, check=False)
            self.assertEqual(res.returncode, 0, f"{res.stderr}\n{res.stdout}")
            self.assertIn("STALE_GUARD_OK", res.stdout)
        # ignoreRowRe must NOT skip the 'General' folder row inside Documents
        import re as _re
        m_ign = _re.search(r"const ignoreRowRe = /(.+)/i;", scanners)
        self.assertIsNotNone(m_ign)
        self.assertNotIn("|general|", m_ign.group(1).lower())
        self.assertIn("folderPath:", scanners)
        self.assertIn("fileType:", scanners)
        self.assertIn("rowSignature", scanners)
        self.assertIn("state.lastSignature = prevSig;", bg)
        self.assertIn("if (!didNavBack)", bg)
        self.assertIn("const BREAKER_COOLDOWN_429_MS =", bg)
        self.assertIn("isSpUrl(dlUrl)", scanners)
        self.assertIn("confinePrefix", scanners)
        self.assertIn("isSpAuthRedirect", scanners)


class TestBackendNestedFolderAndSourceSchema(unittest.TestCase):
    def test_normalize_helpers(self):
        self.assertEqual(sync_engine.normalize_source_id("teams"), "teams")
        self.assertEqual(sync_engine.normalize_source_id("whatsapp"), "whatsapp")
        self.assertEqual(sync_engine.normalize_source_id("outlook"), "outlook")
        self.assertEqual(sync_engine.normalize_source_id("manual"), "manual")
        self.assertEqual(sync_engine.normalize_source_id("teams", "outlook"), "outlook")
        self.assertEqual(sync_engine.normalize_source_id("manual", "canvas"), "canvas")
        self.assertEqual(sync_engine.normalize_source_id("manual", "../bad"), "manual")

        joined, segs = sync_engine.normalize_folder_path(
            "Shared Documents / General / Class Materials / Lectures _ Dr Ahmed Tayel"
        )
        self.assertEqual(joined, "General / Class Materials / Lectures _ Dr Ahmed Tayel")
        self.assertEqual(segs, ["General", "Class Materials", "Lectures _ Dr Ahmed Tayel"])

        joined2, segs2 = sync_engine.normalize_folder_path(
            "",
            ["Documents", "Class Materials", "..", "Sheets", "Week 1"],
        )
        self.assertEqual(joined2, "Class Materials / Sheets / Week 1")
        self.assertEqual(segs2, ["Class Materials", "Sheets", "Week 1"])

        self.assertEqual(sync_engine.detect_file_type("Lec01.PDF"), "pdf")
        self.assertEqual(sync_engine.detect_file_type("Slides.pptx"), "ppt")
        self.assertEqual(sync_engine.detect_file_type("Report.docx"), "word")
        self.assertEqual(sync_engine.detect_file_type("Grades.xlsx"), "excel")
        self.assertEqual(sync_engine.detect_file_type("Recording.mp4"), "video")
        self.assertEqual(sync_engine.detect_file_type("notes.txt"), "other")

    def test_firebase_sync_preserves_nested_fields(self):
        local_db = srv.default_db()
        local_db["tasks"].append({
            "id": "tsk_deep_1",
            "semesterId": "sem_current",
            "courseId": "crs_la",
            "title": "LinearAlgebra Lec01 Matrices",
            "type": "material",
            "source": "teams",
            "sourceType": "teams",
            "folder": "General / Class Materials / Lectures _ Dr Ahmed Tayel",
            "folderPath": ["General", "Class Materials", "Lectures _ Dr Ahmed Tayel"],
            "modifiedAt": "September 20",
            "modifiedBy": "Ahmed Fathy Tayel",
            "fileType": "pdf",
            "attachments": [{"id": "a1", "name": "LinearAlgebra_Lec01_Matrices.pdf", "originalUrl": "https://example.sharepoint.com/lec01.pdf"}],
            "updatedAt": "2026-12-25T00:00:00Z",
            "createdAt": "2026-12-25T00:00:00Z",
        })
        snap = fsync.build_cloud_snapshot(local_db)
        task_out = snap["tasks"][0]
        self.assertEqual(task_out["source"], "teams")
        self.assertEqual(task_out["folderPath"], ["General", "Class Materials", "Lectures _ Dr Ahmed Tayel"])
        self.assertEqual(task_out["modifiedAt"], "September 20")
        self.assertEqual(task_out["modifiedBy"], "Ahmed Fathy Tayel")
        self.assertEqual(task_out["fileType"], "pdf")

        empty_local = srv.default_db()
        merged, pulled, _ = fsync.merge_cloud_into_local(empty_local, snap)
        self.assertEqual(pulled, 1)
        m_task = next(t for t in merged["tasks"] if t["id"] == "tsk_deep_1")
        self.assertEqual(m_task["folderPath"], ["General", "Class Materials", "Lectures _ Dr Ahmed Tayel"])
        self.assertEqual(m_task["source"], "teams")

    def test_firebase_sync_unions_teams_folders_even_if_cloud_newer(self):
        local_db = srv.default_db()
        local_db["courses"].append({
            "id": "crs_la_tf",
            "semesterId": "sem_current",
            "name": "ANU-Linear Algebra",
            "teamsFolders": [
                {"folder": "General / Recordings", "path": ["General", "Recordings"], "modifiedAt": "2026-12-06", "modifiedBy": "SharePoint App"},
            ],
            "updatedAt": "2026-12-25T00:00:00Z",
        })
        cloud_snap = {
            "settings": {"updatedAt": "2026-12-25T01:00:00Z"},
            "courses": [{
                "id": "crs_la_tf",
                "semesterId": "sem_current",
                "name": "ANU-Linear Algebra",
                "updatedAt": "2026-12-25T01:00:00Z",
            }],
            "tasks": [],
        }
        merged, _pulled, need_push = fsync.merge_cloud_into_local(local_db, cloud_snap)
        mc = next(c for c in merged["courses"] if c["id"] == "crs_la_tf")
        self.assertEqual(len(mc.get("teamsFolders") or []), 1)
        self.assertEqual(mc["teamsFolders"][0]["folder"], "General / Recordings")
        self.assertTrue(need_push)


class TestIngestDeepFolderAndUpgrade(_IsolatedServerMixin, unittest.TestCase):
    def setUp(self):
        self.start_isolated_server()

    def tearDown(self):
        self.stop_isolated_server()

    def _req(self, method: str, path: str, payload=None, headers=None):
        hdrs = {"X-Masar-Session": srv.SESSION_TOKEN} if headers is None else dict(headers)
        status, _resp_hdrs, raw = self.http_req(method, path, body=payload, headers=hdrs)
        return status, json.loads(raw.decode("utf-8"))

    def test_ingest_stores_and_upgrades_nested_folder_metadata(self):
        with srv.DB_LOCK:
            sync_tok = srv.DB["settings"]["syncToken"]
            srv.DB["courses"].append({
                "id": "crs_la",
                "semesterId": "sem_current",
                "name": "ANU-Linear Algebra",
                "code": "LA",
                "color": "#6874ee",
            })

        # First flat ingest (simulating old extension scan)
        st, r1 = self._req(
            "POST",
            "/api/sync/ingest",
            {
                "sourceType": "teams",
                "activeCourse": "ANU-Linear Algebra",
                "confirmedCoursesOnly": True,
                "courses": ["ANU-Linear Algebra"],
                "sharedFiles": [{
                    "name": "LinearAlgebra_Lec01_Matrices.pdf",
                    "folder": "General",
                    "courseGuess": "ANU-Linear Algebra",
                    "downloadUrl": "https://example.sharepoint.com/sites/la/lec01.pdf",
                }],
            },
            headers={"Authorization": f"Bearer {sync_tok}"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(r1["addedCount"], 1)

        # Second deep recursive ingest should UPGRADE the existing task without duplicating
        st, r2 = self._req(
            "POST",
            "/api/sync/ingest",
            {
                "sourceType": "teams",
                "activeCourse": "ANU-Linear Algebra",
                "confirmedCoursesOnly": True,
                "courses": ["ANU-Linear Algebra"],
                "sharedFiles": [{
                    "name": "LinearAlgebra_Lec01_Matrices.pdf",
                    "folder": "General / Class Materials / Lectures _ Dr Ahmed Tayel",
                    "folderPath": ["General", "Class Materials", "Lectures _ Dr Ahmed Tayel"],
                    "fileType": "pdf",
                    "modifiedAt": "September 20",
                    "modifiedBy": "Ahmed Fathy Tayel",
                    "courseGuess": "ANU-Linear Algebra",
                    "downloadUrl": "https://example.sharepoint.com/sites/la/_layouts/15/download.aspx?SourceUrl=lec01.pdf",
                }],
            },
            headers={"Authorization": f"Bearer {sync_tok}"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(r2["addedCount"], 0)
        self.assertEqual(r2["updatedCount"], 1)

        matching = [t for t in srv.DB["tasks"] if "Lec01" in t.get("title", "")]
        self.assertEqual(len(matching), 1)
        t = matching[0]
        self.assertEqual(t["source"], "teams")
        self.assertEqual(t["folder"], "General / Class Materials / Lectures _ Dr Ahmed Tayel")
        self.assertEqual(t["folderPath"], ["General", "Class Materials", "Lectures _ Dr Ahmed Tayel"])
        self.assertEqual(t["modifiedAt"], "September 20")
        self.assertEqual(t["modifiedBy"], "Ahmed Fathy Tayel")
        self.assertEqual(t["fileType"], "pdf")

    def test_ingest_persists_empty_teams_folders_and_cleans_duplicate_attachments(self):
        with srv.DB_LOCK:
            sync_tok = srv.DB["settings"]["syncToken"]
            srv.DB["courses"].append({
                "id": "crs_la2",
                "semesterId": "sem_current",
                "name": "ANU-Linear Algebra Test",
                "code": "LA",
                "color": "#6874ee",
            })
            # Existing assignment task from Posts with garbage duplicate attachments (localFileId on the 2nd one)
            srv.DB["tasks"].append({
                "id": "tsk_assign_la2",
                "semesterId": "sem_current",
                "courseId": "crs_la2",
                "title": "Assignment(10 marks)",
                "type": "assignment",
                "source": "teams",
                "sourceType": "teams",
                "folder": "General",
                "folderPath": ["General"],
                "attachments": [
                    {"id": "a_bad", "name": "The message has an attachment. Linear_Algebra_Assignment_ANU.pdf", "originalUrl": "https://teams.cloud.microsoft/x"},
                    {"id": "a_good", "name": "\u202aLinear_Algebra_Assignment_ANU.pdf", "originalUrl": "https://example.sharepoint.com/assign.pdf", "localFileId": "fil_keep_1"},
                ],
                "requirements": [],
                "studyBlocks": [],
                "deadlineHistory": [],
                "sentReminderKeys": [],
                "sources": [],
                "createdAt": "2026-12-20T00:00:00Z",
                "updatedAt": "2026-12-20T00:00:00Z",
            })

        st, resp = self._req(
            "POST",
            "/api/sync/ingest",
            {
                "sourceType": "teams",
                "activeCourse": "ANU-Linear Algebra Test",
                "confirmedCoursesOnly": True,
                "courses": ["ANU-Linear Algebra Test"],
                "sharedFolders": [
                    {"folder": "General / Recordings", "path": ["General", "Recordings"], "modifiedAt": "December 6", "modifiedBy": "SharePoint App"},
                    {"folder": "General / Class Materials / Sheets", "path": ["General", "Class Materials", "Sheets"], "modifiedAt": "September 25", "modifiedBy": "Mayar Ali"},
                ],
                "sharedFiles": [{
                    "name": "\u202aLinear_Algebra_Assignment_ANU.pdf",
                    "folder": "General",
                    "folderPath": ["General"],
                    "modifiedAt": "December 10",
                    "modifiedBy": "Mayar Ali",
                    "courseGuess": "ANU-Linear Algebra Test",
                    "downloadUrl": "https://example.sharepoint.com/sites/la/_layouts/15/download.aspx?SourceUrl=assign.pdf",
                }],
            },
            headers={"Authorization": f"Bearer {sync_tok}"},
        )
        self.assertEqual(st, 200)
        self.assertEqual(resp["updatedCount"], 1)

        course = next(c for c in srv.DB["courses"] if c["id"] == "crs_la2")
        folder_keys = [f["folder"] for f in course.get("teamsFolders", [])]
        self.assertIn("General / Recordings", folder_keys)
        self.assertIn("General / Class Materials / Sheets", folder_keys)

        # Verify teamsFolders survives Firebase snapshot round-trip
        snap = fsync.build_cloud_snapshot(srv.DB)
        snap_c = next(c for c in snap["courses"] if c["id"] == "crs_la2")
        self.assertEqual(len(snap_c.get("teamsFolders") or []), len(course["teamsFolders"]))

        # Verify duplicate attachment cleaned while preserving localFileId
        task = next(t for t in srv.DB["tasks"] if t["id"] == "tsk_assign_la2")
        self.assertEqual(len(task["attachments"]), 1)
        self.assertEqual(task["attachments"][0]["name"], "Linear_Algebra_Assignment_ANU.pdf")
        self.assertEqual(task["attachments"][0]["localFileId"], "fil_keep_1")


class TestMasarTeamsExplorerNodeVM(unittest.TestCase):
    def test_explorer_tree_breadcrumbs_filters_sources_and_xss(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        mod_path = ROOT / "app" / "ui" / "masar-teams-explorer.js"
        script = r"""
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const code = fs.readFileSync(process.argv[1], 'utf8');
const ctx = { window: {}, globalThis: {}, console, URL };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInNewContext(code, ctx);
const E = ctx.MasarTeamsExplorer;
assert.ok(E, 'MasarTeamsExplorer exported');

const items = [
  {
    id: 't1', courseId: 'c1', type: 'material', sourceType: 'teams',
    title: 'Overview', folder: 'Class Materials / Lectures _ Dr Ahmed Tayel',
    folderPath: ['Class Materials', 'Lectures _ Dr Ahmed Tayel'],
    modifiedAt: 'September 20', modifiedBy: 'Ahmed Fathy Tayel', fileType: 'pdf',
    attachments: [{ id: 'a1', name: 'LinearAlgebra_Lec00_Overview.pdf', originalUrl: 'https://example.sharepoint.com/a.pdf' }]
  },
  {
    id: 't2', courseId: 'c1', type: 'material', source: 'teams',
    title: 'Sheet 1', folder: 'General / Class Materials / Sheets',
    modifiedAt: 'September 25', modifiedBy: 'Mayar Ali', fileType: 'word',
    attachments: [{ id: 'a2', name: 'Sheet1.docx', originalUrl: 'https://example.sharepoint.com/s1.docx' }]
  },
  {
    id: 't3', courseId: 'c1', type: 'material', source: 'whatsapp', whatsappGroup: 'FCDS News Level 1',
    title: 'WA PDF', attachments: [{ id: 'a3', name: 'Schedule.pdf' }]
  },
  {
    id: 't4', courseId: 'c1', type: 'material', source: 'outlook',
    title: 'Outlook Mail', attachments: [{ id: 'a4', name: 'Notice.pdf' }]
  },
  {
    id: 't5', courseId: 'c1', type: 'material', source: 'teams',
    title: 'Evil <img src=x onerror=alert(1)>',
    folderPath: ['General', '<script>alert(1)</script>'],
    modifiedBy: 'Bad" onclick="alert(1)',
    attachments: [{ id: 'a5', name: 'evil.pdf', originalUrl: 'javascript:alert(1)' }]
  }
];

assert.strictEqual(E.getItemSource(items[0]), 'teams');
assert.strictEqual(E.getItemSource(items[2]), 'whatsapp');
assert.strictEqual(E.getItemSource(items[3]), 'outlook');
assert.strictEqual(E.getItemSource({ type: 'material' }), 'manual');

// Class Materials auto-normalized under General
assert.strictEqual(
  JSON.stringify(E.normalizeFolderSegments(items[0])),
  JSON.stringify(['General', 'Class Materials', 'Lectures _ Dr Ahmed Tayel'])
);

// Source tabs surface Outlook dynamically when present
const tabsHtml = E.renderSourceTabs({ allMaterials: items, activeSource: 'teams' });
assert.ok(tabsHtml.includes('Microsoft Teams'));
assert.ok(tabsHtml.includes('WhatsApp'));
assert.ok(tabsHtml.includes('Outlook'));

// Build tree & navigate General -> Class Materials -> Lectures _ Dr Ahmed Tayel
const teamsOnly = items.filter((x) => E.getItemSource(x) === 'teams');
const courses = [{ id: 'c1', name: 'ANU-Linear Algebra', color: '#6874ee' }];
const htmlRoot = E.renderTeamsExplorer({
  courses, items: teamsOnly, activeCourseId: 'c1', currentPath: ['General'],
  fileTypeFilter: 'all', searchQuery: '', isMobile: false,
});
assert.ok(htmlRoot.includes('Class Materials'));
assert.ok(htmlRoot.includes('Documents'));
assert.ok(!htmlRoot.includes('<script>alert(1)</script>'), 'XSS script escaped');
assert.ok(!htmlRoot.includes('javascript:alert(1)'), 'javascript URL blocked');
assert.ok(!/<[^>]*\son[a-z]+\s*=/i.test(htmlRoot), 'zero inline event handlers in HTML tags');

// Explicit empty currentPath [] renders Documents root without snapping back to General
const htmlDocsRoot = E.renderTeamsExplorer({
  courses, items: teamsOnly, activeCourseId: 'c1', currentPath: [],
  fileTypeFilter: 'all', searchQuery: '', isMobile: false,
});
assert.ok(htmlDocsRoot.includes('aria-current="page"><bdi>Documents</bdi>'), 'Documents root stays selected');

// Malicious CSS color falls back to safe hex
const htmlBadColor = E.renderTeamsExplorer({
  courses: [{ id: 'c1', name: 'LA', color: 'red;background:url(x)' }],
  items: teamsOnly, activeCourseId: 'c1', currentPath: ['General'],
  fileTypeFilter: 'all', searchQuery: '', isMobile: false,
});
assert.ok(!htmlBadColor.includes('background:url(x)'), 'unsafe CSS color blocked');

const htmlDeep = E.renderTeamsExplorer({
  courses, items: teamsOnly, activeCourseId: 'c1',
  currentPath: ['General', 'Class Materials', 'Lectures _ Dr Ahmed Tayel'],
  fileTypeFilter: 'all', searchQuery: '', isMobile: false,
});
assert.ok(htmlDeep.includes('LinearAlgebra_Lec00_Overview.pdf'));
assert.ok(htmlDeep.includes('Ahmed Fathy Tayel'));
assert.ok(htmlDeep.includes('September 20'));
assert.ok(htmlDeep.includes('data-teams-course-select="1"'), 'Mobile course select picker missing');
assert.ok(htmlDeep.includes('te-mobile-meta'), 'Mobile card metadata missing');

// Subtree fileType filter finds Word file from General
const htmlWord = E.renderTeamsExplorer({
  courses, items: teamsOnly, activeCourseId: 'c1', currentPath: ['General'],
  fileTypeFilter: 'word', searchQuery: '', isMobile: false,
});
assert.ok(htmlWord.includes('Sheet1.docx'));
assert.ok(!htmlWord.includes('LinearAlgebra_Lec00_Overview.pdf'));

// Empty folder from course.teamsFolders renders with modifiedAt/modifiedBy
const coursesWithEmpty = [{
  id: 'c1', name: 'ANU-Linear Algebra', color: '#6874ee',
  teamsFolders: [{ folder: 'General / Recordings', path: ['General', 'Recordings'], modifiedAt: 'December 6', modifiedBy: 'SharePoint App' }],
}];
const htmlWithEmpty = E.renderTeamsExplorer({
  courses: coursesWithEmpty, items: teamsOnly, activeCourseId: 'c1', currentPath: ['General'],
  fileTypeFilter: 'all', searchQuery: '', isMobile: false,
});
assert.ok(htmlWithEmpty.includes('Recordings'), 'Empty folder Recordings missing');
assert.ok(htmlWithEmpty.includes('SharePoint App'), 'Empty folder modifiedBy missing');

// Clean bidi chars, "The message has an attachment." prefix, and deduplicate preferring localFileId
const messyItems = [{
  id: 'tm1', courseId: 'c1', type: 'assignment', source: 'teams',
  folder: 'General', folderPath: ['General'], modifiedAt: 'December 10', modifiedBy: 'Mayar Ali',
  title: 'Assignment',
  attachments: [
    { id: 'x1', name: 'The message has an attachment. Linear_Algebra_Assignment_ANU.pdf', originalUrl: '' },
    { id: 'x2', name: '\u202aLinear_Algebra_Assignment_ANU.pdf Linear_Algebra_Assignment_ANU.pdf', originalUrl: 'https://example.sharepoint.com/a.pdf', localFileId: 'fil_1' },
  ],
}];
const treeClean = E.buildFolderTree(messyItems, []);
const genNode = treeClean.folders.get('General');
assert.strictEqual(genNode.files.length, 1, 'Duplicate attachment should collapse to 1 row');
assert.strictEqual(genNode.files[0].name, 'Linear_Algebra_Assignment_ANU.pdf');
assert.strictEqual(genNode.files[0].localFileId, 'fil_1');

// Teams assignment/project/announcement items with Shared folder render inside Explorer
const htmlAssign = E.renderTeamsExplorer({
  courses: [{ id: 'c1', name: 'LA', color: '#6874ee' }],
  items: messyItems, activeCourseId: 'c1', currentPath: ['General'],
  fileTypeFilter: 'all', searchQuery: '', isMobile: false,
});
assert.ok(htmlAssign.includes('Linear_Algebra_Assignment_ANU.pdf'));
assert.ok(!htmlAssign.includes('The message has an attachment.'));
assert.ok(htmlAssign.includes('title="LA"'), 'Course rail button missing full title attribute');
assert.ok(htmlAssign.includes('dir="auto"'), 'Course name missing dir=auto');

console.log('EXPLORER_VM_OK');
"""
        res = subprocess.run(
            ["node", "-e", script, str(mod_path)],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res.returncode, 0, f"Explorer VM test failed:\n{res.stderr}\n{res.stdout}")
        self.assertIn("EXPLORER_VM_OK", res.stdout)


if __name__ == "__main__":
    unittest.main()
