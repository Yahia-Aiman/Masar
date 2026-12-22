#!/usr/bin/env python3
"""
Masar Finals / Exam Schedule PDF Parser
Extracts structured exam entries (course, date, start/end time, building, room/hall)
from uploaded PDF schedules:
1. Optional Gemini 2.5 Flash multimodal PDF extraction (when user configures Gemini API key)
2. Zero-cost Offline PyMuPDF (fitz) structured table + sorted text fallback (works completely offline!)
"""

import base64
import datetime
import json
import re
import unicodedata
import urllib.request

try:
    import pymupdf  # PyMuPDF modern import
except Exception:
    try:
        import fitz as pymupdf  # noqa: N813
    except Exception:
        pymupdf = None

try:
    import pypdf
except Exception:
    pypdf = None

ARABIC_MONTHS = {
    "يناير": 1, "جانفي": 1, "فبراير": 2, "فيفري": 2, "مارس": 3,
    "أبريل": 4, "ابريل": 4, "مايو": 5, "يونيو": 6, "يونيه": 6,
    "يوليو": 7, "يوليه": 7, "أغسطس": 8, "اغسطس": 8,
    "سبتمبر": 9, "أكتوبر": 10, "اكتوبر": 10, "نوفمبر": 11, "ديسمبر": 12,
}

ENGLISH_MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6,
    "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}

REVERSED_AR_MARKERS = ("ىنبم", "ةعاق", "جردم", "ةنجل", "خيرات", "ةدام", "تقولا", "دعوم", "ناحتم")

BIDI_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]")
AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")

SYNONYM_GROUPS = [
    {"programming", "prog", "coding", "برمجه", "برمجة", "بروجرامنج"},
    {"linear", "خطي"},
    {"algebra", "جبر"},
    {"discrete", "متقطعه", "متقطعة", "ديسكريت"},
    {"data", "بيانات", "البيانات"},
    {"science", "علوم"},
    {"computer", "حاسب", "الحاسب", "كمبيوتر"},
    {"system", "نظم"},
    {"visual", "بصريه", "بصرية"},
    {"study", "دراسات"},
    {"technical", "تقنيه", "تقنية"},
    {"writing", "كتابه", "كتابة"},
]

NOISE_TOKENS = {
    "fall", "spring", "summer", "anu", "fcds", "2025", "2026", "2027", "26", "25",
    "intro", "introduction", "introdution", "fundamentals", "principles", "basic", "basics",
    "course", "exam", "final", "level", "to", "and", "of", "the", "in", "for", "with", "on", "at",
}

MATRIX_TERM_RE = re.compile(
    r"\b(?:term|level|year|sem|semester|track|program|general|i\.?\s*s\.?|ds\s*&\s*ai|ds|cy|cs|ai)\b|الفرقة|المستوى|شعبة|تخصص|عام",
    re.I,
)
INLINE_TIME_RE = re.compile(
    r"^\(?\s*(\d{1,2}[:.]\d{2})\s*(am|pm|a\.m\.|p\.m\.|ص|م)?\s*(?:-|–|—|to|إلى|الي)\s*(\d{1,2}[:.]\d{2})\s*(am|pm|a\.m\.|p\.m\.|ص|م)?\s*\)?$",
    re.I,
)
STUDENT_COUNT_END_RE = re.compile(r"\s*\(\s*\d{1,4}\s*\)\s*$")

ROMAN_NUM_MAP = {"i": "1", "ii": "2", "iii": "3", "iv": "4", "v": "5"}

DATE_PATTERNS = [
    re.compile(r"\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b"),
    re.compile(r"\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2}|\d{2})\b"),
    re.compile(r"\b(\d{1,2})\s+([A-Za-z]{3,9})\.?\s*,?\s*(20\d{2})?\b"),
    re.compile(r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2})\s*,?\s*(20\d{2})?\b"),
    re.compile(r"\b(\d{1,2})\s+(" + "|".join(ARABIC_MONTHS.keys()) + r")(?:\s+(20\d{2}))?\b"),
    re.compile(r"\b(\d{1,2})[-/](\d{1,2})\b"),
]

HEADER_KEYWORDS = {
    "date": ("date", "exam date", "التاريخ", "تاريخ"),
    "day": ("day", "اليوم"),
    "time": ("time", "period", "slot", "from", "hours", "الوقت", "الساعة", "الفترة", "الموعد"),
    "code": ("code", "course code", "crn", "رمز", "كود"),
    "course": ("course", "subject", "title", "course name", "اسم المادة", "المادة", "المقرر"),
    "building": ("building", "bldg", "campus", "block", "المبنى", "مبنى"),
    "room": ("room", "hall", "location", "venue", "lab", "theater", "theatre", "committee", "قاعة", "مدرج", "معمل", "لجنة", "مكان"),
}


def _clean_cell(raw) -> str:
    if raw is None:
        return ""
    s = unicodedata.normalize("NFKC", str(raw))
    s = BIDI_RE.sub("", s).translate(AR_DIGITS)
    s = re.sub(r"\s+", " ", s).strip()
    if any(m in s for m in REVERSED_AR_MARKERS):
        s = _fix_reversed_arabic(s)
    return s


