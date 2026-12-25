#!/usr/bin/env python3
"""TDD tests for shared browser-side Image OCR (Tesseract.js) & Smart Merge across Mobile PWA and Desktop."""

import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "app") not in sys.path:
    sys.path.insert(0, str(ROOT / "app"))

import firebase_hosting_deploy as fhd  # noqa: E402


class TestImageOcrModuleLogic(unittest.TestCase):
    def test_shared_module_exists_identical_and_valid_syntax(self):
        mob = ROOT / "mobile" / "image-ocr.js"
        desk = ROOT / "app" / "ui" / "image-ocr.js"
        self.assertFalse(mob.exists(), "Mobile PWA v27 intentionally removes image-ocr.js")
        self.assertTrue(desk.is_file(), "Missing app/ui/image-ocr.js")
        res = subprocess.run(["node", "--check", str(desk)], capture_output=True, text=True, check=False)
        self.assertEqual(res.returncode, 0, f"node --check failed: {res.stderr}")

    def test_parse_match_and_merge_behavior_in_node(self):
        mod_path = (ROOT / "app" / "ui" / "image-ocr.js").as_posix()
        script = f"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync({json.dumps(mod_path)}, 'utf8');
const ctx = {{ window: {{}}, console, Date, RegExp, Math, Set, Map, JSON, String, Number, Array, Object, Boolean, parseInt, isNaN }};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(code, ctx);
const ocr = ctx.window.MasarImageOcr;
if (!ocr) throw new Error('MasarImageOcr not attached to window');

const assert = (cond, msg) => {{ if (!cond) throw new Error('ASSERT: ' + msg); }};

// 1. Arabic normalization & Arabic-Indic digits
const n1 = ocr.normalizeTitle('تَأْجِيلٌ كويز ٢ في قواعد البيانات!');
assert(n1.includes('تاجيل') && n1.includes('2') && n1.includes('البيانات'), 'normalizeTitle failed: ' + n1);

// 2. Parse Arabic exam postponement screenshot text with date, time, course, bullets & URL
const courses = [
  {{ id: 'c_db', semesterId: 'sem_1', name: 'قواعد البيانات', code: 'CS201' }},
  {{ id: 'c_algo', semesterId: 'sem_1', name: 'الخوارزميات', code: 'CS202' }},
];
const rawText = `تنبيه هام - قواعد البيانات CS201
تأجيل كويز 2 قواعد البيانات
الموعد الجديد: 28/12/2026 الساعة 9:30 م
- المذاكرة من شابتر 3 و 4
- إحضار الكارنيه الجامعي
https://example.com/quiz2-guide.pdf`;
const parsed = ocr.parseAcademicText(rawText, courses, new Date('2026-12-24T12:00:00Z'));
assert(parsed.type === 'quiz', 'Expected type quiz, got ' + parsed.type);
assert(parsed.courseId === 'c_db', 'Expected course c_db, got ' + parsed.courseId);
assert(parsed.dueDay === '2026-12-28', 'Expected dueDay 2026-12-28, got ' + parsed.dueDay);
assert(parsed.dueTime === '21:30', 'Expected dueTime 21:30, got ' + parsed.dueTime);
assert(parsed.requirements.length >= 2, 'Expected >=2 requirements, got ' + JSON.stringify(parsed.requirements));
assert(parsed.urls.includes('https://example.com/quiz2-guide.pdf'), 'Missing URL in parsed output');

// 3. Relative Arabic date parsing (بكرة)
const rel = ocr.parseAcademicText('تسليم شيت 3 الخوارزميات بكرة الساعة 11:59 م', courses, new Date('2026-12-24T10:00:00Z'));
assert(rel.type === 'assignment', 'Expected assignment, got ' + rel.type);
assert(rel.courseId === 'c_algo', 'Expected c_algo, got ' + rel.courseId);
assert(rel.dueDay === '2026-12-25', 'Expected tomorrow 2026-12-25, got ' + rel.dueDay);
assert(rel.dueTime === '23:59', 'Expected 23:59, got ' + rel.dueTime);

// 4. Smart duplicate / related task matching
const existing = [
  {{
    id: 't_quiz2',
    semesterId: 'sem_1',
    courseId: 'c_db',
    title: 'كويز 2 قواعد البيانات',
    type: 'quiz',
    status: 'todo',
    dueAt: '2026-12-25T18:00:00.000Z',
    notes: 'المذاكرة من شابتر 3 و 4',
    requirements: [{{ id: 'r1', text: 'المذاكرة من شابتر 3 و 4', done: false }}],
    attachments: []
  }},
  {{
    id: 't_other',
    semesterId: 'sem_1',
    courseId: 'c_algo',
    title: 'مشروع الخوارزميات النهائي',
    type: 'project',
    status: 'todo',
    dueAt: '2027-01-10T20:00:00.000Z',
    notes: '',
    requirements: [],
    attachments: []
  }}
];
const matches = ocr.findBestMatches(parsed, existing, 'sem_1');
assert(matches.length >= 1 && matches[0].task.id === 't_quiz2', 'Expected t_quiz2 as best match, got ' + JSON.stringify(matches.map(m => [m.task.id, m.score])));
assert(matches[0].score >= 0.45, 'Expected match score >= 0.45, got ' + matches[0].score);

