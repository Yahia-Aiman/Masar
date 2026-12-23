#!/usr/bin/env python3
"""
Masar Local PDF Library & Auto-Reader (Zero external service dependency)
- Stores canonical PDFs in data/files/<fileId>.pdf (offline preview & cloud sync)
- Mirrors human-readable copies to <pdfLibraryDir>/<Course>/<File>.pdf
- Validates %PDF magic bytes, enforces size caps, prevents path traversal & symlink escape
- Deduplicates identical PDFs by SHA-256 and handles filename collisions cleanly
- Extracts text & page count (PyMuPDF with pypdf fallback + reversed-Arabic fix)
- Persists UTF-8 search index in data/pdf_text/<fileId>.txt
- Extracts hidden deadlines from assignment PDFs and auto-detects exam schedules
- Scans manually dropped PDFs inside the library folder
"""

import datetime
import hashlib
import io
import os
import re
import secrets
from pathlib import Path

import pdf_schedule_parser
import sync_engine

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

DEFAULT_MAX_PDF_MB = 25
MAX_ALLOWED_PDF_MB = 50
MAX_TEXT_INDEX_BYTES = 500_000
PDF_MAGIC = b"%PDF"

EXAM_SCHEDULE_SIGNAL_RE = re.compile(
    r"(?:جدول\s*(?:ال)?(?:امتحان|امتحانات|فاينال|فاينل|ميدتيرم|ميدترم|اختبار|اختبارات)|"
    r"exam\s*(?:schedule|timetable)|"
    r"final\s*(?:exam\s*)?(?:schedule|timetable)|"
    r"midterm\s*(?:exam\s*)?(?:schedule|timetable)|"
    r"timetable)",
    re.IGNORECASE,
)

WINDOWS_FORBIDDEN_CHARS_RE = re.compile(r'[<>:"|?*\x00-\x1f]+')
SLASH_RE = re.compile(r"[/\\]+")
MULTISPACE_RE = re.compile(r"\s+")
WINDOWS_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


def sanitize_path_segment(name: str, fallback: str = "General") -> str:
    """Produces a safe single path segment free of traversal, slashes, and forbidden Windows chars."""
    raw = str(name or "").strip()
    if not raw:
        return fallback
    s = raw.replace("\x00", "")
    s = SLASH_RE.sub(" ", s)
    s = s.replace("..", " ")
    s = WINDOWS_FORBIDDEN_CHARS_RE.sub("_", s)
    s = re.sub(r"_+", "_", s)
    s = MULTISPACE_RE.sub(" ", s).strip(" ._")
    s = re.sub(r"\s*_\s*", "_", s)
    s = re.sub(r"[_\s.]+\.([A-Za-z0-9]{1,10})$", r".\1", s)
    if not s:
        return fallback
    if len(s) > 80:
        p = Path(s)
        ext = p.suffix[:10] if len(p.suffix) <= 10 else ""
        stem = s[: max(1, 80 - len(ext))].rstrip(" ._")
        s = f"{stem}{ext}" if stem else fallback
    if s.split(".", 1)[0].upper() in WINDOWS_RESERVED_NAMES:
        s = f"_{s}"
    return s or fallback


def resolve_library_dir(raw_dir: str, default_dir: Path) -> Path:
    """Validates a user-configured PDF library directory; falls back to default_dir on unsafe values."""
    fallback = Path(default_dir).resolve()
    val = str(raw_dir or "").strip()
    if not val or "\x00" in val:
        return fallback
    if val.startswith(r"\\") or val.startswith("//"):
        return fallback
    parts = [p for p in re.split(r"[/\\]+", val) if p]
    if ".." in parts:
        return fallback
    cand = Path(val)
    if not cand.is_absolute():
        return fallback
    try:
        return cand.resolve()
    except Exception:
        return fallback


def compute_sha256(raw_bytes: bytes) -> str:
    return hashlib.sha256(raw_bytes or b"").hexdigest()


