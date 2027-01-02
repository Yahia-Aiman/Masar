#!/usr/bin/env python3
"""
Masar Friend-Ready Desktop Distribution Builder
Zero-dependency Python 3 stdlib module:
- Sanitizes & extracts public Firebase web client config (ONLY allowlisted 6 public keys)
- Loads shared cloud defaults (app/cloud_defaults.json -> mobile/firebase-config.js fallback)
- Builds a 100% sanitized, secret-free Masar-Friends-v<ver>.zip release package
"""

import html
import io
import json
import os
import re
import tarfile
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import urlparse

import extension_builder
import firebase_hosting_deploy

PUBLIC_FIREBASE_KEYS = (
    "apiKey",
    "authDomain",
    "projectId",
    "storageBucket",
    "messagingSenderId",
    "appId",
)

PROJECT_ID_RE = re.compile(r"^[a-z0-9][a-z0-9\-]{4,62}$")

ALLOWED_APP_PY_FILES = (
    "masar_server.py",
    "activity_engine.py",
    "admin_studio_engine.py",
    "auth_manager.py",
    "backup_engine.py",
    "catalog_engine.py",
    "cloud_storage_engine.py",
    "error_engine.py",
    "grades_engine.py",
    "grading_leaderboard_engine.py",
    "health_engine.py",
    "masar_ai_guardian.py",
    "onedrive_watcher.py",
    "secret_store.py",
    "sync_queue_engine.py",
    "extension_builder.py",
    "firebase_sync.py",
    "supabase_sync.py",
    "cloud_backend.py",
    "cloudflare_pages_deploy.py",
    "firebase_hosting_deploy.py",
    "gdrive_catalog_mirror.py",
    "pdf_library.py",
    "pdf_schedule_parser.py",
    "sync_engine.py",
    "release_builder.py",
)

ALLOWED_UI_EXTS = {
    ".html",
    ".css",
    ".js",
    ".svg",
    ".woff2",
    ".ttf",
    ".png",
    ".jpg",
    ".jpeg",
    ".ico",
    ".txt",
    ".json",
}

FORBIDDEN_ARCHIVE_SEGMENTS = {"data", "tests", ".git", "__pycache__"}
FORBIDDEN_ARCHIVE_TOKENS = (
    "masar_db.json",
    "masar_db_corrupt_",
    "masar.log",
    "firestore.rules",
    ".env",
    ".pem",
    ".key",
    "serviceaccount",
    "firebase-adminsdk",
    "google-services.json",
    "credentials.json",
    "grade_sheets",
    "student_grades",
)
SENSITIVE_BUNDLED_EXTS = {".env", ".pem", ".key", ".log", ".p12", ".pfx"}


def _safe_source_file(path: Path, base_dir: Path) -> bool:
    """Rejects symlinks and verifies resolved path stays strictly inside base_dir."""
    try:
        if path.is_symlink() or not path.is_file():
            return False
        resolved_base = base_dir.resolve()
        resolved_path = path.resolve()
        return resolved_path.is_relative_to(resolved_base)
    except Exception:
        return False


def _is_valid_https_url(raw_url: str) -> bool:
    u = str(raw_url or "").strip()
    if not u:
        return False
    try:
        parsed = urlparse(u)
        return parsed.scheme == "https" and bool(parsed.hostname) and "." in parsed.hostname
    except Exception:
        return False


def sanitize_public_firebase_config(cfg: dict) -> dict:
    """Returns a new dict with ONLY non-empty allowlisted public Firebase client keys."""
    if not isinstance(cfg, dict):
        return {}
    cleaned = {}
    for key in PUBLIC_FIREBASE_KEYS:
        val = str(cfg.get(key) or "").strip()
        if val:
            cleaned[key] = val
    if not (cleaned.get("apiKey") and cleaned.get("projectId")):
        return {}
    if not PROJECT_ID_RE.match(cleaned["projectId"]):
        return {}
    return cleaned


def extract_public_firebase_config_from_js(js_text: str) -> dict:
    """Parses window.MASAR_FIREBASE_CONFIG = {...} from JS text and strips non-allowlisted keys."""
    text = str(js_text or "")
    match = re.search(r"MASAR_FIREBASE_CONFIG\s*=\s*(\{.*?\})\s*;", text, re.DOTALL)
    if not match:
        return {}
    obj_text = match.group(1)
    try:
        parsed = json.loads(obj_text)
        return sanitize_public_firebase_config(parsed)
    except Exception:
        pass
    extracted = {}
    for key in PUBLIC_FIREBASE_KEYS:
        km = re.search(rf'["\']?{key}["\']?\s*:\s*["\']([^"\']+)["\']', obj_text)
        if km:
            extracted[key] = km.group(1).strip()
    return sanitize_public_firebase_config(extracted)