def _fix_reversed_arabic(s: str) -> str:
    tokens = s.split(" ")
    ar_tokens = [t for t in tokens if re.search(r"[\u0600-\u06FF]", t)]
    if len(ar_tokens) >= 1:
        out = []
        run = []
        for tok in tokens:
            if re.search(r"[\u0600-\u06FF]", tok):
                run.append(tok[::-1])
            else:
                if run:
                    out.extend(reversed(run))
                    run = []
                out.append(tok)
        if run:
            out.extend(reversed(run))
        return " ".join(out)
    return s


def _singularize(tok: str) -> str:
    if tok.isascii() and tok.isalpha() and len(tok) > 4:
        if tok.endswith("ies") and len(tok) > 5:
            return tok[:-3] + "y"
        if tok.endswith("s") and not tok.endswith("ss"):
            return tok[:-1]
    return tok


def _norm_tokens(s: str) -> set:
    txt = _clean_cell(s).lower()
    txt = re.sub(r"[أإآ]", "ا", txt).replace("ة", "ه").replace("ى", "ي")
    txt = re.sub(r"[^a-z0-9\u0600-\u06FF]+", " ", txt)
    out = set()
    for tok in txt.split():
        if tok in ROMAN_NUM_MAP:
            out.add(ROMAN_NUM_MAP[tok])
        elif tok in NOISE_TOKENS:
            continue
        elif len(tok) >= 2 or tok.isdigit():
            st = _singularize(tok)
            if st not in NOISE_TOKENS:
                out.add(st)
    return out


SYNONYM_MAP = {tok: f"__syn_{idx}" for idx, grp in enumerate(SYNONYM_GROUPS) for tok in grp}

def _canonical_tokens(tokens: set) -> set:
    return {SYNONYM_MAP.get(tok, tok) for tok in tokens}


def _match_course(raw_name: str, raw_code: str, courses: list) -> tuple:
    if not courses:
        return "", ""
    q_code = re.sub(r"[^a-z0-9]+", "", str(raw_code or "").lower())
    q_toks = _norm_tokens(f"{raw_name} {raw_code}")
    q_can = _canonical_tokens(q_toks)
    best_c = None
    best_score = 0.0

    for c in courses:
        c_name = str(c.get("name") or "")
        c_code = re.sub(r"[^a-z0-9]+", "", str(c.get("code") or "").lower())
        if q_code and c_code and (q_code == c_code or q_code in c_code or c_code in q_code):
            return c["id"], c_name
        c_toks = _norm_tokens(f"{c_name} {c.get('code') or ''}")
        if not c_toks or not q_toks:
            continue
        c_can = _canonical_tokens(c_toks)
        non_num_overlap = {t for t in (q_can & c_can) if not t.isdigit()}
        if not non_num_overlap:
            continue

        overlap = len(q_toks & c_toks)
        direct_recall = overlap / max(1, len(q_toks))
        direct_prec = overlap / max(1, len(c_toks))
        f1 = (2.0 * direct_recall * direct_prec) / (direct_recall + direct_prec) if (direct_recall + direct_prec) > 0 else 0.0

        can_ov = len(q_can & c_can)
        can_recall = can_ov / max(1, len(q_can))
        can_prec = can_ov / max(1, len(c_can))
        can_f1 = (2.0 * can_recall * can_prec) / (can_recall + can_prec) if (can_recall + can_prec) > 0 else 0.0

        score = max(f1, can_f1)
        q_nums = {t for t in q_toks if t.isdigit() and len(t) == 1}
        c_nums = {t for t in c_toks if t.isdigit() and len(t) == 1}
        if q_nums and c_nums and not (q_nums & c_nums):
            score *= 0.2
        elif c_nums and not q_nums and len(q_toks) >= 2:
            score *= 0.45
        if score > best_score:
            best_score = score
            best_c = c

    if best_c and best_score >= 0.55:
        return best_c["id"], str(best_c.get("name") or "")
    return "", ""


def _rollover_year_if_needed(d: datetime.date, ref_today: datetime.date) -> datetime.date:
    if (ref_today - d).days > 60:
        try:
            return d.replace(year=d.year + 1)
        except ValueError:
            return d
    return d


