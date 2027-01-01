#!/usr/bin/env python3
"""
Masar Personal Grades Engine (Privacy-First Grade Sheet Parser & Student Matcher)
- Zero new dependencies: uses already-installed PyMuPDF (`pymupdf` / `fitz`) for PDFs,
  plus Python stdlib (`zipfile` + `xml.etree.ElementTree` + `csv`) for Excel (.xlsx) & CSV.
- Handles all 5 real university grade table layouts (English/Arabic headers, LTR/RTL order,
  multi-assessment columns, merged Section/Group cells, row-index columns, missing Name column,
  minimal 2-column ID/Total tables, and stray margin numbers).
- Privacy-First: raw class-wide PDFs are NEVER saved to disk or exposed to students;
  `build_student_personal_grades` returns ONLY records matching the authenticated student's ID.
"""

import csv
import datetime
import io
import math
import re
import secrets
import unicodedata
import xml.etree.ElementTree as ET
import xml.parsers.expat as expat
import zipfile
from collections import Counter

try:
    import pymupdf
except Exception:
    try:
        import fitz as pymupdf  # noqa: N813
    except Exception:
        pymupdf = None

MAX_GRADE_FILE_BYTES = 15 * 1024 * 1024  # 15 MB
MAX_PDF_PAGES = 60
MAX_XLSX_ENTRY_BYTES = 20 * 1024 * 1024  # 20 MB per-entry zip-bomb guard
MAX_XLSX_TOTAL_BYTES = 25 * 1024 * 1024  # 25 MB combined uncompressed budget
MAX_XLSX_SHARED_STRINGS = 100_000
MAX_PARSED_ROWS = 5000
MAX_RECORDS_PER_SHEET = 5000

ARABIC_DIGITS_TRANS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
BIDI_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]")

ID_HEADER_RE = re.compile(
    r"(الرقم\s*الجامع[يی]|رقم\s*الطالب|كود\s*الطالب|الكود|student\s*id|univ(?:ersity)?\s*id|acad(?:emic)?\s*id|\bid\b|code)",
    re.IGNORECASE,
)
NAME_HEADER_RE = re.compile(
    r"(اسم\s*الطالب|الاسم\s*رباع[يی]|الاسم\s*بالكامل|الاسم|student\s*name|full\s*name|\bname\b)",
    re.IGNORECASE,
)
INDEX_HEADER_RE = re.compile(r"^(?:م|مسلسل|رقم|no\.?|sr\.?|s\.?no\.?|#|idx|index)$", re.IGNORECASE)
GROUP_SEC_HEADER_RE = re.compile(r"(مجموع[ةه]|السكشن|سكشن|فرقة|group|grp|section|sec|class|lab\s*grp)", re.IGNORECASE)
ASSESSMENT_HEADER_RE = re.compile(
    r"(quiz|mid(?:term)?|final|total|lab|sheet|assign(?:ment)?|hw|homework|project|bonus|exam|score|grade|mark|practical|oral|attendance|coursework|year\s*work|"
    r"كويز|ميدتيرم|ميدترم|فاينال|فاينل|(?:ال)?مجموع(?![ةه])|الاجمالي|الإجمالي|لاب|شيت|واجب|تكليف|مشروع|امتحان|درج[ةه]|درجات|عملي|أعمال|اعمال|حضور|تقييم)",
    re.IGNORECASE,
)
ABSENT_TOKENS = frozenset({
    "", "-", "—", "–", "n/a", "na", "ab", "abs", "absent", "غ", "غائب", "غائبه", "غائبة", "لم يحضر", "none", "null",
})
NON_NAME_VALUES_RE = re.compile(r"^(?:sec(?:tion)?|group|grp|مجموع[ةه]|سكشن)\s*\(?\d+\)?$", re.IGNORECASE)
SCORE_MAX_IN_HEADER_RE = re.compile(r"(?:\(\s*(\d+(?:\.\d+)?)\s*\)|\[\s*(\d+(?:\.\d+)?)\s*\]|/\s*(\d+(?:\.\d+)?)|(?:from|of|من)\s*(\d+(?:\.\d+)?))", re.IGNORECASE)
TRAILING_MAX_RE = re.compile(r"^(total|mid(?:term)?|final|exam|score|grade|marks?|المجموع|الإجمالي|الاجمالي)\s+(\d+(?:\.\d+)?)$", re.IGNORECASE)
LETTER_RE = re.compile(r"[A-Za-z\u0600-\u06FF]")
XLSX_SHEET_MEMBER_RE = re.compile(r"^xl/worksheets/sheet\d+\.xml$")


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _safe_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


CLAIM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_claim_code(length: int = 8) -> str:
    """Generates a high-entropy unambiguous per-student claim PIN (default 8 chars, ~40 bits)."""
    n = max(6, min(12, int(length or 8)))
    return "".join(secrets.choice(CLAIM_CODE_ALPHABET) for _ in range(n))


def sanitize_display_name(raw, max_len: int = 80) -> str:
    """Strips control & bidi characters, normalizes Unicode, collapses whitespace, and caps length."""
    s = _clean_text(raw)
    if not s:
        return ""
    return re.sub(r"\s+", " ", s).strip()[: max(1, int(max_len or 80))]


