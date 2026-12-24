'use strict';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const APP_VERSION = '4.0.0';
const APP_BUILD = '2026.12.24.19';
const safeHttpUrl = (u) => {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
};

// =========================================================
// ICONOGRAPHY & HELPERS (EXACT MASAR-UI PARITY)
// =========================================================
const art = {
  agenda: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 9h5m-5 6h5M7 9h.2M7 15h.2" stroke-width="2.2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 5h.1m5 0h.1m5 0h.1"/>',
  materials: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Zm0 0v15m0-2a2.5 2.5 0 0 1 2.5-2.5H20"/><path d="M9 8h6m-6 4h4"/>',
  grades: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14.2 7 21l5-2.5L17 21l-1.5-6.8"/>',
  whatsapp: '<path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20.5l1.6-5.2A8.5 8.5 0 1 1 21 11.5Z"/><path d="M9 11h.01M12 11h.01M15 11h.01" stroke-width="2.4"/>',
  courses: '<path d="M4 5v15m4-15v15m-4-3h4m4-9 4-2 5 12-4 2zM13 11l4-2"/>',
  timer: '<circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 4V2m6 6 2-2m-8 8 3-4"/>',
  setting: '<path d="m10 2-.7 2.4L7 5.7 4.6 5 2 9l2 2v2l-2 2 2.6 4 2.4-.7 2.3 1.3L10 22h4l.7-2.4 2.3-1.3 2.4.7 2.6-4-2-2v-2l2-2-2.6-4-2.4.7-2.3-1.3L14 2Z"/><circle cx="12" cy="12" r="3.4"/>',
  plus: '<path d="M12 5v14m-7-7h14" stroke-width="2.2"/>',
  bell: '<path d="M18.5 10a6.5 6.5 0 1 0-13 0c0 5-2.5 5-2.5 7h18c0-2-2.5-2-2.5-7ZM10 21h4"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  sort: '<path d="M5 5v14m-3-3 3 3 3-3m3-10h10m-10 6h7m-7 6h4"/>',
  filter: '<path d="M3 7h3m4 0h11m-18 10h11m4 0h3"/><circle cx="8" cy="7" r="2.2"/><circle cx="16" cy="17" r="2.2"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5m0 4h.01" stroke-width="2.3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clip: '<path d="m20 12-8.6 8.1a5.5 5.5 0 0 1-7.8-7.8l9.8-9.2a3.7 3.7 0 0 1 5.3 5.3l-9.4 9a1.9 1.9 0 0 1-2.6-2.8L15 6.5"/>',
  computer: '<rect x="2.5" y="3" width="19" height="14" rx="2.8"/><path d="M12 17v4m-4 0h8M7 8l2.5 2L7 12m5 0h4"/>',
  code: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
  matrix: '<path d="M6 3H3v18h3m12 0h3V3h-3"/><path d="M8.6 8.3h.2m6.4 0h.2m-6.8 7.4h.2m6.4 0h.2" stroke-width="3.1"/>',
  chart: '<path d="M3 4v16h18M8 15v-4m5 4V5m5 10V8" stroke-width="2"/>',
  network: '<path d="m11 7-5.2 9.2m7.2-9.2 5.2 9.2M7.7 18h8.6"/><circle cx="12" cy="5" r="2.7"/><circle cx="5" cy="18" r="2.7"/><circle cx="19" cy="18" r="2.7"/>',
  file: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 13h8m-8 4h5"/>',
  play: '<path d="M6 5a1.5 1.5 0 0 1 2.4-1.2l11 7a1.4 1.4 0 0 1 0 2.4l-11 7A1.5 1.5 0 0 1 6 19z" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  bolt: '<path d="M14 2 4 14h7l-1 8 10-12h-8Z" fill="currentColor" fill-opacity=".18"/>',
  edit: '<path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M5 18l4-1 12-12-3-3L6 14Z"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4m-13 5v4h18v-4"/>',
  trash: '<path d="M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7"/>',
  reset: '<path d="M3 4v6h6m-6-1a9 9 0 1 1 .6 8"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="3"/>',
  external: '<path d="M14 4h6v6M10 14 20 4M18 14v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13.5" r="3.5"/>'
};

const icon = (k, cls = '') => '<svg aria-hidden="true" class="ic ' + cls + '" viewBox="0 0 24 24">' + (art[k] || art.file) + '</svg>';
$$('[data-icon]').forEach((e) => e.insertAdjacentHTML('afterbegin', icon(e.dataset.icon)));

const esc = (x) => String(x ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const pad = (x) => ('0' + x).slice(-2);
const dateKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const asDate = (s) => new Date(s + 'T12:00');
const dayAt = (n, d = new Date()) => dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
const today = () => dayAt(0);
const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const uid = (p) => p + '_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const isoNow = () => new Date().toISOString();

const TYPE_META = [
  { key: 'assignment', label: 'تكليف' },
  { key: 'exam', label: 'امتحان' },
  { key: 'quiz', label: 'كويز' },
  { key: 'announcement', label: 'إعلان' },
  { key: 'project', label: 'مشروع' },
  { key: 'material', label: 'محاضرة / شرح' },
  { key: 'grade', label: 'درجات' },
  { key: 'wa_notice', label: 'تنبيه واتساب' }
];
const typeLabel = (key) => (TYPE_META.find((t) => t.key === key) || TYPE_META[0]).label;
const isMaterial = (t) => t?.type === 'material';
const isGrade = (t) => t?.type === 'grade';
const isWaItem = (t) => t?.sourceType === 'whatsapp' || t?.type === 'wa_notice';
const isWaNoticeOnly = (t) => t?.type === 'wa_notice' && !t?.dueAt;
const isNonDeadline = (t) => isMaterial(t) || isGrade(t) || isWaItem(t);
const waGroupName = (t) => String(t?.whatsappGroup || (t?.sourceType === 'whatsapp' ? t?.sourceName : '') || 'واتساب عام').trim();
function waCategory(t) {
  const hay = [t?.title || '', (t?.notes || '').slice(0, 300), ...(t?.attachments || []).map((a) => a.name || '')].join(' ');
  if (/جدول|جداول|فاينال|فاينل|مواعيد|لجنة|لجان|قاعة|schedule|timetable|final/i.test(hay)) return 'schedule';
  if ((t?.attachments || []).length > 0) return 'files';
  return 'alerts';
}
const WA_CATS = [
  { key: 'all', label: 'الكل' },
  { key: 'schedule', label: 'جداول ومواعيد', singular: 'جدول / موعد' },
  { key: 'files', label: 'ملفات وصور', singular: 'ملف / صورة' },
  { key: 'alerts', label: 'تنبيهات مهمة', singular: 'تنبيه مهم' }
];
const waCatLabel = (t) => (WA_CATS.find((c) => c.key === waCategory(t))?.singular) || 'تنبيه واتساب';

function defaultReminderRules() {
  return {
    enabled: true,
    stages: [
      { id: 'st_week', label: 'خلال أسبوع من الموعد', withinDays: 7, everyHours: 24, enabled: true },
      { id: 'st_2days', label: 'قبل الموعد بيومين', withinDays: 2, everyHours: 12, enabled: true },
      { id: 'st_sameday', label: 'في نفس اليوم (آخر 24 ساعة)', withinDays: 1, everyHours: 2, enabled: true }
    ],
    finalMinutes: [60, 15, 0]
  };
}
const getReminderRules = () => (dbState.settings?.reminderRules && Array.isArray(dbState.settings.reminderRules.stages)) ? dbState.settings.reminderRules : defaultReminderRules();
function describeEveryHours(h) {
  const n = Number(h) || 24;
  return ({ 48: 'كل يومين', 24: 'مرة كل يوم', 12: 'مرتين يومياً', 8: '3 مرات يومياً', 6: 'كل 6 ساعات', 4: 'كل 4 ساعات', 3: 'كل 3 ساعات', 2: 'كل ساعتين', 1: 'كل ساعة' })[n] || ('كل ' + n + ' ساعة');
}
function summarizeReminderRules(r) {
  if (!r || !r.enabled) return 'التنبيهات المجدولة متوقفة.';
  const parts = (r.stages || []).filter((s) => s.enabled).sort((a, b) => Number(b.withinDays) - Number(a.withinDays)).map((s) => (Number(s.withinDays) === 1 ? 'نفس اليوم' : ('قبل ' + s.withinDays + ' يوم')) + ': ' + describeEveryHours(s.everyHours));
  const fins = (r.finalMinutes || []).map((m) => (Number(m) === 0 ? 'عند الموعد' : Number(m) === 60 ? 'قبل ساعة' : ('قبل ' + m + ' د')));
  if (fins.length) parts.push('عاجل: ' + fins.join('، '));
  return parts.join(' ← ');
}

function extractFolderName(t) {
  if (t?.folder) return String(t.folder).trim();
  const m = String(t?.notes || '').match(/مجلد Teams \(Shared\):\s*([^\n]+)/);
  return m ? m[1].trim() : '';
}
function materialKind(t) {
  const fld = extractFolderName(t);
  const hay = [fld, t?.title || '', (t?.notes || '').slice(0, 260), ...(t?.attachments || []).map((a) => a.name || '')].join(' ');
  if (/\b(?:lab|labs|sheet|sheets|tutorial)\b|لاب|لابات|معمل|شيت|شيتات/i.test(hay)) return 'lab';
  if (/\b(?:section|sections|sec\s*\d*)\b|سكشن|سكاشن/i.test(hay)) return 'section';
  return 'lecture';
}
const MATERIAL_KINDS = [
  { key: 'all', label: 'الكل' },
  { key: 'lecture', label: 'محاضرات', singular: 'محاضرة' },
  { key: 'lab', label: 'لابات وشيتات', singular: 'لاب / شيت' },
  { key: 'section', label: 'سكاشن', singular: 'سكشن' }
];
const materialKindLabel = (t) => (MATERIAL_KINDS.find((k) => k.key === materialKind(t))?.singular) || 'شرح';

const safeHexColor = (c, fallback = '#5b6bf0') => /^#[0-9a-f]{6}$/i.test(String(c || '').trim()) ? String(c).trim() : fallback;
function buildMobilePreview(a) {
  if (!a) return null;
  const name = String(a.name || '');
  const isImg = /\.(png|jpe?g|webp|gif|bmp)$/i.test(name);
  if (a.localFileId) return { mode: 'cloud', isImg, localFileId: a.localFileId, name };
  const raw = safeHttpUrl(a.previewUrl || a.originalUrl || '');
  if (!raw) return null;
  const gd = raw.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
  if (gd) return { mode: 'iframe', url: 'https://drive.google.com/file/d/' + gd[1] + '/preview', name };
  try {
    const parsedHost = new URL(raw).hostname.toLowerCase();
    if (parsedHost === 'sharepoint.com' || parsedHost.endsWith('.sharepoint.com')) {
      let view = raw;
      const dl = raw.match(/^(https:\/\/[^/]+).*?SourceUrl=([^&]+)/i);
      if (dl) { try { view = dl[1] + decodeURIComponent(dl[2]); } catch {} }
      const safeView = safeHttpUrl(view) || raw;
      return { mode: 'iframe', url: safeView.includes('web=1') ? safeView : (safeView + (safeView.includes('?') ? '&' : '?') + 'web=1'), name };
    }
  } catch {}
  if (isImg) return { mode: 'img', url: raw, name };
  if (/\.pdf(\?|$)/i.test(raw)) return { mode: 'iframe', url: raw, name };
  return null;
}

function gradeKind(t) {
  const hay = [t?.title || '', (t?.notes || '').slice(0, 260)].join(' ');
  if (/\bquiz(?:zes)?\b|كويز/i.test(hay)) return 'quiz';
  if (/\b(?:midterm|final|exam|practical)\b|ميدتيرم|ميدترم|امتحان|فاينال|عملي/i.test(hay)) return 'exam';
  return 'other';
}
const GRADE_KINDS = [
  { key: 'all', label: 'الكل' },
  { key: 'quiz', label: 'كويزات', singular: 'درجات كويز' },
  { key: 'exam', label: 'ميدتيرم وامتحانات', singular: 'درجات امتحان' },
  { key: 'other', label: 'أعمال سنة / أخرى', singular: 'درجات' }
];
const gradeKindLabel = (t) => (GRADE_KINDS.find((k) => k.key === gradeKind(t))?.singular) || 'درجات';

const REF_PALETTE = ['#c099ff', '#86adff', '#59daba', '#ffb575', '#eb91ce', '#66cced'];
const REF_ICONS = ['computer', 'matrix', 'code', 'chart', 'network', 'file'];
const KNOWN_COURSE_IDENTITIES = [
  { match: /computer\s*system|نظم\s*الحاسب/i, color: '#c099ff', icon: 'computer', alias: 'Systems' },
  { match: /linear\s*algebra|جبر\s*خطي/i, color: '#86adff', icon: 'matrix', alias: 'Algebra' },
  { match: /programming|برمج/i, color: '#59daba', icon: 'code', alias: 'Coding' },
  { match: /data\s*science|علوم\s*البيانات/i, color: '#ffb575', icon: 'chart', alias: 'Data Sci.' },
  { match: /discrete|متقطع/i, color: '#eb91ce', icon: 'network', alias: 'Discrete' },
  { match: /technical\s*writing|كتابة\s*تقنية/i, color: '#66cced', icon: 'file', alias: 'Writing' }
];

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}
function getCourseIdentity(courseObj) {
  if (!courseObj) return { name: 'عام', full: 'مهام عامة', color: '#959fb9', icon: 'file', alias: 'عام' };
  const name = courseObj.name || 'مادة';
  const full = courseObj.code ? `${courseObj.code} — ${name}` : name;
  const known = KNOWN_COURSE_IDENTITIES.find((k) => k.match.test(name) || k.match.test(courseObj.code || ''));
  const h = hashStr(String(courseObj.id || name));
  const color = safeHexColor(courseObj.color, known?.color || REF_PALETTE[h % REF_PALETTE.length]);
  const ic = (courseObj.icon && art[courseObj.icon]) ? courseObj.icon : (known?.icon || REF_ICONS[h % REF_ICONS.length]);
  const alias = courseObj.code || known?.alias || name.split(/\s+/).slice(0, 2).join(' ').slice(0, 12);
  return { name, full, color, icon: ic, alias };
}
const fullDate = (s, y = false) => {
  const d = asDate(s);
  return days[d.getDay()] + '، ' + d.getDate() + ' ' + months[d.getMonth()] + (y ? ' ' + d.getFullYear() : '');
};
const isPM = (t) => Number(t.split(':')[0]) >= 12;
const hr = (t) => (Number(t.split(':')[0]) % 12 || 12) + ':' + t.split(':')[1];
const clock = (t) => '<span class="clock"><bdi dir="ltr">' + hr(t) + '</bdi> <small>' + (isPM(t) ? 'م' : 'ص') + '</small></span>';
const timeStr = (t) => hr(t) + (isPM(t) ? ' م' : ' ص');

// =========================================================
// OFFLINE-FIRST LOCAL STATE & FIREBASE CLOUD ENGINE
// =========================================================
const LS_STATE = 'masar.pwa.state.v3';
const LS_FBCFG = 'masar.pwa.fbcfg.v1';
const LS_PENDING = 'masar.pwa.pendingPush';
const LS_SENT_NTF = 'masar.pwa.sentNotifs';

function defaultState() {
  const now = isoNow();
  return {
    schemaVersion: 3,
    updatedAt: now,
    settings: {
      theme: 'dark',
      compact: false,
      sort: 'time',
      soundEnabled: true,
      activeSemesterId: 'sem_current',
      updatedAt: now
    },
    semesters: [{ id: 'sem_current', name: 'الفصل الدراسي الحالي', status: 'active', createdAt: now, updatedAt: now }],
    courses: [],
    tasks: [],
    courseGrades: [],
    whatsappChats: {},
    deletedIds: {}
  };
}

function loadLocalState() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_STATE) || 'null');
    if (raw && typeof raw === 'object' && Array.isArray(raw.tasks)) {
      return {
        ...defaultState(),
        ...raw,
        settings: { ...defaultState().settings, ...(raw.settings || {}) },
        semesters: raw.semesters?.length ? raw.semesters : defaultState().semesters,
        courses: Array.isArray(raw.courses) ? raw.courses : [],
        tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
        whatsappChats: (raw.whatsappChats && typeof raw.whatsappChats === 'object') ? raw.whatsappChats : {},
        deletedIds: (raw.deletedIds && typeof raw.deletedIds === 'object') ? raw.deletedIds : {}
      };
    }
  } catch {}
  return defaultState();
}

let dbState = loadLocalState();
let fbConfig = null;
let fbModules = null;
let fbApp = null;
let fbAuth = null;
let fbDb = null;
let currentUser = null;
let unsubSnapshot = null;
let swReg = null;
let deferredInstallPrompt = null;
let lastDialogKind = '';
let timerPresetMins = 25;
let activePreviewBlobUrl = '';
let sharedAudioCtx = null;
let syncStatus = { kind: 'idle', label: 'أوفلاين', lastAt: '', error: '' };
let knownTaskIds = new Set(dbState.tasks.map((t) => t.id));
let firstSnapshotDone = false;

function parseFirebaseConfigInput(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;
  try {
    const direct = JSON.parse(txt);
    if (direct && direct.apiKey && direct.projectId) return direct;
  } catch {}
  const keys = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
  const out = {};
  for (const k of keys) {
    const m = txt.match(new RegExp(k + '\\s*["\']?\\s*[:=]\\s*["\']([^"\']+)["\']', 'i'));
    if (m) out[k] = m[1].trim();
  }
  return (out.apiKey && out.projectId) ? out : null;
}

function loadFirebaseConfig() {
  // 1. Check Magic Link hash (#cfg=<base64>) from Masar Desktop PC
  try {
    if (location.hash && location.hash.startsWith('#cfg=')) {
      const b64 = decodeURIComponent(location.hash.slice(5));
      const parsed = JSON.parse(atob(b64));
      if (parsed && parsed.apiKey && parsed.projectId) {
        const cleanCfg = {};
        for (const k of ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId']) {
          if (parsed[k]) cleanCfg[k] = String(parsed[k]).trim();
        }
        const existing = localStorage.getItem(LS_FBCFG);
        let shouldApply = true;
        if (!existing || existing !== JSON.stringify(cleanCfg)) {
          shouldApply = confirm('هل تريد تطبيق إعدادات Firebase للمشروع: ' + cleanCfg.projectId + ' ؟');
        }
        history.replaceState(null, '', location.pathname + location.search);
        if (shouldApply) {
          localStorage.setItem(LS_FBCFG, JSON.stringify(cleanCfg));
          return cleanCfg;
        }
      }
    }
  } catch {}
  // 2. Saved local config
  try {
    const saved = JSON.parse(localStorage.getItem(LS_FBCFG) || 'null');
    if (saved && saved.apiKey && saved.projectId) return saved;
  } catch {}
  // 3. Pre-baked firebase-config.js from Masar Desktop
  if (window.MASAR_FIREBASE_CONFIG && window.MASAR_FIREBASE_CONFIG.apiKey && window.MASAR_FIREBASE_CONFIG.projectId) {
    return window.MASAR_FIREBASE_CONFIG;
  }
  return null;
}

function saveLocalState(markPending = true) {
  dbState.updatedAt = isoNow();
  try {
    localStorage.setItem(LS_STATE, JSON.stringify(dbState));
    if (markPending) localStorage.setItem(LS_PENDING, '1');
  } catch (err) {
    if (err && err.name === 'QuotaExceededError') toast('ذاكرة المتصفح ممتلئة — احذف بعض العناصر القديمة.');
  }
  void syncAlertsCacheForSW();
  if (markPending) scheduleCloudPush();
}

function parseTs(v) {
  if (!v) return 0;
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t;
}

function mergeListById(localList, cloudList, deletedIds) {
  const lMap = new Map((localList || []).filter((x) => x?.id).map((x) => [x.id, x]));
  const cMap = new Map((cloudList || []).filter((x) => x?.id).map((x) => [x.id, x]));
  const ids = new Set([...lMap.keys(), ...cMap.keys()]);
  const out = [];
  let needPush = false;
  for (const id of ids) {
    const loc = lMap.get(id);
    const cld = cMap.get(id);
    const delTs = parseTs(deletedIds[id]);
    const locTs = parseTs(loc?.updatedAt || loc?.createdAt);
    const cldTs = parseTs(cld?.updatedAt || cld?.createdAt);
    if (delTs > 0 && delTs >= Math.max(locTs, cldTs)) continue;
    if (loc && !cld) { out.push(loc); needPush = true; }
    else if (cld && !loc) { out.push(cld); }
    else if (cldTs > locTs + 500) { out.push(cld); }
    else {
      out.push(loc);
      if (locTs > cldTs + 500) needPush = true;
    }
  }
  return { list: out, needPush };
}