def _parse_date_str(raw: str, default_year: int = None) -> tuple:
    s = _clean_cell(raw)
    if not s:
        return "", ""
    today_d = datetime.date.today()
    yr_now = default_year or today_d.year

    m = DATE_PATTERNS[0].search(s)
    if m:
        try:
            d = datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            return d.isoformat(), m.group(0)
        except ValueError:
            pass

    m = DATE_PATTERNS[1].search(s)
    if m:
        a, b, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if y < 100:
            y += 2000
        if a <= 12 and b > 12:
            a, b = b, a
        try:
            d = datetime.date(y, b, a)
            return d.isoformat(), m.group(0)
        except ValueError:
            pass

    m = DATE_PATTERNS[2].search(s)
    if m and m.group(2).lower() in ENGLISH_MONTHS:
        mo = ENGLISH_MONTHS[m.group(2).lower()]
        y = int(m.group(3)) if m.group(3) else yr_now
        try:
            d = datetime.date(y, mo, int(m.group(1)))
            if not m.group(3) and default_year is None:
                d = _rollover_year_if_needed(d, today_d)
            return d.isoformat(), m.group(0)
        except ValueError:
            pass

    m = DATE_PATTERNS[3].search(s)
    if m and m.group(1).lower() in ENGLISH_MONTHS:
        mo = ENGLISH_MONTHS[m.group(1).lower()]
        y = int(m.group(3)) if m.group(3) else yr_now
        try:
            d = datetime.date(y, mo, int(m.group(2)))
            if not m.group(3) and default_year is None:
                d = _rollover_year_if_needed(d, today_d)
            return d.isoformat(), m.group(0)
        except ValueError:
            pass

    m = DATE_PATTERNS[4].search(s)
    if m and m.group(2) in ARABIC_MONTHS:
        mo = ARABIC_MONTHS[m.group(2)]
        y = int(m.group(3)) if m.group(3) else yr_now
        try:
            d = datetime.date(y, mo, int(m.group(1)))
            if not m.group(3) and default_year is None:
                d = _rollover_year_if_needed(d, today_d)
            return d.isoformat(), m.group(0)
        except ValueError:
            pass

    m = DATE_PATTERNS[5].search(s)
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        if a <= 12 and b > 12:
            a, b = b, a
        if 1 <= b <= 12 and 1 <= a <= 31:
            span_start = max(0, m.start() - 1)
            if ":" not in s[span_start:m.end() + 1]:
                try:
                    d = datetime.date(yr_now, b, a)
                    if default_year is None:
                        d = _rollover_year_if_needed(d, today_d)
                    return d.isoformat(), m.group(0)
                except ValueError:
                    pass
    return "", ""


def _to_24h(hour: int, minute: int, mer: str) -> str:
    mer_l = str(mer or "").strip().lower()
    h = int(hour)
    m = int(minute)
    if mer_l in ("pm", "p.m", "م", "مساء", "مساءا", "مساءً", "ظهرا", "ظهراً", "عصرا"):
        if h < 12:
            h += 12
    elif mer_l in ("am", "a.m", "ص", "صباحا", "صباحاً"):
        if h == 12:
            h = 0
    else:
        if 1 <= h <= 6:
            h += 12
    h = max(0, min(23, h))
    m = max(0, min(59, m))
    return f"{h:02d}:{m:02d}"


def _parse_time_range(raw: str) -> tuple:
    s = _clean_cell(raw)
    if not s:
        return "", "", ""

    if re.search(r"الفتر[ةه]\s*(?:الأولى|الاولى|1)", s):
        return "09:00", "11:00", "الفترة الأولى"
    if re.search(r"الفتر[ةه]\s*(?:الثانية|الثانيه|2)", s):
        return "12:00", "14:00", "الفترة الثانية"
    if re.search(r"الفتر[ةه]\s*(?:الثالثة|الثالثه|3)", s):
        return "15:00", "17:00", "الفترة الثالثة"

    rng_re = re.compile(
        r"\b(\d{1,2})[:.](\d{2})\s*(am|pm|a\.m\.|p\.m\.|ص|م|صباحا|صباحاً|ظهرا|ظهراً|مساء|مساءً)?\s*"
        r"(?:-|–|—|to|إلى|الي|حتى|حتي)\s*"
        r"(\d{1,2})[:.](\d{2})\s*(am|pm|a\.m\.|p\.m\.|ص|م|صباحا|صباحاً|ظهرا|ظهراً|مساء|مساءً)?\b",
        re.IGNORECASE,
    )
    m = rng_re.search(s)
    if m:
        mer1 = (m.group(3) or "").replace(".", "")
        mer2 = (m.group(6) or "").replace(".", "")
        if not mer1 and mer2:
            h1 = int(m.group(1))
            if mer2.lower() in ("pm", "م") and 7 <= h1 <= 11:
                mer1 = "am"
            else:
                mer1 = mer2
        st = _to_24h(int(m.group(1)), int(m.group(2)), mer1)
        en = _to_24h(int(m.group(4)), int(m.group(5)), mer2)
        return st, en, m.group(0)

    one_re = re.compile(r"\b(\d{1,2})[:.](\d{2})\s*(am|pm|a\.m\.|p\.m\.|ص|م|صباحا|صباحاً|ظهرا|ظهراً|مساء|مساءً)?\b", re.IGNORECASE)
    m1 = one_re.search(s)
    if m1:
        st = _to_24h(int(m1.group(1)), int(m1.group(2)), (m1.group(3) or "").replace(".", ""))
        sh, sm = map(int, st.split(":"))
        en = f"{min(23, sh + 2):02d}:{sm:02d}"
        return st, en, m1.group(0)

    return "", "", ""


def _extract_location(raw: str) -> tuple:
    s = _clean_cell(raw)
    if not s:
        return "", "", ""
    building = ""
    room = ""
    residual = s

    b_re = re.compile(r"(?:building|bldg\.?|block|مبنى|مبني|دور)\s*[:\-]?\s*([A-Za-z0-9\u0600-\u06FF]{1,18})", re.IGNORECASE)
    bm = b_re.search(residual)
    if bm:
        building = _clean_cell(bm.group(0))
        residual = residual[:bm.start()] + " " + residual[bm.end():]

    r_re = re.compile(
        r"(?:hall|room|lab|theater|theatre|amphitheater|committee|مدرج|قاعة|قاعه|معمل|لجنة|لجنه)\s*[:\-]?\s*([A-Za-z0-9\u0600-\u06FF\-]{1,22})",
        re.IGNORECASE,
    )
    rooms = []
    for rm in r_re.finditer(residual):
        rooms.append(_clean_cell(rm.group(0)))
    if rooms:
        room = " · ".join(rooms)
        residual = r_re.sub(" ", residual)

    if not room:
        code_m = re.search(r"\b([A-G][-]?\d{2,3}[A-Za-z]?)\b", residual)
        if code_m:
            room = code_m.group(1)
            residual = residual[:code_m.start()] + " " + residual[code_m.end():]

    residual = re.sub(r"[\s\-–—/|•]+", " ", residual).strip()
    return building, room, residual


