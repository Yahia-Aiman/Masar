#!/usr/bin/env python3
"""Comprehensive tests for Personal Grades Tracker (الدرجات):
- PDF table parsing across all 5 university layouts via PyMuPDF
- CSV (UTF-8-SIG & Windows-1256) and XLSX parsing + DTD security guard
- Privacy-First API & Auth matrix (admin-only upload/publish/list/delete, /api/state never leaks gradeSheets,
  non-admin backup export strips gradeSheets, /api/grades/me strictly ignores ?studentId=)
- Firebase snapshot excludes raw gradeSheets and syncs studentProfile + myGradesCache only
- Node VM rendering & XSS escaping checks for shared masar-personal-grades.js
"""

import base64
import io
import json
import shutil
import subprocess
import sys
import unittest
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "tests"))

import catalog_engine as ce
import firebase_sync as fsync
import grades_engine as ge
import masar_server as srv
from test_qa_cloud_login_and_settings import _IsolatedServerMixin


def _make_grid_pdf_bytes(headers, rows, margin_note=None, rtl_col_widths=None) -> bytes:
    """Draws a crisp bordered PDF table using PyMuPDF so `find_tables()` detects cells reliably."""
    pm = ge.pymupdf
    if pm is None:
        raise unittest.SkipTest("pymupdf not installed")
    doc = pm.open()
    page = doc.new_page(width=612, height=792)
    x0, y0 = 40, 60
    ncols = len(headers)
    col_widths = rtl_col_widths or [int(460 / ncols)] * ncols
    row_h = 26

    all_rows = [headers] + rows
    y = y0
    for r_idx, r in enumerate(all_rows):
        x = x0
        for c_idx, val in enumerate(r):
            w = col_widths[c_idx]
            rect = pm.Rect(x, y, x + w, y + row_h)
            fill = (0.85, 0.85, 0.85) if r_idx == 0 else None
            page.draw_rect(rect, color=(0, 0, 0), fill=fill, width=0.8)
            txt = str(val if val is not None else "")
            if txt:
                page.insert_text((x + 5, y + 17), txt, fontsize=9, fontname="helv")
            x += w
        y += row_h

    if margin_note:
        note_text, nx, ny = margin_note
        page.insert_text((nx, ny), note_text, fontsize=9, fontname="helv")

    data = doc.tobytes()
    doc.close()
    return data


def _make_minimal_xlsx_bytes(headers, rows) -> bytes:
    """Builds a minimal valid OOXML .xlsx zip in memory (no openpyxl required)."""
    def xml_esc(v):
        return (
            str(v if v is not None else "")
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace('"', "&quot;")
        )

    strings = []
    str_map = {}

    def sidx(text):
        key = str(text)
        if key not in str_map:
            str_map[key] = len(strings)
            strings.append(key)
        return str_map[key]

    sheet_rows_xml = []
    for r_i, row in enumerate([headers] + rows, start=1):
        cells = []
        for c_i, val in enumerate(row):
            col_let = chr(ord("A") + c_i)
            ref = f"{col_let}{r_i}"
            if val is None or val == "":
                continue
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                cells.append(f'<c r="{ref}"><v>{val}</v></c>')
            else:
                cells.append(f'<c r="{ref}" t="s"><v>{sidx(val)}</v></c>')
        sheet_rows_xml.append(f'<row r="{r_i}">{"".join(cells)}</row>')

    si_xml = "".join(f"<si><t>{xml_esc(s)}</t></si>" for s in strings)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.sharedStrings+xml"/>'
            "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            '<sheets><sheet name="Grades" sheetId="1" r:id="rId1"/></sheets>'
            "</workbook>",
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "xl/sharedStrings.xml",
            f'<?xml version="1.0" encoding="UTF-8"?>'
            f'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="{len(strings)}" uniqueCount="{len(strings)}">'
            f"{si_xml}</sst>",
        )
        zf.writestr(
            "xl/worksheets/sheet1.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            f'<sheetData>{"".join(sheet_rows_xml)}</sheetData>'
            "</worksheet>",
        )
    return buf.getvalue()


