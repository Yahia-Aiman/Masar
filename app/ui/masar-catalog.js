/**
 * Masar Course Catalog, Offline Delta Sync, Admin Curated Mode & Mobile Local PDF Upload
 * Works identically on Desktop (/) and Mobile PWA (/mobile/) using the Glass-Dock design language.
 */
(function () {
  'use strict';

  const LS_MOBILE_STATE = 'masar.pwa.state.v3';
  const isMobileApp = () => location.pathname.startsWith('/mobile') || Boolean(document.querySelector('script[src*="mobile-app.js"]'));
  const isFriendDesktop = () => Boolean(window.MASAR_IS_FRIEND_DIST || (state.adminStatus && state.adminStatus.isFriendDistribution));
  const hideAdminTab = () => isMobileApp() || isFriendDesktop();

  const state = {
    tab: 'picker', // 'picker' | 'offline' | 'admin'
    catalog: { version: 1, updatedAt: '', courses: [] },
    enrolledIds: new Set(),
    hasSavedEnrollment: false,
    cachedFileIds: new Set(),
    offlineFiles: [],
    search: '',
    syncing: false,
    lastSyncAt: '',
    lastSyncMsg: '',
    adminSelectedCourseId: '',
    localSources: [],
    localSourcesError: '',
    selectedLocalCourseIds: new Set(),
    adminFilter: 'all', // 'all' | 'published' | 'draft'
    pubIncludeMaterials: true,
    pubIncludeSchedule: true,
    busyAction: false,
    previewObjectUrl: '',
    // Admin auth state held strictly in memory (never persisted to localStorage/sessionStorage)
    adminToken: '',
    adminStatus: { checked: false, hasPasscode: false, envManaged: false, unlocked: false },
    adminError: '',
    oneDrive: { enabled: false, folderPath: '', watching: false, lastScanAt: '', lastError: '', lastStats: null },
    deferredInstallPrompt: null,
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getSessionToken() {
    const m = document.querySelector('meta[name="masar-token"]');
    return m ? String(m.getAttribute('content') || '').trim() : '';
  }

  function getCsrfToken() {
    if (typeof document === 'undefined') return '';
    const m = document.querySelector('meta[name="masar-csrf"]');
    return m ? String(m.getAttribute('content') || '').trim() : '';
  }

  function apiHeaders(extra) {
    const h = { 'Content-Type': 'application/json', ...(extra || {}) };
    const tok = getSessionToken();
    const csrf = getCsrfToken();
    if (tok) h['X-Masar-Session'] = tok;
    if (csrf) h['X-Masar-CSRF'] = csrf;
    if (state.adminToken) h['X-Masar-Admin-Token'] = state.adminToken;
    return h;
  }

  const SAFE_LOCAL_FILE_RE = /^\/api\/files\/f_[a-f0-9]{12,24}$/;
  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

  function sanitizeSafeUrl(raw) {
    const u = String(raw || '').trim();
    if (!u) return '';
    if (SAFE_LOCAL_FILE_RE.test(u)) return u;
    try {
      const parsed = new URL(u);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) return u.slice(0, 1200);
    } catch {}
    return '';
  }

  function sanitizeHexColor(raw, fallback) {
    const c = String(raw || '').trim();
    return HEX_COLOR_RE.test(c) ? c : (fallback || '#7751ce');
  }

  async function inspectSafeBlob(blob) {
    if (!blob || typeof blob.arrayBuffer !== 'function') return { safeKind: 'other', mimeType: 'application/octet-stream', safeBlob: blob };
    const buf = await blob.arrayBuffer();
    const u8 = new Uint8Array(buf);
    if (u8.length >= 4 && u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46) {
      return { safeKind: 'pdf', mimeType: 'application/pdf', safeBlob: new Blob([buf], { type: 'application/pdf' }) };
    }
    if (u8.length >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) {
      return { safeKind: 'image', mimeType: 'image/png', safeBlob: new Blob([buf], { type: 'image/png' }) };
    }
    if (u8.length >= 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) {
      return { safeKind: 'image', mimeType: 'image/jpeg', safeBlob: new Blob([buf], { type: 'image/jpeg' }) };
    }
    if (u8.length >= 6 && u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x38) {
      return { safeKind: 'image', mimeType: 'image/gif', safeBlob: new Blob([buf], { type: 'image/gif' }) };
    }
    if (u8.length >= 12 && u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 && u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) {
      return { safeKind: 'image', mimeType: 'image/webp', safeBlob: new Blob([buf], { type: 'image/webp' }) };
    }
    return { safeKind: 'other', mimeType: 'application/octet-stream', safeBlob: new Blob([buf], { type: 'application/octet-stream' }) };
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function injectStyles() {
    if (document.getElementById('masar-catalog-styles')) return;
    const style = document.createElement('style');
    style.id = 'masar-catalog-styles';
    style.textContent = `
      .msr-cat-trigger {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 36px;
        padding: 0 12px;
        border-radius: 999px;
        border: 1px solid var(--line, rgba(255,255,255,.12));
        background: var(--glass, rgba(255,255,255,.06));
        color: var(--text, #f4f4f8);
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: background .18s ease, border-color .18s ease, transform .15s ease;
        position: relative;
        white-space: nowrap;
      }
      .msr-cat-trigger:hover {
        background: rgba(119, 81, 206, .22);
        border-color: rgba(167, 139, 250, .48);
      }
      .msr-cat-trigger svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
      }
      .msr-cat-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #22c55e;
        flex-shrink: 0;
      }
      .msr-cat-dot.offline { background: #f59e0b; }
      @media (max-width: 710px) {
        .msr-cat-trigger {
          padding: 0 9px;
          height: 34px;
          font-size: 12px;
        }
        .msr-cat-trigger .msr-cat-lbl { display: none; }
      }

      #masarCatalogDialog, #masarPdfPreviewDialog {
        width: min(860px, 94vw);
        max-width: 94vw;
        max-height: 88vh;
        margin: auto;
        padding: 0;
        border: 1px solid rgba(255,255,255,.14);
        border-radius: 22px;
        background: #13131d;
        color: #f3f4f8;
        box-shadow: 0 28px 80px rgba(0,0,0,.62);
        overflow: hidden;
        direction: rtl;
        font-family: inherit;
      }
      #masarCatalogDialog::backdrop, #masarPdfPreviewDialog::backdrop {
        background: rgba(5, 6, 12, .72);
        backdrop-filter: blur(8px);
      }
      .mc-wrap {
        display: flex;
        flex-direction: column;
        max-height: 88vh;
      }
      .mc-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 18px 22px 14px;
        border-bottom: 1px solid rgba(255,255,255,.08);
        background: linear-gradient(180deg, rgba(119,81,206,.16), rgba(19,19,29,0));
      }
      .mc-title-col h3 {
        margin: 0;
        font-size: 18px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .mc-sub {
        margin: 4px 0 0;
        font-size: 12.5px;
        color: rgba(243,244,248,.66);
      }
      .mc-close {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,.12);
        background: rgba(255,255,255,.05);
        color: #f3f4f8;
        font-size: 18px;
        cursor: pointer;
        display: grid;
        place-items: center;
        flex-shrink: 0;
      }
      .mc-close:hover { background: rgba(255,255,255,.12); }

      .mc-tabs {
        display: flex;
        gap: 6px;
        padding: 12px 22px 0;
        border-bottom: 1px solid rgba(255,255,255,.08);
        overflow-x: auto;
      }
      .mc-tab {
        padding: 9px 14px 11px;
        border: none;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: rgba(243,244,248,.68);
        font: inherit;
        font-size: 13.5px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .mc-tab.active {
        color: #fff;
        border-bottom-color: #8b5cf6;
      }

      .mc-body {
        padding: 18px 22px 22px;
        overflow-y: auto;
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .mc-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .mc-input, .mc-select, .mc-textarea {
        width: 100%;
        padding: 10px 12px;
        border-radius: 12px;
        border: 1px solid rgba(255,255,255,.12);
        background: rgba(255,255,255,.05);
        color: #f3f4f8;
        font: inherit;
        font-size: 13.5px;
        box-sizing: border-box;
      }
      .mc-input:focus, .mc-select:focus, .mc-textarea:focus {
        outline: none;
        border-color: #8b5cf6;
      }
      .mc-select option { background: #171724; color: #fff; }
      .mc-search { max-width: 290px; }

      .mc-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 9px 14px;
        border-radius: 12px;
        border: 1px solid rgba(255,255,255,.12);
        background: rgba(255,255,255,.06);
        color: #f3f4f8;
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: background .15s ease, opacity .15s ease;
      }
      .mc-btn:hover { background: rgba(255,255,255,.12); }
      .mc-btn.primary {
        background: linear-gradient(135deg, #7751ce, #5b38b5);
        border-color: rgba(167,139,250,.4);
        color: #fff;
      }
      .mc-btn.primary:hover { filter: brightness(1.08); }
      .mc-btn.success {
        background: rgba(16, 185, 129, .18);
        border-color: rgba(16, 185, 129, .4);
        color: #6ee7b7;
      }
      .mc-btn.danger {
        background: rgba(239, 68, 68, .15);
        border-color: rgba(239, 68, 68, .35);
        color: #fca5a5;
      }
      .mc-btn:disabled { opacity: .55; cursor: not-allowed; }

      .mc-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
        gap: 12px;
      }
      .mc-card {
        border: 1px solid rgba(255,255,255,.1);
        border-radius: 16px;
        background: rgba(255,255,255,.035);
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        position: relative;
        transition: border-color .18s ease, background .18s ease;
      }
      .mc-card.enrolled {
        border-color: rgba(139, 92, 246, .55);
        background: rgba(119, 81, 206, .11);
      }
      .mc-card-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }
      .mc-code {
        display: inline-block;
        font-size: 11.5px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 8px;
        background: rgba(255,255,255,.08);
        color: #e2e8f0;
        margin-bottom: 5px;
      }
      .mc-cname {
        margin: 0;
        font-size: 15.5px;
        font-weight: 700;
      }
      .mc-meta {
        font-size: 12px;
        color: rgba(243,244,248,.68);
        line-height: 1.5;
      }
      .mc-stats {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 11.5px;
        color: rgba(243,244,248,.82);
      }
      .mc-stat {
        padding: 3px 8px;
        border-radius: 8px;
        background: rgba(255,255,255,.06);
      }
      .mc-check-lbl {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        user-select: none;
      }
      .mc-check-lbl input {
        width: 17px;
        height: 17px;
        accent-color: #8b5cf6;
        cursor: pointer;
      }

      .mc-section {
        border: 1px solid rgba(255,255,255,.09);
        border-radius: 16px;
        background: rgba(255,255,255,.03);
        padding: 15px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .mc-section h4 {
        margin: 0;
        font-size: 14.5px;
        font-weight: 700;
      }
      .mc-form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
        gap: 10px;
      }
      .mc-field label {
        display: block;
        font-size: 12px;
        color: rgba(243,244,248,.72);
        margin-bottom: 5px;
      }

      .mc-file-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 12px;
        border: 1px solid rgba(255,255,255,.08);
        background: rgba(255,255,255,.035);
      }
      .mc-file-info {
        min-width: 0;
        flex: 1;
      }
      .mc-file-name {
        font-size: 13.5px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .mc-file-sub {
        font-size: 11.5px;
        color: rgba(243,244,248,.62);
        margin-top: 2px;
      }
      .mc-row-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .mc-status-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 14px;
        border-radius: 12px;
        background: rgba(119, 81, 206, .12);
        border: 1px solid rgba(139, 92, 246, .25);
        font-size: 12.5px;
      }
      .mc-footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 14px 22px;
        border-top: 1px solid rgba(255,255,255,.08);
        background: rgba(255,255,255,.02);
      }
      .mc-preview-frame {
        width: 100%;
        height: 68vh;
        border: none;
        background: #0c0c14;
        border-radius: 12px;
      }
      .mc-preview-img {
        max-width: 100%;
        max-height: 68vh;
        margin: auto;
        display: block;
        border-radius: 12px;
      }
      .mc-onboard-banner {
        margin: 0 0 14px;
        padding: 14px 16px;
        border-radius: 18px;
        border: 1px solid rgba(139, 92, 246, .38);
        background: linear-gradient(135deg, rgba(119, 81, 206, .22), rgba(19, 19, 29, .86));
        color: #f3f4f8;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        direction: rtl;
      }
      .mc-onboard-banner strong { display: block; font-size: 14.5px; margin-bottom: 3px; }
      .mc-onboard-banner span { font-size: 12.5px; color: rgba(243,244,248,.76); }
      .mc-lock-box {
        max-width: 440px;
        margin: 12px auto;
        padding: 20px;
        border-radius: 18px;
        border: 1px solid rgba(139, 92, 246, .3);
        background: rgba(119, 81, 206, .09);
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .mc-lock-box h4 { margin: 0; font-size: 16px; }
      .mc-err-msg {
        padding: 8px 12px;
        border-radius: 10px;
        background: rgba(239, 68, 68, .15);
        border: 1px solid rgba(239, 68, 68, .35);
        color: #fca5a5;
        font-size: 12.5px;
      }
      @media (max-width: 640px) {
        #masarCatalogDialog, #masarPdfPreviewDialog {
          width: 96vw;
          max-height: 92vh;
          border-radius: 18px;
        }
        .mc-head, .mc-body, .mc-footer { padding-left: 14px; padding-right: 14px; }
        .mc-tabs { padding-left: 12px; padding-right: 12px; gap: 4px; }
        .mc-tab { padding: 8px 9px 10px; font-size: 12.5px; }
        .mc-grid { grid-template-columns: 1fr; }
        .mc-file-row { flex-direction: column; align-items: stretch; }
        .mc-row-actions { justify-content: flex-end; }
      }
    `;
    document.head.appendChild(style);
  }

  // Non-destructive client-side merge into Mobile PWA localStorage state (also removes unenrolled catalog courses/items)
  function mergeCatalogIntoMobileLocalStorage(courses, enrolledIds, opts) {
    if (!isMobileApp()) return { ok: true, added: 0, removedCourses: 0, removedItems: 0 };
    const explicitEdit = Boolean(opts && opts.explicitEdit);
    const allowRemovals = Boolean(explicitEdit || (opts && opts.reconcileRemovals));
    const overwriteExamDetails = Boolean(opts && opts.overwriteExamDetails);
    try {
      let raw = null;
      try { raw = JSON.parse(localStorage.getItem(LS_MOBILE_STATE) || 'null'); } catch { raw = null; }
      const rawExisted = Boolean(raw && typeof raw === 'object');
      const initNow = new Date().toISOString();
      if (!raw || typeof raw !== 'object') {
        raw = {
          schemaVersion: 3,
          updatedAt: initNow,
          settings: { activeSemesterId: 'sem_current', updatedAt: initNow },
          semesters: [{ id: 'sem_current', name: 'الفصل الدراسي الحالي', status: 'active', createdAt: initNow, updatedAt: initNow }],
          courses: [],
          tasks: [],
          courseGrades: [],
          whatsappChats: {},
          studyNotes: {},
          catalog: state.catalog && Array.isArray(state.catalog.courses) && state.catalog.courses.length
            ? state.catalog
            : { version: 1, updatedAt: initNow, courses: Array.isArray(courses) ? courses : [] },
          enrolledCourseIds: [],
          enrolledUpdatedAt: '',
          deletedIds: {},
        };
      }
      if (!Array.isArray(raw.semesters) || !raw.semesters.length) {
        raw.semesters = [{ id: 'sem_current', name: 'الفصل الدراسي الحالي', status: 'active', createdAt: initNow, updatedAt: initNow }];
      }
      if ((!raw.catalog || !Array.isArray(raw.catalog.courses) || !raw.catalog.courses.length) && Array.isArray(courses) && courses.length) {
        raw.catalog = {
          version: Number(state.catalog?.version) || 1,
          updatedAt: String(state.catalog?.updatedAt || initNow),
          courses,
        };
      }
      raw.courses = Array.isArray(raw.courses) ? raw.courses : [];
      raw.tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
      raw.deletedIds = (raw.deletedIds && typeof raw.deletedIds === 'object') ? raw.deletedIds : {};
      const semId = raw.settings?.activeSemesterId || raw.semesters?.[0]?.id || 'sem_current';
      const now = new Date().toISOString();
      const enrolledSet = new Set(enrolledIds);
      const prevEnrolled = new Set(Array.isArray(raw.enrolledCourseIds) ? raw.enrolledCourseIds : []);
      const catalogIds = new Set((courses || []).map((c) => c && c.id).filter(Boolean));
      const unenrolledCatIds = new Set([...prevEnrolled, ...catalogIds].filter((id) => !enrolledSet.has(id)));
      const unenrolledHints = new Set([...unenrolledCatIds].map((id) => `crs_cat_${id}`));
      let added = 0;
      let removedCourses = 0;
      let removedItems = 0;
      let anyChanged = false;

      // Deduplicate courses sharing the same catalogCourseId (prefer non-crs_cat_ canonical ID)
      {
        const byCat = new Map();
        const remap = new Map();
        const deduped = [];
        for (const c of raw.courses) {
          if (!c || typeof c !== 'object') continue;
          const catRef = String(c.catalogCourseId || '').trim();
          const cid = String(c.id || '').trim();
          if (!catRef) { deduped.push(c); continue; }
          if (!byCat.has(catRef)) {
            byCat.set(catRef, c);
            deduped.push(c);
          } else {
            const ex = byCat.get(catRef);
            const exIsSynthetic = String(ex.id || '').startsWith('crs_cat_');
            const curIsSynthetic = cid.startsWith('crs_cat_');
            if (exIsSynthetic && !curIsSynthetic) {
              remap.set(String(ex.id || ''), cid);
              if (Array.isArray(ex.teamsFolders) && ex.teamsFolders.length) {
                c.teamsFolders = [...(Array.isArray(c.teamsFolders) ? c.teamsFolders : []), ...ex.teamsFolders];
              }
              const idx = deduped.indexOf(ex);
              if (idx >= 0) deduped[idx] = c;
              byCat.set(catRef, c);
            } else {
              remap.set(cid, String(ex.id || ''));
              if (Array.isArray(c.teamsFolders) && c.teamsFolders.length) {
                ex.teamsFolders = [...(Array.isArray(ex.teamsFolders) ? ex.teamsFolders : []), ...c.teamsFolders];
              }
            }
          }
        }
        if (remap.size > 0) {
          raw.courses = deduped;
          raw.tasks.forEach((t) => {
            if (t && remap.has(String(t.courseId || ''))) t.courseId = remap.get(String(t.courseId));
          });
          anyChanged = true;
        }
      }

      const removedCourseIds = new Set();
      if (allowRemovals) {
        raw.courses = raw.courses.filter((c) => {
          if (!c || typeof c !== 'object') return false;
          const cid = String(c.id || '');
          const catRef = String(c.catalogCourseId || '');
          if ((catRef && unenrolledCatIds.has(catRef)) || unenrolledHints.has(cid)) {
            if (cid) {
              removedCourseIds.add(cid);
              raw.deletedIds[cid] = now;
            }
            removedCourses += 1;
            return false;
          }
          return true;
        });
        raw.tasks = raw.tasks.filter((t) => {
          if (!t || typeof t !== 'object') return false;
          const tid = String(t.id || '');
          const tCatRef = String(t.catalogCourseId || '');
          const tCid = String(t.courseId || '');
          if ((tCatRef && unenrolledCatIds.has(tCatRef)) || (tCid && removedCourseIds.has(tCid))) {
            if (tid) raw.deletedIds[tid] = now;
            removedItems += 1;
            return false;
          }
          return true;
        });
        raw.enrolledCourseIds = Array.from(enrolledSet);
      } else {
        // Passive background sync is strictly additive — never drop courses or emit deletedIds tombstones
        const union = new Set([...prevEnrolled, ...enrolledSet]);
        raw.enrolledCourseIds = Array.from(union);
      }
      raw.settings = (raw.settings && typeof raw.settings === 'object') ? raw.settings : {};
      if (explicitEdit) {
        raw.enrolledUpdatedAt = now;
        raw.settings.updatedAt = now;
      } else if (typeof raw.enrolledUpdatedAt !== 'string') {
        raw.enrolledUpdatedAt = '';
      }

      const normFileKey = (nm) => String(nm || '').trim().toLowerCase().replace(/[\s_\-]+/g, '');
      const isDriveHost = (u) => {
        try {
          const h = new URL(String(u || '').trim()).hostname.toLowerCase();
          return h === 'drive.google.com' || h === 'docs.google.com';
        } catch { return false; }
      };
      const urlRank = (u) => {
        const s = String(u || '').trim();
        if (!s) return 0;
        if (isDriveHost(s)) return 4;
        try {
          const h = new URL(s).hostname.toLowerCase();
          if (h === 'sharepoint.com' || h.endsWith('.sharepoint.com') || h === 'onedrive.live.com' || h.endsWith('.onedrive.live.com')) return 3;
        } catch {}
        if (/^https?:\/\//i.test(s)) return 2;
        if (/^\/api\/files\//.test(s)) return 1;
        return 0;
      };
      const mergeTeamsFolders = (exFolders, inFolders) => {
        const out = [];
        const byKey = new Map();
        const pushOne = (tf) => {
          if (!tf || typeof tf !== 'object') return;
          const rawPath = Array.isArray(tf.path) ? tf.path : (Array.isArray(tf.folderPath) ? tf.folderPath : String(tf.folder || '').split(/[/\\]+/));
          let segs = rawPath.map((s) => String(s || '').trim()).filter((s) => s && s !== '.' && s !== '..');
          while (segs.length && /^(documents|shared documents|المستندات)$/i.test(segs[0])) segs.shift();
          if (segs.length && /^(class materials|مواد الفئة)$/i.test(segs[0])) segs = ['General', ...segs];
          segs = segs.slice(0, 8);
          if (!segs.length) return;
          const key = segs.join('/').toLowerCase();
          if (byKey.has(key)) {
            const prev = byKey.get(key);
            if (!prev.modifiedAt && tf.modifiedAt) prev.modifiedAt = String(tf.modifiedAt).slice(0, 80);
            if (!prev.modifiedBy && tf.modifiedBy) prev.modifiedBy = String(tf.modifiedBy).slice(0, 120);
            return;
          }
          const rec = {
            folder: segs.join(' / ').slice(0, 300),
            path: segs,
            modifiedAt: String(tf.modifiedAt || '').slice(0, 80),
            modifiedBy: String(tf.modifiedBy || '').slice(0, 120),
          };
          byKey.set(key, rec);
          out.push(rec);
        };
        (Array.isArray(exFolders) ? exFolders : []).forEach(pushOne);
        (Array.isArray(inFolders) ? inFolders : []).forEach(pushOne);
        return out.slice(0, 200);
      };

      for (const cat of courses) {
        if (!enrolledSet.has(cat.id)) continue;
        let crs = raw.courses.find(
          (c) =>
            c.catalogCourseId === cat.id ||
            (cat.code && c.code && String(c.code).toLowerCase() === String(cat.code).toLowerCase()) ||
            String(c.name || '').trim().toLowerCase() === String(cat.name || '').trim().toLowerCase()
        );
        if (!crs) {
          crs = {
            id: `crs_cat_${cat.id}`,
            semesterId: semId,
            name: cat.name,
            code: cat.code || '',
            color: cat.color || '#7751ce',
            icon: cat.icon || 'code',
            teamsChannel: cat.teamsChannel || '',
            whatsappGroup: cat.whatsappGroup || '',
            teamsFolders: mergeTeamsFolders([], cat.teamsFolders),
            catalogCourseId: cat.id,
            catalogVersion: cat.version || 1,
            createdAt: now,
            updatedAt: now,
          };
          raw.courses.push(crs);
          added += 1;
        } else {
          const prevCatId = crs.catalogCourseId;
          const prevCatVer = crs.catalogVersion;
          const prevFoldersJson = JSON.stringify(crs.teamsFolders || []);
          const nextCatVer = cat.version || 1;
          let crsChanged = (prevCatId !== cat.id || prevCatVer !== nextCatVer);
          crs.catalogCourseId = cat.id;
          crs.catalogVersion = nextCatVer;
          if (Array.isArray(cat.teamsFolders) && cat.teamsFolders.length) {
            const nextFolders = mergeTeamsFolders(crs.teamsFolders, cat.teamsFolders);
            if (JSON.stringify(nextFolders) !== prevFoldersJson) {
              crs.teamsFolders = nextFolders;
              crsChanged = true;
            }
          }
          if (crs.id && raw.deletedIds[crs.id]) {
            delete raw.deletedIds[crs.id];
            crsChanged = true;
          }
          if (crsChanged) {
            crs.updatedAt = now;
            anyChanged = true;
          }
        }
        if (crs.id && raw.deletedIds[crs.id]) {
          delete raw.deletedIds[crs.id];
          anyChanged = true;
        }

        for (const lec of cat.lectures || []) {
          const lecFolderPath = Array.isArray(lec.folderPath) && lec.folderPath.length
            ? lec.folderPath.slice(0, 8)
            : (typeof lec.folder === 'string' && lec.folder.trim()
              ? lec.folder.split(/[/\\]+/).map((s) => s.trim()).filter(Boolean).slice(0, 8)
              : []);
          let normFp = lecFolderPath.slice();
          while (normFp.length && /^(documents|shared documents|المستندات)$/i.test(normFp[0])) normFp.shift();
          if (normFp.length && /^(class materials|مواد الفئة)$/i.test(normFp[0])) normFp = ['General', ...normFp].slice(0, 8);
          const lecFolder = normFp.length ? normFp.join(' / ').slice(0, 300) : String(lec.folder || '').trim();
          const isTeamsOrDriveFile = (fobj) => {
            if (!fobj || typeof fobj !== 'object') return false;
            if (fobj.driveFileId || fobj.localFileId) return true;
            const u = String(fobj.url || '').trim();
            if (!u) return false;
            try {
              const h = new URL(u).hostname.toLowerCase();
              return (
                h === 'teams.cloud.microsoft' ||
                h === 'teams.microsoft.com' ||
                h === 'sharepoint.com' ||
                h.endsWith('.sharepoint.com') ||
                h === 'onedrive.live.com' ||
                h.endsWith('.onedrive.live.com') ||
                h === 'drive.google.com' ||
                h.endsWith('.drive.google.com') ||
                h === 'docs.google.com'
              );
            } catch { return false; }
          };
          const hasTeamsSignal = Boolean(
            lecFolder ||
            normFp.length ||
            (Array.isArray(cat.teamsFolders) && cat.teamsFolders.length) ||
            (Array.isArray(crs.teamsFolders) && crs.teamsFolders.length) ||
            String(cat.teamsChannel || '').trim() ||
            (Array.isArray(lec.files) && lec.files.some(isTeamsOrDriveFile))
          );
          const lecSource = String(lec.source || (hasTeamsSignal ? 'teams' : 'manual')).trim().toLowerCase();
          const lecSourceType = lecSource === 'teams' ? 'teams' : 'catalog';
          const lecModAt = String(lec.modifiedAt || '').trim();
          const lecModBy = String(lec.modifiedBy || cat.instructor || '').trim();
          const lecFileType = String(lec.fileType || '').trim();
          const atts = (lec.files || []).map((f) => {
            const ao = {
              id: f.id,
              name: f.name,
              originalUrl: f.url || '',
              mimeType: f.mimeType || 'application/pdf',
              sizeBytes: f.sizeBytes || 0,
            };
            if (f.driveFileId) ao.driveFileId = String(f.driveFileId);
            if (f.pendingDriveUpload && !f.driveFileId) ao.pendingDriveUpload = true;
            return ao;
          });
          const srcName = (lecSource === 'teams' && lecFolder)
            ? `${cat.name} · Shared/${lecFolder}`
            : `كتالوج ${cat.code || cat.name}`;
          const ex = raw.tasks.find((t) => t.catalogItemId === lec.id);
          if (ex) {
            const hadDeleted = Boolean(ex.id && raw.deletedIds[ex.id]);
            if (ex.id && raw.deletedIds[ex.id]) delete raw.deletedIds[ex.id];
            const prevSnap = JSON.stringify({
              title: ex.title,
              notes: ex.notes,
              source: ex.source,
              sourceType: ex.sourceType,
              folder: ex.folder,
              folderPath: ex.folderPath,
              modifiedAt: ex.modifiedAt,
              modifiedBy: ex.modifiedBy,
              fileType: ex.fileType,
              attachments: ex.attachments,
            });
            ex.title = lec.title;
            if (lec.notes && !ex.notes) ex.notes = lec.notes;
            if (lecSource && (!ex.source || ex.source === 'manual' || lecSource === 'teams')) ex.source = lecSource;
            if (lecSource === 'teams' && (!ex.sourceType || ex.sourceType === 'catalog')) ex.sourceType = 'teams';
            if (normFp.length && (!Array.isArray(ex.folderPath) || normFp.length >= ex.folderPath.length || String(ex.folder || '').toLowerCase() === 'general')) {
              ex.folder = lecFolder;
              ex.folderPath = normFp;
            }
            if (lecModAt) ex.modifiedAt = lecModAt;
            if (lecModBy && !ex.modifiedBy) ex.modifiedBy = lecModBy;
            if (lecFileType && !ex.fileType) ex.fileType = lecFileType;
            ex.attachments = Array.isArray(ex.attachments) ? ex.attachments : [];
            const byName = new Map();
            ex.attachments.forEach((a, idx) => {
              const k = normFileKey(a && a.name);
              if (k) byName.set(k, idx);
            });
            for (const a of atts) {
              const k = normFileKey(a.name);
              if (k && byName.has(k)) {
                const prev = ex.attachments[byName.get(k)];
                if (urlRank(a.originalUrl) > urlRank(prev.originalUrl)) prev.originalUrl = a.originalUrl;
                if (a.driveFileId && !prev.driveFileId) prev.driveFileId = a.driveFileId;
                if (isDriveHost(prev.originalUrl || '')) delete prev.pendingDriveUpload;
              } else {
                ex.attachments.push(a);
                if (k) byName.set(k, ex.attachments.length - 1);
              }
            }
            const nextSnap = JSON.stringify({
              title: ex.title,
              notes: ex.notes,
              source: ex.source,
              sourceType: ex.sourceType,
              folder: ex.folder,
              folderPath: ex.folderPath,
              modifiedAt: ex.modifiedAt,
              modifiedBy: ex.modifiedBy,
              fileType: ex.fileType,
              attachments: ex.attachments,
            });
            if (hadDeleted || nextSnap !== prevSnap) {
              ex.updatedAt = now;
              anyChanged = true;
            }
          } else {
            const newTid = `tsk_cat_${lec.id}`;
            delete raw.deletedIds[newTid];
            raw.tasks.push({
              id: newTid,
              semesterId: crs.semesterId || semId,
              courseId: crs.id,
              title: lec.title,
              author: lecModBy || cat.instructor || 'كتالوج مسار',
              type: 'material',
              status: 'todo',
              priority: 'low',
              dueAt: '',
              location: '',
              seatNumber: '',
              reviewed: false,
              notes: lec.notes || '',
              originalMessage: '',
              source: lecSource,
              sourceType: lecSourceType,
              sourceName: srcName,
              folder: lecFolder,
              folderPath: normFp,
              modifiedAt: lecModAt,
              modifiedBy: lecModBy,
              fileType: lecFileType,
              whatsappGroup: cat.whatsappGroup || '',
              externalMessageId: `catalog:${lec.id}`,
              catalogCourseId: cat.id,
              catalogItemId: lec.id,
              sources: [{ sourceType: lecSourceType, sourceName: srcName, capturedAt: now }],
              requirements: [],
              attachments: atts,
              studyBlocks: [],
              estimatedMinutes: 60,
              snoozedUntil: '',
              sentReminderKeys: [],
              completedAt: '',
              createdAt: now,
              updatedAt: now,
            });
            added += 1;
          }
        }

        const _normTitle = (s) => String(s || '')
          .normalize('NFKC')
          .replace(/\.(?:pdf|pptx?|docx?|xlsx?|csv|zip|rar|txt)$/i, '')
          .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
          .replace(/[أإآ]/g, 'ا')
          .replace(/ة/g, 'ه')
          .replace(/ى/g, 'ي')
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const _isNoisy = (s) => {
          const rawS = String(s || '').trim();
          if (!rawS || /^https?:\/\/\S+$/i.test(rawS)) return true;
          if (/^(?:~\$|\.~lock|thumbs\.db|desktop\.ini|\.ds_store)/i.test(rawS)) return true;
          const n = _normTitle(rawS);
          if (!n || n.length < 3 || /^\d+$/.test(n)) return true;
          return /^(?:general|files|class materials|recordings|new folder|new document|ok|okay|k|thx|thanks|thank you|ty|done|yes|no|hi|hello|hey|good morning|good evening|loading\.{0,3}|untitled|null|undefined|error|test|testing|n\/a|تمام|تم|شكرا|شكراً|العفو|حاضر|ماشي|طيب|اوك|أوك|اوكي|أوكي|اه|أه|ايوه|أيوه|نعم|لا|صباح الخير|مساء الخير|السلام عليكم|وعليكم السلام|يا شباب|يا جماعة|يا جماعه|يا دكتور|ممكن|بالتوفيق)$/i.test(rawS) ||
            /^(?:general|files|class materials|recordings|ok|okay|thx|thanks|done|loading|untitled|null|undefined|error|test|testing|تمام|تم|شكرا|حاضر|ماشي|طيب|اوك|اوكي|نعم|صباح الخير|مساء الخير|السلام عليكم|يا شباب|يا جماعه|يا دكتور)$/i.test(n);
        };
        const _semKey = (cid, type, title, dueAt) => {
          const k = type === 'material' ? 'material' : 'sched';
          const d = k === 'material' ? '' : String(dueAt || '').trim().slice(0, 10);
          return `${cid}|${k}|${_normTitle(title)}|${d}`;
        };

        for (const item of cat.schedule || []) {
          if (_isNoisy(item.title)) continue;
          const itemKey = _semKey(crs.id, item.type || 'assignment', item.title, item.dueAt || '');
          const ex = raw.tasks.find(
            (t) =>
              t.catalogItemId === item.id ||
              (t.courseId === crs.id && t.type !== 'material' && _semKey(t.courseId, t.type, t.title, t.dueAt) === itemKey)
          );
          const dueMs = item.dueAt ? Date.parse(item.dueAt) : NaN;
          const isPast = Number.isFinite(dueMs) && dueMs < Date.now();
          if (ex) {
            const hadDeleted = Boolean(ex.id && raw.deletedIds[ex.id]);
            if (ex.id && raw.deletedIds[ex.id]) delete raw.deletedIds[ex.id];
            const prevSnap = JSON.stringify({
              courseId: ex.courseId,
              catalogCourseId: ex.catalogCourseId,
              type: ex.type,
              title: ex.title,
              dueAt: ex.dueAt,
              location: ex.location,
              notes: ex.notes,
              seatNumber: ex.seatNumber,
              status: ex.status,
            });
            ex.courseId = crs.id;
            ex.catalogCourseId = cat.id;
            if (item.type) ex.type = item.type;
            ex.title = item.title;
            if (item.dueAt) ex.dueAt = item.dueAt;
            if (overwriteExamDetails && (item.type === 'exam' || ex.type === 'exam')) {
              ex.location = item.location || '';
              ex.notes = item.notes || '';
              ex.seatNumber = '';
            } else if (item.location) {
              ex.location = item.location;
            }
            if (explicitEdit && isPast && ex.status !== 'done' && !ex.reviewed) {
              ex.status = 'done';
              ex.completedAt = now;
            }
            const nextSnap = JSON.stringify({
              courseId: ex.courseId,
              catalogCourseId: ex.catalogCourseId,
              type: ex.type,
              title: ex.title,
              dueAt: ex.dueAt,
              location: ex.location,
              notes: ex.notes,
              seatNumber: ex.seatNumber,
              status: ex.status,
            });
            if (hadDeleted || nextSnap !== prevSnap) {
              ex.updatedAt = now;
              anyChanged = true;
            }
          } else {
            const newTid = `tsk_cat_${item.id}`;
            delete raw.deletedIds[newTid];
            raw.tasks.push({
              id: newTid,
              semesterId: crs.semesterId || semId,
              courseId: crs.id,
              title: item.title,
              author: cat.instructor || 'كتالوج مسار',
              type: item.type || 'assignment',
              status: isPast ? 'done' : 'todo',
              priority: item.priority || 'medium',
              dueAt: item.dueAt || '',
              location: item.location || '',
              seatNumber: '',
              reviewed: false,
              notes: item.notes || '',
              originalMessage: '',
              sourceType: 'catalog',
              sourceName: `كتالوج ${cat.code || cat.name}`,
              whatsappGroup: cat.whatsappGroup || '',
              externalMessageId: `catalog:${item.id}`,
              catalogCourseId: cat.id,
              catalogItemId: item.id,
              sources: [{ sourceType: 'catalog', sourceName: `كتالوج ${cat.code || cat.name}`, capturedAt: now }],
              requirements: [],
              attachments: [],
              studyBlocks: [],
              estimatedMinutes: item.type === 'exam' ? 240 : 120,
              snoozedUntil: '',
              sentReminderKeys: [],
              completedAt: isPast ? now : '',
              createdAt: now,
              updatedAt: now,
            });
            added += 1;
          }
        }
      }
      // Deduplicate tasks sharing catalogItemId or identical semantic key (prefer done/reviewed/canonical)
      {
        const byCatItem = new Map();
        const bySem = new Map();
        const dedupedTasks = [];
        const _normT = (s) => String(s || '')
          .normalize('NFKC')
          .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
          .replace(/[أإآ]/g, 'ا')
          .replace(/ة/g, 'ه')
          .replace(/ى/g, 'ي')
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const taskRank = (t) =>
          (t.status === 'done' ? 4 : 0) +
          (t.reviewed ? 4 : 0) +
          (Array.isArray(t.attachments) && t.attachments.length ? 2 : 0) +
          (!String(t.id || '').startsWith('tsk_cat_') ? 1 : 0);
        for (const t of raw.tasks) {
          if (!t || typeof t !== 'object') continue;
          const ciKey = String(t.catalogItemId || '').trim();
          const hasCat = Boolean(ciKey || t.catalogCourseId);
          const semK = hasCat
            ? `${t.courseId || ''}|${t.type === 'material' ? 'm' : 's'}|${_normT(t.title)}|${t.type === 'material' ? '' : String(t.dueAt || '').slice(0, 10)}`
            : '';
          const prev = (ciKey && byCatItem.get(ciKey)) || (semK && bySem.get(semK));
          if (!prev) {
            if (ciKey) byCatItem.set(ciKey, t);
            if (semK) bySem.set(semK, t);
            dedupedTasks.push(t);
          } else if (taskRank(t) > taskRank(prev)) {
            const idx = dedupedTasks.indexOf(prev);
            if (idx >= 0) dedupedTasks[idx] = t;
            if (ciKey) byCatItem.set(ciKey, t);
            if (semK) bySem.set(semK, t);
          }
        }
        if (dedupedTasks.length !== raw.tasks.length) {
          anyChanged = true;
        }
        raw.tasks = dedupedTasks;
      }
      if (explicitEdit || added > 0 || removedCourses > 0 || removedItems > 0 || anyChanged || !rawExisted) {
        raw.updatedAt = now;
        localStorage.setItem(LS_MOBILE_STATE, JSON.stringify(raw));
      }
      if (explicitEdit) {
        try { localStorage.setItem('masar.pwa.pendingPush', '1'); } catch {}
      }
      return { ok: true, added, removedCourses, removedItems };
    } catch (err) {
      return { ok: false, error: String(err?.message || err || 'save_failed'), added: 0, removedCourses: 0, removedItems: 0 };
    }
  }

  async function refreshOfflineFiles() {
    if (!window.MasarIDB) return;
    const files = await window.MasarIDB.listFiles();
    state.offlineFiles = files;
    state.cachedFileIds = new Set(files.map((f) => f.id));
  }

  async function loadCatalog(forceRemote = false) {
    const IDB = window.MasarIDB;
    // 1. Load instantly from IndexedDB cache (offline-first!)
    if (IDB) {
      const cached = await IDB.getKV('catalog_cache', null);
      const savedEnrolled = await IDB.getKV('enrolled_course_ids', null);
      const savedEnrolledAt = String((await IDB.getKV('enrolled_updated_at', '')) || '');
      const lastSync = await IDB.getKV('catalog_last_sync', '');
      if (cached && Array.isArray(cached.courses)) {
        state.catalog = cached;
      }
      if (Array.isArray(savedEnrolled)) {
        state.enrolledIds = new Set(savedEnrolled);
        state.enrolledUpdatedAt = savedEnrolledAt;
        state.hasSavedEnrollment = true;
      }
      if (lastSync) state.lastSyncAt = lastSync;
    }
    await refreshOfflineFiles();

    // 2. Fetch fresh catalog from backend when online
    if (!navigator.onLine && !forceRemote) return;
    if (isMobileApp()) {
      if (forceRemote && navigator.onLine && window.MasarMobileCloud && typeof window.MasarMobileCloud.pullPublicCatalog === 'function') {
        try { await window.MasarMobileCloud.pullPublicCatalog({ forceServer: true }); } catch {}
      }
      try { await loadMobileFallbackCatalog(IDB); } catch {}
      return;
    }
    try {
      const resp = await fetch('/api/catalog', { cache: 'no-cache', headers: apiHeaders() });
      if (!resp.ok) {
        if (isMobileApp()) await loadMobileFallbackCatalog(IDB);
        return;
      }
      const data = await resp.json();
      if (data && Array.isArray(data.courses)) {
        state.catalog = {
          version: Number(data.version) || 1,
          updatedAt: data.updatedAt || new Date().toISOString(),
          courses: data.courses,
        };
        if (!state.hasSavedEnrollment && state.enrolledIds.size === 0 && Array.isArray(data.enrolledCourseIds)) {
          state.enrolledIds = new Set(data.enrolledCourseIds);
        }
        if (!state.adminSelectedCourseId && data.courses[0]) {
          state.adminSelectedCourseId = data.courses[0].id;
        }
        state.lastSyncAt = new Date().toISOString();
        if (IDB) {
          await IDB.setKV('catalog_cache', state.catalog);
          await IDB.setKV('catalog_last_sync', state.lastSyncAt);
        }
      }
    } catch {
      if (isMobileApp()) {
        try { await loadMobileFallbackCatalog(IDB); } catch {}
      }
    }
  }

  function decodeFirestoreValue(val) {
    if (!val || typeof val !== 'object') return null;
    if ('stringValue' in val) return val.stringValue;
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('arrayValue' in val) return (val.arrayValue.values || []).map(decodeFirestoreValue);
    if ('mapValue' in val) {
      const out = {};
      for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        out[k] = decodeFirestoreValue(v);
      }
      return out;
    }
    return null;
  }

  async function loadMobileFallbackCatalog(IDB) {
    // 1) Read synced catalog & enrolledCourseIds from localStorage (written by mobile-app.js Firestore sync)
    try {
      const raw = JSON.parse(localStorage.getItem(LS_MOBILE_STATE) || 'null');
      if (raw && typeof raw === 'object') {
        if (raw.catalog && Array.isArray(raw.catalog.courses) && raw.catalog.courses.length > 0) {
          const rawVer = Number(raw.catalog.version) || 1;
          const locVer = Number(state.catalog.version) || 0;
          const rawTs = Date.parse(raw.catalog.updatedAt || '') || 0;
          const locTs = Date.parse(state.catalog.updatedAt || '') || 0;
          if (!(state.catalog.courses || []).length || rawVer > locVer || (rawVer === locVer && rawTs > locTs) || raw.catalog.courses.length > (state.catalog.courses || []).length) {
            state.catalog = {
              version: Math.max(locVer, rawVer),
              updatedAt: raw.catalog.updatedAt || new Date().toISOString(),
              courses: raw.catalog.courses,
            };
          }
        }
        if (Array.isArray(raw.enrolledCourseIds)) {
          const rawEnrAt = String(raw.enrolledUpdatedAt || '');
          const rawTs = Date.parse(rawEnrAt) || 0;
          const idbTs = Date.parse(state.enrolledUpdatedAt || '') || 0;
          const idbEmpty = !state.hasSavedEnrollment || state.enrolledIds.size === 0;
          const cloudNewer = rawTs > idbTs + 500;
          const legacyLarger = rawTs === 0 && idbTs === 0 && raw.enrolledCourseIds.length > state.enrolledIds.size;
          if (idbEmpty || cloudNewer || legacyLarger) {
            state.enrolledIds = new Set(raw.enrolledCourseIds);
            state.enrolledUpdatedAt = rawEnrAt;
            state.hasSavedEnrollment = true;
            if (IDB) {
              await IDB.setKV('enrolled_course_ids', raw.enrolledCourseIds);
              if (rawEnrAt) await IDB.setKV('enrolled_updated_at', rawEnrAt);
            }
          }
        }
      }
    } catch {}
    // 2) Optionally read public Firestore REST catalog_courses if configured
    const pid = window.MASAR_FIREBASE_CONFIG && window.MASAR_FIREBASE_CONFIG.projectId;
    if (pid && navigator.onLine) {
      try {
        const fsResp = await fetch(
          `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(pid)}/databases/(default)/documents/catalog_courses?pageSize=80`,
          { cache: 'no-cache' }
        );
        if (fsResp.ok) {
          const fsData = await fsResp.json();
          const docs = Array.isArray(fsData.documents) ? fsData.documents : [];
          if (docs.length > 0) {
            const byId = new Map((state.catalog.courses || []).map((c) => [c.id, c]));
            for (const d of docs) {
              const fields = d && d.fields ? d.fields : null;
              if (!fields) continue;
              const obj = {};
              for (const [k, v] of Object.entries(fields)) {
                if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
                obj[k] = decodeFirestoreValue(v);
              }
              const docId = String(d.name || '').split('/').pop() || obj.id || '';
              if (docId && obj.name) {
                const prev = byId.get(docId);
                if (!prev || (Number(obj.version) || 1) >= (Number(prev.version) || 1)) {
                  byId.set(docId, {
                    id: docId,
                    code: String(obj.code || ''),
                    name: String(obj.name || ''),
                    instructor: String(obj.instructor || ''),
                    department: String(obj.department || ''),
                    color: sanitizeHexColor(obj.color, '#7751ce'),
                    icon: String(obj.icon || 'book'),
                    teamsChannel: String(obj.teamsChannel || ''),
                    whatsappGroup: String(obj.whatsappGroup || ''),
                    scheduleSummary: String(obj.scheduleSummary || ''),
                    version: Number(obj.version) || 1,
                    updatedAt: String(obj.updatedAt || new Date().toISOString()),
                    lectures: (Array.isArray(obj.lectures) ? obj.lectures : []).map((l) => ({
                      ...l,
                      files: (Array.isArray(l && l.files) ? l.files : []).map((f) => ({
                        ...f,
                        url: sanitizeSafeUrl(f && f.url),
                      })).filter((f) => Boolean(f.url)),
                    })),
                    schedule: Array.isArray(obj.schedule) ? obj.schedule : [],
                  });
                }
              }
            }
            state.catalog = {
              version: state.catalog.version || 1,
              updatedAt: new Date().toISOString(),
              courses: Array.from(byId.values()),
            };
          }
        }
      } catch {}
    }
    if (IDB && state.catalog && Array.isArray(state.catalog.courses)) {
      await IDB.setKV('catalog_cache', state.catalog);
    }
  }

  // Lightweight background delta check (runs on boot, online, and visibilitychange)
  async function runAutoDeltaSync(silent = true) {
    if (state.syncing) return;
    updateTriggerDot();
    if (!navigator.onLine) return;
    const IDB = window.MasarIDB;
    state.syncing = true;
    try {
      // Flush offline outbox first
      if (IDB) {
        const flushed = await IDB.flushOutbox(() => apiHeaders());
        if (flushed.flushed > 0 && !silent) {
          showToast(`تمت مزامنة ${flushed.flushed} تغييرات محفوظة أوفلاين`);
        }
      }
      const metaResp = await fetch('/api/catalog/meta', { cache: 'no-cache', headers: apiHeaders() });
      if (!metaResp.ok) return;
      const meta = await metaResp.json();
      const localVersions = (IDB && (await IDB.getKV('catalog_course_versions', {}))) || {};
      const enrolledArr = Array.from(state.enrolledIds);
      const effectiveEnrolled = enrolledArr.length > 0 ? enrolledArr : (meta.enrolledCourseIds || []);

      const changedIds = [];
      for (const cid of effectiveEnrolled) {
        const remoteVer = Number(meta.courseVersions?.[cid] || 0);
        const localVer = Number(localVersions[cid] || 0);
        if (remoteVer > localVer) changedIds.push(cid);
      }

      if (changedIds.length > 0 || !state.catalog.courses.length) {
        await loadCatalog(true);
        if (changedIds.length > 0) {
          if (isMobileApp()) {
            mergeCatalogIntoMobileLocalStorage(state.catalog.courses, effectiveEnrolled);
          }
          const nextVersions = { ...localVersions };
          for (const c of state.catalog.courses) {
            if (effectiveEnrolled.includes(c.id)) nextVersions[c.id] = c.version;
          }
          if (IDB) await IDB.setKV('catalog_course_versions', nextVersions);
          state.lastSyncMsg = `تم تحديث ${changedIds.length} مادة تلقائياً (الإصدار v${state.catalog.version})`;
          if (!silent) showToast(state.lastSyncMsg);
        }
      }
    } catch {
      // Quietly remain offline-ready
    } finally {
      state.syncing = false;
      updateTriggerDot();
    }
  }

  async function cacheCoursePdfsOffline(coursesToCache) {
    if (!window.MasarIDB) return { saved: 0, failed: 0 };
    let saved = 0;
    let failed = 0;
    for (const c of coursesToCache) {
      for (const lec of c.lectures || []) {
        for (const f of lec.files || []) {
          const safeUrl = sanitizeSafeUrl(f.url);
          if (!safeUrl) continue;
          const isLocalFile = SAFE_LOCAL_FILE_RE.test(safeUrl);
          if (!isLocalFile) {
            let host = '';
            try { host = new URL(safeUrl).hostname.toLowerCase(); } catch { continue; }
            if (/(^|\.)(drive\.google\.com|docs\.google\.com|sharepoint\.com|teams\.cloud\.microsoft|teams\.microsoft\.com|onedrive\.live\.com)$/i.test(host)) {
              continue;
            }
          }
          const ac = typeof AbortController === 'function' ? new AbortController() : null;
          const timer = ac ? setTimeout(() => { try { ac.abort(); } catch {} }, 8000) : null;
          try {
            const sessTok = getSessionToken();
            const fetchOpts = isLocalFile && sessTok ? { headers: { 'X-Masar-Session': sessTok } } : {};
            if (ac) fetchOpts.signal = ac.signal;
            const resp = await fetch(safeUrl, fetchOpts);
            if (!resp.ok) {
              failed += 1;
              continue;
            }
            const rawBlob = await resp.blob();
            const inspected = await inspectSafeBlob(rawBlob);
            if (inspected.safeKind === 'other') {
              failed += 1;
              continue;
            }
            await window.MasarIDB.putFileBlob({
              id: f.id,
              name: f.name,
              mimeType: inspected.mimeType,
              sizeBytes: inspected.safeBlob.size || f.sizeBytes || 0,
              courseId: c.id,
              courseName: `${c.code ? c.code + ' — ' : ''}${c.name}`,
              source: 'catalog',
              url: safeUrl,
              blob: inspected.safeBlob,
            });
            saved += 1;
          } catch {
            failed += 1;
          } finally {
            if (timer) clearTimeout(timer);
          }
        }
      }
    }
    await refreshOfflineFiles();
    return { saved, failed };
  }

  async function saveEnrollmentAndSync() {
    if (state.busyAction) return;
    state.busyAction = true;
    renderDialog();
    const enrolledArr = Array.from(state.enrolledIds);
    const editIso = new Date().toISOString();
    const IDB = window.MasarIDB;
    try {
      state.enrolledUpdatedAt = editIso;
      if (IDB) {
        await IDB.setKV('enrolled_course_ids', enrolledArr);
        await IDB.setKV('enrolled_updated_at', editIso);
        state.hasSavedEnrollment = true;
        const nextVersions = {};
        for (const c of state.catalog.courses) {
          if (enrolledArr.includes(c.id)) nextVersions[c.id] = c.version;
        }
        await IDB.setKV('catalog_course_versions', nextVersions);
      }

      let mobMergeRes = { ok: true, added: 0, removedCourses: 0, removedItems: 0 };
      if (isMobileApp()) {
        mobMergeRes = mergeCatalogIntoMobileLocalStorage(state.catalog.courses, enrolledArr, { explicitEdit: true });
        if (mobMergeRes && mobMergeRes.ok === false) {
          showToast('تعذر حفظ المواد محلياً — مساحة التخزين ممتلئة أو محظورة');
          return;
        }
        // Immediately notify Mobile PWA so it reloads fresh localStorage before scheduling cloud push.
        window.dispatchEvent(new CustomEvent('masar:catalog-synced', { detail: { enrolledIds: enrolledArr, explicitEdit: true } }));

        // Remove cached catalog PDFs belonging to unenrolled courses without blocking enrollment save.
        if (IDB && typeof IDB.listFiles === 'function' && typeof IDB.deleteFile === 'function') {
          try {
            const allCached = await IDB.listFiles();
            for (const cf of allCached) {
              if (cf && cf.source === 'catalog' && cf.courseId && !enrolledArr.includes(cf.courseId)) {
                await IDB.deleteFile(cf.id);
              }
            }
            await refreshOfflineFiles();
          } catch {}
        }

        const removedCourses = mobMergeRes.removedCourses || 0;
        const removedSuffix = removedCourses > 0 ? ` — أُزيلت ${removedCourses} مادة غير مسجّلة` : '';
        const msg = `تم حفظ ومزامنة ${enrolledArr.length} مواد بنجاح ✓${mobMergeRes.added ? ` (+${mobMergeRes.added} عناصر جديدة)` : ''}${removedSuffix}`;
        state.lastSyncMsg = msg;
        showToast(msg);

        const dlg = document.getElementById('masarCatalogDialog');
        if (dlg && dlg.open && enrolledArr.length > 0) {
          dlg.close();
        }
        return;
      }

      let serverStats = null;
      if (navigator.onLine) {
        try {
          const resp = await fetch('/api/catalog/enroll', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ enrolledCourseIds: enrolledArr }),
          });
          if (resp.ok) {
            const data = await resp.json();
            serverStats = data.stats;
          } else if (resp.status !== 404 && IDB) {
            await IDB.enqueueOutbox({
              url: '/api/catalog/enroll',
              method: 'POST',
              body: { enrolledCourseIds: enrolledArr },
            });
          }
        } catch {
          if (IDB) {
            await IDB.enqueueOutbox({
              url: '/api/catalog/enroll',
              method: 'POST',
              body: { enrolledCourseIds: enrolledArr },
            });
          }
        }
      } else if (IDB) {
        await IDB.enqueueOutbox({
          url: '/api/catalog/enroll',
          method: 'POST',
          body: { enrolledCourseIds: enrolledArr },
        });
      }

      // Automatically cache enrolled PDFs offline into IndexedDB when online,
      // and remove cached catalog PDFs belonging to unenrolled courses (never personal uploads).
      const selectedCourses = state.catalog.courses.filter((c) => enrolledArr.includes(c.id));
      if (IDB && typeof IDB.listFiles === 'function' && typeof IDB.deleteFile === 'function') {
        try {
          const allCached = await IDB.listFiles();
          for (const cf of allCached) {
            if (cf && cf.source === 'catalog' && cf.courseId && !enrolledArr.includes(cf.courseId)) {
              await IDB.deleteFile(cf.id);
            }
          }
          await refreshOfflineFiles();
        } catch {}
      }
      let cachedCount = 0;
      if (navigator.onLine && selectedCourses.length > 0) {
        const res = await cacheCoursePdfsOffline(selectedCourses);
        cachedCount = res.saved;
      }

      const addedItems = serverStats ? serverStats.itemsAdded : mobMergeRes.added;
      const removedCourses = serverStats ? (serverStats.coursesRemoved || 0) : (mobMergeRes.removedCourses || 0);
      const removedSuffix = removedCourses > 0 ? ` — أُزيلت ${removedCourses} مادة غير مسجّلة` : '';
      const msg = (cachedCount > 0
        ? `تمت مزامنة ${enrolledArr.length} مواد وحفظ ${cachedCount} ملفات PDF أوفلاين`
        : `تمت مزامنة ${enrolledArr.length} مواد بنجاح${addedItems ? ` (+${addedItems} عناصر جديدة)` : ''}`) + removedSuffix;
      state.lastSyncMsg = msg;
      showToast(msg);

      // Refresh main Masar view cleanly if courses/tasks changed
      const dlg = document.getElementById('masarCatalogDialog');
      if (dlg && dlg.open) {
        renderDialog();
      }
      window.dispatchEvent(new CustomEvent('masar:catalog-synced', { detail: { enrolledIds: enrolledArr } }));
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(reader.error || new Error('File read error'));
      reader.readAsDataURL(file);
    });
  }

  async function handleLocalFileUpload(fileInput, courseSelect, addAsTaskCheck) {
    const file = fileInput?.files?.[0];
    if (!file) {
      showToast('اختر ملف PDF أو صورة أولاً');
      return;
    }
    if (!window.MasarIDB) {
      showToast('التخزين المحلي IndexedDB غير متاح في هذا المتصفح');
      return;
    }
    state.busyAction = true;
    renderDialog();
    try {
      const courseId = String(courseSelect?.value || '');
      const courseObj = state.catalog.courses.find((c) => c.id === courseId);
      const courseName = courseObj ? `${courseObj.code} — ${courseObj.name}` : 'ملفات شخصية';

      const saved = await window.MasarIDB.putFileBlob({
        name: file.name,
        mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
        sizeBytes: file.size,
        courseId,
        courseName,
        source: 'upload',
        blob: file,
      });

      // Optionally mirror to backend if online and <= 8MB
      let serverFileUrl = '';
      let serverFileId = '';
      if (navigator.onLine && file.size <= 8 * 1024 * 1024) {
        try {
          const b64 = await fileToBase64(file);
          const upResp = await fetch('/api/files/upload', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ fileName: file.name, mimeType: saved.mimeType, base64Data: b64 }),
          });
          if (upResp.ok) {
            const upData = await upResp.json();
            serverFileUrl = upData.url || '';
            serverFileId = upData.fileId || '';
          }
        } catch {}
      }

      // Optionally create a study material entry in user's planner
      if (addAsTaskCheck && addAsTaskCheck.checked) {
        const cleanTitle = file.name.replace(/\.[^.]+$/, '');
        if (isMobileApp()) {
          try {
            const raw = JSON.parse(localStorage.getItem(LS_MOBILE_STATE) || 'null');
            if (raw && Array.isArray(raw.tasks)) {
              const matchedCrs = (raw.courses || []).find((c) => c.catalogCourseId === courseId || c.id === courseId);
              const now = new Date().toISOString();
              raw.tasks.push({
                id: `tsk_loc_${Date.now()}`,
                semesterId: raw.settings?.activeSemesterId || 'sem_current',
                courseId: matchedCrs ? matchedCrs.id : '',
                title: cleanTitle,
                author: 'ملف محلي (موبايل)',
                type: 'material',
                status: 'todo',
                priority: 'low',
                dueAt: '',
                location: '',
                seatNumber: '',
                reviewed: false,
                notes: `محفوظ أوفلاين على الجهاز (${formatBytes(file.size)})`,
                originalMessage: '',
                sourceType: 'mobile_upload',
                sourceName: 'رفع محلي أوفلاين',
                whatsappGroup: '',
                externalMessageId: `idb:${saved.id}`,
                sources: [{ sourceType: 'mobile_upload', sourceName: 'ملفاتي الأوفلاين', capturedAt: now }],
                requirements: [],
                attachments: [
                  {
                    id: saved.id,
                    name: file.name,
                    originalUrl: serverFileUrl,
                    localFileId: serverFileId || saved.id,
                    mimeType: saved.mimeType,
                    sizeBytes: file.size,
                  },
                ],
                studyBlocks: [],
                estimatedMinutes: 45,
                snoozedUntil: '',
                sentReminderKeys: [],
                completedAt: '',
                createdAt: now,
                updatedAt: now,
              });
              localStorage.setItem(LS_MOBILE_STATE, JSON.stringify(raw));
              window.dispatchEvent(new CustomEvent('masar:catalog-synced', { detail: { localUpload: true } }));
            }
          } catch {}
        } else if (navigator.onLine) {
          try {
            await fetch('/api/tasks', {
              method: 'POST',
              headers: apiHeaders(),
              body: JSON.stringify({
                courseId: courseId || '',
                title: cleanTitle,
                type: 'material',
                notes: `ملف محفوظ أوفلاين (${formatBytes(file.size)})`,
                sourceType: 'local_upload',
                sourceName: 'ملفاتي الأوفلاين',
                attachments: [
                  {
                    id: saved.id,
                    name: file.name,
                    originalUrl: serverFileUrl,
                    localFileId: serverFileId || saved.id,
                    mimeType: saved.mimeType,
                    sizeBytes: file.size,
                  },
                ],
              }),
            });
          } catch {}
        }
      }

      if (fileInput) fileInput.value = '';
      await refreshOfflineFiles();
      showToast(`تم حفظ "${file.name}" أوفلاين على جهازك (${formatBytes(file.size)})`);
    } catch (err) {
      showToast(`تعذر حفظ الملف: ${err && err.message ? err.message : 'خطأ غير متوقع'}`);
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function openOfflineFilePreview(fileId) {
    if (!window.MasarIDB) return;
    const rec = await window.MasarIDB.getFileBlob(fileId);
    if (!rec || !rec.blob) {
      showToast('الملف غير موجود في الذاكرة المحلية');
      return;
    }
    let dlg = document.getElementById('masarPdfPreviewDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'masarPdfPreviewDialog';
      document.body.appendChild(dlg);
      dlg.addEventListener('close', () => {
        if (state.previewObjectUrl) {
          URL.revokeObjectURL(state.previewObjectUrl);
          state.previewObjectUrl = '';
        }
      });
    }
    if (state.previewObjectUrl) {
      URL.revokeObjectURL(state.previewObjectUrl);
    }
    const inspected = await inspectSafeBlob(rec.blob);
    const objUrl = URL.createObjectURL(inspected.safeBlob);
    state.previewObjectUrl = objUrl;

    dlg.innerHTML = `
      <div class="mc-wrap">
        <div class="mc-head">
          <div class="mc-title-col">
            <h3>${esc(rec.name)}</h3>
            <p class="mc-sub">${esc(rec.courseName || 'ملف أوفلاين')} • ${formatBytes(rec.sizeBytes)} • يعمل بدون إنترنت</p>
          </div>
          <div class="mc-row-actions">
            <a class="mc-btn success" href="${objUrl}" download="${esc(rec.name)}">تحميل</a>
            <button type="button" class="mc-close" data-close-preview aria-label="إغلاق">×</button>
          </div>
        </div>
        <div class="mc-body">
          ${
            inspected.safeKind === 'image'
              ? `<img class="mc-preview-img" src="${objUrl}" alt="${esc(rec.name)}">`
              : inspected.safeKind === 'pdf'
                ? `<iframe class="mc-preview-frame" src="${objUrl}" title="${esc(rec.name)}"></iframe>`
                : `<div class="mc-meta" style="padding:28px;text-align:center;">لا يمكن معاينة هذا النوع من الملفات داخل المتصفح لأسباب أمنية — اضغط «تحميل» لفتحه على جهازك.</div>`
          }
        </div>
      </div>
    `;
    dlg.querySelector('[data-close-preview]')?.addEventListener('click', () => dlg.close());
    dlg.showModal();
  }

  async function fetchAdminStatus() {
    try {
      const resp = await fetch('/api/catalog/admin/status', {
        cache: 'no-cache',
        headers: apiHeaders(),
      });
      if (resp.ok) {
        const data = await resp.json();
        state.adminStatus = {
          checked: true,
          hasPasscode: Boolean(data.hasPasscode),
          hasUsername: Boolean(data.hasUsername),
          envManaged: Boolean(data.envManaged),
          unlocked: Boolean(data.unlocked),
        };
        if (state.adminStatus.unlocked) {
          await fetchOneDriveStatus();
        }
      }
    } catch {
      state.adminStatus.checked = true;
    }
  }

  async function fetchOneDriveStatus() {
    if (!state.adminToken || isMobileApp()) return;
    try {
      const resp = await fetch('/api/catalog/onedrive/status', {
        cache: 'no-cache',
        headers: apiHeaders(),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.status) {
          state.oneDrive = {
            ...data.status,
            folderPath: data.status.folderPath || data.savedPath || '',
          };
        }
      } else if (resp.status === 401 || resp.status === 403) {
        state.adminToken = '';
        state.adminStatus.unlocked = false;
      }
    } catch {}
  }

  async function handleOneDriveConfigSubmit(form) {
    const folderPath = String(form.querySelector('[name="folderPath"]')?.value || '').trim();
    const enabled = Boolean(form.querySelector('[name="enabled"]')?.checked);
    state.busyAction = true;
    renderDialog();
    try {
      const resp = await fetch('/api/catalog/onedrive/config', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ folderPath, enabled }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          state.adminToken = '';
          state.adminStatus.unlocked = false;
        }
        if (data.status) state.oneDrive = data.status;
        showToast(data.error || 'تعذر حفظ إعدادات OneDrive');
        return;
      }
      if (data.status) state.oneDrive = data.status;
      await loadCatalog(true);
      showToast(enabled ? 'تم تفعيل المراقبة التلقائية لمجلد OneDrive ✓' : 'تم إيقاف مراقبة OneDrive');
    } catch {
      showToast('تعذر الاتصال بالخادم');
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function handleOneDriveScanNow() {
    state.busyAction = true;
    renderDialog();
    try {
      const resp = await fetch('/api/catalog/onedrive/scan-now', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({}),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          state.adminToken = '';
          state.adminStatus.unlocked = false;
        }
        if (data.status) state.oneDrive = data.status;
        showToast(data.error || 'تعذر فحص مجلد OneDrive');
        return;
      }
      if (data.status) state.oneDrive = data.status;
      await loadCatalog(true);
      const st = data.status?.lastStats || {};
      showToast(`تم فحص ${st.filesScanned || 0} ملف (${st.coursesScanned || 0} مادة) · أضيف ${st.lecturesAdded || 0} محاضرة ✓`);
    } catch {
      showToast('تعذر الاتصال بالخادم');
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function handleAdminAuthSubmit(form, mode) {
    const username = String(form.querySelector('[name="username"]')?.value || '').trim();
    const passcode = String(form.querySelector('[name="passcode"]')?.value || '').trim();
    const minLen = mode === 'setup' ? 6 : 4;
    if (passcode.length < minLen) {
      state.adminError = mode === 'setup'
        ? 'كلمة مرور الأدمن الجديدة يجب أن تكون 6 أحرف/أرقام على الأقل.'
        : 'كلمة المرور يجب أن تكون 4 أحرف/أرقام على الأقل.';
      renderDialog();
      return;
    }
    state.busyAction = true;
    state.adminError = '';
    renderDialog();
    try {
      const endpoint = mode === 'setup' ? '/api/catalog/admin/setup' : '/api/catalog/admin/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ username, passcode }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        state.adminError = data.error || 'تعذر التحقق من بيانات الدخول';
        return;
      }
      state.adminToken = String(data.token || '');
      state.adminStatus = {
        checked: true,
        hasPasscode: true,
        hasUsername: Boolean(data.hasUsername),
        envManaged: state.adminStatus.envManaged,
        unlocked: true,
      };
      showToast(mode === 'setup' ? 'تم تعيين كلمة مرور الأدمن وتفعيل لوحة الإدارة ✓' : 'تم تسجيل دخول الأدمن بنجاح ✓');
      await Promise.all([loadCatalog(true), fetchLocalSources(), fetchOneDriveStatus()]);
    } catch {
      state.adminError = 'تعذر الاتصال بالخادم';
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function handleAdminAddCourse(form) {
    const code = String(form.querySelector('[name="code"]')?.value || '').trim();
    const name = String(form.querySelector('[name="name"]')?.value || '').trim();
    const instructor = String(form.querySelector('[name="instructor"]')?.value || '').trim();
    const scheduleSummary = String(form.querySelector('[name="scheduleSummary"]')?.value || '').trim();
    const color = String(form.querySelector('[name="color"]')?.value || '#7751ce').trim();
    if (!name) {
      showToast('أدخل اسم المادة أولاً');
      return;
    }
    state.busyAction = true;
    renderDialog();
    try {
      const resp = await fetch('/api/catalog/courses', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ code, name, instructor, scheduleSummary, color }),
      });
      const data = await resp.json();
      if (resp.status === 401 || resp.status === 403) {
        state.adminToken = '';
        state.adminStatus.unlocked = false;
        state.adminError = data.error || 'انتهت جلسة الأدمن — سجّل الدخول مجدداً.';
        return;
      }
      if (!resp.ok) {
        showToast(data.error || 'تعذر إضافة المادة');
        return;
      }
      await loadCatalog(true);
      if (data.course?.id) state.adminSelectedCourseId = data.course.id;
      showToast(`تم نشر "${name}" في الكتالوج (الإصدار v${data.catalogVersion})`);
    } catch {
      showToast('تأكد من الاتصال بالخادم لنشر تحديثات الكتالوج');
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function handleAdminAddMaterial(form) {
    const courseId = String(form.querySelector('[name="courseId"]')?.value || '').trim();
    const kind = String(form.querySelector('[name="kind"]')?.value || 'lecture').trim();
    const title = String(form.querySelector('[name="title"]')?.value || '').trim();
    const dueAt = String(form.querySelector('[name="dueAt"]')?.value || '').trim();
    const location = String(form.querySelector('[name="location"]')?.value || '').trim();
    const pdfUrl = String(form.querySelector('[name="pdfUrl"]')?.value || '').trim();
    const notes = String(form.querySelector('[name="notes"]')?.value || '').trim();
    const pdfInput = form.querySelector('[name="pdfFile"]');
    const pdfFile = pdfInput?.files?.[0] || null;

    if (!courseId || !title) {
      showToast('اختر المادة وأدخل عنوان المحاضرة أو الموعد');
      return;
    }
    state.busyAction = true;
    renderDialog();
    try {
      const payload = { kind, title, dueAt, location, notes };
      if (kind === 'lecture' && pdfFile) {
        payload.pdfFileName = pdfFile.name;
        payload.pdfBase64 = await fileToBase64(pdfFile);
      } else if (kind === 'lecture' && pdfUrl) {
        payload.pdfUrl = pdfUrl;
      }
      payload.generateSamplePdf = false;
      const resp = await fetch(`/api/catalog/courses/${encodeURIComponent(courseId)}/materials`, {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (resp.status === 401 || resp.status === 403) {
        state.adminToken = '';
        state.adminStatus.unlocked = false;
        state.adminError = data.error || 'انتهت جلسة الأدمن — سجّل الدخول مجدداً.';
        return;
      }
      if (!resp.ok) {
        showToast(data.error || 'تعذر إضافة المحتوى');
        return;
      }
      await loadCatalog(true);
      showToast(`تمت الإضافة وتحديث الكتالوج إلى الإصدار v${data.catalogVersion}`);
    } catch {
      showToast('تعذر الاتصال بالخادم');
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function handleAdminDeleteCourse(courseId) {
    state.busyAction = true;
    renderDialog();
    try {
      const resp = await fetch(`/api/catalog/courses/${encodeURIComponent(courseId)}/delete`, {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({}),
      });
      if (resp.status === 401 || resp.status === 403) {
        state.adminToken = '';
        state.adminStatus.unlocked = false;
        state.adminError = 'سجّل دخول الأدمن أولاً لحذف المواد.';
        return;
      }
      if (resp.ok) {
        state.enrolledIds.delete(courseId);
        await loadCatalog(true);
        showToast('تم حذف المادة من الكتالوج المركزي');
      }
    } catch {
      showToast('تعذر حذف المادة حالياً');
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function fetchLocalSources() {
    if (!state.adminStatus.unlocked || isMobileApp()) return;
    try {
      const resp = await fetch('/api/catalog/local-sources', {
        cache: 'no-cache',
        headers: apiHeaders(),
      });
      if (!resp.ok) {
        state.localSourcesError = 'تعذر تحميل موادك المحلية من الخادم — أعد تشغيل تطبيق مسار ثم اضغط تحديث.';
        return;
      }
      const data = await resp.json().catch(() => ({}));
      if (data && Array.isArray(data.courses)) {
        state.localSources = data.courses;
        state.localSourcesError = '';
      } else {
        state.localSourcesError = 'تعذر قراءة قائمة المواد المحلية من الخادم.';
      }
    } catch {
      state.localSourcesError = 'تعذر تحميل موادك المحلية من الخادم — أعد تشغيل تطبيق مسار ثم اضغط تحديث.';
    }
  }

  async function handlePublishFromLocal(publishedFlag) {
    const ids = Array.from(state.selectedLocalCourseIds);
    if (!ids.length) {
      showToast('اختر مادة واحدة على الأقل من موادك أولاً');
      return;
    }
    state.busyAction = true;
    renderDialog();
    try {
      const resp = await fetch('/api/catalog/publish-from-local', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          courseIds: ids,
          includeMaterials: Boolean(state.pubIncludeMaterials),
          includeSchedule: Boolean(state.pubIncludeSchedule),
          published: Boolean(publishedFlag),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 401 || resp.status === 403) {
        state.adminToken = '';
        state.adminStatus.unlocked = false;
        state.adminError = data.error || 'انتهت جلسة الأدمن — سجّل الدخول مجدداً.';
        return;
      }
      if (!resp.ok) {
        showToast(data.error || 'تعذر نشر المواد المحددة');
        return;
      }
      const st = data.stats || {};
      state.selectedLocalCourseIds.clear();
      await loadCatalog(true);
      await fetchLocalSources();
      window.dispatchEvent(new CustomEvent('masar:catalog-synced', { detail: { publishedFromLocal: true } }));
      showToast(
        publishedFlag
          ? `تم النشر لأصحابك ✓ (+${st.coursesCreated || 0} مواد، +${st.lecturesAdded || 0} محاضرات، +${st.scheduleAdded || 0} مواعيد)`
          : `تم الحفظ في الداتابيز فقط ✓ (+${st.coursesCreated || 0} مواد، +${st.lecturesAdded || 0} محاضرات، +${st.scheduleAdded || 0} مواعيد)`
      );
    } catch {
      showToast('تعذر الاتصال بالخادم');
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function handleToggleCourseVisibility(courseId, nextPublished) {
    if (!courseId) return;
    state.busyAction = true;
    renderDialog();
    try {
      const resp = await fetch(`/api/catalog/courses/${encodeURIComponent(courseId)}/visibility`, {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ published: Boolean(nextPublished) }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 401 || resp.status === 403) {
        state.adminToken = '';
        state.adminStatus.unlocked = false;
        state.adminError = data.error || 'انتهت جلسة الأدمن — سجّل الدخول مجدداً.';
        return;
      }
      if (!resp.ok) {
        showToast(data.error || 'تعذر تعديل حالة المادة');
        return;
      }
      await loadCatalog(true);
      await fetchLocalSources();
      showToast(nextPublished ? 'تم نشر المادة لأصحابك ✓' : 'تم إخفاء المادة — محفوظة في الداتابيز فقط');
    } catch {
      showToast('تعذر الاتصال بالخادم');
    } finally {
      state.busyAction = false;
      renderDialog();
    }
  }

  async function handleQuickToggleMine(courseId) {
    if (!courseId) return;
    if (state.enrolledIds.has(courseId)) state.enrolledIds.delete(courseId);
    else state.enrolledIds.add(courseId);
    await saveEnrollmentAndSync();
  }

  function renderPickerTab() {
    const q = state.search.trim().toLowerCase();
    const isAdmin = Boolean(state.adminStatus.unlocked);
    const courses = (state.catalog.courses || []).filter((c) => {
      if (!isAdmin && c.published === false) return false;
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.code || '').toLowerCase().includes(q) ||
        String(c.instructor || '').toLowerCase().includes(q)
      );
    });

    const onlineBadge = navigator.onLine
      ? `متصل • الكتالوج v${state.catalog.version || 1}`
      : `وضع أوفلاين (نسخة محفوظة v${state.catalog.version || 1})`;

    const cardsHtml = courses
      .map((c) => {
        const isEnrolled = state.enrolledIds.has(c.id);
        const lecCount = (c.lectures || []).length;
        const pdfFiles = (c.lectures || []).flatMap((l) => l.files || []);
        const cachedHere = pdfFiles.filter((f) => state.cachedFileIds.has(f.id)).length;
        const schedCount = (c.schedule || []).length;
        return `
          <div class="mc-card ${isEnrolled ? 'enrolled' : ''}" style="border-top: 3px solid ${esc(c.color || '#7751ce')}">
            <div class="mc-card-top">
              <div>
                <span class="mc-code">${esc(c.code || 'COURSE')}</span>
                ${c.published === false ? '<span class="mc-stat" style="margin-inline-start:6px;background:rgba(245,158,11,.18);color:#fbbf24;">مخفي عن أصحابك</span>' : ''}
                <h4 class="mc-cname">${esc(c.name)}</h4>
              </div>
              <label class="mc-check-lbl">
                <input type="checkbox" data-toggle-enroll="${esc(c.id)}" ${isEnrolled ? 'checked' : ''}>
                <span>${isEnrolled ? 'مسجّل' : 'اختر'}</span>
              </label>
            </div>
            <div class="mc-meta">
              ${c.instructor ? `<div>${esc(c.instructor)}</div>` : ''}
              ${c.scheduleSummary ? `<div>${esc(c.scheduleSummary)}</div>` : ''}
            </div>
            <div class="mc-stats">
              <span class="mc-stat">${lecCount} محاضرات</span>
              <span class="mc-stat">${pdfFiles.length} PDF${cachedHere > 0 ? ` (${cachedHere} أوفلاين)` : ''}</span>
              <span class="mc-stat">${schedCount} مواعيد</span>
              <span class="mc-stat">v${c.version || 1}</span>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="mc-status-bar">
        <span>${esc(onlineBadge)}${state.lastSyncMsg ? ` — ${esc(state.lastSyncMsg)}` : ''}</span>
        <button type="button" class="mc-btn" data-action="check-delta" ${state.busyAction ? 'disabled' : ''}>
          فحص التحديثات الآن
        </button>
      </div>
      <div class="mc-toolbar">
        <input class="mc-input mc-search" type="search" id="mcSearchInput" placeholder="ابحث باسم المادة أو الكود..." value="${esc(state.search)}">
        <div class="mc-row-actions">
          <button type="button" class="mc-btn" data-action="cache-all-pdfs" ${state.busyAction ? 'disabled' : ''}>
            حفظ ملفات PDF أوفلاين
          </button>
          <button type="button" class="mc-btn primary" data-action="save-enroll" ${state.busyAction ? 'disabled' : ''}>
            ${state.busyAction ? 'جارٍ المزامنة...' : `حفظ ومزامنة (${state.enrolledIds.size})`}
          </button>
        </div>
      </div>
      <div class="${cardsHtml || q ? 'mc-grid' : ''}">
        ${cardsHtml || (q
          ? '<div class="mc-meta">لا توجد مواد مطابقة للبحث.</div>'
          : `<div class="mc-section">
              <h4>لا توجد مواد منشورة في كتالوج هذا الخادم بعد</h4>
              <p class="mc-meta" style="margin:0">تقدر تضيف موادك الشخصية فوراً أو تنشر مواد في الكتالوج من لوحة الإدارة.</p>
              <div class="mc-row-actions" style="flex-wrap:wrap">
                <button type="button" class="mc-btn primary" data-action="open-personal-courses">+ إضافة مادة لحسابي الشخصي</button>
                ${!isMobileApp() && window.MasarAdminStudio ? '<button type="button" class="mc-btn" data-action="open-admin-studio-direct">فتح لوحة الإدارة المتكاملة (Admin Studio)</button>' : ''}
                ${!isMobileApp() ? '<button type="button" class="mc-btn" data-action="switch-admin-tab">تبويب إدارة الكتالوج</button>' : ''}
              </div>
            </div>`)}
      </div>
    `;
  }

  function renderOfflineFilesTab() {
    const courseOpts = [
      '<option value="">ملفات شخصية عامة</option>',
      ...(state.catalog.courses || []).map(
        (c) => `<option value="${esc(c.id)}">${esc(c.code)} — ${esc(c.name)}</option>`
      ),
    ].join('');

    const totalSize = state.offlineFiles.reduce((s, f) => s + (Number(f.sizeBytes) || 0), 0);
    const listHtml = state.offlineFiles.length
      ? state.offlineFiles
          .map(
            (f) => `
          <div class="mc-file-row">
            <div class="mc-file-info">
              <div class="mc-file-name">${esc(f.name)}</div>
              <div class="mc-file-sub">
                ${esc(f.courseName || 'ملف شخصي')} • ${formatBytes(f.sizeBytes)} • ${f.source === 'catalog' ? 'من الكتالوج (أوفلاين)' : 'رفع محلي من جهازك'}
              </div>
            </div>
            <div class="mc-row-actions">
              <button type="button" class="mc-btn success" data-preview-file="${esc(f.id)}">فتح أوفلاين</button>
              <button type="button" class="mc-btn danger" data-delete-file="${esc(f.id)}">حذف</button>
            </div>
          </div>
        `
          )
          .join('')
      : '<div class="mc-meta">لا توجد ملفات محفوظة أوفلاين بعد. ارفع ملف PDF من موبايلك أو اضغط "حفظ ملفات PDF أوفلاين" في تبويب اختيار المواد.</div>';

    return `
      <div class="mc-section">
        <h4>رفع ملف PDF أو صورة مباشرة من الموبايل (حفظ أوفلاين في IndexedDB)</h4>
        <div class="mc-form-grid">
          <div class="mc-field">
            <label for="mcUploadCourse">المادة المرتبطة</label>
            <select id="mcUploadCourse" class="mc-select">${courseOpts}</select>
          </div>
          <div class="mc-field">
            <label for="mcUploadFile">اختر ملف PDF أو صورة</label>
            <input id="mcUploadFile" class="mc-input" type="file" accept=".pdf,image/*">
          </div>
        </div>
        <div class="mc-toolbar">
          <label class="mc-check-lbl">
            <input id="mcUploadAddTask" type="checkbox" checked>
            <span>إضافة الملف تلقائياً كمحتوى دراسي داخل مسار</span>
          </label>
          <button type="button" class="mc-btn primary" data-action="upload-local-file" ${state.busyAction ? 'disabled' : ''}>
            ${state.busyAction ? 'جارٍ الحفظ...' : 'حفظ الملف أوفلاين'}
          </button>
        </div>
      </div>

      <div class="mc-section">
        <div class="mc-toolbar">
          <h4>مكتبة الملفات المحفوظة على جهازك (${state.offlineFiles.length} ملف • ${formatBytes(totalSize)})</h4>
        </div>
        ${listHtml}
      </div>
    `;
  }

  function renderAdminTab() {
    if (!state.adminStatus.unlocked) {
      const isSetup = !state.adminStatus.hasPasscode;
      return `
        <form class="mc-lock-box" id="mcAdminAuthForm" data-auth-mode="${isSetup ? 'setup' : 'login'}">
          <h4>${isSetup ? 'إعداد كلمة مرور الأدمن لأول مرة' : 'لوحة الأدمن محمية بكلمة مرور'}</h4>
          <p class="mc-meta">
            ${
              isSetup
                ? 'قم بتعيين كلمة مرور خاصة بك الآن لحماية الكتالوج المركزي ومنع أي طالب من التعديل أو الحذف. ستستخدم نفس كلمة المرور أيضاً في إضافة المتصفح لنشر المحاضرات.'
                : 'أدخل كلمة مرور الأدمن لفتح إدارة الكتالوج المركزي ونشر المحاضرات للطلاب.'
            }
          </p>
          ${state.adminError ? `<div class="mc-err-msg">${esc(state.adminError)}</div>` : ''}
          ${(isSetup || state.adminStatus.hasUsername) ? `
          <div class="mc-field">
            <label for="mcAdminUserInput">${isSetup ? 'اسم المستخدم (اختياري)' : 'اسم المستخدم'}</label>
            <input id="mcAdminUserInput" class="mc-input" type="text" name="username" ${isSetup ? '' : 'required'} autocomplete="username" dir="ltr" placeholder="admin_user">
          </div>` : ''}
          <div class="mc-field">
            <label for="mcAdminPassInput">${isSetup ? 'اختر كلمة مرور الأدمن (12 حرفاً/رقماً على الأقل)' : 'كلمة مرور الأدمن'}</label>
            <input id="mcAdminPassInput" class="mc-input" type="password" name="passcode" required minlength="${isSetup ? 12 : 1}" autocomplete="current-password" placeholder="••••••••••••">
          </div>
          <button type="submit" class="mc-btn primary" ${state.busyAction ? 'disabled' : ''}>
            ${state.busyAction ? 'جارٍ التحقق...' : (isSetup ? 'حفظ كلمة المرور وتفعيل الإدارة' : 'فتح وضع الأدمن')}
          </button>
        </form>
      `;
    }

    const courses = state.catalog.courses || [];
    const pubCount = courses.filter((c) => c.published !== false).length;
    const draftCount = courses.length - pubCount;
    const filteredCourses = courses.filter((c) => {
      if (state.adminFilter === 'published') return c.published !== false;
      if (state.adminFilter === 'draft') return c.published === false;
      return true;
    });
    const selectedId = state.adminSelectedCourseId || courses[0]?.id || '';
    const courseOptions = courses
      .map((c) => `<option value="${esc(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${esc(c.code)} — ${esc(c.name)} (v${c.version || 1})</option>`)
      .join('');

    const localSourcesHtml = !isMobileApp()
      ? (() => {
          const ls = state.localSources || [];
          const selCount = state.selectedLocalCourseIds.size;
          const rows = ls.length
            ? ls.map((sc) => {
                const checked = state.selectedLocalCourseIds.has(sc.id);
                const statusTag = sc.alreadyInCatalog
                  ? (sc.catalogPublished
                      ? '<span class="mc-stat" style="background:rgba(16,185,129,.18);color:#34d399;">منشورة لأصحابك</span>'
                      : '<span class="mc-stat" style="background:rgba(245,158,11,.18);color:#fbbf24;">في الداتابيز فقط</span>')
                  : '<span class="mc-stat">غير منشورة بعد</span>';
                return `
                  <label class="mc-file-row" style="cursor:pointer;">
                    <div class="mc-row-actions" style="flex:1;min-width:0;">
                      <input type="checkbox" data-local-src-toggle="${esc(sc.id)}" ${checked ? 'checked' : ''}>
                      <div class="mc-file-info">
                        <div class="mc-file-name">${esc(sc.code ? sc.code + ' — ' : '')}${esc(sc.name)}</div>
                        <div class="mc-file-sub">${sc.materialsCount || 0} محتوى • ${sc.pdfsCount || 0} PDF • ${sc.scheduleCount || 0} مواعيد</div>
                      </div>
                    </div>
                    ${statusTag}
                  </label>
                `;
              }).join('')
            : '<div class="mc-meta">لا توجد مواد محلية في مخططك بعد — اسحبها من إضافة Teams أو أضفها داخل مسار لتظهر هنا بنقرة واحدة.</div>';

          return `
            <div class="mc-section">
              <div class="mc-toolbar">
                <h4>نشر من موادي الحالية (بدون كتابة يدوية)</h4>
                <div class="mc-row-actions">
                  <button type="button" class="mc-btn" data-action="refresh-local-sources">تحديث</button>
                  <button type="button" class="mc-btn" data-action="local-select-all">تحديد الكل</button>
                  <button type="button" class="mc-btn" data-action="local-select-none">إلغاء الكل</button>
                </div>
              </div>
              ${state.localSourcesError ? `<div class="mc-err-msg" style="margin-bottom:10px;">${esc(state.localSourcesError)}</div>` : ''}
              <div class="mc-row-actions" style="margin-bottom:10px;flex-wrap:wrap;">
                <label class="mc-check-lbl">
                  <input type="checkbox" id="mcPubIncMaterials" ${state.pubIncludeMaterials ? 'checked' : ''}>
                  <span>المحاضرات وملفات PDF</span>
                </label>
                <label class="mc-check-lbl">
                  <input type="checkbox" id="mcPubIncSchedule" ${state.pubIncludeSchedule ? 'checked' : ''}>
                  <span>الامتحانات والمواعيد</span>
                </label>
              </div>
              ${rows}
              <div class="mc-toolbar" style="margin-top:10px;">
                <span class="mc-meta">اختار المواد التي تريد تجميعها في الداتابيز أو نشرها لأصحابك مباشرةً.</span>
                <div class="mc-row-actions">
                  <button type="button" class="mc-btn" data-action="publish-local-draft" ${state.busyAction || !selCount ? 'disabled' : ''}>
                    حفظ في الداتابيز فقط (${selCount})
                  </button>
                  <button type="button" class="mc-btn success" data-action="publish-local-live" ${state.busyAction || !selCount ? 'disabled' : ''}>
                    نشر لأصحابي (${selCount})
                  </button>
                </div>
              </div>
            </div>
          `;
        })()
      : '';

    const existingList = filteredCourses.length
      ? filteredCourses
          .map((c) => {
            const isPub = c.published !== false;
            const isMine = state.enrolledIds.has(c.id);
            return `
              <div class="mc-file-row" style="flex-wrap:wrap;gap:8px;">
                <div class="mc-file-info">
                  <div class="mc-file-name">
                    ${esc(c.code)} — ${esc(c.name)}
                    <span class="mc-stat" style="margin-inline-start:6px;background:${isPub ? 'rgba(16,185,129,.18)' : 'rgba(245,158,11,.18)'};color:${isPub ? '#34d399' : '#fbbf24'};">
                      ${isPub ? 'منشورة لأصحابك' : 'في الداتابيز فقط'}
                    </span>
                    ${isMine ? '<span class="mc-stat" style="margin-inline-start:4px;background:rgba(119,81,206,.24);color:#c4b5fd;">عندي ✓</span>' : ''}
                  </div>
                  <div class="mc-file-sub">
                    الإصدار v${c.version || 1} • ${(c.lectures || []).length} محاضرات • ${(c.lectures || []).reduce((a, l) => a + (l.files || []).length, 0)} ملفات PDF • ${(c.schedule || []).length} مواعيد
                  </div>
                </div>
                <div class="mc-row-actions">
                  <button type="button" class="mc-btn ${isMine ? 'primary' : ''}" data-admin-toggle-mine="${esc(c.id)}" ${state.busyAction ? 'disabled' : ''}>
                    ${isMine ? 'عندي ✓' : '+ أضف عندي'}
                  </button>
                  <button type="button" class="mc-btn ${isPub ? '' : 'success'}" data-admin-toggle-vis="${esc(c.id)}" data-next-pub="${isPub ? '0' : '1'}" ${state.busyAction ? 'disabled' : ''}>
                    ${isPub ? 'إخفاء عن أصحابي' : 'نشر لأصحابي'}
                  </button>
                  <button type="button" class="mc-btn danger" data-admin-del="${esc(c.id)}" ${state.busyAction ? 'disabled' : ''}>حذف</button>
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="mc-meta">لا توجد مواد في هذا القسم حالياً.</div>';

    const od = state.oneDrive || {};
    const odStats = od.lastStats || {};
    const odBadge = od.watching
      ? `مراقبة تلقائية نشطة ✓ (${Number(odStats.coursesScanned) || 0} مادة · ${Number(odStats.filesScanned) || 0} ملف)`
      : 'غير مفعّلة حالياً';
    const oneDriveHtml = !isMobileApp()
      ? `
      <form class="mc-section" id="mcAdminOneDriveForm">
        <h4>مزامنة مجلد OneDrive التلقائية (أمان 100% — بدون أخطاء CORS)</h4>
        <p class="mc-meta" style="margin-bottom:10px">اضغط <strong>Add shortcut to OneDrive</strong> مرة واحدة داخل Teams، ثم ضع مسار المجلد المحلي هنا — أي محاضرة أو PDF ينزل على جهازك يُرفع للكتالوج تلقائياً.</p>
        <div class="mc-form-grid">
          <div class="mc-field" style="grid-column:1 / -1">
            <label>مسار مجلد المواد المتزامن على جهازك (OneDrive Local Folder)</label>
            <input class="mc-input" name="folderPath" dir="ltr" value="${esc(od.folderPath || '')}" placeholder="C:\\Users\\Student\\OneDrive\\Teams">
          </div>
        </div>
        <div class="mc-toolbar" style="margin-top:8px;flex-wrap:wrap;gap:8px">
          <label class="mc-check-lbl">
            <input type="checkbox" name="enabled" ${od.enabled ? 'checked' : ''}>
            <span>تفعيل المراقبة التلقائية في الخلفية (${esc(odBadge)})</span>
          </label>
          <div class="mc-row-actions">
            <button type="button" class="mc-btn" data-action="onedrive-scan" ${state.busyAction || !od.folderPath ? 'disabled' : ''}>فحص فوري الآن</button>
            <button type="submit" class="mc-btn success" ${state.busyAction ? 'disabled' : ''}>حفظ إعدادات المراقبة</button>
          </div>
        </div>
        ${od.lastError ? `<div class="mc-err-msg" style="margin-top:8px">${esc(od.lastError)}</div>` : ''}
      </form>
      `
      : '';

    return `
      <div class="mc-status-bar">
        <span>وضع الأدمن مفعّل (v${state.catalog.version || 1}) — تحكّم كامل فيما يظهر «عندي» وما يظهر «لأصحابي».</span>
        <div class="mc-row-actions">
          ${!isMobileApp() ? `<button type="button" class="mc-btn success" data-action="mirror-drive" ${state.busyAction ? 'disabled' : ''}>رفع ملفات PDF إلى Google Drive (للموبايل)</button>` : ''}
          ${window.MasarAdminStudio ? '<button type="button" class="mc-btn primary" data-action="open-admin-studio">لوحة الإدارة المتكاملة</button>' : ''}
          <button type="button" class="mc-btn" data-action="admin-lock">قفل الأدمن</button>
        </div>
      </div>

      ${localSourcesHtml}

      ${oneDriveHtml}

      <div class="mc-section">
        <div class="mc-toolbar">
          <h4>كل المواد في الداتابيز (${courses.length}) — عندي / لأصحابي</h4>
          <div class="mc-row-actions">
            <button type="button" class="mc-btn ${state.adminFilter === 'all' ? 'primary' : ''}" data-admin-filter="all">الكل (${courses.length})</button>
            <button type="button" class="mc-btn ${state.adminFilter === 'published' ? 'primary' : ''}" data-admin-filter="published">منشور لأصحابي (${pubCount})</button>
            <button type="button" class="mc-btn ${state.adminFilter === 'draft' ? 'primary' : ''}" data-admin-filter="draft">في الداتابيز فقط (${draftCount})</button>
          </div>
        </div>
        ${existingList}
      </div>

      <details class="mc-section">
        <summary style="cursor:pointer;font-weight:700;padding:4px 0;">إضافة يدوية (مادة / محاضرة / موعد)</summary>
        <form id="mcAdminMaterialForm" style="margin-top:12px;">
          <h4>إضافة محاضرة (مع PDF أو رابط خارجي) أو موعد امتحان</h4>
          <div class="mc-form-grid">
            <div class="mc-field">
              <label>المادة</label>
              <select class="mc-select" name="courseId">${courseOptions}</select>
          </div>
          <div class="mc-field">
            <label>النوع</label>
            <select class="mc-select" name="kind">
              <option value="lecture">محاضرة + PDF</option>
              <option value="exam">امتحان</option>
              <option value="quiz">كويز</option>
              <option value="assignment">تكليف / شيت</option>
              <option value="project">مشروع</option>
            </select>
          </div>
          <div class="mc-field">
            <label>العنوان</label>
            <input class="mc-input" name="title" required placeholder="مثال: المحاضرة 4 — Deadlocks">
          </div>
          <div class="mc-field">
            <label>الموعد (للامتحانات والتكليفات)</label>
            <input class="mc-input" name="dueAt" type="datetime-local">
          </div>
          <div class="mc-field">
            <label>المكان / القاعة</label>
            <input class="mc-input" name="location" placeholder="مثال: مدرج 3">
          </div>
          <div class="mc-field">
            <label>إرفاق ملف PDF مباشر (اختياري)</label>
            <input class="mc-input" name="pdfFile" type="file" accept=".pdf">
          </div>
        </div>
        <div class="mc-form-grid">
          <div class="mc-field">
            <label>أو رابط PDF خارجي (Cloudflare R2 / Firebase Storage / Drive)</label>
            <input class="mc-input" name="pdfUrl" type="url" dir="ltr" placeholder="https://pub-xxxx.r2.dev/CS301/Lecture4.pdf">
          </div>
          <div class="mc-field">
            <label>ملاحظات مختصرة</label>
            <input class="mc-input" name="notes" placeholder="موضوعات المحاضرة أو تعليمات الامتحان...">
          </div>
        </div>
        <div class="mc-toolbar">
          <span class="mc-meta">للملفات الكبيرة، ارفعها على Cloudflare R2 وضع الرابط المباشر هنا لتوفير المساحة.</span>
          <button type="submit" class="mc-btn primary" ${state.busyAction ? 'disabled' : ''}>نشر التحديث للطلاب</button>
        </div>
      </form>

      <form class="mc-section" id="mcAdminCourseForm">
        <h4>إضافة مادة جديدة للكتالوج المركزي</h4>
        <div class="mc-form-grid">
          <div class="mc-field">
            <label>كود المادة</label>
            <input class="mc-input" name="code" placeholder="CS360">
          </div>
          <div class="mc-field">
            <label>اسم المادة</label>
            <input class="mc-input" name="name" required placeholder="أمن المعلومات">
          </div>
          <div class="mc-field">
            <label>دكتور المادة</label>
            <input class="mc-input" name="instructor" placeholder="د. وليد حسن">
          </div>
          <div class="mc-field">
            <label>مواعيد الجدول</label>
            <input class="mc-input" name="scheduleSummary" placeholder="الأربعاء 10:00 ص (مدرج 2)">
          </div>
          <div class="mc-field">
            <label>اللون</label>
            <input class="mc-input" name="color" type="color" value="#14b8a6" style="height:40px;padding:4px">
          </div>
        </div>
        <div class="mc-toolbar">
          <span></span>
          <button type="submit" class="mc-btn success" ${state.busyAction ? 'disabled' : ''}>إضافة المادة للكتالوج</button>
        </div>
      </form>
      </details>
    `;
  }

  function ensureDialog() {
    let dlg = document.getElementById('masarCatalogDialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'masarCatalogDialog';
      dlg.setAttribute('aria-labelledby', 'mcDialogTitle');
      document.body.appendChild(dlg);
    }
    return dlg;
  }

  function renderDialog() {
    const dlg = ensureDialog();
    const noAdmin = hideAdminTab();
    if (noAdmin && state.tab === 'admin') state.tab = 'picker';
    const content =
      state.tab === 'picker'
        ? renderPickerTab()
        : state.tab === 'offline'
          ? renderOfflineFilesTab()
          : renderAdminTab();

    dlg.innerHTML = `
      <div class="mc-wrap">
        <div class="mc-head">
          <div class="mc-title-col">
            <h3 id="mcDialogTitle">كتالوج المواد والملفات الأوفلاين</h3>
            <p class="mc-sub">اختر موادك للمزامنة التلقائية دون فقدان تقدمك الشخصي، واحفظ ملفات PDF على جهازك لتعمل بدون إنترنت.</p>
          </div>
          <button type="button" class="mc-close" data-close-dialog aria-label="إغلاق">×</button>
        </div>
        <div class="mc-tabs" role="tablist">
          <button type="button" role="tab" class="mc-tab ${state.tab === 'picker' ? 'active' : ''}" data-tab="picker">اختيار موادك (${state.enrolledIds.size})</button>
          <button type="button" role="tab" class="mc-tab ${state.tab === 'offline' ? 'active' : ''}" data-tab="offline">ملفاتي الأوفلاين (${state.offlineFiles.length})</button>
          ${noAdmin ? '' : `<button type="button" role="tab" class="mc-tab ${state.tab === 'admin' ? 'active' : ''}" data-tab="admin">إدارة (Admin)</button>`}
        </div>
        <div class="mc-body">
          ${content}
        </div>
        <div class="mc-footer">
          <span class="mc-meta">آخر مزامنة: ${state.lastSyncAt ? esc(new Date(state.lastSyncAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })) : 'جاهز أوفلاين'}</span>
          <div class="mc-row-actions">
            <button type="button" class="mc-btn" data-action="reload-app">تحديث الشاشة</button>
            <button type="button" class="mc-btn" data-close-dialog>إغلاق</button>
          </div>
        </div>
      </div>
    `;

    // Wire interactions cleanly
    dlg.querySelectorAll('[data-close-dialog]').forEach((b) => b.addEventListener('click', () => dlg.close()));
    dlg.querySelectorAll('[data-tab]').forEach((b) =>
      b.addEventListener('click', async () => {
        state.tab = b.getAttribute('data-tab') || 'picker';
        if (state.tab === 'admin') {
          await fetchAdminStatus();
          if (state.adminStatus.unlocked) {
            await Promise.all([loadCatalog(true), fetchLocalSources(), fetchOneDriveStatus()]);
          }
        }
        renderDialog();
      })
    );
    dlg.querySelector('#mcAdminAuthForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const mode = e.currentTarget.getAttribute('data-auth-mode') || 'login';
      handleAdminAuthSubmit(e.currentTarget, mode);
    });
    dlg.querySelector('[data-action="open-admin-studio"]')?.addEventListener('click', () => {
      const tok = state.adminToken || '';
      closeModal();
      if (window.MasarAdminStudio && typeof window.MasarAdminStudio.open === 'function') {
        window.MasarAdminStudio.open({ adminToken: tok });
      }
    });
    dlg.querySelector('[data-action="mirror-drive"]')?.addEventListener('click', async () => {
      state.busyAction = true;
      renderDialog();
      try {
        const resp = await fetch('/api/catalog/mirror-drive', { method: 'POST', headers: apiHeaders(), body: '{}' });
        const data = await resp.json().catch(() => ({}));
        if (data.needsAuth && data.authUrl) {
          window.open(data.authUrl, '_blank', 'width=520,height=660,noopener,noreferrer');
          showToast('أكمل تأكيد صلاحية Google Drive في النافذة المفتوحة لرفع ملفات PDF...');
          return;
        }
        if (data.driveApiDisabled) {
          showToast(data.error || 'فعّل Google Drive API في Google Cloud Console أولاً');
          return;
        }
        await loadCatalog(true);
        const up = Number(data.uploaded || 0);
        const re = Number(data.reused || 0);
        const fl = Number(data.failed || 0);
        if (up || re) {
          showToast(`تم رفع ${up} ملف وربط ${re} ملف موجود على Google Drive${fl ? ` (فشل ${fl})` : ''} ✓`);
        } else if (fl) {
          showToast((data.errors && data.errors[0]) || `تعذر رفع ${fl} ملف`);
        } else if (!resp.ok) {
          showToast(data.error || 'تعذر رفع الملفات إلى Google Drive');
        } else {
          showToast('كل ملفات الكتالوج المنشورة جاهزة بالفعل بروابط سحابية ✓');
        }
      } catch {
        showToast('تعذر الاتصال بالخادم');
      } finally {
        state.busyAction = false;
        renderDialog();
      }
    });
    dlg.querySelector('[data-action="admin-lock"]')?.addEventListener('click', () => {
      state.adminToken = '';
      state.adminStatus.unlocked = false;
      state.adminError = '';
      renderDialog();
      showToast('تم قفل وضع الأدمن');
    });
    const searchEl = dlg.querySelector('#mcSearchInput');
    if (searchEl) {
      searchEl.addEventListener('input', (e) => {
        state.search = e.target.value || '';
        const gridEl = dlg.querySelector('.mc-grid');
        if (gridEl) {
          const tmp = document.createElement('div');
          tmp.innerHTML = renderPickerTab();
          const nextGrid = tmp.querySelector('.mc-grid');
          if (nextGrid) {
            gridEl.innerHTML = nextGrid.innerHTML;
            gridEl.querySelectorAll('[data-toggle-enroll]').forEach((cb) =>
              cb.addEventListener('change', () => {
                const cid = cb.getAttribute('data-toggle-enroll');
                if (!cid) return;
                if (cb.checked) state.enrolledIds.add(cid);
                else state.enrolledIds.delete(cid);
                renderDialog();
              })
            );
          }
        }
      });
    }
    dlg.querySelectorAll('[data-toggle-enroll]').forEach((cb) =>
      cb.addEventListener('change', () => {
        const cid = cb.getAttribute('data-toggle-enroll');
        if (!cid) return;
        if (cb.checked) state.enrolledIds.add(cid);
        else state.enrolledIds.delete(cid);
        renderDialog();
      })
    );
    dlg.querySelector('[data-action="save-enroll"]')?.addEventListener('click', () => saveEnrollmentAndSync());
    dlg.querySelector('[data-action="open-personal-courses"]')?.addEventListener('click', () => {
      closeModal();
      window.dispatchEvent(new CustomEvent('masar:open-courses'));
    });
    dlg.querySelector('[data-action="open-admin-studio-direct"]')?.addEventListener('click', () => {
      const tok = state.adminToken || '';
      closeModal();
      if (window.MasarAdminStudio && typeof window.MasarAdminStudio.open === 'function') {
        window.MasarAdminStudio.open({ adminToken: tok });
      }
    });
    dlg.querySelector('[data-action="switch-admin-tab"]')?.addEventListener('click', () => {
      state.tab = 'admin';
      renderDialog();
    });
    dlg.querySelector('[data-action="check-delta"]')?.addEventListener('click', async () => {
      if (isMobileApp()) {
        if (window.MasarMobileCloud && typeof window.MasarMobileCloud.pullPublicCatalog === 'function') {
          try { await window.MasarMobileCloud.pullPublicCatalog({ forceServer: true }); } catch {}
        }
      } else {
        try {
          await fetch('/api/catalog/sync-public', { method: 'POST', headers: apiHeaders(), body: '{}' });
        } catch {}
      }
      await runAutoDeltaSync(false);
      await loadCatalog(true);
      renderDialog();
      showToast(`الكتالوج محدّث (الإصدار v${state.catalog.version})`);
    });
    dlg.querySelector('[data-action="cache-all-pdfs"]')?.addEventListener('click', async () => {
      state.busyAction = true;
      renderDialog();
      const target = state.catalog.courses.filter((c) => state.enrolledIds.has(c.id));
      const res = await cacheCoursePdfsOffline(target.length ? target : state.catalog.courses);
      state.busyAction = false;
      renderDialog();
      showToast(`تم حفظ ${res.saved} ملفات PDF أوفلاين في ذاكرة الجهاز`);
    });
    dlg.querySelector('[data-action="upload-local-file"]')?.addEventListener('click', () => {
      handleLocalFileUpload(
        dlg.querySelector('#mcUploadFile'),
        dlg.querySelector('#mcUploadCourse'),
        dlg.querySelector('#mcUploadAddTask')
      );
    });
    dlg.querySelectorAll('[data-preview-file]').forEach((b) =>
      b.addEventListener('click', () => openOfflineFilePreview(b.getAttribute('data-preview-file')))
    );
    dlg.querySelectorAll('[data-delete-file]').forEach((b) =>
      b.addEventListener('click', async () => {
        const fid = b.getAttribute('data-delete-file');
        if (fid && window.MasarIDB) {
          await window.MasarIDB.deleteFileBlob(fid);
          await refreshOfflineFiles();
          renderDialog();
          showToast('تم حذف الملف من الذاكرة المحلية');
        }
      })
    );
    dlg.querySelector('#mcAdminOneDriveForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      handleOneDriveConfigSubmit(e.currentTarget);
    });
    dlg.querySelector('[data-action="onedrive-scan"]')?.addEventListener('click', () => {
      handleOneDriveScanNow();
    });
    dlg.querySelector('#mcAdminCourseForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      handleAdminAddCourse(e.currentTarget);
    });
    dlg.querySelector('#mcAdminMaterialForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      handleAdminAddMaterial(e.currentTarget);
    });
    dlg.querySelectorAll('[data-admin-del]').forEach((b) =>
      b.addEventListener('click', () => handleAdminDeleteCourse(b.getAttribute('data-admin-del')))
    );
    dlg.querySelectorAll('[data-local-src-toggle]').forEach((cb) =>
      cb.addEventListener('change', () => {
        const cid = cb.getAttribute('data-local-src-toggle');
        if (!cid) return;
        if (cb.checked) state.selectedLocalCourseIds.add(cid);
        else state.selectedLocalCourseIds.delete(cid);
        renderDialog();
      })
    );
    dlg.querySelector('[data-action="refresh-local-sources"]')?.addEventListener('click', async () => {
      await Promise.all([loadCatalog(true), fetchLocalSources()]);
      renderDialog();
    });
    dlg.querySelector('[data-action="local-select-all"]')?.addEventListener('click', () => {
      state.selectedLocalCourseIds = new Set((state.localSources || []).map((c) => c.id));
      renderDialog();
    });
    dlg.querySelector('[data-action="local-select-none"]')?.addEventListener('click', () => {
      state.selectedLocalCourseIds.clear();
      renderDialog();
    });
    dlg.querySelector('#mcPubIncMaterials')?.addEventListener('change', (e) => {
      state.pubIncludeMaterials = Boolean(e.target.checked);
    });
    dlg.querySelector('#mcPubIncSchedule')?.addEventListener('change', (e) => {
      state.pubIncludeSchedule = Boolean(e.target.checked);
    });
    dlg.querySelector('[data-action="publish-local-live"]')?.addEventListener('click', () => handlePublishFromLocal(true));
    dlg.querySelector('[data-action="publish-local-draft"]')?.addEventListener('click', () => handlePublishFromLocal(false));
    dlg.querySelectorAll('[data-admin-filter]').forEach((b) =>
      b.addEventListener('click', () => {
        state.adminFilter = b.getAttribute('data-admin-filter') || 'all';
        renderDialog();
      })
    );
    dlg.querySelectorAll('[data-admin-toggle-vis]').forEach((b) =>
      b.addEventListener('click', () =>
        handleToggleCourseVisibility(b.getAttribute('data-admin-toggle-vis'), b.getAttribute('data-next-pub') === '1')
      )
    );
    dlg.querySelectorAll('[data-admin-toggle-mine]').forEach((b) =>
      b.addEventListener('click', () => handleQuickToggleMine(b.getAttribute('data-admin-toggle-mine')))
    );
    dlg.querySelector('[data-action="reload-app"]')?.addEventListener('click', () => location.reload());
  }

  async function openCatalogDialog(initialTab) {
    if (initialTab) state.tab = initialTab;
    if (hideAdminTab() && state.tab === 'admin') state.tab = 'picker';
    const dlg = ensureDialog();
    renderDialog();
    if (!dlg.open) dlg.showModal();
    if (isMobileApp() && navigator.onLine && window.MasarMobileCloud && typeof window.MasarMobileCloud.pullPublicCatalog === 'function') {
      try { await window.MasarMobileCloud.pullPublicCatalog({ forceServer: true }); } catch {}
    }
    await loadCatalog(false);
    if (!isMobileApp() && state.adminStatus.unlocked) {
      await Promise.all([fetchLocalSources(), fetchOneDriveStatus()]);
    }
    renderDialog();
  }

  function updateTriggerDot() {
    const dot = document.querySelector('#masarCatalogBtn .msr-cat-dot');
    if (dot) {
      dot.classList.toggle('offline', !navigator.onLine);
    }
  }

  function mountTriggerButton() {
    const bar = document.getElementById('bar');
    if (!bar) return;
    const tools = bar.querySelector('.tools');
    if (!tools) return;
    if (tools.querySelector('#masarCatalogBtn')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'masarCatalogBtn';
    btn.className = 'msr-cat-trigger';
    btn.title = 'كتالوج المواد والملفات الأوفلاين';
    btn.setAttribute('aria-label', 'كتالوج المواد والملفات الأوفلاين');
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path>
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>
      </svg>
      <span class="msr-cat-lbl">الكتالوج</span>
      <span class="msr-cat-dot ${navigator.onLine ? '' : 'offline'}"></span>
    `;
    btn.addEventListener('click', () => openCatalogDialog());
    tools.insertBefore(btn, tools.firstChild);
  }

  async function triggerPwaInstall() {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      try {
        await state.deferredInstallPrompt.userChoice;
      } catch {}
      state.deferredInstallPrompt = null;
      return;
    }
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    showToast(
      isIos
        ? 'للتثبيت على آيفون: اضغط زر المشاركة (Share) ثم «إضافة إلى الشاشة الرئيسية».'
        : 'للتثبيت: اضغط قائمة المتصفح (⋮) ثم «تثبيت التطبيق / Add to Home Screen».'
    );
  }

  async function maybeMountMobileOnboardingBanner() {
    if (!isMobileApp()) return;
    if (document.getElementById('masarStudentOnboarding')) return;
    if (window.MasarIDB) {
      const done = await window.MasarIDB.getKV('masar_student_onboarded_v1', false);
      if (done) return;
    }
    const main = document.getElementById('main');
    if (!main) return;
    const banner = document.createElement('section');
    banner.id = 'masarStudentOnboarding';
    banner.className = 'mc-onboard-banner';
    banner.innerHTML = `
      <div>
        <strong>ابدأ في 10 ثواني — اختار موادك من الكتالوج</strong>
        <span>حدد المواد المسجّل فيها ليتنزل جدولك ومحاضراتك وملفات الـ PDF أوفلاين على موبايلك تلقائياً.</span>
      </div>
      <div class="mc-row-actions">
        <button type="button" class="mc-btn primary" data-ob-pick>اختار موادك الآن</button>
        <button type="button" class="mc-btn success" data-ob-install>تثبيت التطبيق</button>
        <button type="button" class="mc-btn" data-ob-dismiss>إخفاء</button>
      </div>
    `;
    banner.querySelector('[data-ob-pick]')?.addEventListener('click', async () => {
      if (window.MasarIDB) await window.MasarIDB.setKV('masar_student_onboarded_v1', true);
      banner.remove();
      openCatalogDialog('picker');
    });
    banner.querySelector('[data-ob-install]')?.addEventListener('click', () => triggerPwaInstall());
    banner.querySelector('[data-ob-dismiss]')?.addEventListener('click', async () => {
      if (window.MasarIDB) await window.MasarIDB.setKV('masar_student_onboarded_v1', true);
      banner.remove();
    });
    main.insertBefore(banner, main.firstChild);
  }

  function init() {
    injectStyles();
    mountTriggerButton();

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
    });

    const bar = document.getElementById('bar');
    if (bar && typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => mountTriggerButton());
      obs.observe(bar, { childList: true, subtree: true });
    }

    // Boot load & automatic background delta sync
    setTimeout(async () => {
      await loadCatalog(false);
      await fetchAdminStatus();
      await runAutoDeltaSync(true);
      await maybeMountMobileOnboardingBanner();
    }, 900);

    window.addEventListener('online', () => {
      updateTriggerDot();
      runAutoDeltaSync(false);
    });
    window.addEventListener('offline', () => {
      updateTriggerDot();
      showToast('تم التحويل لوضع الأوفلاين — بياناتك وملفاتك المحفوظة متاحة');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        runAutoDeltaSync(true);
      }
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data && ev.data.type === 'MASAR_RUN_OFFLINE_SYNC') {
          runAutoDeltaSync(true);
        }
      });
    }
  }

  function syncEnrolledFromCatalog(opts) {
    if (!isMobileApp()) return { added: 0, removedCourses: 0, removedItems: 0 };
    try {
      const raw = JSON.parse(localStorage.getItem(LS_MOBILE_STATE) || 'null');
      if (!raw || typeof raw !== 'object') return { added: 0, removedCourses: 0, removedItems: 0 };
      const courses = (raw.catalog && Array.isArray(raw.catalog.courses)) ? raw.catalog.courses : (state.catalog.courses || []);
      const enrolled = Array.isArray(raw.enrolledCourseIds) ? raw.enrolledCourseIds : Array.from(state.enrolledIds);
      if (!courses.length || !enrolled.length) return { added: 0, removedCourses: 0, removedItems: 0 };
      const res = mergeCatalogIntoMobileLocalStorage(courses, enrolled, {
        reconcileRemovals: Boolean(opts && opts.reconcileRemovals),
        overwriteExamDetails: Boolean(opts && opts.overwriteExamDetails),
      });
      state.catalog = {
        version: Number(raw.catalog?.version || state.catalog.version || 1),
        updatedAt: raw.catalog?.updatedAt || state.catalog.updatedAt || '',
        courses,
      };
      state.enrolledIds = new Set(enrolled);
      state.enrolledUpdatedAt = String(raw.enrolledUpdatedAt || '');
      state.hasSavedEnrollment = true;
      if (window.MasarIDB && typeof window.MasarIDB.setKV === 'function') {
        void window.MasarIDB.setKV('enrolled_course_ids', enrolled);
        if (state.enrolledUpdatedAt) void window.MasarIDB.setKV('enrolled_updated_at', state.enrolledUpdatedAt);
      }
      try { window.dispatchEvent(new CustomEvent('masar:catalog-updated', { detail: res })); } catch {}
      return res;
    } catch {
      return { added: 0, removedCourses: 0, removedItems: 0 };
    }
  }

  window.MasarCatalog = {
    open: openCatalogDialog,
    syncNow: () => runAutoDeltaSync(false),
    loadCatalog,
    syncEnrolledFromCatalog,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