def _classify_header_col(header_text: str) -> str:
    h = _clean_cell(header_text).lower()
    if not h:
        return ""
    for col_key, kw_list in HEADER_KEYWORDS.items():
        if any(kw in h for kw in kw_list):
            return col_key
    return ""


def _build_exam_record(course_name: str, course_code: str, date_str: str, start_t: str, end_t: str, building: str, room: str, courses: list, extra_note: str = "", track: str = "") -> dict:
    clean_name = re.sub(r"\s+", " ", _clean_cell(course_name)).strip(" -–—|/:,")
    clean_code = _clean_cell(course_code).strip(" -–—|/:,")
    if len(clean_name) < 2 and clean_code:
        clean_name = clean_code
    matched_id, matched_name = _match_course(clean_name, clean_code, courses)
    display_course = matched_name or clean_name
    title = f"امتحان الفاينال — {display_course}" if display_course else "امتحان الفاينال"
    return {
        "courseName": clean_name[:120],
        "courseCode": clean_code[:30],
        "title": title[:180],
        "date": date_str,
        "startTime": start_t or "09:00",
        "endTime": end_t or "",
        "building": _clean_cell(building)[:80],
        "room": _clean_cell(room)[:100],
        "matchedCourseId": matched_id,
        "matchedCourseName": matched_name,
        "selected": bool(matched_id),
        "track": _clean_cell(track)[:80],
        "notes": _clean_cell(extra_note)[:240],
    }


def _track_sort_key(label: str) -> tuple:
    m = re.search(r"(\d+)", str(label or ""))
    num = int(m.group(1)) if m else 999
    return (num, str(label or "").lower())


def _is_subheader_row(row_cells: list) -> bool:
    non_empty = [_clean_cell(c) for c in row_cells if _clean_cell(c)]
    if len(non_empty) < 2:
        return False
    joined = " | ".join(non_empty)
    if _parse_date_str(joined)[0] or _parse_time_range(joined)[0]:
        return False
    return all(len(c) <= 22 for c in non_empty)


def _split_matrix_cell_courses(lines: list, default_start: str, default_end: str) -> list:
    """
    Takes vertically sorted text lines inside one matrix cell and returns
    a list of (course_text, start_time, end_time) tuples.
    Handles inline time overrides like '(11:30 - 12:30)' and multi-course cells
    like 'Technical Writing (265)' + 'Communication and Presentation Skills (30)'.
    """
    clean_lines = []
    override_start, override_end = "", ""
    for raw in lines:
        ln = _clean_cell(raw)
        if not ln:
            continue
        if INLINE_TIME_RE.match(ln):
            st, en, _ = _parse_time_range(ln)
            if st:
                override_start, override_end = st, en
                continue
        clean_lines.append(ln)

    if not clean_lines:
        return []

    st_use = override_start or default_start
    en_use = override_end or default_end

    # Split when a line ends with student count (e.g. "(265)") followed by another course title line
    chunks = []
    buf = []
    for i, ln in enumerate(clean_lines):
        buf.append(ln)
        if i + 1 < len(clean_lines) and STUDENT_COUNT_END_RE.search(ln):
            nxt = clean_lines[i + 1].lstrip()
            nxt_low = nxt.lower()
            if nxt and not nxt_low.startswith("with ") and not nxt.startswith("(") and not INLINE_TIME_RE.match(nxt):
                chunks.append(" ".join(buf))
                buf = []
    if buf:
        chunks.append(" ".join(buf))

    out = []
    for ch in chunks:
        txt = ch.strip()
        # Strip inline trailing time if embedded inside same line (rare)
        m_inline = re.search(r"\(\s*(\d{1,2}[:.]\d{2}\s*[-–—]\s*\d{1,2}[:.]\d{2})\s*\)", txt)
        c_st, c_en = st_use, en_use
        if m_inline:
            ts, te, _ = _parse_time_range(m_inline.group(1))
            if ts:
                c_st, c_en = ts, te
                txt = (txt[:m_inline.start()] + " " + txt[m_inline.end():]).strip()
        # Strip trailing student count "(685)"
        txt = STUDENT_COUNT_END_RE.sub("", txt).strip(" -–—/|:,")
        if len(txt) >= 2:
            out.append((txt, c_st, c_en))
    return out


def _col_x_range(tbl, col_idx: int, prefer_rows: list) -> tuple:
    for r_i in prefer_rows:
        if 0 <= r_i < len(tbl.rows):
            cells = tbl.rows[r_i].cells
            if col_idx < len(cells) and cells[col_idx]:
                c = cells[col_idx]
                return (float(c[0]), float(c[2]))
    for r in tbl.rows:
        if col_idx < len(r.cells) and r.cells[col_idx]:
            c = r.cells[col_idx]
            return (float(c[0]), float(c[2]))
    return None


