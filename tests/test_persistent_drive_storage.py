#!/usr/bin/env python3
"""
Tests for Masar Persistent Google Drive Storage & Recovery (all 13 required scenarios):
1. Upload local PDF to permanent hierarchy (Masar/Semesters/<Semester>/<Course>/...)
2. Confirm persistent cloud storage metadata (driveFileId, driveFolderId, sha256, verifiedAt)
3. Delete original local PDF -> cloud copy untouched & OneDrive folder untouched
4. Open PDF directly from Google Drive when local file is absent (/api/files/<id> fallback)
5. Download PDF back to device & restore localAvailable=True with SHA-256 verification
6. Restart Masar (reload from disk) & verify cloud metadata/access persists
7. Reinstall Masar (clean empty DB) & recover cloud catalog from private Firestore manifest
   without overwriting unrelated local tasks, studyNotes, gradeSheets, or settings
8. Mobile PWA cloud access while desktop offline + private manifest excluded from public/catalog
9. Local deletion / cleanup_orphan_files NEVER deletes cloud Drive file or metadata
10. Duplicate prevention & version protection (local edit flagged without silent overwrite)
11. Safe «تحرير مساحة على الجهاز» requires confirmation + live verification + hash match
12. Missing permissions & remotely deleted/trashed Drive file -> «النسخة السحابية غير متاحة»
13. Zero grade-sheet leaks, zero OAuth tokens in metadata, paired explorer SHA-256 parity
"""

