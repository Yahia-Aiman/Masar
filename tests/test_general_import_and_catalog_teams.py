#!/usr/bin/env python3
"""Tests for:
1. Lossless Teams folder hierarchy & file metadata across catalog publish, normalize, public snapshot, and unenroll/re-enroll
2. Admin General ZIP & Folder importer (nested/empty folders, Zip-Slip, junk skipping, SHA-256 dedup, Student Mode isolation)
3. Admin Studio cloud-status telemetry & sync-public auth boundaries
4. Upgraded Google Drive mirror (per-course subfolders, PDF + PPTX, preserves localFileId, sets driveFileId)
5. Personal grades course resolution from catalog.courses after removing from personal courses
6. Node VM checks for mobile Drive/SharePoint/cloud preview & catalog merge + paired JS SHA-256 parity
"""

import base64
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import admin_studio_engine as studio
import catalog_engine
import firebase_sync as fsync
import gdrive_catalog_mirror as gdm
import masar_server as srv
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class TestLosslessTeamsCatalogRoundTrip(unittest.TestCase):
    def test_publish_normalize_snapshot_unenroll_reenroll_preserves_teams_metadata(self):
        local_db = {
            "semesters": [{"id": "s1", "name": "Fall 2026"}],
            "activeSemesterId": "s1",
            "courses": [
                {
                    "id": "c_lin",
                    "semesterId": "s1",
                    "name": "Linear Algebra",
                    "code": "MAT101",
                    "color": "#5b6bf0",
                    "teamsFolders": [
                        "General",
                        "General / Class Materials",
                        "General / Class Materials / Week 3",
                        "General / Empty Notes",
                    ],
                }
            ],
            "tasks": [
                {
                    "id": "t_lec1",
                    "courseId": "c_lin",
                    "semesterId": "s1",
                    "type": "material",
                    "source": "teams",
                    "sourceType": "teams",
                    "folder": "General / Class Materials / Week 3",
                    "folderPath": ["General", "Class Materials", "Week 3"],
                    "title": "Lecture 3 — Eigenvalues",
                    "modifiedAt": "2026-12-10",
                    "modifiedBy": "Dr. Ahmed",
                    "attachments": [
                        {
                            "id": "att_1",
                            "name": "Lecture3.pdf",
                            "localFileId": "f_a1b2c3d4e5f6",
                            "originalUrl": "https://example.sharepoint.com/Lecture3.pdf",
                            "mimeType": "application/pdf",
                            "sizeBytes": 4200,
                            "folderPath": ["General", "Class Materials", "Week 3"],
                            "modifiedAt": "2026-12-10",
                            "modifiedBy": "Dr. Ahmed",
                            "fileType": "pdf",
                            "source": "teams",
                        }
                    ],
                }
            ],
            "filesMeta": {
                "f_a1b2c3d4e5f6": {
                    "id": "f_a1b2c3d4e5f6",
                    "originalName": "Lecture3.pdf",
                    "mimeType": "application/pdf",
                    "sizeBytes": 4200,
                }
            },
            "catalog": catalog_engine.default_catalog(),
            "enrolledCourseIds": [],
        }

        pub = catalog_engine.publish_local_courses_to_catalog(local_db, ["c_lin"])
        self.assertEqual(pub.get("coursesCreated"), 1, pub)
        self.assertEqual(pub.get("lecturesAdded"), 1, pub)

        cat = catalog_engine.normalize_catalog(local_db["catalog"])
        self.assertEqual(len(cat["courses"]), 1)
        cat_c = cat["courses"][0]
        tf_names = [tf["folder"] for tf in (cat_c.get("teamsFolders") or [])]
        self.assertIn("General / Empty Notes", tf_names)
        self.assertIn("General / Class Materials / Week 3", tf_names)

        lecs = cat_c.get("lectures") or []
        self.assertEqual(len(lecs), 1)
        lec = lecs[0]
        self.assertEqual(lec.get("source"), "teams")
        self.assertEqual(lec.get("folder"), "General / Class Materials / Week 3")
        self.assertEqual(lec.get("folderPath"), ["General", "Class Materials", "Week 3"])
        self.assertEqual(lec.get("modifiedBy"), "Dr. Ahmed")
        fobj = lec["files"][0]
        self.assertEqual(fobj.get("localFileId"), "f_a1b2c3d4e5f6")
        self.assertEqual(fobj.get("fileType"), "pdf")
        self.assertEqual(fobj.get("folder"), "General / Class Materials / Week 3")
        self.assertEqual(fobj.get("folderPath"), ["General", "Class Materials", "Week 3"])

        # Simulate Drive mirror upgrade on catalog file
        fobj["driveFileId"] = "1DriveFileIdAbcDEF123"
        fobj["url"] = "https://drive.google.com/file/d/1DriveFileIdAbcDEF123/view"

        # Public snapshot strips localFileId but keeps Teams metadata & driveFileId
        snap = fsync.build_public_catalog_snapshot({"catalog": cat})
        snap_c = snap["courses"][0]
        snap_tf_names = [tf["folder"] for tf in (snap_c.get("teamsFolders") or [])]
        self.assertIn("General / Empty Notes", snap_tf_names)
        snap_f = snap_c["lectures"][0]["files"][0]
        self.assertNotIn("localFileId", snap_f)
        self.assertEqual(snap_f.get("driveFileId"), "1DriveFileIdAbcDEF123")
        self.assertEqual(snap_f.get("folder"), "General / Class Materials / Week 3")
        self.assertEqual(snap_f.get("folderPath"), ["General", "Class Materials", "Week 3"])
        self.assertEqual(snap_f.get("source"), "teams")

        # Student merges, unenrolls (removes course & tasks), and re-enrolls
        student_db = {
            "semesters": [{"id": "s1", "name": "Fall 2026"}],
            "activeSemesterId": "s1",
            "courses": [],
            "tasks": [],
            "catalog": snap,
            "enrolledCourseIds": [],
        }
        cid = snap_c["id"]
        catalog_engine.merge_catalog_into_user_state(student_db, snap, [cid])
        self.assertEqual(len(student_db["courses"]), 1)
        st_tf_names = [tf["folder"] for tf in (student_db["courses"][0].get("teamsFolders") or [])]
        self.assertIn("General / Empty Notes", st_tf_names)
        self.assertEqual(len(student_db["tasks"]), 1)
        self.assertEqual(student_db["tasks"][0].get("source"), "teams")
        self.assertEqual(student_db["tasks"][0].get("folder"), "General / Class Materials / Week 3")
        self.assertEqual(student_db["tasks"][0].get("folderPath"), ["General", "Class Materials", "Week 3"])
        self.assertEqual(student_db["tasks"][0]["attachments"][0].get("driveFileId"), "1DriveFileIdAbcDEF123")

        # Re-merging should not duplicate attachments
        catalog_engine.merge_catalog_into_user_state(student_db, snap, [cid])
        self.assertEqual(len(student_db["tasks"]), 1)
        self.assertEqual(len(student_db["tasks"][0]["attachments"]), 1)

        # Unenroll then re-enroll restores full Teams view
        student_db["courses"] = []
        student_db["tasks"] = []
        catalog_engine.merge_catalog_into_user_state(student_db, snap, [cid])
        self.assertEqual(len(student_db["courses"]), 1)
        st_tf_names2 = [tf["folder"] for tf in (student_db["courses"][0].get("teamsFolders") or [])]
        self.assertIn("General / Class Materials / Week 3", st_tf_names2)
        self.assertEqual(len(student_db["tasks"]), 1)
        self.assertEqual(student_db["tasks"][0]["attachments"][0].get("fileType"), "pdf")

    def test_public_snapshot_marks_unmirrored_local_files_pending(self):
        cat = catalog_engine.normalize_catalog(
            {
                "version": 2,
                "courses": [
                    {
                        "id": "cat_1",
                        "name": "Discrete Math",
                        "published": True,
                        "lectures": [
                            {
                                "id": "lec_1",
                                "title": "Lec 1",
                                "source": "teams",
                                "folderPath": "General",
                                "files": [
                                    {
                                        "id": "f_1",
                                        "name": "Lec1.pdf",
                                        "url": "/api/files/f_001122334455",
                                        "localFileId": "f_001122334455",
                                        "mimeType": "application/pdf",
                                        "source": "teams",
                                    }
                                ],
                            }
                        ],
                    }
                ],
            }
        )
        snap = fsync.build_public_catalog_snapshot({"catalog": cat})
        sf = snap["courses"][0]["lectures"][0]["files"][0]
        self.assertEqual(sf.get("url"), "")
        self.assertTrue(sf.get("pendingDriveUpload"))
        self.assertNotIn("localFileId", sf)

    def test_grades_payload_resolves_course_info_from_catalog(self):
        db = {
            "courses": [],
            "gradeSheets": [
                {
                    "id": "gs_1",
                    "courseId": "cat_math",
                    "courseName": "",
                    "assessmentName": "Quiz 1",
                    "maxScore": 10,
                    "published": True,
                    "records": {
                        "20260001": {"name": "Student One", "score": 9.5, "status": "graded"}
                    },
                }
            ],
            "catalog": {
                "version": 1,
                "courses": [
                    {"id": "cat_math", "name": "Linear Algebra", "code": "MAT101", "color": "#22aa88", "published": True}
                ],
            },
        }
        payloads = fsync.build_per_student_grade_payloads(db)
        self.assertIn("20260001", payloads)
        course_row = payloads["20260001"]["courses"][0]
        self.assertEqual(course_row["courseName"], "Linear Algebra")
        self.assertEqual(course_row["color"], "#22aa88")