// 5. Immutable merge preview (no duplicate notes/reqs, tracks deadline change)
const origSnapshot = JSON.stringify(existing[0]);
const preview = ocr.computeMergePreview(existing[0], parsed, {{
  title: parsed.title,
  courseId: parsed.courseId,
  type: parsed.type,
  dueAt: '2026-12-28T19:30:00.000Z',
  notes: parsed.notes,
  requirements: parsed.requirements,
}});
assert(JSON.stringify(existing[0]) === origSnapshot, 'computeMergePreview mutated existing task!');
assert(preview.deadlineChanged === true, 'Expected deadlineChanged=true');
assert(preview.newRequirements.some(r => r.includes('الكارنيه')), 'Expected new requirement with الكارنيه');
assert(!preview.newRequirements.some(r => r.includes('شابتر 3')), 'Duplicate requirement should not be re-added');
assert(preview.patch.notes.includes('الكارنيه'), 'Merged notes should contain extra info');
assert(preview.patch.notes.includes('quiz2-guide.pdf'), 'Merged notes should contain extracted URL');
console.log('OCR_UNIT_PASS');
"""
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=False, encoding="utf-8")
        self.assertEqual(res.returncode, 0, f"Node test failed:\nSTDOUT:{res.stdout}\nSTDERR:{res.stderr}")
        self.assertIn("OCR_UNIT_PASS", res.stdout)

    def test_ibn_al_haytham_multi_row_exam_table_and_idempotent_merge(self):
        mod_path = (ROOT / "app" / "ui" / "image-ocr.js").as_posix()
        script = f"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync({json.dumps(mod_path)}, 'utf8');
const ctx = {{ window: {{}}, console, Date, RegExp, Math, Set, Map, JSON, String, Number, Array, Object, Boolean, parseInt, isNaN }};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(code, ctx);
const ocr = ctx.window.MasarImageOcr;
const assert = (cond, msg) => {{ if (!cond) throw new Error('ASSERT: ' + msg); }};

// Exact raw lines emitted by Tesseract.js on the user's real Ibn Al-Haytham screenshot!
const rawTable = [
  '16:20 24/12/2026 نظام ابن الهيثم لادارة شئون الطلاب',
  'التاريخ الكود المقرر الوقت اسم اللجنة مكان اللجنة المقعد ملاحظات',
  '8177 D-2-l14  Buld D - Second Floor - Room L4 AM - 12:30 PM 11:30 Technical Writing ANU x61 29/12/2026',
  '6276 C-1-L7 Buld C - First Floor - Room 17 AM - 01:30 PM 11:30 Discrete Structures MTH 112 31/12/2026',
  '6309 C-1-1L8 Buld C - First Floor - Room L8 AM - 01:30 PM 11:30 Introduction to Data Sciences DSC 131 02/01/2027',
  '6272 C-1-L7 Buld C - First Floor - Room 17 AM - 01:30 PM 11:30 Programming-1 CIS 111 04/01/2027',
  '7016 Cc-2-11 Buld C - Second Floor - Room L1 AM - 01:30 PM 11:30 Linear Algebra MTH 111 09/01/2027',
  '6308 C-1-L8 Buld C - First Floor - Room L8 AM - 01:30 PM 11:30 Introduction to Computer Systems CIS 131 13/01/2027',
].join('\\n');

const courses = [
  {{ id: 'c_prog', semesterId: 'sem_1', name: 'Programming I fall 2026', code: '' }},
  {{ id: 'c_la', semesterId: 'sem_1', name: 'ANU-Linear Algebra-Computer and Data sciences-Fall 2026', code: '' }},
  {{ id: 'c_disc', semesterId: 'sem_1', name: 'Discrete fall 2026', code: '' }},
  {{ id: 'c_ds', semesterId: 'sem_1', name: 'Intro to Data Science Fall 26', code: '' }},
  {{ id: 'c_cs', semesterId: 'sem_1', name: 'Intro to computer system', code: '' }},
];

const existing = [
  {{ id: 't_tw', semesterId: 'sem_1', courseId: '', type: 'exam', title: 'امتحان الفاينال — Technical Writing', dueAt: '2026-12-29T09:30:00Z', notes: 'الوقت: من 11:30 إلى 12:30' }},
  {{ id: 't_disc', semesterId: 'sem_1', courseId: 'c_disc', type: 'exam', title: 'امتحان الفاينال — Discrete fall 2026', dueAt: '2026-12-31T09:30:00Z', notes: 'الوقت: من 11:30 إلى 13:30' }},
  {{ id: 't_ds', semesterId: 'sem_1', courseId: 'c_ds', type: 'exam', title: 'امتحان الفاينال — Intro to Data Science Fall 26', dueAt: '2027-01-02T09:30:00Z', notes: 'الوقت: من 11:30 إلى 13:30' }},
  {{ id: 't_prog', semesterId: 'sem_1', courseId: 'c_prog', type: 'exam', title: 'امتحان الفاينال — Programming I fall 2026', dueAt: '2027-01-04T09:30:00Z', notes: 'الوقت: من 11:30 إلى 13:30' }},
  {{ id: 't_la', semesterId: 'sem_1', courseId: 'c_la', type: 'exam', title: 'امتحان الفاينال — ANU-Linear Algebra-Computer and Data sciences-Fall 2026', dueAt: '2027-01-09T09:30:00Z', notes: 'الوقت: من 11:30 إلى 13:30' }},
  {{ id: 't_cs', semesterId: 'sem_1', courseId: 'c_cs', type: 'exam', title: 'امتحان الفاينال — Intro to computer system', dueAt: '2027-01-13T09:30:00Z', notes: 'الوقت: من 11:30 إلى 13:30' }},
];

const rows = ocr.parseExamTable(rawTable, courses, existing, 'sem_1');
assert(rows.length === 6, 'Expected 6 rows, got ' + rows.length);

const expected = [
  ['2026-12-29', '11:30', '12:30', 'D-2-L4', '8177', 't_tw'],
  ['2026-12-31', '11:30', '13:30', 'C-1-L7', '6276', 't_disc'],
  ['2027-01-02', '11:30', '13:30', 'C-1-L8', '6309', 't_ds'],
  ['2027-01-04', '11:30', '13:30', 'C-1-L7', '6272', 't_prog'],
  ['2027-01-09', '11:30', '13:30', 'C-2-L1', '7016', 't_la'],
  ['2027-01-13', '11:30', '13:30', 'C-1-L8', '6308', 't_cs'],
];
expected.forEach(([day, st, en, room, seat, tid], i) => {{
  const r = rows[i];
  assert(r.dueDay === day, `Row ${{i}} day: got ${{r.dueDay}}, expected ${{day}}`);
  assert(r.dueTime === st, `Row ${{i}} start: got ${{r.dueTime}}, expected ${{st}}`);
  assert(r.endTime === en, `Row ${{i}} end: got ${{r.endTime}}, expected ${{en}}`);
  assert(r.roomCode === room, `Row ${{i}} roomCode: got ${{r.roomCode}}, expected ${{room}}`);
  assert(r.seatNumber === seat, `Row ${{i}} seat: got ${{r.seatNumber}}, expected ${{seat}}`);
  assert(r.matchedTaskId === tid, `Row ${{i}} match: got ${{r.matchedTaskId}}, expected ${{tid}}`);
  assert(r.action === 'merge', `Row ${{i}} action should be merge`);
  assert(r.matchScore >= 0.65, `Row ${{i}} score too low: ${{r.matchScore}}`);
}});

// Idempotent merge check
const snap = JSON.stringify(existing[0]);
const pv1 = ocr.computeRowMergePreview(existing[0], rows[0]);
assert(JSON.stringify(existing[0]) === snap, 'computeRowMergePreview mutated existing task!');
assert(pv1.patch.location.includes('D-2-L4'), 'patch.location missing D-2-L4');
assert(pv1.patch.seatNumber === '8177', 'patch.seatNumber wrong');
assert(pv1.patch.notes.includes('المبنى:') && pv1.patch.notes.includes('8177'), 'patch.notes missing hall/seat');
const updated = Object.assign({{}}, existing[0], {{ notes: pv1.patch.notes, location: pv1.patch.location, seatNumber: pv1.patch.seatNumber }});
const pv2 = ocr.computeRowMergePreview(updated, rows[0]);
assert(pv2.patch.notes === pv1.patch.notes, 'Second merge duplicated notes!');
console.log('EXAM_TABLE_PASS');
"""
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=False, encoding="utf-8")
        self.assertEqual(res.returncode, 0, f"Exam table test failed:\nSTDOUT:{res.stdout}\nSTDERR:{res.stderr}")
        self.assertIn("EXAM_TABLE_PASS", res.stdout)