def find_existing_by_sha256(files_meta: dict, sha256_hex: str):
    """Returns (file_id, meta) if a file with the same SHA-256 already exists in files_meta."""
    if not sha256_hex or not isinstance(files_meta, dict):
        return None, None
    target = sha256_hex.lower().strip()
    for fid, meta in files_meta.items():
        if isinstance(meta, dict) and str(meta.get("sha256") or "").lower().strip() == target:
            return fid, meta
    return None, None


def _clean_extracted_text(raw_text: str) -> str:
    lines = []
    for ln in str(raw_text or "").splitlines():
        cleaned = pdf_schedule_parser._clean_cell(ln)
        if cleaned:
            lines.append(cleaned)
    return "\n".join(lines)


def extract_pdf_text_and_pages(raw_bytes: bytes) -> dict:
    """Extracts page count and text from PDF bytes using PyMuPDF with pypdf fallback."""
    if not raw_bytes or not raw_bytes.startswith(PDF_MAGIC):
        return {
            "ok": False,
            "pageCount": 0,
            "text": "",
            "firstPagesText": "",
            "hasText": False,
            "error": "Not a valid PDF file",
        }

    page_count = 0
    pages_text = []
    last_err = ""

    if pymupdf is not None:
        doc = None
        try:
            doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
            page_count = int(doc.page_count or 0)
            for idx in range(page_count):
                try:
                    raw_p = doc.load_page(idx).get_text("text") or ""
                    pages_text.append(_clean_extracted_text(raw_p))
                except Exception:
                    pages_text.append("")
        except Exception as exc:
            last_err = str(exc)
            page_count = 0
            pages_text = []
        finally:
            if doc is not None:
                try:
                    doc.close()
                except Exception:
                    pass

    if (page_count == 0 or not any(pages_text)) and pypdf is not None:
        try:
            reader = pypdf.PdfReader(io.BytesIO(raw_bytes))
            page_count = max(page_count, len(reader.pages))
            pypdf_pages = []
            for pg in reader.pages:
                try:
                    pypdf_pages.append(_clean_extracted_text(pg.extract_text() or ""))
                except Exception:
                    pypdf_pages.append("")
            if any(pypdf_pages):
                pages_text = pypdf_pages
        except Exception as exc:
            if not last_err:
                last_err = str(exc)

    if page_count == 0 and last_err:
        return {
            "ok": False,
            "pageCount": 0,
            "text": "",
            "firstPagesText": "",
            "hasText": False,
            "error": last_err,
        }

    full_text = "\n\n".join(p for p in pages_text if p).strip()
    first_pages_text = "\n\n".join(p for p in pages_text[:2] if p).strip()
    return {
        "ok": True,
        "pageCount": page_count,
        "text": full_text,
        "firstPagesText": first_pages_text,
        "hasText": len(full_text) >= 12,
        "error": "",
    }


def extract_pdf_intelligence(
    raw_bytes: bytes,
    file_name: str,
    courses: list,
    anchor_dt=None,
    api_key: str = "",
) -> dict:
    """Extracts page count, text, optional hidden deadline, and detects exam schedules."""
    ext = extract_pdf_text_and_pages(raw_bytes)
    first_pages = ext.get("firstPagesText") or ""
    full_text = ext.get("text") or ""
    has_text = bool(ext.get("hasText"))
    page_count = int(ext.get("pageCount") or 0)

    extracted_due = ""
    if first_pages:
        try:
            extracted_due = sync_engine.extract_explicit_date_and_time(
                first_pages,
                "assignment",
                anchor_dt or datetime.datetime.now().astimezone(),
            )
        except Exception:
            extracted_due = ""

    is_exam_schedule = False
    detected_exams = []
    tracks = []
    check_hay = f"{file_name or ''}\n{first_pages[:1500]}"
    if has_text and EXAM_SCHEDULE_SIGNAL_RE.search(check_hay):
        try:
            parsed = pdf_schedule_parser.extract_schedule_from_pdf_bytes(raw_bytes, courses or [], api_key or "")
            if parsed.get("ok") and parsed.get("exams"):
                is_exam_schedule = True
                detected_exams = list(parsed.get("exams") or [])
                tracks = list(parsed.get("tracks") or [])
        except Exception:
            pass

    snippet = re.sub(r"\s+", " ", full_text).strip()[:280]
    return {
        "pageCount": page_count,
        "hasText": has_text,
        "text": full_text,
        "textSnippet": snippet,
        "extractedDueAt": extracted_due,
        "isExamSchedule": is_exam_schedule,
        "detectedExams": detected_exams,
        "tracks": tracks,
    }


