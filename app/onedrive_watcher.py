#!/usr/bin/env python3
"""
Masar OneDrive Local Folder Auto-Watcher (Zero-CORS, Zero External Dependencies)
- Safely watches a locally synced OneDrive/Teams academic folder (e.g. via "Add shortcut to OneDrive")
  and converts discovered subfolders & academic files into structured Masar catalog courses/lectures.
- Security guarantees:
  - Rejects NUL bytes, path traversal (`..`), POSIX system roots, Windows drive roots & Windows/Program Files dirs.
  - Strict `os.path.realpath` confinement inside the watched root (prevents symlink escape).
  - Enforces max depth (5), max file count (400), and max per-file size (25 MB).
  - Pure Python stdlib background polling thread (works identically on Windows and Linux).
"""

import datetime
import os
import re
import threading
from pathlib import Path
from typing import Callable, Optional

ALLOWED_EXT_MIME = {
    ".pdf": "application/pdf",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".ppt": "application/vnd.ms-powerpoint",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc": "application/msword",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xls": "application/vnd.ms-excel",
    ".csv": "text/csv",
    ".txt": "text/plain",
    ".zip": "application/zip",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}

JUNK_FILE_RE = re.compile(r"^(?:~\$|\.|desktop\.ini$|thumbs\.db$|\.ds_store$)", re.IGNORECASE)
FORBIDDEN_POSIX_ROOTS = (
    "/",
    "/etc",
    "/proc",
    "/sys",
    "/dev",
    "/bin",
    "/sbin",
    "/usr",
    "/var",
    "/root",
    "/boot",
)
FORBIDDEN_WIN_RE = re.compile(
    r"^[a-z]:[\\/](?:windows|program files|program files \(x86\)|programdata|system volume information)(?:[\\/]|$)",
    re.IGNORECASE,
)
DRIVE_ROOT_RE = re.compile(r"^[a-z]:[\\/]?$", re.IGNORECASE)
DRIVE_RELATIVE_RE = re.compile(r"^[a-z]:(?![\\/])", re.IGNORECASE)
WIN_EXTENDED_PREFIX_RE = re.compile(r"^\\\\[?.]\\")
TRAVERSAL_SEG_RE = re.compile(r"(?:^|[\\/])\.\.(?:[\\/]|$)")
PREFIX_STRIP_RE = re.compile(r"^(?:documents|shared documents|general)\s*[-–—]\s*", re.IGNORECASE)
SUFFIX_STRIP_RE = re.compile(r"\s*[-–—]\s*(?:general|documents|shared documents|عامة)$", re.IGNORECASE)
SHARED_DOCS_SEG_RE = re.compile(r"^(?:shared documents|documents)$", re.IGNORECASE)


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def is_safe_academic_file_name(file_name: str) -> bool:
    clean = str(file_name or "").strip()
    if not clean or len(clean) > 180 or JUNK_FILE_RE.match(clean):
        return False
    ext = Path(clean).suffix.lower()
    return ext in ALLOWED_EXT_MIME


def get_academic_mime_type(file_name: str) -> str:
    ext = Path(str(file_name or "")).suffix.lower()
    return ALLOWED_EXT_MIME.get(ext, "application/octet-stream")


def _strip_win_extended_prefix(p: str) -> str:
    return WIN_EXTENDED_PREFIX_RE.sub("", str(p or ""))


def _is_within_root(real_entry: str, real_root: str) -> bool:
    try:
        a = os.path.normcase(_strip_win_extended_prefix(real_root))
        b = os.path.normcase(_strip_win_extended_prefix(real_entry))
        return os.path.commonpath([a, b]) == a
    except ValueError:
        return False