class TestGDriveMirrorSubfolders(unittest.TestCase):
    def test_mirrors_pdf_and_pptx_into_per_course_subfolders_keeping_local_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            files_dir = Path(tmp)
            pdf_fid = "f_111122223333"
            ppt_fid = "f_444455556666"
            pdf_bytes = b"%PDF-1.4\nhello world\n"
            pptx_bytes = b"PK\x03\x04fake-pptx-content"
            (files_dir / f"{pdf_fid}.pdf").write_bytes(pdf_bytes)
            (files_dir / f"{ppt_fid}.pptx").write_bytes(pptx_bytes)

            db = {
                "settings": {"driveCatalogFileMap": {}, "driveCatalogCourseFolders": {}},
                "filesMeta": {
                    pdf_fid: {"id": pdf_fid, "name": "Lec1.pdf", "storedFileName": f"{pdf_fid}.pdf", "mimeType": "application/pdf", "sizeBytes": len(pdf_bytes)},
                    ppt_fid: {"id": ppt_fid, "name": "Slides.pptx", "storedFileName": f"{ppt_fid}.pptx", "mimeType": "application/vnd.openxmlformats-officedocument.presentationml.presentation", "sizeBytes": len(pptx_bytes)},
                },
                "catalog": {
                    "version": 1,
                    "courses": [
                        {
                            "id": "cat_ds",
                            "name": "Intro to Data Science",
                            "published": True,
                            "lectures": [
                                {
                                    "id": "l1",
                                    "title": "Week 1",
                                    "published": True,
                                    "files": [
                                        {
                                            "id": "cf_1",
                                            "name": "Lec1.pdf",
                                            "url": f"/api/files/{pdf_fid}",
                                            "localFileId": pdf_fid,
                                            "mimeType": "application/pdf",
                                            "pendingDriveUpload": True,
                                            "published": True,
                                        },
                                        {
                                            "id": "cf_2",
                                            "name": "Slides.pptx",
                                            "url": f"/api/files/{ppt_fid}",
                                            "localFileId": ppt_fid,
                                            "mimeType": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                                            "pendingDriveUpload": True,
                                            "published": True,
                                        },
                                    ],
                                }
                            ],
                        }
                    ],
                },
            }

            created_folders = []
            uploaded_files = []

            def fake_ensure_folder(tok, existing_folder_id="", folder_name="", parent_folder_id=""):
                fid = f"fld_{len(created_folders) + 1}_{folder_name[:6]}"
                created_folders.append((folder_name, parent_folder_id, fid))
                return fid

            def fake_upload(tok, fp, file_name, folder_id="", mime_type="application/pdf"):
                did = f"DriveId{len(uploaded_files) + 1}abcdef1234"
                uploaded_files.append((file_name, mime_type, folder_id, did))
                return {
                    "driveFileId": did,
                    "url": f"https://drive.google.com/file/d/{did}/view",
                    "sizeBytes": fp.stat().st_size,
                }

            with mock.patch.object(gdm, "ensure_masar_folder", side_effect=fake_ensure_folder), mock.patch.object(
                gdm, "upload_file_to_drive", side_effect=fake_upload
            ):
                res = gdm.mirror_local_catalog_files_to_drive(db, "fake-token", files_dir)

            self.assertTrue(res["ok"], res)
            self.assertEqual(res["uploaded"], 2)
            self.assertEqual(res["failed"], 0)
            self.assertEqual(len(created_folders), 2)
            self.assertEqual(created_folders[1][1], created_folders[0][2])
            self.assertEqual(db["settings"]["driveCatalogCourseFolders"]["cat_ds"], created_folders[1][2])
            for fobj in db["catalog"]["courses"][0]["lectures"][0]["files"]:
                self.assertTrue(fobj.get("driveFileId"))
                self.assertTrue(fobj.get("localFileId"))
                self.assertNotIn("pendingDriveUpload", fobj)
                self.assertIn("drive.google.com/file/d/", fobj.get("url") or "")

            status = gdm.compute_catalog_drive_status(db)
            self.assertEqual(status["totalFiles"], 2)
            self.assertEqual(status["driveReadyCount"], 2)
            self.assertEqual(status["localPendingCount"], 0)