def _atomic_write_bytes(target: Path, data: bytes) -> None:
    """Writes data atomically via a temp file + os.replace() without following a symlink target."""
    target = Path(target)
    if target.is_symlink():
        raise ValueError("Refusing to write to symlink")
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.parent / f".{target.name}.{secrets.token_hex(6)}.tmp"
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    fd = os.open(str(tmp), flags, 0o600)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, target)
    except Exception:
        try:
            tmp.unlink(missing_ok=True)
        except Exception:
            pass
        raise


def _choose_mirror_path(library_dir: Path, course_name: str, file_name: str, sha256_hex: str) -> Path:
    safe_course = sanitize_path_segment(course_name, fallback="General")
    raw_name = sanitize_path_segment(file_name, fallback="document.pdf")
    if not raw_name.lower().endswith(".pdf"):
        raw_name = f"{raw_name}.pdf"

    lib_root = library_dir.resolve()
    course_dir = (lib_root / safe_course).resolve()
    if not course_dir.is_relative_to(lib_root):
        course_dir = (lib_root / "General").resolve()
    course_dir.mkdir(parents=True, exist_ok=True)

    cand = (course_dir / raw_name).resolve()
    if cand.is_relative_to(course_dir) and not cand.is_symlink():
        if not cand.exists():
            return cand
        try:
            if compute_sha256(cand.read_bytes()) == sha256_hex:
                return cand
        except Exception:
            pass

    stem = Path(raw_name).stem
    for idx in range(2, 100):
        numbered = (course_dir / f"{stem} ({idx}).pdf").resolve()
        if not numbered.is_relative_to(course_dir) or numbered.is_symlink():
            continue
        if not numbered.exists():
            return numbered
        try:
            if compute_sha256(numbered.read_bytes()) == sha256_hex:
                return numbered
        except Exception:
            pass

    fallback = (course_dir / f"{stem}_{sha256_hex[:8]}.pdf").resolve()
    if not fallback.is_relative_to(course_dir) or fallback.is_symlink():
        fallback = (course_dir / f"doc_{sha256_hex[:16]}.pdf").resolve()
    return fallback


def _write_text_index(text_dir: Path, file_id: str, text: str) -> None:
    if not re.match(r"^f_[a-f0-9]{12,24}$", str(file_id)):
        return
    text_dir.mkdir(parents=True, exist_ok=True)
    idx_path = (text_dir.resolve() / f"{file_id}.txt").resolve()
    if not idx_path.is_relative_to(text_dir.resolve()):
        return
    encoded = str(text or "").encode("utf-8", errors="ignore")[:MAX_TEXT_INDEX_BYTES]
    _atomic_write_bytes(idx_path, encoded)