function mergeCloudSnapshot(cloudSnap) {
  if (!cloudSnap || typeof cloudSnap !== 'object') return { needPush: true, newlyArrived: [] };
  const cutoffMs = Date.now() - 60 * 86400000;
  const mergedDel = {};
  for (const src of [dbState.deletedIds || {}, cloudSnap.deletedIds || {}]) {
    for (const [k, v] of Object.entries(src)) {
      const ts = parseTs(v);
      if (ts > cutoffMs && ts > parseTs(mergedDel[k])) mergedDel[k] = v;
    }
  }
  const sRes = mergeListById(dbState.semesters, cloudSnap.semesters, mergedDel);
  const cRes = mergeListById(dbState.courses, cloudSnap.courses, mergedDel);
  const tRes = mergeListById(dbState.tasks, cloudSnap.tasks, mergedDel);
  const gRes = mergeListById(dbState.courseGrades || [], cloudSnap.courseGrades || [], mergedDel);

  const newlyArrived = [];
  if (firstSnapshotDone) {
    for (const t of tRes.list) {
      if (!knownTaskIds.has(t.id)) newlyArrived.push(t);
    }
  }
  knownTaskIds = new Set(tRes.list.map((t) => t.id));

  dbState.semesters = sRes.list.length ? sRes.list : dbState.semesters;
  dbState.courses = cRes.list;
  dbState.tasks = tRes.list;
  const WA_FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
  const isSafeWaKey = (k) => { const s = String(k || '').trim(); return Boolean(s) && !WA_FORBIDDEN.has(s.toLowerCase()); };
  const safeMembersInt = (v) => { if (typeof v === 'boolean' || v == null) return 0; const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100000, Math.floor(n))) : 0; };
  const normWaMsg = (m, grp, txtCap = 3000) => {
    if (!m || typeof m !== 'object') return null;
    const dir = m.direction === 'out' ? 'out' : 'in';
    const stRaw = String(m.status || '').toLowerCase();
    const status = dir === 'out' && ['sent', 'delivered', 'read'].includes(stRaw) ? stRaw : (dir === 'out' ? 'delivered' : '');
    const text = String(m.text || '').trim().slice(0, txtCap);
    const atts = (Array.isArray(m.attachments) ? m.attachments : []).slice(0, 4).filter((a) => a && typeof a === 'object').map((a) => ({
      id: String(a.id || '').slice(0, 60),
      name: String(a.name || 'مرفق').trim().slice(0, 100),
      originalUrl: safeHttpUrl(a.originalUrl || '').slice(0, 240),
      ...(a.localFileId ? { localFileId: String(a.localFileId).slice(0, 80) } : {})
    }));
    if (!text && !atts.length) return null;
    return {
      id: String(m.id || '').slice(0, 80),
      externalMessageId: String(m.externalMessageId || '').trim().slice(0, 160),
      groupName: grp,
      sender: String(m.sender || (dir === 'out' ? 'أنت' : 'عضو في الجروب')).trim().slice(0, 80),
      direction: dir, status, text,
      timestamp: String(m.timestamp || '').trim().slice(0, 60),
      quotedSender: String(m.quotedSender || '').trim().slice(0, 60),
      quotedText: String(m.quotedText || '').trim().slice(0, 160),
      attachments: atts,
      linkedTaskId: String(m.linkedTaskId || '').trim().slice(0, 80)
    };
  };
  const locChatsMap = new Map(), cldChatsMap = new Map(), canonChats = new Map();
  for (const [grp, le] of Object.entries(dbState.whatsappChats || {})) {
    const cg = String(grp || '').trim().slice(0, 120);
    if (!isSafeWaKey(cg) || !le || typeof le !== 'object') continue;
    const low = cg.toLowerCase(); if (!canonChats.has(low)) canonChats.set(low, cg);
    locChatsMap.set(low, le);
  }
  for (const [grp, ce] of Object.entries(cloudSnap.whatsappChats || {})) {
    const cg = String(grp || '').trim().slice(0, 120);
    if (!isSafeWaKey(cg) || !ce || typeof ce !== 'object') continue;
    const low = cg.toLowerCase(); if (!canonChats.has(low)) canonChats.set(low, cg);
    cldChatsMap.set(low, ce);
  }
  const mergedChats = {};
  let chatsNeedPush = false;
  const statusRank = Object.assign(Object.create(null), { sent: 1, delivered: 2, read: 3 });
  const sortedLows = [...canonChats.keys()].sort((a, b) =>
    Math.max(parseTs(locChatsMap.get(b)?.lastSyncedAt), parseTs(cldChatsMap.get(b)?.lastSyncedAt)) -
    Math.max(parseTs(locChatsMap.get(a)?.lastSyncedAt), parseTs(cldChatsMap.get(a)?.lastSyncedAt))
  ).slice(0, 25);
  for (const low of sortedLows) {
    const grp = canonChats.get(low);
    const le = locChatsMap.get(low), ce = cldChatsMap.get(low);
    const lMsgs = (Array.isArray(le?.messages) ? le.messages : []).slice(-150).map((m) => normWaMsg(m, grp, 3000)).filter(Boolean);
    const cMsgs = (Array.isArray(ce?.messages) ? ce.messages : []).slice(-150).map((m) => normWaMsg(m, grp, 3000)).filter(Boolean);
    if (le && !ce) {
      mergedChats[grp] = { groupName: grp, subtitle: String(le.subtitle || '').slice(0, 120), membersCount: safeMembersInt(le.membersCount), lastSyncedAt: String(le.lastSyncedAt || '').slice(0, 60), messages: lMsgs };
      chatsNeedPush = true; continue;
    }
    const byKey = new Map();
    for (const m of lMsgs) { const k = m.externalMessageId || m.id; if (k) byKey.set(k, { ...m }); }
    for (const m of cMsgs) {
      const k = m.externalMessageId || m.id; if (!k) continue;
      if (!byKey.has(k)) byKey.set(k, { ...m });
      else {
        const ex = byKey.get(k);
        if ((statusRank[m.status] || 0) > (statusRank[ex.status] || 0)) ex.status = m.status;
      }
    }
    const cKeys = new Set(cMsgs.map((m) => m.externalMessageId || m.id));
    if (lMsgs.some((m) => !cKeys.has(m.externalMessageId || m.id))) chatsNeedPush = true;
    const cTs = parseTs(ce?.lastSyncedAt), lTs = parseTs(le?.lastSyncedAt);
    mergedChats[grp] = {
      groupName: grp,
      subtitle: (cTs > lTs ? String(ce?.subtitle || le?.subtitle || '') : String(le?.subtitle || ce?.subtitle || '')).slice(0, 120),
      membersCount: Math.max(safeMembersInt(le?.membersCount), safeMembersInt(ce?.membersCount)),
      lastSyncedAt: String(cTs > lTs ? (ce?.lastSyncedAt || '') : (le?.lastSyncedAt || '')).slice(0, 60),
      messages: [...byKey.values()].sort((a, b) => parseTs(a.timestamp) - parseTs(b.timestamp)).slice(-150)
    };
  }
  dbState.courseGrades = gRes.list;
  dbState.whatsappChats = mergedChats;
  dbState.deletedIds = mergedDel;
  if (parseTs(cloudSnap.settings?.updatedAt) > parseTs(dbState.settings?.updatedAt) + 500) {
    dbState.settings = { ...dbState.settings, ...cloudSnap.settings };
  }
  if (!dbState.semesters.some((s) => s.id === dbState.settings.activeSemesterId) && dbState.semesters.length) {
    dbState.settings.activeSemesterId = dbState.semesters[0].id;
  }
  compact = Boolean(dbState.settings.compact);
  sort = ['time', 'subject', 'reverse'].includes(dbState.settings.sort) ? dbState.settings.sort : 'time';
  saveLocalState(false);
  const delChanged = JSON.stringify(mergedDel) !== JSON.stringify(cloudSnap.deletedIds || {});
  const settingsNewer = parseTs(dbState.settings?.updatedAt) > parseTs(cloudSnap.settings?.updatedAt) + 500;
  return { needPush: sRes.needPush || cRes.needPush || tRes.needPush || gRes.needPush || chatsNeedPush || delChanged || settingsNewer || localStorage.getItem(LS_PENDING) === '1', newlyArrived };
}

let pushTimer = null;
function scheduleCloudPush() {
  if (!currentUser || !fbDb || !fbModules) return;
  if (!navigator.onLine) {
    updateSyncPill('offline', 'أوفلاين (محفوظ)');
    return;
  }
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { void pushStateToCloud(); }, 900);
}

function compactWhatsAppChatsForCloud(rawChats) {
  if (!rawChats || typeof rawChats !== 'object') return {};
  const bad = new Set(['__proto__', 'constructor', 'prototype']);
  const out = {};
  const keys = Object.keys(rawChats)
    .filter((k) => k && !bad.has(String(k).toLowerCase()))
    .sort((a, b) => parseTs(rawChats[b]?.lastSyncedAt) - parseTs(rawChats[a]?.lastSyncedAt))
    .slice(0, 20);
  for (const k of keys) {
    const e = rawChats[k];
    if (!e || typeof e !== 'object') continue;
    const msgs = (Array.isArray(e.messages) ? e.messages : []).slice(-60).map((m) => {
      if (!m || typeof m !== 'object') return null;
      const dir = m.direction === 'out' ? 'out' : 'in';
      const atts = (Array.isArray(m.attachments) ? m.attachments : []).slice(0, 4).filter((a) => a && typeof a === 'object').map((a) => ({
        id: String(a.id || '').slice(0, 60),
        name: String(a.name || 'مرفق').slice(0, 100),
        originalUrl: safeHttpUrl(a.originalUrl || '').slice(0, 240),
        ...(a.localFileId ? { localFileId: String(a.localFileId).slice(0, 80) } : {})
      }));
      return {
        id: String(m.id || '').slice(0, 80),
        externalMessageId: String(m.externalMessageId || '').slice(0, 160),
        groupName: String(k).slice(0, 120),
        sender: String(m.sender || '').slice(0, 80),
        direction: dir,
        status: dir === 'out' && ['sent', 'delivered', 'read'].includes(m.status) ? m.status : (dir === 'out' ? 'delivered' : ''),
        text: String(m.text || '').slice(0, 1000),
        timestamp: String(m.timestamp || '').slice(0, 60),
        quotedSender: String(m.quotedSender || '').slice(0, 60),
        quotedText: String(m.quotedText || '').slice(0, 160),
        attachments: atts,
        linkedTaskId: String(m.linkedTaskId || '').slice(0, 80)
      };
    }).filter(Boolean);
    out[String(k).slice(0, 120)] = {
      groupName: String(e.groupName || k).slice(0, 120),
      subtitle: String(e.subtitle || '').slice(0, 120),
      membersCount: Number.isFinite(Number(e.membersCount)) ? Math.max(0, Math.min(100000, Math.floor(Number(e.membersCount)))) : 0,
      lastSyncedAt: String(e.lastSyncedAt || '').slice(0, 60),
      messages: msgs
    };
  }
  const byteLen = (obj) => new TextEncoder().encode(JSON.stringify(obj)).length;
  while (byteLen(out) > 220000) {
    let dropped = false;
    for (const k of Object.keys(out)) {
      if (out[k].messages.length > 10) { out[k].messages = out[k].messages.slice(10); dropped = true; }
      else if (out[k].messages.length) { out[k].messages = out[k].messages.slice(1); dropped = true; }
    }
    if (!dropped) break;
  }
  return out;
}

async function pushStateToCloud() {
  if (!currentUser || !fbDb || !fbModules) return { ok: false, reason: 'غير مسجل الدخول بحساب جوجل' };
  if (!navigator.onLine) return { ok: false, reason: 'أنت أوفلاين حالياً — سيتم الرفع فور عودة الإنترنت' };
  try {
    updateSyncPill('idle', 'جاري المزامنة...');
    const ref = fbModules.doc(fbDb, 'users', currentUser.uid, 'masar', 'state');
    const snapObj = {
      schemaVersion: 3,
      updatedAt: isoNow(),
      settings: dbState.settings,
      semesters: dbState.semesters,
      courses: dbState.courses,
      tasks: dbState.tasks,
      courseGrades: dbState.courseGrades || [],
      whatsappChats: compactWhatsAppChatsForCloud(dbState.whatsappChats || {}),
      deletedIds: dbState.deletedIds || {}
    };
    await fbModules.setDoc(ref, {
      payloadJson: JSON.stringify(snapObj),
      updatedAt: snapObj.updatedAt,
      deviceName: 'Masar Mobile (Android PWA)'
    }, { merge: true });
    localStorage.removeItem(LS_PENDING);
    syncStatus.lastAt = snapObj.updatedAt;
    syncStatus.error = '';
    updateSyncPill('live', 'متزامن ✓');
    return { ok: true };
  } catch (err) {
    syncStatus.error = err?.message || String(err);
    updateSyncPill('err', 'فشلت المزامنة');
    return { ok: false, reason: syncStatus.error };
  }
}

function updateSyncPill(kind, label) {
  syncStatus.kind = kind;
  syncStatus.label = label;
  const el = $('#syncPill');
  if (!el) return;
  el.className = 'sync-pill ' + (kind === 'live' ? 'live' : kind === 'offline' ? 'offline' : kind === 'err' ? 'err' : '');
  el.innerHTML = '<i class="sync-dot"></i><span>' + esc(label) + '</span>';
}

async function initFirebase() {
  fbConfig = loadFirebaseConfig();
  if (!fbConfig) {
    updateSyncPill('offline', 'اضغط للربط');
    render();
    return;
  }
  if (!navigator.onLine) {
    updateSyncPill('offline', 'أوفلاين ✓');
    render();
    return;
  }
  try {
    updateSyncPill('idle', 'جاري الاتصال...');
    const [appMod, authMod, fsMod] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js')
    ]);
    fbModules = { ...appMod, ...authMod, ...fsMod };
    const existingApp = appMod.getApps().length ? appMod.getApp() : null;
    if (existingApp && existingApp.options?.projectId !== fbConfig.projectId) {
      if (unsubSnapshot) { unsubSnapshot(); unsubSnapshot = null; }
      await appMod.deleteApp(existingApp).catch(() => {});
    }
    fbApp = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(fbConfig);
    fbAuth = authMod.getAuth(fbApp);
    try {
      fbDb = fsMod.initializeFirestore(fbApp, { localCache: fsMod.persistentLocalCache() });
    } catch {
      fbDb = fsMod.getFirestore(fbApp);
    }

    // Complete redirect login if returning from Google Sign-In on Android
    authMod.getRedirectResult(fbAuth).catch((err) => {
      syncStatus.error = err?.message || String(err);
      updateSyncPill('err', 'فشل تسجيل الدخول');
    });

    authMod.onAuthStateChanged(fbAuth, (user) => {
      currentUser = user || null;
      if (unsubSnapshot) { unsubSnapshot(); unsubSnapshot = null; }
      if (!user) {
        updateSyncPill('offline', 'سجّل بجوجل');
        render();
        return;
      }
      const ref = fsMod.doc(fbDb, 'users', user.uid, 'masar', 'state');
      unsubSnapshot = fsMod.onSnapshot(ref, (snap) => {
        let parseFailed = false;
        if (snap.exists()) {
          const pj = snap.data()?.payloadJson;
          if (pj) {
            try {
              const cloudObj = JSON.parse(pj);
              const { needPush, newlyArrived } = mergeCloudSnapshot(cloudObj);
              if (newlyArrived.length > 0) notifyNewSyncedItems(newlyArrived);
              if (needPush) scheduleCloudPush();
            } catch (err) {
              parseFailed = true;
              syncStatus.error = err?.message || 'خطأ قراءة بيانات السحابة';
            }
          }
        } else if (dbState.tasks.length > 0 || dbState.courses.length > 0) {
          scheduleCloudPush();
        }
        firstSnapshotDone = true;
        checkUpcomingDeadlinesForMobileAlerts();
        syncStatus.lastAt = isoNow();
        if (parseFailed) {
          updateSyncPill('err', 'خطأ قراءة البيانات');
        } else {
          updateSyncPill(navigator.onLine ? 'live' : 'offline', navigator.onLine ? 'متزامن ✓' : 'أوفلاين ✓');
        }
        render();
      }, (err) => {
        syncStatus.error = err.message || String(err);
        updateSyncPill(navigator.onLine ? 'err' : 'offline', navigator.onLine ? 'خطأ مزامنة' : 'أوفلاين ✓');
      });
      render();
    });
  } catch (err) {
    syncStatus.error = err.message || String(err);
    updateSyncPill('offline', navigator.onLine ? 'خطأ Firebase' : 'أوفلاين ✓');
    render();
  }
}

async function signInWithGoogle() {
  if (!fbConfig) {
    cloudDialog();
    toast('أدخل إعدادات Firebase أولاً أو افتح الرابط من الكمبيوتر');
    return;
  }
  if (!fbAuth || !fbModules) await initFirebase();
  if (!fbAuth || !fbModules) { toast('تأكد من اتصالك بالإنترنت لتسجيل الدخول'); return; }
  const provider = new fbModules.GoogleAuthProvider();
  try {
    await fbModules.signInWithPopup(fbAuth, provider);
    toast('تم تسجيل الدخول والمزامنة مع الكمبيوتر ✓');
    close();
  } catch (err) {
    if (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') {
      await fbModules.signInWithRedirect(fbAuth, provider);
    } else {
      toast('تعذر تسجيل الدخول: ' + (err.message || err));
    }
  }
}

async function openCloudSyncedFile(localFileId, fallbackName) {
  if (!currentUser || !fbDb || !fbModules) {
    toast('سجّل الدخول بحساب جوجل لفتح الملفات المرفوعة من الكمبيوتر');
    return;
  }
  try {
    toast('جاري تحميل الملف...');
    const ref = fbModules.doc(fbDb, 'users', currentUser.uid, 'files', localFileId);
    const snap = await fbModules.getDoc(ref);
    if (!snap.exists()) {
      toast('هذا الملف محفوظ محلياً على الكمبيوتر فقط (أكبر من 650 KB)');
      return;
    }
    const d = snap.data();
    const bin = atob(d.base64Data || '');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: d.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.download = d.name || fallbackName || 'file';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    toast('تعذر فتح الملف: ' + (err.message || err));
  }
}

// =========================================================
// ANDROID PWA NOTIFICATIONS ENGINE (BAR + SOUND + VIBRATION)
// =========================================================
const ALERTS_CACHE_NAME = 'masar-alerts-v1';
const ALERTS_STATE_KEY = '/__masar_alerts_state.json';

async function getActiveSwRegistration() {
  if (swReg) return swReg;
  if ('serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((res) => setTimeout(() => res(null), 2500))
      ]);
      if (reg) swReg = reg;
      return reg;
    } catch {}
  }
  return null;
}

async function registerPeriodicAlertSync(reg) {
  try {
    const r = reg || await getActiveSwRegistration();
    if (r && 'periodicSync' in r) {
      await r.periodicSync.register('masar-deadline-check', { minInterval: 60 * 60 * 1000 });
    }
  } catch {}
}

async function syncAlertsCacheForSW() {
  if (!('caches' in window)) return;
  try {
    const rules = getReminderRules();
    const upcoming = semesterTasks()
      .filter((t) => !isDone(t) && !isMaterial(t) && !isGrade(t) && t.dueAt)
      .map((t) => ({
        id: String(t.id || ''),
        title: String(t.title || ''),
        type: String(t.type || 'assignment'),
        dueAt: String(t.dueAt || ''),
        snoozedUntil: String(t.snoozedUntil || ''),
        isWa: isWaItem(t),
        owner: isWaItem(t) ? waGroupName(t) : getCourseIdentity(courseById(t.courseId)).name,
        typeLabel: isWaItem(t) ? ('واتساب (' + waGroupName(t) + ')') : (typeLabel(t.type) + ' (' + getCourseIdentity(courseById(t.courseId)).name + ')')
      }));
    const payload = { updatedAt: isoNow(), rules, tasks: upcoming };
    const cache = await caches.open(ALERTS_CACHE_NAME);
    await cache.put(
      ALERTS_STATE_KEY,
      new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json' } })
    );
  } catch {}
}

async function showMobileNotification(title, body, opts = {}) {
  if (!('Notification' in window)) return { ok: false, reason: 'unsupported' };
  if (Notification.permission !== 'granted') return { ok: false, reason: Notification.permission };
  playChime();
  try { navigator.vibrate?.([260, 110, 260, 110, 320]); } catch {}
  const notifOpts = {
    body: String(body || ''),
    icon: './icon-192.png',
    badge: './icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    silent: false,
    vibrate: [260, 110, 260, 110, 320],
    tag: opts.tag || ('masar-' + Date.now()),
    renotify: true,
    requireInteraction: true,
    timestamp: Date.now(),
    data: { taskId: opts.taskId || '' }
  };
  try {
    const reg = await getActiveSwRegistration();
    if (reg && reg.showNotification) {
      await reg.showNotification(title, notifOpts);
      return { ok: true };
    }
    new Notification(title, notifOpts);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err?.message || 'error' };
  }
}

function notifyNewSyncedItems(items) {
  if (!items.length) return;
  const first = items[0];
  const isWaFirst = isWaItem(first);
  const labelOwner = isWaFirst ? waGroupName(first) : getCourseIdentity(courseById(first.courseId)).name;
  const kind = isWaFirst ? 'واتساب' : isMaterial(first) ? materialKindLabel(first) : isGrade(first) ? 'درجات' : typeLabel(first.type);
  const title = items.length === 1
    ? (isWaFirst ? `مسار • واتساب (${labelOwner})` : `مسار • نزل ${kind} جديد (${labelOwner})`)
    : `مسار • نزل ${items.length} عناصر جديدة من الكمبيوتر`;
  const body = items.length === 1
    ? first.title
    : items.slice(0, 3).map((x) => `• ${x.title}`).join('\n');
  void showMobileNotification(title, body, { tag: 'masar-sync-' + (first.id || Date.now()), taskId: items.length === 1 ? first.id : '' });
  toast(title);
}

function checkUpcomingDeadlinesForMobileAlerts() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const rules = getReminderRules();
  if (!rules.enabled) return;
  let sent = new Set();
  try {
    const rawSent = JSON.parse(localStorage.getItem(LS_SENT_NTF) || '[]');
    if (Array.isArray(rawSent)) sent = new Set(rawSent);
  } catch {}
  const now = Date.now();
  let changed = false;
  const stages = (rules.stages || []).filter((s) => s.enabled).sort((a, b) => Number(b.withinDays) - Number(a.withinDays));
  const alertPool = semesterTasks().filter((t) => !isDone(t) && !isMaterial(t) && !isGrade(t));

  for (const t of alertPool) {
    const p = taskLocalParts(t);
    if (!p.hasDate) continue;
    if (t.snoozedUntil && Date.parse(t.snoozedUntil) > now) continue;
    const diff = p.ms - now;
    if (diff < -10 * 60000) continue;
    const ntfOwner = isWaItem(t) ? `واتساب (${waGroupName(t)})` : `${typeLabel(t.type)} (${getCourseIdentity(courseById(t.courseId)).name})`;

    // Check user-defined periodic stages
    for (let i = 0; i < stages.length; i++) {
      const st = stages[i];
      const maxMs = Number(st.withinDays) * 86400000;
      const minMs = (i + 1 < stages.length) ? Number(stages[i + 1].withinDays) * 86400000 : 0;
      if (diff <= maxMs && diff > minMs) {
        const stepMs = Math.max(900000, Number(st.everyHours) * 3600000);
        const bucket = Math.floor((maxMs - diff) / stepMs);
        const key = `${t.id}:${p.ms}:st_${st.id}_${bucket}`;
        if (!sent.has(key)) {
          sent.add(key); changed = true;
          void showMobileNotification(
            `مسار • ${ntfOwner}`,
            `${t.title}\n${st.label} (${diffWords(t)})`,
            { tag: 'masar-due-' + t.id + '-' + st.id + '-' + bucket, taskId: t.id }
          );
        }
      }
    }
    // Check user-defined final urgent minutes
    for (const mins of (rules.finalMinutes || [])) {
      const winMs = Number(mins) * 60000;
      const key = `${t.id}:${p.ms}:fin_${mins}`;
      if (diff <= winMs && diff > winMs - 12 * 60000 && !sent.has(key)) {
        sent.add(key); changed = true;
        const lbl = mins === 0 ? 'وصل الموعد النهائي الآن!' : ('متبقي ' + mins + ' دقيقة!');
        void showMobileNotification(
          `مسار • ${ntfOwner}`,
          `${t.title}\n${lbl}`,
          { tag: 'masar-fin-' + t.id + '-' + mins, taskId: t.id }
        );
      }
    }
  }
  if (changed) {
    try { localStorage.setItem(LS_SENT_NTF, JSON.stringify([...sent].slice(-250))); } catch {}
  }
}

function playChime() {
  if (dbState.settings.soundEnabled === false) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') void sharedAudioCtx.resume();
    const now = sharedAudioCtx.currentTime;
    [587.33, 739.99, 880.0, 587.33, 880.0].forEach((freq, i) => {
      const osc = sharedAudioCtx.createOscillator(), gain = sharedAudioCtx.createGain();
      osc.type = i >= 3 ? 'triangle' : 'sine';
      const t0 = now + i * 0.13;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
      osc.connect(gain); gain.connect(sharedAudioCtx.destination);
      osc.start(t0); osc.stop(t0 + 0.37);
    });
  } catch {}
}

// =========================================================
// DATA SELECTORS & UI STATE
// =========================================================
function taskLocalParts(task) {
  if (!task?.dueAt) return { hasDate: false, day: '', time: '', ms: NaN };
  const d = new Date(task.dueAt);
  if (Number.isNaN(d.getTime())) return { hasDate: false, day: '', time: '', ms: NaN };
  return { hasDate: true, day: dateKey(d), time: pad(d.getHours()) + ':' + pad(d.getMinutes()), ms: d.getTime() };
}
const activeSemester = () => dbState.semesters.find((s) => s.id === dbState.settings.activeSemesterId) || dbState.semesters[0] || null;
const semesterCourses = () => { const s = activeSemester(); return s ? dbState.courses.filter((c) => c.semesterId === s.id) : []; };
const semesterTasks = () => { const s = activeSemester(); return s ? dbState.tasks.filter((t) => t.semesterId === s.id) : []; };
const semesterDeliverables = () => semesterTasks().filter((t) => !isNonDeadline(t));
const semesterMaterials = () => semesterTasks().filter(isMaterial);
const semesterGrades = () => semesterTasks().filter(isGrade);
const semesterWhatsApp = () => semesterTasks().filter(isWaItem).sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
const courseById = (id) => dbState.courses.find((c) => c.id === id) || null;
const byId = (id) => dbState.tasks.find((t) => String(t.id) === String(id)) || null;
const isDone = (t) => t.status === 'done';
const isInProgress = (t) => !isDone(t) && t?.status === 'in_progress';
const stamp = (t) => taskLocalParts(t).ms;
const late = (t) => { if (isDone(t)) return false; const p = taskLocalParts(t); return p.hasDate && p.ms < Date.now(); };
const byTime = (a, b) => {
  const am = stamp(a), bm = stamp(b);
  if (Number.isNaN(am) && Number.isNaN(bm)) return String(a.id).localeCompare(String(b.id));
  if (Number.isNaN(am)) return 1;
  if (Number.isNaN(bm)) return -1;
  return am - bm || String(a.id).localeCompare(String(b.id));
};
const activeTasks = () => semesterDeliverables().filter((t) => !isDone(t)).sort(byTime);
const upcomingTasks = () => activeTasks().filter((t) => { const p = taskLocalParts(t); return p.hasDate && p.ms >= Date.now(); });