def _extract_from_matrix_table(page, tbl, courses: list) -> tuple:
    """
    Geometric 2D matrix timetable extractor:
    Reads intact lines from page.get_text('dict') so rotated vertical dates (Pages 3 & 4),
    leading blank columns, half-row time offsets, and split multi-row course names are all preserved accurately.
    Returns (is_matrix, exams, tracks).
    """
    rows = tbl.extract() or []
    if len(rows) < 3:
        return False, [], []

    header_row_idx = -1
    day_col = -1
    time_col = -1
    for r_i, row in enumerate(rows[:3]):
        d_c = -1
        t_c = -1
        has_course_col = False
        has_matrix_kw = False
        non_empty_data = 0
        for c_i, cell in enumerate(row):
            cl = _clean_cell(cell)
            if not cl:
                continue
            role = _classify_header_col(cl)
            if role in ("day", "date") and d_c < 0:
                d_c = c_i
            elif role == "time" and t_c < 0:
                t_c = c_i
            elif role == "course":
                has_course_col = True
            else:
                non_empty_data += 1
                if MATRIX_TERM_RE.search(cl):
                    has_matrix_kw = True
        if d_c >= 0 and t_c >= 0 and not has_course_col and (non_empty_data >= 2 or has_matrix_kw):
            header_row_idx = r_i
            day_col = d_c
            time_col = t_c
            break

    if header_row_idx < 0:
        return False, [], []

    has_sub = (header_row_idx + 1 < len(rows)) and _is_subheader_row(rows[header_row_idx + 1])
    sub_row_idx = header_row_idx + 1 if has_sub else header_row_idx
    header_bottom_y = float(tbl.rows[sub_row_idx].bbox[3])

    # Build combined track labels per column propagating merged parent headers (e.g. Term 3 across 3 cols)
    n_cols = len(rows[header_row_idx])
    parent_labels = [""] * n_cols
    cur_parent = ""
    for c_i in range(n_cols):
        if c_i <= max(day_col, time_col):
            continue
        raw_p = _clean_cell(rows[header_row_idx][c_i]) if c_i < len(rows[header_row_idx]) else ""
        if raw_p:
            cur_parent = raw_p
        parent_labels[c_i] = cur_parent

    prefer_rows = [sub_row_idx, header_row_idx]
    time_xr = _col_x_range(tbl, time_col, [header_row_idx, sub_row_idx])
    if not time_xr:
        # Derive time column x-range from first non-None cell in time_col below header
        time_xr = _col_x_range(tbl, time_col, list(range(sub_row_idx + 1, len(tbl.rows))))
    if not time_xr:
        return False, [], []
    time_x0, time_x1 = time_xr

    track_cols = []
    for c_i in range(max(day_col, time_col) + 1, n_cols):
        xr = _col_x_range(tbl, c_i, prefer_rows)
        if not xr:
            continue
        sub_lbl = _clean_cell(rows[sub_row_idx][c_i]) if (has_sub and c_i < len(rows[sub_row_idx])) else ""
        p_lbl = parent_labels[c_i]
        if p_lbl and sub_lbl and p_lbl.lower() != sub_lbl.lower():
            lbl = f"{p_lbl} · {sub_lbl}"
        else:
            lbl = sub_lbl or p_lbl or f"Track {c_i}"
        track_cols.append({"idx": c_i, "x0": xr[0], "x1": xr[1], "label": lbl})

    if not track_cols:
        return False, [], []

    # Collect intact lines from page dict inside table bounds below header
    tbl_bottom_y = float(tbl.bbox[3]) + 6.0
    day_anchors = []   # (yc, date_iso)
    time_anchors = []  # (yc, start_t, end_t)
    course_lines = []  # dict(x0, y0, x1, y1, xc, yc, text)

    page_dict = page.get_text("dict")
    for b in page_dict.get("blocks", []):
        if b.get("type") != 0:
            continue
        for ln in b.get("lines", []):
            txt = "".join(s.get("text", "") for s in ln.get("spans", [])).strip()
            if not txt:
                continue
            x0, y0, x1, y1 = (float(v) for v in ln["bbox"])
            xc, yc = (x0 + x1) / 2.0, (y0 + y1) / 2.0
            if y1 < header_bottom_y - 2.0 or y0 > tbl_bottom_y:
                continue
            if xc < time_x0 + 2.0:
                d_iso, _ = _parse_date_str(txt)
                if d_iso:
                    day_anchors.append((yc, d_iso))
            elif time_x0 - 3.0 <= xc <= time_x1 + 3.0:
                st, en, _ = _parse_time_range(txt)
                if st:
                    time_anchors.append((yc, st, en))
            elif x0 >= time_x1 - 3.0:
                course_lines.append({"x0": x0, "y0": y0, "x1": x1, "y1": y1, "xc": xc, "yc": yc, "text": txt})

    if not time_anchors or not day_anchors:
        return False, [], []

    time_anchors.sort(key=lambda t: t[0])
    slots = []
    for syc, st, en in time_anchors:
        nearest_day = min(day_anchors, key=lambda d: abs(d[0] - syc))
        if abs(nearest_day[0] - syc) > 60.0:
            continue
        slots.append({"yc": syc, "date": nearest_day[1], "start": st, "end": en})

    if not slots:
        return False, [], []

    # Map course lines to nearest time slot and group overlapping horizontal lines within the same slot
    by_slot = {}
    for cl in course_lines:
        s_idx = min(range(len(slots)), key=lambda i: abs(slots[i]["yc"] - cl["yc"]))
        if abs(slots[s_idx]["yc"] - cl["yc"]) > 26.0:
            continue
        by_slot.setdefault(s_idx, []).append(cl)

    # Also collect table cell bboxes for horizontal merge awareness
    raw_cells = [c for c in (tbl.cells or []) if c and (float(c[2]) - float(c[0])) > 10 and float(c[1]) >= header_bottom_y - 4.0]

    def _covering_track_cols(lx0: float, lx1: float, lyc: float) -> list:
        lx_mid = (lx0 + lx1) / 2.0
        # First check actual merged cell containing this line
        use_x0, use_x1 = lx0, lx1
        for cx0, cy0, cx1, cy1 in raw_cells:
            if cx0 - 2.0 <= lx_mid <= cx1 + 2.0 and cy0 - 2.0 <= lyc <= cy1 + 2.0:
                if cx0 >= time_x1 - 4.0:
                    use_x0, use_x1 = float(cx0), float(cx1)
                break
        matched = []
        min_ov = 6.0
        for tc in track_cols:
            ov = min(use_x1, tc["x1"]) - max(use_x0, tc["x0"])
            if ov >= min_ov:
                matched.append(tc)
        if not matched:
            nearest = min(track_cols, key=lambda tc: abs(((tc["x0"] + tc["x1"]) / 2.0) - lx_mid))
            matched = [nearest]
        return matched

    # Cluster lines per slot by x-overlap (keeps wrapped titles together cleanly!)
    exams_out = []
    tracks_set = set()
    for s_idx in sorted(by_slot.keys()):
        slot = slots[s_idx]
        s_lines = sorted(by_slot[s_idx], key=lambda it: (it["y0"], it["x0"]))
        clusters = []
        for ln in s_lines:
            tcs = _covering_track_cols(ln["x0"], ln["x1"], ln["yc"])
            col_indices = {tc["idx"] for tc in tcs}
            placed = False
            for cl in clusters:
                # Merge if lines share the same leftmost column OR overlap horizontally in text bbox
                horiz_ov = min(ln["x1"], cl["x1"]) - max(ln["x0"], cl["x0"])
                same_anchor = min(col_indices) == min(cl["col_indices"]) and abs(ln["y0"] - cl["y1"]) <= 18.0
                if same_anchor or (horiz_ov >= 8.0 and abs(ln["y0"] - cl["y1"]) <= 18.0):
                    cl["lines"].append(ln["text"])
                    cl["x0"] = min(cl["x0"], ln["x0"])
                    cl["x1"] = max(cl["x1"], ln["x1"])
                    cl["y1"] = max(cl["y1"], ln["y1"])
                    cl["col_indices"] |= col_indices
                    placed = True
                    break
            if not placed:
                clusters.append({
                    "lines": [ln["text"]],
                    "x0": ln["x0"],
                    "x1": ln["x1"],
                    "y0": ln["y0"],
                    "y1": ln["y1"],
                    "col_indices": set(col_indices),
                })

        for cl in clusters:
            covered_tcs = [tc for tc in track_cols if tc["idx"] in cl["col_indices"]]
            primary_tc = covered_tcs[0] if covered_tcs else track_cols[0]
            track_label = primary_tc["label"]
            tracks_set.add(track_label)
            extra_note = track_label
            if len(covered_tcs) > 1:
                # Note when merged across multiple tracks
                if all(tc["label"].startswith(track_label.split(" · ")[0]) for tc in covered_tcs):
                    extra_note = f"{track_label} (مشترك)"
                else:
                    extra_note = f"{track_label} + {len(covered_tcs) - 1} مسارات"

            parsed_courses = _split_matrix_cell_courses(cl["lines"], slot["start"], slot["end"])
            for c_text, st_use, en_use in parsed_courses:
                bldg, rm, cleaned_name = _extract_location(c_text)
                if not cleaned_name:
                    cleaned_name = c_text
                rec = _build_exam_record(
                    cleaned_name,
                    "",
                    slot["date"],
                    st_use,
                    en_use,
                    bldg,
                    rm,
                    courses,
                    extra_note=extra_note,
                    track=track_label,
                )
                exams_out.append(rec)

    return True, exams_out, sorted(tracks_set, key=_track_sort_key)