def save_pdf_to_library(
    raw_bytes: bytes,
    file_name: str,
    course_name: str,
    files_dir: Path,
    library_dir: Path,
    text_dir: Path,
    files_meta: dict,
    now_iso: str,
    source_url: str = "",
    source_type: str = "",
    intel: dict = None,
    max_mb: int = DEFAULT_MAX_PDF_MB,
    existing_mirror_path: Path = None,
) -> dict:
    """Validates, deduplicates, stores canonical + readable mirror PDF, and writes search text index."""
    if not raw_bytes or not raw_bytes.startswith(PDF_MAGIC):
        return {"ok": False, "error": "الملف ليس بصيغة PDF صالحة"}
    cap_mb = max(1, min(MAX_ALLOWED_PDF_MB, int(max_mb or DEFAULT_MAX_PDF_MB)))
    if len(raw_bytes) > cap_mb * 1024 * 1024:
        return {"ok": False, "error": f"حجم الملف يتجاوز الحد الأقصى ({cap_mb} MB)"}

    files_dir = Path(files_dir)
    library_dir = Path(library_dir)
    text_dir = Path(text_dir)
    lib_root = library_dir.resolve()
    files_dir.mkdir(parents=True, exist_ok=True)
    library_dir.mkdir(parents=True, exist_ok=True)
    text_dir.mkdir(parents=True, exist_ok=True)

    sha = compute_sha256(raw_bytes)
    existing_fid, existing_meta = find_existing_by_sha256(files_meta, sha)
    if existing_fid and existing_meta:
        stored_name = str(existing_meta.get("storedFileName") or "")
        canon_path = (files_dir.resolve() / stored_name).resolve() if stored_name else None
        if canon_path and canon_path.is_relative_to(files_dir.resolve()) and canon_path.is_file():
            mirror_existing = str(existing_meta.get("mirrorPath") or "").strip()
            mirror_path = None
            if mirror_existing:
                try:
                    cand_m = Path(mirror_existing).resolve()
                    if cand_m.is_relative_to(lib_root) and cand_m.exists() and not cand_m.is_symlink():
                        mirror_path = cand_m
                except Exception:
                    mirror_path = None
            if mirror_path is None:
                mirror_path = _choose_mirror_path(
                    library_dir,
                    course_name or existing_meta.get("courseName") or "General",
                    file_name or existing_meta.get("originalName") or "document.pdf",
                    sha,
                )
                _atomic_write_bytes(mirror_path, raw_bytes)
            idx_file = text_dir / f"{existing_fid}.txt"
            if not idx_file.exists():
                ext_info = intel or extract_pdf_text_and_pages(raw_bytes)
                _write_text_index(text_dir, existing_fid, ext_info.get("text") or "")
            updated_meta = {**existing_meta, "mirrorPath": str(mirror_path)}
            return {
                "ok": True,
                "deduplicated": True,
                "fileId": existing_fid,
                "meta": updated_meta,
                "mirrorPath": str(mirror_path),
            }

    if intel is None:
        intel = extract_pdf_text_and_pages(raw_bytes)

    fid = f"f_{secrets.token_hex(10)}"
    stored_name = f"{fid}.pdf"
    canon_path = (files_dir.resolve() / stored_name).resolve()
    _atomic_write_bytes(canon_path, raw_bytes)

    safe_orig = sanitize_path_segment(file_name, fallback="document.pdf")
    if not safe_orig.lower().endswith(".pdf"):
        safe_orig = f"{safe_orig}.pdf"
    clean_course = sanitize_path_segment(course_name, fallback="General")
    reuse_mirror = False
    mirror_path = None
    if existing_mirror_path is not None:
        try:
            emp = Path(existing_mirror_path).resolve()
            if emp.is_relative_to(lib_root) and emp.is_file() and not emp.is_symlink():
                mirror_path = emp
                reuse_mirror = True
        except Exception:
            mirror_path = None
    if mirror_path is None:
        mirror_path = _choose_mirror_path(library_dir, clean_course, safe_orig, sha)
    if not reuse_mirror:
        _atomic_write_bytes(mirror_path, raw_bytes)

    _write_text_index(text_dir, fid, intel.get("text") or "")

    meta = {
        "id": fid,
        "originalName": safe_orig[:160],
        "mimeType": "application/pdf",
        "sizeBytes": len(raw_bytes),
        "storedFileName": stored_name,
        "uploadedAt": now_iso,
        "sha256": sha,
        "courseName": clean_course,
        "mirrorPath": str(mirror_path),
        "pageCount": int(intel.get("pageCount") or 0),
        "hasText": bool(intel.get("hasText")),
        "sourceUrl": str(source_url or "")[:1024],
        "sourceType": str(source_type or "")[:40],
        "extractedDueAt": str(intel.get("extractedDueAt") or ""),
        "isExamSchedule": bool(intel.get("isExamSchedule")),
    }
    return {
        "ok": True,
        "deduplicated": False,
        "fileId": fid,
        "meta": meta,
        "mirrorPath": str(mirror_path),
    }


