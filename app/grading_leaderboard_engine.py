#!/usr/bin/env python3
"""
Masar Grading & Leaderboard Pure Calculation Engine (v3 — Phase 2)
Zero-dependency Python 3 stdlib module implementing the frozen Phase 1 contracts:
- Canonical course alias normalization (`DEFAULT_COURSE_ALIAS_MAP`)
- Locale-safe numeric parsing (Arabic-Indic digits, `٫`, comma decimals)
- Dynamic per-course splits (`user_override > course_metadata > default_fallback 60/40`)
- Dynamic capping WITHOUT proportional rescaling + zero-carryover bonus isolation
- Case A / B / C bonus decomposition with double-counting guard (`|total - (base+bonus)| <= 0.05`)
- Strict `finalScore = None` (Pending) vs `finalScore = 0` distinction
- Pre-filter immutable pipeline (Parse -> Deduplicate -> Normalize -> Stats/Ranks -> Projection)
- Standard Competition Ranking (1,2,2,4), neutral non-alphabetical tie order, percentiles
- Dual-tier Overall Ranking (`official` vs `provisional` vs `unranked`)
- Overflow-aware histogram binning & privacy-guarded shareable summary text
- Server/pre-publish anonymity scrubbing (`scrub_dataset_for_publication`)
- Clean URL deep-link sanitization (zero student IDs in URLs)
"""

import hashlib
import math
import re
import unicodedata
from collections import defaultdict

EPS = 2.220446049250313e-16

ARABIC_DIGITS_MAP = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫،", "01234567890123456789..")
ABSENT_TOKENS = frozenset({
    "", "-", "—", "–", "n/a", "na", "ab", "abs", "absent",
    "غ", "غائب", "غائبه", "غائبة", "لم يحضر", "none", "null", "undefined",
})
CTRL_BIDI_RE = re.compile(r"[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]")
TERM_SUFFIX_RE = re.compile(r"[\s\-–—]+(?:fall|spring|summer|winter)\s*(?:20)?\d{2}\s*$", re.IGNORECASE)
ANON_LABEL_EN = "Anonymous Student"
ANON_LABEL_AR = "طالب مجهول"
DEFAULT_COURSEWORK_MAX = 60.0
DEFAULT_FINAL_MAX = 40.0
DOUBLE_COUNT_TOLERANCE = 0.05

DEFAULT_COURSE_ALIAS_MAP = {
    # Linear Algebra
    "linear algebra": "linear-algebra",
    "anu-linear algebra-computer and data sciences-fall 2026": "linear-algebra",
    "math101": "linear-algebra",
    "crs101": "linear-algebra",
    "crs_714833d5f03c": "linear-algebra",
    "cat_a6f20037fe40": "linear-algebra",
    # Programming I
    "programming i": "programming-1",
    "programming 1": "programming-1",
    "programming i fall 2026": "programming-1",
    "crs100": "programming-1",
    "crs_be5aa14d3874": "programming-1",
    "cat_a5e18b8586c1": "programming-1",
    # Discrete Math
    "discrete": "discrete-math",
    "discrete math": "discrete-math",
    "discrete fall 2026": "discrete-math",
    "crs102": "discrete-math",
    "crs_e51ec4302b98": "discrete-math",
    "crs_37dd775e90d0": "discrete-math",
    "cat_743d1dbde4fc": "discrete-math",
    # Intro to Data Science
    "intro to data science": "intro-data-science",
    "intro to data science fall 26": "intro-data-science",
    "data science": "intro-data-science",
    "crs103": "intro-data-science",
    "crs_c7f67b9bf303": "intro-data-science",
    "crs_bc9df4ecd1df": "intro-data-science",
    "cat_d11a76740aca": "intro-data-science",
    # Intro to Computer Systems
    "intro to computer system": "intro-computer-systems",
    "intro to computer systems": "intro-computer-systems",
    "computer systems": "intro-computer-systems",
    "crs104": "intro-computer-systems",
    "crs_665ac0360cf8": "intro-computer-systems",
    "crs_de7880dba444": "intro-computer-systems",
    "cat_5b59a311ccae": "intro-computer-systems",
    # Technical Writing
    "technical writing": "technical-writing",
    "technical writing fall 2026": "technical-writing",
    "crs107": "technical-writing",
    "crs_bd5b719f1abc": "technical-writing",
    "cat_4141e8709881": "technical-writing",
}

DEFAULT_COURSE_DISPLAY_NAMES = {
    "linear-algebra": "Linear Algebra",
    "programming-1": "Programming I",
    "discrete-math": "Discrete Math",
    "intro-data-science": "Intro to Data Science",
    "intro-computer-systems": "Intro to Computer Systems",
    "technical-writing": "Technical Writing",
}


def round_places(n: float, places: int) -> float:
    """Matches JS Math.round((n + Number.EPSILON) * 10**p) / 10**p and eliminates -0.0."""
    val = float(n)
    if not math.isfinite(val):
        return 0.0
    factor = 10 ** places
    scaled = (val + EPS) * factor
    if scaled >= 0:
        r = math.floor(scaled + 0.5) / factor
    else:
        r = math.ceil(scaled - 0.5) / factor
    return 0.0 if r == 0 else r


def round2(n: float) -> float:
    return round_places(n, 2)


def round1(n: float) -> float:
    return round_places(n, 1)


def format_score(n) -> str:
    """Hides trailing .00, keeps up to 2 decimals when fractional (e.g. 60, 58.75, 4.5)."""
    if n is None:
        return "—"
    r = round2(float(n))
    if r == int(r):
        return str(int(r))
    s = f"{r:.2f}".rstrip("0").rstrip(".")
    return "0" if s == "-0" else s


