(function (global) {
  'use strict';

  const ICONS = {
    cal: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18m-14 4h2m3 0h2m-7 3h2',
    book: 'M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15',
    books: 'M4 4v16m5-16v16m4-15 4-1 4 15-4 1Z',
    chart: 'M4 20V9m8 11V4m8 16v-7',
    chat: 'M21 11.7a9 9 0 0 1-13.4 8L3 21l1.3-4.5A9 9 0 1 1 21 11.7ZM8 11.8h.1m3.9 0h.1m3.9 0h.1',
    gear: 'M9.5 2.8h5l.8 2.4 2 .9 2.4-1 2.3 4-2 1.9v2l2 1.9-2.3 4-2.4-1-2 .9-.8 2.4h-5l-.8-2.4-2-.9-2.4 1-2.3-4 2-1.9v-2L2 9.1l2.3-4 2.4 1 2-.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
    bell: 'M18 9a6 6 0 1 0-12 0c0 6-3 6-3 8q0 1 2 1h14q2 0 2-1c0-2-3-2-3-8M10 21q2 2 4 0',
    plus: 'M12 5v14M5 12h14',
    x: 'M6 6l12 12M6 18 18 6',
    right: 'm9 6 6 6-6 6',
    left: 'm15 6-6 6 6 6',
    down: 'm6 9 6 6 6-6',
    up: 'm6 15 6-6 6 6',
    adjust: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    list: 'M8 5h13M8 12h13M8 19h13M3 5h.3M3 12h.3M3 19h.3',
    week: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16m6-16v16',
    board: 'M3 4h4v13H3zm7 0h4v9h-4zm7 0h4v16h-4z',
    cap: 'm2 9 10-5 10 5-10 5Zm4 3v5q6 5 12 0v-5m4-3v7',
    timer: 'M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM10 2h4m-2 0v4m6 2 2-2m-8 8 3-3',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
    play: 'M6 4.6q0-2 2-1l12 7.3q1.6 1.1 0 2.2L8 20.4q-2 1-2-1Z',
    pause: 'M8 5v14m8-14v14',
    reset: 'M3 4v6h6M4 10a8 8 0 1 1 .4 6',
    edit: 'M14 5l5 5M4 20l5-1L21 7l-4-4L5 15Z',
    file: 'M14 3H6q-2 0-2 2v14q0 2 2 2h12q2 0 2-2V9Zm0 0v6h6M8 13h8m-8 4h5',
    code: 'M8 7l-5 5 5 5m8-10 5 5-5 5m-3-13-2 16',
    clip: 'M20 12 12 20A6 6 0 0 1 4 12L13 3A4 4 0 0 1 19 9L9 19A2.2 2.2 0 0 1 6 16L15 7',
    check: 'm4 12 5 5L20 6',
    more: 'M5 12h.1M12 12h.1M19 12h.1',
    filter: 'M3 6h18M6 12h12m-9 6h6',
    headphones: 'M3 15v-3a9 9 0 1 1 18 0v3M3 13h3q2 0 2 2v4q0 2-2 2H5q-2 0-2-2Zm18 0h-3q-2 0-2 2v4q0 2 2 2h1q2 0 2-2Z',
    moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
    sync: 'M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 16.5 1M20 15a8.5 8.5 0 0 1-16.5-1',
    trash: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
    download: 'M12 3v12m-4-4 4 4 4-4m-13 5v4h18v-4',
    external: 'M14 4h6v6M10 14 20 4M18 14v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7ZM12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6Z',
    camera: 'M4 8h3l2-3h6l2 3h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7Z',
    alert: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm0 4.5v5m0 3.5h.01',
    bolt: 'M14 2 4 14h7l-1 8 10-12h-8Z',
    tools: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z',
    cards: 'M4 5h16q2 0 2 2v4q0 2-2 2H4q-2 0-2-2V7q0-2 2-2Zm0 10h16q2 0 2 2v1q0 2-2 2H4q-2 0-2-2v-1q0-2 2-2Z',
  };

  const ICON_ALIAS = {
    agenda: 'list',
    calendar: 'cal',
    materials: 'books',
    grades: 'chart',
    whatsapp: 'chat',
    courses: 'books',
    setting: 'gear',
    close: 'x',
    computer: 'code',
    matrix: 'books',
    network: 'code',
    calendarIcon: 'cal',
  };

  function iconSvg(key, size) {
    const k = ICONS[key] ? key : (ICON_ALIAS[key] || 'file');
    const n = size || 20;
    const sw = (k === 'more' || k === 'pause') ? 3 : 1.75;
    const fill = k === 'play' ? 'currentColor' : 'none';
    return '<svg aria-hidden="true" width="' + n + '" height="' + n + '" viewBox="0 0 24 24" fill="' + fill + '" stroke="currentColor" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"><path d="' + ICONS[k] + '"/></svg>';
  }

  function masarLogoSvg() {
    return '<svg aria-hidden="true" width="38" height="34" viewBox="0 0 38 34"><defs><linearGradient id="masar-lg" x2="1" y2="1"><stop stop-color="#deceff"/><stop offset="1" stop-color="#9276ff"/></linearGradient></defs><path d="M5 27 15 7M17 27 27 7" fill="none" stroke="url(#masar-lg)" stroke-width="8" stroke-linecap="round"/><circle cx="31" cy="26" r="4.4" fill="#89ddcd"/></svg>';
  }

  const ARABIC_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const ARABIC_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  const DEFAULT_UI_PREFS = Object.freeze({
    upcoming: true,
    progress: true,
    bigTimer: false,
    bg: 'glow',
    density: 'normal',
    exam: true,
    focus: true,
    flip: false,
    reverse: false,
    listMode: 'day',
  });

  const CLASSIC_UI_PREFS = Object.freeze({
    exam: true,
    focus: true,
    reverse: false,
    flip: false,
    progress: false,
    upcoming: false,
    bigTimer: true,
  });

  const VALID_DURATIONS = [15, 25, 45, 60];

  function normalizeUiPrefs(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const bg = ['plain', 'glow', 'aurora', 'photo'].includes(String(src.bg || '').toLowerCase())
      ? String(src.bg).toLowerCase()
      : 'glow';
    const density = ['minimal', 'normal', 'compact'].includes(String(src.density || '').toLowerCase())
      ? String(src.density).toLowerCase()
      : 'normal';
    const listMode = String(src.listMode || '').toLowerCase() === 'timeline' ? 'timeline' : 'day';
    return {
      upcoming: src.upcoming !== undefined ? Boolean(src.upcoming) : true,
      progress: src.progress !== undefined ? Boolean(src.progress) : true,
      bigTimer: Boolean(src.bigTimer),
      bg,
      density,
      exam: src.exam !== undefined ? Boolean(src.exam) : true,
      focus: src.focus !== undefined ? Boolean(src.focus) : true,
      flip: Boolean(src.flip),
      reverse: Boolean(src.reverse),
      listMode,
    };
  }

  function normalizeDuration(val) {
    const n = Number(val);
    return VALID_DURATIONS.includes(n) ? n : 25;
  }

  function getNow() {
    if (typeof global.__MASAR_CLOCK__ === 'function') {
      const v = global.__MASAR_CLOCK__();
      return v instanceof Date ? new Date(v.getTime()) : new Date(v);
    }
    return new Date();
  }

  function pad(n) {
    return String(Math.floor(Math.abs(n))).padStart(2, '0');
  }

  function dateKeyFromDate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function parseDayKey(key) {
    const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  }

  function addDays(dayKey, delta) {
    const d = parseDayKey(dayKey) || getNow();
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + Number(delta || 0), 12, 0, 0, 0);
    return dateKeyFromDate(next);
  }

  function getSatWeekStart(dayKey) {
    const d = parseDayKey(dayKey) || getNow();
    const back = (d.getDay() + 1) % 7; // Saturday = 0
    return dateKeyFromDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12, 0, 0, 0));
  }

  function getWeekRange(dayKey) {
    const start = getSatWeekStart(dayKey);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }

  function getMonthGridCells(year, monthIndex) {
    const first = new Date(year, monthIndex, 1, 12, 0, 0, 0);
    const lead = (first.getDay() + 1) % 7; // Saturday first
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const total = Math.ceil((lead + daysInMonth) / 7) * 7;
    const cells = [];
    for (let i = 0; i < total; i++) {
      const d = new Date(year, monthIndex, 1 - lead + i, 12, 0, 0, 0);
      cells.push({
        key: dateKeyFromDate(d),
        dayNum: d.getDate(),
        monthIndex: d.getMonth(),
        year: d.getFullYear(),
        inMonth: d.getMonth() === monthIndex && d.getFullYear() === year,
      });
    }
    return cells;
  }

  function calendarDayDiff(fromDayKey, toDayKey) {
    const a = parseDayKey(fromDayKey);
    const b = parseDayKey(toDayKey);
    if (!a || !b) return 0;
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }

  function formatArabicDate(dayKey, includeYear) {
    const d = parseDayKey(dayKey);
    if (!d) return '';
    return ARABIC_DAYS[d.getDay()] + '، ' + d.getDate() + ' ' + ARABIC_MONTHS[d.getMonth()] + (includeYear ? ' ' + d.getFullYear() : '');
  }

  function formatArabicTime(hhmm) {
    const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m) return '';
    const h = Number(m[1]);
    const mm = m[2];
    return '<bdi>' + (h % 12 || 12) + ':' + mm + '</bdi> ' + (h >= 12 ? 'م' : 'ص');
  }

  function relativeDaysArabic(diff) {
    if (diff < 0) return diff === -1 ? 'أمس' : 'منذ ' + Math.abs(diff) + (Math.abs(diff) < 11 ? ' أيام' : ' يومًا');
    if (diff === 0) return 'اليوم';
    if (diff === 1) return 'غدًا';
    if (diff === 2) return 'بعد يومين';
    return diff < 11 ? 'بعد ' + diff + ' أيام' : 'بعد ' + diff + ' يومًا';
  }

  function greetingForHour(hour) {
    if (hour < 12) return 'صباح الخير';
    if (hour < 18) return 'طاب مساؤك';
    return 'مساء الخير';
  }

  function isEligibleDeliverable(t) {
    if (!t || typeof t !== 'object') return false;
    if (t.type === 'material' || t.type === 'grade' || t.type === 'wa_notice') return false;
    if (t.sourceType === 'whatsapp') return false;
    return true;
  }

  function getTaskDueMs(t) {
    if (!t || !t.dueAt) return NaN;
    const ms = Date.parse(t.dueAt);
    return Number.isNaN(ms) ? NaN : ms;
  }

  function compareByDueAndId(a, b) {
    const am = getTaskDueMs(a);
    const bm = getTaskDueMs(b);
    if (Number.isNaN(am) && Number.isNaN(bm)) return String(a.id || '').localeCompare(String(b.id || ''));
    if (Number.isNaN(am)) return 1;
    if (Number.isNaN(bm)) return -1;
    return am - bm || String(a.id || '').localeCompare(String(b.id || ''));
  }

  function getFutureDeliverables(tasks, nowMs) {
    const ref = Number.isFinite(nowMs) ? nowMs : getNow().getTime();
    return (tasks || [])
      .filter((t) => isEligibleDeliverable(t) && t.status !== 'done')
      .filter((t) => {
        const ms = getTaskDueMs(t);
        return !Number.isNaN(ms) && ms >= ref;
      })
      .sort(compareByDueAndId);
  }

  function getOverdueDeliverables(tasks, nowMs) {
    const ref = Number.isFinite(nowMs) ? nowMs : getNow().getTime();
    return (tasks || [])
      .filter((t) => isEligibleDeliverable(t) && t.status !== 'done')
      .filter((t) => {
        const ms = getTaskDueMs(t);
        return !Number.isNaN(ms) && ms < ref;
      })
      .sort(compareByDueAndId);
  }

  function getFeaturedExam(tasks, nowMs) {
    const fut = getFutureDeliverables(tasks, nowMs);
    return fut.find((t) => t.type === 'exam') || null;
  }

  function getSummaryUpcoming(tasks, featuredExam, selectedDayKey, nowMs, todayKeyOverride) {
    const refDate = Number.isFinite(nowMs) ? new Date(nowMs) : getNow();
    const refMs = refDate.getTime();
    const todayKey = todayKeyOverride || dateKeyFromDate(refDate);
    const fut = getFutureDeliverables(tasks, refMs);
    const exclId = featuredExam ? String(featuredExam.id) : '';
    const withoutFeatured = fut.filter((t) => String(t.id) !== exclId);
    const dayOf = (t) => {
      const ms = getTaskDueMs(t);
      return Number.isNaN(ms) ? '' : dateKeyFromDate(new Date(ms));
    };

    if (selectedDayKey && selectedDayKey !== todayKey) {
      // Agenda is focused elsewhere: NEVER hide remaining deadlines still due later today!
      const sameDayToday = withoutFeatured.filter((t) => dayOf(t) === todayKey);
      const later = withoutFeatured.filter((t) => dayOf(t) !== todayKey);
      return [...sameDayToday, ...later].slice(0, 2);
    }

    // Today's default view: prefer next commitments beyond today's already-visible work
    const afterToday = withoutFeatured.filter((t) => dayOf(t) > todayKey);
    if (afterToday.length >= 2) return afterToday.slice(0, 2);
    const rest = withoutFeatured.filter((t) => !afterToday.includes(t));
    return [...afterToday, ...rest].slice(0, 2);
  }

  function getCourseProgressList(courses, tasks) {
    const eligible = (tasks || []).filter(isEligibleDeliverable);
    const seenByCourse = new Map();
    for (const t of eligible) {
      const cid = String(t.courseId || '');
      if (!cid) continue;
      if (!seenByCourse.has(cid)) seenByCourse.set(cid, new Map());
      seenByCourse.get(cid).set(String(t.id), t);
    }
    return (courses || []).map((c) => {
      const cid = String(c.id || '');
      const map = seenByCourse.get(cid);
      const list = map ? [...map.values()] : [];
      const total = list.length;
      const done = list.filter((t) => t.status === 'done').length;
      const pct = total > 0 ? Math.round((done * 100) / total) : 0;
      const remaining = list.filter((t) => t.status !== 'done').sort(compareByDueAndId);
      return {
        courseId: cid,
        course: c,
        done,
        total,
        pct,
        fractionLabel: total > 0 ? (done + ' / ' + total) : '—',
        remaining,
      };
    });
  }

  function formatTimerClock(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    return pad(Math.floor(s / 60)) + ':' + pad(s % 60);
  }

  function renderDialTicksSvg(remainSec, totalSec) {
    const tot = Math.max(1, Number(totalSec) || 1);
    const ratio = Math.max(0, Math.min(1, Number(remainSec) / tot));
    let s = '';
    for (let j = 0; j <= 60; j++) {
      const lit = j / 60 <= ratio;
      const stroke = lit ? ('hsl(' + (255 + j * 0.36).toFixed(1) + ' 94% ' + (69 + j * 0.32).toFixed(1) + '%)') : '#494759';
      s += '<path transform="rotate(' + (j * 3 - 90) + ' 120 115)" d="M120 4v' + (j % 5 ? 10 : 16) + '" stroke="' + stroke + '" stroke-width="2.6" stroke-linecap="round"/>';
    }
    return s;
  }

  function examDisplayTitle(task, courseName) {
    const raw = String(task?.title || '').trim();
    const stripped = raw.replace(
      /^(?:امتحان\s+الفاينال|امتحان\s+فاينال|امتحان\s+ميدتيرم|امتحان\s+ميدترم|امتحان|فاينال|فاينل|final\s+exam|midterm\s+exam|exam)\s*[-–—:·|]\s*/i,
      ''
    ).trim();
    const isGeneric = !stripped || /^(?:امتحان|امتحان\s+الفاينال|فاينال|فاينل|ميدتيرم|ميدترم|final(?:\s+exam)?|midterm(?:\s+exam)?|exam)$/i.test(stripped);
    if (!isGeneric) return stripped;
    return String(courseName || '').trim() || raw || 'امتحان';
  }

  function buildStudyNoteKey(accountScope, courseId, docKey) {
    const clean = (v, max) => String(v || 'general').trim().replace(/[^a-zA-Z0-9_\-:.]/g, '_').slice(0, max) || 'general';
    return clean(accountScope || 'local', 48) + '::' + clean(courseId || 'general', 48) + '::' + clean(docKey || 'note', 72);
  }

  global.MasarUiCore = {
    ICONS,
    ARABIC_DAYS,
    ARABIC_MONTHS,
    DEFAULT_UI_PREFS,
    CLASSIC_UI_PREFS,
    VALID_DURATIONS,
    iconSvg,
    masarLogoSvg,
    normalizeUiPrefs,
    normalizeDuration,
    getNow,
    pad,
    dateKeyFromDate,
    parseDayKey,
    addDays,
    getSatWeekStart,
    getWeekRange,
    getMonthGridCells,
    calendarDayDiff,
    formatArabicDate,
    formatArabicTime,
    relativeDaysArabic,
    greetingForHour,
    isEligibleDeliverable,
    getTaskDueMs,
    compareByDueAndId,
    getFutureDeliverables,
    getOverdueDeliverables,
    getFeaturedExam,
    getSummaryUpcoming,
    getCourseProgressList,
    examDisplayTitle,
    formatTimerClock,
    renderDialTicksSvg,
    buildStudyNoteKey,
  };
})(typeof window !== 'undefined' ? window : globalThis);
