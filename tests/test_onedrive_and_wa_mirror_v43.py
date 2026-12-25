#!/usr/bin/env python3
"""Tests for OneDrive Local Folder Auto-Watcher + WhatsApp Web Group Mirror Sync v4.3."""

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import catalog_engine as ce
import extension_builder as eb
import firebase_sync as fsync
import masar_server as srv
import onedrive_watcher as odw
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


class TestOneDriveWatcherUnit(unittest.TestCase):
    def test_root_validation_rejects_system_and_traversal_paths(self):
        for bad in (
            "",
            "C:\\",
            "C:\\Windows",
            "C:\\Program Files\\Something",
            "\\\\?\\C:\\Windows",
            "\\\\.\\C:\\Windows",
            "\\\\evil-smb\\share",
            "//evil-smb/share",
            "C:Windows",
            "/etc",
            "/",
            "/usr/local",
            "C:\\Users\\Student\\..\\Windows",
            "bad\x00path",
        ):
            chk = odw.is_allowed_watch_root(bad)
            self.assertFalse(chk["ok"], f"Expected rejection for {bad!r}")

        # Masar internal directories must be rejected when passed in forbidden_roots
        with tempfile.TemporaryDirectory() as td:
            internal = Path(td) / "MasarData"
            internal.mkdir()
            chk_int = odw.is_allowed_watch_root(str(internal), forbidden_roots=[str(internal)])
            self.assertFalse(chk_int["ok"])

    def test_course_folder_normalization_and_mapping(self):
        self.assertEqual(odw.normalize_onedrive_course_folder_name("Documents - Linear Algebra"), "Linear Algebra")
        self.assertEqual(odw.normalize_onedrive_course_folder_name("Programming I - General"), "Programming I")
        self.assertEqual(odw.normalize_onedrive_course_folder_name("Shared Documents - CS101 - عامة"), "CS101")

        mapped = odw.map_onedrive_relative_files_to_courses([
            {"relativePath": "Linear Algebra - General/Shared Documents/Class Materials/Lec 01.pdf", "sizeBytes": 1200, "mtimeMs": 100},
            {"relativePath": "Linear Algebra - General/~$temp.docx", "sizeBytes": 500, "mtimeMs": 100},
            {"relativePath": "Linear Algebra - General/desktop.ini", "sizeBytes": 100, "mtimeMs": 100},
            {"relativePath": "LooseNote.pdf", "sizeBytes": 800, "mtimeMs": 100},
        ])
        by_name = {c["name"]: c for c in mapped}
        self.assertIn("Linear Algebra", by_name)
        self.assertEqual(len(by_name["Linear Algebra"]["files"]), 1)
        f0 = by_name["Linear Algebra"]["files"][0]
        self.assertEqual(f0["folder"], "Class Materials")
        self.assertEqual(f0["lectureTitle"], "Lec 01")
        self.assertIn("OneDrive Materials", by_name)

    def test_scan_directory_walks_nested_files_and_ignores_junk(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / "OneDriveTeams"
            sub = root / "Discrete Math - General" / "Class Materials"
            sub.mkdir(parents=True)
            (sub / "Lecture 01.pdf").write_bytes(b"%PDF-1.4\nhello world\n")
            (sub / "desktop.ini").write_text("junk", encoding="utf-8")
            (sub / "~$lock.docx").write_text("junk", encoding="utf-8")
            (sub / "empty.pdf").write_bytes(b"")

            res = odw.scan_onedrive_directory(str(root))
            self.assertTrue(res["ok"], res)
            self.assertEqual(res["totalFiles"], 1)
            self.assertEqual(res["courses"][0]["name"], "Discrete Math")
            self.assertEqual(res["courses"][0]["files"][0]["folder"], "Class Materials")


class TestOneDriveAndWaMirrorHttpApi(unittest.TestCase, _IsolatedServerMixin):
    def setUp(self):
        self.start_isolated_server()

    def tearDown(self):
        srv.ONEDRIVE_WATCHER.stop()
        self.stop_isolated_server()

    def _req(self, method, path, body=None, auth=True, admin_token=""):
        headers = {}
        data = None
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if auth:
            headers["X-Masar-Session"] = srv.SESSION_TOKEN
        if admin_token:
            headers["X-Masar-Admin-Token"] = admin_token
        req = urllib.request.Request(f"http://127.0.0.1:{self._port}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return resp.status, (json.loads(raw) if raw.strip().startswith("{") else raw)
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", errors="replace")
            try:
                return e.code, json.loads(raw)
            except Exception:
                return e.code, raw

    def test_onedrive_routes_require_admin_and_import_catalog(self):
        code, _ = self._req("GET", "/api/catalog/onedrive/status", auth=False)
        self.assertIn(code, (401, 403))
        code, _ = self._req("POST", "/api/catalog/onedrive/config", {"folderPath": "C:\\tmp", "enabled": True}, auth=True)
        self.assertIn(code, (401, 403))
        code, _ = self._req("POST", "/api/catalog/onedrive/scan-now", {}, auth=True)
        self.assertIn(code, (401, 403))

        with srv.DB_LOCK:
            srv.DB.setdefault("settings", {})["adminPasscodeHash"] = ce.hash_admin_passcode("OneDriveAdmin#1")
            srv.save_db(srv.DB)
        code, login = self._req("POST", "/api/catalog/admin/login", {"passcode": "OneDriveAdmin#1"})
        self.assertEqual(code, 200, login)
        tok = login["token"]

        code, bad_cfg = self._req("POST", "/api/catalog/onedrive/config", {"folderPath": "C:\\Windows", "enabled": True}, admin_token=tok)
        self.assertEqual(code, 400, bad_cfg)

        with tempfile.TemporaryDirectory() as td:
            watch_dir = Path(td) / "TeamsShortcut"
            lec_dir = watch_dir / "Linear Algebra - General" / "Week 1"
            lec_dir.mkdir(parents=True)
            (lec_dir / "Lec01_Matrices.pdf").write_bytes(b"%PDF-1.4\n%fake-pdf-body-1234567890\n")

            code, cfg_res = self._req(
                "POST",
                "/api/catalog/onedrive/config",
                {"folderPath": str(watch_dir), "enabled": True},
                admin_token=tok,
            )
            self.assertEqual(code, 200, cfg_res)
            self.assertTrue(cfg_res["status"]["watching"])
            self.assertEqual(cfg_res["status"]["lastStats"]["coursesScanned"], 1)
            self.assertEqual(cfg_res["status"]["lastStats"]["filesScanned"], 1)
            self.assertGreaterEqual(cfg_res["status"]["lastStats"]["lecturesAdded"], 1)

            code, scan2 = self._req("POST", "/api/catalog/onedrive/scan-now", {}, admin_token=tok)
            self.assertEqual(code, 200, scan2)
            self.assertEqual(scan2["status"]["lastStats"]["lecturesAdded"], 0)

            code, off_res = self._req(
                "POST",
                "/api/catalog/onedrive/config",
                {"folderPath": str(watch_dir), "enabled": False},
                admin_token=tok,
            )
            self.assertEqual(code, 200, off_res)
            self.assertFalse(off_res["status"]["watching"])

    def test_whatsapp_mirror_sender_color_date_divider_and_counts(self):
        with srv.DB_LOCK:
            changes, entry, _last = srv.upsert_whatsapp_chat_messages(
                srv.DB,
                "FCDS News Level 1",
                [
                    {
                        "externalMessageId": "wa:color1",
                        "direction": "in",
                        "sender": "د. أحمد",
                        "senderColor": "rgb(83, 189, 235)",
                        "dateDivider": "اليوم",
                        "text": "محاضرة بكرة الساعة 10",
                        "timestamp": "2026-12-24T10:00:00Z",
                    },
                    {
                        "externalMessageId": "wa:badcolor",
                        "direction": "in",
                        "sender": "طالب",
                        "senderColor": "red;background:url(javascript:alert(1))",
                        "dateDivider": "أمس",
                        "text": "رسالة اختبار",
                        "timestamp": "2026-12-23T10:00:00Z",
                    },
                ],
            )
            self.assertEqual(changes, 2)
            by_ext = {m["externalMessageId"]: m for m in entry["messages"]}
            self.assertEqual(by_ext["wa:color1"]["senderColor"], "rgb(83, 189, 235)")
            self.assertEqual(by_ext["wa:color1"]["dateDivider"], "اليوم")
            self.assertEqual(by_ext["wa:badcolor"]["senderColor"], "")

            # Verify firebase_sync preserves senderColor & dateDivider during cloud snapshot + merge
            snap = fsync.build_cloud_snapshot(srv.DB)
            cloud_msgs = snap["whatsappChats"]["FCDS News Level 1"]["messages"]
            cm1 = next(m for m in cloud_msgs if m["externalMessageId"] == "wa:color1")
            self.assertEqual(cm1["senderColor"], "rgb(83, 189, 235)")
            self.assertEqual(cm1["dateDivider"], "اليوم")

            # Verify exact stats_out counts even when group is at the 200-message cap
            bulk = [
                {
                    "externalMessageId": f"wa:cap_{i}",
                    "direction": "in",
                    "sender": "Student",
                    "text": f"Message {i}",
                    "timestamp": f"2026-12-24T10:{(i // 60):02d}:{(i % 60):02d}Z",
                }
                for i in range(200)
            ]
            st1 = {}
            srv.upsert_whatsapp_chat_messages(srv.DB, "CapGroup", bulk, stats_out=st1)
            self.assertEqual(st1["added"], 200)
            self.assertEqual(st1["duplicates"], 0)
            st2 = {}
            srv.upsert_whatsapp_chat_messages(
                srv.DB,
                "CapGroup",
                [
                    bulk[0],
                    {"externalMessageId": "wa:cap_201", "direction": "in", "sender": "Student", "text": "Brand new", "timestamp": "2026-12-24T15:00:00Z"},
                ],
                stats_out=st2,
            )
            self.assertEqual(st2["added"], 1)
            self.assertEqual(st2["duplicates"], 1)


class TestWhatsAppChatV43AndExtensionParity(unittest.TestCase):
    def test_whatsapp_chat_js_sender_color_date_divider_and_att_upgrade(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        mod_path = (ROOT / "app" / "ui" / "whatsapp-chat.js").as_posix()
        script = f"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync({json.dumps(mod_path)}, 'utf8');
const ctx = {{ window: {{}}, console, Date, RegExp, Math, Set, Map, JSON, String, Number, Array, Object, Boolean, URL, parseInt, isNaN, isFinite }};
ctx.globalThis = ctx;
vm.runInNewContext(code, ctx);
const wa = ctx.window.MasarWhatsAppChat;
const assert = (c, m) => {{ if (!c) throw new Error(m); }};

const chats = {{
  'FCDS': {{
    groupName: 'FCDS',
    messages: [
      {{ id: 'm1', externalMessageId: 'wa:1', direction: 'in', sender: 'Ali', senderColor: '#34d399', dateDivider: 'الاثنين', text: 'Lecture uploaded', timestamp: '', attachments: [{{ name: 'Lec1.pdf', originalUrl: '' }}] }},
      {{ id: 'm2', externalMessageId: 'wa:1', direction: 'in', sender: 'Ali', senderColor: 'javascript:alert(1)', text: 'Lecture uploaded', timestamp: '', attachments: [{{ name: 'Lec1.pdf', localFileId: 'f_abcdef123456' }}] }},
    ],
  }},
}};
const msgs = wa.buildGroupMessages('FCDS', chats, []);
assert(msgs.length === 1, 'Expected 1 deduped message');
assert(msgs[0].senderColor === '#34d399', 'Valid senderColor lost');
assert(msgs[0].dateDivider === 'الاثنين', 'dateDivider lost');
assert(msgs[0].attachments.length === 1 && msgs[0].attachments[0].localFileId === 'f_abcdef123456', 'Attachment upgrade merge failed');

const html = wa.renderChatShell({{ groupName: 'FCDS', whatsappChats: chats, waTasks: [] }});
assert(html.includes('color:#34d399'), 'senderColor not rendered');
assert(html.includes('الاثنين'), 'dateDivider fallback not rendered');
console.log('WA_V43_PASS');
"""
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=False, encoding="utf-8")
        self.assertEqual(res.returncode, 0, f"{res.stdout}\n{res.stderr}")
        self.assertIn("WA_V43_PASS", res.stdout)

    def test_extension_builder_has_wa_v43_and_preserves_teams_deep_crawler(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            eb.write_unpacked_extension(out, "http://127.0.0.1:47821", "test-token", ["FCDS"])
            wa_js = (out / "whatsapp-content.js").read_text(encoding="utf-8")
            pop_html = (out / "popup.html").read_text(encoding="utf-8")
            pop_js = (out / "popup.js").read_text(encoding="utf-8")
            bg_js = (out / "background.js").read_text(encoding="utf-8")

            for tok in ("MASAR_WA_SYNC_CURRENT_GROUP", "masarWaFloatingBar", "parseWaPreMetaTimestamp", "extractWaSenderColor", "isWaDateDividerNode", "ev.isTrusted", "popup.html"):
                self.assertIn(tok, wa_js)
            self.assertIn('id="syncWaGroupBtn"', pop_html)
            self.assertIn('id="waScrollUpToggle"', pop_html)
            self.assertIn("MASAR_WA_SYNC_CURRENT_GROUP", pop_js)
            for tok in ("crawlSharedFolderTree", "TeamsSafetyBreaker", "chatAddedCount", "chatDuplicateCount", "isManualGroupSync"):
                self.assertIn(tok, bg_js)

            if shutil.which("node"):
                for fname in ("background.js", "popup.js", "whatsapp-content.js", "teams-content.js", "teams-scanners.js"):
                    chk = subprocess.run(["node", "--check", str(out / fname)], capture_output=True, text=True, check=False)
                    self.assertEqual(chk.returncode, 0, f"node --check failed for {fname}: {chk.stderr}")


if __name__ == "__main__":
    unittest.main()