def _extract_from_tables(doc, courses: list) -> tuple:
    exams = []
    seen_map = {}
    tracks_set = set()

    def _add_exam(rec: dict):
        key = (rec["courseName"].lower(), rec["date"], rec["startTime"])
        existing = seen_map.get(key)
        if existing is None:
            seen_map[key] = rec
            exams.append(rec)
            return
        # Prefer matched course or earlier term label
        if rec.get("matchedCourseId") and not existing.get("matchedCourseId"):
            existing["matchedCourseId"] = rec["matchedCourseId"]
            existing["matchedCourseName"] = rec["matchedCourseName"]
            existing["selected"] = True
        if rec.get("track") and rec["track"] not in (existing.get("notes") or ""):
            existing["notes"] = (existing.get("notes", "") + " · " + rec["track"]).strip(" ·")[:240]

    for page in doc:
        try:
            tables = page.find_tables()
            table_list = tables.tables if tables else []
        except Exception:
            continue
        for tbl in table_list:
            is_matrix, m_exams, m_tracks = _extract_from_matrix_table(page, tbl, courses)
            if is_matrix:
                tracks_set.update(m_tracks)
                for ex in m_exams:
                    _add_exam(ex)
                continue

            rows = tbl.extract() or []
            if len(rows) < 2:
                continue
            col_map = {}
            header_idx = -1
            for r_i, row in enumerate(rows[:4]):
                tmp_map = {}
                for c_i, cell in enumerate(row):
                    k = _classify_header_col(cell)
                    if k and k not in tmp_map.values():
                        tmp_map[c_i] = k
                if len(tmp_map) >= 2:
                    col_map = tmp_map
                    header_idx = r_i
                    break

            last_date = ""
            last_start = ""
            last_end = ""
            start_row = header_idx + 1 if header_idx >= 0 else 0
            for row in rows[start_row:]:
                cells = [_clean_cell(c) for c in row]
                if not any(cells):
                    continue
                row_join = " | ".join(c for c in cells if c)
                if len(row_join) < 4:
                    continue
                if sum(1 for c in cells if _classify_header_col(c)) >= 3 and not _parse_date_str(row_join)[0]:
                    continue

                d_val, s_val, e_val = "", "", ""
                c_name, c_code, bldg, rm = "", "", "", ""
                if col_map:
                    for c_i, cell_val in enumerate(cells):
                        role = col_map.get(c_i, "")
                        if role in ("date", "day") and not d_val:
                            d_val, _ = _parse_date_str(cell_val)
                        elif role == "time" and not s_val:
                            s_val, e_val, _ = _parse_time_range(cell_val)
                        elif role == "code":
                            c_code = cell_val
                        elif role == "course":
                            c_name = cell_val
                        elif role == "building":
                            bldg = cell_val
                        elif role == "room":
                            rm = cell_val
                else:
                    d_val, d_raw = _parse_date_str(row_join)
                    s_val, e_val, t_raw = _parse_time_range(row_join)
                    rem = row_join
                    if d_raw:
                        rem = rem.replace(d_raw, " ")
                    if t_raw:
                        rem = rem.replace(t_raw, " ")
                    bldg, rm, rem = _extract_location(rem)
                    c_name = re.sub(r"\b(?:sun|mon|tue|wed|thu|fri|sat|sunday|monday|tuesday|wednesday|thursday|friday|saturday|الأحد|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت)\b", " ", rem, flags=re.I)
                    c_name = re.sub(r"\|+", " ", c_name).strip()

                if not d_val and last_date:
                    d_val = last_date
                if not s_val and last_start:
                    s_val, e_val = last_start, last_end

                if d_val:
                    last_date = d_val
                if s_val:
                    last_start, last_end = s_val, e_val

                if not bldg and rm:
                    b2, r2, _ = _extract_location(rm)
                    if b2:
                        bldg = b2
                    if r2:
                        rm = r2
                elif bldg and not rm and re.search(r"hall|room|lab|مدرج|قاعة|معمل|لجنة", bldg, re.I):
                    b2, r2, _ = _extract_location(bldg)
                    if b2:
                        bldg = b2
                    if r2:
                        rm = r2

                if not c_name and not c_code:
                    continue
                if not d_val and not s_val:
                    continue
                rec = _build_exam_record(c_name, c_code, d_val, s_val, e_val, bldg, rm, courses)
                _add_exam(rec)

    exams.sort(key=lambda r: (r.get("date") or "9999-99-99", r.get("startTime") or "99:99", r.get("courseName", "").lower()))
    return exams, sorted(tracks_set, key=_track_sort_key)