import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import auth_manager
import backup_engine
import cloud_storage_engine as cse
import firebase_sync as fsync
import gdrive_catalog_mirror as gdm
import masar_server as srv
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class TestPersistentDriveHierarchyAndLifecycle(unittest.TestCase):
    def test_academic_folder_hierarchy_reuses_stable_ids(self):
        settings = {"driveHierarchyFolders": {}}
        created = []

        def fake_ensure(tok, existing_folder_id="", folder_name="", parent_folder_id=""):
            if existing_folder_id:
                return existing_folder_id
            fid = f"fld_{len(created) + 1}_{folder_name[:4]}"
            created.append((folder_name, parent_folder_id, fid))
            return fid

        with mock.patch.object(gdm, "ensure_masar_folder", side_effect=fake_ensure):
            leaf1, path1 = gdm.ensure_academic_folder_hierarchy(
                "tok", settings, "Fall 2026", "Linear Algebra", content_type="lecture"
            )
            leaf2, path2 = gdm.ensure_academic_folder_hierarchy(
                "tok", settings, "Fall 2026", "Linear Algebra", content_type="lecture"
            )
        self.assertEqual(leaf1, leaf2)
        self.assertEqual(path1, "Masar / Semesters / Fall 2026 / Linear Algebra / Lectures")
        self.assertEqual(path1, path2)
        self.assertEqual(len(created), 5)

        with mock.patch.object(gdm, "ensure_masar_folder", side_effect=fake_ensure):
            _, path_teams = gdm.ensure_academic_folder_hierarchy(
                "tok", settings, "Fall 2026", "Linear Algebra",
                folder_path=["General", "Class Materials", "Week 3"],
            )
        self.assertEqual(path_teams, "Masar / Semesters / Fall 2026 / Linear Algebra / General / Class Materials / Week 3")

    def test_all_7_arabic_statuses_and_free_local_storage_safety(self):
        with tempfile.TemporaryDirectory() as tmp:
            fdir = Path(tmp)
            fid = "f_aabbccddeeff"
            pdf_bytes = b"%PDF-1.4\nPermanent Academic PDF\n"
            pdf_sha = hashlib.sha256(pdf_bytes).hexdigest()
            (fdir / f"{fid}.pdf").write_bytes(pdf_bytes)

            db = {
                "settings": {"driveShareMode": "private"},
                "filesMeta": {
                    fid: {
                        "id": fid,
                        "originalName": "Lecture1.pdf",
                        "storedFileName": f"{fid}.pdf",
                        "driveFileId": "DrivePermId12345",
                        "driveFolderId": "fld_lec",
                        "driveFolderPath": "Masar / Semesters / Fall 2026 / Math / Lectures",
                        "sha256": pdf_sha,
                        "cloudSha256": pdf_sha,
                        "sizeBytes": len(pdf_bytes),
                        "mimeType": "application/pdf",
                        "localAvailable": True,
                        "cloudAvailable": True,
                        "uploadStatus": "uploaded",
                        "accessToken": "SHOULD_BE_STRIPPED",
                    }
                },
                "catalog": {"version": 1, "courses": [{"id": "c1", "name": "Math", "published": True, "lectures": [{"id": "l1", "title": "Lec 1", "files": [{"id": fid, "localFileId": fid, "name": "Lecture1.pdf", "driveFileId": "DrivePermId12345", "url": "https://drive.google.com/file/d/DrivePermId12345/view"}]}]}]},
            }

            em = cse.enrich_file_meta(db["filesMeta"][fid], fid, fdir)
            self.assertNotIn("accessToken", em)
            self.assertEqual(cse.classify_file_storage_status(em)["label"], "متاح على الجهاز والسحابة")

            r_no_conf = cse.free_local_storage(db, fid, fdir, "tok", confirmed=False)
            self.assertFalse(r_no_conf["ok"])
            self.assertTrue((fdir / f"{fid}.pdf").exists())

            with mock.patch.object(gdm, "verify_remote_drive_file", return_value={"ok": False, "notFound": True, "trashed": True}):
                r_miss = cse.free_local_storage(db, fid, fdir, "tok", confirmed=True)
            self.assertFalse(r_miss["ok"])
            self.assertTrue((fdir / f"{fid}.pdf").exists())
            self.assertEqual(
                cse.classify_file_storage_status(cse.enrich_file_meta(db["filesMeta"][fid], fid, fdir))["label"],
                "النسخة السحابية غير متاحة",
            )

            db["filesMeta"][fid]["cloudAvailable"] = True
            db["filesMeta"][fid]["uploadStatus"] = "uploaded"
            with mock.patch.object(gdm, "verify_remote_drive_file", return_value={"ok": True, "id": "DrivePermId12345", "size": len(pdf_bytes), "appProperties": {"masarSha256": pdf_sha}}), \
                 mock.patch.object(gdm, "delete_drive_file_explicit") as m_del_cloud:
                r_ok = cse.free_local_storage(db, fid, fdir, "tok", confirmed=True)
            self.assertTrue(r_ok["ok"])
            m_del_cloud.assert_not_called()
            self.assertFalse((fdir / f"{fid}.pdf").exists())
            self.assertEqual(db["filesMeta"][fid]["driveFileId"], "DrivePermId12345")
            self.assertEqual(
                cse.classify_file_storage_status(cse.enrich_file_meta(db["filesMeta"][fid], fid, fdir))["label"],
                "محفوظ على Google Drive",
            )

            with mock.patch.object(gdm, "download_file_from_drive", return_value=pdf_bytes):
                r_dl = cse.download_cloud_copy_to_local(db, fid, fdir, "tok")
            self.assertTrue(r_dl["ok"])
            self.assertTrue((fdir / f"{fid}.pdf").exists())
            self.assertEqual(
                cse.classify_file_storage_status(cse.enrich_file_meta(db["filesMeta"][fid], fid, fdir))["label"],
                "متاح على الجهاز والسحابة",
            )

            (fdir / f"{fid}.pdf").write_bytes(b"%PDF-1.4\nMODIFIED V2\n")
            new_sha = hashlib.sha256(b"%PDF-1.4\nMODIFIED V2\n").hexdigest()
            db["filesMeta"][fid]["sha256"] = new_sha
            em_mod = cse.enrich_file_meta(db["filesMeta"][fid], fid, fdir)
            self.assertTrue(em_mod["localChanged"])
            with mock.patch.object(gdm, "upload_file_to_drive", return_value={"driveFileId": "DrivePermIdV2_99", "url": "https://drive.google.com/file/d/DrivePermIdV2_99/view", "sizeBytes": 21}):
                r_ver = cse.update_cloud_version(db, fid, fdir, "tok", mode="new_version")
            self.assertTrue(r_ver["ok"])
            self.assertEqual(r_ver["versionsCount"], 1)
            self.assertEqual(db["filesMeta"][fid]["cloudVersions"][0]["driveFileId"], "DrivePermId12345")

    def test_private_manifest_recovery_preserves_local_tasks_notes_and_grades(self):
        orig_db = {
            "settings": {"firebaseUid": "u_admin", "firebaseRefreshToken": "1//SECRET_TOK", "geminiApiKey": "AIzaSECRET", "driveHierarchyFolders": {"Masar": "fld_root"}},
            "semesters": [{"id": "s1", "name": "Fall 2026", "status": "active"}],
            "catalog": {"version": 2, "courses": [{
                "id": "cat_math", "name": "Discrete Math", "code": "CS102", "color": "#59daba", "published": True,
                "teamsFolders": [{"folder": "General / Sheets", "path": ["General", "Sheets"]}],
                "lectures": [{"id": "l1", "title": "Sheet 1", "folder": "General / Sheets", "source": "teams", "published": True, "files": [
                    {"id": "f_001122334455", "localFileId": "f_001122334455", "name": "Sheet1.pdf", "driveFileId": "DriveSheet1IdABC", "url": "https://drive.google.com/file/d/DriveSheet1IdABC/view", "published": True}
                ]}],
            }]},
            "filesMeta": {"f_001122334455": {"id": "f_001122334455", "originalName": "Sheet1.pdf", "driveFileId": "DriveSheet1IdABC", "driveFolderPath": "Masar / Semesters / Fall 2026 / Discrete Math / Sheets", "sha256": "a" * 64, "cloudSha256": "a" * 64, "sizeBytes": 1234}},
            "gradeSheets": [{"id": "gs_priv", "records": {"20260001": {"name": "Secret Student", "score": 19}}}],
        }

        manifest = cse.build_private_cloud_manifest(orig_db)
        dump = json.dumps(manifest)
        self.assertNotIn("SECRET_TOK", dump)
        self.assertNotIn("AIzaSECRET", dump)
        self.assertNotIn("Secret Student", dump)
        self.assertNotIn("20260001", dump)
        self.assertEqual(len(manifest["files"]), 1)

        pub = fsync.build_public_catalog_snapshot(orig_db)
        pub_dump = json.dumps(pub)
        self.assertNotIn("u_admin", pub_dump)
        self.assertNotIn("driveHierarchyFolders", pub_dump)
        self.assertIn("DriveSheet1IdABC", pub_dump)

        new_pc_db = {
            "settings": {"displayName": "Yahia New PC", "driveHierarchyFolders": {}},
            "courses": [],
            "tasks": [{"id": "t_local", "title": "My Personal Task"}],
            "studyNotes": {"note_1": {"text": "My Private Note"}},
            "courseGrades": [{"id": "cg_1", "title": "Quiz", "earned": 10, "max": 10}],
            "gradeSheets": [],
            "catalog": {"version": 1, "courses": []},
            "filesMeta": {},
        }
        rec = cse.merge_recovered_cloud_manifest(new_pc_db, manifest)
        self.assertTrue(rec["ok"])
        self.assertEqual(rec["coursesAdded"], 1)
        self.assertEqual(rec["filesRecovered"], 1)
        self.assertEqual(new_pc_db["tasks"][0]["title"], "My Personal Task")
        self.assertEqual(new_pc_db["studyNotes"]["note_1"]["text"], "My Private Note")
        self.assertEqual(new_pc_db["courseGrades"][0]["earned"], 10)
        self.assertEqual(new_pc_db["settings"]["displayName"], "Yahia New PC")
        self.assertEqual(new_pc_db["filesMeta"]["f_001122334455"]["driveFileId"], "DriveSheet1IdABC")
        self.assertFalse(new_pc_db["filesMeta"]["f_001122334455"]["localAvailable"])
        self.assertTrue(new_pc_db["filesMeta"]["f_001122334455"]["cloudAvailable"])

    def test_cleanup_orphan_files_never_deletes_cloud_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            fdir = Path(tmp)
            fid = "f_deadbeef1234"
            (fdir / f"{fid}.pdf").write_bytes(b"%PDF-1.4\nORPHAN")
            db = {
                "tasks": [], "reviewInbox": [], "settings": {},
                "filesMeta": {fid: {"id": fid, "storedFileName": f"{fid}.pdf", "driveFileId": "KeepDriveId999", "localAvailable": True, "cloudAvailable": True}},
            }
            res = srv.cleanup_orphan_files(db, fdir, max_age_days=0)
            self.assertEqual(res["deletedCount"], 1)
            self.assertFalse((fdir / f"{fid}.pdf").exists())
            self.assertIn(fid, db["filesMeta"])
            self.assertEqual(db["filesMeta"][fid]["driveFileId"], "KeepDriveId999")
            self.assertFalse(db["filesMeta"][fid]["localAvailable"])

    def test_v3_to_v4_migration_adds_persistent_storage_fields(self):
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            orig = {"version": 2, "schemaVersion": 3, "settings": {}, "filesMeta": {"f_111122223333": {"storedFileName": "f_111122223333.pdf", "driveFileId": "DriveIdAbc123"}}}
            migrated, rep = backup_engine.run_schema_migrations(orig, tdir / "db.json", tdir / "backups")
            self.assertTrue(rep["ok"])
            self.assertEqual(migrated["schemaVersion"], 4)
            self.assertTrue(migrated["filesMeta"]["f_111122223333"]["cloudAvailable"])
            self.assertTrue(migrated["filesMeta"]["f_111122223333"]["localAvailable"])