function diffWords(t) {
  if (isDone(t)) return 'مكتملة';
  const p = taskLocalParts(t);
  if (!p.hasDate) return 'بدون موعد';
  const diff = p.ms - Date.now();
  const min = Math.max(1, Math.floor(Math.abs(diff) / 60000));
  const hours = Math.floor(min / 60), d = Math.floor(hours / 24);
  const num = (k, a, b, c, e) => (k === 1 ? a : k === 2 ? b : k <= 10 ? k + ' ' + c : k + ' ' + e);
  const interval = d > 1 ? num(d, 'يوم', 'يومين', 'أيام', 'يومًا') : hours ? num(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة') : num(min, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
  return (diff < 0 ? 'منذ ' : 'بعد ') + interval;
}
function mon(s = today()) { const d = asDate(s); return new Date(d.getFullYear(), d.getMonth(), 1, 12); }

let month = mon();
let screen = 'agenda';
let tabState = 'active';
let matKindFilter = 'all';
let gradeKindFilter = 'all';
let waGroupFilter = '';
let waCatFilter = 'all';
let waViewMode = 'chat';
let waChatSearch = '';
let waChatSearchOpen = false;
let waChatLoading = false;
let waAutoScrollPending = true;
const waExpandedMsgs = new Set();
let draftReminderRules = null;
let chosen = '';
let courseFilter = '';
let typeFilter = '';
let search = '';
let weekOnly = false;
let examsOnly = false;
let sort = ['time', 'subject', 'reverse'].includes(dbState.settings.sort) ? dbState.settings.sort : 'time';
let folded = new Set();
let compact = Boolean(dbState.settings.compact);
let showAllLate = false;
let focusSession = null;
let pickCourseColor = REF_PALETTE[0];
let pickCourseIcon = REF_ICONS[0];
let viewMode = 'list';
try {
  const savedMode = localStorage.getItem('msr.mobile.viewMode');
  if (savedMode === 'board' || savedMode === 'list') viewMode = savedMode;
} catch {}
let celebrateTimer = null;
let draggingTaskId = null;

function taskProgressPct(t) {
  if (isDone(t)) return 100;
  const reqs = Array.isArray(t?.requirements) ? t.requirements : [];
  if (reqs.length > 0) {
    return Math.round((100 * reqs.filter((r) => Boolean(r?.done)).length) / reqs.length);
  }
  return isInProgress(t) ? 50 : 0;
}

function greetingText() {
  const hr = new Date().getHours();
  if (hr < 12) return 'صباح الخير';
  if (hr < 18) return 'طاب مساؤك';
  return 'مساء الخير';
}

function celebrateBadge(title, subtitle = '') {
  const el = $('#celebrate');
  if (!el) return;
  clearTimeout(celebrateTimer);
  el.innerHTML =
    '<span class="cb-icon" aria-hidden="true">' + icon('check') + '</span>' +
    '<div class="cb-body"><strong></strong>' + (subtitle ? '<small><bdi></bdi></small>' : '') + '</div>' +
    '<button type="button" class="iconbtn cb-close" data-act="dismissCelebrate" aria-label="إغلاق">' + icon('close') + '</button>';
  el.querySelector('strong').textContent = String(title || '');
  if (subtitle) el.querySelector('bdi').textContent = String(subtitle);
  el.hidden = false;
  el.classList.add('show');
  celebrateTimer = setTimeout(() => {
    el.classList.remove('show');
    el.hidden = true;
  }, 4200);
}

function setTaskStatus(taskId, nextStatus) {
  if (!['todo', 'in_progress', 'done'].includes(nextStatus)) return;
  const target = byId(taskId);
  if (!target || isNonDeadline(target)) return;
  const curStatus = isDone(target) ? 'done' : isInProgress(target) ? 'in_progress' : 'todo';
  if (curStatus === nextStatus) return;
  target.status = nextStatus;
  target.completedAt = nextStatus === 'done' ? isoNow() : '';
  target.updatedAt = isoNow();
  if (nextStatus === 'done' && focusSession?.id === target.id) focusSession = null;
  saveLocalState(true);
  if (nextStatus === 'done') {
    playChime();
    celebrateBadge('أحسنت! تم إكمال المهمة', target.title);
  }
  render();
  toast(
    nextStatus === 'done'
      ? 'تم إكمال المهمة ✓ (جاري المزامنة)'
      : nextStatus === 'in_progress'
        ? 'تم نقل المهمة إلى قيد التنفيذ'
        : 'عادت المهمة إلى قيد الانتظار'
  );
}

const hasFilter = () => Boolean(chosen || courseFilter || typeFilter || search || weekOnly || examsOnly);
function matches(t) {
  if (courseFilter && t.courseId !== courseFilter) return false;
  if (typeFilter && t.type !== typeFilter) return false;
  if (examsOnly && t.type !== 'exam' && t.type !== 'quiz') return false;
  if (weekOnly) {
    const p = taskLocalParts(t);
    const nowMs = Date.now();
    if (!p.hasDate || p.ms < nowMs || p.ms > nowMs + 7 * 86400000) return false;
  }
  if (search) {
    const ci = getCourseIdentity(courseById(t.courseId));
    const reqTxt = (t.requirements || []).map((r) => (typeof r === 'string' ? r : r.text)).join(' ');
    const hay = [t.title, t.author || '', ci.full, t.notes, reqTxt, typeLabel(t.type)].join(' ').toLowerCase();
    if (!hay.includes(search.toLowerCase())) return false;
  }
  return true;
}
function clearAll() { chosen = ''; courseFilter = ''; typeFilter = ''; search = ''; weekOnly = false; examsOnly = false; folded.clear(); }

// =========================================================
// RENDERING (EXACT MASAR-UI + MOBILE COURSE STRIP + PWA BANNERS)
// =========================================================
const navItems = [
  ['agenda', 'الجدول'],
  ['calendar', 'التقويم'],
  ['materials', 'المحاضرات'],
  ['grades', 'الدرجات'],
  ['whatsapp', 'واتساب'],
  ['courses', 'المواد'],
  ['timer', 'التركيز'],
  ['setting', 'الإعدادات']
];
const viewTitles = { agenda: 'نظرة عامة', calendar: 'التقويم الشهري', materials: 'المحاضرات والشرح', grades: 'الدرجات والنتائج', whatsapp: 'جروبات واتساب' };
const mobileNav = new Set(['agenda', 'calendar', 'materials']);
const ib = (act, img, title, v = '') => '<button type="button" class="iconbtn" data-act="' + act + '" data-v="' + esc(v) + '" aria-label="' + esc(title) + '" title="' + esc(title) + '">' + icon(img) + '</button>';
const btn = (a, txt, ic = '', cl = 'control', v = '') => '<button type="button" data-act="' + a + '" data-v="' + esc(v) + '" class="' + cl + '">' + (ic ? icon(ic) : '') + txt + '</button>';
const circle = (pct, clr) => '<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="35" fill="none" stroke="#2a3042" stroke-width="6"/><circle class="strokevalue" cx="40" cy="40" r="35" fill="none" stroke="' + clr + '" stroke-width="6" stroke-linecap="round" pathLength="100" stroke-dasharray="' + pct + ' 100"/></svg>';
const waves = '<div class="waves" aria-hidden="true"><svg preserveAspectRatio="none" viewBox="0 0 330 134" fill="none">' + Array.from({ length: 31 }, (_, i) => '<path d="M-15 ' + (18 + i * 3.65) + ' C78 ' + (31 + i * 6.1) + ' 147 ' + (229 - i * 2.8) + ' 224 ' + (90 - i * 1.9) + ' S297 ' + (25 - i * 2) + ' 346 ' + (104 - i * 1.65) + '" stroke="#8794ff" stroke-width=".85" opacity=".32"/>').join('') + '</svg></div>';
const tile = (courseObj) => { const ci = getCourseIdentity(courseObj); return '<span aria-hidden="true" class="tile" style="--tint:' + ci.color + '">' + icon(ci.icon) + '</span>'; };

function remaining() { return focusSession ? (focusSession.end ? Math.max(0, Math.ceil((focusSession.end - Date.now()) / 1000)) : focusSession.left) : 0; }
function fmt(s) { return pad(Math.floor(s / 60)) + ':' + pad(s % 60); }

function nav() {
  const sem = activeSemester();
  const semInitial = (sem?.name || 'م').trim().charAt(0) || 'م';
  $('#rail').innerHTML =
    '<button class="brand" data-act="home" aria-label="مسار، الصفحة الرئيسية"><span class="brand-mark"><img src="masar.svg" alt=""></span><span>مسار<small>منظّم الدراسة</small></span></button>' +
    '<span class="rail-label">مساحة العمل</span>' +
    navItems.map(([k, s], i) =>
      (i === 5 ? '<span class="rail-label rail-divider">أدوات الدراسة</span>' : '') +
      '<button data-act="' + k + '" class="navitem ' + (mobileNav.has(k) ? 'nav-mobile ' : '') + (screen === k ? 'active' : '') + '" aria-label="' + s + '"' + (screen === k ? ' aria-current="page"' : '') + (!viewTitles[k] ? ' aria-haspopup="dialog"' : '') + '>' +
      icon(k) + '<span>' + (k === 'timer' && focusSession ? '<bdi id="ticknav" dir="ltr">' + fmt(remaining()) + '</bdi>' : s) + '</span></button>'
    ).join('') +
    '<button class="navitem nav-mobile nav-more ' + (!mobileNav.has(screen) ? 'active' : '') + '" data-act="more" aria-haspopup="dialog">' + icon('more') + '<span>المزيد</span></button>' +
    '<div class="railspace"></div>' +
    '<button class="rail-account" data-act="cloudSync" aria-label="حالة المزامنة" aria-haspopup="dialog"><span class="avatar">' + esc(semInitial) + '</span><span><strong><bdi>' + esc(sem?.name || 'الفصل الدراسي الحالي') + '</bdi></strong><small>' + (currentUser ? 'المزامنة السحابية' : 'العمل على هذا الجهاز') + '</small></span></button>';

  $('#heading').textContent = viewTitles[screen] || viewTitles.agenda;
  const addSpan = $('#add span');
  if (addSpan) {
    addSpan.textContent = screen === 'materials' ? 'إضافة شرح' : screen === 'grades' ? 'إضافة درجات' : 'إضافة مهمة';
    $('#add').setAttribute('aria-label', addSpan.textContent);
  }
  $('#today').innerHTML = icon('calendar') + fullDate(today(), true);
  const vp = $('#verPill');
  if (vp) vp.textContent = 'v' + APP_VERSION;
  $('#notifs').classList.toggle('unread', semesterTasks().filter((x) => !isDone(x) && !isMaterial(x) && !isGrade(x)).some((t) => { const p = taskLocalParts(t); return p.hasDate && p.day <= today(); }));
  document.body.classList.toggle('compact', compact);
  document.documentElement.classList.toggle('light', dbState.settings.theme === 'light');
  const metaTheme = $('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = dbState.settings.theme === 'light' ? '#f6f7fb' : '#0b0b12';
  refreshDashboardTimer();
}

const digitRows = [
  ['01110','11011','10001','10001','10001','11011','01110'],
  ['00100','01100','00100','00100','00100','00100','01110'],
  ['01110','10001','00001','00010','00100','01000','11111'],
  ['11110','00001','00001','01110','00001','00001','11110'],
  ['00010','00110','01010','10010','11111','00010','00010'],
  ['11111','10000','10000','11110','00001','10001','01110'],
  ['01110','10000','10000','11110','10001','10001','01110'],
  ['11111','00001','00010','00100','01000','01000','01000'],
  ['01110','10001','10001','01110','10001','10001','01110'],
  ['01110','10001','10001','01111','00001','00001','01110']
];

function dotDigits(value) {
  const chars = String(value).split('');
  const cells = chars.flatMap((ch, n) => {
    const rows = ch === ':' ? ['00000','00000','00100','00000','00100','00000','00000'] : (digitRows[Number(ch)] || digitRows[0]);
    return rows.flatMap((row, y) => Array.from(row, (on, x) =>
      '<circle class="' + (on === '1' ? 'dot-on' : 'dot-off') + '" cx="' + (2 + x * 4 + n * 24) + '" cy="' + (2 + y * 4) + '" r="1.48"/>'));
  });
  return '<svg aria-hidden="true" class="dot-digits" viewBox="0 0 ' + (chars.length * 24 - 4) + ' 28" style="--digit-width:' + (chars.length * 24 - 4) + 'px">' + cells.join('') + '</svg>';
}

function dotChart(values, labels, caption) {
  const peak = Math.max(4, ...values);
  return '<div class="dot-chart" role="img" aria-label="' + esc(caption + ': ' + labels.map((label, i) => label + ' ' + values[i]).join('، ')) + '">' +
    values.map((n) => '<span class="dot-column">' + [4, 3, 2, 1].map((row) =>
      '<i class="' + (row <= Math.ceil(n * 4 / peak) ? 'lit' : '') + '"></i>').join('') + '</span>').join('') + '</div>';
}

function refreshDashboardTimer() {
  const root = $('#focusReadout');
  if (!root) return;
  const value = fmt(focusSession ? remaining() : timerPresetMins * 60);
  if (root.dataset.value !== value) {
    root.dataset.value = value;
    root.innerHTML = '<span class="visual-label">' + value + '</span>' + dotDigits(value);
  }
  const stEl = $('#focusState');
  if (stEl) stEl.textContent = focusSession?.end ? 'جلسة جارية' : focusSession ? 'متوقف مؤقتًا' : 'جاهز للبدء';
  const mEl = $('#focusMeter');
  if (mEl) mEl.value = focusSession ? Math.max(0, focusSession.total - remaining()) / focusSession.total * 100 : 0;
}

function refreshDashboardClock() {
  const clockEl = $('#dashboardClock');
  if (!clockEl) return;
  const now = new Date();
  const value = pad(now.getHours()) + ':' + pad(now.getMinutes());
  if (clockEl.textContent !== value) {
    clockEl.textContent = value;
    clockEl.dateTime = value;
    const dEl = $('#dashboardDate');
    if (dEl) dEl.textContent = fullDate(dateKey(now));
  }
}

function dashboard() {
  const tasks = semesterDeliverables();
  const active = tasks.filter((t) => !isDone(t));
  const done = tasks.filter(isDone);
  const overdue = active.filter(late).length;
  const inProgCnt = active.filter(isInProgress).length;
  const pct = tasks.length ? Math.round((100 * done.length) / tasks.length) : 0;
  const priorityTask = upcomingTasks().find((t) => t.type === 'exam') || upcomingTasks()[0] || null;
  const pParts = priorityTask ? taskLocalParts(priorityTask) : null;
  const week = Array.from({ length: 7 }, (_, i) => dayAt(i));
  const history = Array.from({ length: 7 }, (_, i) => dayAt(i - 6));
  const due = week.map((day) => active.filter((t) => taskLocalParts(t).day === day).length);
  const completed = history.map((day) => done.filter((t) => t.completedAt && parseTs(t.completedAt) && dateKey(new Date(t.completedAt)) === day).length);
  const activeHint = overdue ? overdue + ' متأخرة' : inProgCnt ? inProgCnt + ' قيد التنفيذ' : 'لا توجد مهام متأخرة';
  const metrics = [
    { key:'active', icon:'agenda', name:'المهام النشطة', count:active.length, tone:'violet', hint:activeHint, note:'الـ 7 أيام الجاية', data:due, labels:week },
    { key:'done', icon:'check', name:'المهام المكتملة', count:done.length, tone:'mint', hint:tasks.length ? pct + '٪ من مهام الفصل' : 'لا توجد مهام بعد', note:'آخر 7 أيام', data:completed, labels:history }
  ];
  const heroHeading = priorityTask ? esc(priorityTask.title) : 'ركّز على اللي جاي.';
  const heroSub = priorityTask
    ? typeLabel(priorityTask.type) + ' • ' + esc(getCourseIdentity(courseById(priorityTask.courseId)).name) + (pParts?.hasDate ? ' • ' + diffWords(priorityTask) : '')
    : 'مواعيدك، مهامك، ووقت تركيزك في مساحة واحدة.';
  return '<div class="planner-hero"><div class="hero-copy">' +
    '<div class="hero-top-row"><div class="hero-tag"><i></i><bdi>' + esc(activeSemester()?.name || 'الفصل الدراسي الحالي') + '</bdi></div>' +
    '<span class="hero-greet">' + greetingText() + '</span></div>' +
    (priorityTask ? '<div class="hero-eyebrow">' + icon('bolt') + 'الأولوية القادمة</div>' : '') +
    '<h2>' + heroHeading + '</h2><p>' + heroSub + '</p>' +
    '<div class="hero-progress" role="progressbar" aria-label="تقدّم الفصل الدراسي" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100">' +
    '<div class="hero-progress-bar"><span class="hero-progress-fill" style="width:' + pct + '%"></span></div>' +
    '<span class="hero-progress-txt"><bdi dir="ltr">' + pct + '%</bdi> مكتمل (' + done.length + ' من ' + tasks.length + ')</span>' +
    (priorityTask && pParts?.hasDate ? '<span class="hero-milestone">' + icon('calendar') + esc(fullDate(pParts.day)) + '</span>' : '') +
    '</div>' +
    '<div class="hero-actions">' +
    btn('new', 'مهمة جديدة', 'plus', 'hero-primary') +
    (priorityTask ? btn('detail', 'تفاصيل الأولوية', 'eye', 'hero-secondary', priorityTask.id) : '') +
    btn('calendar', 'التقويم', 'calendar', 'hero-secondary') +
    '</div></div>' +
    '<div class="hero-clock"><time id="dashboardClock" dir="ltr"></time><span id="dashboardDate"></span></div></div>' +
    '<div class="metrics">' + metrics.map((m) =>
      '<article class="metric ' + m.tone + '"><div class="metric-head"><h3>' + btn('dashboardTab', '<span>' + m.name + '</span><span class="metric-icon">' + icon(m.icon) + '</span>', '', 'metric-open', m.key) + '</h3></div>' +
      '<div class="metric-center"><strong><span class="visual-label">' + m.count + '</span>' + dotDigits(m.count) + '</strong>' + dotChart(m.data, m.labels.map((d) => fullDate(d)), m.note) + '</div>' +
      '<div class="metric-foot"><span>' + m.hint + '</span><span>' + m.note + '</span></div></article>'
    ).join('') +
    '<article class="metric focus-metric"><div class="metric-head"><h3>مؤقّت التركيز</h3><span class="metric-icon">' + icon('timer') + '</span></div>' +
    '<div class="metric-center"><strong id="focusReadout"></strong>' + btn('timer', '<span class="visual-label">فتح مؤقت التركيز</span>', 'play', 'focus-launch') + '</div>' +
    '<div class="metric-foot"><span id="focusState"></span><progress id="focusMeter" max="100" value="0" aria-label="تقدّم جلسة التركيز"></progress></div></article></div>';
}

function quickAccess() {
  return '<section class="quick-access surface"><h2>وصول سريع</h2><div class="quick-grid">' +
    [['materials', 'المحاضرات', 'violet'], ['grades', 'الدرجات', 'mint'], ['courses', 'المواد', 'blue'], ['whatsapp', 'واتساب', 'blue']].map(([act, label, tone]) =>
      btn(act, '<span class="shortcut-icon ' + tone + '">' + icon(act) + '</span><span>' + label + '</span>', '', 'shortcut')
    ).join('') + '</div></section>';
}

function mobileCourseBar() {
  const courses = semesterCourses();
  if (!courses.length) return '';
  return '<div class="mobile-course-bar">' +
    '<button class="mcourse-pill ' + (!courseFilter ? 'active' : '') + '" data-act="course" data-v="">الكل</button>' +
    courses.map((c) => {
      const ci = getCourseIdentity(c);
      return '<button class="mcourse-pill ' + (courseFilter === c.id ? 'active' : '') + '" data-act="course" data-v="' + esc(c.id) + '" style="--tint:' + ci.color + '"><i></i><bdi>' + esc(ci.alias) + '</bdi></button>';
    }).join('') + '</div>';
}

function topBanners(includeCountdown = true) {
  let out = '';
  if (deferredInstallPrompt) {
    out += '<div class="install-banner"><div><strong>ثبّت «مسار» كتطبيق على شاشة الموبايل</strong></div>' +
      btn('installPwa', 'تثبيت الآن', 'download', 'primary') + '</div>';
  }
  if (('Notification' in window) && Notification.permission === 'default') {
    out += '<div class="cloud-banner"><div><strong>فعّل إشعارات المواعيد</strong>' +
      '<p>عشان توصلك تنبيهات الامتحانات والتسليمات في شريط الإشعارات بصوت واهتزاز.</p></div>' +
      btn('enableNotifs', 'تفعيل الآن', 'bell', 'primary') + '</div>';
  }
  if (!currentUser && navigator.onLine) {
    out += '<div class="cloud-banner"><div><strong>' + (fbConfig ? 'سجّل الدخول لمزامنة بياناتك' : 'استخدم مسار على أكتر من جهاز') + '</strong>' +
      '<p>' + (fbConfig ? 'سجّل الدخول بحساب جوجل لمزامنة المهام والمحاضرات والدرجات.' : 'بياناتك محفوظة في المتصفح ده. تقدر تربط أجهزتك لو عايز تزامنها.') + '</p></div>' +
      (fbConfig ? btn('googleLogin', 'تسجيل الدخول بجوجل', 'bolt', 'primary') : btn('cloudSync', 'إعداد الربط', 'setting', 'primary')) + '</div>';
  }
  if (includeCountdown) out += finalsCountdownHTML();
  return out;
}

function finalsCountdownHTML() {
  const finalsExams = semesterDeliverables()
    .filter((t) => !isDone(t) && t.type === 'exam' && taskLocalParts(t).hasDate && taskLocalParts(t).day >= today())
    .sort(byTime)
    .slice(0, 5);
  if (!finalsExams.length) return '';
  const todayMs = asDate(today()).getTime();
  return '<div class="panel finals-countdown" style="margin-bottom:10px"><strong style="font-size:.86rem">العد التنازلي للفاينال (' + finalsExams.length + ')</strong>' +
    '<div class="finals-grid">' + finalsExams.map((t) => {
      const p = taskLocalParts(t), ci = getCourseIdentity(courseById(t.courseId));
      const dLeft = Math.max(0, Math.round((asDate(p.day).getTime() - todayMs) / 86400000));
      const lbl = dLeft === 0 ? 'اليوم!' : dLeft === 1 ? 'غداً' : 'بعد ' + dLeft + ' ي';
      return '<button type="button" class="finals-chip" style="--tint:' + ci.color + '" data-act="detail" data-v="' + esc(t.id) + '"><span class="finals-days">' + esc(lbl) + '</span><bdi>' + esc(ci.alias) + '</bdi><small>' + fullDate(p.day) + '</small></button>';
    }).join('') + '</div></div>';
}

function cal(big = false) {
  const y = month.getFullYear(), m = month.getMonth();
  const offset = (month.getDay() + 1) % 7, numDays = new Date(y, m + 1, 0).getDate();
  let a = '<div class="between calupper"><h2>' + months[m] + ' <bdi>' + y + '</bdi></h2><div class="monthBtns">' +
    (y !== mon().getFullYear() || m !== mon().getMonth() || big ? btn('now', 'اليوم', '', 'link') : '') +
    ib('prev', 'right', 'الشهر السابق') + ib('next', 'left', 'الشهر التالي') + '</div></div>';
  a += '<div class="minigrid ' + (big ? 'big' : '') + '">' + [6, 0, 1, 2, 3, 4, 5].map((d, i) => '<div class="weekday">' + (big ? days[d] : ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'][i]) + '</div>').join('');
  const all = semesterDeliverables().filter((t) => (tabState === 'done' ? isDone(t) : !isDone(t)) && matches(t)).sort(byTime);
  for (let i = 0; i < Math.ceil((offset + numDays) / 7) * 7; i++) {
    const day = dayAt(i - offset, month), d = asDate(day);
    const ts = all.filter((t) => taskLocalParts(t).day === day);
    const colors = [...new Set(ts.map((t) => getCourseIdentity(courseById(t.courseId)).color))];
    a += '<button class="miniday ' + (day === today() ? 'current ' : '') + (day === chosen ? 'picked ' : '') + (d.getMonth() !== m ? 'other' : '') +
      '" data-act="day" data-v="' + day + '" aria-label="' + fullDate(day, true) + (ts.length ? '، عدد المهام: ' + ts.length : '') + '" aria-pressed="' + (day === chosen) + '"' + (day === today() ? ' aria-current="date"' : '') + '><span>' + d.getDate() + '</span>' +
      (big ? ts.slice(0, 2).map((t) => { const ci = getCourseIdentity(courseById(t.courseId)); const p = taskLocalParts(t); return '<span class="calitem"><bdi style="--tint:' + ci.color + '">' + esc(ci.alias) + '</bdi><span>' + (p.hasDate ? timeStr(p.time) : '') + '</span></span>'; }).join('') : '') +
      '<span class="dots">' + colors.slice(0, 3).map((c) => '<i style="--tint:' + c + '"></i>').join('') + '</span></button>';
  }
  return a + '</div>';
}

function quickToolsHTML() {
  const tools = [
    ['new', 'plus', 'مهمة جديدة', 'qt-violet'],
    ['calendar', 'calendar', 'التقويم', 'qt-blue'],
    ['materials', 'materials', 'المحاضرات', 'qt-mint'],
    ['grades', 'grades', 'الدرجات', 'qt-amber'],
    ['timer', 'timer', 'التركيز', 'qt-rose'],
    ['cloudSync', 'bolt', 'المزامنة', 'qt-sky']
  ];
  return '<div class="between" style="margin-bottom:10px"><h2>أدوات سريعة</h2></div>' +
    '<div class="quick-tools-grid">' + tools.map(([act, ic, label, tone]) =>
      '<button type="button" class="qtool ' + tone + '" data-act="' + act + '">' +
      '<span class="qtool-ic">' + icon(ic) + '</span><span>' + label + '</span></button>'
    ).join('') + '</div>';
}

function upcomingDeadlinesHTML() {
  const items = upcomingTasks().slice(0, 4);
  const head = '<div class="between" style="margin-bottom:10px"><h2>المواعيد القادمة</h2>' +
    btn('calendar', 'التقويم', '', 'link') + '</div>';
  if (!items.length) {
    return head + '<p class="quiet" style="font-size:.84rem">لا توجد مواعيد قادمة مجدولة حالياً.</p>';
  }
  return head + '<div class="upcoming-list">' + items.map((t) => {
    const p = taskLocalParts(t);
    const d = asDate(p.day);
    const ci = getCourseIdentity(courseById(t.courseId));
    return '<button type="button" class="upcoming-row" style="--tint:' + ci.color + '" data-act="detail" data-v="' + esc(t.id) + '">' +
      '<span class="date-chip"><strong>' + pad(d.getDate()) + '</strong><small>' + months[d.getMonth()] + '</small></span>' +
      '<span class="upcoming-info"><strong><bdi>' + esc(t.title) + '</bdi></strong>' +
      '<small><bdi>' + esc(ci.alias) + '</bdi> · ' + timeStr(p.time) + '</small></span></button>';
  }).join('') + '</div>';
}

function aside() {
  const tasks = semesterDeliverables();
  const done = tasks.filter(isDone).length;
  const pct = tasks.length ? Math.round((100 * done) / tasks.length) : 0;
  const hideCal = screen === 'materials' || screen === 'grades' || screen === 'whatsapp';
  const qt = $('#quickTools');
  if (qt) {
    qt.hidden = false;
    qt.innerHTML = quickToolsHTML();
  }
  const up = $('#upcoming');
  if (up) {
    up.hidden = hideCal;
    if (!up.hidden) up.innerHTML = upcomingDeadlinesHTML();
  }
  $('#mini').hidden = screen === 'calendar' || hideCal;
  if (!$('#mini').hidden) $('#mini').innerHTML = '<div class="side-caption">' + icon('calendar') + '<span>التقويم</span></div>' + cal();
  $('#progress').hidden = hideCal;
  if (!$('#progress').hidden) {
    $('#progress').innerHTML = '<div class="ring">' + circle(pct, 'var(--accent)') + '<bdi dir="ltr">' + pct + '%</bdi></div><div><h2>تقدّمك الدراسي</h2><p>' + (tasks.length ? 'أنجزت ' + done + ' من ' + tasks.length + ' مهمة' : 'تابع تقدّمك بعد إضافة المهام.') + '</p></div>';
  }
  const courses = semesterCourses();
  const isSpecial = screen === 'materials' || screen === 'grades';
  const pool = screen === 'materials' ? semesterMaterials() : screen === 'grades' ? semesterGrades() : semesterDeliverables();
  $('#courses').innerHTML = '<div class="between"><h2>المواد الدراسية</h2><div style="display:flex;gap:10px">' +
    (courseFilter ? btn('course', 'الكل', '', 'link', '') : '') + btn('courses', 'إدارة', '', 'link') + '</div></div>' +
    (courses.length ? courses.map((c) => {
      const ci = getCourseIdentity(c);
      const cAll = pool.filter((t) => t.courseId === c.id);
      const cDone = isSpecial ? 0 : cAll.filter(isDone).length;
      const cnt = isSpecial ? cAll.length : cAll.filter((t) => isDone(t) === (tabState === 'done')).length;
      const cpct = !isSpecial && cAll.length ? Math.round((100 * cDone) / cAll.length) : 0;
      const wlBar = !isSpecial
        ? '<span class="course-wl" aria-hidden="true"><span class="course-wl-bar"><i class="course-wl-fill" style="width:' + cpct + '%;background:' + ci.color + '"></i></span><small>' + cDone + '/' + cAll.length + '</small></span>'
        : '';
      return '<button class="course ' + (courseFilter === c.id ? 'active' : '') + '" data-act="course" data-v="' + esc(c.id) + '" aria-pressed="' + (courseFilter === c.id) + '">' +
        '<span class="course-main"><i class="dot" style="--tint:' + ci.color + '"></i><bdi>' + esc(c.name) + '</bdi><span class="count">' + cnt + '</span></span>' +
        wlBar + '</button>';
    }).join('') : '<p class="quiet">أضف موادك لتنظيم المهام والمحاضرات.</p>');
}

function dateStripHTML() {
  const y = month.getFullYear();
  const m = month.getMonth();
  const numDays = new Date(y, m + 1, 0).getDate();
  const all = semesterDeliverables().filter((t) => matches(t) && (viewMode === 'board' || (tabState === 'done' ? isDone(t) : !isDone(t))));
  const shortDays = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
  const monthBtns = months.map((lbl, idx) =>
    '<button type="button" class="month-btn ' + (idx === m ? 'active' : '') + '" data-act="pickMonth" data-v="' + idx + '" aria-pressed="' + (idx === m) + '">' + lbl + '</button>'
  ).join('');
  const dayBtns = Array.from({ length: numDays }, (_, idx) => {
    const dayStr = y + '-' + pad(m + 1) + '-' + pad(idx + 1);
    const d = asDate(dayStr);
    const ts = all.filter((t) => taskLocalParts(t).day === dayStr);
    const colors = [...new Set(ts.map((t) => getCourseIdentity(courseById(t.courseId)).color))];
    return '<button type="button" class="day-pill ' + (dayStr === today() ? 'today ' : '') + (dayStr === chosen ? 'picked' : '') +
      '" data-act="day" data-v="' + dayStr + '" aria-pressed="' + (dayStr === chosen) + '" aria-label="' + fullDate(dayStr, true) + (ts.length ? ' (' + ts.length + ')' : '') + '">' +
      '<span>' + shortDays[d.getDay()] + '</span><strong>' + pad(idx + 1) + '</strong>' +
      '<span class="day-dots">' + colors.slice(0, 3).map((c) => '<i style="--tint:' + c + '"></i>').join('') + '</span></button>';
  }).join('');
  return '<div class="date-strip-wrap">' +
    '<div class="month-strip-row"><div class="month-strip" role="group" aria-label="اختيار الشهر">' + monthBtns + '</div>' +
    '<span class="month-year-pill" dir="ltr">' + y + '</span>' +
    (chosen ? btn('clear', 'كل الأيام', 'close', 'control day-clear-btn', 'day') : '') + '</div>' +
    '<div class="day-strip" role="group" aria-label="أيام الشهر">' + dayBtns + '</div></div>';
}

function locationPillHTML(t) {
  const loc = String(t?.location || '').trim();
  const seat = String(t?.seatNumber || '').trim();
  if (!loc && !seat) return '';
  const codeMatch = loc.match(/\b([A-Za-z]-\d-[A-Za-z0-9]+)\b/);
  const shortLoc = codeMatch ? codeMatch[1] : (loc.length > 26 ? loc.slice(0, 26) + '…' : loc);
  const parts = [];
  if (shortLoc) parts.push(shortLoc);
  if (seat) parts.push('مقعد ' + seat);
  return '<span class="loc-pill" title="' + esc([loc, seat ? 'رقم المقعد: ' + seat : ''].filter(Boolean).join(' — ')) + '"><bdi>' + esc(parts.join(' · ')) + '</bdi></span>';
}

function kanbanCardHTML(t) {
  const cObj = courseById(t.courseId);
  const ci = getCourseIdentity(cObj);
  const p = taskLocalParts(t);
  const pct = taskProgressPct(t);
  const reqCount = (t.requirements || []).length;
  const showBar = isInProgress(t) || reqCount > 0;
  const status = isDone(t) ? 'done' : isInProgress(t) ? 'in_progress' : 'todo';
  const moves = status === 'todo'
    ? [['in_progress', 'بدء'], ['done', 'إكمال']]
    : status === 'in_progress'
      ? [['todo', 'انتظار'], ['done', 'إكمال']]
      : [['todo', 'إعادة فتح']];
  return '<article class="kanban-card ' + (late(t) ? 'is-late' : '') + '" draggable="true" data-task-id="' + esc(t.id) + '" style="--tint:' + ci.color + '">' +
    '<div class="k-top"><span class="k-chip"><bdi>' + esc(ci.alias) + '</bdi></span>' +
    '<span class="k-type">' + typeLabel(t.type) + '</span></div>' +
    '<button type="button" class="k-title" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(t.title) + '</bdi></button>' +
    locationPillHTML(t) +
    (showBar ? '<div class="k-progress"><div><small>التقدّم</small><small dir="ltr">' + pct + '%</small></div><span class="k-bar"><i style="width:' + pct + '%"></i></span></div>' : '') +
    '<div class="k-foot"><span class="k-due">' + icon(p.hasDate ? 'calendar' : 'clock') +
    (p.hasDate ? esc(fullDate(p.day)) : 'بدون موعد') + '</span>' +
    '<div class="k-acts">' + moves.map(([st, lbl]) =>
      '<button type="button" class="k-mini-btn" data-act="setStatus" data-v="' + esc(t.id + '|' + st) + '">' + lbl + '</button>'
    ).join('') + '</div></div></article>';
}

function kanbanBoardHTML(tasks) {
  const cols = [
    ['todo', 'قيد الانتظار', tasks.filter((t) => !isDone(t) && !isInProgress(t)), 'dot-todo'],
    ['in_progress', 'قيد التنفيذ', tasks.filter((t) => isInProgress(t)), 'dot-prog'],
    ['done', 'مكتملة', tasks.filter((t) => isDone(t)), 'dot-done']
  ];
  return '<div class="kanban-grid" role="region" aria-label="لوحة المهام">' + cols.map(([st, label, list, dotCls]) =>
    '<section class="kanban-col" data-drop-status="' + st + '" aria-label="' + label + '">' +
    '<div class="kanban-col-head"><h3><i class="k-dot ' + dotCls + '"></i>' + label + '<span class="count">' + list.length + '</span></h3>' +
    (st === 'todo' ? ib('new', 'plus', 'إضافة مهمة') : '') + '</div>' +
    '<div class="kanban-list">' +
    (list.length ? list.map(kanbanCardHTML).join('') : '<div class="kanban-empty">اسحب مهمة إلى هنا أو أضف جديدة</div>') +
    '</div></section>'
  ).join('') + '</div>';
}

function taskHTML(t, highId) {
  const cObj = courseById(t.courseId), ci = getCourseIdentity(cObj);
  const high = highId === t.id, good = isDone(t), p = taskLocalParts(t);
  const attCount = (t.attachments || []).length, sender = String(t.author || '').trim();
  const headingText = t.title || ci.name;
  const sub = '<div class="metadata">' +
    (isInProgress(t) ? '<span class="status-pill in-progress">قيد التنفيذ</span><i class="sep"></i>' : '') +
    (sender ? '<bdi class="subname">' + esc(sender) + '</bdi><i class="sep"></i>' : '') +
    (!courseFilter && sort !== 'subject' ? '<bdi class="subname">' + esc(ci.name) + '</bdi><i class="sep"></i>' : '') +
    '<span>' + typeLabel(t.type) + '</span>' +
    (locationPillHTML(t) ? '<i class="sep"></i>' + locationPillHTML(t) : '') +
    (attCount ? '<i class="sep"></i><span class="files">' + icon('clip') + attCount + '</span>' : '') + '</div>';
  const pvAtt = (t.attachments || []).find((a) => buildMobilePreview(a));
  const pvBtn = pvAtt ? btn('previewModal', 'معاينة', 'eye', 'preview-btn task-pv-btn', t.id + '|' + pvAtt.id) : '';
  const start = high ? btn('focus', 'ابدأ الآن', 'play', 'primary start', t.id) : '';
  const progBtn = !good ? '<button type="button" class="k-mini-btn" data-act="setStatus" data-v="' + esc(t.id + '|' + (isInProgress(t) ? 'todo' : 'in_progress')) + '" title="' + (isInProgress(t) ? 'إرجاع للانتظار' : 'نقل لقيد التنفيذ') + '">' + (isInProgress(t) ? 'إرجاع' : 'بدء') + '</button>' : '';
  const doneBtn = '<button class="donebox ' + (good ? 'yes' : '') + '" data-act="done" data-v="' + esc(t.id) + '" aria-label="حالة إكمال المهمة" aria-pressed="' + good + '"><span>' + icon('check') + '</span></button>';
  const dt = p.hasDate && (sort === 'subject' || late(t)) ? '<span class="exact">' + asDate(p.day).getDate() + ' ' + months[asDate(p.day).getMonth()] + '</span>' : '';
  const timeCol = p.hasDate
    ? '<time class="time">' + dt + clock(p.time) + '<span class="relative">' + diffWords(t) + '</span></time>'
    : '<time class="time"><span class="exact">بدون موعد</span><span class="relative">غير محدد</span></time>';
  return '<article class="entry ' + (high ? 'isnext ' : '') + (late(t) ? 'late ' : '') + (good ? 'finished ' : '') + (isInProgress(t) ? 'inprog' : '') + '" data-id="' + esc(t.id) + '" style="--tint:' + ci.color + '">' +
    timeCol + '<div class="axis"><span class="pin"></span></div><div class="task">' + (high ? waves : '') + tile(cObj) +
    '<div class="info">' + (high ? '<div class="tasktop">' + icon('bolt') + 'الموعد الأقرب</div>' : '') +
    '<button class="open-task" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(headingText) + '</bdi></button>' + sub +
    '</div><div class="cardaction">' + progBtn + pvBtn + start + doneBtn + '</div></div></article>';
}

function materialCardHTML(t, badgeOverride = '') {
  const cObj = courseById(t.courseId), ci = getCourseIdentity(cObj);
  const sender = String(t.author || '').trim(), folder = extractFolderName(t);
  const badge = badgeOverride || materialKindLabel(t), atts = t.attachments || [];
  const filePills = atts.length ? '<div class="mat-files">' + atts.map((a) => {
    const pv = buildMobilePreview(a);
    const pvBtn = (isGrade(t) || pv) ? '<button type="button" class="preview-btn" data-act="previewModal" data-v="' + esc(t.id + '|' + a.id) + '">' + icon('eye') + 'معاينة</button>' : '';
    if (a.localFileId) {
      return pvBtn + '<button type="button" class="mat-file-pill" data-act="openCloudFile" data-v="' + esc(a.localFileId + '|' + a.name) + '">' + icon('download') + '<bdi>' + esc(a.name) + '</bdi></button>';
    }
    const href = safeHttpUrl(a.originalUrl) || (t.sourceType === 'teams' ? 'https://teams.microsoft.com' : '');
    const isDl = Boolean(a.originalUrl && /download\.aspx|sharepoint\.com/i.test(a.originalUrl));
    const linkPill = href
      ? '<a class="mat-file-pill" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + icon(isDl ? 'download' : 'clip') + '<bdi>' + esc(a.name) + '</bdi></a>'
      : '<span class="mat-file-pill">' + icon('clip') + '<bdi>' + esc(a.name) + '</bdi></span>';
    return pvBtn + linkPill;
  }).join('') + '</div>' : '';
  const isMat = isMaterial(t), revDone = Boolean(t.reviewed);
  const revBtn = isMat
    ? '<button type="button" class="rev-toggle ' + (revDone ? 'done' : '') + '" data-act="toggleReviewed" data-v="' + esc(t.id) + '">' + icon(revDone ? 'check' : 'eye') + (revDone ? 'تمت' : 'مراجعة') + '</button>'
    : '';
  return '<article class="mat-card' + (revDone && isMat ? ' is-reviewed' : '') + '" data-id="' + esc(t.id) + '" style="--tint:' + ci.color + '">' + tile(cObj) +
    '<div class="mat-body"><div class="mat-head"><button class="open-task" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(t.title) + '</bdi></button>' + revBtn + '<span class="mat-badge">' + esc(badge) + '</span>' +
    (folder && folder !== 'General' ? '<span class="folder-pill">مجلد: ' + esc(folder) + '</span>' : '') + '</div>' +
    '<div class="metadata">' + (sender ? '<bdi class="subname">' + esc(sender) + '</bdi>' : '') +
    (!courseFilter ? (sender ? '<i class="sep"></i>' : '') + '<span class="mat-course-tag"><bdi>' + esc(ci.name) + '</bdi></span>' : '') + '</div>' + filePills + '</div></article>';
}

function toolbar() {
  const tasks = semesterDeliverables();
  const showMarkAll = viewMode === 'board' || tabState === 'active';
  const visibleActive = showMarkAll
    ? tasks.filter((t) => !isDone(t) && matches(t) && (!chosen || taskLocalParts(t).day === chosen))
    : [];
  const chip = (v, txt) => btn('clear', '<bdi>' + esc(txt) + '</bdi>' + icon('close'), '', 'filter', v);
  const chipsHtml = hasFilter() ? '<div class="filters">' +
    (chosen ? chip('day', fullDate(chosen)) : '') + (courseFilter ? chip('course', courseById(courseFilter)?.name || 'مادة') : '') +
    (typeFilter ? chip('type', typeLabel(typeFilter)) : '') + (examsOnly ? chip('examsOnly', 'امتحانات وكويزات') : '') +
    (weekOnly ? chip('weekOnly', 'خلال 7 أيام') : '') + (search ? chip('search', search) : '') + btn('clear', 'مسح الكل', '', 'link', 'all') + '</div>' : '';
  const tabsHtml = viewMode === 'board'
    ? '<div class="board-meta"><strong>لوحة المهام</strong><span class="count">' + tasks.filter((t) => matches(t) && (!chosen || taskLocalParts(t).day === chosen)).length + '</span></div>'
    : '<div class="tabs">' +
      [['active', 'المهام النشطة'], ['done', 'المكتملة']].map(([key, title]) =>
        '<button data-act="tab" data-v="' + key + '" aria-pressed="' + (tabState === key) + '" class="tab ' + (tabState === key ? 'active' : '') + '">' + title + '<span class="count">' + tasks.filter((t) => (key === 'done') === isDone(t)).length + '</span></button>'
      ).join('') + '</div>';
  const switchHtml =
    '<div class="view-switch" role="group" aria-label="طريقة عرض المهام">' +
    '<button type="button" class="' + (viewMode === 'list' ? 'active' : '') + '" data-act="viewMode" data-v="list" aria-pressed="' + (viewMode === 'list') + '">' + icon('agenda') + '<span>قائمة</span></button>' +
    '<button type="button" class="' + (viewMode === 'board' ? 'active' : '') + '" data-act="viewMode" data-v="board" aria-pressed="' + (viewMode === 'board') + '">' + icon('chart') + '<span>بورد</span></button></div>';
  return '<div class="agenda-heading between"><div><h2>جدول المهام</h2><p>تابع تسليماتك ومواعيدك في قائمة زمنية أو لوحة Kanban تفاعلية.</p></div>' +
    '<div class="agenda-head-acts">' +
    (visibleActive.length ? btn('markAllDone', 'إكمال المعروض (' + visibleActive.length + ')', 'check', 'control mark-all-btn') : '') +
    switchHtml + '</div></div>' + mobileCourseBar() + '<div class="tabbar">' + tabsHtml + '<div class="options">' +
    (viewMode === 'list' ? '<button class="control" data-act="sort" aria-label="ترتيب المهام">' + icon('sort') + '<span>' + ({ time: 'حسب الوقت', subject: 'حسب المادة', reverse: 'الأبعد أولًا' })[sort] + '</span>' + icon('down', 'tiny') + '</button>' : '') +
    '<button type="button" class="control" data-act="imageOcr" aria-label="مسح صورة">' + icon('camera') + '<span>مسح صورة</span></button>' +
    '<button data-act="filter" aria-label="تصفية المهام" class="control ' + (hasFilter() ? 'on' : '') + '">' + icon('filter') + '<span>تصفية</span></button></div></div>' + chipsHtml;
}

function agenda() {
  let html = dateStripHTML() + (tabState === 'active' ? finalsCountdownHTML() : '') + toolbar();
  if (viewMode === 'board') {
    const boardTasks = semesterDeliverables()
      .filter((t) => matches(t) && (!chosen || taskLocalParts(t).day === chosen))
      .sort(byTime);
    return html + kanbanBoardHTML(boardTasks);
  }
  let ts = semesterDeliverables().filter((t) => matches(t) && isDone(t) === (tabState === 'done') && (!chosen || taskLocalParts(t).day === chosen)).sort(byTime);
  if (sort === 'reverse' || (tabState === 'done' && sort === 'time')) ts.reverse();
  if (!ts.length) {
    const filtered = hasFilter(), completed = tabState === 'done';
    return html + '<div class="empty agenda-empty"><span class="empty-emblem">' + icon(filtered ? 'search' : completed ? 'check' : 'agenda') + '</span><div><h3>' +
      (filtered ? 'لا توجد مهام مطابقة' : completed ? 'لا توجد مهام مكتملة بعد' : 'جدولك لسه فاضي') + '</h3><p>' +
      (filtered ? 'جرّب إزالة الفلاتر لعرض مهام أخرى.' : completed ? 'لما تكمّل مهمة، هتظهر هنا.' : 'أضف أول مهمة أو موعد امتحان عشان تبدأ ترتّب أسبوعك.') + '</p></div>' +
      (filtered ? btn('clear', 'إزالة الفلاتر', '', 'control', 'all') : completed ? btn('tab', 'عرض المهام النشطة', '', 'control', 'active') : btn('new', 'أضف أول مهمة', 'plus', 'primary')) + '</div>';
  }
  const tsIds = new Set(ts.map((x) => x.id));
  const highId = upcomingTasks().find((t) => tsIds.has(t.id))?.id || null;
  let groups = new Map();
  for (const t of ts) {
    const p = taskLocalParts(t);
    const k = sort === 'subject' ? 's:' + (t.courseId || '_general') : !p.hasDate ? 'undated' : late(t) ? 'late' : p.day;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  if (sort === 'subject') {
    groups = new Map([...groups].sort(([a], [b]) => getCourseIdentity(courseById(a.slice(2))).name.localeCompare(getCourseIdentity(courseById(b.slice(2))).name, 'ar')));
  } else if (groups.has('undated')) {
    const und = groups.get('undated'); groups.delete('undated'); groups.set('undated', und);
  }
  for (const [k, g] of groups) {
    const isLate = k === 'late', isUnd = k === 'undated', bySub = k.startsWith('s:'), isNow = k === today(), tom = k === dayAt(1), open = !folded.has(k);
    const title = isLate ? icon('alert') + 'متأخرة' : isUnd ? 'بدون موعد' : bySub ? '<bdi>' + esc(getCourseIdentity(courseById(k.slice(2))).name) + '</bdi>' : isNow ? 'اليوم' : tom ? 'غدًا' : fullDate(k, asDate(k).getFullYear() !== new Date().getFullYear());
    const collapseOld = isLate && g.length > 1 && !chosen && sort === 'time' && !showAllLate;
    const display = collapseOld ? g.slice(-1) : g;
    html += '<section class="group ' + (isLate ? 'late' : '') + '"><h2><button class="secttitle" data-act="fold" data-v="' + esc(k) + '" aria-expanded="' + open + '"><span class="daytitle">' + title + '</span>' +
      (isNow || tom ? '<span class="daylabel">' + fullDate(k) + '</span>' : '') + '<span class="count">' + g.length + '</span><span class="dayrule"></span>' + icon('down', 'fold') + '</button></h2>' +
      (open ? '<div class="tasks">' + display.map((t) => taskHTML(t, highId)).join('') + '</div>' + (isLate && g.length > 1 && !chosen && sort === 'time' ? btn('expandLate', showAllLate ? 'إظهار آخر موعد فقط' : 'عرض كل المتأخرات (' + g.length + ')', '', 'link morelate') : '') : '') + '</section>';
  }
  return html;
}

function specialListView(kind) {
  const isGrd = kind === 'grades';
  const pool = (isGrd ? semesterGrades() : semesterMaterials()).filter((t) => (!courseFilter || t.courseId === courseFilter) && (!search || matches(t)));
  const tabsMeta = isGrd ? GRADE_KINDS : MATERIAL_KINDS;
  const activeFilter = isGrd ? gradeKindFilter : matKindFilter;
  const actName = isGrd ? 'gradeKind' : 'matKind';
  const kindFn = isGrd ? gradeKind : materialKind;
  const badgeFn = isGrd ? gradeKindLabel : materialKindLabel;
  const cgEntries = Array.isArray(dbState.courseGrades) ? dbState.courseGrades : [];
  const cgShown = cgEntries.filter((g) => !courseFilter || g.courseId === courseFilter);
  const cgSummary = isGrd && cgShown.length
    ? '<div class="panel" style="margin-bottom:10px;font-size:.82rem"><strong>ملخص درجات أعمال السنة (' + cgShown.length + ')</strong><div class="cg-items" style="margin-top:6px">' +
      cgShown.slice(0, 12).map((g) => '<span class="cg-item"><bdi>' + esc(g.title) + ': ' + esc(g.earned) + '/' + esc(g.max) + '</bdi></span>').join('') +
      '</div></div>'
    : '';
  const revBar = !isGrd && pool.length
    ? '<div class="panel rev-progress"><div class="between"><span>تقدّم المراجعة</span><strong>' + pool.filter((x) => x.reviewed).length + ' / ' + pool.length + '</strong></div></div>'
    : '';
  const tabsBar = topBanners() + mobileCourseBar() + cgSummary + revBar + '<div class="tabbar"><div class="tabs">' +
    tabsMeta.map((mk) => {
      const cnt = mk.key === 'all' ? pool.length : pool.filter((t) => kindFn(t) === mk.key).length;
      return '<button data-act="' + actName + '" data-v="' + mk.key + '" class="tab ' + (activeFilter === mk.key ? 'active' : '') + '">' + mk.label + '<span class="count">' + cnt + '</span></button>';
    }).join('') + '</div></div>';
  const shown = activeFilter === 'all' ? pool : pool.filter((t) => kindFn(t) === activeFilter);
  if (!shown.length) {
    return tabsBar + '<div class="empty">' + icon(isGrd ? 'grades' : 'materials') + '<h2>' + (isGrd ? 'لا توجد درجات منشورة بعد' : 'لا توجد محاضرات أو لابات بعد') + '</h2>' + btn('new', isGrd ? 'إضافة درجات' : 'إضافة شرح', 'plus', 'primary') + '</div>';
  }
  if (courseFilter) return tabsBar + '<div class="mat-list">' + shown.map((t) => materialCardHTML(t, badgeFn(t))).join('') + '</div>';
  const groups = new Map();
  for (const t of shown) {
    const k = (isGrd ? 'g:' : 'm:') + (t.courseId || '_general');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  let html = tabsBar;
  for (const [k, g] of [...groups].sort(([a], [b]) => getCourseIdentity(courseById(a.slice(2))).name.localeCompare(getCourseIdentity(courseById(b.slice(2))).name, 'ar'))) {
    const open = !folded.has(k);
    html += '<section class="group"><h2><button class="secttitle" data-act="fold" data-v="' + esc(k) + '" aria-expanded="' + open + '"><span class="daytitle"><bdi>' + esc(getCourseIdentity(courseById(k.slice(2))).name) + '</bdi></span><span class="count">' + g.length + '</span><span class="dayrule"></span>' + icon('down', 'fold') + '</button></h2>' +
      (open ? '<div class="mat-list">' + g.map((t) => materialCardHTML(t, badgeFn(t))).join('') + '</div>' : '') + '</section>';
  }
  return html;
}

function renderMobileWaAttachment(att, msg) {
  const name = String(att?.name || 'مرفق');
  const isPdf = /\.pdf(\?|$)/i.test(name);
  const badge = isPdf ? 'PDF' : 'FILE';
  const pv = buildMobilePreview(att);
  const pvBtn = (pv && msg?.linkedTaskId)
    ? '<button type="button" class="wa-att-btn" data-act="previewModal" data-v="' + esc(msg.linkedTaskId + '|' + att.id) + '">معاينة</button>'
    : '';
  const dlBtn = att?.localFileId
    ? '<button type="button" class="wa-att-btn" data-act="openCloudFile" data-v="' + esc(att.localFileId + '|' + name) + '">تحميل</button>'
    : (safeHttpUrl(att?.originalUrl || '') ? '<a class="wa-att-btn" href="' + esc(safeHttpUrl(att.originalUrl)) + '" target="_blank" rel="noopener noreferrer">فتح</a>' : '');
  return '<div class="wa-att-card"><span class="wa-att-badge">' + badge + '</span>' +
    '<span class="wa-att-name"><bdi>' + esc(name) + '</bdi></span>' +
    '<span class="wa-att-acts">' + pvBtn + dlBtn + '</span></div>';
}

function whatsappView() {
  const allWa = semesterWhatsApp();
  const chatMap = dbState.whatsappChats || {};
  const groups = [...new Set([...(dbState.settings.monitoredWhatsAppGroups || []), ...Object.keys(chatMap), ...allWa.map(waGroupName)])].filter(Boolean);
  const activeGroup = waGroupFilter || (waViewMode === 'chat' ? (groups[0] || '') : '');
  const byGroup = activeGroup ? allWa.filter((t) => waGroupName(t) === activeGroup) : allWa;
  const shown = waCatFilter === 'all' ? byGroup : byGroup.filter((t) => waCategory(t) === waCatFilter);
  const grpBar = '<div class="wa-groups-bar">' +
    (waViewMode === 'cards' ? '<button class="wa-chip ' + (!waGroupFilter ? 'active' : '') + '" data-act="waGroup" data-v="">الكل (' + allWa.length + ')</button>' : '') +
    groups.map((g) => {
      const cnt = window.MasarWhatsAppChat
        ? window.MasarWhatsAppChat.buildGroupMessages(g, chatMap, allWa).length
        : allWa.filter((t) => waGroupName(t) === g).length;
      return '<button class="wa-chip ' + (activeGroup === g ? 'active' : '') + '" data-act="waGroup" data-v="' + esc(g) + '"><bdi>' + esc(g) + '</bdi> (' + cnt + ')</button>';
    }).join('') + '</div>';
  const modeSwitch = '<div class="view-switch" role="group" aria-label="طريقة عرض واتساب">' +
    '<button type="button" class="' + (waViewMode === 'chat' ? 'active' : '') + '" data-act="waViewMode" data-v="chat" aria-pressed="' + (waViewMode === 'chat') + '">' + icon('whatsapp') + '<span>محادثة</span></button>' +
    '<button type="button" class="' + (waViewMode === 'cards' ? 'active' : '') + '" data-act="waViewMode" data-v="cards" aria-pressed="' + (waViewMode === 'cards') + '">' + icon('materials') + '<span>البطاقات</span></button></div>';
  const topBar = topBanners() + '<div class="wa-view-bar">' + grpBar + modeSwitch + '</div>';
  if (waViewMode === 'chat' && window.MasarWhatsAppChat) {
    if (!activeGroup) return topBar + '<div class="empty">' + icon('whatsapp') + '<h2>لا توجد جروبات واتساب بعد</h2><p class="quiet">أي جروب متزامن من الكمبيوتر هيظهر هنا بنفس شكل محادثة واتساب الأصلية.</p></div>';
    return topBar + window.MasarWhatsAppChat.renderChatShell({
      groupName: activeGroup,
      whatsappChats: chatMap,
      waTasks: allWa,
      isLight: dbState.settings?.theme === 'light',
      loading: waChatLoading,
      searchQuery: waChatSearch,
      searchOpen: waChatSearchOpen,
      expandedIds: waExpandedMsgs,
      allowComposer: true,
      renderAttachment: renderMobileWaAttachment,
    });
  }
  const tabsBar = '<div class="tabbar"><div class="tabs">' + WA_CATS.map((ck) => {
    const cnt = ck.key === 'all' ? byGroup.length : byGroup.filter((t) => waCategory(t) === ck.key).length;
    return '<button data-act="waCat" data-v="' + ck.key + '" class="tab ' + (waCatFilter === ck.key ? 'active' : '') + '">' + ck.label + '<span class="count">' + cnt + '</span></button>';
  }).join('') + '</div></div>';
  if (!shown.length) return topBar + tabsBar + '<div class="empty">' + icon('whatsapp') + '<h2>لا توجد تنبيهات أو ملفات واتساب بعد</h2><p class="quiet">أي جدول فاينل أو ملف أو إعلان مهم يتسحب من جروبات واتساب على الكمبيوتر هيظهر هنا فوراً للمعاينة والتحميل.</p></div>';
  return topBar + tabsBar + '<div class="mat-list" style="margin-top:14px">' + shown.map((t) => {
    const atts = t.attachments || [];
    const pills = atts.length ? '<div class="mat-files">' + atts.map((a) => {
      const pv = buildMobilePreview(a);
      const pvBtn = pv ? '<button type="button" class="preview-btn" data-act="previewModal" data-v="' + esc(t.id + '|' + a.id) + '">' + icon('eye') + 'معاينة</button>' : '';
      return pvBtn + (a.localFileId
        ? '<button type="button" class="mat-file-pill" data-act="openCloudFile" data-v="' + esc(a.localFileId + '|' + a.name) + '">' + icon('download') + '<bdi>' + esc(a.name) + '</bdi></button>'
        : (safeHttpUrl(a.originalUrl) ? '<a class="mat-file-pill" href="' + esc(safeHttpUrl(a.originalUrl)) + '" target="_blank" rel="noopener noreferrer">' + icon('download') + '<bdi>' + esc(a.name) + '</bdi></a>' : '<span class="mat-file-pill">' + icon('clip') + '<bdi>' + esc(a.name) + '</bdi></span>'));
    }).join('') + '</div>' : '';
    const p = taskLocalParts(t);
    return '<article class="mat-card" data-id="' + esc(t.id) + '" style="--tint:#59daba"><span aria-hidden="true" class="tile" style="--tint:#59daba">' + icon('whatsapp') + '</span><div class="mat-body"><div class="mat-head"><button class="open-task" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(t.title) + '</bdi></button><span class="wa-badge">' + esc(waGroupName(t)) + '</span><span class="folder-pill">' + esc(waCatLabel(t)) + '</span>' + (p.hasDate ? '<span class="folder-pill">الموعد: ' + fullDate(p.day) + ' · ' + diffWords(t) + '</span>' : '') + '</div>' + pills + '</div></article>';
  }).join('') + '</div>';
}

function render(top = false) {
  const before = document.activeElement;
  const actionName = before?.dataset.act;
  const actionValue = before?.dataset.v;
  nav();
  aside();
  const overview = $('#overview');
  overview.hidden = screen !== 'agenda';
  overview.innerHTML = overview.hidden ? '' : dashboard();
  const qa = $('#quickAccess');
  if (qa) {
    qa.hidden = overview.hidden;
    qa.innerHTML = overview.hidden ? '' : quickAccess();
  }
  refreshDashboardClock();
  refreshDashboardTimer();
  $('#main').classList.toggle('agenda-board', screen === 'agenda');
  $('#main').innerHTML = screen === 'calendar'
    ? topBanners() + '<div class="surface fullcal">' + cal(true) + '</div>'
    : screen === 'materials' ? specialListView('materials')
    : screen === 'grades' ? specialListView('grades')
    : screen === 'whatsapp' ? whatsappView()
    : agenda();
  const we = $('#workspaceExtras');
  if (we) we.innerHTML = screen === 'agenda' ? topBanners(false) : '';
  if (screen === 'whatsapp' && waViewMode === 'chat' && window.MasarWhatsAppChat) {
    window.MasarWhatsAppChat.afterRender($('#main'), { scroll: waAutoScrollPending, smooth: false });
    waAutoScrollPending = false;
  }
  if (before && actionName && !before.isConnected && ['tab', 'prev', 'next', 'now', 'fold', 'course', 'done'].includes(actionName)) {
    $$('[data-act]').find((node) => node.dataset.act === actionName && node.dataset.v === actionValue && node.getClientRects().length)?.focus({ preventScroll: true });
  }
  if (top) window.scrollTo({ top: 0 });
}

// =========================================================
// DIALOGS, DRAWER, CLOUD SETUP, TIMER & MUTATIONS
// =========================================================
const dlg = $('#modal');
let toastTimer;
function revokePreviewBlob() {
  if (activePreviewBlobUrl) {
    try { URL.revokeObjectURL(activePreviewBlobUrl); } catch {}
    activePreviewBlobUrl = '';
  }
}
let ocrState = { file: null, previewUrl: '', rawText: '', confidence: 0, busy: false, progress: 0, statusLabel: '', parsed: null, matches: [], rows: [], mode: 'create', targetTaskId: '', error: '' };
function revokeOcrPreview() {
  if (ocrState.previewUrl) {
    try { URL.revokeObjectURL(ocrState.previewUrl); } catch {}
    ocrState.previewUrl = '';
  }
}
function resetOcrState() {
  revokeOcrPreview();
  ocrState = { file: null, previewUrl: '', rawText: '', confidence: 0, busy: false, progress: 0, statusLabel: '', parsed: null, matches: [], rows: [], mode: 'create', targetTaskId: '', error: '' };
}
function renderOcrBatchHTML() {
  const rows = ocrState.rows || [];
  if (rows.length < 2) return '';
  const allSemTasks = semesterTasks().filter((x) => !isMaterial(x) && !isGrade(x));
  const matchedCount = rows.filter((r) => r.matchedTaskId).length;
  const itemsHTML = rows.map((r, idx) => {
    const opts = [
      ...(r.matchedTaskId ? ['<option value="' + esc(r.matchedTaskId) + '" selected>★ تحديث (' + Math.round(r.matchScore * 100) + '%): ' + esc(r.matchedTaskTitle) + '</option>'] : []),
      ...allSemTasks.filter((x) => x.id !== r.matchedTaskId).map((x) => '<option value="' + esc(x.id) + '">' + esc(x.title) + '</option>'),
      '<option value=""' + (!r.matchedTaskId ? ' selected' : '') + '>+ إضافة كامتحان جديد</option>',
    ].join('');
    const timeTxt = r.dueTime ? (timeStr(r.dueTime) + (r.endTime ? ' – ' + timeStr(r.endTime) : '')) : '';
    return '<div class="ocr-batch-row">' +
      '<div class="ocr-batch-head">' +
      '<label class="ocr-batch-check"><input type="checkbox" name="inc_' + idx + '" checked><strong><bdi>' + esc(r.courseName) + '</bdi></strong></label>' +
      '<span class="k-chip" dir="ltr">' + esc(r.dueDay) + (r.courseCode ? ' · ' + esc(r.courseCode) : '') + '</span>' +
      '</div>' +
      (timeTxt ? '<small class="quiet">الوقت: ' + esc(timeTxt) + '</small>' : '') +
      '<label>المهمة المستهدفة<select name="target_' + idx + '">' + opts + '</select></label>' +
      '<div class="ocr-batch-fields">' +
      '<label>القاعة / المكان<input name="loc_' + idx + '" dir="auto" value="' + esc(r.location || '') + '" placeholder="مثال: D-2-L4"></label>' +
      '<label>رقم المقعد<input name="seat_' + idx + '" dir="ltr" value="' + esc(r.seatNumber || '') + '" placeholder="8177"></label>' +
      '</div></div>';
  }).join('');
  return '<form id="ocrBatchForm" class="secondary">' +
    '<div class="ocr-diff-box"><strong>تم اكتشاف ' + rows.length + ' امتحانات في الجدول</strong>' +
    '<span>' + matchedCount + ' مطابقة لامتحانات موجودة — جاهزة لإضافة القاعة والمقعد تلقائياً بدون تكرار.</span></div>' +
    '<div class="ocr-batch-list">' + itemsHTML + '</div>' +
    '<div class="actions"><button type="submit" class="primary">' + icon('check') + 'تحديث ودمج الكل (' + rows.length + ' امتحانات)</button>' + btn('close', 'إلغاء') + '</div></form>';
}
function renderOcrDiffHTML() {
  if (ocrState.mode !== 'merge' || !ocrState.targetTaskId || !ocrState.parsed) return '';
  const target = byId(ocrState.targetTaskId);
  if (!target) return '';
  const f = $('#ocrForm');
  const edited = {
    title: f ? String(f.querySelector('[name="title"]')?.value || ocrState.parsed.title) : ocrState.parsed.title,
    courseId: f ? String(f.querySelector('[name="course"]')?.value || '') : ocrState.parsed.courseId,
    type: f ? String(f.querySelector('[name="type"]')?.value || ocrState.parsed.type) : ocrState.parsed.type,
    dueAt: (() => {
      if (!f) return ocrState.parsed.dueAt;
      const w = String(f.querySelector('[name="when"]')?.value || '').trim();
      const h = String(f.querySelector('[name="hour"]')?.value || '23:59').trim() || '23:59';
      if (!w) return '';
      const d = new Date(w + 'T' + h);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    })(),
    notes: f ? String(f.querySelector('[name="notes"]')?.value || '') : ocrState.parsed.notes,
    requirements: ocrState.parsed.requirements || [],
  };
  const pv = window.MasarImageOcr.computeMergePreview(target, ocrState.parsed, edited);
  if (!pv.hasChanges) {
    return '<div class="ocr-diff-box"><strong>لا توجد معلومات جديدة مختلفة عن المهمة الحالية.</strong></div>';
  }
  const items = [];
  if (pv.deadlineUpdatedFrom) {
    const oldD = new Date(pv.previousDueAt), newD = new Date(pv.nextDueAt);
    items.push('<li class="ocr-diff-warn">تحديث الموعد: ' + esc(Number.isNaN(oldD.getTime()) ? pv.previousDueAt : oldD.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })) + ' ← <strong>' + esc(Number.isNaN(newD.getTime()) ? pv.nextDueAt : newD.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })) + '</strong></li>');
  } else if (pv.deadlineChanged) {
    const newD = new Date(pv.nextDueAt);
    items.push('<li>إضافة موعد تسليم جديد: <strong>' + esc(Number.isNaN(newD.getTime()) ? pv.nextDueAt : newD.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })) + '</strong></li>');
  }
  if (pv.courseFilled) items.push('<li>ربط المهمة بالمادة المستخرجة</li>');
  if (pv.typeFilled) items.push('<li>تحديث نوع المهمة إلى: <strong>' + esc(typeLabel(pv.patch.type)) + '</strong></li>');
  if (pv.extraNotesLines.length) items.push('<li>إضافة <strong>' + pv.extraNotesLines.length + '</strong> سطر معلومات جديدة للملاحظات (بدون حذف الملاحظات القديمة)</li>');
  if (pv.newRequirements.length) items.push('<li>إضافة <strong>' + pv.newRequirements.length + '</strong> نقطة جديدة لقائمة المطلوب</li>');
  return '<div class="ocr-diff-box"><strong>ملخص التعديلات التي ستُضاف إلى «' + esc(target.title) + '»:</strong><ul>' + items.join('') + '</ul></div>';
}
function imageOcrDialog(keepState = false) {
  lastDialogKind = 'ocr';
  if (!keepState) resetOcrState();
  const courses = semesterCourses();
  const allSemTasks = semesterTasks();
  const p = ocrState.parsed;
  const defType = p?.type || (screen === 'materials' ? 'material' : screen === 'grades' ? 'grade' : 'assignment');
  const isNoDue = defType === 'material' || defType === 'grade';
  const matchIds = new Set((ocrState.matches || []).map((m) => m.task.id));
  const otherTasks = allSemTasks.filter((x) => !matchIds.has(x.id));
  const targetOptions = [
    ...(ocrState.matches || []).map((m) => '<option value="' + esc(m.task.id) + '" ' + (ocrState.targetTaskId === m.task.id ? 'selected' : '') + '>★ ' + Math.round(m.score * 100) + '% تطابق — ' + esc(m.task.title) + '</option>'),
    ...otherTasks.map((x) => '<option value="' + esc(x.id) + '" ' + (ocrState.targetTaskId === x.id ? 'selected' : '') + '>' + esc(x.title) + '</option>'),
  ].join('');
  show(
    'مسح صورة (OCR) والدمج الذكي',
    '<div class="secondary">' +
    '<label class="ocr-dropzone" id="ocrDropzone">' + icon('camera') +
    '<strong>' + (ocrState.file ? 'تغيير الصورة (' + esc(ocrState.file.name || 'صورة') + ')' : 'التقط صورة أو اخترها من المعرض') + '</strong>' +
    '<small>يعمل بالعربي والإنجليزي بدون مفتاح API — يمكنك أيضاً لصق صورة (Ctrl+V)</small>' +
    '<input type="file" id="ocrImageInput" accept="image/*" capture="environment"></label>' +
    (ocrState.previewUrl ? '<div class="ocr-preview-wrap"><img class="ocr-preview-img" src="' + esc(ocrState.previewUrl) + '" alt="معاينة الصورة">' +
      (ocrState.file && !ocrState.busy ? btn('ocrRun', 'إعادة استخراج النص', 'reset', 'control') : '') + '</div>' : '') +
    (ocrState.busy ? '<div class="ocr-progress"><div class="between"><small>' + esc(ocrState.statusLabel || 'جاري المعالجة...') + '</small><small dir="ltr">' + ocrState.progress + '%</small></div><div class="ocr-progress-bar"><i class="ocr-progress-fill" style="width:' + ocrState.progress + '%"></i></div></div>' : '') +
    (ocrState.error ? '<p class="warn" style="font-size:.84rem">' + esc(ocrState.error) + '</p>' : '') +
    '<label>النص المستخرج (يمكنك تعديله قبل التحليل)<textarea id="ocrTextArea" dir="auto" rows="4" placeholder="سيظهر النص المكتوب في الصورة هنا...">' + esc(ocrState.rawText) + '</textarea></label>' +
    '<div class="actions">' + btn('ocrReparse', 'تحليل النص ومطابقة الموجود', 'bolt', 'control') + '</div>' +
    ((ocrState.rows || []).length >= 2 ? renderOcrBatchHTML() : (p ? '<form id="ocrForm" class="secondary">' +
      '<div class="ocr-mode-switch" role="group" aria-label="طريقة الحفظ">' +
      '<button type="button" class="ocr-mode-btn ' + (ocrState.mode === 'create' ? 'active' : '') + '" data-act="ocrMode" data-v="create">' + icon('plus') + 'إضافة مهمة جديدة</button>' +
      '<button type="button" class="ocr-mode-btn ' + (ocrState.mode === 'merge' ? 'active' : '') + '" data-act="ocrMode" data-v="merge">' + icon('edit') + 'تعديل ودمج مع موجودة' + (ocrState.matches.length ? ' (' + ocrState.matches.length + ')' : '') + '</button></div>' +
      (ocrState.mode === 'merge'
        ? '<label>اختر المهمة التي تريد تعديلها ودمج المعلومات فيها<select id="ocrTargetSelect">' + (targetOptions || '<option value="">لا توجد مهام بعد</option>') + '</select></label>' +
          '<div id="ocrDiffSlot">' + renderOcrDiffHTML() + '</div>'
        : '') +
      '<label>العنوان<input name="title" dir="auto" value="' + esc(p.title || '') + '" required maxlength="180"></label>' +
      '<label>المادة<select name="course"><option value="">— عام —</option>' + courses.map((c) => '<option value="' + esc(c.id) + '" ' + ((p.courseId || '') === c.id ? 'selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></label>' +
      '<label>النوع<select name="type">' + TYPE_META.map((tm) => '<option value="' + tm.key + '" ' + (defType === tm.key ? 'selected' : '') + '>' + tm.label + '</option>').join('') + '</select></label>' +
      '<div class="fields" id="ocrDateFields"' + (isNoDue ? ' hidden' : '') + '><label>التاريخ<input name="when" type="date" value="' + esc(isNoDue ? '' : (p.dueDay || '')) + '"></label><label>الوقت<input name="hour" dir="ltr" type="time" value="' + esc(p.dueTime || '23:59') + '"></label></div>' +
      '<div class="fields"><label>القاعة / المكان<input name="location" dir="auto" value="' + esc(p.location || '') + '" maxlength="240" placeholder="مثال: D-2-L4"></label><label>رقم المقعد<input name="seatNumber" dir="ltr" value="' + esc(p.seatNumber || '') + '" maxlength="40" placeholder="8177"></label></div>' +
      '<label>المعلومات / الملاحظات<textarea name="notes" dir="auto" rows="3" maxlength="4000">' + esc(p.notes || '') + '</textarea></label>' +
      '<div class="actions"><button type="submit" class="primary">' + icon('check') + (ocrState.mode === 'merge' ? 'تحديث ودمج المعلومات' : 'إضافة المهمة') + '</button>' + btn('close', 'إلغاء') + '</div></form>'
      : '')) +
    '</div>'
  );
  $('#ocrForm [name="type"]')?.addEventListener('change', (e) => {
    const hide = e.target.value === 'material' || e.target.value === 'grade';
    const df = $('#ocrDateFields');
    if (df) df.hidden = hide;
    refreshOcrDiffSlot();
  });
  ['input', 'change'].forEach((evt) => {
    $('#ocrForm')?.addEventListener(evt, () => refreshOcrDiffSlot());
  });
  const dz = $('#ocrDropzone');
  if (dz) {
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault(); dz.classList.remove('drag-over');
      const f = e.dataTransfer?.files?.[0];
      if (f) void runImageOcrFile(f);
    });
  }
}
function refreshOcrDiffSlot() {
  const slot = $('#ocrDiffSlot');
  if (slot) slot.innerHTML = renderOcrDiffHTML();
}
function applyOcrParse(rawText) {
  ocrState.rawText = String(rawText || '').trim();
  if (!ocrState.rawText) {
    ocrState.parsed = null; ocrState.matches = []; ocrState.rows = []; ocrState.error = 'لم يُعثر على نص — عدّل أو الصق النص يدوياً.';
    imageOcrDialog(true); return;
  }
  const ocr = window.MasarImageOcr;
  if (!ocr) { ocrState.error = 'وحدة قراءة الصور غير محمّلة.'; imageOcrDialog(true); return; }
  ocrState.error = '';
  const semId = activeSemester()?.id || 'sem_current';
  const tableRows = typeof ocr.parseExamTable === 'function'
    ? ocr.parseExamTable(ocrState.rawText, semesterCourses(), semesterTasks(), semId, new Date())
    : [];
  ocrState.rows = tableRows.length >= 2 ? tableRows : [];
  ocrState.parsed = ocr.parseAcademicText(ocrState.rawText, semesterCourses(), new Date());
  ocrState.matches = ocr.findBestMatches(ocrState.parsed, semesterTasks(), semId);
  if (ocrState.matches.length && ocrState.matches[0].score >= 0.45) {
    ocrState.mode = 'merge';
    ocrState.targetTaskId = ocrState.matches[0].task.id;
  } else {
    ocrState.mode = 'create';
    ocrState.targetTaskId = ocrState.matches[0]?.task.id || semesterTasks()[0]?.id || '';
  }
  imageOcrDialog(true);
}
async function runImageOcrFile(file) {
  if (!file) return;
  const ocr = window.MasarImageOcr;
  if (!ocr) { toast('وحدة قراءة الصور غير جاهزة'); return; }
  revokeOcrPreview();
  ocrState.file = file;
  ocrState.previewUrl = URL.createObjectURL(file);
  ocrState.busy = true;
  ocrState.error = '';
  ocrState.progress = 5;
  ocrState.statusLabel = 'جاري تجهيز الصورة...';
  imageOcrDialog(true);
  try {
    const res = await ocr.extractTextFromImage(file, {
      langs: 'ara+eng',
      onProgress: (info) => {
        ocrState.progress = info.progress || 0;
        ocrState.statusLabel = info.label || '';
        const fill = dlg.querySelector('.ocr-progress-fill');
        const lbl = dlg.querySelector('.ocr-progress small');
        const pct = dlg.querySelector('.ocr-progress small[dir="ltr"]');
        if (fill) fill.style.width = ocrState.progress + '%';
        if (lbl) lbl.textContent = ocrState.statusLabel;
        if (pct) pct.textContent = ocrState.progress + '%';
      }
    });
    ocrState.busy = false;
    ocrState.confidence = res.confidence || 0;
    applyOcrParse(res.text);
    toast(res.text ? 'تم استخراج النص ومطابقة المهام الموجودة ✓' : 'لم يُقرأ نص واضح — يمكنك كتابته أو لصقه يدوياً');
  } catch (err) {
    ocrState.busy = false;
    ocrState.error = err?.message || 'تعذر استخراج النص من الصورة';
    imageOcrDialog(true);
  }
}