def is_allowed_watch_root(raw_path: str, forbidden_roots: Optional[list] = None) -> dict:
    """Validates that a user-provided watch root is a safe non-system directory with no traversal/UNC."""
    trimmed = str(raw_path or "").strip().strip('"').strip("'")
    if not trimmed:
        return {"ok": False, "normalized": "", "error": "أدخل مسار مجلد OneDrive المحلي أولاً."}
    if "\x00" in trimmed or TRAVERSAL_SEG_RE.search(trimmed):
        return {"ok": False, "normalized": "", "error": "مسار المجلد غير مسموح به."}
    # Reject UNC network paths (\\host\share, //host/share), Win32 device prefixes (\\?\, \\.\), and drive-relative paths (C:foo)
    if trimmed.startswith("\\\\") or trimmed.startswith("//") or DRIVE_RELATIVE_RE.match(trimmed):
        return {"ok": False, "normalized": "", "error": "مسار المجلد غير مسموح به (استخدم مسار مجلد محلي مباشر)."}
    if FORBIDDEN_WIN_RE.match(trimmed) or DRIVE_ROOT_RE.match(trimmed):
        return {"ok": False, "normalized": "", "error": "اختر مجلد المواد داخل OneDrive وليس قرص النظام بالكامل."}
    raw_posix = trimmed.replace("\\", "/").rstrip("/") or "/"
    low_raw = raw_posix.lower()
    if any(low_raw == r or (r != "/" and low_raw.startswith(r + "/")) for r in FORBIDDEN_POSIX_ROOTS):
        return {"ok": False, "normalized": "", "error": "لا يمكن مراقبة مجلدات النظام."}

    normalized = _strip_win_extended_prefix(os.path.abspath(trimmed))
    low_norm_posix = normalized.replace("\\", "/").lower()
    if FORBIDDEN_WIN_RE.match(normalized) or DRIVE_ROOT_RE.match(normalized):
        return {"ok": False, "normalized": "", "error": "اختر مجلد المواد داخل OneDrive وليس قرص النظام بالكامل."}
    if any(low_norm_posix == r or (r != "/" and low_norm_posix.startswith(r + "/")) for r in FORBIDDEN_POSIX_ROOTS):
        return {"ok": False, "normalized": "", "error": "لا يمكن مراقبة مجلدات النظام."}

    for fdir in (forbidden_roots or []):
        if not fdir:
            continue
        real_f = _strip_win_extended_prefix(os.path.realpath(str(fdir)))
        if _is_within_root(normalized, real_f) or _is_within_root(real_f, normalized):
            return {"ok": False, "normalized": "", "error": "لا يمكن مراقبة مجلدات برنامج مسار الداخلية."}

    return {"ok": True, "normalized": normalized, "error": ""}


def normalize_onedrive_course_folder_name(raw_folder: str) -> str:
    s = re.sub(r"\s+", " ", str(raw_folder or "")).strip()
    s = PREFIX_STRIP_RE.sub("", s)
    s = SUFFIX_STRIP_RE.sub("", s)
    return s.strip() or str(raw_folder or "").strip()


def map_onedrive_relative_files_to_courses(items: list) -> list:
    """Pure mapper converting relative file entries under a OneDrive root into course/folder/lecture groups."""
    by_course = {}
    ordered = []

    for item in (items or []):
        if not isinstance(item, dict):
            continue
        rel = str(item.get("relativePath") or "").replace("\\", "/").lstrip("/")
        if not rel:
            continue
        parts = [p for p in rel.split("/") if p]
        if not parts:
            continue
        file_name = parts[-1]
        if not is_safe_academic_file_name(file_name):
            continue

        raw_course_dir = parts[0] if len(parts) >= 2 else "OneDrive Materials"
        course_name = normalize_onedrive_course_folder_name(raw_course_dir)
        sub_parts = [seg for seg in parts[1:-1] if not SHARED_DOCS_SEG_RE.match(seg)]
        folder = " / ".join(sub_parts) if sub_parts else "General"
        lecture_title = re.sub(r"\s+", " ", Path(file_name).stem).strip()
        if not lecture_title:
            continue

        ckey = course_name.lower()
        if ckey not in by_course:
            entry = {"name": course_name, "teamsChannel": course_name, "files": []}
            by_course[ckey] = entry
            ordered.append(entry)

        by_course[ckey]["files"].append({
            "relativePath": rel,
            "absolutePath": str(item.get("absolutePath") or ""),
            "courseName": course_name,
            "folder": folder,
            "fileName": file_name,
            "lectureTitle": lecture_title,
            "sizeBytes": int(item.get("sizeBytes") or 0),
            "mtimeMs": int(item.get("mtimeMs") or 0),
            "mimeType": get_academic_mime_type(file_name),
        })

    return ordered


