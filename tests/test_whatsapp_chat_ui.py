#!/usr/bin/env python3
"""TDD tests for authentic WhatsApp Group Chat UI replica across Desktop, Mobile PWA, Server, Cloud Sync, and Extension."""

import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "app") not in sys.path:
    sys.path.insert(0, str(ROOT / "app"))

import extension_builder  # noqa: E402
import firebase_hosting_deploy as fhd  # noqa: E402
import firebase_sync  # noqa: E402
import masar_server  # noqa: E402


class TestWhatsAppChatSharedModule(unittest.TestCase):
    def test_shared_assets_identical_and_valid_syntax(self):
        for fname in ("whatsapp-chat.js", "whatsapp-chat.css"):
            desk = ROOT / "app" / "ui" / fname
            mob = ROOT / "mobile" / fname
            self.assertTrue(desk.is_file(), f"Missing {desk}")
            self.assertTrue(mob.is_file(), f"Missing {mob}")
            self.assertEqual(desk.read_bytes(), mob.read_bytes(), f"{fname} must match byte-for-byte between Desktop and Mobile")
        for script in (ROOT / "app" / "ui" / "whatsapp-chat.js", ROOT / "mobile" / "whatsapp-chat.js"):
            res = subprocess.run(["node", "--check", str(script)], capture_output=True, text=True, check=False)
            self.assertEqual(res.returncode, 0, f"node --check failed for {script}: {res.stderr}")

    def test_component_rendering_colors_dividers_ticks_xss_and_dedup_in_node(self):
        mod_path = (ROOT / "app" / "ui" / "whatsapp-chat.js").as_posix()
        script = f"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync({json.dumps(mod_path)}, 'utf8');
const ctx = {{ window: {{}}, console, Date, RegExp, Math, Set, Map, JSON, String, Number, Array, Object, Boolean, URL, parseInt, isNaN, isFinite }};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(code, ctx);
const wa = ctx.window.MasarWhatsAppChat;
const assert = (c, m) => {{ if (!c) throw new Error('ASSERT: ' + m); }};

