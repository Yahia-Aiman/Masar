/* Masar Admin Studio — Folder-Centric 6-Hub Protected Mode */
(function (global) {
  'use strict';

  const NAV_GROUPS = [
    {
      label: 'إدارة المحتوى',
      items: [
        { id: 'home', label: 'لوحة التحكم', icon: 'home' },
        { id: 'courses', label: 'مجلدات المواد', icon: 'folder' },
        { id: 'dates', label: 'الجدول والمواعيد', icon: 'calendar' },
      ],
    },
    {
      label: 'الطلاب والدرجات',
      items: [
        { id: 'grades', label: 'مركز الدرجات والطلاب', icon: 'grades' },
      ],
    },
    {
      label: 'النشر والنظام',
      items: [
        { id: 'publish', label: 'مركز النشر والسحابة', icon: 'cloud' },
        { id: 'system', label: 'النظام والصيانة', icon: 'system' },
        { id: 'settings', label: 'إعدادات الإدارة', icon: 'gear' },
      ],
    },
  ];

  const LEGACY_PAGE_MAP = {
    home: { page: 'home' },
    courses: { page: 'courses' },
    content: { page: 'courses' },
    files: { page: 'courses' },
    dates: { page: 'dates' },
    grades: { page: 'grades', subTab: 'sheets' },
    users: { page: 'grades', subTab: 'users' },
    publish: { page: 'publish', subTab: 'drafts' },
    onedrive: { page: 'publish', subTab: 'onedrive' },
    sync: { page: 'publish', subTab: 'drive_queue' },
    system: { page: 'system', subTab: 'health' },
    health: { page: 'system', subTab: 'health' },
    log: { page: 'system', subTab: 'log' },
    trash: { page: 'system', subTab: 'trash' },
    settings: { page: 'system', subTab: 'settings' },
  };

  const KIND_LABELS = {
    courses: 'مادة',
    content: 'محاضرة / محتوى',
    dates: 'موعد / امتحان',
    files: 'ملف',
    grades: 'كشف درجات',
  };

  const DATE_TYPE_LABELS = {
    exam: 'امتحان',
    quiz: 'كويز',
    assignment: 'تسليم',
    project: 'مشروع',
  };

  const AR_MONTHS = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ];

  const ICONS = {
    home: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>',
    folder: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4.5l2 2.2H19a2 2 0 0 1 2 2v8.3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>',
    folderFill: '<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" opacity="0.92"><path d="M3 6.75A2.75 2.75 0 0 1 5.75 4h3.62c.73 0 1.43.3 1.94.82l1.22 1.24c.14.14.33.22.53.22h5.19A2.75 2.75 0 0 1 21 9.03v8.22A2.75 2.75 0 0 1 18.25 20H5.75A2.75 2.75 0 0 1 3 17.25V6.75Z"/></svg>',
    calendar: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    grades: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5-10-5Z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/></svg>',
    cloud: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>',
    system: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>',
    search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
    bell: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    eye: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
    upload: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    file: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/></svg>',
    paste: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>',
    rocket: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09Z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2Z"/></svg>',
    phone: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
    draft: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    alert: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    users: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    menu: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>',
    arrowRight: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
    arrowLeft: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
    gear: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
  };

  const nowDate = new Date();

  const state = {
    open: false,
    page: 'home', // 'home' | 'courses' | 'dates' | 'grades' | 'publish' | 'system'
    activeCourseId: '', // '' | courseId | '__unassigned__'
    courseTab: 'lectures_files', // 'lectures_files' | 'dates' | 'grades' | 'course_settings'
    folderFilter: '', // '' | folderName inside course
    courseView: 'cards', // 'cards' | 'rows'
    homeCourseView: 'rows', // 'rows' | 'cards'
    homeCourseFilter: 'all', // 'all' | 'published' | 'draft'
    homeCourseSearch: '',
    gradesCourseId: '', // '' | courseId | '__custom__:<name>' | '__unassigned__'
    gradesView: 'folders', // 'folders' | 'all'
    adminGradeSheets: [], // published isolated sheets from /api/grades/admin/sheets
    gradeSheetEditor: null,
    gradeUpload: null,
    oneDrive: {
      loaded: false,
      loading: false,
      busy: false,
      folderPath: '',
      enabled: false,
      autoGrades: true,
      watching: false,
      lastScanAt: '',
      lastError: '',
      lastStats: null,
      detectedPaths: [],
    },
    subTabs: {
      grades: 'sheets', // 'sheets' | 'claims' | 'users'
      publish: 'drafts', // 'drafts' | 'onedrive' | 'drive_queue' | 'deploy'
      system: 'health', // 'health' | 'log' | 'trash' | 'settings'
    },
    calYear: nowDate.getFullYear(),
    calMonth: nowDate.getMonth(),
    layout: 'rows',
    tab: 'all',
    search: '',
    courseFilter: '',
    pageNo: 0,
    inlineId: '',
    selected: new Set(),
    drawer: null,
    sidebarOpen: false,
    adminToken: '',
    hasPasscode: true,
    hasUsername: false,
    adminUsername: '',
    cloudAdminEmail: '',
    cloudAdminUid: '',
    adminUids: [],
    ownerUid: '',
    unlocked: false,
    desktopAvailable: true,
    studio: { items: [], versions: [], schedules: [], activityLog: [], autosave: {} },
    catalogVersion: 0,
    cloudStatus: null,
    supabaseStatus: null,
    alerts: [],
    integrations: [],
    queue: null,
    health: null,
    activityEvents: [],
    storageFiles: [],
    storageSummary: null,
    backupsList: [],
    appSettings: null,
    appSystem: null,
    backupPrefs: null,
    webVersionCheck: null,
    logFilters: { q: '', severity: '', integration: '', from: '' },
    usersData: null,
    usersLoading: false,
    usersForceBusy: false,
    usersFilter: '',
    usersOnlyErrors: false,
    claimStudentId: '',
    claimBusy: false,
    claimResult: null,
    importBusy: false,
    importMsg: '',
    savedScrollY: 0,
    loading: false,
    error: '',
    pasteResult: null,
  };

  let rootEl = null;
  let drawerBackdrop = null;
  let toastEl = null;
  let toastTimer = null;
  let autosaveTimer = null;
  let queuePollTimer = null;
  let authPollTimer = null;
  let driveActionBusy = false;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => (
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
    ));
  }

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = String(msg || '');
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (toastEl) toastEl.hidden = true; }, 3200);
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
    const sess = getSessionToken();
    const csrf = getCsrfToken();
    if (sess) h['X-Masar-Session'] = sess;
    if (csrf) h['X-Masar-CSRF'] = csrf;
    if (state.adminToken) h['X-Masar-Admin-Token'] = state.adminToken;
    return h;
  }

  async function apiReq(method, url, body) {
    const opts = { method, headers: apiHeaders() };
    if (body !== undefined && method !== 'GET') opts.body = JSON.stringify(body);
    const resp = await fetch(url, opts);
    const data = await resp.json().catch(() => ({}));
    if (resp.status === 401 || resp.status === 403) {
      if (url.startsWith('/api/admin/studio/')) {
        state.unlocked = false;
        state.adminToken = '';
      }
    }
    return { ok: resp.ok, status: resp.status, data };
  }

  function getItems(kind, includeTrash) {
    const arr = Array.isArray(state.studio.items) ? state.studio.items : [];
    return arr.filter((it) => it && (includeTrash ? Boolean(it.trash) : !it.trash) && (!kind || it.kind === kind));
  }

  function getCourseById(cid) {
    return getItems('courses', false).find((c) => c.id === cid) || null;
  }

  function getCourseName(it) {
    const c = getCourseById(it.kind === 'courses' ? it.id : it.courseId);
    return c ? (c.title || 'مادة') : 'عام';
  }

  function getCourseColor(it) {
    const c = getCourseById(it.kind === 'courses' ? it.id : it.courseId);
    const raw = (c && c.draft && c.draft.color) || '#bba6ff';
    return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : '#bba6ff';
  }

  function getDraftCount() {
    return getItems('', false).filter((it) => it.status === 'draft').length;
  }

  function getItemFolder(it) {
    const raw = String((it && it.draft && it.draft.folder) || (it && it.live && it.live.folder) || '').trim();
    return raw || 'General';
  }

  function isDriveUrl(u) {
    try {
      const h = new URL(String(u || '').trim()).hostname.toLowerCase();
      return h === 'drive.google.com' || h === 'docs.google.com';
    } catch { return false; }
  }

  function isLocalPendingUrl(u) {
    return String(u || '').trim().startsWith('/api/files/');
  }

  function toAsciiGradeDigits(raw) {
    const map = {
      '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
      '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
      '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
      '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
    };
    return String(raw == null ? '' : raw).replace(/[٠-٩۰-۹]/g, (ch) => map[ch] || ch);
  }

  function normalizeGradeStudentId(raw) {
    let s = toAsciiGradeDigits(raw).trim();
    if (/^\d+\.0+$/.test(s)) s = s.split('.')[0];
    const cleaned = s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (cleaned.length < 4 || cleaned.length > 15) return '';
    if (cleaned.replace(/\D/g, '').length < 4) return '';
    return cleaned;
  }

  function resolveGradeSheetFolderKey(sheet, courses) {
    const list = Array.isArray(courses) ? courses : getItems('courses', false);
    const cid = String((sheet && sheet.courseId) || '').trim();
    if (cid && list.some((c) => c.id === cid)) return cid;
    const cname = String((sheet && sheet.courseName) || '').trim().toLowerCase();
    const ccode = String((sheet && sheet.courseCode) || '').trim().toLowerCase();
    if (cname || ccode) {
      const hit = list.find((c) => {
        const t = String(c.title || '').trim().toLowerCase();
        const cd = String((c.draft && c.draft.code) || '').trim().toLowerCase();
        return (cname && t === cname) || (ccode && cd && cd === ccode);
      });
      if (hit) return hit.id;
    }
    const rawName = String((sheet && sheet.courseName) || '').trim();
    if (rawName) return '__custom__:' + rawName;
    return '__unassigned__';
  }

  function getPublishedSheetsForCourse(courseId) {
    const courses = getItems('courses', false);
    const allPub = Array.isArray(state.adminGradeSheets) ? state.adminGradeSheets : [];
    return allPub.filter((s) => resolveGradeSheetFolderKey(s, courses) === courseId);
  }

  function buildGradeCourseFolders() {
    const courses = getItems('courses', false);
    const allPub = Array.isArray(state.adminGradeSheets) ? state.adminGradeSheets : [];
    const allDrafts = getItems('grades', false);
    const map = new Map();

    for (const c of courses) {
      map.set(c.id, {
        id: c.id,
        title: c.title || 'مادة',
        code: (c.draft && c.draft.code) || '',
        instructor: (c.draft && c.draft.instructor) || '',
        color: getCourseColor(c),
        isCustom: false,
        isUnassigned: false,
        publishedSheets: [],
        draftSheets: [],
      });
    }

    const ensureBucket = (key, title, code) => {
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          title: title || 'كشوف غير مصنّفة (عام)',
          code: code || '',
          instructor: '',
          color: key === '__unassigned__' ? '#a09fb2' : '#8ec5ff',
          isCustom: key.startsWith('__custom__:'),
          isUnassigned: key === '__unassigned__',
          publishedSheets: [],
          draftSheets: [],
        });
      }
      return map.get(key);
    };

    for (const sh of allPub) {
      const key = resolveGradeSheetFolderKey(sh, courses);
      const bucket = ensureBucket(key, sh.courseName || 'كشوف غير مصنّفة (عام)', sh.courseCode || '');
      bucket.publishedSheets.push(sh);
    }

    for (const it of allDrafts) {
      const key = (it.courseId && map.has(it.courseId)) ? it.courseId : '__unassigned__';
      const bucket = ensureBucket(key, 'كشوف غير مصنّفة (عام)', '');
      bucket.draftSheets.push(it);
    }

    return Array.from(map.values()).map((b) => {
      const totalSheets = b.publishedSheets.length + b.draftSheets.length;
      const totalStudents = b.publishedSheets.reduce((acc, s) => acc + Number(s.studentCount || 0), 0);
      const latestPub = b.publishedSheets.reduce((m, s) => (String(s.updatedAt || '') > m ? String(s.updatedAt || '') : m), '');
      const latestDr = b.draftSheets.reduce((m, s) => (String(s.updatedAt || '') > m ? String(s.updatedAt || '') : m), '');
      return {
        ...b,
        totalSheets,
        totalStudents,
        latestAt: latestPub > latestDr ? latestPub : latestDr,
      };
    });
  }

  function getCourseStats(course) {
    const cid = course.id;
    const all = getItems('', false);
    const lectures = all.filter((x) => x.kind === 'content' && x.courseId === cid);
    const files = all.filter((x) => x.kind === 'files' && x.courseId === cid);
    const dates = all.filter((x) => x.kind === 'dates' && x.courseId === cid);
    const grades = all.filter((x) => x.kind === 'grades' && x.courseId === cid);
    const pubGrades = getPublishedSheetsForCourse(cid);
    const drafts = all.filter((x) => (x.id === cid || x.courseId === cid) && x.status === 'draft');

    const csCourses = (state.cloudStatus && state.cloudStatus.drive && Array.isArray(state.cloudStatus.drive.courses))
      ? state.cloudStatus.drive.courses : [];
    const csMatch = csCourses.find((x) => x.id === cid) || null;

    let driveReady = 0;
    let localPending = 0;
    for (const f of files) {
      const u = String((f.draft && f.draft.url) || (f.live && f.live.url) || '');
      if (isDriveUrl(u)) driveReady += 1;
      else if (isLocalPendingUrl(u)) localPending += 1;
    }
    const totalFiles = Math.max(files.length, csMatch ? Number(csMatch.totalFiles || 0) : 0);
    const readyFiles = Math.max(driveReady, csMatch ? Number(csMatch.driveReadyCount || 0) : 0);
    const pendingFiles = Math.max(localPending, csMatch ? Number(csMatch.localPendingCount || 0) : 0);
    const drivePct = totalFiles > 0 ? Math.min(100, Math.round((readyFiles / totalFiles) * 100)) : 100;

    return {
      lecturesCount: lectures.length,
      filesCount: totalFiles,
      datesCount: dates.length,
      gradesCount: grades.length + pubGrades.length,
      draftsCount: drafts.length,
      readyFiles,
      pendingFiles,
      drivePct,
    };
  }

  function getUnassignedItems() {
    const courseIds = new Set(getItems('courses', false).map((c) => c.id));
    return getItems('', false).filter((it) => it.kind !== 'courses' && (!it.courseId || !courseIds.has(it.courseId)));
  }

  function getCloudMetrics() {
    const dr = (state.cloudStatus && state.cloudStatus.drive) || {};
    const gr = (state.cloudStatus && state.cloudStatus.grades) || {};
    const cl = (state.cloudStatus && state.cloudStatus.cloud) || {};
    const allFiles = getItems('files', false);
    const localDriveReady = allFiles.filter((f) => isDriveUrl((f.draft && f.draft.url) || (f.live && f.live.url))).length;
    const localPending = allFiles.filter((f) => isLocalPendingUrl((f.draft && f.draft.url) || (f.live && f.live.url))).length;
    const totalFiles = Math.max(allFiles.length, Number(dr.totalFiles || 0));
    const driveReady = Math.max(localDriveReady, Number(dr.driveReadyCount || 0));
    const pendingUploads = Math.max(localPending, Number(dr.localPendingCount || dr.pendingFiles || 0));
    const drivePct = totalFiles > 0 ? Math.min(100, Math.round((driveReady / totalFiles) * 100)) : 100;
    const pubSheetCnt = Array.isArray(state.adminGradeSheets) ? state.adminGradeSheets.length : 0;
    const gradeSheets = Math.max(getItems('grades', false).length + pubSheetCnt, Number(gr.sheetCount || 0));
    const usersSum = (state.usersData && state.usersData.summary) || {};
    const activeUsers = Number(usersSum.activeToday || usersSum.active24h || usersSum.totalUsers || usersSum.total || 0);
    return {
      totalFiles,
      driveReady,
      pendingUploads,
      externalOnly: Number(dr.externalOnlyCount || 0),
      failedUploads: Number(dr.failedUploadCount || 0),
      missingLocal: Number(dr.missingLocalCount || 0),
      drivePct,
      gradeSheets,
      activeUsers,
      signedIn: Boolean(cl.signedIn || dr.connected),
      email: String(cl.email || dr.email || ''),
      projectId: String(cl.projectId || ''),
    };
  }

  function getUpcomingDates() {
    const todayIso = new Date().toISOString().slice(0, 10);
    return getItems('dates', false)
      .filter((it) => it.draft && it.draft.date && String(it.draft.date) >= todayIso)
      .sort((a, b) => String((a.draft && a.draft.date) || '').localeCompare(String((b.draft && b.draft.date) || '')));
  }

  function filteredRows(kind, customList) {
    const q = state.search.trim().toLowerCase();
    const src = Array.isArray(customList) ? customList : getItems(kind, false);
    const todayIso = new Date().toISOString().slice(0, 10);
    return src
      .filter((it) => {
        if (!customList && state.courseFilter && it.kind !== 'courses' && it.courseId !== state.courseFilter) return false;
        if (state.tab === 'draft' && it.status !== 'draft') return false;
        if (state.tab === 'published' && it.status !== 'published') return false;
        if (state.tab === 'pinned' && !it.pinned) return false;
        if (state.tab === 'upcoming' && (!(it.draft && it.draft.date) || String(it.draft.date) < todayIso)) return false;
        if (state.tab === 'undated' && Boolean(it.draft && it.draft.date)) return false;
        if (!q) return true;
        const hay = [
          it.title, getCourseName(it),
          it.draft && it.draft.code, it.draft && it.draft.instructor,
          it.draft && it.draft.location, it.draft && it.draft.type,
          it.draft && it.draft.folder,
        ].join(' ').toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (kind === 'dates') {
          const da = String((a.draft && a.draft.date) || '9999-99-99');
          const db = String((b.draft && b.draft.date) || '9999-99-99');
          if (da !== db) return da.localeCompare(db);
        }
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(a.id).localeCompare(String(b.id));
      });
  }

  function ensureDom() {
    if (rootEl) return;
    rootEl = document.createElement('div');
    rootEl.id = 'masarAdminStudioRoot';
    rootEl.className = 'mas-root';
    rootEl.hidden = true;
    document.body.appendChild(rootEl);

    drawerBackdrop = document.createElement('div');
    drawerBackdrop.id = 'masarAdminStudioDrawer';
    drawerBackdrop.className = 'mas-drawer-backdrop';
    drawerBackdrop.hidden = true;
    document.body.appendChild(drawerBackdrop);

    toastEl = document.createElement('div');
    toastEl.className = 'mas-toast';
    toastEl.hidden = true;
    document.body.appendChild(toastEl);

    rootEl.addEventListener('click', onRootClick);
    rootEl.addEventListener('submit', onRootSubmit);
    rootEl.addEventListener('input', onRootInput);
    rootEl.addEventListener('change', onRootChange);
    rootEl.addEventListener('keydown', onRootKeydown);
    rootEl.addEventListener('focusout', onRootBlur);
    drawerBackdrop.addEventListener('click', (e) => {
      if (e.target === drawerBackdrop) closeDrawer();
      else onDrawerClick(e);
    });
    drawerBackdrop.addEventListener('submit', onDrawerSubmit);
    drawerBackdrop.addEventListener('input', onDrawerInput);
    drawerBackdrop.addEventListener('change', onDrawerChange);
    document.addEventListener('keydown', onGlobalKeydown);
  }

  async function loadStorageStatus() {
    const fsRes = await apiReq('GET', '/api/files/storage-status');
    if (fsRes.ok && fsRes.data) {
      state.storageFiles = Array.isArray(fsRes.data.files) ? fsRes.data.files : [];
      state.storageSummary = fsRes.data.summary || null;
    }
  }

  async function loadHealth() {
    const hRes = await apiReq('GET', '/api/health/full');
    if (hRes.ok && hRes.data) state.health = hRes.data;
  }

  async function loadBackups() {
    const bRes = await apiReq('GET', '/api/backup/list');
    if (bRes.ok && bRes.data) {
      state.backupsList = Array.isArray(bRes.data.backups) ? bRes.data.backups : [];
    }
  }

  async function loadAdminSettings() {
    try {
      const [stRes, bkRes] = await Promise.all([
        apiReq('GET', '/api/state'),
        apiReq('GET', '/api/backup/list'),
      ]);
      if (stRes.ok && stRes.data) {
        state.appSettings = stRes.data.settings || {};
        state.appSystem = stRes.data.system || {};
        state.backupPrefs = stRes.data.backupPrefs || { autoBackupEnabled: true, intervalHours: 24, maxKeep: 10 };
        if (stRes.data.system && stRes.data.system.webVersionCheck) {
          state.webVersionCheck = stRes.data.system.webVersionCheck;
        }
      }
      if (bkRes.ok && bkRes.data) {
        state.backupsList = Array.isArray(bkRes.data.backups) ? bkRes.data.backups : [];
      }
    } catch {}
  }

  async function loadActivityLogs() {
    const f = state.logFilters;
    const qs = new URLSearchParams();
    if (f.q) qs.set('q', f.q);
    if (f.severity) qs.set('severity', f.severity);
    if (f.integration) qs.set('integration', f.integration);
    if (f.from) qs.set('from', f.from);
    const r = await apiReq('GET', '/api/activity/logs?' + qs.toString());
    if (r.ok && r.data) {
      const list = Array.isArray(r.data.events) ? r.data.events : (Array.isArray(r.data.logs) ? r.data.logs : []);
      state.activityEvents = list;
    }
  }

  async function loadUsersPresence() {
    state.usersLoading = true;
    render();
    try {
      const r = await apiReq('GET', '/api/admin/studio/users');
      if (r && r.data && typeof r.data === 'object') {
        state.usersData = r.data;
      } else {
        state.usersData = { ok: false, error: 'تعذر جلب قائمة المستخدمين حالياً.', users: [], summary: {} };
      }
    } catch {
      state.usersData = { ok: false, error: 'تعذر الاتصال بخادم مسار المحلي.', users: [], summary: {} };
    } finally {
      state.usersLoading = false;
      render();
    }
  }

  async function loadAdminGradeSheets() {
    try {
      const r = await apiReq('GET', '/api/grades/admin/sheets');
      if (r && r.ok && r.data && Array.isArray(r.data.sheets)) {
        state.adminGradeSheets = r.data.sheets;
      }
    } catch {}
  }

  async function loadOneDriveStatus(opts) {
    const silent = Boolean(opts && opts.silent);
    if (!silent) {
      state.oneDrive.loading = true;
      render();
    }
    try {
      const r = await apiReq('GET', '/api/catalog/onedrive/status');
      if (r && r.ok && r.data && typeof r.data === 'object') {
        const d = r.data;
        const stObj = (d.status && typeof d.status === 'object') ? d.status : d;
        state.oneDrive.folderPath = String(d.savedFolderPath || d.savedPath || stObj.folderPath || state.oneDrive.folderPath || '');
        state.oneDrive.enabled = Boolean(d.savedEnabled !== undefined ? d.savedEnabled : stObj.enabled);
        state.oneDrive.autoGrades = d.savedAutoGrades !== undefined ? Boolean(d.savedAutoGrades) : (stObj.autoGrades !== undefined ? Boolean(stObj.autoGrades) : true);
        state.oneDrive.watching = Boolean(stObj.watching);
        state.oneDrive.lastScanAt = String(stObj.lastScanAt || '');
        state.oneDrive.lastError = String(stObj.lastError || '');
        state.oneDrive.lastStats = stObj.lastStats || null;
        if (Array.isArray(d.detectedPaths)) state.oneDrive.detectedPaths = d.detectedPaths;
        else if (Array.isArray(stObj.detectedPaths)) state.oneDrive.detectedPaths = stObj.detectedPaths;
        state.oneDrive.loaded = true;
      }
    } catch {} finally {
      state.oneDrive.loading = false;
      render();
    }
  }

  function _normCleanTitle(raw) {
    return String(raw || '')
      .toLowerCase()
      .replace(/\.pdf$|\.pptx?$|\.docx?$|\.xlsx?$/i, '')
      .replace(/[\u064b-\u065f\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function _isNoisyStudioItem(item) {
    if (!item || item.kind === 'courses' || item.kind === 'grades') return false;
    const raw = String(item.title || '').trim();
    if (!raw) return true;
    const norm = _normCleanTitle(raw);
    if (norm.length < 2) return true;
    if (/^(general|files|class materials|recordings|untitled|new folder|new document|thumbs|desktop ini|ds store|~$|\.~lock)/i.test(raw)) return true;
    if (/^(welcome|hello|hi|ok|thanks|thank you|done|test|testing|please check|fyi|reminder|update|note|pinned|edited|deleted message)$/i.test(norm)) return true;
    if (/^(السلام عليكم|اهلا|مرحبا|شكرا|تمام|حاضر|ممتاز|بالتوفيق|يا شباب|يا جماعه|حد معاه|ممكن حد|لو سمحت|تم الرفع|رساله محذوفه|تذكير)$/i.test(norm)) return true;
    const isDateLike = item.kind === 'dates';
    const d = item.draft || {};
    const hasFiles = Array.isArray(d.files) && d.files.length > 0;
    if (!isDateLike && !hasFiles && norm.length <= 4 && !/\d/.test(norm)) return true;
    return false;
  }

  function scanCatalogCleanupCandidates() {
    const all = getItems('', false).filter((it) => it && (it.kind === 'content' || it.kind === 'files' || it.kind === 'dates'));
    const noisyIds = [];
    const groups = new Map();
    for (const it of all) {
      if (_isNoisyStudioItem(it)) {
        noisyIds.push(it.id);
        continue;
      }
      const d = it.draft || {};
      const dueKey = it.kind === 'dates' ? String(d.dueAt || '').slice(0, 10) : '';
      const key = `${it.courseId || '__none__'}|${it.kind}|${_normCleanTitle(it.title)}|${dueKey}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }
    const duplicateIds = [];
    for (const list of groups.values()) {
      if (list.length <= 1) continue;
      const sorted = list.slice().sort((a, b) => {
        const pubA = a.status === 'published' ? 1 : 0;
        const pubB = b.status === 'published' ? 1 : 0;
        if (pubA !== pubB) return pubB - pubA;
        const filesA = Array.isArray(a.draft && a.draft.files) ? a.draft.files.length : 0;
        const filesB = Array.isArray(b.draft && b.draft.files) ? b.draft.files.length : 0;
        if (filesA !== filesB) return filesB - filesA;
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      for (let i = 1; i < sorted.length; i++) {
        duplicateIds.push(sorted[i].id);
      }
    }
    const ids = Array.from(new Set([...noisyIds, ...duplicateIds]));
    return { noisyIds, duplicateIds, ids };
  }

  async function loadDataForCurrentView() {
    if (state.page === 'publish' && state.subTabs.publish === 'drive_queue') {
      await loadStorageStatus();
    } else if (state.page === 'publish' && state.subTabs.publish === 'onedrive') {
      await loadOneDriveStatus();
    } else if (state.page === 'grades') {
      if (state.subTabs.grades === 'users' && !state.usersData) await loadUsersPresence();
      else if (state.subTabs.grades === 'sheets') await loadAdminGradeSheets();
      else if (state.subTabs.grades === 'control' && global.MasarPhase1Admin?.loadAll) {
        await global.MasarPhase1Admin.loadAll({ onRender: render, onToast: showToast });
      }
    } else if (state.page === 'system') {
      if (state.subTabs.system === 'health' && !state.health) await loadHealth();
      else if (state.subTabs.system === 'log') await loadActivityLogs();
      else if (state.subTabs.system === 'settings') await loadAdminSettings();
    }
  }

  async function refreshState(opts) {
    const silent = Boolean(opts && opts.silent);
    if (!silent) {
      state.loading = true;
      state.error = '';
      render();
    }
    try {
      const st = await apiReq('GET', '/api/catalog/admin/status');
      if (!st.ok) {
        state.desktopAvailable = false;
        state.error = 'لوحة الإدارة المتكاملة تتطلب تشغيل برنامج مسار على الكمبيوتر بحساب الأدمن.';
        return;
      }
      state.desktopAvailable = true;
      state.hasPasscode = Boolean(st.data.hasPasscode);
      state.hasUsername = Boolean(st.data.hasUsername);
      state.requireClaimCode = Boolean(st.data.requireClaimCode);
      state.unlocked = Boolean(st.data.unlocked);
      if (state.unlocked) {
        if (st.data.adminUsername !== undefined) state.adminUsername = String(st.data.adminUsername || '');
        if (st.data.cloudAdminEmail !== undefined) state.cloudAdminEmail = String(st.data.cloudAdminEmail || '');
        if (st.data.cloudAdminUid !== undefined) state.cloudAdminUid = String(st.data.cloudAdminUid || '');
        if (Array.isArray(st.data.adminUids)) state.adminUids = st.data.adminUids.map(String);
        if (st.data.ownerUid !== undefined) state.ownerUid = String(st.data.ownerUid || '');
      }
      if (state.unlocked) {
        const [res, csRes, gsRes, sbRes] = await Promise.all([
          apiReq('GET', '/api/admin/studio/state'),
          apiReq('GET', '/api/admin/studio/cloud-status'),
          apiReq('GET', '/api/grades/admin/sheets').catch(() => null),
          apiReq('GET', '/api/cloud/supabase/status').catch(() => null),
        ]);
        if (sbRes && sbRes.ok && sbRes.data && sbRes.data.ok) {
          state.supabaseStatus = sbRes.data;
        }
        if (gsRes && gsRes.ok && gsRes.data && Array.isArray(gsRes.data.sheets)) {
          state.adminGradeSheets = gsRes.data.sheets;
        }
        if (csRes && csRes.ok && csRes.data) {
          state.cloudStatus = csRes.data;
          state.alerts = Array.isArray(csRes.data.activeAlerts) ? csRes.data.activeAlerts : [];
          state.integrations = Array.isArray(csRes.data.integrations) ? csRes.data.integrations : [];
          state.queue = csRes.data.queueSummary || null;
        }
        if (res.ok && res.data && res.data.studio) {
          state.studio = res.data.studio;
          state.catalogVersion = Number(res.data.catalogVersion || 0);
          const activeIds = new Set(getItems('', false).map((x) => x.id));
          for (const sid of Array.from(state.selected)) {
            if (!activeIds.has(sid)) state.selected.delete(sid);
          }
          if (state.activeCourseId && state.activeCourseId !== '__unassigned__' && !getCourseById(state.activeCourseId)) {
            state.activeCourseId = '';
          }
        } else if (res.status === 401 || res.status === 403) {
          state.unlocked = false;
        }
        await loadDataForCurrentView();
        syncQueuePolling();
      }
    } catch {
      state.desktopAvailable = false;
      state.error = 'تعذر الاتصال بخادم مسار المحلي.';
    } finally {
      state.loading = false;
      render();
    }
  }

  function navigateTo(target, opts) {
    const mapped = LEGACY_PAGE_MAP[target] || { page: 'home' };
    state.page = mapped.page;
    if (mapped.subTab && state.subTabs[mapped.page] !== undefined) {
      state.subTabs[mapped.page] = mapped.subTab;
    }
    if (opts && opts.subTab && state.subTabs[mapped.page] !== undefined) {
      state.subTabs[mapped.page] = opts.subTab;
    }
    if (opts && opts.courseId !== undefined) {
      state.activeCourseId = opts.courseId;
      state.courseTab = (opts && opts.courseTab) || 'lectures_files';
      state.folderFilter = '';
    } else if (mapped.page !== 'courses') {
      state.activeCourseId = '';
    } else if (!(opts && opts.keepCourse)) {
      state.activeCourseId = '';
      state.folderFilter = '';
    }
    if (mapped.page !== 'grades' || !(opts && opts.keepGradesCourse)) {
      state.gradesCourseId = (opts && opts.gradesCourseId) || '';
    }
    state.pageNo = 0;
    state.selected.clear();
    state.tab = 'all';
    state.sidebarOpen = false;
    render();
    loadDataForCurrentView().then(render);
  }

  function open(opts) {
    ensureDom();
    const o = typeof opts === 'string' ? { page: opts } : (opts || {});
    if (o.adminToken) state.adminToken = String(o.adminToken);
    if (o.page) {
      const mapped = LEGACY_PAGE_MAP[o.page] || { page: 'home' };
      state.page = mapped.page;
      if (mapped.subTab && state.subTabs[mapped.page] !== undefined) {
        state.subTabs[mapped.page] = mapped.subTab;
      }
      if (o.subTab && state.subTabs[mapped.page] !== undefined) {
        state.subTabs[mapped.page] = o.subTab;
      }
    }
    if (!state.open) {
      state.savedScrollY = global.scrollY || 0;
    }
    state.open = true;
    rootEl.hidden = false;
    document.body.style.overflow = 'hidden';
    refreshState();
  }

  function close() {
    if (!rootEl) return;
    clearInterval(authPollTimer);
    authPollTimer = null;
    clearTimeout(queuePollTimer);
    queuePollTimer = null;
    closeDrawer();
    state.open = false;
    state.sidebarOpen = false;
    rootEl.hidden = true;
    document.body.style.overflow = '';
    try { global.scrollTo({ top: state.savedScrollY || 0 }); } catch {}
    try { global.dispatchEvent(new CustomEvent('masar:studio-closed')); } catch {}
  }

  function closeDrawer() {
    clearInterval(authPollTimer);
    authPollTimer = null;
    state.drawer = null;
    state.pasteResult = null;
    state.gradeSheetEditor = null;
    state.gradeUpload = null;
    if (drawerBackdrop) {
      drawerBackdrop.hidden = true;
      drawerBackdrop.innerHTML = '';
    }
  }

  function pageTitle(pg) {
    for (const grp of NAV_GROUPS) {
      for (const item of grp.items) if (item.id === pg) return item.label;
    }
    return 'لوحة التحكم';
  }

  function fileCloudBadge(it) {
    if (!it || it.kind !== 'files') return '';
    const u = String((it.draft && it.draft.url) || (it.live && it.live.url) || '').trim();
    if (isLocalPendingUrl(u)) return '<span class="mas-status-pill is-draft" style="margin-inline-start:6px">محلي — يحتاج رفع</span>';
    if (isDriveUrl(u)) return '<span class="mas-status-pill is-published" style="margin-inline-start:6px">على Drive ✓</span>';
    try {
      const h = new URL(u).hostname.toLowerCase();
      if (h === 'sharepoint.com' || h.endsWith('.sharepoint.com') || h === 'onedrive.live.com' || h.endsWith('.onedrive.live.com')) {
        return '<span class="mas-status-pill" style="margin-inline-start:6px">رابط Teams فقط</span>';
      }
    } catch {}
    return '';
  }

  function safeGoogleAuthUrl(raw) {
    try {
      const u = new URL(String(raw || '').trim());
      const host = u.hostname.toLowerCase();
      if (u.protocol === 'https:' && host === 'accounts.google.com') return u.href;
      if (u.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1') && u.pathname === '/cloud-login' && !u.username && !u.password) {
        if (u.port && (!/^\d+$/.test(u.port) || Number(u.port) < 1 || Number(u.port) > 65535)) return '';
        const curPort = (global.location && global.location.port) ? String(global.location.port) : '';
        if (curPort && u.port !== curPort) return '';
        const mode = u.searchParams.get('mode') || '';
        const prov = u.searchParams.get('provider') || '';
        if (mode !== '' && mode !== 'drive' && mode !== 'deploy' && mode !== 'switch') return '';
        if (prov !== '' && prov !== 'supabase') return '';
        return u.href;
      }
    } catch {}
    return '';
  }

  function openAuthPopup(gAuth, label, autoRefresh) {
    const win = global.open(gAuth, '_blank', 'width=520,height=660,noopener,noreferrer');
    if (!win) {
      showToast('المتصفح منع نافذة التأكيد — اسمح بالنوافذ المنبثقة أو افتح: ' + gAuth);
      return;
    }
    showToast('أكمل تأكيد صلاحية ' + label + ' في النافذة المفتوحة...');
    if (autoRefresh) {
      [8000, 18000].forEach((ms) => {
        setTimeout(() => { if (state.open) refreshState(); }, ms);
      });
    }
  }

  function syncQueuePolling() {
    clearTimeout(queuePollTimer);
    if (!state.open || !state.unlocked || !state.queue) return;
    const busy = Number(state.queue.activeCount || 0) > 0 || Number(state.queue.pendingCount || 0) > 0;
    if (busy && !state.queue.paused) {
      queuePollTimer = setTimeout(async () => {
        if (!state.open) return;
        const qr = await apiReq('GET', '/api/sync/queue');
        if (qr.ok && qr.data) {
          state.queue = qr.data.queue;
          if (state.cloudStatus && qr.data.driveStatus) state.cloudStatus.drive = qr.data.driveStatus;
          if (state.page === 'publish' && state.subTabs.publish === 'drive_queue' && !state.inlineId) render();
          syncQueuePolling();
        }
      }, 2500);
    }
  }

  async function downloadAuthenticatedJson(url, fallbackName) {
    try {
      const resp = await fetch(url, { headers: apiHeaders() });
      if (!resp.ok) { showToast('تعذر تنزيل التقرير'); return; }
      const blob = await resp.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      showToast('تم تنزيل الملف المنقّى بأمان ✓');
    } catch {
      showToast('تعذر تنزيل التقرير');
    }
  }

  function stateBadgeClass(code) {
    if (code === 'connected_ready' || code === 'healthy' || code === 'ok' || code === 'completed') return 'is-ok';
    if (code === 'failed' || code === 'error' || code === 'critical' || code === 'needs_reauth' || code === 'session_expired' || code === 'authorization_revoked') return 'is-bad';
    if (code === 'syncing' || code === 'uploading' || code === 'preparing' || code === 'verifying' || code === 'info') return 'is-info';
    return 'is-warn';
  }

  function fmtShortDate(iso) {
    const s = String(iso || '').trim();
    if (!s) return '—';
    try {
      const d = new Date(s.length === 10 ? (s + 'T00:00:00') : s);
      if (Number.isNaN(d.getTime())) return s.slice(0, 16).replace('T', ' ');
      return d.toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' });
    } catch { return s.slice(0, 10); }
  }

  function fmtDateTime(iso) {
    const s = String(iso || '').trim();
    if (!s) return '—';
    try {
      const d = new Date(s);
      if (Number.isNaN(d.getTime())) return s.slice(0, 16).replace('T', ' ');
      return d.toLocaleString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return s.slice(0, 16).replace('T', ' '); }
  }

  /* ==================== AUTH & SHELL ==================== */
  function renderAuthScreen() {
    if (!state.desktopAvailable) {
      return '<div class="mas-auth-wrap"><div class="mas-auth-card">' +
        '<h2>لوحة الإدارة المتكاملة (Admin Studio)</h2>' +
        '<p class="muted">' + esc(state.error || 'متاحة على نسخة الكمبيوتر فقط لحماية بيانات الأدمن.') + '</p>' +
        '<button type="button" class="primary" data-mas="close">العودة لوضع الطالب</button>' +
        '</div></div>';
    }
    const mode = state.hasPasscode ? 'login' : 'setup';
    return '<div class="mas-auth-wrap"><div class="mas-auth-card">' +
      '<div style="display:flex;align-items:center;gap:10px">' +
      '<span class="mas-brand-mark">م</span>' +
      '<div><h2 style="margin:0;font-size:18px">' + (mode === 'setup' ? 'إعداد كلمة مرور الأدمن' : 'فتح لوحة إدارة مسار') + '</h2>' +
      '<small class="muted">وضع إداري معزول عن بيانات الطالب</small></div></div>' +
      '<p class="muted" style="margin:0;font-size:13px">' + (mode === 'setup' ? 'عيّن كلمة مرور الأدمن لحماية التعديلات والنشر.' : 'أدخل كلمة مرور الأدمن للمتابعة.') + '</p>' +
      '<form data-mas-form="auth" data-auth-mode="' + mode + '">' +
      ((mode === 'setup' || state.hasUsername)
        ? '<label class="field">' + (mode === 'setup' ? 'اسم المستخدم (اختياري — يُنصح به للدخول بدون جيميل)' : 'اسم المستخدم') + '<input type="text" name="username"' + (mode === 'login' ? ' required' : '') + ' autocomplete="username" dir="ltr" placeholder="admin_user"></label>'
        : '') +
      '<label class="field">كلمة مرور الأدمن' + (mode === 'setup' ? ' (12 حرفاً/رقماً على الأقل)' : '') + '<input type="password" name="passcode" required minlength="' + (mode === 'setup' ? '12' : '1') + '" autocomplete="current-password" placeholder="••••••••••••"></label>' +
      (state.error ? '<p style="color:var(--mas-bad);font-size:13px;margin:8px 0 0">' + esc(state.error) + '</p>' : '') +
      '<div class="row wrap" style="margin-top:14px">' +
      '<button type="submit" class="primary grow">' + (mode === 'setup' ? 'حفظ والدخول' : 'دخول الإدارة') + '</button>' +
      '<button type="button" class="outline" data-mas="close">وضع الطالب</button>' +
      '</div></form></div></div>';
  }

  function renderSidebar() {
    const draftCnt = getDraftCount();
    const cm = getCloudMetrics();
    const coursesCnt = getItems('courses', false).length;
    const datesCnt = getUpcomingDates().length;
    const alertCnt = Array.isArray(state.alerts) ? state.alerts.length : 0;

    let html = '<div class="mas-side-backdrop' + (state.sidebarOpen ? ' is-open' : '') + '" data-mas="closeSide"></div>';
    html += '<aside class="mas-side' + (state.sidebarOpen ? ' is-open' : '') + '" aria-label="التنقل الإداري">';
    html += '<div class="mas-brand">' +
      '<div class="mas-brand-id"><span class="mas-brand-mark">م</span><span>مسار</span></div>' +
      '<span class="mas-badge">لوحة الإدارة</span></div>';

    for (const grp of NAV_GROUPS) {
      html += '<div class="mas-side-group"><div class="mas-side-label">' + esc(grp.label) + '</div>';
      for (const item of grp.items) {
        let badgeHtml = '';
        if (item.id === 'courses' && coursesCnt > 0) {
          badgeHtml = '<span class="mas-pill-count mas-num">' + coursesCnt + '</span>';
        } else if (item.id === 'dates' && datesCnt > 0) {
          badgeHtml = '<span class="mas-pill-count mas-num">' + datesCnt + '</span>';
        } else if (item.id === 'publish' && (draftCnt > 0 || cm.pendingUploads > 0)) {
          badgeHtml = '<span class="mas-pill-count is-warn mas-num">' + (draftCnt + cm.pendingUploads) + '</span>';
        } else if (item.id === 'system' && alertCnt > 0) {
          badgeHtml = '<span class="mas-pill-count is-bad mas-num">' + alertCnt + '</span>';
        }
        const isActive = item.id === 'settings'
          ? (state.page === 'system' && state.subTabs.system === 'settings')
          : (item.id === 'system'
            ? (state.page === 'system' && state.subTabs.system !== 'settings')
            : state.page === item.id);
        html += '<button type="button" class="mas-nav-btn' + (isActive ? ' is-active' : '') + '" data-mas="go" data-v="' + item.id + '">' +
          '<span class="mas-nav-ico">' + (ICONS[item.icon] || '') + '</span>' +
          '<span>' + esc(item.label) + '</span>' + badgeHtml + '</button>';
      }
      html += '</div>';
    }

    html += '<div class="mas-side-foot">' +
      '<div class="mas-side-ver-card">' +
      '<div class="mas-side-ver-row"><span>إصدار الكتالوج</span><strong class="mas-num">v' + state.catalogVersion + '</strong></div>' +
      '<div class="mas-side-ver-row"><span>مسودات معلّقة</span><strong class="mas-num" style="color:' + (draftCnt > 0 ? 'var(--mas-warn)' : 'var(--mas-good)') + '">' + draftCnt + '</strong></div>' +
      (draftCnt > 0
        ? '<button type="button" class="primary wide" style="height:34px;font-size:12.5px" data-mas="pubAllDrafts">نشر التغييرات (' + draftCnt + ')</button>'
        : '<button type="button" class="soft wide" style="height:34px;font-size:12.5px" data-mas="pushCloudAll">مزامنة السحابة</button>') +
      '</div>' +
      '<div class="mas-side-foot-btns">' +
      '<button type="button" class="outline" style="height:34px;font-size:12px" data-mas="close">وضع الطالب</button>' +
      '<button type="button" class="outline" style="height:34px;font-size:12px" data-mas="lock">قفل الإدارة</button>' +
      '</div></div></aside>';
    return html;
  }

  function renderTopbar() {
    const q = state.queue;
    const busy = q && (Number(q.activeCount || 0) > 0 || Number(q.pendingCount || 0) > 0);
    const alertCnt = Array.isArray(state.alerts) ? state.alerts.length : 0;
    const activeCourse = state.page === 'courses' && state.activeCourseId
      ? (state.activeCourseId === '__unassigned__' ? { title: 'عناصر غير مصنّفة (عام)' } : getCourseById(state.activeCourseId))
      : null;

    let crumbHtml = '<div class="mas-crumb-trail">';
    if (activeCourse) {
      crumbHtml += '<button type="button" data-mas="backToCourses">مجلدات المواد</button>' +
        '<span>/</span><span class="mas-crumb-current"><bdi>' + esc(activeCourse.title) + '</bdi></span>';
    } else {
      crumbHtml += '<span class="mas-crumb-current">' + esc(pageTitle(state.page)) + '</span>';
    }
    crumbHtml += '</div>';

    return '<header class="mas-topbar">' +
      '<div class="mas-top-left">' +
      '<button type="button" class="ico mas-mobile-menu-btn" data-mas="toggleSide" aria-label="فتح القائمة">' + ICONS.menu + '</button>' +
      crumbHtml +
      '</div>' +
      '<button type="button" class="mas-search-trigger" data-mas="openSearch" aria-label="بحث سريع في لوحة الإدارة">' +
      '<span class="mas-search-trigger-label">' + ICONS.search + '<span>بحث في المواد، الملفات، المواعيد...</span></span>' +
      '<span class="mas-kbd" dir="ltr">Ctrl+K</span>' +
      '</button>' +
      '<div class="mas-top-right">' +
      (busy
        ? '<button type="button" class="mas-top-chip is-busy" data-mas="goSub" data-page="publish" data-sub="drive_queue">' + ICONS.cloud + '<span>جاري الرفع ' + Number(q.progressPct || 0) + '%</span></button>'
        : '<button type="button" class="mas-top-chip" data-mas="goSub" data-page="publish" data-sub="drive_queue" title="حالة Google Drive والسحابة">' + ICONS.cloud + '<span>v' + state.catalogVersion + '</span></button>') +
      (alertCnt > 0
        ? '<button type="button" class="mas-top-chip is-alert" data-mas="goSub" data-page="system" data-sub="health" aria-label="التنبيهات">' + ICONS.bell + '<span class="mas-num">' + alertCnt + '</span></button>'
        : '') +
      '<button type="button" class="mas-top-chip" data-mas="previewStudent" title="معاينة النسخة المنشورة للطالب">' + ICONS.eye + '<span>معاينة كطالب</span></button>' +
      '<button type="button" class="outline" style="height:34px;padding:0 12px;font-size:12.5px" data-mas="close">وضع الطالب</button>' +
      '</div></header>';
  }

  function renderAlertBar() {
    const list = Array.isArray(state.alerts) ? state.alerts : [];
    if (!list.length) return '';
    return '<div class="mas-alert-bar" role="alert">' + list.slice(0, 3).map((a) => {
      const act = a.recoveryAction;
      const sevCls = a.severity === 'critical' || a.severity === 'error' ? ' is-' + esc(a.severity) : '';
      const btnHtml = act && act.type
        ? '<button type="button" class="primary" style="height:32px;padding:0 11px;font-size:12px" data-mas="alertAction" data-v="' + esc(act.type) + '">' + esc(act.label || 'إصلاح الآن') + '</button>'
        : '';
      return '<div class="mas-alert-item' + sevCls + '">' +
        '<div class="mas-alert-msg"><strong>' + esc(a.userMessage) + '</strong>' +
        (a.errorCode ? '<small>رمز: ' + esc(a.errorCode) + (a.count > 1 ? ' · تكرر ' + a.count + ' مرات' : '') + '</small>' : '') +
        '</div><div class="row tight">' + btnHtml +
        '<button type="button" class="ico" style="width:28px;height:28px" data-mas="dismissAlert" data-v="' + esc(a.alertId || a.alertKey) + '" aria-label="إغلاق التنبيه">×</button>' +
        '</div></div>';
    }).join('') + '</div>';
  }

  /* ==================== SHARED TABLES, CARDS & BULK BAR ==================== */
  function renderBulkBar() {
    if (state.selected.size <= 0) return '';
    return '<div class="mas-bulk-bar"><span>تم تحديد <strong class="mas-num">' + state.selected.size + '</strong> عنصر</span>' +
      '<div class="row tight wrap">' +
      '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="openBulk">تعديل / نقل لمادة</button>' +
      '<button type="button" class="soft" style="height:32px;padding:0 10px;font-size:12px" data-mas="pubSelected">نشر المحدد</button>' +
      '<button type="button" class="danger" style="height:32px;padding:0 10px;font-size:12px" data-mas="trashSelected">نقل للسلة</button>' +
      '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="clearSel">إلغاء</button>' +
      '</div></div>';
  }

  function renderTableOrCards(list, perPage, opts) {
    const o = opts || {};
    const total = list.length;
    const maxPage = Math.max(0, Math.ceil(total / perPage) - 1);
    if (state.pageNo > maxPage) state.pageNo = maxPage;
    const startIdx = state.pageNo * perPage;
    const pageRows = list.slice(startIdx, startIdx + perPage);

    if (!total) {
      return '<div class="mas-empty">' +
        '<strong>' + esc(o.emptyTitle || 'لا توجد عناصر مطابقة حالياً') + '</strong>' +
        '<small>' + esc(o.emptyHint || 'ابدأ بإضافة عنصر جديد أو عدّل فلاتر البحث.') + '</small>' +
        (o.emptyAction ? o.emptyAction : '') +
        '</div>';
    }

    let body = '';
    if (state.layout === 'cards' && !o.forceTable) {
      body = '<div class="mas-cards-grid">' + pageRows.map((it) => {
        const sel = state.selected.has(it.id);
        const cColor = getCourseColor(it);
        const metaParts = [];
        if (!o.hideCourse) metaParts.push(getCourseName(it));
        if (it.kind === 'dates' && it.draft && it.draft.date) metaParts.push(it.draft.date + (it.draft.time ? (' · ' + it.draft.time) : ''));
        else if (it.kind === 'content' || it.kind === 'files') metaParts.push(getItemFolder(it));
        else metaParts.push(KIND_LABELS[it.kind] || '');
        return '<article class="mas-card' + (sel ? ' is-selected' : '') + '" style="--c:' + esc(cColor) + '">' +
          '<div class="space"><div class="row tight">' +
          '<input type="checkbox" data-mas-check="' + esc(it.id) + '"' + (sel ? ' checked' : '') + ' aria-label="تحديد ' + esc(it.title) + '">' +
          '<span class="mas-folder-dot">' + esc((KIND_LABELS[it.kind] || 'ع')[0]) + '</span></div>' +
          '<span class="mas-status-pill is-' + esc(it.status) + '">' + (it.status === 'published' ? 'منشور' : 'مسودة') + '</span></div>' +
          '<button type="button" class="mas-title-btn" data-mas="edit" data-v="' + esc(it.id) + '"><bdi>' + esc(it.title) + '</bdi></button>' +
          fileCloudBadge(it) +
          '<small class="muted">' + esc(metaParts.join(' · ')) + '</small>' +
          '<div class="row tight wrap" style="margin-top:auto">' +
          '<button type="button" class="outline" style="height:30px;padding:0 10px;font-size:12px" data-mas="edit" data-v="' + esc(it.id) + '">تفاصيل</button>' +
          (it.status === 'draft' ? '<button type="button" class="soft" style="height:30px;padding:0 10px;font-size:12px" data-mas="pubOne" data-v="' + esc(it.id) + '">نشر</button>' : '') +
          '</div></article>';
      }).join('') + '</div>';
    } else {
      const allPageChecked = pageRows.length > 0 && pageRows.every((r) => state.selected.has(r.id));
      const midColTitle = o.hideCourse ? (o.midLabel || 'المجلد / التفاصيل') : 'المادة';
      body = '<div class="mas-table-wrap"><table class="mas-table"><thead><tr>' +
        '<th style="width:36px"><input type="checkbox" data-mas-check="__ALL__"' + (allPageChecked ? ' checked' : '') + ' aria-label="تحديد كل المعروض"></th>' +
        '<th>العنوان (انقر للتعديل السريع)</th>' +
        '<th>' + esc(midColTitle) + '</th>' +
        '<th>النوع / التوقيت</th>' +
        '<th>الحالة</th>' +
        '<th style="width:160px">إجراءات</th>' +
        '</tr></thead><tbody>' + pageRows.map((it) => {
          const sel = state.selected.has(it.id);
          const titleCell = state.inlineId === it.id
            ? '<input class="mas-inline-input" data-mas-inline="' + esc(it.id) + '" value="' + esc(it.title) + '" aria-label="تعديل العنوان">'
            : '<button type="button" class="mas-title-btn" data-mas="inlineStart" data-v="' + esc(it.id) + '"><bdi>' + esc(it.title) + '</bdi></button>';
          let midVal = getCourseName(it);
          if (o.hideCourse) {
            if (it.kind === 'dates') midVal = (it.draft && it.draft.location) || '—';
            else if (it.kind === 'grades') midVal = 'الدرجة العظمى: ' + Number((it.draft && it.draft.maxScore) || 10);
            else midVal = getItemFolder(it);
          }
          let typeOrTime = (it.draft && it.draft.type) || KIND_LABELS[it.kind] || '';
          if (it.kind === 'dates') {
            const tLbl = DATE_TYPE_LABELS[it.draft && it.draft.type] || (it.draft && it.draft.type) || 'موعد';
            const dt = (it.draft && it.draft.date) ? (it.draft.date + (it.draft.time ? (' ' + it.draft.time) : '')) : 'بدون تاريخ';
            typeOrTime = tLbl + ' · ' + dt;
          }
          return '<tr class="' + (sel ? 'is-selected' : '') + '">' +
            '<td><input type="checkbox" data-mas-check="' + esc(it.id) + '"' + (sel ? ' checked' : '') + ' aria-label="تحديد ' + esc(it.title) + '"></td>' +
            '<td>' + titleCell + fileCloudBadge(it) + '</td>' +
            '<td><bdi>' + esc(midVal) + '</bdi></td>' +
            '<td class="mas-num"><small class="muted">' + esc(typeOrTime) + '</small></td>' +
            '<td><span class="mas-status-pill is-' + esc(it.status) + '">' + (it.status === 'published' ? 'منشور' : 'مسودة') + '</span></td>' +
            '<td><div class="row tight">' +
            '<button type="button" class="outline" style="height:30px;padding:0 9px;font-size:12px" data-mas="edit" data-v="' + esc(it.id) + '">تفاصيل</button>' +
            (it.status === 'draft' ? '<button type="button" class="soft" style="height:30px;padding:0 9px;font-size:12px" data-mas="pubOne" data-v="' + esc(it.id) + '">نشر</button>' : '') +
            '<button type="button" class="ico" style="width:28px;height:28px;color:var(--mas-bad)" data-mas="trashOne" data-v="' + esc(it.id) + '" title="نقل للسلة" aria-label="نقل ' + esc(it.title) + ' للسلة">×</button>' +
            '</div></td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    const from = startIdx + 1;
    const to = Math.min(total, startIdx + pageRows.length);
    return body + '<div class="mas-pager">' +
      '<span class="mas-num">عرض ' + from + '–' + to + ' من ' + total + '</span>' +
      '<div class="row tight">' +
      '<button type="button" class="outline" style="height:30px;padding:0 10px;font-size:12px" data-mas="pgPrev"' + (state.pageNo <= 0 ? ' disabled' : '') + '>السابق</button>' +
      '<button type="button" class="outline" style="height:30px;padding:0 10px;font-size:12px" data-mas="pgNext"' + (state.pageNo >= maxPage ? ' disabled' : '') + '>التالي</button>' +
      '</div></div>';
  }

  /* ==================== HUB 1: BENTO OVERVIEW DASHBOARD ==================== */
  function renderMiniCalendar() {
    const y = state.calYear;
    const m = state.calMonth;
    const first = new Date(y, m, 1);
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const startDow = first.getDay(); // 0=Sun
    const today = new Date();
    const isThisMonth = today.getFullYear() === y && today.getMonth() === m;
    const todayD = today.getDate();

    const eventDays = new Set();
    const ymPrefix = y + '-' + String(m + 1).padStart(2, '0') + '-';
    for (const dt of getItems('dates', false)) {
      const ds = String((dt.draft && dt.draft.date) || '');
      if (ds.startsWith(ymPrefix)) {
        const dayNum = Number(ds.slice(8, 10));
        if (dayNum >= 1 && dayNum <= 31) eventDays.add(dayNum);
      }
    }
    for (const sc of (Array.isArray(state.studio.schedules) ? state.studio.schedules : [])) {
      const ds = String(sc.scheduledAt || '').slice(0, 10);
      if (ds.startsWith(ymPrefix)) {
        const dayNum = Number(ds.slice(8, 10));
        if (dayNum >= 1 && dayNum <= 31) eventDays.add(dayNum);
      }
    }

    const dows = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
    let cells = dows.map((d) => '<span class="mas-cal-dow">' + d + '</span>').join('');
    for (let i = 0; i < startDow; i++) {
      cells += '<span class="mas-cal-day"></span>';
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const cls = ['mas-cal-day', 'is-cur', 'mas-num'];
      if (isThisMonth && d === todayD) cls.push('is-today');
      if (eventDays.has(d)) cls.push('has-ev');
      cells += '<span class="' + cls.join(' ') + '">' + d + '</span>';
    }

    return '<div style="display:grid;gap:10px;padding-top:12px;border-top:1px solid var(--mas-thin)">' +
      '<div class="mas-cal-head">' +
      '<strong>' + esc(AR_MONTHS[m]) + ' <span class="mas-num">' + y + '</span></strong>' +
      '<div class="row tight">' +
      '<button type="button" class="ico" style="width:28px;height:28px" data-mas="calPrev" aria-label="الشهر السابق">' + ICONS.arrowRight + '</button>' +
      '<button type="button" class="ico" style="width:28px;height:28px" data-mas="calNext" aria-label="الشهر التالي">' + ICONS.arrowLeft + '</button>' +
      '</div></div>' +
      '<div class="mas-cal-grid">' + cells + '</div></div>';
  }

  function renderHome() {
    const courses = getItems('courses', false);
    const pubCourses = courses.filter((c) => c.status === 'published').length;
    const draftCourses = courses.length - pubCourses;
    const draftCnt = getDraftCount();
    const cm = getCloudMetrics();
    const upcoming = getUpcomingDates();
    const pendingScheds = (Array.isArray(state.studio.schedules) ? state.studio.schedules : []).filter((s) => s.status === 'pending');
    const alertCnt = Array.isArray(state.alerts) ? state.alerts.length : 0;
    const unassignedCnt = getUnassignedItems().length;

    const q = state.homeCourseSearch.trim().toLowerCase();
    const visibleCourses = courses.filter((c) => {
      if (state.homeCourseFilter === 'published' && c.status !== 'published') return false;
      if (state.homeCourseFilter === 'draft' && c.status !== 'draft') return false;
      if (!q) return true;
      const hay = [c.title, c.draft && c.draft.code, c.draft && c.draft.instructor].join(' ').toLowerCase();
      return hay.includes(q);
    });

    // Row 1: Welcome & Global Action Strip
    let html = '<div class="mas-head">' +
      '<div class="mas-head-text"><h1>لوحة التحكم</h1>' +
      '<div class="mas-head-sub">' +
      '<span class="mas-num">' + pubCourses + ' مادة منشورة</span>' +
      '<span>·</span><span class="mas-num">' + draftCnt + ' مسودة بانتظار النشر</span>' +
      '<span>·</span><span class="mas-num">' + cm.driveReady + ' ملف جاهز على Drive</span>' +
      (cm.signedIn ? ('<span>·</span><span dir="ltr">' + esc(cm.email) + '</span>') : '') +
      '</div></div>' +
      '<div class="mas-head-actions">' +
      '<button type="button" class="outline" data-mas="openImportGeneral">' + ICONS.upload + '<span>استيراد General</span></button>' +
      '<button type="button" class="soft" data-mas="new" data-v="courses">+ إضافة مادة</button>' +
      (draftCnt > 0
        ? '<button type="button" class="primary" data-mas="pubAllDrafts">نشر التغييرات (' + draftCnt + ')</button>'
        : '<button type="button" class="primary" data-mas="pushCloudAll">نشر للسحابة</button>') +
      '</div></div>';

    // Row 2: 4 KPI Metric Cards
    const courseCompletion = courses.length > 0 ? Math.round((pubCourses / courses.length) * 100) : 100;
    html += '<section class="mas-kpi-grid" aria-label="المؤشرات الرئيسية">' +
      '<button type="button" class="mas-kpi-card" data-mas="go" data-v="courses">' +
      '<div class="mas-kpi-top"><span class="mas-kpi-icon">' + ICONS.folder + '</span><span class="mas-kpi-tag is-good mas-num">' + courseCompletion + '% منشور</span></div>' +
      '<div><div class="mas-kpi-val mas-num">' + courses.length + '</div><div class="mas-kpi-label">المواد الدراسية</div></div>' +
      '<div class="mas-kpi-meta mas-num">' + pubCourses + ' منشورة · ' + draftCourses + ' مسودة</div>' +
      '<div class="mas-progress-track"><span class="mas-progress-fill is-good" style="width:' + courseCompletion + '%"></span></div>' +
      '</button>' +

      '<button type="button" class="mas-kpi-card" data-mas="goSub" data-page="publish" data-sub="drive_queue">' +
      '<div class="mas-kpi-top"><span class="mas-kpi-icon is-info">' + ICONS.cloud + '</span><span class="mas-kpi-tag mas-num">' + cm.drivePct + '% جاهز</span></div>' +
      '<div><div class="mas-kpi-val mas-num">' + cm.driveReady + ' <small style="font-size:15px;font-weight:600;color:var(--mas-sub)">/ ' + cm.totalFiles + '</small></div><div class="mas-kpi-label">ملفات Google Drive</div></div>' +
      '<div class="mas-kpi-meta mas-num">' + (cm.pendingUploads > 0 ? (cm.pendingUploads + ' بانتظار الرفع') : 'كل الملفات المرفوعة متزامنة') + '</div>' +
      '<div class="mas-progress-track"><span class="mas-progress-fill" style="width:' + cm.drivePct + '%"></span></div>' +
      '</button>' +

      '<button type="button" class="mas-kpi-card" data-mas="goSub" data-page="publish" data-sub="drafts">' +
      '<div class="mas-kpi-top"><span class="mas-kpi-icon is-warn">' + ICONS.draft + '</span><span class="mas-kpi-tag ' + (draftCnt > 0 ? 'is-warn' : 'is-good') + '">' + (draftCnt > 0 ? 'بانتظار النشر' : 'متطابق') + '</span></div>' +
      '<div><div class="mas-kpi-val mas-num">' + draftCnt + '</div><div class="mas-kpi-label">مسودات غير منشورة</div></div>' +
      '<div class="mas-kpi-meta mas-num">إصدار الكتالوج الحالي: v' + state.catalogVersion + '</div>' +
      '<div class="mas-progress-track"><span class="mas-progress-fill ' + (draftCnt > 0 ? 'is-warn' : 'is-good') + '" style="width:' + (draftCnt > 0 ? Math.min(100, draftCnt * 12) : 100) + '%"></span></div>' +
      '</button>' +

      '<button type="button" class="mas-kpi-card" data-mas="go" data-v="grades">' +
      '<div class="mas-kpi-top"><span class="mas-kpi-icon is-good">' + ICONS.grades + '</span><span class="mas-kpi-tag mas-num">' + cm.activeUsers + ' طالب متزامن</span></div>' +
      '<div><div class="mas-kpi-val mas-num">' + cm.gradeSheets + '</div><div class="mas-kpi-label">كشوف الدرجات والطلاب</div></div>' +
      '<div class="mas-kpi-meta">عزل كامل للدرجات حسب الرقم الجامعي</div>' +
      '<div class="mas-progress-track"><span class="mas-progress-fill is-good" style="width:100%"></span></div>' +
      '</button>' +
      '</section>';

    // Row 3: 3-card Urgent Operational Queue Strip
    html += '<section class="mas-urgent-strip" aria-label="حالة التشغيل والمهام العاجلة">' +
      '<div class="mas-urgent-card">' +
      '<div class="mas-urgent-info"><span class="mas-urgent-ico ' + (cm.pendingUploads > 0 ? 'is-warn' : 'is-good') + '">' + ICONS.upload + '</span>' +
      '<div class="mas-urgent-text"><strong class="mas-num">' + cm.pendingUploads + '</strong><span>ملفات بانتظار الرفع لـ Drive</span></div></div>' +
      '<button type="button" class="mas-urgent-cta" data-mas="mirrorDrive">رفع الآن ←</button></div>' +

      '<div class="mas-urgent-card">' +
      '<div class="mas-urgent-info"><span class="mas-urgent-ico ' + (pendingScheds.length > 0 || upcoming.length > 0 ? 'is-warn' : '') + '">' + ICONS.calendar + '</span>' +
      '<div class="mas-urgent-text"><strong class="mas-num">' + (upcoming.length + pendingScheds.length) + '</strong><span>مواعيد قريبة ونشر مجدول</span></div></div>' +
      '<button type="button" class="mas-urgent-cta" data-mas="go" data-v="dates">مراجعة ←</button></div>' +

      '<div class="mas-urgent-card">' +
      '<div class="mas-urgent-info"><span class="mas-urgent-ico ' + (alertCnt > 0 ? 'is-bad' : 'is-good') + '">' + ICONS.alert + '</span>' +
      '<div class="mas-urgent-text"><strong class="mas-num">' + alertCnt + '</strong><span>' + (alertCnt > 0 ? 'تنبيهات نظام تحتاج مراجعة' : 'النظام والمزامنة سليمان') + '</span></div></div>' +
      '<button type="button" class="mas-urgent-cta" data-mas="goSub" data-page="system" data-sub="health">فحص وإصلاح ←</button></div>' +
      '</section>';

    // Row 4: Main 2-column Bento Grid
    let foldersBody = '';
    if (!visibleCourses.length) {
      foldersBody = '<div class="mas-empty"><strong>لا توجد مجلدات مواد مطابقة</strong>' +
        '<small>أضف أول مادة دراسية أو استورد مجلد General لتجميع محاضراتها وملفاتها ومواعيدها في مكان واحد.</small>' +
        '<button type="button" class="primary" data-mas="new" data-v="courses">+ إضافة مادة جديدة</button></div>';
    } else if (state.homeCourseView === 'cards') {
      foldersBody = '<div class="mas-folders-grid">' + visibleCourses.map((c) => renderCourseFolderCard(c)).join('') + '</div>';
    } else {
      foldersBody = '<div class="mas-table-wrap is-flush"><table class="mas-table"><thead><tr>' +
        '<th>المادة / المجلد</th><th>الحالة</th><th>جاهزية Drive</th><th style="width:142px">إجراء</th>' +
        '</tr></thead><tbody>' + visibleCourses.map((c) => {
          const st = getCourseStats(c);
          const col = getCourseColor(c);
          const code = (c.draft && c.draft.code) || '';
          const countsTxt = st.lecturesCount + ' محاضرة · ' + st.datesCount + ' موعد · ' + st.gradesCount + ' كشف';
          const subTxt = [code, countsTxt].filter(Boolean).join(' · ');
          const statusCls = st.pendingFiles > 0 ? 'is-draft' : (c.status === 'published' ? 'is-published' : 'is-draft');
          const statusLbl = st.pendingFiles > 0 ? 'يحتاج رفع' : (c.status === 'published' ? 'منشور' : 'مسودة');
          return '<tr>' +
            '<td><div class="mas-course-cell">' +
            '<span class="mas-folder-ico" style="--c:' + esc(col) + '">' + ICONS.folderFill + '</span>' +
            '<div class="mas-course-cell-meta">' +
            '<button type="button" class="mas-course-name-btn" data-mas="openCourse" data-v="' + esc(c.id) + '"><bdi>' + esc(c.title) + '</bdi></button>' +
            '<span class="mas-course-sub mas-num">' + esc(subTxt) + '</span>' +
            '</div></div></td>' +
            '<td><span class="mas-status-pill ' + statusCls + '">' + statusLbl + '</span></td>' +
            '<td><div class="mas-drive-meter">' +
            '<div class="mas-drive-meter-top"><span class="mas-num">' + st.readyFiles + '/' + st.filesCount + ' ملف</span><strong class="mas-num">' + st.drivePct + '%</strong></div>' +
            '<div class="mas-progress-track"><span class="mas-progress-fill ' + (st.drivePct === 100 ? 'is-good' : 'is-warn') + '" style="width:' + st.drivePct + '%"></span></div>' +
            '</div></td>' +
            '<td><div class="row tight">' +
            '<button type="button" class="soft" style="height:30px;padding:0 10px;font-size:12px" data-mas="openCourse" data-v="' + esc(c.id) + '">فتح المجلد ←</button>' +
            '<button type="button" class="ico" style="width:28px;height:28px" data-mas="edit" data-v="' + esc(c.id) + '" aria-label="تعديل ' + esc(c.title) + '">⋮</button>' +
            '</div></td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    const mainColHtml = '<div class="mas-bento-main">' +
      '<section class="mas-card-panel">' +
      '<div class="mas-panel-head">' +
      '<div><h2>مجلدات المواد (Course Folders)</h2><small>كل مادة تجمع محاضراتها وملفاتها ومواعيدها وكشوف درجاتها في مساحة واحدة</small></div>' +
      '<div class="row tight wrap">' +
      (unassignedCnt > 0 ? '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="openCourse" data-v="__unassigned__">عناصر غير مصنّفة (' + unassignedCnt + ')</button>' : '') +
      '<button type="button" class="mas-link-btn" data-mas="go" data-v="courses">عرض كل المجلدات ←</button>' +
      '</div></div>' +
      '<div class="mas-toolbar">' +
      '<div class="mas-tabs">' +
      [['all', 'الكل'], ['published', 'منشور'], ['draft', 'مسودة']].map(([k, lbl]) => (
        '<button type="button" class="mas-tab' + (state.homeCourseFilter === k ? ' is-on' : '') + '" data-mas="homeCFilter" data-v="' + k + '">' + lbl + '</button>'
      )).join('') + '</div>' +
      '<div class="row tight wrap">' +
      '<input class="mas-filter-input" style="width:190px" data-mas-home-q="1" value="' + esc(state.homeCourseSearch) + '" placeholder="بحث في المواد..." aria-label="بحث في المواد">' +
      '<button type="button" class="outline" style="height:36px;padding:0 11px;font-size:12.5px" data-mas="toggleHomeCView">' + (state.homeCourseView === 'rows' ? 'عرض مجلدات' : 'عرض جدول') + '</button>' +
      '</div></div>' +
      foldersBody +
      '</section></div>';

    // Side Column: Quick Actions Hub + Upcoming & Mini Calendar
    const quickActions = [
      { act: 'openImportGeneral', v: '', icon: 'upload', title: 'استيراد مجلد General', sub: 'ZIP أو مجلد مفكوك أو مسار محلي من Teams' },
      { act: 'mirrorDrive', v: '', icon: 'cloud', title: 'رفع الملفات الناقصة إلى Drive', sub: cm.pendingUploads > 0 ? (cm.pendingUploads + ' ملف محلي بانتظار الرفع السحابي') : 'مزامنة الملفات المحلية عبر Google Drive' },
      { act: 'openLegacyGrades', v: '', icon: 'grades', title: 'رفع وتحليل كشف درجات', sub: 'تحليل PDF أو Excel / CSV مع عزل الخصوصية' },
      { act: 'openPaste', v: 'dates', icon: 'paste', title: 'لصق جدول مواعيد أو محاضرات', sub: 'استيراد سريع بالنسخ واللصق من الجداول' },
      { act: 'pushCloudAll', v: '', icon: 'rocket', title: 'نشر الكتالوج والدرجات للسحابة', sub: 'تحديث النسخة السحابية المشتركة للطلاب' },
      { act: 'deployWeb', v: '', icon: 'phone', title: 'تحديث موقع الموبايل (Deploy)', sub: 'نشر آخر نسخة PWA على الاستضافة' },
    ];

    const quickActionsCard = '<section class="mas-card-panel">' +
      '<div class="mas-panel-head"><div><h2>الإجراءات السريعة</h2><small>العمليات الإدارية الأساسية بضغطة واحدة</small></div></div>' +
      '<div class="mas-qa-list">' + quickActions.map((qa) => (
        '<button type="button" class="mas-qa-btn" data-mas="' + qa.act + '" data-v="' + esc(qa.v) + '">' +
        '<span class="mas-qa-ico">' + (ICONS[qa.icon] || '') + '</span>' +
        '<span class="mas-qa-text"><strong>' + esc(qa.title) + '</strong><small>' + esc(qa.sub) + '</small></span>' +
        '</button>'
      )).join('') + '</div></section>';

    const upcomingItemsHtml = upcoming.length
      ? '<div class="mas-upcoming-list">' + upcoming.slice(0, 4).map((dt) => {
          const tKey = (dt.draft && dt.draft.type) || 'exam';
          const badgeCls = tKey === 'exam' ? 'is-bad' : (tKey === 'quiz' ? 'is-warn' : 'is-info');
          return '<div class="mas-upcoming-row">' +
            '<div style="min-width:0"><strong><bdi>' + esc(dt.title) + '</bdi></strong>' +
            '<small>' + esc(getCourseName(dt)) + ' · ' + esc(fmtShortDate(dt.draft && dt.draft.date)) + ((dt.draft && dt.draft.time) ? (' ' + esc(dt.draft.time)) : '') + '</small></div>' +
            '<span class="mas-state-badge ' + badgeCls + '">' + esc(DATE_TYPE_LABELS[tKey] || tKey) + '</span></div>';
        }).join('') + '</div>'
      : '<small class="muted">لا توجد امتحانات أو مواعيد قادمة مجدولة حالياً.</small>';

    const upcomingCard = '<section class="mas-card-panel">' +
      '<div class="mas-panel-head"><div><h2>المواعيد القادمة والتقويم</h2></div>' +
      '<button type="button" class="mas-link-btn" data-mas="go" data-v="dates">الكل ←</button></div>' +
      upcomingItemsHtml +
      renderMiniCalendar() +
      '</section>';

    html += '<div class="mas-bento-grid">' + mainColHtml + '<div class="mas-bento-side">' + quickActionsCard + upcomingCard + '</div></div>';
    return html;
  }

  /* ==================== HUB 2: COURSE FOLDERS HUB (LEVEL 1 & LEVEL 2) ==================== */
  function renderCourseFolderCard(c) {
    const st = getCourseStats(c);
    const col = getCourseColor(c);
    const code = (c.draft && c.draft.code) || '';
    const inst = (c.draft && c.draft.instructor) || '';
    return '<article class="mas-folder-card" style="--c:' + esc(col) + '">' +
      '<div class="mas-folder-card-top">' +
      '<div class="mas-course-cell">' +
      '<span class="mas-folder-ico is-lg" style="--c:' + esc(col) + '">' + ICONS.folderFill + '</span>' +
      '<div class="mas-folder-card-title">' +
      '<strong><bdi>' + esc(c.title) + '</bdi></strong>' +
      '<small>' + esc([code, inst].filter(Boolean).join(' · ') || 'مجلد مادة دراسية') + '</small>' +
      '</div></div>' +
      '<span class="mas-status-pill is-' + esc(c.status) + '">' + (c.status === 'published' ? 'منشور' : 'مسودة') + '</span>' +
      '</div>' +
      '<div class="mas-drive-meter">' +
      '<div class="mas-drive-meter-top"><span>جاهزية Google Drive</span><strong class="mas-num">' + st.readyFiles + '/' + st.filesCount + ' (' + st.drivePct + '%)</strong></div>' +
      '<div class="mas-progress-track"><span class="mas-progress-fill ' + (st.drivePct === 100 ? 'is-good' : 'is-warn') + '" style="width:' + st.drivePct + '%"></span></div>' +
      '</div>' +
      '<div class="mas-folder-stats">' +
      '<div class="mas-folder-stat"><strong class="mas-num">' + st.lecturesCount + '</strong><span>محاضرات</span></div>' +
      '<div class="mas-folder-stat"><strong class="mas-num">' + st.filesCount + '</strong><span>ملفات</span></div>' +
      '<div class="mas-folder-stat"><strong class="mas-num">' + st.datesCount + '</strong><span>مواعيد</span></div>' +
      '<div class="mas-folder-stat"><strong class="mas-num">' + st.gradesCount + '</strong><span>درجات</span></div>' +
      '</div>' +
      '<div class="mas-folder-card-foot">' +
      '<button type="button" class="primary" style="height:34px;padding:0 14px;font-size:12.5px;flex:1" data-mas="openCourse" data-v="' + esc(c.id) + '">فتح مجلد المادة ←</button>' +
      '<button type="button" class="outline" style="height:34px;padding:0 10px;font-size:12px" data-mas="edit" data-v="' + esc(c.id) + '">تعديل</button>' +
      '</div></article>';
  }

  function renderCoursesLevel1() {
    const list = filteredRows('courses');
    const unassigned = getUnassignedItems();

    let html = '<div class="mas-head">' +
      '<div class="mas-head-text"><h1>مجلدات المواد الدراسية</h1>' +
      '<div class="mas-head-sub">اضغط على أي مجلد مادة لفتح مساحة العمل الموحدة (المحاضرات، الملفات، المواعيد، الدرجات، والإعدادات)</div></div>' +
      '<div class="mas-head-actions">' +
      '<button type="button" class="outline" data-mas="cleanCatalogNoise">تنظيف التكرار والضوضاء</button>' +
      '<button type="button" class="outline" data-mas="openOneDriveSync">' + ICONS.cloud + '<span>مزامنة Teams التلقائية</span></button>' +
      '<button type="button" class="outline" data-mas="openImportGeneral">' + ICONS.upload + '<span>استيراد General</span></button>' +
      '<button type="button" class="outline" data-mas="openPaste" data-v="courses">لصق مواد من جدول</button>' +
      '<button type="button" class="primary" data-mas="new" data-v="courses">+ إضافة مادة جديدة</button>' +
      '</div></div>';

    html += '<div class="mas-toolbar">' +
      '<div class="mas-tabs">' +
      [['all', 'الكل'], ['published', 'منشور'], ['draft', 'مسودة'], ['pinned', 'مثبّت']].map(([k, lbl]) => (
        '<button type="button" class="mas-tab' + (state.tab === k ? ' is-on' : '') + '" data-mas="tab" data-v="' + k + '">' + lbl + '</button>'
      )).join('') + '</div>' +
      '<div class="row tight wrap">' +
      '<input class="mas-filter-input" data-mas-filter="search" value="' + esc(state.search) + '" placeholder="بحث باسم المادة أو الكود أو المحاضر..." aria-label="بحث في المواد">' +
      '<button type="button" class="outline" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="toggleCourseView">' + (state.courseView === 'cards' ? 'عرض جدول' : 'عرض مجلدات') + '</button>' +
      '</div></div>';

    if (state.courseView === 'rows') {
      html += renderBulkBar();
      html += '<div class="mas-table-wrap"><table class="mas-table"><thead><tr>' +
        '<th>المادة</th><th>المحاضر</th><th>جاهزية Drive</th><th>المحاضرات · المواعيد · الدرجات</th><th>الحالة</th><th style="width:170px">إجراءات</th>' +
        '</tr></thead><tbody>' +
        (list.length ? list.map((c) => {
          const st = getCourseStats(c);
          const col = getCourseColor(c);
          return '<tr>' +
            '<td><div class="mas-course-cell"><span class="mas-folder-ico" style="--c:' + esc(col) + '">' + ICONS.folderFill + '</span>' +
            '<div class="mas-course-cell-meta"><button type="button" class="mas-course-name-btn" data-mas="openCourse" data-v="' + esc(c.id) + '"><bdi>' + esc(c.title) + '</bdi></button>' +
            '<span class="mas-course-sub">' + esc((c.draft && c.draft.code) || 'بدون كود') + '</span></div></div></td>' +
            '<td>' + esc((c.draft && c.draft.instructor) || '—') + '</td>' +
            '<td class="mas-num">' + st.readyFiles + '/' + st.filesCount + ' (' + st.drivePct + '%)</td>' +
            '<td class="mas-num">' + st.lecturesCount + ' · ' + st.datesCount + ' · ' + st.gradesCount + '</td>' +
            '<td><span class="mas-status-pill is-' + esc(c.status) + '">' + (c.status === 'published' ? 'منشور' : 'مسودة') + '</span></td>' +
            '<td><div class="row tight">' +
            '<button type="button" class="soft" style="height:30px;padding:0 10px;font-size:12px" data-mas="openCourse" data-v="' + esc(c.id) + '">فتح</button>' +
            '<button type="button" class="outline" style="height:30px;padding:0 9px;font-size:12px" data-mas="edit" data-v="' + esc(c.id) + '">تعديل</button>' +
            '<button type="button" class="ico" style="width:28px;height:28px;color:var(--mas-bad)" data-mas="trashOne" data-v="' + esc(c.id) + '" aria-label="نقل للسلة">×</button>' +
            '</div></td></tr>';
        }).join('') : '<tr><td colspan="6" style="text-align:center;color:var(--mas-sub);padding:24px">لا توجد مواد مطابقة حالياً.</td></tr>') +
        '</tbody></table></div>';
    } else {
      const unassignedCard = '<article class="mas-folder-card" style="--c:#a09fb2">' +
        '<div class="mas-folder-card-top">' +
        '<div class="mas-course-cell">' +
        '<span class="mas-folder-ico is-lg" style="--c:#a09fb2">' + ICONS.folderFill + '</span>' +
        '<div class="mas-folder-card-title"><strong>ملفات وعناصر غير مصنّفة (عام)</strong><small>انقل العناصر إلى مجلد مادتها بنقرة واحدة</small></div></div>' +
        '<span class="mas-status-pill mas-num">' + unassigned.length + ' عنصر</span>' +
        '</div>' +
        '<div class="mas-kpi-meta">أي ملفات أو محاضرات أو مواعيد لم تُربط بمادة تظهر هنا حتى لا تضيع أبداً.</div>' +
        '<div class="mas-folder-card-foot">' +
        '<button type="button" class="outline" style="height:34px;padding:0 14px;font-size:12.5px;flex:1" data-mas="openCourse" data-v="__unassigned__">فتح المجلد العام ←</button>' +
        '</div></article>';

      html += '<div class="mas-folders-grid">' +
        list.map((c) => renderCourseFolderCard(c)).join('') +
        unassignedCard +
        '</div>';
    }

    return html;
  }

  function renderUnassignedWorkspace() {
    const items = filteredRows('', getUnassignedItems());
    return '<div class="mas-course-hero">' +
      '<div class="mas-course-hero-id">' +
      '<span class="mas-folder-ico is-lg" style="--c:#a09fb2">' + ICONS.folderFill + '</span>' +
      '<div class="mas-course-hero-meta">' +
      '<h1>ملفات وعناصر غير مصنّفة (عام)</h1>' +
      '<div class="mas-course-hero-sub"><span>حدد العناصر واضغط «تعديل / نقل لمادة» لنقلها مباشرة داخل مجلد المادة المناسب</span></div>' +
      '</div></div>' +
      '<div class="mas-head-actions">' +
      '<button type="button" class="outline" data-mas="backToCourses">← كل المواد</button>' +
      '</div></div>' +
      '<div class="mas-toolbar">' +
      '<div class="mas-tabs">' +
      [['all', 'الكل'], ['draft', 'مسودة'], ['published', 'منشور']].map(([k, lbl]) => (
        '<button type="button" class="mas-tab' + (state.tab === k ? ' is-on' : '') + '" data-mas="tab" data-v="' + k + '">' + lbl + '</button>'
      )).join('') + '</div>' +
      '<input class="mas-filter-input" data-mas-filter="search" value="' + esc(state.search) + '" placeholder="بحث في العناصر العامة...">' +
      '</div>' +
      renderBulkBar() +
      renderTableOrCards(items, 12, {
        emptyTitle: 'كل العناصر منظّمة داخل مجلدات المواد',
        emptyHint: 'لا توجد ملفات أو مواعيد غير مصنّفة حالياً.',
      });
  }

  function renderCourseDrillDown() {
    if (state.activeCourseId === '__unassigned__') return renderUnassignedWorkspace();
    const course = getCourseById(state.activeCourseId);
    if (!course) {
      state.activeCourseId = '';
      return renderCoursesLevel1();
    }

    const col = getCourseColor(course);
    const st = getCourseStats(course);
    const d = course.draft || {};
    const allItems = getItems('', false);
    const courseLecturesFiles = allItems.filter((x) => (x.kind === 'content' || x.kind === 'files') && x.courseId === course.id);
    const courseDates = allItems.filter((x) => x.kind === 'dates' && x.courseId === course.id);
    const courseGrades = allItems.filter((x) => x.kind === 'grades' && x.courseId === course.id);
    const coursePubGrades = getPublishedSheetsForCourse(course.id);

    let html = '<div class="mas-course-hero">' +
      '<div class="mas-course-hero-id">' +
      '<span class="mas-folder-ico is-lg" style="--c:' + esc(col) + '">' + ICONS.folderFill + '</span>' +
      '<div class="mas-course-hero-meta">' +
      '<h1><bdi>' + esc(course.title) + '</bdi>' +
      (d.code ? '<span class="mas-badge" dir="ltr">' + esc(d.code) + '</span>' : '') +
      '<span class="mas-status-pill is-' + esc(course.status) + '">' + (course.status === 'published' ? 'منشور' : 'مسودة') + '</span></h1>' +
      '<div class="mas-course-hero-sub">' +
      '<span>المحاضر: <strong>' + esc(d.instructor || 'غير محدد') + '</strong></span>' +
      '<span>·</span><span class="mas-num">Drive: ' + st.readyFiles + '/' + st.filesCount + ' (' + st.drivePct + '%)</span>' +
      (d.scheduleSummary ? ('<span>·</span><span>' + esc(d.scheduleSummary) + '</span>') : '') +
      '</div></div></div>' +
      '<div class="mas-head-actions">' +
      '<button type="button" class="outline" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="backToCourses">← كل المواد</button>' +
      '<button type="button" class="outline" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="openImportGeneral" data-v="' + esc(course.id) + '">' + ICONS.upload + '<span>استيراد General</span></button>' +
      '<button type="button" class="outline" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="edit" data-v="' + esc(course.id) + '">تعديل المادة</button>' +
      (st.draftsCount > 0 ? '<button type="button" class="primary" style="height:36px;padding:0 14px;font-size:12.5px" data-mas="pubCourse" data-v="' + esc(course.id) + '">نشر المادة (' + st.draftsCount + ')</button>' : '') +
      '</div></div>';

    // 4 Internal Course Tabs
    const cTabs = [
      ['lectures_files', 'المحاضرات والملفات', courseLecturesFiles.length],
      ['dates', 'المواعيد والامتحانات', courseDates.length],
      ['grades', 'كشوف الدرجات', courseGrades.length + coursePubGrades.length],
      ['course_settings', 'إعدادات المادة', null],
    ];
    html += '<div class="mas-toolbar">' +
      '<div class="mas-subtabs" role="tablist" aria-label="أقسام المادة">' +
      cTabs.map(([id, lbl, cnt]) => (
        '<button type="button" role="tab" aria-selected="' + (state.courseTab === id ? 'true' : 'false') + '" class="mas-subtab' + (state.courseTab === id ? ' is-on' : '') + '" data-mas="courseTab" data-v="' + id + '">' +
        '<span>' + lbl + '</span>' + (cnt !== null ? '<span class="mas-subtab-cnt mas-num">' + cnt + '</span>' : '') + '</button>'
      )).join('') + '</div>' +
      '<div class="row tight wrap">' +
      (state.courseTab === 'lectures_files'
        ? '<button type="button" class="soft" data-mas="newInCourse" data-kind="content" data-course="' + esc(course.id) + '">+ محاضرة</button>' +
          '<button type="button" class="primary" data-mas="newInCourse" data-kind="files" data-course="' + esc(course.id) + '">+ ملف</button>'
        : state.courseTab === 'dates'
          ? '<button type="button" class="outline" data-mas="openPaste" data-v="dates">لصق مواعيد</button>' +
            '<button type="button" class="primary" data-mas="newInCourse" data-kind="dates" data-course="' + esc(course.id) + '">+ إضافة موعد</button>'
          : state.courseTab === 'grades'
            ? '<button type="button" class="outline" data-mas="openGradeUpload" data-v="' + esc(course.id) + '">رفع / تحليل PDF أو Excel</button>' +
              '<button type="button" class="primary" data-mas="newInCourse" data-kind="grades" data-course="' + esc(course.id) + '">+ كشف درجات</button>'
            : '') +
      '</div></div>';

    if (state.courseTab === 'lectures_files') {
      const folderCounts = new Map();
      for (const it of courseLecturesFiles) {
        const fn = getItemFolder(it);
        folderCounts.set(fn, (folderCounts.get(fn) || 0) + 1);
      }
      const folders = Array.from(folderCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      const subset = state.folderFilter
        ? courseLecturesFiles.filter((x) => getItemFolder(x) === state.folderFilter)
        : courseLecturesFiles;
      const list = filteredRows('', subset);

      html += '<div class="mas-toolbar">' +
        '<div class="mas-folder-chips">' +
        '<button type="button" class="mas-folder-chip' + (!state.folderFilter ? ' is-on' : '') + '" data-mas="folderFilter" data-v="">كل المجلدات (' + courseLecturesFiles.length + ')</button>' +
        folders.map(([fn, cnt]) => (
          '<button type="button" class="mas-folder-chip' + (state.folderFilter === fn ? ' is-on' : '') + '" data-mas="folderFilter" data-v="' + esc(fn) + '">' +
          ICONS.folder + '<span><bdi>' + esc(fn) + '</bdi> (' + cnt + ')</span></button>'
        )).join('') + '</div>' +
        '<div class="row tight wrap">' +
        '<input class="mas-filter-input" data-mas-filter="search" value="' + esc(state.search) + '" placeholder="بحث في محاضرات وملفات المادة...">' +
        '<button type="button" class="outline" style="height:36px;padding:0 11px;font-size:12.5px" data-mas="toggleLayout">' + (state.layout === 'rows' ? 'عرض كروت' : 'عرض جدول') + '</button>' +
        '</div></div>' +
        renderBulkBar() +
        renderTableOrCards(list, 12, {
          hideCourse: true,
          midLabel: 'المجلد',
          emptyTitle: 'لا توجد محاضرات أو ملفات داخل هذا المجلد بعد',
          emptyHint: 'أضف محاضرة أو استورد مجلد General من Teams لتعبئة هذه المادة تلقائياً.',
          emptyAction: '<button type="button" class="primary" data-mas="openImportGeneral" data-v="' + esc(course.id) + '">استيراد مجلد General لهذه المادة</button>',
        });
    } else if (state.courseTab === 'dates') {
      const list = filteredRows('dates', courseDates);
      html += '<div class="mas-toolbar">' +
        '<div class="mas-tabs">' +
        [['all', 'الكل'], ['upcoming', 'قادم'], ['undated', 'بدون تاريخ'], ['draft', 'مسودة'], ['published', 'منشور']].map(([k, lbl]) => (
          '<button type="button" class="mas-tab' + (state.tab === k ? ' is-on' : '') + '" data-mas="tab" data-v="' + k + '">' + lbl + '</button>'
        )).join('') + '</div>' +
        '<input class="mas-filter-input" data-mas-filter="search" value="' + esc(state.search) + '" placeholder="بحث في مواعيد المادة...">' +
        '</div>' +
        renderBulkBar() +
        renderTableOrCards(list, 12, {
          hideCourse: true,
          midLabel: 'القاعة / المكان',
          emptyTitle: 'لا توجد امتحانات أو مواعيد لهذه المادة بعد',
          emptyHint: 'أضف امتحاناً أو كويزاً أو الصق جدول المواعيد مباشرة.',
        });
    } else if (state.courseTab === 'grades') {
      const list = filteredRows('grades', courseGrades);
      if (coursePubGrades.length) {
        html += renderPublishedSheetsTable(coursePubGrades, { hideCourse: true, title: 'كشوف الدرجات الرسمية المعزولة (' + coursePubGrades.length + ')' });
      }
      if (list.length || !coursePubGrades.length) {
        html += renderBulkBar() +
          renderTableOrCards(list, 12, {
            hideCourse: true,
            midLabel: 'الدرجة العظمى',
            emptyTitle: 'لا توجد كشوف درجات مسجّلة لهذه المادة بعد',
            emptyHint: 'ارفع ملف PDF أو Excel لتحليله وتجميعه داخل مجلد هذه المادة مع عزل كل درجة حسب الرقم الجامعي.',
            emptyAction: '<button type="button" class="primary" data-mas="openGradeUpload" data-v="' + esc(course.id) + '">رفع وتحليل كشف درجات لهذه المادة</button>',
          });
      }
    } else {
      html += '<div class="mas-settings-grid">' +
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><h2>بيانات المادة الأساسية</h2><button type="button" class="soft" style="height:32px;padding:0 12px;font-size:12px" data-mas="edit" data-v="' + esc(course.id) + '">تعديل البيانات</button></div>' +
        '<div class="mas-diff-row"><span class="muted">اسم المادة</span><strong><bdi>' + esc(course.title) + '</bdi></strong></div>' +
        '<div class="mas-diff-row"><span class="muted">كود المادة</span><strong dir="ltr">' + esc(d.code || '—') + '</strong></div>' +
        '<div class="mas-diff-row"><span class="muted">المحاضر</span><strong>' + esc(d.instructor || '—') + '</strong></div>' +
        '<div class="mas-diff-row"><span class="muted">ملخص الجدول</span><strong>' + esc(d.scheduleSummary || '—') + '</strong></div>' +
        '<div class="mas-diff-row"><span class="muted">لون المجلد</span><span style="display:inline-flex;align-items:center;gap:6px"><span style="width:14px;height:14px;border-radius:4px;background:' + esc(col) + ';display:inline-block"></span><span dir="ltr">' + esc(col) + '</span></span></div>' +
        '</section>' +
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><h2>النشر وإدارة المجلد</h2></div>' +
        '<small class="muted">أي تعديلات داخل المادة تُحفظ كمسودات حتى تنشرها للطلاب. حذف المادة ينقلها بأمان إلى سلة المحذوفات.</small>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="primary" data-mas="pubCourse" data-v="' + esc(course.id) + '">نشر كل مسودات المادة (' + st.draftsCount + ')</button>' +
        '<button type="button" class="outline" data-mas="openImportGeneral" data-v="' + esc(course.id) + '">استيراد مجلد General</button>' +
        '<button type="button" class="danger" data-mas="trashOne" data-v="' + esc(course.id) + '">نقل المادة للسلة</button>' +
        '</div></section></div>';
    }

    return html;
  }

  /* ==================== HUB 3: MASTER ACADEMIC SCHEDULE ==================== */
  function renderDatesHub() {
    const list = filteredRows('dates');
    const courseOpts = '<option value="">كل المواد</option>' + getItems('courses', false).map((c) => (
      '<option value="' + esc(c.id) + '"' + (state.courseFilter === c.id ? ' selected' : '') + '>' + esc(c.title) + '</option>'
    )).join('');

    return '<div class="mas-head">' +
      '<div class="mas-head-text"><h1>الجدول والمواعيد</h1>' +
      '<div class="mas-head-sub">عرض موحّد لكل الامتحانات والكويزات والتسليمات عبر جميع المواد الدراسية</div></div>' +
      '<div class="mas-head-actions">' +
      '<button type="button" class="outline" data-mas="cleanCatalogNoise">تنظيف التكرار والضوضاء</button>' +
      '<button type="button" class="outline" data-mas="openPaste" data-v="dates">لصق من جدول</button>' +
      '<button type="button" class="primary" data-mas="new" data-v="dates">+ إضافة موعد</button>' +
      '</div></div>' +
      '<div class="mas-toolbar">' +
      '<div class="mas-tabs">' +
      [['all', 'الكل'], ['upcoming', 'قادم'], ['undated', 'بدون تاريخ'], ['draft', 'مسودة'], ['published', 'منشور']].map(([k, lbl]) => (
        '<button type="button" class="mas-tab' + (state.tab === k ? ' is-on' : '') + '" data-mas="tab" data-v="' + k + '">' + lbl + '</button>'
      )).join('') + '</div>' +
      '<div class="row tight wrap">' +
      '<input class="mas-filter-input" data-mas-filter="search" value="' + esc(state.search) + '" placeholder="بحث في المواعيد والقاعات...">' +
      '<select class="mas-filter-input" style="width:auto;min-width:150px" data-mas-filter="course" aria-label="تصفية حسب المادة">' + courseOpts + '</select>' +
      '<button type="button" class="outline" style="height:36px;padding:0 11px;font-size:12.5px" data-mas="toggleLayout">' + (state.layout === 'rows' ? 'عرض كروت' : 'عرض جدول') + '</button>' +
      '</div></div>' +
      renderBulkBar() +
      renderTableOrCards(list, 10, {
        emptyTitle: 'لا توجد مواعيد مطابقة',
        emptyHint: 'أضف امتحاناً أو الصق جدول الامتحانات من Excel / Word مباشرة.',
      });
  }

  /* ==================== HUB 4: GRADES & STUDENTS CENTER ==================== */
  function renderPublishedSheetsTable(pubList, opts) {
    const o = opts || {};
    const list = Array.isArray(pubList) ? pubList : [];
    if (!list.length) return '';
    return '<section class="mas-card-panel">' +
      '<div class="mas-panel-head"><div><h2>' + esc(o.title || ('كشوف الدرجات الرسمية المعزولة (' + list.length + ')')) + '</h2>' +
      '<small>اضغط «تعديل الدرجات» لتعديل درجات الطلاب أو إضافة/حذف طالب أو نقل الكشف لمادة أخرى</small></div></div>' +
      '<div class="mas-table-wrap is-flush"><table class="mas-table"><thead><tr>' +
      '<th>اسم التقييم</th>' +
      (o.hideCourse ? '' : '<th>المادة</th>') +
      '<th>الدرجة العظمى</th><th>عدد الطلاب</th><th>آخر تحديث</th><th>الحالة</th><th style="width:175px">إجراءات</th>' +
      '</tr></thead><tbody>' +
      list.map((sh) => (
        '<tr>' +
        '<td><strong><bdi>' + esc(sh.assessmentName || 'تقييم') + '</bdi></strong></td>' +
        (o.hideCourse ? '' : '<td><bdi>' + esc(sh.courseName || 'عام') + '</bdi></td>') +
        '<td class="mas-num">' + Number(sh.maxScore || 0) + '</td>' +
        '<td class="mas-num">' + Number(sh.studentCount || 0) + ' طالب</td>' +
        '<td class="mas-num">' + esc(fmtDateTime(sh.updatedAt)) + '</td>' +
        '<td><span class="mas-status-pill is-published">منشور ومعزول ✓</span></td>' +
        '<td><div class="row tight">' +
        '<button type="button" class="soft" style="height:30px;padding:0 10px;font-size:12px" data-mas="editPubSheet" data-v="' + esc(sh.id) + '">تعديل الدرجات</button>' +
        '<button type="button" class="ico" style="width:28px;height:28px;color:var(--mas-bad)" data-mas="delPubSheet" data-v="' + esc(sh.id) + '" title="حذف الكشف" aria-label="حذف ' + esc(sh.assessmentName || 'الكشف') + '">×</button>' +
        '</div></td></tr>'
      )).join('') +
      '</tbody></table></div></section>';
  }

  function renderGradeCourseFolderCard(folder) {
    const col = folder.color || '#bba6ff';
    const allLabels = [
      ...folder.publishedSheets.map((s) => ({ title: s.assessmentName || 'تقييم', max: s.maxScore })),
      ...folder.draftSheets.map((d) => ({ title: d.title || 'مسودة', max: (d.draft && d.draft.maxScore) || 10 })),
    ];
    const chipsHtml = allLabels.length
      ? allLabels.slice(0, 3).map((x) => (
          '<span class="mas-grade-chip"><bdi>' + esc(x.title) + '</bdi><small class="mas-num">' + Number(x.max || 0) + '</small></span>'
        )).join('') + (allLabels.length > 3 ? '<span class="mas-grade-chip is-more mas-num">+' + (allLabels.length - 3) + ' أخرى</span>' : '')
      : '<span class="muted" style="font-size:12px">لا توجد كشوف درجات مرفوعة لهذه المادة بعد</span>';

    const pillCls = folder.publishedSheets.length > 0 ? 'is-published' : (folder.draftSheets.length > 0 ? 'is-draft' : '');
    const pillLbl = folder.totalSheets > 0 ? (folder.totalSheets + ' كشف') : 'فارغ';
    const uploadCourseTarget = (folder.isCustom || folder.isUnassigned) ? '' : folder.id;

    return '<article class="mas-folder-card" style="--c:' + esc(col) + '">' +
      '<div class="mas-folder-card-top">' +
      '<div class="mas-course-cell">' +
      '<span class="mas-folder-ico is-lg" style="--c:' + esc(col) + '">' + ICONS.folderFill + '</span>' +
      '<div class="mas-folder-card-title">' +
      '<strong><bdi>' + esc(folder.title) + '</bdi></strong>' +
      '<small>' + esc([folder.code, folder.instructor].filter(Boolean).join(' · ') || (folder.isUnassigned ? 'كشوف بدون مادة محددة' : 'مجلد درجات المادة')) + '</small>' +
      '</div></div>' +
      '<span class="mas-status-pill mas-num ' + pillCls + '">' + pillLbl + '</span>' +
      '</div>' +
      '<div class="mas-folder-stats is-3">' +
      '<div class="mas-folder-stat"><strong class="mas-num">' + folder.publishedSheets.length + '</strong><span>منشور</span></div>' +
      '<div class="mas-folder-stat"><strong class="mas-num">' + folder.totalStudents + '</strong><span>سجل طالب</span></div>' +
      '<div class="mas-folder-stat"><strong class="mas-num">' + folder.draftSheets.length + '</strong><span>مسودة</span></div>' +
      '</div>' +
      '<div class="mas-grade-chips">' + chipsHtml + '</div>' +
      '<div class="mas-folder-card-foot">' +
      '<button type="button" class="primary" style="height:34px;padding:0 14px;font-size:12.5px;flex:1" data-mas="openGradesCourse" data-v="' + esc(folder.id) + '">فتح مجلد الدرجات ←</button>' +
      '<button type="button" class="outline" style="height:34px;padding:0 10px;font-size:12px" data-mas="openGradeUpload" data-v="' + esc(uploadCourseTarget) + '" data-cname="' + esc(folder.isCustom ? folder.title : '') + '">+ رفع كشف</button>' +
      '</div></article>';
  }

  function renderGradesHub() {
    const sub = state.subTabs.grades || 'sheets';
    const allStudioGrades = getItems('grades', false);
    const allPubSheets = Array.isArray(state.adminGradeSheets) ? state.adminGradeSheets : [];
    const totalSheetsCount = allStudioGrades.length + allPubSheets.length;
    const ud = state.usersData;
    const sum = (ud && ud.summary) || {};
    const totalUsers = Number(sum.totalUsers || sum.total || 0);
    const activeGradesCourse = state.gradesCourseId || '';
    const uploadDefaultCourse = (activeGradesCourse && !activeGradesCourse.startsWith('__')) ? activeGradesCourse : '';

    let html = '<div class="mas-head">' +
      '<div class="mas-head-text"><h1>مركز الدرجات والطلاب</h1>' +
      '<div class="mas-head-sub">إدارة كشوف الدرجات المعزولة مجمّعة في مجلدات حسب المادة، فك ربط الأرقام الجامعية، ومتابعة تشخيص الطلاب</div></div>' +
      '<div class="mas-head-actions">' +
      '<button type="button" class="outline" data-mas="openOneDriveSync">' + ICONS.cloud + '<span>مزامنة الدرجات تلقائياً (OneDrive)</span></button>' +
      '<button type="button" class="outline" data-mas="openGradeUpload" data-v="' + esc(uploadDefaultCourse) + '">رفع / تحليل PDF أو Excel</button>' +
      '<button type="button" class="primary" data-mas="newInCourse" data-kind="grades" data-course="' + esc(uploadDefaultCourse) + '">+ إضافة كشف درجات</button>' +
      '</div></div>';

    html += '<div class="mas-subtabs" role="tablist">' +
      [
        ['sheets', 'كشوف الدرجات', totalSheetsCount],
        ['control', 'مركز التحكم (Supabase)', null],
        ['claims', 'فك ربط الرقم الجامعي', null],
        ['users', 'المستخدمون والتشخيص', totalUsers || null],
      ].map(([id, lbl, cnt]) => (
        '<button type="button" role="tab" aria-selected="' + (sub === id ? 'true' : 'false') + '" class="mas-subtab' + (sub === id ? ' is-on' : '') + '" data-mas="subTab" data-hub="grades" data-v="' + id + '">' +
        '<span>' + lbl + '</span>' + (cnt !== null ? '<span class="mas-subtab-cnt mas-num">' + cnt + '</span>' : '') + '</button>'
      )).join('') + '</div>';

    if (sub === 'sheets') {
      const folders = buildGradeCourseFolders();
      const q = state.search.trim().toLowerCase();

      if (activeGradesCourse) {
        const folder = folders.find((f) => f.id === activeGradesCourse) || null;
        if (!folder) {
          state.gradesCourseId = '';
        } else {
          const pubFiltered = folder.publishedSheets.filter((sh) => {
            if (state.tab === 'draft') return false;
            if (!q) return true;
            return [sh.assessmentName, sh.courseName, sh.courseCode].join(' ').toLowerCase().includes(q);
          });
          const draftFiltered = filteredRows('grades', folder.draftSheets);
          const col = folder.color || '#bba6ff';
          const targetCid = (folder.isCustom || folder.isUnassigned) ? '' : folder.id;

          html += '<div class="mas-course-hero">' +
            '<div class="mas-course-hero-id">' +
            '<span class="mas-folder-ico is-lg" style="--c:' + esc(col) + '">' + ICONS.folderFill + '</span>' +
            '<div class="mas-course-hero-meta">' +
            '<h1><bdi>' + esc(folder.title) + '</bdi>' +
            (folder.code ? '<span class="mas-badge" dir="ltr">' + esc(folder.code) + '</span>' : '') +
            '<span class="mas-status-pill is-published mas-num">' + folder.totalSheets + ' كشف درجات</span></h1>' +
            '<div class="mas-course-hero-sub">' +
            '<span class="mas-num">' + folder.publishedSheets.length + ' منشور ومعزول</span>' +
            '<span>·</span><span class="mas-num">' + folder.totalStudents + ' سجل طالب</span>' +
            '<span>·</span><span class="mas-num">' + folder.draftSheets.length + ' مسودة</span>' +
            '</div></div></div>' +
            '<div class="mas-head-actions">' +
            '<button type="button" class="outline" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="gradesBack">← كل مجلدات المواد</button>' +
            '<button type="button" class="soft" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="openGradeUpload" data-v="' + esc(targetCid) + '" data-cname="' + esc(folder.isCustom ? folder.title : '') + '">رفع PDF / Excel للمادة</button>' +
            '</div></div>';

          html += '<div class="mas-toolbar">' +
            '<div class="mas-tabs">' +
            [['all', 'الكل'], ['published', 'منشور'], ['draft', 'مسودة']].map(([k, lbl]) => (
              '<button type="button" class="mas-tab' + (state.tab === k ? ' is-on' : '') + '" data-mas="tab" data-v="' + k + '">' + lbl + '</button>'
            )).join('') + '</div>' +
            '<div class="row tight wrap">' +
            '<input class="mas-filter-input" data-mas-filter="search" value="' + esc(state.search) + '" placeholder="بحث في كشوف هذه المادة...">' +
            '<button type="button" class="outline" style="height:36px;padding:0 11px;font-size:12.5px" data-mas="openPaste" data-v="grades">لصق من جدول</button>' +
            '</div></div>';

          if (pubFiltered.length) {
            html += renderPublishedSheetsTable(pubFiltered, {
              hideCourse: true,
              title: 'كشوف درجات ' + folder.title + ' الرسمية (' + pubFiltered.length + ')',
            });
          }
          if (draftFiltered.length) {
            html += renderBulkBar() +
              renderTableOrCards(draftFiltered, 10, {
                hideCourse: true,
                midLabel: 'الدرجة العظمى',
              });
          }
          if (!pubFiltered.length && !draftFiltered.length) {
            html += '<div class="mas-empty"><strong>لا توجد كشوف درجات داخل مجلد «' + esc(folder.title) + '» بعد</strong>' +
              '<small>ارفع ملف PDF أو Excel لهذه المادة لتظهر كل كشوفها هنا مجمّعة وجاهزة للتعديل بسهولة.</small>' +
              '<button type="button" class="primary" data-mas="openGradeUpload" data-v="' + esc(targetCid) + '" data-cname="' + esc(folder.isCustom ? folder.title : '') + '">رفع وتحليل كشف درجات لهذه المادة</button></div>';
          }
          return html;
        }
      }

      const courseOpts = '<option value="">كل المواد</option>' + getItems('courses', false).map((c) => (
        '<option value="' + esc(c.id) + '"' + (state.courseFilter === c.id ? ' selected' : '') + '>' + esc(c.title) + '</option>'
      )).join('');

      html += '<div class="mas-toolbar">' +
        '<div class="mas-tabs">' +
        [['all', 'الكل'], ['published', 'منشور'], ['draft', 'مسودة']].map(([k, lbl]) => (
          '<button type="button" class="mas-tab' + (state.tab === k ? ' is-on' : '') + '" data-mas="tab" data-v="' + k + '">' + lbl + '</button>'
        )).join('') + '</div>' +
        '<div class="row tight wrap">' +
        '<input class="mas-filter-input" data-mas-filter="search" value="' + esc(state.search) + '" placeholder="بحث باسم المادة أو كشف الدرجات...">' +
        '<select class="mas-filter-input" style="width:auto;min-width:150px" data-mas-filter="course" aria-label="تصفية المادة">' + courseOpts + '</select>' +
        '<button type="button" class="outline" style="height:36px;padding:0 11px;font-size:12.5px" data-mas="toggleGradesView">' + (state.gradesView === 'folders' ? 'عرض كل الكشوف' : 'عرض مجلدات المواد') + '</button>' +
        '<button type="button" class="outline" style="height:36px;padding:0 11px;font-size:12.5px" data-mas="openPaste" data-v="grades">لصق من جدول</button>' +
        '</div></div>';

      if (state.gradesView === 'folders') {
        const visibleFolders = folders.filter((f) => {
          if (state.courseFilter && f.id !== state.courseFilter) return false;
          if (state.tab === 'published' && f.publishedSheets.length === 0) return false;
          if (state.tab === 'draft' && f.draftSheets.length === 0) return false;
          if (!q) return true;
          const hay = [
            f.title, f.code, f.instructor,
            ...f.publishedSheets.map((s) => s.assessmentName),
            ...f.draftSheets.map((d) => d.title),
          ].join(' ').toLowerCase();
          return hay.includes(q);
        });

        if (visibleFolders.length) {
          html += '<div class="mas-folders-grid">' + visibleFolders.map((f) => renderGradeCourseFolderCard(f)).join('') + '</div>';
        } else {
          html += '<div class="mas-empty"><strong>لا توجد مجلدات مواد مطابقة</strong>' +
            '<small>أضف مواد دراسية أو ارفع كشف PDF / Excel ليُجمع تلقائياً داخل مجلد مادته.</small>' +
            '<button type="button" class="primary" data-mas="openGradeUpload" data-v="">رفع وتحليل كشف درجات</button></div>';
        }
      } else {
        const courses = getItems('courses', false);
        const pubFiltered = allPubSheets.filter((sh) => {
          if (state.tab === 'draft') return false;
          if (state.courseFilter && resolveGradeSheetFolderKey(sh, courses) !== state.courseFilter) return false;
          if (!q) return true;
          return [sh.assessmentName, sh.courseName, sh.courseCode].join(' ').toLowerCase().includes(q);
        });
        const sheets = filteredRows('grades');
        if (pubFiltered.length) {
          html += renderPublishedSheetsTable(pubFiltered, { hideCourse: false });
        }
        if (sheets.length || !pubFiltered.length) {
          html += renderBulkBar() +
            renderTableOrCards(sheets, 10, {
              emptyTitle: 'لا توجد كشوف درجات بعد',
              emptyHint: 'ارفع كشف PDF أو Excel لفرز الدرجات تلقائياً لكل طالب حسب رقمه الجامعي بخصوصية تامة.',
              emptyAction: '<button type="button" class="primary" data-mas="openGradeUpload" data-v="">رفع وتحليل كشف درجات</button>',
            });
        }
      }
    } else if (sub === 'claims') {
      const cr = state.claimResult;
      let claimResultHtml = '';
      if (cr) {
        if (!cr.ok) {
          claimResultHtml = '<div class="mas-integ-warn" style="border-color:rgba(255,133,142,.4);color:var(--mas-bad);background:rgba(255,133,142,.08)">' + esc(cr.error || 'تعذر فحص حالة الربط.') + '</div>';
        } else if (cr.resetDone) {
          claimResultHtml = '<div class="mas-integ-warn" style="border-color:rgba(137,221,205,.4);color:var(--mas-good);background:rgba(137,221,205,.1)">تم فك ربط الرقم الجامعي <bdi dir="ltr"><strong>' + esc(cr.studentId) + '</strong></bdi> بنجاح ✓ — يستطيع الطالب الآن الدخول بحسابه والضغط على «تحديث».</div>';
        } else if (cr.exists === false) {
          claimResultHtml = '<div class="mas-integ-warn">لا توجد درجات منشورة على السحابة للرقم <bdi dir="ltr"><strong>' + esc(cr.studentId) + '</strong></bdi> بعد — انشر الدرجات للسحابة أولاً.</div>';
        } else if (cr.claimed) {
          const who = cr.claimedName || cr.claimedEmail
            ? (esc(cr.claimedName || 'مستخدم مسار') + (cr.claimedEmail ? ' (<bdi dir="ltr">' + esc(cr.claimedEmail) + '</bdi>)' : ''))
            : ('UID: <bdi dir="ltr">' + esc(cr.claimedUid) + '</bdi>');
          claimResultHtml = '<div class="mas-integ-warn">الرقم <bdi dir="ltr"><strong>' + esc(cr.studentId) + '</strong></bdi> مرتبط حالياً بحساب: ' + who + ' — اضغط «فك الربط الآن» لإتاحته لصاحبه الحقيقي.</div>';
        } else {
          claimResultHtml = '<div class="mas-integ-warn" style="border-color:rgba(137,221,205,.4);color:var(--mas-good);background:rgba(137,221,205,.1)">الرقم <bdi dir="ltr"><strong>' + esc(cr.studentId) + '</strong></bdi> متاح للربط ✓ — غير مقفول على أي حساب Google حالياً.</div>';
        }
      }
      html += '<section class="mas-card-panel" style="max-width:760px">' +
        '<div class="mas-panel-head"><div><h2>فك ربط الرقم الجامعي (Grade Claim Reset)</h2>' +
        '<small>إذا ظهرت لطالب رسالة «هذا الرقم الجامعي مرتبط بحساب جوجل آخر»، افحصه أو فك ربطه فوراً من هنا.</small></div></div>' +
        '<div class="row tight wrap">' +
        '<input class="mas-filter-input" style="flex:1;min-width:220px" dir="ltr" data-mas-claim-id="1" placeholder="اكتب الرقم الجامعي (مثال: 2605560)" value="' + esc(state.claimStudentId) + '" aria-label="الرقم الجامعي">' +
        '<button type="button" class="outline" style="height:36px;padding:0 14px" data-mas="checkGradeClaim"' + (state.claimBusy ? ' disabled' : '') + '>' + (state.claimBusy ? 'جاري التنفيذ...' : 'فحص الربط') + '</button>' +
        '<button type="button" class="primary" style="height:36px;padding:0 14px" data-mas="resetGradeClaim"' + (state.claimBusy ? ' disabled' : '') + '>فك الربط الآن</button>' +
        '</div>' + claimResultHtml + '</section>' +
        '<section class="mas-card-panel" style="max-width:760px;margin-top:14px">' +
        '<div class="mas-panel-head"><div><h2>أكواد تفعيل الرقم الجامعي (Claim Codes — منع حجز أرقام الآخرين)</h2>' +
        '<small>عند التفعيل، لا يستطيع أي طالب ربط رقمه الجامعي إلا بعد إدخال كود التفعيل السري الخاص به.</small></div>' +
        '<span class="mas-pill ' + (state.requireClaimCode ? 'is-ok' : '') + '">' + (state.requireClaimCode ? 'مفعّل' : 'اختياري (متوقف)') + '</span></div>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="' + (state.requireClaimCode ? 'outline' : 'primary') + '" data-mas="toggleClaimPolicy">' + (state.requireClaimCode ? 'إيقاف اشتراط كود التفعيل' : 'تفعيل اشتراط كود التفعيل') + '</button>' +
        '<button type="button" class="outline" data-mas="downloadClaimCodesCsv">تصدير الأكواد (CSV للتوزيع الخاص)</button>' +
        '</div></section>';
    } else if (sub === 'control') {
      html += global.MasarPhase1Admin
        ? global.MasarPhase1Admin.render({ onRender: render, onToast: showToast })
        : '<div class="mas-card-panel"><small class="muted">وحدة مركز التحكم غير محمّلة.</small></div>';
    } else {
      html += renderUsersSubTab();
    }

    return html;
  }

  function renderUsersSubTab() {
    const ud = state.usersData;
    if (state.usersLoading && !ud) {
      return '<div class="mas-card-panel"><small class="muted">جاري جلب قائمة الحسابات وحالة المزامنة من السحابة...</small></div>';
    }
    const sum = (ud && ud.summary) || {};
    const allUsers = (ud && Array.isArray(ud.users)) ? ud.users : [];
    const q = String(state.usersFilter || '').trim().toLowerCase();
    const filteredUsers = allUsers.filter((u) => {
      if (state.usersOnlyErrors && !u.lastSyncError) return false;
      if (!q) return true;
      const hay = [
        u.displayName, u.email, u.appBuild, u.deviceType, u.lastSyncError, u.diagNote,
        ...(Array.isArray(u.enrolledCourseNames) ? u.enrolledCourseNames : []),
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
    const latestBuild = String(sum.latestBuild || '').trim();
    const rulesBanner = (ud && ud.needsRulesUpdate)
      ? '<div class="mas-alert-item is-error"><div class="mas-alert-msg"><strong>يلزم تحديث قواعد Firestore مرة واحدة</strong><small>انسخ القواعد المحدثة والصقها في Firebase Console ← Firestore Rules لتفعيل تشخيص user_presence.</small></div>' +
        '<div class="row tight"><button type="button" class="primary" style="height:32px;padding:0 12px;font-size:12px" data-mas="copyRulesFromStudio">نسخ القواعد</button>' +
        '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="refreshUsers">إعادة المحاولة</button></div></div>'
      : (ud && ud.ok === false && ud.error ? '<div class="mas-integ-warn">' + esc(ud.error) + '</div>' : '');

    const totalU = Number(sum.totalUsers || sum.total || 0);
    const active24 = Number(sum.activeToday || sum.active24h || 0);
    const active7d = Number(sum.active7Days || 0);
    const outdated = Number(sum.outdatedUsers || 0);
    const errCnt = Number(sum.errorUsers || sum.withErrors || 0);

    const activeFu = (ud && ud.forceUpdate && ud.forceUpdate.token) ? ud.forceUpdate : null;
    const cmpBuild = (a, b) => {
      const pa = String(a || '').split('.').map((x) => parseInt(x, 10) || 0);
      const pb = String(b || '').split('.').map((x) => parseInt(x, 10) || 0);
      const len = Math.max(pa.length, pb.length);
      for (let i = 0; i < len; i++) {
        const da = pa[i] || 0;
        const db = pb[i] || 0;
        if (da !== db) return da < db ? -1 : 1;
      }
      return 0;
    };
    const fuBanner = activeFu
      ? '<div class="mas-card-panel" style="padding:12px 14px;border-color:rgba(187,166,255,.35);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
        '<div><strong style="color:var(--mas-accent)">أمر تحديث إجباري نشط ← <bdi dir="ltr">' + esc(activeFu.targetBuild || latestBuild || 'الأحدث') + '</bdi></strong>' +
        '<br><small class="muted">' +
        (activeFu.mode === 'uids'
          ? ('مستهدف: ' + (Array.isArray(activeFu.targetUids) ? activeFu.targetUids.length : 0) + ' مستخدم محدد')
          : (activeFu.mode === 'all' ? 'مستهدف: جميع مستخدمي الموبايل' : 'مستهدف: كل النسخ القديمة تلقائياً فور فتح التطبيق')) +
        (activeFu.issuedAt ? (' · أُرسل: ' + esc(fmtDateTime(activeFu.issuedAt))) : '') +
        '</small></div>' +
        '</div>'
      : '';

    const rowsHtml = filteredUsers.length
      ? '<div class="mas-table-wrap"><table class="mas-table"><thead><tr>' +
        '<th>الطالب</th><th>الجهاز / النسخة</th><th>المواد المسجّلة</th><th>الحالة</th><th>آخر ظهور</th><th style="width:130px">التحديث الإجباري</th>' +
        '</tr></thead><tbody>' + filteredUsers.map((u) => {
          const isDesktop = String(u.deviceType || '') === 'Desktop';
          const isOutdated = Boolean(!isDesktop && latestBuild && (!u.appBuild || cmpBuild(u.appBuild, latestBuild) < 0));
          const diagFuMatch = String(u.diagNote || '').match(/\[fu:([^\]]+)\]/);
          const userFuToken = String(u.lastForceUpdateToken || (diagFuMatch ? diagFuMatch[1] : '') || '').trim();
          const appliedActiveFu = Boolean(activeFu && userFuToken && userFuToken === activeFu.token);
          const isTargeted = Boolean(activeFu && !isDesktop && (
            activeFu.mode === 'all' ||
            (activeFu.mode === 'outdated' && isOutdated) ||
            (activeFu.mode === 'uids' && Array.isArray(activeFu.targetUids) && activeFu.targetUids.includes(u.uid))
          ));
          const courses = Array.isArray(u.enrolledCourseNames) ? u.enrolledCourseNames : [];
          const actionCell = isDesktop
            ? '<small class="muted">كمبيوتر</small>'
            : (isOutdated
              ? '<button type="button" class="soft" style="height:28px;padding:0 10px;font-size:11.5px;white-space:nowrap" data-mas="forceUpdateUser" data-v="' + esc(u.uid || '') + '" data-name="' + esc(u.displayName || u.email || 'الطالب') + '"' + (state.usersForceBusy ? ' disabled' : '') + '>' + (isTargeted ? 'إعادة فرض التحديث' : 'فرض تحديث') + '</button>'
              : '<button type="button" class="outline" style="height:28px;padding:0 9px;font-size:11.5px;white-space:nowrap" data-mas="forceUpdateUser" data-v="' + esc(u.uid || '') + '" data-name="' + esc(u.displayName || u.email || 'الطالب') + '"' + (state.usersForceBusy ? ' disabled' : '') + '>محدّث ✓ · إعادة</button>');
          let fuStatusLine = '';
          if (!isDesktop && appliedActiveFu && !isOutdated) {
            fuStatusLine = '<br><small style="color:var(--mas-good);font-size:11px">تم تطبيق التحديث الإجباري ✓</small>';
          } else if (!isDesktop && isTargeted && (isOutdated || !appliedActiveFu)) {
            fuStatusLine = '<br><small style="color:var(--mas-warn);font-size:11px">بانتظار فتح التطبيق للتحديث الإجباري</small>';
          }
          return '<tr>' +
            '<td><strong>' + esc(u.displayName || 'مستخدم مسار') + '</strong><br><small class="muted" dir="ltr">' + esc(u.email || u.uid || '—') + '</small></td>' +
            '<td><span class="mas-state-badge ' + (isOutdated ? 'is-warn' : 'is-ok') + '" dir="ltr">' + esc(u.appBuild || 'قديم') + '</span> <small class="muted">' + esc(u.deviceType || '') + ' · v' + Number(u.catalogVersion || 0) + '</small>' +
            fuStatusLine + '</td>' +
            '<td><small class="muted">' + (courses.length ? esc(courses.slice(0, 3).join(' · ') + (courses.length > 3 ? ' +' + (courses.length - 3) : '')) : 'لم يسجّل مواد بعد') + '</small></td>' +
            '<td>' + (u.lastSyncError ? '<span class="mas-state-badge is-bad" title="' + esc(u.lastSyncError) + '">خطأ مزامنة</span>' : '<span class="mas-state-badge is-ok">متزامن</span>') + ' ' +
            '<span class="mas-state-badge ' + (u.hasUniversityId ? 'is-ok' : 'is-info') + '">' + (u.hasUniversityId ? 'ID ✓' : 'بدون ID') + '</span></td>' +
            '<td class="mas-num"><small class="muted">' + esc(fmtDateTime(u.lastSeenAt)) + '</small></td>' +
            '<td>' + actionCell + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="mas-empty"><strong>' + (allUsers.length ? 'لا توجد حسابات تطابق البحث' : 'لا توجد بيانات حضور مسجّلة بعد') + '</strong>' +
        '<small>' + esc((ud && ud.message) || 'تظهر بيانات تشخيص الطلاب الخفيفة (< 2 KB) تلقائياً بمجرد مزامنتهم السحابية.') + '</small></div>';

    return rulesBanner +
      '<div class="mas-kpi-grid">' +
      '<div class="mas-card-panel" style="padding:14px"><small class="muted">إجمالي الحسابات</small><div class="mas-kpi-val mas-num">' + totalU + '</div></div>' +
      '<div class="mas-card-panel" style="padding:14px"><small class="muted">نشطون 24 ساعة / 7 أيام</small><div class="mas-kpi-val mas-num">' + active24 + ' <small style="font-size:14px;color:var(--mas-sub)">/ ' + active7d + '</small></div></div>' +
      '<div class="mas-card-panel" style="padding:14px"><small class="muted">على نسخة قديمة</small><div class="mas-kpi-val mas-num" style="color:' + (outdated > 0 ? 'var(--mas-warn)' : 'var(--mas-good)') + '">' + outdated + '</div></div>' +
      '<div class="mas-card-panel" style="padding:14px"><small class="muted">أخطاء مزامنة</small><div class="mas-kpi-val mas-num" style="color:' + (errCnt > 0 ? 'var(--mas-bad)' : 'var(--mas-good)') + '">' + errCnt + '</div></div>' +
      '</div>' +
      fuBanner +
      '<div class="mas-toolbar">' +
      '<div class="row tight wrap">' +
      '<input class="mas-filter-input" style="width:260px" data-mas-users-q="1" placeholder="بحث بالاسم، الإيميل، المادة، أو الخطأ..." value="' + esc(state.usersFilter) + '">' +
      '<button type="button" class="' + (state.usersOnlyErrors ? 'primary' : 'outline') + '" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="toggleUsersErrors">' + (state.usersOnlyErrors ? 'عرض الكل' : 'أخطاء المزامنة فقط (' + errCnt + ')') + '</button>' +
      '</div><div class="row tight wrap">' +
      '<button type="button" class="' + (outdated > 0 ? 'primary' : 'soft') + '" style="height:36px;padding:0 13px;font-size:12.5px" data-mas="forceUpdateOutdated"' + (state.usersForceBusy ? ' disabled' : '') + '>' +
      (state.usersForceBusy ? 'جاري إرسال أمر التحديث...' : (outdated > 0 ? ('فرض تحديث للنسخ القديمة (' + outdated + ')') : 'فرض تحديث للجميع')) + '</button>' +
      (String((state.supabaseStatus && state.supabaseStatus.cloudProvider) || '').toLowerCase() === 'supabase' ? '' : '<button type="button" class="outline" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="copyRulesFromStudio">نسخ قواعد Firestore</button>') +
      '<button type="button" class="outline" style="height:36px;padding:0 12px;font-size:12.5px" data-mas="refreshUsers"' + (state.usersLoading ? ' disabled' : '') + '>' + (state.usersLoading ? 'جاري التحديث...' : 'تحديث القائمة') + '</button>' +
      '</div></div>' + rowsHtml;
  }

  /* ==================== HUB 5: PUBLISH & CLOUD SYNC CENTER ==================== */
  function renderQueuePanel() {
    const q = state.queue;
    if (!q || !Number(q.totalCount || q.total || 0)) return '';
    const total = Number(q.totalCount || q.total || 0);
    const done = Number(q.completedCount || q.completed || 0);
    const pct = Number(q.progressPct || (total ? Math.round((done / total) * 100) : 0));
    return '<section class="mas-card-panel">' +
      '<div class="mas-panel-head">' +
      '<div><h2>طابور المزامنة والرفع الدائم (' + done + ' / ' + total + ')</h2>' +
      '<small class="mas-num">معلّق: ' + Number(q.pendingCount || q.pending || 0) + ' · جاري: ' + Number(q.activeCount || q.inProgress || 0) + ' · بانتظار الصلاحية: ' + Number(q.waitingPermissionCount || 0) + ' · فشل: ' + Number(q.failedCount || q.failed || 0) + '</small></div>' +
      '<div class="row tight wrap">' +
      (Number(q.waitingPermissionCount || 0) > 0 ? '<button type="button" class="primary" style="height:32px;padding:0 12px;font-size:12px" data-mas="mirrorDrive">منح الصلاحيات واستكمال الرفع</button>' : '') +
      (q.paused ? '<button type="button" class="soft" style="height:32px;padding:0 10px;font-size:12px" data-mas="qResume">استئناف</button>' : '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="qPause">إيقاف مؤقت</button>') +
      (Number(q.failedCount || 0) > 0 || Number(q.waitingNetworkCount || 0) > 0 ? '<button type="button" class="soft" style="height:32px;padding:0 10px;font-size:12px" data-mas="qRetry">إعادة الفاشل</button>' : '') +
      '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="qClear">مسح المكتمل</button>' +
      '<button type="button" class="danger" style="height:32px;padding:0 10px;font-size:12px" data-mas="qCancel">إلغاء المتبقي</button>' +
      '</div></div>' +
      '<div class="mas-queue-bar"><span style="width:' + pct + '%"></span></div>' +
      '<div class="mas-queue-list">' + (q.items || []).slice(0, 30).map((it) => (
        '<div class="mas-queue-row"><div><strong><bdi>' + esc(it.fileName) + '</bdi></strong><br><small class="muted">' + esc(it.courseName) + (it.lastError && it.lastError.userMessage ? ' — ' + esc(it.lastError.userMessage) : '') + '</small></div>' +
        '<span class="mas-state-badge ' + stateBadgeClass(it.status) + '">' + esc(it.statusLabel || it.status) + '</span></div>'
      )).join('') + '</div></section>';
  }

  function renderPublishHub() {
    const sub = state.subTabs.publish || 'drafts';
    const drafts = getItems('', false).filter((it) => it.status === 'draft');
    const schedules = Array.isArray(state.studio.schedules) ? state.studio.schedules : [];
    const versions = Array.isArray(state.studio.versions) ? state.studio.versions : [];
    const cm = getCloudMetrics();

    let html = '<div class="mas-head">' +
      '<div class="mas-head-text"><h1>مركز النشر والسحابة</h1>' +
      '<div class="mas-head-sub"><span class="mas-num">الكتالوج v' + state.catalogVersion + '</span><span>·</span><span class="mas-num">' + drafts.length + ' مسودة</span><span>·</span><span class="mas-num">' + cm.driveReady + '/' + cm.totalFiles + ' على Drive</span></div></div>' +
      '<div class="mas-head-actions">' +
      '<button type="button" class="outline" data-mas="previewStudent">معاينة الطالب الآمنة</button>' +
      (drafts.length ? '<button type="button" class="soft" data-mas="openSchedule">جدولة نشر</button><button type="button" class="primary" data-mas="pubAllDrafts">نشر كل المسودات (' + drafts.length + ')</button>' : '<button type="button" class="primary" data-mas="pushCloudAll">نشر الكتالوج للسحابة</button>') +
      '</div></div>';

    html += '<div class="mas-subtabs" role="tablist">' +
      [
        ['drafts', 'المسودات والنشر', drafts.length],
        ['onedrive', 'المزامنة التلقائية (OneDrive)', state.oneDrive && state.oneDrive.watching ? 'نشط' : null],
        ['drive_queue', 'Google Drive وطابور الرفع', cm.pendingUploads || null],
        ['deploy', 'الموقع والكتالوج العام', null],
      ].map(([id, lbl, cnt]) => (
        '<button type="button" role="tab" aria-selected="' + (sub === id ? 'true' : 'false') + '" class="mas-subtab' + (sub === id ? ' is-on' : '') + '" data-mas="subTab" data-hub="publish" data-v="' + id + '">' +
        '<span>' + lbl + '</span>' + (cnt !== null ? '<span class="mas-subtab-cnt mas-num">' + cnt + '</span>' : '') + '</button>'
      )).join('') + '</div>';

    if (sub === 'drafts') {
      const pendingScheds = schedules.filter((s) => s.status === 'pending');
      const failedScheds = schedules.filter((s) => s.status === 'failed');

      html += '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>المسودات الجاهزة للنشر (' + drafts.length + ')</h2><small>لا تظهر أي مسودة للطلاب إلا بعد الضغط على نشر صريح.</small></div></div>' +
        (drafts.length ? drafts.map((d) => (
          '<div class="mas-diff-row"><div><strong><bdi>' + esc(d.title) + '</bdi></strong><br><small class="muted">' + esc(getCourseName(d)) + ' · ' + esc(KIND_LABELS[d.kind] || '') + ' · مراجعة #' + (d.revision || 1) + '</small></div>' +
          '<div class="row tight"><button type="button" class="outline" style="height:30px;padding:0 10px;font-size:12px" data-mas="edit" data-v="' + esc(d.id) + '">مراجعة</button>' +
          '<button type="button" class="primary" style="height:30px;padding:0 10px;font-size:12px" data-mas="pubOne" data-v="' + esc(d.id) + '">نشر الآن</button></div></div>'
        )).join('') : '<small class="muted">لا توجد مسودات غير منشورة حالياً — نسخة الطلاب مطابقة لآخر التعديلات.</small>') +
        '</section>';

      html += '<div class="mas-settings-grid">' +
        '<section class="mas-card-panel"><div class="mas-panel-head"><div><h2>النشر المجدول (' + pendingScheds.length + ')</h2><small>يعمل تلقائياً عبر خادم مسار المحلي</small></div>' +
        (drafts.length ? '<button type="button" class="soft" style="height:30px;padding:0 10px;font-size:12px" data-mas="openSchedule">+ جدولة</button>' : '') + '</div>' +
        (!pendingScheds.length && !failedScheds.length
          ? '<small class="muted">لا توجد عمليات نشر مجدولة حالياً.</small>'
          : pendingScheds.map((s) => (
              '<div class="mas-diff-row"><div><strong>' + (s.itemIds ? s.itemIds.length : 0) + ' عنصر</strong><br><small class="muted" dir="ltr">' + esc(s.scheduledAt) + '</small></div>' +
              '<button type="button" class="danger" style="height:28px;padding:0 9px;font-size:11.5px" data-mas="cancelSched" data-v="' + esc(s.id) + '">إلغاء</button></div>'
            )).join('') + failedScheds.map((s) => (
              '<div class="mas-diff-row"><div><strong style="color:var(--mas-bad)">فشلت جدولة</strong><br><small class="muted">' + esc(s.error || 'تعارض إصدار') + '</small></div><span class="mas-state-badge is-bad">فشلت</span></div>'
            )).join('')) +
        '</section>' +

        '<section class="mas-card-panel"><div class="mas-panel-head"><div><h2>تاريخ الإصدارات والاستعادة</h2><small>استرجاع آمن لما قبل أي عملية نشر</small></div></div>' +
        (versions.length ? versions.slice(0, 12).map((v) => (
          '<div class="mas-diff-row"><div><strong class="mas-num">كتالوج v' + esc(v.catalogVersion) + '</strong> · ' + (v.itemIds ? v.itemIds.length : 0) + ' عنصر<br><small class="muted" dir="ltr">' + esc(String(v.at || '').slice(0, 19).replace('T', ' ')) + '</small></div>' +
          '<button type="button" class="outline" style="height:30px;padding:0 10px;font-size:12px" data-mas="rollback" data-v="' + esc(v.id) + '">استعادة</button></div>'
        )).join('') : '<small class="muted">لم يُنشأ أي إصدار نشر بعد.</small>') +
        '</section></div>';
    } else if (sub === 'onedrive') {
      const od = state.oneDrive || {};
      const st = od.lastStats || {};
      const detected = Array.isArray(od.detectedPaths) ? od.detectedPaths : [];
      const chipsHtml = detected.length
        ? '<div class="row tight wrap" style="margin-top:8px">' +
          '<small class="muted" style="align-self:center">مجلدات الجامعة / OneDrive المكتشفة على جهازك:</small>' +
          detected.map((p) => (
            '<button type="button" class="outline" style="height:28px;padding:0 10px;font-size:11.5px;direction:ltr" data-mas="odPickPath" data-v="' + esc(p) + '">' + esc(p) + '</button>'
          )).join('') + '</div>'
        : '';

      const mappings = Array.isArray(st.courseMappings) ? st.courseMappings : [];

      html += '<section class="mas-card-panel">' +
        '<div class="mas-panel-head">' +
        '<div><h2>المزامنة التلقائية مع مجلد الجامعة و OneDrive / Teams</h2>' +
        '<small>اختر مجلد الجامعة الرئيسي (مثل Alexandria National University): يقرأ أسماء مجلدات المواد تلقائياً ويربط كل مجلد بالمادة المطابقة في مسار، ويسحب كل ملفات الـ PDF والمحاضرات والدرجات أولاً بأول.</small></div>' +
        '<span class="mas-state-badge ' + (od.watching ? 'is-ok' : 'is-warn') + '">' + (od.watching ? 'مراقبة تلقائية نشطة ✓' : 'متوقف') + '</span>' +
        '</div>' +
        (od.lastError ? '<div class="mas-integ-warn" style="margin-bottom:12px">' + esc(od.lastError) + '</div>' : '') +
        '<div style="display:grid;gap:12px">' +
        '<div>' +
        '<label for="masOdPath" style="display:block;font-size:12.5px;color:var(--mas-sub);margin-bottom:6px">مسار مجلد الجامعة / OneDrive المتزامن على جهازك</label>' +
        '<div class="row tight wrap">' +
        '<input id="masOdPath" class="mas-filter-input" style="flex:1 1 320px;direction:ltr;text-align:left" placeholder="C:\\Users\\YourName\\Alexandria National University" value="' + esc(od.folderPath || '') + '">' +
        '<button type="button" class="outline" style="height:36px;padding:0 12px;font-size:12px" data-mas="odDetect">اكتشاف تلقائي</button>' +
        '</div>' + chipsHtml + '</div>' +
        '<div style="display:grid;gap:8px;padding:12px;border-radius:12px;background:rgba(255,255,255,.025);border:1px solid var(--mas-line)">' +
        '<label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px">' +
        '<input id="masOdEnabled" type="checkbox"' + (od.enabled ? ' checked' : '') + '> ' +
        '<span><strong>تفعيل المراقبة التلقائية بالخلفية</strong> — يفحص تلقائياً كل دقيقة أي مجلدات مواد جديدة أو ملفات PDF مرفوعة في Teams ويدمجها مباشرة في المواد المسجلة</span></label>' +
        '<label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px">' +
        '<input id="masOdAutoGrades" type="checkbox"' + (od.autoGrades !== false ? ' checked' : '') + '> ' +
        '<span><strong>استيراد كشوف الدرجات تلقائياً ومعزولاً</strong> — ملفات Excel/CSV/PDF للدرجات تُحلل محلياً وتُضاف مباشرة لمجلد درجات المادة (لا تُنشر أبداً كمحاضرات عامة)</span></label>' +
        '</div>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="primary" data-mas="odSave"' + (od.busy ? ' disabled' : '') + '>' + (od.busy ? 'جاري الحفظ...' : 'حفظ وتفعيل المراقبة') + '</button>' +
        '<button type="button" class="soft" data-mas="odScanNow"' + (od.busy ? ' disabled' : '') + '>فحص واستيراد الآن</button>' +
        '<button type="button" class="outline" data-mas="openImportGeneral">استيراد يدوي (General)</button>' +
        '</div>' +
        '</div></section>';

      html += '<div class="mas-kpi-grid" style="margin-top:12px">' +
        '<div class="mas-kpi-card"><div class="mas-kpi-label">مجلدات المواد المكتشفة</div><div class="mas-kpi-val mas-num">' + Number(st.coursesScanned || st.coursesMatched || mappings.length || 0) + '</div><div class="mas-kpi-meta">مرتبطة بمواد مسار: ' + Number(st.coursesMatched || 0) + '</div></div>' +
        '<div class="mas-kpi-card"><div class="mas-kpi-label">محاضرات / ملفات مضافة</div><div class="mas-kpi-val mas-num">' + Number(st.lecturesAdded || 0) + '</div><div class="mas-kpi-meta">ملفات PDF/مرفقات: ' + Number(st.pdfsAdded || 0) + '</div></div>' +
        '<div class="mas-kpi-card"><div class="mas-kpi-label">كشوف درجات تلقائية</div><div class="mas-kpi-val mas-num" style="color:var(--mas-good)">' + Number(st.gradesAdded || 0) + '</div><div class="mas-kpi-meta">معزولة بخصوصية تامة</div></div>' +
        '<div class="mas-kpi-card"><div class="mas-kpi-label">آخر فحص تلقائي</div><div class="mas-kpi-val mas-num" style="font-size:17px">' + esc(od.lastScanAt ? fmtDateTime(od.lastScanAt) : 'لم يُفحص بعد') + '</div><div class="mas-kpi-meta">' + (od.watching ? 'يفحص كل دقيقة تلقائياً' : 'جاهز للتفعيل') + '</div></div>' +
        '</div>';

      if (mappings.length) {
        html += '<section class="mas-card-panel" style="margin-top:12px">' +
          '<div class="mas-panel-head"><div><h2>ربط مجلدات الجامعة بمواد مسار (' + mappings.length + ')</h2>' +
          '<small>كل مجلد مادة داخل المسار يتم ربطه تلقائياً بالمادة المطابقة داخل مسار بدون تكرار، ويتم سحب جميع ملفات الـ PDF والمحاضرات بداخله.</small></div></div>' +
          '<div class="mas-table-wrap is-flush"><table class="mas-table"><thead><tr>' +
          '<th>مجلد OneDrive / Teams</th><th>المادة المطابقة في مسار</th><th>الحالة</th><th>الملفات (PDF)</th>' +
          '</tr></thead><tbody>' +
          mappings.map((m) => (
            '<tr>' +
            '<td><bdi dir="ltr" style="font-size:12.5px">' + esc(m.folderName || m.normalizedName || '—') + '</bdi></td>' +
            '<td><strong>' + esc(m.matchedCourseName || m.normalizedName || '—') + '</strong></td>' +
            '<td><span class="mas-state-badge ' + (m.isExisting ? 'is-ok' : 'is-warn') + '">' + (m.isExisting ? 'مرتبطة بمادة موجودة ✓' : 'مادة جديدة') + '</span></td>' +
            '<td class="mas-num">' + Number(m.filesCount || 0) + ' ملف (' + Number(m.pdfsCount || 0) + ' PDF' + (Number(m.gradesCount || 0) > 0 ? ' · ' + Number(m.gradesCount) + ' درجات' : '') + ')</td>' +
            '</tr>'
          )).join('') +
          '</tbody></table></div></section>';
      }

      html += '<section class="mas-card-panel" style="margin-top:12px">' +
        '<div class="mas-panel-head"><div><h2>كيف تعمل المزامنة التلقائية بدون إضافة المتصفح؟ (إعداد لمرة واحدة)</h2>' +
        '<small>بديل رسمي ومستقر 100% يعتمد على مزامنة Windows OneDrive / SharePoint الأصلية من Microsoft</small></div></div>' +
        '<div class="mas-diff-row"><div><strong>1. اربط ملفات Teams بالكمبيوتر مرة واحدة</strong><br><small class="muted">افتح قناة <b>General ← Files</b> داخل Microsoft Teams لأي مادة واضغط <b>Sync</b> لتنزل داخل مجلد الجامعة (مثل <b>Alexandria National University</b>).</small></div><span class="mas-state-badge is-ok">مرة واحدة</span></div>' +
        '<div class="mas-diff-row"><div><strong>2. اختر مجلد الجامعة الرئيسي أعلاه وفعّل المراقبة</strong><br><small class="muted">اضغط «اكتشاف تلقائي» لاكتشاف مجلد الجامعة تلقائياً ثم اضغط «حفظ وتفعيل المراقبة».</small></div><span class="mas-state-badge is-ok">تلقائي</span></div>' +
        '<div class="mas-diff-row"><div><strong>3. ربط تلقائي بكل مادة وفحص دوري للمجلدات الجديدة</strong><br><small class="muted">يتعرف مسار على كل مجلد مادة ويربطه بمادتها الموجودة في البرنامج ويسحب جميع ملفات الـ PDF بداخلها، ويفحص كل دقيقة لاكتشاف أي مجلدات أو ملفات جديدة تلقائياً.</small></div><span class="mas-state-badge is-ok">مزامنة مستمرة</span></div>' +
        '</section>';
    } else if (sub === 'drive_queue') {
      const integCards = (state.integrations || []).length
        ? '<div class="mas-integ-grid">' + state.integrations.map((card) => (
            '<article class="mas-integ-card">' +
            '<div class="mas-integ-head"><strong>' + esc(card.name) + '</strong>' +
            '<span class="mas-state-badge ' + stateBadgeClass(card.statusCode) + '">' + esc(card.statusLabel) + '</span></div>' +
            '<div class="mas-integ-meta">' +
            (card.account ? '<span>الحساب / المصدر: <bdi dir="ltr">' + esc(card.account) + '</bdi></span>' : '') +
            '<span>الصلاحيات: ' + esc(card.permissionStatus || '—') + '</span>' +
            (card.pendingCount > 0 ? '<span>عمليات معلّقة: <strong class="mas-num">' + Number(card.pendingCount) + '</strong></span>' : '') +
            '</div>' +
            (card.warning ? '<div class="mas-integ-warn">' + esc(card.warning) + '</div>' : '') +
            '<div class="row tight wrap">' + (card.actions || []).map((a) => (
              '<button type="button" class="' + (a.primary ? 'primary' : (a.danger ? 'danger' : 'outline')) + '" style="height:30px;padding:0 10px;font-size:12px" data-mas="integAct" data-v="' + esc(a.id) + '">' + esc(a.label) + '</button>'
            )).join('') + '</div></article>'
          )).join('') + '</div>'
        : '';

      const mFiles = Array.isArray(state.storageFiles) ? state.storageFiles : [];
      const mFilesHtml = mFiles.length
        ? '<div class="mas-table-wrap is-flush"><table class="mas-table"><thead><tr>' +
          '<th>الملف</th><th>المادة</th><th>حالة التخزين</th><th>المسار على Drive</th><th>إجراءات</th>' +
          '</tr></thead><tbody>' + mFiles.slice(0, 40).map((f) => {
            const stObj = (f.status && typeof f.status === 'object') ? f.status : { code: String(f.status || 'local_only'), label: f.statusLabel || 'محفوظ محلياً' };
            const acts = [];
            if (f.cloudAvailable && f.driveFileId) acts.push('<button type="button" class="outline" style="height:28px;padding:0 8px;font-size:11.5px" data-mas="verifyCloudFile" data-v="' + esc(f.id) + '">تحقق</button>');
            if (!f.localAvailable && f.cloudAvailable && f.driveFileId) acts.push('<button type="button" class="soft" style="height:28px;padding:0 8px;font-size:11.5px" data-mas="downloadCloudLocal" data-v="' + esc(f.id) + '">تحميل محلي</button>');
            if (f.localAvailable && f.cloudAvailable && f.driveFileId && !f.localChanged) acts.push('<button type="button" class="outline" style="height:28px;padding:0 8px;font-size:11.5px" data-mas="freeLocalSpace" data-v="' + esc(f.id) + '">تحرير مساحة</button>');
            if (f.localAvailable && f.localChanged && f.driveFileId) acts.push('<button type="button" class="primary" style="height:28px;padding:0 8px;font-size:11.5px" data-mas="updateCloudVer" data-v="' + esc(f.id) + '">تحديث النسخة</button>');
            return '<tr><td><bdi>' + esc(f.name) + '</bdi></td><td><bdi>' + esc(f.courseName || 'عام') + '</bdi></td>' +
              '<td><span class="mas-state-badge ' + (stObj.code === 'both' || stObj.code === 'cloud_only' ? 'is-ok' : (stObj.code === 'failed' || stObj.code === 'cloud_unavailable' ? 'is-bad' : 'is-warn')) + '">' + esc(stObj.label || '') + '</span></td>' +
              '<td><small class="muted" dir="ltr">' + esc(f.driveFolderPath || (f.driveFileId ? 'Google Drive' : '—')) + '</small></td>' +
              '<td><div class="row tight wrap">' + (acts.join('') || '<small class="muted">—</small>') + '</div></td></tr>';
          }).join('') + '</tbody></table></div>'
        : '<small class="muted">لا توجد ملفات مُدارة في التخزين المحلي بعد — استورد مجلد General أو ارفع ملفات داخل أي مادة.</small>';

      html += integCards +
        renderQueuePanel() +
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>التخزين الدائم وإدارة المساحة على الجهاز</h2><small>تحرير المساحة المحلية لا يحذف أبداً نسخة Google Drive أو ملفات OneDrive الأصلية.</small></div>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="primary" style="height:32px;padding:0 12px;font-size:12px" data-mas="mirrorDrive">رفع الملفات الناقصة إلى Drive</button>' +
        '<button type="button" class="soft" style="height:32px;padding:0 11px;font-size:12px" data-mas="recoverManifest">استعادة البيان السحابي</button>' +
        '<button type="button" class="outline" style="height:32px;padding:0 11px;font-size:12px" data-mas="pushManifest">حفظ البيان السحابي</button>' +
        '<button type="button" class="outline" style="height:32px;padding:0 11px;font-size:12px" data-mas="verifyAuth">فحص الاتصال</button>' +
        '</div></div>' + mFilesHtml + '</section>';
    } else {
      html += '<div class="mas-deploy-grid">' +
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><h2>نشر الكتالوج والدرجات للسحابة</h2></div>' +
        '<small class="muted">يدفع الكتالوج المنشور (v' + state.catalogVersion + ') وكشوف الدرجات المعزولة إلى السحابة ليستقبلها جميع الطلاب على الموبايل والكمبيوتر.</small>' +
        '<button type="button" class="primary wide" data-mas="pushCloudAll">نشر الكتالوج والدرجات الآن</button>' +
        '</section>' +

        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><h2>تحديث موقع الموبايل (PWA)</h2></div>' +
        '<small class="muted">ينشر أحدث إصدار من واجهة الموبايل PWA ويحدّث ملفات الخدمة والتخزين المؤقت للطلاب.</small>' +
        '<button type="button" class="soft wide" data-mas="deployWeb">نشر وتحديث موقع الموبايل</button>' +
        '</section>' +

        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><h2>مراقب OneDrive وإعدادات الكتالوج</h2></div>' +
        '<small class="muted">مزامنة تلقائية لملفات Teams وكشوف الدرجات بدون إضافة المتصفح، مع استيراد مجلد General.</small>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="primary" data-mas="openOneDriveSync">فتح مركز مزامنة OneDrive</button>' +
        '<button type="button" class="outline" data-mas="openImportGeneral">استيراد General</button>' +
        '</div></section></div>';
    }

    return html;
  }

  /* ==================== HUB 6: SYSTEM, HEALTH, LOGS & TRASH ==================== */
  function renderSystemHub() {
    const sub = state.subTabs.system || 'health';
    const trashed = getItems('', true);

    let html = '<div class="mas-head">' +
      '<div class="mas-head-text"><h1>النظام والصيانة</h1>' +
      '<div class="mas-head-sub">الفحص التشخيصي، سجل النشاط المنقّى، سلة المحذوفات، والنسخ الاحتياطي وإعدادات الأمان</div></div>' +
      '<div class="mas-head-actions">' +
      '<button type="button" class="outline" data-mas="refresh">تحديث من الخادم</button>' +
      '<button type="button" class="danger" data-mas="lock">قفل الإدارة</button>' +
      '</div></div>';

    html += '<div class="mas-subtabs" role="tablist">' +
      [
        ['health', 'صحة النظام', null],
        ['log', 'سجل النشاط', null],
        ['trash', 'سلة المحذوفات', trashed.length || null],
        ['settings', 'النسخ الاحتياطي والإعدادات', null],
      ].map(([id, lbl, cnt]) => (
        '<button type="button" role="tab" aria-selected="' + (sub === id ? 'true' : 'false') + '" class="mas-subtab' + (sub === id ? ' is-on' : '') + '" data-mas="subTab" data-hub="system" data-v="' + id + '">' +
        '<span>' + lbl + '</span>' + (cnt !== null ? '<span class="mas-subtab-cnt mas-num">' + cnt + '</span>' : '') + '</button>'
      )).join('') + '</div>';

    if (sub === 'health') {
      const h = state.health;
      const checks = (h && Array.isArray(h.checks)) ? h.checks : [];
      const sum = (h && h.summary) || {};
      const stLabels = { healthy: 'سليم', ok: 'سليم', warning: 'تحذير', warn: 'تحذير', failed: 'يحتاج إصلاح', checking: 'جاري الفحص', unavailable: 'غير متاح' };

      html += '<div class="mas-toolbar">' +
        '<small class="muted">' +
        (h && h.checkedAt ? ('آخر فحص: ' + esc(String(h.checkedAt).slice(0, 19).replace('T', ' ')) + ' · سليم: ' + (sum.healthy || 0) + ' · تحذير: ' + (sum.warning || 0) + ' · فشل: ' + (sum.failed || 0)) : 'اضغط «تشغيل فحص النظام» للتحقق من جميع المكونات.') +
        '</small>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="primary" style="height:36px;padding:0 14px" data-mas="runHealth">تشغيل فحص النظام</button>' +
        '<button type="button" class="soft" style="height:36px;padding:0 12px" data-mas="repairHealth" data-v="auto">إصلاح تلقائي آمن</button>' +
        '<button type="button" class="outline" style="height:36px;padding:0 12px" data-mas="exportDiag">تصدير تقرير تشخيصي</button>' +
        '</div></div>' +
        '<div class="mas-health-grid">' +
        (checks.length ? checks.map((c) => {
          const title = c.title || c.label || c.id;
          const summary = c.summary || c.detail || '';
          const detail = c.summary && c.detail ? (' — ' + c.detail) : '';
          return '<div class="mas-health-row"><div style="flex:1 1 260px"><strong>' + esc(title) + '</strong><br><small class="muted">' + esc(summary) + esc(detail) + '</small></div>' +
            '<div class="row tight">' +
            (c.repairAction && c.repairAction.id ? '<button type="button" class="soft" style="height:30px;padding:0 10px;font-size:12px" data-mas="repairHealth" data-v="' + esc(c.repairAction.id) + '">' + esc(c.repairAction.label || 'إصلاح') + '</button>' : '') +
            '<span class="mas-state-badge ' + stateBadgeClass(c.status) + '">' + esc(stLabels[c.status] || c.status) + '</span></div></div>';
        }).join('') : '<div class="mas-card-panel"><small class="muted">جاري تحميل نتائج فحص النظام...</small></div>') +
        '</div>';
    } else if (sub === 'log') {
      const f = state.logFilters;
      const events = state.activityEvents.length
        ? state.activityEvents
        : (Array.isArray(state.studio.activityLog) ? state.studio.activityLog.map((e) => ({ timestamp: e.at, summary: e.summary, integration: 'catalog', severity: 'info', action: e.action, actor: e.actor })) : []);

      html += '<div class="mas-toolbar">' +
        '<div class="mas-log-filters">' +
        '<input class="mas-filter-input" data-mas-log="q" placeholder="بحث في السجل..." value="' + esc(f.q) + '">' +
        '<select class="mas-filter-input" style="width:140px" data-mas-log="severity"><option value="">كل المستويات</option><option value="info"' + (f.severity === 'info' ? ' selected' : '') + '>معلومات</option><option value="warning"' + (f.severity === 'warning' ? ' selected' : '') + '>تحذير</option><option value="error"' + (f.severity === 'error' ? ' selected' : '') + '>خطأ</option><option value="critical"' + (f.severity === 'critical' ? ' selected' : '') + '>حرج</option></select>' +
        '<select class="mas-filter-input" style="width:155px" data-mas-log="integration"><option value="">كل التكاملات</option><option value="google_drive"' + (f.integration === 'google_drive' ? ' selected' : '') + '>Google Drive</option><option value="google_auth"' + (f.integration === 'google_auth' ? ' selected' : '') + '>حساب Google</option><option value="catalog"' + (f.integration === 'catalog' ? ' selected' : '') + '>الكتالوج</option><option value="backup"' + (f.integration === 'backup' ? ' selected' : '') + '>النسخ الاحتياطي</option><option value="system"' + (f.integration === 'system' ? ' selected' : '') + '>النظام</option></select>' +
        '<input type="date" class="mas-filter-input" style="width:155px" data-mas-log="from" value="' + esc(f.from) + '">' +
        '<button type="button" class="soft" style="height:36px;padding:0 14px" data-mas="filterLogs">تطبيق</button>' +
        '</div>' +
        '<button type="button" class="outline" style="height:36px;padding:0 12px" data-mas="exportActivity">تصدير السجل (JSON)</button>' +
        '</div>' +
        '<section class="mas-card-panel">' +
        (events.length ? events.slice(0, 120).map((e) => (
          '<div class="mas-diff-row"><div><strong>' + esc(e.summary || e.action) + '</strong><br><small class="muted">' + esc(e.integration || 'catalog') + ' · ' + esc(e.actor || 'admin') + (e.action ? ' · ' + esc(e.action) : '') + '</small></div>' +
          '<div class="row tight"><span class="mas-state-badge ' + stateBadgeClass(e.severity === 'critical' || e.severity === 'error' ? 'failed' : e.severity) + '">' + esc(e.severity || 'info') + '</span><small class="muted mas-num" dir="ltr">' + esc(String(e.timestamp || e.at || '').slice(0, 19).replace('T', ' ')) + '</small></div></div>'
        )).join('') : '<small class="muted">لا توجد أحداث مطابقة حالياً — كل الأحداث منقّاة بالكامل بدون أي كلمات مرور أو توكنات.</small>') +
        '</section>';
    } else if (sub === 'trash') {
      html += '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>سلة المحذوفات (' + trashed.length + ')</h2><small>يمكنك استعادة أي عنصر محذوف مؤقتاً بضغطة واحدة.</small></div></div>' +
        (trashed.length ? trashed.map((t) => (
          '<div class="mas-diff-row"><div><strong><bdi>' + esc(t.title) + '</bdi></strong><br><small class="muted">' + esc(KIND_LABELS[t.kind] || '') + ' · ' + esc(getCourseName(t)) + '</small></div>' +
          '<button type="button" class="soft" style="height:32px;padding:0 12px;font-size:12px" data-mas="restoreOne" data-v="' + esc(t.id) + '">استعادة</button></div>'
        )).join('') : '<small class="muted">سلة المحذوفات فارغة حالياً.</small>') +
        '</section>';
    } else {
      const backups = Array.isArray(state.backupsList) ? state.backupsList : [];
      const s = state.appSettings || {};
      const sys = state.appSystem || {};
      const bp = state.backupPrefs || { autoBackupEnabled: true, intervalHours: 24, maxKeep: 10 };
      const lv = sys.localVersion || { version: '4.0.0', build: '' };
      const wvc = state.webVersionCheck || sys.webVersionCheck || null;
      const cm = getCloudMetrics();
      const webVerLabel = wvc && wvc.web && wvc.web.version
        ? (/^\d/.test(wvc.web.version) ? 'v' + wvc.web.version : wvc.web.version)
        : 'اضغط للفحص';

      html += '<div class="mas-settings-grid">' +
        /* 1. Friends Distribution & Rules */
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>توزيع ومشاركة مسار مع الأصدقاء</h2><small>بناء نسخة نظيفة تماماً للأصدقاء بدون بياناتك أو توكناتك الخاصة</small></div>' +
        '<span class="mas-state-badge is-ok">آمن بدون أسرار ✓</span></div>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="primary" data-mas="buildFriendsRelease">نسخة Windows للأصدقاء (.zip)</button>' +
        '<button type="button" class="outline" data-mas="buildUbuntuRelease">نسخة Ubuntu / Linux (.tar.gz)</button>' +
        (String((state.supabaseStatus && state.supabaseStatus.cloudProvider) || '').toLowerCase() === 'supabase' ? '' : '<button type="button" class="outline" data-mas="copyRulesFromStudio">نسخ قواعد Firestore المحصّنة</button>') +
        '<button type="button" class="outline" data-mas="openOnboardingFromStudio">معاينة معالج البداية</button>' +
        '</div></section>' +

        /* 2. Mobile Web PWA & Versions */
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>تطبيق الموبايل والإصدارات (Google · Web)</h2><small>إدارة حساب الأدمن، مقارنة إصدار الموبايل، والنشر على الويب</small></div>' +
        '<span class="mas-state-badge ' + (cm.connected ? 'is-ok' : 'is-warn') + '">' + (cm.connected ? 'متصل ✓' : 'غير متصل') + '</span></div>' +
        '<div class="mas-diff-row"><span class="muted">إصدار الكمبيوتر</span><strong class="mas-num" dir="ltr">v' + esc(lv.version) + (lv.build ? (' · ' + esc(lv.build)) : '') + '</strong></div>' +
        '<div class="mas-diff-row"><span class="muted">إصدار موقع الموبايل</span><strong class="mas-num" dir="ltr">' + esc(webVerLabel) +
        (wvc && wvc.status === 'outdated' ? ' (يحتاج تحديث)' : (wvc && wvc.status === 'up_to_date' ? ' ✓' : '')) + '</strong></div>' +
        (cm.email ? '<div class="mas-diff-row"><span class="muted">حساب Google</span><strong dir="ltr">' + esc(cm.email) + '</strong></div>' : '') +
        '<div class="row tight wrap">' +
        '<button type="button" class="soft" data-mas="checkWebVersion">مقارنة الإصدار</button>' +
        '<button type="button" class="outline" data-mas="verifyAuth">اختبار الاتصال</button>' +
        '<button type="button" class="outline" data-mas="switchGoogleAccount">تبديل الحساب</button>' +
        '</div></section>' +

        /* 2b. Supabase Cloud & Cloudflare Pages Migration Card */
        (() => {
          const sb = state.supabaseStatus || {};
          const activeProv = sb.cloudProvider === 'supabase' ? 'supabase' : 'firebase';
          const sbConnected = Boolean(sb.supabaseSignedIn);
          return '<section class="mas-card-panel">' +
            '<div class="mas-panel-head"><div><h2>سحابة Supabase واستضافة Cloudflare Pages</h2><small>اربط حساب Google على Supabase، رحّل كل الدرجات والكتالوج بضغطة واحدة، وانشر الموبايل على Cloudflare Pages</small></div>' +
            '<span class="mas-state-badge ' + (sbConnected ? 'is-ok' : 'is-warn') + '">' + (sbConnected ? 'Supabase متصل ✓' : 'غير متصل بعد') + '</span></div>' +
            '<div class="mas-diff-row"><span class="muted">المزوّد النشط حالياً</span><strong dir="ltr">' + (activeProv === 'supabase' ? 'Supabase (PostgreSQL + RLS)' : 'Firebase (Firestore)') + '</strong></div>' +
            (sb.supabaseUrl ? '<div class="mas-diff-row"><span class="muted">رابط Supabase</span><strong dir="ltr" style="font-size:.82rem">' + esc(sb.supabaseUrl) + '</strong></div>' : '') +
            (sb.supabaseEmail ? '<div class="mas-diff-row"><span class="muted">حساب Supabase</span><strong dir="ltr">' + esc(sb.supabaseEmail) + '</strong></div>' : '') +
            '<div class="row tight wrap">' +
            '<button type="button" class="primary" data-mas="supabaseGoogleLogin">تسجيل الدخول بحساب Google (Supabase)</button>' +
            '<button type="button" class="soft" data-mas="supabaseMigrateNow">ترحيل كل البيانات إلى Supabase الآن</button>' +
            '<button type="button" class="outline" data-mas="toggleCloudProvider" data-v="' + (activeProv === 'supabase' ? 'firebase' : 'supabase') + '">' +
            (activeProv === 'supabase' ? 'الرجوع إلى Firebase مؤقتاً' : 'تبديل المزوّد إلى Supabase') + '</button>' +
            '</div>' +
            '<form class="mas-settings-form" data-mas-form="cloudflarePages" style="margin-top:12px">' +
            '<label class="field">Cloudflare Account ID<input name="accountId" dir="ltr" value="' + esc(sb.cloudflareAccountId || '') + '" placeholder="مثال: a1b2c3d4..."></label>' +
            '<label class="field">اسم مشروع Cloudflare Pages<input name="projectName" dir="ltr" value="' + esc(sb.cloudflareProjectName || '') + '" placeholder="مثال: masar-pwa"></label>' +
            '<label class="field">Cloudflare API Token (صلاحية Pages: Edit)<input name="apiToken" type="password" dir="ltr" placeholder="' + (sb.hasCloudflareToken ? 'محفوظ ✓ (اتركه فارغاً للإبقاء عليه)' : 'أدخل API Token') + '"></label>' +
            '<div class="row tight wrap">' +
            '<button type="submit" class="outline">حفظ إعدادات Cloudflare</button>' +
            '<button type="button" class="soft" data-mas="deployCloudflarePages">نشر الموبايل على Cloudflare Pages</button>' +
            '</div></form></section>';
        })() +

        /* 3. Auto-Sync Extension & PDF Library */
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>السحب التلقائي ومكتبة الـ PDF</h2><small>إضافة المتصفح لـ Teams وواتساب + مجلد حفظ ملفات الـ PDF التلقائي</small></div>' +
        '<span class="mas-state-badge is-ok">جاهز</span></div>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="soft" data-mas="openAutoSyncFromStudio">معالج إعداد السحب التلقائي</button>' +
        '<button type="button" class="outline" data-mas="openExtFolder">فتح مجلد الإضافة</button>' +
        '<button type="button" class="outline" data-mas="launchBrowserWithExt">تشغيل المتصفح بالإضافة</button>' +
        '</div>' +
        '<form class="mas-settings-form" data-mas-form="pdfLibrary">' +
        '<label class="mas-check-row"><input type="checkbox" name="autoDownloadPdfs"' + (s.autoDownloadPdfs !== false ? ' checked' : '') + '><span>تحميل ملفات الـ PDF تلقائياً في الخلفية</span></label>' +
        '<label class="field">مجلد حفظ ملفات الـ PDF المنظّم حسب المادة<input name="pdfLibraryDir" dir="ltr" value="' + esc(s.pdfLibraryDir || '') + '" placeholder="' + esc(sys.defaultPdfLibraryDir || '') + '"></label>' +
        '<label class="field">الحد الأقصى لحجم الملف للتحميل التلقائي (MB)<input name="maxAutoPdfMb" type="number" min="1" max="50" value="' + esc(s.maxAutoPdfMb ?? 25) + '"></label>' +
        '<div class="row tight wrap"><button type="submit" class="primary">حفظ إعدادات المكتبة</button>' +
        '<button type="button" class="outline" data-mas="openPdfFolder">فتح مجلد الـ PDF</button></div>' +
        '</form></section>' +

        /* 4. Gemini AI & Telegram Bot */
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>الذكاء الاصطناعي (Gemini) وبوت تليجرام</h2><small>إعدادات المراجعة التلقائية للمحتوى وملخص تليجرام اليومي</small></div></div>' +
        '<form class="mas-settings-form" data-mas-form="integrations">' +
        '<label class="field">Gemini API Key (اختياري)<input name="geminiApiKey" type="password" dir="ltr" value="" placeholder="' + (s.hasGeminiApiKey ? 'محفوظ ✓ (اتركه فارغاً للإبقاء)' : 'AIzaSy...') + '"></label>' +
        '<label class="mas-check-row"><input type="checkbox" name="geminiAutoReview"' + (s.geminiAutoReview !== false ? ' checked' : '') + '><span>مراجعة وفلترة تلقائية بـ Gemini Flash عند السحب</span></label>' +
        '<label class="field">Telegram Bot Token<input name="telegramBotToken" type="password" dir="ltr" value="" placeholder="' + (s.hasTelegramBotToken ? 'محفوظ ✓ (اتركه فارغاً للإبقاء)' : '123456:ABC...') + '"></label>' +
        '<label class="field">Telegram Chat ID<input name="telegramChatId" dir="ltr" value="' + esc(s.telegramChatId || '') + '" placeholder="123456789"></label>' +
        (s.telegramPairingCode ? '<small class="muted">رمز إقران تليجرام: <code dir="ltr">/start ' + esc(s.telegramPairingCode) + '</code></small>' : '') +
        '<label class="mas-check-row"><input type="checkbox" name="dailyDigestEnabled"' + (s.dailyDigestEnabled ? ' checked' : '') + '><span>تفعيل ملخص تليجرام اليومي</span></label>' +
        '<label class="field">ساعة الملخص اليومي (0-23)<input name="dailyDigestHour" type="number" min="0" max="23" value="' + esc(s.dailyDigestHour ?? 8) + '"></label>' +
        '<div class="row tight wrap"><button type="submit" class="primary">حفظ إعدادات الربط</button>' +
        '<button type="button" class="outline" data-mas="testTelegram">اختبار تليجرام</button></div>' +
        '</form></section>' +

        /* 4b. Extension Gemini AI Guardian (Pre-Sync Audit + Prompt + Diagnostics Report) */
        (function () {
          const aiRep = s.extensionAiLastReport && typeof s.extensionAiLastReport === 'object' ? s.extensionAiLastReport : null;
          const aiIssues = aiRep && Array.isArray(aiRep.unresolvedIssues) ? aiRep.unresolvedIssues : [];
          const defaultPromptTxt = 'أنت حارس البيانات الذكي لنظام مسار. افحص العناصر المسحوبة من Teams وWhatsApp قبل حفظها، احذف الدردشة غير الدراسية، صحّح أسماء المواد والمواعيد، اقترح تحميل الملفات الأكاديمية الموثوقة فقط، وسجّل أي مشاكل عالقة مع خطوة عملية لحلها.';
          const promptVal = s.extensionAiPrompt || defaultPromptTxt;
          const issuesHtml = aiIssues.length
            ? aiIssues.slice(0, 8).map((iss) =>
                '<div class="mas-diff-row" style="align-items:flex-start"><div><strong>' + esc(iss.item || 'عنصر') + '</strong><br>' +
                '<small class="muted">' + esc(iss.reason || '') + '</small><br>' +
                '<small style="color:var(--mas-accent)">الحل المقترح: ' + esc(iss.userAction || 'راجع العنصر يدوياً') + '</small></div></div>'
              ).join('')
            : '<small class="muted">' + (aiRep ? 'لا توجد مشاكل عالقة في آخر عملية سحب ✓' : 'لم يُسجَّل تقرير مراجعة بعد — اضغط «اختبار مراجعة Gemini الآن» أو نفّذ مزامنة من الإكستنشن.') + '</small>';
          return '<section class="mas-card-panel" id="asAiGuardianCard">' +
            '<div class="mas-panel-head"><div><h2>حارس Gemini AI للإكستنشن (المراجعة الذكية قبل السحب)</h2>' +
            '<small>يفحص بيانات Teams وواتساب قبل حفظها، يتحقق من تحميل الملفات، ويتخطى تلقائياً عند فشل الـ API مع حفظ تقرير المشاكل العالقة.</small></div>' +
            '<span class="mas-state-badge ' + (s.extensionAiEnabled !== false ? 'is-ok' : '') + '">' + (s.extensionAiEnabled !== false ? 'مفعّل' : 'متوقف') + '</span></div>' +
            '<form class="mas-settings-form" data-mas-form="aiGuardian">' +
            '<label class="mas-check-row"><input id="asAiGuardianEnabled" type="checkbox" name="extensionAiEnabled"' + (s.extensionAiEnabled !== false ? ' checked' : '') + '><span>تفعيل فحص وتصحيح Gemini AI قبل حفظ أي بيانات مسحوبة من الإكستنشن</span></label>' +
            '<label class="field">برومبت وتعليمات الذكاء الاصطناعي المخصصة<textarea id="asAiGuardianPrompt" name="extensionAiPrompt" rows="4" dir="auto" style="width:100%;min-height:96px;padding:10px;border-radius:10px;background:var(--mas-bg);color:var(--mas-text);border:1px solid var(--mas-edge);font:inherit;line-height:1.6">' + esc(promptVal) + '</textarea></label>' +
            '<div class="row tight wrap">' +
            '<button type="submit" class="primary">حفظ البرومبت والإعدادات</button>' +
            '<button type="button" class="soft" id="asTestAiGuardianBtn" data-mas="testAiGuardian">اختبار مراجعة Gemini الآن</button>' +
            '<button type="button" class="outline" data-mas="resetAiPrompt">استعادة البرومبت الافتراضي</button>' +
            '</div></form>' +
            '<div id="asAiGuardianReportBox" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--mas-edge)">' +
            '<div class="mas-panel-head" style="margin-bottom:6px"><div><strong>آخر تقرير للذكاء الاصطناعي (المشاكل والحلول)</strong><br>' +
            '<small class="muted" id="asAiGuardianStatus">' + esc(aiRep ? (aiRep.summary || '') : 'جاهز لاستقبال تقارير المزامنة') + '</small></div></div>' +
            issuesHtml + '</div></section>';
        })() +

        /* 5. Safe Backups & File Maintenance */
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>النسخ الاحتياطي الآمن وصيانة الملفات</h2><small>نسخ محلية مع تحقق SHA-256، استعادة الكتالوج السحابي، وتنظيف الملفات اليتيمة</small></div></div>' +
        '<div class="mas-diff-row"><div><strong>نسخ احتياطي تلقائي دوري</strong><br><small class="muted">كل ' + esc(bp.intervalHours || 24) + ' ساعة (يحتفظ بآخر ' + esc(bp.maxKeep || 10) + ' نسخ)</small></div>' +
        '<button type="button" class="' + (bp.autoBackupEnabled !== false ? 'soft' : 'outline') + '" style="height:32px;padding:0 12px;font-size:12px" data-mas="toggleAutoBackup">' + (bp.autoBackupEnabled !== false ? 'مفعّل ✓' : 'متوقف') + '</button></div>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="primary" data-mas="createBackup">إنشاء نسخة احتياطية الآن</button>' +
        '<button type="button" class="outline" data-mas="validateBackup">فحص سلامة النسخ</button>' +
        '<button type="button" class="outline" data-mas="exportBackup">تصدير نسخة (JSON)</button>' +
        '<button type="button" class="outline" data-mas="recoverManifest">استعادة الكتالوج السحابي</button>' +
        '<button type="button" class="outline" data-mas="cleanupOrphans">تنظيف الملفات اليتيمة</button>' +
        '</div>' +
        '<label class="mas-upload-btn"><span>استعادة نسخة احتياطية من ملف (.json)</span><input type="file" data-mas-backup-import="1" accept=".json"></label>' +
        (backups.length
          ? backups.slice(0, 6).map((bk) => (
              '<div class="mas-diff-row"><div><strong>' + esc(bk.name || bk.id || 'نسخة احتياطية') + '</strong><br><small class="muted" dir="ltr">' + esc(bk.createdAt || '') + '</small></div>' +
              '<button type="button" class="outline" style="height:28px;padding:0 10px;font-size:12px" data-mas="restoreBackup" data-v="' + esc(bk.id || '') + '">استعادة</button></div>'
            )).join('')
          : '<small class="muted">النسخ المحلية تُحفظ بأمان عبر خادم مسار ويمكنك تنزيل نسخة JSON كاملة في أي وقت.</small>') +
        '</section>' +

        /* 6. Admin Session, Username/Password & Cloud Admin Accounts */
        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>تغيير اسم المستخدم وكلمة مرور الأدمن</h2><small>دخول مستقل عن الجيميل · الحد الأدنى 12 حرفاً/رقماً لضمان الحماية</small></div>' +
        (state.cloudAdminEmail ? '<span class="mas-pill is-ok" dir="ltr">' + esc(state.cloudAdminEmail) + '</span>' : '') + '</div>' +
        '<form data-mas-form="adminCredentials" style="display:flex;flex-direction:column;gap:10px">' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">' +
        '<label class="field">اسم المستخدم (Username)<input type="text" name="newUsername" dir="ltr" value="' + esc(state.adminUsername || '') + '" placeholder="admin_user" autocomplete="username"></label>' +
        '<label class="field">كلمة المرور الحالية<input type="password" name="currentPasscode" required autocomplete="current-password" placeholder="••••••••••••"></label>' +
        '<label class="field">كلمة المرور الجديدة (12 خانة فأكثر)<input type="password" name="newPasscode" minlength="12" autocomplete="new-password" placeholder="اتركها فارغة لو لم تغيّرها"></label>' +
        '<label class="field">تأكيد كلمة المرور الجديدة<input type="password" name="confirmPasscode" minlength="12" autocomplete="new-password" placeholder="أعد كتابة الجديدة"></label>' +
        '</div>' +
        '<label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--mas-sub)">' +
        '<input type="checkbox" name="syncCloudAdmin" checked>مزامنة الحساب على السحابة للدخول من الموبايل باسم المستخدم وكلمة المرور (مستقل عن الجيميل)</label>' +
        (state.adminUsername
          ? '<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--mas-warn,#fbbf24)">' +
            '<input type="checkbox" name="confirmClearUsername">أؤكد إزالة اسم المستخدم وتعطيل حساب السحابة عند ترك الحقل فارغاً</label>'
          : '') +
        '<div class="row tight wrap">' +
        '<button type="submit" class="primary">تحديث بيانات دخول الأدمن</button>' +
        '</div></form></section>' +

        '<section class="mas-card-panel">' +
        '<div class="mas-panel-head"><div><h2>حسابات الأدمن المصرّح لها على السحابة (config/admins)</h2><small>معزولة تماماً عن القراءة العامة · يتطلب تأكيد كلمة المرور الحالية لأي تعديل</small></div></div>' +
        '<div class="mas-diff-row"><div><strong>الحساب الأساسي (Owner UID)</strong><br><small class="muted" dir="ltr">' + esc(state.ownerUid || 'غير متصل') + '</small></div><span class="mas-pill is-ok">أساسي</span></div>' +
        (Array.isArray(state.adminUids) && state.adminUids.length
          ? state.adminUids.map((u) => (
              '<div class="mas-diff-row"><div><strong>أدمن إضافي</strong>' + (u === state.cloudAdminUid ? ' <small class="muted">(حساب اليوزر والباسورد)</small>' : '') + '<br><small class="muted" dir="ltr">' + esc(u) + '</small></div>' +
              '<button type="button" class="danger" style="height:28px;padding:0 10px;font-size:12px" data-mas="removeAdminUid" data-v="' + esc(u) + '">إزالة</button></div>'
            )).join('')
          : '<small class="muted">لا توجد حسابات أدمن إضافية بعد — فعّل خيار «مزامنة الحساب على السحابة» بالأعلى لإضافة حسابك المستقل تلقائياً.</small>') +
        '<div class="row tight wrap" style="margin-top:6px">' +
        '<input type="password" id="masAdminUidsCurrentPass" autocomplete="current-password" class="mas-filter-input" style="min-width:190px" placeholder="كلمة مرور الأدمن الحالية للتأكيد">' +
        '<input type="text" id="masNewAdminUid" dir="ltr" class="mas-filter-input" style="flex:1;min-width:200px" placeholder="أضف UID لحساب جوجل آخر (اختياري)">' +
        '<button type="button" class="outline" data-mas="addAdminUid">إضافة UID أدمن</button>' +
        '</div>' +
        '<div class="row tight wrap" style="margin-top:8px">' +
        '<button type="button" class="outline" data-mas="migrateAdminConfig">ترحيل config/admins من public/catalog</button>' +
        '<button type="button" class="outline" data-mas="refresh">تحديث البيانات من الخادم</button>' +
        '<button type="button" class="outline" data-mas="close">العودة لوضع الطالب</button>' +
        '<button type="button" class="danger" data-mas="lock">قفل وضع الإدارة فوراً</button>' +
        '</div></section></div>';
    }

    return html;
  }

  /* ==================== MAIN RENDER ==================== */
  function render() {
    if (!rootEl || !state.open) return;
    if (state.loading) {
      rootEl.innerHTML = '<div class="mas-auth-wrap"><div style="color:var(--mas-sub)">جاري تحميل لوحة الإدارة...</div></div>';
      return;
    }
    if (!state.unlocked || !state.desktopAvailable) {
      rootEl.innerHTML = renderAuthScreen();
      return;
    }

    let body = '';
    if (state.page === 'home') body = renderHome();
    else if (state.page === 'courses') body = state.activeCourseId ? renderCourseDrillDown() : renderCoursesLevel1();
    else if (state.page === 'dates') body = renderDatesHub();
    else if (state.page === 'grades') body = renderGradesHub();
    else if (state.page === 'publish') body = renderPublishHub();
    else body = renderSystemHub();

    rootEl.innerHTML = renderSidebar() +
      '<div class="mas-main-wrap">' +
      renderTopbar() +
      '<main class="mas-content"><div class="mas-shell-inner">' + renderAlertBar() + body + '</div></main></div>';

    if (state.inlineId) {
      const safeSel = (global.CSS && typeof global.CSS.escape === 'function') ? global.CSS.escape(state.inlineId) : state.inlineId.replace(/[^A-Za-z0-9_\-]/g, '');
      const inp = rootEl.querySelector('[data-mas-inline="' + safeSel + '"]');
      if (inp) { inp.focus(); inp.select(); }
    }
  }

  /* ==================== PRESERVED SLIDE-OVER DRAWERS ==================== */
  function openEditDrawer(item, kindForNew, forcedCourseId) {
    const isNew = !item;
    const kind = isNew ? (kindForNew || 'courses') : item.kind;
    const d = isNew ? {} : (item.draft || {});
    const savedAuto = state.studio.autosave && state.studio.autosave[isNew ? ('new:' + kind) : item.id];
    const autoData = savedAuto && savedAuto.data ? savedAuto.data : null;
    const v = (k, defVal) => (autoData && autoData[k] !== undefined ? autoData[k] : (d[k] !== undefined ? d[k] : (defVal || '')));

    const defaultCourse = forcedCourseId || (state.activeCourseId && state.activeCourseId !== '__unassigned__' ? state.activeCourseId : state.courseFilter);
    const selectedCid = (autoData && autoData.courseId !== undefined)
      ? autoData.courseId
      : (isNew ? defaultCourse : item.courseId);
    const courseOpts = '<option value="">— عام (بدون مادة) —</option>' + getItems('courses', false).map((c) => (
      '<option value="' + esc(c.id) + '"' + (selectedCid === c.id ? ' selected' : '') + '>' + esc(c.title) + '</option>'
    )).join('');

    let fields = '<label class="field">العنوان<input name="title" required value="' + esc(v('title', isNew ? '' : item.title)) + '"></label>';
    if (kind !== 'courses') {
      fields += '<label class="field">المادة<select name="courseId">' + courseOpts + '</select></label>';
    }
    if (kind === 'courses') {
      fields += '<label class="field">كود المادة<input name="code" value="' + esc(v('code')) + '"></label>' +
        '<label class="field">اللون<input type="color" name="color" value="' + esc(v('color', '#bba6ff')) + '"></label>' +
        '<label class="field">المحاضر<input name="instructor" value="' + esc(v('instructor')) + '"></label>' +
        '<label class="field">ملخص الجدول<input name="scheduleSummary" value="' + esc(v('scheduleSummary')) + '"></label>';
    } else if (kind === 'content') {
      fields += '<label class="field">النوع<select name="type">' + ['محاضرة', 'سكشن', 'معمل', 'شيت', 'فيديو'].map((t) => '<option' + (v('type', 'محاضرة') === t ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
        '<label class="field">الرابط / المرفق<input name="url" dir="ltr" value="' + esc(v('url')) + '"></label>' +
        '<label class="field">المجلد<input name="folder" value="' + esc(v('folder', state.folderFilter || 'General')) + '"></label>';
    } else if (kind === 'dates') {
      fields += '<label class="field">النوع<select name="type">' + [['exam', 'امتحان'], ['quiz', 'كويز'], ['assignment', 'تسليم'], ['project', 'مشروع']].map(([k, lbl]) => '<option value="' + k + '"' + (v('type', 'exam') === k ? ' selected' : '') + '>' + lbl + '</option>').join('') + '</select></label>' +
        '<label class="field">التاريخ<input type="date" name="date" value="' + esc(v('date')) + '"></label>' +
        '<label class="field">الوقت<input type="time" name="time" value="' + esc(v('time')) + '"></label>' +
        '<label class="field">القاعة / المكان<input name="location" value="' + esc(v('location')) + '"></label>';
    } else if (kind === 'files') {
      fields += '<label class="field">المجلد<input name="folder" value="' + esc(v('folder', state.folderFilter || 'General')) + '"></label>' +
        '<label class="field">المصدر<input name="source" value="' + esc(v('source', 'Manual')) + '"></label>' +
        '<label class="field">الرابط<input name="url" dir="ltr" value="' + esc(v('url')) + '"></label>';
    } else if (kind === 'grades') {
      fields += '<label class="field">الدرجة العظمى<input type="number" step="0.5" min="1" max="1000" name="maxScore" value="' + esc(v('maxScore', 10)) + '"></label>';
    }
    fields += '<label class="field">ملاحظات مشتركة<textarea name="notes" rows="3">' + esc(v('notes')) + '</textarea></label>';

    state.drawer = { kind: 'edit', id: isNew ? '' : item.id, entityKind: kind, rev: isNew ? null : (item.revision || 1) };
    drawerBackdrop.innerHTML = '<div class="mas-drawer' + (kind === 'grades' ? ' is-wide' : '') + '" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>' + (isNew ? ('إضافة ' + esc(KIND_LABELS[kind])) : ('تعديل: ' + esc(item.title))) + '</h2>' +
      '<button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<form class="mas-drawer-body" id="masEditForm" data-mas-dform="edit">' +
      (autoData ? '<small style="color:var(--mas-warn)">تم استرجاع مسودة محفوظة تلقائياً.</small>' : '') +
      fields +
      '</form>' +
      '<div class="mas-drawer-foot">' +
      '<button type="button" class="outline" data-mas-d="close">إلغاء</button>' +
      '<button type="submit" form="masEditForm" class="primary">حفظ كمسودة</button>' +
      '</div></div>';
    drawerBackdrop.hidden = false;
  }

  function openBulkDrawer() {
    const ids = Array.from(state.selected);
    const courseOpts = '<option value="">(بدون تغيير)</option>' + getItems('courses', false).map((c) => '<option value="' + esc(c.id) + '">' + esc(c.title) + '</option>').join('');
    state.drawer = { kind: 'bulk', ids };
    drawerBackdrop.innerHTML = '<div class="mas-drawer is-wide" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>تعديل جماعي (' + ids.length + ' عنصر)</h2><button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<form class="mas-drawer-body" id="masBulkForm" data-mas-dform="bulk">' +
      '<small class="muted">اترك أي خانة فارغة للحفاظ على القيمة الحالية.</small>' +
      '<label class="field">بادئة للعنوان (اختياري)<input name="titlePrefix"></label>' +
      '<label class="field">نقل إلى مجلد مادة<select name="courseId">' + courseOpts + '</select></label>' +
      '<label class="field">المحاضر (للمواد والمحتوى)<input name="instructor"></label>' +
      '<label class="field">إزاحة أيام للمواعيد (+ / -)<input type="number" name="shiftDays" placeholder="0"></label>' +
      '<label class="field">القاعة (للمواعيد)<input name="location"></label>' +
      '</form>' +
      '<div class="mas-drawer-foot"><button type="button" class="outline" data-mas-d="close">إلغاء</button><button type="submit" form="masBulkForm" class="primary">تطبيق على المحدد</button></div></div>';
    drawerBackdrop.hidden = false;
  }

  function openPasteDrawer(kind) {
    state.drawer = { kind: 'paste', entityKind: kind || 'courses' };
    state.pasteResult = null;
    const hint = kind === 'grades' ? 'الرقم الجامعي<Tab>الاسم<Tab>الدرجة (أو غائب)'
      : kind === 'dates' ? 'العنوان<Tab>YYYY-MM-DD<Tab>HH:mm<Tab>القاعة'
        : kind === 'files' ? 'اسم الملف<Tab>الرابط'
          : kind === 'content' ? 'العنوان<Tab>النوع'
            : 'اسم المادة<Tab>الكود<Tab>المحاضر';
    drawerBackdrop.innerHTML = '<div class="mas-drawer is-wide" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>لصق من جدول (' + esc(KIND_LABELS[kind] || '') + ')</h2><button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<form class="mas-drawer-body" id="masPasteForm" data-mas-dform="paste">' +
      '<small class="muted">التنسيق: ' + esc(hint) + ' — يتم حفظ الأصفار البادئة (مثل 0012) وتحويل الأرقام العربية تلقائياً.</small>' +
      '<textarea name="text" rows="8" placeholder="الصق الصفوف هنا..." dir="auto"></textarea>' +
      '<div id="masPastePreview"></div>' +
      '</form>' +
      '<div class="mas-drawer-foot"><button type="button" class="outline" data-mas-d="close">إغلاق</button><button type="submit" form="masPasteForm" class="soft">فحص ومعاينة</button><button type="button" class="primary" data-mas-d="commitPaste">إضافة الصفوف الصالحة</button></div></div>';
    drawerBackdrop.hidden = false;
  }

  function openScheduleDrawer() {
    const ids = getItems('', false).filter((it) => it.status === 'draft').map((it) => it.id);
    if (!ids.length) { showToast('لا توجد مسودات للجدولة'); return; }
    state.drawer = { kind: 'schedule', ids };
    const soon = new Date(Date.now() + 3600000);
    const localIso = new Date(soon.getTime() - soon.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    drawerBackdrop.innerHTML = '<div class="mas-drawer" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>جدولة نشر (' + ids.length + ' مسودة)</h2><button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<form class="mas-drawer-body" id="masSchedForm" data-mas-dform="schedule">' +
      '<small class="muted">سيُنفّذ النشر تلقائياً طالما خادم مسار يعمل. إذا كان الجهاز مغلقاً يُنفّذ فور التشغيل.</small>' +
      '<label class="field">التاريخ والوقت<input type="datetime-local" name="when" required value="' + esc(localIso) + '"></label>' +
      '</form>' +
      '<div class="mas-drawer-foot"><button type="button" class="outline" data-mas-d="close">إلغاء</button><button type="submit" form="masSchedForm" class="primary">تأكيد الجدولة</button></div></div>';
    drawerBackdrop.hidden = false;
  }

  async function openStudentPreviewDrawer() {
    const res = await apiReq('POST', '/api/admin/studio/preview-student', {});
    const items = (res.ok && res.data && res.data.items) || [];
    state.drawer = { kind: 'preview' };
    drawerBackdrop.innerHTML = '<div class="mas-drawer is-wide" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>معاينة الطالب الآمنة (' + items.length + ')</h2><button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<div class="mas-drawer-body">' +
      '<small class="muted">تعرض هذه القائمة النسخة المنشورة فقط — بدون مسودات، أو كشوف درجات، أو مقاعد، أو ملاحظات خاصة.</small>' +
      (items.length ? items.map((it) => '<div class="mas-diff-row"><div><strong><bdi>' + esc(it.title) + '</bdi></strong><br><small class="muted">' + esc(KIND_LABELS[it.kind] || '') + (it.fields && it.fields.date ? (' · ' + esc(it.fields.date)) : '') + (it.fields && it.fields.time ? (' · ' + esc(it.fields.time)) : '') + '</small></div></div>').join('') : '<p class="muted">لا توجد عناصر منشورة بعد.</p>') +
      '</div><div class="mas-drawer-foot"><button type="button" class="primary" data-mas-d="close">إغلاق</button></div></div>';
    drawerBackdrop.hidden = false;
  }

  function isDriveAuthGranted(data) {
    if (!data || typeof data !== 'object') return false;
    if (data.hasDriveToken) return true;
    if (data.driveCache && data.driveCache.hasDriveFile) return true;
    return Boolean(data.authState && data.authState.drivePermissionState === 'connected_ready');
  }

  function startDriveAuthPolling(statusEl) {
    clearInterval(authPollTimer);
    let tries = 0;
    authPollTimer = setInterval(async () => {
      if (!state.open || !state.drawer || state.drawer.kind !== 'driveAuth') {
        clearInterval(authPollTimer);
        authPollTimer = null;
        return;
      }
      tries += 1;
      if (tries > 40) {
        clearInterval(authPollTimer);
        authPollTimer = null;
        if (statusEl) statusEl.textContent = 'انتهت مهلة المتابعة التلقائية — اضغط «تحقّقت بالفعل — استكمال الرفع» بعد الموافقة.';
        return;
      }
      const r = await apiReq('GET', '/api/auth/status');
      if (r.ok && isDriveAuthGranted(r.data)) {
        clearInterval(authPollTimer);
        authPollTimer = null;
        closeDrawer();
        showToast('تم تفعيل صلاحية Google Drive وجاري رفع الملفات تلقائياً ✓');
        await refreshState({ silent: true });
        syncQueuePolling();
      }
    }, 3000);
  }

  function openDriveAuthDrawer(gAuth, pendingCount, jobId) {
    const safeUrl = safeGoogleAuthUrl(gAuth);
    state.drawer = { kind: 'driveAuth', authUrl: safeUrl, jobId: jobId || '' };
    const countLabel = Number(pendingCount || 0) > 0
      ? ('يوجد <strong>' + Number(pendingCount) + '</strong> ملف جاهز بانتظار الرفع.')
      : 'فعّل صلاحية Google Drive (drive.file) لرفع الملفات للطلاب.';
    drawerBackdrop.innerHTML = '<div class="mas-drawer" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>منح صلاحية Google Drive</h2><button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<div class="mas-drawer-body">' +
      '<p style="margin:0;line-height:1.7">' + countLabel + ' يستخدم مسار صلاحية <strong>drive.file</strong> فقط (لا يلمس ملفاتك الشخصية).</p>' +
      '<div id="masDriveAuthStatus" class="panel pad" style="font-size:13px;color:var(--sub)">بانتظار إتمام الموافقة في نافذة Google...</div>' +
      '<div class="row tight wrap" style="gap:8px">' +
      (safeUrl ? '<a class="primary" style="display:inline-flex;align-items:center;justify-content:center;padding:0 16px;height:40px;border-radius:10px;text-decoration:none" href="' + esc(safeUrl) + '" target="_blank" rel="noopener noreferrer" data-mas-d="openDrivePopup">منح الصلاحيات وفتح نافذة Google</a>' : '') +
      '<button type="button" class="outline" data-mas-d="openDriveSysBrowser">فتح في المتصفح الافتراضي</button>' +
      '<button type="button" class="outline" data-mas-d="copyDriveAuthUrl">نسخ رابط التأكيد</button>' +
      '<button type="button" class="soft" data-mas-d="checkDriveAuthNow">تحقّقت بالفعل — استكمال الرفع</button>' +
      '</div></div>' +
      '<div class="mas-drawer-foot"><button type="button" class="outline" data-mas-d="close">إغلاق</button></div></div>';
    drawerBackdrop.hidden = false;
    startDriveAuthPolling(drawerBackdrop.querySelector('#masDriveAuthStatus'));
  }

  function openImportGeneralDrawer(preselectCourseId) {
    const cidPref = preselectCourseId || (state.activeCourseId && state.activeCourseId !== '__unassigned__' ? state.activeCourseId : '');
    state.drawer = { kind: 'importGeneral', courseId: cidPref };
    const studioCourses = getItems('courses', false);
    const catCourses = (state.cloudStatus && state.cloudStatus.drive && Array.isArray(state.cloudStatus.drive.courses) && state.cloudStatus.drive.courses.length)
      ? state.cloudStatus.drive.courses
      : studioCourses;
    const seenIds = new Set();
    const mergedCourses = [];
    for (const c of [...studioCourses, ...catCourses]) {
      const id = String(c.id || '');
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      mergedCourses.push({ id, name: String(c.title || c.name || id) });
    }
    const opts = '<option value="">— مادة جديدة (اكتب اسمها تحت) —</option>' +
      mergedCourses.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === cidPref ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');
    drawerBackdrop.innerHTML = '<div class="mas-drawer is-wide" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>استيراد مجلد General من Teams</h2><button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<div class="mas-drawer-body">' +
      '<small class="muted">ارفع ملف <strong>General.zip</strong> اللي نزلته من Teams، أو اختر المجلد المفكوك من جهازك، أو الصق مسار المجلد المحلي — مع تحديد صريح هل يُحفظ للجميع في الكتالوج أم لنفسك فقط محلياً.</small>' +
      '<label class="field">نطاق الحفظ<select id="masImpScope">' +
      '<option value="both" selected>للجميع + وضع الطالب عندي (موصى به)</option>' +
      '<option value="catalog">للكتالوج المشترك فقط — دون تسجيل المادة عندي</option>' +
      '<option value="personal">لنفسي فقط — محلي في وضع الطالب (لا يظهر لأصحابك)</option>' +
      '</select></label>' +
      '<label class="field">المادة الهدف<select id="masImpCourseSel">' + opts + '</select></label>' +
      '<label class="field">اسم مادة جديدة (إذا اخترت «مادة جديدة»)<input id="masImpCourseName" placeholder="مثال: Discrete fall 2026"></label>' +
      '<label class="mas-check-row" id="masImpPubWrap"><input type="checkbox" id="masImpPublished" checked><span>نشر الملفات مباشرة للطلاب في الكتالوج</span></label>' +
      '<div class="mas-import-card">' +
      '<strong>1) رفع ملف ZIP مباشر (حتى 1 GB — رفع مجزّأ آمن)</strong>' +
      '<input type="file" id="masImpZipFile" class="mas-import-file" accept=".zip">' +
      '<button type="button" class="primary" data-mas-d="runImportZip">استيراد ملف General.zip</button>' +
      '</div>' +
      '<div class="mas-import-card">' +
      '<strong>2) اختيار مجلد General مفكوك من المتصفح</strong>' +
      '<input type="file" id="masImpDirFiles" class="mas-import-file" webkitdirectory multiple>' +
      '<button type="button" class="soft" data-mas-d="runImportDirPicker">رفع ملفات المجلد المحدد</button>' +
      '</div>' +
      '<div class="mas-import-card">' +
      '<strong>3) استيراد فوري من مسار مجلد على الكمبيوتر</strong>' +
      '<input id="masImpLocalPath" dir="ltr" placeholder="C:\\Users\\...\\Downloads\\General">' +
      '<button type="button" class="outline" data-mas-d="runImportLocalPath">استيراد فوري من المسار</button>' +
      '</div>' +
      '<div id="masImpResult" class="muted" style="font-size:13px"></div>' +
      '</div>' +
      '<div class="mas-drawer-foot">' +
      '<button type="button" class="soft" data-mas-d="mirrorDrive">رفع الملفات إلى Google Drive الآن</button>' +
      '<button type="button" class="outline" data-mas-d="close">إغلاق</button>' +
      '</div></div>';
    drawerBackdrop.hidden = false;
    const scopeSel = drawerBackdrop.querySelector('#masImpScope');
    const pubWrap = drawerBackdrop.querySelector('#masImpPubWrap');
    if (scopeSel && pubWrap) {
      scopeSel.addEventListener('change', () => {
        pubWrap.style.display = scopeSel.value === 'personal' ? 'none' : 'flex';
      });
    }
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const s = String(fr.result || '');
        const idx = s.indexOf(',');
        resolve(idx >= 0 ? s.slice(idx + 1) : s);
      };
      fr.onerror = () => reject(fr.error || new Error('read_error'));
      fr.readAsDataURL(file);
    });
  }

  function openSearchDrawer() {
    state.drawer = { kind: 'search' };
    drawerBackdrop.innerHTML = '<div class="mas-drawer" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>بحث سريع وأوامر</h2><button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<div class="mas-drawer-body">' +
      '<input class="mas-filter-input" style="width:100%" id="masGlobalSearchInp" placeholder="ابحث عن مادة، موعد، ملف، أو قسم...">' +
      '<div id="masGlobalSearchHits"></div>' +
      '</div></div>';
    drawerBackdrop.hidden = false;
    const inp = drawerBackdrop.querySelector('#masGlobalSearchInp');
    const renderHits = () => {
      const q = String(inp.value || '').trim().toLowerCase();
      const hits = getItems('', false).filter((it) => !q || String(it.title || '').toLowerCase().includes(q) || getCourseName(it).toLowerCase().includes(q)).slice(0, 18);
      drawerBackdrop.querySelector('#masGlobalSearchHits').innerHTML = hits.map((it) => (
        '<button type="button" class="mas-nav-btn" data-mas-d="' + (it.kind === 'courses' ? 'jumpCourse' : 'jumpEdit') + '" data-v="' + esc(it.id) + '">' +
        '<span><bdi>' + esc(it.title) + '</bdi></span><span class="mas-pill-count">' + esc(KIND_LABELS[it.kind] || '') + '</span></button>'
      )).join('') || '<p class="muted">لا توجد نتائج.</p>';
    };
    inp.addEventListener('input', renderHits);
    renderHits();
    inp.focus();
  }

  function analyzeGradeSheetEditor(ed) {
    const rows = (ed && Array.isArray(ed.rows)) ? ed.rows : [];
    const maxS = Number(toAsciiGradeDigits(ed && ed.maxScore));
    const hasMax = Number.isFinite(maxS) && maxS > 0;
    const idCounts = new Map();
    for (const r of rows) {
      const uid = normalizeGradeStudentId(r.studentId);
      if (uid) idCounts.set(uid, (idCounts.get(uid) || 0) + 1);
    }
    const byRowNum = new Map();
    let errorRows = 0;
    let overMaxRows = 0;
    let duplicateRows = 0;
    let invalidIdRows = 0;
    let invalidScoreRows = 0;
    for (const r of rows) {
      const rowIssues = [];
      const uid = normalizeGradeStudentId(r.studentId);
      if (!uid) {
        rowIssues.push({ kind: 'invalid_id', severity: 'error', text: 'رقم جامعي غير صالح' });
        invalidIdRows++;
      } else if ((idCounts.get(uid) || 0) > 1) {
        rowIssues.push({ kind: 'duplicate_id', severity: 'error', text: 'رقم مكرر (' + uid + ')' });
        duplicateRows++;
      }
      if (r.invalidText != null) {
        rowIssues.push({ kind: 'invalid_score', severity: 'error', text: 'درجة غير صالحة (' + r.invalidText + ')' });
        invalidScoreRows++;
      } else if (r.score != null && hasMax && Number(r.score) > maxS) {
        rowIssues.push({ kind: 'over_max', severity: 'warning', text: 'أعلى من العظمى (' + r.score + ' / ' + maxS + ')' });
        overMaxRows++;
      }
      if (rowIssues.length) {
        byRowNum.set(r.rowNum, rowIssues);
        if (rowIssues.some((x) => x.severity === 'error')) errorRows++;
      }
    }
    return {
      totalIssueRows: byRowNum.size,
      errorRows,
      overMaxRows,
      duplicateRows,
      invalidIdRows,
      invalidScoreRows,
      byRowNum,
    };
  }

  /* ==================== BUILT-IN GRADE SHEET EDITOR & UPLOAD DRAWERS ==================== */
  function renderGradeSheetEditorDrawer() {
    const ed = state.gradeSheetEditor;
    if (!ed || !drawerBackdrop) return;
    const courses = getItems('courses', false);
    const courseOpts = '<option value="">— اسم مخصص (أدناه) —</option>' + courses.map((c) => (
      '<option value="' + esc(c.id) + '"' + (ed.courseId === c.id ? ' selected' : '') + '>' + esc(c.title) + ((c.draft && c.draft.code) ? (' (' + esc(c.draft.code) + ')') : '') + '</option>'
    )).join('');

    const analysis = analyzeGradeSheetEditor(ed);
    if (ed.onlyIssues && analysis.totalIssueRows === 0) ed.onlyIssues = false;

    const q = String(ed.search || '').trim().toLowerCase();
    const visibleRows = (ed.rows || []).filter((r) => {
      if (ed.onlyIssues && !analysis.byRowNum.has(r.rowNum)) return false;
      if (!q) return true;
      return String(r.studentId || '').toLowerCase().includes(q) || String(r.studentName || '').toLowerCase().includes(q);
    });

    const summaryParts = [];
    if (analysis.overMaxRows) summaryParts.push(analysis.overMaxRows + ' درجة أعلى من العظمى');
    if (analysis.duplicateRows) summaryParts.push(analysis.duplicateRows + ' رقم مكرر');
    if (analysis.invalidScoreRows) summaryParts.push(analysis.invalidScoreRows + ' درجة غير صالحة');
    if (analysis.invalidIdRows) summaryParts.push(analysis.invalidIdRows + ' رقم جامعي غير صالح');

    const issuesPanelHtml = analysis.totalIssueRows > 0 ? (
      '<div class="mas-sheet-issues-box' + (analysis.errorRows ? ' has-err' : '') + '">' +
      '<div class="mas-sheet-issues-head">' +
      '<div class="mas-sheet-issues-title">يوجد ' + analysis.totalIssueRows + ' صفوف فيها تحذيرات (' + summaryParts.join(' · ') + ')</div>' +
      '</div>' +
      '<div class="mas-sheet-issues-actions">' +
      '<button type="button" class="soft" style="height:30px;padding:0 10px;font-size:12px" data-mas-d="gsToggleIssues">' +
      (ed.onlyIssues ? ('عرض كل الصفوف (' + (ed.rows || []).length + ')') : ('تجميع وعرض المشاكل فقط (' + analysis.totalIssueRows + ')')) +
      '</button>' +
      (analysis.overMaxRows > 0
        ? '<button type="button" class="outline" style="height:30px;padding:0 10px;font-size:12px" data-mas-d="gsClampOverMax">ضبط الزائد للعظمى (' + esc(ed.maxScore) + ')</button>'
        : '') +
      '<button type="button" class="outline" style="height:30px;padding:0 10px;font-size:12px;border-color:rgba(255,198,109,.45);color:var(--mas-warn)" data-mas-d="gsSaveForce"' + (ed.busy ? ' disabled' : '') + '>حفظ رغم التحذيرات</button>' +
      '</div></div>'
    ) : '';

    drawerBackdrop.innerHTML = '<div class="mas-drawer is-wide" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>تعديل كشف الدرجات: <bdi>' + esc(ed.assessmentName || 'كشف') + '</bdi></h2>' +
      '<button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<div class="mas-drawer-body">' +
      (ed.error ? '<div class="mas-integ-warn" style="border-color:rgba(255,133,142,.4);color:var(--mas-bad);background:rgba(255,133,142,.08)">' + esc(ed.error) + '</div>' : '') +
      issuesPanelHtml +
      '<div class="mas-sheet-meta-grid">' +
      '<label class="field">مجلد المادة<select data-mas-gedit-meta="courseId">' + courseOpts + '</select></label>' +
      '<label class="field">اسم المادة<input data-mas-gedit-meta="courseName" value="' + esc(ed.courseName || '') + '" placeholder="اسم المادة"></label>' +
      '<label class="field">اسم التقييم<input data-mas-gedit-meta="assessmentName" value="' + esc(ed.assessmentName || '') + '" placeholder="مثال: Quiz 1 أو Midterm"></label>' +
      '<label class="field">الدرجة العظمى<input type="number" step="0.5" min="1" max="1000" data-mas-gedit-meta="maxScore" value="' + esc(ed.maxScore) + '"></label>' +
      '</div>' +
      '<div class="mas-sheet-add-bar">' +
      '<input class="mas-sheet-inp" dir="ltr" data-mas-gedit-new="id" value="' + esc(ed.newId || '') + '" placeholder="الرقم الجامعي">' +
      '<input class="mas-sheet-inp" data-mas-gedit-new="name" value="' + esc(ed.newName || '') + '" placeholder="اسم الطالب (اختياري)">' +
      '<input class="mas-sheet-inp" dir="ltr" data-mas-gedit-new="score" value="' + esc(ed.newScore || '') + '" placeholder="الدرجة">' +
      '<button type="button" class="soft" style="height:32px;padding:0 11px;font-size:12px" data-mas-d="gsAddRow">+ إضافة طالب</button>' +
      '</div>' +
      '<div class="row tight" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
      '<div class="row tight" style="align-items:center;gap:8px;flex-wrap:wrap">' +
      '<input class="mas-filter-input" style="width:230px" data-mas-gedit-search="1" value="' + esc(ed.search || '') + '" placeholder="بحث بالرقم الجامعي أو الاسم...">' +
      (analysis.totalIssueRows > 0
        ? '<button type="button" class="mas-sheet-filter-btn' + (ed.onlyIssues ? ' is-active' : '') + '" data-mas-d="gsToggleIssues">' +
          (ed.onlyIssues ? ('عرض المشاكل فقط (' + analysis.totalIssueRows + ') ✓') : ('المشاكل فقط (' + analysis.totalIssueRows + ')')) +
          '</button>'
        : '') +
      '</div>' +
      '<small class="muted mas-num">إجمالي الطلاب: ' + (ed.rows || []).length + ((q || ed.onlyIssues) ? (' · معروض: ' + visibleRows.length) : '') + '</small>' +
      '</div>' +
      '<div class="mas-sheet-rows-wrap"><table class="mas-table"><thead><tr>' +
      '<th style="width:130px">الرقم الجامعي</th><th>الاسم</th><th style="width:118px">الدرجة</th><th style="width:44px"></th>' +
      '</tr></thead><tbody>' +
      (visibleRows.length ? visibleRows.slice(0, 250).map((r) => {
        const rIssues = analysis.byRowNum.get(r.rowNum) || [];
        const hasErr = rIssues.some((x) => x.severity === 'error');
        const rowCls = hasErr ? ' class="mas-sheet-row-err"' : (rIssues.length ? ' class="mas-sheet-row-warn"' : '');
        const tagsHtml = rIssues.length
          ? '<div class="mas-sheet-issue-tags">' + rIssues.map((x) => '<span class="mas-sheet-issue-tag' + (x.severity === 'error' ? ' is-err' : '') + '">' + esc(x.text) + '</span>').join('') + '</div>'
          : '';
        return '<tr' + rowCls + '>' +
          '<td><input class="mas-sheet-inp" dir="ltr" data-mas-gedit-row-id="' + r.rowNum + '" value="' + esc(r.studentId || '') + '"></td>' +
          '<td><input class="mas-sheet-inp" data-mas-gedit-row-name="' + r.rowNum + '" value="' + esc(r.studentName || '') + '">' + tagsHtml + '</td>' +
          '<td><input class="mas-sheet-inp" dir="ltr" data-mas-gedit-row-score="' + r.rowNum + '" value="' + esc(r.invalidText != null ? r.invalidText : (r.score == null ? '' : String(r.score))) + '" placeholder="غائب"></td>' +
          '<td><button type="button" class="ico" style="width:28px;height:28px;color:var(--mas-bad)" data-mas-d="gsDelRow" data-v="' + r.rowNum + '" aria-label="حذف صف">×</button></td>' +
          '</tr>';
      }).join('') : '<tr><td colspan="4" style="text-align:center;color:var(--mas-sub);padding:18px">لا توجد صفوف مطابقة.</td></tr>') +
      '</tbody></table></div>' +
      (visibleRows.length > 250 ? '<small class="muted">يتم عرض أول 250 صف — استخدم البحث أو زر «المشاكل فقط» للوصول السريع لأي طالب.</small>' : '') +
      '</div>' +
      '<div class="mas-drawer-foot">' +
      '<button type="button" class="outline" data-mas-d="close">إلغاء</button>' +
      ((analysis.totalIssueRows > 0 || ed.error)
        ? '<button type="button" class="soft" style="border-color:rgba(255,198,109,.45);color:var(--mas-warn)" data-mas-d="gsSaveForce"' + (ed.busy ? ' disabled' : '') + '>حفظ رغم التحذيرات</button>'
        : '') +
      '<button type="button" class="primary" data-mas-d="gsSave"' + (ed.busy ? ' disabled' : '') + '>' + (ed.busy ? 'جاري الحفظ...' : 'حفظ التعديلات') + '</button>' +
      '</div></div>';
    drawerBackdrop.hidden = false;
  }

  async function openGradeSheetEditorDrawer(sheetId) {
    if (!sheetId) return;
    state.drawer = { kind: 'gradeEdit', sheetId };
    drawerBackdrop.innerHTML = '<div class="mas-drawer is-wide" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>جاري تحميل كشف الدرجات...</h2><button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<div class="mas-drawer-body"><small class="muted">جاري جلب بيانات الطلاب والدرجات...</small></div></div>';
    drawerBackdrop.hidden = false;
    const r = await apiReq('GET', '/api/grades/admin/sheets?sheetId=' + encodeURIComponent(sheetId) + '&t=' + Date.now());
    if (!r.ok || !r.data || !r.data.sheet) {
      closeDrawer();
      showToast((r.data && r.data.error) || 'تعذر تحميل كشف الدرجات للتعديل.');
      return;
    }
    const sh = r.data.sheet;
    const recs = sh.records && typeof sh.records === 'object' ? Object.values(sh.records) : [];
    const courses = getItems('courses', false);
    const resolvedKey = resolveGradeSheetFolderKey(sh, courses);
    const matchedCid = resolvedKey && !resolvedKey.startsWith('__') ? resolvedKey : '';
    state.gradeSheetEditor = {
      id: sh.id,
      courseId: matchedCid,
      courseName: String(sh.courseName || ''),
      courseCode: String(sh.courseCode || ''),
      assessmentName: String(sh.assessmentName || ''),
      maxScore: sh.maxScore != null ? sh.maxScore : 10,
      rows: recs.map((rec, i) => ({
        rowNum: i + 1,
        studentId: String(rec.studentId || ''),
        studentName: String(rec.studentName || ''),
        score: rec.absent || rec.score == null ? null : rec.score,
        invalidText: null,
      })),
      search: '',
      onlyIssues: false,
      newId: '',
      newName: '',
      newScore: '',
      busy: false,
      error: '',
    };
    renderGradeSheetEditorDrawer();
  }

  function renderGradeUploadDrawer() {
    const up = state.gradeUpload;
    if (!up || !drawerBackdrop) return;
    const courses = getItems('courses', false);
    const courseOpts = '<option value="">— اختر مجلد المادة —</option>' + courses.map((c) => (
      '<option value="' + esc(c.id) + '"' + (up.courseId === c.id ? ' selected' : '') + '>' + esc(c.title) + ((c.draft && c.draft.code) ? (' (' + esc(c.draft.code) + ')') : '') + '</option>'
    )).join('');

    let previewHtml = '';
    if (up.preview) {
      const pv = up.preview;
      const st = pv.stats || {};
      previewHtml = '<div class="mas-card-panel" style="padding:12px">' +
        '<div class="mas-panel-head"><div><h2 style="font-size:14px">معاينة الكشف المستخرج</h2>' +
        '<small class="mas-num">إجمالي: ' + Number(st.totalRows || pv.rows.length || 0) + ' · صالح: ' + Number(st.okCount || 0) + ' · فارغ/غائب: ' + Number(st.blankCount || 0) + ' · أخطاء: ' + Number(st.errorCount || 0) + '</small></div></div>' +
        '<div style="display:grid;gap:8px">' +
        (pv.assessments || []).map((a, idx) => (
          '<div class="mas-sheet-col-card">' +
          '<input type="checkbox" data-mas-gup-col-sel="' + idx + '"' + (a.selected ? ' checked' : '') + ' aria-label="تحديد التقييم">' +
          '<input class="mas-sheet-inp" data-mas-gup-col-name="' + idx + '" value="' + esc(a.name || '') + '" placeholder="اسم التقييم">' +
          '<input class="mas-sheet-inp" type="number" step="0.5" min="1" max="1000" data-mas-gup-col-max="' + idx + '" value="' + esc(a.maxScore || 10) + '" title="الدرجة العظمى">' +
          '</div>'
        )).join('') +
        '</div>' +
        '<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--mas-sub);margin-top:4px">' +
        '<input type="checkbox" data-mas-gup-replace="1"' + (up.replaceAll ? ' checked' : '') + '> استبدال كامل للدرجات السابقة لنفس التقييم (بدلاً من الدمج)</label>' +
        '</div>';
    }

    drawerBackdrop.innerHTML = '<div class="mas-drawer is-wide" role="dialog" aria-modal="true">' +
      '<div class="mas-drawer-head"><h2>رفع وتحليل كشف درجات (PDF / Excel / CSV)</h2>' +
      '<button type="button" class="ico" data-mas-d="close" aria-label="إغلاق">×</button></div>' +
      '<div class="mas-drawer-body">' +
      '<small class="muted">يُحلّل الملف في الذاكرة ويُحفظ الكشف داخل مجلد المادة المختارة مع عزل كامل لدرجة كل طالب حسب رقمه الجامعي.</small>' +
      (up.msg ? '<div class="mas-integ-warn" style="' + (up.isErr ? 'border-color:rgba(255,133,142,.4);color:var(--mas-bad);background:rgba(255,133,142,.08)' : 'border-color:rgba(137,221,205,.4);color:var(--mas-good);background:rgba(137,221,205,.09)') + '">' + esc(up.msg) + '</div>' : '') +
      '<div class="mas-sheet-meta-grid">' +
      '<label class="field">مجلد المادة<select data-mas-gup="courseId">' + courseOpts + '</select></label>' +
      '<label class="field">أو اسم مادة مخصص<input data-mas-gup="customCourse" value="' + esc(up.customCourse || '') + '" placeholder="اتركه فارغاً لو اخترت مادة"></label>' +
      '<label class="field">اسم التقييم (اختياري)<input data-mas-gup="assessmentOverride" value="' + esc(up.assessmentOverride || '') + '" placeholder="مثال: Quiz 1"></label>' +
      '<label class="field">الدرجة العظمى (اختياري)<input type="number" step="0.5" min="1" max="1000" data-mas-gup="maxOverride" value="' + esc(up.maxOverride || '') + '" placeholder="10"></label>' +
      '</div>' +
      '<label class="field">اختر ملف الدرجات (.pdf / .xlsx / .xls / .csv)' +
      '<input type="file" accept=".pdf,.xlsx,.xls,.csv" data-mas-gup-file="1"' + (up.busy ? ' disabled' : '') + '></label>' +
      previewHtml +
      '</div>' +
      '<div class="mas-drawer-foot">' +
      '<button type="button" class="outline" data-mas-d="close">إغلاق</button>' +
      (up.preview ? '<button type="button" class="primary" data-mas-d="gupPublish"' + (up.busy ? ' disabled' : '') + '>' + (up.busy ? 'جاري النشر...' : 'نشر وحفظ داخل مجلد المادة') + '</button>' : '') +
      '</div></div>';
    drawerBackdrop.hidden = false;
  }

  function openGradeUploadDrawer(defaultCourseId, customCourseName) {
    const cid = defaultCourseId && !String(defaultCourseId).startsWith('__') ? String(defaultCourseId) : '';
    state.drawer = { kind: 'gradeUpload' };
    state.gradeUpload = {
      courseId: cid,
      customCourse: cid ? '' : String(customCourseName || ''),
      assessmentOverride: '',
      maxOverride: '',
      replaceAll: false,
      preview: null,
      busy: false,
      msg: '',
      isErr: false,
    };
    renderGradeUploadDrawer();
  }

  /* ==================== EVENT HANDLERS ==================== */
  async function onRootClick(e) {
    const b = e.target.closest('[data-mas]');
    if (!b) return;
    const act = b.dataset.mas;
    const v = b.dataset.v || '';

    if (act === 'close') close();
    else if (act === 'toggleSide') { state.sidebarOpen = !state.sidebarOpen; render(); }
    else if (act === 'closeSide') { state.sidebarOpen = false; render(); }
    else if (act === 'go') { navigateTo(v); }
    else if (act === 'goSub') { navigateTo(b.dataset.page || 'home', { subTab: b.dataset.sub || '' }); }
    else if (act === 'subTab') {
      const hub = b.dataset.hub || state.page;
      if (state.subTabs[hub] !== undefined) {
        state.subTabs[hub] = v;
        state.pageNo = 0;
        state.selected.clear();
        state.tab = 'all';
        render();
        loadDataForCurrentView().then(render);
      }
    }
    else if (act === 'openCourse') {
      state.page = 'courses';
      state.activeCourseId = v;
      state.courseTab = 'lectures_files';
      state.folderFilter = '';
      state.search = '';
      state.tab = 'all';
      state.pageNo = 0;
      state.selected.clear();
      render();
    }
    else if (act === 'backToCourses') {
      state.page = 'courses';
      state.activeCourseId = '';
      state.folderFilter = '';
      state.selected.clear();
      state.pageNo = 0;
      render();
    }
    else if (act === 'courseTab') {
      state.courseTab = v;
      state.folderFilter = '';
      state.selected.clear();
      state.pageNo = 0;
      state.tab = 'all';
      render();
    }
    else if (act === 'folderFilter') { state.folderFilter = v; state.pageNo = 0; state.selected.clear(); render(); }
    else if (act === 'openGradesCourse') {
      state.page = 'grades';
      state.subTabs.grades = 'sheets';
      state.gradesCourseId = v;
      state.search = '';
      state.tab = 'all';
      state.pageNo = 0;
      state.selected.clear();
      render();
    }
    else if (act === 'gradesBack') {
      state.gradesCourseId = '';
      state.search = '';
      state.tab = 'all';
      state.pageNo = 0;
      state.selected.clear();
      render();
    }
    else if (act === 'toggleGradesView') {
      state.gradesView = state.gradesView === 'folders' ? 'all' : 'folders';
      state.pageNo = 0;
      render();
    }
    else if (act === 'openGradeUpload') {
      const defCid = v || ((state.gradesCourseId && !state.gradesCourseId.startsWith('__')) ? state.gradesCourseId : ((state.activeCourseId && state.activeCourseId !== '__unassigned__') ? state.activeCourseId : ''));
      openGradeUploadDrawer(defCid, b.dataset.cname || '');
    }
    else if (act === 'editPubSheet') {
      openGradeSheetEditorDrawer(v);
    }
    else if (act === 'delPubSheet' && v) {
      if (!global.confirm('هل أنت متأكد من حذف كشف الدرجات هذا نهائياً؟')) return;
      const r = await apiReq('POST', '/api/grades/admin/sheets/' + encodeURIComponent(v) + '/delete', {});
      if (r.ok) {
        showToast('تم حذف كشف الدرجات ✓');
        await loadAdminGradeSheets();
        render();
      } else {
        showToast((r.data && r.data.error) || 'تعذر حذف كشف الدرجات');
      }
    }
    else if (act === 'toggleCourseView') { state.courseView = state.courseView === 'cards' ? 'rows' : 'cards'; render(); }
    else if (act === 'toggleHomeCView') { state.homeCourseView = state.homeCourseView === 'rows' ? 'cards' : 'rows'; render(); }
    else if (act === 'homeCFilter') { state.homeCourseFilter = v; render(); }
    else if (act === 'calPrev') {
      state.calMonth -= 1;
      if (state.calMonth < 0) { state.calMonth = 11; state.calYear -= 1; }
      render();
    }
    else if (act === 'calNext') {
      state.calMonth += 1;
      if (state.calMonth > 11) { state.calMonth = 0; state.calYear += 1; }
      render();
    }
    else if (act === 'newInCourse') { openEditDrawer(null, b.dataset.kind || 'content', b.dataset.course || ''); }
    else if (act === 'pubCourse') {
      const ids = getItems('', false).filter((it) => (it.id === v || it.courseId === v) && it.status === 'draft').map((it) => it.id);
      if (!ids.length) { showToast('لا توجد مسودات غير منشورة داخل هذه المادة ✓'); return; }
      const r = await apiReq('POST', '/api/admin/studio/publish', { ids });
      if (r.ok) { showToast('تم نشر ' + (r.data.publishedIds ? r.data.publishedIds.length : ids.length) + ' عنصر في المادة بنجاح ✓'); refreshState(); }
      else showToast(r.data.error || 'تعذر النشر');
    }
    else if (act === 'refreshUsers') { void loadUsersPresence(); }
    else if (act === 'toggleUsersErrors') { state.usersOnlyErrors = !state.usersOnlyErrors; render(); }
    else if (act === 'forceUpdateOutdated' || act === 'forceUpdateUser') {
      if (state.usersForceBusy) return;
      const isSingle = act === 'forceUpdateUser';
      const targetUid = isSingle ? String(v || '').trim() : '';
      const targetName = isSingle ? String((btn && btn.dataset && btn.dataset.name) || 'الطالب') : '';
      const ud = state.usersData || {};
      const sum = ud.summary || {};
      const outdatedCnt = Number(sum.outdatedUsers || 0);
      const mode = isSingle ? 'uids' : (outdatedCnt > 0 ? 'outdated' : 'all');
      const confirmMsg = isSingle
        ? ('سيتم فرض تحديث فوري على جهاز «' + targetName + '» (مسح الكاش وإعادة التحميل لأحدث إصدار) فور فتحه للتطبيق. متابعة؟')
        : (outdatedCnt > 0
          ? ('سيتم إرسال أمر تحديث إجباري لجميع الأجهزة التي تعمل بنسخة قديمة (' + outdatedCnt + ' حساب) لتحديثها تلقائياً فور فتح التطبيق. متابعة؟')
          : 'سيتم إرسال أمر تحديث إجباري لجميع مستخدمي الموبايل لتحديث الكاش لأحدث إصدار فور فتح التطبيق. متابعة؟');
      if (!global.confirm(confirmMsg)) return;
      state.usersForceBusy = true;
      render();
      try {
        const payload = {
          mode,
          targetUids: isSingle && targetUid ? [targetUid] : [],
          targetBuild: String(sum.latestBuild || '').trim(),
        };
        const r = await apiReq('POST', '/api/admin/studio/users/force-update', payload);
        if (r && r.ok && r.data && r.data.ok) {
          if (state.usersData && r.data.forceUpdate) {
            state.usersData.forceUpdate = r.data.forceUpdate;
          }
          const webNote = r.data.webDeployTriggered
            ? ' + جاري نشر أحدث نسخة للموبايل تلقائياً'
            : (r.data.needsWebDeploy ? ' (تأكد من الضغط على «نشر أحدث نسخة للموبايل» لتحديث الموقع)' : '');
          showToast((isSingle ? ('تم إرسال أمر التحديث الإجباري لـ ' + targetName + ' ✓') : 'تم تفعيل التحديث الإجباري بنجاح ✓') + webNote);
          await loadUsersPresence();
        } else {
          showToast((r && r.data && r.data.error) || 'تعذر إرسال أمر التحديث الإجباري');
        }
      } catch {
        showToast('تعذر الاتصال بخادم مسار المحلي.');
      } finally {
        state.usersForceBusy = false;
        render();
      }
    }
    else if (act === 'checkGradeClaim') {
      const sid = String(state.claimStudentId || '').trim();
      if (!sid) { showToast('اكتب الرقم الجامعي أولاً.'); return; }
      state.claimBusy = true;
      render();
      try {
        const r = await apiReq('GET', '/api/admin/studio/grade-claim?studentId=' + encodeURIComponent(sid));
        state.claimResult = (r && r.data && typeof r.data === 'object') ? r.data : { ok: false, error: 'تعذر فحص حالة الربط.' };
      } catch {
        state.claimResult = { ok: false, error: 'تعذر الاتصال بخادم مسار المحلي.' };
      } finally {
        state.claimBusy = false;
        render();
      }
    }
    else if (act === 'resetGradeClaim') {
      const sid = String(state.claimStudentId || '').trim();
      if (!sid) { showToast('اكتب الرقم الجامعي أولاً.'); return; }
      const cr = state.claimResult && state.claimResult.studentId === sid ? state.claimResult : null;
      const emailTxt = (cr && (cr.claimedEmail || cr.claimedUid)) || 'غير محدّد (اضغط فحص الربط أولاً للتأكد)';
      const nameTxt = (cr && (cr.claimedName || cr.officialName)) || '—';
      const msg = 'هل تريد فك ربط الرقم الجامعي نهائياً؟\n' +
        '• الحساب / الإيميل: ' + emailTxt + '\n' +
        '• الرقم الجامعي: ' + sid + '\n' +
        '• الاسم الرسمي: ' + nameTxt + '\n' +
        'سيتم إزالة درجات الحساب وإعادة تعيين الوضع المجهول وجروبات الصحاب.';
      if (!global.confirm(msg)) return;
      state.claimBusy = true;
      render();
      try {
        const r = await apiReq('POST', '/api/admin/studio/grade-claim/reset', { studentId: sid });
        if (r && r.ok && r.data && r.data.ok) {
          state.claimResult = { ...r.data, exists: true, resetDone: true };
          showToast('تم فك ربط الرقم الجامعي ' + r.data.studentId + ' بنجاح ✓');
        } else {
          state.claimResult = (r && r.data && typeof r.data === 'object') ? r.data : { ok: false, error: 'تعذر فك ربط الرقم الجامعي.' };
          showToast((state.claimResult && state.claimResult.error) || 'تعذر فك ربط الرقم الجامعي.');
        }
      } catch {
        state.claimResult = { ok: false, error: 'تعذر الاتصال بخادم مسار المحلي.' };
      } finally {
        state.claimBusy = false;
        render();
      }
    }
    else if (act === 'copyRulesFromStudio') {
      global.dispatchEvent(new CustomEvent('masar:copy-firestore-rules'));
      showToast('تم إرسال أمر نسخ قواعد Firestore المحدثة ✓');
    }
    else if (act === 'addAdminUid') {
      const inp = rootEl && rootEl.querySelector('#masNewAdminUid');
      const pwInp = rootEl && rootEl.querySelector('#masAdminUidsCurrentPass');
      const uid = inp ? String(inp.value || '').trim() : '';
      const currentPasscode = pwInp ? String(pwInp.value || '').trim() : '';
      if (!uid) { showToast('أدخل UID أولاً'); return; }
      if (!currentPasscode) { showToast('أدخل كلمة مرور الأدمن الحالية للتأكيد'); return; }
      const r = await apiReq('POST', '/api/admin/studio/admin-uids', { action: 'add', uid, currentPasscode });
      if (r.ok && r.data && r.data.ok) {
        state.adminUids = Array.isArray(r.data.adminUids) ? r.data.adminUids : state.adminUids;
        if (inp) inp.value = '';
        if (pwInp) pwInp.value = '';
        showToast(r.data.pushedToCloud ? 'تمت إضافة الأدمن وحفظ config/admins ✓' : 'تمت الإضافة محلياً — تأكد من الاتصال بالسحابة');
        render();
      } else {
        showToast((r.data && r.data.error) || 'تعذرت إضافة الأدمن');
      }
    }
    else if (act === 'removeAdminUid' && v) {
      const pwInp = rootEl && rootEl.querySelector('#masAdminUidsCurrentPass');
      const currentPasscode = pwInp ? String(pwInp.value || '').trim() : '';
      if (!currentPasscode) { showToast('أدخل كلمة مرور الأدمن الحالية للتأكيد قبل الإزالة'); return; }
      const r = await apiReq('POST', '/api/admin/studio/admin-uids', { action: 'remove', uid: v, currentPasscode });
      if (r.ok && r.data && r.data.ok) {
        state.adminUids = Array.isArray(r.data.adminUids) ? r.data.adminUids : [];
        if (pwInp) pwInp.value = '';
        const revWarn = r.data.tokensRevocation && !r.data.tokensRevocation.revoked && r.data.tokensRevocation.warning;
        showToast(revWarn ? ('تمت الإزالة ✓ · ' + r.data.tokensRevocation.warning) : 'تمت إزالة حساب الأدمن ✓');
        render();
      } else {
        showToast((r.data && r.data.error) || 'تعذرت الإزالة');
      }
    }
    else if (act === 'migrateAdminConfig') {
      const r = await apiReq('POST', '/api/admin/studio/migrate-admin-config', {});
      if (r.ok && r.data && r.data.ok) {
        state.adminUids = Array.isArray(r.data.adminUids) ? r.data.adminUids : state.adminUids;
        showToast('تم ترحيل صلاحيات الأدمن إلى config/admins بأمان ✓');
        render();
      } else {
        showToast((r.data && r.data.error) || 'تعذر الترحيل');
      }
    }
    else if (act === 'toggleClaimPolicy') {
      const nextFlag = !state.requireClaimCode;
      const r = await apiReq('POST', '/api/grades/admin/claim-policy', { requireClaimCode: nextFlag });
      if (r.ok && r.data && r.data.ok) {
        state.requireClaimCode = Boolean(r.data.requireClaimCode);
        showToast(state.requireClaimCode ? 'تم تفعيل اشتراط كود التفعيل السري ✓' : 'تم إيقاف اشتراط كود التفعيل ✓');
        render();
      } else {
        showToast((r.data && r.data.error) || 'تعذر تحديث سياسة كود التفعيل');
      }
    }
    else if (act === 'downloadClaimCodesCsv') {
      try {
        const resp = await fetch('/api/grades/admin/claim-codes.csv', { headers: apiHeaders() });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const blob = await resp.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'masar-student-claim-codes.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        showToast('تم تصدير ملف أكواد التفعيل (CSV) — وزّعه بخصوصية ✓');
      } catch {
        showToast('تعذر تصدير ملف أكواد التفعيل');
      }
    }
    else if (act === 'tab') { state.tab = v; state.pageNo = 0; state.selected.clear(); render(); }
    else if (act === 'toggleLayout') { state.layout = state.layout === 'rows' ? 'cards' : 'rows'; render(); }
    else if (act === 'pgPrev') { state.pageNo = Math.max(0, state.pageNo - 1); render(); }
    else if (act === 'pgNext') { state.pageNo++; render(); }
    else if (act === 'clearSel') { state.selected.clear(); render(); }
    else if (act === 'refresh') refreshState();
    else if (act === 'lock') {
      await apiReq('POST', '/api/catalog/admin/logout', {}).catch(() => {});
      state.unlocked = false; state.adminToken = ''; closeDrawer(); render();
    }
    else if (act === 'new') openEditDrawer(null, v);
    else if (act === 'edit') openEditDrawer(getItems('', false).find((x) => x.id === v) || null);
    else if (act === 'inlineStart') { state.inlineId = v; render(); }
    else if (act === 'openBulk') openBulkDrawer();
    else if (act === 'openPaste') openPasteDrawer(v);
    else if (act === 'openSchedule') openScheduleDrawer();
    else if (act === 'previewStudent') openStudentPreviewDrawer();
    else if (act === 'openSearch') openSearchDrawer();
    else if (act === 'openImportGeneral') openImportGeneralDrawer(v);
    else if (act === 'pushCloudAll') {
      const r = await apiReq('POST', '/api/catalog/sync-public', { pushLocal: true, includeGrades: true });
      if (r.ok) {
        const gOk = r.data.gradesResult ? (r.data.gradesResult.pushedCount || 0) : 0;
        showToast('تم نشر الكتالوج v' + (r.data.version || state.catalogVersion) + (gOk ? (' ودرجات ' + gOk + ' طالب') : '') + ' للسحابة ✓');
        refreshState();
      } else {
        showToast((r.data && r.data.error) || 'تعذر النشر للسحابة — تأكد من تسجيل الدخول بحساب Google');
      }
    }
    else if (act === 'deployWeb') {
      const r = await apiReq('POST', '/api/cloud/deploy-web', {});
      const gAuth = r.data && r.data.needsAuth ? safeGoogleAuthUrl(r.data.authUrl) : '';
      if (gAuth) openAuthPopup(gAuth, 'نشر الموبايل', false);
      else if (r.ok) showToast('تم تحديث موقع الموبايل بنجاح ✓');
      else showToast((r.data && r.data.error) || 'تعذر تحديث موقع الموبايل');
    }
    else if (act === 'supabaseGoogleLogin') {
      const port = (global.location && global.location.port) ? (':' + global.location.port) : '';
      const loginUrl = 'http://localhost' + port + '/cloud-login?provider=supabase';
      openAuthPopup(loginUrl, 'ربط حساب Supabase', true);
    }
    else if (act === 'supabaseMigrateNow') {
      b.disabled = true;
      showToast('جاري ترحيل الكتالوج والـ 888 طالب والليدربورد إلى Supabase...');
      try {
        const r = await apiReq('POST', '/api/cloud/supabase/migrate-now', {});
        if (r && r.ok && r.data && r.data.ok) {
          const gCnt = (r.data.grades && r.data.grades.pushedCount) || 0;
          const mCnt = (r.data.legacyMigration && r.data.legacyMigration.upserted) || 0;
          showToast('تم ترحيل كل البيانات بنجاح ✓ (' + gCnt + ' طالب + الكتالوج + الليدربورد + ' + mCnt + ' إيميل ترحيل)');
          await refreshState();
        } else {
          showToast((r && r.data && r.data.error) || 'تعذر الترحيل — تأكد من تسجيل الدخول في Supabase أولاً');
        }
      } finally {
        b.disabled = false;
      }
    }
    else if (act === 'toggleCloudProvider') {
      const nextProv = v === 'supabase' ? 'supabase' : 'firebase';
      const r = await apiReq('POST', '/api/cloud/supabase/config', { cloudProvider: nextProv });
      if (r && r.ok) {
        showToast('تم تبديل المزوّد النشط إلى ' + (nextProv === 'supabase' ? 'Supabase' : 'Firebase') + ' ✓');
        await refreshState();
      } else {
        showToast((r && r.data && r.data.error) || 'تعذر تبديل المزوّد');
      }
    }
    else if (act === 'deployCloudflarePages') {
      b.disabled = true;
      showToast('جاري نشر تطبيق الموبايل على Cloudflare Pages...');
      try {
        const r = await apiReq('POST', '/api/cloud/cloudflare/deploy-web', {});
        if (r && r.ok && r.data && r.data.ok) {
          showToast('تم النشر على Cloudflare Pages ✓ ' + (r.data.hostingUrl || ''));
          await refreshState();
        } else {
          showToast((r && r.data && r.data.error) || 'تأكد من حفظ إعدادات Cloudflare Pages أولاً');
        }
      } finally {
        b.disabled = false;
      }
    }
    else if (act === 'openLegacyCatalog') { close(); if (global.MasarCatalog && global.MasarCatalog.open) global.MasarCatalog.open('admin'); }
    else if (act === 'openOneDriveSync') {
      navigateTo('publish', { subTab: 'onedrive' });
    }
    else if (act === 'odPickPath') {
      state.oneDrive.folderPath = v;
      const inp = rootEl && rootEl.querySelector('#masOdPath');
      if (inp) inp.value = v;
      render();
    }
    else if (act === 'odDetect') {
      state.oneDrive.busy = true;
      render();
      try {
        const r = await apiReq('GET', '/api/catalog/onedrive/detect');
        if (r && r.ok && r.data && Array.isArray(r.data.paths) && r.data.paths.length) {
          state.oneDrive.detectedPaths = r.data.paths;
          if (!state.oneDrive.folderPath) state.oneDrive.folderPath = r.data.paths[0];
          showToast('تم اكتشاف ' + r.data.paths.length + ' مجلد OneDrive على جهازك ✓');
        } else {
          await loadOneDriveStatus({ silent: true });
          showToast(state.oneDrive.detectedPaths.length ? ('تم العثور على ' + state.oneDrive.detectedPaths.length + ' مجلد OneDrive ✓') : 'لم يتم العثور على مجلد OneDrive تلقائياً — الصق المسار يدوياً');
        }
      } catch {
        showToast('تعذر الفحص التلقائي لمجلدات OneDrive');
      } finally {
        state.oneDrive.busy = false;
        render();
      }
    }
    else if (act === 'odSave') {
      const inp = rootEl && rootEl.querySelector('#masOdPath');
      const enEl = rootEl && rootEl.querySelector('#masOdEnabled');
      const agEl = rootEl && rootEl.querySelector('#masOdAutoGrades');
      const folderPath = inp ? String(inp.value || '').trim() : String(state.oneDrive.folderPath || '').trim();
      const enabled = enEl ? Boolean(enEl.checked) : true;
      const autoGrades = agEl ? Boolean(agEl.checked) : true;
      state.oneDrive.folderPath = folderPath;
      state.oneDrive.enabled = enabled;
      state.oneDrive.autoGrades = autoGrades;
      state.oneDrive.busy = true;
      render();
      try {
        const r = await apiReq('POST', '/api/catalog/onedrive/config', { folderPath, enabled, autoGrades });
        if (r && r.ok) {
          showToast(enabled ? 'تم حفظ وتفعيل المراقبة التلقائية لـ OneDrive ✓' : 'تم حفظ إعدادات OneDrive ✓');
          await loadOneDriveStatus({ silent: true });
          await refreshState({ silent: true });
        } else {
          showToast((r && r.data && r.data.error) || 'تعذر حفظ إعدادات OneDrive');
        }
      } finally {
        state.oneDrive.busy = false;
        render();
      }
    }
    else if (act === 'odScanNow') {
      const inp = rootEl && rootEl.querySelector('#masOdPath');
      const folderPath = inp ? String(inp.value || '').trim() : String(state.oneDrive.folderPath || '').trim();
      state.oneDrive.busy = true;
      render();
      try {
        const r = await apiReq('POST', '/api/catalog/onedrive/scan-now', { folderPath });
        if (r && r.ok && r.data) {
          const st = r.data.stats || (r.data.status && r.data.status.lastStats) || {};
          const lec = Number(st.lecturesAdded || 0);
          const gr = Number(st.gradesAdded || 0);
          showToast('اكتمل الفحص ✓ — محاضرات مضافة: ' + lec + ' · كشوف درجات تلقائية: ' + gr);
          await loadOneDriveStatus({ silent: true });
          await refreshState({ silent: true });
        } else {
          showToast((r && r.data && r.data.error) || 'تعذر فحص مجلد OneDrive — تأكد من المسار');
        }
      } finally {
        state.oneDrive.busy = false;
        render();
      }
    }
    else if (act === 'cleanCatalogNoise') {
      const scan = scanCatalogCleanupCandidates();
      if (!scan.ids.length) {
        showToast('الكتالوج نظيف تماماً — لا توجد عناصر مكررة أو ضوضاء ✓');
        return;
      }
      const msg = 'تم العثور على ' + scan.ids.length + ' عنصر غير مرغوب (' +
        scan.duplicateIds.length + ' مكرر + ' + scan.noisyIds.length + ' نص/عنصر غير أكاديمي).\n' +
        'سيتم نقلها بأمان إلى «سلة المحذوفات» (يمكنك استعادة أي عنصر لاحقاً). هل تريد التنظيف الآن؟';
      if (!global.confirm(msg)) return;
      const r = await apiReq('POST', '/api/admin/studio/trash', { ids: scan.ids });
      if (r && r.ok) {
        showToast('تم تنظيف ' + scan.ids.length + ' عنصر مكرر/ضوضاء ونقلها للسلة ✓');
        await refreshState();
      } else {
        showToast((r && r.data && r.data.error) || 'تعذر تنظيف العناصر');
      }
    }
    else if (act === 'openLegacyGrades') {
      const defCid = (state.gradesCourseId && !state.gradesCourseId.startsWith('__'))
        ? state.gradesCourseId
        : ((state.activeCourseId && state.activeCourseId !== '__unassigned__') ? state.activeCourseId : '');
      openGradeUploadDrawer(defCid, '');
    }
    else if (act === 'mirrorDrive') {
      if (driveActionBusy) return;
      driveActionBusy = true;
      try {
        const qRes = await apiReq('POST', '/api/sync/queue/start-drive', {});
        if (qRes.ok && qRes.data) {
          state.queue = qRes.data.queueSummary || state.queue;
          if (qRes.data.needsAuth) {
            const gAuth = safeGoogleAuthUrl(qRes.data.authUrl);
            const pendingCnt = Number((state.queue && (state.queue.waitingPermissionCount || state.queue.pendingCount)) || qRes.data.enqueuedCount || 0);
            if (gAuth) {
              try {
                const win = global.open(gAuth, '_blank', 'width=540,height=680,noopener,noreferrer');
                if (win) showToast('أكمل موافقة Google Drive في النافذة المفتوحة...');
              } catch {}
            }
            openDriveAuthDrawer(gAuth, pendingCnt, qRes.data.jobId || '');
            refreshState({ silent: true });
          } else if (Number(qRes.data.enqueuedCount || 0) > 0) {
            showToast('بدأ رفع ' + qRes.data.enqueuedCount + ' ملف في الخلفية ✓');
            syncQueuePolling();
            render();
          } else {
            showToast('لا توجد ملفات محلية جاهزة بانتظار الرفع حالياً ✓');
            await refreshState({ silent: true });
          }
        } else {
          showToast((qRes.data && qRes.data.error) || 'تعذر تجهيز طابور الرفع');
        }
      } finally {
        driveActionBusy = false;
      }
    }
    else if (act === 'qPause') { await apiReq('POST', '/api/sync/queue/pause', {}); refreshState(); }
    else if (act === 'qResume') { await apiReq('POST', '/api/sync/queue/resume', {}); refreshState(); }
    else if (act === 'qRetry') { await apiReq('POST', '/api/sync/queue/retry-failed', {}); showToast('تمت إعادة جدولة الملفات الفاشلة'); refreshState(); }
    else if (act === 'qCancel') { await apiReq('POST', '/api/sync/queue/cancel', {}); showToast('تم إلغاء العمليات المتبقية'); refreshState(); }
    else if (act === 'qClear') { await apiReq('POST', '/api/sync/queue/clear-completed', {}); refreshState(); }
    else if (act === 'verifyAuth') {
      const r = await apiReq('POST', '/api/auth/verify', {});
      showToast(r.ok ? 'تم التحقق من حالة الحساب والاتصال ✓' : 'تعذر التحقق حالياً');
      refreshState();
    }
    else if (act === 'verifyCloudFile') {
      const r = await apiReq('POST', '/api/files/' + encodeURIComponent(v) + '/verify-cloud', {});
      showToast(r.ok ? 'النسخة السحابية موجودة ومؤكدة ✓' : ((r.data && r.data.error) || 'تعذر التحقق'));
      refreshState();
    }
    else if (act === 'downloadCloudLocal') {
      const r = await apiReq('POST', '/api/files/' + encodeURIComponent(v) + '/download-cloud', {});
      showToast(r.ok ? 'تم تحميل النسخة المحلية وحفظها بنجاح ✓' : ((r.data && r.data.error) || 'تعذر التحميل'));
      refreshState();
    }
    else if (act === 'freeLocalSpace') {
      if (!global.confirm('سيتم التحقق من وجود نسخة مطابقة على Google Drive ثم حذف النسخة المحلية داخل مسار فقط (لن تُحذف نسخة Drive أو OneDrive). هل تريد المتابعة؟')) return;
      const r = await apiReq('POST', '/api/files/' + encodeURIComponent(v) + '/free-local', { confirmed: true });
      showToast(r.ok ? ('تم تحرير ' + Math.round((r.data.freedBytes || 0) / 1024) + ' KB بأمان مع إبقاء النسخة على Drive ✓') : ((r.data && r.data.error) || 'تم إلغاء العملية'));
      refreshState();
    }
    else if (act === 'updateCloudVer') {
      const r = await apiReq('POST', '/api/files/' + encodeURIComponent(v) + '/update-cloud-version', { mode: 'new_version' });
      showToast(r.ok ? 'تم حفظ إصدار جديد على Google Drive مع الاحتفاظ بالنسخة السابقة ✓' : ((r.data && r.data.error) || 'تعذر التحديث'));
      refreshState();
    }
    else if (act === 'pushManifest') {
      const r = await apiReq('POST', '/api/cloud/manifest/push', {});
      showToast(r.ok ? ('تم حفظ البيان السحابي الخاص (' + (r.data.fileCount || 0) + ' ملف) ✓') : ((r.data && r.data.error) || 'تعذر الحفظ'));
    }
    else if (act === 'recoverManifest') {
      const r = await apiReq('POST', '/api/cloud/manifest/recover', {});
      showToast(r.ok ? ('تمت استعادة ' + (r.data.filesRecovered || 0) + ' ملف و' + (r.data.coursesAdded || 0) + ' مادة بأمان ✓') : ((r.data && r.data.error) || 'تعذرت الاستعادة'));
      refreshState();
    }
    else if (act === 'resetAiPrompt') {
      const cfgR = await apiReq('GET', '/api/sync/ai-report');
      const defP = (cfgR.ok && cfgR.data && cfgR.data.defaultExtensionAiPrompt) || '';
      const r = await apiReq('POST', '/api/settings', { extensionAiPrompt: defP, extensionAiEnabled: true });
      if (r.ok) {
        await loadAdminSettings();
        showToast('تمت استعادة البرومبت الافتراضي ✓');
        render();
      }
    }
    else if (act === 'testAiGuardian') {
      const ta = rootEl && rootEl.querySelector('#asAiGuardianPrompt');
      const customPrompt = ta ? ta.value : '';
      showToast('جاري اختبار مراجعة Gemini AI...');
      const vr = await apiReq('POST', '/api/sync/ai-verify', {
        sourceType: 'teams',
        sourceName: 'اختبار سريع',
        items: [
          { title: 'تمام شكرا', text: 'ok thanks', type: 'message' },
          { title: 'Lecture 4 Slides', text: 'Uploaded slides PDF', type: 'file', fileName: 'Lecture4.pdf' },
          { title: 'Quiz 1 Grades', text: 'Student scores', type: 'file', fileName: 'Quiz1_Grades.xlsx' },
        ],
        customPrompt,
        enabled: true,
      });
      const d = (vr && vr.data) || {};
      await apiReq('POST', '/api/sync/ai-report', {
        sessionLabel: 'اختبار حارس Gemini AI من لوحة الإدارة',
        verifiedCount: d.skipped ? 0 : 1,
        fixedCount: Number((d.stats && d.stats.fixedItems) || 0),
        removedNoiseCount: Number((d.stats && d.stats.removedNoise) || 0),
        skippedApiCount: d.skipped ? 1 : 0,
        unresolvedIssues: Array.isArray(d.issues) ? d.issues : [],
      });
      await loadAdminSettings();
      showToast(d.skipped ? 'تم اختبار التخطي الآمن بنجاح (بدون تعطيل السحب) ✓' : 'نجح فحص Gemini AI وتحديث التقرير ✓');
      render();
    }
    else if (act === 'integAct') {
      if (v === 'grantDrive' || v === 'syncDrive') onRootClick({ target: { closest: () => ({ dataset: { mas: 'mirrorDrive', v: '' } }) } });
      else if (v === 'testDrive') { const r = await apiReq('POST', '/api/auth/verify', {}); showToast(r.ok ? 'تم فحص الاتصال ✓' : 'تعذر الفحص'); refreshState(); }
      else if (v === 'switchAccount') { const r = await apiReq('POST', '/api/auth/switch-account', {}); showToast(r.ok ? 'اختر حساب Google الجديد في المتصفح...' : 'تعذر تبديل الحساب'); }
      else if (v === 'disconnectAccount') {
        if (global.confirm('هل تريد فصل حساب Google؟ لن تُحذف موادك أو ملفاتك المحلية.')) {
          await apiReq('POST', '/api/cloud/disconnect', {});
          showToast('تم فصل الحساب بأمان');
          refreshState();
        }
      } else if (v === 'openImportGeneral') openImportGeneralDrawer('');
      else if (v === 'openLegacyCatalog') { close(); if (global.MasarCatalog && global.MasarCatalog.open) global.MasarCatalog.open('admin'); }
      else if (v === 'deployWeb') onRootClick({ target: { closest: () => ({ dataset: { mas: 'deployWeb', v: '' } }) } });
      else if (v === 'checkMobileWeb') { await apiReq('GET', '/api/cloud/version-check'); refreshState(); }
      else if (v === 'pushCloudAll') onRootClick({ target: { closest: () => ({ dataset: { mas: 'pushCloudAll', v: '' } }) } });
    }
    else if (act === 'alertAction') {
      if (v === 'grant_drive_permission') onRootClick({ target: { closest: () => ({ dataset: { mas: 'mirrorDrive', v: '' } }) } });
      else if (v === 'reconnect_account' || v === 'switch_account') { await apiReq('POST', '/api/auth/switch-account', {}); showToast('أكمل اختيار الحساب في المتصفح...'); }
      else if (v === 'retry_queue') { await apiReq('POST', '/api/sync/queue/retry-failed', {}); refreshState(); }
      else if (v === 'open_health') { navigateTo('system', { subTab: 'health' }); }
      else if (v === 'locate_file') openImportGeneralDrawer('');
    }
    else if (act === 'dismissAlert') {
      const r = await apiReq('POST', '/api/alerts/dismiss', { alertId: v });
      if (r.ok && r.data) { state.alerts = r.data.alerts || []; render(); }
    }
    else if (act === 'runHealth') {
      showToast('جاري تشغيل فحص النظام...');
      const r = await apiReq('POST', '/api/health/run', { verifyLiveAuth: true, checkWeb: true });
      if (r.ok) { state.health = r.data; showToast('اكتمل فحص النظام ✓'); render(); }
    }
    else if (act === 'repairHealth') {
      const r = await apiReq('POST', '/api/health/repair', { repairId: v });
      showToast(r.ok ? 'تم تنفيذ الإصلاح الآمن ✓' : ((r.data && r.data.error) || 'تعذر الإصلاح'));
      const h = await apiReq('POST', '/api/health/run', { verifyLiveAuth: false });
      if (h.ok) state.health = h.data;
      refreshState();
    }
    else if (act === 'exportDiag') downloadAuthenticatedJson('/api/health/export-report', 'masar-diagnostics.json');
    else if (act === 'exportActivity') downloadAuthenticatedJson('/api/activity/export', 'masar-activity.json');
    else if (act === 'exportBackup') downloadAuthenticatedJson('/api/backup/export', 'masar-backup.json');
    else if (act === 'createBackup') {
      const r = await apiReq('POST', '/api/backup/create', {});
      showToast(r.ok ? ((r.data && r.data.message) || 'تم إنشاء نسخة احتياطية بنجاح ✓') : 'تعذر إنشاء النسخة');
      await loadBackups();
      render();
    }
    else if (act === 'validateBackup') {
      const r = await apiReq('POST', '/api/backup/validate', {});
      showToast(r.ok ? ((r.data && r.data.message) || 'النسخة الاحتياطية سليمة ✓') : 'تعذر الفحص');
    }
    else if (act === 'restoreBackup') {
      if (!global.confirm('هل تريد استعادة هذه النسخة الاحتياطية؟')) return;
      const r = await apiReq('POST', '/api/backup/restore', { id: v });
      showToast((r.data && r.data.message) || (r.ok ? 'تمت الاستعادة بنجاح ✓' : 'تعذرت الاستعادة'));
      refreshState();
    }
    else if (act === 'buildFriendsRelease') {
      showToast('جاري تجهيز نسخة Windows للأصدقاء...');
      const r = await apiReq('POST', '/api/release/build-friends-zip', {});
      if (r.ok && r.data) {
        const mb = Math.round(((Number(r.data.sizeBytes || 0)) / 1048576) * 100) / 100;
        showToast('تم تجهيز ' + (r.data.fileName || 'Masar-Friends.zip') + ' (' + mb + ' MB) بدون أي أسرار ✓');
        const dl = String(r.data.downloadUrl || '');
        if (dl.startsWith('/') && !dl.startsWith('//') && !dl.startsWith('/\\')) global.location.href = dl;
      } else {
        showToast((r.data && r.data.error) || 'تعذر بناء نسخة الأصدقاء');
      }
    }
    else if (act === 'buildUbuntuRelease') {
      showToast('جاري تجهيز نسخة Ubuntu / Linux...');
      const r = await apiReq('POST', '/api/release/build-ubuntu-tar', {});
      if (r.ok && r.data) {
        const mb = Math.round(((Number(r.data.sizeBytes || 0)) / 1048576) * 100) / 100;
        showToast('تم تجهيز ' + (r.data.fileName || 'Masar-Ubuntu.tar.gz') + ' (' + mb + ' MB) بدون أي أسرار ✓');
        const dl = String(r.data.downloadUrl || '');
        if (dl.startsWith('/') && !dl.startsWith('//') && !dl.startsWith('/\\')) global.location.href = dl;
      } else {
        showToast((r.data && r.data.error) || 'تعذر بناء نسخة Ubuntu');
      }
    }
    else if (act === 'openOnboardingFromStudio') {
      close();
      global.dispatchEvent(new CustomEvent('masar:open-onboarding'));
    }
    else if (act === 'openAutoSyncFromStudio') {
      close();
      global.dispatchEvent(new CustomEvent('masar:open-autosync'));
    }
    else if (act === 'openExtFolder') {
      const r = await apiReq('POST', '/api/extension/open-folder', {});
      showToast(r.ok ? 'تم فتح مجلد الإضافة الجاهزة ✓' : ((r.data && r.data.error) || 'تعذر فتح مجلد الإضافة'));
    }
    else if (act === 'launchBrowserWithExt') {
      const r = await apiReq('POST', '/api/extension/launch-browser-with-ext', { target: 'teams' });
      showToast(r.ok ? ('تم تشغيل ' + ((r.data && r.data.browser) || 'المتصفح') + ' بالإضافة ✓') : ((r.data && r.data.error) || 'تعذر تشغيل المتصفح'));
    }
    else if (act === 'openPdfFolder') {
      const r = await apiReq('POST', '/api/pdfs/open-folder', {});
      showToast(r.ok ? 'تم فتح مجلد مكتبة الـ PDF ✓' : ((r.data && r.data.error) || 'تعذر فتح المجلد'));
    }
    else if (act === 'testTelegram') {
      const f = rootEl.querySelector('[data-mas-form="integrations"]');
      const r = await apiReq('POST', '/api/reminders/test-telegram', {
        telegramBotToken: (f && f.querySelector('[name="telegramBotToken"]') && f.querySelector('[name="telegramBotToken"]').value.trim()) || '',
        telegramChatId: (f && f.querySelector('[name="telegramChatId"]') && f.querySelector('[name="telegramChatId"]').value.trim()) || '',
      });
      showToast(r.ok ? 'تم إرسال رسالة تجريبية لحسابك في تليجرام ✓' : ('فشل اختبار تليجرام: ' + ((r.data && r.data.error) || 'تأكد من التوكن و Chat ID')));
    }
    else if (act === 'toggleAutoBackup') {
      const cur = state.backupPrefs || { autoBackupEnabled: true, intervalHours: 24, maxKeep: 10 };
      const next = { ...cur, autoBackupEnabled: cur.autoBackupEnabled === false };
      const r = await apiReq('POST', '/api/settings', { backupPrefs: next });
      if (r.ok) {
        state.backupPrefs = next;
        showToast(next.autoBackupEnabled ? 'تم تفعيل النسخ الاحتياطي التلقائي ✓' : 'تم إيقاف النسخ التلقائي');
        render();
      } else {
        showToast((r.data && r.data.error) || 'تعذر تحديث الإعداد');
      }
    }
    else if (act === 'cleanupOrphans') {
      if (!global.confirm('هل تريد حذف الملفات اليتيمة غير المرتبطة بأي مهمة لتوفير المساحة؟')) return;
      const r = await apiReq('POST', '/api/files/cleanup-orphans', {});
      if (r.ok && r.data) {
        const mb = Math.round(((Number(r.data.freedBytes || 0)) / 1048576) * 100) / 100;
        showToast('تم حذف ' + (r.data.deletedCount || 0) + ' ملف يتيم وتوفير ' + mb + ' MB ✓');
      } else {
        showToast((r.data && r.data.error) || 'تعذر التنظيف');
      }
    }
    else if (act === 'checkWebVersion') {
      showToast('جاري فحص إصدار موقع الموبايل...');
      const r = await apiReq('GET', '/api/cloud/version-check');
      if (r.ok && r.data) {
        state.webVersionCheck = r.data;
        showToast(r.data.status === 'outdated' ? 'يوجد تحديث لموقع الموبايل — يمكنك النشر الآن' : 'نسخة الموبايل محدّثة ✓');
        render();
      } else {
        showToast((r.data && r.data.error) || 'تعذر فحص إصدار الويب');
      }
    }
    else if (act === 'switchGoogleAccount') {
      const r = await apiReq('POST', '/api/auth/switch-account', {});
      showToast(r.ok ? 'اختر حساب Google الجديد في المتصفح المفتوح...' : ((r.data && r.data.error) || 'تعذر تبديل الحساب'));
    }
    else if (act === 'filterLogs') {
      rootEl.querySelectorAll('[data-mas-log]').forEach((el) => { state.logFilters[el.dataset.masLog] = el.value || ''; });
      await loadActivityLogs();
      render();
    }
    else if (act === 'pubOne' || act === 'pubSelected' || act === 'pubAllDrafts') {
      const ids = act === 'pubOne' ? [v] : act === 'pubSelected' ? Array.from(state.selected) : getItems('', false).filter((it) => it.status === 'draft').map((it) => it.id);
      const r = await apiReq('POST', '/api/admin/studio/publish', { ids });
      if (r.ok) { state.selected.clear(); showToast('تم نشر ' + (r.data.publishedIds ? r.data.publishedIds.length : 0) + ' عنصر بنجاح ✓'); refreshState(); }
      else showToast(r.data.error || 'تعذر النشر');
    }
    else if (act === 'trashOne' || act === 'trashSelected') {
      const ids = act === 'trashOne' ? [v] : Array.from(state.selected);
      const r = await apiReq('POST', '/api/admin/studio/trash', { ids });
      if (r.ok) { state.selected.clear(); showToast('تم النقل إلى سلة المحذوفات'); refreshState(); }
      else showToast(r.data.error || 'تعذر الحذف');
    }
    else if (act === 'restoreOne') {
      const r = await apiReq('POST', '/api/admin/studio/restore', { ids: [v] });
      if (r.ok) { showToast('تمت الاستعادة بنجاح ✓'); refreshState(); }
      else showToast(r.data.error || 'تعذرت الاستعادة');
    }
    else if (act === 'rollback') {
      const r = await apiReq('POST', '/api/admin/studio/rollback', { versionId: v });
      if (r.ok) { showToast('تمت استعادة الإصدار بنجاح ✓'); refreshState(); }
      else showToast(r.data.error || 'تعذرت الاستعادة');
    }
    else if (act === 'cancelSched') {
      const r = await apiReq('DELETE', '/api/admin/studio/schedules/' + encodeURIComponent(v));
      if (r.ok) { showToast('تم إلغاء الجدولة'); refreshState(); }
      else showToast(r.data.error || 'تعذر الإلغاء');
    }
  }

  async function onRootSubmit(e) {
    const form = e.target.closest('[data-mas-form]');
    if (!form) return;
    e.preventDefault();
    const kind = form.dataset.masForm;
    if (kind === 'auth') {
      const mode = form.dataset.authMode || 'login';
      const username = form.elements.username ? String(form.elements.username.value || '').trim() : '';
      const passcode = String(form.elements.passcode.value || '');
      const res = await apiReq('POST', '/api/catalog/admin/' + (mode === 'setup' ? 'setup' : 'login'), { username, passcode });
      if (res.ok && res.data && res.data.token) {
        state.adminToken = String(res.data.token);
        state.unlocked = true;
        state.hasPasscode = true;
        if (res.data.hasUsername !== undefined) state.hasUsername = Boolean(res.data.hasUsername);
        if (res.data.adminUsername !== undefined) state.adminUsername = String(res.data.adminUsername || '');
        state.error = '';
        await refreshState();
      } else {
        state.error = (res.data && res.data.error) || 'بيانات الدخول غير صحيحة';
        render();
      }
    } else if (kind === 'adminCredentials') {
      const newUsername = String(form.elements.newUsername?.value || '').trim().toLowerCase();
      const currentPasscode = String(form.elements.currentPasscode?.value || '').trim();
      const newPasscode = String(form.elements.newPasscode?.value || '').trim();
      const confirmPasscode = String(form.elements.confirmPasscode?.value || '').trim();
      const syncCloudAdmin = Boolean(form.elements.syncCloudAdmin && form.elements.syncCloudAdmin.checked);
      const confirmClearUsername = Boolean(form.elements.confirmClearUsername && form.elements.confirmClearUsername.checked);
      if (newPasscode && newPasscode !== confirmPasscode) {
        showToast('كلمتا المرور الجديدتان غير متطابقتين');
        return;
      }
      const r = await apiReq('POST', '/api/catalog/admin/credentials', {
        newUsername,
        currentPasscode,
        newPasscode,
        syncCloudAdmin,
        confirmClearUsername,
      });
      if (r.ok && r.data && r.data.ok) {
        if (r.data.token) state.adminToken = String(r.data.token);
        state.adminUsername = String(r.data.adminUsername || '');
        state.hasUsername = Boolean(r.data.hasUsername);
        const cs = r.data.cloudSync;
        if (r.data.cloudWarning) {
          showToast('⚠️ ' + r.data.cloudWarning);
        } else if (cs && cs.ok) {
          showToast('تم تحديث بيانات الأدمن ومزامنتها على السحابة وتدوير الجلسات ✓');
        } else if (cs && !cs.ok && cs.error) {
          showToast('تم التحديث محلياً ✓ · تنبيه السحابة: ' + cs.error);
        } else {
          showToast('تم تحديث بيانات دخول الأدمن وتدوير الجلسات بنجاح ✓');
        }
        await refreshState();
      } else {
        showToast((r.data && r.data.error) || 'تعذر تحديث بيانات دخول الأدمن');
      }
    } else if (kind === 'cloudflarePages') {
      const fd = new FormData(form);
      const accountId = String(fd.get('accountId') || '').trim();
      const projectName = String(fd.get('projectName') || '').trim();
      const apiToken = String(fd.get('apiToken') || '').trim();
      const r = await apiReq('POST', '/api/cloud/cloudflare/config', { accountId, projectName, apiToken });
      if (r && r.ok) {
        showToast('تم حفظ إعدادات Cloudflare Pages ✓');
        await refreshState();
      } else {
        showToast((r && r.data && r.data.error) || 'تعذر حفظ إعدادات Cloudflare Pages');
      }
    } else if (kind === 'pdfLibrary') {
      const fd = new FormData(form);
      const autoDownloadPdfs = Boolean(form.querySelector('[name="autoDownloadPdfs"]') && form.querySelector('[name="autoDownloadPdfs"]').checked);
      const pdfLibraryDir = String(fd.get('pdfLibraryDir') || '').trim();
      const maxAutoPdfMb = Math.max(1, Math.min(50, Number(fd.get('maxAutoPdfMb') || 25) || 25));
      const r = await apiReq('POST', '/api/settings', { autoDownloadPdfs, pdfLibraryDir, maxAutoPdfMb });
      if (r.ok) {
        await loadAdminSettings();
        showToast('تم حفظ إعدادات مكتبة الـ PDF ✓');
        render();
      } else {
        showToast((r.data && r.data.error) || 'فشل حفظ إعدادات المكتبة');
      }
    } else if (kind === 'integrations') {
      const fd = new FormData(form);
      const geminiApiKey = String(fd.get('geminiApiKey') || '').trim();
      const geminiAutoReview = Boolean(form.querySelector('[name="geminiAutoReview"]') && form.querySelector('[name="geminiAutoReview"]').checked);
      const telegramBotToken = String(fd.get('telegramBotToken') || '').trim();
      const telegramChatId = String(fd.get('telegramChatId') || '').trim();
      const hasTgToken = Boolean(telegramBotToken || (state.appSettings && state.appSettings.hasTelegramBotToken));
      const dailyDigestEnabled = Boolean(form.querySelector('[name="dailyDigestEnabled"]') && form.querySelector('[name="dailyDigestEnabled"]').checked);
      const rawDigestHour = String(fd.get('dailyDigestHour') == null ? '' : fd.get('dailyDigestHour')).trim();
      const dailyDigestHour = rawDigestHour === '' ? 8 : Math.max(0, Math.min(23, Number(rawDigestHour) || 8));
      const r = await apiReq('POST', '/api/settings', {
        geminiApiKey,
        geminiAutoReview,
        telegramBotToken,
        telegramChatId,
        telegramEnabled: Boolean(hasTgToken && telegramChatId),
        dailyDigestEnabled,
        dailyDigestHour,
      });
      if (r.ok) {
        await loadAdminSettings();
        showToast('تم حفظ إعدادات Gemini وتليجرام ✓');
        render();
      } else {
        showToast((r.data && r.data.error) || 'فشل حفظ إعدادات الربط');
      }
    } else if (kind === 'aiGuardian') {
      const fd = new FormData(form);
      const extensionAiEnabled = Boolean(form.querySelector('[name="extensionAiEnabled"]') && form.querySelector('[name="extensionAiEnabled"]').checked);
      const extensionAiPrompt = String(fd.get('extensionAiPrompt') || '').trim();
      const r = await apiReq('POST', '/api/settings', { extensionAiEnabled, extensionAiPrompt });
      if (r.ok) {
        await loadAdminSettings();
        showToast('تم حفظ إعدادات وبرومبت حارس Gemini AI ✓');
        render();
      } else {
        showToast((r.data && r.data.error) || 'تعذر حفظ إعدادات حارس الذكاء الاصطناعي');
      }
    }
  }

  function onRootInput(e) {
    if (e.target.dataset.masFilter === 'search') {
      state.search = e.target.value || '';
      state.pageNo = 0;
      const cur = e.target.selectionStart;
      render();
      const next = rootEl.querySelector('[data-mas-filter="search"]');
      if (next) { next.focus(); try { next.setSelectionRange(cur, cur); } catch {} }
    } else if (e.target.dataset.masHomeQ === '1') {
      state.homeCourseSearch = e.target.value || '';
      const cur = e.target.selectionStart;
      render();
      const next = rootEl.querySelector('[data-mas-home-q="1"]');
      if (next) { next.focus(); try { next.setSelectionRange(cur, cur); } catch {} }
    } else if (e.target.dataset.masUsersQ === '1') {
      state.usersFilter = e.target.value || '';
      const cur = e.target.selectionStart;
      render();
      const next = rootEl.querySelector('[data-mas-users-q="1"]');
      if (next) { next.focus(); try { next.setSelectionRange(cur, cur); } catch {} }
    } else if (e.target.dataset.masClaimId === '1') {
      state.claimStudentId = e.target.value || '';
    }
  }

  function getCurrentSelectableList() {
    if (state.page === 'courses' && state.activeCourseId) {
      if (state.activeCourseId === '__unassigned__') return filteredRows('', getUnassignedItems());
      const all = getItems('', false);
      if (state.courseTab === 'lectures_files') {
        const sub = all.filter((x) => (x.kind === 'content' || x.kind === 'files') && x.courseId === state.activeCourseId && (!state.folderFilter || getItemFolder(x) === state.folderFilter));
        return filteredRows('', sub);
      }
      if (state.courseTab === 'dates') return filteredRows('dates', all.filter((x) => x.kind === 'dates' && x.courseId === state.activeCourseId));
      if (state.courseTab === 'grades') return filteredRows('grades', all.filter((x) => x.kind === 'grades' && x.courseId === state.activeCourseId));
    }
    if (state.page === 'dates') return filteredRows('dates');
    if (state.page === 'grades') return filteredRows('grades');
    return filteredRows(state.page === 'home' ? '' : state.page);
  }

  async function onRootChange(e) {
    if (e.target.dataset.masFilter === 'course') {
      state.courseFilter = e.target.value || '';
      state.pageNo = 0;
      state.selected.clear();
      render();
    } else if (e.target.dataset.masBackupImport === '1') {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const r = await apiReq('POST', '/api/backup/import', { data });
        if (r.ok) {
          showToast('تمت استعادة النسخة الاحتياطية بنجاح ✓');
          await refreshState();
        } else {
          showToast((r.data && r.data.error) || 'تعذرت استعادة النسخة');
        }
      } catch {
        showToast('ملف النسخة الاحتياطية غير صالح');
      }
      e.target.value = '';
    } else if (e.target.dataset.masCheck) {
      const key = e.target.dataset.masCheck;
      const checked = e.target.checked;
      if (key === '__ALL__') {
        const perPage = state.page === 'courses' && state.activeCourseId ? 12 : 10;
        const list = getCurrentSelectableList().slice(state.pageNo * perPage, state.pageNo * perPage + perPage);
        list.forEach((r) => { if (checked) state.selected.add(r.id); else state.selected.delete(r.id); });
      } else {
        if (checked) state.selected.add(key); else state.selected.delete(key);
      }
      render();
    }
  }

  async function commitInlineTitle(id, rawVal) {
    if (!id || state.inlineId !== id) return;
    const title = String(rawVal || '').trim();
    const it = getItems('', false).find((x) => x.id === id);
    state.inlineId = '';
    if (!title || !it || title === it.title) { render(); return; }
    const r = await apiReq('PUT', '/api/admin/studio/items/' + encodeURIComponent(id), { draft: { title }, expectedRevision: it.revision });
    if (r.ok) { showToast('تم الحفظ كمسودة ✓'); refreshState(); }
    else { showToast(r.data.error || 'تعذر الحفظ'); render(); }
  }

  function onRootBlur(e) {
    const id = e.target && e.target.dataset && e.target.dataset.masInline;
    if (!id || state.inlineId !== id) return;
    commitInlineTitle(id, e.target.value);
  }

  async function onRootKeydown(e) {
    const id = e.target.dataset && e.target.dataset.masInline;
    if (!id) return;
    if (e.key === 'Escape') {
      state.inlineId = '';
      render();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commitInlineTitle(id, e.target.value);
    }
  }

  async function onDrawerClick(e) {
    const b = e.target.closest('[data-mas-d]');
    if (!b) return;
    const act = b.dataset.masD;
    if (act === 'close') closeDrawer();
    else if (act === 'openDrivePopup') {
      const gAuth = safeGoogleAuthUrl((state.drawer && state.drawer.authUrl) || b.getAttribute('href') || '');
      if (gAuth) {
        e.preventDefault();
        const win = global.open(gAuth, '_blank', 'width=540,height=680,noopener,noreferrer');
        if (!win) showToast('المتصفح منع النافذة المنبثقة — اضغط «فتح في المتصفح الافتراضي» أو انسخ الرابط.');
      }
    }
    else if (act === 'openDriveSysBrowser') {
      const jobId = (state.drawer && state.drawer.jobId) || '';
      const openRes = await apiReq('POST', '/api/auth/open-browser', { mode: 'drive', jobId });
      if (openRes.ok && openRes.data && openRes.data.authUrl && state.drawer) {
        state.drawer.authUrl = safeGoogleAuthUrl(openRes.data.authUrl) || state.drawer.authUrl;
      }
      showToast((openRes.ok && openRes.data && openRes.data.openedInSystemBrowser) ? 'فُتحت الصفحة في المتصفح الافتراضي — راجع شريط المهام إن كانت خلف النافذة.' : 'تعذر الفتح التلقائي — استخدم «نسخ رابط التأكيد».');
    }
    else if (act === 'copyDriveAuthUrl') {
      const gAuth = safeGoogleAuthUrl((state.drawer && state.drawer.authUrl) || '');
      if (!gAuth) { showToast('لا يوجد رابط تأكيد متاح حالياً.'); return; }
      try {
        await global.navigator.clipboard.writeText(gAuth);
        showToast('تم نسخ رابط التأكيد ✓ الصقه في متصفحك.');
      } catch {
        showToast('انسخ الرابط: ' + gAuth);
      }
    }
    else if (act === 'checkDriveAuthNow') {
      const r = await apiReq('GET', '/api/auth/status');
      if (r.ok && isDriveAuthGranted(r.data)) {
        closeDrawer();
        showToast('تم التحقق من صلاحية Google Drive ✓ جاري استكمال الرفع.');
        await refreshState({ silent: true });
        syncQueuePolling();
      } else {
        const stEl = drawerBackdrop.querySelector('#masDriveAuthStatus');
        if (stEl) stEl.textContent = 'لم يتم استلام موافقة Google Drive بعد — أكمل الموافقة في نافذة Google أولاً.';
        showToast('لم تصل موافقة Google Drive بعد.');
      }
    }
    else if (act === 'mirrorDrive') {
      b.disabled = true;
      try {
        await onRootClick({ target: { closest: () => ({ dataset: { mas: 'mirrorDrive', v: '' } }) } });
      } finally {
        b.disabled = false;
      }
    }
    else if (act === 'runImportZip' || act === 'runImportDirPicker' || act === 'runImportLocalPath') {
      const scopeEl = drawerBackdrop.querySelector('#masImpScope');
      const scope = scopeEl ? String(scopeEl.value || 'catalog').trim() : 'catalog';
      const selEl = drawerBackdrop.querySelector('#masImpCourseSel');
      const nameEl = drawerBackdrop.querySelector('#masImpCourseName');
      const pubEl = drawerBackdrop.querySelector('#masImpPublished');
      const resBox = drawerBackdrop.querySelector('#masImpResult');
      const courseId = selEl ? String(selEl.value || '').trim() : '';
      const selText = (selEl && selEl.selectedIndex > 0 && selEl.options[selEl.selectedIndex])
        ? String(selEl.options[selEl.selectedIndex].text || '').trim()
        : '';
      const typedName = nameEl ? String(nameEl.value || '').trim() : '';
      const courseName = typedName || (scope === 'personal' ? selText : '');
      const published = pubEl ? Boolean(pubEl.checked) : true;
      const scopeTag = scope === 'personal' ? ' (لنفسي فقط — محلي)' : (scope === 'both' ? ' (لنفسي وللجميع)' : ' (للكتالوج المشترك)');
      if (!courseId && !courseName) { showToast('اختر مادة أو اكتب اسم مادة جديدة أولاً.'); return; }
      const setRes = (txt, isErr) => { if (resBox) { resBox.style.color = isErr ? 'var(--bad)' : 'var(--good)'; resBox.textContent = txt; } };
      b.disabled = true;
      try {
        if (act === 'runImportZip') {
          const zInp = drawerBackdrop.querySelector('#masImpZipFile');
          const file = zInp && zInp.files && zInp.files[0];
          if (!file) { showToast('اختر ملف General.zip أولاً.'); return; }
          const totalMb = (file.size / (1024 * 1024)).toFixed(1);
          const sess = getSessionToken();
          const jsonHdrs = { 'Content-Type': 'application/json' };
          if (sess) jsonHdrs['X-Masar-Session'] = sess;
          if (state.adminToken) jsonHdrs['X-Masar-Admin-Token'] = state.adminToken;
          setRes('تجهيز رفع مجزّأ لملف ' + file.name + ' (' + totalMb + ' MB)...', false);
          const initResp = await fetch('/api/admin/import-general-zip/init', {
            method: 'POST',
            headers: jsonHdrs,
            body: JSON.stringify({ courseId, courseName, scope, published, fileName: file.name, totalSize: file.size }),
          });
          const initData = await initResp.json().catch(() => ({}));
          if (!initResp.ok || !initData.ok || !initData.uploadId) {
            setRes(initData.error || 'تعذر بدء جلسة رفع الأرشيف', true);
            return;
          }
          const uploadId = initData.uploadId;
          const chunkSize = Math.max(256 * 1024, Math.min(8 * 1024 * 1024, Number(initData.chunkSize) || (4 * 1024 * 1024)));
          let offset = 0;
          while (offset < file.size) {
            const end = Math.min(file.size, offset + chunkSize);
            const slice = file.slice(offset, end);
            let sentOk = false;
            let lastErr = '';
            for (let attempt = 0; attempt < 3; attempt++) {
              const binHdrs = { 'Content-Type': 'application/octet-stream' };
              if (sess) binHdrs['X-Masar-Session'] = sess;
              if (state.adminToken) binHdrs['X-Masar-Admin-Token'] = state.adminToken;
              const pct = Math.min(99, Math.round((offset / Math.max(1, file.size)) * 100));
              setRes('جاري رفع ' + pct + '% (' + (offset / (1024 * 1024)).toFixed(1) + ' / ' + totalMb + ' MB)...', false);
              try {
                const cResp = await fetch(
                  '/api/admin/import-general-zip/chunk?uploadId=' + encodeURIComponent(uploadId) + '&offset=' + offset,
                  { method: 'POST', headers: binHdrs, body: slice }
                );
                const cData = await cResp.json().catch(() => ({}));
                if (cResp.status === 409 && typeof cData.expectedOffset === 'number') {
                  offset = cData.expectedOffset;
                  sentOk = true;
                  break;
                }
                if (!cResp.ok || !cData.ok) {
                  lastErr = cData.error || ('خطأ HTTP ' + cResp.status);
                  continue;
                }
                offset = Number(cData.receivedBytes || end);
                sentOk = true;
                break;
              } catch (netErr) {
                lastErr = (netErr && netErr.message) || 'انقطع الاتصال أثناء رفع الجزء';
              }
            }
            if (!sentOk) {
              setRes('توقف الرفع عند ' + (offset / (1024 * 1024)).toFixed(1) + ' MB: ' + (lastErr || 'تعذر الاتصال بالسيرفر'), true);
              return;
            }
          }
          setRes('اكتمل الرفع (' + totalMb + ' MB) — جاري فك الضغط وفحص الملفات...', false);
          const compResp = await fetch('/api/admin/import-general-zip/complete', {
            method: 'POST',
            headers: jsonHdrs,
            body: JSON.stringify({ uploadId }),
          });
          const data = await compResp.json().catch(() => ({}));
          if (!compResp.ok || !data.ok) { setRes(data.error || 'فشل فك ضغط أو استيراد ملف ZIP', true); return; }
          setRes('تم بنجاح ✓' + scopeTag + ' — مجلدات جديدة: ' + (data.foldersAdded || 0) + ' · ملفات جديدة: ' + (data.filesImported || 0) + ' · مكررة: ' + (data.filesDeduplicated || 0) + (data.skippedOversized ? (' · أكبر من 250MB: ' + data.skippedOversized) : ''), false);
          await refreshState();
        } else if (act === 'runImportLocalPath') {
          const pInp = drawerBackdrop.querySelector('#masImpLocalPath');
          const fp = pInp ? String(pInp.value || '').trim() : '';
          if (!fp) { showToast('أدخل مسار المجلد المحلي أولاً.'); return; }
          setRes('جاري فحص واستيراد المجلد المحلي...', false);
          const r = await apiReq('POST', '/api/admin/import-general-folder', { courseId, courseName, folderPath: fp, published, scope });
          if (!r.ok || !r.data.ok) { setRes((r.data && r.data.error) || 'فشل استيراد المجلد', true); return; }
          setRes('تم بنجاح ✓' + scopeTag + ' — مجلدات جديدة: ' + (r.data.foldersAdded || 0) + ' · ملفات جديدة: ' + (r.data.filesImported || 0) + ' · مكررة: ' + (r.data.filesDeduplicated || 0), false);
          await refreshState();
        } else {
          const dInp = drawerBackdrop.querySelector('#masImpDirFiles');
          const allFiles = dInp && dInp.files ? Array.from(dInp.files) : [];
          if (!allFiles.length) { showToast('اختر مجلد General أولاً.'); return; }
          let totalImp = 0, totalDup = 0, totalFolders = 0, skippedOversized = 0, batch = [], batchBytes = 0;
          const flushBatch = async () => {
            if (!batch.length) return;
            const r = await apiReq('POST', '/api/admin/import-general-folder', { courseId, courseName, files: batch, published, scope });
            if (r.ok && r.data && r.data.ok) {
              totalImp += Number(r.data.filesImported || 0);
              totalDup += Number(r.data.filesDeduplicated || 0);
              totalFolders += Number(r.data.foldersAdded || 0);
              skippedOversized += Number(r.data.skippedOversized || 0);
            } else {
              throw new Error((r.data && r.data.error) || 'فشلت دفعة رفع');
            }
            batch = [];
            batchBytes = 0;
          };
          for (let i = 0; i < allFiles.length; i++) {
            const f = allFiles[i];
            if (f.size > 25 * 1024 * 1024) { skippedOversized += 1; continue; }
            if (batch.length > 0 && (batch.length >= 12 || batchBytes + f.size > 10 * 1024 * 1024)) await flushBatch();
            setRes('تجهيز ' + (i + 1) + '/' + allFiles.length + ': ' + f.name, false);
            const b64 = await fileToBase64(f);
            batch.push({
              relPath: f.webkitRelativePath || f.name,
              base64Data: b64,
              mimeType: f.type || '',
              modifiedAt: f.lastModified ? new Date(f.lastModified).toISOString().slice(0, 10) : '',
            });
            batchBytes += f.size;
          }
          await flushBatch();
          setRes('تم بنجاح ✓' + scopeTag + ' — مجلدات جديدة: ' + totalFolders + ' · ملفات جديدة: ' + totalImp + ' · مكررة: ' + totalDup + (skippedOversized ? (' · أكبر من 25MB: ' + skippedOversized) : ''), false);
          await refreshState();
        }
      } catch (err) {
        setRes(String((err && err.message) || err || 'تعذر الاستيراد'), true);
      } finally {
        b.disabled = false;
      }
    }
    else if (act === 'gsDelRow' && state.gradeSheetEditor) {
      const rnum = parseInt(b.dataset.v || '0', 10);
      state.gradeSheetEditor.rows = (state.gradeSheetEditor.rows || []).filter((r) => r.rowNum !== rnum);
      renderGradeSheetEditorDrawer();
    }
    else if (act === 'gsAddRow' && state.gradeSheetEditor) {
      const ed = state.gradeSheetEditor;
      const cleanId = normalizeGradeStudentId(ed.newId);
      if (!cleanId) {
        ed.error = 'أدخل رقم جامعي صحيح (4 إلى 15 خانة) لإضافة الطالب.';
        renderGradeSheetEditorDrawer();
        return;
      }
      const rawSc = toAsciiGradeDigits(ed.newScore).trim();
      let scVal = null;
      if (rawSc !== '') {
        const parsed = Number(rawSc.replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
          ed.error = 'أدخل درجة رقمية صالحة أو اتركها فارغة للغائب.';
          renderGradeSheetEditorDrawer();
          return;
        }
        scVal = parsed;
      }
      const idx = ed.rows.findIndex((r) => normalizeGradeStudentId(r.studentId) === cleanId);
      if (idx >= 0) {
        ed.rows[idx].studentName = String(ed.newName || '').trim() || ed.rows[idx].studentName;
        ed.rows[idx].score = scVal;
        ed.rows[idx].invalidText = null;
      } else {
        const nextNum = ed.rows.reduce((m, r) => Math.max(m, Number(r.rowNum) || 0), 0) + 1;
        ed.rows.unshift({ rowNum: nextNum, studentId: cleanId, studentName: String(ed.newName || '').trim(), score: scVal, invalidText: null });
      }
      ed.newId = '';
      ed.newName = '';
      ed.newScore = '';
      ed.error = '';
      renderGradeSheetEditorDrawer();
    }
    else if (act === 'gsToggleIssues' && state.gradeSheetEditor) {
      const ed = state.gradeSheetEditor;
      ed.onlyIssues = !ed.onlyIssues;
      if (ed.onlyIssues) ed.search = '';
      renderGradeSheetEditorDrawer();
    }
    else if (act === 'gsClampOverMax' && state.gradeSheetEditor) {
      const ed = state.gradeSheetEditor;
      const maxS = Number(toAsciiGradeDigits(ed.maxScore));
      if (!Number.isFinite(maxS) || maxS <= 0 || maxS > 1000) {
        ed.error = 'تأكد من الدرجة العظمى أولاً.';
        renderGradeSheetEditorDrawer();
        return;
      }
      let fixed = 0;
      for (const r of (ed.rows || [])) {
        if (r.score != null && Number(r.score) > maxS) {
          r.score = maxS;
          r.invalidText = null;
          fixed++;
        }
      }
      ed.error = '';
      renderGradeSheetEditorDrawer();
      showToast(fixed ? ('تم ضبط ' + fixed + ' درجة زائدة للحد الأقصى (' + maxS + ') — اضغط حفظ التعديلات للتأكيد.') : 'لا توجد درجات تتجاوز الدرجة العظمى.');
    }
    else if ((act === 'gsSave' || act === 'gsSaveForce') && state.gradeSheetEditor) {
      const forceSave = act === 'gsSaveForce';
      const ed = state.gradeSheetEditor;
      const cname = String(ed.courseName || '').trim();
      const aname = String(ed.assessmentName || '').trim();
      const maxS = Number(toAsciiGradeDigits(ed.maxScore));
      if (!cname || !aname || !Number.isFinite(maxS) || maxS <= 0 || maxS > 1000) {
        ed.error = 'تأكد من اسم المادة واسم التقييم والدرجة العظمى (أكبر من 0 وحتى 1000).';
        renderGradeSheetEditorDrawer();
        return;
      }
      if (!(ed.rows || []).length) {
        ed.error = 'يجب أن يحتوي الكشف على طالب واحد على الأقل.';
        renderGradeSheetEditorDrawer();
        return;
      }
      const analysis = analyzeGradeSheetEditor(ed);
      if (!forceSave && analysis.totalIssueRows > 0) {
        ed.onlyIssues = true;
        ed.search = '';
        ed.error = 'يوجد ' + analysis.totalIssueRows + ' صفوف فيها تحذيرات — تم تجميعها لك في الجدول بالأسفل لتصحيحها بسرعة، أو اضغط «حفظ رغم التحذيرات» للحفظ فوراً.';
        renderGradeSheetEditorDrawer();
        return;
      }
      let rowsToSend = [];
      if (forceSave) {
        const dedup = new Map();
        for (const r of ed.rows) {
          const uid = normalizeGradeStudentId(r.studentId);
          if (!uid) continue;
          const sc = r.invalidText != null ? null : r.score;
          dedup.set(uid, {
            studentId: uid,
            studentName: String(r.studentName || '').trim(),
            score: sc,
            absent: sc == null,
          });
        }
        rowsToSend = Array.from(dedup.values());
        if (!rowsToSend.length) {
          ed.error = 'لا توجد صفوف صالحة بأرقام جامعية للحفظ.';
          renderGradeSheetEditorDrawer();
          return;
        }
      } else {
        rowsToSend = ed.rows.map((r) => ({
          studentId: normalizeGradeStudentId(r.studentId),
          studentName: String(r.studentName || '').trim(),
          score: r.score,
          absent: r.score == null,
        }));
      }
      ed.busy = true;
      ed.error = '';
      renderGradeSheetEditorDrawer();
      const res = await apiReq('POST', '/api/grades/admin/sheets/' + encodeURIComponent(ed.id) + '/update', {
        courseId: ed.courseId || '',
        courseName: cname,
        courseCode: ed.courseCode || '',
        assessmentName: aname,
        maxScore: maxS,
        allowOverMax: forceSave,
        ignoreIssues: forceSave,
        rows: rowsToSend,
      });
      if (res.ok && res.data && res.data.ok) {
        state.gradeSheetEditor = null;
        closeDrawer();
        showToast(forceSave ? 'تم حفظ التعديلات مع تجاوز التحذيرات بنجاح ✓' : 'تم حفظ تعديلات كشف الدرجات بنجاح ✓');
        await loadAdminGradeSheets();
        render();
      } else {
        ed.busy = false;
        ed.error = (res.data && res.data.error) || 'تعذر حفظ التعديلات.';
        if (analysis.totalIssueRows > 0) {
          ed.onlyIssues = true;
          ed.search = '';
        }
        renderGradeSheetEditorDrawer();
      }
    }
    else if (act === 'gupPublish' && state.gradeUpload && state.gradeUpload.preview) {
      const up = state.gradeUpload;
      const pv = up.preview;
      const selectedCols = (pv.assessments || []).filter((a) => a.selected);
      if (!selectedCols.length) {
        up.msg = 'اختر عمود تقييم واحد على الأقل للنشر.';
        up.isErr = true;
        renderGradeUploadDrawer();
        return;
      }
      const cobj = up.courseId ? getCourseById(up.courseId) : null;
      const cname = (cobj && cobj.title) || String(up.customCourse || '').trim();
      if (!cname) {
        up.msg = 'اختر مجلد المادة أو اكتب اسم المادة أولاً.';
        up.isErr = true;
        renderGradeUploadDrawer();
        return;
      }
      const sheetsPayload = selectedCols.map((a) => ({
        assessmentName: a.name || 'تقييم',
        maxScore: Number(a.maxScore) > 0 ? Number(a.maxScore) : 10,
        rows: (pv.rows || []).map((r) => ({
          studentId: normalizeGradeStudentId(r.studentId) || r.studentId,
          studentName: r.studentName || '',
          score: r.scores ? r.scores[a.key] : null,
          absent: !r.scores || r.scores[a.key] == null,
        })),
      }));
      up.busy = true;
      up.msg = 'جاري حفظ الكشف داخل مجلد المادة...';
      up.isErr = false;
      renderGradeUploadDrawer();
      const res = await apiReq('POST', '/api/grades/admin/publish', {
        courseId: cobj ? cobj.id : '',
        courseName: cname,
        courseCode: (cobj && cobj.draft && cobj.draft.code) || '',
        replaceAll: Boolean(up.replaceAll),
        sheets: sheetsPayload,
      });
      if (res.ok && res.data && res.data.ok) {
        const targetFolderId = cobj ? cobj.id : ('__custom__:' + cname);
        state.gradeUpload = null;
        closeDrawer();
        showToast('تم حفظ ' + Number(res.data.publishedCount || sheetsPayload.length) + ' كشف درجات داخل مجلد «' + cname + '» ✓');
        await loadAdminGradeSheets();
        if (state.page === 'grades') {
          state.subTabs.grades = 'sheets';
          state.gradesCourseId = targetFolderId;
        }
        render();
      } else {
        up.busy = false;
        up.msg = (res.data && res.data.error) || 'فشل حفظ كشف الدرجات.';
        up.isErr = true;
        renderGradeUploadDrawer();
      }
    }
    else if (act === 'jumpEdit') { closeDrawer(); openEditDrawer(getItems('', false).find((x) => x.id === b.dataset.v) || null); }
    else if (act === 'jumpCourse') {
      closeDrawer();
      navigateTo('courses', { courseId: b.dataset.v || '' });
    }
    else if (act === 'commitPaste' && state.pasteResult && state.pasteResult.validRows.length) {
      if (state.drawer.entityKind === 'grades') {
        showToast('للدرجات: افتح «رفع / تحليل PDF أو Excel» لتحديد المادة والتقييم والتحقق من التكرار.');
        return;
      }
      const targetCourse = (state.activeCourseId && state.activeCourseId !== '__unassigned__') ? state.activeCourseId : (state.courseFilter || '');
      let okCnt = 0;
      let failCnt = 0;
      for (const row of state.pasteResult.validRows) {
        const res = await apiReq('POST', '/api/admin/studio/items', { kind: state.drawer.entityKind, courseId: targetCourse, draft: row });
        if (res.ok) okCnt++;
        else failCnt++;
      }
      closeDrawer();
      showToast(failCnt ? ('تمت إضافة ' + okCnt + ' صف وفشل ' + failCnt + ' صف') : ('تمت إضافة ' + okCnt + ' صف كمسودات ✓'));
      refreshState();
    }
  }

  function onDrawerInput(e) {
    const t = e && e.target;
    if (t && state.gradeSheetEditor && state.drawer && state.drawer.kind === 'gradeEdit') {
      const ed = state.gradeSheetEditor;
      if (t.dataset.masGeditSearch === '1') {
        ed.search = t.value || '';
        const cur = t.selectionStart;
        renderGradeSheetEditorDrawer();
        const inp = drawerBackdrop.querySelector('[data-mas-gedit-search="1"]');
        if (inp) { inp.focus(); try { inp.setSelectionRange(cur, cur); } catch {} }
        return;
      }
      if (t.dataset.masGeditMeta && t.dataset.masGeditMeta !== 'courseId') {
        ed[t.dataset.masGeditMeta] = t.value;
        return;
      }
      if (t.dataset.masGeditNew) {
        const k = t.dataset.masGeditNew === 'id' ? 'newId' : (t.dataset.masGeditNew === 'name' ? 'newName' : 'newScore');
        ed[k] = t.value;
        return;
      }
      if (t.dataset.masGeditRowId != null) {
        const row = ed.rows.find((r) => r.rowNum === parseInt(t.dataset.masGeditRowId, 10));
        if (row) row.studentId = toAsciiGradeDigits(t.value);
        return;
      }
      if (t.dataset.masGeditRowName != null) {
        const row = ed.rows.find((r) => r.rowNum === parseInt(t.dataset.masGeditRowName, 10));
        if (row) row.studentName = t.value;
        return;
      }
      if (t.dataset.masGeditRowScore != null) {
        const row = ed.rows.find((r) => r.rowNum === parseInt(t.dataset.masGeditRowScore, 10));
        if (row) {
          const raw = toAsciiGradeDigits(t.value).trim();
          if (raw === '') { row.score = null; row.invalidText = null; }
          else {
            const num = Number(raw.replace(',', '.'));
            if (Number.isFinite(num) && num >= 0 && num <= 1000) { row.score = num; row.invalidText = null; }
            else { row.score = null; row.invalidText = t.value; }
          }
        }
        return;
      }
    }
    if (t && state.gradeUpload && state.drawer && state.drawer.kind === 'gradeUpload') {
      const up = state.gradeUpload;
      if (t.dataset.masGup && t.dataset.masGup !== 'courseId') {
        up[t.dataset.masGup] = t.value;
        if (t.dataset.masGup === 'customCourse' && t.value.trim()) up.courseId = '';
        return;
      }
      if (t.dataset.masGupColName != null && up.preview) {
        const idx = parseInt(t.dataset.masGupColName, 10);
        if (up.preview.assessments[idx]) up.preview.assessments[idx].name = t.value;
        return;
      }
      if (t.dataset.masGupColMax != null && up.preview) {
        const idx = parseInt(t.dataset.masGupColMax, 10);
        if (up.preview.assessments[idx]) up.preview.assessments[idx].maxScore = Number(toAsciiGradeDigits(t.value)) || 10;
        return;
      }
    }
    if (!state.drawer || state.drawer.kind !== 'edit') return;
    const form = drawerBackdrop.querySelector('#masEditForm');
    if (!form) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      const fd = Object.fromEntries(new FormData(form).entries());
      const scope = state.drawer.id || ('new:' + state.drawer.entityKind);
      apiReq('PUT', '/api/admin/studio/autosave', { scope, data: fd }).catch(() => {});
    }, 800);
  }

  async function onDrawerChange(e) {
    const t = e && e.target;
    if (!t || !t.dataset) return;
    if (state.gradeSheetEditor && state.drawer && state.drawer.kind === 'gradeEdit') {
      const ed = state.gradeSheetEditor;
      if (t.dataset.masGeditMeta === 'courseId') {
        ed.courseId = t.value || '';
        const cobj = ed.courseId ? getCourseById(ed.courseId) : null;
        if (cobj) {
          ed.courseName = cobj.title || ed.courseName;
          ed.courseCode = (cobj.draft && cobj.draft.code) || '';
        }
        renderGradeSheetEditorDrawer();
        return;
      }
      if (t.dataset.masGeditMeta === 'maxScore' || t.dataset.masGeditRowId != null || t.dataset.masGeditRowScore != null) {
        renderGradeSheetEditorDrawer();
        return;
      }
    }
    if (state.gradeUpload && state.drawer && state.drawer.kind === 'gradeUpload') {
      const up = state.gradeUpload;
      if (t.dataset.masGup === 'courseId') {
        up.courseId = t.value || '';
        if (up.courseId) up.customCourse = '';
        renderGradeUploadDrawer();
        return;
      }
      if (t.dataset.masGupColSel != null && up.preview) {
        const idx = parseInt(t.dataset.masGupColSel, 10);
        if (up.preview.assessments[idx]) up.preview.assessments[idx].selected = Boolean(t.checked);
        return;
      }
      if (t.dataset.masGupReplace === '1') {
        up.replaceAll = Boolean(t.checked);
        return;
      }
      if (t.dataset.masGupFile === '1' && t.files && t.files[0]) {
        const file = t.files[0];
        if (file.size > 15 * 1024 * 1024) {
          up.msg = 'حجم الملف يتجاوز الحد الأقصى (15 ميجابايت).';
          up.isErr = true;
          renderGradeUploadDrawer();
          return;
        }
        up.busy = true;
        up.msg = 'جاري تحليل ملف «' + file.name + '»...';
        up.isErr = false;
        renderGradeUploadDrawer();
        try {
          const b64 = await fileToBase64(file);
          const res = await apiReq('POST', '/api/grades/admin/parse', {
            fileName: file.name,
            base64Data: b64,
            assessmentName: up.assessmentOverride || '',
            maxScore: up.maxOverride ? Number(up.maxOverride) : null,
          });
          if (res.ok && res.data && res.data.ok) {
            up.preview = {
              format: res.data.format,
              stats: res.data.stats || { totalRows: 0, okCount: 0, blankCount: 0, errorCount: 0 },
              assessments: (res.data.assessments || []).map((a) => ({ ...a, selected: true })),
              rows: Array.isArray(res.data.rows) ? res.data.rows : [],
            };
            up.msg = 'تم استخراج ' + up.preview.rows.length + ' صف من ' + file.name + ' — اختر المادة ثم اضغط «نشر وحفظ داخل مجلد المادة».';
            up.isErr = false;
          } else {
            up.preview = null;
            up.msg = (res.data && res.data.error) || 'تعذر قراءة جدول الدرجات من الملف.';
            up.isErr = true;
          }
        } catch {
          up.preview = null;
          up.msg = 'تعذر رفع أو تحليل الملف.';
          up.isErr = true;
        } finally {
          up.busy = false;
          renderGradeUploadDrawer();
        }
      }
    }
  }

  async function onDrawerSubmit(e) {
    const form = e.target.closest('[data-mas-dform]');
    if (!form) return;
    e.preventDefault();
    const kind = form.dataset.masDform;
    const fd = Object.fromEntries(new FormData(form).entries());
    if (kind === 'edit') {
      const isNew = !state.drawer.id;
      const body = { kind: state.drawer.entityKind, courseId: fd.courseId || '', draft: fd };
      if (!isNew) body.expectedRevision = state.drawer.rev;
      const r = await apiReq(isNew ? 'POST' : 'PUT', isNew ? '/api/admin/studio/items' : ('/api/admin/studio/items/' + encodeURIComponent(state.drawer.id)), body);
      if (r.ok) {
        clearTimeout(autosaveTimer);
        autosaveTimer = null;
        const scope = state.drawer.id || ('new:' + state.drawer.entityKind);
        apiReq('PUT', '/api/admin/studio/autosave', { scope, data: {} }).catch(() => {});
        closeDrawer();
        showToast('تم الحفظ كمسودة (لن يظهر للطلاب قبل النشر)');
        refreshState();
      } else {
        showToast(r.data.error || 'تعذر الحفظ');
      }
    } else if (kind === 'bulk') {
      const r = await apiReq('POST', '/api/admin/studio/bulk', { ids: state.drawer.ids, patch: fd });
      if (r.ok) {
        const fCnt = (r.data.failed || []).length;
        closeDrawer();
        state.selected.clear();
        showToast('تم تعديل ' + (r.data.updatedIds || []).length + ' عنصر' + (fCnt ? (' · فشل ' + fCnt) : ''));
        refreshState();
      } else showToast(r.data.error || 'تعذر التعديل الجماعي');
    } else if (kind === 'paste') {
      const r = await apiReq('POST', '/api/admin/studio/paste', { kind: state.drawer.entityKind, text: fd.text || '' });
      if (r.ok) {
        state.pasteResult = r.data;
        const rej = r.data.rejectedRows || [];
        const pv = drawerBackdrop.querySelector('#masPastePreview');
        if (pv) {
          pv.innerHTML = '<small style="color:var(--good)">صالح: ' + (Number((r.data.validRows || []).length) || 0) + '</small> · <small style="color:var(--bad)">مرفوض: ' + (Number(rej.length) || 0) + '</small>' +
            (rej.length ? '<div style="margin-top:8px;max-height:130px;overflow:auto">' + rej.map((x) => '<div class="mas-diff-row"><small>سطر ' + esc(x.line) + ': ' + esc(x.reason) + '</small></div>').join('') + '</div>' : '');
        }
      } else showToast(r.data.error || 'تعذر الفحص');
    } else if (kind === 'schedule') {
      const iso = fd.when ? new Date(fd.when).toISOString() : '';
      const r = await apiReq('POST', '/api/admin/studio/publish', { ids: state.drawer.ids, scheduledAt: iso });
      if (r.ok) { closeDrawer(); showToast('تمت جدولة النشر بنجاح ✓'); refreshState(); }
      else showToast(r.data.error || 'تعذرت الجدولة');
    }
  }

  function onGlobalKeydown(e) {
    if (!state.open) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearchDrawer();
    } else if (e.key === 'Escape') {
      if (state.drawer) closeDrawer();
      else if (state.sidebarOpen) { state.sidebarOpen = false; render(); }
    }
  }

  global.MasarAdminStudio = { open, close, refreshState, navigateTo, state };
})(typeof window !== 'undefined' ? window : this);