class TestGradesEngineParsing(unittest.TestCase):
    def test_layout1_id_name_quiz_with_stray_margin_number(self):
        pdf = _make_grid_pdf_bytes(
            ["Student ID", "Student Name", "Quiz 1 (10)"],
            [
                ["2205180", "Ahmed Basiouny", "10"],
                ["2305429", "Omar Ali", "1.5"],
                ["2405108", "Moamen Bilal", ""],
                ["2505065", "Omar Mahmoud", "4"],
            ],
            margin_note=("2505009", 530, 140),
            rtl_col_widths=[110, 240, 110],
        )
        res = ge.parse_grade_file(pdf, "quiz1.pdf")
        self.assertTrue(res["ok"], res)
        self.assertEqual(len(res["assessments"]), 1)
        self.assertEqual(res["assessments"][0]["maxScore"], 10.0)
        ids = [r["studentId"] for r in res["rows"]]
        self.assertEqual(ids, ["2205180", "2305429", "2405108", "2505065"])
        self.assertNotIn("2505009", ids)
        k = res["assessments"][0]["key"]
        by_id = {r["studentId"]: r for r in res["rows"]}
        self.assertEqual(by_id["2305429"]["scores"][k], 1.5)
        self.assertIsNone(by_id["2405108"]["scores"][k])
        self.assertTrue(by_id["2405108"]["absent"][k])

    def test_layout2_multi_assessment_columns(self):
        pdf = _make_grid_pdf_bytes(
            ["Code", "Student Name", "Quiz2 (10)", "Quiz1 (10)"],
            [
                ["26088", "Mohamed Abdelbary", "", "3"],
                ["2205047", "Mohamed Sherif", "10", "10"],
                ["2305078", "Ahmed Reda", "1.5", "2"],
            ],
            rtl_col_widths=[90, 190, 90, 90],
        )
        res = ge.parse_grade_file(pdf, "quizzes.pdf")
        self.assertTrue(res["ok"], res)
        self.assertEqual(len(res["assessments"]), 2)
        names = [a["name"] for a in res["assessments"]]
        self.assertTrue(any("Quiz2" in n for n in names))
        self.assertTrue(any("Quiz1" in n for n in names))
        by_id = {r["studentId"]: r for r in res["rows"]}
        k_q2 = next(a["key"] for a in res["assessments"] if "Quiz2" in a["name"])
        k_q1 = next(a["key"] for a in res["assessments"] if "Quiz1" in a["name"])
        self.assertIsNone(by_id["26088"]["scores"][k_q2])
        self.assertEqual(by_id["26088"]["scores"][k_q1], 3.0)
        self.assertEqual(by_id["2305078"]["scores"][k_q2], 1.5)

    def test_layout3_group_section_index_id_quiz_no_name(self):
        pdf = _make_grid_pdf_bytes(
            ["Group", "Sec", "No.", "Student ID", "QUIZ 1"],
            [
                ["Group 1", "Sec (1)", "1", "2605001", "1"],
                ["", "", "2", "2605033", "5"],
                ["", "", "3", "2605057", "3"],
                ["", "", "4", "2605061", ""],
            ],
            rtl_col_widths=[80, 80, 50, 150, 100],
        )
        res = ge.parse_grade_file(pdf, "sec1.pdf", default_max_score=10)
        self.assertTrue(res["ok"], res)
        ids = [r["studentId"] for r in res["rows"]]
        self.assertEqual(ids, ["2605001", "2605033", "2605057", "2605061"])
        k = res["assessments"][0]["key"]
        by_id = {r["studentId"]: r for r in res["rows"]}
        self.assertEqual(by_id["2605033"]["scores"][k], 5.0)
        self.assertEqual(by_id["2605033"]["studentName"], "")

    def test_layout4_rtl_total_name_id_index(self):
        pdf = _make_grid_pdf_bytes(
            ["Total 20", "Name", "ID", "#"],
            [
                ["18", "Ahmed Hassan", "2205005", "1"],
                ["14", "Mohamed Sherif", "2205047", "2"],
                ["15", "", "2505041", "3"],
            ],
            rtl_col_widths=[90, 210, 110, 50],
        )
        res = ge.parse_grade_file(pdf, "rtl_total.pdf")
        self.assertTrue(res["ok"], res)
        self.assertEqual(res["assessments"][0]["maxScore"], 20.0)
        k = res["assessments"][0]["key"]
        by_id = {r["studentId"]: r for r in res["rows"]}
        self.assertEqual(by_id["2205005"]["scores"][k], 18.0)
        self.assertEqual(by_id["2505041"]["scores"][k], 15.0)

    def test_layout5_minimal_two_column_id_total(self):
        pdf = _make_grid_pdf_bytes(
            ["ID", "Total"],
            [
                ["2205005", "13"],
                ["2205047", "12"],
                ["2305078", "12"],
            ],
            rtl_col_widths=[230, 230],
        )
        res = ge.parse_grade_file(pdf, "minimal.pdf", default_assessment="Total", default_max_score=15)
        self.assertTrue(res["ok"], res)
        self.assertEqual(len(res["rows"]), 3)
        k = res["assessments"][0]["key"]
        self.assertEqual(res["assessments"][0]["maxScore"], 15.0)
        self.assertEqual(res["rows"][0]["scores"][k], 13.0)

    def test_arabic_headers_csv_and_cp1256(self):
        csv_text = "الرقم الجامعي,الاسم,Quiz 1 (10)\n٢٥٠٥٠٦٥,أحمد محمد علي,8.5\n2505099,سارة حسن,غائب\n"
        res_utf8 = ge.parse_grade_file(csv_text.encode("utf-8-sig"), "grades.csv")
        self.assertTrue(res_utf8["ok"], res_utf8)
        self.assertEqual([r["studentId"] for r in res_utf8["rows"]], ["2505065", "2505099"])
        k = res_utf8["assessments"][0]["key"]
        self.assertEqual(res_utf8["rows"][0]["scores"][k], 8.5)
        self.assertTrue(res_utf8["rows"][1]["absent"][k])

        res_cp = ge.parse_grade_file("الرقم الجامعي,الاسم,كويز 1 (10)\n2505065,أحمد علي,9\n".encode("cp1256"), "grades_ar.csv")
        self.assertTrue(res_cp["ok"], res_cp)
        self.assertEqual(res_cp["rows"][0]["studentId"], "2505065")

    def test_xlsx_parsing_and_dtd_rejection(self):
        xlsx = _make_minimal_xlsx_bytes(
            ["الرقم الجامعي", "الاسم", "Midterm (20)"],
            [
                [2505065, "عمر محمود", 17.5],
                [2505099, "ندى خالد", ""],
            ],
        )
        res = ge.parse_grade_file(xlsx, "midterm.xlsx")
        self.assertTrue(res["ok"], res)
        self.assertEqual(res["assessments"][0]["maxScore"], 20.0)
        k = res["assessments"][0]["key"]
        self.assertEqual(res["rows"][0]["scores"][k], 17.5)
        self.assertTrue(res["rows"][1]["absent"][k])

        bad_buf = io.BytesIO()
        with zipfile.ZipFile(bad_buf, "w") as zf:
            zf.writestr("xl/workbook.xml", '<!DOCTYPE foo [<!ENTITY xxe "boom">]><workbook/>')
        with self.assertRaises(ValueError):
            ge.parse_grade_file(bad_buf.getvalue(), "evil.xlsx")

    def test_running_totals_and_absent_handling(self):
        sheets = [
            ge.normalize_grade_sheet({
                "courseId": "c_la",
                "courseName": "Linear Algebra",
                "assessmentName": "Quiz 1",
                "maxScore": 10,
                "records": [
                    {"studentId": "2505065", "studentName": "Omar", "score": 8.5, "absent": False},
                    {"studentId": "2505099", "studentName": "Other Student", "score": 2.0, "absent": False},
                ],
            }),
            ge.normalize_grade_sheet({
                "courseId": "c_la",
                "courseName": "Linear Algebra",
                "assessmentName": "Midterm",
                "maxScore": 20,
                "records": [
                    {"studentId": "2505065", "studentName": "Omar", "score": 17.0, "absent": False},
                ],
            }),
            ge.normalize_grade_sheet({
                "courseId": "c_la",
                "courseName": "Linear Algebra",
                "assessmentName": "Lab 1",
                "maxScore": 5,
                "records": [
                    {"studentId": "2505065", "studentName": "Omar", "score": None, "absent": True},
                ],
            }),
        ]
        res = ge.build_student_personal_grades(sheets, {"fullName": "Omar", "universityId": "2505065"}, [])
        self.assertTrue(res["ok"])
        self.assertFalse(res["needsOnboarding"])
        self.assertEqual(res["summary"]["totalEarned"], 25.5)
        self.assertEqual(res["summary"]["totalGradedMax"], 30.0)
        self.assertEqual(res["summary"]["percentage"], 85.0)
        raw_json = json.dumps(res, ensure_ascii=False)
        self.assertNotIn("2505099", raw_json)
        self.assertNotIn("Other Student", raw_json)
        self.assertNotIn("matchedName", raw_json)

    def test_numbered_assessments_without_parens_stay_distinct(self):
        pdf = _make_grid_pdf_bytes(
            ["Student ID", "Student Name", "Quiz 1", "Quiz 2"],
            [
                ["2505065", "Omar Mahmoud", "7", "9"],
                ["2505099", "Sara Hassan", "8", "6"],
            ],
            rtl_col_widths=[100, 180, 90, 90],
        )
        res = ge.parse_grade_file(pdf, "quizzes_no_parens.pdf")
        self.assertTrue(res["ok"], res)
        self.assertEqual(len(res["assessments"]), 2)
        names = [a["name"] for a in res["assessments"]]
        self.assertEqual(names, ["Quiz 1", "Quiz 2"])
        self.assertNotEqual(res["assessments"][0]["maxScore"], 1.0)
        self.assertNotEqual(res["assessments"][1]["maxScore"], 2.0)

    def test_arabic_group_column_is_ignored_not_scored(self):
        csv_text = "المجموعة,السكشن,م,الرقم الجامعي,الاسم,كويز 1 (10)\n1,Sec (1),1,2505065,أحمد علي,8.5\n1,Sec (1),2,2505099,سارة حسن,9\n"
        res = ge.parse_grade_file(csv_text.encode("utf-8-sig"), "group_ar.csv")
        self.assertTrue(res["ok"], res)
        self.assertEqual(len(res["assessments"]), 1)
        self.assertNotIn("مجموعة", res["assessments"][0]["name"])
        k = res["assessments"][0]["key"]
        self.assertEqual(res["rows"][0]["scores"][k], 8.5)

    def test_utf16_dtd_xlsx_and_nan_score_rejected(self):
        bad_buf = io.BytesIO()
        with zipfile.ZipFile(bad_buf, "w") as zf:
            zf.writestr("xl/worksheets/sheet1.xml", '<?xml version="1.0" encoding="UTF-16"?><!DOCTYPE x [<!ENTITY a "b">]><worksheet/>'.encode("utf-16"))
        with self.assertRaises(ValueError):
            ge.parse_grade_file(bad_buf.getvalue(), "utf16_evil.xlsx")

        nan_sheet = ge.normalize_grade_sheet({
            "courseName": "Linear Algebra",
            "assessmentName": "Quiz 1",
            "maxScore": 10,
            "records": [
                {"studentId": "2505065", "studentName": "Omar", "score": float("nan"), "absent": False},
                {"studentId": "2505099", "studentName": "Sara", "score": 8.0, "absent": False},
            ],
        })
        self.assertNotIn("2505065", nan_sheet["records"])
        self.assertIn("2505099", nan_sheet["records"])

    def test_stale_sheet_course_id_merges_with_recreated_course_no_duplicate(self):
        sheets = [
            ge.normalize_grade_sheet({
                "courseId": "crs_old_deleted",
                "courseName": "Discrete fall 2026",
                "courseCode": "",
                "assessmentName": "Quiz 1",
                "maxScore": 10,
                "records": [{"studentId": "2605560", "studentName": "Student", "score": 8.0, "absent": False}],
            }),
            ge.normalize_grade_sheet({
                "courseId": "crs_old_deleted",
                "courseName": "Discrete fall 2026",
                "courseCode": "",
                "assessmentName": "Quiz 2",
                "maxScore": 10,
                "records": [{"studentId": "2605560", "studentName": "Student", "score": 10.0, "absent": False}],
            }),
        ]
        courses = [
            {"id": "crs_new_1", "catalogCourseId": "cat_743d", "name": "Discrete fall 2026", "code": "CRS102", "color": "#59daba"},
        ]
        res = ge.build_student_personal_grades(sheets, {"fullName": "Student", "universityId": "2605560"}, courses)
        self.assertEqual(len(res["courses"]), 1)
        card = res["courses"][0]
        self.assertTrue(card["hasPublishedGrades"])
        self.assertEqual(card["courseId"], "crs_new_1")
        self.assertEqual(card["courseCode"], "CRS102")
        self.assertEqual(len(card["assessments"]), 2)

    def test_sheet_with_catalog_id_merges_with_enrolled_course_and_dedups_pending(self):
        sheets = [
            ge.normalize_grade_sheet({
                "courseId": "cat_1",
                "courseName": "Discrete",
                "assessmentName": "Midterm",
                "maxScore": 20,
                "records": [{"studentId": "2605560", "studentName": "Student", "score": 18.0, "absent": False}],
            }),
        ]
        courses = [
            {"id": "crs_1", "catalogCourseId": "cat_1", "name": "Discrete", "code": "CRS102", "color": "#59daba"},
            {"id": "cat_1", "name": "Discrete", "code": "CRS102", "color": "#59daba"},
            {"id": "crs_2", "catalogCourseId": "cat_2", "name": "Linear Algebra", "code": "CRS101", "color": "#86adff"},
            {"id": "cat_2", "name": "Linear Algebra", "code": "CRS101", "color": "#86adff"},
        ]
        res = ge.build_student_personal_grades(sheets, {"fullName": "Student", "universityId": "2605560"}, courses)
        self.assertEqual(len(res["courses"]), 2)
        by_name = {c["courseName"]: c for c in res["courses"]}
        self.assertTrue(by_name["Discrete"]["hasPublishedGrades"])
        self.assertEqual(by_name["Discrete"]["courseId"], "crs_1")
        self.assertFalse(by_name["Linear Algebra"]["hasPublishedGrades"])

    def test_sanitize_personal_grades_cache_deduplicates_legacy_cards(self):
        raw_cache = {
            "ok": True,
            "profile": {"fullName": "Student", "universityId": "2605560"},
            "courses": [
                {
                    "courseId": "crs_new_1",
                    "courseName": "Discrete fall 2026",
                    "courseCode": "CRS102",
                    "color": "#59daba",
                    "hasPublishedGrades": False,
                    "assessments": [],
                    "earnedTotal": 0,
                    "gradedMaxTotal": 0,
                    "percentage": 0,
                },
                {
                    "courseId": "crs_old_1",
                    "courseName": "Discrete fall 2026",
                    "courseCode": "CRS102",
                    "color": "#59daba",
                    "hasPublishedGrades": True,
                    "assessments": [{"sheetId": "gs_1", "name": "Quiz 1", "score": 8.0, "maxScore": 10.0, "absent": False, "percentage": 80.0}],
                    "earnedTotal": 8.0,
                    "gradedMaxTotal": 10.0,
                    "percentage": 80.0,
                },
                {
                    "courseId": "crs_2",
                    "courseName": "Programming I",
                    "courseCode": "CRS100",
                    "color": "#c099ff",
                    "hasPublishedGrades": False,
                    "assessments": [],
                    "earnedTotal": 0,
                    "gradedMaxTotal": 0,
                    "percentage": 0,
                },
            ],
            "summary": {"totalEarned": 8.0, "totalGradedMax": 10.0, "percentage": 80.0, "assessmentCount": 1, "courseCount": 1},
        }
        cleaned = ge.sanitize_personal_grades_cache(raw_cache)
        self.assertEqual(len(cleaned["courses"]), 2)
        discrete = next(c for c in cleaned["courses"] if c["courseName"] == "Discrete fall 2026")
        self.assertTrue(discrete["hasPublishedGrades"])
        self.assertEqual(len(discrete["assessments"]), 1)

    def test_sanitize_cache_merges_distinct_assessments_and_recomputes_summary(self):
        raw_cache = {
            "ok": True,
            "profile": {"fullName": "Student", "universityId": "2605560"},
            "courses": [
                {
                    "courseId": "crs_old",
                    "courseName": "Discrete fall 2026",
                    "courseCode": "",
                    "color": "#59daba",
                    "hasPublishedGrades": True,
                    "assessments": [{"sheetId": "gs_1", "name": "Quiz 1", "score": 8.0, "maxScore": 10.0, "absent": False, "percentage": 80.0}],
                    "earnedTotal": 8.0,
                    "gradedMaxTotal": 10.0,
                    "percentage": 80.0,
                },
                {
                    "courseId": "crs_new",
                    "courseName": "Discrete fall 2026",
                    "courseCode": "CRS102",
                    "color": "#59daba",
                    "hasPublishedGrades": True,
                    "assessments": [
                        {"sheetId": "gs_1", "name": "Quiz 1", "score": 8.0, "maxScore": 10.0, "absent": False, "percentage": 80.0},
                        {"sheetId": "gs_2", "name": "Quiz 2", "score": 9.0, "maxScore": 10.0, "absent": False, "percentage": 90.0},
                    ],
                    "earnedTotal": 17.0,
                    "gradedMaxTotal": 20.0,
                    "percentage": 85.0,
                },
                {
                    "courseId": "crs_math",
                    "courseName": "",
                    "courseCode": "",
                    "color": "#86adff",
                    "hasPublishedGrades": True,
                    "assessments": [{"sheetId": "gs_m", "name": "Mid", "score": 15.0, "maxScore": 20.0, "absent": False, "percentage": 75.0}],
                    "earnedTotal": 15.0,
                    "gradedMaxTotal": 20.0,
                    "percentage": 75.0,
                },
                {
                    "courseId": "crs_phys",
                    "courseName": "   ",
                    "courseCode": "",
                    "color": "#c099ff",
                    "hasPublishedGrades": True,
                    "assessments": [{"sheetId": "gs_p", "name": "Mid", "score": 14.0, "maxScore": 20.0, "absent": False, "percentage": 70.0}],
                    "earnedTotal": 14.0,
                    "gradedMaxTotal": 20.0,
                    "percentage": 70.0,
                },
            ],
            "summary": {"totalEarned": 999.0, "totalGradedMax": 999.0, "percentage": 100.0, "assessmentCount": 99, "courseCount": 99},
        }
        cleaned = ge.sanitize_personal_grades_cache(raw_cache)
        self.assertEqual(len(cleaned["courses"]), 3)
        disc = next(c for c in cleaned["courses"] if c["courseName"] == "Discrete fall 2026")
        self.assertEqual(len(disc["assessments"]), 2)
        self.assertEqual(disc["courseCode"], "CRS102")
        self.assertEqual(disc["earnedTotal"], 17.0)
        self.assertEqual(disc["gradedMaxTotal"], 20.0)
        self.assertEqual(cleaned["summary"]["totalEarned"], 46.0)
        self.assertEqual(cleaned["summary"]["totalGradedMax"], 60.0)
        self.assertEqual(cleaned["summary"]["assessmentCount"], 4)
        self.assertEqual(cleaned["summary"]["courseCount"], 3)

    def test_reversed_sheet_order_still_merges_and_promotes_course_metadata(self):
        sheets = [
            {
                "id": "gs_a",
                "courseId": "crs_stale",
                "courseName": "Discrete",
                "courseCode": "",
                "assessmentName": "Quiz 1",
                "maxScore": 10.0,
                "records": {"2605560": {"studentId": "2605560", "studentName": "Student", "score": 7.0, "absent": False, "status": "graded"}},
            },
            {
                "id": "gs_b",
                "courseId": "crs_new",
                "courseName": "Discrete",
                "courseCode": "",
                "assessmentName": "Quiz 2",
                "maxScore": 10.0,
                "records": {"2605560": {"studentId": "2605560", "studentName": "Student", "score": 9.0, "absent": False, "status": "graded"}},
            },
        ]
        courses = [
            {"id": "crs_new", "catalogCourseId": "cat_1", "name": "Discrete Math", "code": "CRS102", "color": "#59daba"},
        ]
        res = ge.build_student_personal_grades(sheets, {"fullName": "Student", "universityId": "2605560"}, courses)
        self.assertEqual(len(res["courses"]), 1)
        card = res["courses"][0]
        self.assertEqual(card["courseId"], "crs_new")
        self.assertEqual(card["courseName"], "Discrete Math")
        self.assertEqual(card["courseCode"], "CRS102")
        self.assertEqual(len(card["assessments"]), 2)
        self.assertEqual(card["earnedTotal"], 16.0)


