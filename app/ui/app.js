'use strict';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// Exact SVG iconography from Masar-UI reference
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
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  more: '<circle cx="6" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13.5" r="3.5"/>'
};

const icon = (k, cls = '', sz = 20) => {
  if (window.MasarUiCore && typeof window.MasarUiCore.iconSvg === 'function') {
    const svg = window.MasarUiCore.iconSvg(k, sz);
    return cls ? svg.replace('<svg ', '<svg class="' + cls + '" ') : svg;
  }
  return '<svg aria-hidden="true" class="ic ' + cls + '" viewBox="0 0 24 24">' + (art[k] || art.file) + '</svg>';
};
$$('[data-icon]').forEach((e) => e.insertAdjacentHTML('afterbegin', icon(e.dataset.icon)));

const esc = (x) => String(x ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const pad = (x) => ('0' + x).slice(-2);
const dateKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const asDate = (s) => new Date(s + 'T12:00');
const dayAt = (n, d = new Date()) => dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
const today = () => dayAt(0);
const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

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

let cloudLoginIv = null;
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
function getReminderRules() {
  const r = dbState.settings?.reminderRules;
  if (r && Array.isArray(r.stages)) return r;
  return defaultReminderRules();
}
function describeEveryHours(h) {
  const n = Number(h) || 24;
  if (n === 48) return 'كل يومين';
  if (n === 24) return 'مرة كل يوم';
  if (n === 12) return 'مرتين يومياً (كل 12 س)';
  if (n === 8) return '3 مرات يومياً (كل 8 س)';
  if (n === 6) return 'كل 6 ساعات';
  if (n === 4) return 'كل 4 ساعات';
  if (n === 3) return 'كل 3 ساعات';
  if (n === 2) return 'كل ساعتين';
  if (n === 1) return 'كل ساعة';
  return 'كل ' + n + ' ساعة';
}
function summarizeReminderRules(r) {
  if (!r || !r.enabled) return 'التنبيهات التلقائية المجدولة متوقفة حالياً.';
  const parts = (r.stages || []).filter((s) => s.enabled).sort((a, b) => Number(b.withinDays) - Number(a.withinDays)).map((s) => {
    const w = Number(s.withinDays) === 1 ? 'في نفس اليوم' : ('قبل ' + s.withinDays + ' يوم');
    return w + ': ' + describeEveryHours(s.everyHours);
  });
  const fins = (r.finalMinutes || []).map((m) => (Number(m) === 0 ? 'عند الموعد' : Number(m) === 60 ? 'قبل ساعة' : Number(m) === 180 ? 'قبل 3 ساعات' : ('قبل ' + m + ' د')));
  if (fins.length) parts.push('عاجل: ' + fins.join('، '));
  return parts.length ? parts.join(' ← ') : 'لم يتم تفعيل أي مرحلة بعد.';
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

const safeHttpUrl = (u) => {
  const s = String(u || '').trim();
  return (s.startsWith('https://') || s.startsWith('http://')) ? s : '';
};
const safeHexColor = (c, fallback = '#5b6bf0') => /^#[0-9a-f]{6}$/i.test(String(c || '').trim()) ? String(c).trim() : fallback;

function buildAttachmentPreview(a) {
  if (!a) return null;
  const name = String(a.name || '');
  const isImg = /\.(png|jpe?g|webp|gif|bmp)$/i.test(name);
  if (a.localFileId) {
    const base = apiDirectUrl('/api/files/' + encodeURIComponent(a.localFileId));
    return { mode: isImg ? 'img' : 'iframe', url: isImg ? base : (base + '#view=FitH'), local: true, name };
  }
  const raw = safeHttpUrl(a.previewUrl || a.originalUrl || '');
  if (!raw) return null;
  const gdrive = raw.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
  if (gdrive) {
    return { mode: 'iframe', url: 'https://drive.google.com/file/d/' + gdrive[1] + '/preview', local: false, name };
  }
  try {
    const parsedHost = new URL(raw).hostname.toLowerCase();
    if (parsedHost === 'sharepoint.com' || parsedHost.endsWith('.sharepoint.com')) {
      let view = raw;
      const dlMatch = raw.match(/^(https:\/\/[^/]+).*?SourceUrl=([^&]+)/i);
      if (dlMatch) {
        try { view = dlMatch[1] + decodeURIComponent(dlMatch[2]); } catch {}
      }
      const safeView = safeHttpUrl(view) || raw;
      const sep = safeView.includes('?') ? '&' : '?';
      return { mode: 'iframe', url: safeView.includes('web=1') ? safeView : (safeView + sep + 'web=1'), local: false, name, externalUrl: raw };
    }
  } catch {}
  if (isImg) return { mode: 'img', url: raw, local: false, name };
  if (/\.pdf(\?|$)/i.test(raw)) return { mode: 'iframe', url: raw, local: false, name };
  return null;
}

function previewBoxHTML(t, att, fullscreen = false) {
  const spec = buildAttachmentPreview(att);
  if (!spec) {
    return '<div class="panel" style="font-size:.85rem;line-height:1.6"><strong>المعاينة الفورية غير متوفرة لهذا الملف بعد</strong><p class="quiet" style="margin-top:4px">المعاينة المباشرة غير محملة محلياً لهذا الملف بعد — اسحبه من الإضافة أو أرفق ملف PDF من جهازك لعرضه هنا فوراً.</p></div>';
  }
  const media = spec.mode === 'img'
    ? '<img class="preview-img" src="' + esc(spec.url) + '" alt="' + esc(spec.name) + '">'
    : '<iframe class="preview-frame" src="' + esc(spec.url) + '" title="' + esc(spec.name) + '" loading="lazy"></iframe>';
  const extHref = safeHttpUrl(att.originalUrl) || spec.url;
  return '<div class="preview-box">' +
    '<div class="preview-bar"><strong style="overflow-wrap:anywhere">' + icon('eye') + ' &nbsp;معاينة: <bdi>' + esc(spec.name) + '</bdi></strong>' +
    '<div style="display:flex;gap:6px;flex-shrink:0">' +
    (!fullscreen ? btn('previewModal', 'تكبير', 'external', 'control', t.id + '|' + att.id) : '') +
    (extHref ? '<a class="control" style="min-height:30px;padding:0 9px;font-size:.78rem;text-decoration:none;display:inline-flex;align-items:center;gap:4px" href="' + esc(extHref) + '" target="_blank" rel="noopener noreferrer">' + icon('download') + 'فتح / تحميل</a>' : '') +
    '</div></div>' + media + '</div>';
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

// Deterministic course identity (stable across sort orders & reloads)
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
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function getCourseIdentity(courseObj) {
  if (!courseObj) {
    return { name: 'عام', shortName: 'عام', full: 'مهام عامة', color: '#959fb9', icon: 'file', alias: 'عام' };
  }
  const name = String(courseObj.name || 'مادة').trim();
  const rawCode = String(courseObj.code || '').trim();
  const isSyntheticCode = /^CRS\d+$/i.test(rawCode);
  const cleanShortName = name
    .replace(/^ANU[-\s]+/i, '')
    .replace(/[-–—]?\s*(?:Computer\s+and\s+Data\s+sciences|Fall\s*20\d\d|Fall\s*\d\d|Spring\s*20\d\d|Spring\s*\d\d).*$/i, '')
    .trim() || name;
  const full = (!isSyntheticCode && rawCode) ? `${rawCode} — ${name}` : name;
  const known = KNOWN_COURSE_IDENTITIES.find((k) => k.match.test(name) || k.match.test(rawCode));
  const h = hashStr(String(courseObj.id || name));
  const color = safeHexColor(courseObj.color, known?.color || REF_PALETTE[h % REF_PALETTE.length]);
  const ic = (courseObj.icon && art[courseObj.icon]) ? courseObj.icon : (known?.icon || REF_ICONS[h % REF_ICONS.length]);
  const shortName = cleanShortName.slice(0, 26);
  const alias = shortName || known?.alias || name.slice(0, 22);
  return { name, shortName, full, color, icon: ic, alias };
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
// BACKEND STATE & API
// =========================================================
let dbState = {
  settings: {
    theme: 'dark',
    compact: false,
    sort: 'time',
    seenAlertsDate: '',
    focusSession: null,
    soundEnabled: true,
    desktopNotificationsEnabled: true,
    activeSemesterId: '',
    freeSlots: [],
    geminiApiKey: '',
    telegramBotToken: '',
    telegramChatId: '',
    telegramEnabled: false,
    dailyDigestEnabled: false,
    dailyDigestHour: 8
  },
  semesters: [],
  courseGrades: [],
  courses: [],
  tasks: [],
  system: { startupEnabled: false, dataDir: '', exeExists: false }
};

let loadState = 'loading'; // 'loading' | 'ready' | 'error'
let loadErrorMsg = '';
let unreadDesktopAlerts = 0;

const MASAR_SESSION_TOKEN = document.querySelector('meta[name="masar-token"]')?.content || '';
function apiDirectUrl(path) {
  if (!MASAR_SESSION_TOKEN) return path;
  const hashIdx = path.indexOf('#');
  const base = hashIdx >= 0 ? path.slice(0, hashIdx) : path;
  const hash = hashIdx >= 0 ? path.slice(hashIdx) : '';
  const sep = base.includes('?') ? '&' : '?';
  return base + sep + 'token=' + encodeURIComponent(MASAR_SESSION_TOKEN) + hash;
}

async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (MASAR_SESSION_TOKEN) opts.headers['X-Masar-Session'] = MASAR_SESSION_TOKEN;
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const resp = await fetch(path, opts);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

let sharedAudioCtx = null;
function playChime() {
  if (!dbState.settings.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') void sharedAudioCtx.resume();
    const now = sharedAudioCtx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.35);
      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.38);
    });
  } catch {}
}

// Local date/time extraction from ISO dueAt
function taskLocalParts(task) {
  if (!task?.dueAt) return { hasDate: false, day: '', time: '', ms: NaN };
  const d = new Date(task.dueAt);
  if (Number.isNaN(d.getTime())) return { hasDate: false, day: '', time: '', ms: NaN };
  return {
    hasDate: true,
    day: dateKey(d),
    time: pad(d.getHours()) + ':' + pad(d.getMinutes()),
    ms: d.getTime()
  };
}

function activeSemester() {
  return dbState.semesters.find((s) => s.id === dbState.settings.activeSemesterId) || dbState.semesters[0] || null;
}
function semesterCourses() {
  const sem = activeSemester();
  return sem ? dbState.courses.filter((c) => c.semesterId === sem.id) : [];
}
function semesterTasks() {
  const sem = activeSemester();
  return sem ? dbState.tasks.filter((t) => t.semesterId === sem.id) : [];
}
function semesterDeliverables() {
  return semesterTasks().filter((t) => !isNonDeadline(t));
}
function semesterMaterials() {
  return semesterTasks().filter(isMaterial);
}
function semesterGrades() {
  return semesterTasks().filter(isGrade);
}
function semesterWhatsApp() {
  return semesterTasks().filter(isWaItem).sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}
function courseById(id) {
  return dbState.courses.find((c) => c.id === id) || null;
}
function byId(id) {
  return dbState.tasks.find((t) => String(t.id) === String(id)) || null;
}

const isDone = (t) => t.status === 'done';
const stamp = (t) => taskLocalParts(t).ms;
const late = (t) => {
  if (isDone(t)) return false;
  const p = taskLocalParts(t);
  return p.hasDate && p.ms < Date.now();
};
const byTime = (a, b) => {
  const am = stamp(a);
  const bm = stamp(b);
  const aNaN = Number.isNaN(am);
  const bNaN = Number.isNaN(bm);
  if (aNaN && bNaN) return String(a.id).localeCompare(String(b.id));
  if (aNaN) return 1;
  if (bNaN) return -1;
  return am - bm || String(a.id).localeCompare(String(b.id));
};

const activeTasks = () => semesterDeliverables().filter((t) => !isDone(t)).sort(byTime);
const upcomingTasks = () => activeTasks().filter((t) => {
  const p = taskLocalParts(t);
  return p.hasDate && p.ms >= Date.now();
});

function diffWords(t) {
  if (isDone(t)) return 'مكتملة';
  const p = taskLocalParts(t);
  if (!p.hasDate) return 'بدون موعد';
  const diff = p.ms - Date.now();
  const min = Math.max(1, Math.floor(Math.abs(diff) / 60000));
  const hours = Math.floor(min / 60);
  const d = Math.floor(hours / 24);
  const num = (k, a, b, c, e) => (k === 1 ? a : k === 2 ? b : k <= 10 ? k + ' ' + c : k + ' ' + e);
  const interval = d > 1
    ? num(d, 'يوم', 'يومين', 'أيام', 'يومًا')
    : hours
      ? num(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')
      : min
        ? num(min, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')
        : 'لحظات';
  return (diff < 0 ? 'منذ ' : 'بعد ') + interval;
}

function mon(s = today()) {
  const d = asDate(s);
  return new Date(d.getFullYear(), d.getMonth(), 1, 12);
}

// =========================================================
// UI STATE
// =========================================================
let pdfSearchQuery = '';
let pdfSearchResults = null;
let month = mon();
let screen = 'agenda'; // 'agenda' | 'calendar' | 'materials' | 'grades' | 'whatsapp'
let tabState = 'active'; // 'active' | 'done'
let matKindFilter = 'all'; // 'all' | 'lecture' | 'lab' | 'section'
let matSourceFilter = ''; // '' (auto) | 'teams' | 'whatsapp' | 'outlook' | 'all'
let teamsCourseId = '';
let teamsPath = ['General'];
let teamsFileType = 'all';
let teamsSearch = '';
let gradeKindFilter = 'all'; // 'all' | 'quiz' | 'exam' | 'other'
let gradesSubTab = 'official'; // 'official' | 'tracker'
let waGroupFilter = '';
let waCatFilter = 'all';
let waViewMode = 'chat';
let waChatSearch = '';
let waChatSearchOpen = false;
let waChatLoading = false;
let waAutoScrollPending = true;
const waExpandedMsgs = new Set();
let chosen = ''; // YYYY-MM-DD
let courseFilter = ''; // courseId or ''
let typeFilter = ''; // task type key or ''
let search = '';
let weekOnly = false;
let examsOnly = false;
let sort = 'time'; // 'time' | 'subject' | 'reverse'
let folded = new Set();
let compact = false;
let seen = '';
let showAllLate = false;
let focusSession = null; // { id, total, left, end }
let timerPresetMins = 25;
let focusMode = 'timer'; // 'timer' | 'stopwatch'
try {
  if (localStorage.getItem('msr.desktop.focusMode') === 'stopwatch') focusMode = 'stopwatch';
} catch {}
let stopwatchSession = { startedAt: null, elapsedMs: 0, taskId: '', courseId: '' };
try {
  const rawSw = JSON.parse(localStorage.getItem('msr.desktop.stopwatch') || 'null');
  if (rawSw && typeof rawSw === 'object') {
    stopwatchSession = {
      startedAt: typeof rawSw.startedAt === 'number' && rawSw.startedAt > 0 ? rawSw.startedAt : null,
      elapsedMs: Math.max(0, Number(rawSw.elapsedMs) || 0),
      taskId: String(rawSw.taskId || ''),
      courseId: String(rawSw.courseId || '')
    };
  }
} catch {}
let studySessionsLog = [];
try {
  const rawLog = JSON.parse(localStorage.getItem('msr.studySessions') || '[]');
  if (Array.isArray(rawLog)) studySessionsLog = rawLog.slice(-200);
} catch {}
function saveStopwatchState() {
  try { localStorage.setItem('msr.desktop.stopwatch', JSON.stringify(stopwatchSession)); } catch {}
}
function stopwatchElapsedSec() {
  const base = Math.max(0, Number(stopwatchSession?.elapsedMs) || 0);
  const live = stopwatchSession?.startedAt ? Math.max(0, Date.now() - stopwatchSession.startedAt) : 0;
  return Math.floor((base + live) / 1000);
}
function formatStopwatchClock(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return pad(h) + ':' + pad(m) + ':' + pad(sec);
}
function formatStudyDurationArabic(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return h + ' س ' + (m ? (m + ' د') : '');
  if (m > 0) return m + ' د' + (sec && m < 10 ? (' ' + sec + ' ث') : '');
  return sec + ' ث';
}
function logCompletedStudySession(mode, durationSec, meta = {}) {
  const sec = Math.max(1, Math.floor(Number(durationSec) || 0));
  const entry = {
    id: 'ss_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    mode: mode === 'stopwatch' ? 'stopwatch' : 'timer',
    durationSec: sec,
    day: today(),
    endedAt: new Date().toISOString(),
    taskId: String(meta.taskId || studyState.taskId || ''),
    courseId: String(meta.courseId || studyState.courseId || ''),
    title: String(meta.title || '')
  };
  studySessionsLog.push(entry);
  if (studySessionsLog.length > 200) studySessionsLog = studySessionsLog.slice(-200);
  try { localStorage.setItem('msr.studySessions', JSON.stringify(studySessionsLog)); } catch {}
  return entry;
}
function getTodayStudySummary() {
  const d = today();
  const list = studySessionsLog.filter((x) => x && x.day === d && Number(x.durationSec) > 0);
  const totalSec = list.reduce((acc, x) => acc + Number(x.durationSec || 0), 0);
  return { count: list.length, totalSec };
}
function parseTs(v) {
  if (!v) return 0;
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t;
}
let viewMode = 'list';
try { if (localStorage.getItem('msr.desktop.viewMode') === 'board') viewMode = 'board'; } catch {}
let celebrateTimer = null;
let draggingTaskId = '';
const taskStatusSeq = new Map();
const CORE = window.MasarUiCore || null;
let uiPrefs = CORE ? CORE.normalizeUiPrefs(null) : { upcoming: true, progress: true, bigTimer: false, bg: 'glow', density: 'normal', exam: true, focus: true, flip: false, reverse: false, listMode: 'day' };
let plannerView = 'list'; // 'list' | 'cards' | 'week' | 'month' | 'board'
try {
  const savedPv = localStorage.getItem('msr.plannerView');
  if (['list', 'cards', 'week', 'month', 'board'].includes(savedPv)) plannerView = savedPv;
} catch {}
let selectedDay = ''; // YYYY-MM-DD (empty -> today)
let showDone = false;
let localPhotoUrl = '';
let activityState = { busy: false, kind: '', label: '', error: '' };
let studyState = { taskId: '', courseId: '', attId: '', localFileId: '', attUrl: '', attName: '', dim: true, returnScreen: 'agenda', returnScroll: 0, noteStatus: '', noteError: '', noteUpdatedAt: '' };
const studyNoteTimers = new Map();
let lastScrollBeforeDialog = 0;

const isInProgress = (t) => t?.status === 'in_progress';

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
    const c = courseById(t.courseId);
    const ci = getCourseIdentity(c);
    const reqTxt = (t.requirements || []).map((r) => (typeof r === 'string' ? r : r.text)).join(' ');
    const hay = [t.title, t.author || '', ci.full, t.notes, t.originalMessage, reqTxt, typeLabel(t.type)].join(' ').toLowerCase();
    if (!hay.includes(search.toLowerCase())) return false;
  }
  return true;
}

function clearAll() {
  chosen = '';
  courseFilter = '';
  typeFilter = '';
  search = '';
  weekOnly = false;
  examsOnly = false;
  folded.clear();
}

// =========================================================
// RENDERING HELPERS (EXACT REFERENCE MARKUP)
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

const ib = (act, img, title, v = '') =>
  '<button type="button" class="iconbtn" data-act="' + act + '" data-v="' + esc(v) + '" aria-label="' + esc(title) + '" title="' + esc(title) + '">' + icon(img) + '</button>';

const btn = (a, txt, ic = '', cl = 'control', v = '') =>
  '<button type="button" data-act="' + a + '" data-v="' + esc(v) + '" class="' + cl + '">' + (ic ? icon(ic) : '') + txt + '</button>';

const circle = (pct, clr) =>
  '<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="35" fill="none" stroke="#2a3042" stroke-width="6"/><circle class="strokevalue" cx="40" cy="40" r="35" fill="none" stroke="' + clr + '" stroke-width="6" stroke-linecap="round" pathLength="100" stroke-dasharray="' + pct + ' 100"/></svg>';

const waves = '<div class="waves" aria-hidden="true"><svg preserveAspectRatio="none" viewBox="0 0 330 134" fill="none">' +
  Array.from({ length: 31 }, (_, i) =>
    '<path d="M-15 ' + (18 + i * 3.65) + ' C78 ' + (31 + i * 6.1) + ' 147 ' + (229 - i * 2.8) + ' 224 ' + (90 - i * 1.9) + ' S297 ' + (25 - i * 2) + ' 346 ' + (104 - i * 1.65) + '" stroke="#8794ff" stroke-width=".85" opacity=".32"/>'
  ).join('') + '</svg></div>';

const tile = (courseObj) => {
  const ci = getCourseIdentity(courseObj);
  return '<span aria-hidden="true" class="tile" style="--tint:' + ci.color + '">' + icon(ci.icon) + '</span>';
};

const viewTitles = { agenda: 'نظرة عامة', calendar: 'التقويم الشهري', materials: 'المحاضرات والشرح', grades: 'الدرجات والنتائج', whatsapp: 'جروبات واتساب' };
const mobileNav = new Set(['agenda', 'calendar', 'materials']);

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
    '<div class="hero-top-row"><button type="button" class="hero-tag" data-act="semesters" aria-label="تبديل الفصل الدراسي"><i></i><bdi>' + esc(activeSemester()?.name || 'الفصل الدراسي الحالي') + '</bdi></button>' +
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
    btn('autosync', 'السحب التلقائي', 'bolt', 'hero-secondary') +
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

function nav() {
  const barEl = $('#bar');
  if (!barEl) return;
  const C = window.MasarUiCore;
  const curScreen = screen === 'calendar' ? 'agenda' : screen;
  const tabsDef = [
    ['agenda', 'cal', 'المخطط', false],
    ['materials', 'books', 'المحاضرات', false],
    ['grades', 'chart', 'الدرجات', true],
    ['whatsapp', 'chat', 'واتساب', true],
    ['study', 'headphones', 'وضع المذاكرة', false],
  ];
  const leftSec = focusSession ? remaining() : timerPresetMins * 60;
  const timerActive = Boolean(focusSession && (focusSession.end || leftSec !== focusSession.total));
  const swSec = stopwatchElapsedSec();
  const swActive = Boolean(stopwatchSession.startedAt || swSec > 0);
  const actErr = Boolean(activityState && activityState.kind === 'error' && activityState.error);
  const showIsland = timerActive || swActive || actErr;
  let islandInner = '';
  let islandCls = 'island';
  if (actErr) {
    islandCls += ' is-error';
    islandInner = icon('alert', '', 15) + '<span>' + esc(activityState.label || 'خطأ مزامنة') + '</span>';
  } else if (focusMode === 'stopwatch' && swActive) {
    islandInner = (stopwatchSession.startedAt
      ? '<span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>'
      : icon('pause', '', 14)) + '<bdi class="clock-sw" dir="ltr">' + formatStopwatchClock(swSec) + '</bdi>';
  } else if (timerActive) {
    islandInner = (focusSession?.end
      ? '<span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>'
      : icon('pause', '', 14)) + '<bdi class="clock">' + fmt(leftSec) + '</bdi>';
  } else if (swActive) {
    islandInner = (stopwatchSession.startedAt
      ? '<span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>'
      : icon('pause', '', 14)) + '<bdi class="clock-sw" dir="ltr">' + formatStopwatchClock(swSec) + '</bdi>';
  }

  const rawDisplay = String(dbState.settings?.displayName || '').trim();
  const avatarChar = (rawDisplay && rawDisplay !== 'مسار' ? rawDisplay : (activeSemester()?.name || 'م')).trim().charAt(0) || 'م';
  const hasDueTodayOrLate = semesterTasks().filter((x) => !isDone(x) && !isMaterial(x) && !isGrade(x) && !isWaItem(x)).some((t) => {
    const p = taskLocalParts(t);
    return p.hasDate && p.day <= today();
  });
  const unread = unreadDesktopAlerts > 0 || (seen !== today() && hasDueTodayOrLate);
  const logoSvg = C ? C.masarLogoSvg() : '';
  const navButtons = tabsDef.map(([k, ic, label, hideBusy]) => {
    const active = curScreen === k;
    const cls = active ? 'active' : (hideBusy ? 'hidebusy' : '');
    return '<button type="button" data-act="' + k + '" class="' + cls + '" aria-label="' + label + '" title="' + label + '"' + (active ? ' aria-current="page"' : '') + '>' + icon(ic, '', 20) + (active ? '<span>' + label + '</span>' : '') + '</button>';
  }).join('');

  barEl.innerHTML =
    '<button type="button" class="brand" data-act="home" aria-label="مسار، الرئيسية">' + logoSvg + '<span>مسار</span></button>' +
    '<nav aria-label="التنقل">' + navButtons + '<i></i>' +
    (showIsland ? '<button type="button" class="' + islandCls + '" data-act="island" aria-label="النشاط الحالي" title="النشاط الحالي">' + islandInner + '</button>' : '') +
    '<button type="button" data-act="setting" aria-label="الإعدادات" title="الإعدادات">' + icon('gear', '', 20) + '</button></nav>' +
    '<div class="row tools">' +
    '<button type="button" class="avatar" data-act="profileMenu" aria-label="حسابي والفصل الدراسي" title="حسابي والفصل الدراسي">' + esc(avatarChar) + '</button>' +
    '<button type="button" class="ico' + (unread ? ' bell' : '') + '" data-act="alerts" aria-label="الإشعارات" title="الإشعارات">' + icon('bell', '', 20) + '</button>' +
    '<button type="button" class="ico" data-act="search" aria-label="بحث Ctrl + K" title="بحث Ctrl + K">' + icon('search', '', 21) + '</button></div>';

  document.body.dataset.w = uiPrefs.bg || 'glow';
  document.body.dataset.d = uiPrefs.density || 'normal';
  if (uiPrefs.bg === 'photo' && localPhotoUrl && localPhotoUrl.startsWith('blob:')) {
    document.body.style.setProperty('--photo', 'url("' + localPhotoUrl + '")');
  } else if (uiPrefs.bg !== 'photo') {
    document.body.style.removeProperty('--photo');
  }
  const isLight = dbState.settings?.theme === 'light';
  document.documentElement.classList.toggle('light', isLight);
  const metaTheme = $('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = isLight ? '#f5f4fa' : '#101016';
}

function cal(big = false) {
  const y = month.getFullYear();
  const m = month.getMonth();
  const offset = (month.getDay() + 1) % 7; // Start week on Saturday
  const numDays = new Date(y, m + 1, 0).getDate();
  let a = '<div class="between calupper"><h2>' + months[m] + ' <bdi>' + y + '</bdi></h2><div class="monthBtns">' +
    (y !== mon().getFullYear() || m !== mon().getMonth() || big ? btn('now', 'اليوم', '', 'link') : '') +
    ib('prev', 'right', 'الشهر السابق') + ib('next', 'left', 'الشهر التالي') + '</div></div>';
  a += '<div class="minigrid ' + (big ? 'big' : '') + '">' +
    [6, 0, 1, 2, 3, 4, 5].map((d, i) => '<div class="weekday">' + (big ? days[d] : ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'][i]) + '</div>').join('');

  const all = semesterDeliverables().filter((t) => (tabState === 'done' ? isDone(t) : !isDone(t)) && matches(t)).sort(byTime);
  for (let i = 0; i < Math.ceil((offset + numDays) / 7) * 7; i++) {
    const day = dayAt(i - offset, month);
    const d = asDate(day);
    const ts = all.filter((t) => taskLocalParts(t).day === day);
    const colors = [...new Set(ts.map((t) => getCourseIdentity(courseById(t.courseId)).color))];
    a += '<button class="miniday ' + (day === today() ? 'current ' : '') + (day === chosen ? 'picked ' : '') + (d.getMonth() !== m ? 'other' : '') +
      '" data-act="day" data-v="' + day + '" aria-label="' + fullDate(day, true) + '، عدد المهام ' + ts.length + '" aria-pressed="' + (day === chosen) + '">' +
      '<span>' + d.getDate() + '</span>' +
      (big
        ? ts.slice(0, 2).map((t) => {
            const ci = getCourseIdentity(courseById(t.courseId));
            const p = taskLocalParts(t);
            return '<span class="calitem" title="' + esc(t.title) + '"><bdi style="--tint:' + ci.color + '">' + esc(ci.alias) + '</bdi><span>' + (p.hasDate ? timeStr(p.time) : '') + '</span></span>';
          }).join('') + (ts.length > 2 ? '<small>+' + (ts.length - 2) + '</small>' : '')
        : '') +
      '<span class="dots">' + colors.slice(0, 3).map((c) => '<i style="--tint:' + c + '"></i>').join('') + '</span></button>';
  }
  return a + '</div>';
}

function courseRows() {
  const courses = semesterCourses();
  const isSpecial = screen === 'materials' || screen === 'grades';
  const pool = screen === 'materials' ? semesterMaterials() : screen === 'grades' ? semesterGrades() : semesterDeliverables();
  if (!courses.length) {
    return '<p class="quiet" style="font-size:.86rem;padding:6px 0">لا توجد مواد مضافة بعد. اضغط «إدارة» لإضافة مواد الفصل.</p>';
  }
  return courses.map((c) => {
    const ci = getCourseIdentity(c);
    const cAll = pool.filter((t) => t.courseId === c.id);
    const cDone = isSpecial ? 0 : cAll.filter(isDone).length;
    const cnt = isSpecial ? cAll.length : cAll.filter((t) => isDone(t) === (tabState === 'done')).length;
    const pct = !isSpecial && cAll.length ? Math.round((100 * cDone) / cAll.length) : 0;
    const wlBar = !isSpecial
      ? '<span class="course-wl" aria-hidden="true"><span class="course-wl-bar"><i class="course-wl-fill" style="width:' + pct + '%;background:' + ci.color + '"></i></span><small>' + cDone + '/' + cAll.length + '</small></span>'
      : '';
    return '<button class="course ' + (courseFilter === c.id ? 'active' : '') + '" data-act="course" data-v="' + esc(c.id) + '" aria-pressed="' + (courseFilter === c.id) + '">' +
      '<span class="course-main"><i class="dot" style="--tint:' + ci.color + '"></i><bdi>' + esc(c.name) + '</bdi><span class="count">' + cnt + '</span></span>' +
      wlBar + '</button>';
  }).join('');
}

function quickToolsHTML() {
  const pendingRev = Array.isArray(dbState.reviewInbox) ? dbState.reviewInbox.length : 0;
  const tools = [
    ['new', 'plus', 'مهمة جديدة', 'qt-violet'],
    ['calendar', 'calendar', 'التقويم', 'qt-blue'],
    ['pdfSchedule', 'file', 'جدول PDF', 'qt-amber'],
    ['materials', 'materials', 'المحاضرات', 'qt-mint'],
    ['reviewInbox', 'alert', pendingRev ? ('المراجعة (' + pendingRev + ')') : 'المراجعة', 'qt-rose'],
    ['autosync', 'bolt', 'السحب التلقائي', 'qt-sky']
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
  // Summary column is rendered directly inside #main on Planner List view only
}

function activeDayKey() {
  return selectedDay || chosen || today();
}

function saveUiPrefs(patch) {
  uiPrefs = window.MasarUiCore.normalizeUiPrefs({ ...uiPrefs, ...patch });
  dbState.settings.uiPrefs = { ...uiPrefs };
  dbState.settings.updatedAt = new Date().toISOString();
  const payload = { uiPrefs: { ...uiPrefs, bg: uiPrefs.bg === 'photo' ? 'glow' : uiPrefs.bg } };
  api('/api/settings', 'POST', payload).catch(() => {});
}

function focusTimerCardHTML() {
  const C = window.MasarUiCore;
  const isSw = focusMode === 'stopwatch';
  const todayStats = getTodayStudySummary();
  const modeSwitch = '<div class="seg focus-mode-seg" role="tablist" aria-label="وضع التركيز">' +
    '<button type="button" role="tab" aria-selected="' + (!isSw) + '" class="' + (!isSw ? 'on' : '') + '" data-act="setFocusMode" data-v="timer">مؤقت</button>' +
    '<button type="button" role="tab" aria-selected="' + isSw + '" class="' + (isSw ? 'on' : '') + '" data-act="setFocusMode" data-v="stopwatch">ساعة إيقاف</button>' +
    '</div>';
  const statsFooter = todayStats.count > 0
    ? '<div class="focus-today-meta"><span>جلسات اليوم: <bdi>' + formatStudyDurationArabic(todayStats.totalSec) + '</bdi></span><span class="te-meta-sep" aria-hidden="true">·</span><span>' + todayStats.count + (todayStats.count === 1 ? ' جلسة' : ' جلسات') + '</span></div>'
    : '';

  if (isSw) {
    const elapsedSec = stopwatchElapsedSec();
    const running = Boolean(stopwatchSession.startedAt);
    const paused = !running && elapsedSec > 0;
    const cycleSec = elapsedSec === 0 ? 0 : ((elapsedSec % 60) || 60);
    const statusLbl = running ? 'جلسة مفتوحة جارية' : paused ? 'متوقفة مؤقتًا' : 'تركيز مفتوح بدون حد';
    const btnLbl = running ? 'إيقاف مؤقت' : paused ? 'استكمال' : 'ابدأ';
    return '<section class="panel focus focus-is-sw">' +
      '<div class="space"><h2 class="row tight"><span class="accent">' + icon('clock', '', 21) + '</span> ساعة الإيقاف</h2>' +
      '<span class="focus-mode-hint">تعدّ تصاعديًا</span></div>' +
      modeSwitch +
      '<div class="dial"><svg viewBox="0 0 240 120" class="ticks ticks-sw" data-mode="stopwatch">' + C.renderDialTicksSvg(cycleSec, 60) + '</svg>' +
      '<div class="dialtext"><bdi class="digits clock-sw is-sw" dir="ltr">' + formatStopwatchClock(elapsedSec) + '</bdi><small>' + statusLbl + '</small></div></div>' +
      '<div class="row focus-acts">' +
      '<button type="button" class="soft" data-act="toggleStopwatch">' + icon(running ? 'pause' : 'play', '', 16) + btnLbl + '</button>' +
      ((running || elapsedSec > 0) ? '<button type="button" class="outline focus-finish-btn" data-act="finishStopwatch" title="إنهاء الجلسة وحفظ الوقت في الإحصائيات">' + icon('check', '', 16) + 'حفظ</button>' : '') +
      ((running || elapsedSec > 0) ? '<button type="button" class="ico" data-act="resetStopwatch" aria-label="إعادة ضبط" title="إعادة ضبط">' + icon('reset', '', 18) + '</button>' : '') +
      '</div>' + statsFooter + '</section>';
  }

  const totalSec = focusSession ? Math.max(1, Number(focusSession.total) || timerPresetMins * 60) : timerPresetMins * 60;
  const remSec = focusSession ? remaining() : totalSec;
  const running = Boolean(focusSession && focusSession.end && remSec > 0);
  const paused = Boolean(focusSession && !focusSession.end && remSec > 0 && remSec < totalSec);
  const statusLbl = running ? 'جلسة جارية' : paused ? 'متوقفة مؤقتًا' : 'جلسة مذاكرة';
  const btnLbl = running ? 'إيقاف مؤقت' : paused ? 'استكمال الجلسة' : 'ابدأ التركيز';
  const showReset = Boolean(focusSession && (running || paused || remSec !== totalSec));
  return '<section class="panel focus">' +
    '<div class="space"><h2 class="row tight"><span class="accent">' + icon('timer', '', 21) + '</span> مؤقت التركيز</h2>' +
    '<button type="button" class="ico" data-act="timerOptions" aria-label="إعدادات المؤقت" title="إعدادات المؤقت">' + icon('more', '', 20) + '</button></div>' +
    modeSwitch +
    '<div class="dial"><svg viewBox="0 0 240 120" class="ticks" data-total="' + totalSec + '">' + C.renderDialTicksSvg(remSec, totalSec) + '</svg>' +
    '<div class="dialtext"><bdi class="digits clock" dir="ltr">' + C.formatTimerClock(remSec) + '</bdi><small>' + statusLbl + '</small></div></div>' +
    '<div class="row focus-acts">' +
    '<button type="button" class="soft" data-act="toggleFocus">' + icon(running ? 'pause' : 'play', '', 16) + btnLbl + '</button>' +
    (showReset ? '<button type="button" class="ico" data-act="resetFocus" aria-label="إعادة ضبط" title="إعادة ضبط">' + icon('reset', '', 18) + '</button>' : '') +
    '</div>' + statsFooter + '</section>';
}

function examCardHTML(featured) {
  if (!featured) return '';
  const C = window.MasarUiCore;
  const p = taskLocalParts(featured);
  const ci = getCourseIdentity(courseById(featured.courseId));
  const diffDays = p.hasDate ? C.calendarDayDiff(today(), p.day) : 0;
  const badge = p.hasDate ? C.relativeDaysArabic(diffDays) : 'قادم';
  const dateLbl = p.hasDate ? (C.formatArabicDate(p.day, false) + ' &nbsp;·&nbsp; ' + C.formatArabicTime(p.time)) : 'بدون وقت محدد';
  const examTitle = C.examDisplayTitle ? C.examDisplayTitle(featured, ci.name) : ci.name;
  return '<button type="button" class="panel exam" data-act="detail" data-v="' + esc(featured.id) + '">' +
    '<img src="evening.svg" alt="">' +
    '<small class="row tight">' + icon('cap', '', 19) + ' أقرب امتحان</small>' +
    '<strong dir="auto">' + esc(examTitle) + '</strong>' +
    '<span class="examdate">' + dateLbl + '</span>' +
    '<em>' + esc(badge) + '</em></button>';
}

function dueRowHTML(t, full = false) {
  const C = window.MasarUiCore;
  const ci = getCourseIdentity(courseById(t.courseId));
  const p = taskLocalParts(t);
  const diffDays = p.hasDate ? C.calendarDayDiff(today(), p.day) : null;
  const dayLbl = !p.hasDate ? 'بدون موعد' : diffDays === 0 ? 'اليوم' : diffDays === 1 ? 'غدًا' : diffDays < 0 ? 'متأخرة' : (asDate(p.day).getDate() + ' ' + months[asDate(p.day).getMonth()]);
  const examTitle = C.examDisplayTitle ? C.examDisplayTitle(t, ci.name) : ci.name;
  const caption = t.type === 'exam' ? ('فاينال · ' + esc(examTitle)) : esc(t.title);
  const subTxt = (full && t.type !== 'exam') ? ('<small><bdi>' + esc(ci.name) + '</bdi></small>') : '';
  return '<button type="button" class="dueRow' + (full ? ' full' : '') + '" data-act="detail" data-v="' + esc(t.id) + '">' +
    '<i class="dot" style="--c:' + ci.color + '"></i>' +
    '<span class="grow">' + caption + subTxt + '</span>' +
    '<small>' + dayLbl + (p.hasDate ? ' · ' + C.formatArabicTime(p.time) : '') + '</small></button>';
}

function upcomingPanelHTML() {
  const C = window.MasarUiCore;
  const tasks = semesterTasks();
  const nowMs = C.getNow().getTime();
  const featured = uiPrefs.exam ? C.getFeaturedExam(tasks, nowMs) : null;
  const next = C.getSummaryUpcoming(tasks, featured, activeDayKey(), nowMs, today());
  return '<section class="panel deadlineBox">' +
    (featured ? examCardHTML(featured) : '') +
    '<div class="dues"><div class="space"><h3>المواعيد القادمة</h3>' +
    '<button type="button" class="accent allDue" data-act="allDue">عرض الكل</button></div>' +
    (next.length ? next.map((t) => dueRowHTML(t, false)).join('') : '<small>لا توجد مواعيد أخرى</small>') +
    '</div></section>';
}

function coursesProgressPanelHTML() {
  const C = window.MasarUiCore;
  const rows = C.getCourseProgressList(semesterCourses(), semesterTasks());
  const html = rows.length
    ? rows.map((r) => {
        const ci = getCourseIdentity(r.course);
        const title = r.course.name + ' · ' + (r.total > 0 ? r.pct + '%' : 'لا توجد مهام');
        return '<button type="button" class="courseBar" data-act="courseDrawer" data-v="' + esc(r.courseId) + '" title="' + esc(title) + '">' +
          '<bdi>' + esc(r.course.name) + '</bdi>' +
          '<span class="progress"><i style="width:' + r.pct + '%;background:' + ci.color + '"></i></span>' +
          '<bdi class="fraction">' + esc(r.fractionLabel) + '</bdi></button>';
      }).join('')
    : '<small>أضف موادك الدراسية لمتابعة التقدّم.</small>';
  return '<section class="panel coursesBox"><div class="space"><h3>تقدّم المواد</h3><small>المنجز من الإجمالي</small></div>' + html + '</section>';
}

function plannerTaskRowHTML(t) {
  const C = window.MasarUiCore;
  const cObj = courseById(t.courseId);
  const ci = getCourseIdentity(cObj);
  const done = isDone(t);
  const p = taskLocalParts(t);
  const attCount = (t.attachments || []).length;
  const icKey = t.type === 'exam' ? 'cap' : (ci.icon || 'file');
  const locPill = locationPillHTML(t);
  const timeTxt = p.hasDate ? C.formatArabicTime(p.time) : 'بدون موعد';
  return '<div class="row task' + (done ? ' done' : '') + '">' +
    '<button type="button" class="check" data-act="done" data-v="' + esc(t.id) + '" aria-label="' + (done ? 'استرجاع المهمة' : 'إكمال المهمة') + '">' + (done ? icon('check', '', 15) : '') + '</button>' +
    '<button type="button" class="taskopen" data-act="detail" data-v="' + esc(t.id) + '">' +
    '<span class="taskicon" style="--c:' + ci.color + '">' + icon(icKey, '', 22) + '</span>' +
    '<span class="grow"><span class="name" dir="auto">' + esc(t.title) + '</span>' +
    '<bdi class="meta">' + esc(ci.name) + (isInProgress(t) ? ' · قيد التنفيذ' : '') + (locPill ? ' · ' + esc(t.location || '') + (t.seatNumber ? ' · مقعد ' + esc(t.seatNumber) : '') : '') + '</bdi></span>' +
    (attCount ? '<span class="attach">' + icon('clip', '', 15) + ' ' + attCount + '</span>' : '') +
    '<span class="time">' + timeTxt + '</span></button>' +
    '<button type="button" class="ico" data-act="taskMenu" data-v="' + esc(t.id) + '" aria-label="خيارات المهمة" title="خيارات المهمة">' + icon('more', '', 20) + '</button></div>';
}

function plannerAgendaHTML(dayKey, isTimeline = false) {
  const C = window.MasarUiCore;
  const elig = semesterDeliverables().filter(matches);
  const undatedActive = elig.filter((t) => !isDone(t) && !taskLocalParts(t).hasDate);
  const datedActiveAll = elig.filter((t) => !isDone(t) && taskLocalParts(t).hasDate);
  const overdueList = C.getOverdueDeliverables(semesterTasks(), C.getNow().getTime());
  const filterBtnLabel = courseFilter ? (courseById(courseFilter)?.name || 'مادة') : 'كل المواد';
  const listModeToggle = '<button type="button" class="filter" data-act="listMode" title="تبديل بين عرض اليوم وكل المواعيد">' + (isTimeline ? 'عرض اليوم' : 'كل المواعيد') + '</button>';
  const headerHTML = '<div class="space aghead wrap">' +
    '<h2 class="row tight">' + (isTimeline ? 'كل المواعيد' : (dayKey === today() ? 'مهام اليوم' : C.formatArabicDate(dayKey, false))) +
    ' <span class="count">' + (isTimeline ? datedActiveAll.length : elig.filter((t) => taskLocalParts(t).day === dayKey && !isDone(t)).length) + '</span></h2>' +
    '<div class="row tight">' + listModeToggle +
    '<button type="button" class="filter" data-act="filterCourseMenu">' + icon('filter', '', 17) + '<bdi>' + esc(filterBtnLabel) + '</bdi>' + icon('down', '', 14) + '</button>' +
    '<button type="button" class="ico" data-act="filter" aria-label="بحث وترتيب متقدم" title="بحث وترتيب متقدم">' + icon('adjust', '', 18) + '</button></div></div>';

  const undatedStrip = undatedActive.length
    ? '<div class="overdue-strip" style="background:rgba(187,166,255,.08);border-color:rgba(187,166,255,.25);color:var(--text)"><span>' + undatedActive.length + ' مهام بدون موعد (مفصولة عن الجدول)</span>' +
      '<button type="button" class="link" data-act="allDue" data-v="undated">عرض بدون موعد</button></div>'
    : '';

  const overdueBanner = (dayKey === today() && overdueList.length && !isTimeline)
    ? '<div class="overdue-strip"><span>لديك ' + overdueList.length + ' مهام متأخرة تحتاج متابعة</span>' +
      '<span class="row tight"><button type="button" class="link" data-act="markAllOverdueDone">إكمال كل المتأخرة</button>' +
      '<button type="button" class="link" data-act="allDue" data-v="overdue">عرض المتأخرة</button></span></div>'
    : '';

  if (isTimeline) {
    const activeAll = datedActiveAll.slice().sort(byTime);
    if (sort === 'reverse') activeAll.reverse();
    const doneAll = elig.filter(isDone).sort(byTime);
    let body = '';
    if (!activeAll.length) {
      body = '<div class="empty">لا توجد مهام نشطة بموعد محدد.</div>';
    } else {
      const groups = new Map();
      for (const t of activeAll) {
        const p = taskLocalParts(t);
        const gk = sort === 'subject' ? ('s:' + (t.courseId || '_general')) : late(t) ? 'late' : p.day;
        if (!groups.has(gk)) groups.set(gk, []);
        groups.get(gk).push(t);
      }
      for (const [gk, items] of groups) {
        const gl = gk === 'late' ? 'متأخرة' : gk.startsWith('s:') ? getCourseIdentity(courseById(gk.slice(2))).name : (gk === today() ? 'اليوم' : C.formatArabicDate(gk, true));
        body += '<div class="group-sep' + (gk === 'late' ? ' is-late' : '') + '"><bdi>' + esc(gl) + '</bdi> <span class="count">' + items.length + '</span>' +
          (gk === 'late' ? ' <button type="button" class="filter accent" style="margin-inline-start:auto" data-act="markAllOverdueDone">' + icon('check', '', 14) + 'إكمال الكل</button>' : '') +
          '</div>' + items.map(plannerTaskRowHTML).join('');
      }
    }
    const doneBlock = doneAll.length
      ? '<div class="complete space"><button type="button" data-act="toggleShowDone">' + icon(showDone ? 'up' : 'down', '', 16) + 'المكتملة (' + doneAll.length + ')</button>' +
        '<div class="row"><small>' + doneAll.length + ' من ' + elig.length + '</small><span class="progress"><i style="width:' + (elig.length ? Math.round(doneAll.length * 100 / elig.length) : 0) + '%"></i></span></div></div>' +
        (showDone ? doneAll.map(plannerTaskRowHTML).join('') : '')
      : '';
    return headerHTML + body + undatedStrip + doneBlock;
  }

  const dayAll = elig.filter((t) => taskLocalParts(t).day === dayKey).sort(byTime);
  const active = dayAll.filter((t) => !isDone(t));
  const done = dayAll.filter(isDone);
  const donePct = dayAll.length ? Math.round((done.length * 100) / dayAll.length) : 0;
  return headerHTML + overdueBanner +
    (active.length ? active.map(plannerTaskRowHTML).join('') : '<div class="empty">' + (done.length ? 'أنجزت كل مهامك لهذا اليوم' : 'لا توجد مهام لهذا اليوم') + '</div>') +
    undatedStrip +
    (done.length
      ? '<div class="complete space"><button type="button" data-act="toggleShowDone">' + icon(showDone ? 'up' : 'down', '', 16) + 'المكتملة (' + done.length + ')</button>' +
        '<div class="row"><small>' + done.length + ' من ' + dayAll.length + '</small><span class="progress"><i style="width:' + donePct + '%"></i></span></div></div>' +
        (showDone ? done.map(plannerTaskRowHTML).join('') : '')
      : '');
}

function timelineCardHTML(t, isNearest = false) {
  const C = window.MasarUiCore;
  const cObj = courseById(t.courseId);
  const ci = getCourseIdentity(cObj);
  const good = isDone(t);
  const inProg = isInProgress(t);
  const isLate = late(t);
  const p = taskLocalParts(t);
  const attCount = (t.attachments || []).length;
  const sender = String(t.author || '').trim();
  const displayName = t.type === 'exam' && C?.examDisplayTitle ? C.examDisplayTitle(t, ci.name) : ci.name;
  const subTitle = String(t.title || '').trim();
  const timeText = p.hasDate && C ? C.formatArabicTime(p.time) : 'بدون موعد';
  const relText = p.hasDate ? diffWords(t) : 'غير محدد';
  const pvAtt = (t.attachments || []).find((a) => buildAttachmentPreview(a));
  const locPill = locationPillHTML(t);
  const icKey = t.type === 'exam' ? 'cap' : (ci.icon || 'file');
  const wavesSvg = isNearest ? '<div class="tl-waves" aria-hidden="true">' + waves.replace(/^<div[^>]*>|<\/div>$/g, '') + '</div>' : '';
  const metaParts = [
    sender ? '<bdi>' + esc(sender) + '</bdi>' : '',
    '<span>' + esc(typeLabel(t.type)) + '</span>',
    attCount ? '<span class="attach">' + icon('clip', '', 14) + ' ' + attCount + '</span>' : '',
  ].filter(Boolean).join(' · ');
  return '<article class="tl-entry' + (isNearest ? ' is-next' : '') + (isLate ? ' is-late' : '') + (good ? ' is-done' : '') + '" data-id="' + esc(t.id) + '" style="--c:' + ci.color + '">' +
    '<time class="tl-time"><strong>' + timeText + '</strong><small data-diff="' + esc(t.id) + '">' + esc(relText) + '</small></time>' +
    '<div class="tl-axis" aria-hidden="true"><span class="tl-pin"></span></div>' +
    '<div class="tl-card' + (isNearest ? ' is-next' : '') + (good ? ' is-done' : '') + '">' + wavesSvg +
    '<span class="taskicon" style="--c:' + ci.color + '">' + icon(icKey, '', 22) + '</span>' +
    '<div class="tl-body">' +
    (isNearest ? '<div class="tl-eyebrow">' + icon('bolt', '', 14) + 'الموعد الأقرب</div>' : '') +
    '<div class="tl-title-row"><button type="button" class="tl-open" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(displayName) + '</bdi></button>' +
    (inProg ? '<span class="status-pill">قيد التنفيذ</span>' : '') +
    '<span class="tl-inline-time">' + timeText + ' · ' + esc(relText) + '</span></div>' +
    (subTitle && subTitle !== displayName ? '<div class="tl-sub" dir="auto">' + esc(subTitle) + '</div>' : '') +
    '<div class="tl-meta">' + metaParts + (locPill ? ' ' + locPill : '') + '</div>' +
    '</div>' +
    '<div class="tl-acts">' +
    (pvAtt ? '<button type="button" class="tl-mini-btn" data-act="previewModal" data-v="' + esc(t.id + '|' + pvAtt.id) + '">' + icon('eye', '', 14) + 'معاينة</button>' : '') +
    (!good ? '<button type="button" class="tl-mini-btn" data-act="setStatus" data-v="' + esc(t.id + '|' + (inProg ? 'todo' : 'in_progress')) + '">' + (inProg ? 'إرجاع' : 'بدء') + '</button>' : '') +
    (isNearest ? '<button type="button" class="primary tl-start-btn" data-act="focus" data-v="' + esc(t.id) + '">' + icon('play', '', 14) + 'ابدأ الآن</button>' : '') +
    '<button type="button" class="check" data-act="done" data-v="' + esc(t.id) + '" aria-label="' + (good ? 'استرجاع المهمة' : 'إكمال المهمة') + '">' + (good ? icon('check', '', 15) : '') + '</button>' +
    '</div></div></article>';
}

function renderTimelineCardsHTML() {
  const C = window.MasarUiCore;
  const all = semesterDeliverables().filter(matches);
  const filterBtnLabel = courseFilter ? (courseById(courseFilter)?.name || 'مادة') : 'كل المواد';
  const datedActive = all.filter((t) => !isDone(t) && taskLocalParts(t).hasDate);
  const undatedActive = all.filter((t) => !isDone(t) && !taskLocalParts(t).hasDate);
  const doneList = all.filter(isDone);
  const activeTab = ['active', 'undated', 'done'].includes(tabState) ? tabState : 'active';
  const tb = '<div class="tl-toolbar">' +
    '<div class="seg" role="group" aria-label="حالة المهام">' +
    [['active', 'النشطة (' + datedActive.length + ')'], ['undated', 'بدون موعد (' + undatedActive.length + ')'], ['done', 'المكتملة (' + doneList.length + ')']].map(([k, lbl]) =>
      '<button type="button" class="' + (activeTab === k ? 'on' : '') + '" data-act="tab" data-v="' + k + '" aria-pressed="' + (activeTab === k) + '">' + lbl + '</button>'
    ).join('') + '</div>' +
    '<div class="row tight wrap">' +
    '<button type="button" class="filter" data-act="sort">' + icon('sort', '', 16) + '<span>' + ({ time: 'حسب الوقت', subject: 'حسب المادة', reverse: 'الأبعد أولًا' })[sort] + '</span></button>' +
    '<button type="button" class="filter" data-act="filterCourseMenu">' + icon('filter', '', 16) + '<bdi>' + esc(filterBtnLabel) + '</bdi>' + icon('down', '', 14) + '</button>' +
    '<button type="button" class="ico" data-act="filter" aria-label="بحث وتصفية" title="بحث وتصفية">' + icon('adjust', '', 18) + '</button>' +
    '</div></div>';

  const shown = (activeTab === 'done' ? doneList : (activeTab === 'undated' ? undatedActive : datedActive)).slice().sort(byTime);
  if (sort === 'reverse' || (activeTab === 'done' && sort === 'time')) shown.reverse();
  if (!shown.length) {
    return tb + '<div class="empty">' + (activeTab === 'done' ? 'لا توجد مهام مكتملة بعد' : activeTab === 'undated' ? 'لا توجد مهام بدون موعد' : 'لا توجد مهام بموعد محدد') + '</div>';
  }
  const nearestId = activeTab === 'active' ? (upcomingTasks().find((u) => shown.some((x) => x.id === u.id))?.id || '') : '';
  let groups = new Map();
  for (const t of shown) {
    const p = taskLocalParts(t);
    const gk = (activeTab === 'undated' || sort === 'subject') ? ('s:' + (t.courseId || '_general')) : !p.hasDate ? 'undated' : late(t) ? 'late' : p.day;
    if (!groups.has(gk)) groups.set(gk, []);
    groups.get(gk).push(t);
  }
  if (activeTab === 'undated' || sort === 'subject') {
    groups = new Map([...groups].sort(([a], [b]) => getCourseIdentity(courseById(a.slice(2))).name.localeCompare(getCourseIdentity(courseById(b.slice(2))).name, 'ar')));
  }
  let html = tb + (activeTab === 'undated' ? '<p class="quiet" style="font-size:13px;margin:4px 0 10px">مهام بدون موعد محدد — اضغط على أي مهمة لتحديد موعدها أو إكمالها.</p>' : '') + '<div class="tl-groups">';
  for (const [gk, items] of groups) {
    const isLate = gk === 'late';
    const open = !folded.has('tl:' + gk);
    const title = isLate ? 'متأخرة' : gk === 'undated' ? 'بدون موعد' : gk.startsWith('s:') ? getCourseIdentity(courseById(gk.slice(2))).name : (gk === today() ? 'اليوم' : gk === dayAt(1) ? 'غدًا' : (C ? C.formatArabicDate(gk, false) : fullDate(gk, false)));
    html += '<section class="tl-group">' +
      '<button type="button" class="tl-group-head' + (isLate ? ' is-late' : '') + '" data-act="fold" data-v="' + esc('tl:' + gk) + '" aria-expanded="' + open + '">' +
      '<bdi>' + esc(title) + '</bdi><span class="count">' + items.length + '</span><span class="tl-group-rule"></span><span class="tl-group-chev">' + icon('down', '', 15) + '</span></button>' +
      (open ? '<div class="tl-entries">' +
        (isLate ? '<div style="margin-bottom:8px;display:flex;justify-content:flex-end"><button type="button" class="filter accent" data-act="markAllOverdueDone">' + icon('check', '', 14) + 'إكمال كل المتأخرة (' + items.length + ')</button></div>' : '') +
        items.map((t) => timelineCardHTML(t, Boolean(nearestId && t.id === nearestId))).join('') + '</div>' : '') +
      '</section>';
  }
  return html + '</div>';
}

function renderPlanner() {
  const C = window.MasarUiCore;
  const dayKey = activeDayKey();
  const dObj = C.parseDayKey(dayKey) || new Date();
  const weekKeys = C.getWeekRange(dayKey);
  const elig = semesterDeliverables().filter(matches);
  const dayTasks = (dk) => elig.filter((t) => taskLocalParts(t).day === dk).sort(byTime);

  const toolbar = '<div class="space topline">' +
    (plannerView === 'timeline'
      ? '<div class="row tight"><h2>الخط الزمني</h2></div>'
      : '<div class="row tight"><h2>' + months[dObj.getMonth()] + ' <bdi>' + dObj.getFullYear() + '</bdi></h2>' +
        '<button type="button" class="ico" data-act="plannerMove" data-v="-1" aria-label="السابق" title="السابق">' + icon('right', '', 17) + '</button>' +
        '<button type="button" class="ico" data-act="plannerMove" data-v="1" aria-label="التالي" title="التالي">' + icon('left', '', 17) + '</button>' +
        (dayKey !== today() ? '<button type="button" class="filter accent" data-act="plannerToday">اليوم</button>' : '') +
        '</div>') +
    '<div class="seg" role="group" aria-label="طريقة عرض المخطط">' +
    [['list', 'list', 'قائمة'], ['cards', 'cards', 'بطاقات'], ['timeline', 'week', 'خط زمني'], ['week', 'week', 'أسبوع'], ['month', 'cal', 'شهر'], ['board', 'board', 'لوحة']].map(([k, ic, lbl]) =>
      '<button type="button" class="' + (plannerView === k ? 'on' : '') + '" data-act="plannerView" data-v="' + k + '" aria-pressed="' + (plannerView === k) + '">' + icon(ic, '', 16) + lbl + '</button>'
    ).join('') + '</div></div>';

  const strip = '<div class="days">' + weekKeys.map((dk) => {
    const dt = C.parseDayKey(dk);
    const dts = dayTasks(dk);
    const dots = dts.slice(0, 3).map((t) => '<i style="--c:' + getCourseIdentity(courseById(t.courseId)).color + '"></i>').join('');
    return '<button type="button" class="day' + (dk === dayKey ? ' sel' : '') + '" data-act="plannerDay" data-v="' + dk + '" aria-label="' + C.formatArabicDate(dk, true) + '">' +
      days[dt.getDay()] + '<strong>' + dt.getDate() + '</strong><div class="dots">' + dots + '</div></button>';
  }).join('') + '</div>';

  let bodyHtml = '';
  if (plannerView === 'month') {
    const cells = C.getMonthGridCells(dObj.getFullYear(), dObj.getMonth());
    const head = [6, 0, 1, 2, 3, 4, 5].map((i) => '<small>' + days[i] + '</small>').join('');
    const grid = cells.map((cell) => {
      const ts = dayTasks(cell.key);
      const chips = ts.slice(0, 2).map((t) => {
        const ci = getCourseIdentity(courseById(t.courseId));
        return '<span style="--c:' + ci.color + '">' + (t.type === 'exam' ? 'امتحان ' : '') + esc(ci.alias) + '</span>';
      }).join('') + (ts.length > 2 ? '+' + (ts.length - 2) : '');
      return '<button type="button" class="cell' + (cell.key === dayKey ? ' sel' : (!cell.inMonth ? ' out' : '')) + '" data-act="plannerDay" data-v="' + cell.key + '" aria-label="' + C.formatArabicDate(cell.key, true) + '">' + cell.dayNum + chips + '</button>';
    }).join('');
    bodyHtml = '<div class="calendar">' + head + grid + '</div>' + plannerAgendaHTML(dayKey, false);
  } else if (plannerView === 'week') {
    const cols = weekKeys.map((dk) => {
      const dt = C.parseDayKey(dk);
      const items = dayTasks(dk).map((t) => {
        const ci = getCourseIdentity(courseById(t.courseId));
        const p = taskLocalParts(t);
        return '<button type="button" class="weekitem" style="--c:' + ci.color + '" data-act="detail" data-v="' + esc(t.id) + '"><b>' + days[dt.getDay()] + ' · ' + (p.hasDate ? C.formatArabicTime(p.time) : '') + '</b>' + esc(t.title) + '<br>' + esc(ci.name) + '</button>';
      }).join('');
      return '<div class="weekcol">' + items + '</div>';
    }).join('');
    bodyHtml = strip + '<div class="week">' + cols + '</div>' + plannerAgendaHTML(dayKey, false);
  } else if (plannerView === 'board') {
    const boardCols = [
      ['todo', 'للبدء', 'in_progress', 'ابدأ'],
      ['in_progress', 'قيد التنفيذ', 'done', 'إكمال'],
      ['done', 'مكتملة', 'todo', 'استرجاع'],
    ];
    const allBoard = elig.sort(byTime);
    const colHtml = boardCols.map(([st, lbl, nextSt, actLbl]) => {
      const list = allBoard.filter((t) => (st === 'done' ? isDone(t) : st === 'in_progress' ? isInProgress(t) : (!isDone(t) && !isInProgress(t))));
      const cards = list.map((t) => {
        const ci = getCourseIdentity(courseById(t.courseId));
        const p = taskLocalParts(t);
        return '<article class="kanban-card" draggable="true" data-task-id="' + esc(t.id) + '" style="--c:' + ci.color + '">' +
          '<button type="button" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(t.title) + '</bdi></button>' +
          '<div class="space"><small>' + (p.hasDate ? C.formatArabicDate(p.day, false) : 'بدون موعد') + '</small>' +
          '<button type="button" class="filter accent" data-act="setStatus" data-v="' + esc(t.id + '|' + nextSt) + '">' + actLbl + '</button></div></article>';
      }).join('') || '<small class="quiet">فارغة</small>';
      return '<div class="kanban-col" data-drop-status="' + st + '"><h3>' + lbl + ' <span class="count">' + list.length + '</span></h3>' + cards + '</div>';
    }).join('');
    bodyHtml = '<div class="kanban">' + colHtml + '</div>';
  } else if (plannerView === 'timeline' && window.MasarTimelinePlanner) {
    bodyHtml = window.MasarTimelinePlanner.render({
      courses: semesterCourses(),
      tasks: semesterDeliverables().filter(matches),
      isDone,
      colorOf: (c) => getCourseIdentity(c).color,
      nameOf: (c) => getCourseIdentity(c).name,
      taskLocalParts,
    });
  } else if (plannerView === 'cards') {
    bodyHtml = renderTimelineCardsHTML();
  } else {
    bodyHtml = strip + plannerAgendaHTML(dayKey, uiPrefs.listMode === 'timeline');
  }

  return '<section class="panel planner">' + toolbar + bodyHtml + '</section>';
}

function renderWelcomeRow(title, desc, actionsHtml) {
  return '<div class="space welcome wrap"><div><h1>' + title + '</h1><p class="sub">' + desc + '</p></div><div class="row tight">' + actionsHtml + '</div></div>';
}

async function refreshFileStorageMap() {
  try {
    const r = await api('/api/files/storage-status');
    if (r && r.ok && Array.isArray(r.files)) {
      const m = {};
      for (const f of r.files) { if (f && f.id) m[f.id] = f; }
      dbState.fileStorageMap = m;
    }
  } catch {}
}

function renderPersistentAlertsBarHTML() {
  const alerts = Array.isArray(dbState.activeAlerts) ? dbState.activeAlerts : [];
  if (!alerts.length) return '';
  return '<div class="mas-alert-bar" role="alert" style="margin-bottom:14px">' + alerts.slice(0, 3).map((a) => {
    const act = a.recoveryAction;
    const sevCls = a.severity === 'critical' || a.severity === 'error' ? ' is-' + esc(a.severity) : '';
    const actBtn = act && act.type
      ? '<button type="button" class="primary" style="height:34px;padding:0 12px;font-size:12.5px" data-act="appAlertAction" data-v="' + esc(act.type) + '">' + esc(act.label || 'إصلاح الآن') + '</button>'
      : '';
    return '<div class="mas-alert-item' + sevCls + '">' +
      '<div class="mas-alert-msg"><strong>' + esc(a.userMessage || '') + '</strong>' +
      (a.errorCode ? '<small>رمز: ' + esc(a.errorCode) + '</small>' : '') +
      '</div><div class="row tight">' + actBtn +
      '<button type="button" class="ico" style="width:30px;height:30px" data-act="appDismissAlert" data-v="' + esc(a.alertId || a.alertKey) + '" aria-label="إغلاق">×</button>' +
      '</div></div>';
  }).join('') + '</div>';
}

function renderPlannerHome() {
  const C = window.MasarUiCore;
  const rawName = String(dbState.settings?.displayName || '').trim();
  const greet = C.greetingForHour(C.getNow().getHours()) + (rawName && rawName !== 'مسار' ? ('، ' + esc(rawName)) : '');
  const reviewCnt = Array.isArray(dbState.reviewInbox) ? dbState.reviewInbox.length : 0;
  const wide = plannerView === 'week' || plannerView === 'month' || plannerView === 'board' || plannerView === 'timeline';
  const largeTimer = uiPrefs.focus && (uiPrefs.bigTimer || (!uiPrefs.upcoming && !uiPrefs.progress));
  const widgets = [];
  if (uiPrefs.upcoming) widgets.push(upcomingPanelHTML());
  else if (uiPrefs.exam) {
    const fEx = C.getFeaturedExam(semesterTasks(), C.getNow().getTime());
    if (fEx) widgets.push('<section class="panel deadlineBox">' + examCardHTML(fEx) + '</section>');
  }
  if (uiPrefs.progress) widgets.push(coursesProgressPanelHTML());
  if (largeTimer) {
    if (uiPrefs.reverse) widgets.unshift(focusTimerCardHTML());
    else widgets.push(focusTimerCardHTML());
  }
  const hasSide = widgets.length > 0 && !wide;
  const leftSec = focusSession ? remaining() : timerPresetMins * 60;
  const isIdle = !focusSession || (!focusSession.end && leftSec === focusSession.total);
  const miniTimerBtn = (uiPrefs.focus && (!largeTimer || wide) && isIdle)
    ? '<button type="button" class="soft miniTimer" data-act="island" aria-label="مؤقت التركيز" title="مؤقت التركيز">' + icon('timer', '', 18) + '<bdi>' + fmt(leftSec) + '</bdi></button>'
    : '';
  const actionsHtml =
    '<button type="button" class="primary" data-act="new" aria-label="إضافة مهمة">' + icon('plus', '', 20) + '<span>مهمة جديدة</span></button>' +
    '<button type="button" class="outline planner-tools-btn" data-act="plannerTools" aria-label="أدوات المخطط" title="أدوات المخطط">' + icon('tools', '', 18) + (reviewCnt > 0 ? '<i class="badge-dot" aria-hidden="true"></i>' : '') + '</button>' +
    '<button type="button" class="outline" data-act="appearance" aria-label="تخصيص الواجهة" title="تخصيص الواجهة">' + icon('adjust', '', 18) + '</button>' +
    miniTimerBtn;

  const gridCls = !hasSide ? 'grid single' : (uiPrefs.flip ? 'grid flip' : 'grid');
  const isCloudConn = Boolean(dbState.settings?.cloudConnected);
  const hasFbCfg = Boolean(dbState.settings?.firebaseConfig?.projectId);
  const isEmptyWorkspace = semesterCourses().length === 0 && semesterTasks().length === 0;
  const pubCatCount = (dbState.catalog?.courses || []).filter((c) => c && c.published !== false).length;
  let startCard = renderPersistentAlertsBarHTML();
  if (isEmptyWorkspace) {
    const subMsg = pubCatCount > 0
      ? ('حسابك جاهز — اختر موادك من الكتالوج (' + pubCatCount + ' مادة منشورة) أو أضف موادك الشخصية مباشرة.')
      : 'حسابك جاهز — ابدأ بإضافة موادك الشخصية أو اسحبها من Teams / واتساب أو جدول PDF.';
    startCard += '<section class="panel" style="margin-bottom:14px;padding:14px 16px;display:flex;flex-direction:column;gap:10px">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
      '<div><strong style="display:block;margin-bottom:2px">حسابك جاهز — ابدأ بإضافة موادك أو اختيارها من الكتالوج</strong>' +
      '<span class="sub" style="margin:0">' + esc(subMsg) + '</span></div>' +
      (!isCloudConn ? '<button type="button" class="primary" data-act="' + (hasFbCfg ? 'cloudGoogleLogin' : 'cloudSync') + '">' + icon('bolt', '', 16) + '<span>تسجيل الدخول بحساب Google</span></button>' : '') +
      '</div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="primary" data-act="courses">' + icon('plus', '', 16) + '<span>إضافة مادة جديدة</span></button>' +
      '<button type="button" class="soft" data-act="openCatalogPicker">' + icon('books', '', 16) + '<span>اختيار موادي من الكتالوج</span></button>' +
      '<button type="button" class="outline" data-act="autosync">' + icon('bolt', '', 16) + '<span>سحب تلقائي من Teams / واتساب</span></button>' +
      '<button type="button" class="outline" data-act="pdfSchedule">' + icon('file', '', 16) + '<span>استيراد جدول PDF / صورة</span></button>' +
      (!dbState.system?.isFriendDistribution ? '<button type="button" class="outline" data-act="openAdminStudio">' + icon('gear', '', 16) + '<span>لوحة الإدارة (Admin Studio)</span></button>' : '') +
      '</div></section>';
  } else if (!isCloudConn) {
    startCard += '<section class="panel" style="margin-bottom:14px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
      '<span class="sub" style="margin:0">سجّل الدخول بحساب Google لمزامنة جدولك وموادك، أو اختر موادك من الكتالوج.</span>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="primary" data-act="' + (hasFbCfg ? 'cloudGoogleLogin' : 'cloudSync') + '">' + icon('bolt', '', 16) + '<span>تسجيل الدخول بحساب Google</span></button>' +
      '<button type="button" class="soft" data-act="openCatalogPicker">' + icon('books', '', 16) + '<span>اختيار موادي من الكتالوج</span></button>' +
      (!dbState.system?.isFriendDistribution ? '<button type="button" class="outline" data-act="openAdminStudio">' + icon('gear', '', 16) + '<span>لوحة الإدارة</span></button>' : '') +
      '</div></section>';
  }
  return renderWelcomeRow(greet, C.formatArabicDate(today(), true), actionsHtml) +
    startCard +
    '<div class="' + gridCls + '">' + renderPlanner() + (hasSide ? '<aside class="stack">' + widgets.join('') + '</aside>' : '') + '</div>';
}

function getCurrentStudyDoc() {
  const t = byId(studyState.taskId);
  const courseId = studyState.courseId || t?.courseId || '';
  const atts = t?.attachments || [];
  let att = null;
  if (studyState.attId) att = atts.find((a) => a.id === studyState.attId) || null;
  if (!att && studyState.localFileId) att = atts.find((a) => a.localFileId === studyState.localFileId) || null;
  if (!att && atts.length) att = atts[0];
  const fileId = studyState.localFileId || att?.localFileId || '';
  const name = studyState.attName || att?.name || t?.title || (courseById(courseId)?.name || 'وضع المذاكرة');
  const docKey = fileId || att?.id || (t ? ('task_' + t.id) : (courseId ? ('course_' + courseId) : 'general'));
  const accountScope = dbState.settings?.firebaseUid || 'local';
  const noteKey = window.MasarUiCore.buildStudyNoteKey(accountScope, courseId, docKey);
  return { task: t, courseId, atts, att, fileId, name, docKey, noteKey };
}

function renderStudyMode() {
  const doc = getCurrentStudyDoc();
  const cObj = courseById(doc.courseId);
  const subTitle = cObj ? cObj.name : (doc.task ? typeLabel(doc.task.type) : 'اختر ملفًا أو مهمة للمذاكرة');
  const exitBtn = '<button type="button" class="outline" style="width:auto;padding:0 14px" data-act="exitStudy">إنهاء العرض</button>';
  const attSwitch = doc.atts.length > 1
    ? '<div class="row tight wrap" style="margin-bottom:10px">' + doc.atts.map((a) =>
        '<button type="button" class="move-pill' + ((doc.att && doc.att.id === a.id) ? ' active' : '') + '" data-act="pickStudyAtt" data-v="' + esc((doc.task?.id || '') + '|' + a.id) + '"><bdi>' + esc(a.name) + '</bdi></button>'
      ).join('') + '</div>'
    : '';

  let viewerHtml = '';
  const mimeOrName = String(doc.name || '').toLowerCase();
  const localUrl = doc.fileId ? apiDirectUrl('/api/files/' + encodeURIComponent(doc.fileId)) : '';
  const extUrl = safeHttpUrl(doc.att?.previewUrl || doc.att?.originalUrl || studyState.attUrl || '');
  if (localUrl) {
    if (/\.(png|jpe?g|webp|gif)$/i.test(mimeOrName)) {
      viewerHtml = '<img class="study-media-img" src="' + esc(localUrl) + '" alt="' + esc(doc.name) + '">';
    } else if (/\.(mp4|webm)$/i.test(mimeOrName)) {
      viewerHtml = '<video class="study-media-video" controls src="' + esc(localUrl) + '"></video>';
    } else if (/\.pdf$/i.test(mimeOrName) || /\.txt$/i.test(mimeOrName)) {
      viewerHtml = '<iframe class="study-media-frame" src="' + esc(localUrl) + '" title="' + esc(doc.name) + '"></iframe>';
    } else {
      viewerHtml = '<div class="sheet' + (studyState.dim ? ' dim' : '') + '"><h1>' + esc(doc.name) + '</h1><p>هذا النوع من الملفات غير مدعوم للمعاينة المباشرة داخل الصفحة.</p><a class="primary" style="text-decoration:none" href="' + esc(apiDirectUrl('/api/files/' + encodeURIComponent(doc.fileId) + '?download=1')) + '">تحميل الملف</a></div>';
    }
  } else if (extUrl) {
    const pv = doc.att ? buildAttachmentPreview(doc.att) : null;
    if (pv && pv.mode === 'img') {
      viewerHtml = '<img class="study-media-img" src="' + esc(pv.url) + '" alt="' + esc(doc.name) + '">';
    } else if (pv && pv.mode === 'iframe') {
      let pvHost = '';
      try { pvHost = new URL(pv.url).hostname.toLowerCase(); } catch {}
      const trustedEmbed = pvHost === 'drive.google.com' || pvHost === 'sharepoint.com' || pvHost.endsWith('.sharepoint.com');
      const sbAttr = trustedEmbed ? 'allow-scripts allow-same-origin allow-forms' : '';
      viewerHtml = '<iframe class="study-media-frame" src="' + esc(pv.url) + '" title="' + esc(doc.name) + '" sandbox="' + sbAttr + '"></iframe>';
    } else {
      viewerHtml = '<div class="sheet' + (studyState.dim ? ' dim' : '') + '"><h1>' + esc(doc.name) + '</h1><p>افتح الملف من المصدر الخارجي للمذاكرة.</p><a class="primary" style="text-decoration:none" href="' + esc(extUrl) + '" target="_blank" rel="noopener noreferrer">فتح الرابط</a></div>';
    }
  } else if (doc.task) {
    viewerHtml = '<div class="sheet' + (studyState.dim ? ' dim' : '') + '"><b>' + esc(cObj?.name || 'مهمة دراسية') + '</b><h1>' + esc(doc.task.title) + '</h1>' +
      (doc.task.notes ? '<p style="white-space:pre-wrap">' + esc(doc.task.notes) + '</p>' : '<p>لا يوجد ملف مرفق بهذه المهمة — يمكنك كتابة ملاحظاتك وبدء جلسة التركيز في العمود الجانبي.</p>') + '</div>';
  } else {
    viewerHtml = '<div class="sheet' + (studyState.dim ? ' dim' : '') + '"><b>وضع المذاكرة</b><h1>ابدأ جلسة تركيز هادئة</h1><p>اختر محاضرة من مكتبة المحاضرات أو اضغط «وضع المذاكرة» داخل أي مهمة لفتح ملفها هنا بجانب المؤقت والملاحظات.</p><button type="button" class="primary" data-act="materials">فتح مكتبة المحاضرات</button></div>';
  }

  const savedNote = (dbState.studyNotes && dbState.studyNotes[doc.noteKey]) || null;
  const noteText = savedNote ? String(savedNote.text || '') : '';
  const statusTxt = studyState.noteStatus || (savedNote?.updatedAt ? 'محفوظة في مسار ✓' : 'تُحفظ تلقائيًا عند الكتابة');
  const related = doc.courseId
    ? semesterDeliverables().filter((x) => x.courseId === doc.courseId && !isDone(x)).sort(byTime)
    : [];

  return renderWelcomeRow('وضع المذاكرة', esc(subTitle), exitBtn) +
    '<div class="grid study">' +
    '<div class="stack">' +
    '<section class="panel pad reader">' +
    '<div class="space wrap" style="margin-bottom:12px"><bdi class="row tight">' + icon('file', '', 18) + esc(doc.name) + '</bdi>' +
    '<span class="row tight">' + (localUrl ? '<a class="link" style="text-decoration:none" href="' + esc(apiDirectUrl('/api/files/' + encodeURIComponent(doc.fileId) + '?download=1')) + '">تحميل</a>' : '') +
    '<button type="button" class="ico" data-act="toggleStudyDim" aria-label="تبديل إضاءة الصفحة" title="تبديل إضاءة الصفحة">' + icon('moon', '', 18) + '</button></span></div>' +
    attSwitch + viewerHtml + '</section>' +
    (related.length ? '<section class="panel pad"><h3>مهام المادة</h3>' + related.map(plannerTaskRowHTML).join('') + '</section>' : '') +
    '</div>' +
    '<aside class="stack">' + focusTimerCardHTML() +
    '<section class="panel pad notes"><h3 class="row tight">' + icon('edit', '', 18) + ' ملاحظاتي</h3>' +
    '<textarea id="studyNotesInput" dir="auto" data-note-key="' + esc(doc.noteKey) + '" data-course-id="' + esc(doc.courseId) + '" data-doc-key="' + esc(doc.docKey) + '" placeholder="اكتب أهم نقطة هنا…">' + esc(noteText) + '</textarea>' +
    '<div class="space" style="margin-top:6px"><small id="studyNoteSaved">' + esc(statusTxt) + '</small>' +
    '<button type="button" class="link" id="studyNoteRetry" data-act="retryStudyNote"' + (studyState.noteError ? '' : ' hidden') + '>إعادة المحاولة</button></div>' +
    '</section></aside></div>';
}

function allDueDrawer(mode = 'all') {
  const C = window.MasarUiCore;
  const nowMs = C.getNow().getTime();
  const showExams = mode === 'exams';
  const showOverdue = mode === 'overdue';
  const showUndated = mode === 'undated';
  const fut = C.getFutureDeliverables(semesterTasks(), nowMs);
  const ov = C.getOverdueDeliverables(semesterTasks(), nowMs);
  const undated = semesterDeliverables().filter((t) => !isDone(t) && !taskLocalParts(t).hasDate);
  const list = showUndated ? undated : showOverdue ? ov : (showExams ? fut.filter((t) => t.type === 'exam') : fut);
  const tabs = '<div class="seg" style="margin-bottom:12px">' +
    '<button type="button" class="' + (!showExams && !showOverdue && !showUndated ? 'on' : '') + '" data-act="allDue" data-v="all">الكل (' + fut.length + ')</button>' +
    '<button type="button" class="' + (showExams ? 'on' : '') + '" data-act="allDue" data-v="exams">الامتحانات (' + fut.filter((t) => t.type === 'exam').length + ')</button>' +
    '<button type="button" class="' + (showOverdue ? 'on' : '') + '" data-act="allDue" data-v="overdue">المتأخرة (' + ov.length + ')</button>' +
    '<button type="button" class="' + (showUndated ? 'on' : '') + '" data-act="allDue" data-v="undated">بدون موعد (' + undated.length + ')</button></div>';
  const bulkOverdueBtn = (showOverdue && ov.length)
    ? '<button type="button" class="primary wide" style="margin-bottom:12px" data-act="markAllOverdueDone">' + icon('check', '', 17) + 'إكمال كل المتأخرة (' + ov.length + ')</button>'
    : '';
  show('allDue', showUndated ? 'مهام بدون موعد' : 'المواعيد القادمة', tabs + bulkOverdueBtn + (list.length ? list.map((t) => dueRowHTML(t, true)).join('') : ('<p class="empty">' + (showUndated ? 'لا توجد مهام بدون موعد' : 'لا توجد مواعيد في هذا القسم') + '</p>')), true);
}

function courseDrawer(courseId) {
  const C = window.MasarUiCore;
  const list = C.getCourseProgressList(semesterCourses(), semesterTasks());
  const item = list.find((r) => r.courseId === String(courseId));
  if (!item) return;
  const ci = getCourseIdentity(item.course);
  const body = '<div class="block stack">' +
    '<div class="space"><strong>' + (item.total ? ('أُنجز ' + item.done + ' من ' + item.total + ' مهام') : 'لا توجد مهام') + '</strong>' +
    '<bdi>' + (item.total ? item.pct + '%' : '—') + '</bdi></div>' +
    '<span class="progress wide"><i style="width:' + item.pct + '%;background:' + ci.color + '"></i></span></div>' +
    '<h3 style="margin:18px 0 8px">المهام المتبقية</h3>' +
    (item.remaining.length ? item.remaining.map((t) => dueRowHTML(t, true)).join('') : '<small>لا توجد مهام متبقية</small>') +
    '<div class="sep"></div>' +
    '<button type="button" class="soft wide" data-act="courseJump" data-v="' + esc(item.courseId) + '">عرض المادة في المخطط</button>' +
    '<button type="button" class="outline wide" style="margin-top:8px" data-act="openStudyCourse" data-v="' + esc(item.courseId) + '">' + icon('headphones', '', 17) + 'فتح في وضع المذاكرة</button>';
  show('courseDrawer', '<bdi>' + esc(item.course.name) + '</bdi>', body, true);
}

function appearanceDrawer() {
  const bgs = [['plain', 'فحمي', '#0d0d13'], ['glow', 'وهج', 'radial-gradient(at top right,#514086,#11111c)'], ['aurora', 'تدرّج', 'linear-gradient(130deg,#684f9b,#224b52)'], ['photo', 'صورتك', '#2c2b38']];
  const dens = [['minimal', 'بسيط'], ['normal', 'مريح'], ['compact', 'مضغوط']];
  const toggles = [
    ['exam', 'أقرب امتحان'],
    ['upcoming', 'المواعيد القادمة'],
    ['progress', 'تقدّم المواد'],
    ['focus', 'مؤقت التركيز'],
    ['bigTimer', 'إظهار المؤقت بحجمه الكامل'],
    ['flip', 'نقل الملخص لليمين'],
    ['reverse', 'تقديم المؤقت الكبير على باقي البطاقات'],
  ];
  const html = '<div class="stack">' +
    '<h3>الخلفية</h3><div class="options">' + bgs.map(([k, lbl, styleBg]) =>
      '<button type="button" class="' + (uiPrefs.bg === k ? 'active' : '') + '" data-act="' + (k === 'photo' ? 'triggerPhotoUpload' : 'setBg') + '" data-v="' + k + '">' +
      '<i style="background:' + styleBg + '">' + (k === 'photo' ? icon('plus', '', 18) : (uiPrefs.bg === k ? icon('check', '', 18) : '')) + '</i>' + lbl + '</button>'
    ).join('') + '</div>' +
    '<input type="file" id="appearancePhotoInput" accept="image/jpeg,image/webp,image/png" hidden>' +
    '<h3>كثافة العرض</h3><div class="seg">' + dens.map(([k, lbl]) =>
      '<button type="button" class="' + (uiPrefs.density === k ? 'on' : '') + '" data-act="setDensity" data-v="' + k + '">' + lbl + '</button>'
    ).join('') + '</div>' +
    '<div class="sep"></div><h3>ملخص اليوم في عرض القائمة</h3><div>' + toggles.map(([k, lbl]) =>
      '<label class="choice"><span>' + lbl + '</span><input type="checkbox" data-pref-key="' + k + '"' + (uiPrefs[k] ? ' checked' : '') + '></label>'
    ).join('') + '</div>' +
    '<button type="button" class="outline" data-act="classicLayout">التصميم السابق مع المؤقت الكبير</button>' +
    '<button type="button" class="outline" data-act="restoreUiPrefs">استعادة الشكل الافتراضي</button>' +
    '<button type="button" class="primary" data-act="close">تم</button></div>';
  show('appearance', 'تخصيص الواجهة', html, true);
}

function plannerToolsDialog() {
  const revCnt = Array.isArray(dbState.reviewInbox) ? dbState.reviewInbox.length : 0;
  const visibleActive = semesterDeliverables().filter((t) => !isDone(t) && matches(t) && (uiPrefs.listMode === 'timeline' || taskLocalParts(t).day === activeDayKey()));
  const html = '<div class="stack">' +
    (revCnt ? '<button type="button" class="soft" data-act="reviewInbox">' + icon('alert', '', 18) + 'صندوق المراجعة الذكي (' + revCnt + ')</button>' : '<button type="button" class="outline" data-act="reviewInbox">' + icon('alert', '', 18) + 'صندوق المراجعة الذكي</button>') +
    '<button type="button" class="outline" data-act="pdfSchedule">' + icon('file', '', 18) + 'استيراد جدول PDF</button>' +
    '<button type="button" class="outline" data-act="imageOcr">' + icon('camera', '', 18) + 'مسح صورة (OCR)</button>' +
    '<button type="button" class="outline" data-act="autosync">' + icon('bolt', '', 18) + 'السحب التلقائي (Teams / WhatsApp)</button>' +
    '<button type="button" class="outline" data-act="aiAuditTasks">' + icon('bolt', '', 18) + 'تنظيف المواعيد المشبوهة بـ Flash</button>' +
    '<button type="button" class="outline" data-act="overviewStats">' + icon('chart', '', 18) + 'ملخص الفصل والإحصائيات</button>' +
    '<button type="button" class="outline" data-act="export">' + icon('download', '', 18) + 'تصدير تقويم (.ics)</button>' +
    (visibleActive.length ? '<div class="sep"></div><button type="button" class="soft" data-act="markAllDone">' + icon('check', '', 18) + 'إكمال المعروض (' + visibleActive.length + ')</button>' : '') +
    '</div>';
  show('plannerTools', 'أدوات المخطط', html, false);
}

function profileMenuDialog() {
  const sem = activeSemester();
  const connected = Boolean(dbState.settings?.cloudConnected);
  const fbEmail = String(dbState.settings?.firebaseEmail || '').trim();
  const hasFbCfg = Boolean(dbState.settings?.firebaseConfig?.projectId);
  const display = String(dbState.settings?.displayName || '').trim();
  const statusTxt = connected
    ? ('متصل بحساب Google ✓' + (fbEmail ? (' (' + esc(fbEmail) + ')') : ''))
    : 'غير مسجل الدخول بحساب Google (العمل على هذا الجهاز)';
  const html = '<div class="stack">' +
    '<p class="sub">' + esc(sem?.name || 'الفصل الدراسي الحالي') + ' · ' + statusTxt + '</p>' +
    (connected
      ? '<button type="button" class="soft" data-act="cloudSyncNow">' + icon('sync', '', 18) + 'مزامنة السحابة الآن</button>' +
        '<button type="button" class="outline" data-act="cloudGoogleLogin">' + icon('bolt', '', 18) + 'تغيير حساب Google</button>'
      : '<button type="button" class="primary" data-act="' + (hasFbCfg ? 'cloudGoogleLogin' : 'cloudSync') + '">' + icon('bolt', '', 18) + 'تسجيل الدخول بحساب Google</button>') +
    '<button type="button" class="soft" data-act="openCatalogPicker">' + icon('books', '', 18) + 'كتالوج المواد (اختيار موادي ومواعيدي)</button>' +
    (!dbState.system?.isFriendDistribution ? '<button type="button" class="outline" data-act="openAdminStudio">' + icon('gear', '', 18) + 'لوحة الإدارة المتكاملة (Admin Studio)</button>' : '') +
    '<div class="sep"></div>' +
    '<button type="button" class="outline" data-act="setting">' + icon('gear', '', 18) + 'إعدادات الطالب (المظهر، المواد، والتنبيهات)</button>' +
    '</div>';
  show('profile', display && display !== 'مسار' ? esc(display) : 'حسابي', html, false);
}

function overviewStatsDialog() {
  const C = window.MasarUiCore;
  const all = semesterDeliverables();
  const done = all.filter(isDone);
  const active = all.filter((t) => !isDone(t));
  const overdue = C.getOverdueDeliverables(semesterTasks(), C.getNow().getTime());
  const pct = all.length ? Math.round((done.length * 100) / all.length) : 0;
  const next7 = active.filter((t) => {
    const p = taskLocalParts(t);
    if (!p.hasDate) return false;
    const diff = C.calendarDayDiff(today(), p.day);
    return diff >= 0 && diff <= 7;
  });
  const done7 = done.filter((t) => {
    if (!t.completedAt) return false;
    const ts = parseTs(t.completedAt);
    if (!ts) return false;
    const diff = C.calendarDayDiff(dateKey(new Date(ts)), today());
    return diff >= 0 && diff <= 7;
  });
  const todayStudy = getTodayStudySummary();
  const html = '<div class="stack">' +
    '<div class="stat-grid">' +
    '<div class="stat-box"><small>تقدّم الفصل</small><strong>' + pct + '%</strong><small>' + done.length + ' من ' + all.length + '</small></div>' +
    '<div class="stat-box"><small>المهام النشطة</small><strong>' + active.length + '</strong></div>' +
    '<div class="stat-box"><small>المتأخرة</small><strong>' + overdue.length + '</strong></div>' +
    '<div class="stat-box"><small>خلال 7 أيام</small><strong>' + next7.length + '</strong></div>' +
    '<div class="stat-box"><small>مكتملة آخر 7 أيام</small><strong>' + done7.length + '</strong></div>' +
    '<div class="stat-box"><small>مذاكرة اليوم</small><strong>' + (todayStudy.totalSec ? formatStudyDurationArabic(todayStudy.totalSec) : '0 د') + '</strong><small>' + todayStudy.count + ' جلسة</small></div>' +
    '</div>' +
    (overdue.length ? '<button type="button" class="primary" data-act="markAllOverdueDone">' + icon('check', '', 17) + 'إكمال كل المتأخرة (' + overdue.length + ')</button>' +
      '<button type="button" class="soft" data-act="allDue" data-v="overdue">عرض المهام المتأخرة (' + overdue.length + ')</button>' : '') +
    '</div>';
  show('overviewStats', 'ملخص الفصل والإحصائيات', html, false);
}

function islandDialog() {
  const actErr = activityState && activityState.kind === 'error' && activityState.error;
  const actBusy = activityState && activityState.busy;
  let extra = '';
  if (actErr) extra = '<div class="block" style="margin-bottom:12px;color:#ffb4bd"><strong>تعذّرت المزامنة:</strong> ' + esc(activityState.error) + '<div style="margin-top:8px">' + btn('cloudSync', 'فحص الاتصال', 'sync', 'soft') + '</div></div>';
  else if (actBusy) extra = '<div class="block" style="margin-bottom:12px">' + esc(activityState.label || 'جاري العمل في الخلفية…') + '</div>';
  show('island', 'النشاط الحالي', extra + focusTimerCardHTML() + '<button type="button" class="soft wide" style="margin-top:10px" data-act="study">' + icon('headphones', '', 18) + 'وضع المذاكرة</button>', false);
}

function timerOptionsDialog() {
  const html = '<div class="stack"><div class="seg">' +
    [15, 25, 45, 60].map((n) => '<button type="button" class="' + (timerPresetMins === n ? 'on' : '') + '" data-act="setFocusDur" data-v="' + n + '">' + n + ' دقيقة</button>').join('') +
    '</div><p class="sub">اختيار مدة جديدة يعيد ضبط المؤقت.</p>' +
    '<button type="button" class="soft" data-act="study">فتح وضع المذاكرة</button></div>';
  show('timerOptions', 'مدة جلسة التركيز', html, false);
}

function taskMenuDialog(taskId) {
  const t = byId(taskId);
  if (!t) return;
  const done = isDone(t);
  const html = '<div class="stack">' +
    '<button type="button" class="soft" data-act="openStudy" data-v="' + esc(t.id) + '">' + icon('book', '', 18) + 'فتح في وضع المذاكرة</button>' +
    '<button type="button" class="outline" data-act="edit" data-v="' + esc(t.id) + '">' + icon('edit', '', 18) + 'تعديل المهمة</button>' +
    '<button type="button" class="outline" data-act="done" data-v="' + esc(t.id) + '">' + icon('check', '', 18) + (done ? 'استرجاع المهمة' : 'إكمال المهمة') + '</button>' +
    '<button type="button" class="danger" data-act="delete" data-v="' + esc(t.id) + '">' + icon('trash', '', 18) + 'حذف</button>' +
    '</div>';
  show('taskMenu', 'خيارات المهمة', html, false);
}

function filterCourseMenuDialog() {
  const courses = semesterCourses();
  const html = '<div class="stack">' +
    '<button type="button" class="' + (!courseFilter ? 'soft' : 'outline') + '" data-act="setCourseFilter" data-v="">كل المواد' + (!courseFilter ? icon('check', '', 16) : '') + '</button>' +
    courses.map((c) => '<button type="button" class="' + (courseFilter === c.id ? 'soft' : 'outline') + '" data-act="setCourseFilter" data-v="' + esc(c.id) + '"><bdi>' + esc(c.name) + '</bdi>' + (courseFilter === c.id ? icon('check', '', 16) : '') + '</button>').join('') +
    '</div>';
  show('filterCourse', 'تصفية حسب المادة', html, false);
}

function refreshFocusClocksInPlace() {
  const C = window.MasarUiCore;
  const totalSec = focusSession ? Math.max(1, Number(focusSession.total) || timerPresetMins * 60) : timerPresetMins * 60;
  const remSec = focusSession ? remaining() : totalSec;
  const txt = C.formatTimerClock(remSec);
  $$('.clock').forEach((el) => { el.textContent = txt; });
  $$('.ticks:not(.ticks-sw)').forEach((el) => {
    el.innerHTML = C.renderDialTicksSvg(remSec, Number(el.dataset.total) || totalSec);
  });
  const swSec = stopwatchElapsedSec();
  const swTxt = formatStopwatchClock(swSec);
  const swCycle = swSec === 0 ? 0 : ((swSec % 60) || 60);
  $$('.clock-sw').forEach((el) => { el.textContent = swTxt; });
  $$('.ticks-sw').forEach((el) => {
    el.innerHTML = C.renderDialTicksSvg(swCycle, 60);
  });
}

function scheduleStudyNoteSave(noteKey, courseId, docKey, text) {
  dbState.studyNotes = dbState.studyNotes || {};
  const prev = dbState.studyNotes[noteKey];
  const expectedUpdatedAt = prev?.updatedAt || '';
  dbState.studyNotes[noteKey] = { key: noteKey, text, courseId, docKey, updatedAt: expectedUpdatedAt };
  studyState.noteStatus = 'جاري الحفظ…';
  studyState.noteError = '';
  const curTa = $('#studyNotesInput');
  if (curTa && curTa.dataset.noteKey === noteKey) {
    const stEl = $('#studyNoteSaved');
    if (stEl) stEl.textContent = studyState.noteStatus;
    const rBtn = $('#studyNoteRetry');
    if (rBtn) rBtn.hidden = true;
  }
  const existingTimer = studyNoteTimers.get(noteKey);
  if (existingTimer) clearTimeout(existingTimer);
  const timerId = setTimeout(async () => {
    studyNoteTimers.delete(noteKey);
    let nextStatus = '';
    let nextError = '';
    try {
      const res = await api('/api/study-notes', 'POST', { key: noteKey, courseId, docKey, text, expectedUpdatedAt });
      if (res && res.note) {
        dbState.studyNotes[noteKey] = res.note;
        nextStatus = 'تم الحفظ ✓';
      }
    } catch (err) {
      nextStatus = 'تعذر الحفظ — ' + (err?.message || 'تحقق من الاتصال');
      nextError = String(err?.message || 'error');
    }
    const activeTa = $('#studyNotesInput');
    if (activeTa && activeTa.dataset.noteKey === noteKey) {
      studyState.noteStatus = nextStatus;
      studyState.noteError = nextError;
      const lbl = $('#studyNoteSaved');
      if (lbl) lbl.textContent = nextStatus;
      const rBtn = $('#studyNoteRetry');
      if (rBtn) rBtn.hidden = !nextError;
    }
  }, 550);
  studyNoteTimers.set(noteKey, timerId);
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

function toolbar() {
  const tasks = semesterDeliverables();
  const showMarkAll = viewMode === 'board' || tabState === 'active';
  const visibleActive = showMarkAll
    ? tasks.filter((t) => !isDone(t) && matches(t) && (!chosen || taskLocalParts(t).day === chosen))
    : [];
  const tabsHtml = viewMode === 'board'
    ? '<div class="board-meta"><strong>لوحة المهام</strong><span class="count">' + tasks.filter((t) => matches(t) && (!chosen || taskLocalParts(t).day === chosen)).length + '</span></div>'
    : '<div class="tabs">' +
      [['active', 'المهام النشطة'], ['done', 'المكتملة']].map(([key, title]) =>
        '<button data-act="tab" data-v="' + key + '" class="tab ' + (tabState === key ? 'active' : '') + '" aria-pressed="' + (tabState === key) + '">' +
        title + '<span class="count">' + tasks.filter((t) => (key === 'done') === isDone(t)).length + '</span></button>'
      ).join('') + '</div>';
  const switchHtml =
    '<div class="view-switch" role="group" aria-label="طريقة عرض المهام">' +
    '<button type="button" class="' + (viewMode === 'list' ? 'active' : '') + '" data-act="viewMode" data-v="list" aria-pressed="' + (viewMode === 'list') + '">' + icon('agenda') + '<span>قائمة</span></button>' +
    '<button type="button" class="' + (viewMode === 'board' ? 'active' : '') + '" data-act="viewMode" data-v="board" aria-pressed="' + (viewMode === 'board') + '">' + icon('chart') + '<span>بورد</span></button></div>';
  return '<div class="agenda-heading between"><div><h2>جدول المهام</h2><p>تابع تسليماتك ومواعيدك في قائمة زمنية أو لوحة Kanban تفاعلية.</p></div>' +
    '<div class="agenda-head-acts">' +
    (visibleActive.length ? btn('markAllDone', 'إكمال المعروض (' + visibleActive.length + ')', 'check', 'control mark-all-btn') : '') +
    switchHtml + '</div></div>' +
    '<div class="tabbar">' + tabsHtml + '<div class="options">' +
    '<button class="control" data-act="pdfSchedule" aria-label="استيراد جدول PDF">' + icon('file') + '<span>جدول PDF</span></button>' +
    '<button type="button" class="control" data-act="imageOcr" aria-label="مسح صورة">' + icon('camera') + '<span>مسح صورة</span></button>' +
    (viewMode === 'list' ? '<button class="control" data-act="sort" aria-label="ترتيب المهام">' + icon('sort') + '<span>' + ({ time: 'حسب الوقت', subject: 'حسب المادة', reverse: 'الأبعد أولًا' })[sort] + '</span>' + icon('down', 'tiny') + '</button>' : '') +
    '<button data-act="filter" aria-label="تصفية المهام" class="control ' + (hasFilter() ? 'on' : '') + '">' + icon('filter') + '<span>تصفية</span></button>' +
    '</div></div>' + chips();
}

function chips() {
  const chip = (v, txt) => btn('clear', '<bdi>' + esc(txt) + '</bdi>' + icon('close'), '', 'filter', v);
  const cObj = courseById(courseFilter);
  return hasFilter()
    ? '<div class="filters">' +
      (chosen ? chip('day', fullDate(chosen)) : '') +
      (courseFilter ? chip('course', cObj ? cObj.name : 'مادة') : '') +
      (typeFilter ? chip('type', typeLabel(typeFilter)) : '') +
      (examsOnly ? chip('examsOnly', 'امتحانات وكويزات') : '') +
      (weekOnly ? chip('weekOnly', 'خلال 7 أيام') : '') +
      (search ? chip('search', search) : '') +
      btn('clear', 'مسح الكل', '', 'link', 'all') + '</div>'
    : '';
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

function taskHTML(t, highId) {
  const cObj = courseById(t.courseId);
  const ci = getCourseIdentity(cObj);
  const high = highId === t.id;
  const good = isDone(t);
  const p = taskLocalParts(t);
  const attCount = (t.attachments || []).length;
  const sender = String(t.author || '').trim();
  const showTaskFirst = Boolean(courseFilter) || sort === 'subject';

  const headingText = showTaskFirst ? (t.title || ci.name) : ci.name;
  const sub = '<div class="metadata">' +
    (isInProgress(t) ? '<span class="status-pill in-progress">قيد التنفيذ</span><i class="sep"></i>' : '') +
    (sender ? '<bdi class="subname">' + esc(sender) + '</bdi><i class="sep"></i>' : '') +
    (!showTaskFirst ? '<bdi class="task-msg-preview">' + esc(t.title) + '</bdi><i class="sep"></i>' : '') +
    '<span>' + typeLabel(t.type) + '</span>' +
    (locationPillHTML(t) ? '<i class="sep"></i>' + locationPillHTML(t) : '') +
    (attCount ? '<i class="sep"></i><span class="files" aria-label="مرفقات ' + attCount + '">' + icon('clip') + attCount + '</span>' : '') +
    '</div>';

  const pvAtt = (t.attachments || []).find((a) => buildAttachmentPreview(a));
  const pvIsImg = pvAtt && /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(pvAtt.name || ''));
  const pvBtn = pvAtt ? btn('previewModal', pvIsImg ? 'معاينة' : 'معاينة PDF', 'eye', 'preview-btn task-pv-btn', t.id + '|' + pvAtt.id) : '';
  const start = high ? btn('focus', 'ابدأ الآن', 'play', 'primary start', t.id) : '';
  const progBtn = !good ? '<button type="button" class="k-mini-btn" data-act="setStatus" data-v="' + esc(t.id + '|' + (isInProgress(t) ? 'todo' : 'in_progress')) + '" title="' + (isInProgress(t) ? 'إرجاع للانتظار' : 'نقل لقيد التنفيذ') + '">' + (isInProgress(t) ? 'إرجاع' : 'بدء') + '</button>' : '';
  const doneBtn = '<button class="donebox ' + (good ? 'yes' : '') + '" data-act="done" data-v="' + esc(t.id) +
    '" aria-label="' + (good ? 'إعادة فتح ' : 'إكمال ') + esc(ci.name + ' — ' + t.title) +
    '" title="' + (good ? 'إعادة فتح' : 'تحديد كمكتملة') + '"><span>' + icon('check') + '</span></button>';

  const dt = p.hasDate && (sort === 'subject' || late(t))
    ? '<span class="exact">' + asDate(p.day).getDate() + ' ' + months[asDate(p.day).getMonth()] + '</span>'
    : '';

  const timeCol = p.hasDate
    ? '<time class="time" datetime="' + p.day + 'T' + p.time + '" title="' + fullDate(p.day, true) + '">' + dt + clock(p.time) + '<span class="relative" data-diff="' + esc(t.id) + '">' + diffWords(t) + '</span></time>'
    : '<time class="time"><span class="exact">بدون موعد</span><span class="relative" data-diff="' + esc(t.id) + '">غير محدد</span></time>';

  return '<article class="entry ' + (high ? 'isnext ' : '') + (late(t) ? 'late ' : '') + (good ? 'finished ' : '') + (isInProgress(t) ? 'inprog' : '') +
    '" data-id="' + esc(t.id) + '" style="--tint:' + ci.color + '">' +
    timeCol +
    '<div class="axis"><span class="pin"></span></div>' +
    '<div class="task">' + (high ? waves : '') + tile(cObj) +
    '<div class="info">' + (high ? '<div class="tasktop">' + icon('bolt') + 'الموعد الأقرب</div>' : '') +
    '<button class="open-task" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(headingText) + '</bdi></button>' +
    sub + '</div><div class="cardaction">' + progBtn + pvBtn + start + doneBtn + '</div></div></article>';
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

function agenda() {
  if (loadState === 'loading') {
    return toolbar() + '<div class="empty">' + icon('clock') + '<h2>جاري تحميل المهام...</h2></div>';
  }
  if (loadState === 'error') {
    return toolbar() + '<div class="empty">' + icon('alert') + '<h2>تعذّر الاتصال بالخادم المحلي</h2><p class="quiet">' + esc(loadErrorMsg) + '</p>' + btn('retry', 'إعادة المحاولة', 'reset', 'primary') + '</div>';
  }

  let html = reviewBannerHTML() + dateStripHTML() + (tabState === 'active' ? finalsCountdownHTML() : '') + toolbar();
  if (viewMode === 'board') {
    const boardTasks = semesterDeliverables()
      .filter((t) => matches(t) && (!chosen || taskLocalParts(t).day === chosen))
      .sort(byTime);
    return html + kanbanBoardHTML(boardTasks);
  }

  let ts = semesterDeliverables().filter((t) => {
    if (!matches(t) || isDone(t) !== (tabState === 'done')) return false;
    if (chosen && taskLocalParts(t).day !== chosen) return false;
    return true;
  }).sort(byTime);

  if (sort === 'reverse' || (tabState === 'done' && sort === 'time')) ts.reverse();

  if (!ts.length) {
    const filtered = hasFilter();
    const completed = tabState === 'done';
    return html + '<div class="empty agenda-empty"><span class="empty-emblem">' + icon(filtered ? 'search' : completed ? 'check' : 'agenda') + '</span><div><h3>' +
      (filtered ? 'لا توجد مهام مطابقة' : completed ? 'لا توجد مهام مكتملة بعد' : 'جاهز للسحب التلقائي من Teams وواتساب') +
      '</h3><p>' +
      (filtered ? 'جرّب إزالة الفلاتر لعرض مهام أخرى.' : completed ? 'لما تكمّل مهمة، هتظهر هنا.' : 'اربط إضافة المتصفح أو أضف أول مهمة عشان تبدأ ترتّب أسبوعك.') +
      '</p></div>' +
      (filtered
        ? btn('clear', 'عرض كل المهام', '', 'control', 'all')
        : completed
          ? btn('tab', 'عرض المهام النشطة', '', 'control', 'active')
          : '<div class="actions" style="width:min(420px,100%)">' + btn('autosync', 'ربط السحب التلقائي (Teams / واتساب)', 'bolt', 'primary') + btn('new', 'إضافة يدوية', 'plus', 'control') + '</div>') +
      '</div>';
  }

  // Highlight one matching unfinished future dated task (nearest deadline, tie-break by stable ID)
  const tsIds = new Set(ts.map((x) => x.id));
  const highId = upcomingTasks().find((t) => tsIds.has(t.id))?.id || null;

  let groups = new Map();
  for (const t of ts) {
    const p = taskLocalParts(t);
    let key;
    if (sort === 'subject') {
      key = 's:' + (t.courseId || '_general');
    } else if (!p.hasDate) {
      key = 'undated';
    } else if (late(t)) {
      key = 'late';
    } else {
      key = p.day;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }

  if (sort === 'subject') {
    groups = new Map([...groups].sort(([a], [b]) => {
      const na = getCourseIdentity(courseById(a.slice(2))).name;
      const nb = getCourseIdentity(courseById(b.slice(2))).name;
      return na.localeCompare(nb, 'ar');
    }));
  } else if (groups.has('undated')) {
    const und = groups.get('undated');
    groups.delete('undated');
    groups.set('undated', und);
  }

  for (const [k, g] of groups) {
    const isLate = k === 'late';
    const isUndated = k === 'undated';
    const bySub = k.startsWith('s:');
    const isNow = k === today();
    const tom = k === dayAt(1);
    const open = !folded.has(k);
    const title = isLate
      ? icon('alert') + 'متأخرة'
      : isUndated
        ? 'بدون موعد'
        : bySub
          ? '<bdi>' + esc(getCourseIdentity(courseById(k.slice(2))).name) + '</bdi>'
          : isNow
            ? 'اليوم'
            : tom
              ? 'غدًا'
              : fullDate(k, asDate(k).getFullYear() !== new Date().getFullYear());
    const subtitle = isNow || tom ? fullDate(k) : '';
    const collapseOld = isLate && g.length > 1 && !chosen && sort === 'time' && !showAllLate;
    const display = collapseOld ? g.slice(-1) : g;

    html += '<section class="group ' + (isLate ? 'late' : '') + '"><h2>' +
      '<button class="secttitle" data-act="fold" data-v="' + esc(k) + '" aria-expanded="' + open + '">' +
      '<span class="daytitle">' + title + '</span>' +
      (subtitle ? '<span class="daylabel">' + subtitle + '</span>' : '') +
      '<span class="count">' + g.length + '</span><span class="dayrule"></span>' + icon('down', 'fold') +
      '</button></h2>' +
      (open
        ? '<div class="tasks">' + display.map((t) => taskHTML(t, highId)).join('') + '</div>' +
          (isLate && g.length > 1 && !chosen && sort === 'time'
            ? btn('expandLate', showAllLate ? 'إظهار آخر موعد فقط' : 'عرض كل المتأخرات (' + g.length + ')', '', 'link morelate')
            : '')
        : '') +
      '</section>';
  }
  return html;
}

function reviewBannerHTML() {
  const items = Array.isArray(dbState.reviewInbox) ? dbState.reviewInbox : [];
  if (!items.length) return '';
  const schedCnt = items.filter((x) => x.kind === 'exam_schedule').length;
  return '<section class="review-banner" aria-label="صندوق المراجعة الذكي">' +
    '<div class="rb-copy"><strong>صندوق المراجعة الذكي (' + items.length + ')</strong>' +
    '<p>' + (schedCnt ? ('تم اكتشاف ' + schedCnt + ' جدول امتحانات PDF + ') : '') + 'عناصر تحتاج تأكيدك السريع قبل إضافتها للجدول.</p></div>' +
    '<div class="rb-acts">' + btn('reviewInbox', 'فتح الصندوق', 'eye', 'primary') +
    (items.length > 1 ? btn('approveAllReview', 'اعتماد الكل', 'check', 'control') : '') + '</div></section>';
}

function reviewInboxDialog() {
  const items = Array.isArray(dbState.reviewInbox) ? dbState.reviewInbox : [];
  const courses = semesterCourses();
  if (!items.length) {
    show('reviewInbox', 'صندوق المراجعة الذكي', '<div class="empty">' + icon('check') + '<h3>كل شيء مراجَع ونظيف!</h3><p class="quiet">أي رسائل غير واضحة أو جداول امتحانات PDF مكتشفة تلقائياً ستظهر هنا.</p></div>');
    return;
  }
  const hasAiVerdicts = items.some((r) => Boolean(r.aiVerdict));
  const aiBadgeHTML = (r) => {
    if (!r.aiVerdict) return '';
    const v = r.aiVerdict;
    const lbl = v === 'dismiss' ? '✕ كلام غير مهم' : (v === 'duplicate' ? '↻ مكرر' : '✓ ميعاد حقيقي');
    const cls = v === 'keep' ? 'ver-badge-ok' : 'ver-badge-old';
    const pct = Math.round(Number(r.aiConfidence || 0) * 100);
    const diffs = [];
    if (r.aiSuggestedTitle && r.aiSuggestedTitle !== r.title) diffs.push('العنوان الأصلي: ' + r.title);
    if (r.aiSuggestedType && r.aiSuggestedType !== r.type) diffs.push('النوع المقترح: ' + r.aiSuggestedType);
    if (r.aiSuggestedCourse && r.aiSuggestedCourse !== r.courseName) diffs.push('المادة المقترحة: ' + r.aiSuggestedCourse);
    if (r.aiSuggestedDueAt && r.aiSuggestedDueAt !== r.dueAt) diffs.push('الموعد المقترح: ' + String(r.aiSuggestedDueAt).replace('T', ' ').slice(0, 16));
    return '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:4px 0;font-size:.78rem">' +
      '<span class="' + cls + '">' + lbl + (pct ? (' · ' + pct + '%') : '') + '</span>' +
      (r.aiReason ? '<span class="quiet">' + esc(r.aiReason) + '</span>' : '') +
      (diffs.length ? '<div class="quiet" style="width:100%;font-size:.75rem">' + diffs.map((d) => esc(d)).join(' · ') + '</div>' : '') +
      '</div>';
  };
  const cards = items.map((r) => {
    if (r.kind === 'exam_schedule') {
      const exs = Array.isArray(r.exams) ? r.exams : [];
      return '<article class="review-card" data-rev-id="' + esc(r.id) + '">' +
        '<div class="between" style="flex-wrap:wrap;gap:6px"><strong>' + icon('calendar') + ' ' + esc(r.title || 'جدول امتحانات مكتشف') + '</strong>' +
        '<span class="ver-badge-ok" style="font-size:.75rem">' + exs.length + ' امتحان</span></div>' +
        '<ul class="quiet" style="margin:6px 0;padding-inline-start:18px;font-size:.82rem;line-height:1.6">' +
        exs.slice(0, 6).map((e) => '<li><bdi>' + esc(e.title || e.courseName || '') + '</bdi> — <span dir="ltr">' + esc(e.date || '') + ' ' + esc(e.startTime || '') + '</span>' + (e.room ? ' (' + esc(e.room) + ')' : '') + '</li>').join('') +
        (exs.length > 6 ? '<li>و ' + (exs.length - 6) + ' امتحانات أخرى...</li>' : '') + '</ul>' +
        '<div class="actions" style="flex-wrap:wrap">' +
        btn('approveReview', 'اعتماد الجدول بضغطة ✓', 'check', 'primary', r.id) +
        (r.fileId ? btn('previewLocal', 'معاينة الـ PDF', 'eye', 'control', r.fileId) : '') +
        btn('dismissReview', 'تجاهل', 'close', 'control', r.id) +
        '</div></article>';
    }
    const effDue = r.aiSuggestedDueAt || r.dueAt || '';
    const dayVal = effDue ? String(effDue).slice(0, 10) : '';
    return '<article class="review-card" data-rev-id="' + esc(r.id) + '">' +
      '<div class="between" style="flex-wrap:wrap;gap:6px"><strong><bdi>' + esc(r.aiSuggestedTitle || r.title || '') + '</bdi></strong>' +
      '<span class="quiet" style="font-size:.75rem">' + esc(r.sourceName || r.sourceType || '') + ' · ثقة ' + Math.round(Number(r.confidence || 0.6) * 100) + '%</span></div>' +
      aiBadgeHTML(r) +
      (r.notes ? '<p class="quiet" style="font-size:.82rem;line-height:1.5;margin:4px 0">' + esc(String(r.notes).slice(0, 220)) + '</p>' : '') +
      '<div class="review-grid">' +
      '<label>المادة<select class="rv-crs"><option value="">— عام —</option>' +
      courses.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === r.courseId ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') +
      '</select></label>' +
      '<label>الموعد (اختياري)<input type="date" class="rv-date" value="' + esc(dayVal) + '"></label>' +
      '</div>' +
      '<div class="actions">' +
      btn('approveReview', 'اعتماد وإضافة', 'check', 'primary', r.id) +
      btn('dismissReview', 'تجاهل', 'close', 'control', r.id) +
      '</div></article>';
  }).join('');
  show('reviewInbox', 'صندوق المراجعة الذكي (' + items.length + ')',
    '<div class="actions" style="margin-bottom:10px;flex-wrap:wrap">' +
    btn('aiReviewInbox', 'مراجعة ذكية بـ Gemini Flash', 'bolt', 'soft') +
    (hasAiVerdicts ? btn('aiApplyInbox', 'تطبيق توصيات Flash', 'check', 'primary') : '') +
    (items.length > 1 ? btn('approveAllReview', 'اعتماد الكل (' + items.length + ')', 'check', 'control') : '') +
    '</div>' +
    '<div class="secondary">' + cards + '</div>'
  );
  dlg.className = 'preview-modal';
}

function localImportGeneralDialog() {
  const courses = semesterCourses();
  const opts = '<option value="">— مادة جديدة (اكتب اسمها تحت) —</option>' +
    courses.map((c) => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('');
  show(
    'localImportGeneral',
    'استيراد مجلد General (محلي — لنفسك فقط)',
    '<div class="secondary">' +
    '<p class="quiet" style="margin:0;font-size:.86rem">يستورد كل ملفات وفولدرات Teams من ملف <strong>General.zip</strong> أو مجلد على جهازك مباشرة إلى حسابك الشخصي المحلي فقط (لا يؤثر على الكتالوج المشترك).</p>' +
    '<label>المادة<select id="locImpCourseSel">' + opts + '</select></label>' +
    '<label>اسم مادة جديدة (إذا اخترت «مادة جديدة»)<input id="locImpCourseName" placeholder="مثال: Discrete fall 2026"></label>' +
    '<div class="panel secondary" style="gap:8px"><strong>1) رفع ملف General.zip (حتى 150 MB)</strong>' +
    '<input type="file" id="locImpZipFile" accept=".zip">' +
    '<button type="button" class="primary" data-act="runLocalImportZip">استيراد ملف ZIP</button></div>' +
    '<div class="panel secondary" style="gap:8px"><strong>2) استيراد من مسار مجلد على الكمبيوتر</strong>' +
    '<input id="locImpLocalPath" dir="ltr" placeholder="C:\\Users\\...\\Downloads\\General">' +
    '<button type="button" class="soft" data-act="runLocalImportPath">استيراد من المسار</button></div>' +
    '<div id="locImpResult" class="quiet" style="font-size:.84rem"></div>' +
    '</div>'
  );
}

let aiAuditDraft = [];
function aiAuditTasksDialog() {
  if (!aiAuditDraft.length) {
    show('aiAudit', 'تنظيف المواعيد المشبوهة بـ Gemini Flash', '<div class="empty">' + icon('check') + '<h3>كل المواعيد نظيفة وممتازة!</h3></div>');
    return;
  }
  const rowsHtml = aiAuditDraft.map((s) => {
    const precheck = s.verdict === 'dismiss' || s.verdict === 'duplicate';
    const lbl = s.verdict === 'dismiss' ? '✕ كلام غير مهم' : (s.verdict === 'duplicate' ? '↻ مكرر' : '✓ ميعاد حقيقي');
    const cls = s.verdict === 'keep' ? 'ver-badge-ok' : 'ver-badge-old';
    return '<label class="review-card" style="display:flex;flex-direction:row;align-items:flex-start;gap:10px;cursor:pointer">' +
      '<input type="checkbox" class="ai-aud-chk" data-tid="' + esc(s.id) + '"' + (precheck ? ' checked' : '') + ' style="width:17px;height:17px;margin-top:4px;flex:none">' +
      '<div style="flex:1;min-width:0">' +
      '<div class="between" style="gap:6px;flex-wrap:wrap"><strong><bdi>' + esc(s.title) + '</bdi></strong><span class="' + cls + '">' + lbl + ' · ' + Math.round(Number(s.confidence || 0) * 100) + '%</span></div>' +
      '<small class="quiet">' + esc(s.courseName || 'عام') + (s.dueAt ? (' · ' + esc(String(s.dueAt).slice(0, 10))) : '') + (s.reason ? (' — ' + esc(s.reason)) : '') + '</small>' +
      '</div></label>';
  }).join('');
  show(
    'aiAudit',
    'تنظيف المواعيد المشبوهة بـ Gemini Flash (' + aiAuditDraft.length + ')',
    '<div class="secondary">' +
    '<p class="quiet" style="margin:0;font-size:.84rem">علّم على المهام اللي عاوز تحذفها واضغط «تطبيق التنظيف المحدد». مش هيتم حذف أي حاجة بدون موافقتك.</p>' +
    rowsHtml +
    '<div class="actions">' + btn('aiApplyTaskAudit', 'تطبيق التنظيف المحدد', 'trash', 'danger') + btn('close', 'إلغاء') + '</div>' +
    '</div>'
  );
  dlg.className = 'preview-modal';
}

function pdfLibraryBarHTML() {
  const resHtml = Array.isArray(pdfSearchResults)
    ? (pdfSearchResults.length
      ? '<div class="pdf-search-results">' + pdfSearchResults.map((h) =>
          '<div class="pdf-hit"><div class="between" style="gap:8px;flex-wrap:wrap">' +
          '<strong><bdi>' + esc(h.originalName) + '</bdi></strong>' +
          '<span class="quiet" style="font-size:.76rem">' + esc(h.courseName || '') + (h.pageCount ? (' · ' + h.pageCount + ' ص') : '') + '</span></div>' +
          '<p class="quiet">' + esc(h.snippet || '') + '</p>' +
          '<div class="actions">' + btn('previewLocal', 'معاينة', 'eye', 'control', h.fileId) + btn('openFile', 'فتح الملف', 'external', 'control', h.fileId) + '</div></div>'
        ).join('') + '</div>'
      : '<div class="pdf-search-results"><p class="quiet">لا توجد نتائج مطابقة داخل ملفات الـ PDF المفهرسة.</p></div>')
    : '';
  return '<section class="panel pdf-lib-bar" aria-label="مكتبة الـ PDF المحلية">' +
    '<form id="pdfSearchForm" class="pdf-search-form">' +
    '<input id="pdfContentSearchInput" name="q" dir="auto" value="' + esc(pdfSearchQuery) + '" placeholder="بحث داخل محتوى ملفات الـ PDF...">' +
    '<button type="submit" class="primary">' + icon('search') + 'بحث</button>' +
    (pdfSearchResults !== null ? btn('clearPdfSearch', 'مسح', 'close', 'control') : '') +
    '</form>' +
    '<div class="pdf-lib-actions">' +
    btn('openPdfFolder', 'فتح مجلد الـ PDF', 'external', 'control') +
    btn('rescanPdfFolder', 'فحص المجلد', 'reset', 'control') +
    '</div>' + resHtml + '</section>';
}

function finalsCountdownHTML() {
  const seenExamKeys = new Set();
  const exams = semesterDeliverables()
    .filter((t) => !isDone(t) && t.type === 'exam' && taskLocalParts(t).hasDate && taskLocalParts(t).day >= today())
    .sort(byTime)
    .filter((t) => {
      const p = taskLocalParts(t);
      const dk = String(t.catalogItemId || '').trim() || (String(t.courseId || '') + '|' + p.day + '|' + String(t.title || '').trim().toLowerCase());
      if (seenExamKeys.has(dk)) return false;
      seenExamKeys.add(dk);
      return true;
    })
    .slice(0, 8);
  if (!exams.length) return '';
  const todayMs = asDate(today()).getTime();
  return '<section class="panel finals-countdown" aria-label="العد التنازلي للامتحانات">' +
    '<div class="between" style="margin-bottom:8px"><strong>العد التنازلي لامتحانات الفاينال (' + exams.length + ')</strong><span class="quiet" style="font-size:.8rem">الأقرب أولاً</span></div>' +
    '<div class="finals-grid">' + exams.map((t) => {
      const p = taskLocalParts(t);
      const ci = getCourseIdentity(courseById(t.courseId));
      const daysLeft = Math.max(0, Math.round((asDate(p.day).getTime() - todayMs) / 86400000));
      const lbl = daysLeft === 0 ? 'اليوم!' : daysLeft === 1 ? 'غداً' : 'بعد ' + daysLeft + ' ي';
      const titleMatch = String(t.title || '').match(/[—–-]\s*(.+)$/);
      const chipLabel = (titleMatch && titleMatch[1] && titleMatch[1].trim())
        ? getCourseIdentity({ name: titleMatch[1].trim(), code: '' }).shortName
        : (ci.shortName || ci.name);
      return '<button type="button" class="finals-chip" style="--tint:' + ci.color + '" data-act="detail" data-v="' + esc(t.id) + '" title="' + esc(t.title || ci.name) + '">' +
        '<span class="finals-days">' + esc(lbl) + '</span>' +
        '<bdi>' + esc(chipLabel) + '</bdi>' +
        '<small>' + fullDate(p.day) + '</small>' +
        '</button>';
    }).join('') + '</div></section>';
}

function computeClientGradeTargets(entries, finalWeight = 50, totalMax = 100) {
  let earned = 0, maxEntered = 0;
  for (const e of (entries || [])) {
    const er = Number(e?.earned || 0), mx = Number(e?.max || 0);
    if (mx > 0) { earned += Math.max(0, er); maxEntered += mx; }
  }
  const pct = maxEntered > 0 ? Math.round((earned / maxEntered) * 1000) / 10 : 0;
  const targets = [['A', 90], ['B+', 85], ['B', 80], ['نجاح', 60]].map(([label, tp]) => {
    const needed = Math.round(Math.max(0, (tp / 100) * totalMax - earned) * 10) / 10;
    return { label, needed, possible: needed <= finalWeight };
  });
  return { earned: Math.round(earned * 100) / 100, maxEntered: Math.round(maxEntered * 100) / 100, pct, targets };
}

function courseworkTrackerHTML() {
  const courses = semesterCourses();
  const entries = Array.isArray(dbState.courseGrades) ? dbState.courseGrades : [];
  const filtered = courseFilter ? entries.filter((e) => e.courseId === courseFilter) : entries;
  const rowsByCourse = new Map();
  for (const e of filtered) {
    const k = e.courseId || '_general';
    if (!rowsByCourse.has(k)) rowsByCourse.set(k, []);
    rowsByCourse.get(k).push(e);
  }
  const summaryHTML = [...rowsByCourse.entries()].map(([cid, list]) => {
    const ci = getCourseIdentity(courseById(cid));
    const sm = computeClientGradeTargets(list);
    return '<div class="cg-course" style="--tint:' + ci.color + '">' +
      '<div class="between"><strong><bdi>' + esc(ci.name) + '</bdi></strong><span>' + sm.earned + ' / ' + sm.maxEntered + ' (' + sm.pct + '%)</span></div>' +
      '<div class="cg-targets">' + sm.targets.map((t) =>
        '<span class="cg-pill ' + (t.possible ? 'ok' : 'no') + '">' + esc(t.label) + ': ' + (t.possible ? 'محتاج ' + t.needed + ' من 50' : 'صعب (' + t.needed + ')') + '</span>'
      ).join('') + '</div>' +
      '<div class="cg-items">' + list.map((g) =>
        '<span class="cg-item"><bdi>' + esc(g.title) + ': ' + esc(g.earned) + '/' + esc(g.max) + '</bdi>' + ib('delCourseGrade', 'close', 'حذف', g.id) + '</span>'
      ).join('') + '</div></div>';
  }).join('');

  return '<section class="panel secondary cg-panel" style="margin-bottom:16px">' +
    '<div class="between"><strong>حاسبة أعمال السنة والفاينال</strong><span class="quiet" style="font-size:.78rem">الفاينال من 50 / المجموع 100</span></div>' +
    (summaryHTML || '<p class="quiet" style="font-size:.82rem">أضف درجات الكويزات والميدتيرم لتعرف كم تحتاج في الفاينال.</p>') +
    '<form id="addCourseGradeForm" class="cg-form">' +
    '<select name="courseId">' + courses.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === courseFilter ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>' +
    '<input name="title" dir="auto" required placeholder="مثال: Quiz 1">' +
    '<input name="earned" type="number" step="0.5" min="0" required placeholder="درجتك">' +
    '<input name="max" type="number" step="0.5" min="1" required placeholder="من">' +
    '<button type="submit" class="primary">' + icon('plus') + 'إضافة</button>' +
    '</form></section>';
}

function materialCardHTML(t, badgeOverride = '') {
  const cObj = courseById(t.courseId);
  const ci = getCourseIdentity(cObj);
  const sender = String(t.author || '').trim();
  const folder = extractFolderName(t);
  const badge = badgeOverride || materialKindLabel(t);
  const atts = t.attachments || [];

  const fileRows = atts.length
    ? '<div class="mat-files">' + atts.map((a) => {
        const pv = buildAttachmentPreview(a);
        const pvBtn = (isGrade(t) || pv)
          ? '<button type="button" class="te-ico-btn" data-act="previewModal" data-v="' + esc(t.id + '|' + a.id) + '" aria-label="معاينة" title="معاينة ' + esc(a.name) + '">' + icon('eye', '', 16) + '</button>'
          : '';
        if (a.localFileId) {
          const st = dbState.pdfStats && dbState.pdfStats[a.localFileId];
          const metaSub = 'محفوظ محليًا' + (st?.pageCount ? (' · ' + st.pageCount + ' ص') : '');
          return '<div class="mat-att-row">' +
            '<button type="button" class="mat-att-name" data-act="openFile" data-v="' + esc(a.localFileId) + '" title="' + esc(a.name) + '"><bdi dir="auto">' + esc(a.name) + '</bdi><small>' + esc(metaSub) + '</small></button>' +
            '<div class="mat-att-acts">' + pvBtn +
            '<button type="button" class="te-ico-btn" data-act="openFile" data-v="' + esc(a.localFileId) + '" aria-label="تحميل" title="تحميل">' + icon('download', '', 16) + '</button>' +
            '</div></div>';
        }
        const safeOrigUrl = safeHttpUrl(a.originalUrl);
        const href = safeOrigUrl || (t.sourceType === 'teams' ? 'https://teams.microsoft.com' : '');
        const isDirectDl = Boolean(safeOrigUrl && /download\.aspx|sharepoint\.com/i.test(safeOrigUrl));
        const linkAct = href
          ? '<a class="te-ico-btn" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" aria-label="فتح الرابط" title="' + (isDirectDl ? 'تحميل من Teams / SharePoint' : 'فتح في Teams') + '">' + icon(isDirectDl ? 'download' : 'external', '', 16) + '</a>'
          : '';
        return '<div class="mat-att-row">' +
          '<span class="mat-att-name" title="' + esc(a.name) + '"><bdi dir="auto">' + esc(a.name) + '</bdi></span>' +
          '<div class="mat-att-acts">' + pvBtn + linkAct + '</div></div>';
      }).join('') + '</div>'
    : '';

  const isMat = isMaterial(t);
  const revDone = Boolean(t.reviewed);
  const revBtn = isMat
    ? '<button type="button" class="te-ico-btn ' + (revDone ? 'is-rev-done' : '') + '" data-act="toggleReviewed" data-v="' + esc(t.id) + '" aria-label="' + (revDone ? 'تمت المراجعة' : 'تعليم كمُراجَعة') + '" title="' + (revDone ? 'تمت المراجعة' : 'تعليم كمُراجَعة') + '">' + icon('check', '', 16) + '</button>'
    : '';
  const srcKey = window.MasarTeamsExplorer ? window.MasarTeamsExplorer.getItemSource(t) : (t.source || t.sourceType || 'manual');
  const srcLabel = window.MasarTeamsExplorer ? window.MasarTeamsExplorer.getSourceLabel(srcKey) : srcKey;
  const metaParts = [];
  if (!courseFilter && ci.name) metaParts.push('<bdi>' + esc(ci.name) + '</bdi>');
  if (badge) metaParts.push(esc(badge));
  if (srcLabel) metaParts.push(esc(srcLabel));
  if (folder && folder !== 'General') metaParts.push('مجلد ' + esc(folder));
  if (sender) metaParts.push('<bdi>' + esc(sender) + '</bdi>');
  return '<article class="mat-card' + (revDone && isMat ? ' is-reviewed' : '') + '" data-id="' + esc(t.id) + '" style="--tint:' + ci.color + '">' +
    tile(cObj) +
    '<div class="mat-body">' +
    '<div class="mat-head-clean">' +
    '<button class="open-task mat-title-btn" data-act="detail" data-v="' + esc(t.id) + '" title="' + esc(t.title) + '"><bdi dir="auto">' + esc(t.title) + '</bdi></button>' +
    '<div class="mat-head-acts">' +
    '<button type="button" class="te-ico-btn" data-act="openStudy" data-v="' + esc(t.id) + '" aria-label="وضع المذاكرة" title="وضع المذاكرة">' + icon('headphones', '', 16) + '</button>' +
    revBtn +
    '</div></div>' +
    (metaParts.length ? '<div class="te-meta-row mat-meta-quiet">' + metaParts.join('<span class="te-meta-sep" aria-hidden="true">·</span>') + '</div>' : '') +
    fileRows +
    '</div></article>';
}

function materialsView() {
  if (loadState === 'loading') {
    return '<div class="empty">' + icon('clock') + '<h2>جاري تحميل المحاضرات...</h2></div>';
  }
  const Explorer = window.MasarTeamsExplorer;
  const allSemMats = semesterMaterials();
  const revCount = allSemMats.filter((t) => t.reviewed).length;
  const revPct = allSemMats.length ? Math.round((revCount / allSemMats.length) * 100) : 0;
  const revBar = pdfLibraryBarHTML() + (allSemMats.length
    ? '<div class="panel rev-progress"><div class="between"><span>تقدّم المراجعة للفاينال</span><strong>' + revCount + ' / ' + allSemMats.length + ' (' + revPct + '%)</strong></div><div class="bar-bg"><div class="bar-fill" style="width:' + revPct + '%"></div></div></div>'
    : '');

  const teamsMats = Explorer ? semesterTasks().filter((t) => {
    if (Explorer.getItemSource(t) !== 'teams') return false;
    if (isMaterial(t)) return true;
    const hasAtt = Array.isArray(t.attachments) && t.attachments.length > 0;
    const hasSharedFolder = Boolean(String(t.folder || '').trim())
      || (Array.isArray(t.folderPath) && t.folderPath.length > 0)
      || String(t.sourceName || '').toLowerCase().includes('shared/');
    return hasAtt && hasSharedFolder;
  }) : [];
  const waMats = Explorer ? allSemMats.filter((t) => Explorer.getItemSource(t) === 'whatsapp') : [];
  const hasTeamsFolders = semesterCourses().some((c) => Array.isArray(c.teamsFolders) && c.teamsFolders.length > 0);
  const activeSource = matSourceFilter || ((teamsMats.length || hasTeamsFolders) ? 'teams' : (waMats.length ? 'whatsapp' : 'all'));
  const sourceTabsHtml = Explorer
    ? Explorer.renderSourceTabs({ allMaterials: allSemMats, activeSource, teamsCountOverride: teamsMats.length })
    : '';

  if (Explorer && activeSource === 'teams') {
    const explorerHtml = Explorer.renderTeamsExplorer({
      courses: semesterCourses(),
      items: teamsMats,
      activeCourseId: teamsCourseId || courseFilter || '',
      currentPath: teamsPath,
      fileTypeFilter: teamsFileType,
      searchQuery: teamsSearch,
      isMobile: false,
      getCourseIdentity,
      buildPreview: buildAttachmentPreview,
      directFileUrl: (fid) => apiDirectUrl('/api/files/' + encodeURIComponent(fid) + '?download=1'),
      pdfStats: dbState.pdfStats || {},
      fileStorageMap: dbState.fileStorageMap || null,
    });
    return revBar + sourceTabsHtml + explorerHtml;
  }

  if (Explorer && activeSource === 'whatsapp') {
    const waShown = waMats.filter((t) => (!courseFilter || t.courseId === courseFilter) && (!search || matches(t)));
    if (!waShown.length) {
      return revBar + sourceTabsHtml + '<div class="empty">' + icon('whatsapp') + '<h2>لا توجد محاضرات أو ملفات من WhatsApp بعد</h2>' +
        '<p class="quiet">أي ملف أو ملخص يُسحب من جروبات واتساب (مثل FCDS News Level 1) هيظهر هنا تلقائياً.</p>' +
        '<div class="actions" style="width:min(320px,100%)">' + btn('whatsapp', 'فتح شاشة واتساب', 'whatsapp', 'primary') + '</div></div>';
    }
    const waGroups = new Map();
    for (const t of waShown) {
      const gn = String(t.whatsappGroup || (typeof waGroupName === 'function' ? waGroupName(t) : '') || 'واتساب').trim();
      if (!waGroups.has(gn)) waGroups.set(gn, []);
      waGroups.get(gn).push(t);
    }
    let waHtml = revBar + sourceTabsHtml + '<div class="between" style="margin-bottom:10px"><span class="quiet">ملفات ومنشورات WhatsApp مقسّمة حسب الجروب</span>' +
      btn('whatsapp', 'عرض المحادثة الكاملة', 'whatsapp', 'control') + '</div>';
    for (const [gn, g] of waGroups) {
      const k = 'wa:' + gn;
      const open = !folded.has(k);
      waHtml += '<section class="group"><h2><button class="secttitle" data-act="fold" data-v="' + esc(k) + '" aria-expanded="' + open + '">' +
        '<span class="daytitle"><bdi>' + esc(gn) + '</bdi></span>' +
        '<span class="count">' + g.length + '</span><span class="dayrule"></span>' + icon('down', 'fold') +
        '</button></h2>' +
        (open ? '<div class="mat-list">' + g.map((t) => materialCardHTML(t)).join('') + '</div>' : '') +
        '</section>';
    }
    return waHtml;
  }

  const sourceFiltered = (Explorer && activeSource !== 'all')
    ? allSemMats.filter((t) => Explorer.getItemSource(t) === activeSource)
    : allSemMats;
  const allMats = sourceFiltered.filter((t) => (!courseFilter || t.courseId === courseFilter) && (!search || matches(t)));
  const tabsBar = revBar + sourceTabsHtml + '<div class="tabbar"><div class="tabs">' +
    MATERIAL_KINDS.map((mk) => {
      const cnt = mk.key === 'all' ? allMats.length : allMats.filter((t) => materialKind(t) === mk.key).length;
      return '<button data-act="matKind" data-v="' + mk.key + '" class="tab ' + (matKindFilter === mk.key ? 'active' : '') + '" aria-pressed="' + (matKindFilter === mk.key) + '">' +
        mk.label + '<span class="count">' + cnt + '</span></button>';
    }).join('') +
    '</div></div>' +
    (courseFilter || search
      ? '<div class="filters">' +
        (courseFilter ? btn('clear', '<bdi>' + esc(courseById(courseFilter)?.name || 'مادة') + '</bdi>' + icon('close'), '', 'filter', 'course') : '') +
        (search ? btn('clear', '<bdi>' + esc(search) + '</bdi>' + icon('close'), '', 'filter', 'search') : '') +
        btn('clear', 'مسح الكل', '', 'link', 'all') + '</div>'
      : '');

  const shown = matKindFilter === 'all' ? allMats : allMats.filter((t) => materialKind(t) === matKindFilter);
  if (!shown.length) {
    return tabsBar + '<div class="empty">' + icon('materials') + '<h2>' +
      (courseFilter || matKindFilter !== 'all' || search ? 'لا توجد محاضرات أو شيتات مطابقة' : 'لا توجد محاضرات أو لابات مسحوبة بعد') +
      '</h2><p class="quiet">أي محاضرة أو لاب أو سكشن أو شيت ينزل على Teams هيظهر هنا تلقائيًا بدون مواعيد تسليم.</p>' +
      '<div class="actions" style="width:min(360px,100%)">' +
      (courseFilter || matKindFilter !== 'all' || search ? btn('clear', 'عرض كل المحاضرات', '', 'control', 'all') : btn('new', 'إضافة محاضرة / شرح', 'plus', 'primary')) +
      '</div></div>';
  }

  // Group by course cleanly (or flat list when already filtered to one course)
  if (courseFilter) {
    return tabsBar + '<div class="mat-list">' + shown.map(materialCardHTML).join('') + '</div>';
  }

  const groups = new Map();
  for (const t of shown) {
    const k = 'm:' + (t.courseId || '_general');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const sortedGroups = new Map([...groups].sort(([a], [b]) => {
    const na = getCourseIdentity(courseById(a.slice(2))).name;
    const nb = getCourseIdentity(courseById(b.slice(2))).name;
    return na.localeCompare(nb, 'ar');
  }));

  let html = tabsBar;
  for (const [k, g] of sortedGroups) {
    const open = !folded.has(k);
    const cname = getCourseIdentity(courseById(k.slice(2))).name;
    html += '<section class="group"><h2>' +
      '<button class="secttitle" data-act="fold" data-v="' + esc(k) + '" aria-expanded="' + open + '">' +
      '<span class="daytitle"><bdi>' + esc(cname) + '</bdi></span>' +
      '<span class="count">' + g.length + '</span><span class="dayrule"></span>' + icon('down', 'fold') +
      '</button></h2>' +
      (open ? '<div class="mat-list">' + g.map(materialCardHTML).join('') + '</div>' : '') +
      '</section>';
  }
  return html;
}

function gradesView() {
  if (loadState === 'loading') {
    return '<div class="empty">' + icon('clock') + '<h2>جاري تحميل الدرجات...</h2></div>';
  }
  const pgMod = window.MasarPersonalGrades;
  const subTabsHtml = '<div class="tabbar" style="margin-bottom:12px"><div class="tabs">' +
    '<button type="button" data-act="gradesSubTab" data-v="official" class="tab ' + (gradesSubTab === 'official' ? 'active' : '') + '" aria-pressed="' + (gradesSubTab === 'official') + '">درجاتي الرسمية</button>' +
    '<button type="button" data-act="gradesSubTab" data-v="tracker" class="tab ' + (gradesSubTab === 'tracker' ? 'active' : '') + '" aria-pressed="' + (gradesSubTab === 'tracker') + '">حاسبة الفاينال والمنشورات</button>' +
    '</div></div>';
  if (gradesSubTab === 'official' && pgMod) {
    return subTabsHtml + pgMod.renderSection({
      courses: semesterCourses(),
      studentProfile: dbState.settings?.studentProfile,
      myGradesCache: dbState.myGradesCache,
    });
  }
  const allGrades = semesterGrades().filter((t) => (!courseFilter || t.courseId === courseFilter) && (!search || matches(t)));
  const tabsBar = subTabsHtml + courseworkTrackerHTML() + '<div class="tabbar"><div class="tabs">' +
    GRADE_KINDS.map((gk) => {
      const cnt = gk.key === 'all' ? allGrades.length : allGrades.filter((t) => gradeKind(t) === gk.key).length;
      return '<button data-act="gradeKind" data-v="' + gk.key + '" class="tab ' + (gradeKindFilter === gk.key ? 'active' : '') + '" aria-pressed="' + (gradeKindFilter === gk.key) + '">' +
        gk.label + '<span class="count">' + cnt + '</span></button>';
    }).join('') +
    '</div></div>' +
    (courseFilter || search
      ? '<div class="filters">' +
        (courseFilter ? btn('clear', '<bdi>' + esc(courseById(courseFilter)?.name || 'مادة') + '</bdi>' + icon('close'), '', 'filter', 'course') : '') +
        (search ? btn('clear', '<bdi>' + esc(search) + '</bdi>' + icon('close'), '', 'filter', 'search') : '') +
        btn('clear', 'مسح الكل', '', 'link', 'all') + '</div>'
      : '');

  const shown = gradeKindFilter === 'all' ? allGrades : allGrades.filter((t) => gradeKind(t) === gradeKindFilter);
  if (!shown.length) {
    return tabsBar + '<div class="empty">' + icon('grades') + '<h2>' +
      (courseFilter || gradeKindFilter !== 'all' || search ? 'لا توجد درجات مطابقة' : 'لا توجد درجات منشورة بعد') +
      '</h2><p class="quiet">أي ملف أو منشور درجات (كويزات، ميدتيرم، أعمال سنة) ينزل على Teams هيظهر هنا تلقائيًا بعيدًا عن التكليفات والامتحانات.</p>' +
      '<div class="actions" style="width:min(360px,100%)">' +
      (courseFilter || gradeKindFilter !== 'all' || search ? btn('clear', 'عرض كل الدرجات', '', 'control', 'all') : btn('new', 'إضافة درجات', 'plus', 'primary')) +
      '</div></div>';
  }

  if (courseFilter) {
    return tabsBar + '<div class="mat-list">' + shown.map((t) => materialCardHTML(t, gradeKindLabel(t))).join('') + '</div>';
  }

  const groups = new Map();
  for (const t of shown) {
    const k = 'g:' + (t.courseId || '_general');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const sortedGroups = new Map([...groups].sort(([a], [b]) => {
    const na = getCourseIdentity(courseById(a.slice(2))).name;
    const nb = getCourseIdentity(courseById(b.slice(2))).name;
    return na.localeCompare(nb, 'ar');
  }));

  let html = tabsBar;
  for (const [k, g] of sortedGroups) {
    const open = !folded.has(k);
    const cname = getCourseIdentity(courseById(k.slice(2))).name;
    html += '<section class="group"><h2>' +
      '<button class="secttitle" data-act="fold" data-v="' + esc(k) + '" aria-expanded="' + open + '">' +
      '<span class="daytitle"><bdi>' + esc(cname) + '</bdi></span>' +
      '<span class="count">' + g.length + '</span><span class="dayrule"></span>' + icon('down', 'fold') +
      '</button></h2>' +
      (open ? '<div class="mat-list">' + g.map((t) => materialCardHTML(t, gradeKindLabel(t))).join('') + '</div>' : '') +
      '</section>';
  }
  return html;
}

function waCardHTML(t) {
  const grp = waGroupName(t);
  const badge = waCatLabel(t);
  const sender = String(t.author || '').trim();
  const p = taskLocalParts(t);
  const atts = t.attachments || [];
  const filePills = atts.length
    ? '<div class="mat-files">' + atts.map((a) => {
        const pv = buildAttachmentPreview(a);
        const pvBtn = pv ? '<button type="button" class="preview-btn" data-act="previewModal" data-v="' + esc(t.id + '|' + a.id) + '">' + icon('eye') + 'معاينة</button>' : '';
        if (a.localFileId) {
          return pvBtn + '<a class="mat-file-pill" href="' + esc(apiDirectUrl('/api/files/' + encodeURIComponent(a.localFileId) + '?download=1')) + '" download="' + esc(a.name) + '">' +
            icon('download') + '<bdi>' + esc(a.name) + '</bdi></a>';
        }
        const href = safeHttpUrl(a.originalUrl);
        return pvBtn + (href
          ? '<a class="mat-file-pill" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + icon('download') + '<bdi>' + esc(a.name) + '</bdi></a>'
          : '<span class="mat-file-pill">' + icon('clip') + '<bdi>' + esc(a.name) + '</bdi></span>');
      }).join('') + '</div>'
    : '';

  return '<article class="mat-card" data-id="' + esc(t.id) + '" style="--tint:#59daba">' +
    '<span aria-hidden="true" class="tile" style="--tint:#59daba">' + icon('whatsapp') + '</span>' +
    '<div class="mat-body">' +
    '<div class="mat-head">' +
    '<button class="open-task" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(t.title) + '</bdi></button>' +
    '<span class="wa-badge">' + esc(grp) + '</span>' +
    '<span class="folder-pill">' + esc(badge) + '</span>' +
    (p.hasDate ? '<span class="folder-pill">الموعد: ' + fullDate(p.day) + ' · ' + diffWords(t) + '</span>' : '') +
    '</div>' +
    '<div class="metadata">' +
    (sender ? '<bdi class="subname">' + esc(sender) + '</bdi><i class="sep"></i>' : '') +
    (t.notes ? '<span class="quiet" style="font-size:.82rem">' + esc(String(t.notes).replace(/\s+/g, ' ').slice(0, 110)) + '</span>' : '') +
    '</div>' +
    filePills +
    '</div></article>';
}

let waChatFetchSeq = 0;
async function loadWaGroupChat(groupName) {
  const grp = String(groupName || '').trim().slice(0, 120);
  if (!grp || ['__proto__', 'constructor', 'prototype'].includes(grp.toLowerCase())) return;
  const seq = ++waChatFetchSeq;
  waChatLoading = true;
  if (screen === 'whatsapp' && waViewMode === 'chat') render();
  try {
    const res = await api('/api/whatsapp/chat?group=' + encodeURIComponent(grp));
    if (seq !== waChatFetchSeq) return;
    if (res && res.ok && res.chat) {
      const targetKey = String(res.groupName || grp).trim().slice(0, 120);
      if (targetKey && !['__proto__', 'constructor', 'prototype'].includes(targetKey.toLowerCase())) {
        dbState.whatsappChats = { ...(dbState.whatsappChats || {}), [targetKey]: res.chat };
      }
    }
  } catch (err) {
    if (seq === waChatFetchSeq) toast('تعذر تحديث رسائل الجروب: ' + (err?.message || err));
  } finally {
    if (seq === waChatFetchSeq) {
      waChatLoading = false;
      waAutoScrollPending = true;
      if (screen === 'whatsapp') render();
    }
  }
}

function renderDesktopWaAttachment(att, msg) {
  const name = String(att?.name || 'مرفق');
  const isPdf = /\.pdf(\?|$)/i.test(name);
  const badge = isPdf ? 'PDF' : 'FILE';
  const pv = buildAttachmentPreview(att);
  const pvBtn = (pv && msg?.linkedTaskId)
    ? '<button type="button" class="wa-att-btn" data-act="previewModal" data-v="' + esc(msg.linkedTaskId + '|' + att.id) + '">معاينة</button>'
    : '';
  const dlHref = att?.localFileId
    ? apiDirectUrl('/api/files/' + encodeURIComponent(att.localFileId) + '?download=1')
    : safeHttpUrl(att?.originalUrl || '');
  const dlBtn = dlHref
    ? '<a class="wa-att-btn" href="' + esc(dlHref) + '" ' + (att?.localFileId ? ('download="' + esc(name) + '"') : 'target="_blank" rel="noopener noreferrer"') + '>تحميل</a>'
    : '';
  return '<div class="wa-att-card"><span class="wa-att-badge">' + badge + '</span>' +
    '<span class="wa-att-name"><bdi>' + esc(name) + '</bdi></span>' +
    '<span class="wa-att-acts">' + pvBtn + dlBtn + '</span></div>';
}

function whatsappView() {
  if (loadState === 'loading') {
    return window.MasarWhatsAppChat
      ? window.MasarWhatsAppChat.renderChatShell({ groupName: waGroupFilter || 'واتساب', loading: true, isLight: dbState.settings?.theme === 'light', allowComposer: false })
      : '<div class="empty">' + icon('clock') + '<h2>جاري تحميل رسائل واتساب...</h2></div>';
  }
  const allWa = semesterWhatsApp();
  const chatMap = dbState.whatsappChats || {};
  const groups = [...new Set([...(dbState.settings.monitoredWhatsAppGroups || []), ...Object.keys(chatMap), ...allWa.map(waGroupName)])].filter(Boolean);
  const activeGroup = waGroupFilter || (waViewMode === 'chat' ? (groups[0] || '') : '');
  const byGroup = activeGroup ? allWa.filter((t) => waGroupName(t) === activeGroup) : allWa;
  const shown = waCatFilter === 'all' ? byGroup : byGroup.filter((t) => waCategory(t) === waCatFilter);

  const grpBar = '<div class="wa-groups-bar">' +
    (waViewMode === 'cards'
      ? '<button class="wa-chip ' + (!waGroupFilter ? 'active' : '') + '" data-act="waGroup" data-v="">كل الجروبات (' + allWa.length + ')</button>'
      : '') +
    groups.map((g) => {
      const cnt = window.MasarWhatsAppChat
        ? window.MasarWhatsAppChat.buildGroupMessages(g, chatMap, allWa).length
        : allWa.filter((t) => waGroupName(t) === g).length;
      return '<button class="wa-chip ' + (activeGroup === g ? 'active' : '') + '" data-act="waGroup" data-v="' + esc(g) + '"><bdi>' + esc(g) + '</bdi> (' + cnt + ')</button>';
    }).join('') +
    btn('autosync', '+ إدارة الجروبات', '', 'link') +
    '</div>';

  const modeSwitch = '<div class="view-switch" role="group" aria-label="طريقة عرض واتساب">' +
    '<button type="button" class="' + (waViewMode === 'chat' ? 'active' : '') + '" data-act="waViewMode" data-v="chat" aria-pressed="' + (waViewMode === 'chat') + '">' + icon('whatsapp') + '<span>محادثة واتساب</span></button>' +
    '<button type="button" class="' + (waViewMode === 'cards' ? 'active' : '') + '" data-act="waViewMode" data-v="cards" aria-pressed="' + (waViewMode === 'cards') + '">' + icon('materials') + '<span>البطاقات والملفات</span></button></div>';

  const topRow = '<div class="wa-view-bar">' + grpBar + modeSwitch + '</div>';

  if (waViewMode === 'chat' && window.MasarWhatsAppChat) {
    if (!activeGroup) {
      return topRow + '<div class="empty">' + icon('whatsapp') + '<h2>لم تضف جروبات واتساب بعد</h2>' +
        '<p class="quiet">أضف اسم جروب الدفعة في «إدارة الجروبات» وافتح WhatsApp Web — ستظهر المحادثة كاملة هنا بنفس شكل واتساب!</p>' +
        '<div class="actions" style="width:min(380px,100%)">' + btn('autosync', 'إضافة جروبات واتساب للمراقبة', 'bolt', 'primary') + btn('new', 'إضافة تنبيه يدوي', 'plus', 'control') + '</div></div>';
    }
    return topRow + window.MasarWhatsAppChat.renderChatShell({
      groupName: activeGroup,
      whatsappChats: chatMap,
      waTasks: allWa,
      isLight: dbState.settings?.theme === 'light',
      loading: waChatLoading,
      searchQuery: waChatSearch,
      searchOpen: waChatSearchOpen,
      expandedIds: waExpandedMsgs,
      allowComposer: true,
      renderAttachment: renderDesktopWaAttachment,
    });
  }

  const tabsBar = '<div class="tabbar"><div class="tabs">' +
    WA_CATS.map((ck) => {
      const cnt = ck.key === 'all' ? byGroup.length : byGroup.filter((t) => waCategory(t) === ck.key).length;
      return '<button data-act="waCat" data-v="' + ck.key + '" class="tab ' + (waCatFilter === ck.key ? 'active' : '') + '">' + ck.label + '<span class="count">' + cnt + '</span></button>';
    }).join('') + '</div></div>';

  if (!shown.length) {
    return topRow + tabsBar + '<div class="empty">' + icon('whatsapp') + '<h2>' +
      (waGroupFilter || waCatFilter !== 'all' ? 'لا توجد رسائل أو ملفات مطابقة في هذا الجروب' : 'لم يتم سحب تنبيهات من واتساب بعد') +
      '</h2><p class="quiet">أضف اسم جروب الدفعة في «إدارة الجروبات» وافتح WhatsApp Web — مسار هيسحب التنبيهات المهمة والصور والملفات (زي جدول الفاينل) تلقائياً للمعاينة والتحميل هنا!</p>' +
      '<div class="actions" style="width:min(380px,100%)">' + btn('autosync', 'إضافة جروبات واتساب للمراقبة', 'bolt', 'primary') + btn('new', 'إضافة تنبيه يدوي', 'plus', 'control') + '</div></div>';
  }
  return topRow + tabsBar + '<div class="mat-list" style="margin-top:16px">' + shown.map(waCardHTML).join('') + '</div>';
}

function webUpdateBannerHTML() {
  if (dbState.system?.isFriendDistribution) return '';
  const chk = dbState.system?.webVersionCheck;
  if (!chk || chk.status !== 'outdated') return '';
  const locV = chk.local?.version || dbState.system?.localVersion?.version || '3.5.0';
  const webV = chk.web?.version || 'قديـم';
  return '<div class="ver-banner">' +
    '<div><strong>موقع الموبايل متأخر عن الكمبيوتر:</strong> إصدار الجهاز <bdi dir="ltr">v' + esc(locV) + '</bdi> — إصدار الويب <bdi dir="ltr">' + esc(webV) + '</bdi></div>' +
    '<div class="ver-banner-acts">' +
    btn('deployWebNow', 'نشر التحديث على الويب الآن', 'bolt', 'primary') +
    btn('cloudSync', 'مقارنة الإصدارين', '', 'control') +
    '</div></div>';
}

function render(top = false) {
  const before = document.activeElement;
  const actionName = before?.dataset?.act;
  const actionValue = before?.dataset?.v;
  nav();
  const mainEl = $('#main');
  if (!mainEl) return;
  const banner = webUpdateBannerHTML();
  if (screen === 'study') {
    mainEl.innerHTML = banner + renderStudyMode();
  } else if (screen === 'materials') {
    mainEl.innerHTML = banner + renderWelcomeRow('مكتبة المحاضرات', 'ملفاتك ومراجعك مقسّمة حسب المادة', '<button type="button" class="primary" data-act="new">' + icon('plus', '', 19) + '<span>إضافة شرح</span></button><button type="button" class="soft" data-act="localImportGeneral">' + icon('download', '', 17) + '<span>استيراد General (محلي)</span></button><button type="button" class="outline" data-act="search" aria-label="بحث">' + icon('search', '', 18) + '</button>') + materialsView();
  } else if (screen === 'grades') {
    mainEl.innerHTML = banner + renderWelcomeRow('الدرجات والنتائج', 'أعمال السنة وحاسبة الدرجة المطلوبة في الفاينال', '<button type="button" class="primary" data-act="new">' + icon('plus', '', 19) + '<span>إضافة درجات</span></button>') + gradesView();
  } else if (screen === 'whatsapp') {
    mainEl.innerHTML = banner + renderWelcomeRow('واتساب', 'المجموعات الدراسية المراقَبة والملفات المرفقة', '<button type="button" class="outline" style="width:auto;padding:0 14px" data-act="autosync">' + icon('gear', '', 17) + 'إدارة الجروبات</button>') + whatsappView();
  } else {
    if (screen === 'calendar') { screen = 'agenda'; plannerView = 'month'; }
    mainEl.innerHTML = banner + renderPlannerHome();
  }
  if (screen === 'whatsapp' && waViewMode === 'chat' && window.MasarWhatsAppChat) {
    window.MasarWhatsAppChat.afterRender(mainEl, { scroll: waAutoScrollPending, smooth: false });
    waAutoScrollPending = false;
  }
  if (plannerView === 'timeline') {
    mainEl.querySelector('[data-act-change="mtpCourse"]')?.addEventListener('change', (ev) => {
      if (window.MasarTimelinePlanner) window.MasarTimelinePlanner.setCourseFilter(ev.target.value);
      render();
    });
  }
  if (before && actionName && !before.isConnected && ['tab', 'prev', 'next', 'now', 'fold', 'course', 'done', 'matKind', 'gradeKind', 'waCat', 'waGroup', 'waViewMode', 'viewMode', 'pickMonth', 'day', 'plannerView', 'plannerDay', 'plannerMove'].includes(actionName)) {
    $$('[data-act]').find((node) => node.dataset.act === actionName && node.dataset.v === actionValue && node.getClientRects().length)?.focus({ preventScroll: true });
  }
  if (top) window.scrollTo({ top: 0 });
}

// =========================================================
// DIALOGS, DRAWER & TOAST
// =========================================================
const dlg = $('#overlay') || $('#modal');
let popup = '';
let popupTaskId = '';
let toastTimer;
let undo = null;
let origin = null;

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
    'ocr',
    'مسح صورة (OCR) والدمج الذكي',
    '<div class="secondary">' +
    '<label class="ocr-dropzone" id="ocrDropzone">' + icon('camera') +
    '<strong>' + (ocrState.file ? 'تغيير الصورة (' + esc(ocrState.file.name || 'صورة') + ')' : 'اسحب صورة هنا أو اضغط لاختيارها') + '</strong>' +
    '<small>يعمل بالعربي والإنجليزي بدون مفتاح API — يمكنك أيضاً لصق صورة (Ctrl+V)</small>' +
    '<input type="file" id="ocrImageInput" accept="image/*"></label>' +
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
  const semId = activeSemester()?.id || '';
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

const close = () => {
  popup = '';
  popupTaskId = '';
  revokeOcrPreview();
  if (dlg.open) dlg.close();
};

function show(name, title, html, drawer = false) {
  popup = name;
  dlg.className = drawer ? 'side' : '';
  dlg.innerHTML = '<div class="space dialoghead"><h2 id="dialogTitle">' + title + '</h2><button type="button" class="ico" data-act="close" aria-label="إغلاق" title="إغلاق">' + icon('x', '', 20) + '</button></div><div class="dcontent">' + html + '</div>';
  if (!dlg.open) {
    origin = document.activeElement;
    lastScrollBeforeDialog = window.scrollY || 0;
    dlg.showModal();
  }
  dlg.scrollTop = 0;
  const target = dlg.querySelector('[autofocus]') || dlg.querySelector('button');
  target?.focus({ preventScroll: true });
}

dlg.addEventListener('close', () => {
  if (!dlg.open) {
    popup = '';
    popupTaskId = '';
    revokeOcrPreview();
    if (origin?.isConnected) origin.focus({ preventScroll: true });
    if (lastScrollBeforeDialog > 0) {
      const y = lastScrollBeforeDialog;
      lastScrollBeforeDialog = 0;
      requestAnimationFrame(() => window.scrollTo({ top: y }));
    }
  }
});

dlg.addEventListener('click', (e) => {
  if (e.target === dlg) {
    const b = dlg.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close();
  }
});

function toast(txt, fn = null) {
  clearTimeout(toastTimer);
  undo = fn;
  $('#toast').innerHTML = '<span>' + esc(txt) + '</span>' + (fn ? btn('undo', 'تراجع', '', 'link') : '');
  $('#toast').classList.add('show');
  toastTimer = setTimeout(clearToast, 6000);
}

function clearToast() {
  $('#toast').classList.remove('show');
  undo = null;
}

// =========================================================
// ADD / EDIT DIALOG (WITH MULTILINE PASTE + SMART EXTRACT + INLINE COURSE)
// =========================================================
function courseSelectHTML(selectedId, allLabel = '') {
  const courses = semesterCourses();
  return '<label><div class="between"><span>المادة</span>' +
    (allLabel ? '' : '<button type="button" class="link" data-act="quickCourse" style="font-size:.82rem">+ مادة جديدة</button>') +
    '</div><select name="course">' +
    '<option value="">' + (allLabel || '— عام (بدون مادة) —') + '</option>' +
    courses.map((c) => '<option value="' + esc(c.id) + '" ' + (selectedId === c.id ? 'selected' : '') + '>' + esc(c.code ? c.code + ' — ' + c.name : c.name) + '</option>').join('') +
    '</select></label>';
}

function typeSelectHTML(selectedKey, allLabel = '') {
  return '<label>النوع<select name="type">' +
    (allLabel ? '<option value="">' + allLabel + '</option>' : '') +
    TYPE_META.map((tm) => '<option value="' + tm.key + '" ' + (selectedKey === tm.key ? 'selected' : '') + '>' + tm.label + '</option>').join('') +
    '</select></label>';
}

function showEdit(t = null) {
  const defType = t ? (t.type || 'assignment') : (screen === 'materials' ? 'material' : screen === 'grades' ? 'grade' : (typeFilter || 'assignment'));
  const isNoDue = defType === 'material' || defType === 'grade';
  const p = t ? taskLocalParts(t) : { hasDate: false, day: chosen || today(), time: '23:59' };
  const defDay = isNoDue ? '' : (t ? (p.hasDate ? p.day : '') : (chosen || today()));
  const defTime = t ? (p.hasDate ? p.time : '23:59') : '23:59';
  const defCourse = t ? (t.courseId || '') : (courseFilter || semesterCourses()[0]?.id || '');

  const dialogHeading = t
    ? (defType === 'material' ? 'تعديل المحاضرة / الشرح' : defType === 'grade' ? 'تعديل الدرجات' : 'تعديل المهمة')
    : (defType === 'material' ? 'إضافة محاضرة / شرح' : defType === 'grade' ? 'إضافة درجات' : 'إضافة مهمة');
  const titlePlaceholder = defType === 'material'
    ? 'مثال: Lecture 5 — Lab 6 — Sheet 4'
    : defType === 'grade'
      ? 'مثال: Quiz 2 marks — درجات الميدتيرم'
      : 'اكتب العنوان أو الصق نص التكليف';
  const submitLabel = t
    ? 'حفظ التعديلات'
    : (defType === 'material' ? 'إضافة للمحاضرات' : defType === 'grade' ? 'إضافة للدرجات' : 'إضافة المهمة');

  show(
    'edit',
    dialogHeading,
    (!t ? '<div class="between panel" style="padding:10px 12px"><span style="font-size:.86rem;font-weight:600">عندك جدول الفاينال PDF؟</span>' + btn('pdfSchedule', 'استيراد جدول الفاينال من PDF', 'file', 'control') + '</div>' : '') +
    (!t ? '<div class="between panel" style="padding:10px 12px"><span style="font-size:.86rem;font-weight:600">عندك صورة أو سكرين شوت لموعد؟</span>' + btn('imageOcr', 'مسح صورة (OCR)', 'camera', 'control') + '</div>' : '') +
    (!t ? '<details class="panel"><summary style="cursor:pointer;font-weight:600;color:var(--accent);font-size:.9rem">✨ استخراج ذكي من رسالة (Teams / واتساب)</summary><div class="smart-paste-box" style="margin-top:12px"><textarea id="smartPasteInput" dir="auto" placeholder="الصق رسالة الدكتور هنا لاستخراج العنوان والموعد والنقاط تلقائيًا (يعمل بدون إنترنت وبـ Gemini)..."></textarea><button type="button" class="control" id="runExtractBtn" data-act="smartExtract">' + icon('bolt') + 'استخراج ومراجعة التفاصيل</button></div></details>' : '') +
    '<form class="secondary" id="edit" data-id="' + esc(t?.id || '') + '">' +
    '<label>العنوان<input dir="auto" name="title" value="' + esc(t?.title || '') + '" required maxlength="180" placeholder="' + titlePlaceholder + '" autofocus></label>' +
    courseSelectHTML(defCourse) +
    typeSelectHTML(defType) +
    '<div class="fields" id="editDateFields"' + (isNoDue ? ' hidden' : '') + '><label>التاريخ (اتركه فارغًا لبدون موعد)<input name="when" type="date" value="' + esc(defDay) + '" min="1900-01-01" max="9999-12-31"></label>' +
    '<label>الوقت<input name="hour" dir="ltr" type="time" value="' + esc(defTime) + '"></label></div>' +
    (!isNoDue ? '<div class="fields"><label>مكان القاعة / اللجنة<input name="location" dir="auto" value="' + esc(t?.location || '') + '" maxlength="240" placeholder="اختياري — مثال: D-2-L4"></label><label>رقم المقعد<input name="seatNumber" dir="ltr" value="' + esc(t?.seatNumber || '') + '" maxlength="40" placeholder="اختياري — مثال: 8177"></label></div>' : '') +
    '<label>ملاحظات وتفاصيل<textarea dir="auto" name="notes" maxlength="5000" placeholder="التفاصيل أو الروابط">' + esc(t?.notes || '') + '</textarea></label>' +
    '<div class="actions"><button class="primary" type="submit">' + icon('check') + submitLabel + '</button>' + btn('close', 'إلغاء') + '</div></form>'
  );

  $('#edit [name="type"]')?.addEventListener('change', (e) => {
    const hideDate = e.target.value === 'material' || e.target.value === 'grade';
    const df = $('#editDateFields');
    if (df) df.hidden = hideDate;
    if (hideDate) {
      const w = $('#edit [name="when"]');
      if (w) w.value = '';
    }
  });

  // Reference multiline quick-paste behavior on title input
  $('#edit [name="title"]')?.addEventListener('paste', (e) => {
    const lines = e.clipboardData.getData('text').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines.length < 2) return;
    e.preventDefault();
    e.target.value = lines.shift().slice(0, 180);
    const area = $('#edit textarea[name="notes"]');
    area.value = [area.value, ...lines].filter(Boolean).join('\n').slice(0, 5000);
  });
}

async function runSmartExtractInModal() {
  const txt = $('#smartPasteInput')?.value?.trim() || '';
  if (txt.length < 4) { toast('الصق نص الرسالة أولًا'); return; }
  const b = $('#runExtractBtn');
  if (b) { b.disabled = true; b.textContent = 'جاري الاستخراج...'; }
  try {
    const res = await api('/api/extract', 'POST', { text: txt });
    const f = $('#edit');
    if (f) {
      if (res.title) f.querySelector('[name="title"]').value = res.title;
      if (res.type) f.querySelector('[name="type"]').value = res.type;
      if (res.dueAt) {
        const d = new Date(res.dueAt);
        if (!Number.isNaN(d.getTime())) {
          f.querySelector('[name="when"]').value = dateKey(d);
          f.querySelector('[name="hour"]').value = pad(d.getHours()) + ':' + pad(d.getMinutes());
        }
      } else {
        f.querySelector('[name="when"]').value = '';
      }
      if (res.courseGuess) {
        const match = semesterCourses().find((c) =>
          c.name.toLowerCase().includes(res.courseGuess.toLowerCase()) ||
          res.courseGuess.toLowerCase().includes(c.name.toLowerCase()) ||
          (c.code && res.courseGuess.toLowerCase().includes(c.code.toLowerCase()))
        );
        if (match) f.querySelector('[name="course"]').value = match.id;
      }
      const notesLines = [];
      if (Array.isArray(res.requirements) && res.requirements.length) {
        notesLines.push(...res.requirements.map((r) => '• ' + r));
      }
      if (Array.isArray(res.attachmentUrls) && res.attachmentUrls.length) {
        notesLines.push(...res.attachmentUrls);
      }
      if (notesLines.length) {
        f.querySelector('[name="notes"]').value = notesLines.join('\n');
      }
    }
    toast(res.engine === 'gemini-2.5-flash' ? 'تم الاستخراج بـ Gemini — راجع ثم اضغط إضافة' : 'تم الاستخراج الذكي أوفلاين — راجع ثم اضغط إضافة');
  } catch (err) {
    toast('تعذّر الاستخراج: ' + err.message);
  } finally {
    if (b) { b.disabled = false; b.innerHTML = icon('bolt') + 'استخراج ومراجعة التفاصيل'; }
  }
}

// =========================================================
// TASK DETAILS LEFT DRAWER (WITH CHECKLIST, LOCAL FILES, SNOOZE, BLOCKS)
// =========================================================
function showDetail(t) {
  if (!t) return;
  popupTaskId = t.id;
  const cObj = courseById(t.courseId);
  const ci = getCourseIdentity(cObj);
  const p = taskLocalParts(t);
  const good = isDone(t);
  const reqs = t.requirements || [];
  const atts = t.attachments || [];
  const snoozedActive = t.snoozedUntil && new Date(t.snoozedUntil).getTime() > Date.now();

  const deadlinePanel = p.hasDate
    ? '<div class="panel secondary"><div class="between"><span class="row">' + icon('calendar') + ' &nbsp;' + fullDate(p.day, true) + '</span>' + clock(p.time) + '</div>' +
      '<div class="' + (good ? 'good' : late(t) ? 'warn' : 'quiet') + '" data-diff="' + esc(t.id) + '">' + diffWords(t) + '</div>' +
      (!good ? '<div class="snooze-bar"><span class="quiet" style="font-size:.82rem;align-self:center">غفوة:</span>' +
        btn('snooze', '+15 د', '', 'control', t.id + '|15') +
        btn('snooze', '+ساعة', '', 'control', t.id + '|60') +
        btn('snooze', '+3 س', '', 'control', t.id + '|180') +
        btn('snooze', 'غدًا 9 ص', '', 'control', t.id + '|tom') +
        (snoozedActive ? btn('snooze', 'إلغاء الغفوة', '', 'link warn', t.id + '|0') : '') +
        '</div>' : '') +
      (snoozedActive ? '<p class="quiet" style="font-size:.82rem">مؤجّل التذكير حتى: ' + new Date(t.snoozedUntil).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) + '</p>' : '') +
      '</div>'
    : '<div class="panel"><div class="quiet">بدون موعد نهائي محدد — اضغط تعديل لإضافة موعد وتفعيل التذكيرات.</div></div>';

  const reqsHTML = '<div class="secondary"><h3>قائمة المطلوب' + (reqs.length ? ' (' + reqs.filter((r) => r.done).length + '/' + reqs.length + ')' : '') + '</h3>' +
    (reqs.length ? '<div class="req-list">' + reqs.map((r) =>
      '<div class="req-row ' + (r.done ? 'done' : '') + '"><label><input type="checkbox" ' + (r.done ? 'checked' : '') + ' data-req-toggle="' + esc(t.id + '|' + r.id) + '"><span dir="auto">' + esc(r.text) + '</span></label>' + ib('delReq', 'close', 'حذف النقطة', t.id + '|' + r.id) + '</div>'
    ).join('') + '</div>' : '') +
    '<form id="addReqForm" data-id="' + esc(t.id) + '" class="inline-add"><input name="reqText" dir="auto" placeholder="أضف نقطة مطلوبة..." maxlength="220"><button type="submit" class="control">' + icon('plus') + '</button></form></div>';

  const filesHTML = '<div class="secondary"><div class="between"><h3>المرفقات والملفات</h3>' +
    '<label class="upload-label">' + icon('clip') + 'إرفاق ملف<input type="file" id="attachFileInput" data-task="' + esc(t.id) + '"></label></div>' +
    (atts.length ? atts.map((a) => {
      const safeOrigUrl = safeHttpUrl(a.originalUrl);
      const hasUrl = Boolean(safeOrigUrl);
      const isDirectDl = hasUrl && /download\.aspx|sharepoint\.com/i.test(safeOrigUrl);
      const isTeamsLink = hasUrl && /teams\.(microsoft|cloud\.microsoft|live)\.com/i.test(safeOrigUrl);
      const openHref = hasUrl ? safeOrigUrl : (t.sourceType === 'teams' ? 'https://teams.microsoft.com' : '');
      const linkLabel = isDirectDl ? 'تحميل من Teams' : (isTeamsLink || !hasUrl ? 'فتح في Teams' : 'فتح الرابط');
      const canPv = Boolean(buildAttachmentPreview(a));
      return '<div class="file-row"><div class="file-row-left">' + icon(isDirectDl ? 'download' : 'clip') + '<bdi>' + esc(a.name) + '</bdi></div><div class="file-row-acts">' +
        (canPv ? btn('previewModal', 'معاينة', 'eye', 'control', t.id + '|' + a.id) : '') +
        (a.localFileId ? btn('openFile', 'فتح', 'external', 'control', a.localFileId) : '') +
        (openHref ? '<a class="control" style="min-height:34px;padding:0 10px;font-size:.82rem;text-decoration:none;display:inline-flex;align-items:center;gap:5px" href="' + esc(openHref) + '" target="_blank" rel="noopener noreferrer">' + icon(isDirectDl ? 'download' : 'external') + linkLabel + '</a>' : '') +
        ib('delAtt', 'trash', 'حذف المرفق', t.id + '|' + a.id) +
        '</div></div>';
    }).join('') : '<p class="quiet">لا توجد مرفقات. يمكنك إرفاق ملفات PDF أو صور وحفظها محليًا على جهازك.</p>') + '</div>';

  const mat = isMaterial(t);
  const grd = isGrade(t);
  const waOnly = isWaNoticeOnly(t);
  const noDue = mat || grd || waOnly;
  const curSection = mat ? 'material' : grd ? 'grade' : isWaItem(t) ? 'whatsapp' : 'agenda';
  const moveBarHTML = '<div class="move-section-bar"><span class="quiet" style="font-size:.78rem">نقل إلى قسم:</span>' +
    [['agenda', 'الجدول'], ['material', 'المحاضرات'], ['grade', 'الدرجات'], ['whatsapp', 'واتساب']].map(([sk, sl]) =>
      '<button type="button" class="move-pill ' + (curSection === sk ? 'active' : '') + '" data-act="moveSection" data-v="' + esc(t.id + '|' + sk) + '">' + sl + '</button>'
    ).join('') + '</div>';
  const firstPvAtt = atts.find((a) => buildAttachmentPreview(a)) || ((grd || isWaItem(t)) ? atts[0] : null);
  const inlinePreviewHTML = firstPvAtt ? previewBoxHTML(t, firstPvAtt, false) : '';
  show(
    'detail',
    mat ? 'تفاصيل المحاضرة / الشرح' : grd ? 'تفاصيل ومعاينة الدرجات' : 'تفاصيل المهمة',
    '<div class="subject" style="--tint:' + ci.color + '">' + tile(cObj) + '<div><bdi>' + esc(ci.full) + '</bdi><p>' +
    (t.author ? 'المرسل: ' + esc(t.author) + ' · ' : '') + (mat ? materialKindLabel(t) + ' (شرح ومحاضرات)' : grd ? gradeKindLabel(t) : typeLabel(t.type)) + '</p></div></div>' +
    '<h3 class="bigtitle"><bdi>' + esc(t.title) + '</bdi></h3>' +
    moveBarHTML +
    (noDue ? '' : deadlinePanel) +
    ((t.location || t.seatNumber) ? '<div class="detail-loc-card">' +
      (t.location ? '<div><small>المكان / اللجنة</small><strong dir="auto">' + esc(t.location) + '</strong></div>' : '') +
      (t.seatNumber ? '<div><small>رقم المقعد</small><strong dir="ltr">' + esc(t.seatNumber) + '</strong></div>' : '') +
      '</div>' : '') +
    inlinePreviewHTML +
    (t.notes ? '<div class="secondary"><h3>التفاصيل والملاحظات</h3><p class="notes" dir="auto">' + esc(t.notes) + '</p></div>' : '') +
    (noDue ? '' : reqsHTML) +
    filesHTML +
    (noDue ? '' : '<div class="actions">' +
    (!good ? btn('focus', 'بدء التركيز', 'timer', 'primary', t.id) : '') +
    btn('done', good ? 'إعادة فتح' : 'إكمال المهمة', good ? 'reset' : 'check', 'control', t.id) +
    '</div>') +
    '<div class="between">' + btn('edit', 'تعديل', 'edit', 'link', t.id) +
    (!noDue && p.hasDate ? '<a class="link" style="text-decoration:none" href="' + esc(apiDirectUrl('/api/export/ics?taskId=' + encodeURIComponent(t.id))) + '">تصدير .ics</a>' : '') +
    btn('openStudy', 'وضع المذاكرة', 'headphones', 'soft', t.id) +
    btn('delete', 'حذف', 'trash', 'link warn', t.id) + '</div>',
    true
  );
}

// =========================================================
// SEARCH, FILTER & COURSES MANAGEMENT DIALOGS
// =========================================================
function smallTasks(ts) {
  if (!ts.length) return '<p class="quiet">لا توجد مهام مطابقة.</p>';
  return ts.map((t) => {
    const cObj = courseById(t.courseId);
    const ci = getCourseIdentity(cObj);
    const p = taskLocalParts(t);
    const primary = courseFilter ? (t.title || ci.name) : ci.name;
    const secondary = courseFilter
      ? (t.author ? esc(t.author) + ' · ' : '')
      : (t.author ? esc(t.author) + ' · ' : '') + esc(t.title) + ' · ';
    return '<button class="choice" data-act="detail" data-v="' + esc(t.id) + '" style="--tint:' + ci.color + '">' +
      tile(cObj) + '<span><bdi>' + esc(primary) + '</bdi><small>' +
      secondary +
      (isMaterial(t) ? materialKindLabel(t) + ' · محاضرات وشرح' : isGrade(t) ? gradeKindLabel(t) + ' · درجات' : (p.hasDate ? fullDate(p.day) + ' · ' + timeStr(p.time) : 'بدون موعد')) +
      (!isNonDeadline(t) && isDone(t) ? ' · مكتملة' : '') + '</small></span></button>';
  }).join('');
}

function searchDialog() {
  show(
    'search',
    'البحث في المهام',
    '<form class="secondary" id="lookup"><input type="search" dir="auto" name="q" aria-label="ابحث عن مهمة" placeholder="اكتب اسم المهمة أو المادة" value="' + esc(search) + '" autofocus><button class="control" type="submit">تصفية الجدول بالبحث</button></form><div id="results" class="choices"></div>'
  );
  const s = $('#lookup input');
  const run = () => {
    const q = s.value.trim().toLowerCase();
    const list = [...semesterTasks()].sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || byTime(a, b)).filter((t) => {
      if (!q) return true;
      const ci = getCourseIdentity(courseById(t.courseId));
      return [t.title, ci.full, t.notes, typeLabel(t.type)].join(' ').toLowerCase().includes(q);
    });
    $('#results').innerHTML = smallTasks(list);
  };
  let searchDeb = null;
  s.addEventListener('input', () => { clearTimeout(searchDeb); searchDeb = setTimeout(run, 140); });
  run();
  s.select();
}

function filterDialog() {
  show(
    'filter',
    'تصفية المهام',
    '<form class="secondary" id="filter">' +
    courseSelectHTML(courseFilter, 'كل المواد') +
    typeSelectHTML(typeFilter, 'كل الأنواع') +
    '<label>تاريخ محدد<input type="date" name="day" min="1900-01-01" max="9999-12-31" value="' + esc(chosen) + '"></label>' +
    '<label>كلمة البحث<input dir="auto" name="q" type="search" value="' + esc(search) + '" placeholder="عنوان أو وصف"></label>' +
    '<div class="quick-filters-row">' +
    '<button type="button" class="control ' + (weekOnly ? 'on' : '') + '" data-act="toggleWeek">خلال 7 أيام فقط</button>' +
    '<button type="button" class="control ' + (examsOnly ? 'on' : '') + '" data-act="toggleExams">امتحانات وكويزات فقط</button>' +
    '</div>' +
    '<div class="actions"><button type="submit" class="primary">تطبيق</button>' + btn('clear', 'مسح الكل', '', 'control', 'all') + '</div></form>'
  );
}

let pickCourseColor = REF_PALETTE[0];
let pickCourseIcon = REF_ICONS[0];

function coursesDialog() {
  const courses = semesterCourses();
  const tasks = semesterTasks();
  const done = tasks.filter(isDone).length;

  show(
    'courses',
    'المواد الدراسية',
    '<div class="choices">' +
    btn('course', 'كل المواد', '', 'choice ' + (!courseFilter ? 'selected' : ''), '') +
    courses.map((c) => {
      const ci = getCourseIdentity(c);
      const cnt = tasks.filter((t) => t.courseId === c.id).length;
      return '<div class="file-row" style="--tint:' + ci.color + '">' +
        '<button type="button" class="file-row-left" data-act="course" data-v="' + esc(c.id) + '" style="justify-content:flex-start">' +
        tile(c) + '<div style="text-align:right"><bdi style="font-weight:650">' + esc(c.name) + '</bdi>' +
        '<div class="quiet" style="font-size:.8rem">' + (c.code ? esc(c.code) + ' · ' : '') + cnt + ' مهام</div></div></button>' +
        ib('delCourse', 'trash', 'حذف المادة', c.id) + '</div>';
    }).join('') +
    '</div>' +
    '<form id="addCourseForm" class="panel secondary"><h3>إضافة مادة جديدة</h3>' +
    '<div class="fields"><label>اسم المادة<input name="cname" dir="auto" required placeholder="مثال: Programming I"></label>' +
    '<label>الكود (اختياري)<input name="ccode" dir="ltr" placeholder="CS101"></label></div>' +
    '<div class="between"><span class="quiet" style="font-size:.85rem">اللون:</span><div class="swatch-row">' +
    REF_PALETTE.map((col) => '<button type="button" class="swatch-btn ' + (pickCourseColor === col ? 'selected' : '') + '" style="background:' + col + '" data-act="pickColor" data-v="' + col + '" aria-label="لون"></button>').join('') +
    '</div></div>' +
    '<div class="between"><span class="quiet" style="font-size:.85rem">الأيقونة:</span><div class="icon-pick">' +
    REF_ICONS.map((ic) => '<button type="button" class="choice ' + (pickCourseIcon === ic ? 'selected' : '') + '" data-act="pickIcon" data-v="' + ic + '" aria-label="' + ic + '">' + icon(ic) + '</button>').join('') +
    '</div></div>' +
    '<button type="submit" class="primary">' + icon('plus') + 'حفظ المادة</button></form>' +
    '<div class="panel">أنجزت ' + done + ' من ' + tasks.length + ' مهمة هذا الفصل.</div>'
  );
}

function semestersDialog() {
  const cur = activeSemester();
  show(
    'semesters',
    'الفصول الدراسية',
    '<div class="choices">' +
    dbState.semesters.map((s) =>
      '<div class="file-row"><button type="button" class="file-row-left" data-act="selectSem" data-v="' + esc(s.id) + '" style="justify-content:flex-start">' +
      '<div style="text-align:right"><strong>' + esc(s.name) + '</strong><div class="quiet" style="font-size:.8rem">' +
      (s.status === 'archived' ? 'مؤرشف' : 'نشط') + (cur?.id === s.id ? ' · المعروض حاليًا' : '') + '</div></div></button>' +
      btn('archiveSem', s.status === 'archived' ? 'استعادة' : 'أرشفة', '', 'link', s.id) + '</div>'
    ).join('') + '</div>' +
    '<form id="addSemForm" class="inline-add"><input name="semName" dir="auto" required placeholder="إنشاء فصل جديد (مثال: ربيع 2027)..."><button type="submit" class="primary">' + icon('plus') + 'إنشاء</button></form>' +
    btn('setting', 'فتح الإعدادات الكاملة', 'setting')
  );
}

// =========================================================
// MUTATIONS WITH PERSISTENCE & UNDO ROLLBACK
// =========================================================
async function completeTask(t) {
  const prevStatus = t.status;
  const nextStatus = isDone(t) ? 'todo' : 'done';
  // Optimistic update
  t.status = nextStatus;
  if (nextStatus === 'done' && focusSession?.id === t.id) await setSession(null);
  close();
  render();
  try {
    const res = await api(`/api/tasks/${t.id}/update`, 'POST', { status: nextStatus });
    Object.assign(t, res.task);
    render();
    if (nextStatus === 'done') {
      playChime();
      celebrateBadge('أحسنت! تم إنجاز المهمة', t.title);
    }
    toast(nextStatus === 'done' ? 'تم إكمال المهمة' : 'عادت المهمة إلى الجدول', async () => {
      try {
        const rev = await api(`/api/tasks/${t.id}/update`, 'POST', { status: prevStatus });
        Object.assign(t, rev.task);
        render();
      } catch {
        toast('تعذّر التراجع عن الإكمال');
      }
    });
  } catch (err) {
    // Rollback on failure per prompt Section 04
    t.status = prevStatus;
    render();
    toast('فشل حفظ التغيير: ' + err.message);
  }
}

async function setTaskStatus(taskId, nextStatus) {
  if (!['todo', 'in_progress', 'done'].includes(nextStatus)) return;
  const target = byId(taskId);
  if (!target || target.status === nextStatus) return;
  const prevStatus = target.status || 'todo';
  const seq = (taskStatusSeq.get(target.id) || 0) + 1;
  taskStatusSeq.set(target.id, seq);
  target.status = nextStatus;
  render();
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(target.id)}/update`, 'POST', { status: nextStatus });
    if (taskStatusSeq.get(target.id) !== seq) return;
    Object.assign(target, res.task);
    if (nextStatus === 'done' && focusSession?.id === target.id) {
      try { await setSession(null); } catch {}
    }
    render();
    if (nextStatus === 'done') {
      playChime();
      celebrateBadge('رائع! مهمة جديدة مكتملة', target.title);
      toast('تم إكمال المهمة', async () => {
        try {
          const rev = await api(`/api/tasks/${encodeURIComponent(target.id)}/update`, 'POST', { status: prevStatus });
          Object.assign(target, rev.task);
          render();
        } catch {
          toast('تعذّر التراجع عن التغيير');
        }
      });
    } else if (nextStatus === 'in_progress') {
      toast('تم نقل المهمة إلى «قيد التنفيذ»');
    }
  } catch (err) {
    if (taskStatusSeq.get(target.id) !== seq) return;
    target.status = prevStatus;
    render();
    toast('تعذّر تحديث حالة المهمة: ' + err.message);
  }
}

async function removeTask(t) {
  if (focusSession?.id === t.id) await setSession(null);
  try {
    await api(`/api/tasks/${t.id}/delete`, 'POST', {});
    dbState.tasks = dbState.tasks.filter((x) => x.id !== t.id);
    close();
    render();
    toast('تم حذف المهمة');
  } catch (err) {
    toast('فشل الحذف: ' + err.message);
  }
}

// =========================================================
// FOCUS TIMER — EXACT SECTION 07 STATE MACHINE
// =========================================================
async function setSession(s) {
  focusSession = s;
  try { localStorage.setItem('msr.desktop.timer', JSON.stringify(s)); } catch {}
  api('/api/settings', 'POST', { focusSession: s }).catch(() => {});
}

const remaining = () => focusSession
  ? Math.max(0, focusSession.end ? Math.ceil((focusSession.end - Date.now()) / 1000) : focusSession.left)
  : 0;

const fmt = (s) => pad(Math.floor(s / 60)) + ':' + pad(s % 60);

function timerPane(t, dur = timerPresetMins) {
  if (!t || isDone(t)) {
    show('timer', 'التركيز', '<p class="quiet">لا توجد مهام نشطة. أضف مهمة لبدء جلسة تركيز.</p>' + btn('new', 'إضافة مهمة', 'plus', 'primary'));
    return;
  }
  const started = focusSession && focusSession.id === t.id;
  if (focusSession && !started && remaining() > 0) {
    const curTask = byId(focusSession.id);
    if (curTask && !isDone(curTask)) {
      show(
        'replace',
        'جلسة قيد التنفيذ',
        '<p>لديك جلسة تركيز على <bdi>' + esc(curTask.title) + '</bdi>. هل تريد إنهاءها والبدء في المهمة الجديدة؟</p>' +
        '<div class="actions">' + btn('switch', 'تغيير المهمة', 'timer', 'primary', t.id) + btn('timer', 'العودة للجلسة') + '</div>'
      );
      return;
    } else {
      void setSession(null);
    }
  }
  if (started) dur = Math.round(focusSession.total / 60);
  const left = started ? remaining() : dur * 60;
  const ended = started && left === 0;
  const running = started && Boolean(focusSession.end) && left > 0;
  const act = activeTasks();
  const sel = '<label>المهمة<select name="focusItem" id="focusitem">' +
    act.map((x) => '<option value="' + esc(x.id) + '" ' + (x.id === t.id ? 'selected' : '') + '>' + esc(x.title) + '</option>').join('') +
    '</select></label>';

  const controls = ended
    ? btn('done', 'إكمال المهمة', 'check', 'primary', t.id) + btn('resettimer', 'جلسة جديدة', 'reset', 'control', t.id)
    : btn(running ? 'pause' : 'run', running ? 'إيقاف مؤقت' : started ? 'متابعة' : 'ابدأ التركيز', running ? 'pause' : 'play', 'primary', t.id) +
      (started ? btn('resettimer', 'إنهاء الجلسة', '', 'control', t.id) : '');

  show(
    'timer',
    ended ? 'انتهت الجلسة' : 'جلسة تركيز',
    (started ? '<h3 class="bigtitle"><bdi>' + esc(t.title) + '</bdi></h3>' : sel) +
    '<div class="timer-ring">' + circle((100 * left) / (dur * 60), 'var(--accent)') + '<strong id="tick" dir="ltr" data-duration="' + dur + '">' + fmt(left) + '</strong></div>' +
    (started
      ? '<p class="quiet" style="text-align:center">' + (ended ? 'انتهى وقت التركيز. هل أنهيت المهمة؟' : running ? 'المؤقت مستمر حتى لو أغلقت هذه النافذة.' : 'الجلسة متوقفة مؤقتًا.') + '</p>'
      : '<div class="timerpresets">' + [15, 25, 50].map((n) => btn('preset', n + ' دقيقة', '', 'choice ' + (n === dur ? 'selected' : ''), n)).join('') + '</div>') +
    '<div class="actions">' + controls + '</div>'
  );
}

async function runTimer(t) {
  if (!t) return;
  const secs = Number($('#tick')?.dataset.duration || 25) * 60;
  const left = focusSession?.id === t.id ? remaining() : secs;
  await setSession({ id: t.id, total: secs, left, end: Date.now() + left * 1000 });
  nav();
  timerPane(t);
}

function tick() {
  const hasSw = Boolean(stopwatchSession && stopwatchSession.startedAt);
  if (!focusSession && !hasSw) return;
  if (focusSession) {
    const linked = focusSession.id ? byId(focusSession.id) : null;
    if (focusSession.id && (!linked || isDone(linked))) {
      void setSession(null);
      nav();
      if (!hasSw) return;
    } else {
      const val = remaining();
      if (val === 0 && focusSession.end) {
        const finishedSec = Math.max(60, Number(focusSession.total) || timerPresetMins * 60);
        logCompletedStudySession('timer', finishedSec, { taskId: focusSession.id || '' });
        void setSession({ ...focusSession, left: 0, end: null });
        nav();
        render();
        playChime();
        toast('انتهت جلسة التركيز وتم حفظ ' + formatStudyDurationArabic(finishedSec) + ' — خُد استراحة قصيرة');
        return;
      }
    }
  }
  refreshFocusClocksInPlace();
}

setInterval(tick, 1000);

// Separate 20-second deadline refresh + visibility reconciliation
let prevDay = today();
let oldLate = 0;

function refreshDeadlines() {
  if (loadState !== 'ready') return;
  const count = activeTasks().filter(late).length;
  if (prevDay !== today() || count !== oldLate) {
    prevDay = today();
    oldLate = count;
    render();
    return;
  }
  $$('[data-diff]').forEach((el) => {
    const t = byId(el.dataset.diff);
    if (t) el.textContent = diffWords(t);
  });
}

setInterval(refreshDeadlines, 20000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    tick();
    refreshDeadlines();
  }
});

// Poll native local reminder engine notifications & live Auto-Sync version
let lastKnownSyncVersion = 0;

setInterval(async () => {
  if (document.hidden) return;
  try {
    const res = await api('/api/desktop/notifications?consumer=ui');
    const list = res.notifications || [];
    if (list.length) {
      unreadDesktopAlerts += list.length;
      playChime();
      nav();
      const last = list[list.length - 1];
      toast(last.title + ' — ' + String(last.body || '').replace(/\n/g, ' · '));
    }
  } catch {}
}, 12000);

setInterval(async () => {
  if (loadState !== 'ready' || document.hidden) return;
  try {
    const v = await api('/api/sync/version');
    if (lastKnownSyncVersion && v.syncVersion > lastKnownSyncVersion) {
      lastKnownSyncVersion = v.syncVersion;
      await syncFromServer();
      render();
      if (popup === 'autosync') autoSyncDialog();
    } else if (!lastKnownSyncVersion) {
      lastKnownSyncVersion = v.syncVersion || 1;
    }
  } catch {}
}, 4000);

// =========================================================
// AUTO-SYNC HUB DIALOG (MICROSOFT TEAMS + WHATSAPP + TELEGRAM)
// =========================================================
function autoSyncDialog() {
  const s = dbState.settings;
  const sys = dbState.system || {};
  const waGroups = Array.isArray(s.monitoredWhatsAppGroups) ? s.monitoredWhatsAppGroups : [];
  const lastSyncTxt = s.lastSyncAt
    ? new Date(s.lastSyncAt).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
    : 'لم تتم مزامنة بعد';

  const defaultBrowser = Array.isArray(sys.detectedBrowsers) && sys.detectedBrowsers.length ? sys.detectedBrowsers[0] : '';
  show(
    'autosync',
    'السحب التلقائي (Teams وواتساب وتليجرام)',
    '<div class="panel secondary">' +
    '<div class="between"><strong>1. إضافة المتصفح لـ Microsoft Teams و WhatsApp Web</strong><span class="good" style="font-size:.82rem">مربوطة جاهزة ✓</span></div>' +
    '<p class="quiet">تسحب موادك، منشورات الدكاترة، الواجبات، الامتحانات، ملفات PDF، وحالة التسليم تلقائيًا لبرنامج مسار بدون كتابة يدوية وبدون حفظ كلمة مرور الجامعة.</p>' +
    '<ol class="quiet" style="margin:0;padding-inline-start:18px;display:flex;flex-direction:column;gap:5px">' +
    '<li>افتح <bdi dir="ltr">edge://extensions</bdi> أو <bdi dir="ltr">chrome://extensions</bdi> وفعّل <strong>Developer mode</strong>.</li>' +
    '<li>اضغط <strong>Load unpacked</strong> واختر مجلد الإضافة الجاهز مباشرة:<br><bdi dir="ltr" style="color:var(--accent);font-size:.82rem">' + esc(sys.extensionDir || 'D:\\gemini\\Masar\\extension') + '</bdi></li>' +
    '<li>افتح <strong>Microsoft Teams</strong> واضغط أيقونة الإضافة لتأكيد موادك مرة واحدة — بعدها أي بوست أو واجب جديد يتسحب تلقائيًا!</li>' +
    '</ol>' +
    '<div class="actions">' +
    btn('launchBrowserWithExt', 'تشغيل متصفح جاهز بالإضافة على Teams', 'external', 'primary', 'teams') +
    btn('prepareExtInstall', 'فتح صفحة الإضافات + نسخ المسار', 'clip', 'control', defaultBrowser) +
    '</div>' +
    '<div class="actions">' +
    btn('openExtFolder', 'فتح مجلد الإضافة', 'external', 'control') +
    btn('downloadExtZip', 'تحميل الإضافة (.zip)', 'download', 'control') +
    btn('openOnboarding', 'معالج البدء السريع', 'bolt', 'control') +
    '</div>' +
    '<div class="actions">' +
    '<a class="control" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:7px" href="https://teams.microsoft.com" target="_blank" rel="noopener noreferrer">' + icon('external') + 'فتح Teams</a>' +
    '<a class="control" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:7px" href="https://web.whatsapp.com" target="_blank" rel="noopener noreferrer">' + icon('external') + 'فتح WhatsApp Web</a>' +
    '</div>' +
    '<div class="quiet" style="font-size:.82rem">آخر سحب تلقائي: <strong>' + esc(lastSyncTxt) + '</strong></div>' +
    '</div>' +

    '<div class="panel secondary">' +
    '<h3>2. جروبات واتساب المراقَبة تلقائيًا (Anti-Ban)</h3>' +
    '<p class="quiet">أضف أسماء جروبات الكلية أو الدفعة ليقرأها مسار تلقائيًا أثناء فتح WhatsApp Web ويستخرج منها المواعيد فقط ويتجاهل الدردشة العادية:</p>' +
    (waGroups.length
      ? '<div class="req-list">' + waGroups.map((g) =>
          '<div class="file-row"><span style="font-size:.9rem"><bdi>' + esc(g) + '</bdi></span>' + ib('delWaGroup', 'close', 'حذف الجروب', g) + '</div>'
        ).join('') + '</div>'
      : '<p class="quiet" style="font-size:.84rem">لم تضف جروبات بعد.</p>') +
    '<form id="addWaGroupForm" class="inline-add"><input name="waGroup" dir="auto" required placeholder="اسم الجروب كما يظهر في واتساب..."><button type="submit" class="control">' + icon('plus') + 'إضافة</button></form>' +
    '</div>' +

    '<div class="panel secondary">' +
    '<h3>3. السحب التلقائي من الموبايل عبر بوت تليجرام (يعمل على جهازك بدون سيرفر!)</h3>' +
    '<p class="quiet">ضع توكن بوتك من <bdi dir="ltr">@BotFather</bdi> هنا، ثم أرسل <bdi dir="ltr">/start</bdi> للبوت، وبعدها أي رسالة تحوّلها من واتساب الموبايل للبوت هتتضاف تلقائيًا لجدول مسار على جهازك!</p>' +
    '<form id="quickTgForm" class="secondary">' +
    '<label>Telegram Bot Token<input name="telegramBotToken" type="password" dir="ltr" value="" placeholder="' + (s.hasTelegramBotToken ? 'محفوظ ✓ (اتركه فارغاً للإبقاء)' : '123456:ABC...') + '"></label>' +
    (s.telegramPairingCode ? '<div class="quiet" style="font-size:.82rem">رمز إقران تليجرام (أرسله للبوت): <bdi dir="ltr"><code>/start ' + esc(s.telegramPairingCode) + '</code></bdi></div>' : '') +
    '<label>Gemini API Key (اختياري لدقة استخراج أعلى مع Teams)<input name="geminiApiKey" type="password" dir="ltr" value="" placeholder="' + (s.hasGeminiApiKey ? 'محفوظ ✓ (اتركه فارغاً للإبقاء)' : 'AIzaSy...') + '"></label>' +
    '<div class="actions"><button type="submit" class="primary">حفظ وتفعيل السحب التلقائي</button>' + btn('setting', 'باقي الإعدادات', 'setting') + '</div>' +
    '</form></div>'
  );
}

// =========================================================
// SETTINGS DIALOG (DENSITY, THEME, DESKTOP TRAY, STARTUP, AI, TELEGRAM, BACKUP)
// =========================================================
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

function onboardingDialog() {
  const s = dbState.settings || {};
  const sys = dbState.system || {};
  const cfg = (s.firebaseConfig && s.firebaseConfig.projectId) ? s.firebaseConfig : null;
  const connected = Boolean(s.cloudConnected);
  const hostUrl = safeHttpUrl(String(s.firebaseHostingUrl || (cfg ? ('https://' + cfg.projectId + '.web.app') : '')).trim());
  const extDir = sys.extensionDir || '';
  const hasBrowsers = Array.isArray(sys.detectedBrowsers) && sys.detectedBrowsers.length > 0;
  const defaultBrowser = hasBrowsers ? sys.detectedBrowsers[0] : '';

  show(
    'onboarding',
    'أهلاً بك في مسار — الإعداد في 3 خطوات سريعة',
    '<div class="panel secondary">' +
    '<div class="between"><strong>1) حسابك والمزامنة مع الموبايل</strong><span class="' + (connected ? 'good' : 'quiet') + '" style="font-size:.82rem">' + (connected ? 'متصل ✓' : 'جاهز بضغطة واحدة') + '</span></div>' +
    '<p class="quiet" style="font-size:.84rem;line-height:1.6">سجّل الدخول بحساب Google فقط (بدون أي إعداد Firebase). بياناتك وموادك معزولة تماماً داخل حسابك.</p>' +
    '<div class="actions">' +
    (connected
      ? '<span class="good" style="font-size:.86rem">تم الربط بنجاح: ' + esc(s.firebaseEmail || 'Google') + ' ✓</span>'
      : (cfg ? btn('cloudGoogleLogin', 'تسجيل الدخول بحساب Google', 'bolt', 'primary') : '<span class="quiet">افتح «تطبيق الموبايل» لضبط Firebase.</span>')) +
    '</div>' +
    (hostUrl ? '<div class="quiet" style="font-size:.82rem">رابط الموبايل (افتحه من Chrome واضغط إضافة للشاشة الرئيسية): <a href="' + esc(hostUrl) + '" target="_blank" rel="noopener noreferrer" dir="ltr" style="color:var(--accent)">' + esc(hostUrl) + '</a></div>' : '') +
    '</div>' +

    '<div class="panel secondary">' +
    '<strong>2) تشغيل إضافة المتصفح (Teams و WhatsApp Web)</strong>' +
    '<p class="quiet" style="font-size:.84rem;line-height:1.6">اختر الطريقة الأسهل لك:</p>' +
    '<div class="actions">' +
    btn('launchBrowserWithExt', 'تشغيل متصفح جاهز بالإضافة على Teams فوراً', 'external', 'primary', 'teams') +
    btn('prepareExtInstall', 'تثبيت دائم في متصفحك (فتح الإضافات + نسخ المسار)', 'clip', 'control', defaultBrowser) +
    '</div>' +
    '<p class="quiet" style="font-size:.78rem;line-height:1.55">للتثبيت الدائم: فعّل <strong>Developer mode</strong> ثم اضغط <strong>Load unpacked</strong> والصق المسار المنسوخ: <bdi dir="ltr" style="color:var(--accent)">' + esc(extDir) + '</bdi></p>' +
    '</div>' +

    '<div class="panel secondary">' +
    '<strong>3) اسحب موادك وابدأ فوراً (اختياري: Google Drive)</strong>' +
    '<p class="quiet" style="font-size:.84rem;line-height:1.6">افتح <strong>Microsoft Teams</strong> ← اضغط أيقونة مسار ← حدّد موادك، ويمكنك في أي وقت منح صلاحية Google Drive أو ضبط تفضيلات المزامنة من الإعدادات.</p>' +
    '<div class="actions">' +
    btn('completeOnboarding', 'ابدأ استخدام مسار الآن', 'check', 'primary') +
    btn('openHealthSettings', 'فحص جاهزية النظام', 'chart', 'control') +
    btn('autosync', 'إعدادات السحب التلقائي', 'bolt', 'control') +
    '</div></div>'
  );
}

function cloudSyncDialog() {
  const s = dbState.settings || {};
  const sys = dbState.system || {};
  const isFriend = Boolean(sys.isFriendDistribution);
  const cfg = (s.firebaseConfig && s.firebaseConfig.projectId) ? s.firebaseConfig : null;
  const connected = Boolean(s.cloudConnected);
  const hostUrl = safeHttpUrl(String(s.firebaseHostingUrl || (cfg ? ('https://' + cfg.projectId + '.web.app') : '')).trim());
  const locVer = sys.localVersion || { version: '4.0.0', build: '', changes: [] };
  const chk = sys.webVersionCheck || null;
  const webVerLabel = chk?.web?.version
    ? (/^\d/.test(chk.web.version) ? 'v' + chk.web.version : chk.web.version)
    : (chk?.status === 'error' ? 'تعذر الاتصال' : 'لم يُفحص بعد');
  const isUpToDate = chk?.status === 'up_to_date';
  const isOutdated = chk?.status === 'outdated';
  const statusBadge = isUpToDate
    ? '<span class="ver-badge-ok">محدّث ومطابق ✓</span>'
    : isOutdated
      ? '<span class="ver-badge-old">يحتاج تحديث على الويب ⚠️</span>'
      : '<span class="quiet" style="font-size:.82rem">' + esc(chk?.error || 'اضغط فحص الإصدار') + '</span>';
  const autoDeployOn = s.autoDeployWeb !== false;

  let magicLink = '';
  if (!isFriend && hostUrl && cfg) {
    try {
      const b64 = btoa(JSON.stringify(cfg));
      magicLink = hostUrl.replace(/\/+$/, '') + '/#cfg=' + encodeURIComponent(b64);
    } catch {}
  }

  const ownerDeployPanel = isFriend ? '' : (
    '<div class="panel secondary">' +
    '<div class="between"><strong>مقارنة الإصدار والنشر المباشر على الويب</strong>' + statusBadge + '</div>' +
    '<div class="ver-grid">' +
    '<div class="ver-box"><small>إصدار الكمبيوتر (الجهاز)</small><strong dir="ltr">v' + esc(locVer.version) + '</strong><small dir="ltr">' + esc(locVer.build || '') + '</small></div>' +
    '<div class="ver-box"><small>إصدار الويب / الموبايل</small><strong dir="ltr">' + esc(webVerLabel) + '</strong><small dir="ltr">' + esc(chk?.web?.build || (hostUrl ? hostUrl.replace(/^https?:\/\//, '') : '')) + '</small></div>' +
    '</div>' +
    (isOutdated && (locVer.changes || []).length
      ? '<div><strong style="font-size:.83rem">الجديد الموجود على الكمبيوتر ولم يُرفع للموبايل بعد:</strong><ul class="ver-changes">' +
        locVer.changes.map((c) => '<li>' + esc(c) + '</li>').join('') + '</ul></div>'
      : (isUpToDate ? '<p class="good" style="font-size:.83rem">الكمبيوتر وموقع الموبايل (' + esc(hostUrl) + ') يعملان على نفس الإصدار تماماً ✓</p>' : '')) +
    '<div class="setting-row"><div><strong>رفع تلقائي للويب عند تحديث الكمبيوتر</strong><small>يرفع التحديث تلقائياً بمجرد توفر جلسة جوجل النشطة</small></div>' +
    btn('toggleAutoDeployWeb', autoDeployOn ? 'مفعّل' : 'متوقف', '', 'control pill-toggle ' + (autoDeployOn ? 'on' : '')) + '</div>' +
    (s.lastWebDeployAt ? '<p class="quiet" style="font-size:.8rem">آخر نشر على الويب: ' + new Date(s.lastWebDeployAt).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) + '</p>' : '') +
    '<div class="actions">' +
    (cfg ? btn('deployWebNow', isOutdated ? 'نشر التحديث على الويب الآن (ثانيتين)' : 'إعادة نشر نسخة الويب الآن', 'bolt', isOutdated ? 'primary' : 'control') : '') +
    btn('checkWebVersion', 'فحص الإصدار الآن', 'reset', 'control') +
    '</div></div>'
  );

  show(
    'cloud',
    'تطبيق الموبايل والمزامنة السحابية',
    ownerDeployPanel +

    '<div class="panel secondary">' +
    '<div class="between"><strong>' + (isFriend ? 'حسابك السحابي (Google)' : 'حالة الربط مع Firebase (جوجل)') + '</strong><span class="' + (connected ? 'good' : 'quiet') + '" style="font-size:.84rem">' +
    (connected ? 'متصل ✓ (' + esc(s.firebaseEmail || 'Google') + ')' : 'غير مربوط بعد') + '</span></div>' +
    (isFriend ? '<p class="quiet" style="font-size:.82rem;line-height:1.55">بياناتك معزولة تماماً داخل حساب جوجل الخاص بك — لا يحتاج أي إعداد قاعدة بيانات.</p>' : '') +
    (s.lastCloudSyncAt ? '<p class="quiet" style="font-size:.82rem">آخر مزامنة للبيانات: ' + new Date(s.lastCloudSyncAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) + '</p>' : '') +
    (s.lastCloudSyncError ? '<p class="warn" style="font-size:.82rem">' + esc(s.lastCloudSyncError) + '</p>' : '') +
    '<div class="actions">' +
    (cfg
      ? (connected
        ? btn('cloudSyncNow', 'مزامنة البيانات الآن', 'reset', 'primary') + btn('cloudDisconnect', 'فصل الحساب', '', 'control warn')
        : btn('cloudGoogleLogin', 'تسجيل الدخول بحساب جوجل وبدء المزامنة', 'bolt', 'primary'))
      : '<p class="quiet" style="font-size:.84rem">الصق إعدادات Firebase بالأسفل أولاً ثم اضغط تسجيل الدخول بجوجل.</p>') +
    '</div></div>' +

    '<div class="panel secondary">' +
    '<h3>رابط تطبيق الموبايل</h3>' +
    '<p class="quiet" style="font-size:.83rem;line-height:1.6">رابط موبايلك المباشر: ' + (hostUrl ? '<a href="' + esc(hostUrl) + '" target="_blank" rel="noopener noreferrer" dir="ltr" style="color:var(--accent)">' + esc(hostUrl) + '</a>' : 'غير مضبوط') + '. افتحه من كروم على الموبايل وسجّل بنفس حساب جوجل ثم اضغط <b>إضافة إلى الشاشة الرئيسية</b>.</p>' +
    '<div class="actions">' +
    (hostUrl ? btn('copyMagicLink', isFriend ? 'نسخ رابط الموبايل' : 'نسخ رابط الموبايل السريع', 'clip', 'control', magicLink || hostUrl) : '') +
    (!isFriend ? btn('openMobileFolder', 'فتح مجلد تطبيق الموبايل', 'external', 'control') : '') +
    '</div></div>' +

    '<details class="panel"><summary style="cursor:pointer;font-weight:650">' + (isFriend ? 'إعدادات متقدمة (استخدام مشروع Firebase خاص بك)' : 'إعدادات مشروع Firebase (مضبوطة مسبقاً)') + '</summary>' +
    '<form id="desktopFbForm" class="secondary" style="margin-top:12px">' +
    '<textarea name="fbConfigText" dir="ltr" rows="5" placeholder="const firebaseConfig = { apiKey: &quot;...&quot;, authDomain: &quot;...&quot;, projectId: &quot;...&quot; };">' + esc(cfg ? JSON.stringify(cfg, null, 2) : '') + '</textarea>' +
    '<label>رابط موقع الموبايل (Firebase Hosting)<input name="hostingUrl" dir="ltr" type="url" value="' + esc(hostUrl) + '" placeholder="https://masar-c074a.web.app"></label>' +
    '<div class="actions"><button type="submit" class="primary">' + icon('check') + 'حفظ إعدادات السحابة</button>' +
    btn('copyFirestoreRules', 'نسخ قواعد أمان Firestore', 'file') + '</div></form></details>'
  );
}

let pdfImportDraft = { fileId: '', fileName: '', exams: [], tracks: [], filterMode: 'mine', trackFilter: '', hasText: true, engine: '' };

function getVisiblePdfEntries() {
  const d = pdfImportDraft;
  return (d.exams || []).map((ex, idx) => ({ ex, idx })).filter(({ ex }) => {
    if (d.filterMode === 'mine') return Boolean(ex.matchedCourseId);
    if (d.filterMode === 'track' && d.trackFilter) return String(ex.track || '') === d.trackFilter;
    return true;
  });
}

function pdfScheduleDialog() {
  const courses = semesterCourses();
  const d = pdfImportDraft;
  const rows = d.exams || [];
  const mineCount = rows.filter((e) => Boolean(e.matchedCourseId)).length;
  const visibleEntries = getVisiblePdfEntries();
  const selectedCount = rows.filter((e) => e.selected).length;
  const hasAnyRoom = rows.some((e) => Boolean((e.building || '').trim() || (e.room || '').trim()));
  const lastPdf = dbState.system?.lastSchedulePdf || null;
  const sortedTracks = [...(d.tracks || [])].sort((a, b) => {
    const na = Number((String(a).match(/\d+/) || [999])[0]);
    const nb = Number((String(b).match(/\d+/) || [999])[0]);
    return na !== nb ? na - nb : String(a).localeCompare(String(b));
  });

  const uploadBox = '<div class="panel secondary">' +
    '<p class="quiet" style="font-size:.84rem;line-height:1.6">ارفع ملف <strong>جدول الفاينال (PDF)</strong> — مسار يقرأ الجداول العادية والمصفوفية (مثل Term 1 / Term 3) تلقائياً، يطابق موادك، ويستخرج <b>المادة، التاريخ، الساعة، والمبنى/القاعة</b> مع إرفاق الـ PDF للمعاينة.</p>' +
    '<label class="upload-label" style="width:100%;min-height:46px;justify-content:center;font-weight:650">' + icon('file') + (d.fileName ? 'تغيير ملف PDF (' + esc(d.fileName) + ')' : 'اختيار ورفع ملف جدول الامتحانات (PDF)') +
    '<input type="file" id="schedulePdfInput" accept=".pdf,application/pdf"></label>' +
    '<div class="actions" style="flex-wrap:wrap;gap:8px">' +
    (!d.fileName && lastPdf?.fileId
      ? btn('reparseLastSchedulePdf', 'إعادة قراءة آخر ملف مرفوع (' + esc(lastPdf.fileName) + ')', 'reset', 'primary', lastPdf.fileId)
      : '') +
    (d.fileId ? btn('previewLocal', 'معاينة ملف الـ PDF', 'external', 'control', d.fileId) : '') +
    '</div>' +
    (d.engine ? '<div class="quiet" style="font-size:.78rem">تم التحليل عبر: <b>' + esc(d.engine) + '</b>' + (d.fileName ? ' · الملف: ' + esc(d.fileName) : '') + '</div>' : '') +
    '</div>';

  const filterBar = rows.length
    ? '<div class="quick-filters-row" style="flex-wrap:wrap;gap:6px">' +
      (mineCount > 0 ? '<button type="button" class="control ' + (d.filterMode === 'mine' ? 'on' : '') + '" data-act="pdfFilterMine">موادي فقط (' + mineCount + ')</button>' : '') +
      sortedTracks.slice(0, 6).map((tr) => {
        const cnt = rows.filter((e) => String(e.track || '') === tr).length;
        const active = d.filterMode === 'track' && d.trackFilter === tr;
        return '<button type="button" class="control ' + (active ? 'on' : '') + '" data-act="pdfFilterTrack" data-v="' + esc(tr) + '">' + esc(tr) + ' (' + cnt + ')</button>';
      }).join('') +
      '<button type="button" class="control ' + (d.filterMode === 'all' ? 'on' : '') + '" data-act="pdfFilterAll">كل الجدول (' + rows.length + ')</button>' +
      '</div>'
    : '';

  const noRoomsNote = rows.length && !hasAnyRoom
    ? '<div class="quiet" style="font-size:.8rem;background:rgba(134,173,255,.08);border:1px solid rgba(134,173,255,.22);border-radius:10px;padding:8px 12px;line-height:1.55">ملاحظة: هذا الجدول المبدئي لا يحتوي على أرقام المباني أو القاعات — يمكنك تركها فارغة أو إضافتها لاحقاً، وعند نزول جدول القاعات النهائي أعد رفعه وسيتم تحديث القاعات تلقائياً بدون تكرار.</div>'
    : '';

  const bodyHTML = rows.length
    ? '<form id="importPdfExamsForm" class="secondary">' +
      '<div class="between" style="flex-wrap:wrap;gap:8px">' +
      '<span style="font-size:.86rem">تم استخراج <strong>' + rows.length + '</strong> امتحان (المختار: <b>' + selectedCount + '</b> · المعروض: <b>' + visibleEntries.length + '</b>)</span>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      btn('pdfSelectAll', 'تحديد/إلغاء المعروض', '', 'link') +
      btn('pdfAddRow', '+ صف يدوي', '', 'link') +
      '</div></div>' +
      filterBar +
      noRoomsNote +
      '<div class="actions"><button type="submit" class="primary">' + icon('check') + 'إضافة الامتحانات المحددة للجدول (' + selectedCount + ') وتفعيل التنبيهات</button></div>' +
      '<div class="secondary" id="pdfExamsList">' +
      (visibleEntries.length
        ? visibleEntries.map(({ ex, idx }) =>
          '<div class="pdf-exam-row" data-pdf-idx="' + idx + '">' +
          '<div class="between" style="flex-wrap:wrap;gap:6px"><label style="display:flex;align-items:center;gap:8px;font-weight:650;font-size:.86rem;cursor:pointer">' +
          '<input type="checkbox" class="px-sel" ' + (ex.selected ? 'checked' : '') + ' style="width:18px;height:18px;accent-color:var(--brand)">' +
          '<span>' + esc(ex.courseName || ex.title || 'امتحان') + (ex.courseCode ? ' (' + esc(ex.courseCode) + ')' : '') + '</span></label>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
          (ex.track ? '<span class="quiet" style="font-size:.72rem;border:1px solid var(--line);border-radius:999px;padding:2px 8px">' + esc(ex.track) + '</span>' : '') +
          (ex.matchedCourseId ? '<span class="ver-badge-ok" style="font-size:.72rem">مطابق لمادتك ✓</span>' : '') +
          ib('pdfDelRow', 'trash', 'حذف الصف', String(idx)) + '</div></div>' +
          '<div class="pdf-exam-grid">' +
          '<label>عنوان الامتحان<input class="px-title" dir="auto" value="' + esc(ex.title || '') + '"></label>' +
          '<label>المادة<select class="px-crs"><option value="">— عام —</option>' +
          courses.map((c) => '<option value="' + esc(c.id) + '" ' + (ex.matchedCourseId === c.id ? 'selected' : '') + '>' + esc(c.name) + '</option>').join('') +
          '</select></label>' +
          '<label>التاريخ<input class="px-date" type="date" value="' + esc(ex.date || '') + '"></label>' +
          '<label>من الساعة<input class="px-start" dir="ltr" type="time" value="' + esc(ex.startTime || '09:00') + '"></label>' +
          '<label>إلى الساعة<input class="px-end" dir="ltr" type="time" value="' + esc(ex.endTime || '') + '"></label>' +
          '<label>المبنى<input class="px-bldg" dir="auto" value="' + esc(ex.building || '') + '" placeholder="مثال: Building A"></label>' +
          '<label>القاعة / المدرج<input class="px-room" dir="auto" value="' + esc(ex.room || '') + '" placeholder="مثال: Hall 3"></label>' +
          '</div></div>'
        ).join('')
        : '<div class="panel"><p class="quiet" style="font-size:.86rem">لا توجد امتحانات ضمن هذا الفلتر — اضغط «كل الجدول» أو اختر فرقة أخرى.</p></div>') +
      '</div>' +
      (visibleEntries.length > 3 ? '<div class="actions"><button type="submit" class="primary">' + icon('check') + 'إضافة الامتحانات المحددة للجدول (' + selectedCount + ') وتفعيل التنبيهات</button></div>' : '') +
      '</form>'
    : (d.fileName
      ? '<div class="panel secondary"><p class="quiet" style="font-size:.86rem">' +
        (!d.hasText
          ? 'هذا الملف يبدو مصوراً (Scan بدون نص قابل للقراءة). يمكنك إضافة Gemini API Key في الإعدادات ليقرأ الصور تلقائياً، أو أضف الامتحانات بالأسفل مع إرفاق الـ PDF:'
          : 'لم يتم العثور على صفوف واضحة تلقائياً — يمكنك إضافة الصفوف يدوياً أو تعديلها:') +
        '</p>' + btn('pdfAddRow', '+ إضافة امتحان يدوي مع إرفاق الـ PDF', 'plus', 'control') + '</div>'
      : '');

  show('pdfSchedule', 'استيراد جدول الفاينال من PDF', uploadBox + bodyHTML);
  dlg.className = 'preview-modal';
}

function readPdfDraftFromDOM() {
  $$('#pdfExamsList .pdf-exam-row').forEach((row) => {
    const idx = Number(row.dataset.pdfIdx);
    const ex = pdfImportDraft.exams[idx];
    if (!ex) return;
    ex.selected = row.querySelector('.px-sel')?.checked !== false;
    ex.title = row.querySelector('.px-title')?.value?.trim() || ex.title;
    ex.matchedCourseId = row.querySelector('.px-crs')?.value || '';
    ex.date = row.querySelector('.px-date')?.value || '';
    ex.startTime = row.querySelector('.px-start')?.value || '09:00';
    ex.endTime = row.querySelector('.px-end')?.value || '';
    ex.building = row.querySelector('.px-bldg')?.value?.trim() || '';
    ex.room = row.querySelector('.px-room')?.value?.trim() || '';
  });
}

let draftReminderRules = null;

function reminderRulesDialog(useDraft = false) {
  if (!useDraft || !draftReminderRules) {
    draftReminderRules = JSON.parse(JSON.stringify(getReminderRules()));
  }
  const r = draftReminderRules;
  const hourChoices = [
    [48, 'كل يومين (48 س)'],
    [24, 'مرة كل يوم (24 س)'],
    [12, 'مرتين يومياً (كل 12 س)'],
    [8, '3 مرات يومياً (كل 8 س)'],
    [6, 'كل 6 ساعات'],
    [4, 'كل 4 ساعات'],
    [3, 'كل 3 ساعات'],
    [2, 'كل ساعتين'],
    [1, 'كل ساعة']
  ];
  const finalChoices = [
    [180, 'قبل 3 ساعات'],
    [60, 'قبل ساعة'],
    [30, 'قبل 30 دقيقة'],
    [15, 'قبل 15 دقيقة'],
    [0, 'عند الموعد بالظبط']
  ];

  show(
    'reminderRules',
    'تخصيص جدول التنبيهات',
    '<div class="rule-summary"><strong>ملخص جدولك الحالي:</strong><br>' + esc(summarizeReminderRules(r)) + '</div>' +
    '<form id="reminderRulesForm" class="secondary">' +
    '<div class="setting-row"><div><strong>تفعيل التنبيهات المجدولة</strong><small>تُطبّق تلقائياً على الكمبيوتر والموبايل وتليجرام</small></div>' +
    '<input type="checkbox" id="rulesMasterToggle" ' + (r.enabled ? 'checked' : '') + ' style="width:20px;height:20px;accent-color:var(--good)"></div>' +
    '<div class="between"><h3>مراحل التذكير قبل الموعد</h3>' + btn('addRuleStage', '+ مرحلة جديدة', '', 'link') + '</div>' +
    '<div class="secondary" id="ruleStagesList">' +
    (r.stages || []).map((st, idx) =>
      '<div class="rule-row" data-stage-idx="' + idx + '">' +
      '<input type="checkbox" class="st-en" ' + (st.enabled ? 'checked' : '') + ' title="تفعيل المرحلة">' +
      '<label>قبل الموعد بـ (أيام)<input type="number" class="st-days" min="1" max="30" step="1" value="' + esc(st.withinDays) + '"></label>' +
      '<label>التكرار<select class="st-hrs">' +
      hourChoices.map(([val, lbl]) => '<option value="' + val + '" ' + (Number(st.everyHours) === val ? 'selected' : '') + '>' + lbl + '</option>').join('') +
      '</select></label>' +
      ib('delRuleStage', 'trash', 'حذف المرحلة', String(idx)) +
      '</div>'
    ).join('') +
    '</div>' +
    '<div class="secondary"><h3>التنبيه العاجل قبل التسليم/الامتحان</h3><div class="quick-filters-row">' +
    finalChoices.map(([m, lbl]) => {
      const on = (r.finalMinutes || []).includes(m);
      return '<button type="button" class="control ' + (on ? 'on' : '') + '" data-act="toggleFinalMin" data-v="' + m + '">' + lbl + '</button>';
    }).join('') +
    '</div></div>' +
    '<div class="actions"><button type="submit" class="primary">' + icon('check') + 'حفظ جدول التنبيهات</button>' +
    btn('resetRuleStages', 'استعادة الافتراضي', 'reset') + '</div></form>'
  );
}

function readDraftRulesFromDOM() {
  if (!draftReminderRules) draftReminderRules = JSON.parse(JSON.stringify(getReminderRules()));
  const master = $('#rulesMasterToggle');
  if (master) draftReminderRules.enabled = master.checked;
  const rows = $$('#ruleStagesList .rule-row');
  if (rows.length) {
    draftReminderRules.stages = rows.map((row, idx) => {
      const en = row.querySelector('.st-en')?.checked !== false;
      const daysVal = Math.max(1, Math.min(30, Number(row.querySelector('.st-days')?.value || 1)));
      const hrsVal = Math.max(1, Math.min(168, Number(row.querySelector('.st-hrs')?.value || 24)));
      const lbl = daysVal === 1 ? 'في نفس اليوم (آخر 24 ساعة)' : ('قبل الموعد بـ ' + daysVal + ' يوم');
      return { id: draftReminderRules.stages[idx]?.id || ('st_' + Date.now() + '_' + idx), label: lbl, withinDays: daysVal, everyHours: hrsVal, enabled: en };
    });
  }
  return draftReminderRules;
}

let settingsTab = 'account';
const SETTINGS_CATEGORIES = [
  ['account', 'حسابي', 'bolt'],
  ['appearance', 'المظهر والمواد', 'courses'],
  ['alerts', 'التنبيهات والبيانات', 'bell']
];

function settingsDialog(tabOverride) {
  if (tabOverride) {
    const mapped = tabOverride === 'data' ? 'alerts'
      : (tabOverride === 'sync' || tabOverride === 'health' ? 'account' : tabOverride);
    if (SETTINGS_CATEGORIES.some(([id]) => id === mapped)) {
      settingsTab = mapped;
    }
  }
  if (!SETTINGS_CATEGORIES.some(([id]) => id === settingsTab)) settingsTab = 'account';

  const s = dbState.settings;
  const sys = dbState.system || {};
  const isFriend = Boolean(sys.isFriendDistribution);
  const isLight = s.theme === 'light';
  const sem = activeSemester();
  const hasFbCfg = Boolean(s.firebaseConfig?.projectId);
  const fbEmail = String(s.firebaseEmail || '').trim();

  const tabsHtml =
    '<div class="settings-cats" role="tablist" aria-label="أقسام الإعدادات">' +
    SETTINGS_CATEGORIES.map(([id, label, ic]) =>
      '<button type="button" role="tab" id="stab-' + id + '" aria-controls="spane-' + id + '" aria-selected="' + (settingsTab === id) + '" tabindex="' + (settingsTab === id ? '0' : '-1') + '" class="settings-cat' + (settingsTab === id ? ' active' : '') + '" data-act="setSettingsTab" data-v="' + id + '">' +
      icon(ic) + '<span>' + label + '</span></button>'
    ).join('') +
    '</div>';

  let paneHtml = '';
  if (settingsTab === 'account') {
    const connBadge = s.cloudConnected
      ? '<span class="settings-badge is-good">متصل ✓' + (fbEmail ? ' · <bdi dir="ltr">' + esc(fbEmail) + '</bdi>' : '') + '</span>'
      : '<span class="settings-badge">العمل على هذا الجهاز</span>';

    const accountPanel =
      '<div class="panel secondary">' +
      '<div class="settings-card-head"><strong>حساب Google والمزامنة</strong>' + connBadge + '</div>' +
      '<p class="settings-card-desc">' + esc(sem?.name || 'الفصل الدراسي الحالي') + ' — سجّل دخولك لمزامنة جدولك وموادك مع الموبايل واختر موادك من الكتالوج العام.</p>' +
      '<div class="actions">' +
      (s.cloudConnected
        ? btn('cloudSyncNow', 'مزامنة السحابة الآن', 'sync', 'primary') +
          btn('cloudGoogleLogin', 'تغيير حساب Google', 'bolt', 'control')
        : btn(hasFbCfg ? 'cloudGoogleLogin' : 'cloudSync', 'تسجيل الدخول بحساب Google', 'bolt', 'primary')) +
      btn('openCatalogPicker', 'كتالوج المواد (اختيار موادي ومواعيدي)', 'books', 'control') +
      (isFriend ? btn('cloudSync', 'رابط الموبايل وحالة المزامنة', 'bolt', 'control') : '') +
      '</div></div>';

    const studentProfilePanel =
      '<div class="panel secondary">' +
      '<div class="settings-card-head"><strong>بياناتي الجامعية (لعرض الدرجات)</strong>' +
      '<span class="settings-badge ' + (s.studentProfile?.universityId ? 'is-good' : '') + '">' + (s.studentProfile?.universityId ? esc(s.studentProfile.universityId) : 'لم يُضبط بعد') + '</span></div>' +
      '<p class="settings-card-desc">' + (s.studentProfile?.universityId
        ? ('الاسم: ' + esc(s.studentProfile.fullName || '—') + ' · الرقم الجامعي: <bdi dir="ltr">' + esc(s.studentProfile.universityId) + '</bdi>')
        : 'أدخل اسمك ورقمك الجامعي لتظهر درجاتك الرسمية الخاصة بك فقط بخصوصية تامة.') + '</p>' +
      '<div class="actions">' + btn('editStudentProfile', s.studentProfile?.universityId ? 'تعديل الاسم / الرقم الجامعي' : 'إدخال الرقم الجامعي', 'grades', 'control') + '</div></div>';

    const adminShortcutPanel = !isFriend
      ? '<div class="panel secondary settings-admin-card">' +
        '<div class="settings-card-head"><strong>لوحة الإدارة وإعدادات الأدمن</strong><span class="settings-badge is-accent">وضع محمي</span></div>' +
        '<p class="settings-card-desc">جميع إعدادات الإدارة — التوزيع للأصدقاء، السحب التلقائي ومكتبة الـ PDF، Gemini وتليجرام، صحة النظام، والنسخ الاحتياطي — مجمّعة الآن بالكامل داخل لوحة الإدارة المتكاملة.</p>' +
        '<div class="actions">' +
        btn('openAdminStudio', 'فتح لوحة الإدارة المتكاملة', 'gear', 'primary') +
        btn('openAdminSettings', 'إعدادات الأدمن مباشرة', 'adjust', 'control') +
        '</div></div>'
      : '';

    paneHtml = accountPanel + studentProfilePanel + adminShortcutPanel;
  } else if (settingsTab === 'appearance') {
    paneHtml =
      '<div class="panel secondary">' +
      '<div class="settings-card-head"><h3 class="settings-section-head">الفصول الدراسية والمواد</h3></div>' +
      '<p class="settings-card-desc">بدّل بين الفصول الدراسية، عدّل موادك الشخصية، أو راجع إحصائيات إنجازك في الفصل.</p>' +
      '<div class="actions">' +
      btn('semesters', 'تبديل وإدارة الفصول', 'calendar', 'primary') +
      btn('courses', 'إدارة المواد الدراسية', 'courses', 'control') +
      btn('overviewStats', 'إحصائيات الفصل', 'chart', 'control') +
      '</div></div>' +

      '<div class="panel secondary">' +
      '<div class="settings-card-head"><h3 class="settings-section-head">المظهر وتخصيص الواجهة</h3></div>' +
      '<div class="actions">' +
      btn('theme', 'داكن', !isLight ? 'check' : '', !isLight ? 'primary' : 'control', 'dark') +
      btn('theme', 'فاتح', isLight ? 'check' : '', isLight ? 'primary' : 'control', 'light') +
      btn('appearance', 'تخصيص الخلفية وملخص اليوم', 'adjust', 'control') +
      '</div></div>' +

      '<div class="panel secondary">' +
      '<div class="settings-card-head"><h3 class="settings-section-head">كثافة العرض</h3></div>' +
      '<div class="actions">' +
      btn('density', 'مريحة', !compact ? 'check' : '', !compact ? 'primary' : 'control', '0') +
      btn('density', 'مضغوطة', compact ? 'check' : '', compact ? 'primary' : 'control', '1') +
      '</div></div>';
  } else {
    paneHtml =
      '<div class="panel secondary">' +
      '<div class="settings-card-head"><h3 class="settings-section-head">تنبيهات المذاكرة والتشغيل</h3></div>' +
      '<div class="setting-row"><div><strong>إشعارات النظام في الخلفية</strong><small>تعمل حتى عند تصغير أو إغلاق النافذة</small></div>' +
      btn('toggleSetting', s.desktopNotificationsEnabled ? 'مفعّلة' : 'متوقفة', '', 'control pill-toggle ' + (s.desktopNotificationsEnabled ? 'on' : ''), 'desktopNotificationsEnabled') + '</div>' +
      '<div class="setting-row"><div><strong>صوت التنبيه داخل البرنامج</strong><small>نغمة خفيفة عند التذكير وانتهاء التركيز</small></div>' +
      btn('toggleSetting', s.soundEnabled ? 'مفعّل' : 'صامت', '', 'control pill-toggle ' + (s.soundEnabled ? 'on' : ''), 'soundEnabled') + '</div>' +
      '<div class="setting-row"><div><strong>تشغيل تلقائي مع الجهاز</strong><small>يبدأ مسار في الخلفية تلقائياً عند فتح النظام</small></div>' +
      btn('toggleStartup', sys.startupEnabled ? 'مفعّل' : 'إيقاف', '', 'control pill-toggle ' + (sys.startupEnabled ? 'on' : '')) + '</div>' +
      '<div class="setting-row"><div><strong>جدول تكرار التنبيهات المخصص</strong><small>' + esc(summarizeReminderRules(getReminderRules())) + '</small></div>' +
      btn('reminderRules', 'تخصيص', 'clock', 'control pill-toggle on') + '</div>' +
      '<div class="actions">' + btn('testAlert', 'اختبار تنبيه الآن', 'bell', 'control') + btn('createShortcut', 'اختصار على سطح المكتب', 'plus', 'control') + '</div>' +
      '</div>' +

      '<div class="panel secondary">' +
      '<div class="settings-card-head"><h3 class="settings-section-head">تصدير ونسخ بياناتي الشخصية</h3></div>' +
      '<p class="settings-card-desc">صدّر مواعيدك لملف تقويم (.ics) أو احتفظ بنسخة شخصية (JSON) من جدولك ومهامك.</p>' +
      '<div class="actions">' +
      btn('export', 'تصدير التقويم .ics', 'download', 'control') +
      btn('backupExport', 'نسخة احتياطية JSON', 'file', 'control') +
      '</div>' +
      '<label class="upload-label" style="width:100%;min-height:42px;justify-content:center">' + icon('reset') + 'استعادة نسخة احتياطية (.json)<input type="file" id="backupImportInput" accept=".json"></label>' +
      '</div>';
  }

  show('setting', 'الإعدادات', tabsHtml + '<div class="settings-pane" id="spane-' + settingsTab + '" role="tabpanel" aria-labelledby="stab-' + settingsTab + '" tabindex="0">' + paneHtml + '</div>');
  dlg.className = 'settings-dlg';
  if (tabOverride) $('#stab-' + settingsTab)?.focus({ preventScroll: true });
}

// =========================================================
// ACTION ROUTER
// =========================================================
function go() {
  close();
  screen = 'agenda';
  folded.clear();
  render(true);
}

async function action(a, v) {
  const t = byId(v);
  switch (a) {
    case 'home':
    case 'agenda':
      clearAll();
      selectedDay = '';
      month = mon();
      tabState = 'active';
      go();
      break;
    case 'calendar':
      close();
      clearAll();
      tabState = 'active';
      screen = 'agenda';
      plannerView = 'month';
      selectedDay = '';
      month = mon();
      render(true);
      break;
    case 'plannerView':
      plannerView = ['list', 'cards', 'timeline', 'week', 'month', 'board'].includes(v) ? v : 'list';
      try { localStorage.setItem('msr.plannerView', plannerView); } catch {}
      if (plannerView === 'board') viewMode = 'board';
      else if (plannerView === 'list' || plannerView === 'cards') viewMode = 'list';
      screen = 'agenda';
      render();
      break;
    case 'mtpPrev':
      if (window.MasarTimelinePlanner) window.MasarTimelinePlanner.move(-1);
      render();
      break;
    case 'mtpNext':
      if (window.MasarTimelinePlanner) window.MasarTimelinePlanner.move(1);
      render();
      break;
    case 'mtpToday':
      if (window.MasarTimelinePlanner) window.MasarTimelinePlanner.goToday();
      render();
      break;
    case 'mtpDay':
      selectedDay = v || today();
      chosen = selectedDay === today() ? '' : selectedDay;
      month = mon(selectedDay);
      plannerView = 'list';
      render();
      break;
    case 'mtpAllExams':
      if (typeof allDueDrawer === 'function') allDueDrawer('exams');
      else { plannerView = 'list'; render(); }
      break;
    case 'plannerDay':
      selectedDay = v || today();
      chosen = selectedDay === today() ? '' : selectedDay;
      month = mon(selectedDay);
      showDone = false;
      render();
      break;
    case 'plannerMove': {
      const step = Number(v) || 1;
      const C = window.MasarUiCore;
      const cur = activeDayKey();
      if (plannerView === 'month') {
        const dt = C.parseDayKey(cur) || new Date();
        const nextD = new Date(dt.getFullYear(), dt.getMonth() + step, 1, 12);
        selectedDay = C.dateKeyFromDate(nextD);
      } else {
        selectedDay = C.addDays(cur, step * 7);
      }
      chosen = selectedDay === today() ? '' : selectedDay;
      month = mon(selectedDay);
      showDone = false;
      render();
      break;
    }
    case 'plannerToday':
      selectedDay = '';
      chosen = '';
      month = mon();
      showDone = false;
      render();
      break;
    case 'toggleShowDone':
      showDone = !showDone;
      render();
      break;
    case 'listMode':
      saveUiPrefs({ listMode: uiPrefs.listMode === 'timeline' ? 'day' : 'timeline' });
      render();
      break;
    case 'allDue':
      allDueDrawer(v || 'all');
      break;
    case 'courseDrawer':
      courseDrawer(v);
      break;
    case 'courseJump': {
      const rows = window.MasarUiCore.getCourseProgressList(semesterCourses(), semesterTasks());
      const entry = rows.find((r) => r.courseId === String(v));
      courseFilter = String(v || '');
      if (entry && entry.remaining.length && taskLocalParts(entry.remaining[0]).hasDate) {
        selectedDay = taskLocalParts(entry.remaining[0]).day;
        chosen = selectedDay;
      }
      plannerView = 'list';
      showDone = true;
      screen = 'agenda';
      close();
      render(true);
      break;
    }
    case 'appearance':
      appearanceDrawer();
      break;
    case 'setBg':
      saveUiPrefs({ bg: v || 'glow' });
      nav();
      appearanceDrawer();
      break;
    case 'triggerPhotoUpload':
      $('#appearancePhotoInput')?.click();
      break;
    case 'setDensity':
      saveUiPrefs({ density: v || 'normal' });
      nav();
      appearanceDrawer();
      break;
    case 'classicLayout':
      saveUiPrefs({ ...window.MasarUiCore.CLASSIC_UI_PREFS });
      render();
      appearanceDrawer();
      break;
    case 'restoreUiPrefs':
      saveUiPrefs({ ...window.MasarUiCore.DEFAULT_UI_PREFS });
      render();
      appearanceDrawer();
      break;
    case 'plannerTools':
      plannerToolsDialog();
      break;
    case 'profileMenu':
      profileMenuDialog();
      break;
    case 'openCatalogPicker':
      close();
      window.MasarCatalog?.open?.('picker');
      break;
    case 'openAdminStudio':
      if (dbState.system?.isFriendDistribution) break;
      close();
      window.MasarAdminStudio?.open?.();
      break;
    case 'overviewStats':
      overviewStatsDialog();
      break;
    case 'study':
      if (screen !== 'study') {
        studyState.returnScreen = screen;
        studyState.returnScroll = window.scrollY || 0;
      }
      close();
      screen = 'study';
      render(true);
      break;
    case 'openStudy': {
      const st = byId(v);
      if (screen !== 'study') {
        studyState.returnScreen = screen;
        studyState.returnScroll = window.scrollY || 0;
      }
      studyState.taskId = st ? st.id : '';
      studyState.courseId = st ? (st.courseId || '') : '';
      studyState.attId = st?.attachments?.[0]?.id || '';
      studyState.localFileId = st?.attachments?.[0]?.localFileId || '';
      studyState.attUrl = '';
      studyState.attName = st?.attachments?.[0]?.name || st?.title || '';
      studyState.noteStatus = '';
      studyState.noteError = '';
      close();
      screen = 'study';
      render(true);
      break;
    }
    case 'openStudyCourse': {
      if (screen !== 'study') {
        studyState.returnScreen = screen;
        studyState.returnScroll = window.scrollY || 0;
      }
      studyState.taskId = '';
      studyState.courseId = String(v || '');
      studyState.attId = '';
      studyState.localFileId = '';
      studyState.attUrl = '';
      studyState.attName = courseById(v)?.name || '';
      studyState.noteStatus = '';
      studyState.noteError = '';
      close();
      screen = 'study';
      render(true);
      break;
    }
    case 'exitStudy': {
      const back = studyState.returnScreen || 'agenda';
      const sc = studyState.returnScroll || 0;
      screen = back === 'study' ? 'agenda' : back;
      render();
      requestAnimationFrame(() => window.scrollTo({ top: sc }));
      break;
    }
    case 'toggleStudyDim':
      studyState.dim = !studyState.dim;
      render();
      break;
    case 'pickStudyAtt': {
      const [tid, aid] = String(v || '').split('|');
      const st = byId(tid);
      const att = st?.attachments?.find((a) => a.id === aid);
      if (att) {
        studyState.taskId = tid;
        studyState.attId = att.id;
        studyState.localFileId = att.localFileId || '';
        studyState.attUrl = att.originalUrl || '';
        studyState.attName = att.name || '';
        render();
      }
      break;
    }
    case 'retryStudyNote': {
      const ta = $('#studyNotesInput');
      if (ta) scheduleStudyNoteSave(ta.dataset.noteKey, ta.dataset.courseId, ta.dataset.docKey, ta.value);
      break;
    }
    case 'island':
      islandDialog();
      break;
    case 'timerOptions':
      timerOptionsDialog();
      break;
    case 'setFocusDur':
      timerPresetMins = window.MasarUiCore.normalizeDuration(v);
      dbState.settings.focusDuration = timerPresetMins;
      api('/api/settings', 'POST', { focusDuration: timerPresetMins }).catch(() => {});
      await setSession(null);
      close();
      render();
      break;
    case 'setFocusMode':
      focusMode = v === 'stopwatch' ? 'stopwatch' : 'timer';
      try { localStorage.setItem('msr.desktop.focusMode', focusMode); } catch {}
      nav();
      render();
      if (popup === 'island') islandDialog();
      break;
    case 'toggleStopwatch': {
      if (stopwatchSession.startedAt) {
        stopwatchSession.elapsedMs = Math.max(0, Number(stopwatchSession.elapsedMs) || 0) + Math.max(0, Date.now() - stopwatchSession.startedAt);
        stopwatchSession.startedAt = null;
      } else {
        stopwatchSession.startedAt = Date.now();
        stopwatchSession.taskId = stopwatchSession.taskId || studyState.taskId || '';
        stopwatchSession.courseId = stopwatchSession.courseId || studyState.courseId || '';
      }
      saveStopwatchState();
      nav();
      render();
      if (popup === 'island') islandDialog();
      break;
    }
    case 'resetStopwatch':
      stopwatchSession = { startedAt: null, elapsedMs: 0, taskId: '', courseId: '' };
      saveStopwatchState();
      nav();
      render();
      if (popup === 'island') islandDialog();
      break;
    case 'finishStopwatch': {
      const elapsedSec = stopwatchElapsedSec();
      if (elapsedSec < 1) {
        toast('ابدأ ساعة الإيقاف أولاً لتسجيل الجلسة');
        break;
      }
      const doc = getCurrentStudyDoc();
      logCompletedStudySession('stopwatch', elapsedSec, {
        taskId: stopwatchSession.taskId || doc.task?.id || '',
        courseId: stopwatchSession.courseId || doc.courseId || '',
        title: doc.name || ''
      });
      stopwatchSession = { startedAt: null, elapsedMs: 0, taskId: '', courseId: '' };
      saveStopwatchState();
      playChime();
      nav();
      render();
      if (popup === 'island') islandDialog();
      toast('تم حفظ جلسة المذاكرة (' + formatStudyDurationArabic(elapsedSec) + ') ✓');
      break;
    }
    case 'toggleFocus': {
      const total = focusSession ? Number(focusSession.total) || timerPresetMins * 60 : timerPresetMins * 60;
      if (focusSession && focusSession.end) {
        await setSession({ ...focusSession, end: null, left: remaining() });
      } else {
        const left = (focusSession && remaining() > 0) ? remaining() : total;
        await setSession({ id: focusSession?.id || studyState.taskId || '', total, left, end: Date.now() + left * 1000 });
      }
      nav();
      render();
      if (popup === 'island') islandDialog();
      break;
    }
    case 'resetFocus':
      await setSession(null);
      nav();
      render();
      if (popup === 'island') islandDialog();
      break;
    case 'taskMenu':
      taskMenuDialog(v);
      break;
    case 'filterCourseMenu':
      filterCourseMenuDialog();
      break;
    case 'setCourseFilter':
      courseFilter = v || '';
      close();
      render();
      break;
    case 'materials':
      close();
      chosen = '';
      typeFilter = '';
      weekOnly = false;
      examsOnly = false;
      screen = 'materials';
      folded.clear();
      render(true);
      break;
    case 'matKind':
      matKindFilter = v || 'all';
      render();
      break;
    case 'matSource':
      matSourceFilter = v || 'all';
      if (matSourceFilter === 'teams') {
        teamsFileType = 'all';
        teamsSearch = '';
      }
      render();
      break;
    case 'teamsCourse':
      teamsCourseId = v || '';
      teamsPath = ['General'];
      teamsFileType = 'all';
      teamsSearch = '';
      render();
      break;
    case 'teamsOpenFolder':
      teamsPath = String(v || '').split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
      if (!teamsPath.length) teamsPath = ['General'];
      teamsFileType = 'all';
      teamsSearch = '';
      render();
      break;
    case 'teamsBreadcrumb': {
      const depthIdx = Math.max(0, parseInt(v, 10) || 0);
      teamsPath = depthIdx === 0 ? [] : teamsPath.slice(0, depthIdx);
      teamsFileType = 'all';
      teamsSearch = '';
      render();
      break;
    }
    case 'teamsUp':
      teamsPath = teamsPath.length > 1 ? teamsPath.slice(0, -1) : ['General'];
      teamsFileType = 'all';
      teamsSearch = '';
      render();
      break;
    case 'teamsFileType':
      teamsFileType = v || 'all';
      render();
      break;
    case 'grades':
      close();
      chosen = '';
      typeFilter = '';
      weekOnly = false;
      examsOnly = false;
      screen = 'grades';
      folded.clear();
      render(true);
      if (window.MasarPersonalGrades && gradesSubTab === 'official') {
        void window.MasarPersonalGrades.refreshFromServer(() => render());
      }
      break;
    case 'gradesSubTab':
      gradesSubTab = v === 'tracker' ? 'tracker' : 'official';
      render(true);
      if (gradesSubTab === 'official' && window.MasarPersonalGrades) {
        void window.MasarPersonalGrades.refreshFromServer(() => render());
      }
      break;
    case 'editStudentProfile':
      close();
      chosen = '';
      typeFilter = '';
      weekOnly = false;
      examsOnly = false;
      screen = 'grades';
      gradesSubTab = 'official';
      if (window.MasarPersonalGrades) {
        window.MasarPersonalGrades.state.showAdmin = false;
        window.MasarPersonalGrades.state.editingProfile = true;
        window.MasarPersonalGrades.state.statusMsg = '';
      }
      render(true);
      break;
    case 'gradeKind':
      gradeKindFilter = v || 'all';
      render();
      break;
    case 'whatsapp':
      close();
      chosen = '';
      typeFilter = '';
      screen = 'whatsapp';
      waAutoScrollPending = true;
      render(true);
      break;
    case 'waGroup':
      if (waViewMode === 'chat') {
        waGroupFilter = v || '';
        waChatSearch = '';
        waChatSearchOpen = false;
        waAutoScrollPending = true;
        if (v) void loadWaGroupChat(v);
        else render(true);
      } else {
        waGroupFilter = waGroupFilter === v ? '' : v;
        render(true);
      }
      break;
    case 'waViewMode':
      waViewMode = v === 'cards' ? 'cards' : 'chat';
      waAutoScrollPending = waViewMode === 'chat';
      render(true);
      break;
    case 'waChatRefresh': {
      const chatMap = dbState.whatsappChats || {};
      const groups = [...new Set([...(dbState.settings.monitoredWhatsAppGroups || []), ...Object.keys(chatMap), ...semesterWhatsApp().map(waGroupName)])].filter(Boolean);
      const activeG = waGroupFilter || groups[0] || '';
      if (activeG) void loadWaGroupChat(activeG);
      else render();
      break;
    }
    case 'waChatToggleSearch':
      waChatSearchOpen = !waChatSearchOpen;
      if (!waChatSearchOpen) waChatSearch = '';
      render();
      if (waChatSearchOpen) setTimeout(() => $('#waChatSearchInput')?.focus(), 20);
      break;
    case 'waChatClearSearch':
      waChatSearch = '';
      waChatSearchOpen = false;
      waAutoScrollPending = true;
      render();
      break;
    case 'waChatScrollBottom':
      window.MasarWhatsAppChat?.scrollToBottom($('#main'), true);
      break;
    case 'waMsgExpand':
      if (waExpandedMsgs.has(v)) waExpandedMsgs.delete(v);
      else waExpandedMsgs.add(v);
      render();
      break;
    case 'waCat':
      waCatFilter = v || 'all';
      render();
      break;
    case 'reviewInbox':
      reviewInboxDialog();
      break;
    case 'approveReview': {
      const card = document.querySelector('.review-card[data-rev-id="' + CSS.escape(v) + '"]');
      const payload = {};
      if (card) {
        const crsSel = card.querySelector('.rv-crs');
        const dateInp = card.querySelector('.rv-date');
        if (crsSel) payload.courseId = crsSel.value;
        if (dateInp) payload.dueAt = dateInp.value ? new Date(dateInp.value + 'T23:59').toISOString() : '';
      }
      try {
        await api('/api/review-inbox/' + encodeURIComponent(v) + '/approve', 'POST', payload);
        await syncFromServer();
        render();
        reviewInboxDialog();
        toast('تم الاعتماد والإضافة للجدول ✓');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'dismissReview':
      try {
        await api('/api/review-inbox/' + encodeURIComponent(v) + '/dismiss', 'POST', {});
        await syncFromServer();
        render();
        reviewInboxDialog();
        toast('تم تجاهل العنصر');
      } catch (err) { toast(err.message); }
      break;
    case 'approveAllReview':
      try {
        const res = await api('/api/review-inbox/approve-all', 'POST', {});
        await syncFromServer();
        close();
        render();
        toast('تم اعتماد ' + (res.approvedCount || 0) + ' عناصر ✓');
      } catch (err) { toast(err.message); }
      break;
    case 'aiReviewInbox':
      try {
        toast('جاري المراجعة الذكية بـ Gemini Flash...');
        const res = await api('/api/review-inbox/ai-review', 'POST', {});
        await syncFromServer();
        render();
        reviewInboxDialog();
        toast('تمت مراجعة ' + (res.reviewedCount || 0) + ' عنصر بـ Gemini Flash ✓');
      } catch (err) { toast(err.message); }
      break;
    case 'aiApplyInbox': {
      const items = Array.isArray(dbState.reviewInbox) ? dbState.reviewInbox : [];
      const approveIds = items.filter((r) => r.aiVerdict === 'keep').map((r) => r.id);
      const dismissIds = items.filter((r) => r.aiVerdict === 'dismiss' || r.aiVerdict === 'duplicate').map((r) => r.id);
      try {
        const res = await api('/api/review-inbox/ai-apply', 'POST', { approveIds, dismissIds });
        await syncFromServer();
        render();
        reviewInboxDialog();
        toast('تم اعتماد ' + (res.approvedCount || 0) + ' وحذف ' + (res.dismissedCount || 0) + ' ✓');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'aiAuditTasks':
      try {
        toast('جاري فحص المواعيد بـ Gemini Flash...');
        const res = await api('/api/ai/audit-tasks', 'POST', {});
        aiAuditDraft = Array.isArray(res.suggestions) ? res.suggestions : [];
        aiAuditTasksDialog();
      } catch (err) { toast(err.message); }
      break;
    case 'aiApplyTaskAudit': {
      const deleteIds = [...dlg.querySelectorAll('.ai-aud-chk:checked')].map((el) => el.dataset.tid).filter(Boolean);
      if (!deleteIds.length) { toast('لم تحدد أي مهمة للحذف'); break; }
      try {
        const res = await api('/api/ai/audit-tasks/apply', 'POST', { deleteIds, updates: [] });
        await syncFromServer();
        close();
        render();
        toast('تم تنظيف ' + (res.deletedCount || 0) + ' مهمة بنجاح ✓');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'localImportGeneral':
      localImportGeneralDialog();
      break;
    case 'runLocalImportZip': {
      const selEl = $('#locImpCourseSel');
      const nameEl = $('#locImpCourseName');
      const zInp = $('#locImpZipFile');
      const resBox = $('#locImpResult');
      const courseId = String(selEl?.value || '').trim();
      const courseName = String(nameEl?.value || '').trim();
      const file = zInp?.files?.[0];
      if (!courseId && !courseName) { toast('اختر مادة أو اكتب اسم مادة جديدة'); break; }
      if (!file) { toast('اختر ملف General.zip أولاً'); break; }
      const totalMb = (file.size / (1024 * 1024)).toFixed(1);
      if (resBox) resBox.textContent = 'تجهيز رفع مجزّأ لملف ' + file.name + ' (' + totalMb + ' MB)...';
      try {
        const jsonHdrs = { 'Content-Type': 'application/json' };
        if (MASAR_SESSION_TOKEN) jsonHdrs['X-Masar-Session'] = MASAR_SESSION_TOKEN;
        const initResp = await fetch('/api/local/import-general-zip/init', {
          method: 'POST',
          headers: jsonHdrs,
          body: JSON.stringify({ courseId, courseName, fileName: file.name, totalSize: file.size }),
        });
        const initData = await initResp.json().catch(() => ({}));
        if (!initResp.ok || !initData.ok || !initData.uploadId) {
          if (resBox) resBox.textContent = initData.error || 'تعذر بدء جلسة رفع الأرشيف';
          break;
        }
        const uploadId = initData.uploadId;
        const chunkSize = Math.max(256 * 1024, Math.min(8 * 1024 * 1024, Number(initData.chunkSize) || (4 * 1024 * 1024)));
        let offset = 0;
        let failedMsg = '';
        while (offset < file.size) {
          const end = Math.min(file.size, offset + chunkSize);
          const slice = file.slice(offset, end);
          let sentOk = false;
          for (let attempt = 0; attempt < 3; attempt++) {
            const binHdrs = { 'Content-Type': 'application/octet-stream' };
            if (MASAR_SESSION_TOKEN) binHdrs['X-Masar-Session'] = MASAR_SESSION_TOKEN;
            const pct = Math.min(99, Math.round((offset / Math.max(1, file.size)) * 100));
            if (resBox) resBox.textContent = 'جاري رفع ' + pct + '% (' + (offset / (1024 * 1024)).toFixed(1) + ' / ' + totalMb + ' MB)...';
            try {
              const cResp = await fetch('/api/local/import-general-zip/chunk?uploadId=' + encodeURIComponent(uploadId) + '&offset=' + offset, { method: 'POST', headers: binHdrs, body: slice });
              const cData = await cResp.json().catch(() => ({}));
              if (cResp.status === 409 && typeof cData.expectedOffset === 'number') { offset = cData.expectedOffset; sentOk = true; break; }
              if (!cResp.ok || !cData.ok) { failedMsg = cData.error || ('HTTP ' + cResp.status); continue; }
              offset = Number(cData.receivedBytes || end);
              sentOk = true;
              break;
            } catch (e) { failedMsg = (e && e.message) || 'انقطع الاتصال أثناء رفع الجزء'; }
          }
          if (!sentOk) break;
        }
        if (offset < file.size) {
          if (resBox) resBox.textContent = 'توقف الرفع عند ' + (offset / (1024 * 1024)).toFixed(1) + ' MB: ' + (failedMsg || 'خطأ في الرفع');
          break;
        }
        if (resBox) resBox.textContent = 'اكتمل الرفع (' + totalMb + ' MB) — جاري فك الضغط وفحص الملفات...';
        const compResp = await fetch('/api/local/import-general-zip/complete', { method: 'POST', headers: jsonHdrs, body: JSON.stringify({ uploadId }) });
        const data = await compResp.json().catch(() => ({}));
        if (!compResp.ok || !data.ok) { if (resBox) resBox.textContent = data.error || 'فشل الاستيراد'; break; }
        await syncFromServer();
        render();
        if (resBox) resBox.textContent = 'تم الحفظ محلياً ✓ — مجلدات: ' + (data.foldersAdded || 0) + ' · ملفات جديدة: ' + (data.filesImported || 0) + ' · مكررة: ' + (data.filesDeduplicated || 0);
        toast('تم استيراد المجلد محلياً ✓');
      } catch (err) { if (resBox) resBox.textContent = err.message; }
      break;
    }
    case 'runLocalImportPath': {
      const selEl = $('#locImpCourseSel');
      const nameEl = $('#locImpCourseName');
      const pInp = $('#locImpLocalPath');
      const resBox = $('#locImpResult');
      const courseId = String(selEl?.value || '').trim();
      const courseName = String(nameEl?.value || '').trim();
      const folderPath = String(pInp?.value || '').trim();
      if (!courseId && !courseName) { toast('اختر مادة أو اكتب اسم مادة جديدة'); break; }
      if (!folderPath) { toast('أدخل مسار المجلد المحلي أولاً'); break; }
      if (resBox) resBox.textContent = 'جاري فحص واستيراد المجلد المحلي...';
      try {
        const data = await api('/api/local/import-general-folder', 'POST', { courseId, courseName, folderPath });
        await syncFromServer();
        render();
        if (resBox) resBox.textContent = 'تم الحفظ محلياً ✓ — مجلدات: ' + (data.foldersAdded || 0) + ' · ملفات جديدة: ' + (data.filesImported || 0) + ' · مكررة: ' + (data.filesDeduplicated || 0);
        toast('تم استيراد المجلد محلياً ✓');
      } catch (err) { if (resBox) resBox.textContent = err.message; }
      break;
    }
    case 'openPdfFolder':
      try {
        await api('/api/pdfs/open-folder', 'POST', {});
        toast('تم فتح مجلد مكتبة الـ PDF');
      } catch (err) { toast(err.message); }
      break;
    case 'rescanPdfFolder':
      try {
        const res = await api('/api/pdfs/rescan-folder', 'POST', {});
        await syncFromServer();
        render();
        toast('تم فحص المجلد: فهرسة ' + (res.indexedCount || 0) + ' ملف جديد' + (res.schedulesQueued ? (' · واكتشاف ' + res.schedulesQueued + ' جدول امتحانات!') : ''));
      } catch (err) { toast(err.message); }
      break;
    case 'clearPdfSearch':
      pdfSearchQuery = '';
      pdfSearchResults = null;
      render();
      break;
    case 'reminderRules':
      reminderRulesDialog(false);
      break;
    case 'addRuleStage':
      readDraftRulesFromDOM();
      draftReminderRules.stages.push({ id: 'st_' + Date.now(), label: 'قبل 3 أيام', withinDays: 3, everyHours: 12, enabled: true });
      reminderRulesDialog(true);
      break;
    case 'delRuleStage':
      readDraftRulesFromDOM();
      draftReminderRules.stages.splice(Number(v), 1);
      reminderRulesDialog(true);
      break;
    case 'toggleFinalMin': {
      readDraftRulesFromDOM();
      const m = Number(v);
      const arr = draftReminderRules.finalMinutes || [];
      draftReminderRules.finalMinutes = arr.includes(m) ? arr.filter((x) => x !== m) : [...arr, m].sort((a, b) => b - a);
      reminderRulesDialog(true);
      break;
    }
    case 'resetRuleStages':
      draftReminderRules = defaultReminderRules();
      reminderRulesDialog(true);
      break;
    case 'retry':
      await boot();
      break;
    case 'pick':
      month = mon(chosen || today());
      show('pick', 'اختر يومًا', cal());
      break;
    case 'prev':
    case 'next':
    case 'now':
      month = a === 'now' ? mon() : new Date(month.getFullYear(), month.getMonth() + (a === 'next' ? 1 : -1), 1, 12);
      if (popup === 'pick') show('pick', 'اختر يومًا', cal());
      else render();
      break;
    case 'day':
      chosen = v === chosen ? '' : v;
      month = mon(v);
      render();
      break;
    case 'courses':
      coursesDialog();
      break;
    case 'course':
      courseFilter = courseFilter === v ? '' : v;
      if (screen === 'materials') {
        teamsCourseId = '';
        teamsPath = ['General'];
        teamsFileType = 'all';
        teamsSearch = '';
        close();
        render(true);
      } else if (screen === 'grades') {
        close();
        render(true);
      } else {
        go();
      }
      break;
    case 'pickColor':
      pickCourseColor = v;
      coursesDialog();
      break;
    case 'pickIcon':
      pickCourseIcon = v;
      coursesDialog();
      break;
    case 'quickCourse': {
      const cname = prompt('أدخل اسم المادة الجديدة:');
      if (!cname || !cname.trim()) return;
      try {
        const res = await api('/api/courses', 'POST', { name: cname.trim() });
        dbState.courses.push(res.course);
        const sel = $('#edit select[name="course"]');
        if (sel) {
          const opt = document.createElement('option');
          opt.value = res.course.id;
          opt.textContent = res.course.name;
          sel.appendChild(opt);
          sel.value = res.course.id;
        }
        aside();
        toast('تمت إضافة المادة');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'delCourse': {
      const cObj = courseById(v);
      if (!cObj) return;
      const linked = semesterTasks().filter((x) => x.courseId === v).length;
      show(
        'confirmCourse',
        'حذف المادة',
        '<p>هل تريد حذف <bdi>' + esc(cObj.name) + '</bdi>؟' +
        (linked ? ' ستنتقل المهام المرتبطة بها (' + linked + ') إلى «عام» بدون حذفها.' : '') + '</p>' +
        '<div class="actions">' + btn('removeCourse', 'حذف المادة', 'trash', 'control warn', v) + btn('courses', 'إلغاء') + '</div>'
      );
      break;
    }
    case 'removeCourse':
      try {
        await api(`/api/courses/${v}/delete`, 'POST', { mode: 'unassign' });
        if (courseFilter === v) courseFilter = '';
        await syncFromServer();
        coursesDialog();
        toast('تم حذف المادة');
      } catch (err) { toast(err.message); }
      break;
    case 'semesters':
      semestersDialog();
      break;
    case 'selectSem':
      try {
        await api('/api/settings', 'POST', { activeSemesterId: v });
        clearAll();
        await syncFromServer();
        close();
        render(true);
        toast('تم تبديل الفصل الدراسي');
      } catch (err) { toast(err.message); }
      break;
    case 'archiveSem':
      try {
        await api(`/api/semesters/${v}/toggle-archive`, 'POST', {});
        await syncFromServer();
        semestersDialog();
      } catch (err) { toast(err.message); }
      break;
    case 'expandLate':
      showAllLate = !showAllLate;
      render();
      break;
    case 'fold':
      folded.has(v) ? folded.delete(v) : folded.add(v);
      $('#main').innerHTML = screen === 'materials' ? materialsView() : screen === 'grades' ? gradesView() : agenda();
      $('[data-act="fold"][data-v="' + CSS.escape(v) + '"]')?.focus({ preventScroll: true });
      break;
    case 'tab':
      tabState = v;
      go();
      $('[data-act="tab"][data-v="' + v + '"]')?.focus({ preventScroll: true });
      break;
    case 'dashboardTab':
      clearAll();
      if (viewMode === 'board') viewMode = 'list';
      tabState = v;
      render();
      $('#main').focus({ preventScroll: true });
      $('#main').scrollIntoView({ block: 'start' });
      break;
    case 'sort':
      show(
        'sort',
        'ترتيب المهام',
        '<div class="choices">' +
        [['time', 'حسب الوقت'], ['subject', 'حسب المادة'], ['reverse', 'الأبعد أولًا']].map(([k, n]) =>
          btn('order', '<span>' + n + '</span>' + (sort === k ? icon('check') : ''), '', 'choice ' + (sort === k ? 'selected' : ''), k)
        ).join('') + '</div>'
      );
      break;
    case 'order':
      sort = v;
      dbState.settings.sort = v;
      api('/api/settings', 'POST', { sort: v }).catch(() => {});
      go();
      break;
    case 'filter':
      filterDialog();
      break;
    case 'toggleWeek':
      search = $('#filter [name="q"]')?.value ?? search;
      weekOnly = !weekOnly;
      filterDialog();
      break;
    case 'toggleExams':
      search = $('#filter [name="q"]')?.value ?? search;
      examsOnly = !examsOnly;
      filterDialog();
      break;
    case 'search':
      searchDialog();
      break;
    case 'clear':
      if (v === 'day') chosen = '';
      else if (v === 'course') courseFilter = '';
      else if (v === 'type') typeFilter = '';
      else if (v === 'search') search = '';
      else if (v === 'weekOnly') weekOnly = false;
      else if (v === 'examsOnly') examsOnly = false;
      else { clearAll(); matKindFilter = 'all'; gradeKindFilter = 'all'; waGroupFilter = ''; waCatFilter = 'all'; }
      if (screen === 'materials' || screen === 'grades' || screen === 'whatsapp') {
        close();
        render(true);
      } else {
        go();
      }
      break;
    case 'alerts': {
      seen = today();
      unreadDesktopAlerts = 0;
      dbState.settings.seenAlertsDate = seen;
      api('/api/settings', 'POST', { seenAlertsDate: seen }).catch(() => {});
      nav();
      const urgentList = semesterTasks().filter((x) => {
        if (isDone(x) || isMaterial(x) || isGrade(x)) return false;
        const p = taskLocalParts(x);
        return p.hasDate && p.day <= today();
      }).sort(byTime);
      show(
        'alerts',
        'المتأخر ومواعيد اليوم',
        '<div class="choices">' + smallTasks(urgentList) + '</div>' +
        '<div class="actions">' + btn('autosync', 'السحب التلقائي (Teams / واتساب)', 'bolt', 'primary') + btn('testAlert', 'اختبار تنبيه الويندوز', 'bell') + '</div>'
      );
      break;
    }
    case 'autosync':
      autoSyncDialog();
      break;
    case 'cloudSync':
      cloudSyncDialog();
      api('/api/cloud/version-check').then((chk) => {
        if (dbState.system) dbState.system.webVersionCheck = chk;
        render();
        if (popup === 'cloud') cloudSyncDialog();
      }).catch(() => {});
      break;
    case 'checkWebVersion':
      try {
        toast('جاري فحص إصدار الويب ومقارنته بالكمبيوتر...');
        const chk = await api('/api/cloud/version-check');
        if (dbState.system) dbState.system.webVersionCheck = chk;
        render();
        if (popup === 'cloud') cloudSyncDialog();
        else if (popup === 'setting') settingsDialog();
        toast(chk.upToDate ? 'موقع الموبايل محدّث ومطابق للكمبيوتر ✓ (v' + chk.local.version + ')' : (chk.status === 'outdated' ? 'يوجد فرق! الكمبيوتر v' + chk.local.version + ' والويب ' + (chk.web?.version || 'قديم') : ('تعذر الفحص: ' + (chk.error || ''))));
      } catch (err) { toast('فشل فحص الإصدار: ' + err.message); }
      break;
    case 'deployWebNow':
      try {
        toast('جاري تجهيز ورفع تحديث الموبايل على Firebase Hosting...');
        const r = await api('/api/cloud/deploy-web', 'POST', {});
        if (r.needsAuth && r.authUrl) {
          window.open(r.authUrl, '_blank', 'width=520,height=660');
          toast('أكمل تأكيد حساب جوجل في النافذة المفتوحة وسيتم النشر فوراً في ثانيتين...');
          const pollVer = async (tries) => {
            if (tries <= 0) return;
            try {
              await syncFromServer();
              const chk = await api('/api/cloud/version-check');
              if (dbState.system) dbState.system.webVersionCheck = chk;
              render();
              if (popup === 'cloud') cloudSyncDialog();
              else if (popup === 'setting') settingsDialog();
              if (chk.upToDate) { toast('تم نشر الإصدار v' + chk.local.version + ' على موقع الموبايل بنجاح ✓'); return; }
            } catch {}
            setTimeout(() => void pollVer(tries - 1), 3000);
          };
          setTimeout(() => void pollVer(10), 4000);
          return;
        }
        if (r.ok) {
          if (dbState.system && r.webVersionCheck) dbState.system.webVersionCheck = r.webVersionCheck;
          await syncFromServer();
          render();
          if (popup === 'cloud') cloudSyncDialog();
          else if (popup === 'setting') settingsDialog();
          toast('تم نشر الإصدار v' + r.version + ' على الويب بنجاح ✓ (' + r.uploadedFiles + ' ملف محدّث)');
        } else {
          toast('تعذر النشر: ' + (r.error || 'خطأ غير معروف'));
        }
      } catch (err) { toast('فشل نشر التحديث: ' + err.message); }
      break;
    case 'toggleAutoDeployWeb':
      try {
        const nextAuto = dbState.settings.autoDeployWeb === false;
        await api('/api/settings', 'POST', { autoDeployWeb: nextAuto });
        dbState.settings.autoDeployWeb = nextAuto;
        if (popup === 'cloud') cloudSyncDialog();
        toast(nextAuto ? 'تم تفعيل النشر التلقائي للويب عند تحديث الكمبيوتر ✓' : 'تم إيقاف النشر التلقائي (يبقى النشر اليدوي متاحاً)');
      } catch (err) { toast(err.message); }
      break;
    case 'cloudGoogleLogin': {
      const portPart = location.port ? ':' + location.port : '';
      const loginUrl = 'http://localhost' + portPart + '/cloud-login';
      const wasConnected = Boolean(dbState.settings?.cloudConnected);
      const prevEmail = String(dbState.settings?.firebaseEmail || '');
      window.open(loginUrl, '_blank', 'width=520,height=660,noopener,noreferrer');
      toast('أكمل تسجيل الدخول بحساب Google في النافذة المفتوحة...');
      if (cloudLoginIv) clearInterval(cloudLoginIv);
      let loginPoll = 0;
      cloudLoginIv = setInterval(async () => {
        loginPoll++;
        try {
          await syncFromServer();
          const nowConnected = Boolean(dbState.settings?.cloudConnected);
          const nextEmail = String(dbState.settings?.firebaseEmail || '');
          const accountChanged = nowConnected && (!wasConnected || (prevEmail && nextEmail && prevEmail !== nextEmail));
          if (accountChanged || (nowConnected && !wasConnected) || loginPoll >= 20) {
            clearInterval(cloudLoginIv);
            cloudLoginIv = null;
            if (accountChanged) {
              if (popup === 'cloud') cloudSyncDialog();
              if (popup === 'profile') profileMenuDialog();
              if (popup === 'onboarding') onboardingDialog();
              if (popup === 'setting' && settingsTab === 'account') settingsDialog();
              render();
            }
          }
        } catch {
          if (loginPoll >= 20) {
            clearInterval(cloudLoginIv);
            cloudLoginIv = null;
          }
        }
      }, 2500);
      break;
    }
    case 'setSettingsTab':
      settingsDialog(v);
      break;
    case 'openAdminSettings':
      close();
      if (window.MasarAdminStudio?.open) window.MasarAdminStudio.open('settings');
      break;
    case 'openHealthSettings':
      if (!dbState.system?.isFriendDistribution && window.MasarAdminStudio?.open) {
        close();
        window.MasarAdminStudio.open('health');
      } else {
        settingsDialog('account');
      }
      break;
    case 'appAlertAction':
      if (v === 'grant_drive_permission') {
        try {
          const qRes = await api('/api/sync/queue/start-drive', 'POST', {});
          const authUrl = (qRes && qRes.authUrl) ? String(qRes.authUrl) : '';
          let opened = false;
          if (authUrl) {
            try {
              const w = window.open(authUrl, '_blank', 'width=540,height=680,noopener,noreferrer');
              opened = Boolean(w);
            } catch {}
          }
          if (!opened) {
            const r = await api('/api/auth/open-browser', 'POST', { mode: 'drive', jobId: (qRes && qRes.jobId) || '' });
            toast(r.openedInSystemBrowser ? 'فُتحت نافذة Google في المتصفح — وافق على الصلاحية لاستكمال الرفع ✓' : 'أكمل منح الصلاحية في المتصفح...');
          } else {
            toast('أكمل موافقة Google Drive في النافذة المفتوحة لاستكمال الرفع ✓');
          }
        } catch (err) { toast(err.message); }
      } else if (v === 'reconnect_account' || v === 'switch_account') {
        await action('switchGoogleAccount');
      } else if (v === 'retry_queue') {
        try { await api('/api/sync/queue/retry-failed', 'POST', {}); toast('تمت إعادة جدولة الملفات الفاشلة ✓'); await syncFromServer(); render(); } catch (err) { toast(err.message); }
      } else if (v === 'open_health') {
        if (!dbState.system?.isFriendDistribution && window.MasarAdminStudio?.open) {
          close();
          window.MasarAdminStudio.open('health');
        } else {
          settingsDialog('account');
        }
      } else if (v === 'locate_file') {
        if (!dbState.system?.isFriendDistribution && window.MasarAdminStudio?.open) {
          window.MasarAdminStudio.open('sync');
        } else {
          toast('أعد استيراد الملف من «إضافة ملف» أو مجلد المادة ثم أعد المحاولة.');
        }
      }
      break;
    case 'appDismissAlert':
      try {
        const r = await api('/api/alerts/dismiss', 'POST', { alertId: v });
        dbState.activeAlerts = r.alerts || [];
        render();
      } catch {}
      break;
    case 'verifyAuthNow':
      try {
        const r = await api('/api/auth/verify', 'POST', {});
        await syncFromServer();
        if (popup === 'setting') settingsDialog('account');
        toast('حالة الجلسة: ' + (r.session?.state || 'غير معروف'));
      } catch (err) { toast(err.message); }
      break;
    case 'switchGoogleAccount':
      try {
        const r = await api('/api/auth/switch-account', 'POST', {});
        toast(r.openedInSystemBrowser ? 'اختر حساب Google الجديد في المتصفح المفتوح...' : 'تعذر فتح المتصفح تلقائياً');
      } catch (err) { toast(err.message); }
      break;
    case 'toggleAutoBackup':
      try {
        const cur = dbState.backupPrefs || { autoBackupEnabled: true, intervalHours: 24, maxKeep: 10 };
        const next = { ...cur, autoBackupEnabled: cur.autoBackupEnabled === false };
        await api('/api/settings', 'POST', { backupPrefs: next });
        dbState.backupPrefs = next;
        if (popup === 'setting') settingsDialog('data');
        toast(next.autoBackupEnabled ? 'تم تفعيل النسخ الاحتياطي التلقائي ✓' : 'تم إيقاف النسخ التلقائي');
      } catch (err) { toast(err.message); }
      break;
    case 'createManualBackup':
      try {
        const r = await api('/api/backup/create', 'POST', { reason: 'manual' });
        toast('تم إنشاء نسخة احتياطية آمنة ✓ (' + (r.fileName || '') + ')');
      } catch (err) { toast(err.message); }
      break;
    case 'recoverCloudManifest':
      try {
        const r = await api('/api/cloud/manifest/recover', 'POST', {});
        await syncFromServer();
        render();
        toast('تمت استعادة الكتالوج السحابي ✓ (' + (r.filesRecovered || 0) + ' ملف، ' + (r.coursesAdded || 0) + ' مادة)');
      } catch (err) { toast(err.message); }
      break;
    case 'verifyCloudFile':
      try {
        const r = await api('/api/files/' + encodeURIComponent(v) + '/verify-cloud', 'POST', {});
        await refreshFileStorageMap();
        render();
        toast(r.ok ? 'النسخة السحابية موجودة ومؤكدة ✓' : (r.error || 'تعذر التحقق'));
      } catch (err) { toast(err.message); }
      break;
    case 'downloadCloudLocal':
      try {
        const r = await api('/api/files/' + encodeURIComponent(v) + '/download-cloud', 'POST', {});
        await syncFromServer();
        await refreshFileStorageMap();
        render();
        toast(r.ok ? 'تم تحميل نسخة محلية من Google Drive بنجاح ✓' : (r.error || 'تعذر التحميل'));
      } catch (err) { toast(err.message); }
      break;
    case 'freeLocalSpace':
      if (!confirm('سيتم التحقق من وجود نسخة مطابقة على Google Drive ثم حذف النسخة المحلية داخل مسار فقط (لن تُحذف نسخة Drive أو OneDrive). هل تريد المتابعة؟')) return;
      try {
        const r = await api('/api/files/' + encodeURIComponent(v) + '/free-local', 'POST', { confirmed: true });
        await syncFromServer();
        await refreshFileStorageMap();
        render();
        toast(r.ok ? ('تم تحرير ' + Math.round((r.freedBytes || 0) / 1024) + ' KB بأمان مع إبقاء النسخة السحابية ✓') : (r.error || 'تعذرت العملية'));
      } catch (err) { toast(err.message); }
      break;
    case 'listBackupsModal':
      try {
        const r = await api('/api/backup/list');
        const list = r.backups || [];
        const bodyHtml = list.length
          ? list.map((b) => (
              '<div class="panel secondary" style="padding:10px 12px;margin-bottom:8px">' +
              '<div class="between"><strong dir="ltr" style="font-size:.82rem">' + esc(b.fileName) + '</strong>' +
              '<span class="' + (b.integrityOk ? 'good' : 'warn') + '" style="font-size:.78rem">' + (b.integrityOk ? 'سليمة ✓' : 'غير مطابقة') + '</span></div>' +
              '<small class="quiet">مواد: ' + Number(b.stats?.coursesCount || 0) + ' · مهام: ' + Number(b.stats?.tasksCount || 0) + ' · شيتات درجات: ' + Number(b.stats?.gradeSheetsCount || 0) + ' · ' + Math.round((b.sizeBytes || 0) / 1024) + ' KB</small>' +
              '<div class="actions" style="margin-top:6px">' + btn('restoreBackupByName', 'تحقق واستعادة', 'reset', 'control', b.fileName) + '</div></div>'
            )).join('')
          : '<p class="quiet">لا توجد نسخ احتياطية محفوظة بعد.</p>';
        show('backups', 'سجل النسخ الاحتياطية', bodyHtml + '<div class="actions">' + btn('createManualBackup', 'إنشاء نسخة جديدة', 'download', 'primary') + '</div>');
      } catch (err) { toast(err.message); }
      break;
    case 'restoreBackupByName':
      try {
        const val = await api('/api/backup/validate', 'POST', { fileName: v });
        if (!val.valid) { toast((val.errors || ['نسخة غير صالحة'])[0]); return; }
        const inc = val.impact?.incoming || {};
        const warns = (val.warnings || []).length ? ('\nتنبيهات: ' + val.warnings.join(' | ')) : '';
        if (!confirm('تأكيد استعادة النسخة:\n' + v + '\n(مواد: ' + (inc.coursesCount || 0) + ' · مهام: ' + (inc.tasksCount || 0) + ' · درجات: ' + (inc.gradeSheetsCount || 0) + ')\nسيتم أخذ نسخة أمان تلقائية لبياناتك الحالية قبل الاستعادة.' + warns)) return;
        const res = await api('/api/backup/restore', 'POST', { fileName: v, confirmed: true });
        if (res.ok) {
          await syncFromServer();
          close();
          render();
          toast('تمت الاستعادة بأمان ✓ (نسخة الأمان: ' + (res.safetyBackup || '') + ')');
        }
      } catch (err) { toast(err.message); }
      break;
    case 'runFullHealthSettings':
      try {
        const box = $('#settingsHealthResults');
        if (box) box.textContent = 'جاري تشغيل 14 فحصاً تشخيصياً...';
        const r = await api('/api/health/run', 'POST', { verifyLiveAuth: true, checkWeb: true });
        const stLbl = { healthy: 'سليم ✓', warning: 'تحذير', failed: 'فشل', unavailable: 'غير متاح' };
        if (box) {
          box.innerHTML = (r.checks || []).map((c) => (
            '<div class="between" style="padding:6px 8px;border-radius:8px;background:rgba(255,255,255,.04);gap:8px">' +
            '<span><strong>' + esc(c.title) + '</strong><br><small class="quiet">' + esc(c.summary) + '</small></span>' +
            '<span class="mas-state-badge ' + (c.status === 'healthy' ? 'is-ok' : c.status === 'failed' ? 'is-bad' : 'is-warn') + '">' + esc(stLbl[c.status] || c.status) + '</span></div>'
          )).join('');
        }
        toast('اكتمل فحص النظام (' + (r.summary?.healthy || 0) + '/' + (r.summary?.total || 14) + ' سليم)');
      } catch (err) { toast(err.message); }
      break;
    case 'exportDiagReport':
      try {
        const resp = await fetch('/api/health/export-report', { headers: { 'X-Masar-Session': (document.querySelector('meta[name="masar-token"]')?.content || '') } });
        if (!resp.ok) throw new Error('تعذر تنزيل التقرير');
        const blob = await resp.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'masar-diagnostics.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        toast('تم تصدير التقرير التشخيصي المنقّى ✓');
      } catch (err) { toast(err.message); }
      break;
    case 'checkUpdatesSettings':
      try {
        const r = await api('/api/system/updates');
        const chk = await api('/api/cloud/version-check');
        if (dbState.system) dbState.system.webVersionCheck = chk;
        toast('الكمبيوتر: v' + (r.current?.version || '4.0.0') + ' (' + (r.current?.build || '') + ') · الموبايل: ' + (chk.upToDate ? 'مطابق ✓' : (chk.status === 'outdated' ? 'يحتاج تحديث' : 'غير معروف')));
      } catch (err) { toast(err.message); }
      break;
    case 'cloudSyncNow':
      try {
        toast(dbState.system?.isFriendDistribution ? 'جاري مزامنة بياناتك السحابية...' : 'جاري المزامنة مع Firebase...');
        const r = await api('/api/cloud/sync-now', 'POST', {});
        await syncFromServer();
        render();
        if (popup === 'cloud') cloudSyncDialog();
        toast('تمت المزامنة السحابية بنجاح ✓' + (r.pulled ? ' (تم سحب ' + r.pulled + ' تحديث من الموبايل)' : ''));
      } catch (err) { toast('فشلت المزامنة: ' + err.message); }
      break;
    case 'cloudDisconnect':
      try {
        await api('/api/cloud/disconnect', 'POST', {});
        await syncFromServer();
        cloudSyncDialog();
        toast('تم فصل حساب جوجل');
      } catch (err) { toast(err.message); }
      break;
    case 'openMobileFolder':
      try {
        await api('/api/cloud/open-mobile-folder', 'POST', {});
        toast('تم فتح مجلد تطبيق الموبايل (mobile) — جاهز للرفع بالسحب والإفلات!');
      } catch (err) { toast(err.message); }
      break;
    case 'copyFirestoreRules': {
      const rules = [
        "rules_version = '2';",
        "service cloud.firestore {",
        "  match /databases/{database}/documents {",
        "    match /users/{userId}/masar/state {",
        "      allow read: if request.auth != null && request.auth.uid == userId;",
        "      allow create, update: if request.auth != null",
        "        && request.auth.uid == userId",
        "        && request.resource.data.keys().hasOnly(['payloadJson', 'updatedAt', 'deviceName'])",
        "        && request.resource.data.payloadJson is string",
        "        && request.resource.data.payloadJson.size() <= 950000",
        "        && request.resource.data.updatedAt is string",
        "        && request.resource.data.updatedAt.size() <= 40",
        "        && request.resource.data.deviceName is string",
        "        && request.resource.data.deviceName.size() <= 120;",
        "      allow delete: if request.auth != null && request.auth.uid == userId;",
        "    }",
        "    match /users/{userId}/files/{fileId} {",
        "      allow read: if request.auth != null && request.auth.uid == userId;",
        "      allow create, update: if request.auth != null",
        "        && request.auth.uid == userId",
        "        && fileId.matches('^f_[a-f0-9]{12,24}$')",
        "        && request.resource.data.keys().hasOnly(['name', 'mimeType', 'base64Data', 'updatedAt'])",
        "        && request.resource.data.name is string",
        "        && request.resource.data.name.size() <= 240",
        "        && request.resource.data.mimeType is string",
        "        && request.resource.data.mimeType.size() <= 120",
        "        && request.resource.data.base64Data is string",
        "        && request.resource.data.base64Data.size() <= 850000",
        "        && request.resource.data.updatedAt is string",
        "        && request.resource.data.updatedAt.size() <= 40;",
        "      allow delete: if request.auth != null && request.auth.uid == userId;",
        "    }",
        "    match /public/catalog {",
        "      allow read: if request.auth != null;",
        "      allow create: if request.auth != null",
        "        && request.resource.data.keys().hasOnly(['payloadJson', 'version', 'updatedAt', 'ownerUid'])",
        "        && request.resource.data.ownerUid == request.auth.uid",
        "        && request.resource.data.version is int",
        "        && request.resource.data.updatedAt is string",
        "        && request.resource.data.updatedAt.size() <= 40",
        "        && request.resource.data.payloadJson is string",
        "        && request.resource.data.payloadJson.size() <= 900000;",
        "      allow update: if request.auth != null",
        "        && resource.data.ownerUid == request.auth.uid",
        "        && request.resource.data.ownerUid == request.auth.uid",
        "        && request.resource.data.keys().hasOnly(['payloadJson', 'version', 'updatedAt', 'ownerUid'])",
        "        && request.resource.data.version is int",
        "        && request.resource.data.updatedAt is string",
        "        && request.resource.data.updatedAt.size() <= 40",
        "        && request.resource.data.payloadJson is string",
        "        && request.resource.data.payloadJson.size() <= 900000;",
        "      allow delete: if request.auth != null && resource.data.ownerUid == request.auth.uid;",
        "    }",
        "    match /student_grades/{studentId} {",
        "      allow list: if false;",
        "      allow get: if request.auth != null",
        "        && studentId.matches('^[A-Z0-9]{4,15}$')",
        "        && (",
        "          resource == null",
        "          || resource.data.ownerUid == request.auth.uid",
        "          || !('claimedUid' in resource.data)",
        "          || resource.data.claimedUid == ''",
        "          || resource.data.claimedUid == request.auth.uid",
        "        );",
        "      allow create: if request.auth != null",
        "        && studentId.matches('^[A-Z0-9]{4,15}$')",
        "        && request.resource.data.keys().hasOnly(['universityId', 'ownerUid', 'claimedUid', 'payloadJson', 'syncedAt'])",
        "        && request.resource.data.ownerUid == request.auth.uid",
        "        && request.resource.data.universityId == studentId",
        "        && request.resource.data.payloadJson is string",
        "        && request.resource.data.payloadJson.size() <= 200000",
        "        && request.resource.data.syncedAt is string",
        "        && request.resource.data.syncedAt.size() <= 40;",
        "      allow update: if request.auth != null",
        "        && studentId.matches('^[A-Z0-9]{4,15}$')",
        "        && (",
        "          (",
        "            resource.data.ownerUid == request.auth.uid",
        "            && request.resource.data.ownerUid == request.auth.uid",
        "            && request.resource.data.universityId == studentId",
        "            && request.resource.data.keys().hasOnly(['universityId', 'ownerUid', 'claimedUid', 'payloadJson', 'syncedAt'])",
        "            && request.resource.data.payloadJson is string",
        "            && request.resource.data.payloadJson.size() <= 200000",
        "            && request.resource.data.syncedAt is string",
        "            && request.resource.data.syncedAt.size() <= 40",
        "          )",
        "          || (",
        "            (!('claimedUid' in resource.data) || resource.data.claimedUid == '')",
        "            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['claimedUid'])",
        "            && request.resource.data.claimedUid == request.auth.uid",
        "          )",
        "        );",
        "      allow delete: if request.auth != null && resource.data.ownerUid == request.auth.uid;",
        "    }",
        "    match /user_presence/{userId} {",
        "      allow get: if request.auth != null",
        "        && (",
        "          request.auth.uid == userId",
        "          || (exists(/databases/$(database)/documents/public/catalog)",
        "              && get(/databases/$(database)/documents/public/catalog).data.ownerUid == request.auth.uid)",
        "        );",
        "      allow list: if request.auth != null",
        "        && exists(/databases/$(database)/documents/public/catalog)",
        "        && get(/databases/$(database)/documents/public/catalog).data.ownerUid == request.auth.uid;",
        "      allow create, update: if request.auth != null",
        "        && request.auth.uid == userId",
        "        && request.resource.data.keys().hasOnly([",
        "          'uid', 'displayName', 'email', 'appBuild', 'deviceType', 'catalogVersion',",
        "          'enrolledCount', 'enrolledCourseIds', 'enrolledCourseNames',",
        "          'hasUniversityId', 'lastSeenAt', 'lastSyncAt', 'lastSyncError', 'diagNote'",
        "        ])",
        "        && request.resource.data.uid == request.auth.uid",
        "        && request.resource.data.displayName is string && request.resource.data.displayName.size() <= 120",
        "        && request.resource.data.email is string && request.resource.data.email.size() <= 160",
        "        && request.resource.data.appBuild is string && request.resource.data.appBuild.size() <= 40",
        "        && request.resource.data.deviceType is string && request.resource.data.deviceType.size() <= 40",
        "        && request.resource.data.catalogVersion is int",
        "        && request.resource.data.enrolledCount is int",
        "        && request.resource.data.enrolledCourseIds is list && request.resource.data.enrolledCourseIds.size() <= 60",
        "        && request.resource.data.enrolledCourseNames is list && request.resource.data.enrolledCourseNames.size() <= 60",
        "        && request.resource.data.hasUniversityId is bool",
        "        && request.resource.data.lastSeenAt is string && request.resource.data.lastSeenAt.size() <= 40",
        "        && request.resource.data.lastSyncAt is string && request.resource.data.lastSyncAt.size() <= 40",
        "        && request.resource.data.lastSyncError is string && request.resource.data.lastSyncError.size() <= 240",
        "        && request.resource.data.diagNote is string && request.resource.data.diagNote.size() <= 600;",
        "      allow delete: if request.auth != null",
        "        && (",
        "          request.auth.uid == userId",
        "          || (exists(/databases/$(database)/documents/public/catalog)",
        "              && get(/databases/$(database)/documents/public/catalog).data.ownerUid == request.auth.uid)",
        "        );",
        "    }",
        "  }",
        "}"
      ].join('\n');
      try { await navigator.clipboard.writeText(rules); toast('تم نسخ قواعد أمان Firestore المحصّنة ✓'); } catch { toast('ملف القواعد موجود في mobile/firestore.rules'); }
      break;
    }
    case 'openOnboarding':
      onboardingDialog();
      break;
    case 'completeOnboarding':
      try {
        await api('/api/settings', 'POST', { onboardingCompleted: true });
        dbState.settings.onboardingCompleted = true;
        close();
        toast('أهلاً بك في مسار! تقدر تفتح المعالج بأي وقت من السحب التلقائي ✓');
      } catch (err) { toast(err.message); }
      break;
    case 'prepareExtInstall': {
      try {
        const res = await api('/api/extension/prepare-install', 'POST', { browser: v || '', openFolder: true });
        if (res.extensionDir && navigator.clipboard) {
          try { await navigator.clipboard.writeText(res.extensionDir); } catch {}
        }
        toast('تم نسخ مسار الإضافة وفتح المجلد' + (res.browserOpened ? (' وصفحة إضافات ' + res.browserOpened) : '') + ' — فعّل Developer mode ثم Load unpacked ✓');
      } catch (err) { toast('تعذر تجهيز الإضافة: ' + err.message); }
      break;
    }
    case 'launchBrowserWithExt': {
      try {
        const res = await api('/api/extension/launch-browser-with-ext', 'POST', { target: v || 'teams' });
        toast('تم تشغيل ' + (res.browser || 'المتصفح') + ' بالإضافة محمّلة جاهزة على Teams ✓');
      } catch (err) { toast('تعذر تشغيل المتصفح: ' + err.message); }
      break;
    }
    case 'buildFriendsRelease': {
      try {
        toast('جاري تجهيز نسخة الأصدقاء النظيفة...');
        const res = await api('/api/release/build-friends-zip', 'POST', {});
        const mb = Math.round(((Number(res.sizeBytes || 0)) / 1048576) * 100) / 100;
        toast('تم تجهيز ' + (res.fileName || 'Masar-Friends.zip') + ' (' + mb + ' MB · ' + (res.fileCount || 0) + ' ملف) بدون أي أسرار ✓');
        const dl = String(res.downloadUrl || '');
        if (dl.startsWith('/') && !dl.startsWith('//') && !dl.startsWith('/\\')) window.location.href = apiDirectUrl(dl);
      } catch (err) { toast('تعذر بناء نسخة الأصدقاء: ' + err.message); }
      break;
    }
    case 'buildUbuntuRelease': {
      try {
        toast('جاري تجهيز نسخة Ubuntu / Linux النظيفة...');
        const res = await api('/api/release/build-ubuntu-tar', 'POST', {});
        const mb = Math.round(((Number(res.sizeBytes || 0)) / 1048576) * 100) / 100;
        toast('تم تجهيز ' + (res.fileName || 'Masar-Ubuntu.tar.gz') + ' (' + mb + ' MB · ' + (res.fileCount || 0) + ' ملف) بدون أي أسرار ✓');
        const dl = String(res.downloadUrl || '');
        if (dl.startsWith('/') && !dl.startsWith('//') && !dl.startsWith('/\\')) window.location.href = apiDirectUrl(dl);
      } catch (err) { toast('تعذر بناء نسخة Ubuntu: ' + err.message); }
      break;
    }
    case 'copyMagicLink':
      try { await navigator.clipboard.writeText(v); toast('تم نسخ رابط الموبايل السريع ✓ ابعته لموبايلك وافتحه في كروم'); } catch { toast('تعذر النسخ'); }
      break;
    case 'openExtFolder':
      try {
        await api('/api/extension/open-folder', 'POST', {});
        toast('تم فتح مجلد الإضافة الجاهزة — اختره في Load unpacked');
      } catch (err) { toast(err.message); }
      break;
    case 'downloadExtZip':
      window.location.href = apiDirectUrl('/api/extension/download');
      break;
    case 'delWaGroup': {
      try {
        const next = (dbState.settings.monitoredWhatsAppGroups || []).filter((g) => g !== v);
        await api('/api/settings', 'POST', { monitoredWhatsAppGroups: next });
        dbState.settings.monitoredWhatsAppGroups = next;
        autoSyncDialog();
        toast('تم تحديث قائمة جروبات واتساب');
      } catch (err) { toast('تعذر التحديث: ' + err.message); }
      break;
    }
    case 'previewLocal': {
      const fid = String(v || '').trim();
      if (!fid) return;
      const pvUrl = apiDirectUrl('/api/files/' + encodeURIComponent(fid) + '#view=FitH');
      show('pdfPreview', 'معاينة جدول الفاينال (PDF)', '<div class="preview-box"><div class="preview-bar"><strong>معاينة الملف المرفوع</strong><a class="control" style="min-height:30px;padding:0 10px;text-decoration:none" href="' + esc(apiDirectUrl('/api/files/' + encodeURIComponent(fid) + '?download=1')) + '">تحميل</a></div><iframe class="preview-frame" src="' + esc(pvUrl) + '"></iframe></div>');
      dlg.className = 'preview-modal';
      break;
    }
    case 'new':
      showEdit(null);
      break;
    case 'pdfSchedule':
      pdfScheduleDialog();
      break;
    case 'reparseLastSchedulePdf':
      try {
        toast('جاري إعادة قراءة جدول الامتحانات من آخر ملف مرفوع...');
        const parsed = await api('/api/schedule/reparse-pdf', 'POST', { fileId: v || '' });
        const exList = Array.isArray(parsed.exams) ? parsed.exams : [];
        const hasMine = exList.some((e) => Boolean(e.matchedCourseId));
        pdfImportDraft = {
          fileId: parsed.fileId || '',
          fileName: parsed.fileName || 'جدول الفاينال.pdf',
          exams: exList,
          tracks: Array.isArray(parsed.tracks) ? parsed.tracks : [],
          filterMode: hasMine ? 'mine' : 'all',
          trackFilter: '',
          hasText: parsed.hasText !== false,
          engine: parsed.engine || ''
        };
        pdfScheduleDialog();
        const mineCnt = exList.filter((e) => e.matchedCourseId).length;
        toast(exList.length
          ? 'تم استخراج ' + exList.length + ' امتحان' + (mineCnt ? ' (' + mineCnt + ' مطابقة لموادك ✓)' : '')
          : 'تمت قراءة الملف ولم يُعثر على صفوف واضحة');
      } catch (err) { toast('تعذرت إعادة القراءة: ' + err.message); }
      break;
    case 'pdfFilterMine':
      readPdfDraftFromDOM();
      pdfImportDraft.filterMode = 'mine';
      pdfImportDraft.trackFilter = '';
      pdfScheduleDialog();
      break;
    case 'pdfFilterAll':
      readPdfDraftFromDOM();
      pdfImportDraft.filterMode = 'all';
      pdfImportDraft.trackFilter = '';
      pdfScheduleDialog();
      break;
    case 'pdfFilterTrack':
      readPdfDraftFromDOM();
      pdfImportDraft.filterMode = 'track';
      pdfImportDraft.trackFilter = String(v || '');
      pdfScheduleDialog();
      break;
    case 'pdfSelectAll': {
      readPdfDraftFromDOM();
      const vis = getVisiblePdfEntries();
      const allOn = vis.length > 0 && vis.every(({ ex }) => ex.selected);
      vis.forEach(({ ex }) => { ex.selected = !allOn; });
      pdfScheduleDialog();
      break;
    }
    case 'pdfAddRow':
      readPdfDraftFromDOM();
      pdfImportDraft.exams.push({
        courseName: 'امتحان جديد', courseCode: '', title: 'امتحان الفاينال',
        date: today(), startTime: '09:00', endTime: '11:00', building: '', room: '',
        matchedCourseId: '', matchedCourseName: '', selected: true, track: '', notes: ''
      });
      if (pdfImportDraft.filterMode === 'mine') pdfImportDraft.filterMode = 'all';
      pdfScheduleDialog();
      break;
    case 'pdfDelRow':
      readPdfDraftFromDOM();
      pdfImportDraft.exams.splice(Number(v), 1);
      pdfScheduleDialog();
      break;
    case 'moveSection': {
      const [tid, dest] = String(v || '').split('|');
      const target = byId(tid);
      if (!target) return;
      const prevSnap = { type: target.type, sourceType: target.sourceType, dueAt: target.dueAt };
      let patch = {};
      let labelDest = '';
      if (dest === 'grade') {
        patch = { type: 'grade', sourceType: target.sourceType === 'whatsapp' ? 'whatsapp_moved' : target.sourceType };
        labelDest = 'الدرجات';
      } else if (dest === 'material') {
        patch = { type: 'material', sourceType: target.sourceType === 'whatsapp' ? 'whatsapp_moved' : target.sourceType };
        labelDest = 'المحاضرات';
      } else if (dest === 'whatsapp') {
        patch = { type: 'wa_notice', sourceType: 'whatsapp' };
        labelDest = 'واتساب';
      } else {
        const nextType = (isMaterial(target) || isGrade(target) || target.type === 'wa_notice') ? 'assignment' : target.type;
        patch = { type: nextType, sourceType: target.sourceType === 'whatsapp' ? 'whatsapp_moved' : target.sourceType };
        labelDest = 'الجدول';
      }
      try {
        const res = await api(`/api/tasks/${tid}/update`, 'POST', patch);
        Object.assign(target, res.task);
        render();
        showDetail(target);
        toast('تم النقل إلى قسم «' + labelDest + '» ✓', async () => {
          try {
            const rev = await api(`/api/tasks/${tid}/update`, 'POST', prevSnap);
            Object.assign(target, rev.task);
            render();
            if (popup === 'detail') showDetail(target);
          } catch {}
        });
      } catch (err) { toast('تعذر النقل: ' + err.message); }
      break;
    }
    case 'smartExtract':
      await runSmartExtractInModal();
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
    case 'detail':
      showDetail(t);
      break;
    case 'edit':
      showEdit(t);
      break;
    case 'viewMode':
      viewMode = v === 'board' ? 'board' : 'list';
      try { localStorage.setItem('msr.desktop.viewMode', viewMode); } catch {}
      render();
      break;
    case 'setStatus': {
      const raw = String(v || '');
      const sep = raw.lastIndexOf('|');
      if (sep > 0) await setTaskStatus(raw.slice(0, sep), raw.slice(sep + 1));
      break;
    }
    case 'pickMonth':
      month = new Date(month.getFullYear(), Math.max(0, Math.min(11, Number(v) || 0)), 1, 12);
      render();
      break;
    case 'markAllOverdueDone': {
      const C = window.MasarUiCore;
      const targets = C
        ? C.getOverdueDeliverables(semesterTasks(), C.getNow().getTime())
        : semesterDeliverables().filter((x) => !isDone(x) && late(x));
      if (!targets.length) {
        toast('لا توجد مهام متأخرة حالياً ✓');
        break;
      }
      const prevMap = targets.map((x) => [x, x.status || 'todo']);
      for (const x of targets) x.status = 'done';
      if (popup === 'allDue' || popup === 'overviewStats') close();
      render();
      const results = await Promise.allSettled(
        targets.map((x) => api(`/api/tasks/${encodeURIComponent(x.id)}/update`, 'POST', { status: 'done' }))
      );
      const succeeded = [];
      let failCount = 0;
      results.forEach((r, idx) => {
        const [item, ps] = prevMap[idx];
        if (r.status === 'fulfilled') {
          Object.assign(item, r.value.task);
          succeeded.push([item, ps]);
        } else {
          item.status = ps;
          failCount++;
        }
      });
      if (focusSession && succeeded.some(([item]) => item.id === focusSession.id)) {
        try { await setSession(null); } catch {}
      }
      render();
      if (succeeded.length) {
        playChime();
        celebrateBadge('ممتاز!', 'تم إكمال ' + succeeded.length + ' مهمة متأخرة');
        toast(
          failCount ? ('تم إكمال ' + succeeded.length + ' متأخرة وفشل ' + failCount) : ('تم إكمال كل المهام المتأخرة (' + succeeded.length + ') ✓'),
          async () => {
            const revRes = await Promise.allSettled(
              succeeded.map(([x, ps]) => api(`/api/tasks/${encodeURIComponent(x.id)}/update`, 'POST', { status: ps }))
            );
            revRes.forEach((rr, idx) => {
              if (rr.status === 'fulfilled') Object.assign(succeeded[idx][0], rr.value.task);
            });
            render();
          }
        );
      } else if (failCount) {
        toast('تعذّر إكمال المهام المتأخرة');
      }
      break;
    }
    case 'markAllDone': {
      if (viewMode !== 'board' && tabState !== 'active') break;
      const targets = semesterDeliverables().filter((x) => !isDone(x) && matches(x) && (!chosen || taskLocalParts(x).day === chosen));
      if (!targets.length) break;
      const prevMap = targets.map((x) => [x, x.status || 'todo']);
      for (const x of targets) x.status = 'done';
      render();
      const results = await Promise.allSettled(
        targets.map((x) => api(`/api/tasks/${encodeURIComponent(x.id)}/update`, 'POST', { status: 'done' }))
      );
      const succeeded = [];
      let failCount = 0;
      results.forEach((r, idx) => {
        const [item, ps] = prevMap[idx];
        if (r.status === 'fulfilled') {
          Object.assign(item, r.value.task);
          succeeded.push([item, ps]);
        } else {
          item.status = ps;
          failCount++;
        }
      });
      if (focusSession && succeeded.some(([item]) => item.id === focusSession.id)) {
        try { await setSession(null); } catch {}
      }
      render();
      if (succeeded.length) {
        playChime();
        celebrateBadge('إنجاز ممتاز!', 'تم إكمال ' + succeeded.length + ' مهمة');
        toast(
          failCount ? ('تم إكمال ' + succeeded.length + ' مهمة وفشل ' + failCount) : ('تم إكمال ' + succeeded.length + ' مهمة'),
          async () => {
            const revRes = await Promise.allSettled(
              succeeded.map(([x, ps]) => api(`/api/tasks/${encodeURIComponent(x.id)}/update`, 'POST', { status: ps }))
            );
            revRes.forEach((rr, idx) => {
              if (rr.status === 'fulfilled') Object.assign(succeeded[idx][0], rr.value.task);
            });
            render();
          }
        );
      } else if (failCount) {
        toast('تعذّر إكمال المهام المحددة');
      }
      break;
    }
    case 'dismissCelebrate': {
      clearTimeout(celebrateTimer);
      const cb = $('#celebrate');
      if (cb) { cb.classList.remove('show'); cb.hidden = true; }
      break;
    }
    case 'done':
      if (t) await completeTask(t);
      break;
    case 'undo':
      if (undo) await undo();
      clearToast();
      break;
    case 'delete':
      if (!t) return;
      show(
        'confirm',
        'حذف المهمة',
        '<p>هل تريد حذف <bdi>' + esc(t.title) + '</bdi>؟</p>' +
        '<div class="actions">' + btn('remove', 'حذف', 'trash', 'control warn', v) + btn('detail', 'إلغاء', '', 'control', v) + '</div>'
      );
      break;
    case 'remove':
      if (t) await removeTask(t);
      break;
    case 'snooze': {
      const [tid, mode] = v.split('|');
      let until = '';
      if (mode === 'tom') {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        d.setHours(9, 0, 0, 0);
        until = d.toISOString();
      } else if (Number(mode) > 0) {
        until = new Date(Date.now() + Number(mode) * 60000).toISOString();
      }
      try {
        const res = await api(`/api/tasks/${tid}/update`, 'POST', { snoozedUntil: until });
        const target = byId(tid);
        if (target) Object.assign(target, res.task);
        showDetail(target);
        toast(until ? 'تم تأجيل التذكير' : 'تم إلغاء الغفوة');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'delReq': {
      const [tid, rid] = v.split('|');
      const target = byId(tid);
      if (!target) return;
      try {
        const next = (target.requirements || []).filter((r) => r.id !== rid);
        const res = await api(`/api/tasks/${tid}/update`, 'POST', { requirements: next });
        Object.assign(target, res.task);
        showDetail(target);
      } catch (err) { toast(err.message); }
      break;
    }
    case 'delAtt': {
      const [tid, aid] = v.split('|');
      const target = byId(tid);
      if (!target) return;
      try {
        const next = (target.attachments || []).filter((a) => a.id !== aid);
        const res = await api(`/api/tasks/${tid}/update`, 'POST', { attachments: next });
        Object.assign(target, res.task);
        render();
        showDetail(target);
      } catch (err) { toast(err.message); }
      break;
    }
    case 'openFile':
      try {
        await api(`/api/files/open/${v}`, 'POST', {});
      } catch {
        const a = document.createElement('a');
        a.href = apiDirectUrl(`/api/files/${encodeURIComponent(v)}`);
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      break;
    case 'printFile': {
      const raw = String(v || '');
      const sepIdx = raw.indexOf('|');
      const kind = sepIdx > -1 ? raw.slice(0, sepIdx) : 'local';
      const targetVal = sepIdx > -1 ? raw.slice(sepIdx + 1) : raw;
      if (kind === 'local' && targetVal) {
        const url = apiDirectUrl('/api/files/' + encodeURIComponent(targetVal));
        const frame = document.createElement('iframe');
        frame.style.position = 'fixed';
        frame.style.width = '1px';
        frame.style.height = '1px';
        frame.style.opacity = '0';
        frame.style.pointerEvents = 'none';
        frame.src = url;
        frame.onload = () => {
          try {
            frame.contentWindow?.focus();
            frame.contentWindow?.print();
          } catch {
            toast('افتح الملف للمعاينة ثم اضغط Ctrl+P للطباعة');
          }
          setTimeout(() => frame.remove(), 60000);
        };
        document.body.appendChild(frame);
        toast('جاري تجهيز الملف للطباعة…');
      } else if (kind === 'url' && safeHttpUrl(targetVal)) {
        const a = document.createElement('a');
        a.href = safeHttpUrl(targetVal);
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast('تم فتح الملف — استخدم Ctrl+P للطباعة');
      } else {
        toast('لا يوجد رابط صالح لطباعة هذا الملف');
      }
      break;
    }
    case 'copyFileLink': {
      const raw = String(v || '');
      const sepIdx = raw.indexOf('|');
      const kind = sepIdx > -1 ? raw.slice(0, sepIdx) : 'url';
      const targetVal = sepIdx > -1 ? raw.slice(sepIdx + 1) : raw;
      const linkToCopy = kind === 'local' && targetVal
        ? (window.location.origin + apiDirectUrl('/api/files/' + encodeURIComponent(targetVal)))
        : safeHttpUrl(targetVal);
      if (!linkToCopy) {
        toast('لا يوجد رابط لنسخه');
        break;
      }
      try {
        await navigator.clipboard.writeText(linkToCopy);
        toast('تم نسخ رابط الملف ✓');
      } catch {
        const ta = document.createElement('textarea');
        ta.value = linkToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast('تم نسخ رابط الملف ✓'); } catch { toast('تعذر نسخ الرابط'); }
        ta.remove();
      }
      break;
    }
    case 'previewModal': {
      const [tid, aid] = String(v || '').split('|');
      const target = byId(tid);
      const att = target && (target.attachments || []).find((a) => a.id === aid) || (target?.attachments || [])[0];
      if (!target || !att) return;
      show('preview', 'معاينة: ' + esc(att.name), previewBoxHTML(target, att, true), false);
      dlg.className = 'preview-modal';
      break;
    }
    case 'timer':
      timerPane(byId(focusSession?.id) || upcomingTasks()[0] || activeTasks()[0]);
      break;
    case 'switch':
    case 'resettimer':
      await setSession(null);
      nav();
      timerPane(t);
      break;
    case 'focus':
      timerPane(t);
      break;
    case 'preset':
      timerPresetMins = Math.max(1, Number(v) || 25);
      refreshDashboardTimer();
      timerPane(byId($('#focusitem')?.value), timerPresetMins);
      break;
    case 'run':
      await runTimer(byId($('#focusitem')?.value || v));
      break;
    case 'pause':
      await setSession({ ...focusSession, end: null, left: remaining() });
      nav();
      timerPane(t);
      break;
    case 'setting':
      settingsDialog();
      break;
    case 'density':
      compact = v === '1';
      dbState.settings.compact = compact;
      api('/api/settings', 'POST', { compact }).catch(() => {});
      render();
      settingsDialog();
      break;
    case 'theme':
      dbState.settings.theme = v;
      api('/api/settings', 'POST', { theme: v }).catch(() => {});
      nav();
      settingsDialog();
      break;
    case 'toggleSetting':
      try {
        const nextVal = !dbState.settings[v];
        await api('/api/settings', 'POST', { [v]: nextVal });
        dbState.settings[v] = nextVal;
        settingsDialog();
      } catch (err) { toast(err.message); }
      break;
    case 'toggleStartup':
      try {
        const res = await api('/api/system/startup', 'POST', { enabled: !dbState.system.startupEnabled });
        dbState.system.startupEnabled = res.startupEnabled;
        settingsDialog();
        toast(res.startupEnabled ? 'تم تفعيل التشغيل التلقائي مع الويندوز' : 'تم إيقاف التشغيل التلقائي');
      } catch (err) { toast(err.message); }
      break;
    case 'createShortcut':
      try {
        await api('/api/system/shortcut', 'POST', {});
        toast('تم إنشاء اختصار «مسار» على سطح المكتب');
      } catch (err) { toast(err.message); }
      break;
    case 'testAlert':
      try {
        await api('/api/reminders/test-desktop', 'POST', {});
        playChime();
        toast('تم إرسال تنبيه اختباري للويندوز');
      } catch (err) { toast(err.message); }
      break;
    case 'testTelegram':
      try {
        const f = $('#integrationsForm');
        await api('/api/reminders/test-telegram', 'POST', {
          telegramBotToken: f?.querySelector('[name="telegramBotToken"]')?.value?.trim() || '',
          telegramChatId: f?.querySelector('[name="telegramChatId"]')?.value?.trim() || ''
        });
        toast('تم إرسال رسالة تجريبية لحسابك في تليجرام');
      } catch (err) { toast('فشل اختبار تليجرام: ' + err.message); }
      break;
    case 'export':
      window.location.href = apiDirectUrl('/api/export/ics');
      close();
      break;
    case 'backupExport':
      window.location.href = apiDirectUrl('/api/backup/export');
      close();
      break;
    case 'toggleReviewed': {
      const target = byId(v);
      if (!target) return;
      try {
        const nextRev = !Boolean(target.reviewed);
        const res = await api(`/api/tasks/${encodeURIComponent(target.id)}/update`, 'POST', { reviewed: nextRev });
        Object.assign(target, res.task);
        render();
        toast(nextRev ? 'تم تعليم المحاضرة كمُراجَعة ✓' : 'تم إلغاء علامة المراجعة');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'delCourseGrade': {
      try {
        await api(`/api/course-grades/${encodeURIComponent(v)}/delete`, 'POST', {});
        dbState.courseGrades = (dbState.courseGrades || []).filter((g) => g.id !== v);
        render();
        toast('تم حذف التقييم');
      } catch (err) { toast(err.message); }
      break;
    }
    case 'systemDiagnostics': {
      try {
        const d = await api('/api/system/diagnostics');
        const fmtKb = (b) => Math.round((Number(b || 0) / 1024) * 10) / 10 + ' KB';
        show('systemDiagnostics', 'تشخيص نظام مسار',
          '<div class="panel secondary" style="font-size:.86rem;line-height:1.75">' +
          '<div>الإصدار: <b dir="ltr">v' + esc(d.localVersion?.version || '') + '</b> (' + esc(d.localVersion?.build || '') + ')</div>' +
          '<div>قاعدة البيانات: <b>' + fmtKb(d.dbSizeBytes) + '</b> · ' + (d.taskCount || 0) + ' عنصر · ' + (d.courseCount || 0) + ' مادة</div>' +
          '<div>الملفات المحفوظة: <b>' + (d.fileCount || 0) + '</b> · اليتيمة: <b>' + (d.orphanFileCount || 0) + '</b> (' + fmtKb(d.orphanBytes) + ')</div>' +
          '<div>السحابة: <b>' + (d.cloudConnected ? 'متصل ✓' : 'غير متصل') + '</b>' + (d.lastCloudSyncError ? '<br><span class="warn">' + esc(d.lastCloudSyncError) + '</span>' : '') + '</div>' +
          '</div>' +
          (d.logTail ? '<details class="panel"><summary>آخر سطور السجل (masar.log)</summary><pre dir="ltr" style="font-size:.72rem;overflow:auto;max-height:220px;margin-top:8px">' + esc(d.logTail) + '</pre></details>' : '')
        );
      } catch (err) { toast('تعذر قراءة التشخيص: ' + err.message); }
      break;
    }
    case 'cleanupOrphans': {
      if (!confirm('هل تريد حذف الملفات اليتيمة غير المرتبطة بأي مهمة لتوفير المساحة؟')) break;
      try {
        const res = await api('/api/files/cleanup-orphans', 'POST', {});
        const mb = Math.round(((Number(res.freedBytes || 0)) / 1048576) * 100) / 100;
        toast('تم حذف ' + (res.deletedCount || 0) + ' ملف يتيم وتوفير ' + mb + ' MB ✓');
      } catch (err) { toast('تعذر التنظيف: ' + err.message); }
      break;
    }
    case 'more': {
      const moreItems = [
        ['grades', 'الدرجات والنتائج', 'الدرجات المرصودة وأعمال السنة'],
        ['whatsapp', 'جروبات واتساب', 'تنبيهات وملفات الجروبات'],
        ['courses', 'المواد الدراسية', 'إضافة وتعديل مواد الفصل'],
        ['timer', 'جلسات التركيز', 'مؤقّت بومودورو للمذاكرة'],
        ['semesters', 'الفصول الدراسية', 'تبديل أو إضافة فصل دراسي'],
        ['cloudSync', 'المزامنة السحابية', 'حالة الربط ونسخة الويب'],
        ['setting', 'الإعدادات', 'المظهر والسحب والتنبيهات']
      ];
      show('more', 'المزيد', '<div class="choices">' + moreItems.map(([k, title, sub]) =>
        '<button type="button" class="choice" data-act="' + k + '">' + icon(k === 'semesters' ? 'calendar' : k === 'cloudSync' ? 'bolt' : k) +
        '<span><strong>' + title + '</strong><small class="quiet" style="display:block">' + sub + '</small></span></button>'
      ).join('') + '</div>');
      break;
    }
    case 'close':
      close();
      break;
  }
}

// =========================================================
// GLOBAL EVENT DELEGATION
// =========================================================
document.addEventListener('click', (e) => {
  const clickedMore = e.target.closest('.te-more-wrap');
  $$('.te-more-wrap[open]').forEach((d) => {
    if (d !== clickedMore) d.removeAttribute('open');
  });
  if (clickedMore && e.target.closest('.te-menu-item')) {
    clickedMore.removeAttribute('open');
  }
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) action(b.dataset.act, b.dataset.v).catch((err) => toast(err?.message || 'تعذر تنفيذ الإجراء'));
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset?.reqToggle) {
    const [tid, rid] = el.dataset.reqToggle.split('|');
    const target = byId(tid);
    if (!target) return;
    const next = (target.requirements || []).map((r) => (r.id === rid ? { ...r, done: el.checked } : r));
    const res = await api(`/api/tasks/${tid}/update`, 'POST', { requirements: next });
    Object.assign(target, res.task);
    showDetail(target);
  } else if (el.id === 'attachFileInput') {
    const file = el.files?.[0];
    const tid = el.dataset.task;
    if (!file || !tid) return;
    try {
      const b64 = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(',')[1] || '');
        r.onerror = rej;
        r.readAsDataURL(file);
      });
      const up = await api('/api/files/upload', 'POST', {
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data: b64
      });
      const target = byId(tid);
      const next = [...(target.attachments || []), {
        id: 'att_' + Date.now(),
        name: file.name,
        originalUrl: '',
        localFileId: up.fileId,
        mimeType: file.type,
        sizeBytes: file.size
      }];
      const res = await api(`/api/tasks/${tid}/update`, 'POST', { attachments: next });
      Object.assign(target, res.task);
      render();
      showDetail(target);
      toast('تم حفظ الملف على جهازك وربطه بالمهمة');
    } catch (err) { toast('فشل إرفاق الملف: ' + err.message); }
    el.value = '';
  } else if (el.id === 'ocrImageInput') {
    const file = el.files?.[0];
    if (file) void runImageOcrFile(file);
    el.value = '';
  } else if (el.id === 'ocrTargetSelect') {
    ocrState.targetTaskId = String(el.value || '');
    refreshOcrDiffSlot();
  } else if (el.id === 'schedulePdfInput') {
    const file = el.files?.[0];
    if (!file) return;
    try {
      toast('جاري قراءة واستخراج جدول الامتحانات من الـ PDF...');
      const b64 = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(',')[1] || '');
        r.onerror = rej;
        r.readAsDataURL(file);
      });
      const parsed = await api('/api/schedule/parse-pdf', 'POST', { fileName: file.name, base64Data: b64 });
      const exList = Array.isArray(parsed.exams) ? parsed.exams : [];
      const hasMine = exList.some((x) => Boolean(x.matchedCourseId));
      pdfImportDraft = {
        fileId: parsed.fileId || '',
        fileName: parsed.fileName || file.name,
        exams: exList,
        tracks: Array.isArray(parsed.tracks) ? parsed.tracks : [],
        filterMode: hasMine ? 'mine' : 'all',
        trackFilter: '',
        hasText: parsed.hasText !== false,
        engine: parsed.engine || ''
      };
      pdfScheduleDialog();
      const mineCnt = exList.filter((x) => x.matchedCourseId).length;
      toast(exList.length
        ? 'تم استخراج ' + exList.length + ' امتحان' + (mineCnt ? ' (' + mineCnt + ' مطابقة لموادك ✓)' : '') + ' — راجع واضغط إضافة'
        : 'تم رفع الـ PDF — راجع التفاصيل لإضافة الامتحانات');
    } catch (err) { toast('تعذّرت قراءة ملف الـ PDF: ' + err.message); }
    el.value = '';
  } else if (el.id === 'backupImportInput') {
    const file = el.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      await api('/api/backup/import', 'POST', { data });
      await syncFromServer();
      close();
      render(true);
      toast('تمت استعادة النسخة الاحتياطية بنجاح');
    } catch (err) { toast('ملف غير صالح: ' + err.message); }
    el.value = '';
  } else if (el.id === 'appearancePhotoInput') {
    const file = el.files?.[0];
    if (!file || !/^image\/(jpeg|webp|png)$/i.test(file.type)) {
      if (file) toast('اختر صورة بصيغة JPG أو PNG أو WebP فقط');
      el.value = '';
      return;
    }
    if (localPhotoUrl) { try { URL.revokeObjectURL(localPhotoUrl); } catch {} }
    localPhotoUrl = URL.createObjectURL(file);
    document.body.style.setProperty('--photo', 'url("' + localPhotoUrl + '")');
    saveUiPrefs({ bg: 'photo' });
    nav();
    appearanceDrawer();
    el.value = '';
  } else if (el.dataset && el.dataset.prefKey) {
    saveUiPrefs({ [el.dataset.prefKey]: Boolean(el.checked) });
    render();
    appearanceDrawer();
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !dlg.open) {
    e.preventDefault();
    searchDialog();
    return;
  }
  if (dlg.open && popup === 'setting') {
    const activeTab = e.target?.closest?.('.settings-cats [role="tab"]');
    if (activeTab && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      const len = SETTINGS_CATEGORIES.length;
      const curIdx = SETTINGS_CATEGORIES.findIndex(([id]) => id === settingsTab);
      if (curIdx >= 0 && len > 0) {
        let nextIdx = curIdx;
        // RTL: visual left moves forward to next tab, visual right moves back to previous tab
        if (e.key === 'ArrowLeft') nextIdx = (curIdx + 1) % len;
        else if (e.key === 'ArrowRight') nextIdx = (curIdx - 1 + len) % len;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = len - 1;
        e.preventDefault();
        const nextId = SETTINGS_CATEGORIES[nextIdx][0];
        settingsDialog(nextId);
      }
    }
  }
});

document.addEventListener('dragstart', (e) => {
  const srcEl = e.target instanceof Element ? e.target : e.target?.parentElement;
  const card = srcEl?.closest?.('.kanban-card[data-task-id]');
  if (!card) return;
  draggingTaskId = card.dataset.taskId || '';
  card.classList.add('dragging');
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', draggingTaskId);
  }
});

document.addEventListener('dragover', (e) => {
  const col = e.target?.closest?.('.kanban-col[data-drop-status]');
  if (!col || !draggingTaskId) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  $$('.kanban-col.drag-over').forEach((el) => { if (el !== col) el.classList.remove('drag-over'); });
  col.classList.add('drag-over');
});

document.addEventListener('dragleave', (e) => {
  const col = e.target?.closest?.('.kanban-col[data-drop-status]');
  if (col && !col.contains(e.relatedTarget)) col.classList.remove('drag-over');
});

document.addEventListener('drop', (e) => {
  const col = e.target?.closest?.('.kanban-col[data-drop-status]');
  if (!col || !draggingTaskId) return;
  e.preventDefault();
  const nextStatus = col.dataset.dropStatus || '';
  const tid = draggingTaskId;
  col.classList.remove('drag-over');
  draggingTaskId = '';
  if (tid && nextStatus) void setTaskStatus(tid, nextStatus).catch(() => {});
});

document.addEventListener('dragend', () => {
  draggingTaskId = '';
  $$('.kanban-card.dragging').forEach((el) => el.classList.remove('dragging'));
  $$('.kanban-col.drag-over').forEach((el) => el.classList.remove('drag-over'));
});

document.addEventListener('change', (e) => {
  if (e.target && e.target.dataset && e.target.dataset.teamsCourseSelect === '1') {
    teamsCourseId = String(e.target.value || '');
    teamsPath = ['General'];
    teamsFileType = 'all';
    teamsSearch = '';
    render();
  }
});

let waSearchDeb = null;
let teamsSearchDeb = null;
document.addEventListener('input', (e) => {
  if (e.target && e.target.dataset && e.target.dataset.teamsSearch === '1') {
    const val = String(e.target.value || '');
    const caret = e.target.selectionStart;
    teamsSearch = val;
    clearTimeout(teamsSearchDeb);
    teamsSearchDeb = setTimeout(() => {
      render();
      const inp = document.querySelector('[data-teams-search="1"]');
      if (inp) {
        inp.focus();
        try { if (typeof caret === 'number') inp.setSelectionRange(caret, caret); } catch {}
      }
    }, 120);
    return;
  }
  if (e.target && e.target.id === 'studyNotesInput') {
    const ta = e.target;
    scheduleStudyNoteSave(ta.dataset.noteKey, ta.dataset.courseId, ta.dataset.docKey, ta.value);
    return;
  }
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
          renderAttachment: renderDesktopWaAttachment,
        });
      }
    }, 60);
  }
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const fd = new FormData(f);

  if (f.id === 'edit') {
    const title = String(fd.get('title') || '').trim();
    if (!title) {
      const i = f.querySelector('[name="title"]');
      i.value = '';
      i.reportValidity();
      return;
    }
    const typeVal = String(fd.get('type') || 'assignment');
    const when = String(fd.get('when') || '').trim();
    const hour = String(fd.get('hour') || '23:59').trim() || '23:59';
    let dueAt = '';
    if (when && typeVal !== 'material' && typeVal !== 'grade') {
      const parsed = new Date(when + 'T' + hour);
      if (!Number.isNaN(parsed.getTime())) dueAt = parsed.toISOString();
    }
    const payload = {
      title,
      courseId: String(fd.get('course') || ''),
      type: typeVal,
      dueAt,
      location: String(fd.get('location') || '').trim().slice(0, 240),
      seatNumber: String(fd.get('seatNumber') || '').trim().slice(0, 40),
      notes: String(fd.get('notes') || '').trim()
    };

    try {
      let saved;
      if (f.dataset.id) {
        const res = await api(`/api/tasks/${f.dataset.id}/update`, 'POST', payload);
        saved = res.task;
        const idx = dbState.tasks.findIndex((x) => x.id === saved.id);
        if (idx >= 0) dbState.tasks[idx] = saved;
      } else {
        const res = await api('/api/tasks', 'POST', payload);
        saved = res.task;
        dbState.tasks.push(saved);
      }
      clearAll();
      if (isMaterial(saved)) {
        close();
        screen = 'materials';
        matKindFilter = 'all';
        render(true);
        toast(f.dataset.id ? 'تم تعديل المحاضرة / الشرح' : 'تمت الإضافة لقسم المحاضرات والشرح');
      } else if (isGrade(saved)) {
        close();
        screen = 'grades';
        gradeKindFilter = 'all';
        render(true);
        toast(f.dataset.id ? 'تم تعديل الدرجات' : 'تمت الإضافة لقسم الدرجات');
      } else {
        tabState = isDone(saved) ? 'done' : 'active';
        const p = taskLocalParts(saved);
        if (p.hasDate) month = mon(p.day);
        if (late(saved)) showAllLate = true;
        go();
        const row = $('[data-id="' + CSS.escape(saved.id) + '"]');
        row?.scrollIntoView({ block: 'nearest' });
        row?.querySelector('.open-task')?.focus({ preventScroll: true });
        toast(f.dataset.id ? 'تم تعديل المهمة' : 'تمت إضافة المهمة');
      }
    } catch (err) { toast('فشل الحفظ: ' + err.message); }
  } else if (f.id === 'filter') {
    courseFilter = String(fd.get('course') || '');
    typeFilter = String(fd.get('type') || '');
    chosen = String(fd.get('day') || '');
    search = String(fd.get('q') || '').trim();
    if (chosen) month = mon(chosen);
    go();
  } else if (f.id === 'lookup') {
    clearAll();
    search = String(fd.get('q') || '').trim();
    if (!semesterTasks().some((t) => matches(t) && isDone(t) === (tabState === 'done')) && semesterTasks().some(matches)) {
      tabState = tabState === 'done' ? 'active' : 'done';
    }
    go();
  } else if (f.id === 'addCourseForm') {
    const name = String(fd.get('cname') || '').trim();
    if (!name) return;
    try {
      const res = await api('/api/courses', 'POST', {
        name,
        code: String(fd.get('ccode') || '').trim(),
        color: pickCourseColor,
        icon: pickCourseIcon
      });
      dbState.courses.push(res.course);
      pickCourseColor = REF_PALETTE[dbState.courses.length % REF_PALETTE.length];
      pickCourseIcon = REF_ICONS[dbState.courses.length % REF_ICONS.length];
      aside();
      coursesDialog();
      toast('تمت إضافة المادة');
    } catch (err) { toast(err.message); }
  } else if (f.id === 'addSemForm') {
    const name = String(fd.get('semName') || '').trim();
    if (!name) return;
    try {
      await api('/api/semesters', 'POST', { name });
      clearAll();
      await syncFromServer();
      semestersDialog();
      render();
      toast('تم إنشاء الفصل الدراسي');
    } catch (err) { toast(err.message); }
  } else if (f.id === 'addReqForm') {
    const tid = f.dataset.id;
    const text = String(fd.get('reqText') || '').trim();
    if (!text) return;
    const target = byId(tid);
    if (!target) return;
    try {
      const next = [...(target.requirements || []), { id: 'req_' + Date.now(), text, done: false }];
      const res = await api(`/api/tasks/${tid}/update`, 'POST', { requirements: next });
      Object.assign(target, res.task);
      showDetail(target);
    } catch (err) { toast('تعذرت إضافة المتطلب: ' + err.message); }
  } else if (f.id === 'waChatComposerForm') {
    const grp = String(fd.get('groupName') || '').trim().slice(0, 120);
    const txt = String(fd.get('text') || '').trim().slice(0, 2000);
    if (!grp || !txt || ['__proto__', 'constructor', 'prototype'].includes(grp.toLowerCase())) return;
    try {
      const res = await api('/api/whatsapp/chat/message', 'POST', { groupName: grp, text: txt });
      if (res && res.ok && res.chat) {
        const targetKey = String(res.chat.groupName || grp).trim().slice(0, 120);
        if (targetKey && !['__proto__', 'constructor', 'prototype'].includes(targetKey.toLowerCase())) {
          dbState.whatsappChats = { ...(dbState.whatsappChats || {}), [targetKey]: res.chat };
        }
        waAutoScrollPending = true;
        render();
        $('#waChatComposerForm input[name="text"]')?.focus();
      }
    } catch (err) { toast('تعذر إرسال الملاحظة: ' + err.message); }
  } else if (f.id === 'addWaGroupForm') {
    const g = String(fd.get('waGroup') || '').trim();
    if (!g) return;
    try {
      const cur = Array.isArray(dbState.settings.monitoredWhatsAppGroups) ? dbState.settings.monitoredWhatsAppGroups : [];
      if (!cur.includes(g)) {
        const next = [...cur, g];
        await api('/api/settings', 'POST', { monitoredWhatsAppGroups: next });
        dbState.settings.monitoredWhatsAppGroups = next;
      }
      autoSyncDialog();
      toast('تمت إضافة الجروب للمراقبة التلقائية');
    } catch (err) { toast('تعذرت إضافة الجروب: ' + err.message); }
  } else if (f.id === 'quickTgForm') {
    const telegramBotToken = String(fd.get('telegramBotToken') || '').trim();
    const geminiApiKey = String(fd.get('geminiApiKey') || '').trim();
    const hasTgToken = Boolean(telegramBotToken || dbState.settings.hasTelegramBotToken);
    try {
      await api('/api/settings', 'POST', { telegramBotToken, geminiApiKey, telegramEnabled: hasTgToken });
      await syncFromServer();
      autoSyncDialog();
      toast('تم حفظ الإعدادات ✓');
    } catch (err) { toast('فشل الحفظ: ' + err.message); }
  } else if (f.id === 'importPdfExamsForm') {
    readPdfDraftFromDOM();
    const chosenExams = (pdfImportDraft.exams || []).filter((e) => e.selected && e.date).map((e) => ({
      title: e.title, courseId: e.matchedCourseId || '', date: e.date,
      startTime: e.startTime || '09:00', endTime: e.endTime || '',
      building: e.building || '', room: e.room || '', notes: e.notes || ''
    }));
    if (!chosenExams.length) { toast('اختر امتحاناً واحداً على الأقل مع تاريخ صحيح'); return; }
    try {
      const res = await api('/api/schedule/import-exams', 'POST', {
        fileId: pdfImportDraft.fileId,
        fileName: pdfImportDraft.fileName || 'جدول الفاينال.pdf',
        exams: chosenExams
      });
      await syncFromServer();
      pdfImportDraft = { fileId: '', fileName: '', exams: [], tracks: [], filterMode: 'mine', trackFilter: '', hasText: true, engine: '' };
      close();
      tabState = 'active';
      go();
      toast('تمت إضافة ' + res.addedCount + ' امتحان وتفعيل التنبيهات ✓' + (res.updatedCount ? ' (وتحديث ' + res.updatedCount + ')' : ''));
    } catch (err) { toast('فشل استيراد الامتحانات: ' + err.message); }
  } else if (f.id === 'reminderRulesForm') {
    const rules = readDraftRulesFromDOM();
    try {
      const res = await api('/api/settings', 'POST', { reminderRules: rules });
      dbState.settings.reminderRules = res.settings.reminderRules;
      toast('تم حفظ جدول التنبيهات المخصص وتفعيله على الكمبيوتر والموبايل ✓');
      settingsDialog();
    } catch (err) { toast('فشل الحفظ: ' + err.message); }
  } else if (f.id === 'desktopFbForm') {
    const rawCfg = String(fd.get('fbConfigText') || '').trim();
    const hostingUrl = String(fd.get('hostingUrl') || '').trim();
    const parsedCfg = parseFirebaseConfigInput(rawCfg);
    if (!parsedCfg) { toast('تأكد من لصق كود firebaseConfig (يجب أن يحتوي على apiKey و projectId)'); return; }
    try {
      await api('/api/cloud/config', 'POST', { firebaseConfig: parsedCfg, firebaseHostingUrl: hostingUrl });
      await syncFromServer();
      cloudSyncDialog();
      toast('تم حفظ إعدادات Firebase وتحديث مجلد الموبايل تلقائياً ✓ اضغط الآن تسجيل الدخول بجوجل');
    } catch (err) { toast('فشل الحفظ: ' + err.message); }
  } else if (f.id === 'pdfSearchForm') {
    const q = String(fd.get('q') || '').trim();
    pdfSearchQuery = q;
    if (q.length < 2) {
      pdfSearchResults = null;
      render();
      return;
    }
    try {
      const res = await api('/api/pdfs/search?q=' + encodeURIComponent(q));
      pdfSearchResults = Array.isArray(res.results) ? res.results : [];
      render();
    } catch (err) { toast('تعذر البحث داخل الـ PDF: ' + err.message); }
  } else if (f.id === 'pdfLibrarySettingsForm') {
    const autoDownloadPdfs = f.querySelector('[name="autoDownloadPdfs"]')?.checked !== false;
    const pdfLibraryDir = String(fd.get('pdfLibraryDir') || '').trim();
    const maxAutoPdfMb = Math.max(1, Math.min(50, Number(fd.get('maxAutoPdfMb') || 25) || 25));
    try {
      await api('/api/settings', 'POST', { autoDownloadPdfs, pdfLibraryDir, maxAutoPdfMb });
      await syncFromServer();
      settingsDialog('sync');
      toast('تم حفظ إعدادات مكتبة الـ PDF ✓');
    } catch (err) { toast('فشل الحفظ: ' + err.message); }
  } else if (f.id === 'integrationsForm') {
    const geminiApiKey = String(fd.get('geminiApiKey') || '').trim();
    const geminiAutoReview = f.querySelector('[name="geminiAutoReview"]')?.checked ?? true;
    const telegramBotToken = String(fd.get('telegramBotToken') || '').trim();
    const telegramChatId = String(fd.get('telegramChatId') || '').trim();
    const hasTgToken = Boolean(telegramBotToken || dbState.settings.hasTelegramBotToken);
    const dailyDigestEnabled = f.querySelector('[name="dailyDigestEnabled"]')?.checked || false;
    const rawDigestHour = String(fd.get('dailyDigestHour') ?? '').trim();
    const dailyDigestHour = rawDigestHour === '' ? 8 : Math.max(0, Math.min(23, Number(rawDigestHour) || 8));
    try {
      await api('/api/settings', 'POST', {
        geminiApiKey,
        geminiAutoReview,
        telegramBotToken,
        telegramChatId,
        telegramEnabled: Boolean(hasTgToken && telegramChatId),
        dailyDigestEnabled,
        dailyDigestHour
      });
      await syncFromServer();
      settingsDialog();
      toast('تم حفظ إعدادات الربط');
    } catch (err) { toast(err.message); }
  } else if (f.id === 'addCourseGradeForm') {
    const courseId = String(fd.get('courseId') || '').trim();
    const title = String(fd.get('title') || '').trim();
    const earned = Number(fd.get('earned'));
    const max = Number(fd.get('max'));
    if (!title || !Number.isFinite(earned) || !Number.isFinite(max) || max <= 0) {
      toast('تأكد من إدخال بيانات الدرجة بشكل صحيح');
      return;
    }
    try {
      const res = await api('/api/course-grades', 'POST', { courseId, title, earned, max });
      dbState.courseGrades = [...(dbState.courseGrades || []), res.entry];
      render();
      toast('تمت إضافة الدرجة وحساب الفاينال المطلوب ✓');
    } catch (err) { toast(err.message); }
  } else if (f.id === 'ocrBatchForm') {
    const rows = ocrState.rows || [];
    let updatedCnt = 0;
    let createdCnt = 0;
    try {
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
          const upd = {
            courseId: pv.patch.courseId,
            location: pv.patch.location,
            seatNumber: pv.patch.seatNumber,
            notes: pv.patch.notes,
          };
          if (pv.patch.dueAt) upd.dueAt = pv.patch.dueAt;
          const res = await api('/api/tasks/' + encodeURIComponent(target.id) + '/update', 'POST', upd);
          const ti = dbState.tasks.findIndex((x) => x.id === res.task.id);
          if (ti >= 0) dbState.tasks[ti] = res.task;
          updatedCnt++;
        } else {
          const res = await api('/api/tasks', 'POST', {
            semesterId: activeSemester()?.id,
            title: editedRow.title,
            courseId: editedRow.courseId,
            type: 'exam',
            dueAt: editedRow.dueAt,
            location: editedRow.location,
            seatNumber: editedRow.seatNumber,
            notes: editedRow.notes,
            sourceType: 'ocr',
            sourceName: 'مسح جدول امتحانات (OCR)',
          });
          dbState.tasks.push(res.task);
          createdCnt++;
        }
      }
      close(); render(true);
      toast('تم تحديث ' + updatedCnt + ' امتحان (القاعة والمقعد)' + (createdCnt ? ' وإضافة ' + createdCnt + ' جديد' : '') + ' ✓');
    } catch (err) { toast('تعذر حفظ الجدول: ' + err.message); }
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
    try {
      if (ocrState.mode === 'merge' && ocrState.targetTaskId) {
        const target = byId(ocrState.targetTaskId);
        if (!target) { toast('اختر المهمة المطلوب تحديثها'); return; }
        const pv = window.MasarImageOcr.computeMergePreview(target, ocrState.parsed, {
          title, courseId: courseVal, type: typeVal, dueAt, notes: notesVal, location: locVal, seatNumber: seatVal, requirements: ocrState.parsed?.requirements || []
        });
        const updatePayload = {
          courseId: pv.patch.courseId,
          type: pv.patch.type,
          notes: pv.patch.notes,
        };
        if (pv.patch.dueAt) updatePayload.dueAt = pv.patch.dueAt;
        if (pv.patch.location) updatePayload.location = pv.patch.location;
        if (pv.patch.seatNumber) updatePayload.seatNumber = pv.patch.seatNumber;
        if (pv.newRequirements.length) {
          updatePayload.requirements = [
            ...(target.requirements || []),
            ...pv.newRequirements.map((txt, idx) => ({ id: 'req_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).slice(2, 6), text: txt, done: false }))
          ];
        }
        const res = await api('/api/tasks/' + encodeURIComponent(target.id) + '/update', 'POST', updatePayload);
        const idx = dbState.tasks.findIndex((x) => x.id === res.task.id);
        if (idx >= 0) dbState.tasks[idx] = res.task;
        close(); render(true);
        toast('تم تحديث المهمة ودمج المعلومات الجديدة ✓');
      } else {
        const payload = {
          semesterId: activeSemester()?.id,
          title, courseId: courseVal, type: typeVal, dueAt, location: locVal, seatNumber: seatVal, notes: notesVal,
          requirements: ocrState.parsed?.requirements || [],
          sourceType: 'ocr', sourceName: 'مسح صورة (OCR)'
        };
        const res = await api('/api/tasks', 'POST', payload);
        dbState.tasks.push(res.task);
        close();
        if (isMaterial(res.task)) screen = 'materials';
        else if (isGrade(res.task)) screen = 'grades';
        render(true);
        toast('تمت إضافة المهمة من الصورة ✓');
      }
    } catch (err) { toast('تعذر الحفظ: ' + err.message); }
  }
});

// Paste image directly into OCR dialog (Ctrl+V)
document.addEventListener('paste', (e) => {
  if (!dlg.open || popup !== 'ocr') return;
  const items = [...(e.clipboardData?.items || [])];
  const imgItem = items.find((it) => it.kind === 'file' && /^image\//i.test(it.type));
  if (imgItem) {
    const file = imgItem.getAsFile();
    if (file) { e.preventDefault(); void runImageOcrFile(file); }
  }
});

// =========================================================
// BOOTSTRAP
// =========================================================
async function syncFromServer() {
  const data = await api('/api/state');
  dbState = data;
  window.MASAR_IS_FRIEND_DIST = Boolean(dbState.system?.isFriendDistribution);
  compact = Boolean(dbState.settings.compact);
  sort = ['time', 'subject', 'reverse'].includes(dbState.settings.sort) ? dbState.settings.sort : 'time';
  seen = String(dbState.settings.seenAlertsDate || '');
  if (window.MasarUiCore) {
    uiPrefs = window.MasarUiCore.normalizeUiPrefs(dbState.settings.uiPrefs);
    timerPresetMins = window.MasarUiCore.normalizeDuration(dbState.settings.focusDuration || 25);
  }
  if (data.activity) activityState = data.activity;
  if (!dbState.studyNotes || typeof dbState.studyNotes !== 'object') dbState.studyNotes = {};
  focusSession = dbState.settings.focusSession || null;
  if (!focusSession) {
    try {
      const localTimer = JSON.parse(localStorage.getItem('msr.desktop.timer') || 'null');
      if (localTimer && byId(localTimer.id) && !isDone(byId(localTimer.id))) focusSession = localTimer;
    } catch {}
  }
  oldLate = activeTasks().filter(late).length;
  if (dbState.system?.syncVersion) lastKnownSyncVersion = dbState.system.syncVersion;
}

function applyHashRoute() {
  const h = String(location.hash || '');
  if (h === '#study') { screen = 'study'; return true; }
  if (h === '#month' || h === '#calendar') { screen = 'agenda'; plannerView = 'month'; return true; }
  if (h.startsWith('#task=')) {
    const tid = decodeURIComponent(h.slice(6));
    const target = byId(tid);
    if (target) { showDetail(target); return true; }
  }
  return false;
}
window.addEventListener('hashchange', () => {
  if (loadState === 'ready' && applyHashRoute()) { close(); render(true); }
});
window.addEventListener('masar:studio-closed', () => {
  if (loadState !== 'ready') return;
  syncFromServer().then(() => {
    if (typeof refreshFileStorageMap === 'function') refreshFileStorageMap();
    render();
  }).catch(() => {});
});
setInterval(async () => {
  if (document.hidden || loadState !== 'ready') return;
  try {
    const res = await api('/api/activity/status');
    if (res && res.activity) {
      const prev = JSON.stringify(activityState);
      activityState = res.activity;
      if (JSON.stringify(activityState) !== prev) nav();
    }
  } catch {}
}, 8000);

async function boot() {
  loadState = 'loading';
  render();
  try {
    await syncFromServer();
    if (window.MasarPersonalGrades) {
      window.MasarPersonalGrades.bindEvents(() => ({
        courses: semesterCourses(),
        render: () => render(),
        onProfileSaved: (prof, pg) => {
          dbState.settings = dbState.settings || {};
          dbState.settings.studentProfile = prof;
          dbState.myGradesCache = pg;
        },
      }));
    }
    loadState = 'ready';
    applyHashRoute();
    render();
    if (
      !dbState.settings?.onboardingCompleted
      && !(dbState.courses || []).length
      && !(dbState.tasks || []).length
      && !dbState.settings?.cloudConnected
    ) {
      onboardingDialog();
    }
    if (!dbState.system?.isFriendDistribution) {
      setTimeout(async () => {
        try {
          const chk = await api('/api/cloud/version-check');
          if (dbState.system) dbState.system.webVersionCheck = chk;
          render();
        } catch {}
      }, 1500);
    }
  } catch (err) {
    loadState = 'error';
    loadErrorMsg = err.message || 'Server unavailable';
    render();
  }
}

window.addEventListener('masar:catalog-synced', async () => {
  try {
    await syncFromServer();
    render();
  } catch {}
});

window.addEventListener('masar:open-courses', () => {
  coursesDialog();
});

window.addEventListener('masar:copy-firestore-rules', () => {
  void action('copyFirestoreRules');
});

window.addEventListener('masar:open-autosync', () => {
  autoSyncDialog();
});

window.addEventListener('masar:open-onboarding', () => {
  onboardingDialog();
});

void boot();