def _extract_from_text_lines(raw_text: str, courses: list) -> list:
    exams = []
    seen = set()
    last_date = ""
    last_start = ""
    last_end = ""

    for ln in str(raw_text or "").splitlines():
        line = _clean_cell(ln)
        if len(line) < 5:
            continue
        if sum(1 for kw in ("date", "time", "course", "room", "building", "التاريخ", "المادة", "القاعة") if kw in line.lower()) >= 3:
            continue

        d_val, d_raw = _parse_date_str(line)
        s_val, e_val, t_raw = _parse_time_range(line)
        rem = line
        if d_raw:
            rem = rem.replace(d_raw, " ")
            last_date = d_val
        if t_raw:
            rem = rem.replace(t_raw, " ")
            last_start, last_end = s_val, e_val

        rem_no_days = re.sub(
            r"\b(?:sun|mon|tue|wed|thu|fri|sat|sunday|monday|tuesday|wednesday|thursday|friday|saturday|الأحد|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت)\b",
            " ",
            rem,
            flags=re.I,
        ).strip(" -–—/|:,")
        if len(rem_no_days) < 3:
            continue

        use_date = d_val or last_date
        use_start = s_val or last_start
        use_end = e_val or last_end
        if not use_date:
            continue

        bldg, rm, rem_course = _extract_location(rem_no_days)
        code_m = re.search(r"\b([A-Z]{2,5}\s*[-]?\s*\d{3,4})\b", rem_course)
        c_code = code_m.group(1) if code_m else ""
        if code_m:
            rem_course = (rem_course[:code_m.start()] + " " + rem_course[code_m.end():]).strip()

        if len(rem_course) < 2 and not c_code:
            continue
        if not (d_val or s_val or bldg or rm or c_code):
            continue

        rec = _build_exam_record(rem_course, c_code, use_date, use_start, use_end, bldg, rm, courses)
        dedupe_key = (rec["courseName"].lower(), rec["date"], rec["startTime"])
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)
        exams.append(rec)
    return exams