class TestPersonalGradesApiAndPrivacy(unittest.TestCase, _IsolatedServerMixin):
    def setUp(self):
        self.start_isolated_server()

    def tearDown(self):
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

    def test_auth_privacy_isolation_and_lifecycle(self):
        for asset in ("/masar-personal-grades.js", "/masar-personal-grades.css"):
            code, _ = self._req("GET", asset, auth=False)
            self.assertEqual(code, 200, asset)

        code, _ = self._req("GET", "/api/grades/me", auth=False)
        self.assertIn(code, (401, 403))
        code, _ = self._req("GET", "/api/grades/admin/sheets", auth=False)
        self.assertIn(code, (401, 403))
        code, _ = self._req("POST", "/api/grades/admin/parse", {}, auth=True)
        self.assertIn(code, (401, 403))
        code, _ = self._req("POST", "/api/grades/admin/publish", {}, auth=True)
        self.assertIn(code, (401, 403))

        code, me0 = self._req("GET", "/api/grades/me")
        self.assertEqual(code, 200)
        self.assertTrue(me0["needsOnboarding"])

        with srv.DB_LOCK:
            srv.DB.setdefault("settings", {})["adminPasscodeHash"] = ce.hash_admin_passcode("TestAdmin#123")
            srv.save_db(srv.DB)
        code, login = self._req("POST", "/api/catalog/admin/login", {"passcode": "TestAdmin#123"})
        self.assertEqual(code, 200, login)
        admin_tok = login["token"]

        csv_b64 = base64.b64encode("ID,Name,Quiz 1 (10)\n2505065,Omar Mahmoud,8.5\n2505099,Secret Student,9.5\n".encode("utf-8")).decode("ascii")
        code, parsed = self._req(
            "POST",
            "/api/grades/admin/parse",
            {"fileName": "la_q1.csv", "base64Data": csv_b64},
            admin_token=admin_tok,
        )
        self.assertEqual(code, 200, parsed)
        col_key = parsed["assessments"][0]["key"]

        code, pub = self._req(
            "POST",
            "/api/grades/admin/publish",
            {
                "courseName": "Linear Algebra",
                "courseCode": "MATH101",
                "sheets": [{
                    "assessmentName": "Quiz 1",
                    "maxScore": 10,
                    "rows": [
                        {"studentId": r["studentId"], "studentName": r["studentName"], "score": r["scores"][col_key], "absent": r["absent"][col_key]}
                        for r in parsed["rows"]
                    ],
                }],
            },
            admin_token=admin_tok,
        )
        self.assertEqual(code, 200, pub)
        sheet_id = pub["sheets"][0]["id"]

        code, st = self._req("GET", "/api/state")
        self.assertEqual(code, 200)
        self.assertNotIn("gradeSheets", st)
        self.assertNotIn("Secret Student", json.dumps(st, ensure_ascii=False))

        code, exp = self._req("GET", "/api/backup/export")
        self.assertEqual(code, 200)
        self.assertNotIn("gradeSheets", exp)
        self.assertNotIn("Secret Student", json.dumps(exp, ensure_ascii=False))

        code, saved = self._req("POST", "/api/profile/student", {"fullName": "Omar Mahmoud", "universityId": "2505065"})
        self.assertEqual(code, 200, saved)
        self.assertEqual(saved["personalGrades"]["summary"]["totalEarned"], 8.5)

        code, me_tampered = self._req("GET", "/api/grades/me?studentId=2505099")
        self.assertEqual(code, 200)
        dump = json.dumps(me_tampered, ensure_ascii=False)
        self.assertIn("2505065", dump)
        self.assertNotIn("2505099", dump)
        self.assertNotIn("Secret Student", dump)

        code, lst = self._req("GET", "/api/grades/admin/sheets", admin_token=admin_tok)
        self.assertEqual(code, 200)
        self.assertEqual(len(lst["sheets"]), 1)

        # 8b. Multi-section publish MERGES records by default; replaceAll overwrites!
        code, pub2 = self._req(
            "POST",
            "/api/grades/admin/publish",
            {
                "courseName": "Linear Algebra",
                "courseCode": "MATH101",
                "sheets": [{
                    "assessmentName": "Quiz 1",
                    "maxScore": 10,
                    "rows": [{"studentId": "2605001", "studentName": "Sec 2 Student", "score": 7.0, "absent": False}],
                }],
            },
            admin_token=admin_tok,
        )
        self.assertEqual(code, 200, pub2)
        self.assertEqual(pub2["sheets"][0]["recordCount"], 3)

        # Non-admin /api/backup/import MUST NOT overwrite gradeSheets
        code, imp = self._req(
            "POST",
            "/api/backup/import",
            {"data": {"gradeSheets": [{"id": "gs_evil", "courseName": "Fake", "assessmentName": "Q1", "maxScore": 10, "records": {"2505065": {"studentId": "2505065", "score": 10, "absent": False}}}]}},
        )
        self.assertEqual(code, 200, imp)
        code, lst_after_imp = self._req("GET", "/api/grades/admin/sheets", admin_token=admin_tok)
        self.assertEqual(code, 200)
        self.assertEqual(lst_after_imp["sheets"][0]["id"], sheet_id)
        self.assertEqual(lst_after_imp["sheets"][0]["recordCount"], 3)

        # Explicit replaceAll=True replaces previous records
        code, pub3 = self._req(
            "POST",
            "/api/grades/admin/publish",
            {
                "courseName": "Linear Algebra",
                "courseCode": "MATH101",
                "replaceAll": True,
                "sheets": [{
                    "assessmentName": "Quiz 1",
                    "maxScore": 10,
                    "rows": [{"studentId": "2605001", "studentName": "Sec 2 Only", "score": 9.0, "absent": False}],
                }],
            },
            admin_token=admin_tok,
        )
        self.assertEqual(code, 200, pub3)
        self.assertEqual(pub3["sheets"][0]["recordCount"], 1)

        # 8c. Admin edit sheet in place (metadata + student edit/add/remove + NaN rejection)
        code, _ = self._req("POST", f"/api/grades/admin/sheets/{sheet_id}/update", {"assessmentName": "Bad"}, auth=True)
        self.assertIn(code, (401, 403))

        code, upd = self._req(
            "POST",
            f"/api/grades/admin/sheets/{sheet_id}/update",
            {
                "courseName": "Linear Algebra II",
                "courseCode": "MATH102",
                "assessmentName": "Midterm Exam",
                "maxScore": 20,
                "rows": [
                    {"studentId": "2505065", "studentName": "Omar Mahmoud", "score": 18.5, "absent": False},
                    {"studentId": "2605099", "studentName": "Added Student", "score": 15.0, "absent": False},
                ],
            },
            admin_token=admin_tok,
        )
        self.assertEqual(code, 200, upd)
        self.assertEqual(upd["sheet"]["id"], sheet_id)
        self.assertEqual(upd["sheet"]["courseName"], "Linear Algebra II")
        self.assertEqual(upd["sheet"]["assessmentName"], "Midterm Exam")
        self.assertEqual(upd["sheet"]["maxScore"], 20.0)
        self.assertEqual(upd["sheet"]["recordCount"], 2)

        # Restore student profile after backup import test and verify in-place edit reflects immediately
        code, _ = self._req("POST", "/api/profile/student", {"fullName": "Omar Mahmoud", "universityId": "2505065"})
        self.assertEqual(code, 200)
        code, me_upd = self._req("GET", "/api/grades/me")
        self.assertEqual(code, 200)
        self.assertEqual(me_upd["summary"]["totalEarned"], 18.5)
        self.assertEqual(me_upd["summary"]["totalGradedMax"], 20.0)
        self.assertEqual(me_upd["courses"][0]["assessments"][0]["name"], "Midterm Exam")

        # Invalid maxScore rejected cleanly
        code, bad_upd = self._req(
            "POST",
            f"/api/grades/admin/sheets/{sheet_id}/update",
            {"maxScore": 0},
            admin_token=admin_tok,
        )
        self.assertEqual(code, 400, bad_upd)

        code, deleted = self._req("POST", f"/api/grades/admin/sheets/{sheet_id}/delete", {}, admin_token=admin_tok)
        self.assertEqual(code, 200, deleted)
        code, me_after = self._req("GET", "/api/grades/me")
        self.assertEqual(code, 200)
        self.assertEqual(me_after["summary"]["assessmentCount"], 0)

    def test_friend_distribution_locks_university_id_after_first_bind(self):
        from unittest import mock
        with mock.patch.object(srv, "is_friend_distribution", return_value=True):
            # 1. First bind succeeds
            code, res1 = self._req("POST", "/api/profile/student", {"fullName": "Student A", "universityId": "2505111"})
            self.assertEqual(code, 200, res1)
            self.assertEqual(res1["profile"]["universityId"], "2505111")

            # 2. Updating fullName with the SAME universityId succeeds
            code, res2 = self._req("POST", "/api/profile/student", {"fullName": "Student A Updated", "universityId": "2505111"})
            self.assertEqual(code, 200, res2)
            self.assertEqual(res2["profile"]["fullName"], "Student A Updated")

            # 3. Attempting to switch universityId to a friend's ID is rejected with 403
            code, res3 = self._req("POST", "/api/profile/student", {"fullName": "Student A Updated", "universityId": "2505999"})
            self.assertEqual(code, 403, res3)
            self.assertFalse(res3.get("ok", True))

        # Shared UI locks input & matches byte-for-byte
        desk_pg = (ROOT / "app" / "ui" / "masar-personal-grades.js").read_text(encoding="utf-8")
        mob_pg = (ROOT / "mobile" / "masar-personal-grades.js").read_text(encoding="utf-8")
        self.assertEqual(desk_pg, mob_pg)
        self.assertIn("function isUniversityIdLocked(", desk_pg)
        self.assertIn("readonly disabled aria-readonly=\"true\"", desk_pg)


