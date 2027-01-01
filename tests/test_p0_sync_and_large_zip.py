#!/usr/bin/env python3
"""
Focused P0 regression tests for:
- S1: Cross-device enrollment sync (`enrolledUpdatedAt` conflict resolution, legacy N vs 1 tie safety, account isolation)
- S2: Catalog publication isolation, pendingDriveUpload marker, and PWA v28 build parity
- B1: Chunked streaming General.zip (> 150 MB expanded, 55 MB single PDF, offset 409 check, path traversal rejection),
      resumable Google Drive retry on HTTP 429/308, and non-destructive local folderPath copy
"""

import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import catalog_engine
import firebase_hosting_deploy as fhd
import firebase_sync as fsync
import gdrive_catalog_mirror as gdm
import masar_server as srv
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


def _make_sparse_pdf_zip(zip_path: Path, members: list) -> None:
    """Writes a compressed ZIP of synthetic valid `%PDF-1.4` files quickly with minimal disk/RAM."""
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for arc_name, size_bytes in members:
            zi = zipfile.ZipInfo(arc_name, date_time=(2026, 12, 20, 10, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            with zf.open(zi, "w") as out_f:
                head = b"%PDF-1.4\n% synthetic\n"
                out_f.write(head)
                rem = max(0, size_bytes - len(head))
                zero_blk = b"0" * (256 * 1024)
                while rem > 0:
                    take = min(len(zero_blk), rem)
                    out_f.write(zero_blk[:take])
                    rem -= take


class TestS1EnrollmentSync(unittest.TestCase):
    def _base_db(self, enrolled, enrolled_at="", settings_at="2026-12-25T10:00:00Z"):
        return {
            "settings": {"activeSemesterId": "sem_current", "updatedAt": settings_at},
            "semesters": [{"id": "sem_current", "name": "Fall 2026"}],
            "courses": [],
            "tasks": [],
            "courseGrades": [],
            "whatsappChats": {},
            "studyNotes": {"n1": {"key": "n1", "text": "Keep my note", "updatedAt": "2026-12-25T09:00:00Z"}},
            "catalog": {
                "version": 2,
                "updatedAt": "2026-12-25T09:00:00Z",
                "courses": [
                    {"id": f"cat_{i}", "name": f"Course {i}", "code": f"C{i}", "published": True, "version": 1, "lectures": [], "schedule": []}
                    for i in range(1, 7)
                ],
            },
            "enrolledCourseIds": list(enrolled),
            "enrolledUpdatedAt": enrolled_at,
            "deletedIds": {},
        }

    def test_legacy_tie_never_shrinks_six_courses_to_one(self):
        desk = self._base_db([f"cat_{i}" for i in range(1, 7)], enrolled_at="", settings_at="2026-12-25T10:00:00Z")
        stale_mobile = self._base_db(["cat_1"], enrolled_at="", settings_at="2026-12-25T12:00:00Z")
        merged, pulled, need_push = fsync.merge_cloud_into_local(desk, stale_mobile)
        self.assertEqual(len(merged["enrolledCourseIds"]), 6)
        self.assertTrue(need_push)
        self.assertTrue(merged["enrolledUpdatedAt"])

        # Reverse direction: stale mobile pulling desktop cloud restores all 6
        merged_mob, pulled_mob, _ = fsync.merge_cloud_into_local(stale_mobile, desk)
        self.assertEqual(set(merged_mob["enrolledCourseIds"]), {f"cat_{i}" for i in range(1, 7)})
        self.assertEqual(pulled_mob, 1)
        self.assertEqual(len(merged_mob["courses"]), 6)
        self.assertEqual(merged_mob["studyNotes"]["n1"]["text"], "Keep my note")

    def test_newer_settings_do_not_overwrite_enrollment(self):
        local = self._base_db(["cat_1", "cat_2", "cat_3"], enrolled_at="2026-12-25T11:00:00Z", settings_at="2026-12-25T10:00:00Z")
        cloud = self._base_db(["cat_1"], enrolled_at="2026-12-25T09:00:00Z", settings_at="2026-12-25T15:00:00Z")
        merged, _, need_push = fsync.merge_cloud_into_local(local, cloud)
        self.assertEqual(merged["enrolledCourseIds"], ["cat_1", "cat_2", "cat_3"])
        self.assertTrue(need_push)

    def test_intentional_one_course_edit_with_newer_timestamp_wins(self):
        local = self._base_db(["cat_1", "cat_2", "cat_3"], enrolled_at="2026-12-25T09:00:00Z")
        cloud = self._base_db(["cat_2"], enrolled_at="2026-12-25T12:00:00Z")
        merged, pulled, _ = fsync.merge_cloud_into_local(local, cloud)
        self.assertEqual(merged["enrolledCourseIds"], ["cat_2"])
        self.assertEqual(merged["enrolledUpdatedAt"], "2026-12-25T12:00:00Z")
        self.assertGreaterEqual(pulled, 1)


class TestS2PublicCatalogAndPwaV28(unittest.TestCase):
    def test_public_catalog_filters_drafts_and_marks_pending_drive(self):
        db = {
            "catalog": {
                "version": 5,
                "updatedAt": "2026-12-25T12:00:00Z",
                "courses": [
                    {
                        "id": "cat_pub",
                        "name": "Linear Algebra",
                        "published": True,
                        "teamsFolders": [{"folder": "General / Class Materials", "path": ["General", "Class Materials"]}],
                        "lectures": [
                            {
                                "id": "lec_1",
                                "title": "Week 1",
                                "published": True,
                                "files": [
                                    {"id": "f1", "name": "Drive.pdf", "url": "https://drive.google.com/file/d/AbCdEf123456/view", "published": True},
                                    {"id": "f2", "name": "LocalOnly.pdf", "url": "/api/files/f_111122223333", "localFileId": "f_111122223333", "published": True},
                                    {"id": "f3", "name": "Draft.pdf", "url": "/api/files/f_444455556666", "published": False},
                                ],
                            },
                            {"id": "lec_draft", "title": "Hidden Draft", "published": False, "files": []},
                        ],
                    },
                    {"id": "cat_hidden", "name": "Draft Course", "published": False, "lectures": []},
                ],
            }
        }
        pub = fsync.build_public_catalog_snapshot(db)
        self.assertEqual(len(pub["courses"]), 1)
        lecs = pub["courses"][0]["lectures"]
        self.assertEqual(len(lecs), 1)
        files = lecs[0]["files"]
        self.assertEqual([f["name"] for f in files], ["Drive.pdf", "LocalOnly.pdf"])
        self.assertTrue(files[1].get("pendingDriveUpload"))
        self.assertNotIn("localFileId", files[1])
        self.assertEqual(files[1]["url"], "")

    def test_deduplicate_courses_prefers_canonical_id_and_remaps_tasks(self):
        courses = [
            {"id": "crs_cat_cat_1", "name": "Linear Alg", "catalogCourseId": "cat_1", "teamsFolders": [{"folder": "General / Labs", "path": ["General", "Labs"]}]},
            {"id": "crs_orig", "name": "Linear Alg", "catalogCourseId": "cat_1", "teamsFolders": [{"folder": "General", "path": ["General"]}]},
        ]
        tasks = [{"id": "t1", "courseId": "crs_cat_cat_1", "title": "Lec 1"}]
        deleted = {"crs_orig": "2026-12-25T10:00:00Z"}
        deduped, changed = fsync._deduplicate_courses_by_catalog_id(courses, tasks, deleted)
        self.assertTrue(changed)
        self.assertEqual(len(deduped), 1)
        self.assertEqual(deduped[0]["id"], "crs_orig")
        self.assertEqual(tasks[0]["courseId"], "crs_orig")
        self.assertNotIn("crs_orig", deleted)
        folder_names = {f["folder"] for f in deduped[0]["teamsFolders"]}
        self.assertIn("General / Labs", folder_names)
        self.assertIn("General", folder_names)

    def test_passive_mobile_sync_never_emits_tombstones(self):
        cat_js = (ROOT / "app" / "ui" / "masar-catalog.js").read_text(encoding="utf-8")
        self.assertIn("const allowRemovals = Boolean(explicitEdit || (opts && opts.reconcileRemovals));", cat_js)
        self.assertIn("if (allowRemovals) {", cat_js)
        mob_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertIn("reconcileRemovals: false", mob_js)
        self.assertIn("syncEnrolledFromCatalog(", mob_js)

    def test_catalog_lectures_with_drive_or_sharepoint_infer_teams_source(self):
        db = {
            "settings": {"activeSemesterId": "sem_current"},
            "semesters": [{"id": "sem_current", "name": "Fall 2026"}],
            "courses": [{"id": "crs_prog", "semesterId": "sem_current", "name": "Programming I", "code": "P1", "catalogCourseId": "cat_prog", "teamsFolders": []}],
            "tasks": [{
                "id": "tsk_old",
                "semesterId": "sem_current",
                "courseId": "crs_prog",
                "title": "Quiz 1",
                "type": "material",
                "source": "manual",
                "sourceType": "catalog",
                "catalogCourseId": "cat_prog",
                "catalogItemId": "lec_q1",
                "attachments": [{"id": "a1", "name": "quiz1.pdf", "originalUrl": "https://drive.google.com/file/d/AbCdEf123456/view"}],
            }],
            "enrolledCourseIds": ["cat_prog"],
            "deletedIds": {},
        }
        cat = {
            "version": 3,
            "updatedAt": "2026-12-25T19:00:00Z",
            "courses": [{
                "id": "cat_prog",
                "name": "Programming I",
                "code": "P1",
                "published": True,
                "teamsFolders": [],
                "lectures": [
                    {"id": "lec_q1", "title": "Quiz 1", "files": [{"id": "f1", "name": "quiz1.pdf", "url": "https://drive.google.com/file/d/AbCdEf123456/view"}]},
                    {"id": "lec_1", "title": "Lecture 1", "files": [{"id": "f2", "name": "Lecture_1.pdf", "url": "https://alexnationaluniv.sharepoint.com/Lecture_1.pdf"}]},
                ],
                "schedule": [],
            }],
        }
        catalog_engine.merge_catalog_into_user_state(db, cat, ["cat_prog"])
        by_item = {t["catalogItemId"]: t for t in db["tasks"]}
        self.assertEqual(by_item["lec_q1"]["source"], "teams")
        self.assertEqual(by_item["lec_q1"]["sourceType"], "teams")
        self.assertEqual(by_item["lec_1"]["source"], "teams")
        self.assertEqual(by_item["lec_1"]["sourceType"], "teams")

    def test_enroll_skips_past_overdue_schedule_items(self):
        db = {
            "settings": {"activeSemesterId": "sem_current"},
            "semesters": [{"id": "sem_current", "name": "Fall 2026"}],
            "courses": [],
            "tasks": [{
                "id": "tsk_existing_past",
                "semesterId": "sem_current",
                "courseId": "crs_tmp",
                "title": "Existing Old Quiz",
                "type": "quiz",
                "dueAt": "2020-01-01T10:00:00Z",
                "catalogCourseId": "cat_ov",
                "catalogItemId": "sch_existing",
            }],
            "enrolledCourseIds": [],
            "deletedIds": {},
        }
        cat = {
            "version": 1,
            "updatedAt": "2026-12-25T19:00:00Z",
            "courses": [{
                "id": "cat_ov",
                "name": "Discrete",
                "code": "DM1",
                "published": True,
                "lectures": [],
                "schedule": [
                    {"id": "sch_past", "title": "Expired Assignment", "type": "assignment", "dueAt": "2020-05-01T10:00:00Z"},
                    {"id": "sch_noise", "title": "شكرا", "type": "assignment", "dueAt": ""},
                    {"id": "sch_future", "title": "Upcoming Exam", "type": "exam", "dueAt": "2030-01-15T10:00:00Z"},
                    {"id": "sch_undated", "title": "Undated Project", "type": "project", "dueAt": ""},
                    {"id": "sch_existing", "title": "Existing Old Quiz Updated", "type": "quiz", "dueAt": "2020-01-02T10:00:00Z"},
                ],
            }],
        }
        stats = catalog_engine.merge_catalog_into_user_state(db, cat, ["cat_ov"])
        item_ids = {t.get("catalogItemId") for t in db["tasks"]}
        self.assertNotIn("sch_noise", item_ids)
        self.assertIn("sch_past", item_ids)
        past_task = next(t for t in db["tasks"] if t.get("catalogItemId") == "sch_past")
        self.assertEqual(past_task.get("status"), "done")
        self.assertTrue(past_task.get("completedAt"))
        self.assertEqual(past_task.get("studyBlocks"), [])
        self.assertIn("sch_future", item_ids)
        self.assertIn("sch_undated", item_ids)
        self.assertIn("sch_existing", item_ids)
        self.assertEqual(stats["itemsAdded"], 3)
        self.assertEqual(stats["itemsUpdated"], 1)

    def test_undated_items_separated_in_desktop_and_mobile_views(self):
        for rel in ("app/ui/app.js", "mobile/mobile-app.js"):
            txt = (ROOT / rel).read_text(encoding="utf-8")
            self.assertIn("['undated', 'بدون موعد (' + undatedActive.length + ')']", txt, rel)
            self.assertIn('data-act="allDue" data-v="undated"', txt, rel)
            self.assertIn("const datedActive = all.filter((t) => !isDone(t) && taskLocalParts(t).hasDate);", txt, rel)

    def test_pwa_v42_and_catalog_parity(self):
        self.assertEqual(fhd.LOCAL_VERSION_INFO["build"], "2027.01.01.44")
        ver = json.loads((ROOT / "mobile" / "version.json").read_text(encoding="utf-8"))
        self.assertEqual(ver["build"], "2027.01.01.44")
        self.assertIn("masar-pwa-v44", (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8"))
        self.assertEqual(
            (ROOT / "app" / "ui" / "masar-catalog.js").read_bytes(),
            (ROOT / "mobile" / "masar-catalog.js").read_bytes(),
        )

    def test_public_catalog_strips_exam_seat_and_room_but_keeps_building(self):
        raw_exam = {
            "id": "cat_sch_la",
            "title": "امتحان الفاينال — Linear Algebra",
            "type": "exam",
            "dueAt": "2027-01-09T09:30:00Z",
            "location": "Building C - Second Floor - Room L1",
            "seatNumber": "7016",
            "notes": (
                "الوقت: من 11:30 إلى 13:30\n"
                "Term 1 · General\n"
                "المبنى: Building C - Second Floor - Room L1 | القاعة: C-2-L1 | رقم المقعد: 7016\n"
                "كود المقرر: MTH 111 | الوقت: من 11:30 إلى 13:30"
            ),
            "published": True,
        }
        orig_copy = json.dumps(raw_exam, ensure_ascii=False, sort_keys=True)
        san = catalog_engine.sanitize_public_schedule_item(raw_exam)
        # Original dict must never be mutated
        self.assertEqual(json.dumps(raw_exam, ensure_ascii=False, sort_keys=True), orig_copy)
        self.assertNotIn("seatNumber", san)
        self.assertEqual(san["location"], "Building C")
        self.assertIn("المبنى: Building C", san["notes"])
        self.assertIn("الوقت: من 11:30 إلى 13:30", san["notes"])
        self.assertIn("كود المقرر: MTH 111", san["notes"])
        self.assertIn("Term 1 · General", san["notes"])
        for forbidden in ("7016", "C-2-L1", "Room L1", "Second Floor", "القاعة", "رقم المقعد"):
            self.assertNotIn(forbidden, san["notes"])
            self.assertNotIn(forbidden, san["location"])

        # Location-only edge cases
        self.assertEqual(catalog_engine.sanitize_public_schedule_item({"type": "exam", "location": "Room L1"})["location"], "")
        self.assertEqual(catalog_engine.sanitize_public_schedule_item({"type": "exam", "location": "مبنى ج - قاعة 204"})["location"], "مبنى ج")

        # Snapshot check via build_public_catalog_snapshot
        fake_db = {
            "catalog": {
                "version": 10,
                "updatedAt": "2026-12-26T00:00:00Z",
                "courses": [{
                    "id": "cat_la",
                    "name": "Linear Algebra",
                    "published": True,
                    "lectures": [],
                    "schedule": [raw_exam],
                }],
            }
        }
        pub = fsync.build_public_catalog_snapshot(fake_db)
        pub_s = pub["courses"][0]["schedule"][0]
        self.assertEqual(pub_s["location"], "Building C")
        self.assertNotIn("7016", json.dumps(pub, ensure_ascii=False))
        # Owner catalog untouched
        self.assertIn("7016", fake_db["catalog"]["courses"][0]["schedule"][0]["notes"])

    def test_mobile_exam_auto_heal_for_friends_preserves_owner_node_vm(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        cat_path = str((ROOT / "mobile" / "masar-catalog.js").resolve()).replace("\\", "/")
        script = f"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync('{cat_path}', 'utf8');
function runCase(overwriteExamDetails) {{
  const store = {{}};
  store['masar.pwa.state.v3'] = JSON.stringify({{
    schemaVersion: 3,
    updatedAt: '2026-12-25T20:00:00.000Z',
    settings: {{ activeSemesterId: 'sem_current', updatedAt: '2026-12-25T20:00:00.000Z' }},
    semesters: [{{ id: 'sem_current', name: 'Current', status: 'active' }}],
    courses: [{{ id: 'crs_la', semesterId: 'sem_current', name: 'Linear Algebra', code: 'CRS101', catalogCourseId: 'cat_la', catalogVersion: 1 }}],
    tasks: [{{
      id: 'tsk_cat_sch_la', semesterId: 'sem_current', courseId: 'crs_la',
      title: 'امتحان الفاينال — Linear Algebra', type: 'exam', dueAt: '2027-01-09T09:30:00Z',
      location: 'Building C - Second Floor - Room L1', seatNumber: '7016',
      notes: 'المبنى: Building C - Second Floor - Room L1 | القاعة: C-2-L1 | رقم المقعد: 7016',
      catalogCourseId: 'cat_la', catalogItemId: 'sch_la', updatedAt: '2026-12-25T20:00:00.000Z',
    }}],
    catalog: {{
      version: 11, updatedAt: '2026-12-26T00:00:00.000Z',
      courses: [{{
        id: 'cat_la', name: 'Linear Algebra', code: 'CRS101', version: 2, published: true, lectures: [],
        schedule: [{{
          id: 'sch_la', title: 'امتحان الفاينال — Linear Algebra', type: 'exam',
          dueAt: '2027-01-09T09:30:00Z', location: 'Building C',
          notes: 'المبنى: Building C',
        }}],
      }}],
    }},
    enrolledCourseIds: ['cat_la'], enrolledUpdatedAt: '2026-12-25T20:00:00.000Z', deletedIds: {{}},
  }});
  const ctx = {{
    window: null, globalThis: null,
    location: {{ hostname: 'masar-c074a.web.app', pathname: '/' }},
    localStorage: {{
      getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
      setItem: (k, v) => {{ store[k] = String(v); }},
      removeItem: (k) => {{ delete store[k]; }},
    }},
    document: {{
      readyState: 'loading',
      head: {{ appendChild: () => {{}} }},
      createElement: () => ({{ id: '', textContent: '', setAttribute: () => {{}} }}),
      querySelector: (s) => (s && s.includes('mobile-app.js') ? {{}} : null),
      getElementById: () => null, addEventListener: () => {{}},
    }},
    dispatchEvent: () => {{}}, addEventListener: () => {{}},
    CustomEvent: class CustomEvent {{ constructor(t, o) {{ this.type = t; this.detail = o && o.detail; }} }},
    navigator: {{ onLine: true }},
    URL, Date, Math, Number, String, Array, Object, JSON, RegExp, Boolean, Set, Map, Promise, parseInt, setTimeout, clearTimeout,
  }};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInNewContext(code, ctx);
  ctx.MasarCatalog.syncEnrolledFromCatalog({{ reconcileRemovals: false, overwriteExamDetails }});
  return JSON.parse(store['masar.pwa.state.v3']).tasks[0];
}}
const friendTask = runCase(true);
if (friendTask.location !== 'Building C') throw new Error('Friend location wrong: ' + friendTask.location);
if (friendTask.notes !== 'المبنى: Building C') throw new Error('Friend notes wrong: ' + friendTask.notes);
if (friendTask.seatNumber !== '') throw new Error('Friend seatNumber not cleared');
const ownerTask = runCase(false);
if (ownerTask.seatNumber !== '7016') throw new Error('Owner seatNumber wiped!');
if (!ownerTask.notes.includes('7016')) throw new Error('Owner notes wiped!');
console.log('EXAM_SANITIZE_VM_PASS');
"""
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=False, encoding="utf-8")
        self.assertEqual(res.returncode, 0, f"Exam auto-heal VM test failed:\\n{res.stdout}\\n{res.stderr}")
        self.assertIn("EXAM_SANITIZE_VM_PASS", res.stdout)

    def test_no_sync_loop_and_no_nav_layout_shift_on_routine_sync(self):
        mob_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        desk_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")

        # 1. pullPublicCatalogFromCloud and pullStudentGradesFromCloud must use saveLocalState(false)
        pc_start = mob_js.index("async function pullPublicCatalogFromCloud(")
        pc_end = mob_js.index("async function pullStudentGradesFromCloud(", pc_start)
        pc_body = mob_js[pc_start:pc_end]
        self.assertNotIn("saveLocalState();", pc_body)
        self.assertIn("saveLocalState(false);", pc_body)

        pg_start = pc_end
        pg_end = mob_js.index("function syncFromLocalStorageAndPush()", pg_start)
        pg_body = mob_js[pg_start:pg_end]
        self.assertNotIn("saveLocalState();", pg_body)
        self.assertIn("saveLocalState(false);", pg_body)

        # 2. onSnapshot runs catalog/grades auto-pull once per signed-in user session & guards local pending echo
        self.assertIn("let initialCloudExtrasUid = '';", mob_js)
        self.assertIn("if (navigator.onLine && initialCloudExtrasUid !== user.uid)", mob_js)
        self.assertIn("hasPendingWrites", mob_js)

        # 3. Routine background sync (actBusy / actDone) must NOT shift nav buttons
        self.assertIn("const showIsland = timerActive || swActive || actErr;", mob_js)
        self.assertIn("const showIsland = timerActive || swActive || actErr;", desk_js)

    def test_catalog_sync_enrolled_is_idempotent_node_vm(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        cat_path = str((ROOT / "mobile" / "masar-catalog.js").resolve()).replace("\\", "/")
        script = f"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync('{cat_path}', 'utf8');
const store = {{}};
const sampleCatalog = {{
  version: 5,
  updatedAt: '2026-12-25T20:00:00.000Z',
  courses: [{{
    id: 'cat_1',
    name: 'Discrete',
    code: 'CRS102',
    color: '#59daba',
    version: 2,
    published: true,
    teamsFolders: [{{ folder: 'General', path: ['General'], modifiedAt: '2026-12-25', modifiedBy: '' }}],
    lectures: [{{
      id: 'lec_1',
      title: 'Lecture 1',
      folder: 'General',
      folderPath: ['General'],
      source: 'teams',
      modifiedAt: '2026-12-25',
      modifiedBy: 'Doc',
      fileType: 'pdf',
      files: [{{ id: 'f_1', name: 'Lec1.pdf', url: 'https://drive.google.com/file/d/AbCd1234/view', driveFileId: 'AbCd1234' }}],
    }}],
    schedule: [{{
      id: 'sch_1',
      title: 'Final Exam',
      type: 'exam',
      dueAt: '2030-01-15T10:00:00Z',
      location: 'Hall A',
    }}],
  }}],
}};
store['masar.pwa.state.v3'] = JSON.stringify({{
  schemaVersion: 3,
  updatedAt: '2026-12-25T20:00:00.000Z',
  settings: {{ activeSemesterId: 'sem_current', updatedAt: '2026-12-25T20:00:00.000Z' }},
  semesters: [{{ id: 'sem_current', name: 'Current', status: 'active' }}],
  courses: [],
  tasks: [],
  catalog: sampleCatalog,
  enrolledCourseIds: ['cat_1'],
  enrolledUpdatedAt: '2026-12-25T20:00:00.000Z',
  deletedIds: {{}},
}});
const ctx = {{
  window: null,
  globalThis: null,
  location: {{ hostname: 'masar-c074a.web.app', pathname: '/' }},
  localStorage: {{
    getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
    setItem: (k, v) => {{ store[k] = String(v); }},
    removeItem: (k) => {{ delete store[k]; }},
  }},
  document: {{
    readyState: 'loading',
    head: {{ appendChild: () => {{}} }},
    createElement: () => ({{ id: '', textContent: '', setAttribute: () => {{}} }}),
    querySelector: (s) => (s && s.includes('mobile-app.js') ? {{}} : null),
    getElementById: () => null,
    addEventListener: () => {{}},
  }},
  dispatchEvent: () => {{}},
  addEventListener: () => {{}},
  CustomEvent: class CustomEvent {{ constructor(t, o) {{ this.type = t; this.detail = o && o.detail; }} }},
  navigator: {{ onLine: true }},
  URL, Date, Math, Number, String, Array, Object, JSON, RegExp, Boolean, Set, Map, Promise, parseInt, setTimeout, clearTimeout,
}};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInNewContext(code, ctx);
const r1 = ctx.MasarCatalog.syncEnrolledFromCatalog({{ reconcileRemovals: false }});
const after1 = JSON.parse(store['masar.pwa.state.v3']);
const raw1 = store['masar.pwa.state.v3'];
const crsTs1 = after1.courses[0].updatedAt;
const lecTs1 = after1.tasks.find((t) => t.catalogItemId === 'lec_1').updatedAt;
const schTs1 = after1.tasks.find((t) => t.catalogItemId === 'sch_1').updatedAt;
const waitUntil = Date.now() + 25;
while (Date.now() < waitUntil) {{}}
const r2 = ctx.MasarCatalog.syncEnrolledFromCatalog({{ reconcileRemovals: false }});
const after2 = JSON.parse(store['masar.pwa.state.v3']);
const raw2 = store['masar.pwa.state.v3'];
if (!r1.ok || !r2.ok) throw new Error('sync failed');
if (after2.courses[0].updatedAt !== crsTs1) throw new Error('course.updatedAt mutated on no-op sync');
if (after2.tasks.find((t) => t.catalogItemId === 'lec_1').updatedAt !== lecTs1) throw new Error('lec updatedAt mutated on no-op sync');
if (after2.tasks.find((t) => t.catalogItemId === 'sch_1').updatedAt !== schTs1) throw new Error('sch updatedAt mutated on no-op sync');
if (raw2 !== raw1) throw new Error('localStorage rewritten on no-op sync');
console.log('IDEMPOTENT_SYNC_PASS');
"""
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=False, encoding="utf-8")
        self.assertEqual(res.returncode, 0, f"Idempotent sync VM test failed:\\n{res.stdout}\\n{res.stderr}")
        self.assertIn("IDEMPOTENT_SYNC_PASS", res.stdout)

    def test_mobile_enrollment_save_initializes_empty_state_and_avoids_race(self):
        cat_txt = (ROOT / "mobile" / "masar-catalog.js").read_text(encoding="utf-8")
        mob_txt = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")

        # Mobile saveEnrollmentAndSync must dispatch masar:catalog-synced immediately and skip /api/catalog/enroll + auto PDF caching
        save_start = cat_txt.index("async function saveEnrollmentAndSync()")
        save_end = cat_txt.index("function fileToBase64(", save_start)
        save_body = cat_txt[save_start:save_end]
        mob_branch = save_body.split("let serverStats = null;", 1)[0]
        self.assertNotIn("MasarMobileCloud?.schedulePush", mob_branch)
        self.assertIn("masar:catalog-synced", mob_branch)
        self.assertNotIn("/api/catalog/enroll", mob_branch)
        self.assertNotIn("cacheCoursePdfsOffline", mob_branch)
        self.assertIn("dlg.close()", mob_branch)

        # loadCatalog skips /api/catalog on Mobile
        load_start = cat_txt.index("async function loadCatalog(forceRemote = false)")
        load_end = cat_txt.index("function decodeFirestoreValue(", load_start)
        load_body = cat_txt[load_start:load_end]
        self.assertIn("if (isMobileApp()) {", load_body)
        self.assertLess(load_body.index("if (isMobileApp()) {"), load_body.index("fetch('/api/catalog'"))

        # cacheCoursePdfsOffline skips external Drive/SharePoint CORS hosts and uses AbortController timeout
        cache_start = cat_txt.index("async function cacheCoursePdfsOffline(")
        cache_end = cat_txt.index("async function saveEnrollmentAndSync()", cache_start)
        cache_body = cat_txt[cache_start:cache_end]
        self.assertIn("AbortController", cache_body)
        self.assertIn("drive\\.google\\.com", cache_body)
        self.assertIn("sharepoint\\.com", cache_body)

        # mobile-app.js reloads fresh localStorage before scheduling push and guards pushStateToCloud
        self.assertIn("function syncFromLocalStorageAndPush()", mob_txt)
        self.assertIn("schedulePush: syncFromLocalStorageAndPush", mob_txt)
        self.assertIn("window.addEventListener('masar:catalog-synced', () => {\n  syncFromLocalStorageAndPush();\n});", mob_txt)
        self.assertIn("if (diskEnrTs > memEnrTs) {", mob_txt)
        self.assertIn("if (!localStorage.getItem(LS_STATE)) saveLocalState(false);", mob_txt)

        # Run mergeCatalogIntoMobileLocalStorage via node starting from empty (null) localStorage
        fn_start = cat_txt.index("function mergeCatalogIntoMobileLocalStorage(")
        fn_end = cat_txt.index("async function refreshOfflineFiles()", fn_start)
        fn_code = cat_txt[fn_start:fn_end]
        node_script = (
            "const store = new Map();\n"
            "const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };\n"
            "const LS_MOBILE_STATE = 'masar.pwa.state.v3';\n"
            "const isMobileApp = () => true;\n"
            "const state = { catalog: { version: 5, updatedAt: '2026-12-25T10:00:00Z', courses: [] } };\n"
            + fn_code +
            "\nconst courses = [1,2,3,4,5,6].map((n) => ({ id: 'c'+n, code: 'CS'+n, name: 'Course '+n, version: 1, lectures: [], schedule: [] }));\n"
            "const ids = courses.map((c) => c.id);\n"
            "const res = mergeCatalogIntoMobileLocalStorage(courses, ids, { explicitEdit: true });\n"
            "const saved = JSON.parse(store.get(LS_MOBILE_STATE) || 'null');\n"
            "if (!res.ok) throw new Error('Expected ok=true');\n"
            "if (!saved || saved.courses.length !== 6) throw new Error('Expected 6 saved courses, got ' + (saved && saved.courses && saved.courses.length));\n"
            "if (saved.enrolledCourseIds.length !== 6) throw new Error('Expected 6 enrolledCourseIds');\n"
            "if (!saved.enrolledUpdatedAt) throw new Error('Expected enrolledUpdatedAt');\n"
            "if (store.get('masar.pwa.pendingPush') !== '1') throw new Error('Expected pendingPush=1');\n"
            "console.log('OK_6_COURSES');\n"
        )
        import subprocess
        proc = subprocess.run(["node", "-e", node_script], capture_output=True, text=True, check=False)
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
        self.assertIn("OK_6_COURSES", proc.stdout)


class TestB1ChunkedLargeZipAndResumableDrive(_IsolatedServerMixin, unittest.TestCase):
    def setUp(self):
        self.start_isolated_server()
        self.addCleanup(self.stop_isolated_server)

    def _req(self, method, path, body=None, raw_bytes=None, extra_headers=None):
        url = f"http://127.0.0.1:{self._port}{path}"
        hdrs = {"Origin": f"http://127.0.0.1:{self._port}", "X-Masar-Session": srv.SESSION_TOKEN}
        if extra_headers:
            hdrs.update(extra_headers)
        if raw_bytes is not None:
            data = raw_bytes
            hdrs.setdefault("Content-Type", "application/octet-stream")
        elif body is not None:
            data = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        else:
            data = None
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))

    def _setup_admin(self):
        st, d = self._req("POST", "/api/catalog/admin/setup", {"passcode": "AdminPass#1234"})
        self.assertEqual(st, 200, d)
        return {"X-Masar-Admin-Token": d["token"]}

    def test_chunked_zip_over_150mb_expanded_and_single_55mb_pdf(self):
        adm = self._setup_admin()
        with tempfile.TemporaryDirectory() as td:
            zp = Path(td) / "General_Linear_Algebra.zip"
            # 160 MB total expanded across 4 valid PDFs (incl. a 55 MB single PDF > old 50 MB cap) + traversal attack
            _make_sparse_pdf_zip(zp, [
                ("General/Class Materials/Lec1.pdf", 55 * 1024 * 1024),
                ("General/Class Materials/Week2/Lec2.pdf", 40 * 1024 * 1024),
                ("General/Sheets/Sheet1.pdf", 35 * 1024 * 1024),
                ("General/Labs/Lab1.pdf", 30 * 1024 * 1024),
                ("../evil.pdf", 1024),
            ])
            raw_zip = zp.read_bytes()
            total_sz = len(raw_zip)

            st_i, init_d = self._req(
                "POST",
                "/api/admin/import-general-zip/init",
                {"courseName": "Linear Algebra Test", "scope": "both", "published": True, "totalSize": total_sz},
                extra_headers=adm,
            )
            self.assertEqual(st_i, 200, init_d)
            uid = init_d["uploadId"]

            # Wrong offset must return 409 with expectedOffset
            st_bad, bad_d = self._req(
                "POST",
                f"/api/admin/import-general-zip/chunk?uploadId={uid}&offset=10",
                raw_bytes=raw_zip[:10],
                extra_headers=adm,
            )
            self.assertEqual(st_bad, 409)
            self.assertEqual(bad_d["expectedOffset"], 0)

            # Upload in two valid slices
            mid = max(1, total_sz // 2)
            st_c1, c1 = self._req(
                "POST",
                f"/api/admin/import-general-zip/chunk?uploadId={uid}&offset=0",
                raw_bytes=raw_zip[:mid],
                extra_headers=adm,
            )
            self.assertEqual(st_c1, 200, c1)
            st_c2, c2 = self._req(
                "POST",
                f"/api/admin/import-general-zip/chunk?uploadId={uid}&offset={mid}",
                raw_bytes=raw_zip[mid:],
                extra_headers=adm,
            )
            self.assertEqual(st_c2, 200, c2)

            st_done, done_d = self._req(
                "POST",
                "/api/admin/import-general-zip/complete",
                {"uploadId": uid},
                extra_headers=adm,
            )
            self.assertEqual(st_done, 200, done_d)
            self.assertEqual(done_d["filesImported"], 4)
            self.assertEqual(done_d["skippedOversized"], 0)
            self.assertGreaterEqual(done_d["foldersAdded"], 3)

            with srv.DB_LOCK:
                c = next(x for x in srv.DB["catalog"]["courses"] if x["name"] == "Linear Algebra Test")
                fnames = [f["name"] for l in c["lectures"] for f in l["files"]]
                self.assertCountEqual(fnames, ["Lec1.pdf", "Lec2.pdf", "Sheet1.pdf", "Lab1.pdf"])
                self.assertNotIn("evil.pdf", fnames)
                self.assertIn(c["id"], srv.DB["enrolledCourseIds"])
                self.assertTrue(srv.DB.get("enrolledUpdatedAt"))

    def test_local_folder_import_preserves_originals(self):
        adm = self._setup_admin()
        with tempfile.TemporaryDirectory() as td:
            src_dir = Path(td) / "General" / "Labs"
            src_dir.mkdir(parents=True)
            orig_file = src_dir / "OrigLab.pdf"
            orig_file.write_bytes(b"%PDF-1.4\nKeepMeOriginal")
            st, res = self._req(
                "POST",
                "/api/admin/import-general-folder",
                {"courseName": "Orig Check", "folderPath": str(Path(td) / "General"), "scope": "catalog", "published": True},
                extra_headers=adm,
            )
            self.assertEqual(st, 200, res)
            self.assertEqual(res["filesImported"], 1)
            self.assertTrue(orig_file.is_file(), "Original local folder file must NEVER be moved or deleted")
            self.assertEqual(orig_file.read_bytes(), b"%PDF-1.4\nKeepMeOriginal")

    def test_resumable_drive_upload_handles_308_and_429_retry(self):
        self.assertEqual(gdm.MAX_DRIVE_UPLOAD_BYTES, 250 * 1024 * 1024)
        self.assertEqual(gdm.RESUMABLE_CHUNK_BYTES % (256 * 1024), 0)
        with tempfile.TemporaryDirectory() as td:
            fp = Path(td) / "big.pdf"
            fp.write_bytes(b"%PDF-1.4\n" + b"X" * (2 * 1024 * 1024 + 500))
            calls = []

            class _FakeResp:
                def __init__(self, body=b"{}", headers=None):
                    self._b = body
                    self.headers = headers or {}
                def read(self):
                    return self._b
                def __enter__(self):
                    return self
                def __exit__(self, *a):
                    return False

            def _fake_urlopen(req, timeout=30):
                cr = req.headers.get("Content-range") or req.headers.get("Content-Range") or ""
                calls.append((req.method, cr))
                if req.method == "POST":
                    return _FakeResp(headers={"Location": "https://www.googleapis.com/upload/drive/v3/files?upload_id=abc"})
                if cr == "bytes */" + str(fp.stat().st_size):
                    raise urllib.error.HTTPError(req.full_url, 308, "Resume", {"Range": f"bytes=0-{2*1024*1024 - 1}"}, io.BytesIO(b""))
                if len(calls) == 2:
                    raise urllib.error.HTTPError(req.full_url, 429, "Rate", {}, io.BytesIO(b""))
                return _FakeResp(body=json.dumps({"id": "DrvBig123456", "size": str(fp.stat().st_size)}).encode("utf-8"))

            with mock.patch.object(gdm.urllib.request, "urlopen", side_effect=_fake_urlopen), \
                 mock.patch.object(gdm.time, "sleep", return_value=None):
                out = gdm._upload_resumable("tok", fp, {"name": "big.pdf"}, "application/pdf", fp.stat().st_size)
            self.assertEqual(out["id"], "DrvBig123456")
            self.assertTrue(any(c[1].startswith("bytes */") for c in calls))


if __name__ == "__main__":
    unittest.main()