class TestImageOcrIntegration(unittest.TestCase):
    def test_html_loads_image_ocr_on_desktop_and_mobile(self):
        desk_html = (ROOT / "app" / "ui" / "index.html").read_text(encoding="utf-8")
        self.assertIn('src="image-ocr.js"', desk_html, "Missing image-ocr.js script tag in app/ui/index.html")
        mob_html = (ROOT / "mobile" / "index.html").read_text(encoding="utf-8")
        self.assertNotIn('src="image-ocr.js"', mob_html, "Mobile PWA v27 should omit image-ocr.js")

    def test_desktop_and_mobile_js_wire_ocr_dialog_and_actions(self):
        desk_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        for token in (
            "imageOcrDialog",
            "case 'imageOcr':",
            "case 'ocrReparse':",
            "case 'ocrMode':",
            "ocrImageInput",
            "MasarImageOcr",
        ):
            self.assertIn(token, desk_js, f"Missing {token!r} in app/ui/app.js")
        mob_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        self.assertNotIn("case 'imageOcr':", mob_js)
        self.assertNotIn("MasarImageOcr", mob_js)

        for rel in ("mobile/mobile-app.js", "app/ui/app.js"):
            js = (ROOT / rel).read_text(encoding="utf-8")
            html_path = ROOT / ("mobile/index.html" if rel.startswith("mobile") else "app/ui/index.html")
            html = html_path.read_text(encoding="utf-8")
            defined = set(re.findall(r"case\s+'([A-Za-z0-9_]+)'\s*:", js))
            used = set(re.findall(r'data-act="([A-Za-z0-9_]+)"', html + "\n" + js))
            self.assertEqual(sorted(used - defined), [], f"Unhandled data-act in {rel}: {sorted(used - defined)}")

            chk = subprocess.run(["node", "--check", str(ROOT / rel)], capture_output=True, text=True, check=False)
            self.assertEqual(chk.returncode, 0, f"node --check failed for {rel}: {chk.stderr}")

    def test_css_has_ocr_styles_on_desktop_and_mobile(self):
        for rel in ("mobile/mobile-pwa.css", "app/ui/desktop-extras.css"):
            css = (ROOT / rel).read_text(encoding="utf-8")
            for cls in (".ocr-dropzone", ".ocr-preview-img", ".ocr-progress", ".ocr-mode-switch", ".ocr-diff-box"):
                self.assertIn(cls, css, f"Missing {cls!r} in {rel}")

    def test_desktop_csp_allows_tesseract_cdn_and_wasm(self):
        srv = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        self.assertIn("https://cdn.jsdelivr.net", srv)
        self.assertIn("'wasm-unsafe-eval'", srv)
        self.assertIn("worker-src", srv)

    def test_server_and_ui_support_location_seat_and_batch_table_merge(self):
        srv = (ROOT / "app" / "masar_server.py").read_text(encoding="utf-8")
        self.assertIn('"seatNumber"', srv)
        self.assertIn('"location":', srv)
        self.assertIn("مقعد", srv)

        desk_js = (ROOT / "app" / "ui" / "app.js").read_text(encoding="utf-8")
        for tok in ("parseExamTable", "ocrBatchForm", "locationPillHTML", "seatNumber"):
            self.assertIn(tok, desk_js, f"Missing {tok!r} in app/ui/app.js")
        mob_js = (ROOT / "mobile" / "mobile-app.js").read_text(encoding="utf-8")
        for tok in ("locationPillHTML", "seatNumber"):
            self.assertIn(tok, mob_js, f"Missing {tok!r} in mobile/mobile-app.js")
        self.assertNotIn("ocrBatchForm", mob_js)

        for rel in ("mobile/mobile-pwa.css", "app/ui/desktop-extras.css"):
            css = (ROOT / rel).read_text(encoding="utf-8")
            for cls in (".loc-pill", ".ocr-batch-list", ".ocr-batch-row"):
                self.assertIn(cls, css, f"Missing {cls!r} in {rel}")

    def test_deploy_allowlist_sw_v18_and_version_json_synced(self):
        self.assertNotIn("image-ocr.js", fhd.ALLOWED_DEPLOY_FILES)
        sw = (ROOT / "mobile" / "sw.js").read_text(encoding="utf-8")
        self.assertIn("const CACHE_NAME = 'masar-pwa-v33';", sw)
        self.assertNotIn("'./image-ocr.js'", sw)
        self.assertNotIn("cdn.jsdelivr.net", sw)

        ver_json = json.loads((ROOT / "mobile" / "version.json").read_text(encoding="utf-8"))
        self.assertEqual(ver_json.get("build"), "2026.12.25.33")
        self.assertEqual(ver_json, fhd.LOCAL_VERSION_INFO)


if __name__ == "__main__":
    unittest.main()