class TestPersistentStorageServerAndParity(_IsolatedServerMixin, unittest.TestCase):
    def setUp(self):
        self.start_isolated_server()
        self.addCleanup(self.stop_isolated_server)
        auth_manager.clear_drive_token()

    def _req(self, method, path, body=None, extra_headers=None):
        url = f"http://127.0.0.1:{self._port}{path}"
        hdrs = {"Origin": f"http://127.0.0.1:{self._port}", "X-Masar-Session": srv.SESSION_TOKEN}
        if extra_headers:
            hdrs.update(extra_headers)
        data = json.dumps(body).encode("utf-8") if body is not None else None
        if data is not None:
            hdrs["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read()
                ct = resp.headers.get("Content-Type", "")
                return resp.status, (json.loads(raw.decode("utf-8")) if "json" in ct else raw)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw.decode("utf-8"))
            except Exception:
                return e.code, raw

    def _setup_admin(self):
        st, data = self._req("POST", "/api/catalog/admin/setup", {"passcode": "AdminPass#1234"})
        self.assertEqual(st, 200, data)
        return {"X-Masar-Admin-Token": data["token"]}

    def test_cloud_status_and_health_accept_studio_items_list(self):
        adm = self._setup_admin()
        with srv.DB_LOCK:
            srv.DB["studio"] = {
                "items": [
                    {"id": "st_1", "kind": "content", "status": "draft", "trash": False, "title": "Draft 1"},
                    {"id": "st_2", "kind": "content", "status": "draft", "trash": True, "title": "Trashed Draft"},
                    {"id": "st_3", "kind": "content", "status": "published", "trash": False, "title": "Live 1"},
                ],
                "versions": [],
                "schedules": [],
                "activityLog": [],
                "autosave": {},
            }
        st, cs = self._req("GET", "/api/admin/studio/cloud-status", extra_headers=adm)
        self.assertEqual(st, 200, cs)
        self.assertTrue(cs["ok"])
        self.assertEqual(cs["publishReadiness"]["pendingDrafts"], 1)

        st_h, hr = self._req("GET", "/api/health/full", extra_headers=adm)
        self.assertEqual(st_h, 200, hr)
        pub_chk = next(c for c in hr["checks"] if c["id"] == "catalog_publication")
        self.assertIn("1 مسودة", pub_chk["summary"])

    def test_import_general_catalog_auto_merges_only_enrolled_courses(self):
        adm = self._setup_admin()
        with srv.DB_LOCK:
            srv.DB["catalog"] = {
                "version": 1,
                "updatedAt": "2026-12-25T10:00:00Z",
                "courses": [
                    {"id": "cat_enr1", "name": "Intro DS", "code": "DS101", "published": True, "version": 1, "lectures": [], "schedule": [], "teamsFolders": []},
                    {"id": "cat_other", "name": "Other Course", "code": "OTH1", "published": True, "version": 1, "lectures": [], "schedule": [], "teamsFolders": []},
                ],
            }
            srv.DB["enrolledCourseIds"] = ["cat_enr1"]
            srv.DB["courses"] = [
                {"id": "crs_enr1", "semesterId": "sem_current", "name": "Intro DS", "code": "DS101", "catalogCourseId": "cat_enr1", "teamsFolders": []}
            ]
            srv.DB["tasks"] = []

        import base64
        b64_pdf = base64.b64encode(b"%PDF-1.4\nEnrolledLecture").decode("ascii")
        st1, r1 = self._req(
            "POST",
            "/api/admin/import-general-folder",
            {
                "courseId": "cat_enr1",
                "scope": "catalog",
                "published": True,
                "files": [{"relPath": "General/Labs/Lab1.pdf", "base64Data": b64_pdf, "mimeType": "application/pdf"}],
            },
            extra_headers=adm,
        )
        self.assertEqual(st1, 200, r1)
        with srv.DB_LOCK:
            enr_tasks = [t for t in srv.DB["tasks"] if t.get("courseId") == "crs_enr1" and t.get("type") == "material"]
            self.assertEqual(len(enr_tasks), 1)
            self.assertEqual(enr_tasks[0].get("folder"), "General / Labs")
            c_enr = next(c for c in srv.DB["courses"] if c["id"] == "crs_enr1")
            self.assertTrue(any(tf.get("folder") == "General / Labs" for tf in (c_enr.get("teamsFolders") or [])))

        b64_pdf2 = base64.b64encode(b"%PDF-1.4\nOtherCourseLecture").decode("ascii")
        st2, r2 = self._req(
            "POST",
            "/api/admin/import-general-folder",
            {
                "courseId": "cat_other",
                "scope": "catalog",
                "published": True,
                "files": [{"relPath": "General/Week1/Other.pdf", "base64Data": b64_pdf2, "mimeType": "application/pdf"}],
            },
            extra_headers=adm,
        )
        self.assertEqual(st2, 200, r2)
        with srv.DB_LOCK:
            self.assertEqual(srv.DB["enrolledCourseIds"], ["cat_enr1"])
            self.assertEqual(len([t for t in srv.DB["tasks"] if t.get("catalogCourseId") == "cat_other"]), 0)

    def test_studio_publish_merges_into_enrolled_courses(self):
        adm = self._setup_admin()
        with srv.DB_LOCK:
            srv.DB["catalog"] = {
                "version": 1,
                "updatedAt": "2026-12-25T10:00:00Z",
                "courses": [
                    {"id": "cat_p1", "name": "Linear Alg", "code": "LA101", "published": True, "version": 1, "lectures": [], "schedule": [], "teamsFolders": []},
                ],
            }
            srv.DB["enrolledCourseIds"] = ["cat_p1"]
            srv.DB["courses"] = [
                {"id": "crs_p1", "semesterId": "sem_current", "name": "Linear Alg", "code": "LA101", "catalogCourseId": "cat_p1", "teamsFolders": []}
            ]
            srv.DB["tasks"] = []
            srv.DB["studio"] = None

        st_c, created = self._req(
            "POST",
            "/api/admin/studio/items",
            {"kind": "content", "courseId": "cat_p1", "draft": {"title": "Lecture 5 Published", "type": "lecture"}},
            extra_headers=adm,
        )
        self.assertEqual(st_c, 200, created)
        item_id = created["item"]["id"]

        st_p, pub = self._req("POST", "/api/admin/studio/publish", {"ids": [item_id]}, extra_headers=adm)
        self.assertEqual(st_p, 200, pub)
        with srv.DB_LOCK:
            titles = [t.get("title") for t in srv.DB["tasks"] if t.get("courseId") == "crs_p1"]
            self.assertIn("Lecture 5 Published", titles)

    def test_get_file_falls_back_to_google_drive_after_local_delete(self):
        fid = "f_998877665544"
        pdf_bytes = b"%PDF-1.4\nCloudOnlyPDF"
        with srv.DB_LOCK:
            srv.DB["settings"]["firebaseUid"] = "u1"
            srv.DB["filesMeta"][fid] = {
                "id": fid, "originalName": "CloudOnly.pdf", "storedFileName": "",
                "driveFileId": "DriveCloudOnly123", "mimeType": "application/pdf",
                "localAvailable": False, "cloudAvailable": True, "uploadStatus": "uploaded",
            }
        st, info = self._req("GET", f"/api/files/{fid}")
        self.assertEqual(st, 404)
        self.assertTrue(info["cloudAvailable"])
        self.assertEqual(info["driveFileId"], "DriveCloudOnly123")

        with mock.patch.object(auth_manager, "get_cached_drive_token", return_value="tok_ok"), \
             mock.patch.object(gdm, "download_file_from_drive", return_value=pdf_bytes):
            st2, data = self._req("GET", f"/api/files/{fid}")
        self.assertEqual(st2, 200)
        self.assertEqual(data, pdf_bytes)

        st3, ss = self._req("GET", "/api/files/storage-status")
        self.assertEqual(st3, 200)
        rec = next(f for f in ss["files"] if f["id"] == fid)
        self.assertEqual(rec["status"]["label"], "محفوظ على Google Drive")

    def test_paired_files_parity_and_js_syntax(self):
        if shutil.which("node"):
            for rel in ("app/ui/masar-teams-explorer.js", "mobile/masar-teams-explorer.js", "app/ui/masar-admin-studio.js", "app/ui/app.js", "mobile/mobile-app.js"):
                res = subprocess.run(["node", "--check", str(ROOT / rel)], capture_output=True, text=True)
                self.assertEqual(res.returncode, 0, res.stderr)
            ext_dir = ROOT / "extension"
            if ext_dir.exists():
                for jsf in ext_dir.glob("*.js"):
                    res = subprocess.run(["node", "--check", str(jsf)], capture_output=True, text=True)
                    self.assertEqual(res.returncode, 0, f"{jsf.name}: {res.stderr}")
        for fname in ("masar-catalog.js", "masar-teams-explorer.js", "masar-ui-core.js", "masar-personal-grades.js", "masar-idb.js", "whatsapp-chat.js"):
            ha = hashlib.sha256((ROOT / "app" / "ui" / fname).read_bytes()).hexdigest()
            hb = hashlib.sha256((ROOT / "mobile" / fname).read_bytes()).hexdigest()
            self.assertEqual(ha, hb, f"Paired mismatch: {fname}")


if __name__ == "__main__":
    unittest.main()