class TestFirebaseSyncGradesPrivacy(unittest.TestCase):
    def test_cloud_snapshot_includes_profile_and_my_grades_only(self):
        local_db = srv.default_db()
        local_db["settings"]["studentProfile"] = {"fullName": "Omar", "universityId": "2505065", "updatedAt": "2026-12-24T12:00:00Z"}
        local_db["gradeSheets"] = [{"id": "gs_1", "courseName": "LA", "assessmentName": "Q1", "maxScore": 10, "records": [{"studentId": "2505099", "studentName": "Secret", "score": 9}]}]
        local_db["myGradesCache"] = {"ok": True, "profile": {"fullName": "Omar", "universityId": "2505065"}, "courses": [], "summary": {"totalEarned": 8.5, "totalGradedMax": 10, "percentage": 85}}

        snap = fsync.build_cloud_snapshot(local_db)
        self.assertNotIn("gradeSheets", snap)
        self.assertNotIn("Secret", json.dumps(snap, ensure_ascii=False))
        self.assertEqual(snap["settings"]["studentProfile"]["universityId"], "2505065")
        self.assertEqual(snap["myGradesCache"]["summary"]["totalEarned"], 8.5)

    def test_per_student_grade_payloads_dedups_courses_catalog_and_skips_unpublished(self):
        db = {
            "courses": [
                {"id": "crs_new_1", "catalogCourseId": "cat_1", "name": "Discrete fall 2026", "code": "CRS102", "color": "#59daba"},
                {"id": "crs_new_2", "catalogCourseId": "cat_2", "name": "Programming I", "code": "CRS100", "color": "#c099ff"},
            ],
            "catalog": {
                "courses": [
                    {"id": "cat_1", "name": "Discrete fall 2026", "code": "CRS102", "published": True},
                    {"id": "cat_2", "name": "Programming I", "code": "CRS100", "published": True},
                    {"id": "cat_pub_3", "name": "Extra Published", "code": "CRS109", "published": True},
                    {"id": "cat_draft_4", "name": "Hidden Draft", "code": "CRS199", "published": False},
                ]
            },
            "gradeSheets": [
                ge.normalize_grade_sheet({
                    "courseId": "crs_old_deleted",
                    "courseName": "Discrete fall 2026",
                    "assessmentName": "Quiz 1",
                    "maxScore": 10,
                    "records": [{"studentId": "2605560", "studentName": "Student", "score": 9.0, "absent": False}],
                }),
            ],
        }
        payloads = fsync.build_per_student_grade_payloads(db)
        self.assertIn("2605560", payloads)
        courses = payloads["2605560"]["courses"]
        names = [c["courseName"] for c in courses]
        self.assertEqual(len(courses), 3, names)
        self.assertEqual(len(set(names)), 3, names)
        self.assertNotIn("Hidden Draft", names)
        by_name = {c["courseName"]: c for c in courses}
        self.assertTrue(by_name["Discrete fall 2026"]["hasPublishedGrades"])
        self.assertFalse(by_name["Programming I"]["hasPublishedGrades"])
        self.assertFalse(by_name["Extra Published"]["hasPublishedGrades"])