def list_library_pdfs(files_meta: dict, course_filter: str = "") -> list:
    """Returns metadata entries for all PDF files in the library, newest first."""
    cf_low = str(course_filter or "").strip().lower()
    items = []
    for fid, meta in (files_meta or {}).items():
        if not isinstance(meta, dict):
            continue
        mime = str(meta.get("mimeType") or "").lower()
        name = str(meta.get("originalName") or "")
        if "pdf" not in mime and not name.lower().endswith(".pdf"):
            continue
        c_name = str(meta.get("courseName") or "General")
        if cf_low and cf_low not in c_name.lower():
            continue
        items.append({
            "fileId": fid,
            "originalName": name,
            "courseName": c_name,
            "sizeBytes": int(meta.get("sizeBytes") or 0),
            "pageCount": int(meta.get("pageCount") or 0),
            "hasText": bool(meta.get("hasText")),
            "mirrorPath": str(meta.get("mirrorPath") or ""),
            "uploadedAt": str(meta.get("uploadedAt") or ""),
            "sourceType": str(meta.get("sourceType") or ""),
            "extractedDueAt": str(meta.get("extractedDueAt") or ""),
            "isExamSchedule": bool(meta.get("isExamSchedule")),
        })
    items.sort(key=lambda x: x.get("uploadedAt") or "", reverse=True)
    return items


def search_pdf_text_index(
    query: str,
    files_meta: dict,
    text_dir: Path,
    course_filter: str = "",
    limit: int = 30,
) -> list:
    """Searches indexed PDF UTF-8 text files and returns matching snippets."""
    q = str(query or "").strip()
    if len(q) < 2:
        return []
    q_low = q.lower()
    cf_low = str(course_filter or "").strip().lower()
    root = Path(text_dir).resolve()
    hits = []

    for fid, meta in (files_meta or {}).items():
        if not isinstance(meta, dict):
            continue
        if not re.match(r"^f_[a-f0-9]{12,24}$", str(fid)):
            continue
        c_name = str(meta.get("courseName") or "General")
        if cf_low and cf_low not in c_name.lower():
            continue
        txt_path = (root / f"{fid}.txt").resolve()
        if not txt_path.is_relative_to(root) or not txt_path.is_file():
            continue
        try:
            content = txt_path.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        c_low = content.lower()
        pos = c_low.find(q_low)
        if pos < 0:
            fname = str(meta.get("originalName") or "")
            if q_low not in fname.lower():
                continue
            snippet = re.sub(r"\s+", " ", content[:180]).strip()
            hits.append({
                "fileId": fid,
                "originalName": fname,
                "courseName": c_name,
                "pageCount": int(meta.get("pageCount") or 0),
                "mirrorPath": str(meta.get("mirrorPath") or ""),
                "snippet": snippet or fname,
                "matchCount": 1,
            })
            continue
        start = max(0, pos - 60)
        end = min(len(content), pos + len(q) + 120)
        snippet = re.sub(r"\s+", " ", content[start:end]).strip()
        if start > 0:
            snippet = "…" + snippet
        if end < len(content):
            snippet = snippet + "…"
        hits.append({
            "fileId": fid,
            "originalName": str(meta.get("originalName") or ""),
            "courseName": c_name,
            "pageCount": int(meta.get("pageCount") or 0),
            "mirrorPath": str(meta.get("mirrorPath") or ""),
            "snippet": snippet,
            "matchCount": c_low.count(q_low),
        })

    cap = max(1, min(100, int(limit or 30)))
    hits.sort(key=lambda h: h.get("matchCount", 0), reverse=True)
    return hits[:cap]