def _gemini_extract_pdf(pdf_bytes: bytes, courses: list, api_key: str) -> list:
    if not api_key or len(pdf_bytes) > 15_000_000:
        return []
    course_names = ", ".join([f"{c.get('code', '')} {c.get('name', '')}".strip() for c in courses]) or "(none)"
    prompt = (
        "Extract EVERY exam entry from this exam schedule PDF as strict JSON with key 'exams' (array of objects). "
        "Each object MUST have: courseName (string), courseCode (string), title (string), "
        "date (YYYY-MM-DD), startTime (HH:MM 24h), endTime (HH:MM 24h or ''), "
        "building (string or ''), room (string hall/room/lab/committee or ''), notes (string or ''). "
        f"Known student courses: {course_names}. Read both Arabic and English accurately. "
        "Parse ambiguous dates as DD/MM."
    )
    url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
    body = json.dumps({
        "contents": [{
            "parts": [
                {"text": prompt},
                {"inline_data": {"mime_type": "application/pdf", "data": base64.b64encode(pdf_bytes).decode("ascii")}},
            ]
        }],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
    }).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key.strip()},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=35) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    raw_json = data["candidates"][0]["content"]["parts"][0]["text"].strip()
    parsed = json.loads(raw_json)
    out = []
    for item in (parsed.get("exams") or []):
        if not isinstance(item, dict):
            continue
        d_val, _ = _parse_date_str(str(item.get("date") or ""))
        st, en = str(item.get("startTime") or "").strip(), str(item.get("endTime") or "").strip()
        if not re.match(r"^\d{2}:\d{2}$", st):
            st2, en2, _ = _parse_time_range(st)
            st, en = st2 or "09:00", en or en2
        rec = _build_exam_record(
            item.get("courseName") or item.get("title") or "",
            item.get("courseCode") or "",
            d_val,
            st,
            en,
            item.get("building") or "",
            item.get("room") or "",
            courses,
            item.get("notes") or "",
        )
        out.append(rec)
    return out


def extract_schedule_from_pdf_bytes(pdf_bytes: bytes, courses: list, api_key: str = "") -> dict:
    """Main entry point: parses exam schedule PDF bytes into structured, editable exam records."""
    if not pdf_bytes or not pdf_bytes.startswith(b"%PDF"):
        return {"ok": False, "error": "الملف المرفوع ليس ملف PDF صالحاً."}

    raw_text = ""
    gemini_warning = ""
    if api_key:
        try:
            gm_exams = _gemini_extract_pdf(pdf_bytes, courses, api_key)
            if gm_exams:
                if not any(e["selected"] for e in gm_exams) and len(gm_exams) <= 10:
                    for e in gm_exams:
                        e["selected"] = True
                return {
                    "ok": True,
                    "engine": "gemini-2.5-flash",
                    "pageCount": 0,
                    "hasText": True,
                    "rawPreview": "",
                    "exams": gm_exams,
                    "tracks": [],
                }
        except Exception as ge:
            gemini_warning = str(ge)[:160]

    page_count = 0
    raw_text_parts = []
    exams = []
    tracks = []

    if pymupdf is not None:
        try:
            doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        except Exception:
            return {"ok": False, "error": "تعذّر فتح ملف الـ PDF — قد يكون تالفاً أو محمياً بكلمة مرور."}
        try:
            page_count = len(doc)
            exams, tracks = _extract_from_tables(doc, courses)
            if not exams:
                for page in doc:
                    raw_text_parts.append(page.get_text("text", sort=True) or "")
                raw_text = "\n".join(raw_text_parts).strip()
                if raw_text:
                    exams = _extract_from_text_lines(raw_text, courses)
            elif page_count > 0:
                raw_text = (doc[0].get_text("text", sort=True) or "").strip()
        finally:
            doc.close()
    elif pypdf is not None:
        import io
        try:
            reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
        except Exception:
            return {"ok": False, "error": "تعذّر فتح ملف الـ PDF — قد يكون تالفاً أو محمياً بكلمة مرور."}
        page_count = len(reader.pages)
        for pg in reader.pages:
            raw_text_parts.append(pg.extract_text() or "")
        raw_text = "\n".join(raw_text_parts).strip()
        if raw_text:
            exams = _extract_from_text_lines(raw_text, courses)
    else:
        return {"ok": False, "error": "مكتبة قراءة الـ PDF غير متوفرة على الجهاز."}

    if exams and not any(e["selected"] for e in exams) and len(exams) <= 10:
        for e in exams:
            e["selected"] = True

    out = {
        "ok": True,
        "engine": "offline-pymupdf" if pymupdf is not None else "offline-pypdf",
        "pageCount": page_count,
        "hasText": bool(raw_text.strip()),
        "rawPreview": raw_text[:1500],
        "exams": exams,
        "tracks": tracks,
    }
    if gemini_warning:
        out["geminiWarning"] = gemini_warning
    return out