const close = () => { revokePreviewBlob(); revokeOcrPreview(); if (dlg.open) dlg.close(); };
function show(title, html, drawer = false) {
  revokePreviewBlob();
  dlg.className = drawer ? 'drawer' : '';
  dlg.innerHTML = '<div class="between dhead"><h2 id="dialogTitle">' + title + '</h2>' + ib('close', 'close', 'إغلاق') + '</div><div class="dcontent">' + html + '</div>';
  if (!dlg.open) dlg.showModal();
  else (dlg.querySelector('[autofocus]') || dlg.querySelector('.dhead button'))?.focus();
  dlg.scrollTop = 0;
}
dlg.addEventListener('close', () => { lastDialogKind = ''; revokePreviewBlob(); revokeOcrPreview(); });
dlg.addEventListener('click', (e) => {
  if (e.target === dlg) {
    const b = dlg.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close();
  }
});
function toast(txt) {
  clearTimeout(toastTimer);
  $('#toast').innerHTML = '<span>' + esc(txt) + '</span>';
  $('#toast').classList.add('show');
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4500);
}

function showDetail(t) {
  if (!t) return;
  const cObj = courseById(t.courseId), ci = getCourseIdentity(cObj), p = taskLocalParts(t);
  const good = isDone(t), mat = isMaterial(t), grd = isGrade(t), noDue = mat || grd;
  const reqs = t.requirements || [], atts = t.attachments || [];
  const deadlinePanel = p.hasDate
    ? '<div class="panel secondary"><div class="between"><span class="row">' + icon('calendar') + ' &nbsp;' + fullDate(p.day, true) + '</span>' + clock(p.time) + '</div><div class="' + (good ? 'good' : late(t) ? 'warn' : 'quiet') + '">' + diffWords(t) + '</div></div>'
    : '<div class="panel"><div class="quiet">بدون موعد نهائي محدد.</div></div>';
  const reqsHTML = '<div class="secondary"><h3>قائمة المطلوب' + (reqs.length ? ' (' + reqs.filter((r) => r.done).length + '/' + reqs.length + ')' : '') + '</h3>' +
    (reqs.length ? '<div class="req-list">' + reqs.map((r) => '<div class="req-row ' + (r.done ? 'done' : '') + '"><label><input type="checkbox" ' + (r.done ? 'checked' : '') + ' data-req-toggle="' + esc(t.id + '|' + r.id) + '"><span dir="auto">' + esc(r.text) + '</span></label>' + ib('delReq', 'close', 'حذف', t.id + '|' + r.id) + '</div>').join('') + '</div>' : '') +
    '<form id="addReqForm" data-id="' + esc(t.id) + '" class="inline-add"><input name="reqText" dir="auto" placeholder="أضف نقطة مطلوبة..." maxlength="220"><button type="submit" class="control">' + icon('plus') + '</button></form></div>';
  const filesHTML = '<div class="secondary"><h3>المرفقات والملفات</h3>' +
    (atts.length ? atts.map((a) => {
      const hasUrl = Boolean(a.originalUrl);
      const isDl = hasUrl && /download\.aspx|sharepoint\.com/i.test(a.originalUrl);
      const openHref = safeHttpUrl(a.originalUrl) || (t.sourceType === 'teams' ? 'https://teams.microsoft.com' : '');
      const canPv = Boolean(buildMobilePreview(a));
      return '<div class="file-row"><div class="file-row-left">' + icon(isDl ? 'download' : 'clip') + '<bdi>' + esc(a.name) + '</bdi></div><div class="file-row-acts">' +
        (canPv ? btn('previewModal', 'معاينة', 'eye', 'control', t.id + '|' + a.id) : '') +
        (a.localFileId ? btn('openCloudFile', 'فتح', 'download', 'control', a.localFileId + '|' + a.name) : '') +
        (openHref ? '<a class="control" style="min-height:34px;padding:0 10px;font-size:.82rem;text-decoration:none;display:inline-flex;align-items:center;gap:5px" href="' + esc(openHref) + '" target="_blank" rel="noopener noreferrer">' + icon(isDl ? 'download' : 'external') + (isDl ? 'تحميل' : 'فتح') + '</a>' : '') +
        '</div></div>';
    }).join('') : '<p class="quiet">لا توجد ملفات مرفقة.</p>') + '</div>';

  const curSection = mat ? 'material' : grd ? 'grade' : isWaItem(t) ? 'whatsapp' : 'agenda';
  const moveBarHTML = '<div class="move-section-bar"><span class="quiet" style="font-size:.78rem">نقل إلى قسم:</span>' +
    [['agenda', 'الجدول'], ['material', 'المحاضرات'], ['grade', 'الدرجات'], ['whatsapp', 'واتساب']].map(([sk, sl]) =>
      '<button type="button" class="move-pill ' + (curSection === sk ? 'active' : '') + '" data-act="moveSection" data-v="' + esc(t.id + '|' + sk) + '">' + sl + '</button>'
    ).join('') + '</div>';
  show(
    mat ? 'تفاصيل المحاضرة / الشرح' : grd ? 'تفاصيل الدرجات' : 'تفاصيل المهمة',
    '<div class="subject" style="--tint:' + ci.color + '">' + tile(cObj) + '<div><bdi>' + esc(ci.full) + '</bdi><p>' + (t.author ? 'المرسل: ' + esc(t.author) + ' · ' : '') + (mat ? materialKindLabel(t) : grd ? gradeKindLabel(t) : typeLabel(t.type)) + '</p></div></div>' +
    '<h3 class="bigtitle"><bdi>' + esc(t.title) + '</bdi></h3>' +
    moveBarHTML +
    (noDue ? '' : deadlinePanel) +
    ((t.location || t.seatNumber) ? '<div class="detail-loc-card">' +
      (t.location ? '<div><small>المكان / اللجنة</small><strong dir="auto">' + esc(t.location) + '</strong></div>' : '') +
      (t.seatNumber ? '<div><small>رقم المقعد</small><strong dir="ltr">' + esc(t.seatNumber) + '</strong></div>' : '') +
      '</div>' : '') +
    (t.notes ? '<div class="secondary"><h3>التفاصيل والملاحظات</h3><p class="notes" dir="auto">' + esc(t.notes) + '</p></div>' : '') +
    (noDue ? '' : reqsHTML) + filesHTML +
    (noDue ? '' : '<div class="actions">' + (!good ? btn('focus', 'بدء التركيز', 'timer', 'primary', t.id) : '') + btn('done', good ? 'إعادة فتح' : 'إكمال المهمة', good ? 'reset' : 'check', 'control', t.id) + '</div>') +
    '<div class="between">' + btn('edit', 'تعديل', 'edit', 'link', t.id) + btn('delete', 'حذف', 'trash', 'link warn', t.id) + '</div>',
    true
  );
}

