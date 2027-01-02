#!/usr/bin/env python3
"""
Phase 2 Executable Verification Suite (Tests 1–10) — Python Pure Calculation Engine
Tests `app/grading_leaderboard_engine.py` against all mandatory v3 invariants.
"""

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import grading_leaderboard_engine as gle  # noqa: E402


class TestGradingLeaderboardEngine(unittest.TestCase):
    def test_01_course_60_40_dynamic_cap_and_anonymous_row(self):
        cfg = gle.resolve_course_grade_config("linear-algebra", "Linear Algebra", "MATH101")
        self.assertEqual(cfg["officialCourseworkMax"], 60.0)
        self.assertEqual(cfg["officialFinalMax"], 40.0)
        self.assertEqual(cfg["configSource"], "default_fallback")

        rows = [
            {"studentId": "1001", "studentName": "Student A", "rawScore": 70, "sheetMax": 70},
            {"studentId": "1002", "studentName": "Secret B", "rawScore": 67, "sheetMax": 70, "isAnonymous": True},
            {"studentId": "1003", "studentName": "Student C", "rawScore": 60, "sheetMax": 70},
            {"studentId": "1004", "studentName": "Student D", "rawScore": 55, "sheetMax": 70},
        ]
        res = gle.compute_course_leaderboard("linear-algebra", rows, cfg)
        by_key = {r["studentKey"]: r for r in res["records"]}
        st = res["stats"]

        self.assertEqual(st["cohortSize"], 4)
        self.assertEqual(st["anonymousCount"], 1)
        self.assertEqual(st["rawMax"], 70.0)
        self.assertEqual(st["rawMin"], 55.0)
        self.assertEqual(st["effectiveAvg"], 58.75)

        a, b, c, d = by_key["1001"], by_key["1002"], by_key["1003"], by_key["1004"]
        self.assertEqual((a["effectiveScore"], a["effectiveMax"], a["overflowBonus"], a["courseRank"], a["coursePercentile"], a["deltaFromEffectiveAvg"]), (60.0, 60.0, 10.0, 1, 75.0, 1.25))
        self.assertEqual((b["displayName"], b["studentId"], b["isAnonymous"], b["effectiveScore"], b["overflowBonus"], b["courseRank"], b["coursePercentile"], b["deltaFromEffectiveAvg"]), ("Anonymous Student", None, True, 60.0, 7.0, 2, 50.0, 1.25))
        self.assertTrue(b["opaqueCourseToken"].startswith("anon-"))
        self.assertEqual((c["effectiveScore"], c["overflowBonus"], c["courseRank"], c["coursePercentile"], c["deltaFromEffectiveAvg"]), (60.0, 0.0, 3, 25.0, 1.25))
        self.assertEqual((d["effectiveScore"], d["effectiveMax"], d["courseRank"], d["coursePercentile"], d["deltaFromEffectiveAvg"]), (55.0, 60.0, 4, 0.0, -3.75))

    def test_02_course_50_50_bonus_headroom_and_no_rescaling(self):
        cfg = gle.resolve_course_grade_config(
            "physics",
            "Physics",
            user_overrides={"physics": {"officialCourseworkMax": 50, "officialFinalMax": 50}},
        )
        self.assertEqual(cfg["configSource"], "user_override")
        self.assertIsNone(cfg["customTotalNote"])

        rows = [
            {"studentId": "2001", "studentName": "P1", "rawScore": 57, "sheetMax": 55, "finalScore": 42},
            {"studentId": "2002", "studentName": "P2", "baseScore": 47, "bonus": 6, "sheetMax": 60},
            {"studentId": "2003", "studentName": "P3", "rawScore": 44, "sheetMax": 55},
        ]
        res = gle.compute_course_leaderboard("physics", rows, cfg)
        by_key = {r["studentKey"]: r for r in res["records"]}
        self.assertEqual(res["stats"]["effectiveAvg"], 48.0)

        p1, p2, p3 = by_key["2001"], by_key["2002"], by_key["2003"]
        self.assertEqual((p1["effectiveScore"], p1["overflowBonus"], p1["courseRank"], p1["coursePercentile"], p1["deltaFromEffectiveAvg"]), (50.0, 7.0, 1, 66.7, 2.0))
        self.assertEqual(p1["totalOfficialCourseScore"], 92.0)
        self.assertEqual((p2["effectiveBonus"], p2["effectiveScore"], p2["overflowBonus"], p2["courseRank"], p2["coursePercentile"], p2["deltaFromEffectiveAvg"]), (3.0, 50.0, 3.0, 2, 33.3, 2.0))
        self.assertEqual((p3["effectiveScore"], p3["effectiveMax"], p3["courseRank"], p3["coursePercentile"], p3["deltaFromEffectiveAvg"]), (44.0, 50.0, 3, 0.0, -4.0))

    def test_03_double_count_guard_and_final_cap_warning(self):
        dec = gle.decompose_coursework_score(60, 40, base_score=56, bonus=6, total=62)
        self.assertEqual((dec["rawScore"], dec["effectiveScore"], dec["effectiveBonus"], dec["overflowBonus"]), (62.0, 60.0, 4.0, 2.0))
        self.assertEqual(dec["warnings"], [])

        dec_bad = gle.decompose_coursework_score(60, 40, base_score=50, bonus=5, total=59)
        self.assertTrue(any("Total ≠ Base + Bonus" in w for w in dec_bad["warnings"]))

        dec_nc = gle.decompose_coursework_score(60, 40, raw_score=67, final_score=30)
        self.assertEqual((dec_nc["effectiveScore"], dec_nc["overflowBonus"], dec_nc["totalOfficialCourseScore"]), (60.0, 7.0, 90.0))

        dec_fo = gle.decompose_coursework_score(60, 40, raw_score=55, final_score=45)
        self.assertEqual(dec_fo["officialFinalScore"], 40.0)
        self.assertEqual(dec_fo["totalOfficialCourseScore"], 95.0)
        self.assertTrue(any("Final exceeds max" in w for w in dec_fo["warnings"]))

    def test_04_final_null_vs_explicit_zero(self):
        cfg = gle.resolve_course_grade_config("math", "Math")
        rows = [
            {"studentId": "1", "studentName": "Pending", "rawScore": 60, "finalScore": None},
            {"studentId": "2", "studentName": "ZeroFinal", "rawScore": 60, "finalScore": 0},
        ]
        res = gle.compute_course_leaderboard("math", rows, cfg)
        by_key = {r["studentKey"]: r for r in res["records"]}
        self.assertIsNone(by_key["1"]["finalScore"])
        self.assertIsNone(by_key["1"]["totalOfficialCourseScore"])
        self.assertEqual(by_key["2"]["finalScore"], 0.0)
        self.assertEqual(by_key["2"]["totalOfficialCourseScore"], 60.0)

        ov = gle.compute_overall_leaderboard([res], view_mode="with_finals")
        self.assertEqual(len(ov["official"]), 1)
        self.assertEqual(ov["official"][0]["studentKey"], "2")
        self.assertEqual(ov["official"][0]["overallEffectiveSum"], 60.0)
        self.assertEqual(ov["official"][0]["overallEffectiveMaxSum"], 100.0)

    def test_05_dual_tier_overall_ranking_anti_cherry_picking(self):
        course_defs = [
            ("c1", 60, 40),
            ("c2", 60, 40),
            ("c3", 60, 40),
            ("c4", 60, 40),
            ("c5", 50, 50),
            ("c6", 50, 50),
        ]
        scores_by_course = {
            "c1": {"X": 54, "Y": 51, "Z": 59},
            "c2": {"X": 54, "Y": 51},
            "c3": {"X": 54, "Y": 51},
            "c4": {"X": 54, "Y": 51},
            "c5": {"X": 45, "Y": 42.5},
            "c6": {"Y": 42.5},
        }
        cres = []
        for cid, cw, fn in course_defs:
            cfg = gle.resolve_course_grade_config(cid, cid, user_overrides={cid: {"officialCourseworkMax": cw, "officialFinalMax": fn}})
            rows = [{"studentId": sid, "studentName": sid, "rawScore": sc} for sid, sc in scores_by_course[cid].items()]
            cres.append(gle.compute_course_leaderboard(cid, rows, cfg))

        ov = gle.compute_overall_leaderboard(cres)
        self.assertEqual(ov["officialMinCourses"], 5)
        self.assertEqual([e["studentKey"] for e in ov["official"]], ["X", "Y"])
        self.assertEqual(ov["official"][0]["rank"], 1)
        self.assertEqual(gle.round2(ov["official"][0]["overallPct"]), 90.0)
        self.assertEqual(ov["official"][0]["gradedCourseCount"], 5)
        self.assertEqual(ov["official"][1]["rank"], 2)
        self.assertEqual(gle.round2(ov["official"][1]["overallPct"]), 85.0)
        self.assertEqual(ov["official"][1]["gradedCourseCount"], 6)

        self.assertEqual([e["studentKey"] for e in ov["provisional"]], ["Z"])
        self.assertEqual(ov["provisional"][0]["tier"], "provisional")
        self.assertEqual(ov["provisional"][0]["rank"], 1)
        self.assertEqual(ov["provisional"][0]["gradedCourseCount"], 1)

    def test_06_canonical_alias_map_and_custom_split_total(self):
        self.assertEqual(gle.resolve_canonical_course_id("Linear Algebra"), "linear-algebra")
        self.assertEqual(gle.resolve_canonical_course_id("MATH101"), "linear-algebra")
        self.assertEqual(gle.resolve_canonical_course_id("  linear   algebra  "), "linear-algebra")
        self.assertEqual(gle.resolve_canonical_course_id("", "CRS104", "cat_5b59a311ccae"), "intro-computer-systems")

        cfg = gle.resolve_course_grade_config(
            "custom-lab",
            "Custom Lab",
            user_overrides={"custom-lab": {"officialCourseworkMax": 40, "officialFinalMax": 30}},
        )
        self.assertEqual((cfg["officialCourseworkMax"], cfg["officialFinalMax"]), (40.0, 30.0))
        self.assertEqual(cfg["customTotalNote"], "Custom total: 70")

    def test_07_ties_and_non_alphabetical_anti_leak_order(self):
        cfg = gle.resolve_course_grade_config("algo", "Algorithms")
        rows = [
            {"studentId": "10", "studentName": "Aaa", "rawScore": 60, "isAnonymous": True},
            {"studentId": "11", "studentName": "Zzz", "rawScore": 60, "isAnonymous": True},
            {"studentId": "12", "studentName": "Mid", "rawScore": 55},
            {"studentId": "13", "studentName": "Low", "rawScore": 50},
        ]
        res = gle.compute_course_leaderboard("algo", rows, cfg)
        ranks = [(r["rawScore"], r["courseRank"], r["coursePercentile"]) for r in res["records"]]
        self.assertEqual(ranks, [(60.0, 1, 50.0), (60.0, 1, 50.0), (55.0, 3, 25.0), (50.0, 4, 0.0)])

        all_tied = [
            {"studentId": "1", "studentName": "T1", "rawScore": 50},
            {"studentId": "2", "studentName": "T2", "rawScore": 50},
            {"studentId": "3", "studentName": "T3", "rawScore": 50},
        ]
        res_t = gle.compute_course_leaderboard("algo", all_tied, cfg)
        self.assertTrue(all(r["courseRank"] == 1 and r["coursePercentile"] == 0.0 for r in res_t["records"]))

    def test_08_locale_parsing_real_zero_vs_absent_and_dedup(self):
        self.assertEqual(gle.parse_locale_number("٥٨٫٥"), 58.5)
        self.assertEqual(gle.parse_locale_number("58,5"), 58.5)
        self.assertEqual(gle.parse_locale_number(0), 0.0)
        for tok in (None, "", "-", "N/A", "ABS", "Absent", "غائب"):
            self.assertIsNone(gle.parse_locale_number(tok))

        cfg = gle.resolve_course_grade_config("ds", "Data Science")
        rows = [
            {"studentId": "01234", "studentName": "Same", "rawScore": "٥٨٫٥"},
            {"studentId": "1234", "studentName": "Same", "rawScore": "58,5"},
            {"studentId": "5000", "studentName": "Zero", "rawScore": 0},
            {"studentId": "6000", "studentName": "Absent", "rawScore": "غائب"},
        ]
        res = gle.compute_course_leaderboard("ds", rows, cfg)
        self.assertEqual(res["stats"]["cohortSize"], 2)
        self.assertEqual(res["stats"]["absentCount"], 1)
        self.assertEqual(res["stats"]["rawMin"], 0.0)
        self.assertTrue(any("Duplicate student ID deduplicated (1234)" in w for w in res["stats"]["warnings"]))

    def test_09_search_invariance_privacy_mode_and_publication_scrub(self):
        cfg = gle.resolve_course_grade_config("linear-algebra", "Linear Algebra")
        rows = [
            {"studentId": "1001", "studentName": "Alice", "rawScore": 60},
            {"studentId": "1002", "studentName": "SecretBob", "rawScore": 59, "isAnonymous": True},
            {"studentId": "1003", "studentName": "Carol", "rawScore": 57},
            {"studentId": "1004", "studentName": "Student D", "rawScore": 50},
        ]
        res = gle.compute_course_leaderboard("linear-algebra", rows, cfg)

        found = gle.apply_display_projection(res["records"], search_query="Student D")
        self.assertEqual(len(found), 1)
        self.assertEqual((found[0]["courseRank"], found[0]["courseCohortSize"]), (4, 4))

        self.assertEqual(gle.apply_display_projection(res["records"], search_query="SecretBob"), [])
        self.assertEqual(gle.apply_display_projection(res["records"], search_query="1002"), [])

        priv_self = gle.apply_display_projection(res["records"], current_user_id="1004", privacy_mode=True)
        self.assertEqual([r["studentKey"] for r in priv_self], ["1004"])
        priv_none = gle.apply_display_projection(res["records"], current_user_id=None, privacy_mode=True)
        self.assertEqual(priv_none, [])

        scrubbed = gle.scrub_dataset_for_publication(res, anonymous_ids=["1002"])
        raw_json = json.dumps(scrubbed)
        self.assertNotIn("SecretBob", raw_json)
        self.assertNotIn("1002", raw_json)
        self.assertEqual(len(scrubbed["records"]), 4)

        self.assertNotEqual(
            gle.make_opaque_course_token("linear-algebra", "1002"),
            gle.make_opaque_course_token("discrete-math", "1002"),
        )

        params = gle.build_clean_deep_link_params("Linear Algebra", "leaderboard")
        self.assertEqual(params, {"course": "linear-algebra", "tab": "leaderboard"})
        self.assertNotIn("studentId", params)

    def test_10_histogram_overflow_bin_summary_guard_and_masar_adapter(self):
        cfg = gle.resolve_course_grade_config("linear-algebra", "Linear Algebra")
        rows = [
            {"studentId": "1", "studentName": "S1", "rawScore": 70},
            {"studentId": "2", "studentName": "S2", "rawScore": 62},
            {"studentId": "3", "studentName": "S3", "rawScore": 58},
            {"studentId": "4", "studentName": "S4", "rawScore": 15},
        ]
        res = gle.compute_course_leaderboard("linear-algebra", rows, cfg)
        hist = res["stats"]["histogram"]
        self.assertTrue(hist[-1]["isOverflowBin"])
        self.assertEqual(hist[-1]["label"], "> 60 (Overflow)")
        self.assertEqual(hist[-1]["count"], 2)
        self.assertEqual(hist[0]["label"], "0–20")
        self.assertEqual(hist[0]["count"], 1)
        self.assertFalse(any("65" in b["label"] for b in hist))

        sum_small = gle.build_shareable_course_summary(res, lang="en")
        self.assertNotIn("Highest:", sum_small)
        self.assertNotIn("Lowest:", sum_small)
        self.assertNotIn("S1", sum_small)
        self.assertNotIn("Anonymous", sum_small)

        rows5 = rows + [{"studentId": "5", "studentName": "S5", "rawScore": 45}]
        res5 = gle.compute_course_leaderboard("linear-algebra", rows5, cfg)
        sum_5 = gle.build_shareable_course_summary(res5, lang="en")
        self.assertIn("Highest: 70", sum_5)
        self.assertIn("Lowest: 15", sum_5)
        self.assertNotIn("S5", sum_5)

        sheets = [
            {"id": "s1", "courseId": "crs_de7880dba444", "courseName": "Intro to computer system", "assessmentName": "Mid", "maxScore": 25, "records": {"901": {"studentId": "901", "studentName": "A", "score": 25.5}}},
            {"id": "s2", "courseId": "cat_5b59a311ccae", "courseName": "Intro to computer system", "assessmentName": "Quiz 2", "maxScore": 10, "records": {"901": {"studentId": "901", "studentName": "A", "score": 10}}},
        ]
        adapted = gle.compute_leaderboard_from_masar_sheets(sheets)
        self.assertEqual(len(adapted["courses"]), 1)
        cs = adapted["courses"][0]
        self.assertEqual(cs["canonicalCourseId"], "intro-computer-systems")
        self.assertTrue(any("Sub-item anomaly: Mid" in w for w in cs["stats"]["warnings"]))

    def test_11_reversed_arabic_names_and_cross_sheet_clean_preference(self):
        self.assertEqual(
            gle.fix_reversed_arabic_name("ميلس نسح دمحم ماشه دمحم"),
            "محمد هشام محمد حسن سليم",
        )
        self.assertEqual(
            gle.fix_reversed_arabic_name("نيدلا فيس ميلحلادبع دمحم دلاخ فيس"),
            "سيف خالد محمد عبدالحليم سيف الدين",
        )
        self.assertEqual(
            gle.fix_reversed_arabic_name("محمد هشام محمد حسن سليم"),
            "محمد هشام محمد حسن سليم",
        )
        sheets = [
            {
                "id": "s_rev",
                "courseName": "Discrete Math",
                "assessmentName": "Quiz 1",
                "maxScore": 10,
                "records": {
                    "2605132": {"studentId": "2605132", "studentName": "ميلس نسح دمحم ماشه دمحم", "score": 10},
                    "2605999": {"studentId": "2605999", "studentName": "نيدلا فيس ميلحلادبع دمحم دلاخ فيس", "score": 8},
                },
            },
            {
                "id": "s_clean",
                "courseName": "Linear Algebra",
                "assessmentName": "Mid",
                "maxScore": 30,
                "records": {
                    "2605132": {"studentId": "2605132", "studentName": "محمد هشام محمد حسن سليم", "score": 28},
                },
            },
        ]
        pkg = gle.build_compact_leaderboard_payload(sheets)
        self.assertEqual(pkg["s"]["2605132"][1], "محمد هشام محمد حسن سليم")
        self.assertEqual(pkg["s"]["2605999"][1], "سيف خالد محمد عبدالحليم سيف الدين")

    def test_12_placeholder_status_names_never_leak_or_overwrite_arabic_names(self):
        sheets = [
            {
                "id": "s_mid",
                "courseName": "Intro to Data Science",
                "assessmentName": "Mid",
                "maxScore": 25,
                "records": {
                    "2605001": {"studentId": "2605001", "studentName": "Present", "score": 20},
                    "2605002": {"studentId": "2605002", "studentName": "Absent", "score": 0},
                    "2605003": {"studentId": "2605003", "studentName": "WRONG ID", "score": 15},
                    "2605004": {"studentId": "2605004", "studentName": "Present", "score": 22},
                },
            },
            {
                "id": "s_quiz",
                "courseName": "Intro to Data Science",
                "assessmentName": "Quiz 1",
                "maxScore": 10,
                "records": {
                    "2605001": {"studentId": "2605001", "studentName": "أحمد محمد علي", "score": 9},
                    "2605002": {"studentId": "2605002", "studentName": "سارة خالد حسن", "score": 8},
                    "2605003": {"studentId": "2605003", "studentName": "يوسف إبراهيم عمر", "score": 7},
                },
            },
        ]
        pkg = gle.build_compact_leaderboard_payload(sheets)
        self.assertEqual(pkg["s"]["2605001"][1], "أحمد محمد علي")
        self.assertEqual(pkg["s"]["2605002"][1], "سارة خالد حسن")
        self.assertEqual(pkg["s"]["2605003"][1], "يوسف إبراهيم عمر")
        self.assertEqual(pkg["s"]["2605004"][1], "ID 2605004")

    def test_13_rounded_tie_bucket_preserves_exact_metric_monotonicity(self):
        # 219.5 / 305 = 71.967213% (rounds to 71.97)
        # 255.5 / 355 = 71.971831% (rounds to 71.97)
        # Build two courses so student B has max 355 and student A has max 305
        # Try multiple ID pairs to guarantee ordering holds regardless of FNV-1a hash order
        for pair_idx in range(10):
            id_a = f"9000{pair_idx}1"
            id_b = f"9000{pair_idx}2"
            c1_cfg = gle.resolve_course_grade_config("c1", "C1", user_overrides={"c1": {"officialCourseworkMax": 305, "officialFinalMax": 0}})
            c2_cfg = gle.resolve_course_grade_config("c2", "C2", user_overrides={"c2": {"officialCourseworkMax": 50, "officialFinalMax": 0}})
            c1 = gle.compute_course_leaderboard("c1", [
                {"studentId": id_a, "studentName": "A", "rawScore": 219.5},
                {"studentId": id_b, "studentName": "B", "rawScore": 219.5},
            ], c1_cfg)
            c2 = gle.compute_course_leaderboard("c2", [
                {"studentId": id_b, "studentName": "B", "rawScore": 36.0},
            ], c2_cfg)
            ov = gle.compute_overall_leaderboard([c1, c2], official_min_courses=1)
            off = ov["official"]
            self.assertEqual(len(off), 2)
            self.assertEqual(off[0]["rank"], 1)
            self.assertEqual(off[1]["rank"], 1)
            self.assertEqual(off[0]["overallPctDisplay"], 71.97)
            self.assertEqual(off[1]["overallPctDisplay"], 71.97)
            self.assertEqual(off[0]["studentKey"], id_b)
            self.assertEqual(off[1]["studentKey"], id_a)
            self.assertGreaterEqual(off[0]["overallPct"], off[1]["overallPct"])


if __name__ == "__main__":
    unittest.main()
