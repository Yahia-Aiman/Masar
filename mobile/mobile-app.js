'use strict';

import * as sbAdapter from './masar-supabase-adapter.js';
const IS_SUPABASE_MODE = Boolean(sbAdapter.getSupabaseConfig());
if (IS_SUPABASE_MODE && typeof window !== 'undefined') {
  window.MasarSupabasePhase1 = {
    getContext: () => sbAdapter.getPhase1Context(),
    getMyBoundGrades: () => sbAdapter.getMyBoundGrades(),
    bindUniversityId: (univId, claimCode) => sbAdapter.bindUniversityId(univId, claimCode),
    bindMyStudentId: (progId, univId) => sbAdapter.bindMyStudentId(progId, univId),
    setMyAnonymity: (isAnon) => sbAdapter.setMyAnonymity(isAnon),
    getCourseLeaderboard: (offId, viewScope, secFilter) => sbAdapter.getCourseLeaderboard(offId, viewScope, secFilter),
    getOverallLeaderboard: (termId, viewScope, secFilter) => sbAdapter.getOverallLeaderboard(termId, viewScope, secFilter),
    adminUpdateCourseGradeConfig: (offId, cfg) => sbAdapter.adminUpdateCourseGradeConfig(offId, cfg),
    adminUpdateAppSettings: (id, cohortId, updates) => sbAdapter.adminUpdateAppSettings(id, cohortId, updates),
    adminFetchUsersAndIdentities: () => sbAdapter.adminFetchUsersAndIdentities(),
    adminUnbindStudentIdentity: (siId, reason) => sbAdapter.adminUnbindStudentIdentity(siId, reason),
    adminInspectStudent: (siId, termId) => sbAdapter.adminInspectStudent(siId, termId),
    adminFetchAuditLogs: (act, tbl) => sbAdapter.adminFetchAuditLogs(act, tbl),
    adminExportBackupJson: () => sbAdapter.adminExportBackupJson(),
    adminFetchGradeBatches: (offId) => sbAdapter.adminFetchGradeBatches(offId),
    adminStageGradeBatch: (offId, rows) => sbAdapter.adminStageGradeBatch(offId, rows),
    adminPublishGradeBatch: (batchId) => sbAdapter.adminPublishGradeBatch(batchId),
    adminRollbackGradeBatch: (batchId) => sbAdapter.adminRollbackGradeBatch(batchId),
    createFriendSquad: (name, termId) => sbAdapter.createFriendSquad(name, termId),
    previewFriendSquadByCode: (code) => sbAdapter.previewFriendSquadByCode(code),
    joinFriendSquad: (code) => sbAdapter.joinFriendSquad(code),
    sendSquadInviteById: (squadId, univId) => sbAdapter.sendSquadInviteById(squadId, univId),
    getMySquadInvites: () => sbAdapter.getMySquadInvites(),
    respondSquadInvite: (invId, action) => sbAdapter.respondSquadInvite(invId, action),
    leaveFriendSquad: (squadId) => sbAdapter.leaveFriendSquad(squadId),
    removeSquadMember: (squadId, siId) => sbAdapter.removeSquadMember(squadId, siId),
    regenerateSquadInviteCode: (squadId) => sbAdapter.regenerateSquadInviteCode(squadId),
    toggleSquadInvites: (squadId, enabled) => sbAdapter.toggleSquadInvites(squadId, enabled),
    deleteFriendSquad: (squadId) => sbAdapter.deleteFriendSquad(squadId),
    getMyFriendSquads: (termId) => sbAdapter.getMyFriendSquads(termId),
    getSquadLeaderboard: (squadId, termId, offId) => sbAdapter.getSquadLeaderboard(squadId, termId, offId),
  };
}

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const APP_VERSION = '4.0.0';
const APP_BUILD = '2027.01.02.49';
const safeHttpUrl = (u) => {
  const s = String(u || '').trim();
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    const parsed = new URL(s);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname || parsed.username || parsed.password) return '';
    return parsed.href;
  } catch { return ''; }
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

const icon = (k, cls = '', sz = 20) => {
  const C = window.MasarUiCore;
  if (C && typeof C.iconSvg === 'function') {
    const svg = C.iconSvg(k, sz);
    return cls ? svg.replace('<svg ', '<svg class="' + cls + '" ') : svg;
  }
  return '<svg aria-hidden="true" class="ic ' + cls + '" viewBox="0 0 24 24">' + (art[k] || art.file) + '</svg>';
};
$$('[data-icon]').forEach((e) => e.insertAdjacentHTML('afterbegin', icon(e.dataset.icon)));

const esc = (x) => String(x ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const pad = (x) => ('0' + x).slice(-2);
const nowDate = () => (window.MasarUiCore && typeof window.MasarUiCore.getNow === 'function') ? window.MasarUiCore.getNow() : new Date();
const nowMs = () => nowDate().getTime();
const dateKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const asDate = (s) => new Date(s + 'T12:00');
const dayAt = (n, d = nowDate()) => dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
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
function extractDriveFileId(rawUrl) {
  const safe = safeHttpUrl(rawUrl);
  if (!safe) return '';
  try {
    const u = new URL(safe);
    const host = u.hostname.toLowerCase();
    if (host !== 'drive.google.com' && host !== 'docs.google.com') return '';
    const mPath = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{6,128})/);
    if (mPath) return mPath[1];
    const idParam = u.searchParams.get('id') || '';
    if (/^[A-Za-z0-9_-]{6,128}$/.test(idParam)) return idParam;
  } catch {}
  return '';
}
function driveDirectDownloadUrl(rawUrl) {
  const safe = safeHttpUrl(rawUrl);
  if (!safe) return '';
  const did = extractDriveFileId(safe);
  if (did) return 'https://drive.google.com/uc?export=download&id=' + did;
  return safe;
}
function buildMobilePreview(a) {
  if (!a) return null;
  const name = String(a.name || '');
  const isImg = /\.(png|jpe?g|webp|gif|bmp)$/i.test(name);
  const raw = safeHttpUrl(a.previewUrl || a.originalUrl || '');
  const did = extractDriveFileId(raw) || (/^[A-Za-z0-9_-]{10,}$/.test(String(a.driveFileId || '')) ? String(a.driveFileId) : '');
  if (did) {
    return {
      mode: 'drive',
      isImg,
      driveFileId: did,
      url: 'https://drive.google.com/file/d/' + did + '/preview',
      viewUrl: 'https://drive.google.com/file/d/' + did + '/view',
      downloadUrl: 'https://drive.google.com/uc?export=download&id=' + did,
      name
    };
  }
  if (a.localFileId) {
    return { mode: 'cloud', isImg, localFileId: a.localFileId, fallbackUrl: safeHttpUrl(a.originalUrl || ''), name };
  }
  if (!raw) return null;
  try {
    const parsedHost = new URL(raw).hostname.toLowerCase();
    if (parsedHost === 'sharepoint.com' || parsedHost.endsWith('.sharepoint.com') || parsedHost === 'teams.microsoft.com' || parsedHost.endsWith('.teams.microsoft.com') || parsedHost === 'teams.cloud.microsoft') {
      let view = raw;
      const dl = raw.match(/^(https:\/\/[^/]+).*?SourceUrl=([^&]+)/i);
      if (dl) { try { view = dl[1] + decodeURIComponent(dl[2]); } catch {} }
      const safeView = safeHttpUrl(view) || raw;
      return { mode: 'external', url: safeView, name };
    }
  } catch {}
  if (isImg) return { mode: 'img', url: raw, name };
  if (/\.pdf(\?|$)/i.test(raw)) return { mode: 'external', url: raw, name };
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
  if (!courseObj) return { name: 'عام', shortName: 'عام', full: 'مهام عامة', color: '#959fb9', icon: 'file', alias: 'عام' };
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
// OFFLINE-FIRST LOCAL STATE & FIREBASE CLOUD ENGINE
// =========================================================
const LS_STATE = 'masar.pwa.state.v3';
const LS_FBCFG = 'masar.pwa.fbcfg.v1';
const LS_PENDING = 'masar.pwa.pendingPush';
const LS_SENT_NTF = 'masar.pwa.sentNotifs';
const LS_STUDY_PHOTO = 'masar.pwa.photo.v1';
const defaultUiPrefs = () => (window.MasarUiCore && typeof window.MasarUiCore.DEFAULT_UI_PREFS === 'object')
  ? { ...window.MasarUiCore.DEFAULT_UI_PREFS }
  : { bg: 'glow', density: 'normal', exam: true, upcoming: true, progress: true, focus: true, bigTimer: false, flip: false, reverse: false, listMode: 'day' };
const normalizeUiPrefsSafe = (raw) => (window.MasarUiCore && typeof window.MasarUiCore.normalizeUiPrefs === 'function')
  ? window.MasarUiCore.normalizeUiPrefs(raw)
  : { ...defaultUiPrefs(), ...(raw && typeof raw === 'object' ? raw : {}) };
const normalizeDurSafe = (v) => (window.MasarUiCore && typeof window.MasarUiCore.normalizeDuration === 'function')
  ? window.MasarUiCore.normalizeDuration(v)
  : ([15, 25, 45, 60].includes(Number(v)) ? Number(v) : 25);

const NOTE_FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
function normalizeMobileStudyNotes(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k || '').trim().slice(0, 180);
    if (!key || NOTE_FORBIDDEN.has(key.toLowerCase()) || !v || typeof v !== 'object') continue;
    out[key] = {
      key,
      text: String(v.text || '').slice(0, 20000),
      courseId: String(v.courseId || '').slice(0, 80),
      docKey: String(v.docKey || '').slice(0, 120),
      updatedAt: String(v.updatedAt || '').slice(0, 60)
    };
  }
  return out;
}
function mergeMobileStudyNotes(locRaw, cldRaw) {
  const loc = normalizeMobileStudyNotes(locRaw);
  const cld = normalizeMobileStudyNotes(cldRaw);
  const merged = {};
  let needPush = false;
  for (const key of new Set([...Object.keys(loc), ...Object.keys(cld)])) {
    const l = loc[key];
    const c = cld[key];
    if (l && !c) { merged[key] = l; needPush = true; continue; }
    if (c && !l) { merged[key] = c; continue; }
    const lTs = parseTs(l.updatedAt);
    const cTs = parseTs(c.updatedAt);
    if (cTs > lTs + 500) {
      merged[key] = c;
    } else if (lTs > cTs + 500) {
      merged[key] = l; needPush = true;
    } else {
      merged[key] = (l.text || !c.text) ? l : c;
    }
  }
  return { notes: merged, needPush };
}
function compactStudyNotesForCloud(rawNotes) {
  const src = normalizeMobileStudyNotes(rawNotes);
  const out = {};
  const keys = Object.keys(src).sort((a, b) => parseTs(src[b].updatedAt) - parseTs(src[a].updatedAt));
  const enc = new TextEncoder();
  let used = 0;
  for (const k of keys) {
    const item = src[k];
    const bytes = enc.encode(JSON.stringify(item)).length;
    if (used + bytes > 120000) break;
    out[k] = item;
    used += bytes;
  }
  return out;
}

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
      focusDuration: 25,
      uiPrefs: defaultUiPrefs(),
      activeSemesterId: 'sem_current',
      updatedAt: now
    },
    semesters: [{ id: 'sem_current', name: 'الفصل الدراسي الحالي', status: 'active', createdAt: now, updatedAt: now }],
    courses: [],
    tasks: [],
    courseGrades: [],
    whatsappChats: {},
    studyNotes: {},
    catalog: { version: 1, updatedAt: now, courses: [] },
    enrolledCourseIds: [],
    enrolledUpdatedAt: '',
    deletedIds: {}
  };
}

function loadLocalState() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_STATE) || 'null');
    if (raw && typeof raw === 'object' && Array.isArray(raw.tasks)) {
      const def = defaultState();
      const s = { ...def.settings, ...(raw.settings || {}) };
      s.uiPrefs = normalizeUiPrefsSafe(s.uiPrefs);
      s.focusDuration = normalizeDurSafe(s.focusDuration);
      return {
        ...def,
        ...raw,
        settings: s,
        semesters: raw.semesters?.length ? raw.semesters : def.semesters,
        courses: Array.isArray(raw.courses) ? raw.courses : [],
        tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
        whatsappChats: (raw.whatsappChats && typeof raw.whatsappChats === 'object') ? raw.whatsappChats : {},
        studyNotes: normalizeMobileStudyNotes(raw.studyNotes),
        catalog: (raw.catalog && typeof raw.catalog === 'object' && Array.isArray(raw.catalog.courses))
          ? raw.catalog
          : { version: 1, updatedAt: def.updatedAt, courses: [] },
        enrolledCourseIds: Array.isArray(raw.enrolledCourseIds) ? raw.enrolledCourseIds : [],
        enrolledUpdatedAt: String(raw.enrolledUpdatedAt || '').slice(0, 60),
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
let initialCloudExtrasUid = '';
let swReg = null;
let deferredInstallPrompt = null;
let lastDialogKind = '';
let popup = '';
let timerPresetMins = normalizeDurSafe(dbState.settings?.focusDuration);
let uiPrefs = normalizeUiPrefsSafe(dbState.settings?.uiPrefs);
const SAFE_PHOTO_DATA_URL_RE = /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;
let localPhotoUrl = '';
try {
  const savedPhoto = localStorage.getItem(LS_STUDY_PHOTO) || '';
  if (SAFE_PHOTO_DATA_URL_RE.test(savedPhoto)) localPhotoUrl = savedPhoto;
  else if (savedPhoto) localStorage.removeItem(LS_STUDY_PHOTO);
} catch {}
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

function mergeCloudSnapshot(cloudSnap, opts = {}) {
  if (!cloudSnap || typeof cloudSnap !== 'object') return { needPush: true, newlyArrived: [] };
  const forceGradesFromCloud = Boolean(opts && opts.forceGradesFromCloud);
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
  const snRes = mergeMobileStudyNotes(dbState.studyNotes, cloudSnap.studyNotes);
  dbState.studyNotes = snRes.notes;
  dbState.deletedIds = mergedDel;
  if (parseTs(cloudSnap.settings?.updatedAt) > parseTs(dbState.settings?.updatedAt) + 500) {
    const keepLocalPhoto = uiPrefs.bg === 'photo';
    const nextPrefs = normalizeUiPrefsSafe(cloudSnap.settings?.uiPrefs || uiPrefs);
    if (keepLocalPhoto && nextPrefs.bg === 'glow' && localPhotoUrl) nextPrefs.bg = 'photo';
    const prevProf = dbState.settings?.studentProfile;
    const mergedSettings = { ...dbState.settings, ...cloudSnap.settings, uiPrefs: nextPrefs, focusDuration: normalizeDurSafe(cloudSnap.settings?.focusDuration ?? timerPresetMins) };
    if (IS_SUPABASE_MODE) {
      if (prevProf && prevProf.universityId) mergedSettings.studentProfile = prevProf;
      else delete mergedSettings.studentProfile;
    }
    dbState.settings = mergedSettings;
  }
  uiPrefs = normalizeUiPrefsSafe(dbState.settings.uiPrefs);
  timerPresetMins = normalizeDurSafe(dbState.settings.focusDuration);
  if (!dbState.semesters.some((s) => s.id === dbState.settings.activeSemesterId) && dbState.semesters.length) {
    dbState.settings.activeSemesterId = dbState.semesters[0].id;
  }
  compact = Boolean(dbState.settings.compact);
  sort = ['time', 'subject', 'reverse'].includes(dbState.settings.sort) ? dbState.settings.sort : 'time';
  const delChanged = JSON.stringify(mergedDel) !== JSON.stringify(cloudSnap.deletedIds || {});
  const settingsNewer = parseTs(dbState.settings?.updatedAt) > parseTs(cloudSnap.settings?.updatedAt) + 500;
  let catPulled = false;
  let catNeedPush = false;
  if (cloudSnap.catalog && typeof cloudSnap.catalog === 'object' && Array.isArray(cloudSnap.catalog.courses)) {
    const locCat = dbState.catalog && Array.isArray(dbState.catalog.courses) ? dbState.catalog : { version: 1, updatedAt: '', courses: [] };
    const cldCat = cloudSnap.catalog;
    const locVer = Number(locCat.version) || 1;
    const cldVer = Number(cldCat.version) || 1;
    if ((cldCat.courses.length && !locCat.courses.length) || cldVer > locVer || (cldVer === locVer && parseTs(cldCat.updatedAt) > parseTs(locCat.updatedAt) + 500)) {
      dbState.catalog = cldCat;
      catPulled = true;
    } else if ((locCat.courses.length && !cldCat.courses.length) || locVer > cldVer || (locVer === cldVer && parseTs(locCat.updatedAt) > parseTs(cldCat.updatedAt) + 500)) {
      catNeedPush = true;
    }
  } else if (dbState.catalog?.courses?.length) {
    catNeedPush = true;
  }
  let enrPulled = false;
  if (Array.isArray(cloudSnap.enrolledCourseIds)) {
    const locEnr = Array.isArray(dbState.enrolledCourseIds) ? [...new Set(dbState.enrolledCourseIds.map(String).filter(Boolean))] : [];
    const cldEnr = [...new Set(cloudSnap.enrolledCourseIds.map(String).filter(Boolean))];
    const sameSet = locEnr.length === cldEnr.length && locEnr.every((x) => cldEnr.includes(x));
    const locEnrRaw = String(dbState.enrolledUpdatedAt || '').slice(0, 60);
    const cldEnrRaw = String(cloudSnap.enrolledUpdatedAt || '').slice(0, 60);
    const locEnrTs = parseTs(locEnrRaw);
    const cldEnrTs = parseTs(cldEnrRaw);
    if (sameSet) {
      if (cldEnrTs > locEnrTs) dbState.enrolledUpdatedAt = cldEnrRaw;
      else if (locEnrTs > cldEnrTs + 500) catNeedPush = true;
    } else if (cldEnrTs > 0 && locEnrTs === 0) {
      dbState.enrolledCourseIds = cldEnr;
      dbState.enrolledUpdatedAt = cldEnrRaw;
      enrPulled = true;
    } else if (locEnrTs > 0 && cldEnrTs === 0) {
      catNeedPush = true;
    } else if (cldEnrTs > locEnrTs + 500) {
      dbState.enrolledCourseIds = cldEnr;
      dbState.enrolledUpdatedAt = cldEnrRaw;
      enrPulled = true;
    } else if (locEnrTs > cldEnrTs + 500) {
      catNeedPush = true;
    } else {
      // Legacy tie without enrolledUpdatedAt: never silently shrink N -> 1
      if (cldEnr.length > locEnr.length) {
        dbState.enrolledCourseIds = cldEnr;
        dbState.enrolledUpdatedAt = isoNow();
        enrPulled = true;
      } else {
        dbState.enrolledUpdatedAt = isoNow();
        catNeedPush = true;
      }
    }
  }
  if (!IS_SUPABASE_MODE && cloudSnap.myGradesCache && typeof cloudSnap.myGradesCache === 'object') {
    const hasPendingLocal = localStorage.getItem(LS_PENDING) === '1';
    const locMgTs = parseTs(dbState.myGradesCache?.syncedAt || dbState.myGradesCache?.profile?.updatedAt || '');
    const cldMgTs = parseTs(cloudSnap.myGradesCache?.syncedAt || cloudSnap.myGradesCache?.profile?.updatedAt || '');
    const shouldForce = Boolean(forceGradesFromCloud && !hasPendingLocal);
    if (shouldForce || !dbState.myGradesCache || cldMgTs > locMgTs + 500) {
      dbState.myGradesCache = cloudSnap.myGradesCache;
      if (window.MasarPersonalGrades?.setSyncedData) {
        window.MasarPersonalGrades.setSyncedData(cloudSnap.myGradesCache, false);
      } else if (window.MasarPersonalGrades?.saveOfflineCache) {
        window.MasarPersonalGrades.saveOfflineCache(cloudSnap.myGradesCache);
      }
    }
  }
  // Deduplicate courses sharing the same catalogCourseId (prefer non-crs_cat_ canonical ID)
  {
    const byCat = new Map();
    const remap = new Map();
    const deduped = [];
    for (const c of (Array.isArray(dbState.courses) ? dbState.courses : [])) {
      if (!c || typeof c !== 'object') continue;
      const catRef = String(c.catalogCourseId || '').trim();
      const cid = String(c.id || '').trim();
      if (!catRef) { deduped.push(c); continue; }
      if (!byCat.has(catRef)) {
        byCat.set(catRef, c);
        deduped.push(c);
      } else {
        const ex = byCat.get(catRef);
        const exSyn = String(ex.id || '').startsWith('crs_cat_');
        const curSyn = cid.startsWith('crs_cat_');
        if (exSyn && !curSyn) {
          remap.set(String(ex.id || ''), cid);
          const idx = deduped.indexOf(ex);
          if (idx >= 0) deduped[idx] = c;
          byCat.set(catRef, c);
        } else {
          remap.set(cid, String(ex.id || ''));
        }
      }
    }
    if (remap.size > 0) {
      dbState.courses = deduped;
      dbState.tasks = (Array.isArray(dbState.tasks) ? dbState.tasks : []).map((t) => (
        t && remap.has(String(t.courseId || '')) ? { ...t, courseId: remap.get(String(t.courseId)) } : t
      ));
      catNeedPush = true;
    }
  }
  saveLocalState(false);
  if (enrPulled) {
    try {
      window.MasarIDB?.setKV?.('enrolled_course_ids', dbState.enrolledCourseIds);
      window.MasarIDB?.setKV?.('enrolled_updated_at', dbState.enrolledUpdatedAt || '');
      if (window.MasarCatalog?.syncEnrolledFromCatalog) {
        window.MasarCatalog.syncEnrolledFromCatalog({ reconcileRemovals: true });
        dbState = loadLocalState();
      }
    } catch {}
  }
  return { needPush: sRes.needPush || cRes.needPush || tRes.needPush || gRes.needPush || chatsNeedPush || snRes.needPush || catNeedPush || delChanged || settingsNewer || localStorage.getItem(LS_PENDING) === '1', newlyArrived };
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
    try {
      const diskRaw = JSON.parse(localStorage.getItem(LS_STATE) || 'null');
      if (diskRaw && typeof diskRaw === 'object') {
        const diskEnrTs = parseTs(diskRaw.enrolledUpdatedAt || '');
        const memEnrTs = parseTs(dbState.enrolledUpdatedAt || '');
        if (diskEnrTs > memEnrTs) {
          dbState = loadLocalState();
        }
      }
    } catch {}
    updateSyncPill('idle', 'جاري المزامنة...');
    const ref = fbModules.doc(fbDb, 'users', currentUser.uid, 'masar', 'state');
    const cloudSettings = {
      ...dbState.settings,
      focusDuration: normalizeDurSafe(dbState.settings?.focusDuration ?? timerPresetMins),
      uiPrefs: { ...uiPrefs, bg: uiPrefs.bg === 'photo' ? 'glow' : uiPrefs.bg }
    };
    const snapObj = {
      schemaVersion: 3,
      updatedAt: isoNow(),
      settings: cloudSettings,
      semesters: dbState.semesters,
      courses: dbState.courses,
      tasks: dbState.tasks,
      courseGrades: dbState.courseGrades || [],
      whatsappChats: compactWhatsAppChatsForCloud(dbState.whatsappChats || {}),
      studyNotes: compactStudyNotesForCloud(dbState.studyNotes || {}),
      catalog: (dbState.catalog && typeof dbState.catalog === 'object' && Array.isArray(dbState.catalog.courses))
        ? dbState.catalog
        : { version: 1, updatedAt: isoNow(), courses: [] },
      enrolledCourseIds: Array.isArray(dbState.enrolledCourseIds) ? dbState.enrolledCourseIds : [],
      enrolledUpdatedAt: String(dbState.enrolledUpdatedAt || '').slice(0, 60),
      myGradesCache: dbState.myGradesCache || null,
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
    void reportUserPresence({ force: false });
    return { ok: true };
  } catch (err) {
    syncStatus.error = err?.message || String(err);
    updateSyncPill('err', 'فشلت المزامنة');
    void reportUserPresence({ force: true });
    return { ok: false, reason: syncStatus.error };
  }
}

let lastPresenceReportMs = 0;
function detectMobileDeviceType() {
  const ua = String(navigator.userAgent || '');
  const isStandalone = Boolean(
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true
  );
  if (/iPhone|iPad|iPod/i.test(ua)) return isStandalone ? 'iOS PWA' : 'iOS Web';
  if (/Android/i.test(ua)) return isStandalone ? 'Android PWA' : 'Android Web';
  return 'Mobile Web';
}

async function reportUserPresence({ force = false, diagNote = '' } = {}) {
  if (!navigator.onLine || !currentUser || !fbDb || !fbModules) {
    return { ok: false, reason: !navigator.onLine ? 'offline' : 'signed_out' };
  }
  const nowMsVal = Date.now();
  if (!force && nowMsVal - lastPresenceReportMs < 60000) {
    return { ok: true, throttled: true };
  }
  lastPresenceReportMs = nowMsVal;
  try {
    const catCourses = (dbState.catalog && Array.isArray(dbState.catalog.courses)) ? dbState.catalog.courses : [];
    const catMap = new Map(catCourses.filter((c) => c && c.id).map((c) => [String(c.id), String(c.name || c.code || c.id)]));
    const enrolledIds = Array.isArray(dbState.enrolledCourseIds)
      ? [...new Set(dbState.enrolledCourseIds.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 60)
      : [];
    const enrolledNames = enrolledIds.map((cid) => String(catMap.get(cid) || cid).slice(0, 80)).slice(0, 60);
    const email = String(currentUser.email || '').trim().slice(0, 160);
    const profName = String(dbState.settings?.studentProfile?.universityId ? (dbState.settings?.studentProfile?.fullName || '') : '').trim();
    const displayName = (profName || String(currentUser.displayName || '').trim() || (email.includes('@') ? email.split('@')[0] : 'طالب مسار')).slice(0, 120);
    let appliedFuToken = '';
    try {
      appliedFuToken = String(localStorage.getItem('masar_applied_fu_token') || '').trim().slice(0, 64);
    } catch {}
    const cleanDiag = String(diagNote || '').replace(/\[fu:[^\]]+\]\s*/g, '').trim();
    const combinedDiag = (appliedFuToken ? ('[fu:' + appliedFuToken + ']' + (cleanDiag ? ' ' + cleanDiag : '')) : cleanDiag).slice(0, 600);
    // Keep exact keys whitelisted in firestore.rules (user_presence hasOnly) so writes never fail with PERMISSION_DENIED
    const payload = {
      uid: String(currentUser.uid),
      displayName,
      email,
      appBuild: String(APP_BUILD).slice(0, 40),
      deviceType: detectMobileDeviceType().slice(0, 40),
      catalogVersion: Number(dbState.catalog?.version || 0),
      enrolledCount: enrolledIds.length,
      enrolledCourseIds: enrolledIds,
      enrolledCourseNames: enrolledNames,
      hasUniversityId: Boolean(String(dbState.settings?.studentProfile?.universityId || '').trim()),
      lastSeenAt: isoNow().slice(0, 40),
      lastSyncAt: String(syncStatus.lastAt || isoNow()).slice(0, 40),
      lastSyncError: String(syncStatus.error || '').slice(0, 240),
      diagNote: combinedDiag,
    };
    if (IS_SUPABASE_MODE) {
      await sbAdapter.upsertPresence({
        user_id: String(currentUser.uid),
        display_name: displayName,
        email,
        app_build: String(APP_BUILD).slice(0, 40),
        device_type: detectMobileDeviceType().slice(0, 40),
        catalog_version: Number(dbState.catalog?.version || 0),
        enrolled_count: enrolledIds.length,
        enrolled_course_ids: enrolledIds,
        enrolled_course_names: enrolledNames,
        has_university_id: Boolean(String(dbState.settings?.studentProfile?.universityId || '').trim()),
        last_force_update_token: appliedFuToken,
        last_seen_at: isoNow().slice(0, 40),
        last_sync_at: String(syncStatus.lastAt || isoNow()).slice(0, 40),
        last_sync_error: String(syncStatus.error || '').slice(0, 240),
        diag_note: combinedDiag,
      });
      return { ok: true };
    }
    const pRef = fbModules.doc(fbDb, 'user_presence', currentUser.uid);
    await fbModules.setDoc(pRef, payload);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err?.message || err || 'presence_failed') };
  }
}