function showEdit(t = null) {
  const defType = t ? (t.type || 'assignment') : (screen === 'materials' ? 'material' : screen === 'grades' ? 'grade' : 'assignment');
  const isNoDue = defType === 'material' || defType === 'grade';
  const p = t ? taskLocalParts(t) : { hasDate: false, day: chosen || today(), time: '23:59' };
  const courses = semesterCourses();
  show(
    t ? 'تعديل' : (defType === 'material' ? 'إضافة محاضرة / شرح' : defType === 'grade' ? 'إضافة درجات' : 'إضافة مهمة'),
    (!t ? '<div class="between panel" style="padding:10px 12px;margin-bottom:8px"><span style="font-size:.84rem;font-weight:600">عندك صورة لموعد أو بوست؟</span>' + btn('imageOcr', 'مسح صورة (OCR)', 'camera', 'control') + '</div>' : '') +
    '<form class="secondary" id="edit" data-id="' + esc(t?.id || '') + '">' +
    '<label>العنوان<input dir="auto" name="title" value="' + esc(t?.title || '') + '" required maxlength="180" autofocus></label>' +
    '<label>المادة<select name="course"><option value="">— عام —</option>' + courses.map((c) => '<option value="' + esc(c.id) + '" ' + ((t?.courseId || courseFilter) === c.id ? 'selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></label>' +
    '<label>النوع<select name="type">' + TYPE_META.map((tm) => '<option value="' + tm.key + '" ' + (defType === tm.key ? 'selected' : '') + '>' + tm.label + '</option>').join('') + '</select></label>' +
    '<div class="fields" id="editDateFields"' + (isNoDue ? ' hidden' : '') + '><label>التاريخ<input name="when" type="date" value="' + esc(isNoDue ? '' : (p.hasDate ? p.day : today())) + '"></label><label>الوقت<input name="hour" dir="ltr" type="time" value="' + esc(p.hasDate ? p.time : '23:59') + '"></label></div>' +
    (!isNoDue ? '<div class="fields"><label>مكان القاعة / اللجنة<input name="location" dir="auto" value="' + esc(t?.location || '') + '" maxlength="240" placeholder="مثال: D-2-L4"></label><label>رقم المقعد<input name="seatNumber" dir="ltr" value="' + esc(t?.seatNumber || '') + '" maxlength="40" placeholder="8177"></label></div>' : '') +
    '<label>ملاحظات وتفاصيل<textarea dir="auto" name="notes">' + esc(t?.notes || '') + '</textarea></label>' +
    '<div class="actions"><button class="primary" type="submit">' + icon('check') + 'حفظ</button>' + btn('close', 'إلغاء') + '</div></form>'
  );
  $('#edit [name="type"]')?.addEventListener('change', (e) => {
    const hide = e.target.value === 'material' || e.target.value === 'grade';
    const df = $('#editDateFields');
    if (df) df.hidden = hide;
  });
}

function cloudDialog() {
  lastDialogKind = 'cloud';
  const ntfPerm = ('Notification' in window) ? Notification.permission : 'unsupported';
  show(
    'المزامنة السحابية وحساب جوجل',
    '<div class="panel secondary">' +
    '<div class="between"><strong>الحالة: ' + esc(syncStatus.label) + '</strong>' +
    (currentUser ? '<span class="good" style="font-size:.82rem">' + esc(currentUser.email || 'متصل') + '</span>' : '<span class="quiet" style="font-size:.82rem">غير مسجّل</span>') + '</div>' +
    (syncStatus.lastAt ? '<p class="quiet" style="font-size:.82rem">آخر مزامنة: ' + new Date(syncStatus.lastAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) + '</p>' : '') +
    (syncStatus.error ? '<p class="warn" style="font-size:.82rem">' + esc(syncStatus.error) + '</p>' : '') +
    '<div class="actions">' +
    (currentUser
      ? btn('syncNow', 'مزامنة الآن', 'reset', 'primary') + btn('googleLogout', 'تسجيل الخروج', '', 'control warn')
      : btn('googleLogin', 'تسجيل الدخول بحساب جوجل', 'bolt', 'primary')) +
    '</div></div>' +

    '<div class="panel secondary"><strong>تنبيهات الموبايل وتثبيت التطبيق</strong>' +
    '<p class="quiet" style="font-size:.84rem">فعّل التنبيهات ليصلك إشعار قبل المواعيد وعند نزول محاضرة أو درجات جديدة.</p>' +
    '<div class="actions">' +
    btn('enableNotifs', ntfPerm === 'granted' ? 'التنبيهات مفعّلة ✓ (اختبار)' : 'تفعيل تنبيهات الموبايل', 'bell', ntfPerm === 'granted' ? 'control' : 'primary') +
    (deferredInstallPrompt ? btn('installPwa', 'تثبيت على الشاشة الرئيسية', 'download', 'primary') : '') +
    '</div></div>' +

    '<details class="panel"' + (!fbConfig ? ' open' : '') + '><summary style="cursor:pointer;font-weight:650">إعدادات Firebase Project (مرة واحدة)</summary>' +
    '<form id="fbCfgForm" class="secondary" style="margin-top:12px">' +
    '<p class="quiet" style="font-size:.82rem">لو فتحت التطبيق من رابط/QR الكمبيوتر هتتعبّى تلقائياً، أو الصق كود firebaseConfig هنا:</p>' +
    '<textarea name="cfgText" dir="ltr" rows="5" placeholder="{ &quot;apiKey&quot;: &quot;...&quot;, &quot;authDomain&quot;: &quot;...&quot;, &quot;projectId&quot;: &quot;...&quot; }">' + esc(fbConfig ? JSON.stringify(fbConfig, null, 2) : '') + '</textarea>' +
    '<button type="submit" class="primary">حفظ إعدادات Firebase</button></form></details>'
  );
}

function reminderRulesDialog(useDraft = false) {
  if (!useDraft || !draftReminderRules) draftReminderRules = JSON.parse(JSON.stringify(getReminderRules()));
  const r = draftReminderRules;
  const hourChoices = [[48, 'كل يومين'], [24, 'مرة/يوم'], [12, 'مرتين/يوم'], [8, 'كل 8 س'], [6, 'كل 6 س'], [4, 'كل 4 س'], [2, 'كل ساعتين'], [1, 'كل ساعة']];
  const finalChoices = [[180, 'قبل 3 س'], [60, 'قبل ساعة'], [30, 'قبل 30 د'], [15, 'قبل 15 د'], [0, 'عند الموعد']];
  show(
    'تخصيص جدول التنبيهات',
    '<div class="rule-summary"><strong>جدولك الحالي:</strong><br>' + esc(summarizeReminderRules(r)) + '</div>' +
    '<form id="reminderRulesForm" class="secondary">' +
    '<div class="setting-row"><div><strong>تفعيل التنبيهات المجدولة</strong></div><input type="checkbox" id="rulesMasterToggle" ' + (r.enabled ? 'checked' : '') + ' style="width:20px;height:20px;accent-color:var(--good)"></div>' +
    '<div class="between"><h3>مراحل التذكير</h3>' + btn('addRuleStage', '+ مرحلة', '', 'link') + '</div>' +
    '<div class="secondary" id="ruleStagesList">' + (r.stages || []).map((st, idx) =>
      '<div class="rule-row"><input type="checkbox" class="st-en" ' + (st.enabled ? 'checked' : '') + '>' +
      '<label>قبل (أيام)<input type="number" class="st-days" min="1" max="30" value="' + esc(st.withinDays) + '"></label>' +
      '<label>التكرار<select class="st-hrs">' + hourChoices.map(([v, l]) => '<option value="' + v + '" ' + (Number(st.everyHours) === v ? 'selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
      ib('delRuleStage', 'trash', 'حذف', String(idx)) + '</div>'
    ).join('') + '</div>' +
    '<div class="secondary"><h3>تنبيه عاجل</h3><div class="quick-filters-row">' + finalChoices.map(([m, l]) => '<button type="button" class="control ' + ((r.finalMinutes || []).includes(m) ? 'on' : '') + '" data-act="toggleFinalMin" data-v="' + m + '">' + l + '</button>').join('') + '</div></div>' +
    '<div class="actions"><button type="submit" class="primary">' + icon('check') + 'حفظ ومزامنة</button>' + btn('resetRuleStages', 'افتراضي', 'reset') + '</div></form>'
  );
}
function readDraftRulesFromDOM() {
  if (!draftReminderRules) draftReminderRules = JSON.parse(JSON.stringify(getReminderRules()));
  const master = $('#rulesMasterToggle'); if (master) draftReminderRules.enabled = master.checked;
  const rows = $$('#ruleStagesList .rule-row');
  if (rows.length) {
    draftReminderRules.stages = rows.map((row, idx) => {
      const daysVal = Math.max(1, Math.min(30, Number(row.querySelector('.st-days')?.value || 1)));
      const hrsVal = Math.max(1, Math.min(168, Number(row.querySelector('.st-hrs')?.value || 24)));
      return { id: draftReminderRules.stages[idx]?.id || ('st_' + Date.now() + '_' + idx), label: daysVal === 1 ? 'في نفس اليوم' : ('قبل ' + daysVal + ' يوم'), withinDays: daysVal, everyHours: hrsVal, enabled: row.querySelector('.st-en')?.checked !== false };
    });
  }
  return draftReminderRules;
}

function settingsDialog() {
  lastDialogKind = 'settings';
  const isLight = dbState.settings.theme === 'light';
  const ntfPerm = ('Notification' in window) ? Notification.permission : 'unsupported';
  const ntfLabel = ntfPerm === 'granted' ? 'مفعّلة ✓' : ntfPerm === 'denied' ? 'محظورة من المتصفح' : 'تحتاج تفعيل';
  const soundOn = dbState.settings.soundEnabled !== false;
  show(
    'الإعدادات',
    '<div class="panel secondary"><div class="between"><strong>إشعارات شريط الموبايل (صوت واهتزاز)</strong><span class="' + (ntfPerm === 'granted' ? 'good' : 'warn') + '" style="font-size:.82rem">' + ntfLabel + '</span></div>' +
    '<p class="quiet" style="font-size:.82rem;line-height:1.55">تظهر في شريط إشعارات أندرويد بصوت واهتزاز عند كل تنبيه ميعاد أو امتحان أو محاضرة جديدة. لو الموبايل مش بيطلع صوت، فعّل <b>الصوت والاهتزاز</b> لإشعارات Chrome / مسار من إعدادات أندرويد.</p>' +
    '<div class="actions">' +
    btn('enableNotifs', ntfPerm === 'granted' ? 'إرسال إشعار تجريبي الآن 🔔' : 'تفعيل إشعارات الموبايل', 'bell', ntfPerm === 'granted' ? 'primary' : 'primary') +
    btn('toggleMobileSound', soundOn ? 'صوت التنبيه: مفعّل 🔊' : 'صوت التنبيه: متوقف', '', 'control pill-toggle ' + (soundOn ? 'on' : '')) +
    '</div></div>' +
    '<div class="panel secondary"><div class="between"><strong>المزامنة السحابية (الكمبيوتر ↔ الموبايل)</strong><span class="' + (currentUser ? 'good' : 'quiet') + '" style="font-size:.82rem">' + (currentUser ? 'متصل ✓' : 'غير متصل') + '</span></div>' +
    '<p class="quiet">' + (currentUser ? 'مسجّل بحساب: ' + esc(currentUser.email || '') : 'اربط حسابك بجوجل لمزامنة كل بيانات الكمبيوتر تلقائياً.') + '</p>' +
    btn('cloudSync', 'إدارة حساب جوجل والتنبيهات', 'bolt', 'primary') + '</div>' +
    '<div class="panel secondary"><div class="between"><strong>جدول تكرار التنبيهات المخصص</strong>' + btn('reminderRules', 'تخصيص', 'clock', 'control pill-toggle on') + '</div>' +
    '<p class="quiet" style="font-size:.82rem">' + esc(summarizeReminderRules(getReminderRules())) + '</p></div>' +
    '<div class="secondary"><h3>المظهر</h3><div class="actions">' +
    btn('theme', 'داكن', !isLight ? 'check' : '', !isLight ? 'primary' : 'control', 'dark') +
    btn('theme', 'فاتح', isLight ? 'check' : '', isLight ? 'primary' : 'control', 'light') + '</div></div>' +
    '<div class="secondary"><h3>كثافة الجدول</h3><div class="actions">' +
    btn('density', 'مريحة', !compact ? 'check' : '', !compact ? 'primary' : 'control', '0') +
    btn('density', 'مضغوطة', compact ? 'check' : '', compact ? 'primary' : 'control', '1') + '</div></div>' +
    '<div class="panel secondary"><div class="between"><strong>إصدار تطبيق الموبايل</strong><span class="good" dir="ltr" style="font-size:.82rem">v' + APP_VERSION + '</span></div>' +
    '<p class="quiet" style="font-size:.82rem">رقم البناء: <bdi dir="ltr">' + APP_BUILD + '</bdi> — يطابق إصدار الكمبيوتر عند النشر.</p>' +
    btn('checkMobileUpdate', 'التحقق من تحديث جديد الآن', 'reset', 'control') + '</div>' +
    '<div class="secondary"><h3>النسخ الاحتياطي وتصدير التقويم</h3><div class="actions">' +
    btn('exportMobileIcs', 'تصدير التقويم .ics', 'calendar') +
    btn('backupExport', 'تنزيل نسخة JSON', 'download') + '</div>' +
    '<label class="upload-label" style="width:100%;min-height:43px">' + icon('reset') + 'استيراد نسخة احتياطية (.json)<input type="file" id="backupImportInput" accept=".json"></label></div>'
  );
}

function coursesDialog() {
  const courses = semesterCourses();
  show(
    'المواد الدراسية',
    '<div class="choices">' + btn('course', 'كل المواد', '', 'choice ' + (!courseFilter ? 'selected' : ''), '') +
    courses.map((c) => '<div class="file-row" style="--tint:' + getCourseIdentity(c).color + '"><button type="button" class="file-row-left" data-act="course" data-v="' + esc(c.id) + '" style="justify-content:flex-start">' + tile(c) + '<b>' + esc(c.name) + '</b></button>' + ib('delCourse', 'trash', 'حذف', c.id) + '</div>').join('') + '</div>' +
    '<form id="addCourseForm" class="panel secondary"><h3>إضافة مادة جديدة</h3><input name="cname" dir="auto" required placeholder="اسم المادة"><button type="submit" class="primary">' + icon('plus') + 'حفظ المادة</button></form>'
  );
}

function timerPane(t, mins = timerPresetMins, standalone = false) {
  const act = activeTasks(), task = standalone ? null : t || (focusSession?.id === '' ? null : act[0]);
  const id = task?.id || '';
  const session = focusSession?.id === id ? focusSession : null;
  const left = session ? remaining() : mins * 60;
  const total = session ? session.total : mins * 60;
  const pct = total ? Math.round(((total - left) / total) * 100) : 0;
  show(
    'جلسة التركيز',
    '<div class="timer-ring">' + circle(pct, 'var(--brand)') + '<bdi id="tick" dir="ltr">' + fmt(left) + '</bdi></div>' +
    '<label>المهمة (اختياري)<select id="focusitem"><option value=""' + (id ? '' : ' selected') + '>تركيز بدون مهمة</option>' + act.map((x) => '<option value="' + esc(x.id) + '" ' + (x.id === id ? 'selected' : '') + '>' + esc(x.title) + '</option>').join('') + '</select></label>' +
    '<div class="presets">' + [15, 25, 45].map((m) => btn('preset', m + ' د', '', 'control', String(m))).join('') + '</div>' +
    '<div class="actions">' + (session?.end ? btn('pause', 'إيقاف مؤقت', 'pause', 'control', id) : btn('run', 'بدء', 'play', 'primary', id)) + btn('resettimer', 'إعادة', 'reset', 'control', id) + '</div>'
  );
}

// =========================================================
// ACTION ROUTER & EVENTS
// =========================================================
async function action(a, v) {
  const t = byId(v);
  switch (a) {
    case 'home': case 'agenda': clearAll(); tabState = 'active'; screen = 'agenda'; close(); render(true); break;
    case 'more':
      show('المزيد', '<div class="choices">' + btn('imageOcr', 'مسح صورة (OCR)', 'camera', 'choice') + navItems.filter(([k]) => !mobileNav.has(k)).map(([k, label]) => btn(k, label, k, 'choice')).join('') + '</div>');
      break;
    case 'imageOcr':
      imageOcrDialog(false);
      break;
    case 'ocrRun':
      if (ocrState.file) void runImageOcrFile(ocrState.file);
      break;
    case 'ocrReparse': {
      const txt = $('#ocrTextArea')?.value ?? ocrState.rawText;
      applyOcrParse(txt);
      break;
    }
    case 'ocrMode':
      ocrState.mode = v === 'merge' ? 'merge' : 'create';
      if (ocrState.mode === 'merge' && !ocrState.targetTaskId) {
        ocrState.targetTaskId = ocrState.matches[0]?.task.id || semesterTasks()[0]?.id || '';
      }
      imageOcrDialog(true);
      break;
    case 'calendar': clearAll(); screen = 'calendar'; close(); render(true); break;
    case 'materials': chosen = ''; typeFilter = ''; screen = 'materials'; folded.clear(); close(); render(true); break;
    case 'grades': chosen = ''; typeFilter = ''; screen = 'grades'; folded.clear(); close(); render(true); break;
    case 'matKind': matKindFilter = v || 'all'; render(); break;
    case 'gradeKind': gradeKindFilter = v || 'all'; render(); break;
    case 'whatsapp': chosen = ''; typeFilter = ''; screen = 'whatsapp'; waAutoScrollPending = true; close(); render(true); break;
    case 'waGroup':
      if (waViewMode === 'chat') { waGroupFilter = v || ''; waChatSearch = ''; waChatSearchOpen = false; waAutoScrollPending = true; }
      else waGroupFilter = waGroupFilter === v ? '' : v;
      render(true); break;
    case 'waViewMode': waViewMode = v === 'cards' ? 'cards' : 'chat'; waAutoScrollPending = waViewMode === 'chat'; render(true); break;
    case 'waChatRefresh': waAutoScrollPending = true; render(); toast('تم تحديث المحادثة'); break;
    case 'waChatToggleSearch': waChatSearchOpen = !waChatSearchOpen; if (!waChatSearchOpen) waChatSearch = ''; render(); if (waChatSearchOpen) setTimeout(() => $('#waChatSearchInput')?.focus(), 20); break;
    case 'waChatClearSearch': waChatSearch = ''; waChatSearchOpen = false; waAutoScrollPending = true; render(); break;
    case 'waChatScrollBottom': window.MasarWhatsAppChat?.scrollToBottom($('#main'), true); break;
    case 'waMsgExpand': waExpandedMsgs.has(v) ? waExpandedMsgs.delete(v) : waExpandedMsgs.add(v); render(); break;
    case 'waCat': waCatFilter = v || 'all'; render(); break;
    case 'reminderRules': reminderRulesDialog(false); break;
    case 'addRuleStage': readDraftRulesFromDOM(); draftReminderRules.stages.push({ id: 'st_' + Date.now(), label: 'قبل 3 أيام', withinDays: 3, everyHours: 12, enabled: true }); reminderRulesDialog(true); break;
    case 'delRuleStage': readDraftRulesFromDOM(); draftReminderRules.stages.splice(Number(v), 1); reminderRulesDialog(true); break;
    case 'toggleFinalMin': { readDraftRulesFromDOM(); const m = Number(v); const arr = draftReminderRules.finalMinutes || []; draftReminderRules.finalMinutes = arr.includes(m) ? arr.filter((x) => x !== m) : [...arr, m].sort((a, b) => b - a); reminderRulesDialog(true); break; }
    case 'resetRuleStages': draftReminderRules = defaultReminderRules(); reminderRulesDialog(true); break;
    case 'tab': tabState = v; render(true); break;
    case 'dashboardTab':
      clearAll();
      if (viewMode === 'board') viewMode = 'list';
      tabState = v;
      render();
      $('#main').focus({ preventScroll: true });
      $('#main').scrollIntoView({ block: 'start' });
      break;
    case 'course': courseFilter = courseFilter === v ? '' : v; close(); render(true); break;
    case 'courses': coursesDialog(); break;
    case 'fold': folded.has(v) ? folded.delete(v) : folded.add(v); render(); break;
    case 'expandLate': showAllLate = !showAllLate; render(); break;
    case 'day': chosen = v === chosen ? '' : v; screen = 'agenda'; close(); render(true); break;
    case 'pick':
      lastDialogKind = 'pick';
      month = mon(chosen || today());
      show('اختر يومًا', cal());
      break;
    case 'prev': case 'next': case 'now':
      month = a === 'now' ? mon() : new Date(month.getFullYear(), month.getMonth() + (a === 'next' ? 1 : -1), 1, 12);
      if (dlg.open && lastDialogKind === 'pick') show('اختر يومًا', cal());
      else render();
      break;
    case 'sort':
      show('ترتيب المهام', '<div class="choices">' + [['time', 'حسب الوقت'], ['subject', 'حسب المادة'], ['reverse', 'الأبعد أولًا']].map(([k, n]) => btn('order', n, sort === k ? 'check' : '', 'choice ' + (sort === k ? 'selected' : ''), k)).join('') + '</div>');
      break;
    case 'order': sort = v; dbState.settings.sort = v; dbState.settings.updatedAt = isoNow(); saveLocalState(true); close(); render(); break;
    case 'filter': {
      const renderFilter = () => show('تصفية المهام', '<form class="secondary" id="filter"><label>كلمة البحث<input dir="auto" name="q" type="search" value="' + esc(search) + '"></label><div class="quick-filters-row">' + btn('toggleWeek', 'خلال 7 أيام', '', 'control ' + (weekOnly ? 'on' : '')) + btn('toggleExams', 'امتحانات وكويزات', '', 'control ' + (examsOnly ? 'on' : '')) + '</div><div class="actions"><button type="submit" class="primary">تطبيق</button>' + btn('clear', 'مسح الكل', '', 'control', 'all') + '</div></form>');
      renderFilter();
      break;
    }
    case 'toggleWeek':
      search = $('#filter [name="q"]')?.value ?? search;
      weekOnly = !weekOnly;
      show('تصفية المهام', '<form class="secondary" id="filter"><label>كلمة البحث<input dir="auto" name="q" type="search" value="' + esc(search) + '"></label><div class="quick-filters-row">' + btn('toggleWeek', 'خلال 7 أيام', '', 'control ' + (weekOnly ? 'on' : '')) + btn('toggleExams', 'امتحانات وكويزات', '', 'control ' + (examsOnly ? 'on' : '')) + '</div><div class="actions"><button type="submit" class="primary">تطبيق</button>' + btn('clear', 'مسح الكل', '', 'control', 'all') + '</div></form>');
      render();
      break;
    case 'toggleExams':
      search = $('#filter [name="q"]')?.value ?? search;
      examsOnly = !examsOnly;
      show('تصفية المهام', '<form class="secondary" id="filter"><label>كلمة البحث<input dir="auto" name="q" type="search" value="' + esc(search) + '"></label><div class="quick-filters-row">' + btn('toggleWeek', 'خلال 7 أيام', '', 'control ' + (weekOnly ? 'on' : '')) + btn('toggleExams', 'امتحانات وكويزات', '', 'control ' + (examsOnly ? 'on' : '')) + '</div><div class="actions"><button type="submit" class="primary">تطبيق</button>' + btn('clear', 'مسح الكل', '', 'control', 'all') + '</div></form>');
      render();
      break;
    case 'clear':
      if (v === 'day') chosen = ''; else if (v === 'course') courseFilter = ''; else if (v === 'type') typeFilter = ''; else if (v === 'search') search = ''; else if (v === 'weekOnly') weekOnly = false; else if (v === 'examsOnly') examsOnly = false; else { clearAll(); matKindFilter = 'all'; gradeKindFilter = 'all'; }
      close(); render(true); break;
    case 'search':
      show('البحث', '<form class="secondary" id="lookup"><input type="search" dir="auto" name="q" placeholder="ابحث عن مهمة أو محاضرة أو درجات" value="' + esc(search) + '" autofocus><button class="primary" type="submit">بحث</button></form>');
      break;
    case 'alerts': {
      const urg = semesterTasks().filter((x) => { if (isDone(x) || isMaterial(x) || isGrade(x)) return false; const p = taskLocalParts(x); return p.hasDate && p.day <= today(); }).sort(byTime);
      show('المتأخر ومواعيد اليوم', urg.length ? '<div class="choices">' + urg.map((x) => '<button class="choice" data-act="detail" data-v="' + esc(x.id) + '">' + tile(courseById(x.courseId)) + '<span><bdi>' + esc(x.title) + '</bdi><small>' + diffWords(x) + '</small></span></button>').join('') + '</div>' : '<p class="quiet">لا توجد مواعيد متأخرة أو اليوم ✓</p>');
      break;
    }
    case 'new': showEdit(null); break;
    case 'moveSection': {
      const [tid, dest] = String(v || '').split('|');
      const target = byId(tid);
      if (!target) return;
      let labelDest = '';
      if (dest === 'grade') {
        target.type = 'grade'; target.dueAt = '';
        if (target.sourceType === 'whatsapp') target.sourceType = 'whatsapp_moved';
        labelDest = 'الدرجات';
      } else if (dest === 'material') {
        target.type = 'material'; target.dueAt = '';
        if (target.sourceType === 'whatsapp') target.sourceType = 'whatsapp_moved';
        labelDest = 'المحاضرات';
      } else if (dest === 'whatsapp') {
        target.type = 'wa_notice'; target.sourceType = 'whatsapp';
        labelDest = 'واتساب';
      } else {
        if (isMaterial(target) || isGrade(target) || target.type === 'wa_notice') target.type = 'assignment';
        if (target.sourceType === 'whatsapp') target.sourceType = 'whatsapp_moved';
        labelDest = 'الجدول';
      }
      target.updatedAt = isoNow();
      saveLocalState(true);
      render();
      showDetail(target);
      toast('تم النقل إلى قسم «' + labelDest + '» ومزامنته ✓');
      break;
    }
    case 'detail': showDetail(t); break;
    case 'edit': showEdit(t); break;
    case 'viewMode':
      viewMode = v === 'board' ? 'board' : 'list';
      try { localStorage.setItem('msr.mobile.viewMode', viewMode); } catch {}
      render();
      break;
    case 'pickMonth':
      {
        const mIdx = Number(v);
        if (!Number.isInteger(mIdx) || mIdx < 0 || mIdx > 11) break;
        month = new Date(month.getFullYear(), mIdx, 1, 12);
      }
      render();
      break;
    case 'setStatus': {
      const [tid, nextSt] = String(v || '').split('|');
      setTaskStatus(tid, nextSt);
      break;
    }
    case 'markAllDone': {
      const visible = semesterDeliverables().filter((x) => !isDone(x) && matches(x) && (!chosen || taskLocalParts(x).day === chosen));
      if (!visible.length) break;
      if (!confirm('تحديد ' + visible.length + ' مهمة كمكتملة؟')) break;
      const now = isoNow();
      for (const x of visible) {
        x.status = 'done';
        x.completedAt = now;
        x.updatedAt = now;
        if (focusSession?.id === x.id) focusSession = null;
      }
      saveLocalState(true);
      playChime();
      celebrateBadge('رائع! أنجزت كل المهام المعروضة', visible.length + ' مهمة مكتملة');
      render();
      toast('تم إكمال ' + visible.length + ' مهمة ✓ (جاري المزامنة)');
      break;
    }
    case 'dismissCelebrate': {
      clearTimeout(celebrateTimer);
      const cb = $('#celebrate');
      if (cb) { cb.classList.remove('show'); cb.hidden = true; }
      break;
    }
    case 'done':
      if (!t) return;
      setTaskStatus(t.id, isDone(t) ? 'todo' : 'done');
      close();
      break;
    case 'delete':
      if (!t) return;
      dbState.tasks = dbState.tasks.filter((x) => x.id !== t.id);
      dbState.deletedIds[t.id] = isoNow();
      saveLocalState(true);
      close(); render(); toast('تم الحذف ✓');
      break;
    case 'delCourse':
      dbState.courses = dbState.courses.filter((c) => c.id !== v);
      dbState.deletedIds[v] = isoNow();
      dbState.tasks.forEach((x) => { if (x.courseId === v) { x.courseId = ''; x.updatedAt = isoNow(); } });
      if (courseFilter === v) courseFilter = '';
      saveLocalState(true);
      coursesDialog(); render();
      break;
    case 'delReq': {
      const [tid, rid] = v.split('|');
      const target = byId(tid);
      if (!target) return;
      target.requirements = (target.requirements || []).filter((r) => r.id !== rid);
      target.updatedAt = isoNow();
      saveLocalState(true);
      showDetail(target);
      break;
    }
    case 'openCloudFile': {
      const [fid, fname] = v.split('|');
      await openCloudSyncedFile(fid, fname);
      break;
    }
    case 'previewModal': {
      const [tid, aid] = String(v || '').split('|');
      const target = byId(tid);
      const att = target && ((target.attachments || []).find((a) => a.id === aid) || (target.attachments || [])[0]);
      if (!target || !att) return;
      const spec = buildMobilePreview(att);
      if (!spec) {
        show('معاينة: ' + esc(att.name), '<div class="panel"><p class="quiet">لمعاينة هذا الملف مباشرة، اسحب ملفات Shared من إضافة الكمبيوتر (الخطوة 3) وسيتم مزامنته تلقائياً مع موبايلك.</p></div>');
        return;
      }
      if (spec.mode === 'cloud') {
        if (!currentUser || !fbDb || !fbModules) {
          show('معاينة: ' + esc(att.name), '<div class="panel"><p class="quiet">سجّل الدخول بحساب جوجل وأنت متصل بالإنترنت لمعاينة هذا الملف من السحابة.</p></div>');
          return;
        }
        revokePreviewBlob();
        show('معاينة: ' + esc(att.name), '<div id="cloudPvBox" class="panel">جاري تحميل المعاينة من السحابة...</div>');
        dlg.className = 'preview-modal';
        try {
          const ref = fbModules.doc(fbDb, 'users', currentUser.uid, 'files', spec.localFileId);
          const snap = await fbModules.getDoc(ref);
          const box = $('#cloudPvBox');
          if (!box || !dlg.open) return;
          if (!snap.exists()) { box.textContent = 'الملف محفوظ على الكمبيوتر فقط (أكبر من 600 KB).'; return; }
          const d = snap.data(), bin = atob(d.base64Data || ''), bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          if (!dlg.open) return;
          const safeBlobMime = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(String(d.mimeType || '').split(';')[0].trim().toLowerCase())
            ? String(d.mimeType).split(';')[0].trim().toLowerCase()
            : 'application/octet-stream';
          const canInlineBlob = safeBlobMime !== 'application/octet-stream';
          activePreviewBlobUrl = URL.createObjectURL(new Blob([bytes], { type: safeBlobMime }));
          box.className = 'preview-box';
          box.innerHTML = '<div class="preview-bar"><strong>' + esc(att.name) + '</strong><a class="control" style="min-height:30px;padding:0 10px;text-decoration:none" href="' + activePreviewBlobUrl + '" download="' + esc(att.name) + '">تحميل الملف</a></div>' +
            (canInlineBlob
              ? (spec.isImg ? '<img class="preview-img" src="' + activePreviewBlobUrl + '">' : '<iframe class="preview-frame" sandbox="" src="' + activePreviewBlobUrl + '"></iframe>')
              : '<div class="panel"><p class="quiet">نوع الملف غير قابل للمعاينة الآمنة داخل التطبيق — اضغط «تحميل الملف».</p></div>');
        } catch (err) {
          const box = $('#cloudPvBox');
          if (box) box.textContent = 'تعذر تحميل المعاينة: ' + (err?.message || err);
          toast('تعذر تحميل المعاينة');
        }
      } else {
        const media = spec.mode === 'img'
          ? '<img class="preview-img" src="' + esc(spec.url) + '">'
          : '<iframe class="preview-frame" src="' + esc(spec.url) + '"></iframe>';
        const extHref = safeHttpUrl(att.originalUrl) || safeHttpUrl(spec.url);
        const extLink = extHref ? '<a class="control" style="min-height:30px;padding:0 10px;text-decoration:none" href="' + esc(extHref) + '" target="_blank" rel="noopener noreferrer">فتح خارجي</a>' : '';
        show('معاينة: ' + esc(att.name), '<div class="preview-box"><div class="preview-bar"><strong>' + esc(att.name) + '</strong>' + extLink + '</div>' + media + '</div>');
        dlg.className = 'preview-modal';
      }
      break;
    }
    case 'timer': timerPane(byId(focusSession?.id) || upcomingTasks()[0] || activeTasks()[0], timerPresetMins, focusSession?.id === ''); break;
    case 'focus': timerPane(t); break;
    case 'preset': {
      const selected = $('#focusitem')?.value;
      timerPresetMins = Math.max(1, Number(v) || 25);
      focusSession = null;
      timerPane(byId(selected), timerPresetMins, !selected);
      nav();
      break;
    }
    case 'run': {
      const target = byId($('#focusitem')?.value ?? v);
      const id = target?.id || '';
      const saved = focusSession?.id === id && remaining() > 0;
      const dur = saved ? remaining() : timerPresetMins * 60;
      focusSession = { id, total: saved ? focusSession.total : dur, left: dur, end: Date.now() + dur * 1000 };
      timerPane(target, timerPresetMins, !id); nav(); break;
    }
    case 'pause':
      if (focusSession) focusSession = { ...focusSession, left: remaining(), end: null };
      timerPane(t, timerPresetMins, !v); nav(); break;
    case 'resettimer': focusSession = null; timerPane(t, timerPresetMins, !v); nav(); break;
    case 'setting': settingsDialog(); break;
    case 'cloudSync': cloudDialog(); break;
    case 'googleLogin': await signInWithGoogle(); break;
    case 'googleLogout':
      if (fbAuth && fbModules) await fbModules.signOut(fbAuth);
      currentUser = null;
      localStorage.removeItem(LS_STATE);
      localStorage.removeItem(LS_PENDING);
      localStorage.removeItem(LS_SENT_NTF);
      if (fbDb && fbModules?.terminate) { await fbModules.terminate(fbDb).catch(() => {}); }
      if (fbDb && fbModules?.clearIndexedDbPersistence) { await fbModules.clearIndexedDbPersistence(fbDb).catch(() => {}); }
      if ('caches' in window) { caches.delete(ALERTS_CACHE_NAME).catch(() => {}); }
      dbState = defaultState();
      updateSyncPill('offline', 'سجّل بجوجل'); close(); render(); toast('تم تسجيل الخروج ومسح البيانات المحلية');
      break;
    case 'syncNow': {
      const res = await pushStateToCloud();
      if (res && res.ok) toast('تمت المزامنة بنجاح ✓');
      else toast('لم تتم المزامنة: ' + (res?.reason || 'تحقق من الاتصال'));
      break;
    }
    case 'checkMobileUpdate':
      try {
        try { sessionStorage.removeItem('masar_reloaded_build'); } catch {}
        toast('جاري فحص التحديثات...');
        const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) { toast('الإصدار الحالي v' + APP_VERSION + ' هو الأحدث المتاح حالياً.'); break; }
        const remote = await r.json();
        if (remote.version === APP_VERSION && remote.build === APP_BUILD) {
          toast('تطبيق الموبايل على أحدث إصدار بالفعل ✓ (v' + APP_VERSION + ')');
        } else {
          toast('يوجد تحديث جديد v' + (remote.version || '') + ' — جاري التحديث...');
          if (swReg) { try { await swReg.update(); } catch {} }
          if ('caches' in window) {
            const ks = await caches.keys();
            await Promise.all(ks.filter((k) => k !== ALERTS_CACHE_NAME).map((k) => caches.delete(k)));
          }
          setTimeout(() => location.reload(), 650);
        }
      } catch { toast('تعذر فحص التحديثات (تأكد من الاتصال بالإنترنت)'); }
      break;
    case 'toggleMobileSound':
      dbState.settings.soundEnabled = dbState.settings.soundEnabled === false;
      dbState.settings.updatedAt = isoNow();
      saveLocalState(true);
      if (dbState.settings.soundEnabled) playChime();
      settingsDialog();
      toast(dbState.settings.soundEnabled ? 'تم تفعيل صوت التنبيهات 🔊' : 'تم إيقاف صوت التنبيهات');
      break;
    case 'enableNotifs': {
      if (!('Notification' in window)) { toast('المتصفح لا يدعم الإشعارات'); return; }
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (perm === 'granted') {
        await syncAlertsCacheForSW();
        await registerPeriodicAlertSync();
        const res = await showMobileNotification(
          'مسار — إشعار تجريبي 🔔',
          'تمام! كده هتوصلك إشعارات مواعيدك وامتحاناتك في شريط إشعارات الموبايل بصوت واهتزاز ✓',
          { tag: 'masar-test-' + Date.now() }
        );
        if (res.ok) toast('تم إرسال الإشعار لشريط إشعارات الموبايل ✓');
        else toast('تم منح الإذن لكن تعذر عرض الإشعار: ' + (res.reason || ''));
        if (lastDialogKind === 'settings') settingsDialog();
        else if (lastDialogKind === 'cloud') cloudDialog();
        else render();
      } else {
        toast('الإشعارات محظورة — افتح إعدادات المتصفح/الموبايل واسمح بإشعارات مسار');
        if (lastDialogKind === 'settings') settingsDialog();
        else if (lastDialogKind === 'cloud') cloudDialog();
      }
      break;
    }
    case 'installPwa':
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        render();
      }
      break;
    case 'theme': dbState.settings.theme = v; dbState.settings.updatedAt = isoNow(); saveLocalState(true); nav(); settingsDialog(); break;
    case 'density': compact = v === '1'; dbState.settings.compact = compact; dbState.settings.updatedAt = isoNow(); saveLocalState(true); render(); settingsDialog(); break;
    case 'toggleReviewed':
      if (!t) return;
      t.reviewed = !Boolean(t.reviewed);
      t.updatedAt = isoNow();
      saveLocalState(true);
      render();
      toast(t.reviewed ? 'تم تعليم المحاضرة كمُراجَعة ✓' : 'تم إلغاء علامة المراجعة');
      break;
    case 'exportMobileIcs': {
      const escIcs = (s) => String(s || '').replace(/\r\n?/g, '\n').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
      const toIcsDt = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
      const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Masar Mobile//Academic Tracker//EN', 'CALSCALE:GREGORIAN'];
      const stamp = toIcsDt(new Date());
      for (const x of semesterDeliverables()) {
        if (isDone(x) || !x.dueAt) continue;
        const due = new Date(x.dueAt);
        if (Number.isNaN(due.getTime())) continue;
        const st = new Date(due.getTime() - 30 * 60000);
        const cn = courseById(x.courseId)?.name || '';
        const notesTxt = String(x.notes || '');
        const locParts = [];
        for (const rx of [/(?:المبنى|Building)\s*[:：]\s*([^|\n]+)/i, /(?:القاعة|اللجنة|Room|Hall)\s*[:：]\s*([^|\n]+)/i]) {
          const lm = notesTxt.match(rx);
          if (lm && lm[1].trim()) locParts.push(lm[1].trim());
        }
        let locStr = String(x.location || locParts.join(' — ')).trim();
        const seatStr = String(x.seatNumber || '').trim();
        if (seatStr && !locStr.includes(seatStr)) {
          locStr = locStr ? (locStr + ' — مقعد ' + seatStr) : ('مقعد ' + seatStr);
        }
        lines.push('BEGIN:VEVENT', 'UID:' + x.id + '@masar.mobile', 'DTSTAMP:' + stamp, 'DTSTART:' + toIcsDt(st), 'DTEND:' + toIcsDt(due),
          'SUMMARY:' + escIcs((cn ? '[' + cn + '] ' : '') + (x.title || '')),
          'DESCRIPTION:' + escIcs(notesTxt),
          ...(locStr ? ['LOCATION:' + escIcs(locStr)] : []),
          ...(x.type === 'exam'
            ? ['BEGIN:VALARM', 'TRIGGER:-PT24H', 'ACTION:DISPLAY', 'DESCRIPTION:' + escIcs(x.title || ''), 'END:VALARM',
               'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:' + escIcs(x.title || ''), 'END:VALARM']
            : ['BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:' + escIcs(x.title || ''), 'END:VALARM']),
          'END:VEVENT');
      }
      lines.push('END:VCALENDAR');
      const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = u; a.download = 'masar-schedule.ics'; a.click();
      setTimeout(() => URL.revokeObjectURL(u), 30000);
      toast('تم تصدير ملف التقويم .ics ✓');
      break;
    }
    case 'backupExport': {
      const blob = new Blob([JSON.stringify(dbState, null, 2)], { type: 'application/json' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = u; a.download = 'masar-mobile-backup.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(u), 30000);
      break;
    }
    case 'close': close(); break;
  }
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) void action(b.dataset.act, b.dataset.v);
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset?.reqToggle) {
    const [tid, rid] = el.dataset.reqToggle.split('|');
    const target = byId(tid);
    if (!target) return;
    target.requirements = (target.requirements || []).map((r) => (r.id === rid ? { ...r, done: el.checked } : r));
    target.updatedAt = isoNow();
    saveLocalState(true);
    showDetail(target);
  } else if (el.id === 'ocrImageInput') {
    const file = el.files?.[0];
    if (file) void runImageOcrFile(file);
    el.value = '';
  } else if (el.id === 'ocrTargetSelect') {
    ocrState.targetTaskId = String(el.value || '');
    refreshOcrDiffSlot();
  } else if (el.id === 'backupImportInput') {
    const file = el.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (Array.isArray(parsed.tasks)) {
        mergeCloudSnapshot(parsed);
        saveLocalState(true);
        close(); render(true); toast('تم استيراد النسخة الاحتياطية ✓');
      } else {
        toast('ملف النسخة الاحتياطية لا يحتوي على مهام صالحة');
      }
    } catch { toast('ملف غير صالح'); }
    el.value = '';
  }
});

