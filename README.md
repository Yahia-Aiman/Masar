<div align="center">

<img src="app/assets/masar.png" alt="Masar Logo" width="88" height="88" />

# Masar (مسار)

**Offline-First Arabic Study Planner, Academic Sync Hub & WhatsApp Group Chat Mirror**

[![Release](https://img.shields.io/badge/release-v4.5.3-7751ce?style=flat-square)](https://github.com/Yahia-Aiman/Masar/releases)
[![App Version](https://img.shields.io/badge/app-v4.0.0%20(PWA%20v23)-00a884?style=flat-square)](mobile/version.json)
[![Python](https://img.shields.io/badge/Python-3.10%2B%20(stdlib%20core)-3776AB?style=flat-square&logo=python&logoColor=white)](app/masar_server.py)
[![Frontend](https://img.shields.io/badge/Frontend-Vanilla%20JS%20%7C%20PWA-F7DF1E?style=flat-square&logo=javascript&logoColor=111)](mobile/index.html)
[![Extension](https://img.shields.io/badge/Extension-v4.5.3%20(MV3)-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](extension/manifest.json)
[![Tests](https://img.shields.io/badge/tests-183%20passing-16a34a?style=flat-square)](tests/)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

Masar unifies university deadlines, exams, Microsoft Teams/SharePoint lectures & `Class Materials`, privacy-first personal grades, a central course catalog, local PDFs/OCR, and monitored WhatsApp study groups into one fast, RTL Arabic workspace across **Desktop**, **Chrome/Edge/Brave Extension (`v4.5.3`)**, and **Installable Mobile PWA (`v23`)**. Its core Python backend uses **zero required third-party dependencies**, keeps all data locally in JSON, and optionally syncs end-to-end with your own Firebase project.

</div>

---

## Screenshots & Demo

| Desktop Glass-Dock Planner & Summary | WhatsApp Group Chat Mirror (Dark Theme) |
| :---: | :---: |
| ![Desktop Glass-Dock Planner & Summary](docs/screenshots/desktop-dashboard.png) | ![WhatsApp Group Chat Mirror](docs/screenshots/whatsapp-chat-mirror.png) |
| *Floating glass dock, Dynamic Island, unified planner (List / Timeline Cards / Week / Month / Board), featured exam & course progress* | *Incoming/outgoing bubbles, colored senders, quoted replies, read-receipt ticks & date dividers* |

| Image OCR & Exam Table Batch Merge | Mobile PWA Glass-Dock Interface |
| :---: | :---: |
| ![Image OCR & Exam Table Batch Merge](docs/screenshots/image-ocr-batch.png) | ![Mobile PWA Glass-Dock Interface](docs/screenshots/mobile-pwa.png) |
| *Multi-row exam timetable batch extraction (hall codes & seat numbers)* | *Installable mobile PWA sharing the same core, planner modes, Study Mode & focus timer* |

---

## Key Features

### Authentic WhatsApp Group Chat Mirror View
- **Shared reusable module** (`app/ui/whatsapp-chat.js` / `whatsapp-chat.css`, mirrored byte-for-byte in `mobile/`) replicating WhatsApp Web in **both Dark and Light themes**.
- **Group header:** Circular avatar with deterministic accent & sync indicator, group name, member count/participant status, in-chat search toggle, refresh, and link to WhatsApp Web.
- **Faithful bubbles & RTL/LTR handling:** Incoming messages physically aligned left and outgoing messages aligned right in WhatsApp green with authentic SVG tails, while Arabic/English text reads naturally using `dir="auto"` (`unicode-bidi: plaintext`).
- **Rich group metadata:** Deterministic distinct color per sender above each burst, quoted reply blocks, bottom-right timestamps, **sent / delivered / blue read-receipt ticks**, centered floating Arabic date dividers (`اليوم`, `أمس`, weekday, full date), and subtle tiled SVG doodle wallpaper.
- **Practical UX & safety:** Debounced in-place search (preserves IME composition & focus), long-message `قراءة المزيد` expansion, attachment cards with preview/download actions, quick-note composer, floating jump-to-bottom button, loading skeleton, empty states, strict HTML escaping, `new URL()` validation, and prototype-key guards.
- **View switcher:** Toggle effortlessly between **محادثة واتساب** (authentic chat mirror) and **البطاقات والملفات** (categorized schedules, files, and notices).

### RTL Glass-Dock Interface, Unified Planner & Study Mode
- **Shared UI core & stylesheet** (`masar-ui-core.js`, `masar-redesign.css`, mirrored byte-for-byte in `app/ui/` and `mobile/`) with a floating glass top dock (`#bar`) and live **Dynamic Island** (running focus timer + real backend/cloud sync status).
- **Five Unified Planner views:** **قائمة (List)** (Day or All-Dates Timeline toggle), **بطاقات (Timeline Cards)** with vertical course-colored axis & nearest-deadline wave card, **أسبوع (Week)**, **شهر (Month)**, and **لوحة (3-Column Kanban Board)** with drag-and-drop and quick status buttons.
- **Summary Column & Drawers:** Featured nearest exam (`evening.svg` with smart `examDisplayTitle` extraction), upcoming deadlines drawer (`Show All` / `Exams` / `Overdue`), per-course progress bars (including `0/0`) & course drawer, and **Appearance Drawer** (4 backgrounds incl. local photo, 3 densities, visibility & layout toggles, classic preset, reset).
- **Study Mode (`وضع المذاكرة`):** Real document/media viewer (PDF, images, `.mp4`/`.webm`, external Drive/SharePoint embeds), dim toggle, 61-tick SVG focus timer, and per-document debounced autosaved **`studyNotes`** (conflict-safe local JSON + cloud sync).
- **Bundled local fonts:** **Noto Sans Arabic** (`ar.ttf` / `arb.ttf`) and **Inter** (`en.ttf` / `enb.ttf`) with RTL containment, strict CSP (`media-src 'self' blob:`), zero inline `on*=` handlers, and temporary `/?legacy=1` fallback.

### Authentic Microsoft Teams File Explorer & Source Separation (`مكتبة المحاضرات`)
- **Extensible source tabs:** Cleanly separates lectures by origin (**Microsoft Teams**, **WhatsApp**, and **All / Other** — structured with a `source` field ready for Outlook).
- **1:1 Teams dark-theme replica:** Mirrors Teams' `Documents > General > Class Materials` hierarchy with a course selector sidebar, clickable breadcrumbs, quick file-type filter pills (`All Documents`, PDF, PowerPoint, Word, Excel, Videos), empty-folder preservation (`teamsFolders`), and quick actions (Preview PDF, Download, Study Progress checkmark).
- **True mobile-responsive layout:** Replaces the desktop sidebar and wide table on viewports `< 768px` with a compact course selector, horizontally scrollable breadcrumbs, and stacked 44px touch-friendly cards with zero horizontal overflow.

### Privacy-First Personal Grades Tracker (`الدرجات`)
- **Admin Upload & Smart Parser (`app/grades_engine.py`):** Upload course grade sheets as **PDF, Excel (`.xlsx`), or CSV** (supporting both Arabic and English student tables), auto-detect/edit assessment metadata & max scores, inspect parsed rows in a **verification preview table** before publishing, and highlight failed rows.
- **In-Place Edit (`تعديل`) for Published Sheets:** Edit sheet metadata (course name, assessment title, max score), search/filter by Student ID to adjust or add/remove individual scores inline, or upload a corrected replacement file without deleting and recreating the sheet.
- **Lazy Student Onboarding & Strict Isolation:** Students aren't forced for their University ID at login — they enter **Full Name + University ID** the first time they open `الدرجات`. Raw full-class sheets are **never** exposed to students; the API returns only grades matching the authenticated student's ID, showing per-course running totals, percentages, progress bars, and offline PWA caching.

### Central Course Catalog & Offline IndexedDB Library (`app/catalog_engine.py`)
- **Shared Delta-Synced Catalog:** Admins can publish selected courses/materials to a central catalog (protected by `scrypt`-hashed admin passcode), choose which courses appear personally (`عندي`), publicly for classmates (`لأصحابي`), or as DB drafts — with one-click publishing from local courses or directly from the extension.
- **Offline PDF Vault:** Students save published PDFs locally inside browser **IndexedDB** for instant offline study without re-downloading.

### Chrome / Edge / Brave Auto-Sync Extension `v4.5.3` (Manifest V3)
- Generated byte-identically by `app/extension_builder.py` into `extension/`.
- **Direct Same-Origin SharePoint Tenant Site Resolver:** Discovers all enrolled course sites on the university SharePoint domain via `/_api/search/query`, bypassing Teams' slow/stale embedded iframes and empty `-my.sharepoint.com` shells with safe same-origin, path-confined REST crawling (`Shared Documents` + **`Class Materials`** + all nested subfolders up to depth 8).
- **Reliable Teams Automation (`teams-net-hook.js`, `teams-scanners.js`, `teams-content.js`):** Proper `Shared ∨` tab clicking (avoiding the dropdown chevron in LTR and RTL), automatic passive REST-only deep crawl when opening `Shared` manually, merged attachment filename splitting (`The message has N attachments`), human-paced delays (`concurrency = 1`), and a persisted **`401`/`429` circuit breaker**.
- **WhatsApp Web Mirror (`whatsapp-blob-hook.js`, `whatsapp-content.js`):** Safe watcher scoped to user-selected college groups and `#main header`, capturing full `chatMessages` (sender, direction, read-receipt status, quoted reply, timestamps), images, and PDFs with one-click group mirror & catalog publish.
- **Resilience & Tooling:** Built-in 1-click diagnostics report (no secrets), background-job completion notifications, settings backup/restore (token-free), `storage.session` preview persistence, inline `+ مسار` clippers, right-click Context Clipper, and background PDF download queue.

### OneDrive Local Folder Auto-Watcher (`app/onedrive_watcher.py`)
- Optionally watches synced local OneDrive/SharePoint course folders and automatically imports newly added PDFs into Masar's library without browser scraping.

### Local PDF Library & Auto-Reader
- Implemented in `app/pdf_library.py` and `app/pdf_schedule_parser.py`.
- Saves canonical PDFs in `data/files/` and mirrors human-readable copies to `data/pdfs/<Course>/<File>.pdf` (configurable library path).
- Enforces `%PDF` magic-byte checks, size limits, path-traversal protection, and **SHA-256 deduplication**.
- **Optional `PyMuPDF` / `pypdf` intelligence:** Extracts page counts and full text into `data/pdf_text/` for in-app search, backfills missing assignment deadlines from the first pages, and auto-detects exam timetables into the Review Inbox for one-click approval.

### Client-Side Image OCR & Exam Table Batch Merge
- Shared module `app/ui/image-ocr.js` & `mobile/image-ocr.js` powered by **Tesseract.js v5 (`ara+eng`)** running entirely in the browser — **no API key required**.
- Extracts dates, times, requirements, URLs, and course matches from screenshots/photos, with smart immutable merge into existing tasks (tracking deadline changes without duplicating notes).
- **Multi-row exam timetable batch extraction** (e.g., Ibn Al-Haytham student portal screenshots): extracts date, start/end time, hall/room code, and **seat number** (`location`, `seatNumber`) and merges all exams in one batch idempotently.

### Mobile PWA (`masar-pwa-v23`) & Bidirectional Firebase Sync
- Installable Android/iOS Progressive Web App in `mobile/` with offline **Service Worker** (`mobile/sw.js`) and `periodicsync` local deadline notifications.
- **Force-Refresh Sync:** Mobile refresh button uses `getDocFromServer` to bypass stale caches, shows a live spinner with explicit Arabic success/error toasts, and immediately updates offline state (including newly edited grades).
- **Responsive Mobile Views:** Redesigned **Finals Countdown** and **Lectures Explorer** tuned for `360px–430px` screens with zero horizontal scrolling.
- Zero-dependency Python REST client (`app/firebase_sync.py`) for bidirectional Firestore sync with per-item timestamps, deletion tombstones, union merge of `teamsFolders`, small-file mirroring, and a **strict 220 KB compaction budget** for `whatsappChats` to stay safely under Firestore's 1 MiB document limit.
- Zero-CLI **Firebase Hosting REST deployer** (`app/firebase_hosting_deploy.py`) with live `version.json` comparison and strict `ALLOWED_DEPLOY_FILES` allowlist.
- Isolated per-user security rules in `mobile/firestore.rules`.

### Productivity, Notifications & Packaging
- **Finals Countdown** with lecture review tracking and **Coursework Grade Calculator** predicting required final exam scores.
- **`.ics` Calendar Export** with exam hall locations and dual alarms (24h & 2h before exams).
- **Multi-stage customizable reminder engine** (Desktop tray notifications + Mobile PWA notifications).
- **Optional integrations:** Gemini 2.5 Flash extraction fallback and Telegram Bot daily digest polling.
- **Distribution packager (`app/release_builder.py`):** Builds sanitized friend-ready Windows `.zip` and Ubuntu `.tar.gz` bundles (stripping personal DBs, configs, and secrets).

---

## Tech Stack & Architecture

| Layer | Technology |
| :--- | :--- |
| **Backend Server** | Python 3.10+ stdlib (`http.server.ThreadingHTTPServer`, `urllib`, `threading`, `json`) — zero required dependencies |
| **Persistence** | Atomic local JSON (`data/masar_db.json`) + local attachments (`data/files/`), organized PDFs (`data/pdfs/`), text index (`data/pdf_text/`) |
| **Desktop UI** | Vanilla HTML5, CSS3, ES6+ JavaScript (`app/ui/`), shared `masar-ui-core.js` & `masar-redesign.css`, strict CSP (`media-src 'self' blob:`), bundled `Noto Sans Arabic` & `Inter` TTF fonts |
| **Mobile PWA** | Vanilla JS/CSS PWA (`mobile/`), shared `masar-ui-core.js` & `masar-redesign.css`, Service Worker (`sw.js`), `manifest.webmanifest`, offline-first `localStorage` |
| **Browser Extension** | Chrome / Edge Manifest V3 (`extension/`) built by `app/extension_builder.py` |
| **Cloud Sync & Hosting** | Firebase Auth + Cloud Firestore REST API (`app/firebase_sync.py`) + Firebase Hosting REST API v1beta1 (`app/firebase_hosting_deploy.py`) |
| **OCR & PDF Parsing** | Browser-side Tesseract.js v5 (`ara+eng`) + optional Python `PyMuPDF` (`pymupdf`) / `pypdf` |
| **Windows Launcher** | Native C# WinForms System Tray launcher (`app/MasarLauncher.cs`) |
| **Testing** | Python `unittest` (183 tests) + Node.js syntax/VM checks (`node --check`) |

```mermaid
flowchart LR
    EXT["Chrome/Edge Extension (MV3)<br/>Teams · SharePoint · WhatsApp Web"] -->|Bearer syncToken| SRV["Local Python Server<br/>app/masar_server.py<br/>127.0.0.1:47821"]
    SRV --> DB["data/masar_db.json<br/>Tasks · Grades · whatsappChats"]
    SRV --> PDF["PDF Library & Auto-Reader<br/>app/pdf_library.py"]
    SRV <-->|Session Token| DESK["Desktop UI<br/>app/ui/ + whatsapp-chat.js"]
    SRV <-->|REST Sync<br/>app/firebase_sync.py| FB["Firebase Auth + Firestore<br/>(per-user isolation)"]
    FB <-->|Offline-First PWA| MOB["Mobile PWA<br/>mobile/ + whatsapp-chat.js"]
```

### Repository Structure

```text
Masar/
├── app/
│   ├── masar_server.py            # Main local HTTP server, REST API & background workers
│   ├── sync_engine.py             # AR/EN academic parser, dedup & task merge engine
│   ├── catalog_engine.py          # Central course catalog, delta sync & scrypt admin auth
│   ├── grades_engine.py           # Privacy-first personal grades PDF/XLSX/CSV parser & editor
│   ├── onedrive_watcher.py        # Local OneDrive/SharePoint folder auto-watcher
│   ├── pdf_library.py             # Local PDF vault, SHA-256 dedup, text index & auto-reader
│   ├── pdf_schedule_parser.py     # Exam timetable extraction from PDFs
│   ├── extension_builder.py       # Generates the Manifest V3 Chrome/Edge/Brave extension (v4.5.3)
│   ├── firebase_sync.py           # Zero-dependency Firestore bidirectional sync
│   ├── firebase_hosting_deploy.py # Zero-CLI Firebase Hosting REST deployer
│   ├── release_builder.py         # Sanitized Windows ZIP & Ubuntu tar.gz packager
│   ├── MasarLauncher.cs           # Optional Windows system-tray launcher source
│   ├── assets/                    # App icons (masar.png, masar.ico)
│   └── ui/                        # Desktop web UI (app.js, masar-ui-core.js, masar-redesign.css, whatsapp-chat, image-ocr, fonts, legacy fallback)
├── docs/                          # Feature parity matrix & screenshots
├── extension/                     # Generated Chrome/Edge/Brave MV3 unpacked extension (v4.5.3)
├── mobile/                        # Installable Mobile PWA (v23) + firebase.json + firestore.rules + sw.js
└── tests/                         # 183 unittest suites (security, sync, OCR, grades, catalog, Teams explorer, WhatsApp chat, etc.)
```

> **Note:** Local user data and credentials (`data/`, `mobile/firebase-config.js`, `extension/masar-config.json`, `app/cloud_defaults.json`, `.ecc/`) and built binaries (`*.exe`, `*.zip`, `*.tar.gz`) are intentionally excluded via `.gitignore`.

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
- **Optional:** **Node.js 18+** if you want to run JavaScript syntax checks (`node --check`) and the Node VM test cases inside `tests/`.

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

*(On Windows, if you have a compiled `Masar.exe` built from `app/MasarLauncher.cs`, running it starts the backend silently and adds a system-tray icon. Passing `--minimized` starts directly in the tray.)*

---

## Configuration

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `MASAR_PORT` | `47821` | Localhost port that `app/masar_server.py` listens on (host is fixed to `127.0.0.1` for security). |

### In-App Settings (Stored Locally in `data/masar_db.json`)

No `.env` file is required. Optional integrations are configured safely from the in-app **Settings** dialog (secrets are redacted from client responses and never committed):
- **Monitored WhatsApp Groups:** Group names that the extension is allowed to watch and mirror.
- **PDF Library Folder & Auto-Download:** Customize the local PDF mirror directory (defaults to `data/pdfs/`) and max file size (default `25` MB).
- **Reminder Rules:** Customize multi-stage notification intervals and urgent alerts.
- **Cloud Sync (Optional):** Connect your own Firebase project (`apiKey`, `authDomain`, `projectId`, etc.) and deploy `mobile/firestore.rules` to enable PC ↔ Mobile sync.
- **Gemini API Key (Optional):** Enables Gemini 2.5 Flash extraction fallback alongside the built-in offline parser.
- **Telegram Bot (Optional):** Configure bot token & chat ID for daily academic digest messages.

---

## Usage

### 1. Connect the Chrome / Edge Extension (Microsoft Teams & WhatsApp Web)
1. Open `edge://extensions` (or `chrome://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder inside this repository.
4. Click the extension icon, verify the local URL (`http://127.0.0.1:47821`), and start syncing Teams channels or monitored WhatsApp Web groups.

### 2. Use the WhatsApp Group Chat Mirror
1. Add your study group names under **Settings → WhatsApp Groups** (or via **+ إدارة الجروبات** inside the WhatsApp tab).
2. Open the group in **WhatsApp Web** while the extension is active; messages, read receipts, quoted replies, member counts, and attachments mirror automatically.
3. Open the **WhatsApp** tab in Masar Desktop or Mobile to browse messages in the authentic **محادثة واتساب** replica, search inside the chat, post quick local notes, or switch to **البطاقات والملفات** to filter extracted schedules and files.

### 3. Scan Screenshots / Exam Timetables (OCR)
1. Click **مسح صورة** from the agenda toolbar (Desktop or Mobile).
2. Upload, drag-and-drop, or paste (`Ctrl+V`) an Arabic/English screenshot or exam table (e.g., hall & seat assignments).
3. Review extracted fields, auto-matched existing tasks, and click merge to update all items without duplicates.

### 4. Host the Mobile PWA (Optional)
1. Configure your Firebase project in `mobile/firebase-config.js` (git-ignored) and publish `mobile/firestore.rules` to Firestore.
2. Deploy `mobile/` using Firebase Hosting (respecting `mobile/firebase.json`), **or** trigger Masar's built-in zero-CLI Hosting deployer (`app/firebase_hosting_deploy.py`) from the Desktop Settings.
3. Open your live Hosting URL on Android/iOS and tap **Install / Add to Home Screen**.

### 5. Run the Automated Test Suite

```bash
python -m unittest discover -s tests -v
```

---

## Ethical AI Disclosure

**Transparency Statement:** This project was developed with **AI assistance** as part of an iterative human-led engineering workflow.

- **How AI was used:** AI tools assisted with code generation, UI/UX prototyping, refactoring, drafting automated unit/integration tests, performing automated code & security review passes, and authoring documentation.
- **Human oversight & ownership:** All product requirements, architectural decisions, feature prioritization, real-world testing (including live browser QA and personal academic workflows), security boundaries, and final code reviews were directed, validated, and approved by a human developer.

AI was used as a productivity accelerator and collaborative pair-programmer — not as an unreviewed autopilot.

---

## Security & Privacy Notes

- The backend binds exclusively to `127.0.0.1` with strict Host/Origin checks, constant-time `SESSION_TOKEN` auth for UI routes, and Bearer `syncToken` auth for extension ingest routes.
- Desktop HTML serves a strict `Content-Security-Policy`, and user-supplied chat/task content is escaped before rendering with `new URL()` validation for external links.
- Firestore sync enforces per-user path isolation via `mobile/firestore.rules` and never uploads desktop-only secrets (`syncToken`, `firebaseRefreshToken`, Gemini API keys, or Telegram bot tokens).

---

## About the Author

**Yahia Ayman** — *Data Science and Artificial Intelligence Program*

> Data Science & AI student passionate about building practical, privacy-first tools that solve everyday academic problems. Masar started as a personal hub to bring scattered university deadlines, Teams posts, WhatsApp group notices, and PDF exam schedules into one fast, unified workspace.

- **GitHub:** [@Yahia-Aiman](https://github.com/Yahia-Aiman)

---

## License

This project is licensed under the [MIT License](LICENSE) © 2026 Yahia Ayman.