def sanitize_csv_cell(val) -> str:
    s = str("" if val is None else val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def _clean_text(raw) -> str:
    s = unicodedata.normalize("NFKC", "" if raw is None else str(raw))
    s = CTRL_BIDI_RE.sub("", s)
    return re.sub(r"\s+", " ", s).strip()


def _norm_alias_key(raw) -> str:
    return _clean_text(raw).lower()


def _slugify_course(raw: str) -> str:
    base = TERM_SUFFIX_RE.sub("", _clean_text(raw)).strip().lower()
    base = re.sub(r"[^a-z0-9\u0600-\u06FF]+", "-", base).strip("-")
    return base or "course"


def resolve_canonical_course_id(course_name="", course_code="", course_id="", alias_map=None) -> str:
    """Resolves course name/code/legacy ID through alias_map to a single canonical course ID."""
    amap = {}
    for k, v in DEFAULT_COURSE_ALIAS_MAP.items():
        amap[_norm_alias_key(k)] = str(v).strip().lower()
    if isinstance(alias_map, dict):
        for k, v in alias_map.items():
            nk = _norm_alias_key(k)
            nv = str(v or "").strip().lower()
            if nk and nv:
                amap[nk] = nv

    for candidate in (course_id, course_code, course_name):
        nk = _norm_alias_key(candidate)
        if nk and nk in amap:
            return amap[nk]
    cleaned_name = TERM_SUFFIX_RE.sub("", _clean_text(course_name)).strip().lower()
    if cleaned_name and cleaned_name in amap:
        return amap[cleaned_name]
    if _clean_text(course_name):
        return _slugify_course(course_name)
    if _clean_text(course_code):
        return _slugify_course(course_code)
    return _slugify_course(course_id or "course")


def parse_locale_number(raw):
    """
    Parses Arabic-Indic digits (٠-٩), Arabic decimal (٫), and comma decimals (58,5 -> 58.5).
    Returns float for valid finite numeric input (including explicit 0.0), or None for absent/invalid.
    """
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        return float(raw) if math.isfinite(float(raw)) else None
    if raw is None:
        return None
    s = _clean_text(raw).translate(ARABIC_DIGITS_MAP)
    if s.lower() in ABSENT_TOKENS:
        return None
    cand = s.replace(",", ".").replace("٪", "").replace("%", "").strip()
    if not re.fullmatch(r"-?\d+(?:\.\d+)?", cand):
        return None
    try:
        val = float(cand)
        return val if math.isfinite(val) else None
    except ValueError:
        return None


def normalize_student_id(raw) -> str:
    """Trims, uppercases, strips `.0` Excel artifacts, and strips leading zeros on numeric IDs."""
    s = _clean_text(raw).translate(ARABIC_DIGITS_MAP)
    if not s:
        return ""
    if re.fullmatch(r"\d+\.0+", s):
        s = s.split(".", 1)[0]
    cleaned = re.sub(r"[^A-Za-z0-9]", "", s).upper()
    if not cleaned:
        return ""
    if cleaned.isdigit():
        return cleaned.lstrip("0") or "0"
    return cleaned


def normalize_student_key(student_id=None, student_name=None) -> tuple:
    """
    Returns (student_key, normalized_id_or_None, warning_or_None).
    Falls back to normalized name key if ID is missing (emits non-blocking warning).
    """
    nid = normalize_student_id(student_id)
    if nid:
        return nid, nid, None
    nname = _clean_text(student_name).lower()
    if nname:
        return f"name:{nname}", None, "Missing studentId — matched by normalized name"
    return "", None, "Missing both studentId and studentName"


def _fnv1a_32(text: str) -> int:
    h = 0x811C9DC5
    for b in text.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def make_opaque_course_token(canonical_course_id: str, student_key: str) -> str:
    """Per-course opaque token preventing cross-course grade correlation."""
    h = hashlib.sha256(f"masar-anon-v3|{canonical_course_id}|{student_key}".encode("utf-8")).hexdigest()[:8]
    return f"anon-{h}"


def resolve_course_grade_config(
    canonical_course_id: str,
    display_name: str = "",
    course_code: str = "",
    user_overrides: dict = None,
    course_metadata: dict = None,
) -> dict:
    """
    Priority:
    1) user_overrides[canonical_course_id]
    2) course_metadata[canonical_course_id]
    3) default_fallback (60 / 40)
    Allows custom totals != 100 with an informational customTotalNote.
    """
    cid = str(canonical_course_id or "").strip().lower()
    disp = _clean_text(display_name) or DEFAULT_COURSE_DISPLAY_NAMES.get(cid, cid)
    code = _clean_text(course_code)

    def _valid_pair(obj):
        if not isinstance(obj, dict):
            return None
        cw = parse_locale_number(obj.get("officialCourseworkMax", obj.get("courseworkMax")))
        fn = parse_locale_number(obj.get("officialFinalMax", obj.get("finalMax")))
        if cw is None or cw <= 0:
            return None
        if fn is None or fn < 0:
            return None
        return float(cw), float(fn)

    chosen = None
    source = "default_fallback"
    if isinstance(user_overrides, dict):
        pair = _valid_pair(user_overrides.get(cid))
        if pair is not None:
            chosen = pair
            source = "user_override"
    if chosen is None and isinstance(course_metadata, dict):
        pair = _valid_pair(course_metadata.get(cid))
        if pair is not None:
            chosen = pair
            source = "course_metadata"
    if chosen is None:
        chosen = (DEFAULT_COURSEWORK_MAX, DEFAULT_FINAL_MAX)
        source = "default_fallback"

    cw_max, fn_max = chosen
    total = round2(cw_max + fn_max)
    custom_note = None if abs(total - 100.0) < 1e-9 else f"Custom total: {format_score(total)}"
    return {
        "canonicalCourseId": cid,
        "displayName": disp,
        "courseCode": code,
        "officialCourseworkMax": cw_max,
        "officialFinalMax": fn_max,
        "configSource": source,
        "customTotalNote": custom_note,
    }


def decompose_coursework_score(
    effective_max: float,
    official_final_max: float,
    raw_score=None,
    base_score=None,
    bonus=None,
    total=None,
    final_score=None,
    sub_items=None,
) -> dict:
    """
    Decomposes coursework score with zero double-counting and zero Final carryover.
    - Case A: merged total only (`raw_score` or `total`)
    - Case B: `base_score` + `bonus` (no total)
    - Case C: all 3 (`base_score`, `bonus`, `total`) with `<= 0.05` double-count guard
    """
    warnings = []
    eff_max = float(effective_max)
    fin_max = float(official_final_max)

    p_raw = parse_locale_number(raw_score)
    p_base = parse_locale_number(base_score)
    p_bonus = parse_locale_number(bonus)
    p_total = parse_locale_number(total)
    p_final = parse_locale_number(final_score)

    if isinstance(sub_items, list):
        for item in sub_items:
            if not isinstance(item, dict):
                continue
            sc = parse_locale_number(item.get("score"))
            mx = parse_locale_number(item.get("maxScore"))
            if sc is not None and mx is not None and mx > 0 and sc > mx:
                nm = _clean_text(item.get("name") or "item")
                warnings.append(f"Sub-item anomaly: {nm} ({format_score(sc)} / {format_score(mx)})")

    out_base = p_base
    out_bonus_in = p_bonus
    out_raw = None
    out_eff_bonus = None
    out_eff = None
    out_overflow = 0.0

    # Case C: all 3 columns present (base + bonus + total)
    if p_base is not None and p_bonus is not None and p_total is not None:
        if abs(p_total - (p_base + p_bonus)) <= DOUBLE_COUNT_TOLERANCE:
            out_raw = p_total
        else:
            warnings.append("Total ≠ Base + Bonus — verify OCR")
            out_raw = p_base + p_bonus if (p_base >= 0 and p_bonus >= 0) else p_total
        headroom = max(0.0, eff_max - p_base)
        out_eff_bonus = min(max(0.0, p_bonus), headroom) if p_bonus >= 0 else 0.0
        out_eff = min(max(0.0, out_raw), eff_max)
        out_overflow = max(0.0, round2(out_raw - eff_max))
    # Case B: separate base + bonus (no total)
    elif p_base is not None and p_bonus is not None:
        out_raw = p_base + p_bonus
        headroom = max(0.0, eff_max - p_base)
        out_eff_bonus = min(max(0.0, p_bonus), headroom) if p_bonus >= 0 else 0.0
        out_eff = min(p_base + out_eff_bonus, eff_max) if p_bonus >= 0 else min(out_raw, eff_max)
        out_overflow = max(0.0, round2(out_raw - eff_max))
    # Case A: merged total only
    else:
        merged = p_raw if p_raw is not None else (p_total if p_total is not None else p_base)
        if merged is not None and merged >= 0:
            out_raw = merged
            out_eff_bonus = None
            out_eff = min(merged, eff_max)
            out_overflow = max(0.0, round2(merged - eff_max))
        elif merged is not None and merged < 0:
            warnings.append(f"Negative score ignored ({format_score(merged)})")

    official_final = None
    total_official = None
    if p_final is not None:
        if p_final < 0:
            warnings.append(f"Negative final score ignored ({format_score(p_final)})")
        else:
            if p_final > fin_max:
                warnings.append(f"Final exceeds max ({format_score(p_final)} / {format_score(fin_max)})")
            official_final = min(p_final, fin_max)
            if out_eff is not None:
                total_official = out_eff + official_final

    return {
        "baseScore": out_base,
        "bonusInput": out_bonus_in,
        "rawScore": out_raw,
        "effectiveMax": eff_max,
        "effectiveBonus": out_eff_bonus,
        "effectiveScore": out_eff,
        "overflowBonus": out_overflow,
        "finalScore": p_final if (p_final is not None and p_final >= 0) else None,
        "officialFinalScore": official_final,
        "totalOfficialCourseScore": total_official,
        "totalOfficialCourseMax": eff_max + fin_max,
        "warnings": warnings,
    }


def _quantile(sorted_vals: list, q: float):
    if not sorted_vals:
        return None
    n = len(sorted_vals)
    if n == 1:
        return sorted_vals[0]
    pos = q * (n - 1)
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return sorted_vals[lo]
    frac = pos - lo
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * frac


def build_overflow_histogram(effective_max: float, raw_scores: list) -> list:
    """
    Non-overlapping clean bins up to effectiveMax + one separate overflow bar (> effectiveMax).
    Example for effectiveMax=60: 0–20, 21–25, ..., 56–60, > 60 (Overflow).
    Example for effectiveMax=50: 0–20, 21–25, ..., 46–50, > 50 (Overflow).
    """
    cap = float(effective_max)
    step = 5.0
    bins = []
    if cap > 25:
        first_top = 20.0
        bins.append({
            "label": "0–20",
            "minInclusive": 0.0,
            "maxInclusive": first_top,
            "isOverflowBin": False,
            "count": 0,
        })
        cursor = first_top
        while cursor < cap - 1e-9:
            nxt = min(cap, cursor + step)
            low_lbl = int(cursor + 1) if float(cursor).is_integer() else round2(cursor + 0.01)
            high_lbl = int(nxt) if float(nxt).is_integer() else round2(nxt)
            bins.append({
                "label": f"{format_score(low_lbl)}–{format_score(high_lbl)}",
                "minInclusive": cursor,
                "maxInclusive": nxt,
                "isOverflowBin": False,
                "count": 0,
            })
            cursor = nxt
    else:
        cursor = 0.0
        first = True
        while cursor < cap - 1e-9:
            nxt = min(cap, cursor + step)
            low_lbl = 0 if first else (int(cursor + 1) if float(cursor).is_integer() else round2(cursor + 0.01))
            high_lbl = int(nxt) if float(nxt).is_integer() else round2(nxt)
            bins.append({
                "label": f"{format_score(low_lbl)}–{format_score(high_lbl)}",
                "minInclusive": cursor,
                "maxInclusive": nxt,
                "isOverflowBin": False,
                "count": 0,
            })
            cursor = nxt
            first = False

    overflow_bin = {
        "label": f"> {format_score(cap)} (Overflow)",
        "minInclusive": cap,
        "maxInclusive": None,
        "isOverflowBin": True,
        "count": 0,
    }

    for sc in raw_scores:
        if sc is None or not math.isfinite(sc) or sc < 0:
            continue
        if sc > cap:
            overflow_bin["count"] += 1
            continue
        placed = False
        for idx, b in enumerate(bins):
            if idx == 0:
                if b["minInclusive"] <= sc <= b["maxInclusive"]:
                    b["count"] += 1
                    placed = True
                    break
            elif b["minInclusive"] < sc <= b["maxInclusive"]:
                b["count"] += 1
                placed = True
                break
        if not placed and bins:
            bins[-1]["count"] += 1

    bins.append(overflow_bin)
    return bins


def _assign_competition_ranks_and_percentiles(entries: list, metric_getter, key_getter) -> list:
    """
    Assigns Standard Competition Ranking (1, 2, 2, 4) descending on round2(metric),
    percentiles (N===1 ? 100 : round1((countStrictlyBelow / N) * 100)),
    and neutral non-alphabetical tieBreakerOrder.
    """
    n = len(entries)
    if n == 0:
        return []
    decorated = []
    for e in entries:
        m = float(metric_getter(e))
        rm = round2(m)
        em = round(m, 6)
        tb = _fnv1a_32(key_getter(e))
        decorated.append((rm, em, tb, e))
    decorated.sort(key=lambda x: (-x[0], -x[1], x[2]))

    rounded_vals = [x[0] for x in decorated]
    prev_val = None
    rank = 0
    for idx, (rm, _em, tb, e) in enumerate(decorated):
        if prev_val is None or rm != prev_val:
            rank = idx + 1
            prev_val = rm
        strictly_below = sum(1 for v in rounded_vals if v < rm)
        pct = 100.0 if n == 1 else round1((strictly_below / n) * 100.0)
        e["_rank"] = rank
        e["_percentile"] = pct
        e["_cohortSize"] = n
        e["_tieBreakerOrder"] = tb
        e["_strictlyBelow"] = strictly_below
    return [x[3] for x in decorated]


def compute_course_leaderboard(
    canonical_course_id: str,
    raw_rows: list,
    config: dict,
    anonymous_ids=None,
    course_rank_metric: str = "raw",
    expected_cohort_size: int = None,
) -> dict:
    """
    Pure pre-filter course leaderboard calculation:
    1) Parse & sanitize
    2) Deduplicate per canonical course (strip leading zeros on numeric IDs)
    3) Decompose & cap scores dynamically (zero Final carryover)
    4) Compute stats, medians, quartiles, overflow-aware histogram, ranks, percentiles
    """
    anon_set = {normalize_student_id(x) for x in (anonymous_ids or []) if normalize_student_id(x)}
    eff_max = float(config["officialCourseworkMax"])
    fin_max = float(config["officialFinalMax"])
    warnings = []
    deduped = {}
    dup_warnings = defaultdict(list)

    for row in (raw_rows or []):
        if not isinstance(row, dict):
            continue
        skey, norm_id, id_warn = normalize_student_key(row.get("studentId"), row.get("studentName"))
        if not skey:
            if id_warn:
                warnings.append(id_warn)
            continue
        if id_warn:
            dup_warnings[skey].append(id_warn)
        if skey in deduped:
            dup_warnings[skey].append(f"Duplicate student ID deduplicated ({skey})")
            existing = deduped[skey]
            merged = dict(existing)
            for k, v in row.items():
                if v is not None and v != "":
                    merged[k] = v
            deduped[skey] = merged
        else:
            deduped[skey] = dict(row)

    records = []
    scored_raws = []
    scored_effs = []
    absent_count = 0
    anon_count = 0

    for skey, row in deduped.items():
        norm_id = normalize_student_id(row.get("studentId")) or None
        is_anon = bool(
            row.get("isAnonymous")
            or (norm_id and norm_id in anon_set)
            or (skey in anon_set)
        )
        raw_sheet_max = parse_locale_number(row.get("sheetMax"))
        sheet_max = float(raw_sheet_max) if (raw_sheet_max is not None and raw_sheet_max > 0) else eff_max
        dec = decompose_coursework_score(
            effective_max=eff_max,
            official_final_max=fin_max,
            raw_score=row.get("rawScore"),
            base_score=row.get("baseScore"),
            bonus=row.get("bonus"),
            total=row.get("total"),
            final_score=row.get("finalScore"),
            sub_items=row.get("subItems"),
        )
        rec_warnings = list(dup_warnings.get(skey, [])) + list(dec["warnings"])
        if dec["rawScore"] is None:
            absent_count += 1
        else:
            scored_raws.append(dec["rawScore"])
            scored_effs.append(dec["effectiveScore"])
            if is_anon:
                anon_count += 1

        raw_disp = _clean_text(row.get("studentName") or row.get("displayName") or "")
        real_name = "" if _is_placeholder_student_name(raw_disp) else raw_disp
        records.append({
            "canonicalCourseId": canonical_course_id,
            "studentKey": skey,
            "studentId": None if is_anon else norm_id,
            "displayName": ANON_LABEL_EN if is_anon else (real_name or (f"ID {norm_id}" if norm_id else "Student")),
            "isAnonymous": is_anon,
            "opaqueCourseToken": make_opaque_course_token(canonical_course_id, skey) if is_anon else None,
            "group": _clean_text(row.get("group") or "") or None,
            "baseScore": dec["baseScore"],
            "bonusInput": dec["bonusInput"],
            "rawScore": dec["rawScore"],
            "sheetMax": sheet_max,
            "effectiveMax": eff_max,
            "effectiveBonus": dec["effectiveBonus"],
            "effectiveScore": dec["effectiveScore"],
            "overflowBonus": dec["overflowBonus"],
            "finalScore": dec["finalScore"],
            "officialFinalScore": dec["officialFinalScore"],
            "totalOfficialCourseScore": dec["totalOfficialCourseScore"],
            "totalOfficialCourseMax": dec["totalOfficialCourseMax"],
            "courseRank": None,
            "courseCohortSize": 0,
            "coursePercentile": None,
            "deltaFromEffectiveAvg": None,
            "tieBreakerOrder": _fnv1a_32(f"{canonical_course_id}|{skey}"),
            "warnings": rec_warnings,
            "_realName": real_name,
            "_realId": norm_id,
        })

    scored_entries = [r for r in records if r["rawScore"] is not None]
    eff_avg_exact = (sum(scored_effs) / len(scored_effs)) if scored_effs else None
    raw_avg_exact = (sum(scored_raws) / len(scored_raws)) if scored_raws else None
    sorted_effs = sorted(scored_effs)
    metric_key = "effectiveScore" if course_rank_metric == "effective" else "rawScore"

    ranked = _assign_competition_ranks_and_percentiles(
        scored_entries,
        metric_getter=lambda r: r[metric_key],
        key_getter=lambda r: f"{canonical_course_id}|{r['studentKey']}",
    )
    for r in ranked:
        r["courseRank"] = r.pop("_rank")
        r["coursePercentile"] = r.pop("_percentile")
        r["courseCohortSize"] = r.pop("_cohortSize")
        r["tieBreakerOrder"] = r.pop("_tieBreakerOrder")
        r.pop("_strictlyBelow", None)
        if eff_avg_exact is not None and r["effectiveScore"] is not None:
            r["deltaFromEffectiveAvg"] = round2(r["effectiveScore"] - eff_avg_exact)

    unscored = [r for r in records if r["rawScore"] is None]
    unscored.sort(key=lambda r: r["tieBreakerOrder"])
    ordered_records = ranked + unscored

    cohort_n = len(scored_entries)
    partial_grading = bool(
        expected_cohort_size and expected_cohort_size > 0 and cohort_n < (expected_cohort_size * 0.7)
    )
    histogram = build_overflow_histogram(eff_max, scored_raws)
    overflow_cnt = sum(1 for s in scored_raws if s > eff_max)
    pass_cnt = sum(1 for v in scored_effs if v >= eff_max * 0.5)
    top_tier_cnt = sum(1 for v in scored_effs if v >= eff_max * 0.9)
    for r in ordered_records:
        for w in r["warnings"]:
            if w not in warnings and len(warnings) < 50:
                warnings.append(w)

    stats = {
        "canonicalCourseId": canonical_course_id,
        "config": dict(config),
        "cohortSize": cohort_n,
        "anonymousCount": anon_count,
        "absentCount": absent_count,
        "partialGrading": partial_grading,
        "rawMax": max(scored_raws) if scored_raws else None,
        "rawMin": min(scored_raws) if scored_raws else None,
        "effectiveAvg": round2(eff_avg_exact) if eff_avg_exact is not None else None,
        "rawAvg": round2(raw_avg_exact) if raw_avg_exact is not None else None,
        "effectiveMedian": round2(_quantile(sorted_effs, 0.5)) if sorted_effs else None,
        "q1": round2(_quantile(sorted_effs, 0.25)) if sorted_effs else None,
        "q3": round2(_quantile(sorted_effs, 0.75)) if sorted_effs else None,
        "overflowStudentCount": overflow_cnt,
        "passCount": pass_cnt,
        "topTierCount": top_tier_cnt,
        "histogram": histogram,
        "warnings": warnings,
    }
    return {
        "canonicalCourseId": canonical_course_id,
        "config": dict(config),
        "stats": stats,
        "records": ordered_records,
    }


def compute_overall_leaderboard(
    course_results: list,
    view_mode: str = "coursework_only",
    weight_mode: str = "weighted",
    official_min_courses: int = None,
) -> dict:
    """
    Dual-tier cross-course ranking (`official` vs `provisional` vs `unranked`):
    - Prevents cherry-picking bias (student with 1 course at 98.3% cannot steal Official #1).
    - `with_finals` strictly sums courses where `finalScore is not None` (zero bonus carryover).
    """
    by_student = {}
    has_any_finals = False

    for cres in (course_results or []):
        cid = cres["canonicalCourseId"]
        cname = cres["config"]["displayName"]
        for r in cres.get("records") or []:
            if r.get("finalScore") is not None:
                has_any_finals = True
            if r.get("rawScore") is None:
                continue
            skey = r["studentKey"]
            bucket = by_student.setdefault(skey, {
                "studentKey": skey,
                "studentId": r.get("studentId"),
                "displayName": r.get("displayName") or "",
                "isAnonymous": bool(r.get("isAnonymous")),
                "_realName": r.get("_realName", ""),
                "_realId": r.get("_realId"),
                "courses": [],
            })
            if r.get("isAnonymous"):
                bucket["isAnonymous"] = True
                bucket["studentId"] = None
                bucket["displayName"] = ANON_LABEL_EN
            elif not bucket["isAnonymous"] and not bucket["studentId"] and r.get("studentId"):
                bucket["studentId"] = r["studentId"]
            bucket["courses"].append({
                "canonicalCourseId": cid,
                "displayName": cname,
                "effectiveScore": r["effectiveScore"],
                "effectiveMax": r["effectiveMax"],
                "rawScore": r["rawScore"],
                "overflowBonus": r["overflowBonus"],
                "finalScore": r["finalScore"],
                "officialFinalScore": r["officialFinalScore"],
                "officialFinalMax": cres["config"]["officialFinalMax"],
                "courseRank": r["courseRank"],
                "courseCohortSize": r["courseCohortSize"],
            })

    effective_mode = "with_finals" if (view_mode == "with_finals" and has_any_finals) else "coursework_only"
    entries = []
    max_courses = 0

    for skey, info in by_student.items():
        eligible = [c for c in info["courses"] if c["finalScore"] is not None] if effective_mode == "with_finals" else list(info["courses"])
        cnt = len(eligible)
        if cnt > max_courses:
            max_courses = cnt

        eff_sum = 0.0
        max_sum = 0.0
        pct_sum = 0.0
        for c in eligible:
            if effective_mode == "with_finals":
                num = c["effectiveScore"] + (c["officialFinalScore"] or 0.0)
                den = c["effectiveMax"] + c["officialFinalMax"]
            else:
                num = c["effectiveScore"]
                den = c["effectiveMax"]
            eff_sum += num
            max_sum += den
            if den > 0:
                pct_sum += (num / den) * 100.0

        pct_exact = (pct_sum / cnt) if (weight_mode == "equal_course_weight" and cnt > 0) else ((eff_sum / max_sum) * 100.0 if max_sum > 0 else 0.0)

        entries.append({
            "studentKey": skey,
            "studentId": None if info["isAnonymous"] else info["studentId"],
            "displayName": ANON_LABEL_EN if info["isAnonymous"] else info["displayName"],
            "isAnonymous": info["isAnonymous"],
            "tier": "unranked",
            "viewMode": effective_mode,
            "gradedCourseCount": cnt,
            "officialMinCourses": 1,
            "overallEffectiveSum": round2(eff_sum),
            "overallEffectiveMaxSum": round2(max_sum),
            "overallPct": pct_exact,
            "overallPctDisplay": round2(pct_exact),
            "rank": None,
            "tierCohortSize": 0,
            "percentile": None,
            "tieBreakerOrder": _fnv1a_32(f"overall|{skey}"),
            "breakdown": info["courses"],
            "_realName": info["_realName"],
            "_realId": info["_realId"],
        })

    min_courses = max(1, int(official_min_courses)) if official_min_courses is not None else max(1, max_courses - 1)
    official_pool = []
    provisional_pool = []
    unranked_pool = []

    for e in entries:
        e["officialMinCourses"] = min_courses
        if e["gradedCourseCount"] == 0:
            e["tier"] = "unranked"
            unranked_pool.append(e)
        elif e["gradedCourseCount"] >= min_courses:
            e["tier"] = "official"
            official_pool.append(e)
        else:
            e["tier"] = "provisional"
            provisional_pool.append(e)

    def _finalize_tier(pool, tag):
        ranked = _assign_competition_ranks_and_percentiles(
            pool,
            metric_getter=lambda x: x["overallPct"],
            key_getter=lambda x: f"overall:{tag}|{x['studentKey']}",
        )
        for e in ranked:
            e["rank"] = e.pop("_rank")
            e["percentile"] = e.pop("_percentile")
            e["tierCohortSize"] = e.pop("_cohortSize")
            e["tieBreakerOrder"] = e.pop("_tieBreakerOrder")
            e.pop("_strictlyBelow", None)
        return ranked

    official = _finalize_tier(official_pool, "official")
    provisional = _finalize_tier(provisional_pool, "provisional")
    unranked_pool.sort(key=lambda e: e["tieBreakerOrder"])

    return {
        "viewMode": effective_mode,
        "weightMode": weight_mode,
        "hasAnyFinals": has_any_finals,
        "maxCoursesInCohort": max_courses,
        "officialMinCourses": min_courses,
        "official": official,
        "provisional": provisional,
        "unranked": unranked_pool,
    }


def apply_display_projection(
    rows: list,
    current_user_id=None,
    search_query: str = "",
    privacy_mode: bool = False,
    is_owner_viewer: bool = False,
) -> list:
    """
    Display-layer projection (applied STRICTLY AFTER all stats/ranks/percentiles are frozen):
    - Strips internal `_realName`/`_realId` fields for non-owner viewers (anti-leak).
    - Peer search NEVER matches an anonymous student's real name or ID.
    - Privacy Mode masks ALL peers while keeping viewer's own row visible (or hides all rows if currentUserId is None).
    """
    viewer_key = normalize_student_id(current_user_id) if current_user_id else ""
    q = _clean_text(search_query).lower()
    out = []

    for r in (rows or []):
        skey = str(r.get("studentKey") or "")
        is_self = bool(viewer_key and (skey == viewer_key or str(r.get("_realId") or "") == viewer_key))
        is_anon = bool(r.get("isAnonymous"))

        if q:
            if is_anon and not is_self:
                hay = f"{r.get('displayName') or ''} {r.get('opaqueCourseToken') or ''}".lower()
            else:
                hay = f"{r.get('displayName') or ''} {r.get('studentId') or ''} {r.get('_realName') or ''} {r.get('_realId') or ''}".lower()
            if q not in hay:
                continue

        if privacy_mode and not is_self:
            continue

        clean = {k: v for k, v in r.items() if not k.startswith("_")}
        if is_anon and not is_self and not is_owner_viewer:
            clean["studentId"] = None
            clean["displayName"] = ANON_LABEL_EN
        out.append(clean)
    return out


def scrub_dataset_for_publication(course_result: dict, anonymous_ids=None) -> dict:
    """
    Static/Firestore publication scrubber: physically removes real `studentName`, `studentId`,
    `_realName`, and `_realId` for every anonymous student so they cannot be recovered in DevTools.
    Anonymous rows STAY visible with exact ranks, scores, percentages, and percentiles.
    """
    anon_set = {normalize_student_id(x) for x in (anonymous_ids or []) if normalize_student_id(x)}
    cid = course_result["canonicalCourseId"]
    scrubbed_records = []
    for r in course_result.get("records") or []:
        rec_id = normalize_student_id(r.get("_realId") or r.get("studentId") or "")
        skey = str(r.get("studentKey") or "")
        is_anon = bool(r.get("isAnonymous") or (rec_id and rec_id in anon_set) or (skey in anon_set))
        clean = {k: v for k, v in r.items() if not k.startswith("_")}
        if is_anon:
            tok = make_opaque_course_token(cid, skey)
            clean["isAnonymous"] = True
            clean["studentKey"] = tok
            clean["studentId"] = None
            clean["displayName"] = ANON_LABEL_EN
            clean["opaqueCourseToken"] = tok
        scrubbed_records.append(clean)

    stats = dict(course_result["stats"])
    stats["anonymousCount"] = sum(1 for r in scrubbed_records if r.get("isAnonymous") and r.get("rawScore") is not None)
    return {
        "canonicalCourseId": cid,
        "config": dict(course_result["config"]),
        "stats": stats,
        "records": scrubbed_records,
    }


def build_shareable_course_summary(course_result: dict, lang: str = "ar") -> str:
    """
    Clean plain-text summary for WhatsApp/Discord.
    ZERO student names, IDs, or anonymous labels.
    Privacy guard: omits exact rawMin/rawMax when cohortSize < 5.
    """
    st = course_result["stats"]
    cfg = course_result["config"]
    n = int(st["cohortSize"] or 0)
    cw = format_score(cfg["officialCourseworkMax"])
    fn = format_score(cfg["officialFinalMax"])
    avg = format_score(st["effectiveAvg"])
    med = format_score(st["effectiveMedian"])
    pass_mark = float(cfg["officialCourseworkMax"]) * 0.5
    top_mark = float(cfg["officialCourseworkMax"]) * 0.9
    recs = course_result.get("records") or []
    if recs:
        scored = [r["effectiveScore"] for r in recs if r.get("effectiveScore") is not None]
        pass_cnt = sum(1 for v in scored if v >= pass_mark)
        top_cnt = sum(1 for v in scored if v >= top_mark)
    else:
        pass_cnt = int(st.get("passCount") or 0)
        top_cnt = int(st.get("topTierCount") or 0)

    if lang == "en":
        lines = [
            f"Course: {cfg['displayName']} ({cw} / {fn})",
            f"Graded Students: {n}",
            f"Average: {avg} / {cw} | Median: {med} / {cw}",
        ]
        if n >= 5:
            lines.append(f"Highest: {format_score(st['rawMax'])} | Lowest: {format_score(st['rawMin'])}")
        lines.append(f"Pass (>=50%): {pass_cnt} | Top Tier (>=90%): {top_cnt}")
        return "\n".join(lines)

    lines = [
        f"المادة: {cfg['displayName']} ({cw} / {fn})",
        f"عدد الطلاب المرصودين: {n}",
        f"المتوسط: {avg} / {cw} | الوسيط: {med} / {cw}",
    ]
    if n >= 5:
        lines.append(f"الأعلى: {format_score(st['rawMax'])} | الأدنى: {format_score(st['rawMin'])}")
    lines.append(f"الناجحون (≥50%): {pass_cnt} | المتميزون (≥90%): {top_cnt}")
    return "\n".join(lines)


def build_clean_deep_link_params(course: str = "", tab: str = "leaderboard") -> dict:
    """Strictly allowlists non-PII deep-link keys (`course`, `tab`) — never includes studentId."""
    out = {}
    if course:
        out["course"] = _slugify_course(course)
    if tab in ("official", "leaderboard", "overall", "tracker"):
        out["tab"] = tab
    return out


_REV_ARABIC_WORDS = frozenset({
    "دمحم", "دمحأ", "دمحا", "دومحم", "يفطصم", "ىفطصم", "نسح", "نيسح", "دلاخ", "فسوي", "ميهاربا", "ميهاربإ",
    "يلع", "ىلع", "رمع", "ورمع", "ديس", "ديمح", "نمحر", "لادبع", "للها", "نيدلا", "حلاص", "لامك", "ميرم",
    "ميرك", "فيس", "ماشه", "ميلس", "ناضمر", "هعمج", "ةعمج", "نابعش", "هدبع", "نميا", "نميأ", "يحي", "ىيحي",
    "ديلو", "رساي", "دايز", "فرشا", "فرشأ", "ماسح", "ناميلس", "ليعامسا", "ليعامسإ", "قراط", "يربص", "ديعس",
    "دعس", "ريمس", "يماس", "دجام", "نيمأ", "نيما", "قيفش", "رضخ", "شيورد", "يحتف", "ىحتف", "مزاح", "نامثع",
    "داؤف", "لامج", "لالج", "لضف", "يسرم", "ىسرم", "يسوم", "ىسوم", "قداص", "يمار", "يداش", "يداف", "ردان",
    "رصان", "رصن", "ليبن", "عيبر", "دماح", "ظفاح", "نيمساي", "دولخ", "اراس", "هرون", "ةراس", "رامع", "لئاو",
    "يركش", "لماع", "هماسا", "ةماسا", "ةماسأ", "همطاف", "ةمطاف", "نينح", "هورم", "ةورم", "ىملس", "ىدن",
    "دبع", "ديسلا", "نمي", "رماع", "فطاع", "يضار", "ملاس", "ةريما", "هريما", "ةنيمأ", "هنم", "ةنم", "انيد",
    "اهن", "ىهن", "انر", "بلاط", "مسا", "عماج", "مقر", "عومجم", "نسيع", "ىسيع", "انيم", "ميهف", "يدجم",
    "نيد", "هللا", "نمحرلا", "ميلحلا", "زيزعلا",
})
_NORM_ARABIC_WORDS = frozenset({
    "محمد", "احمد", "أحمد", "محمود", "مصطفى", "مصطفي", "حسن", "حسين", "خالد", "يوسف", "ابراهيم", "إبراهيم",
    "علي", "على", "عمر", "عمرو", "سيد", "السيد", "عبد", "عبدالله", "عبدالرحمن", "عبدالحميد", "عبدالعزيز",
    "الله", "الدين", "صلاح", "كمال", "مريم", "كريم", "سيف", "هشام", "سليم", "رمضان", "جمعه", "جمعة", "شعبان",
    "عبده", "ايمن", "أيمن", "يحيى", "يحيي", "يحي", "وليد", "ياسر", "زياد", "اشرف", "أشرف", "حسام", "سليمان",
    "اسماعيل", "إسماعيل", "طارق", "صبري", "سعيد", "سعد", "سمير", "سامي", "ماجد", "امين", "أمين", "شفيق",
    "خضر", "درويش", "فتحي", "حازم", "عثمان", "فؤاد", "جمال", "جلال", "فضل", "مرسي", "موسي", "موسى", "صادق",
    "رامي", "شادي", "فادي", "نادر", "ناصر", "نصر", "نبيل", "ربيع", "حامد", "حافظ", "ياسمين", "خلود", "سارة",
    "نورهان", "نور", "عمار", "وائل", "شكري", "عادل", "اسامة", "أسامة", "فاطمة", "حنين", "مروة",
    "سلمى", "ندى", "عيسى", "مينا", "فهيم", "مجدي", "اميرة", "أميرة", "منه", "منة", "دينا", "نهى", "رنا",
    "عبدالحليم", "عبدالمجيد", "عبدالفتاح", "عبدالكريم", "عبداللطيف", "عبدالقادر", "عبدالراضي", "عبدالستار",
})


def _score_arabic_direction(s: str) -> tuple:
    words = [re.sub(r"[^\u0600-\u06FF]", "", w) for w in str(s or "").split()]
    words = [w for w in words if w]
    if not words:
        return 0, 0
    rv = 0
    nm = 0
    for w in words:
        if w in _REV_ARABIC_WORDS or any(w.endswith(suf) for suf in ("لادبع", "للها", "هللا", "نيدلا", "نمحرلا")):
            rv += 2
        if w[0] in ("ة", "ى", "ئ"):
            rv += 2
        if len(w) >= 4 and w.endswith("لا") and not w.endswith(("علا", "هلا", "نجلا")):
            rv += 1
        if w in _NORM_ARABIC_WORDS or w.startswith(("ال", "عبد")):
            nm += 2
        if len(w) >= 3 and w[-1] in ("ة", "ى"):
            nm += 1
    return rv, nm


_PLACEHOLDER_STUDENT_NAMES = frozenset({
    "present", "absent", "wrong id", "wrong_id", "wrongid",
    "n/a", "na", "none", "null", "غائب", "حاضر", "-", "—",
})


def _is_placeholder_student_name(raw: str) -> bool:
    s = re.sub(r"\s+", " ", _clean_text(raw)).strip().lower()
    return (not s) or (s in _PLACEHOLDER_STUDENT_NAMES)


def fix_reversed_arabic_name(raw: str, force_if_ambiguous: bool = False) -> str:
    """Reverses visual-order Arabic PDF names to logical order with PDF ligature cleanup."""
    s = _clean_text(raw)
    if not s:
        return ""
    rv, nm = _score_arabic_direction(s)
    if rv > nm or (force_if_ambiguous and nm == 0 and re.search(r"[\u0600-\u06FF]{2,}", s)):
        words = s.split(" ")
        if all(re.search(r"[\u0600-\u06FF]", w) for w in words):
            s = " ".join(w[::-1] for w in reversed(words))
        s = re.sub(r"\bعبداللها\b", "عبدالله", s)
        s = re.sub(r"\bاهلل\b", "الله", s)
    return re.sub(r"\s+", " ", s).strip()[:160]


def compute_leaderboard_from_masar_sheets(
    grade_sheets: list,
    courses: list = None,
    user_overrides: dict = None,
    course_metadata: dict = None,
    alias_map: dict = None,
    anonymous_ids=None,
    view_mode: str = "coursework_only",
    weight_mode: str = "weighted",
    course_rank_metric: str = "raw",
    official_min_courses: int = None,
    assessment_categories: dict = None,
) -> dict:
    """
    Adapter ingesting Masar's multi-sheet `gradeSheets` structure:
    merges fragmented legacy `courseId`s via `courseAliasMap`, accumulates per-student
    coursework sub-items, flags `score > maxScore` sub-item anomalies without inflating
    `effectiveMax`, and computes all per-course + dual-tier overall leaderboards.
    """
    meta_by_cid = {}
    for c in (courses or []):
        if not isinstance(c, dict):
            continue
        cid = resolve_canonical_course_id(c.get("name"), c.get("code"), c.get("id"), alias_map)
        meta_by_cid.setdefault(cid, {
            "displayName": DEFAULT_COURSE_DISPLAY_NAMES.get(cid, _clean_text(c.get("name") or cid)),
            "courseCode": _clean_text(c.get("code") or ""),
        })

    # Pre-scan sheets to classify Arabic orientation and build cross-sheet clean name map
    sheet_is_reversed = {}
    clean_name_by_skey = {}
    for sh in (grade_sheets or []):
        if not isinstance(sh, dict):
            continue
        rev_cnt = 0
        norm_cnt = 0
        recs = (sh.get("records") or {}).values()
        for rec in recs:
            if not isinstance(rec, dict):
                continue
            nm = _clean_text(rec.get("studentName") or "")
            if not nm or not re.search(r"[\u0600-\u06FF]", nm):
                continue
            rv, nrm = _score_arabic_direction(nm)
            if rv > nrm:
                rev_cnt += 1
            elif nrm > rv:
                norm_cnt += 1
        is_rev = rev_cnt > norm_cnt * 2
        sheet_is_reversed[id(sh)] = is_rev
        if not is_rev:
            for raw_sid, rec in (sh.get("records") or {}).items():
                if not isinstance(rec, dict):
                    continue
                sid = rec.get("studentId") or raw_sid
                raw_name = _clean_text(rec.get("studentName") or "")
                if _is_placeholder_student_name(raw_name):
                    continue
                skey, _, _ = normalize_student_key(sid, raw_name)
                if not skey:
                    continue
                rv, nrm = _score_arabic_direction(raw_name)
                if nrm >= rv:
                    clean_name_by_skey.setdefault(skey, fix_reversed_arabic_name(raw_name, force_if_ambiguous=False))

    grouped_sheets = defaultdict(list)
    for sh in (grade_sheets or []):
        if not isinstance(sh, dict):
            continue
        cid = resolve_canonical_course_id(sh.get("courseName"), sh.get("courseCode"), sh.get("courseId"), alias_map)
        grouped_sheets[cid].append(sh)
        meta_by_cid.setdefault(cid, {
            "displayName": DEFAULT_COURSE_DISPLAY_NAMES.get(cid, _clean_text(sh.get("courseName") or cid)),
            "courseCode": _clean_text(sh.get("courseCode") or ""),
        })

    cats_map = assessment_categories if isinstance(assessment_categories, dict) else {}
    peer_sizes = []
    per_course_students = {}
    for cid, shs in grouped_sheets.items():
        students_map = {}
        sheet_max_sum = 0.0
        for sh in shs:
            s_max = parse_locale_number(sh.get("maxScore")) or 0.0
            sh_id = str(sh.get("id") or "").strip()
            is_final_sh = str(cats_map.get(sh_id) or "coursework").strip().lower() == "final"
            if not is_final_sh:
                sheet_max_sum += s_max if s_max > 0 else 0.0
            aname = _clean_text(sh.get("assessmentName") or "assessment")
            sh_rev = sheet_is_reversed.get(id(sh), False)
            for raw_sid, rec in (sh.get("records") or {}).items():
                if not isinstance(rec, dict):
                    continue
                sid = rec.get("studentId") or raw_sid
                raw_name = _clean_text(rec.get("studentName") or "")
                if _is_placeholder_student_name(raw_name):
                    raw_name = ""
                skey, _, _ = normalize_student_key(sid, raw_name)
                if not skey:
                    continue
                preferred = clean_name_by_skey.get(skey) or (fix_reversed_arabic_name(raw_name, force_if_ambiguous=sh_rev) if raw_name else "")
                bucket = students_map.setdefault(skey, {
                    "studentId": sid,
                    "studentName": preferred,
                    "totalScore": 0.0,
                    "hasAnyScored": False,
                    "finalTotal": 0.0,
                    "hasAnyFinal": False,
                    "subItems": [],
                })
                if not bucket["studentName"] and preferred:
                    bucket["studentName"] = preferred
                elif skey in clean_name_by_skey and bucket["studentName"] != clean_name_by_skey[skey]:
                    bucket["studentName"] = clean_name_by_skey[skey]
                is_abs = bool(rec.get("absent") or str(rec.get("status") or "").lower() == "absent")
                sc = None if is_abs else parse_locale_number(rec.get("score"))
                if sc is not None and sc >= 0:
                    if is_final_sh:
                        bucket["finalTotal"] += sc
                        bucket["hasAnyFinal"] = True
                    else:
                        bucket["totalScore"] += sc
                        bucket["hasAnyScored"] = True
                        bucket["subItems"].append({"name": aname, "score": sc, "maxScore": s_max})
        rows = []
        scored_cnt = 0
        for b in students_map.values():
            if b["hasAnyScored"]:
                scored_cnt += 1
            rows.append({
                "studentId": b["studentId"],
                "studentName": b["studentName"],
                "rawScore": b["totalScore"] if b["hasAnyScored"] else None,
                "finalScore": b["finalTotal"] if b["hasAnyFinal"] else None,
                "sheetMax": sheet_max_sum or DEFAULT_COURSEWORK_MAX,
                "subItems": b["subItems"],
            })
        per_course_students[cid] = (rows, sheet_max_sum)
        peer_sizes.append(scored_cnt)

    expected_n = max(peer_sizes) if peer_sizes else None
    course_results = []
    for cid in sorted(grouped_sheets.keys()):
        rows, sheet_max_sum = per_course_students[cid]
        info = meta_by_cid.get(cid, {})
        cfg = resolve_course_grade_config(
            cid,
            display_name=info.get("displayName", cid),
            course_code=info.get("courseCode", ""),
            user_overrides=user_overrides,
            course_metadata=course_metadata,
        )
        # If no explicit override/metadata exists and coursework sheets sum to < 60 (e.g., 50-mark course),
        # auto-cap at the sheet max sum so students see 41/50 (82%) instead of 41/60 (68.3%).
        if (
            cfg.get("configSource") == "default_fallback"
            and sheet_max_sum > 0
            and sheet_max_sum < DEFAULT_COURSEWORK_MAX
        ):
            auto_cw = round2(sheet_max_sum)
            auto_fn = round2(max(0.0, 100.0 - auto_cw))
            cfg = dict(cfg)
            cfg["officialCourseworkMax"] = auto_cw
            cfg["officialFinalMax"] = auto_fn
            tot = round2(auto_cw + auto_fn)
            cfg["customTotalNote"] = None if abs(tot - 100.0) < 1e-9 else f"Custom total: {format_score(tot)}"
        course_results.append(
            compute_course_leaderboard(
                cid,
                rows,
                cfg,
                anonymous_ids=anonymous_ids,
                course_rank_metric=course_rank_metric,
                expected_cohort_size=expected_n,
            )
        )

    overall = compute_overall_leaderboard(
        course_results,
        view_mode=view_mode,
        weight_mode=weight_mode,
        official_min_courses=official_min_courses,
    )
    return {
        "courses": course_results,
        "overall": overall,
    }


def _pack_overall_entries(entries: list, ident_map: dict, anon_set: set) -> list:
    packed = []
    for e in (entries or []):
        raw_skey = str(e.get("studentKey") or "")
        raw_rid = normalize_student_id(e.get("_realId") or e.get("studentId") or "")
        is_anon = bool(e.get("isAnonymous") or (raw_rid and raw_rid in anon_set) or (raw_skey in anon_set))
        if is_anon:
            out_key = make_opaque_course_token("overall", raw_skey)
        else:
            out_key = raw_skey
            ident_map.setdefault(out_key, [e.get("studentId") or "", e.get("displayName") or ""])
        bd = [
            [
                b.get("canonicalCourseId"),
                b.get("effectiveScore"),
                b.get("effectiveMax"),
                b.get("overflowBonus"),
                b.get("courseRank"),
                b.get("courseCohortSize"),
                b.get("finalScore"),
                b.get("officialFinalScore"),
                b.get("officialFinalMax"),
            ]
            for b in (e.get("breakdown") or [])
        ]
        packed.append([
            out_key,
            1 if is_anon else 0,
            e.get("gradedCourseCount") or 0,
            e.get("overallEffectiveSum"),
            e.get("overallEffectiveMaxSum"),
            e.get("overallPctDisplay"),
            e.get("rank"),
            e.get("percentile"),
            bd,
        ])
    return packed


def build_compact_leaderboard_payload(
    grade_sheets: list,
    courses: list = None,
    user_overrides: dict = None,
    course_metadata: dict = None,
    alias_map: dict = None,
    anonymous_ids=None,
    weight_mode: str = "weighted",
    course_rank_metric: str = "raw",
    official_min_courses: int = None,
    assessment_categories: dict = None,
) -> dict:
    """
    Produces a compact, scrubbed, publication-safe leaderboard payload (~250-350 KB for 856 students)
    for both Desktop API (`GET /api/grades/leaderboard`) and Firestore (`public/leaderboard`).
    - Physically strips real names/IDs for anonymous students (never inserted in `s`).
    - Uses distinct opaque tokens per course and for `overall` to prevent cross-course token linkage.
    - Preserves anonymous rows visibly with exact ranks, scores, percentages, and percentiles.
    """
    anon_set = {normalize_student_id(x) for x in (anonymous_ids or []) if normalize_student_id(x)}
    lb = compute_leaderboard_from_masar_sheets(
        grade_sheets,
        courses=courses,
        user_overrides=user_overrides,
        course_metadata=course_metadata,
        alias_map=alias_map,
        anonymous_ids=anonymous_ids,
        view_mode="coursework_only",
        weight_mode=weight_mode,
        course_rank_metric=course_rank_metric,
        official_min_courses=official_min_courses,
        assessment_categories=assessment_categories,
    )

    ident_map = {}
    compact_courses = []
    for cres in (lb.get("courses") or []):
        scrubbed = scrub_dataset_for_publication(cres, anonymous_ids=anonymous_ids)
        rows = []
        for r in (scrubbed.get("records") or []):
            if r.get("rawScore") is None:
                continue
            skey = str(r.get("studentKey") or "")
            is_anon = bool(r.get("isAnonymous"))
            if not is_anon:
                ident_map.setdefault(skey, [r.get("studentId") or "", r.get("displayName") or ""])
            rows.append([
                skey,
                1 if is_anon else 0,
                r.get("rawScore"),
                r.get("effectiveScore"),
                r.get("overflowBonus"),
                r.get("finalScore"),
                r.get("officialFinalScore"),
                r.get("courseRank"),
                r.get("coursePercentile"),
                r.get("deltaFromEffectiveAvg"),
                r.get("group") or "",
            ])
        compact_courses.append({
            "id": scrubbed["canonicalCourseId"],
            "cfg": scrubbed["config"],
            "st": scrubbed["stats"],
            "rows": rows,
        })

    cw_ov = lb["overall"]
    overall_pkg = {
        "hasAnyFinals": bool(cw_ov.get("hasAnyFinals")),
        "maxCoursesInCohort": int(cw_ov.get("maxCoursesInCohort") or 0),
        "officialMinCourses": int(cw_ov.get("officialMinCourses") or 1),
        "weightMode": str(cw_ov.get("weightMode") or "weighted"),
        "coursework_only": {
            "official": _pack_overall_entries(cw_ov.get("official"), ident_map, anon_set),
            "provisional": _pack_overall_entries(cw_ov.get("provisional"), ident_map, anon_set),
        },
    }
    if cw_ov.get("hasAnyFinals"):
        fin_ov = compute_overall_leaderboard(
            lb.get("courses") or [],
            view_mode="with_finals",
            weight_mode=weight_mode,
            official_min_courses=official_min_courses,
        )
        overall_pkg["with_finals"] = {
            "official": _pack_overall_entries(fin_ov.get("official"), ident_map, anon_set),
            "provisional": _pack_overall_entries(fin_ov.get("provisional"), ident_map, anon_set),
        }

    sanitized_cfgs = {}
    if isinstance(user_overrides, dict):
        for k, v in list(user_overrides.items())[:50]:
            ck = re.sub(r"[^a-z0-9_-]+", "-", str(k or "").lower()).strip("-")[:80]
            if not ck or not isinstance(v, dict):
                continue
            try:
                cw = float(v.get("officialCourseworkMax"))
                fn = float(v.get("officialFinalMax"))
            except (TypeError, ValueError):
                continue
            if math.isfinite(cw) and 0 < cw <= 1000 and math.isfinite(fn) and 0 <= fn <= 1000:
                sanitized_cfgs[ck] = {"officialCourseworkMax": round2(cw), "officialFinalMax": round2(fn)}

    return {
        "v": 1,
        "courseGradeConfigs": sanitized_cfgs,
        "s": ident_map,
        "c": compact_courses,
        "overall": overall_pkg,
    }


def build_student_overall_rank_summary(lb: dict, student_id: str) -> dict | None:
    """
    Extracts strictly the target student's own overall rank summary (ZERO peer data)
    so students still see their own rank, percentile, and breakdown even when the admin
    enables global peer-hiding (`leaderboardPeersHidden`).
    """
    sid = normalize_student_id(student_id)
    if not sid or not isinstance(lb, dict):
        return None
    ov = lb.get("overall") or {}
    found_entry = None
    found_tier = ""
    tier_total = 0
    for tier_name in ("official", "provisional"):
        pool = ov.get(tier_name) or []
        for e in pool:
            rid = normalize_student_id(e.get("_realId") or e.get("studentId") or e.get("studentKey") or "")
            if rid == sid:
                found_entry = e
                found_tier = tier_name
                tier_total = len(pool)
                break
        if found_entry is not None:
            break
    if found_entry is None:
        return None
    breakdown = [
        {
            "canonicalCourseId": b.get("canonicalCourseId"),
            "displayName": b.get("displayName"),
            "effectiveScore": b.get("effectiveScore"),
            "effectiveMax": b.get("effectiveMax"),
            "overflowBonus": b.get("overflowBonus"),
            "courseRank": b.get("courseRank"),
            "courseCohortSize": b.get("courseCohortSize"),
            "finalScore": b.get("finalScore"),
            "officialFinalScore": b.get("officialFinalScore"),
            "officialFinalMax": b.get("officialFinalMax"),
        }
        for b in (found_entry.get("breakdown") or [])
    ]
    return {
        "tier": found_tier,
        "tierTotal": int(tier_total),
        "rank": found_entry.get("rank"),
        "percentile": found_entry.get("percentile"),
        "overallPctDisplay": found_entry.get("overallPctDisplay"),
        "overallEffectiveSum": found_entry.get("overallEffectiveSum"),
        "overallEffectiveMaxSum": found_entry.get("overallEffectiveMaxSum"),
        "gradedCourseCount": int(found_entry.get("gradedCourseCount") or 0),
        "officialMinCourses": int(ov.get("officialMinCourses") or 1),
        "maxCoursesInCohort": int(ov.get("maxCoursesInCohort") or 0),
        "viewMode": str(ov.get("viewMode") or "coursework_only"),
        "breakdown": breakdown,
    }


def strip_peers_from_leaderboard_payload(payload: dict) -> dict:
    """
    Admin Global Privacy Mode scrubber:
    Physically removes EVERY peer name, ID, and peer row from the published leaderboard payload
    while preserving per-course cohort stats, histograms, and overall tier counts.
    """
    if not isinstance(payload, dict):
        return {"v": 1, "peersHidden": True, "s": {}, "c": [], "overall": {}}
    stripped_courses = []
    for c in (payload.get("c") or []):
        if not isinstance(c, dict):
            continue
        stripped_courses.append({
            "id": c.get("id"),
            "cfg": dict(c.get("cfg") or {}),
            "st": dict(c.get("st") or {}),
            "rows": [],
        })
    ov = payload.get("overall") if isinstance(payload.get("overall"), dict) else {}
    cw = ov.get("coursework_only") if isinstance(ov.get("coursework_only"), dict) else {}
    fin = ov.get("with_finals") if isinstance(ov.get("with_finals"), dict) else None
    new_ov = {
        "hasAnyFinals": bool(ov.get("hasAnyFinals")),
        "maxCoursesInCohort": int(ov.get("maxCoursesInCohort") or 0),
        "officialMinCourses": int(ov.get("officialMinCourses") or 1),
        "weightMode": str(ov.get("weightMode") or "weighted"),
        "officialCount": len(cw.get("official") or []),
        "provisionalCount": len(cw.get("provisional") or []),
        "coursework_only": {"official": [], "provisional": []},
    }
    if fin is not None:
        new_ov["with_finals"] = {"official": [], "provisional": []}
        new_ov["finalsOfficialCount"] = len(fin.get("official") or [])
        new_ov["finalsProvisionalCount"] = len(fin.get("provisional") or [])
    out = {
        "v": int(payload.get("v") or 1),
        "peersHidden": True,
        "courseGradeConfigs": dict(payload.get("courseGradeConfigs") or {}),
        "s": {},
        "c": stripped_courses,
        "overall": new_ov,
    }
    if payload.get("generatedAt"):
        out["generatedAt"] = payload["generatedAt"]
    return out