def csv_safe_cell(val) -> str:
    """Mitigates CSV formula injection by prefixing risky leading characters with a single quote."""
    s = str(val if val is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def _clean_text(raw) -> str:
    s = unicodedata.normalize("NFKC", str(raw if raw is not None else ""))
    s = BIDI_CTRL_RE.sub("", s)
    s = s.replace("\r", " ").replace("\n", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s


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
    "نيد", "هللا", "هعمج", "نمحرلا", "ميلحلا", "زيزعلا",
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
    """Returns (rev_score, norm_score) for detecting visual-order reversed Arabic PDF text."""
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


def _cleanup_arabic_ligatures(s: str) -> str:
    s = re.sub(r"\bعبداللها\b", "عبدالله", s)
    s = re.sub(r"\bاهلل\b", "الله", s)
    return s


def _looks_reversed_arabic(s: str) -> bool:
    """Heuristic for reversed Arabic words extracted from older PDF text streams."""
    if not re.search(r"[\u0600-\u06FF]{2,}", s):
        return False
    rv, nm = _score_arabic_direction(s)
    return rv > nm


def normalize_student_name(raw, force_if_ambiguous: bool = False) -> str:
    s = _clean_text(raw)
    if not s:
        return ""
    rv, nm = _score_arabic_direction(s)
    if rv > nm or (force_if_ambiguous and nm == 0 and re.search(r"[\u0600-\u06FF]{2,}", s)):
        words = s.split(" ")
        if all(re.search(r"[\u0600-\u06FF]", w) for w in words):
            s = " ".join(w[::-1] for w in reversed(words))
        s = _cleanup_arabic_ligatures(s)
    return re.sub(r"\s+", " ", s).strip()[:160]


def normalize_university_id(raw) -> str:
    """Normalizes a University ID (converts Arabic-Indic digits, strips noise, validates length 4-15)."""
    s = _clean_text(raw).translate(ARABIC_DIGITS_TRANS)
    if re.fullmatch(r"\d+\.0+", s):
        s = s.split(".", 1)[0]
    cleaned = re.sub(r"[^A-Za-z0-9]", "", s)
    if not (4 <= len(cleaned) <= 15):
        return ""
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) < 4:
        return ""
    return cleaned.upper()


def parse_score_cell(raw) -> tuple:
    """
    Parses a score cell into (score_float_or_None, status).
    status: 'scored' | 'absent' | 'error'
    """
    s = _clean_text(raw).translate(ARABIC_DIGITS_TRANS)
    low = s.lower()
    if low in ABSENT_TOKENS:
        return None, "absent"
    cand = s.replace(",", ".").replace("٪", "").replace("%", "").strip()
    m_frac = re.fullmatch(r"(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)", cand)
    if m_frac:
        try:
            return round(float(m_frac.group(1)), 2), "scored"
        except ValueError:
            return None, "error"
    if re.fullmatch(r"\d+(?:\.\d+)?", cand):
        try:
            val = float(cand)
            if val < 0 or val > 1000:
                return None, "error"
            return round(val, 2), "scored"
        except ValueError:
            return None, "error"
    return None, "error"


def parse_header_assessment(header_text: str, default_name: str = "", default_max=None) -> tuple:
    """Extracts (assessment_name, max_score_or_None) from headers like 'Quiz 1 (10)', 'Total 20', 'QUIZ 1'."""
    h = _clean_text(header_text).translate(ARABIC_DIGITS_TRANS)
    max_score = None
    name = h

    m_paren = SCORE_MAX_IN_HEADER_RE.search(h)
    if m_paren:
        raw_num = next((g for g in m_paren.groups() if g is not None), None)
        if raw_num is not None:
            try:
                val = float(raw_num)
                if 0 < val <= 1000:
                    max_score = round(val, 2)
            except ValueError:
                pass
        name = _clean_text(h[:m_paren.start()] + " " + h[m_paren.end():])
    else:
        m_trail = TRAILING_MAX_RE.match(h)
        if m_trail:
            try:
                val = float(m_trail.group(2))
                if 0 < val <= 1000:
                    max_score = round(val, 2)
                    name = _clean_text(m_trail.group(1))
            except ValueError:
                pass

    if not name:
        name = _clean_text(default_name) or "Assessment"
    if max_score is None and default_max is not None:
        try:
            dm = float(default_max)
            if 0 < dm <= 1000:
                max_score = round(dm, 2)
        except (TypeError, ValueError):
            pass
    return name[:100], max_score


def _extract_pdf_grids(raw_bytes: bytes) -> list:
    if not raw_bytes.startswith(b"%PDF"):
        raise ValueError("الملف المرفوع ليس ملف PDF صالحاً.")
    if pymupdf is None:
        raise RuntimeError("مكتبة PyMuPDF غير متوفرة لقراءة ملفات PDF.")

    doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
    all_grids = []
    try:
        for page_idx in range(min(len(doc), MAX_PDF_PAGES)):
            page = doc[page_idx]
            page_rows = []
            try:
                tf = page.find_tables()
                tables = tf.tables if tf is not None else []
            except Exception:
                tables = []

            for tbl in tables:
                try:
                    raw_tbl = tbl.extract()
                except Exception:
                    continue
                if not raw_tbl:
                    continue
                for r in raw_tbl:
                    if not r:
                        continue
                    cleaned = [_clean_text(c) for c in r]
                    if any(cleaned):
                        page_rows.append(cleaned)

            if len(page_rows) >= 2:
                all_grids.append(page_rows)
                continue

            # Fallback: coordinate-based word clustering (handles borderless or RTL PDFs)
            try:
                words = page.get_text("words") or []
            except Exception:
                words = []
            if not words:
                continue
            words_sorted = sorted(words, key=lambda w: (round(w[1], 1), w[0]))
            line_buckets = []
            for w in words_sorted:
                x0, y0, x1, y1, txt = float(w[0]), float(w[1]), float(w[2]), float(w[3]), _clean_text(w[4])
                if not txt:
                    continue
                if not line_buckets or abs(y0 - line_buckets[-1]["y"]) > 4.5:
                    line_buckets.append({"y": y0, "items": [(x0, x1, txt)]})
                else:
                    line_buckets[-1]["items"].append((x0, x1, txt))

            fallback_rows = []
            for b in line_buckets:
                items = sorted(b["items"], key=lambda it: it[0])
                cells = []
                cur_txt = items[0][2]
                cur_x1 = items[0][1]
                for x0, x1, txt in items[1:]:
                    if x0 - cur_x1 <= 10.0:
                        cur_txt = f"{cur_txt} {txt}"
                    else:
                        cells.append(_clean_text(cur_txt))
                        cur_txt = txt
                    cur_x1 = max(cur_x1, x1)
                cells.append(_clean_text(cur_txt))
                if any(cells):
                    fallback_rows.append(cells)
            if fallback_rows:
                all_grids.append(fallback_rows)
    finally:
        doc.close()

    return all_grids


def _col_letter_to_idx(ref: str) -> int:
    letters = "".join(ch for ch in ref if ch.isalpha()).upper()
    if not letters or len(letters) > 4:
        return 0
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def _reject_xml_dtd_and_entities(data: bytes) -> None:
    """Rejects DOCTYPE/ENTITY/NOTATION declarations across UTF-8, UTF-16, and UTF-32 XML."""
    parser = expat.ParserCreate()
    try:
        parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    except Exception:
        pass

    def _forbid(*_args, **_kwargs):
        raise ValueError("ملف Excel يحتوي على بنية XML غير مسموح بها.")

    parser.StartDoctypeDeclHandler = _forbid
    parser.EntityDeclHandler = _forbid
    parser.UnparsedEntityDeclHandler = _forbid
    parser.NotationDeclHandler = _forbid
    parser.ExternalEntityRefHandler = _forbid
    try:
        parser.Parse(data, True)
    except ValueError:
        raise
    except expat.ExpatError:
        raise ValueError("ملف Excel يحتوي على XML تالف أو غير صالح.")


def _extract_xlsx_grid(raw_bytes: bytes) -> list:
    if not zipfile.is_zipfile(io.BytesIO(raw_bytes)):
        raise ValueError("ملف Excel (.xlsx) غير صالح.")
    with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
        names = set(zf.namelist())
        if "xl/worksheets/sheet1.xml" not in names:
            sheet_cands = sorted(n for n in names if XLSX_SHEET_MEMBER_RE.match(n))
            if not sheet_cands:
                raise ValueError("لم يتم العثور على ورقة بيانات داخل ملف Excel.")
            sheet_name = sheet_cands[0]
        else:
            sheet_name = "xl/worksheets/sheet1.xml"

        total_uncompressed = 0

        def _safe_read_xml(member_name: str):
            nonlocal total_uncompressed
            remaining = MAX_XLSX_TOTAL_BYTES - total_uncompressed
            if remaining <= 0:
                raise ValueError("حجم بيانات Excel الإجمالي أكبر من الحد المسموح به.")
            cap = min(MAX_XLSX_ENTRY_BYTES, remaining)
            with zf.open(member_name, "r") as mf:
                data = mf.read(cap + 1)
            if len(data) > cap:
                raise ValueError("حجم بيانات Excel أكبر من الحد المسموح به.")
            total_uncompressed += len(data)
            _reject_xml_dtd_and_entities(data)
            return ET.fromstring(data)

        shared_strings = []
        if "xl/sharedStrings.xml" in names:
            ss_root = _safe_read_xml("xl/sharedStrings.xml")
            for si in ss_root.iter():
                if si.tag.endswith("}si") or si.tag == "si":
                    if len(shared_strings) >= MAX_XLSX_SHARED_STRINGS:
                        break
                    parts = [t.text or "" for t in si.iter() if t.tag.endswith("}t") or t.tag == "t"]
                    shared_strings.append(_clean_text("".join(parts)))

        ws_root = _safe_read_xml(sheet_name)
        rows = []
        for row_el in ws_root.iter():
            if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                continue
            if len(rows) >= MAX_PARSED_ROWS:
                break
            row_map = {}
            max_c = 0
            for c_el in row_el:
                if not (c_el.tag.endswith("}c") or c_el.tag == "c"):
                    continue
                ref = c_el.attrib.get("r", "")
                c_idx = _col_letter_to_idx(ref) if ref else max_c
                max_c = max(max_c, c_idx)
                c_type = c_el.attrib.get("t", "")
                val = ""
                if c_type == "inlineStr":
                    val = "".join(t.text or "" for t in c_el.iter() if t.tag.endswith("}t") or t.tag == "t")
                else:
                    v_el = next((ch for ch in c_el if ch.tag.endswith("}v") or ch.tag == "v"), None)
                    if v_el is not None and v_el.text is not None:
                        if c_type == "s":
                            try:
                                s_i = int(v_el.text)
                                val = shared_strings[s_i] if 0 <= s_i < len(shared_strings) else ""
                            except ValueError:
                                val = ""
                        else:
                            val = v_el.text
                row_map[c_idx] = _clean_text(val)
            if row_map:
                row_list = [row_map.get(i, "") for i in range(min(max_c + 1, 40))]
                if any(row_list):
                    rows.append(row_list)
        return rows


def _extract_csv_grid(raw_bytes: bytes) -> list:
    text = None
    for enc in ("utf-8-sig", "utf-8", "cp1256", "latin-1"):
        try:
            text = raw_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise ValueError("تعذر فك ترميز ملف CSV.")
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        delim = dialect.delimiter
    except Exception:
        delim = "\t" if sample.count("\t") > sample.count(",") else (";" if sample.count(";") > sample.count(",") else ",")
    reader = csv.reader(io.StringIO(text), delimiter=delim)
    rows = []
    for r in reader:
        if len(rows) >= MAX_PARSED_ROWS:
            break
        cleaned = [_clean_text(c) for c in r[:40]]
        if any(cleaned):
            rows.append(cleaned)
    return rows


def _is_header_row(row: list) -> bool:
    joined = " ".join(c for c in row if c)
    if not joined:
        return False
    hits = 0
    if ID_HEADER_RE.search(joined):
        hits += 2
    if NAME_HEADER_RE.search(joined):
        hits += 2
    if ASSESSMENT_HEADER_RE.search(joined):
        hits += 1
    if GROUP_SEC_HEADER_RE.search(joined):
        hits += 1
    id_like = sum(1 for c in row if re.fullmatch(r"\d{5,10}", _clean_text(c).translate(ARABIC_DIGITS_TRANS)))
    if id_like >= 1:
        return False
    return hits >= 2


def _is_sequential_index_col(values: list) -> bool:
    nums = []
    for v in values:
        s = _clean_text(v).translate(ARABIC_DIGITS_TRANS)
        if not s:
            continue
        if not re.fullmatch(r"\d{1,4}", s):
            return False
        nums.append(int(s))
    if len(nums) < 3:
        return False
    diffs = [nums[i + 1] - nums[i] for i in range(len(nums) - 1)]
    return nums[0] in (1, 0) and sum(1 for d in diffs if d == 1) >= max(2, int(len(diffs) * 0.75))


def _pad_rows(rows: list) -> list:
    if not rows:
        return []
    width = min(max(len(r) for r in rows), 40)
    return [r[:width] + [""] * max(0, width - len(r)) for r in rows]


def _classify_columns(headers: list, data_rows: list) -> dict:
    ncols = len(headers)
    id_col = None
    name_col = None
    ignored_cols = set()
    score_cols = []

    for c in range(ncols):
        h = headers[c]
        if INDEX_HEADER_RE.match(h.strip()):
            ignored_cols.add(c)
        elif GROUP_SEC_HEADER_RE.search(h) and not ID_HEADER_RE.search(h):
            ignored_cols.add(c)
        elif id_col is None and ID_HEADER_RE.search(h):
            id_col = c
        elif name_col is None and NAME_HEADER_RE.search(h) and not ID_HEADER_RE.search(h):
            name_col = c

    for c in range(ncols):
        if c == id_col or c == name_col or c in ignored_cols:
            continue
        col_vals = [r[c] for r in data_rows if r[c]]
        if not col_vals:
            continue
        if _is_sequential_index_col(col_vals):
            ignored_cols.add(c)
            continue

        id_hits = 0
        for v in col_vals:
            uid_cand = normalize_university_id(v)
            if not uid_cand:
                continue
            sc_cand, st_cand = parse_score_cell(v)
            if st_cand == "scored" and sc_cand is not None and 0 <= sc_cand <= 200 and uid_cand.isdigit():
                continue
            id_hits += 1
        if id_col is None and id_hits >= max(1, int(len(col_vals) * 0.6)):
            id_col = c
            continue

        alpha_hits = sum(
            1 for v in col_vals
            if LETTER_RE.search(v) and not NON_NAME_VALUES_RE.match(v.strip()) and v.strip().lower() not in ABSENT_TOKENS
        )
        if name_col is None and alpha_hits >= max(2, int(len(col_vals) * 0.5)) and not ASSESSMENT_HEADER_RE.search(headers[c]):
            name_col = c
            continue

        h_is_assess = bool(ASSESSMENT_HEADER_RE.search(headers[c]))
        num_hits = 0
        for v in col_vals:
            sc, st = parse_score_cell(v)
            if st == "scored" and sc is not None and 0 <= sc <= 200:
                num_hits += 1
        if (h_is_assess and (num_hits > 0 or len(col_vals) == 0)) or (
            num_hits >= max(1, int(len(col_vals) * 0.4)) and id_hits < max(1, int(len(col_vals) * 0.5))
        ):
            score_cols.append(c)

    if not score_cols:
        for c in range(ncols):
            if c == id_col or c == name_col or c in ignored_cols:
                continue
            if ASSESSMENT_HEADER_RE.search(headers[c]):
                score_cols.append(c)

    if id_col is not None and not score_cols and ncols == 2:
        other = 1 - id_col
        if other != name_col and other not in ignored_cols:
            score_cols.append(other)

    return {
        "idCol": id_col,
        "nameCol": name_col,
        "scoreCols": score_cols,
        "ignoredCols": sorted(ignored_cols),
    }


def classify_grade_grid(raw_rows: list, default_assessment: str = "", default_max_score=None) -> dict:
    """Classifies columns across a 2D grade grid and returns structured preview records + stats."""
    rows = _pad_rows([r for r in (raw_rows or []) if any(_clean_text(c) for c in r)])
    if not rows:
        return {
            "assessments": [],
            "rows": [],
            "stats": {"totalRows": 0, "okCount": 0, "blankCount": 0, "errorCount": 0, "duplicateIds": []},
        }

    header_idx = None
    for idx, r in enumerate(rows[:6]):
        if _is_header_row(r):
            header_idx = idx
            break

    if header_idx is not None:
        headers = rows[header_idx]
        data_rows = rows[header_idx + 1:]
    else:
        headers = [""] * len(rows[0])
        data_rows = rows

    filtered_data = [r for r in data_rows if not _is_header_row(r)]
    col_map = _classify_columns(headers, filtered_data)
    id_col = col_map["idCol"]
    name_col = col_map["nameCol"]
    score_cols = col_map["scoreCols"]

    if id_col is None or not score_cols:
        return {
            "assessments": [],
            "rows": [],
            "stats": {
                "totalRows": len(filtered_data),
                "okCount": 0,
                "blankCount": 0,
                "errorCount": len(filtered_data),
                "duplicateIds": [],
            },
            "error": "تعذر تحديد عمود الرقم الجامعي أو عمود الدرجة تلقائياً — تأكد أن الملف جدول واضح.",
        }

    assessments = []
    for idx, sc_idx in enumerate(score_cols):
        raw_hdr = headers[sc_idx] if sc_idx < len(headers) else ""
        a_name, a_max = parse_header_assessment(raw_hdr, default_assessment, default_max_score)
        if len(score_cols) == 1 and default_assessment.strip():
            a_name = _clean_text(default_assessment)[:100]
        if len(score_cols) == 1 and default_max_score is not None:
            try:
                dm = float(default_max_score)
                if 0 < dm <= 1000:
                    a_max = round(dm, 2)
            except (TypeError, ValueError):
                pass
        assessments.append({
            "key": f"col_{idx}",
            "colIndex": sc_idx,
            "name": a_name,
            "maxScore": a_max,
            "scoredCount": 0,
            "blankCount": 0,
        })

    parsed_rows = []
    id_counts = Counter()

    for r_idx, r in enumerate(filtered_data):
        if len(parsed_rows) >= MAX_PARSED_ROWS:
            break
        raw_id_cell = r[id_col] if id_col < len(r) else ""
        raw_name_cell = r[name_col] if (name_col is not None and name_col < len(r)) else ""
        norm_id = normalize_university_id(raw_id_cell)
        norm_name = normalize_student_name(raw_name_cell)

        has_any_score = False
        scores = {}
        absent = {}
        issues = []
        row_status = "ok"

        for a in assessments:
            ci = a["colIndex"]
            raw_sc = r[ci] if ci < len(r) else ""
            sc_val, sc_st = parse_score_cell(raw_sc)
            if sc_st == "scored":
                has_any_score = True
                scores[a["key"]] = sc_val
                absent[a["key"]] = False
                a["scoredCount"] += 1
                if a["maxScore"] is not None and sc_val > a["maxScore"]:
                    issues.append(f"الدرجة ({sc_val}) أكبر من العظمى ({a['maxScore']}) في {a['name']}")
                    row_status = "warning"
            elif sc_st == "absent":
                scores[a["key"]] = None
                absent[a["key"]] = True
                a["blankCount"] += 1
            else:
                scores[a["key"]] = None
                absent[a["key"]] = False
                issues.append(f"قيمة غير صالحة «{raw_sc[:24]}» في {a['name']}")
                row_status = "error"

        if not norm_id and not has_any_score:
            continue
        if not norm_id:
            issues.insert(0, f"رقم جامعي غير صالح «{raw_id_cell[:20]}»")
            row_status = "error"
        else:
            id_counts[norm_id] += 1

        if row_status == "ok" and not has_any_score:
            row_status = "blank"

        parsed_rows.append({
            "rowNum": r_idx + 1,
            "studentId": norm_id or _clean_text(raw_id_cell)[:20],
            "studentName": norm_name,
            "scores": scores,
            "absent": absent,
            "status": row_status,
            "issue": " · ".join(issues),
        })

    duplicate_ids = sorted(sid for sid, cnt in id_counts.items() if cnt > 1)
    dup_set = set(duplicate_ids)
    for pr in parsed_rows:
        if pr["studentId"] in dup_set:
            pr["status"] = "warning" if pr["status"] != "error" else "error"
            pr["issue"] = (pr["issue"] + " · " if pr["issue"] else "") + "رقم جامعي مكرر"

    clean_assessments = [{k: v for k, v in a.items() if k != "colIndex"} for a in assessments]
    ok_count = sum(1 for pr in parsed_rows if pr["status"] == "ok")
    blank_count = sum(1 for pr in parsed_rows if pr["status"] == "blank")
    error_count = sum(1 for pr in parsed_rows if pr["status"] in ("error", "warning"))

    return {
        "assessments": clean_assessments,
        "rows": parsed_rows,
        "stats": {
            "totalRows": len(parsed_rows),
            "okCount": ok_count,
            "blankCount": blank_count,
            "errorCount": error_count,
            "duplicateIds": duplicate_ids,
        },
    }


def parse_grade_file(raw_bytes: bytes, filename: str, default_assessment: str = "", default_max_score=None) -> dict:
    """Entry point: parses PDF, Excel (.xlsx), or CSV grade sheets into structured preview JSON."""
    if not raw_bytes:
        raise ValueError("الملف فارغ.")
    if len(raw_bytes) > MAX_GRADE_FILE_BYTES:
        raise ValueError("حجم الملف يتجاوز الحد الأقصى المسموح به (15 ميجابايت).")

    fname_low = str(filename or "").strip().lower()
    if fname_low.endswith(".pdf") or raw_bytes.startswith(b"%PDF"):
        fmt = "pdf"
        grids = _extract_pdf_grids(raw_bytes)
        if not grids:
            raise ValueError("لم يتم العثور على أي جداول أو نصوص داخل ملف الـ PDF.")
        merged_rows = []
        for g in grids:
            merged_rows.extend(g)
        result = classify_grade_grid(merged_rows, default_assessment, default_max_score)
    elif fname_low.endswith(".xlsx"):
        fmt = "xlsx"
        rows = _extract_xlsx_grid(raw_bytes)
        result = classify_grade_grid(rows, default_assessment, default_max_score)
    elif fname_low.endswith(".csv"):
        fmt = "csv"
        rows = _extract_csv_grid(raw_bytes)
        result = classify_grade_grid(rows, default_assessment, default_max_score)
    else:
        raise ValueError("صيغة غير مدعومة — استخدم PDF أو Excel (.xlsx) أو CSV.")

    if result.get("error"):
        return {"ok": False, "format": fmt, **result}
    return {"ok": True, "format": fmt, **result}


def normalize_student_profile(raw) -> dict:
    if not isinstance(raw, dict):
        return {"fullName": "", "universityId": "", "updatedAt": ""}
    full_name = normalize_student_name(raw.get("fullName") or raw.get("name") or "")
    uid = normalize_university_id(raw.get("universityId") or raw.get("studentId") or "")
    return {
        "fullName": full_name,
        "universityId": uid,
        "updatedAt": str(raw.get("updatedAt") or "").strip()[:60],
    }


def normalize_grade_sheet(raw, now_iso: str = ""):
    if not isinstance(raw, dict):
        return None
    now = now_iso or _iso_now()
    course_name = _clean_text(raw.get("courseName") or "")[:160]
    assessment_name = _clean_text(raw.get("assessmentName") or "")[:120]
    if not course_name or not assessment_name:
        return None
    try:
        max_score = round(float(raw.get("maxScore") or 10), 2)
        if not (0 < max_score <= 1000):
            max_score = 10.0
    except (TypeError, ValueError):
        max_score = 10.0

    raw_recs = raw.get("records")
    records = {}
    if isinstance(raw_recs, dict):
        items = raw_recs.items()
    elif isinstance(raw_recs, list):
        items = ((r.get("studentId"), r) for r in raw_recs if isinstance(r, dict))
    else:
        items = []

    seen_dup_ids = set()
    strict_dups = bool(raw.get("rejectDuplicates"))
    allow_over_max = bool(raw.get("allowOverMax"))
    for k, rec in items:
        if len(records) >= MAX_RECORDS_PER_SHEET:
            break
        if not isinstance(rec, dict):
            continue
        sid = normalize_university_id(rec.get("studentId") or k)
        if not sid:
            continue
        if strict_dups and sid in seen_dup_ids:
            raise ValueError(f"الرقم الجامعي مكرر داخل الكشف: {sid}")
        seen_dup_ids.add(sid)
        score_raw = rec.get("score")
        raw_status = str(rec.get("status") or "").strip().lower()
        if isinstance(score_raw, bool):
            continue
        if isinstance(score_raw, str) and score_raw.strip() == "":
            score_raw = None
        if raw_status == "ungraded" or (score_raw is None and not rec.get("absent")):
            score_val = None
            is_absent = False
            rec_status = "ungraded"
        elif raw_status == "absent" or rec.get("absent"):
            score_val = None
            is_absent = True
            rec_status = "absent"
        else:
            try:
                score_val = round(float(score_raw), 2)
                if not math.isfinite(score_val) or score_val < 0 or score_val > 1000:
                    continue
                if strict_dups and not allow_over_max and score_val > max_score:
                    raise ValueError(f"الدرجة ({score_val}) تتجاوز الدرجة العظمى ({max_score}) للطالب {sid}")
                is_absent = False
                rec_status = "graded"
            except (TypeError, ValueError) as exc:
                if strict_dups and "تتجاوز" in str(exc):
                    raise
                continue
        records[sid] = {
            "studentId": sid,
            "studentName": normalize_student_name(rec.get("studentName") or ""),
            "score": score_val,
            "absent": is_absent,
            "status": rec_status,
        }

    return {
        "id": _clean_text(raw.get("id") or _safe_id("gs"))[:64],
        "courseId": _clean_text(raw.get("courseId") or "")[:80],
        "courseName": course_name,
        "courseCode": _clean_text(raw.get("courseCode") or "")[:32],
        "assessmentName": assessment_name,
        "maxScore": max_score,
        "updatedAt": str(raw.get("updatedAt") or now).strip()[:60],
        "records": records,
    }


def summarize_grade_sheet_meta(sheet: dict) -> dict:
    recs = sheet.get("records") if isinstance(sheet.get("records"), dict) else {}
    try:
        max_s = float(sheet.get("maxScore") or 10.0)
        if not math.isfinite(max_s) or max_s <= 0:
            max_s = 10.0
    except (TypeError, ValueError):
        max_s = 10.0
    graded_scores = []
    absent_cnt = 0
    ungraded_cnt = 0
    for r in recs.values():
        if not isinstance(r, dict):
            continue
        st = str(r.get("status") or "").strip().lower()
        if st == "absent" or r.get("absent"):
            absent_cnt += 1
        elif st == "ungraded" or r.get("score") is None:
            ungraded_cnt += 1
        else:
            try:
                val = float(r.get("score"))
                if math.isfinite(val):
                    graded_scores.append(val)
            except (TypeError, ValueError):
                ungraded_cnt += 1
    avg_val = round(sum(graded_scores) / len(graded_scores), 2) if graded_scores else None
    pass_cnt = sum(1 for v in graded_scores if max_s > 0 and v >= (max_s * 0.5))
    return {
        "id": sheet.get("id", ""),
        "courseId": sheet.get("courseId", ""),
        "courseName": sheet.get("courseName", ""),
        "courseCode": sheet.get("courseCode", ""),
        "assessmentName": sheet.get("assessmentName", ""),
        "maxScore": max_s,
        "recordCount": len(recs),
        "scoredCount": len(graded_scores),
        "gradedCount": len(graded_scores),
        "absentCount": absent_cnt,
        "ungradedCount": ungraded_cnt,
        "average": avg_val,
        "highest": round(max(graded_scores), 2) if graded_scores else None,
        "lowest": round(min(graded_scores), 2) if graded_scores else None,
        "passCount": pass_cnt,
        "statsNote": "الإحصاءات محسوبة من الدرجات المرصودة فقط (الغائب وغير المرصود لا يُحسبان صفراً).",
        "updatedAt": sheet.get("updatedAt", ""),
    }


def normalize_course_key(raw) -> str:
    """Returns a normalized lowercase course name key, or empty string if blank."""
    return _clean_text(raw).lower()


def build_student_personal_grades(grade_sheets: list, student_profile: dict, courses: list = None) -> dict:
    """
    Privacy-strict matcher: returns ONLY assessments matching student_profile['universityId'].
    NEVER exposes any other student's ID, name, or score.
    """
    profile = normalize_student_profile(student_profile)
    uid = profile["universityId"]
    now = _iso_now()

    if not uid:
        return {
            "ok": True,
            "needsOnboarding": True,
            "profile": profile,
            "courses": [],
            "summary": {"totalEarned": 0, "totalGradedMax": 0, "percentage": 0, "assessmentCount": 0, "courseCount": 0},
            "syncedAt": now,
        }

    course_by_id = {}
    course_by_cat = {}
    course_by_norm = {}
    for c in (courses or []):
        if not isinstance(c, dict):
            continue
        cid = str(c.get("id") or "").strip()
        cat_id = str(c.get("catalogCourseId") or "").strip()
        cname_key = normalize_course_key(c.get("name") or "")
        if cid and cid not in course_by_id:
            course_by_id[cid] = c
        if cat_id and cat_id not in course_by_cat:
            course_by_cat[cat_id] = c
        if cname_key and cname_key not in course_by_norm:
            course_by_norm[cname_key] = c

    grouped = {}
    group_matched_course = {}
    key_by_id = {}
    key_by_norm_name = {}
    total_earned = 0.0
    total_graded_max = 0.0
    total_assessments = 0

    for sheet_idx, sheet in enumerate(grade_sheets or []):
        if not isinstance(sheet, dict):
            continue
        recs = sheet.get("records") if isinstance(sheet.get("records"), dict) else {}
        rec = recs.get(uid)
        if not isinstance(rec, dict):
            continue

        raw_cid = str(sheet.get("courseId") or "").strip()
        raw_cname_clean = _clean_text(sheet.get("courseName") or "")
        raw_cname_key = raw_cname_clean.lower()
        raw_cname = raw_cname_clean or "مادة"
        cobj = (
            course_by_cat.get(raw_cid)
            or course_by_id.get(raw_cid)
            or (course_by_norm.get(raw_cname_key) if raw_cname_key else None)
        )
        canonical_id = str(cobj.get("id") or "").strip() if cobj else raw_cid
        canonical_cat_id = str(cobj.get("catalogCourseId") or "").strip() if cobj else ""
        canonical_name_clean = _clean_text(cobj.get("name") or "") if cobj else raw_cname_clean
        norm_name = canonical_name_clean.lower()
        canonical_name = canonical_name_clean or "مادة"

        group_key = (
            (key_by_id.get(canonical_id) if canonical_id else None)
            or (key_by_id.get(canonical_cat_id) if canonical_cat_id else None)
            or (key_by_id.get(raw_cid) if raw_cid else None)
            or (key_by_norm_name.get(norm_name) if norm_name else None)
            or (key_by_norm_name.get(raw_cname_key) if raw_cname_key else None)
            or (canonical_id if canonical_id else (f"name:{norm_name}" if norm_name else f"unnamed:{sheet_idx}"))
        )
        if group_key not in grouped:
            grouped[group_key] = {
                "courseId": canonical_id,
                "courseName": canonical_name,
                "courseCode": sheet.get("courseCode") or (cobj.get("code", "") if cobj else ""),
                "color": (cobj.get("color") if cobj else "") or "#6874ee",
                "assessments": [],
                "earnedTotal": 0.0,
                "gradedMaxTotal": 0.0,
                "percentage": 0.0,
                "hasPublishedGrades": True,
            }
            group_matched_course[group_key] = bool(cobj)
        elif cobj and not group_matched_course.get(group_key):
            grouped[group_key]["courseId"] = canonical_id
            grouped[group_key]["courseName"] = canonical_name
            if not grouped[group_key]["courseCode"]:
                grouped[group_key]["courseCode"] = sheet.get("courseCode") or cobj.get("code", "")
            grouped[group_key]["color"] = cobj.get("color") or grouped[group_key]["color"]
            group_matched_course[group_key] = True
        if norm_name:
            key_by_norm_name[norm_name] = group_key
        if raw_cname_key:
            key_by_norm_name.setdefault(raw_cname_key, group_key)
        for alias_id in (canonical_id, raw_cid, canonical_cat_id):
            if alias_id:
                key_by_id[alias_id] = group_key

        try:
            max_s = float(sheet.get("maxScore") or 10.0)
            if not math.isfinite(max_s) or max_s <= 0:
                max_s = 10.0
        except (TypeError, ValueError):
            max_s = 10.0
        raw_st = str(rec.get("status") or "").strip().lower()
        raw_sc = rec.get("score")
        if raw_st == "absent" or rec.get("absent"):
            rec_status = "absent"
            is_absent = True
            score_val = None
        elif raw_st == "ungraded" or raw_sc is None or isinstance(raw_sc, bool):
            rec_status = "ungraded"
            is_absent = False
            score_val = None
        else:
            try:
                parsed_sc = round(float(raw_sc), 2)
                if math.isfinite(parsed_sc):
                    rec_status = "graded"
                    is_absent = False
                    score_val = parsed_sc
                else:
                    rec_status = "ungraded"
                    is_absent = False
                    score_val = None
            except (TypeError, ValueError):
                rec_status = "ungraded"
                is_absent = False
                score_val = None
        pct = None if rec_status != "graded" or score_val is None or max_s <= 0 else round((score_val / max_s) * 100.0, 1)

        grouped[group_key]["assessments"].append({
            "sheetId": str(sheet.get("id") or ""),
            "name": str(sheet.get("assessmentName") or "تقييم"),
            "score": score_val,
            "maxScore": round(max_s, 2),
            "absent": is_absent,
            "status": rec_status,
            "percentage": pct,
            "updatedAt": str(sheet.get("updatedAt") or ""),
        })
        total_assessments += 1
        if rec_status == "graded" and score_val is not None:
            grouped[group_key]["earnedTotal"] = round(grouped[group_key]["earnedTotal"] + score_val, 2)
            grouped[group_key]["gradedMaxTotal"] = round(grouped[group_key]["gradedMaxTotal"] + max_s, 2)
            total_earned = round(total_earned + score_val, 2)
            total_graded_max = round(total_graded_max + max_s, 2)

    for c in (courses or []):
        if not isinstance(c, dict):
            continue
        cid = str(c.get("id") or "").strip()
        cat_id = str(c.get("catalogCourseId") or "").strip()
        cname = _clean_text(c.get("name") or "")
        if not cname:
            continue
        norm_name = cname.lower()
        if (
            (cid and cid in key_by_id)
            or (cat_id and cat_id in key_by_id)
            or norm_name in key_by_norm_name
            or (cid and cid in grouped)
            or f"name:{norm_name}" in grouped
        ):
            continue
        pending_key = cid or f"name:{norm_name}"
        grouped[pending_key] = {
            "courseId": cid,
            "courseName": cname,
            "courseCode": str(c.get("code") or ""),
            "color": str(c.get("color") or "#6874ee"),
            "assessments": [],
            "earnedTotal": 0.0,
            "gradedMaxTotal": 0.0,
            "percentage": 0.0,
            "hasPublishedGrades": False,
        }
        key_by_norm_name[norm_name] = pending_key
        if cid:
            key_by_id[cid] = pending_key
        if cat_id:
            key_by_id[cat_id] = pending_key

    course_cards = []
    for card in grouped.values():
        if card["gradedMaxTotal"] > 0:
            card["percentage"] = round((card["earnedTotal"] / card["gradedMaxTotal"]) * 100.0, 1)
        course_cards.append(card)

    course_cards.sort(key=lambda c: (0 if c["hasPublishedGrades"] else 1, c["courseName"].lower()))

    overall_pct = round((total_earned / total_graded_max) * 100.0, 1) if total_graded_max > 0 else 0.0
    return {
        "ok": True,
        "needsOnboarding": False,
        "profile": profile,
        "courses": course_cards,
        "summary": {
            "totalEarned": total_earned,
            "totalGradedMax": total_graded_max,
            "percentage": overall_pct,
            "assessmentCount": total_assessments,
            "courseCount": sum(1 for c in course_cards if c["hasPublishedGrades"]),
        },
        "syncedAt": now,
    }


def _finite_float(val, default: float = 0.0) -> float:
    try:
        n = float(val)
        return round(n, 2) if math.isfinite(n) else default
    except (TypeError, ValueError):
        return default


def sanitize_personal_grades_cache(raw):
    """Validates and caps `myGradesCache` before persisting or syncing to Firestore."""
    if not isinstance(raw, dict):
        return None
    profile = normalize_student_profile(raw.get("profile"))
    deduped_courses = {}
    dedup_merged = False
    for idx, c in enumerate((raw.get("courses") if isinstance(raw.get("courses"), list) else [])[:40]):
        if not isinstance(c, dict):
            continue
        color_raw = str(c.get("color") or "#6874ee").strip()
        color = color_raw if re.fullmatch(r"#[0-9a-fA-F]{6}", color_raw) else "#6874ee"
        clean_assess = []
        for a in (c.get("assessments") if isinstance(c.get("assessments"), list) else [])[:50]:
            if not isinstance(a, dict):
                continue
            is_abs = bool(a.get("absent") or a.get("score") is None)
            sc = None if is_abs else _finite_float(a.get("score"), 0.0)
            ms = max(0.0, min(1000.0, _finite_float(a.get("maxScore"), 10.0)))
            pct = None if is_abs or a.get("percentage") is None else _finite_float(a.get("percentage"), 0.0)
            clean_assess.append({
                "sheetId": _clean_text(a.get("sheetId") or "")[:64],
                "name": _clean_text(a.get("name") or "تقييم")[:100],
                "score": sc,
                "maxScore": ms,
                "absent": is_abs,
                "percentage": pct,
                "updatedAt": str(a.get("updatedAt") or "").strip()[:60],
            })
        raw_cname_clean = _clean_text(c.get("courseName") or "")
        raw_cname_key = raw_cname_clean.lower()
        clean_cid = _clean_text(c.get("courseId") or "")[:80]
        clean_canon = re.sub(r"[^a-z0-9_-]+", "-", str(c.get("canonicalCourseId") or "").lower()).strip("-")[:80]
        card = {
            "courseId": clean_cid,
            "courseName": (raw_cname_clean or "مادة")[:160],
            "courseCode": _clean_text(c.get("courseCode") or "")[:32],
            "color": color,
            "assessments": clean_assess,
            "earnedTotal": max(0.0, _finite_float(c.get("earnedTotal"), 0.0)),
            "gradedMaxTotal": max(0.0, _finite_float(c.get("gradedMaxTotal"), 0.0)),
            "percentage": max(0.0, min(1000.0, _finite_float(c.get("percentage"), 0.0))),
            "hasPublishedGrades": bool(c.get("hasPublishedGrades") and clean_assess),
        }
        if clean_canon:
            card["canonicalCourseId"] = clean_canon
        dedup_key = f"name:{raw_cname_key}" if raw_cname_key else (f"id:{clean_cid}" if clean_cid else f"idx:{idx}")
        if dedup_key not in deduped_courses:
            deduped_courses[dedup_key] = card
        else:
            dedup_merged = True
            existing = deduped_courses[dedup_key]
            seen_a = {}
            merged_assess = []
            for a_item in existing["assessments"] + card["assessments"]:
                a_key = a_item["sheetId"] or f"{a_item['name'].lower()}|{a_item['updatedAt']}"
                if a_key in seen_a:
                    continue
                seen_a[a_key] = True
                merged_assess.append(a_item)
            merged_assess = merged_assess[:50]
            if not existing["hasPublishedGrades"] and card["hasPublishedGrades"]:
                winner = dict(card)
            else:
                winner = dict(existing)
                if not winner["courseCode"] and card["courseCode"]:
                    winner["courseCode"] = card["courseCode"]
            winner["assessments"] = merged_assess
            earned = 0.0
            graded_max = 0.0
            for a_item in merged_assess:
                if not a_item["absent"] and a_item["score"] is not None:
                    earned = round(earned + a_item["score"], 2)
                    graded_max = round(graded_max + a_item["maxScore"], 2)
            winner["earnedTotal"] = max(0.0, earned)
            winner["gradedMaxTotal"] = max(0.0, graded_max)
            winner["percentage"] = round((earned / graded_max) * 100.0, 1) if graded_max > 0 else 0.0
            winner["hasPublishedGrades"] = bool(merged_assess and (existing["hasPublishedGrades"] or card["hasPublishedGrades"]))
            deduped_courses[dedup_key] = winner
    clean_courses = list(deduped_courses.values())
    s_raw = raw.get("summary") if isinstance(raw.get("summary"), dict) else {}
    if dedup_merged:
        tot_earned = round(sum(c["earnedTotal"] for c in clean_courses if c["hasPublishedGrades"]), 2)
        tot_max = round(sum(c["gradedMaxTotal"] for c in clean_courses if c["hasPublishedGrades"]), 2)
        summary = {
            "totalEarned": max(0.0, tot_earned),
            "totalGradedMax": max(0.0, tot_max),
            "percentage": round((tot_earned / tot_max) * 100.0, 1) if tot_max > 0 else 0.0,
            "assessmentCount": sum(len(c["assessments"]) for c in clean_courses),
            "courseCount": sum(1 for c in clean_courses if c["hasPublishedGrades"]),
        }
    else:
        summary = {
            "totalEarned": max(0.0, _finite_float(s_raw.get("totalEarned"), 0.0)),
            "totalGradedMax": max(0.0, _finite_float(s_raw.get("totalGradedMax"), 0.0)),
            "percentage": max(0.0, min(1000.0, _finite_float(s_raw.get("percentage"), 0.0))),
            "assessmentCount": max(0, int(_finite_float(s_raw.get("assessmentCount"), 0))),
            "courseCount": max(0, int(_finite_float(s_raw.get("courseCount"), 0))),
        }
    clean_cfgs = {}
    raw_cfgs = raw.get("courseGradeConfigs")
    if isinstance(raw_cfgs, dict):
        for k, v in list(raw_cfgs.items())[:50]:
            ck = re.sub(r"[^a-z0-9_-]+", "-", str(k or "").lower()).strip("-")[:80]
            if not ck or not isinstance(v, dict):
                continue
            cw = _finite_float(v.get("officialCourseworkMax"), 0.0)
            fn = _finite_float(v.get("officialFinalMax"), -1.0)
            if 0 < cw <= 1000 and 0 <= fn <= 1000:
                clean_cfgs[ck] = {"officialCourseworkMax": cw, "officialFinalMax": fn}

    clean_analytics = {}
    raw_an = raw.get("courseAnalytics")
    if isinstance(raw_an, dict):
        for k, entry in list(raw_an.items())[:30]:
            ck = re.sub(r"[^a-z0-9_-]+", "-", str(k or "").lower()).strip("-")[:80]
            if not ck or not isinstance(entry, dict):
                continue
            cfg_in = entry.get("config") if isinstance(entry.get("config"), dict) else {}
            st_in = entry.get("stats") if isinstance(entry.get("stats"), dict) else {}
            stu_in = entry.get("student") if isinstance(entry.get("student"), dict) else None
            # Strip any unexpected peer `records` or internal `_real*` fields
            cfg_clean = {kk: vv for kk, vv in cfg_in.items() if kk != "records" and not str(kk).startswith("_")}
            st_clean = {kk: vv for kk, vv in st_in.items() if kk != "records" and not str(kk).startswith("_")}
            stu_clean = None
            if stu_in is not None:
                stu_clean = {kk: vv for kk, vv in stu_in.items() if kk not in ("records", "studentName", "studentId", "displayName") and not str(kk).startswith("_")}
            clean_analytics[ck] = {"config": cfg_clean, "stats": st_clean, "student": stu_clean}

    result = {
        "ok": True,
        "needsOnboarding": bool(raw.get("needsOnboarding") or not profile["universityId"]),
        "profile": profile,
        "courses": clean_courses,
        "summary": summary,
        "syncedAt": str(raw.get("syncedAt") or _iso_now()).strip()[:60],
    }
    if clean_cfgs:
        result["courseGradeConfigs"] = clean_cfgs
    raw_cats = raw.get("assessmentCategories")
    if isinstance(raw_cats, dict):
        clean_cats = {str(k)[:80]: str(v).strip().lower() for k, v in list(raw_cats.items())[:500] if str(v).strip().lower() in ("coursework", "final")}
        if clean_cats:
            result["assessmentCategories"] = clean_cats
    if clean_analytics:
        result["courseAnalytics"] = clean_analytics
    return result