def load_default_cloud_config(app_dir: Path, mobile_dir: Path) -> dict:
    """
    Loads shared Firebase defaults for fresh installs.
    Priority: app/cloud_defaults.json -> mobile/firebase-config.js fallback -> empty owner defaults.
    """
    defaults_path = Path(app_dir) / "cloud_defaults.json"
    if defaults_path.exists() and defaults_path.is_file():
        try:
            raw = json.loads(defaults_path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                cfg = sanitize_public_firebase_config(raw.get("firebaseConfig") or {})
                raw_url = str(raw.get("firebaseHostingUrl") or "").strip()
                if not _is_valid_https_url(raw_url):
                    raw_url = f"https://{cfg['projectId']}.web.app" if cfg.get("projectId") else ""
                mode = "friend" if str(raw.get("distributionMode") or "").strip().lower() == "friend" else "owner"
                return {
                    "firebaseConfig": cfg,
                    "firebaseHostingUrl": raw_url,
                    "distributionMode": mode,
                }
        except Exception:
            # Fail closed to friend mode if cloud_defaults.json exists but is corrupt/unreadable
            return {
                "firebaseConfig": {},
                "firebaseHostingUrl": "",
                "distributionMode": "friend",
            }

    fb_js_path = Path(mobile_dir) / "firebase-config.js"
    if fb_js_path.exists() and fb_js_path.is_file():
        try:
            cfg = extract_public_firebase_config_from_js(fb_js_path.read_text(encoding="utf-8"))
            if cfg:
                return {
                    "firebaseConfig": cfg,
                    "firebaseHostingUrl": f"https://{cfg['projectId']}.web.app",
                    "distributionMode": "owner",
                }
        except Exception:
            # Fail closed to friend mode if cloud_defaults.json exists but is corrupt/unreadable
            return {
                "firebaseConfig": {},
                "firebaseHostingUrl": "",
                "distributionMode": "friend",
            }

    return {
        "firebaseConfig": {},
        "firebaseHostingUrl": "",
        "distributionMode": "owner",
    }


def build_quick_start_readme(version: str, hosting_url: str) -> str:
    """Produces a concise Arabic quick-start guide for friends."""
    mobile_line = (
        f"   افتح رابط الموبايل التالي من Chrome واضغط «إضافة للشاشة الرئيسية»:\n   {hosting_url}\n"
        if hosting_url
        else "   افتح قسم «الموبايل والمزامنة السحابية» من داخل التطبيق بعد التشغيل.\n"
    )
    return (
        f"========================================\n"
        f"  مسار (Masar) v{version} — دليل التشغيل السريع\n"
        f"========================================\n\n"
        "أهلاً بك في مسار! 3 خطوات فقط وتبدأ فوراً:\n\n"
        "1) التشغيل:\n"
        "   - فك ضغط المجلد في مجلدك الخاص (مثال: Documents\\Masar) وليس في مجلد مشترك.\n"
        "   - لا تشارك مجلدك بعد التشغيل مباشرة لأن فيه بياناتك وجلساتك؛ شارك ملف الـ ZIP الأصلي فقط.\n"
        "   - شغّل Masar.exe (أو ابدأ-مسار.bat).\n"
        "   - إذا لم يكن Python مثبتاً على جهازك، سيظهر لك خيار تثبيته تلقائياً عبر winget.\n\n"
        "2) تسجيل الدخول والمزامنة مع الموبايل:\n"
        "   - من معالج البداية السريع، اضغط «تسجيل الدخول بحساب Google».\n"
        "   - بياناتك وموادك معزولة تماماً داخل حسابك الخاص (لا يحتاج أي إعداد Firebase).\n"
        f"{mobile_line}\n"
        "3) ربط إضافة المتصفح (Teams و WhatsApp Web):\n"
        "   - من داخل المعالج أو نافذة السحب التلقائي اختر أحد الحلين:\n"
        "     أ) «تشغيل متصفح جاهز بالإضافة على Teams فوراً» (الأسرع — بدون تثبيت يدوي).\n"
        "     ب) «تثبيت دائم في متصفحك»: يفتح صفحة الإضافات ومجلد extension وينسخ المسار،\n"
        "        فعّل Developer mode ثم Load unpacked والصق المسار.\n"
        "   - افتح Microsoft Teams واضغط أيقونة مسار لتحديد موادك وبدء السحب التلقائي!\n"
    )


def build_launcher_bat() -> str:
    """Produces a clean UTF-8 Windows batch launcher with bundled/system Python fallback."""
    return (
        "@echo off\r\n"
        "chcp 65001 >nul\r\n"
        "setlocal\r\n"
        "cd /d \"%~dp0\"\r\n"
        "\r\n"
        "if exist \"%~dp0Masar.exe\" (\r\n"
        "  start \"\" \"%~dp0Masar.exe\"\r\n"
        "  exit /b 0\r\n"
        ")\r\n"
        "\r\n"
        "if exist \"%~dp0python\\pythonw.exe\" (\r\n"
        "  start \"\" \"%~dp0python\\pythonw.exe\" \"%~dp0app\\masar_server.py\"\r\n"
        "  exit /b 0\r\n"
        ")\r\n"
        "\r\n"
        "if exist \"%~dp0python\\python.exe\" (\r\n"
        "  start \"\" \"%~dp0python\\python.exe\" \"%~dp0app\\masar_server.py\"\r\n"
        "  exit /b 0\r\n"
        ")\r\n"
        "\r\n"
        "for /f \"delims=\" %%p in ('where pythonw 2^>nul') do (\r\n"
        "  echo %%p | findstr /i \"WindowsApps\" >nul || (start \"\" \"%%p\" \"%~dp0app\\masar_server.py\" & exit /b 0)\r\n"
        ")\r\n"
        "\r\n"
        "for /f \"delims=\" %%p in ('where python 2^>nul') do (\r\n"
        "  echo %%p | findstr /i \"WindowsApps\" >nul || (start \"\" \"%%p\" \"%~dp0app\\masar_server.py\" & exit /b 0)\r\n"
        ")\r\n"
        "\r\n"
        "echo [Masar] لم يتم العثور على Python 3 على جهازك.\r\n"
        "echo يمكنك تثبيت Python 3.12 تلقائياً الآن عبر الأمر:\r\n"
        "echo   winget install --source winget --id Python.Python.3.12 -e\r\n"
        "echo.\r\n"
        "choice /C YN /M \"هل تريد تثبيت Python 3.12 الآن باستخدام winget\"\r\n"
        "if not \"%errorlevel%\"==\"1\" exit /b 1\r\n"
        "winget install --source winget --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements\r\n"
        "echo بعد انتهاء التثبيت، أعد تشغيل هذا الملف.\r\n"
        "pause\r\n"
    )


def _add_directory_allowlisted(zf: zipfile.ZipFile, src_dir: Path, arc_prefix: str, allowed_exts: set) -> int:
    count = 0
    if not src_dir.exists() or not src_dir.is_dir():
        return count
    for item in sorted(src_dir.rglob("*")):
        if not _safe_source_file(item, src_dir):
            continue
        rel = item.relative_to(src_dir)
        parts = rel.parts
        if any(part.startswith(".") or part == "__pycache__" for part in parts):
            continue
        if item.suffix.lower() not in allowed_exts:
            continue
        arc_name = f"{arc_prefix}/{'/'.join(parts)}"
        zf.write(item, arc_name)
        count += 1
    return count


def _add_mobile_files(zf: zipfile.ZipFile, mobile_dir: Path, clean_cfg: dict) -> int:
    count = 0
    for m_name in sorted(firebase_hosting_deploy.ALLOWED_DEPLOY_FILES):
        if m_name == "firebase-config.js":
            continue
        m_path = mobile_dir / m_name
        if _safe_source_file(m_path, mobile_dir):
            zf.write(m_path, f"mobile/{m_name}")
            count += 1
    fb_js = (
        "// Auto-generated by Masar Release Builder — shared public Firebase client config\n"
        "window.MASAR_FIREBASE_CONFIG = " + json.dumps(clean_cfg, ensure_ascii=False, indent=2) + ";\n"
    )
    zf.writestr("mobile/firebase-config.js", fb_js.encode("utf-8"))
    return count + 1


def _add_bundled_python(zf: zipfile.ZipFile, py_dir: Path) -> int:
    count = 0
    if not py_dir.exists() or not py_dir.is_dir():
        return count
    for item in sorted(py_dir.rglob("*")):
        if not _safe_source_file(item, py_dir):
            continue
        rel = item.relative_to(py_dir)
        lower_parts = [p.lower() for p in rel.parts]
        if any(p.startswith(".") or p in FORBIDDEN_ARCHIVE_SEGMENTS for p in lower_parts):
            continue
        if item.suffix.lower() in SENSITIVE_BUNDLED_EXTS:
            continue
        zf.write(item, f"python/{'/'.join(rel.parts)}")
        count += 1
    return count


def _verify_archive_sanitized(archive_path: Path) -> None:
    with zipfile.ZipFile(archive_path, "r") as zf:
        for name in zf.namelist():
            _validate_archive_entry_name(name)


def build_friend_release_zip(
    root_dir: Path,
    output_zip: Path,
    public_fb_config: dict = None,
    hosting_url: str = "",
    version: str = "4.0.0",
    include_bundled_python: bool = False,
) -> dict:
    """Builds a sanitized, secret-free Masar-Friends ZIP release atomically."""
    root = Path(root_dir)
    out = Path(output_zip)
    out.parent.mkdir(parents=True, exist_ok=True)

    defaults = load_default_cloud_config(root / "app", root / "mobile")
    clean_cfg = (
        sanitize_public_firebase_config(public_fb_config)
        or sanitize_public_firebase_config(defaults["firebaseConfig"])
    )
    clean_url = str(hosting_url or "").strip()
    if not _is_valid_https_url(clean_url):
        clean_url = defaults["firebaseHostingUrl"] if _is_valid_https_url(defaults["firebaseHostingUrl"]) else ""
    if not clean_url and clean_cfg.get("projectId"):
        clean_url = f"https://{clean_cfg['projectId']}.web.app"

    fd, tmp_name = tempfile.mkstemp(prefix="masar_friends_", suffix=".zip.tmp", dir=str(out.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    file_count = 0

    try:
        with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            exe_path = root / "Masar.exe"
            if _safe_source_file(exe_path, root):
                zf.write(exe_path, "Masar.exe")
                file_count += 1

            zf.writestr("ابدأ-مسار.bat", build_launcher_bat().encode("utf-8"))
            zf.writestr("اقرأني-التثبيت.txt", build_quick_start_readme(version, clean_url).encode("utf-8"))
            file_count += 2

            app_dir = root / "app"
            for py_name in ALLOWED_APP_PY_FILES:
                py_path = app_dir / py_name
                if _safe_source_file(py_path, app_dir):
                    zf.write(py_path, f"app/{py_name}")
                    file_count += 1

            file_count += _add_directory_allowlisted(zf, app_dir / "ui", "app/ui", ALLOWED_UI_EXTS)
            file_count += _add_directory_allowlisted(zf, app_dir / "assets", "app/assets", ALLOWED_UI_EXTS)

            cloud_defaults_payload = {
                "firebaseConfig": clean_cfg,
                "firebaseHostingUrl": clean_url,
                "distributionMode": "friend",
            }
            zf.writestr(
                "app/cloud_defaults.json",
                json.dumps(cloud_defaults_payload, ensure_ascii=False, indent=2).encode("utf-8"),
            )
            file_count += 1

            file_count += _add_mobile_files(zf, root / "mobile", clean_cfg)

            ext_files = extension_builder.build_extension_files("http://127.0.0.1:47821", "", [])
            for fname, content in ext_files.items():
                data = content if isinstance(content, bytes) else str(content).encode("utf-8")
                zf.writestr(f"extension/{fname}", data)
                file_count += 1

            if include_bundled_python:
                file_count += _add_bundled_python(zf, root / "python")

        _verify_archive_sanitized(tmp_path)
        os.replace(tmp_path, out)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except Exception:
            # Fail closed to friend mode if cloud_defaults.json exists but is corrupt/unreadable
            return {
                "firebaseConfig": {},
                "firebaseHostingUrl": "",
                "distributionMode": "friend",
            }
        raise

    return {
        "ok": True,
        "zipPath": str(out),
        "fileName": out.name,
        "fileCount": file_count,
        "sizeBytes": out.stat().st_size,
        "hasSharedFirebase": bool(clean_cfg),
        "hostingUrl": clean_url,
        "sanitized": True,
    }


def build_ubuntu_start_script() -> str:
    """Produces a pure-LF bash launcher for Ubuntu/Linux (no curl or .exe required)."""
    return (
        "#!/usr/bin/env bash\n"
        "set -euo pipefail\n"
        "umask 077\n"
        "\n"
        'DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"\n'
        'PORT="${MASAR_PORT:-47821}"\n'
        'APP_URL="http://127.0.0.1:${PORT}"\n'
        'MODE="${1:-}"\n'
        "\n"
        'if ! command -v python3 >/dev/null 2>&1; then\n'
        '  echo "[Masar] Python 3 is required / يرجى تثبيت Python 3:"\n'
        '  echo "  sudo apt update && sudo apt install -y python3"\n'
        "  exit 1\n"
        "fi\n"
        "\n"
        'if [[ "$MODE" == "--stop" ]]; then\n'
        '  python3 -c "import sys, urllib.request; req=urllib.request.Request(sys.argv[1]+\'/api/system/shutdown\', method=\'POST\'); urllib.request.urlopen(req, timeout=2)" "$APP_URL" >/dev/null 2>&1 || true\n'
        '  echo "[Masar] Stopped / تم إيقاف مسار."\n'
        "  exit 0\n"
        "fi\n"
        "\n"
        'check_health() {\n'
        '  python3 -c "import sys, urllib.request; urllib.request.urlopen(sys.argv[1]+\'/api/health\', timeout=1)" "$APP_URL" >/dev/null 2>&1\n'
        "}\n"
        "\n"
        'mkdir -m 700 -p "$DIR/data"\n'
        "\n"
        'if ! check_health; then\n'
        '  STARTUP_LOG="$DIR/data/startup.log"\n'
        '  nohup python3 "$DIR/app/masar_server.py" </dev/null >>"$STARTUP_LOG" 2>&1 &\n'
        '  SERVER_PID=$!\n'
        '  READY=0\n'
        "  for _ in $(seq 1 35); do\n"
        '    if check_health; then READY=1; break; fi\n'
        '    if ! kill -0 "$SERVER_PID" 2>/dev/null; then break; fi\n'
        "    sleep 0.2\n"
        "  done\n"
        '  if [[ "$READY" != "1" ]]; then\n'
        '    echo "[Masar] Failed to start server. Check $STARTUP_LOG" >&2\n'
        "    exit 1\n"
        "  fi\n"
        "fi\n"
        "\n"
        'if [[ "$MODE" == "--minimized" ]]; then\n'
        "  exit 0\n"
        "fi\n"
        "\n"
        'PROFILE_DIR="$DIR/data/app_window_profile"\n'
        'mkdir -m 700 -p "$PROFILE_DIR"\n'
        'chmod 700 "$DIR/data" "$PROFILE_DIR" 2>/dev/null || true\n'
        "\n"
        'for BIN in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge microsoft-edge-stable; do\n'
        '  if command -v "$BIN" >/dev/null 2>&1; then\n'
        '    nohup "$BIN" "--app=$APP_URL" "--user-data-dir=$PROFILE_DIR" --window-size=1366,768 --no-first-run --no-default-browser-check </dev/null >/dev/null 2>&1 &\n'
        "    exit 0\n"
        "  fi\n"
        "done\n"
        "\n"
        'if command -v xdg-open >/dev/null 2>&1; then\n'
        '  xdg-open "$APP_URL" >/dev/null 2>&1 &\n'
        "else\n"
        '  echo "[Masar] Open in your browser: $APP_URL"\n'
        "fi\n"
    )


def build_ubuntu_install_script() -> str:
    """Produces a pure-LF Ubuntu/Linux desktop shortcut installer script with safe escaping."""
    return (
        "#!/usr/bin/env bash\n"
        "set -euo pipefail\n"
        "\n"
        'DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"\n'
        'chmod 755 "$DIR/start-masar.sh"\n'
        "\n"
        'if ! command -v python3 >/dev/null 2>&1; then\n'
        '  echo "[Masar] Python 3 is missing. Install it with:"\n'
        '  echo "  sudo apt update && sudo apt install -y python3"\n'
        "  exit 1\n"
        "fi\n"
        "\n"
        'if ! command -v notify-send >/dev/null 2>&1; then\n'
        '  echo "[Tip] For native Ubuntu notifications: sudo apt install -y libnotify-bin"\n'
        "fi\n"
        "\n"
        'mkdir -p "$HOME/.local/share/applications"\n'
        'DESKTOP_FILE="$HOME/.local/share/applications/masar.desktop"\n'
        "\n"
        'python3 - "$DIR" "$DESKTOP_FILE" <<\'PYEOF\'\n'
        "import os, sys\n"
        "base, out_path = sys.argv[1], sys.argv[2]\n"
        "for ch in ('\\r', '\\n', '\\x00'):\n"
        "    if ch in base:\n"
        "        raise SystemExit('Invalid control character in Masar directory path')\n"
        "def esc_exec(val):\n"
        "    for a, b in (('\\\\', '\\\\\\\\'), ('\"', '\\\\\"'), ('`', '\\\\`'), ('$', '\\\\$'), ('%', '%%')):\n"
        "        val = val.replace(a, b)\n"
        "    return val\n"
        "exec_path = esc_exec(os.path.join(base, 'start-masar.sh'))\n"
        "icon_path = os.path.join(base, 'mobile', 'icon-192.png')\n"
        "entry = (\n"
        "    '[Desktop Entry]\\n'\n"
        "    'Type=Application\\n'\n"
        "    'Name=Masar (مسار)\\n'\n"
        "    'Comment=Academic Deadlines, Lectures & Grades Planner\\n'\n"
        "    f'Exec=\"{exec_path}\"\\n'\n"
        "    f'Icon={icon_path}\\n'\n"
        "    'Terminal=false\\n'\n"
        "    'Categories=Education;Office;\\n'\n"
        ")\n"
        "fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, 'O_NOFOLLOW', 0), 0o644)\n"
        "with os.fdopen(fd, 'w', encoding='utf-8') as f:\n"
        "    f.write(entry)\n"
        "PYEOF\n"
        "\n"
        'DESK_DIR="$HOME/Desktop"\n'
        'if command -v xdg-user-dir >/dev/null 2>&1; then\n'
        '  FOUND_DESK="$(xdg-user-dir DESKTOP 2>/dev/null || true)"\n'
        '  if [[ -n "$FOUND_DESK" && -d "$FOUND_DESK" ]]; then DESK_DIR="$FOUND_DESK"; fi\n'
        "fi\n"
        'if [[ -d "$DESK_DIR" ]]; then\n'
        '  install -m 0700 "$DESKTOP_FILE" "$DESK_DIR/masar.desktop"\n'
        '  if command -v gio >/dev/null 2>&1; then\n'
        '    gio set "$DESK_DIR/masar.desktop" metadata::trusted true >/dev/null 2>&1 || true\n'
        "  fi\n"
        "fi\n"
        "\n"
        'echo "[Masar] Installed shortcut successfully / تم تثبيت اختصار مسار بنجاح!"\n'
        'echo "Run anytime with: $DIR/start-masar.sh"\n'
        'echo "Stop anytime with: $DIR/start-masar.sh --stop"\n'
        "\n"
        'if [[ -t 0 ]]; then\n'
        '  read -r -p "Launch Masar now? [Y/n]: " ANS || ANS="n"\n'
        '  if [[ -z "$ANS" || "$ANS" =~ ^[Yy]$ ]]; then\n'
        '    "$DIR/start-masar.sh"\n'
        "  fi\n"
        "fi\n"
    )


def build_ubuntu_readme(version: str, hosting_url: str) -> str:
    """Produces a pure-LF Arabic + English quick-start guide for Ubuntu/Linux."""
    mobile_line = (
        f"   Open on Android Chrome and tap Add to Home Screen:\n   {hosting_url}\n"
        if hosting_url
        else "   Open the Mobile Sync section inside Masar after launch.\n"
    )
    return (
        "================================================\n"
        f"  Masar (مسار) v{version} — Ubuntu / Linux Guide\n"
        "================================================\n\n"
        "1) Extract & Install (فك الضغط والتثبيت):\n"
        "   - Extract this archive into a PRIVATE folder inside your home directory\n"
        "     (never share the folder after running — share the original .tar.gz only).\n"
        f"   - tar -xzf Masar-Ubuntu-v{version}.tar.gz\n"
        f"   - cd Masar-Ubuntu-v{version} && chmod +x install-ubuntu.sh && ./install-ubuntu.sh\n\n"
        "   Optional packages:\n"
        "   - sudo apt install -y python3 libnotify-bin\n\n"
        "2) Run / Stop (التشغيل والإيقاف):\n"
        "   - Launch from Applications menu ('Masar') or run: ./start-masar.sh\n"
        "   - Stop background server: ./start-masar.sh --stop\n\n"
        "3) Google Sign-In & Extension (تسجيل الدخول والإضافة):\n"
        "   - Sign in with your own Google account in the 3-step onboarding wizard\n"
        "     (no Firebase setup required; your data is strictly isolated by account).\n"
        f"{mobile_line}"
        "   - For Microsoft Teams / WhatsApp Web, click the one-click button inside\n"
        "     Masar to launch Chrome/Edge with the extension pre-loaded, or install it\n"
        "     permanently from chrome://extensions (Load unpacked -> extension/).\n"
    )


def _validate_archive_entry_name(name: str) -> None:
    raw_norm = name.replace("\\", "/")
    norm = raw_norm.lower()
    if raw_norm.startswith("/") or re.match(r"^[a-z]:", norm):
        raise RuntimeError(f"Sanitization check failed — absolute path in archive: {name}")
    parts = [p for p in norm.split("/") if p]
    if ".." in parts:
        raise RuntimeError(f"Sanitization check failed — traversal segment in archive: {name}")
    if any(p in FORBIDDEN_ARCHIVE_SEGMENTS for p in parts):
        raise RuntimeError(f"Sanitization check failed — forbidden path in archive: {name}")
    if any(tok in norm for tok in FORBIDDEN_ARCHIVE_TOKENS):
        raise RuntimeError(f"Sanitization check failed — forbidden file in archive: {name}")


FORBIDDEN_WIN_EXTS = (".exe", ".bat", ".dll", ".msi", ".ps1", ".cmd")


def _verify_tar_sanitized(archive_path: Path, expected_prefix: str = "") -> None:
    with tarfile.open(archive_path, "r:gz") as tf:
        for member in tf.getmembers():
            if any(ch in member.name for ch in ("\x00", "\r", "\n")):
                raise RuntimeError(f"Sanitization check failed — control character in archive name: {member.name!r}")
            _validate_archive_entry_name(member.name)
            if not member.isreg() or member.linkname:
                raise RuntimeError(f"Sanitization check failed — non-regular tar member: {member.name}")
            if (member.mode & 0o6002) != 0:
                raise RuntimeError(f"Sanitization check failed — unsafe mode {oct(member.mode)} on: {member.name}")
            low_name = member.name.lower()
            if any(low_name.endswith(ext) for ext in FORBIDDEN_WIN_EXTS):
                raise RuntimeError(f"Sanitization check failed — Windows binary in Ubuntu archive: {member.name}")
            if expected_prefix and not member.name.startswith(f"{expected_prefix}/"):
                raise RuntimeError(f"Sanitization check failed — entry outside prefix {expected_prefix}: {member.name}")


def _tar_add_bytes(tf: tarfile.TarFile, arc_name: str, data: bytes, mode: int = 0o644) -> None:
    info = tarfile.TarInfo(name=arc_name)
    info.size = len(data)
    info.mode = mode
    tf.addfile(info, io.BytesIO(data))


def _tar_add_file(tf: tarfile.TarFile, src: Path, arc_name: str, mode: int = 0o644) -> None:
    data = src.read_bytes()
    _tar_add_bytes(tf, arc_name, data, mode=mode)


def _tar_add_directory_allowlisted(
    tf: tarfile.TarFile, src_dir: Path, arc_prefix: str, allowed_exts: set
) -> int:
    count = 0
    if not src_dir.exists() or not src_dir.is_dir():
        return count
    for item in sorted(src_dir.rglob("*")):
        if not _safe_source_file(item, src_dir):
            continue
        rel = item.relative_to(src_dir)
        parts = rel.parts
        if any(part.startswith(".") or part == "__pycache__" for part in parts):
            continue
        if item.suffix.lower() not in allowed_exts:
            continue
        _tar_add_file(tf, item, f"{arc_prefix}/{'/'.join(parts)}", mode=0o644)
        count += 1
    return count


def build_ubuntu_release_tar_gz(
    root_dir: Path,
    output_tar: Path,
    public_fb_config: dict = None,
    hosting_url: str = "",
    version: str = "4.0.0",
) -> dict:
    """Builds a sanitized, secret-free Masar-Ubuntu .tar.gz release atomically."""
    root = Path(root_dir)
    out = Path(output_tar)
    out.parent.mkdir(parents=True, exist_ok=True)

    safe_ver = re.sub(r"[^0-9A-Za-z._\-]", "", str(version or "4.0.0")) or "4.0.0"
    prefix = f"Masar-Ubuntu-v{safe_ver}"

    defaults = load_default_cloud_config(root / "app", root / "mobile")
    clean_cfg = (
        sanitize_public_firebase_config(public_fb_config)
        or sanitize_public_firebase_config(defaults["firebaseConfig"])
    )
    clean_url = str(hosting_url or "").strip()
    if not _is_valid_https_url(clean_url):
        clean_url = defaults["firebaseHostingUrl"] if _is_valid_https_url(defaults["firebaseHostingUrl"]) else ""
    if not clean_url and clean_cfg.get("projectId"):
        clean_url = f"https://{clean_cfg['projectId']}.web.app"

    fd, tmp_name = tempfile.mkstemp(prefix="masar_ubuntu_", suffix=".tar.gz.tmp", dir=str(out.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    file_count = 0

    try:
        with tarfile.open(tmp_path, "w:gz") as tf:
            _tar_add_bytes(tf, f"{prefix}/start-masar.sh", build_ubuntu_start_script().encode("utf-8"), mode=0o755)
            _tar_add_bytes(tf, f"{prefix}/install-ubuntu.sh", build_ubuntu_install_script().encode("utf-8"), mode=0o755)
            _tar_add_bytes(tf, f"{prefix}/README-UBUNTU.txt", build_ubuntu_readme(safe_ver, clean_url).encode("utf-8"), mode=0o644)
            file_count += 3

            app_dir = root / "app"
            for py_name in ALLOWED_APP_PY_FILES:
                py_path = app_dir / py_name
                if _safe_source_file(py_path, app_dir):
                    _tar_add_file(tf, py_path, f"{prefix}/app/{py_name}", mode=0o644)
                    file_count += 1

            file_count += _tar_add_directory_allowlisted(tf, app_dir / "ui", f"{prefix}/app/ui", ALLOWED_UI_EXTS)
            file_count += _tar_add_directory_allowlisted(tf, app_dir / "assets", f"{prefix}/app/assets", ALLOWED_UI_EXTS)

            cloud_defaults_payload = {
                "firebaseConfig": clean_cfg,
                "firebaseHostingUrl": clean_url,
                "distributionMode": "friend",
            }
            _tar_add_bytes(
                tf,
                f"{prefix}/app/cloud_defaults.json",
                json.dumps(cloud_defaults_payload, ensure_ascii=False, indent=2).encode("utf-8"),
                mode=0o644,
            )
            file_count += 1

            mobile_dir = root / "mobile"
            for m_name in sorted(firebase_hosting_deploy.ALLOWED_DEPLOY_FILES):
                if m_name == "firebase-config.js":
                    continue
                m_path = mobile_dir / m_name
                if _safe_source_file(m_path, mobile_dir):
                    _tar_add_file(tf, m_path, f"{prefix}/mobile/{m_name}", mode=0o644)
                    file_count += 1

            fb_js = (
                "// Auto-generated by Masar Release Builder — shared public Firebase client config\n"
                "window.MASAR_FIREBASE_CONFIG = " + json.dumps(clean_cfg, ensure_ascii=False, indent=2) + ";\n"
            )
            _tar_add_bytes(tf, f"{prefix}/mobile/firebase-config.js", fb_js.encode("utf-8"), mode=0o644)
            file_count += 1

            ext_files = extension_builder.build_extension_files("http://127.0.0.1:47821", "", [])
            for fname, content in ext_files.items():
                data = content if isinstance(content, bytes) else str(content).encode("utf-8")
                _tar_add_bytes(tf, f"{prefix}/extension/{fname}", data, mode=0o644)
                file_count += 1

        _verify_tar_sanitized(tmp_path, expected_prefix=prefix)
        os.replace(tmp_path, out)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except Exception:
            # Fail closed to friend mode if cloud_defaults.json exists but is corrupt/unreadable
            return {
                "firebaseConfig": {},
                "firebaseHostingUrl": "",
                "distributionMode": "friend",
            }
        raise

    return {
        "ok": True,
        "archivePath": str(out),
        "fileName": out.name,
        "fileCount": file_count,
        "sizeBytes": out.stat().st_size,
        "hasSharedFirebase": bool(clean_cfg),
        "hostingUrl": clean_url,
        "sanitized": True,
        "platform": "ubuntu",
    }
