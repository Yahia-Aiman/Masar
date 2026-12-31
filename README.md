<div align="center">

<img src="app/assets/masar.png" alt="Masar Logo" width="88" height="88" />

# Masar (مسار)

**Offline-First Arabic Study Planner, 6-Hub Admin Studio, Academic Sync Hub & WhatsApp Group Chat Mirror**

[![Release](https://img.shields.io/badge/release-v5.0.0-7751ce?style=flat-square)](https://github.com/Yahia-Aiman/Masar/releases/tag/v5.0.0)
[![App Version](https://img.shields.io/badge/app-v4.0.0%20(PWA%20v40)-00a884?style=flat-square)](mobile/version.json)
[![Python](https://img.shields.io/badge/Python-3.10%2B%20(stdlib%20core)-3776AB?style=flat-square&logo=python&logoColor=white)](app/masar_server.py)
[![Frontend](https://img.shields.io/badge/Frontend-Vanilla%20JS%20%7C%20PWA-F7DF1E?style=flat-square&logo=javascript&logoColor=111)](mobile/index.html)
[![Extension](https://img.shields.io/badge/Extension-v4.5.3%20(MV3%20%2B%20AI%20Guardian)-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](extension/manifest.json)
[![Tests](https://img.shields.io/badge/tests-296%20passing-16a34a?style=flat-square)](tests/)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

Masar unifies university deadlines, exams, Microsoft Teams/SharePoint lectures & `Class Materials`, OneDrive/Google Drive mirrored files, privacy-first personal grades, a central course catalog, local PDFs/OCR, and monitored WhatsApp study groups into one fast, RTL Arabic workspace across **Desktop**, **Chrome/Edge/Brave Extension (`v4.5.3` + Gemini AI Guardian)**, and **Installable Mobile PWA (`v40`)**. Its core Python backend uses **zero required third-party dependencies**, keeps all data locally in JSON, and optionally syncs end-to-end with your own Firebase project.

</div>

---

## Downloads & Releases

Get the latest pre-packaged, secret-free bundles from [**GitHub Releases (`v5.0.0`)**](https://github.com/Yahia-Aiman/Masar/releases/tag/v5.0.0):

| Asset | Purpose |
| :--- | :--- |
| **`Masar-Windows-v5.0.0.zip`** | Ready-to-run sanitized Windows Desktop bundle (`Masar.exe` / `ابدأ-مسار.bat`) + all 22 backend modules + Mobile PWA + Extension |
| **`Masar-Ubuntu-v5.0.0.tar.gz`** | Ready-to-run sanitized Ubuntu/Linux bundle (`install-ubuntu.sh` / `start-masar.sh`) |
| **`Masar-Extension-v5.0.0.zip`** | Standalone Chrome / Edge / Brave Manifest V3 Extension (`v4.5.3` + `ai-guardian.js`) — load unpacked via Developer Mode |

---

## Screenshots & Demo

| Desktop Glass-Dock Planner & Summary | WhatsApp Group Chat Mirror (Dark Theme) |
| :---: | :---: |
| ![Desktop Glass-Dock Planner & Summary](docs/screenshots/desktop-dashboard.png) | ![WhatsApp Group Chat Mirror](docs/screenshots/whatsapp-chat-mirror.png) |
| *Floating glass dock, Dynamic Island, unified planner (List / Timeline Cards / Week / Month / Board), featured exam & course progress* | *Incoming/outgoing bubbles, colored senders, quoted replies, read-receipt ticks & date dividers* |

| Image OCR & Exam Table Batch Merge | Mobile PWA Glass-Dock Interface |
| :---: | :---: |
| ![Image OCR & Exam Table Batch Merge](docs/screenshots/image-ocr-batch.png) | ![Mobile PWA Glass-Dock Interface](docs/screenshots/mobile-pwa.png) |
| *Multi-row exam timetable batch extraction (hall codes & seat numbers)* | *Installable mobile PWA sharing the same core, planner modes, Study Mode, Focus Timer & Stopwatch* |

---

## What's New in v5.0.0

- **6-Hub Folder-Centric Admin Studio (`app/ui/masar-admin-studio.js`):** Redesigned into 6 cohesive hubs (**لوحة التحكم**, **مجلدات المواد**, **الجدول والمواعيد**, **مركز الدرجات والطلاب**, **مركز النشر والسحابة**, and **النظام والصيانة + إعدادات الإدارة**) with course-folder grade organization, drafts vs. scheduled publish, bonus score support (`allowOverMax`), and a built-in catalog noise cleanup scanner.
- **Focus Stopwatch Mode (Desktop & Mobile):** Switch seamlessly between **Timer** and **Stopwatch (`ساعة إيقاف`)** with a 60-tick dial, live **Dynamic Island** counter (without shifting nav buttons during background sync), and automatic study-session logging.
- **Smart OneDrive / SharePoint Auto-Sync v3 (`app/onedrive_watcher.py`):** Auto-detects local university OneDrive/SharePoint folders, matches course folders to existing Masar courses, syncs PDFs/docs up to **40 MB/file** (300 MB/scan), and isolates grade sheets into the private Grades Engine.
- **Google Drive Permanent Mirror & 10-State Persistent Sync Queue (`app/gdrive_catalog_mirror.py`, `app/sync_queue_engine.py`, `app/cloud_storage_engine.py`):** Verifies real `drive.file` permission via `tokeninfo`, deduplicates files by **SHA-256**, supports resumable uploads up to **250 MB**, and streams chunked `General.zip` imports up to **1 GB**.
- **Users & Diagnostics Telemetry, Claim Unbind & Remote Force Update:** Admin Studio tracks anonymized `user_presence` telemetry (enrolled courses, app build, sync errors), lets the admin inspect/unbind stuck University ID claims with one click, and pushes **Remote Force Updates** to outdated mobile devices.
- **Exam Seat/Room Privacy Sanitization & Batch Grades (`app/catalog_engine.py`, `app/grades_engine.py`):** Public shared catalog automatically strips personal seat numbers, rooms, halls, and floors from exams (keeping only the **Building name**, date, time, term, and course code) while preserving full details for the owner. Grade publishing scales to **5,000 students** via batched Firestore `:commit` writes with course deduplication.
- **Gemini AI Guardian (`app/masar_ai_guardian.py` + `extension/ai-guardian.js`):** Optional pre-ingest verification with custom user prompts, strict local isolation for grade-sensitive files (`.xlsx`/`.csv`/`درجات`), allowlisted HTTPS academic download validation, download failure diagnosis with safe same-host retry, and Arabic diagnostics reports — gracefully skipped if no API key is configured.
- **Editorial Teams File Explorer & 3-Tab Student Settings Modal:** Decluttered two-column Teams file explorer with minimalist SVG status/action icons (`te-meta-row`) and a clean 3-tab Student Settings dialog (all admin tools consolidated inside Admin Studio).
- **Production Readiness & Security Suite:** 14-check **System Health** monitor (`health_engine.py`), searchable **Activity Log** (`activity_engine.py`), SHA-256 verified **Backup & Restore** (`backup_engine.py`), structured **Error Engine** (`error_engine.py`), and Windows **DPAPI Secret Encryption** (`secret_store.py`).

---

## Core Features

### Authentic WhatsApp Group Chat Mirror View
- **Shared reusable module** (`app/ui/whatsapp-chat.js` / `whatsapp-chat.css`, mirrored byte-for-byte in `mobile/`) replicating WhatsApp Web in **both Dark and Light themes**.
- **Group header:** Circular avatar with deterministic accent & sync indicator, group name, member count/participant status, in-chat search toggle, refresh, and link to WhatsApp Web.
- **Faithful bubbles & RTL/LTR handling:** Incoming messages physically aligned left and outgoing messages aligned right in WhatsApp green with authentic SVG tails, while Arabic/English text reads naturally using `dir="auto"` (`unicode-bidi: plaintext`).
- **Rich metadata & safety:** Deterministic distinct colors per sender, quoted reply blocks, timestamps, **sent / delivered / blue read-receipt ticks**, Arabic date dividers (`اليوم`, `أمس`), debounced in-place search, `قراءة المزيد` expansion, strict HTML escaping, and `new URL()` validation.

### RTL Glass-Dock Interface, Unified Planner, Focus Timer & Stopwatch
- **Shared UI core & stylesheet** (`masar-ui-core.js`, `masar-redesign.css`, mirrored byte-for-byte across all 8 shared files between `app/ui/` and `mobile/`) with **IBM Plex Sans Arabic** (`400/500/600/700`) and **Inter** bundled locally.
- **Five Unified Planner views:** **قائمة (List)** (Day / All-Dates Timeline / dedicated **بدون موعد** undated tab), **بطاقات (Timeline Cards)**, **أسبوع (Week)**, **شهر (Month)**, and **لوحة (3-Column Kanban Board)** with drag-and-drop and quick status controls.
- **Study Mode (`وضع المذاكرة`):** Document/media viewer (PDF, images, `.mp4`/`.webm`, Drive embeds), dim toggle, **Focus Timer + Stopwatch** with 60-tick dial, and per-document debounced autosaved **`studyNotes`**.
- **Live Dynamic Island:** Shows active Timer, Stopwatch, or real sync errors without shifting header navigation buttons during routine background sync.

### Authentic Microsoft Teams File Explorer & Source Separation (`مكتبة المحاضرات`)
- Separates lectures cleanly by source (**Microsoft Teams**, **WhatsApp**, **All / Other**), removes ghost/duplicate Teams links when a Google Drive mirror exists, and shows honest actions (**معاينة** / **تحميل** for Drive/local files, **فتح في Teams** for Teams links).
- Decluttered dark-theme explorer mirroring `Documents > General > Class Materials` with course sidebar, clickable breadcrumbs, file-type filter pills, empty-folder preservation (`teamsFolders`), and zero-overflow responsive mobile cards.

### Privacy-First Personal Grades Tracker (`الدرجات`)
- Admin upload & smart parser for **PDF, Excel (`.xlsx`), and CSV** (Arabic & English tables) with verification preview, in-place editing (`تعديل`), bonus score support (`allowOverMax`), and batch Firestore publishing up to **5,000 students**.
- Lazy student onboarding (Name + University ID on first tab open), automatic course-card deduplication, and strict per-student isolation (raw class sheets are never exposed to students).
- Admin Studio **University ID Claim Inspector & Unbind** tool for freeing stuck IDs safely.

### Central Course Catalog & Offline IndexedDB Library (`app/catalog_engine.py`)
- Delta-synced central catalog with `scrypt`-protected admin mode, smart noise filtering, automatic marking of past-due catalog items as `done` (`completedAt` set, no wasted study blocks), and explicit save scopes (**للجميع / لنفسي فقط / لنفسي وللجميع**).
- Exam seat/room/hall/floor sanitization for shared public catalog snapshots (building name, date, time, term, and course code only; full details retained for owner) + automatic mobile cleanup (`overwriteExamDetails`).
- Offline PDF vault stored in browser **IndexedDB** (`masar-idb.js`).

### Chrome / Edge / Brave Auto-Sync Extension `v4.5.3` (Manifest V3)
- Generated by `app/extension_builder.py` into `extension/`, paired with **`extension/ai-guardian.js`**.
- Direct same-origin SharePoint site resolver (`/_api/search/query`), recursive crawling of `Shared Documents` + `Class Materials` (depth 8, human-paced delays, persisted `401`/`429` circuit breaker), reliable `Shared ∨` tab handling, and split multi-attachment filenames.
- WhatsApp Web mirror scoped to user-selected college groups with inline `+ مسار` clippers, right-click Context Clipper, diagnostics report, and token-free settings backup/restore.

### Local PDF Library, Auto-Reader & Client-Side Image OCR
- **Local PDF Vault (`app/pdf_library.py`, `app/pdf_schedule_parser.py`):** `%PDF` magic-byte checks, SHA-256 deduplication, optional `PyMuPDF`/`pypdf` full-text indexing, deadline backfilling, and exam timetable detection.
- **Image OCR & Batch Exam Merge (`image-ocr.js`):** Browser-side **Tesseract.js v5 (`ara+eng`)** requiring no API key, extracting Arabic/English schedules, hall codes, and seat numbers idempotently.

### Mobile PWA (`masar-pwa-v40`) & Bidirectional Firebase Sync
- Installable offline-first PWA (`mobile/sw.js`, `masar-pwa-v40`, build `2026.12.28.40`) with `enrolledUpdatedAt` cross-device sync, `getDocFromServer` force refresh, periodic local alerts, and **Remote Force Update** handling.
- Zero-dependency REST sync (`app/firebase_sync.py`) + zero-CLI **Firebase Hosting deployer** (`app/firebase_hosting_deploy.py`) + strict per-user isolation rules (`mobile/firestore.rules`).

### Productivity, Notifications & Packaging
- **Finals Countdown** with real course names & lecture review tracking, **Coursework Grade Calculator**, offline **`.ics` calendar export** (24h & 2h exam alarms), customizable reminders, optional **Telegram Bot daily digest**, and sanitized Windows/Ubuntu packager (`app/release_builder.py`).

---

## Tech Stack & Architecture

| Layer | Technology |
| :--- | :--- |
| **Backend Server** | Python 3.10+ stdlib (`http.server.ThreadingHTTPServer`, `urllib`, `threading`, `json`) — zero required dependencies |
| **Persistence & Security** | Atomic local JSON (`data/masar_db.json`), SHA-256 verified backups, Windows DPAPI secret encryption (`secret_store.py`), `scrypt` admin auth |
| **Desktop UI** | Vanilla HTML5, CSS3, ES6+ JS (`app/ui/`), 6-Hub **Admin Studio**, shared `masar-ui-core.js` & `masar-redesign.css`, strict CSP (`media-src 'self' blob:`) |
| **Mobile PWA** | Vanilla JS/CSS PWA (`mobile/`), Service Worker (`masar-pwa-v40`), IndexedDB PDF vault, offline-first `localStorage` |
| **Browser Extension** | Chrome / Edge / Brave Manifest V3 (`extension/`) + **Gemini AI Guardian** (`ai-guardian.js`) |
| **Cloud Sync & Hosting** | Firebase Auth + Firestore REST (`firebase_sync.py`), Firebase Hosting REST v1beta1 (`firebase_hosting_deploy.py`), Google Drive resumable mirroring (`gdrive_catalog_mirror.py`) |
| **OCR & PDF Parsing** | Browser-side Tesseract.js v5 (`ara+eng`) + optional Python `PyMuPDF` (`pymupdf`) / `pypdf` |
| **Windows Launcher** | Native C# WinForms System Tray launcher (`app/MasarLauncher.cs`) |
| **Testing** | Python `unittest` (**296 tests**) + Node.js syntax & VM checks (`node --check`) |

```mermaid
flowchart LR
    EXT["Chrome/Edge Extension (MV3)<br/>Teams · SharePoint · WhatsApp · AI Guardian"] -->|Bearer syncToken| SRV["Local Python Server<br/>app/masar_server.py<br/>127.0.0.1:47821"]
    OD["OneDrive / SharePoint<br/>Local Folder Watcher v3"] --> SRV
    SRV --> DB["data/masar_db.json<br/>Tasks · Grades · Queue · Logs"]
    SRV --> PDF["PDF Library & Backups<br/>SHA-256 Verified"]
    SRV <-->|Session Token| DESK["Desktop UI + 6-Hub Admin Studio<br/>app/ui/"]
    SRV <-->|Resumable Upload| GD["Google Drive Mirror<br/>(drive.file verified)"]
    SRV <-->|REST Sync| FB["Firebase Auth + Firestore<br/>(per-user isolation + presence)"]
    FB <-->|Offline-First PWA v40| MOB["Mobile PWA<br/>mobile/"]
```

### Repository Structure

```text
Masar/
├── app/
│   ├── masar_server.py            # Main local HTTP server, REST API & background workers
│   ├── activity_engine.py         # Searchable/exportable sanitized activity log
│   ├── admin_studio_engine.py     # Admin Studio drafts, revisions, scheduled publish & trash
│   ├── auth_manager.py            # Token/OAuth lifecycle & Drive scope verification
│   ├── backup_engine.py           # Atomic backups & SHA-256 verified restore
│   ├── catalog_engine.py          # Central course catalog, delta sync, noise filter & exam privacy
│   ├── cloud_storage_engine.py    # Unified storage abstraction & availability mapping
│   ├── error_engine.py            # Structured error normalization & user-safe diagnostics
│   ├── extension_builder.py       # Generates the MV3 Chrome/Edge/Brave extension (v4.5.3)
│   ├── firebase_hosting_deploy.py # Zero-CLI Firebase Hosting REST deployer
│   ├── firebase_sync.py           # Firestore bidirectional sync, presence & batch grade commit
│   ├── gdrive_catalog_mirror.py   # Google Drive permanent mirror & resumable uploads
│   ├── grades_engine.py           # Privacy-first personal grades PDF/XLSX/CSV parser & dedup
│   ├── health_engine.py           # 14-check System Health diagnostics & safe repairs
│   ├── masar_ai_guardian.py       # Gemini AI Guardian verification & download failure diagnosis
│   ├── onedrive_watcher.py        # Smart OneDrive/SharePoint local auto-watcher v3
│   ├── pdf_library.py             # Local PDF vault, SHA-256 dedup, text index & auto-reader
│   ├── pdf_schedule_parser.py     # Exam timetable extraction from PDFs
│   ├── release_builder.py         # Sanitized Windows ZIP & Ubuntu tar.gz packager
│   ├── secret_store.py            # Windows DPAPI secret encryption at rest
│   ├── sync_engine.py             # AR/EN academic parser, dedup & task merge engine
│   ├── sync_queue_engine.py       # 10-state persistent sync/upload queue
│   ├── MasarLauncher.cs           # Optional Windows system-tray launcher source
│   ├── assets/                    # App icons (masar.png, masar.ico)
│   └── ui/                        # Desktop web UI, 6-Hub Admin Studio, shared modules & fonts
├── docs/                          # Feature parity matrix & screenshots
├── extension/                     # MV3 unpacked extension (v4.5.3) + ai-guardian.js
├── mobile/                        # Installable Mobile PWA (v40) + firebase.json + firestore.rules + sw.js
└── tests/                         # 296 unittest suites (security, sync, AI Guardian, grades, catalog, Teams, OCR, etc.)
```

> **Note:** Local user data, backups, and credentials (`data/`, `_masar_backup_*/`, `mobile/firebase-config.js`, `extension/masar-config.json`, `app/cloud_defaults.json`, `.ecc/`) and built binaries (`*.exe`, `*.zip`, `*.tar.gz`) are intentionally excluded via `.gitignore`.

---

## Installation & Setup

### Prerequisites
- **Python 3.10+** (required — core server uses Python stdlib only)
- **Optional:** `PyMuPDF` or `pypdf` for PDF text extraction, full-text search, and automatic exam schedule detection:
  ```bash
  pip install pymupdf
  # or lightweight fallback:
  pip install pypdf
  ```
- **Optional:** **Node.js 18+** to run JS syntax checks (`node --check`) and the Node VM tests inside `tests/`.

### 1. Clone the Repository

```bash
git clone https://github.com/Yahia-Aiman/Masar.git
cd Masar
```

### 2. Start the Local Server

```bash
python app/masar_server.py
```

By default, the backend binds strictly to localhost at **`http://127.0.0.1:47821`** and creates `data/masar_db.json`, `data/files/`, `data/pdfs/`, and `data/pdf_text/` automatically on first run. Open `http://127.0.0.1:47821` in Chrome, Edge, or any modern browser.

*(On Windows, running `Masar.exe` starts the backend silently with a system-tray icon. Passing `--minimized` starts directly in the tray.)*

---

## Configuration

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `MASAR_PORT` | `47821` | Localhost port that `app/masar_server.py` listens on (host is fixed to `127.0.0.1` for security). |
| `GEMINI_API_KEY` | *(optional)* | Optional Gemini 2.5 Flash API key enabling AI Guardian verification & extraction fallback (also configurable in Admin Studio). |

### In-App Settings (Stored Locally in `data/masar_db.json`)

No `.env` file is required. Optional integrations are configured inside the **6-Hub Admin Studio** (secrets are redacted from client responses, encrypted at rest on Windows via DPAPI, and never committed):
- **Monitored WhatsApp Groups & Teams Channels**
- **OneDrive / SharePoint Auto-Sync Folder**
- **PDF Library Folder, Max File Size & Google Drive Permanent Mirror**
- **Cloud Sync (Firebase Auth / Firestore / Hosting Deployer)**
- **Gemini AI Guardian Custom Prompt & Telegram Daily Digest**

---

## Usage

### 1. Connect the Chrome / Edge Extension (Microsoft Teams & WhatsApp Web)
1. Open `edge://extensions` (or `chrome://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder inside this repository (or an extracted `Masar-Extension-v5.0.0.zip`).
4. Click the extension icon, verify the local URL (`http://127.0.0.1:47821`), configure your optional AI Guardian prompt, and start syncing Teams channels or monitored WhatsApp Web groups.

### 2. Run the Automated Test Suite

```bash
python -m unittest discover -s tests -p "test_*.py" -v
```

### 3. Host the Mobile PWA (Optional)
1. Configure your Firebase project in `mobile/firebase-config.js` (git-ignored) and publish `mobile/firestore.rules` to Firestore.
2. Deploy `mobile/` using Masar's built-in zero-CLI Hosting deployer (`app/firebase_hosting_deploy.py`) from Admin Studio (or Firebase CLI).
3. Open your live Hosting URL on Android/iOS and tap **Install / Add to Home Screen**.

---

## Ethical AI Disclosure

**Transparency Statement:** This project was developed with **AI assistance** as part of an iterative human-led engineering workflow.

- **How AI was used:** AI tools assisted with code generation, UI/UX prototyping, refactoring, drafting automated unit/integration tests, performing automated code & security review passes, and authoring documentation.
- **Human oversight & ownership:** All product requirements, architectural decisions, feature prioritization, real-world testing (including live browser QA and personal academic workflows), security boundaries, and final code reviews were directed, validated, and approved by a human developer.

---

## Security & Privacy Notes

- The backend binds exclusively to `127.0.0.1` with strict Host/Origin checks, constant-time `SESSION_TOKEN` auth for UI routes, and Bearer `syncToken` auth for extension ingest routes.
- Desktop HTML serves a strict `Content-Security-Policy`, and user-supplied chat/task content is escaped before rendering with `new URL()` validation for external links.
- Public shared catalog snapshots strip personal exam seat/room/hall/floor details automatically, and AI Guardian isolates grade-sensitive files strictly locally.
- Firestore sync enforces per-user path isolation via `mobile/firestore.rules` and never uploads desktop-only secrets (`syncToken`, `firebaseRefreshToken`, Gemini API keys, or Telegram bot tokens).
- Release archives built via `app/release_builder.py` are strictly allowlisted and audited secret-free.

---

## About the Author

**Yahia Ayman** — *Data Science and Artificial Intelligence Program*

> Data Science & AI student passionate about building practical, privacy-first tools that solve everyday academic problems. Masar started as a personal hub to bring scattered university deadlines, Teams posts, WhatsApp group notices, and PDF exam schedules into one fast, unified workspace.

- **GitHub:** [@Yahia-Aiman](https://github.com/Yahia-Aiman)

---

## License

This project is licensed under the [MIT License](LICENSE) © 2026 Yahia Ayman.