class TestAdminStudioProjectionPreservesDriveMetadata(unittest.TestCase):
    def test_project_content_and_top_level_file_preserve_drive_fields(self):
        db = {
            "catalog": {
                "version": 1,
                "courses": [
                    {
                        "id": "cat_1",
                        "name": "Discrete",
                        "published": True,
                        "lectures": [
                            {
                                "id": "item_f1",
                                "title": "Lec1.pdf",
                                "folder": "General",
                                "files": [
                                    {
                                        "id": "item_f1",
                                        "name": "Lec1.pdf",
                                        "url": "https://drive.google.com/file/d/DriveId1234567890/view",
                                        "driveFileId": "DriveId1234567890",
                                        "localFileId": "f_local1",
                                        "folderPath": "General / Class Materials",
                                        "modifiedAt": "2026-12-01",
                                        "modifiedBy": "Prof. Ali",
                                        "fileType": "pdf",
                                        "source": "teams",
                                        "mimeType": "application/pdf",
                                    }
                                ],
                                "published": True,
                            }
                        ],
                    }
                ],
            }
        }
        item = {
            "id": "item_f1",
            "kind": "files",
            "courseId": "cat_1",
            "live": {"title": "Lec1 (Renamed).pdf", "url": "", "source": "teams", "folder": "General"},
            "deleted": False,
        }
        studio._project_item_into_catalog(db, item)
        fobj = db["catalog"]["courses"][0]["lectures"][0]["files"][0]
        self.assertEqual(fobj["name"], "Lec1 (Renamed).pdf")
        self.assertEqual(fobj["driveFileId"], "DriveId1234567890")
        self.assertEqual(fobj["localFileId"], "f_local1")
        self.assertEqual(fobj["folderPath"], "General / Class Materials")
        self.assertEqual(fobj["modifiedBy"], "Prof. Ali")
        self.assertEqual(fobj["url"], "https://drive.google.com/file/d/DriveId1234567890/view")