// 1. Distinct & deterministic sender colors
const c1 = wa.senderColor('د. أحمد علي', false);
const c2 = wa.senderColor('سارة محمد', false);
assert(c1 === wa.senderColor('د. أحمد علي', false), 'senderColor not deterministic');
assert(/^#[0-9a-f]{{6}}$/i.test(c1) && /^#[0-9a-f]{{6}}$/i.test(c2), 'Invalid hex color');
assert(c1 !== c2, 'Expected distinct colors for different senders');

// 2. Date dividers (Today / Yesterday / older)
const now = new Date('2026-12-24T15:00:00Z');
assert(wa.formatChatDateDivider('2026-12-24T10:00:00Z', now).label === 'اليوم', 'Today label wrong');
assert(wa.formatChatDateDivider('2026-12-23T10:00:00Z', now).label === 'أمس', 'Yesterday label wrong');
assert(wa.formatChatDateDivider('2026-12-10T10:00:00Z', now).label.includes('2026'), 'Older date divider wrong');

// 3. Checkmarks for sent / delivered / read
assert(wa.renderCheckmarkSvg('sent').includes('wa-tick-sent'), 'sent tick missing');
assert(wa.renderCheckmarkSvg('delivered').includes('wa-tick-delivered'), 'delivered tick missing');
assert(wa.renderCheckmarkSvg('read').includes('wa-tick-read'), 'read tick missing');

// 4. XSS safety & safe linkification
const unsafe = wa.linkifySafeText('<script>alert(1)</script> https://example.com/a javascript:alert(2)');
assert(!unsafe.includes('<script>'), 'XSS script tag not escaped');
assert(unsafe.includes('&lt;script&gt;'), 'Missing escaped script');
assert(unsafe.includes('href="https://example.com/a"'), 'Valid https link not linkified');
assert(!unsafe.includes('href="javascript:'), 'javascript: URL must never be linkified');

// 5. Unify raw chat messages + legacy task-backed items without duplicates
const chats = {{
  'CS 2026': {{
    groupName: 'CS 2026',
    membersCount: 142,
    messages: [
      {{ id: 'm1', externalMessageId: 'wa:001', direction: 'in', sender: 'د. أحمد علي', text: 'الامتحان يوم الثلاثاء الساعة 10\\nبالتوفيق للجميع', timestamp: '2026-12-23T09:00:00Z', quotedSender: '', quotedText: '' }},
      {{ id: 'm2', direction: 'in', sender: 'د. أحمد علي', text: 'قاعة D-2-L4', timestamp: '2026-12-23T09:02:00Z' }},
      {{ id: 'm3', direction: 'out', status: 'read', sender: 'أنت', text: 'تمام شكراً يا دكتور!', timestamp: '2026-12-24T11:30:00Z' }},
      {{ id: 'm4', direction: 'in', sender: 'سارة محمد', text: 'مراجعة '.repeat(120), timestamp: '2026-12-24T12:00:00Z' }},
    ],
  }},
}};
const tasks = [
  {{ id: 't1', externalMessageId: 'wa:001', sourceType: 'whatsapp', whatsappGroup: 'CS 2026', author: 'د. أحمد علي', title: 'امتحان', notes: 'الامتحان يوم الثلاثاء', attachments: [{{ id: 'a1', name: 'Schedule.pdf', originalUrl: 'https://example.com/s.pdf' }}], createdAt: '2026-12-23T09:00:00Z' }},
];
const unified = wa.buildGroupMessages('CS 2026', chats, tasks);
assert(unified.length === 4, 'Expected 4 deduplicated messages, got ' + unified.length);
assert(unified[0].linkedTaskId === 't1' && unified[0].attachments.length === 1, 'Task attachment/link not merged onto matching chat bubble');

// 6. Same text from different senders with distinct externalMessageIds must NOT collide
const sameTextChats = {{
  'CS 2026': {{
    groupName: 'CS 2026',
    messages: [
      {{ id: 's1', externalMessageId: 'wa:101', direction: 'in', sender: 'Ali', text: 'تمام', timestamp: '2026-12-24T10:00:00Z' }},
      {{ id: 's2', externalMessageId: 'wa:102', direction: 'in', sender: 'Sara', text: 'تمام', timestamp: '2026-12-24T10:01:00Z' }},
      {{ id: 's3', externalMessageId: 'wa:103', direction: 'out', status: 'read', sender: 'أنت', text: 'تمام', timestamp: '2026-12-24T10:02:00Z' }},
    ],
  }},
}};
assert(wa.buildGroupMessages('CS 2026', sameTextChats, []).length === 3, 'Distinct externalMessageIds with same text must not collapse');
assert(wa.safeHttpUrl('https://user:pass@evil.com/') === '', 'URL with embedded credentials must be rejected');
assert(wa.linkifySafeText('https://example.com/?a=1&b=2').includes('href="https://example.com/?a=1&amp;b=2"'), 'Valid query URL failed');

// 7. Full shell rendering (header, tails, colored sender, dividers, read-more, ticks, composer)
const html = wa.renderChatShell({{ groupName: 'CS 2026', whatsappChats: chats, waTasks: tasks, nowDate: now, isLight: false }});
assert(html.includes('142 عضو'), 'Member count missing in header');
assert(html.includes('wa-msg-in') && html.includes('wa-msg-out'), 'Incoming/outgoing classes missing');
assert(html.includes('wa-tail-in') && html.includes('wa-tail-out'), 'Bubble tails missing');
assert(html.includes('wa-tick-read'), 'Read receipt tick missing');
assert(html.includes('أمس') && html.includes('اليوم'), 'Date dividers missing');
assert(html.includes('wa-read-more'), 'Long message read-more button missing');
assert(html.includes('Schedule.pdf'), 'Attachment missing in bubble');
assert(html.includes('waChatComposerForm'), 'Composer missing');

// 7. Empty & loading states
const emptyHtml = wa.renderChatShell({{ groupName: 'Empty Group', whatsappChats: {{}}, waTasks: [] }});
assert(emptyHtml.includes('wa-empty-card'), 'Empty state card missing');
const loadHtml = wa.renderChatShell({{ groupName: 'CS 2026', whatsappChats: {{}}, waTasks: [], loading: true }});
assert(loadHtml.includes('wa-loading') && loadHtml.includes('wa-skel-bubble'), 'Loading skeleton missing');
console.log('WA_CHAT_MODULE_PASS');
"""
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=False, encoding="utf-8")
        self.assertEqual(res.returncode, 0, f"Node test failed:\nSTDOUT:{res.stdout}\nSTDERR:{res.stderr}")
        self.assertIn("WA_CHAT_MODULE_PASS", res.stdout)


class TestWhatsAppChatBackendAndSync(unittest.TestCase):
    def test_upsert_whatsapp_chat_messages_dedups_and_upgrades_status(self):
        db = masar_server.default_db()
        chg1, entry, _ = masar_server.upsert_whatsapp_chat_messages(
            db,
            "CS Group",
            [
                {"externalMessageId": "wa:1", "direction": "in", "sender": "Ali", "text": "Hello class", "timestamp": "2026-12-24T10:00:00Z"},
                {"externalMessageId": "wa:2", "direction": "out", "status": "sent", "text": "Thanks!", "timestamp": "2026-12-24T10:05:00Z"},
            ],
            subtitle="Ali, Sara",
            members_count=55,
            now_iso="2026-12-24T10:06:00Z",
        )
        self.assertGreaterEqual(chg1, 3)
        self.assertEqual(entry["membersCount"], 55)
        self.assertEqual(len(entry["messages"]), 2)

        # Re-upsert same message with upgraded read receipt
        chg2, entry2, _ = masar_server.upsert_whatsapp_chat_messages(
            db,
            "cs group",  # case-insensitive group match
            [{"externalMessageId": "wa:2", "direction": "out", "status": "read", "text": "Thanks!", "timestamp": "2026-12-24T10:05:00Z"}],
            now_iso="2026-12-24T10:07:00Z",
        )
        self.assertEqual(chg2, 1)
        self.assertEqual(len(entry2["messages"]), 2)
        self.assertEqual(entry2["messages"][1]["status"], "read")

        # Composer duplicate quick notes within same minute must both persist when skip_sig_dedup=True
        masar_server.upsert_whatsapp_chat_messages(
            db, "CS Group",
            [{"id": "l1", "externalMessageId": "local:l1", "direction": "out", "status": "read", "sender": "أنت", "text": "تمام", "timestamp": "2026-12-24T10:10:00Z"}],
            skip_sig_dedup=True,
        )
        masar_server.upsert_whatsapp_chat_messages(
            db, "CS Group",
            [{"id": "l2", "externalMessageId": "local:l2", "direction": "out", "status": "read", "sender": "أنت", "text": "تمام", "timestamp": "2026-12-24T10:10:05Z"}],
            skip_sig_dedup=True,
        )
        self.assertEqual(len(db["whatsappChats"]["CS Group"]["messages"]), 4)

        # Prototype keys & Unicode superscripts must never crash or pollute
        chg_bad, entry_bad, _ = masar_server.upsert_whatsapp_chat_messages(
            db, "__proto__", [{"text": "nope"}], members_count="²"
        )
        self.assertEqual(chg_bad, 0)
        self.assertIsNone(entry_bad)
        self.assertEqual(masar_server._safe_wa_members_count("²"), 0)
        self.assertEqual(firebase_sync._safe_members_count("bad"), 0)

    def test_firebase_sync_compacts_and_merges_whatsapp_chats(self):
        db = masar_server.default_db()
        db["whatsappChats"] = {
            "CS Group": {
                "groupName": "CS Group",
                "subtitle": "Ali",
                "membersCount": 30,
                "lastSyncedAt": "2026-12-24T10:00:00Z",
                "messages": [
                    {"id": "m1", "externalMessageId": "wa:1", "direction": "out", "status": "sent", "sender": "أنت", "text": "x" * 1500, "timestamp": "2026-12-24T09:00:00Z"},
                ],
            }
        }
        snap = firebase_sync.build_cloud_snapshot(db)
        self.assertIn("whatsappChats", snap)
        self.assertEqual(len(snap["whatsappChats"]["CS Group"]["messages"][0]["text"]), 1000)

        cloud_snap = {
            **snap,
            "whatsappChats": {
                "CS Group": {
                    "groupName": "CS Group",
                    "subtitle": "Ali, Mona",
                    "membersCount": 32,
                    "lastSyncedAt": "2026-12-24T12:00:00Z",
                    "messages": [
                        {"id": "m1", "externalMessageId": "wa:1", "direction": "out", "status": "read", "sender": "أنت", "text": "x" * 1000, "timestamp": "2026-12-24T09:00:00Z"},
                        {"id": "m2", "externalMessageId": "wa:2", "direction": "in", "status": "", "sender": "Mona", "text": "New msg", "timestamp": "2026-12-24T11:00:00Z"},
                    ],
                }
            },
        }
        merged, pulled, _ = firebase_sync.merge_cloud_into_local(db, cloud_snap)
        self.assertGreater(pulled, 0)
        self.assertEqual(merged["whatsappChats"]["CS Group"]["membersCount"], 32)
        self.assertEqual(len(merged["whatsappChats"]["CS Group"]["messages"]), 2)
        self.assertEqual(merged["whatsappChats"]["CS Group"]["messages"][0]["status"], "read")

    def test_extension_builder_captures_chat_messages_and_passes_node_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            ext_dir = Path(tmp) / "ext"
            extension_builder.write_unpacked_extension(ext_dir, "http://127.0.0.1:47621", "msr_test", ["CS Group"])
            for js_file in ext_dir.glob("*.js"):
                res = subprocess.run(["node", "--check", str(js_file)], capture_output=True, text=True, check=False)
                self.assertEqual(res.returncode, 0, f"Extension JS syntax error in {js_file.name}: {res.stderr}")
            wa_js = (ext_dir / "whatsapp-content.js").read_text(encoding="utf-8")
            self.assertIn("chatMessages", wa_js)
            self.assertIn("msg-dblcheck", wa_js)
            self.assertIn("membersCount", wa_js)
            bg_js = (ext_dir / "background.js").read_text(encoding="utf-8")
            self.assertIn("chatMessages", bg_js)

    def test_desktop_and_mobile_wiring_and_data_act_parity(self):
        self.assertIn("whatsapp-chat.js", fhd.ALLOWED_DEPLOY_FILES)
        self.assertIn("whatsapp-chat.css", fhd.ALLOWED_DEPLOY_FILES)
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        self.assertIn("'./whatsapp-chat.js'", sw)
        self.assertIn("'./whatsapp-chat.css'", sw)

        wa_mod = (ROOT / "app" / "ui" / "whatsapp-chat.js").read_text(encoding="utf-8")
        for html_rel, js_rel in (
            ("app/ui/index.html", "app/ui/app.js"),
            ("mobile/index.html", "mobile/mobile-app.js"),
        ):
            html = (ROOT / html_rel).read_text(encoding="utf-8")
            js = (ROOT / js_rel).read_text(encoding="utf-8")
            self.assertIn('href="whatsapp-chat.css"', html)
            self.assertIn('src="whatsapp-chat.js"', html)
            defined = set(re.findall(r"case\s+'([A-Za-z0-9_]+)'\s*:", js))
            used = set(re.findall(r'data-act="([A-Za-z0-9_]+)"', html + "\n" + js + "\n" + wa_mod))
            self.assertEqual(sorted(used - defined), [], f"Unhandled data-act in {js_rel}: {sorted(used - defined)}")
            chk = subprocess.run(["node", "--check", str(ROOT / js_rel)], capture_output=True, text=True, check=False)
            self.assertEqual(chk.returncode, 0, f"node --check failed for {js_rel}: {chk.stderr}")


class TestWhatsAppChatServerRoutes(unittest.TestCase):
    def test_server_routes_wired_and_auth_matrix_enforced(self):
        srv_txt = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        self.assertIn('if p == "/api/whatsapp/chat":', srv_txt)
        self.assertIn('if p == "/api/whatsapp/chat/message":', srv_txt)
        self.assertIn('"whatsappChats": DB.get("whatsappChats") or {}', srv_txt)
        self.assertFalse(masar_server.is_authorized_api_request("GET", "/api/whatsapp/chat", {}, {}))
        self.assertFalse(masar_server.is_authorized_api_request("POST", "/api/whatsapp/chat/message", {}, {}))

        with patch.object(masar_server, "save_db"), \
             patch.object(masar_server, "enqueue_desktop_notification"):
            db = masar_server.default_db()
            with patch.object(masar_server, "DB", db):
                res = masar_server.ingest_synced_payload({
                    "sourceType": "whatsapp",
                    "sourceName": "AI Fall 2026",
                    "activeCourse": "AI Fall 2026",
                    "groupSubtitle": "128 members",
                    "membersCount": 128,
                    "chatMessages": [
                        {"externalMessageId": "wa:m10", "direction": "in", "sender": "Dr. Mona", "text": "المحاضرة اونلاين بكرة", "timestamp": "2026-12-24T09:00:00Z"},
                        {"externalMessageId": "wa:m11", "direction": "out", "status": "read", "text": "تمام يا دكتور", "timestamp": "2026-12-24T09:05:00Z"},
                    ],
                })
                self.assertTrue(res["ok"])
                self.assertIn("AI Fall 2026", db["whatsappChats"])
                self.assertEqual(len(db["whatsappChats"]["AI Fall 2026"]["messages"]), 2)
                self.assertEqual(db["whatsappChats"]["AI Fall 2026"]["membersCount"], 128)


if __name__ == "__main__":
    unittest.main()