def scan_onedrive_directory(
    root_dir: str,
    max_depth: int = 5,
    max_files: int = 400,
    max_file_bytes: int = 25 * 1024 * 1024,
    max_dirs: int = 1000,
    forbidden_roots: Optional[list] = None,
) -> dict:
    """Safely walks a local OneDrive directory with strict realpath symlink confinement and caps."""
    check = is_allowed_watch_root(root_dir, forbidden_roots=forbidden_roots)
    if not check["ok"]:
        return {"ok": False, "error": check["error"], "courses": [], "totalFiles": 0, "realRoot": ""}

    norm = check["normalized"]
    if not os.path.exists(norm):
        return {
            "ok": False,
            "error": "لم يتم العثور على المجلد على هذا الجهاز — تأكد من المسار.",
            "courses": [],
            "totalFiles": 0,
            "realRoot": "",
        }
    if not os.path.isdir(norm):
        return {"ok": False, "error": "المسار المحدد ليس مجلداً.", "courses": [], "totalFiles": 0, "realRoot": ""}

    real_root = _strip_win_extended_prefix(os.path.realpath(norm))
    # Re-validate resolved real_root against system/internal dirs (blocks symlinks & NTFS junctions)
    real_check = is_allowed_watch_root(real_root, forbidden_roots=forbidden_roots)
    if not real_check["ok"]:
        return {"ok": False, "error": real_check["error"], "courses": [], "totalFiles": 0, "realRoot": ""}

    discovered = []
    visited_dirs = set()

    def _walk(dir_path: str, depth: int):
        if depth > max_depth or len(discovered) >= max_files or len(visited_dirs) >= max_dirs:
            return
        if dir_path in visited_dirs:
            return
        visited_dirs.add(dir_path)
        try:
            with os.scandir(dir_path) as it:
                entries = sorted(it, key=lambda e: e.name.lower())
        except OSError:
            return

        for entry in entries:
            if len(discovered) >= max_files or len(visited_dirs) >= max_dirs:
                break
            if entry.name.startswith(".") or entry.name in ("node_modules", "Forms"):
                continue
            try:
                real_entry = _strip_win_extended_prefix(os.path.realpath(entry.path))
            except OSError:
                continue
            if not _is_within_root(real_entry, real_root):
                continue

            try:
                is_dir = os.path.isdir(real_entry)
                is_file = os.path.isfile(real_entry)
            except OSError:
                continue

            if is_dir:
                _walk(real_entry, depth + 1)
            elif is_file and is_safe_academic_file_name(entry.name):
                try:
                    st = os.stat(real_entry)
                    if st.st_size <= 0 or st.st_size > max_file_bytes:
                        continue
                    rel = os.path.relpath(real_entry, real_root)
                    discovered.append({
                        "relativePath": rel,
                        "absolutePath": real_entry,
                        "sizeBytes": int(st.st_size),
                        "mtimeMs": int(round(st.st_mtime * 1000)),
                    })
                except OSError:
                    continue

    _walk(real_root, 0)
    courses = map_onedrive_relative_files_to_courses(discovered)
    return {"ok": True, "error": "", "courses": courses, "totalFiles": len(discovered), "realRoot": real_root}