class TestAdminGeneralImporterAndCloudStatusServer(_IsolatedServerMixin, unittest.TestCase):
    def setUp(self):
        self.start_isolated_server()
        self.addCleanup(self.stop_isolated_server)
        with srv.DB_LOCK:
            s = srv.DB.setdefault("settings", {})
            s["adminPasscodeHash"] = catalog_engine.hash_admin_passcode("secret1234")
            srv.DB["courses"] = []
            srv.DB["tasks"] = []
            srv.DB["enrolledCourseIds"] = []
            srv.DB["catalog"] = catalog_engine.default_catalog()
        status, data = self._req("POST", "/api/catalog/admin/login", {"passcode": "secret1234"})
        self.assertEqual(status, 200, data)
        self.admin_token = data["token"]

    def _req(self, method, path, body=None, headers=None, raw_bytes=None):
        url = f"http://127.0.0.1:{self._port}{path}"
        hdrs = {
            "Origin": f"http://127.0.0.1:{self._port}",
            "X-Masar-Session": srv.SESSION_TOKEN,
        }
        data = None
        if raw_bytes is not None:
            data = raw_bytes
            hdrs["Content-Type"] = "application/zip"
        elif body is not None:
            data = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        if headers:
            hdrs.update(headers)
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", errors="replace")
            try:
                return e.code, json.loads(raw)
            except Exception:
                return e.code, {"raw": raw}

    def test_import_general_zip_preserves_hierarchy_dedups_and_isolates_student_mode(self):
        status, _ = self._req("POST", "/api/admin/import-general-zip?courseName=Linear+Algebra", raw_bytes=b"PK\x05\x06" + b"\x00" * 18)
        self.assertIn(status, (401, 403))

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("General/Class Materials/Week 1/Lecture1.pdf", b"%PDF-1.4\nLecture 1\n")
            zf.writestr("General/Class Materials/Week 1/Notes.pdf", b"%PDF-1.4\nWeek 1 Notes\n")
            zf.writestr("General/Class Materials/Week 2/Notes.pdf", b"%PDF-1.4\nWeek 2 Notes\n")
            zf.writestr("General/Class Materials/Slides.pptx", b"PK\x03\x04slides-data")
            zf.writestr("General/Empty Recordings/", b"")
            zf.writestr("General/.DS_Store", b"junk")
            zf.writestr("General/notes.exe", b"blocked")
            zf.writestr("__MACOSX/General/._Lecture1.pdf", b"mac-junk")
            zf.writestr("../evil.pdf", b"%PDF-1.4\ntraversal\n")
        zip_bytes = buf.getvalue()

        qs = urllib.parse.urlencode({"courseName": "Linear Algebra"})
        status, res = self._req(
            "POST",
            f"/api/admin/import-general-zip?{qs}",
            raw_bytes=zip_bytes,
            headers={"X-Masar-Admin-Token": self.admin_token},
        )
        self.assertEqual(status, 200, res)
        self.assertTrue(res.get("ok"), res)
        self.assertEqual(res.get("filesImported"), 4)

        # Re-importing the exact same ZIP deduplicates by (sha256, filename)
        status2, res2 = self._req(
            "POST",
            f"/api/admin/import-general-zip?{qs}",
            raw_bytes=zip_bytes,
            headers={"X-Masar-Admin-Token": self.admin_token},
        )
        self.assertEqual(status2, 200, res2)
        self.assertGreaterEqual(res2.get("filesDeduplicated", 0), 4)

        with srv.DB_LOCK:
            self.assertEqual(srv.DB["courses"], [])
            self.assertEqual(srv.DB["tasks"], [])
            self.assertEqual(srv.DB["enrolledCourseIds"], [])
            cat_c = srv.DB["catalog"]["courses"][0]
            self.assertEqual(cat_c["name"], "Linear Algebra")
            tfs_names = [tf["folder"] for tf in (cat_c.get("teamsFolders") or [])]
            self.assertIn("General / Class Materials / Week 1", tfs_names)
            self.assertIn("General / Class Materials / Week 2", tfs_names)
            self.assertIn("General / Empty Recordings", tfs_names)
            notes_folders = sorted(
                l["folder"]
                for l in cat_c["lectures"]
                if any(f["name"] == "Notes.pdf" for f in l.get("files", []))
            )
            self.assertEqual(notes_folders, ["General / Class Materials / Week 1", "General / Class Materials / Week 2"])
            all_names = [f["name"] for l in cat_c["lectures"] for f in l.get("files", [])]
            self.assertIn("Lecture1.pdf", all_names)
            self.assertIn("Slides.pptx", all_names)
            self.assertNotIn("evil.pdf", all_names)
            self.assertNotIn("notes.exe", all_names)
            self.assertNotIn(".DS_Store", all_names)

    def test_import_general_folder_local_and_browser_batch_and_system_guard(self):
        sys_dir = "C:\\Windows\\System32" if os.name == "nt" else "/etc"
        status, res = self._req(
            "POST",
            "/api/admin/import-general-folder",
            {"courseName": "Test", "folderPath": sys_dir},
            headers={"X-Masar-Admin-Token": self.admin_token},
        )
        self.assertEqual(status, 400, res)

        with tempfile.TemporaryDirectory() as tmp:
            root_dir = Path(tmp) / "General"
            sub = root_dir / "Class Materials" / "Labs"
            sub.mkdir(parents=True)
            (sub / "Lab1.pdf").write_bytes(b"%PDF-1.4\nlab one\n")
            (root_dir / "Empty Folder").mkdir()
            status, res = self._req(
                "POST",
                "/api/admin/import-general-folder",
                {"courseName": "Discrete Math", "folderPath": str(root_dir)},
                headers={"X-Masar-Admin-Token": self.admin_token},
            )
            self.assertEqual(status, 200, res)
            self.assertEqual(res.get("filesImported"), 1)

        status, res = self._req(
            "POST",
            "/api/admin/import-general-folder",
            {
                "courseName": "Discrete Math",
                "files": [
                    {
                        "relPath": "General/Sheets/Sheet1.pdf",
                        "base64Data": base64.b64encode(b"%PDF-1.4\nsheet one\n").decode("ascii"),
                        "mimeType": "application/pdf",
                        "modifiedAt": "2026-12-20",
                    }
                ],
            },
            headers={"X-Masar-Admin-Token": self.admin_token},
        )
        self.assertEqual(status, 200, res)
        self.assertEqual(res.get("filesImported"), 1)

    def test_cloud_status_returns_counts_without_leaking_students_and_sync_public_auth(self):
        with srv.DB_LOCK:
            srv.DB["gradeSheets"] = [
                {
                    "id": "gs_priv",
                    "courseId": "c1",
                    "assessmentName": "Midterm",
                    "maxScore": 20,
                    "published": True,
                    "records": {
                        "20261111": {"name": "Secret Student Name", "score": 18, "status": "graded"}
                    },
                }
            ]
        st, _ = self._req("GET", "/api/admin/studio/cloud-status")
        self.assertIn(st, (401, 403))

        st, data = self._req(
            "GET",
            "/api/admin/studio/cloud-status",
            headers={"X-Masar-Admin-Token": self.admin_token},
        )
        self.assertEqual(st, 200, data)
        self.assertTrue(data.get("ok"))
        self.assertEqual(data["grades"]["totalStudents"], 1)
        self.assertNotIn("Secret Student Name", json.dumps(data))
        self.assertNotIn("20261111", json.dumps(data))

        st, _ = self._req("POST", "/api/catalog/sync-public", {"pushLocal": True, "includeGrades": True})
        self.assertIn(st, (401, 403))