let cachedCatalogOwnerUid = '';
let cachedCatalogAdminUids = [];
let adminCheckState = { uid: '', resolved: false, isAdmin: false, isOwner: false, promise: null };
let lastSignedInUid = '';
window.MASAR_REQUIRE_CLAIM_CODE = false;

function sanitizeStudentDisplayName(raw, maxLen = 80) {
  return String(raw || '')
    .replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function resetAdminState() {
  cachedCatalogOwnerUid = '';
  cachedCatalogAdminUids = [];
  adminCheckState = { uid: '', resolved: false, isAdmin: false, isOwner: false, promise: null };
  window.MASAR_IS_MOBILE_ADMIN = false;
}

function _syncMobileAdminFlag() {
  const uid = currentUser && currentUser.uid ? String(currentUser.uid) : '';
  const isAdm = Boolean(uid && (uid === cachedCatalogOwnerUid || cachedCatalogAdminUids.includes(uid)));
  window.MASAR_IS_MOBILE_ADMIN = isAdm;
  return isAdm;
}

async function clearUserSessionCaches() {
  resetAdminState();
  window.MASAR_REQUIRE_CLAIM_CODE = false;
  try { localStorage.removeItem(LS_STATE); } catch {}
  try { localStorage.removeItem(LS_PENDING); } catch {}
  try { localStorage.removeItem(LS_SENT_NTF); } catch {}
  try { localStorage.removeItem('masar.mygrades.cache.v1'); } catch {}
  try { localStorage.removeItem('masar.leaderboard.cache.v1'); } catch {}
  try { localStorage.removeItem('masar.leaderboard.viewerId.v1'); } catch {}
  try { window.MasarPersonalGrades?.clearCache?.(); } catch {}
  try { await window.MasarIDB?.clearAll?.(); } catch {}
  try { if ('caches' in window) await caches.delete(ALERTS_CACHE_NAME); } catch {}
  dbState = defaultState();
  knownTaskIds = new Set();
  firstSnapshotDone = false;
}

async function pullClaimPolicyFromCloud() {
  if (!navigator.onLine || !currentUser) return false;
  if (IS_SUPABASE_MODE) {
    try {
      const reqFlag = await sbAdapter.pullClaimPolicy();
      window.MASAR_REQUIRE_CLAIM_CODE = reqFlag;
      return reqFlag;
    } catch {
      return Boolean(window.MASAR_REQUIRE_CLAIM_CODE);
    }
  }
  if (!fbDb || !fbModules) return false;
  try {
    const polRef = fbModules.doc(fbDb, 'config', 'claim_policy');
    const polSnap = (typeof fbModules.getDocFromServer === 'function')
      ? await fbModules.getDocFromServer(polRef)
      : await fbModules.getDoc(polRef);
    const reqFlag = Boolean(polSnap && polSnap.exists && polSnap.exists() && polSnap.data()?.requireClaimCode === true);
    window.MASAR_REQUIRE_CLAIM_CODE = reqFlag;
    return reqFlag;
  } catch {
    return Boolean(window.MASAR_REQUIRE_CLAIM_CODE);
  }
}

async function resolveMobileAdminStatus({ forceServer = false } = {}) {
  if (!currentUser) {
    resetAdminState();
    return { resolved: true, isAdmin: false, isOwner: false };
  }
  if (IS_SUPABASE_MODE) {
    const uidSb = String(currentUser.uid || '');
    if (!forceServer && adminCheckState.uid === uidSb && adminCheckState.resolved) {
      window.MASAR_IS_MOBILE_ADMIN = adminCheckState.isAdmin;
      return { resolved: true, isAdmin: adminCheckState.isAdmin, isOwner: adminCheckState.isOwner };
    }
    const res = await sbAdapter.getAdminStatus();
    adminCheckState = { uid: uidSb, resolved: Boolean(res.resolved), isAdmin: Boolean(res.isAdmin), isOwner: Boolean(res.isOwner), promise: null };
    window.MASAR_IS_MOBILE_ADMIN = Boolean(res.isAdmin);
    return res;
  }
  if (!fbDb || !fbModules) {
    resetAdminState();
    return { resolved: true, isAdmin: false, isOwner: false };
  }
  const uid = String(currentUser.uid || '');
  if (!forceServer && adminCheckState.uid === uid && adminCheckState.resolved) {
    window.MASAR_IS_MOBILE_ADMIN = adminCheckState.isAdmin;
    return { resolved: true, isAdmin: adminCheckState.isAdmin, isOwner: adminCheckState.isOwner };
  }
  if (adminCheckState.uid === uid && adminCheckState.promise) {
    return adminCheckState.promise;
  }
  const p = (async () => {
    try {
      const cfgRef = fbModules.doc(fbDb, 'config', 'admins');
      const cfgSnap = (forceServer && typeof fbModules.getDocFromServer === 'function')
        ? await fbModules.getDocFromServer(cfgRef)
        : await fbModules.getDoc(cfgRef);
      const cData = (cfgSnap && cfgSnap.exists && cfgSnap.exists() ? cfgSnap.data() : null) || {};
      const ownerUid = String(cData.ownerUid || '').trim();
      const adminUids = Array.isArray(cData.adminUids) ? cData.adminUids.map((x) => String(x || '').trim()).filter(Boolean) : [];
      cachedCatalogOwnerUid = ownerUid;
      cachedCatalogAdminUids = adminUids;
      const isOwner = Boolean(ownerUid && uid === ownerUid);
      const isAdm = Boolean(isOwner || adminUids.includes(uid));
      adminCheckState = { uid, resolved: true, isAdmin: isAdm, isOwner, promise: null };
      window.MASAR_IS_MOBILE_ADMIN = isAdm;
      return { resolved: true, isAdmin: isAdm, isOwner };
    } catch (err) {
      const code = String(err?.code || err?.message || '').toLowerCase();
      // In Firestore rules, config/admins returns permission-denied to all non-admin users.
      if (code.includes('permission-denied') || code.includes('permission')) {
        cachedCatalogOwnerUid = '';
        cachedCatalogAdminUids = [];
        adminCheckState = { uid, resolved: true, isAdmin: false, isOwner: false, promise: null };
        window.MASAR_IS_MOBILE_ADMIN = false;
        return { resolved: true, isAdmin: false, isOwner: false };
      }
      // Network/transient error: mark unresolved so claim flow refuses to race!
      adminCheckState = { uid, resolved: false, isAdmin: false, isOwner: false, promise: null };
      window.MASAR_IS_MOBILE_ADMIN = false;
      return { resolved: false, isAdmin: false, isOwner: false };
    }
  })();
  adminCheckState = { uid, resolved: false, isAdmin: false, isOwner: false, promise: p };
  return p;
}

async function isCurrentUserCatalogOwner() {
  const res = await resolveMobileAdminStatus({ forceServer: false });
  return Boolean(res.resolved && res.isAdmin);
}

async function signInAdminWithPassword(username, password) {
  if (!fbAuth || !fbModules || typeof fbModules.signInWithEmailAndPassword !== 'function') {
    toast('سجّل الاتصال بـ Firebase أولاً ثم أعد المحاولة.');
    return { ok: false };
  }
  const rawUser = String(username || '').trim().toLowerCase();
  const rawPass = String(password || '').trim();
  if (!rawUser || rawPass.length < 12) {
    toast('بيانات دخول الأدمن غير صحيحة.');
    return { ok: false };
  }
  const authDom = String((fbConfig && fbConfig.authDomain) || '').trim().toLowerCase();
  const email = rawUser.includes('@') ? rawUser : (authDom ? (rawUser + '@' + authDom) : (rawUser + '@masar-admin.invalid'));
  try {
    await fbModules.signInWithEmailAndPassword(fbAuth, email, rawPass);
    resetAdminState();
    const admRes = await resolveMobileAdminStatus({ forceServer: true });
    await pullPublicCatalogFromCloud({ forceServer: true });
    await pullClaimPolicyFromCloud();
    if (admRes.isAdmin) {
      toast('تم دخول الأدمن ✓ — يمكنك الآن تعديل الرقم الجامعي ومعاينة أي طالب بحرية');
    } else {
      toast('بيانات دخول الأدمن غير صحيحة أو الحساب غير مفعّل في config/admins.');
    }
    if (lastDialogKind === 'cloud') cloudDialog();
    render();
    return { ok: true, isAdmin: admRes.isAdmin };
  } catch (err) {
    const code = String(err?.code || err?.message || '').toLowerCase();
    if (code.includes('operation-not-allowed')) {
      toast('فعّل Email/Password مرة واحدة من Firebase Console ← Authentication ← Sign-in method');
    } else {
      toast('بيانات دخول الأدمن غير صحيحة.');
    }
    return { ok: false };
  }
}

function purgeUnboundGradesClientState({ showToast = false } = {}) {
  const hadBound = Boolean(
    String(dbState.settings?.studentProfile?.universityId || '').trim() ||
    dbState.myGradesCache ||
    window.MasarPersonalGrades?.state?.data?.profile?.universityId
  );
  if (dbState.settings && typeof dbState.settings === 'object') {
    const nextSettings = { ...dbState.settings };
    delete nextSettings.studentProfile;
    nextSettings.updatedAt = isoNow();
    dbState.settings = nextSettings;
  }
  dbState.myGradesCache = null;
  try { localStorage.removeItem('masar.mygrades.cache.v1'); } catch {}
  try { localStorage.removeItem('masar.leaderboard.cache.v1'); } catch {}
  try { localStorage.removeItem('masar.leaderboard.viewerId.v1'); } catch {}
  try { window.MasarPersonalGrades?.clearCache?.(); } catch {}
  saveLocalState(false);
  if (showToast && hadBound) {
    toast('لم يعد هذا الرقم الجامعي مرتبطاً بحسابك — أدخل رقمك الصحيح للربط من جديد.');
  }
}

function applyBoundGradesPayload(bg) {
  if (!bg || !bg.ok || !bg.bound || !bg.university_id) return null;
  const officialName = String(bg.official_name || ('طالب #' + bg.university_id)).trim();
  const prof = {
    fullName: officialName,
    universityId: String(bg.university_id),
    locked: true,
    officialName: true,
    updatedAt: isoNow(),
  };
  dbState.settings = { ...(dbState.settings || {}), studentProfile: prof, updatedAt: isoNow() };
  const dataObj = (bg.payload && typeof bg.payload === 'object')
    ? { ...bg.payload, profile: prof }
    : {
        ok: true,
        needsOnboarding: false,
        profile: prof,
        courses: Array.isArray(bg.grades) ? bg.grades : [],
        summary: { totalEarned: 0, totalGradedMax: 0, percentage: 0, assessmentCount: 0, courseCount: 0 },
      };
  dbState.myGradesCache = dataObj;
  saveLocalState(false);
  try { window.MasarPersonalGrades?.setSyncedData?.(dataObj, false); } catch {}
  return dataObj;
}

function normalizeIdInputMobile(raw) {
  const map = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9','۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9' };
  return String(raw == null ? '' : raw)
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[٠-٩۰-۹]/g, (ch) => map[ch] || ch)
    .trim();
}