class TestPersonalGradesModuleNodeVM(unittest.TestCase):
    def test_onboarding_course_cards_and_xss_escaping(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        js_path = str((ROOT / "app" / "ui" / "masar-personal-grades.js").resolve()).replace("\\", "/")
        script = f"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync('{js_path}', 'utf8');
const ctx = {{
  window: null,
  globalThis: null,
  location: {{ hostname: 'masar.web.app' }},
  localStorage: {{ getItem: () => null, setItem: () => {{}} }},
  Date, Math, Number, String, Array, Object, JSON, RegExp, Boolean, parseInt,
}};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInNewContext(code, ctx);
const PG = ctx.MasarPersonalGrades;
const assert = (c, m) => {{ if (!c) throw new Error(m); }};

const htmlOnboard = PG.renderSection({{ courses: [], studentProfile: {{ fullName: '', universityId: '' }} }});
assert(htmlOnboard.includes('data-pg-form="profile"'), 'Missing onboarding form');
assert(!/\\s(onclick|onchange|oninput|onsubmit|onerror|onload)=/i.test(htmlOnboard), 'Inline handler in onboarding');

const htmlDash = PG.renderSection({{
  courses: [],
  studentProfile: {{ fullName: '<img src=x onerror=alert(1)>', universityId: '2505065' }},
  myGradesCache: {{
    ok: true,
    profile: {{ fullName: '<script>evil()</script>', universityId: '2505065' }},
    summary: {{ totalEarned: 25.5, totalGradedMax: 30, percentage: 85, assessmentCount: 2, courseCount: 1 }},
    courses: [{{
      courseId: 'c1',
      courseName: 'Linear <b>Algebra</b>',
      courseCode: 'MATH101',
      color: 'javascript:alert(1)',
      earnedTotal: 25.5,
      gradedMaxTotal: 30,
      percentage: 85,
      hasPublishedGrades: true,
      assessments: [
        {{ name: 'Quiz 1', score: 8.5, maxScore: 10, percentage: 85, absent: false }},
        {{ name: 'Midterm', score: 17, maxScore: 20, percentage: 85, absent: false }},
      ],
    }}],
  }},
}});
assert(htmlDash.includes('25.5 / 30'), 'Missing running total');
assert(htmlDash.includes('85%'), 'Missing percentage');
assert(!htmlDash.includes('<script>evil()</script>'), 'XSS script unescaped!');
assert(htmlDash.includes('&lt;script&gt;evil()&lt;/script&gt;'), 'Missing escaped script');
assert(!htmlDash.includes('javascript:alert(1)'), 'Unsafe color leaked!');
assert(!/\\s(onclick|onchange|oninput|onsubmit|onerror|onload)=/i.test(htmlDash), 'Inline handler in dashboard');
assert(PG.normalizeClientUniversityId('٢٥٠٥٠٦٥') === '2505065', 'Arabic-Indic ID normalization failed');
assert(PG.normalizeClientUniversityId('12') === '', 'Short invalid ID accepted');

// 3. >250 rows truncation banner shown in admin preview
PG.state.showAdmin = true;
PG.state.adminToken = 'adm_test';
ctx.location.hostname = '127.0.0.1';
ctx.document = {{ querySelector: () => ({{ getAttribute: () => 'tok' }}) }};
PG.state.preview = {{
  format: 'csv',
  stats: {{ totalRows: 260, okCount: 260, blankCount: 0, errorCount: 0 }},
  assessments: [{{ key: 'col_0', name: 'Quiz 1', maxScore: 10, selected: true, scoredCount: 260, blankCount: 0 }}],
  rows: Array.from({{ length: 260 }}, (_, i) => ({{ rowNum: i + 1, studentId: String(2505000 + i), studentName: 'S' + i, scores: {{ col_0: 5 }}, absent: {{ col_0: false }}, status: 'ok', issue: '' }})),
}};
const htmlAdmin = PG.renderSection({{ courses: [] }});
assert(htmlAdmin.includes('أول 250 صف من أصل 260'), 'Missing >250 truncation notice');
assert(htmlAdmin.includes('data-pg-replace-all="1"'), 'Missing replaceAll checkbox');

// 4. Published sheet Edit button + in-place editor rendering + XSS safety
PG.state.adminSheets = [{{ id: 'gs_1', courseName: 'Linear Algebra', assessmentName: 'Quiz 1', maxScore: 10, scoredCount: 1, recordCount: 1 }}];
PG.state.editingSheet = {{
  id: 'gs_1', courseId: '', courseName: 'Linear <b>Alg</b>', courseCode: 'MATH101',
  assessmentName: 'Quiz 1', maxScore: 10,
  rows: [{{ rowNum: 1, studentId: '2505065', studentName: '<script>x()</script>', score: 9, invalidText: null }}],
}};
const htmlEdit = PG.renderSection({{ courses: [{{ id: 'c1', name: 'Linear Algebra' }}] }});
assert(htmlEdit.includes('data-pg-act="editSheet"'), 'Missing Edit button on published sheet');
assert(htmlEdit.includes('data-pg-act="saveEditSheet"'), 'Missing Save Edit button');
assert(htmlEdit.includes('data-pg-edit-search="1"'), 'Missing student search in editor');
assert(htmlEdit.includes('data-pg-edit-replace-file="1"'), 'Missing optional replace file input');
assert(!htmlEdit.includes('<script>x()</script>'), 'XSS leaked in edit sheet');
assert(!/\\s(onclick|onchange|oninput|onsubmit|onerror|onload)=/i.test(htmlEdit), 'Inline handler in edit sheet');

// 5. setSyncedData updates in-memory state immediately (mobile sync fix)
PG.state.showAdmin = false;
PG.setSyncedData({{
  ok: true,
  profile: {{ fullName: 'Omar', universityId: '2505065' }},
  summary: {{ totalEarned: 19, totalGradedMax: 20, percentage: 95, assessmentCount: 1, courseCount: 1 }},
  courses: [],
}}, false);
assert(PG.state.data && PG.state.data.summary.totalEarned === 19, 'setSyncedData did not update state.data');
console.log('PG_VM_PASS');
"""
        res = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=False, encoding="utf-8")
        self.assertEqual(res.returncode, 0, f"PG VM test failed:\n{res.stdout}\n{res.stderr}")
        self.assertIn("PG_VM_PASS", res.stdout)


if __name__ == "__main__":
    unittest.main()