let waSearchDeb = null;
document.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'waChatSearchInput') {
    waChatSearch = String(e.target.value || '');
    clearTimeout(waSearchDeb);
    waSearchDeb = setTimeout(() => {
      if (window.MasarWhatsAppChat?.updateSearchResults) {
        const allWa = semesterWhatsApp();
        const chatMap = dbState.whatsappChats || {};
        const groups = [...new Set([...(dbState.settings.monitoredWhatsAppGroups || []), ...Object.keys(chatMap), ...allWa.map(waGroupName)])].filter(Boolean);
        const activeGroup = waGroupFilter || groups[0] || '';
        window.MasarWhatsAppChat.updateSearchResults($('#main'), {
          groupName: activeGroup,
          whatsappChats: chatMap,
          waTasks: allWa,
          isLight: dbState.settings?.theme === 'light',
          loading: waChatLoading,
          searchQuery: waChatSearch,
          searchOpen: waChatSearchOpen,
          expandedIds: waExpandedMsgs,
          allowComposer: true,
          renderAttachment: renderMobileWaAttachment,
        });
      }
    }, 60);
  }
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, fd = new FormData(f);
  if (f.id === 'edit') {
    const title = String(fd.get('title') || '').trim();
    if (!title) return;
    const typeVal = String(fd.get('type') || 'assignment');
    const when = String(fd.get('when') || '').trim();
    const hour = String(fd.get('hour') || '23:59').trim() || '23:59';
    let dueAt = '';
    if (when && typeVal !== 'material' && typeVal !== 'grade') {
      const d = new Date(when + 'T' + hour);
      if (!Number.isNaN(d.getTime())) dueAt = d.toISOString();
    }
    const now = isoNow();
    const locVal = String(fd.get('location') || '').trim().slice(0, 240);
    const seatVal = String(fd.get('seatNumber') || '').trim().slice(0, 40);
    if (f.dataset.id) {
      const target = byId(f.dataset.id);
      if (target) {
        Object.assign(target, { title, courseId: String(fd.get('course') || ''), type: typeVal, dueAt, location: locVal, seatNumber: seatVal, notes: String(fd.get('notes') || '').trim(), updatedAt: now });
      }
    } else {
      dbState.tasks.push({
        id: uid('task'), semesterId: activeSemester()?.id || 'sem_current', courseId: String(fd.get('course') || ''),
        author: '', title, type: typeVal, priority: typeVal === 'exam' ? 'high' : 'medium', status: 'todo',
        dueAt, location: locVal, seatNumber: seatVal, notes: String(fd.get('notes') || '').trim(), requirements: [], attachments: [],
        sourceType: 'mobile', sourceName: 'موبايل مسار', createdAt: now, updatedAt: now
      });
    }
    saveLocalState(true);
    close();
    if (typeVal === 'material') screen = 'materials';
    else if (typeVal === 'grade') screen = 'grades';
    render(true);
    toast('تم الحفظ والمزامنة ✓');
  } else if (f.id === 'addCourseForm') {
    const name = String(fd.get('cname') || '').trim();
    if (!name) return;
    const now = isoNow();
    dbState.courses.push({
      id: uid('crs'), semesterId: activeSemester()?.id || 'sem_current', name, code: '',
      color: REF_PALETTE[dbState.courses.length % REF_PALETTE.length],
      icon: REF_ICONS[dbState.courses.length % REF_ICONS.length], createdAt: now, updatedAt: now
    });
    saveLocalState(true); coursesDialog(); render();
  } else if (f.id === 'addReqForm') {
    const target = byId(f.dataset.id), txt = String(fd.get('reqText') || '').trim();
    if (!target || !txt) return;
    target.requirements = [...(target.requirements || []), { id: uid('req'), text: txt, done: false }];
    target.updatedAt = isoNow();
    saveLocalState(true); showDetail(target);
  } else if (f.id === 'filter' || f.id === 'lookup') {
    search = String(fd.get('q') || '').trim();
    if (screen === 'calendar') screen = 'agenda';
    close(); render(true);
  } else if (f.id === 'reminderRulesForm') {
    dbState.settings.reminderRules = readDraftRulesFromDOM();
    dbState.settings.updatedAt = isoNow();
    saveLocalState(true);
    toast('تم حفظ جدول التنبيهات المخصص ومزامنته ✓');
    settingsDialog();
  } else if (f.id === 'ocrBatchForm') {
    const rows = ocrState.rows || [];
    const now = isoNow();
    let updatedCnt = 0;
    let createdCnt = 0;
    for (let idx = 0; idx < rows.length; idx++) {
      if (!fd.get('inc_' + idx)) continue;
      const base = rows[idx];
      const targetId = String(fd.get('target_' + idx) || '').trim();
      const locVal = String(fd.get('loc_' + idx) || '').trim().slice(0, 240);
      const seatVal = String(fd.get('seat_' + idx) || '').trim().slice(0, 40);
      const editedRow = { ...base, location: locVal, seatNumber: seatVal };
      if (targetId) {
        const target = byId(targetId);
        if (!target) continue;
        const pv = window.MasarImageOcr.computeRowMergePreview(target, editedRow);
        if (pv.deadlineChanged && pv.previousDueAt) {
          target.deadlineHistory = [...(target.deadlineHistory || []), {
            previousDueAt: pv.previousDueAt, newDueAt: pv.nextDueAt, changedAt: now, sourceName: 'مسح جدول امتحانات (OCR)'
          }];
          target.snoozedUntil = '';
        }
        if (pv.patch.dueAt) target.dueAt = pv.patch.dueAt;
        target.courseId = pv.patch.courseId;
        target.location = pv.patch.location;
        target.seatNumber = pv.patch.seatNumber;
        target.notes = pv.patch.notes;
        target.updatedAt = now;
        updatedCnt++;
      } else {
        dbState.tasks.push({
          id: uid('task'), semesterId: activeSemester()?.id || 'sem_current', courseId: editedRow.courseId,
          author: '', title: editedRow.title, type: 'exam', priority: 'high', status: 'todo',
          dueAt: editedRow.dueAt, location: editedRow.location, seatNumber: editedRow.seatNumber,
          deadlineHistory: [], notes: editedRow.notes, requirements: [], attachments: [],
          sourceType: 'ocr', sourceName: 'مسح جدول امتحانات (OCR)', createdAt: now, updatedAt: now
        });
        createdCnt++;
      }
    }
    saveLocalState(true);
    close(); render(true);
    toast('تم تحديث ' + updatedCnt + ' امتحان (القاعة والمقعد)' + (createdCnt ? ' وإضافة ' + createdCnt + ' جديد' : '') + ' ✓');
  } else if (f.id === 'ocrForm') {
    const title = String(fd.get('title') || '').trim();
    if (!title) return;
    const typeVal = String(fd.get('type') || 'assignment');
    const courseVal = String(fd.get('course') || '');
    const when = String(fd.get('when') || '').trim();
    const hour = String(fd.get('hour') || '23:59').trim() || '23:59';
    let dueAt = '';
    if (when && typeVal !== 'material' && typeVal !== 'grade') {
      const d = new Date(when + 'T' + hour);
      if (!Number.isNaN(d.getTime())) dueAt = d.toISOString();
    }
    const notesVal = String(fd.get('notes') || '').trim();
    const locVal = String(fd.get('location') || '').trim().slice(0, 240);
    const seatVal = String(fd.get('seatNumber') || '').trim().slice(0, 40);
    const now = isoNow();
    if (ocrState.mode === 'merge' && ocrState.targetTaskId) {
      const target = byId(ocrState.targetTaskId);
      if (!target) { toast('اختر المهمة المطلوب تحديثها'); return; }
      const pv = window.MasarImageOcr.computeMergePreview(target, ocrState.parsed, {
        title, courseId: courseVal, type: typeVal, dueAt, notes: notesVal, location: locVal, seatNumber: seatVal, requirements: ocrState.parsed?.requirements || []
      });
      if (pv.deadlineUpdatedFrom) {
        target.deadlineHistory = [...(target.deadlineHistory || []), {
          previousDueAt: pv.previousDueAt, newDueAt: pv.nextDueAt, changedAt: now, sourceName: 'مسح صورة (OCR)'
        }];
      }
      if (pv.patch.dueAt) target.dueAt = pv.patch.dueAt;
      if (pv.deadlineChanged) target.snoozedUntil = '';
      if (pv.patch.location) target.location = pv.patch.location;
      if (pv.patch.seatNumber) target.seatNumber = pv.patch.seatNumber;
      target.courseId = pv.patch.courseId;
      target.type = pv.patch.type;
      target.notes = pv.patch.notes;
      if (pv.newRequirements.length) {
        target.requirements = [...(target.requirements || []), ...pv.newRequirements.map((txt) => ({ id: uid('req'), text: txt, done: false }))];
      }
      target.updatedAt = now;
      saveLocalState(true);
      close(); render(true);
      toast('تم تحديث المهمة ودمج المعلومات الجديدة ✓');
    } else {
      dbState.tasks.push({
        id: uid('task'), semesterId: activeSemester()?.id || 'sem_current', courseId: courseVal,
        author: '', title, type: typeVal, priority: typeVal === 'exam' ? 'high' : 'medium', status: 'todo',
        dueAt, location: locVal, seatNumber: seatVal, deadlineHistory: [], notes: notesVal,
        requirements: (ocrState.parsed?.requirements || []).map((txt) => ({ id: uid('req'), text: txt, done: false })),
        attachments: [], sourceType: 'ocr', sourceName: 'مسح صورة (OCR)', createdAt: now, updatedAt: now
      });
      saveLocalState(true);
      close();
      if (typeVal === 'material') screen = 'materials';
      else if (typeVal === 'grade') screen = 'grades';
      render(true);
      toast('تمت إضافة المهمة من الصورة ✓');
    }
  } else if (f.id === 'waChatComposerForm') {
    const grp = String(fd.get('groupName') || '').trim().slice(0, 120);
    const txt = String(fd.get('text') || '').trim().slice(0, 2000);
    if (!grp || !txt || ['__proto__', 'constructor', 'prototype'].includes(grp.toLowerCase())) return;
    const now = isoNow();
    const chats = { ...(dbState.whatsappChats || {}) };
    const existing = Object.hasOwn(chats, grp) ? chats[grp] : { groupName: grp, subtitle: '', membersCount: 0, lastSyncedAt: now, messages: [] };
    const msgId = uid('wam');
    const msgObj = { id: msgId, externalMessageId: 'local:' + msgId, groupName: grp, sender: 'أنت', direction: 'out', status: 'read', text: txt, timestamp: now, quotedSender: '', quotedText: '', attachments: [], linkedTaskId: '' };
    chats[grp] = { ...existing, lastSyncedAt: now, messages: [...(existing.messages || []), msgObj].slice(-150) };
    dbState.whatsappChats = chats;
    saveLocalState(true);
    waAutoScrollPending = true;
    render();
    $('#waChatComposerForm input[name="text"]')?.focus();
  } else if (f.id === 'fbCfgForm') {
    const parsed = parseFirebaseConfigInput(fd.get('cfgText'));
    if (!parsed) { toast('تأكد من لصق apiKey و projectId بشكل صحيح'); return; }
    localStorage.setItem(LS_FBCFG, JSON.stringify(parsed));
    fbConfig = parsed;
    toast('تم حفظ إعدادات Firebase ✓ جاري الاتصال...');
    close();
    await initFirebase();
  }
});