class OneDriveAutoWatcher:
    """Thread-safe background polling watcher for a locally synced OneDrive/Teams directory."""

    def __init__(
        self,
        on_import_courses: Callable[[list, dict, str], dict],
        poll_interval_sec: int = 60,
        forbidden_roots: Optional[list] = None,
    ):
        self._on_import_courses = on_import_courses
        self._poll_interval = max(10, int(poll_interval_sec))
        self._forbidden_roots = list(forbidden_roots or [])
        self._lock = threading.RLock()
        self._op_lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._seen_fingerprints: dict = {}
        self._status = {
            "enabled": False,
            "folderPath": "",
            "watching": False,
            "lastScanAt": "",
            "lastError": "",
            "lastStats": {
                "coursesScanned": 0,
                "filesScanned": 0,
                "lecturesAdded": 0,
                "pdfsAdded": 0,
                "catalogVersion": 0,
            },
        }

    def get_status(self) -> dict:
        with self._lock:
            return {
                **self._status,
                "lastStats": dict(self._status["lastStats"]),
            }

    def _stop_thread_locked(self) -> None:
        with self._lock:
            self._stop_event.set()
            self._status["watching"] = False
            thr = self._thread
            self._thread = None
        if thr and thr.is_alive() and thr is not threading.current_thread():
            thr.join(timeout=1.5)

    def stop(self) -> None:
        with self._op_lock:
            self._stop_thread_locked()

    def _poll_loop(self, stop_ev: threading.Event) -> None:
        while not stop_ev.wait(self._poll_interval):
            with self._lock:
                enabled = bool(self._status["enabled"])
                folder = str(self._status["folderPath"] or "")
            if enabled and folder:
                try:
                    self.scan_now()
                except Exception:
                    pass

    def _scan_unlocked_under_op_lock(self) -> dict:
        with self._lock:
            folder = str(self._status["folderPath"] or "").strip()
        if not folder:
            with self._lock:
                self._status["lastError"] = "لم يتم تحديد مسار مجلد OneDrive بعد."
            return {"ok": False, "error": "لم يتم تحديد مسار مجلد OneDrive بعد.", "status": self.get_status()}

        scan = scan_onedrive_directory(folder, forbidden_roots=self._forbidden_roots)
        if not scan["ok"]:
            with self._lock:
                self._status["lastError"] = scan["error"]
            return {"ok": False, "error": scan["error"], "status": self.get_status()}

        with self._lock:
            fps = dict(self._seen_fingerprints)
        imported = self._on_import_courses(scan["courses"], fps, scan["realRoot"]) or {}
        with self._lock:
            self._seen_fingerprints = fps
            self._status["lastScanAt"] = _iso_now()
            self._status["lastError"] = ""
            self._status["lastStats"] = {
                "coursesScanned": len(scan["courses"]),
                "filesScanned": int(scan["totalFiles"]),
                "lecturesAdded": int(imported.get("lecturesAdded") or 0),
                "pdfsAdded": int(imported.get("pdfsAdded") or 0),
                "catalogVersion": int(imported.get("catalogVersion") or 0),
            }
        return {"ok": True, "error": "", "status": self.get_status()}

    def configure(self, folder_path: str, enabled: bool) -> dict:
        with self._op_lock:
            self._stop_thread_locked()
            clean_path = str(folder_path or "").strip()[:500]
            with self._lock:
                if clean_path != self._status["folderPath"]:
                    self._seen_fingerprints.clear()
                self._status["folderPath"] = clean_path
                self._status["enabled"] = bool(enabled and clean_path)
                self._status["lastError"] = ""
                if not self._status["enabled"]:
                    return {"ok": True, "error": "", "status": self.get_status()}

            check = is_allowed_watch_root(clean_path, forbidden_roots=self._forbidden_roots)
            if not check["ok"]:
                with self._lock:
                    self._status["enabled"] = False
                    self._status["lastError"] = check["error"]
                return {"ok": False, "error": check["error"], "status": self.get_status()}

            initial = self._scan_unlocked_under_op_lock()
            if not initial["ok"]:
                with self._lock:
                    self._status["enabled"] = False
                return {"ok": False, "error": initial["error"], "status": self.get_status()}

            with self._lock:
                self._stop_event = threading.Event()
                stop_ev = self._stop_event
                self._status["watching"] = True
                self._thread = threading.Thread(
                    target=self._poll_loop,
                    args=(stop_ev,),
                    daemon=True,
                    name="masar-onedrive-watch",
                )
                self._thread.start()
            return {"ok": True, "error": "", "status": self.get_status()}

    def scan_now(self) -> dict:
        with self._op_lock:
            return self._scan_unlocked_under_op_lock()