def scan_library_folder(
    library_dir: Path,
    files_dir: Path,
    text_dir: Path,
    files_meta: dict,
    courses: list,
    now_iso: str,
    max_mb: int = DEFAULT_MAX_PDF_MB,
    api_key: str = "",
) -> dict:
    """Indexes manually added PDFs inside library_dir (depth <= 3), skipping symlinks & existing SHA-256."""
    lib_root = Path(library_dir).resolve()
    if not lib_root.exists() or not lib_root.is_dir():
        return {"indexedCount": 0, "skippedCount": 0, "newFiles": [], "detectedSchedules": []}

    cap_bytes = max(1, min(MAX_ALLOWED_PDF_MB, int(max_mb or DEFAULT_MAX_PDF_MB))) * 1024 * 1024
    working_meta = dict(files_meta or {})
    new_files = []
    detected_schedules = []
    skipped = 0

    max_files_per_scan = 200
    is_junc = lambda p: bool(getattr(p, "is_junction", lambda: False)())

    for root_str, dirnames, filenames in os.walk(lib_root, followlinks=False):
        if len(new_files) >= max_files_per_scan:
            break
        root_path = Path(root_str).resolve()
        if not root_path.is_relative_to(lib_root):
            dirnames[:] = []
            continue
        rel_parts = root_path.relative_to(lib_root).parts
        if len(rel_parts) >= 3:
            dirnames[:] = []
        dirnames[:] = [d for d in dirnames if not (root_path / d).is_symlink() and not is_junc(root_path / d)]
        course_hint = rel_parts[0] if rel_parts else "General"

        for fname in filenames:
            if len(new_files) >= max_files_per_scan:
                break
            if not fname.lower().endswith(".pdf"):
                continue
            fpath = root_path / fname
            try:
                if fpath.is_symlink() or is_junc(fpath) or not fpath.is_file():
                    skipped += 1
                    continue
                resolved_f = fpath.resolve()
                if not resolved_f.is_relative_to(lib_root):
                    skipped += 1
                    continue
                with open(resolved_f, "rb") as fh:
                    raw = fh.read(cap_bytes + 1)
                if len(raw) <= 4 or len(raw) > cap_bytes:
                    skipped += 1
                    continue
            except Exception:
                skipped += 1
                continue

            if not raw.startswith(PDF_MAGIC):
                skipped += 1
                continue
            sha = compute_sha256(raw)
            existing_fid, _ = find_existing_by_sha256(working_meta, sha)
            if existing_fid:
                skipped += 1
                continue

            intel = extract_pdf_intelligence(raw, fname, courses or [], api_key=api_key)
            res = save_pdf_to_library(
                raw,
                fname,
                course_hint,
                files_dir,
                lib_root,
                text_dir,
                working_meta,
                now_iso,
                source_type="folder_scan",
                intel=intel,
                max_mb=max_mb,
                existing_mirror_path=resolved_f,
            )
            if res.get("ok") and not res.get("deduplicated"):
                fid = res["fileId"]
                working_meta[fid] = res["meta"]
                new_files.append({
                    "fileId": fid,
                    "meta": res["meta"],
                    "mirrorPath": res["mirrorPath"],
                    "extractedDueAt": intel.get("extractedDueAt") or "",
                })
                if intel.get("isExamSchedule") and intel.get("detectedExams"):
                    detected_schedules.append({
                        "fileId": fid,
                        "fileName": res["meta"]["originalName"],
                        "courseName": course_hint,
                        "exams": intel["detectedExams"],
                        "tracks": intel.get("tracks") or [],
                    })
            else:
                skipped += 1

    return {
        "indexedCount": len(new_files),
        "skippedCount": skipped,
        "newFiles": new_files,
        "detectedSchedules": detected_schedules,
    }