async function claimAndPullStudentGradesFromCloud(universityId, fullName, { forceServer = true, allowClaim = true, claimCode = '' } = {}) {
  if (!navigator.onLine) {
    return { ok: false, error: 'أنت أوفلاين حالياً — يلزم اتصال بالإنترنت لربط رقمك الجامعي وعرض درجاتك.' };
  }
  if (IS_SUPABASE_MODE) {
    if (!currentUser) return { ok: false, error: 'سجّل الدخول بحساب جوجل أولاً لربط رقمك الجامعي وعرض درجاتك.' };
    const cleanNum = normalizeIdInputMobile(universityId).replace(/[^0-9]/g, '');
    if (!allowClaim && window.MASAR_IS_MOBILE_ADMIN) {
      const sidAdm = normalizeIdInputMobile(universityId).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (!/^[A-Z0-9]{4,15}$/.test(sidAdm)) return { ok: false, error: 'رقم جامعي غير صالح.' };
      const admRes = await sbAdapter.claimAndFetchStudentGrades(sidAdm, '');
      if (!admRes || !admRes.ok) return { ok: false, error: (admRes && admRes.error) || 'تعذر جلب الدرجات.' };
      const admObj = (admRes.payload && typeof admRes.payload === 'object') ? { ...admRes.payload } : { ok: true, courses: [] };
      return { ok: true, data: admObj };
    }
    if (!/^[0-9]{5,10}$/.test(cleanNum)) {
      return { ok: false, error: 'أدخل رقم جامعي صحيح (أرقام فقط، 5 إلى 10 خانات).' };
    }
    const bindRes = await sbAdapter.bindUniversityId(cleanNum, claimCode);
    if (!bindRes || !bindRes.ok) {
      return {
        ok: false,
        code: (bindRes && bindRes.code) || '',
        lockedUniversityId: (bindRes && bindRes.linkedUniversityId) || '',
        error: (bindRes && bindRes.error) || 'تعذر ربط الرقم الجامعي بحسابك.',
      };
    }
    const bg = await sbAdapter.getMyBoundGrades();
    if (bg && bg.ok && bg.bound) {
      const dataObj = applyBoundGradesPayload(bg);
      return { ok: true, bound: true, profile: dataObj.profile, data: dataObj };
    }
    return { ok: false, error: (bg && bg.error) || 'تم الربط ولكن تعذر جلب الدرجات حالياً — اضغط تحديث.' };
  }
  if (!currentUser || !fbDb || !fbModules) {
    return { ok: false, error: 'سجّل الدخول بحساب جوجل أولاً لربط رقمك الجامعي وعرض درجاتك.' };
  }
  const sid = String(universityId || '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase();
  if (!/^[A-Z0-9]{4,15}$/.test(sid)) {
    return { ok: false, error: 'أدخل رقم جامعي صحيح (4 إلى 15 خانة، أرقام أساسية).' };
  }
  const cleanName = sanitizeStudentDisplayName(fullName || dbState.settings?.studentProfile?.fullName || '', 80);
  const cleanCode = String(claimCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  try {
    // Wait for definitive admin status BEFORE allowing any student writeBatch claim (prevents race!)
    const admRes = await resolveMobileAdminStatus({ forceServer });
    if (!admRes.resolved) {
      return { ok: false, error: 'تعذر التحقق من صلاحيات الحساب الآن — تحقق من الإنترنت وحاول مجدداً.' };
    }
    const isOwner = Boolean(admRes.isAdmin);
    const readDoc = async (ref) => (
      forceServer && typeof fbModules.getDocFromServer === 'function'
        ? fbModules.getDocFromServer(ref)
        : fbModules.getDoc(ref)
    );
    if (!isOwner) {
      const linkRef = fbModules.doc(fbDb, 'student_grade_links', currentUser.uid);
      const linkSnap = await readDoc(linkRef);
      if (linkSnap && linkSnap.exists && linkSnap.exists()) {
        const linkedSid = String(linkSnap.data()?.universityId || '')
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase();
        if (linkedSid && linkedSid !== sid) {
          dbState.settings = {
            ...(dbState.settings || {}),
            studentProfile: {
              fullName: cleanName,
              universityId: linkedSid,
              locked: true,
              updatedAt: isoNow(),
            },
            updatedAt: isoNow(),
          };
          saveLocalState(false);
          const lockedRes = await claimAndPullStudentGradesFromCloud(linkedSid, cleanName, { forceServer, allowClaim: false });
          if (lockedRes && lockedRes.ok && lockedRes.data) {
            window.MasarPersonalGrades?.setSyncedData?.(lockedRes.data, false);
          }
          return {
            ok: false,
            lockedUniversityId: linkedSid,
            data: (lockedRes && lockedRes.data) || dbState.myGradesCache || null,
            error: 'حسابك مرتبط نهائياً بالرقم الجامعي ' + linkedSid + ' ولا يمكن تغييره — تواصل مع الأدمن إذا كان هناك خطأ.',
          };
        }
      } else {
        if (!allowClaim) {
          return { ok: false, needsBinding: true };
        }
        const needCode = await pullClaimPolicyFromCloud();
        if (needCode && cleanCode.length < 6) {
          return { ok: false, error: 'أدخل كود التفعيل السري الخاص بك (من الأدمن) لربط رقمك الجامعي.' };
        }
        if (typeof fbModules.writeBatch !== 'function' || typeof fbModules.serverTimestamp !== 'function') {
          return { ok: false, error: 'تعذر تنفيذ الربط الذري الآمن — حدّث التطبيق ثم حاول مجدداً.' };
        }
        const gRefForClaim = fbModules.doc(fbDb, 'student_grades', sid);
        const tsVal = fbModules.serverTimestamp();
        const linkPayload = { uid: currentUser.uid, universityId: sid, claimedAt: tsVal };
        try {
          const batch = fbModules.writeBatch(fbDb);
          batch.set(linkRef, linkPayload);
          batch.update(gRefForClaim, { claimedUid: currentUser.uid, claimedAt: tsVal });
          if (needCode) {
            const secRef = fbModules.doc(fbDb, 'student_claim_secrets', sid);
            batch.update(secRef, { verifiedCode: cleanCode, claimedByUid: currentUser.uid, claimedAt: tsVal });
          }
          await batch.commit();
        } catch {
          return {
            ok: false,
            error: needCode
              ? 'تعذر ربط هذا الرقم — تحقق من صحة كود التفعيل أو تأكد أن الرقم غير مرتبط بحساب جوجل آخر.'
              : 'تعذر ربط هذا الرقم الجامعي — إما أنه غير مسجّل في كشوف الدرجات بعد أو مرتبط بالفعل بحساب جوجل آخر.',
          };
        }
      }
    }

    const gRef = fbModules.doc(fbDb, 'student_grades', sid);
    const gSnap = await readDoc(gRef);
    const profile = { fullName: cleanName, universityId: sid, locked: !isOwner, updatedAt: isoNow() };
    if (!gSnap || !gSnap.exists || !gSnap.exists()) {
      return { ok: true, profile, data: dbState.myGradesCache || null, missing: true };
    }
    const rawDoc = gSnap.data() || {};
    if (!rawDoc.payloadJson) {
      return { ok: true, profile, data: dbState.myGradesCache || null };
    }
    const parsed = JSON.parse(rawDoc.payloadJson);
    if (parsed && typeof parsed === 'object') {
      const merged = {
        ok: true,
        needsOnboarding: false,
        profile,
        courses: Array.isArray(parsed.courses) ? parsed.courses : [],
        summary: parsed.summary || { totalEarned: 0, totalGradedMax: 0, percentage: 0, assessmentCount: 0, courseCount: 0 },
        courseAnalytics: (parsed.courseAnalytics && typeof parsed.courseAnalytics === 'object') ? parsed.courseAnalytics : {},
        courseGradeConfigs: (parsed.courseGradeConfigs && typeof parsed.courseGradeConfigs === 'object') ? parsed.courseGradeConfigs : {},
        assessmentCategories: (parsed.assessmentCategories && typeof parsed.assessmentCategories === 'object') ? parsed.assessmentCategories : {},
        syncedAt: parsed.syncedAt || isoNow()
      };
      dbState.settings = { ...(dbState.settings || {}), studentProfile: profile, updatedAt: isoNow() };
      dbState.myGradesCache = merged;
      saveLocalState(false);
      window.MasarPersonalGrades?.setSyncedData?.(merged, false);
      return { ok: true, profile, data: merged };
    }
    return { ok: true, profile, data: dbState.myGradesCache || null };
  } catch (err) {
    const code = String(err?.code || err?.message || '').toLowerCase();
    if (code.includes('permission-denied') || code.includes('permission')) {
      return { ok: false, error: 'هذا الرقم الجامعي مرتبط بحساب جوجل آخر أو غير متاح لحسابك — تواصل مع الأدمن إذا كان هناك خطأ.' };
    }
    return { ok: false, error: 'تعذر تحديث الدرجات من السحابة حالياً.' };
  }
}

async function pullPublicLeaderboardFromCloud({ forceServer = true } = {}) {
  if (!navigator.onLine || !currentUser) {
    return { ok: false, error: 'أوفلاين أو غير مسجّل الدخول.' };
  }
  if (IS_SUPABASE_MODE) {
    const adm = await resolveMobileAdminStatus({ forceServer: false });
    const res = await sbAdapter.pullLeaderboard(Boolean(adm.isAdmin));
    if (!res || !res.ok) return res || { ok: false, error: 'تعذر جلب الليدربورد من Supabase.' };
    return {
      ok: true,
      payload: res.payload,
      peersHidden: Boolean(res.peersHidden),
      canTogglePeersHidden: Boolean(res.canTogglePeersHidden),
      viewerId: dbState.settings?.studentProfile?.universityId || '',
    };
  }
  if (!fbDb || !fbModules) {
    return { ok: false, error: 'أوفلاين أو غير مسجّل الدخول.' };
  }
  try {
    const lbRef = fbModules.doc(fbDb, 'public', 'leaderboard');
    const lbSnap = (forceServer && typeof fbModules.getDocFromServer === 'function')
      ? await fbModules.getDocFromServer(lbRef)
      : await fbModules.getDoc(lbRef);
    if (!lbSnap || !lbSnap.exists || !lbSnap.exists()) {
      return { ok: false, error: 'لم يُنشر الليدربورد بعد — اطلب من الأدمن مزامنة الدرجات.' };
    }
    const rawPj = lbSnap.data()?.payloadJson;
    if (!rawPj) return { ok: false, error: 'بيانات الليدربورد فارغة.' };
    const parsed = JSON.parse(rawPj);
    return {
      ok: true,
      payload: parsed,
      viewerId: dbState.settings?.studentProfile?.universityId || '',
    };
  } catch {
    return { ok: false, error: 'تعذر جلب الليدربورد من السحابة حالياً.' };
  }
}

async function pullPublicCatalogFromCloud({ forceServer = true } = {}) {
  if (!navigator.onLine || !currentUser || !fbDb || !fbModules) {
    return { ok: false, pulled: false };
  }
  try {
    const pubRef = fbModules.doc(fbDb, 'public', 'catalog');
    const pubSnap = (forceServer && typeof fbModules.getDocFromServer === 'function')
      ? await fbModules.getDocFromServer(pubRef)
      : await fbModules.getDoc(pubRef);
    if (!pubSnap || !pubSnap.exists || !pubSnap.exists()) {
      return { ok: true, pulled: false, count: 0 };
    }
    const pubPj = pubSnap.data()?.payloadJson;
    if (!pubPj) return { ok: true, pulled: false, count: 0 };
    const pubCat = JSON.parse(pubPj);
    if (pubCat && pubCat.forceUpdate && typeof pubCat.forceUpdate === 'object') {
      const triggered = await applyRemoteForceUpdateIfNeeded(pubCat.forceUpdate);
      if (triggered) return { ok: true, pulled: false, count: 0, forceUpdating: true };
    }
    if (!pubCat || !Array.isArray(pubCat.courses) || !pubCat.courses.length) {
      return { ok: true, pulled: false, count: 0 };
    }
    const locCat = (dbState.catalog && Array.isArray(dbState.catalog.courses))
      ? dbState.catalog
      : { version: 0, updatedAt: '', courses: [] };
    const pubVer = Number(pubCat.version || 1);
    const locVer = Number(locCat.version || 0);
    const pubTs = parseTs(pubCat.updatedAt || '');
    const locTs = parseTs(locCat.updatedAt || '');
    const pubCourses = pubCat.courses.filter((c) => c && c.published !== false);
    let pulled = false;
    if (locCat.courses.length === 0 || pubVer > locVer || (pubVer === locVer && pubTs > locTs)) {
      dbState.catalog = {
        version: Math.max(locVer, pubVer),
        updatedAt: pubCat.updatedAt || isoNow(),
        courses: pubCourses
      };
      dbState.settings = { ...(dbState.settings || {}), lastCatalogSyncAt: isoNow() };
      saveLocalState(false);
      pulled = true;
    } else {
      dbState.settings = { ...(dbState.settings || {}), lastCatalogSyncAt: isoNow() };
      saveLocalState(false);
    }
    const admResCat = await resolveMobileAdminStatus({ forceServer: false });
    const isCatalogOwner = Boolean(admResCat.isAdmin);
    const hasStaleExamSeat = !isCatalogOwner && Array.isArray(dbState.tasks) && dbState.tasks.some((t) =>
      t && t.catalogCourseId && (t.type === 'exam' || t.seatNumber) && (
        String(t.seatNumber || '').trim() !== '' ||
        /رقم\s*المقعد|القاعة\s*[:：]|Room\s+\w+|Floor\b|seat\s*(?:no\.?|number|#)/i.test(String(t.location || '') + ' ' + String(t.notes || ''))
      )
    );
    const missingEnrolledCourse = Array.isArray(dbState.enrolledCourseIds) && dbState.enrolledCourseIds.some((cid) => !dbState.courses.some((c) => c && (c.catalogCourseId === cid || c.id === cid || c.id === 'crs_cat_' + cid)));
    if ((pulled || missingEnrolledCourse || hasStaleExamSeat) && Array.isArray(dbState.enrolledCourseIds) && dbState.enrolledCourseIds.length > 0 && window.MasarCatalog?.syncEnrolledFromCatalog) {
      try {
        window.MasarCatalog.syncEnrolledFromCatalog({
          reconcileRemovals: false,
          overwriteExamDetails: !isCatalogOwner,
        });
        dbState = loadLocalState();
      } catch {}
    }
    return { ok: true, pulled, version: Number(dbState.catalog.version || 1), count: pubCourses.length };
  } catch {
    return { ok: false, pulled: false };
  }
}

async function pullStudentGradesFromCloud(universityId, { forceServer = true } = {}) {
  if (!navigator.onLine || !currentUser || !fbDb || !fbModules) {
    return { ok: false, skipped: true };
  }
  const existingName = String(dbState.settings?.studentProfile?.fullName || '').trim();
  let effectiveSid = String(universityId || dbState.settings?.studentProfile?.universityId || '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase();
  try {
    const isOwner = await isCurrentUserCatalogOwner();
    if (!isOwner) {
      const linkRef = fbModules.doc(fbDb, 'student_grade_links', currentUser.uid);
      const linkSnap = (forceServer && typeof fbModules.getDocFromServer === 'function')
        ? await fbModules.getDocFromServer(linkRef)
        : await fbModules.getDoc(linkRef);
      if (linkSnap && linkSnap.exists && linkSnap.exists()) {
        const linkedSid = String(linkSnap.data()?.universityId || '')
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase();
        if (/^[A-Z0-9]{4,15}$/.test(linkedSid)) {
          effectiveSid = linkedSid;
          dbState.settings = {
            ...(dbState.settings || {}),
            studentProfile: {
              fullName: existingName,
              universityId: linkedSid,
              locked: true,
              updatedAt: isoNow(),
            },
            updatedAt: isoNow(),
          };
          saveLocalState(false);
        }
      } else if (!/^[A-Z0-9]{4,15}$/.test(effectiveSid)) {
        return { ok: true, data: null, missing: true };
      }
    }
    if (!/^[A-Z0-9]{4,15}$/.test(effectiveSid)) {
      return { ok: false, skipped: true };
    }
    const res = await claimAndPullStudentGradesFromCloud(effectiveSid, existingName, { forceServer, allowClaim: true });
    if (res && !res.ok && !res.lockedUniversityId) {
      dbState.myGradesCache = null;
      saveLocalState(false);
    }
    return res;
  } catch (err) {
    const code = String(err?.code || err?.message || '').toLowerCase();
    if (code.includes('permission-denied') || code.includes('permission')) {
      return { ok: false, error: 'هذا الرقم الجامعي مرتبط بحساب جوجل آخر — تواصل مع الأدمن إذا كان هناك خطأ.' };
    }
    return { ok: false, error: 'تعذر تحديث الدرجات من السحابة حالياً.' };
  }
}

function syncFromLocalStorageAndPush() {
  dbState = loadLocalState();
  try { localStorage.setItem(LS_PENDING, '1'); } catch {}
  render();
  if (currentUser) {
    scheduleCloudPush();
    void reportUserPresence({ force: true });
  }
}

window.MasarMobileCloud = {
  pullPublicCatalog: pullPublicCatalogFromCloud,
  pullStudentGrades: pullStudentGradesFromCloud,
  schedulePush: syncFromLocalStorageAndPush
};

let activePullPromise = null;
async function pullStateFromCloudServer({ forceServer = true, skipRender = false } = {}) {
  if (!navigator.onLine) {
    return { ok: false, error: 'أنت أوفلاين حالياً — تحقق من اتصال الإنترنت.' };
  }
  if (IS_SUPABASE_MODE) {
    if (!currentUser) {
      return { ok: false, error: 'سجّل الدخول بحساب جوجل أولاً لمزامنة أحدث بياناتك.' };
    }
    if (activePullPromise) return activePullPromise;
    activePullPromise = (async () => {
      try {
        updateSyncPill('idle', 'جاري سحب التحديثات...');
        await resolveMobileAdminStatus({ forceServer }).catch(() => null);
        await pullClaimPolicyFromCloud().catch(() => {});
        const pubCat = await sbAdapter.pullPublicCatalog().catch(() => null);
        if (pubCat && Array.isArray(pubCat.courses) && pubCat.courses.length) {
          dbState.catalog = { version: Number(pubCat.version || 1), updatedAt: pubCat.updatedAt || isoNow(), courses: pubCat.courses.filter((c) => c && c.published !== false) };
          saveLocalState(false);
        }
        const bg = await sbAdapter.getMyBoundGrades();
        let dataOut = null;
        if (bg && bg.ok) {
          if (bg.bound) {
            dataOut = applyBoundGradesPayload(bg);
          } else {
            purgeUnboundGradesClientState({ showToast: true });
          }
        } else {
          syncStatus.error = (bg && bg.error) || 'bound_check_failed';
          updateSyncPill('err', 'فشل التحديث');
          return { ok: false, error: (bg && bg.error) || 'تعذر التحقق من حالة الربط حالياً.' };
        }
        syncStatus.lastAt = isoNow();
        syncStatus.error = '';
        updateSyncPill('live', 'متزامن ✓');
        void reportUserPresence({ force: false });
        if (!skipRender) render();
        return { ok: true, bound: Boolean(bg.bound), data: dataOut };
      } catch (err) {
        syncStatus.error = err?.message || String(err || 'network_error');
        updateSyncPill('err', 'فشل التحديث');
        return { ok: false, error: 'تعذر سحب أحدث البيانات — تحقق من الاتصال وحاول مجدداً.' };
      } finally {
        activePullPromise = null;
      }
    })();
    return activePullPromise;
  }
  if (!currentUser || !fbDb || !fbModules) {
    return { ok: false, error: 'سجّل الدخول بحساب جوجل أولاً لمزامنة أحدث بياناتك.' };
  }
  if (activePullPromise) return activePullPromise;
  activePullPromise = (async () => {
    try {
      updateSyncPill('idle', 'جاري سحب التحديثات...');
      const ref = fbModules.doc(fbDb, 'users', currentUser.uid, 'masar', 'state');
      const snap = (forceServer && typeof fbModules.getDocFromServer === 'function')
        ? await fbModules.getDocFromServer(ref)
        : await fbModules.getDoc(ref);
      let needPush = false;
      if (snap && snap.exists && snap.exists()) {
        const pj = snap.data()?.payloadJson;
        if (pj) {
          const cloudObj = JSON.parse(pj);
          const merged = mergeCloudSnapshot(cloudObj, { forceGradesFromCloud: localStorage.getItem(LS_PENDING) !== '1' });
          needPush = Boolean(merged.needPush);
          if (merged.newlyArrived && merged.newlyArrived.length > 0) notifyNewSyncedItems(merged.newlyArrived);
        }
      }
      // Pull Shared Public Catalog & Personal Student Grades (isolated per University ID)
      await pullPublicCatalogFromCloud({ forceServer });
      const gradeRes = await pullStudentGradesFromCloud(dbState.settings?.studentProfile?.universityId, { forceServer });
      if (window.MasarCatalog?.runAutoDeltaSync) {
        void window.MasarCatalog.runAutoDeltaSync(false).catch(() => {});
      }
      syncStatus.lastAt = isoNow();
      syncStatus.error = '';
      updateSyncPill('live', 'متزامن ✓');
      void reportUserPresence({ force: false });
      if (!skipRender) render();
      return {
        ok: true,
        needPush,
        data: (gradeRes && gradeRes.ok && gradeRes.data) ? gradeRes.data : (dbState.myGradesCache || null),
        gradeError: (gradeRes && !gradeRes.ok && gradeRes.error) ? gradeRes.error : ''
      };
    } catch (err) {
      syncStatus.error = err?.message || String(err || 'network_error');
      updateSyncPill('err', 'فشل التحديث');
      return { ok: false, error: 'تعذر سحب أحدث البيانات — تحقق من الاتصال وحاول مجدداً.' };
    } finally {
      activePullPromise = null;
    }
  })();
  return activePullPromise;
}

function updateSyncPill(kind, label) {
  syncStatus.kind = kind;
  syncStatus.label = label;
  const el = $('#syncPill');
  if (el) {
    el.className = 'sync-pill ' + (kind === 'live' ? 'live' : kind === 'offline' ? 'offline' : kind === 'err' ? 'err' : '');
    el.innerHTML = '<i class="sync-dot"></i><span>' + esc(label) + '</span>';
  }
  nav();
}

async function initFirebase() {
  if (IS_SUPABASE_MODE) {
    if (!navigator.onLine) {
      updateSyncPill('offline', 'أوفلاين ✓');
      render();
      return;
    }
    try {
      updateSyncPill('idle', 'جاري الاتصال بـ Supabase...');
      const sb = await sbAdapter.getSupabaseClient();
      if (!sb) { updateSyncPill('offline', 'اضغط للربط'); render(); return; }
      const { data: sessData } = await sb.auth.getSession();
      const applySbUser = async (rawUser) => {
        const u = sbAdapter.normalizeSupabaseUser(rawUser);
        currentUser = u;
        if (!u) {
          resetAdminState();
          lastSignedInUid = '';
          initialCloudExtrasUid = '';
          await clearUserSessionCaches();
          updateSyncPill('offline', 'سجّل بجوجل');
          render();
          return;
        }
        if (lastSignedInUid !== u.uid) {
          resetAdminState();
          initialCloudExtrasUid = '';
          if (lastSignedInUid) await clearUserSessionCaches();
        }
        lastSignedInUid = u.uid;
        updateSyncPill('live', 'متزامن ✓');
        if (initialCloudExtrasUid !== u.uid) {
          initialCloudExtrasUid = u.uid;
          await sbAdapter.claimLegacyMigration().catch(() => {});
          const admRes = await resolveMobileAdminStatus({ forceServer: true });
          await pullClaimPolicyFromCloud();
          const pubCat = await sbAdapter.pullPublicCatalog().catch(() => null);
          if (pubCat && Array.isArray(pubCat.courses) && pubCat.courses.length) {
            dbState.catalog = { version: Number(pubCat.version || 1), updatedAt: pubCat.updatedAt || isoNow(), courses: pubCat.courses.filter((c) => c && c.published !== false) };
            saveLocalState(false);
          }
          const cloudSt = await sbAdapter.pullUserState(u.uid).catch(() => null);
          if (cloudSt && typeof cloudSt === 'object') {
            try { mergeCloudSnapshot(cloudSt); } catch {}
          }
          const bg = await sbAdapter.getMyBoundGrades().catch(() => null);
          if (bg && bg.ok) {
            if (bg.bound) {
              applyBoundGradesPayload(bg);
            } else {
              purgeUnboundGradesClientState({ showToast: false });
            }
          }
          try {
            const lbRes = await sbAdapter.pullLeaderboard(Boolean(admRes.isAdmin));
            if (lbRes && lbRes.ok && lbRes.payload && window.MasarLeaderboardHub?.setPayload) {
              window.MasarLeaderboardHub.setPayload(lbRes.payload, {
                offline: false,
                viewerId: dbState.settings?.studentProfile?.universityId || '',
                peersHidden: Boolean(lbRes.peersHidden),
                canTogglePeersHidden: Boolean(lbRes.canTogglePeersHidden),
                overallRankSummary: window.MasarPersonalGrades?.state?.data?.overallRankSummary || null,
              });
            }
          } catch {}
          void reportUserPresence({ force: true });
        }
        render();
      };
      await applySbUser(sessData?.session?.user || null);
      sb.auth.onAuthStateChange((_ev, session) => {
        void applySbUser(session?.user || null);
      });
    } catch (err) {
      syncStatus.error = err?.message || String(err);
      updateSyncPill('err', 'خطأ Supabase');
      render();
    }
    return;
  }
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
      const nextUid = user && user.uid ? String(user.uid) : '';
      const switchedAccount = Boolean(lastSignedInUid && nextUid && lastSignedInUid !== nextUid);
      currentUser = user || null;
      resetAdminState();
      if (unsubSnapshot) { unsubSnapshot(); unsubSnapshot = null; }
      if (!user) {
        lastSignedInUid = '';
        initialCloudExtrasUid = '';
        void clearUserSessionCaches().then(() => {
          updateSyncPill('offline', 'سجّل بجوجل');
          render();
        });
        return;
      }
      if (switchedAccount) {
        initialCloudExtrasUid = '';
        void clearUserSessionCaches();
      }
      lastSignedInUid = nextUid;
      const ref = fsMod.doc(fbDb, 'users', user.uid, 'masar', 'state');
      unsubSnapshot = fsMod.onSnapshot(ref, (snap) => {
        let parseFailed = false;
        let needPush = false;
        const isLocalPendingEcho = Boolean(snap.metadata && snap.metadata.hasPendingWrites);
        if (snap.exists()) {
          const pj = snap.data()?.payloadJson;
          if (pj) {
            try {
              const cloudObj = JSON.parse(pj);
              const mergeRes = mergeCloudSnapshot(cloudObj);
              needPush = Boolean(mergeRes.needPush);
              if (mergeRes.newlyArrived.length > 0) notifyNewSyncedItems(mergeRes.newlyArrived);
            } catch (err) {
              parseFailed = true;
              syncStatus.error = err?.message || 'خطأ قراءة بيانات السحابة';
            }
          }
        } else if (dbState.tasks.length > 0 || dbState.courses.length > 0) {
          needPush = true;
        }
        if (needPush && !isLocalPendingEcho) scheduleCloudPush();
        firstSnapshotDone = true;
        checkUpcomingDeadlinesForMobileAlerts();
        syncStatus.lastAt = isoNow();
        if (parseFailed) {
          updateSyncPill('err', 'خطأ قراءة البيانات');
        } else {
          updateSyncPill(navigator.onLine ? 'live' : 'offline', navigator.onLine ? 'متزامن ✓' : 'أوفلاين ✓');
        }
        render();
        // Auto-pull Shared Public Catalog & Student Grades once per Google sign-in session
        if (navigator.onLine && initialCloudExtrasUid !== user.uid) {
          initialCloudExtrasUid = user.uid;
          void (async () => {
            await resolveMobileAdminStatus({ forceServer: true });
            await pullClaimPolicyFromCloud();
            const pc = await pullPublicCatalogFromCloud({ forceServer: true });
            const pg = await pullStudentGradesFromCloud(dbState.settings?.studentProfile?.universityId || '', { forceServer: true });
            let lbUpdated = false;
            try {
              const lbRes = await pullPublicLeaderboardFromCloud({ forceServer: true });
              if (lbRes && lbRes.ok && lbRes.payload && window.MasarLeaderboardHub?.setPayload) {
                lbUpdated = Boolean(window.MasarLeaderboardHub.setPayload(lbRes.payload, { offline: false, viewerId: lbRes.viewerId || '' }));
              }
            } catch {}
            if ((pc && pc.pulled) || (pg && pg.ok && pg.data) || lbUpdated) render();
            void reportUserPresence({ force: true });
          })();
        }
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
  if (IS_SUPABASE_MODE) {
    try {
      await sbAdapter.signInWithGoogle();
    } catch (err) {
      toast('تعذر تسجيل الدخول: ' + (err?.message || err));
    }
    return;
  }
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
const late = (t) => { if (isDone(t)) return false; const p = taskLocalParts(t); return p.hasDate && p.ms < nowMs(); };
const byTime = (a, b) => {
  const am = stamp(a), bm = stamp(b);
  if (Number.isNaN(am) && Number.isNaN(bm)) return String(a.id).localeCompare(String(b.id));
  if (Number.isNaN(am)) return 1;
  if (Number.isNaN(bm)) return -1;
  return am - bm || String(a.id).localeCompare(String(b.id));
};
const activeTasks = () => semesterDeliverables().filter((t) => !isDone(t)).sort(byTime);
const upcomingTasks = () => activeTasks().filter((t) => { const p = taskLocalParts(t); return p.hasDate && p.ms >= nowMs(); });

function diffWords(t) {
  if (isDone(t)) return 'مكتملة';
  const p = taskLocalParts(t);
  if (!p.hasDate) return 'بدون موعد';
  const diff = p.ms - nowMs();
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
let matSourceFilter = '';
let teamsCourseId = '';
let teamsPath = ['General'];
let teamsFileType = 'all';
let teamsSearch = '';
let gradeKindFilter = 'all';
let gradesSubTab = 'official';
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
let focusMode = 'timer'; // 'timer' | 'stopwatch'
try {
  if (localStorage.getItem('msr.mobile.focusMode') === 'stopwatch') focusMode = 'stopwatch';
} catch {}
let stopwatchSession = { startedAt: null, elapsedMs: 0, taskId: '', courseId: '' };
try {
  const rawSw = JSON.parse(localStorage.getItem('msr.mobile.stopwatch') || 'null');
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
  try { localStorage.setItem('msr.mobile.stopwatch', JSON.stringify(stopwatchSession)); } catch {}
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
    endedAt: isoNow(),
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
let pickCourseColor = REF_PALETTE[0];
let pickCourseIcon = REF_ICONS[0];
let viewMode = 'list';
try {
  const savedMode = localStorage.getItem('msr.mobile.viewMode');
  if (savedMode === 'board' || savedMode === 'list') viewMode = savedMode;
} catch {}
let celebrateTimer = null;
let draggingTaskId = null;
let plannerView = 'list';
try {
  const savedPv = localStorage.getItem('msr.plannerView');
  if (['list', 'cards', 'week', 'month', 'board'].includes(savedPv)) plannerView = savedPv;
} catch {}
let selectedDay = '';
let showDone = false;
let studyState = { taskId: '', courseId: '', attId: '', localFileId: '', attUrl: '', attName: '', dim: false, returnScreen: 'agenda', returnScroll: 0, noteStatus: '', noteError: '' };
let studyNoteDeb = null;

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
  const barEl = $('#bar');
  if (!barEl) return;
  const C = window.MasarUiCore;
  const curScreen = screen === 'calendar' ? 'agenda' : screen;
  const tabsDef = [
    ['agenda', 'cal', 'المخطط', false],
    ['materials', 'books', 'المحاضرات', false],
    ['grades', 'chart', 'الدرجات', false],
    ['whatsapp', 'chat', 'واتساب', true],
    ['study', 'headphones', 'وضع المذاكرة', false]
  ];
  const leftSec = focusSession ? remaining() : timerPresetMins * 60;
  const timerActive = Boolean(focusSession && (focusSession.end || leftSec !== focusSession.total));
  const swSec = stopwatchElapsedSec();
  const swActive = Boolean(stopwatchSession.startedAt || swSec > 0);
  const actErr = syncStatus.kind === 'err' && Boolean(syncStatus.error || syncStatus.label);
  const showIsland = timerActive || swActive || actErr;
  let islandCls = 'island';
  let islandInner = '';
  if (actErr) {
    islandCls += ' is-error';
    islandInner = icon('alert', '', 15) + '<span>' + esc(syncStatus.label || 'خطأ مزامنة') + '</span>';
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
  const sem = activeSemester();
  const avatarChar = (currentUser?.displayName || sem?.name || 'م').trim().charAt(0) || 'م';
  const unread = semesterTasks().filter((x) => !isDone(x) && !isMaterial(x) && !isGrade(x) && !isWaItem(x)).some((t) => {
    const p = taskLocalParts(t);
    return p.hasDate && p.day <= today();
  });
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
    '<button type="button" class="ico" data-act="search" aria-label="بحث" title="بحث">' + icon('search', '', 21) + '</button></div>';

  document.body.dataset.w = uiPrefs.bg || 'glow';
  document.body.dataset.d = uiPrefs.density || 'normal';
  if (uiPrefs.bg === 'photo' && localPhotoUrl && SAFE_PHOTO_DATA_URL_RE.test(localPhotoUrl)) {
    document.body.style.setProperty('--photo', 'url("' + localPhotoUrl + '")');
  } else if (uiPrefs.bg !== 'photo') {
    document.body.style.removeProperty('--photo');
  }
  document.body.classList.toggle('compact', uiPrefs.density === 'compact' || compact);
  document.documentElement.classList.toggle('light', dbState.settings.theme === 'light');
  const metaTheme = $('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = dbState.settings.theme === 'light' ? '#f5f4fa' : '#101016';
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
  // Show at most one onboarding banner on mobile home so Greeting + Planner stay above the fold
  if (!currentUser && navigator.onLine) {
    out += '<div class="cloud-banner"><div><strong>' + (fbConfig ? 'سجّل الدخول لمزامنة بياناتك' : 'استخدم مسار على أكتر من جهاز') + '</strong>' +
      '<p>' + (fbConfig ? 'سجّل الدخول بحساب جوجل لمزامنة المهام والمحاضرات والدرجات.' : 'بياناتك محفوظة في المتصفح ده. تقدر تربط أجهزتك لو عايز تزامنها.') + '</p></div>' +
      (fbConfig ? btn('googleLogin', 'تسجيل الدخول بجوجل', 'bolt', 'primary') : btn('cloudSync', 'إعداد الربط', 'setting', 'primary')) + '</div>';
  } else if (('Notification' in window) && Notification.permission === 'default') {
    out += '<div class="cloud-banner"><div><strong>فعّل إشعارات المواعيد</strong>' +
      '<p>عشان توصلك تنبيهات الامتحانات والتسليمات في شريط الإشعارات بصوت واهتزاز.</p></div>' +
      btn('enableNotifs', 'تفعيل الآن', 'bell', 'primary') + '</div>';
  } else if (deferredInstallPrompt) {
    out += '<div class="install-banner"><div><strong>ثبّت «مسار» كتطبيق على شاشة الموبايل</strong></div>' +
      btn('installPwa', 'تثبيت الآن', 'download', 'primary') + '</div>';
  }
  if (includeCountdown) out += finalsCountdownHTML();
  return out;
}

function finalsCountdownHTML() {
  const seenExamKeys = new Set();
  const finalsExams = semesterDeliverables()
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
  if (!finalsExams.length) return '';
  const todayMs = asDate(today()).getTime();
  return '<section class="panel finals-countdown" aria-label="العد التنازلي للفاينال">' +
    '<div class="finals-head"><strong>العد التنازلي للفاينال</strong><span class="count">' + finalsExams.length + '</span></div>' +
    '<div class="finals-grid">' + finalsExams.map((t) => {
      const p = taskLocalParts(t), ci = getCourseIdentity(courseById(t.courseId));
      const dLeft = Math.max(0, Math.round((asDate(p.day).getTime() - todayMs) / 86400000));
      const lbl = dLeft === 0 ? 'اليوم!' : dLeft === 1 ? 'غداً' : 'بعد ' + dLeft + ' ي';
      const titleMatch = String(t.title || '').match(/[—–-]\s*(.+)$/);
      const chipLabel = (titleMatch && titleMatch[1] && titleMatch[1].trim())
        ? getCourseIdentity({ name: titleMatch[1].trim(), code: '' }).shortName
        : (ci.shortName || ci.name);
      return '<button type="button" class="finals-chip" style="--tint:' + ci.color + '" data-act="detail" data-v="' + esc(t.id) + '" title="' + esc(t.title || ci.name) + '">' +
        '<span class="finals-days">' + esc(lbl) + '</span>' +
        '<span class="finals-title"><bdi>' + esc(chipLabel) + '</bdi></span>' +
        '<small class="finals-date">' + fullDate(p.day) + '</small></button>';
    }).join('') + '</div></section>';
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
  // Summary column is rendered directly inside #main on Planner List view only
}

function activeDayKey() {
  return selectedDay || chosen || today();
}

function saveUiPrefs(patch) {
  uiPrefs = normalizeUiPrefsSafe({ ...uiPrefs, ...patch });
  dbState.settings.uiPrefs = { ...uiPrefs };
  dbState.settings.updatedAt = isoNow();
  saveLocalState(true);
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
      '<div class="dial"><svg viewBox="0 0 240 120" class="ticks ticks-sw" data-mode="stopwatch">' + (C ? C.renderDialTicksSvg(cycleSec, 60) : '') + '</svg>' +
      '<div class="dialtext"><bdi class="digits clock-sw is-sw" dir="ltr">' + formatStopwatchClock(elapsedSec) + '</bdi><small>' + statusLbl + '</small></div></div>' +
      '<div class="row focus-acts">' +
      '<button type="button" class="soft" data-act="toggleStopwatch">' + icon(running ? 'pause' : 'play', '', 16) + btnLbl + '</button>' +
      ((running || elapsedSec > 0) ? '<button type="button" class="outline focus-finish-btn" data-act="finishStopwatch" title="إنهاء الجلسة وحفظ الوقت">' + icon('check', '', 16) + 'حفظ</button>' : '') +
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
    '<div class="dial"><svg viewBox="0 0 240 120" class="ticks" data-total="' + totalSec + '">' + (C ? C.renderDialTicksSvg(remSec, totalSec) : '') + '</svg>' +
    '<div class="dialtext"><bdi class="digits clock" dir="ltr">' + (C ? C.formatTimerClock(remSec) : fmt(remSec)) + '</bdi><small>' + statusLbl + '</small></div></div>' +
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
  const diffDays = p.hasDate && C ? C.calendarDayDiff(today(), p.day) : 0;
  const badge = p.hasDate && C ? C.relativeDaysArabic(diffDays) : 'قادم';
  const dateLbl = p.hasDate && C ? (C.formatArabicDate(p.day, false) + ' &nbsp;·&nbsp; ' + C.formatArabicTime(p.time)) : 'بدون وقت محدد';
  const examTitle = C?.examDisplayTitle ? C.examDisplayTitle(featured, ci.name) : ci.name;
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
  const diffDays = p.hasDate && C ? C.calendarDayDiff(today(), p.day) : null;
  const dayLbl = !p.hasDate ? 'بدون موعد' : diffDays === 0 ? 'اليوم' : diffDays === 1 ? 'غدًا' : diffDays < 0 ? 'متأخرة' : (asDate(p.day).getDate() + ' ' + months[asDate(p.day).getMonth()]);
  const examTitle = C?.examDisplayTitle ? C.examDisplayTitle(t, ci.name) : ci.name;
  const caption = t.type === 'exam' ? ('فاينال · ' + esc(examTitle)) : esc(t.title);
  const subTxt = (full && t.type !== 'exam') ? ('<small><bdi>' + esc(ci.name) + '</bdi></small>') : '';
  return '<button type="button" class="dueRow' + (full ? ' full' : '') + '" data-act="detail" data-v="' + esc(t.id) + '">' +
    '<i class="dot" style="--c:' + ci.color + '"></i>' +
    '<span class="grow">' + caption + subTxt + '</span>' +
    '<small>' + dayLbl + (p.hasDate && C ? ' · ' + C.formatArabicTime(p.time) : '') + '</small></button>';
}

function upcomingPanelHTML() {
  const C = window.MasarUiCore;
  const tasks = semesterTasks();
  const nMs = nowMs();
  const featured = (uiPrefs.exam && C) ? C.getFeaturedExam(tasks, nMs) : null;
  const next = C ? C.getSummaryUpcoming(tasks, featured, activeDayKey(), nMs, today()) : [];
  return '<section class="panel deadlineBox">' +
    (featured ? examCardHTML(featured) : '') +
    '<div class="dues"><div class="space"><h3>المواعيد القادمة</h3>' +
    '<button type="button" class="accent allDue" data-act="allDue">عرض الكل</button></div>' +
    (next.length ? next.map((t) => dueRowHTML(t, false)).join('') : '<small>لا توجد مواعيد أخرى</small>') +
    '</div></section>';
}

function coursesProgressPanelHTML() {
  const C = window.MasarUiCore;
  const rows = C ? C.getCourseProgressList(semesterCourses(), semesterTasks()) : [];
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
  const timeTxt = p.hasDate && C ? C.formatArabicTime(p.time) : 'بدون موعد';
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
  const overdueList = C ? C.getOverdueDeliverables(semesterTasks(), nowMs()) : [];
  const filterBtnLabel = courseFilter ? (courseById(courseFilter)?.name || 'مادة') : 'كل المواد';
  const listModeToggle = '<button type="button" class="filter" data-act="listMode" title="تبديل بين عرض اليوم وكل المواعيد">' + (isTimeline ? 'عرض اليوم' : 'كل المواعيد') + '</button>';
  const headerHTML = '<div class="space aghead wrap">' +
    '<h2 class="row tight">' + (isTimeline ? 'كل المواعيد' : (dayKey === today() ? 'مهام اليوم' : (C ? C.formatArabicDate(dayKey, false) : fullDate(dayKey)))) +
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
        const gl = gk === 'late' ? 'متأخرة' : gk.startsWith('s:') ? getCourseIdentity(courseById(gk.slice(2))).name : (gk === today() ? 'اليوم' : (C ? C.formatArabicDate(gk, true) : fullDate(gk, true)));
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
  const pvAtt = (t.attachments || []).find((a) => buildMobilePreview(a));
  const locPill = locationPillHTML(t);
  const icKey = t.type === 'exam' ? 'cap' : (ci.icon || 'file');
  const wavesSvg = isNearest ? '<div class="tl-waves" aria-hidden="true">' + waves.replace(/^<div[^>]*>|<\/div>$/g, '') + '</div>' : '';
  const metaParts = [
    sender ? '<bdi>' + esc(sender) + '</bdi>' : '',
    '<span>' + esc(typeLabel(t.type)) + '</span>',
    attCount ? '<span class="attach">' + icon('clip', '', 14) + ' ' + attCount + '</span>' : '',
  ].filter(Boolean).join(' · ');
  return '<article class="tl-entry' + (isNearest ? ' is-next' : '') + (isLate ? ' is-late' : '') + (good ? ' is-done' : '') + '" data-id="' + esc(t.id) + '" style="--c:' + ci.color + '">' +
    '<time class="tl-time"><strong>' + timeText + '</strong><small>' + esc(relText) + '</small></time>' +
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
  const dObj = C ? (C.parseDayKey(dayKey) || nowDate()) : nowDate();
  const weekKeys = C ? C.getWeekRange(dayKey) : [];
  const elig = semesterDeliverables().filter(matches);
  const dayTasks = (dk) => elig.filter((t) => taskLocalParts(t).day === dk).sort(byTime);

  const toolbarHtml = '<div class="space topline">' +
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
  if (plannerView === 'month' && C) {
    const cells = C.getMonthGridCells(dObj.getFullYear(), dObj.getMonth());
    const head = [6, 0, 1, 2, 3, 4, 5].map((i) => '<small>' + days[i] + '</small>').join('');
    const grid = cells.map((cell) => {
      const ts = dayTasks(cell.key);
      const chipsHtml = ts.slice(0, 2).map((t) => {
        const ci = getCourseIdentity(courseById(t.courseId));
        return '<span style="--c:' + ci.color + '">' + (t.type === 'exam' ? 'امتحان ' : '') + esc(ci.alias) + '</span>';
      }).join('') + (ts.length > 2 ? '+' + (ts.length - 2) : '');
      return '<button type="button" class="cell' + (cell.key === dayKey ? ' sel' : (!cell.inMonth ? ' out' : '')) + '" data-act="plannerDay" data-v="' + cell.key + '" aria-label="' + C.formatArabicDate(cell.key, true) + '">' + cell.dayNum + chipsHtml + '</button>';
    }).join('');
    bodyHtml = '<div class="calendar">' + head + grid + '</div>' + plannerAgendaHTML(dayKey, false);
  } else if (plannerView === 'week' && C) {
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
      ['done', 'مكتملة', 'todo', 'استرجاع']
    ];
    const allBoard = elig.sort(byTime);
    const colHtml = boardCols.map(([st, lbl, nextSt, actLbl]) => {
      const list = allBoard.filter((t) => (st === 'done' ? isDone(t) : st === 'in_progress' ? isInProgress(t) : (!isDone(t) && !isInProgress(t))));
      const cards = list.map((t) => {
        const ci = getCourseIdentity(courseById(t.courseId));
        const p = taskLocalParts(t);
        return '<article class="kanban-card" draggable="true" data-task-id="' + esc(t.id) + '" style="--c:' + ci.color + '">' +
          '<button type="button" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(t.title) + '</bdi></button>' +
          '<div class="space"><small>' + (p.hasDate && C ? C.formatArabicDate(p.day, false) : 'بدون موعد') + '</small>' +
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

  return '<section class="panel planner">' + toolbarHtml + bodyHtml + '</section>';
}

function renderWelcomeRow(title, desc, actionsHtml) {
  return '<div class="space welcome wrap"><div><h1>' + title + '</h1><p class="sub">' + desc + '</p></div><div class="row tight">' + actionsHtml + '</div></div>';
}

function renderPlannerHome() {
  const C = window.MasarUiCore;
  const rawName = String(currentUser?.displayName || '').trim();
  const greet = (C ? C.greetingForHour(nowDate().getHours()) : greetingText()) + (rawName ? ('، ' + esc(rawName)) : '');
  const wide = plannerView === 'week' || plannerView === 'month' || plannerView === 'board' || plannerView === 'timeline';
  const largeTimer = uiPrefs.focus && (uiPrefs.bigTimer || (!uiPrefs.upcoming && !uiPrefs.progress));
  const widgets = [];
  if (uiPrefs.upcoming) widgets.push(upcomingPanelHTML());
  else if (uiPrefs.exam && C) {
    const fEx = C.getFeaturedExam(semesterTasks(), nowMs());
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
    '<button type="button" class="outline planner-tools-btn" data-act="plannerTools" aria-label="أدوات المخطط" title="أدوات المخطط">' + icon('tools', '', 18) + '</button>' +
    '<button type="button" class="outline" data-act="appearance" aria-label="تخصيص الواجهة" title="تخصيص الواجهة">' + icon('adjust', '', 18) + '</button>' +
    miniTimerBtn;

  const gridCls = !hasSide ? 'grid single' : (uiPrefs.flip ? 'grid flip' : 'grid');
  const isEmptyWorkspace = semesterCourses().length === 0 && semesterTasks().length === 0;
  const hasCatalogChoices = Array.isArray(dbState.catalog?.courses) && dbState.catalog.courses.some((c) => c && c.published !== false);
  const emptyCard = isEmptyWorkspace
    ? '<section class="panel" style="margin-bottom:14px;padding:14px 16px;display:flex;flex-direction:column;gap:10px">' +
      '<div><strong style="display:block;margin-bottom:2px">' + (hasCatalogChoices ? 'مرحباً بك في مسار — اختر موادك الآن' : 'حسابك جاهز — ابدأ بإضافة موادك أو اختيارها من الكتالوج') + '</strong>' +
      '<span class="sub" style="margin:0">' + (hasCatalogChoices ? 'اختر موادك المسجلة من الكتالوج المشترك لتظهر محاضراتك وملفات Teams ومواعيدك فوراً.' : 'أضف موادك الشخصية فوراً أو اخترها من الكتالوج أو امسح صورة جدولك.') + '</span></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' +
      (hasCatalogChoices
        ? '<button type="button" class="primary" data-act="openCatalogPicker">' + icon('books', '', 16) + '<span>اختر موادك الآن</span></button>' +
          '<button type="button" class="soft" data-act="courses">' + icon('plus', '', 16) + '<span>إضافة مادة شخصية</span></button>'
        : '<button type="button" class="primary" data-act="courses">' + icon('plus', '', 16) + '<span>إضافة مادة جديدة</span></button>' +
          '<button type="button" class="soft" data-act="openCatalogPicker">' + icon('books', '', 16) + '<span>اختيار موادي من الكتالوج</span></button>') +
      '</div></section>'
    : '';
  return renderWelcomeRow(greet, C ? C.formatArabicDate(today(), true) : fullDate(today(), true), actionsHtml) +
    emptyCard +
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
  const accountScope = currentUser?.uid || 'local';
  const noteKey = window.MasarUiCore ? window.MasarUiCore.buildStudyNoteKey(accountScope, courseId, docKey) : (accountScope + ':' + (courseId || 'general') + ':' + docKey);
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
  const extUrl = safeHttpUrl(doc.att?.previewUrl || doc.att?.originalUrl || studyState.attUrl || '');
  const pv = doc.att ? buildMobilePreview(doc.att) : null;
  if (pv && pv.mode === 'drive') {
    viewerHtml = '<iframe class="study-media-frame" src="' + esc(pv.url) + '" title="' + esc(doc.name) + '" allow="autoplay" referrerpolicy="no-referrer"></iframe>';
  } else if (doc.fileId) {
    viewerHtml = '<div class="sheet' + (studyState.dim ? ' dim' : '') + '"><b>' + esc(cObj?.name || 'ملف متزامن') + '</b><h1>' + esc(doc.name) + '</h1><p>اضغط لفتح أو معاينة الملف المتزامن عبر السحابة بجانب ملاحظاتك.</p><div class="row tight wrap">' +
      (doc.task && doc.att ? '<button type="button" class="primary" data-act="previewModal" data-v="' + esc(doc.task.id + '|' + doc.att.id) + '">معاينة الملف</button>' : '') +
      '<button type="button" class="outline" style="width:auto;padding:0 14px" data-act="openCloudFile" data-v="' + esc(doc.fileId + '|' + doc.name) + '">تحميل</button></div></div>';
  } else if (extUrl && pv && pv.mode === 'img') {
    viewerHtml = '<img class="study-media-img" src="' + esc(pv.url) + '" alt="' + esc(doc.name) + '">';
  } else if (extUrl && pv && pv.mode === 'iframe') {
    viewerHtml = '<iframe class="study-media-frame" src="' + esc(pv.url) + '" title="' + esc(doc.name) + '" referrerpolicy="no-referrer"></iframe>';
  } else if (pv && pv.mode === 'external') {
    viewerHtml = '<div class="sheet' + (studyState.dim ? ' dim' : '') + '"><h1>' + esc(doc.name) + '</h1><p>ملفات SharePoint و Teams لا تسمح بالمعاينة داخل الموبايل — افتحه مباشرة في المتصفح أو تطبيق Teams.</p><a class="primary" style="text-decoration:none" href="' + esc(pv.url) + '" target="_blank" rel="noopener noreferrer">فتح في المتصفح / Teams</a></div>';
  } else if (extUrl) {
    viewerHtml = '<div class="sheet' + (studyState.dim ? ' dim' : '') + '"><h1>' + esc(doc.name) + '</h1><p>افتح الملف من المصدر الخارجي للمذاكرة.</p><a class="primary" style="text-decoration:none" href="' + esc(extUrl) + '" target="_blank" rel="noopener noreferrer">فتح الرابط</a></div>';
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
    '<span class="row tight"><button type="button" class="ico" data-act="toggleStudyDim" aria-label="تبديل إضاءة الصفحة" title="تبديل إضاءة الصفحة">' + icon('moon', '', 18) + '</button></span></div>' +
    attSwitch + viewerHtml + '</section>' +
    (related.length ? '<section class="panel pad"><h3>مهام المادة</h3>' + related.map(plannerTaskRowHTML).join('') + '</section>' : '') +
    '</div>' +
    '<aside class="stack">' + focusTimerCardHTML() +
    '<section class="panel pad notes"><h3 class="row tight">' + icon('edit', '', 18) + ' ملاحظاتي</h3>' +
    '<textarea id="studyNotesInput" dir="auto" data-note-key="' + esc(doc.noteKey) + '" data-course-id="' + esc(doc.courseId) + '" data-doc-key="' + esc(doc.docKey) + '" placeholder="اكتب أهم نقطة هنا…">' + esc(noteText) + '</textarea>' +
    '<div class="space" style="margin-top:6px"><small id="studyNoteSaved">' + esc(statusTxt) + '</small>' +
    (studyState.noteError ? '<button type="button" class="link" data-act="retryStudyNote">إعادة المحاولة</button>' : '') + '</div>' +
    '</section></aside></div>';
}

function allDueDrawer(mode = 'all') {
  const C = window.MasarUiCore;
  const nMs = nowMs();
  const showExams = mode === 'exams';
  const showOverdue = mode === 'overdue';
  const showUndated = mode === 'undated';
  const fut = C ? C.getFutureDeliverables(semesterTasks(), nMs) : [];
  const ov = C ? C.getOverdueDeliverables(semesterTasks(), nMs) : [];
  const undated = semesterDeliverables().filter((t) => !isDone(t) && !taskLocalParts(t).hasDate);
  const list = showUndated ? undated : showOverdue ? ov : (showExams ? fut.filter((t) => t.type === 'exam') : fut);
  const tabs = '<div class="seg" style="margin-bottom:12px">' +
    '<button type="button" class="' + (!showExams && !showOverdue && !showUndated ? 'on' : '') + '" data-act="allDue" data-v="all">الكل (' + fut.length + ')</button>' +
    '<button type="button" class="' + (showExams ? 'on' : '') + '" data-act="allDue" data-v="exams">الامتحانات (' + fut.filter((t) => t.type === 'exam').length + ')</button>' +
    '<button type="button" class="' + (showOverdue ? 'on' : '') + '" data-act="allDue" data-v="overdue">المتأخرة (' + ov.length + ')</button>' +
    '<button type="button" class="' + (showUndated ? 'on' : '') + '" data-act="allDue" data-v="undated">بدون موعد (' + undated.length + ')</button></div>';
  popup = 'allDue';
  const bulkOverdueBtn = (showOverdue && ov.length)
    ? '<button type="button" class="primary wide" style="margin-bottom:12px" data-act="markAllOverdueDone">' + icon('check', '', 17) + 'إكمال كل المتأخرة (' + ov.length + ')</button>'
    : '';
  show(showUndated ? 'مهام بدون موعد' : 'المواعيد القادمة', tabs + bulkOverdueBtn + (list.length ? list.map((t) => dueRowHTML(t, true)).join('') : ('<p class="empty">' + (showUndated ? 'لا توجد مهام بدون موعد' : 'لا توجد مواعيد في هذا القسم') + '</p>')), true);
}

function courseDrawer(courseId) {
  const C = window.MasarUiCore;
  const list = C ? C.getCourseProgressList(semesterCourses(), semesterTasks()) : [];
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
  popup = 'courseDrawer';
  show('<bdi>' + esc(item.course.name) + '</bdi>', body, true);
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
    ['reverse', 'تقديم المؤقت الكبير على باقي البطاقات']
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
  popup = 'appearance';
  show('تخصيص الواجهة', html, true);
}

function plannerToolsDialog() {
  const visibleActive = semesterDeliverables().filter((t) => !isDone(t) && matches(t) && (uiPrefs.listMode === 'timeline' || taskLocalParts(t).day === activeDayKey()));
  const html = '<div class="stack">' +
    '<button type="button" class="outline" data-act="openCatalogPicker">' + icon('books', '', 18) + 'كتالوج المواد (اختيار موادي)</button>' +
    '<button type="button" class="outline" data-act="overviewStats">' + icon('chart', '', 18) + 'ملخص الفصل والإحصائيات</button>' +
    '<button type="button" class="outline" data-act="exportMobileIcs">' + icon('download', '', 18) + 'تصدير تقويم (.ics)</button>' +
    '<button type="button" class="outline" data-act="cloudSync">' + icon('sync', '', 18) + 'المزامنة السحابية</button>' +
    (visibleActive.length ? '<div class="sep"></div><button type="button" class="soft" data-act="markAllDone">' + icon('check', '', 18) + 'إكمال المعروض (' + visibleActive.length + ')</button>' : '') +
    '</div>';
  popup = 'plannerTools';
  show('أدوات المخطط', html, false);
}

function profileMenuDialog() {
  const sem = activeSemester();
  const display = String(currentUser?.displayName || '').trim();
  const email = String(currentUser?.email || '').trim();
  const statusTxt = currentUser
    ? ('متصل بحساب Google ✓' + (email ? (' (' + esc(email) + ')') : ''))
    : 'غير مسجل الدخول بحساب Google (العمل على هذا الجهاز)';
  const html = '<div class="stack">' +
    '<p class="sub">' + esc(sem?.name || 'الفصل الدراسي الحالي') + ' · ' + statusTxt + '</p>' +
    (currentUser
      ? '<button type="button" class="soft" data-act="syncNow">' + icon('sync', '', 18) + 'مزامنة الآن</button>' +
        '<button type="button" class="outline" data-act="googleLogin">' + icon('bolt', '', 18) + 'تغيير حساب Google</button>'
      : '<button type="button" class="primary" data-act="' + (fbConfig ? 'googleLogin' : 'cloudSync') + '">' + icon('bolt', '', 18) + 'تسجيل الدخول بحساب Google</button>') +
    '<button type="button" class="soft" data-act="openCatalogPicker">' + icon('books', '', 18) + 'كتالوج المواد (اختيار موادي ومواعيدي)</button>' +
    '<div class="sep"></div>' +
    '<button type="button" class="outline" data-act="setting">' + icon('gear', '', 18) + 'الإعدادات (المواد، المظهر، والإشعارات)</button>' +
    '</div>';
  popup = 'profile';
  show(display ? esc(display) : 'حسابي', html, false);
}

function overviewStatsDialog() {
  const C = window.MasarUiCore;
  const all = semesterDeliverables();
  const done = all.filter(isDone);
  const active = all.filter((t) => !isDone(t));
  const overdue = C ? C.getOverdueDeliverables(semesterTasks(), nowMs()) : [];
  const pct = all.length ? Math.round((done.length * 100) / all.length) : 0;
  const next7 = active.filter((t) => {
    const p = taskLocalParts(t);
    if (!p.hasDate || !C) return false;
    const diff = C.calendarDayDiff(today(), p.day);
    return diff >= 0 && diff <= 7;
  });
  const done7 = done.filter((t) => {
    if (!t.completedAt || !C) return false;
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
  popup = 'overviewStats';
  show('ملخص الفصل والإحصائيات', html, false);
}

function islandDialog() {
  const actErr = syncStatus.kind === 'err' && Boolean(syncStatus.error || syncStatus.label);
  const actBusy = syncStatus.kind === 'idle' && /جاري/.test(String(syncStatus.label || ''));
  let extra = '';
  if (actErr) extra = '<div class="block" style="margin-bottom:12px;color:#ffb4bd"><strong>تعذّرت المزامنة:</strong> ' + esc(syncStatus.error || syncStatus.label) + '<div style="margin-top:8px">' + btn('cloudSync', 'فحص الاتصال', 'sync', 'soft') + '</div></div>';
  else if (actBusy) extra = '<div class="block" style="margin-bottom:12px">' + esc(syncStatus.label || 'جاري المزامنة…') + '</div>';
  popup = 'island';
  show('النشاط الحالي', extra + focusTimerCardHTML() + '<button type="button" class="soft wide" style="margin-top:10px" data-act="study">' + icon('headphones', '', 18) + 'وضع المذاكرة</button>', false);
}

function timerOptionsDialog() {
  const html = '<div class="stack"><div class="seg">' +
    [15, 25, 45, 60].map((n) => '<button type="button" class="' + (timerPresetMins === n ? 'on' : '') + '" data-act="setFocusDur" data-v="' + n + '">' + n + ' دقيقة</button>').join('') +
    '</div><p class="sub">اختيار مدة جديدة يعيد ضبط المؤقت.</p>' +
    '<button type="button" class="soft" data-act="study">فتح وضع المذاكرة</button></div>';
  popup = 'timerOptions';
  show('مدة جلسة التركيز', html, false);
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
  popup = 'taskMenu';
  show('خيارات المهمة', html, false);
}

function filterCourseMenuDialog() {
  const courses = semesterCourses();
  const html = '<div class="stack">' +
    '<button type="button" class="' + (!courseFilter ? 'soft' : 'outline') + '" data-act="setCourseFilter" data-v="">كل المواد' + (!courseFilter ? icon('check', '', 16) : '') + '</button>' +
    courses.map((c) => '<button type="button" class="' + (courseFilter === c.id ? 'soft' : 'outline') + '" data-act="setCourseFilter" data-v="' + esc(c.id) + '"><bdi>' + esc(c.name) + '</bdi>' + (courseFilter === c.id ? icon('check', '', 16) : '') + '</button>').join('') +
    '</div>';
  popup = 'filterCourse';
  show('تصفية حسب المادة', html, false);
}

function refreshFocusClocksInPlace() {
  const C = window.MasarUiCore;
  const totalSec = focusSession ? Math.max(1, Number(focusSession.total) || timerPresetMins * 60) : timerPresetMins * 60;
  const remSec = focusSession ? remaining() : totalSec;
  const txt = C ? C.formatTimerClock(remSec) : fmt(remSec);
  $$('.clock').forEach((el) => { el.textContent = txt; });
  $$('.ticks:not(.ticks-sw)').forEach((el) => {
    if (C) el.innerHTML = C.renderDialTicksSvg(remSec, Number(el.dataset.total) || totalSec);
  });
  const swSec = stopwatchElapsedSec();
  const swTxt = formatStopwatchClock(swSec);
  const swCycle = swSec === 0 ? 0 : ((swSec % 60) || 60);
  $$('.clock-sw').forEach((el) => { el.textContent = swTxt; });
  $$('.ticks-sw').forEach((el) => {
    if (C) el.innerHTML = C.renderDialTicksSvg(swCycle, 60);
  });
}

function scheduleStudyNoteSave(noteKey, courseId, docKey, text) {
  dbState.studyNotes = dbState.studyNotes || {};
  dbState.studyNotes[noteKey] = { key: noteKey, text: String(text || '').slice(0, 20000), courseId: String(courseId || ''), docKey: String(docKey || ''), updatedAt: isoNow() };
  studyState.noteStatus = 'جاري الحفظ…';
  studyState.noteError = '';
  const stEl = $('#studyNoteSaved');
  if (stEl) stEl.textContent = studyState.noteStatus;
  clearTimeout(studyNoteDeb);
  studyNoteDeb = setTimeout(() => {
    saveLocalState(true);
    studyState.noteStatus = currentUser ? 'تم الحفظ والمزامنة ✓' : 'محفوظة محليًا ✓';
    const lbl = $('#studyNoteSaved');
    if (lbl) lbl.textContent = studyState.noteStatus;
  }, 500);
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
  const pvAtt = (t.attachments || []).find((a) => { const pv = buildMobilePreview(a); return pv && pv.mode !== 'external'; });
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
    const inAppPv = Boolean(pv && pv.mode !== 'external');
    const pvBtn = (isGrade(t) || inAppPv) ? '<button type="button" class="preview-btn" data-act="previewModal" data-v="' + esc(t.id + '|' + a.id) + '">' + icon('eye') + 'معاينة</button>' : '';
    if (a.localFileId) {
      return pvBtn + '<button type="button" class="mat-file-pill" data-act="openCloudFile" data-v="' + esc(a.localFileId + '|' + a.name) + '">' + icon('download') + '<bdi>' + esc(a.name) + '</bdi></button>';
    }
    const did = extractDriveFileId(a.originalUrl) || (/^[A-Za-z0-9_-]{10,}$/.test(String(a.driveFileId || '')) ? String(a.driveFileId) : '');
    const href = did ? ('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(did)) : (safeHttpUrl(a.originalUrl) || (t.sourceType === 'teams' ? 'https://teams.microsoft.com' : ''));
    const linkPill = href
      ? '<a class="mat-file-pill" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + icon(did ? 'download' : 'external') + '<bdi>' + esc(a.name) + '</bdi></a>'
      : '<span class="mat-file-pill">' + icon('clip') + '<bdi>' + esc(a.name) + '</bdi></span>';
    return pvBtn + linkPill;
  }).join('') + '</div>' : '';
  const isMat = isMaterial(t), revDone = Boolean(t.reviewed);
  const revBtn = isMat
    ? '<button type="button" class="rev-toggle ' + (revDone ? 'done' : '') + '" data-act="toggleReviewed" data-v="' + esc(t.id) + '">' + icon(revDone ? 'check' : 'eye') + (revDone ? 'تمت' : 'مراجعة') + '</button>'
    : '';
  const studyBtn = '<button type="button" class="rev-toggle" data-act="openStudy" data-v="' + esc(t.id) + '">' + icon('headphones', '', 15) + 'مذاكرة</button>';
  return '<article class="mat-card' + (revDone && isMat ? ' is-reviewed' : '') + '" data-id="' + esc(t.id) + '" style="--tint:' + ci.color + '">' + tile(cObj) +
    '<div class="mat-body"><div class="mat-head"><button class="open-task" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(t.title) + '</bdi></button>' + studyBtn + revBtn + '<span class="mat-badge">' + esc(badge) + '</span>' +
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
  let ts = semesterDeliverables().filter((t) => {
    if (!matches(t)) return false;
    if (tabState === 'done') return isDone(t) && (!chosen || taskLocalParts(t).day === chosen);
    if (tabState === 'undated') return !isDone(t) && !taskLocalParts(t).hasDate;
    return !isDone(t) && taskLocalParts(t).hasDate && (!chosen || taskLocalParts(t).day === chosen);
  }).sort(byTime);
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
  if (isGrd) {
    const pgMod = window.MasarPersonalGrades;
    const subTabsHtml = '<div class="tabbar" style="margin-bottom:12px"><div class="tabs">' +
      '<button type="button" data-act="gradesSubTab" data-v="official" class="tab ' + (gradesSubTab === 'official' ? 'active' : '') + '" aria-pressed="' + (gradesSubTab === 'official') + '">درجاتي الرسمية</button>' +
      '<button type="button" data-act="gradesSubTab" data-v="leaderboard" class="tab ' + (gradesSubTab === 'leaderboard' ? 'active' : '') + '" aria-pressed="' + (gradesSubTab === 'leaderboard') + '">الليدربورد</button>' +
      '<button type="button" data-act="gradesSubTab" data-v="tracker" class="tab ' + (gradesSubTab === 'tracker' ? 'active' : '') + '" aria-pressed="' + (gradesSubTab === 'tracker') + '">حاسبة الفاينال والمنشورات</button>' +
      '</div></div>';
    if (gradesSubTab === 'leaderboard' && window.MasarLeaderboardHub) {
      return topBanners() + subTabsHtml + window.MasarLeaderboardHub.renderHub({
        studentProfile: dbState.settings?.studentProfile,
        personalData: window.MasarPersonalGrades?.state?.data || null,
      });
    }
    if (gradesSubTab === 'official' && pgMod) {
      return topBanners() + subTabsHtml + pgMod.renderSection({
        courses: semesterCourses(),
        studentProfile: dbState.settings?.studentProfile,
        myGradesCache: dbState.myGradesCache,
      });
    }
  }
  const Explorer = !isGrd ? window.MasarTeamsExplorer : null;
  const allSemPool = isGrd ? semesterGrades() : semesterMaterials();
  const revBar = !isGrd && allSemPool.length
    ? '<div class="panel rev-progress"><div class="between"><span>تقدّم المراجعة</span><strong>' + allSemPool.filter((x) => x.reviewed).length + ' / ' + allSemPool.length + '</strong></div></div>'
    : '';
  if (Explorer) {
    const teamsMats = semesterTasks().filter((t) => {
      if (Explorer.getItemSource(t) !== 'teams') return false;
      if (isMaterial(t)) return true;
      const hasAtt = Array.isArray(t.attachments) && t.attachments.length > 0;
      const hasSharedFolder = Boolean(String(t.folder || '').trim())
        || (Array.isArray(t.folderPath) && t.folderPath.length > 0)
        || String(t.sourceName || '').toLowerCase().includes('shared/');
      return hasAtt && hasSharedFolder;
    });
    const waMats = allSemPool.filter((t) => Explorer.getItemSource(t) === 'whatsapp');
    const hasTeamsFolders = semesterCourses().some((c) => Array.isArray(c.teamsFolders) && c.teamsFolders.length > 0);
    const activeSource = matSourceFilter || ((teamsMats.length || hasTeamsFolders) ? 'teams' : (waMats.length ? 'whatsapp' : 'all'));
    const sourceTabsHtml = Explorer.renderSourceTabs({ allMaterials: allSemPool, activeSource, teamsCountOverride: teamsMats.length });
    if (activeSource === 'teams') {
      return topBanners() + revBar + sourceTabsHtml + Explorer.renderTeamsExplorer({
        courses: semesterCourses(),
        items: teamsMats,
        activeCourseId: teamsCourseId || courseFilter || '',
        currentPath: teamsPath,
        fileTypeFilter: teamsFileType,
        searchQuery: teamsSearch,
        isMobile: true,
        getCourseIdentity,
        buildPreview: buildMobilePreview,
        directFileUrl: (fid) => fid,
        pdfStats: {},
      });
    }
    if (activeSource === 'whatsapp') {
      const waShown = waMats.filter((t) => (!courseFilter || t.courseId === courseFilter) && (!search || matches(t)));
      if (!waShown.length) {
        return topBanners() + revBar + sourceTabsHtml + '<div class="empty">' + icon('whatsapp') + '<h2>لا توجد ملفات WhatsApp بعد</h2>' + btn('whatsapp', 'فتح واتساب', 'whatsapp', 'primary') + '</div>';
      }
      const waGroups = new Map();
      for (const t of waShown) {
        const gn = String(t.whatsappGroup || (typeof waGroupName === 'function' ? waGroupName(t) : '') || 'واتساب').trim();
        if (!waGroups.has(gn)) waGroups.set(gn, []);
        waGroups.get(gn).push(t);
      }
      let waHtml = topBanners() + revBar + sourceTabsHtml;
      for (const [gn, g] of waGroups) {
        const k = 'wa:' + gn;
        const open = !folded.has(k);
        waHtml += '<section class="group"><h2><button class="secttitle" data-act="fold" data-v="' + esc(k) + '" aria-expanded="' + open + '"><span class="daytitle"><bdi>' + esc(gn) + '</bdi></span><span class="count">' + g.length + '</span><span class="dayrule"></span>' + icon('down', 'fold') + '</button></h2>' +
          (open ? '<div class="mat-list">' + g.map((t) => materialCardHTML(t, materialKindLabel(t))).join('') + '</div>' : '') + '</section>';
      }
      return waHtml;
    }
    const filteredSrcPool = activeSource !== 'all' ? allSemPool.filter((t) => Explorer.getItemSource(t) === activeSource) : allSemPool;
    const pool = filteredSrcPool.filter((t) => (!courseFilter || t.courseId === courseFilter) && (!search || matches(t)));
    const tabsMeta = MATERIAL_KINDS;
    const tabsBar = topBanners() + mobileCourseBar() + revBar + sourceTabsHtml + '<div class="tabbar"><div class="tabs">' +
      tabsMeta.map((mk) => {
        const cnt = mk.key === 'all' ? pool.length : pool.filter((t) => materialKind(t) === mk.key).length;
        return '<button data-act="matKind" data-v="' + mk.key + '" class="tab ' + (matKindFilter === mk.key ? 'active' : '') + '">' + mk.label + '<span class="count">' + cnt + '</span></button>';
      }).join('') + '</div></div>';
    const shown = matKindFilter === 'all' ? pool : pool.filter((t) => materialKind(t) === matKindFilter);
    if (!shown.length) return tabsBar + '<div class="empty">' + icon('materials') + '<h2>لا توجد محاضرات أو لابات بعد</h2>' + btn('openCatalogPicker', 'اختيار موادي من الكتالوج', 'books', 'soft') + '</div>';
    if (courseFilter) return tabsBar + '<div class="mat-list">' + shown.map((t) => materialCardHTML(t, materialKindLabel(t))).join('') + '</div>';
    const groups = new Map();
    for (const t of shown) {
      const k = 'm:' + (t.courseId || '_general');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    }
    let html = tabsBar;
    for (const [k, g] of [...groups].sort(([a], [b]) => getCourseIdentity(courseById(a.slice(2))).name.localeCompare(getCourseIdentity(courseById(b.slice(2))).name, 'ar'))) {
      const open = !folded.has(k);
      html += '<section class="group"><h2><button class="secttitle" data-act="fold" data-v="' + esc(k) + '" aria-expanded="' + open + '"><span class="daytitle"><bdi>' + esc(getCourseIdentity(courseById(k.slice(2))).name) + '</bdi></span><span class="count">' + g.length + '</span><span class="dayrule"></span>' + icon('down', 'fold') + '</button></h2>' +
        (open ? '<div class="mat-list">' + g.map((t) => materialCardHTML(t, materialKindLabel(t))).join('') + '</div>' : '') + '</section>';
    }
    return html;
  }
  const pool = allSemPool.filter((t) => (!courseFilter || t.courseId === courseFilter) && (!search || matches(t)));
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
  const grdSubTabs = isGrd
    ? '<div class="tabbar" style="margin-bottom:12px"><div class="tabs">' +
      '<button type="button" data-act="gradesSubTab" data-v="official" class="tab ' + (gradesSubTab === 'official' ? 'active' : '') + '" aria-pressed="' + (gradesSubTab === 'official') + '">درجاتي الرسمية</button>' +
      '<button type="button" data-act="gradesSubTab" data-v="leaderboard" class="tab ' + (gradesSubTab === 'leaderboard' ? 'active' : '') + '" aria-pressed="' + (gradesSubTab === 'leaderboard') + '">الليدربورد</button>' +
      '<button type="button" data-act="gradesSubTab" data-v="tracker" class="tab ' + (gradesSubTab === 'tracker' ? 'active' : '') + '" aria-pressed="' + (gradesSubTab === 'tracker') + '">حاسبة الفاينال والمنشورات</button>' +
      '</div></div>'
    : '';
  const tabsBar = topBanners() + grdSubTabs + mobileCourseBar() + cgSummary + revBar + '<div class="tabbar"><div class="tabs">' +
    tabsMeta.map((mk) => {
      const cnt = mk.key === 'all' ? pool.length : pool.filter((t) => kindFn(t) === mk.key).length;
      return '<button data-act="' + actName + '" data-v="' + mk.key + '" class="tab ' + (activeFilter === mk.key ? 'active' : '') + '">' + mk.label + '<span class="count">' + cnt + '</span></button>';
    }).join('') + '</div></div>';
  const shown = activeFilter === 'all' ? pool : pool.filter((t) => kindFn(t) === activeFilter);
  if (!shown.length) {
    return tabsBar + '<div class="empty">' + icon(isGrd ? 'grades' : 'materials') + '<h2>' + (isGrd ? 'لا توجد درجات منشورة بعد' : 'لا توجد محاضرات أو لابات بعد') + '</h2>' + (isGrd ? '<p class="quiet">ستظهر درجاتك تلقائياً بمجرد نشرها لحسابك.</p>' : btn('openCatalogPicker', 'اختيار موادي من الكتالوج', 'books', 'soft')) + '</div>';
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
        : (safeHttpUrl(a.originalUrl) ? '<a class="mat-file-pill" href="' + esc(driveDirectDownloadUrl(a.originalUrl)) + '" target="_blank" rel="noopener noreferrer">' + icon('download') + '<bdi>' + esc(a.name) + '</bdi></a>' : '<span class="mat-file-pill">' + icon('clip') + '<bdi>' + esc(a.name) + '</bdi></span>'));
    }).join('') + '</div>' : '';
    const p = taskLocalParts(t);
    return '<article class="mat-card" data-id="' + esc(t.id) + '" style="--tint:#59daba"><span aria-hidden="true" class="tile" style="--tint:#59daba">' + icon('whatsapp') + '</span><div class="mat-body"><div class="mat-head"><button class="open-task" data-act="detail" data-v="' + esc(t.id) + '"><bdi>' + esc(t.title) + '</bdi></button><span class="wa-badge">' + esc(waGroupName(t)) + '</span><span class="folder-pill">' + esc(waCatLabel(t)) + '</span>' + (p.hasDate ? '<span class="folder-pill">الموعد: ' + fullDate(p.day) + ' · ' + diffWords(t) + '</span>' : '') + '</div>' + pills + '</div></article>';
  }).join('') + '</div>';
}

function render(top = false) {
  const before = document.activeElement;
  const actionName = before?.dataset?.act;
  const actionValue = before?.dataset?.v;
  nav();
  const mainEl = $('#main');
  if (!mainEl) return;
  if (screen === 'study') {
    mainEl.innerHTML = topBanners(false) + renderStudyMode();
  } else if (screen === 'materials') {
    mainEl.innerHTML = renderWelcomeRow('مكتبة المحاضرات', 'ملفاتك ومراجعك مقسّمة حسب المادة', '<button type="button" class="outline" data-act="search" aria-label="بحث">' + icon('search', '', 18) + '</button>') + specialListView('materials');
  } else if (screen === 'grades') {
    mainEl.innerHTML = renderWelcomeRow('الدرجات والنتائج', 'أعمال السنة والدرجات المنشورة', '') + specialListView('grades');
  } else if (screen === 'whatsapp') {
    mainEl.innerHTML = renderWelcomeRow('واتساب', 'المجموعات الدراسية المراقَبة والملفات المرفقة', '<button type="button" class="outline" style="width:auto;padding:0 14px" data-act="cloudSync">' + icon('sync', '', 17) + 'المزامنة</button>') + whatsappView();
  } else {
    if (screen === 'calendar') { screen = 'agenda'; plannerView = 'month'; }
    mainEl.innerHTML = topBanners(false) + renderPlannerHome();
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
  if (before && actionName && !before.isConnected && ['tab', 'prev', 'next', 'now', 'fold', 'course', 'done', 'plannerView', 'plannerDay', 'plannerMove', 'matKind', 'gradeKind', 'waCat', 'waGroup', 'waViewMode'].includes(actionName)) {
    $$('[data-act]').find((node) => node.dataset.act === actionName && node.dataset.v === actionValue && node.getClientRects().length)?.focus({ preventScroll: true });
  }
  if (top) window.scrollTo({ top: 0 });
}

// =========================================================
// DIALOGS, DRAWER, CLOUD SETUP, TIMER & MUTATIONS
// =========================================================
const dlg = $('#overlay') || $('#modal');
let toastTimer;
function revokePreviewBlob() {
  if (activePreviewBlobUrl) {
    try { URL.revokeObjectURL(activePreviewBlobUrl); } catch {}
    activePreviewBlobUrl = '';
  }
}
const close = () => { revokePreviewBlob(); if (dlg.open) dlg.close(); };
function show(title, html, drawer = false) {
  revokePreviewBlob();
  dlg.className = drawer ? 'side' : '';
  dlg.innerHTML = '<div class="space dialoghead"><h2 id="dialogTitle">' + title + '</h2><button type="button" class="ico" data-act="close" aria-label="إغلاق">' + icon('close', '', 19) + '</button></div><div class="dcontent">' + html + '</div>';
  if (!dlg.open) dlg.showModal();
  else (dlg.querySelector('[autofocus]') || dlg.querySelector('.dialoghead button'))?.focus();
  dlg.scrollTop = 0;
}
dlg.addEventListener('close', () => { lastDialogKind = ''; popup = ''; revokePreviewBlob(); });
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
      const did = extractDriveFileId(a.originalUrl) || (/^[A-Za-z0-9_-]{10,}$/.test(String(a.driveFileId || '')) ? String(a.driveFileId) : '');
      const openHref = safeHttpUrl(a.originalUrl) || (t.sourceType === 'teams' ? 'https://teams.microsoft.com' : '');
      const pv = buildMobilePreview(a);
      const canPv = Boolean(pv && pv.mode !== 'external');
      const driveDlUrl = did ? ('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(did)) : '';
      const actLink = did
        ? '<a class="control" style="min-height:34px;padding:0 10px;font-size:.82rem;text-decoration:none;display:inline-flex;align-items:center;gap:5px" href="' + esc(driveDlUrl) + '" target="_blank" rel="noopener noreferrer">' + icon('download') + 'تحميل</a>'
        : (!a.localFileId && openHref
          ? '<a class="control" style="min-height:34px;padding:0 10px;font-size:.82rem;text-decoration:none;display:inline-flex;align-items:center;gap:5px" href="' + esc(openHref) + '" target="_blank" rel="noopener noreferrer">' + icon('external') + 'فتح في Teams</a>'
          : '');
      return '<div class="file-row"><div class="file-row-left">' + icon(did ? 'download' : 'clip') + '<bdi>' + esc(a.name) + '</bdi></div><div class="file-row-acts">' +
        (canPv ? btn('previewModal', 'معاينة', 'eye', 'control', t.id + '|' + a.id) : '') +
        (a.localFileId ? btn('openCloudFile', 'فتح', 'download', 'control', a.localFileId + '|' + a.name) : '') +
        actLink +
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
    '<div class="actions">' + btn('openStudy', 'وضع المذاكرة', 'headphones', 'soft', t.id) + (!noDue && !good ? btn('focus', 'بدء التركيز', 'timer', 'primary', t.id) : '') + (!noDue ? btn('done', good ? 'إعادة فتح' : 'إكمال المهمة', good ? 'reset' : 'check', 'control', t.id) : '') + '</div>' +
    '<div class="between">' + btn('edit', 'تعديل', 'edit', 'link', t.id) + btn('delete', 'حذف', 'trash', 'link warn', t.id) + '</div>',
    true
  );
}

function showEdit(t = null) {
  const personalTypes = TYPE_META.filter((tm) => tm.key !== 'material' && tm.key !== 'grade');
  const rawType = t ? (t.type || 'assignment') : 'assignment';
  const defType = (rawType === 'material' || rawType === 'grade') ? 'assignment' : rawType;
  const p = t ? taskLocalParts(t) : { hasDate: false, day: chosen || today(), time: '23:59' };
  const courses = semesterCourses();
  show(
    t ? 'تعديل المهمة الشخصية' : 'إضافة مهمة شخصية',
    '<form class="secondary" id="edit" data-id="' + esc(t?.id || '') + '">' +
    '<label>العنوان<input dir="auto" name="title" value="' + esc(t?.title || '') + '" required maxlength="180" autofocus></label>' +
    '<label>المادة<select name="course"><option value="">— عام —</option>' + courses.map((c) => '<option value="' + esc(c.id) + '" ' + ((t?.courseId || courseFilter) === c.id ? 'selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></label>' +
    '<label>النوع<select name="type">' + personalTypes.map((tm) => '<option value="' + tm.key + '" ' + (defType === tm.key ? 'selected' : '') + '>' + tm.label + '</option>').join('') + '</select></label>' +
    '<div class="fields" id="editDateFields"><label>التاريخ<input name="when" type="date" value="' + esc(p.hasDate ? p.day : today()) + '"></label><label>الوقت<input name="hour" dir="ltr" type="time" value="' + esc(p.hasDate ? p.time : '23:59') + '"></label></div>' +
    '<div class="fields"><label>مكان القاعة / اللجنة<input name="location" dir="auto" value="' + esc(t?.location || '') + '" maxlength="240" placeholder="مثال: D-2-L4"></label><label>رقم المقعد<input name="seatNumber" dir="ltr" value="' + esc(t?.seatNumber || '') + '" maxlength="40" placeholder="8177"></label></div>' +
    '<label>ملاحظات وتفاصيل<textarea dir="auto" name="notes">' + esc(t?.notes || '') + '</textarea></label>' +
    '<div class="actions"><button class="primary" type="submit">' + icon('check') + 'حفظ</button>' + btn('close', 'إلغاء') + '</div></form>'
  );
}

function cloudDialog() {
  lastDialogKind = 'cloud';
  const ntfPerm = ('Notification' in window) ? Notification.permission : 'unsupported';
  show(
    'المزامنة السحابية وحساب جوجل',
    '<div class="panel secondary">' +
    '<div class="between"><strong>الحالة: ' + esc(syncStatus.label) + '</strong>' +
    (currentUser
      ? '<span class="good" style="font-size:.82rem">' + esc(currentUser.email || 'متصل') + (window.MASAR_IS_MOBILE_ADMIN ? ' · وضع الأدمن ✓' : '') + '</span>'
      : '<span class="quiet" style="font-size:.82rem">غير مسجّل</span>') + '</div>' +
    (window.MASAR_IS_MOBILE_ADMIN ? '<p class="good" style="font-size:.8rem">وضع الأدمن مفعّل: يمكنك تعديل الرقم الجامعي ومعاينة أي درجات بحرية تامة.</p>' : '') +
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

    '<details class="panel"><summary style="cursor:pointer;font-weight:650">دخول الأدمن (اسم مستخدم وكلمة مرور — بدون جيميل)</summary>' +
    '<form id="adminCredLoginForm" class="secondary" style="margin-top:12px">' +
    '<p class="quiet" style="font-size:.82rem">يتيح لك دخول الأدمن بحرية كاملة لتغيير الرقم الجامعي ومعاينة الدرجات حتى لو غيّرت حساب جوجل.</p>' +
    '<input type="text" name="username" required autocomplete="username" dir="ltr" placeholder="admin_user" />' +
    '<input type="password" name="password" required minlength="12" autocomplete="current-password" placeholder="كلمة المرور (12+ خانة)" />' +
    '<button type="submit" class="primary">دخول الأدمن</button></form></details>' +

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
    '<div class="panel secondary"><div class="between"><strong>الحساب والكتالوج والمواد</strong><span class="' + (currentUser ? 'good' : 'quiet') + '" style="font-size:.82rem">' + (currentUser ? 'متصل ✓' : 'محلي') + '</span></div>' +
    '<p class="quiet">' + (currentUser ? 'مسجّل بحساب: ' + esc(currentUser.email || '') : 'اربط حسابك بجوجل أو اختر موادك من الكتالوج.') + '</p>' +
    '<div class="actions">' +
    (currentUser
      ? btn('syncNow', 'مزامنة الآن', 'sync', 'primary') + btn('cloudSync', 'حساب جوجل والمزامنة', 'bolt', 'control')
      : btn(fbConfig ? 'googleLogin' : 'cloudSync', 'تسجيل الدخول بحساب Google', 'bolt', 'primary')) +
    btn('openCatalogPicker', 'كتالوج المواد', 'books', 'control') +
    btn('courses', 'إدارة المواد الدراسية', 'books', 'control') +
    btn('overviewStats', 'إحصائيات الفصل', 'chart', 'control') +
    '</div></div>' +
    '<div class="panel secondary"><div class="between"><strong>إشعارات شريط الموبايل (صوت واهتزاز)</strong><span class="' + (ntfPerm === 'granted' ? 'good' : 'warn') + '" style="font-size:.82rem">' + ntfLabel + '</span></div>' +
    '<p class="quiet" style="font-size:.82rem;line-height:1.55">تظهر في شريط إشعارات أندرويد بصوت واهتزاز عند كل تنبيه ميعاد أو امتحان أو محاضرة جديدة. لو الموبايل مش بيطلع صوت، فعّل <b>الصوت والاهتزاز</b> لإشعارات Chrome / مسار من إعدادات أندرويد.</p>' +
    '<div class="actions">' +
    btn('enableNotifs', ntfPerm === 'granted' ? 'إرسال إشعار تجريبي الآن 🔔' : 'تفعيل إشعارات الموبايل', 'bell', 'primary') +
    btn('toggleMobileSound', soundOn ? 'صوت التنبيه: مفعّل 🔊' : 'صوت التنبيه: متوقف', '', 'control pill-toggle ' + (soundOn ? 'on' : '')) +
    '</div></div>' +
    '<div class="panel secondary"><div class="between"><strong>جدول تكرار التنبيهات المخصص</strong>' + btn('reminderRules', 'تخصيص', 'clock', 'control pill-toggle on') + '</div>' +
    '<p class="quiet" style="font-size:.82rem">' + esc(summarizeReminderRules(getReminderRules())) + '</p></div>' +
    '<div class="secondary"><h3>المظهر والواجهة</h3><div class="actions">' +
    btn('theme', 'داكن', !isLight ? 'check' : '', !isLight ? 'primary' : 'control', 'dark') +
    btn('theme', 'فاتح', isLight ? 'check' : '', isLight ? 'primary' : 'control', 'light') +
    btn('appearance', 'تخصيص الخلفية وملخص اليوم', 'adjust', 'control') + '</div></div>' +
    '<div class="secondary"><h3>كثافة الجدول</h3><div class="actions">' +
    btn('density', 'مريحة', !compact ? 'check' : '', !compact ? 'primary' : 'control', '0') +
    btn('density', 'مضغوطة', compact ? 'check' : '', compact ? 'primary' : 'control', '1') + '</div></div>' +
    '<div class="panel secondary"><div class="between"><strong>إصدار تطبيق الموبايل</strong><span class="good" dir="ltr" style="font-size:.82rem">v' + APP_VERSION + '</span></div>' +
    '<p class="quiet" style="font-size:.82rem">رقم البناء: <bdi dir="ltr">' + APP_BUILD + '</bdi> — يطابق إصدار الكمبيوتر عند النشر.</p>' +
    '<div class="actions">' +
    btn('checkMobileUpdate', 'التحقق من تحديث جديد الآن', 'reset', 'control') +
    btn('sendAdminDiag', 'إرسال تشخيص للأدمن', 'bolt', 'control') +
    '</div>' +
    '<p class="quiet" style="font-size:.76rem;margin-top:6px">يرسل رقم النسخة والمواد المختارة وحالة المزامنة فقط — بدون مهامك أو ملاحظاتك أو درجاتك.</p></div>' +
    '<div class="secondary"><h3>النسخ الاحتياطي وتصدير التقويم</h3><div class="actions">' +
    btn('exportMobileIcs', 'تصدير التقويم .ics', 'calendar') +
    btn('backupExport', 'تنزيل نسخة JSON', 'download') + '</div>' +
    '<label class="upload-label" style="width:100%;min-height:43px">' + icon('reset') + 'استعادة نسخة احتياطية (.json)<input type="file" id="backupImportInput" accept=".json"></label></div>'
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
      show('المزيد', '<div class="choices">' + navItems.filter(([k]) => !mobileNav.has(k)).map(([k, label]) => btn(k, label, k, 'choice')).join('') + '</div>');
      break;
    case 'calendar': clearAll(); screen = 'agenda'; plannerView = 'month'; close(); render(true); break;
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
      if (C) {
        if (plannerView === 'month') {
          const dt = C.parseDayKey(cur) || nowDate();
          selectedDay = C.dateKeyFromDate(new Date(dt.getFullYear(), dt.getMonth() + step, 1, 12));
        } else {
          selectedDay = C.addDays(cur, step * 7);
        }
        chosen = selectedDay === today() ? '' : selectedDay;
        month = mon(selectedDay);
      }
      showDone = false;
      render();
      break;
    }
    case 'plannerToday':
      selectedDay = ''; chosen = ''; month = mon(); showDone = false; render(); break;
    case 'toggleShowDone': showDone = !showDone; render(); break;
    case 'listMode': saveUiPrefs({ listMode: uiPrefs.listMode === 'timeline' ? 'day' : 'timeline' }); render(); break;
    case 'allDue': allDueDrawer(v || 'all'); break;
    case 'courseDrawer': courseDrawer(v); break;
    case 'courseJump': {
      const rows = window.MasarUiCore ? window.MasarUiCore.getCourseProgressList(semesterCourses(), semesterTasks()) : [];
      const entry = rows.find((r) => r.courseId === String(v));
      courseFilter = String(v || '');
      if (entry && entry.remaining.length && taskLocalParts(entry.remaining[0]).hasDate) {
        selectedDay = taskLocalParts(entry.remaining[0]).day;
        chosen = selectedDay;
      }
      plannerView = 'list'; showDone = true; screen = 'agenda'; close(); render(true); break;
    }
    case 'appearance': appearanceDrawer(); break;
    case 'setBg': saveUiPrefs({ bg: v || 'glow' }); nav(); appearanceDrawer(); break;
    case 'triggerPhotoUpload': $('#appearancePhotoInput')?.click(); break;
    case 'setDensity': saveUiPrefs({ density: v || 'normal' }); nav(); appearanceDrawer(); break;
    case 'classicLayout': saveUiPrefs(window.MasarUiCore ? window.MasarUiCore.CLASSIC_UI_PREFS : {}); render(); appearanceDrawer(); break;
    case 'restoreUiPrefs': saveUiPrefs(defaultUiPrefs()); render(); appearanceDrawer(); break;
    case 'plannerTools': plannerToolsDialog(); break;
    case 'profileMenu': profileMenuDialog(); break;
    case 'openCatalogPicker': close(); window.MasarCatalog?.open?.('picker'); break;
    case 'overviewStats': overviewStatsDialog(); break;
    case 'study':
      if (screen !== 'study') { studyState.returnScreen = screen; studyState.returnScroll = window.scrollY || 0; }
      close(); screen = 'study'; render(true); break;
    case 'openStudy': {
      const st = byId(v);
      if (screen !== 'study') { studyState.returnScreen = screen; studyState.returnScroll = window.scrollY || 0; }
      studyState.taskId = st ? st.id : '';
      studyState.courseId = st ? (st.courseId || '') : '';
      studyState.attId = st?.attachments?.[0]?.id || '';
      studyState.localFileId = st?.attachments?.[0]?.localFileId || '';
      studyState.attUrl = '';
      studyState.attName = st?.attachments?.[0]?.name || st?.title || '';
      studyState.noteStatus = ''; studyState.noteError = '';
      close(); screen = 'study'; render(true); break;
    }
    case 'openStudyCourse':
      if (screen !== 'study') { studyState.returnScreen = screen; studyState.returnScroll = window.scrollY || 0; }
      studyState.taskId = ''; studyState.courseId = String(v || ''); studyState.attId = ''; studyState.localFileId = ''; studyState.attUrl = '';
      studyState.attName = courseById(v)?.name || ''; studyState.noteStatus = ''; studyState.noteError = '';
      close(); screen = 'study'; render(true); break;
    case 'exitStudy': {
      const back = studyState.returnScreen || 'agenda';
      const sc = studyState.returnScroll || 0;
      screen = back === 'study' ? 'agenda' : back;
      render();
      requestAnimationFrame(() => window.scrollTo({ top: sc }));
      break;
    }
    case 'toggleStudyDim': studyState.dim = !studyState.dim; render(); break;
    case 'pickStudyAtt': {
      const [tid, aid] = String(v || '').split('|');
      const st = byId(tid);
      const att = st?.attachments?.find((a) => a.id === aid);
      if (att) {
        studyState.taskId = tid; studyState.attId = att.id; studyState.localFileId = att.localFileId || '';
        studyState.attUrl = att.originalUrl || ''; studyState.attName = att.name || ''; render();
      }
      break;
    }
    case 'retryStudyNote': {
      const ta = $('#studyNotesInput');
      if (ta) scheduleStudyNoteSave(ta.dataset.noteKey, ta.dataset.courseId, ta.dataset.docKey, ta.value);
      break;
    }
    case 'island': islandDialog(); break;
    case 'timerOptions': timerOptionsDialog(); break;
    case 'setFocusDur':
      timerPresetMins = normalizeDurSafe(v);
      dbState.settings.focusDuration = timerPresetMins;
      dbState.settings.updatedAt = isoNow();
      focusSession = null;
      saveLocalState(true); close(); render(); break;
    case 'setFocusMode':
      focusMode = v === 'stopwatch' ? 'stopwatch' : 'timer';
      try { localStorage.setItem('msr.mobile.focusMode', focusMode); } catch {}
      nav(); render();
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
      nav(); render();
      if (popup === 'island') islandDialog();
      break;
    }
    case 'resetStopwatch':
      stopwatchSession = { startedAt: null, elapsedMs: 0, taskId: '', courseId: '' };
      saveStopwatchState();
      nav(); render();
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
      nav(); render();
      if (popup === 'island') islandDialog();
      toast('تم حفظ جلسة المذاكرة (' + formatStudyDurationArabic(elapsedSec) + ') ✓');
      break;
    }
    case 'toggleFocus': {
      const total = focusSession ? Number(focusSession.total) || timerPresetMins * 60 : timerPresetMins * 60;
      if (focusSession && focusSession.end) {
        focusSession = { ...focusSession, end: null, left: remaining() };
      } else {
        const left = (focusSession && remaining() > 0) ? remaining() : total;
        focusSession = { id: focusSession?.id || studyState.taskId || '', total, left, end: Date.now() + left * 1000 };
      }
      nav(); render();
      if (popup === 'island') islandDialog();
      break;
    }
    case 'resetFocus':
      focusSession = null; nav(); render();
      if (popup === 'island') islandDialog();
      break;
    case 'taskMenu': taskMenuDialog(v); break;
    case 'filterCourseMenu': filterCourseMenuDialog(); break;
    case 'setCourseFilter': courseFilter = v || ''; close(); render(); break;
    case 'materials': chosen = ''; typeFilter = ''; screen = 'materials'; folded.clear(); close(); render(true); break;
    case 'grades':
      chosen = ''; typeFilter = ''; screen = 'grades'; folded.clear(); close(); render(true);
      if (window.MasarPersonalGrades && gradesSubTab === 'official') void window.MasarPersonalGrades.refreshFromServer(() => render());
      else if (window.MasarLeaderboardHub && gradesSubTab === 'leaderboard') void window.MasarLeaderboardHub.refreshFromServer(() => render());
      break;
    case 'gradesSubTab':
      gradesSubTab = (v === 'tracker' || v === 'leaderboard') ? v : 'official';
      render(true);
      if (gradesSubTab === 'official' && window.MasarPersonalGrades) void window.MasarPersonalGrades.refreshFromServer(() => render());
      else if (gradesSubTab === 'leaderboard' && window.MasarLeaderboardHub) void window.MasarLeaderboardHub.refreshFromServer(() => render());
      break;
    case 'matKind': matKindFilter = v || 'all'; render(); break;
    case 'matSource':
      matSourceFilter = v || 'all';
      if (matSourceFilter === 'teams') { teamsFileType = 'all'; teamsSearch = ''; }
      render(); break;
    case 'teamsCourse':
      teamsCourseId = v || ''; teamsPath = ['General']; teamsFileType = 'all'; teamsSearch = ''; render(); break;
    case 'teamsOpenFolder':
      teamsPath = String(v || '').split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
      if (!teamsPath.length) teamsPath = ['General'];
      teamsFileType = 'all'; teamsSearch = ''; render(); break;
    case 'teamsBreadcrumb': {
      const depthIdx = Math.max(0, parseInt(v, 10) || 0);
      teamsPath = depthIdx === 0 ? [] : teamsPath.slice(0, depthIdx);
      teamsFileType = 'all'; teamsSearch = ''; render(); break;
    }
    case 'teamsUp':
      teamsPath = teamsPath.length > 1 ? teamsPath.slice(0, -1) : ['General'];
      teamsFileType = 'all'; teamsSearch = ''; render(); break;
    case 'teamsFileType': teamsFileType = v || 'all'; render(); break;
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
    case 'course':
      courseFilter = courseFilter === v ? '' : v;
      if (screen === 'materials') {
        teamsCourseId = '';
        teamsPath = ['General'];
        teamsFileType = 'all';
        teamsSearch = '';
      }
      close(); render(true); break;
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
    case 'markAllOverdueDone': {
      const C = window.MasarUiCore;
      const targets = C
        ? C.getOverdueDeliverables(semesterTasks(), nowMs())
        : semesterDeliverables().filter((x) => !isDone(x) && late(x));
      if (!targets.length) {
        toast('لا توجد مهام متأخرة حالياً ✓');
        break;
      }
      if (!confirm('تحديد كل المهام المتأخرة (' + targets.length + ') كمكتملة؟')) break;
      const now = isoNow();
      for (const x of targets) {
        x.status = 'done';
        x.completedAt = now;
        x.updatedAt = now;
        if (focusSession?.id === x.id) focusSession = null;
      }
      if (popup === 'allDue' || popup === 'overviewStats') close();
      saveLocalState(true);
      playChime();
      celebrateBadge('ممتاز!', 'تم إكمال ' + targets.length + ' مهمة متأخرة');
      render();
      toast('تم إكمال كل المهام المتأخرة (' + targets.length + ') ✓');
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
      if (spec.mode === 'drive') {
        const barLinks =
          '<div class="row tight wrap">' +
          '<a class="control" style="min-height:34px;padding:0 12px;text-decoration:none" href="' + esc(spec.viewUrl) + '" target="_blank" rel="noopener noreferrer">فتح في Drive</a>' +
          '<a class="control" style="min-height:34px;padding:0 12px;text-decoration:none" href="' + esc(spec.downloadUrl) + '" target="_blank" rel="noopener noreferrer">تحميل مباشر</a>' +
          '</div>';
        show('معاينة: ' + esc(att.name), '<div class="preview-box"><div class="preview-bar"><strong>' + esc(att.name) + '</strong>' + barLinks + '</div><iframe class="preview-frame" src="' + esc(spec.url) + '" allow="autoplay" referrerpolicy="no-referrer"></iframe></div>');
        dlg.className = 'preview-modal';
      } else if (spec.mode === 'external') {
        show('معاينة: ' + esc(att.name), '<div class="panel" style="display:flex;flex-direction:column;gap:12px"><strong>' + esc(att.name) + '</strong><p class="quiet" style="margin:0">هذا الملف محفوظ على Microsoft Teams / SharePoint ولا يسمح بالعرض داخل التطبيق على الموبايل. يمكنك فتحه مباشرة في المتصفح أو تطبيق Teams.</p><div class="row tight wrap"><a class="primary" style="text-decoration:none" href="' + esc(spec.url) + '" target="_blank" rel="noopener noreferrer">فتح في المتصفح / Teams</a></div></div>');
        dlg.className = 'preview-modal';
      } else if (spec.mode === 'cloud') {
        if (!currentUser || !fbDb || !fbModules) {
          const fallbackBtn = spec.fallbackUrl ? '<a class="control" style="min-height:34px;padding:0 12px;text-decoration:none;margin-top:8px;display:inline-flex" href="' + esc(spec.fallbackUrl) + '" target="_blank" rel="noopener noreferrer">فتح الرابط الخارجي</a>' : '';
          show('معاينة: ' + esc(att.name), '<div class="panel"><p class="quiet">سجّل الدخول بحساب جوجل وأنت متصل بالإنترنت لمعاينة هذا الملف من السحابة.</p>' + fallbackBtn + '</div>');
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
          if (!snap.exists()) {
            const fbHtml = spec.fallbackUrl
              ? '<div style="margin-top:10px"><a class="primary" style="text-decoration:none" href="' + esc(spec.fallbackUrl) + '" target="_blank" rel="noopener noreferrer">فتح الرابط الخارجي</a></div>'
              : '';
            box.innerHTML = '<p class="quiet" style="margin:0">الملف محفوظ على الكمبيوتر فقط (أو لم يُرفع بعد إلى Google Drive).</p>' + fbHtml;
            return;
          }
          const d = snap.data(), bin = atob(d.base64Data || ''), bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          if (!dlg.open) return;
          const safeBlobMime = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(String(d.mimeType || '').split(';')[0].trim().toLowerCase())
            ? String(d.mimeType).split(';')[0].trim().toLowerCase()
            : 'application/octet-stream';
          const canInlineBlob = safeBlobMime !== 'application/octet-stream';
          activePreviewBlobUrl = URL.createObjectURL(new Blob([bytes], { type: safeBlobMime }));
          box.className = 'preview-box';
          box.innerHTML = '<div class="preview-bar"><strong>' + esc(att.name) + '</strong><div class="row tight wrap"><a class="control" style="min-height:34px;padding:0 12px;text-decoration:none" href="' + activePreviewBlobUrl + '" target="_blank" rel="noopener noreferrer">فتح في نافذة جديدة</a><a class="control" style="min-height:34px;padding:0 12px;text-decoration:none" href="' + activePreviewBlobUrl + '" download="' + esc(att.name) + '">تحميل الملف</a></div></div>' +
            (canInlineBlob
              ? (spec.isImg ? '<img class="preview-img" src="' + activePreviewBlobUrl + '">' : '<iframe class="preview-frame" src="' + activePreviewBlobUrl + '"></iframe>')
              : '<div class="panel"><p class="quiet">نوع الملف غير قابل للمعاينة داخل التطبيق — اضغط «تحميل الملف».</p></div>');
        } catch (err) {
          const box = $('#cloudPvBox');
          if (box) box.textContent = 'تعذر تحميل المعاينة: ' + (err?.message || err);
          toast('تعذر تحميل المعاينة');
        }
      } else {
        const media = spec.mode === 'img'
          ? '<img class="preview-img" src="' + esc(spec.url) + '">'
          : '<iframe class="preview-frame" src="' + esc(spec.url) + '" referrerpolicy="no-referrer"></iframe>';
        const extHref = driveDirectDownloadUrl(att.originalUrl) || safeHttpUrl(spec.url);
        const extLink = extHref ? '<a class="control" style="min-height:34px;padding:0 12px;text-decoration:none" href="' + esc(extHref) + '" target="_blank" rel="noopener noreferrer">تحميل / فتح خارجي</a>' : '';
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
      if (IS_SUPABASE_MODE) await sbAdapter.signOut().catch(() => {});
      if (fbAuth && fbModules) await fbModules.signOut(fbAuth).catch(() => {});
      currentUser = null;
      lastSignedInUid = '';
      if (unsubSnapshot) { unsubSnapshot(); unsubSnapshot = null; }
      await clearUserSessionCaches();
      if (fbDb && fbModules?.terminate) { await fbModules.terminate(fbDb).catch(() => {}); }
      if (fbDb && fbModules?.clearIndexedDbPersistence) { await fbModules.clearIndexedDbPersistence(fbDb).catch(() => {}); }
      updateSyncPill('offline', 'سجّل بجوجل'); close(); render(); toast('تم تسجيل الخروج ومسح البيانات المحلية والكاش بالكامل');
      break;
    case 'syncNow': {
      toast('جاري سحب أحدث التحديثات...');
      const pulled = await pullStateFromCloudServer({ forceServer: true });
      if (!pulled.ok) {
        toast(pulled.error || 'تعذر التحديث — تحقق من الاتصال');
        break;
      }
      if (pulled.needPush) {
        const pushed = await pushStateToCloud();
        if (!pushed.ok) {
          toast('تم سحب التحديثات لكن تعذر رفع التعديلات المحلية: ' + (pushed.reason || ''));
          break;
        }
      }
      toast('تم التحديث والمزامنة بنجاح ✓');
      break;
    }
    case 'sendAdminDiag': {
      if (!navigator.onLine) { toast('أنت أوفلاين حالياً — وصل الإنترنت لإرسال التشخيص.'); break; }
      if (!currentUser) { toast('سجّل الدخول بحساب جوجل أولاً لإرسال التشخيص.'); break; }
      const diagSummary = [
        'v=' + APP_VERSION,
        'build=' + APP_BUILD,
        'device=' + detectMobileDeviceType(),
        'online=' + (navigator.onLine ? 'yes' : 'no'),
        'sw=' + (swReg && swReg.active ? 'active' : 'none'),
        'screen=' + screen,
        'courses=' + (Array.isArray(dbState.courses) ? dbState.courses.length : 0),
        'tasks=' + (Array.isArray(dbState.tasks) ? dbState.tasks.length : 0),
        'catV=' + Number(dbState.catalog?.version || 0) + '/' + (Array.isArray(dbState.catalog?.courses) ? dbState.catalog.courses.length : 0),
        'enrolled=' + (Array.isArray(dbState.enrolledCourseIds) ? dbState.enrolledCourseIds.length : 0),
        syncStatus.error ? ('err=' + String(syncStatus.error).slice(0, 120)) : 'err=none',
      ].join(' | ').slice(0, 580);
      toast('جاري إرسال التشخيص للأدمن...');
      const dr = await reportUserPresence({ force: true, diagNote: diagSummary });
      if (dr && dr.ok) toast('تم إرسال التشخيص للأدمن بنجاح ✓');
      else toast('تعذر إرسال التشخيص — تحقق من الاتصال أو قواعد Firestore.');
      break;
    }
    case 'checkMobileUpdate':
      try {
        try { sessionStorage.removeItem('masar_reloaded_build'); } catch {}
        toast('جاري فحص التحديثات...');
        const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) {
          void reportUserPresence({ force: true });
          toast('الإصدار الحالي v' + APP_VERSION + ' (' + APP_BUILD + ') هو الأحدث المتاح حالياً.');
          break;
        }
        const remote = await r.json();
        if (remote.version === APP_VERSION && remote.build === APP_BUILD) {
          void reportUserPresence({ force: true });
          toast('تطبيق الموبايل على أحدث إصدار بالفعل ✓ (v' + APP_VERSION + ' · ' + APP_BUILD + ')');
        } else {
          toast('يوجد تحديث جديد (' + (remote.build || ('v' + (remote.version || ''))) + ') — جاري التحديث...');
          await forceReloadMobileBuild(remote.build || Date.now());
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
    case 'printFile': {
      const raw = String(v || '');
      const sepIdx = raw.indexOf('|');
      const kind = sepIdx > -1 ? raw.slice(0, sepIdx) : 'url';
      const targetVal = sepIdx > -1 ? raw.slice(sepIdx + 1) : raw;
      if (kind === 'url' && safeHttpUrl(targetVal)) {
        const a = document.createElement('a');
        a.href = safeHttpUrl(targetVal);
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast('تم فتح الملف — يمكنك طباعته من خيارات المتصفح');
      } else {
        toast('افتح الملف للمعاينة ثم اختر الطباعة من قائمة المتصفح');
      }
      break;
    }
    case 'copyFileLink': {
      const raw = String(v || '');
      const sepIdx = raw.indexOf('|');
      const targetVal = sepIdx > -1 ? raw.slice(sepIdx + 1) : raw;
      const linkToCopy = safeHttpUrl(targetVal);
      if (!linkToCopy) { toast('لا يوجد رابط لنسخه'); break; }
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
    case 'close': close(); break;
  }
}

document.addEventListener('click', (e) => {
  const clickedMore = e.target.closest('.te-more-wrap');
  $$('.te-more-wrap[open]').forEach((d) => {
    if (d !== clickedMore) d.removeAttribute('open');
  });
  if (clickedMore && e.target.closest('.te-menu-item')) {
    clickedMore.removeAttribute('open');
  }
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
  } else if (el.dataset?.prefKey) {
    saveUiPrefs({ [el.dataset.prefKey]: Boolean(el.checked) });
    render();
    appearanceDrawer();
  } else if (el.id === 'appearancePhotoInput') {
    const file = el.files?.[0];
    if (file && /^image\/(jpeg|webp|png)$/i.test(file.type)) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        if (dataUrl && dataUrl.length < 3500000 && SAFE_PHOTO_DATA_URL_RE.test(dataUrl)) {
          localPhotoUrl = dataUrl;
          try { localStorage.setItem(LS_STUDY_PHOTO, dataUrl); } catch {}
          saveUiPrefs({ bg: 'photo' });
          nav(); appearanceDrawer();
        } else {
          toast('حجم أو صيغة الصورة غير مدعومة');
        }
      };
      reader.readAsDataURL(file);
    }
    el.value = '';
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
  } else if (f.id === 'adminCredLoginForm') {
    await signInAdminWithPassword(fd.get('username'), fd.get('password'));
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
async function forceReloadMobileBuild(targetBuild, forceToken) {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister().catch(() => {})));
    }
  } catch {}
  try {
    if ('caches' in window) {
      const ks = await caches.keys();
      await Promise.all(
        ks.filter((k) => k !== ALERTS_CACHE_NAME && k !== 'masar-pdfs-v1').map((k) => caches.delete(k))
      );
    }
  } catch {}
  const u = new URL(location.href);
  u.searchParams.set('v', String(targetBuild || Date.now()));
  if (forceToken) u.searchParams.set('fu', String(forceToken));
  setTimeout(() => location.replace(u.toString()), 550);
}

function compareBuildStrings(a, b) {
  const pa = String(a || '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '').split('.').map((x) => parseInt(x, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return da < db ? -1 : 1;
  }
  return 0;
}

let remoteForceUpdateInFlight = false;
async function applyRemoteForceUpdateIfNeeded(policy) {
  if (remoteForceUpdateInFlight || !policy || typeof policy !== 'object') return false;
  const token = String(policy.token || '').trim();
  const targetBuild = String(policy.targetBuild || '').trim();
  const mode = String(policy.mode || 'outdated').trim();
  if (!token) return false;
  let appliedToken = '';
  try { appliedToken = String(localStorage.getItem('masar_applied_fu_token') || ''); } catch {}
  const stillOutdated = Boolean(targetBuild && compareBuildStrings(APP_BUILD, targetBuild) < 0);
  if (appliedToken === token && (mode === 'all' || !stillOutdated)) return false;

  const uid = String(currentUser?.uid || '').trim();
  let shouldRun = false;
  if (mode === 'all') {
    shouldRun = true;
  } else if (mode === 'uids') {
    const uids = Array.isArray(policy.targetUids) ? policy.targetUids.map((x) => String(x || '').trim()) : [];
    shouldRun = Boolean(uid && uids.includes(uid));
  } else {
    if (targetBuild && compareBuildStrings(APP_BUILD, targetBuild) >= 0) {
      try {
        localStorage.setItem('masar_applied_fu_token', token);
        localStorage.setItem('masar_applied_fu_at', isoNow());
      } catch {}
      return false;
    }
    shouldRun = stillOutdated;
  }
  if (!shouldRun) return false;

  // Prevent reload loops within the same tab session without permanently burning the token while still outdated
  if (stillOutdated) {
    try {
      if (sessionStorage.getItem('masar_fu_attempt') === token) return false;
      sessionStorage.setItem('masar_fu_attempt', token);
    } catch {}
  } else {
    try {
      localStorage.setItem('masar_applied_fu_token', token);
      localStorage.setItem('masar_applied_fu_at', isoNow());
    } catch {}
  }

  remoteForceUpdateInFlight = true;
  try {
    const ov = document.createElement('div');
    ov.id = 'masarForceUpdateOverlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(13,13,18,.94);backdrop-filter:blur(12px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;color:#f3f1fa;font-family:inherit';
    ov.innerHTML =
      '<div style="width:44px;height:44px;border-radius:999px;border:3px solid rgba(187,166,255,.25);border-top-color:#bba6ff;animation:masSpin .8s linear infinite"></div>' +
      '<strong style="font-size:17px">جاري تطبيق تحديث إجباري من إدارة مسار...</strong>' +
      '<small style="color:#a09fb2;font-size:13px">يتم الآن تحديث التطبيق تلقائياً إلى الإصدار ' + esc(targetBuild || 'الأحدث') + ' بدون فقدان أي بيانات</small>';
    document.body.appendChild(ov);
  } catch {}
  await forceReloadMobileBuild(targetBuild || Date.now(), token);
  return true;
}

let lastUpdateCheckMs = 0;
async function autoCheckForMobileUpdate(forceNow = false) {
  if (!navigator.onLine) return;
  if (!forceNow && Date.now() - lastUpdateCheckMs < 30000) return;
  lastUpdateCheckMs = Date.now();
  try {
    const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const remote = await r.json();
    if (!remote || !remote.version || !remote.build) return;
    if (remote.forceUpdate && typeof remote.forceUpdate === 'object') {
      const ran = await applyRemoteForceUpdateIfNeeded(remote.forceUpdate);
      if (ran) return;
    }
    if (remote.version === APP_VERSION && remote.build === APP_BUILD) return;
    try {
      if (sessionStorage.getItem('masar_reloaded_build') === String(remote.build)) return;
      sessionStorage.setItem('masar_reloaded_build', String(remote.build));
    } catch {}
    toast('جاري تحديث مسار تلقائياً إلى ' + remote.build + '...');
    await forceReloadMobileBuild(remote.build);
  } catch {}
}

// Clean cache-busting query params after a force update and immediately report updated build
try {
  const curUrl = new URL(location.href);
  if (curUrl.searchParams.has('fu') || curUrl.searchParams.has('v')) {
    const landedFu = String(curUrl.searchParams.get('fu') || '').trim();
    if (landedFu) {
      try {
        localStorage.setItem('masar_applied_fu_token', landedFu);
        localStorage.setItem('masar_applied_fu_at', isoNow());
        sessionStorage.removeItem('masar_fu_attempt');
      } catch {}
    }
    curUrl.searchParams.delete('fu');
    curUrl.searchParams.delete('v');
    history.replaceState(null, '', curUrl.pathname + (curUrl.search || '') + (curUrl.hash || ''));
    setTimeout(() => { void reportUserPresence({ force: true }); }, 1500);
  }
} catch {}
setTimeout(() => { void autoCheckForMobileUpdate(true); }, 1200);

let lastVisibilityCatalogPullMs = 0;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    checkUpcomingDeadlinesForMobileAlerts();
    void autoCheckForMobileUpdate();
    const nowV = Date.now();
    if (navigator.onLine && currentUser && nowV - lastVisibilityCatalogPullMs >= 30000) {
      lastVisibilityCatalogPullMs = nowV;
      void (async () => {
        const pc = await pullPublicCatalogFromCloud({ forceServer: true });
        if (pc && pc.pulled) render();
        void reportUserPresence({ force: Boolean(pc && pc.pulled) });
      })();
    } else {
      void reportUserPresence({ force: false });
    }
  }
});

setInterval(() => {
  const hasSw = Boolean(stopwatchSession && stopwatchSession.startedAt);
  if (focusSession?.end) {
    const left = remaining();
    const tEl = $('#tick'), nEl = $('#ticknav');
    if (tEl) tEl.textContent = fmt(left);
    if (nEl) nEl.textContent = fmt(left);
    refreshFocusClocksInPlace();
    if (left <= 0) {
      const finishedSec = Math.max(60, Number(focusSession.total) || timerPresetMins * 60);
      logCompletedStudySession('timer', finishedSec, { taskId: focusSession.id || '' });
      focusSession = null;
      playChime();
      void showMobileNotification('مسار — انتهت جلسة التركيز!', 'ممتاز! تم حفظ الجلسة — خذ راحة قصيرة أو كمّل مهمتك.');
      nav();
      render();
      if (tEl) timerPane(byId($('#focusitem')?.value), timerPresetMins, !$('#focusitem')?.value);
    }
  } else if (hasSw) {
    refreshFocusClocksInPlace();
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
    const h = String(location.hash || '');
    if (h === '#study') { screen = 'study'; render(true); return; }
    if (h === '#month' || h === '#calendar') { screen = 'agenda'; plannerView = 'month'; render(true); return; }
    if (h && h.startsWith('#task=')) {
      const tid = decodeURIComponent(h.slice(6));
      history.replaceState(null, '', location.pathname + location.search);
      const target = byId(tid);
      if (target) showDetail(target);
    }
  } catch {}
}
window.addEventListener('hashchange', openTaskFromHash);
window.addEventListener('masar:catalog-synced', () => {
  syncFromLocalStorageAndPush();
});

window.addEventListener('masar:open-courses', () => {
  coursesDialog();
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

window.MasarPersonalGrades?.bindEvents(() => ({
  courses: semesterCourses(),
  render: () => render(),
  onToast: (msg) => toast(msg),
  onMobileRefresh: () => pullStateFromCloudServer({ forceServer: true, skipRender: true }),
  onClaimProfile: async (universityId, claimCode = '') => {
    const res = await claimAndPullStudentGradesFromCloud(universityId, '', { forceServer: true, allowClaim: true, claimCode });
    if (res && res.ok) {
      scheduleCloudPush();
      void reportUserPresence({ force: true });
    }
    return res;
  },
  onProfileSaved: (prof, pg) => {
    dbState.settings = dbState.settings || {};
    dbState.settings.studentProfile = prof;
    dbState.settings.updatedAt = isoNow();
    dbState.myGradesCache = pg;
    saveLocalState(true);
    if (currentUser) {
      scheduleCloudPush();
      if (prof && prof.universityId) {
        void pullStudentGradesFromCloud(prof.universityId, { forceServer: true }).then((res) => {
          if (res && !res.ok && res.error) toast(res.error);
          render();
        });
      }
    }
  },
}));
window.MasarLeaderboardHub?.bindEvents(() => ({
  render: () => render(),
  onToast: (msg) => toast(msg),
  onMobileRefresh: () => pullPublicLeaderboardFromCloud({ forceServer: true }),
}));
if (window.MasarLeaderboardHub) {
  const _lbDl = window.MasarLeaderboardHub.readDeepLinkFromUrl();
  if (_lbDl && (_lbDl.tab === 'leaderboard' || _lbDl.tab === 'overall' || _lbDl.course || _lbDl.joinSquad)) {
    window.MasarLeaderboardHub.applyDeepLink(_lbDl);
    screen = 'grades';
    gradesSubTab = 'leaderboard';
  }
}
if (!localStorage.getItem(LS_STATE)) saveLocalState(false);
render();
void syncAlertsCacheForSW();
void initFirebase();
setTimeout(() => { openTaskFromHash(); void autoCheckForMobileUpdate(); }, 1200);