// Paste image directly into OCR dialog (Ctrl+V)
document.addEventListener('paste', (e) => {
  if (!dlg.open || lastDialogKind !== 'ocr') return;
  const items = [...(e.clipboardData?.items || [])];
  const imgItem = items.find((it) => it.kind === 'file' && /^image\//i.test(it.type));
  if (imgItem) {
    const file = imgItem.getAsFile();
    if (file) { e.preventDefault(); void runImageOcrFile(file); }
  }
});

// Kanban drag-and-drop status transitions
document.addEventListener('dragstart', (e) => {
  const card = e.target.closest?.('.kanban-card[data-task-id]');
  if (!card) return;
  draggingTaskId = card.dataset.taskId;
  card.classList.add('dragging');
  try {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', draggingTaskId);
  } catch {}
});
document.addEventListener('dragover', (e) => {
  const col = e.target.closest?.('.kanban-col[data-drop-status]');
  if (!col || !draggingTaskId) return;
  e.preventDefault();
  try { e.dataTransfer.dropEffect = 'move'; } catch {}
  $$('.kanban-col.drag-over').forEach((el) => { if (el !== col) el.classList.remove('drag-over'); });
  col.classList.add('drag-over');
});
document.addEventListener('dragleave', (e) => {
  const col = e.target.closest?.('.kanban-col[data-drop-status]');
  if (col && !col.contains(e.relatedTarget)) col.classList.remove('drag-over');
});
document.addEventListener('drop', (e) => {
  const col = e.target.closest?.('.kanban-col[data-drop-status]');
  if (!col) return;
  e.preventDefault();
  col.classList.remove('drag-over');
  const taskId = draggingTaskId;
  draggingTaskId = null;
  if (taskId) setTaskStatus(taskId, col.dataset.dropStatus);
});
document.addEventListener('dragend', () => {
  draggingTaskId = null;
  $$('.kanban-card.dragging').forEach((el) => el.classList.remove('dragging'));
  $$('.kanban-col.drag-over').forEach((el) => el.classList.remove('drag-over'));
});

// =========================================================
// BOOTSTRAP, SERVICE WORKER, ONLINE/OFFLINE & TIMERS
// =========================================================
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  render();
});
window.addEventListener('online', () => {
  updateSyncPill('idle', 'عاد الاتصال...');
  if (!fbApp && fbConfig) void initFirebase();
  else scheduleCloudPush();
});
window.addEventListener('offline', () => {
  updateSyncPill('offline', 'أوفلاين ✓');
});
let lastUpdateCheckMs = 0;
async function autoCheckForMobileUpdate() {
  if (!navigator.onLine) return;
  if (Date.now() - lastUpdateCheckMs < 180000) return;
  lastUpdateCheckMs = Date.now();
  try {
    const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const remote = await r.json();
    if (!remote || !remote.version || !remote.build) return;
    if (remote.version === APP_VERSION && remote.build === APP_BUILD) return;
    try {
      if (sessionStorage.getItem('masar_reloaded_build') === String(remote.build)) return;
      sessionStorage.setItem('masar_reloaded_build', String(remote.build));
    } catch {}
    toast('جاري تحديث مسار تلقائياً إلى v' + remote.version + '...');
    if (swReg) { try { await swReg.update(); } catch {} }
    if ('caches' in window) {
      const ks = await caches.keys();
      await Promise.all(ks.map((k) => caches.delete(k)));
    }
    setTimeout(() => location.reload(), 600);
  } catch {}
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    checkUpcomingDeadlinesForMobileAlerts();
    void autoCheckForMobileUpdate();
  }
});