class TestMobilePreviewAndPairedParity(unittest.TestCase):
    def test_paired_ui_and_mobile_files_are_byte_identical(self):
        paired = (
            "masar-catalog.js",
            "masar-teams-explorer.js",
            "masar-ui-core.js",
            "masar-personal-grades.js",
            "masar-idb.js",
            "whatsapp-chat.js",
        )
        for fname in paired:
            a = ROOT / "app" / "ui" / fname
            b = ROOT / "mobile" / fname
            self.assertTrue(a.exists() and b.exists(), f"Missing pair for {fname}")
            ha = hashlib.sha256(a.read_bytes()).hexdigest()
            hb = hashlib.sha256(b.read_bytes()).hexdigest()
            self.assertEqual(ha, hb, f"Paired file mismatch: {fname}")

    def test_mobile_preview_prioritizes_drive_and_handles_sharepoint_as_external(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertNotIn('<iframe class="preview-frame" sandbox=""', js)
        start = js.index("function extractDriveFileId(")
        end = js.index("function gradeKind(")
        snippet = js[start:end]
        script = f"""
        const safeHttpUrl = (u) => /^https?:\\/\\//i.test(String(u || '').trim()) ? String(u).trim() : '';
        {snippet}
        const cases = {{
          viewId: extractDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing'),
          ucId: extractDriveFileId('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOp'),
          driveWins: buildMobilePreview({{ name: 'Lec.pdf', localFileId: 'f_123', originalUrl: 'https://drive.google.com/uc?id=1AbCdEfGhIjKlMnOp' }}),
          driveIdField: buildMobilePreview({{ name: 'Lec.pdf', localFileId: 'f_123', driveFileId: '1AbCdEfGhIjKlMnOp' }}),
          sharepoint: buildMobilePreview({{ name: 'Lec.pdf', originalUrl: 'https://alexnationaluniv.sharepoint.com/sites/CS/Shared%20Documents/Lec.pdf' }}),
          extPdf: buildMobilePreview({{ name: 'Ext.pdf', originalUrl: 'https://untrusted.example.com/Ext.pdf' }}),
          cloudOnly: buildMobilePreview({{ name: 'Lec.pdf', localFileId: 'f_only' }}),
        }};
        console.log(JSON.stringify(cases));
        """
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True)
        out = json.loads(res.stdout)
        self.assertEqual(out["viewId"], "1AbCdEfGhIjKlMnOp")
        self.assertEqual(out["ucId"], "1AbCdEfGhIjKlMnOp")
        self.assertEqual(out["driveWins"]["mode"], "drive")
        self.assertEqual(out["driveWins"]["url"], "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview")
        self.assertEqual(out["driveIdField"]["mode"], "drive")
        self.assertEqual(out["sharepoint"]["mode"], "external")
        self.assertEqual(out["extPdf"]["mode"], "external")
        self.assertEqual(out["cloudOnly"]["mode"], "cloud")

        # Verify Import General drawer footer button uses data-mas-d (handled by onDrawerClick)
        studio_js = (ROOT / "app" / "ui" / "masar-admin-studio.js").read_text(encoding="utf-8")
        self.assertIn('data-mas-d="mirrorDrive"', studio_js)
        self.assertNotIn('class="soft" data-mas="mirrorDrive">رفع الملفات إلى Google Drive الآن', studio_js)

    def test_admin_studio_safe_google_auth_url_allows_local_cloud_login_only(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        studio_js = (ROOT / "app" / "ui" / "masar-admin-studio.js").read_text(encoding="utf-8")
        start = studio_js.index("function safeGoogleAuthUrl(")
        end = studio_js.index("function openAuthPopup(")
        snippet = studio_js[start:end]
        script = f"""
        const global = {{ location: {{ port: '47821' }} }};
        {snippet}
        const cases = {{
          driveLocalhost: safeGoogleAuthUrl('http://localhost:47821/cloud-login?mode=drive'),
          deployLocalhost: safeGoogleAuthUrl('http://localhost:47821/cloud-login?mode=deploy'),
          driveLoopback: safeGoogleAuthUrl('http://127.0.0.1:47821/cloud-login?mode=drive'),
          googleAccounts: safeGoogleAuthUrl('https://accounts.google.com/o/oauth2/v2/auth'),
          rejectJs: safeGoogleAuthUrl('javascript:alert(1)'),
          rejectEvilHost: safeGoogleAuthUrl('https://evil.example.com/cloud-login?mode=drive'),
          rejectOtherPath: safeGoogleAuthUrl('http://localhost:47821/other-path'),
          rejectEvilMode: safeGoogleAuthUrl('http://localhost:47821/cloud-login?mode=evil'),
          rejectWrongPort: safeGoogleAuthUrl('http://localhost:9999/cloud-login?mode=drive'),
        }};
        console.log(JSON.stringify(cases));
        """
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True)
        out = json.loads(res.stdout)
        self.assertEqual(out["driveLocalhost"], "http://localhost:47821/cloud-login?mode=drive")
        self.assertEqual(out["deployLocalhost"], "http://localhost:47821/cloud-login?mode=deploy")
        self.assertEqual(out["driveLoopback"], "http://127.0.0.1:47821/cloud-login?mode=drive")
        self.assertEqual(out["googleAccounts"], "https://accounts.google.com/o/oauth2/v2/auth")
        self.assertEqual(out["rejectJs"], "")
        self.assertEqual(out["rejectEvilHost"], "")
        self.assertEqual(out["rejectOtherPath"], "")
        self.assertEqual(out["rejectEvilMode"], "")
        self.assertEqual(out["rejectWrongPort"], "")


if __name__ == "__main__":
    unittest.main()