setInterval(() => {
  refreshDashboardClock();
  if (focusSession?.end) {
    const left = remaining();
    const tEl = $('#tick'), nEl = $('#ticknav');
    if (tEl) tEl.textContent = fmt(left);
    if (nEl) nEl.textContent = fmt(left);
    refreshDashboardTimer();
    if (left <= 0) {
      focusSession = null;
      playChime();
      void showMobileNotification('مسار — انتهت جلسة التركيز! 🎉', 'ممتاز! خذ راحة قصيرة أو كمّل مهمتك.');
      nav();
      if (tEl) timerPane(byId($('#focusitem')?.value), timerPresetMins, !$('#focusitem')?.value);
    }
  }
}, 1000);
setInterval(checkUpcomingDeadlinesForMobileAlerts, 60000);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    swReg = reg;
    void registerPeriodicAlertSync(reg);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', (ev) => {
    if (ev.data && ev.data.type === 'OPEN_TASK' && ev.data.taskId) {
      const target = byId(ev.data.taskId);
      if (target) showDetail(target);
    }
  });
}

function openTaskFromHash() {
  try {
    if (location.hash && location.hash.startsWith('#task=')) {
      const tid = decodeURIComponent(location.hash.slice(6));
      history.replaceState(null, '', location.pathname + location.search);
      const target = byId(tid);
      if (target) showDetail(target);
    }
  } catch {}
}

render();
void syncAlertsCacheForSW();
void initFirebase();
setTimeout(() => { openTaskFromHash(); void autoCheckForMobileUpdate(); }, 1200);
