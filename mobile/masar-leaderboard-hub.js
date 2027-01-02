/* Masar Shared Module: Leaderboard Hub (الليدربورد — الترتيب العام ومواد الدفعة)
 * Phase 4: Dual-Tier Overall Leaderboard, Dedicated Per-Course Leaderboards,
 * Lazy-Rendered Breakdown, Pagination (25/50), Clean Deep Links (zero studentId in URL).
 * Zero dependencies, zero inline event handlers, strict XSS escaping.
 * Byte-identical between app/ui/ and mobile/.
 */
(function (global) {
  'use strict';

  const LS_LEADERBOARD_CACHE = 'masar.leaderboard.cache.v1';
  const LS_PRIVACY_MODE = 'masar.leaderboard.privacyMode.v1';
  const LS_VIEWER_LOOKUP = 'masar.leaderboard.viewerId.v1';
  const LS_LOCAL_ANON_PREVIEW = 'masar.leaderboard.localAnonPreview.v1';
  const CANON_ID_RE = /^[a-z0-9_-]{1,80}$/;

  function loadBool(key, fallback) {
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const v = localStorage.getItem(key);
      return v === '1' ? true : (v === '0' ? false : fallback);
    } catch {
      return fallback;
    }
  }

  function saveBool(key, val) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, val ? '1' : '0');
    } catch {}
  }

  function loadStr(key, fallback) {
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const v = localStorage.getItem(key);
      return v == null ? fallback : String(v);
    } catch {
      return fallback;
    }
  }

  function saveStr(key, val) {
    try {
      if (typeof localStorage === 'undefined') return;
      if (val) localStorage.setItem(key, String(val));
      else localStorage.removeItem(key);
    } catch {}
  }

  const state = {
    initialized: false,
    loading: false,
    offlineUsed: false,
    errorMsg: '',
    payload: null,
    unpacked: null,
    viewerId: '',
    lookupViewerId: loadStr(LS_VIEWER_LOOKUP, ''),
    showLookupBar: false,
    lookupDraft: '',
    privacyMode: loadBool(LS_PRIVACY_MODE, false),
    viewerIsAnonymous: false,
    viewerTokenMap: {},
    peersHidden: false,
    canTogglePeersHidden: false,
    privacyBusy: false,
    overallRankSummary: null,
    localAnonPreview: loadBool(LS_LOCAL_ANON_PREVIEW, false),
    anonBusy: false,
    scope: 'overall', // 'overall' | canonicalCourseId
    overallTier: 'official', // 'official' | 'provisional'
    viewMode: 'coursework_only', // 'coursework_only' | 'with_finals'
    searchQuery: '',
    groupFilter: '',
    page: 1,
    pageSize: 25,
    expandedKeys: new Set(),
    expandedGraphsCids: new Set(),
    _onToast: null,
    _onMobileRefresh: null,
  };

  function esc(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, (ch) => (
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
    ));
  }

  function fmtNum(val) {
    const eng = global.MasarGradingEngine;
    if (eng && typeof eng.formatScore === 'function') return eng.formatScore(val);
    if (val == null || !Number.isFinite(Number(val))) return '—';
    const r = Math.round((Number(val) + Number.EPSILON) * 100) / 100;
    return String(Object.is(r, -0) ? 0 : r);
  }

  function normId(raw) {
    const eng = global.MasarGradingEngine;
    if (eng && typeof eng.normalizeStudentId === 'function') return eng.normalizeStudentId(raw);
    return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function slugCourse(raw) {
    return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  }

  function notifyToast(msg) {
    if (typeof state._onToast === 'function' && msg) {
      try { state._onToast(msg); } catch {}
    }
  }

  function getSessionToken() {
    if (typeof document === 'undefined') return '';
    const m = document.querySelector('meta[name="masar-token"]');
    return m ? String(m.getAttribute('content') || '').trim() : '';
  }

  function getCsrfToken() {
    if (typeof document === 'undefined') return '';
    const m = document.querySelector('meta[name="masar-csrf"]');
    return m ? String(m.getAttribute('content') || '').trim() : '';
  }

  function isDesktopServerMode() {
    return typeof location !== 'undefined'
      && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
      && Boolean(getSessionToken());
  }

  function apiHeaders() {
    const h = { 'Content-Type': 'application/json' };
    const tok = getSessionToken();
    const csrf = getCsrfToken();
    if (tok) h['X-Masar-Session'] = tok;
    if (csrf) h['X-Masar-CSRF'] = csrf;
    return h;
  }

  function saveCache(pkg) {
    try {
      if (typeof localStorage !== 'undefined' && pkg && typeof pkg === 'object') {
        localStorage.setItem(LS_LEADERBOARD_CACHE, JSON.stringify(pkg));
      }
    } catch {}
  }

  function loadCache() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(LS_LEADERBOARD_CACHE);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function unpackPayload(pkg) {
    if (!pkg || typeof pkg !== 'object' || !Array.isArray(pkg.c)) return null;
    const ident = (pkg.s && typeof pkg.s === 'object') ? pkg.s : {};
    const coursesById = {};
    const coursesList = [];
    const groupsByCourse = {};

    for (const c of pkg.c) {
      if (!c || !c.id) continue;
      const cid = String(c.id);
      const cfg = (c.cfg && typeof c.cfg === 'object') ? c.cfg : {};
      const st = (c.st && typeof c.st === 'object') ? c.st : {};
      const groupSet = new Set();
      const rows = (Array.isArray(c.rows) ? c.rows : []).map((arr) => {
        const skey = String(arr[0] || '');
        const isAnon = Boolean(arr[1]);
        const idInfo = (!isAnon && ident[skey]) ? ident[skey] : null;
        const grp = String(arr[10] || '').trim();
        if (grp) groupSet.add(grp);
        return {
          studentKey: skey,
          studentId: isAnon ? null : (idInfo ? String(idInfo[0] || '') : ''),
          displayName: isAnon ? 'طالب مجهول' : (idInfo ? String(idInfo[1] || ('ID ' + (idInfo[0] || ''))) : 'طالب'),
          isAnonymous: isAnon,
          rawScore: arr[2],
          effectiveScore: arr[3],
          overflowBonus: Number(arr[4] || 0),
          finalScore: arr[5] == null ? null : arr[5],
          officialFinalScore: arr[6] == null ? null : arr[6],
          courseRank: arr[7],
          coursePercentile: arr[8],
          deltaFromEffectiveAvg: arr[9],
          group: grp,
          courseCohortSize: Number(st.cohortSize || 0),
        };
      });
      groupsByCourse[cid] = Array.from(groupSet).sort();
      const entry = {
        canonicalCourseId: cid,
        displayName: String(cfg.displayName || cid),
        courseCode: String(cfg.courseCode || ''),
        config: cfg,
        stats: st,
        rows,
        groups: groupsByCourse[cid],
      };
      coursesById[cid] = entry;
      coursesList.push(entry);
    }

    const unpackOverallList = (list) => (Array.isArray(list) ? list : []).map((arr) => {
      const skey = String(arr[0] || '');
      const isAnon = Boolean(arr[1]);
      const idInfo = (!isAnon && ident[skey]) ? ident[skey] : null;
      const bd = (Array.isArray(arr[8]) ? arr[8] : []).map((b) => ({
        canonicalCourseId: String(b[0] || ''),
        displayName: (coursesById[String(b[0] || '')] && coursesById[String(b[0] || '')].displayName) || String(b[0] || ''),
        effectiveScore: b[1],
        effectiveMax: b[2],
        overflowBonus: Number(b[3] || 0),
        courseRank: b[4],
        courseCohortSize: b[5],
        finalScore: b[6] == null ? null : b[6],
        officialFinalScore: b[7] == null ? null : b[7],
        officialFinalMax: b[8],
      }));
      return {
        studentKey: skey,
        studentId: isAnon ? null : (idInfo ? String(idInfo[0] || '') : ''),
        displayName: isAnon ? 'طالب مجهول' : (idInfo ? String(idInfo[1] || ('ID ' + (idInfo[0] || ''))) : 'طالب'),
        isAnonymous: isAnon,
        gradedCourseCount: Number(arr[2] || 0),
        overallEffectiveSum: arr[3],
        overallEffectiveMaxSum: arr[4],
        overallPctDisplay: arr[5],
        rank: arr[6],
        percentile: arr[7],
        breakdown: bd,
      };
    });

    const ovRaw = (pkg.overall && typeof pkg.overall === 'object') ? pkg.overall : {};
    const cwRaw = (ovRaw.coursework_only && typeof ovRaw.coursework_only === 'object') ? ovRaw.coursework_only : {};
    const finRaw = (ovRaw.with_finals && typeof ovRaw.with_finals === 'object') ? ovRaw.with_finals : null;

    return {
      generatedAt: String(pkg.generatedAt || ''),
      courseGradeConfigs: (pkg.courseGradeConfigs && typeof pkg.courseGradeConfigs === 'object') ? pkg.courseGradeConfigs : {},
      coursesById,
      coursesList,
      overall: {
        hasAnyFinals: Boolean(ovRaw.hasAnyFinals && finRaw),
        maxCoursesInCohort: Number(ovRaw.maxCoursesInCohort || 0),
        officialMinCourses: Number(ovRaw.officialMinCourses || 1),
        weightMode: String(ovRaw.weightMode || 'weighted'),
        officialCount: Number(ovRaw.officialCount != null ? ovRaw.officialCount : (cwRaw.official || []).length),
        provisionalCount: Number(ovRaw.provisionalCount != null ? ovRaw.provisionalCount : (cwRaw.provisional || []).length),
        coursework_only: {
          official: unpackOverallList(cwRaw.official),
          provisional: unpackOverallList(cwRaw.provisional),
        },
        with_finals: finRaw ? {
          official: unpackOverallList(finRaw.official),
          provisional: unpackOverallList(finRaw.provisional),
        } : null,
      },
      peersHidden: Boolean(pkg.peersHidden),
    };
  }

  function setPayload(pkg, opts) {
    if (!pkg || typeof pkg !== 'object') return false;
    const unpacked = unpackPayload(pkg);
    if (!unpacked) return false;
    state.payload = pkg;
    state.unpacked = unpacked;
    state.offlineUsed = Boolean(opts && opts.offline);
    state.errorMsg = '';
    if (opts && opts.viewerId != null) {
      state.viewerId = normId(opts.viewerId);
    }
    if (opts && opts.viewerIsAnonymous != null) {
      state.viewerIsAnonymous = Boolean(opts.viewerIsAnonymous);
    }
    if (opts && opts.viewerTokenMap && typeof opts.viewerTokenMap === 'object') {
      state.viewerTokenMap = opts.viewerTokenMap;
    }
    if (opts && opts.peersHidden != null) {
      state.peersHidden = Boolean(opts.peersHidden);
    } else {
      state.peersHidden = Boolean(unpacked.peersHidden);
    }
    if (opts && opts.canTogglePeersHidden != null) {
      state.canTogglePeersHidden = Boolean(opts.canTogglePeersHidden);
    }
    if (opts && opts.overallRankSummary !== undefined) {
      state.overallRankSummary = opts.overallRankSummary || null;
    }
    if (state.scope !== 'overall' && !unpacked.coursesById[state.scope]) {
      state.scope = 'overall';
    }
    if (state.viewMode === 'with_finals' && !unpacked.overall.hasAnyFinals) {
      state.viewMode = 'coursework_only';
    }
    saveCache(pkg);
    return true;
  }

  function readDeepLinkFromUrl() {
    if (typeof location === 'undefined' || !location.search) return null;
    try {
      const sp = new URLSearchParams(location.search);
      const rawTab = String(sp.get('tab') || '').trim().toLowerCase();
      const rawCourse = slugCourse(sp.get('course') || '');
      const allowedTabs = new Set(['official', 'leaderboard', 'overall', 'tracker']);
      const tab = allowedTabs.has(rawTab) ? rawTab : '';
      const course = CANON_ID_RE.test(rawCourse) ? rawCourse : '';
      if (!tab && !course) return null;
      return { tab, course };
    } catch {
      return null;
    }
  }

  function applyDeepLink(dl) {
    if (!dl || typeof dl !== 'object') return false;
    if (dl.course) {
      state.scope = dl.course;
      state.page = 1;
      state.groupFilter = '';
      return true;
    }
    if (dl.tab === 'overall' || dl.tab === 'leaderboard') {
      state.scope = 'overall';
      state.page = 1;
      return true;
    }
    return false;
  }

  function buildDeepLinkUrl(scopeOverride) {
    const sc = scopeOverride !== undefined ? scopeOverride : state.scope;
    const eng = global.MasarGradingEngine;
    const paramsObj = (eng && typeof eng.buildCleanDeepLinkParams === 'function')
      ? eng.buildCleanDeepLinkParams(sc === 'overall' ? '' : sc, sc === 'overall' ? 'overall' : 'leaderboard')
      : (sc === 'overall' ? { tab: 'overall' } : { course: slugCourse(sc), tab: 'leaderboard' });
    const sp = new URLSearchParams();
    if (paramsObj.course) sp.set('course', paramsObj.course);
    if (paramsObj.tab) sp.set('tab', paramsObj.tab);
    const qs = sp.toString();
    if (typeof location === 'undefined') return qs ? ('?' + qs) : '';
    const base = location.origin + location.pathname;
    return qs ? (base + '?' + qs) : base;
  }

  function syncDeepLinkToUrl(scopeOverride) {
    if (typeof location === 'undefined' || typeof history === 'undefined' || !history.replaceState) return;
    if (location.protocol === 'file:') return;
    try {
      const cleanUrl = buildDeepLinkUrl(scopeOverride);
      if (cleanUrl) history.replaceState(null, '', cleanUrl);
    } catch {}
  }

  function formatPercentileLabel(pct, total, rank) {
    const n = Number(total || 0);
    const p = Number(pct || 0);
    if (n <= 1) return 'أعلى من 100%';
    if (p === 0 && Number(rank) === 1 && n > 1) {
      return 'أعلى من 0% (متعادل مع ' + (n - 1) + ' زميل)';
    }
    return 'أعلى من ' + fmtNum(p) + '% من الدفعة';
  }

  function renderDelta(delta) {
    if (delta == null || !Number.isFinite(Number(delta))) return '<span class="lb-delta is-flat">—</span>';
    const d = Number(delta);
    if (d > 0) return '<span class="lb-delta is-up"><span aria-hidden="true">▲</span> <bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(d)) + '</bdi></span>';
    if (d < 0) return '<span class="lb-delta is-down"><span aria-hidden="true">▼</span> <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(d)) + '</bdi></span>';
    return '<span class="lb-delta is-flat"><span aria-hidden="true">●</span> <bdi dir="ltr" class="tabular-nums">0</bdi></span>';
  }

  function rankClass(r) {
    const n = Number(r || 0);
    if (n === 1) return 'is-gold';
    if (n === 2) return 'is-silver';
    if (n === 3) return 'is-bronze';
    return '';
  }

  function getEffectiveViewerId(profile) {
    return normId(state.viewerId) || normId(profile && profile.universityId) || normId(state.lookupViewerId);
  }

  function isSelfRow(row, scopeKey, viewerId) {
    if (!row) return false;
    if (!row.isAnonymous && viewerId && normId(row.studentId) === viewerId) return true;
    const tok = state.viewerTokenMap && state.viewerTokenMap[scopeKey];
    return Boolean(row.isAnonymous && tok && row.studentKey === tok);
  }

  function displayIdentityForRow(row, isSelf) {
    const maskLocal = Boolean(!isDesktopServerMode() && isSelf && state.localAnonPreview);
    if (row.isAnonymous || maskLocal) {
      return { name: 'طالب مجهول', id: '••••', masked: true };
    }
    return { name: String(row.displayName || 'طالب'), id: String(row.studentId || '—'), masked: false };
  }

  function matchesSearch(row, q, scopeKey, viewerId) {
    if (!q) return true;
    const isSelf = isSelfRow(row, scopeKey, viewerId);
    if (row.isAnonymous && !isSelf) {
      return String(row.displayName || '').toLowerCase().includes(q)
        || String(row.studentKey || '').toLowerCase().includes(q);
    }
    if (!isDesktopServerMode() && isSelf && state.localAnonPreview) {
      return 'طالب مجهول'.includes(q);
    }
    return String(row.displayName || '').toLowerCase().includes(q)
      || String(row.studentId || '').toLowerCase().includes(q);
  }

  function renderPagination(totalFiltered, page, pageSize) {
    const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
    const safePage = Math.max(1, Math.min(page, totalPages));
    if (totalPages <= 1) return '';
    return '<div class="lb-pager" role="navigation" aria-label="تنقل صفحات الليدربورد">' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="prevPage"' + (safePage <= 1 ? ' disabled' : '') + '>السابق</button>' +
      '<span class="lb-pager-info"><bdi dir="ltr" class="tabular-nums">' + esc(safePage) + ' / ' + esc(totalPages) + '</bdi> · <bdi dir="ltr" class="tabular-nums">' + esc(totalFiltered) + '</bdi> طالب</span>' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="nextPage"' + (safePage >= totalPages ? ' disabled' : '') + '>التالي</button>' +
      '</div>';
  }

  function renderBreakdownLazy(row) {
    if (!state.expandedKeys.has(row.studentKey)) return '';
    const items = (row.breakdown || []).map((b) => {
      const overChip = b.overflowBonus > 0
        ? '<span class="lb-ov-chip"><bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(b.overflowBonus)) + '</bdi> فائض</span>'
        : '';
      const finTxt = b.finalScore == null
        ? '<span class="lb-bd-fin">الفاينال: قيد الرصد</span>'
        : '<span class="lb-bd-fin">الفاينال: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(b.officialFinalScore)) + ' / ' + esc(fmtNum(b.officialFinalMax)) + '</bdi></span>';
      return '<button type="button" class="lb-bd-card" data-lb-act="jumpCourse" data-v="' + esc(b.canonicalCourseId) + '">' +
        '<div class="lb-bd-top"><strong><bdi>' + esc(b.displayName) + '</bdi></strong>' +
        '<span class="lb-bd-rank"><bdi dir="ltr" class="tabular-nums">#' + esc(b.courseRank) + ' / ' + esc(b.courseCohortSize) + '</bdi></span></div>' +
        '<div class="lb-bd-bot"><span class="lb-bd-score"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(b.effectiveScore)) + ' / ' + esc(fmtNum(b.effectiveMax)) + '</bdi></span>' +
        overChip + finTxt + '</div>' +
        '<span class="lb-bd-go">فتح ليدربورد المادة ←</span>' +
        '</button>';
    }).join('');
    return '<div class="lb-breakdown">' +
      '<div class="lb-bd-grid">' + items + '</div>' +
      '</div>';
  }

  function renderOverallView(u, viewerId) {
    const ov = u.overall;
    const modeData = (state.viewMode === 'with_finals' && ov.hasAnyFinals && ov.with_finals)
      ? ov.with_finals
      : ov.coursework_only;
    const officialList = modeData.official || [];
    const provisionalList = modeData.provisional || [];
    const activeTierList = state.overallTier === 'provisional' ? provisionalList : officialList;
    const tierTotal = activeTierList.length;

    const modeBar = '<div class="lb-mode-row">' +
      '<div class="lb-seg" role="group" aria-label="نطاق الحساب">' +
      '<button type="button" class="lb-seg-btn' + (state.viewMode === 'coursework_only' ? ' active' : '') + '" data-lb-act="setViewMode" data-v="coursework_only">أعمال السنة فقط</button>' +
      '<button type="button" class="lb-seg-btn' + (state.viewMode === 'with_finals' ? ' active' : '') + '" data-lb-act="setViewMode" data-v="with_finals"' + (!ov.hasAnyFinals ? ' disabled title="لا توجد درجات فاينال مرصودة بعد"' : '') + '>الإجمالي بالفاينال</button>' +
      '</div>' +
      '<div class="lb-seg" role="group" aria-label="تصنيف الحمل الدراسي">' +
      '<button type="button" class="lb-seg-btn' + (state.overallTier === 'official' ? ' active' : '') + '" data-lb-act="setTier" data-v="official">الترتيب الرسمي <span class="lb-cnt"><bdi dir="ltr" class="tabular-nums">' + esc(officialList.length) + '</bdi></span></button>' +
      '<button type="button" class="lb-seg-btn' + (state.overallTier === 'provisional' ? ' active' : '') + '" data-lb-act="setTier" data-v="provisional">ترتيب مؤقت (حمل جزئي) <span class="lb-cnt"><bdi dir="ltr" class="tabular-nums">' + esc(provisionalList.length) + '</bdi></span></button>' +
      '</div>' +
      '</div>';

    const tierInfo = state.overallTier === 'official'
      ? '<div class="lb-tier-note">يشمل الطلاب المرصودين في <bdi dir="ltr" class="tabular-nums">≥ ' + esc(ov.officialMinCourses) + '</bdi> مواد (من أصل <bdi dir="ltr" class="tabular-nums">' + esc(ov.maxCoursesInCohort) + '</bdi>) لمنع انحياز الحمل الجزئي.</div>'
      : '<div class="lb-tier-note is-prov">ترتيب مؤقت (حمل جزئي): طلاب مرصودين في أقل من <bdi dir="ltr" class="tabular-nums">' + esc(ov.officialMinCourses) + '</bdi> مواد — ظاهرين بشفافية بدون مزاحمة الترتيب الرسمي.</div>';

    // Pinned Viewer Card (looks across official + provisional)
    let pinnedHtml = '';
    if (viewerId) {
      let foundRow = officialList.find((r) => isSelfRow(r, 'overall', viewerId));
      let foundTier = 'official';
      let foundTotal = officialList.length;
      if (!foundRow) {
        foundRow = provisionalList.find((r) => isSelfRow(r, 'overall', viewerId));
        foundTier = 'provisional';
        foundTotal = provisionalList.length;
      }
      if (foundRow) {
        const exp = state.expandedKeys.has(foundRow.studentKey);
        const selfIdInfo = displayIdentityForRow(foundRow, true);
        pinnedHtml = '<div class="lb-pinned">' +
          '<div class="lb-pinned-main">' +
          '<span class="lb-rank ' + rankClass(foundRow.rank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(foundRow.rank) + '</bdi></span>' +
          '<div class="lb-pinned-meta">' +
          '<strong>ترتيبك الحالي ' + (foundTier === 'provisional' ? '<span class="lb-prov-chip">حمل جزئي</span>' : '<span class="lb-off-chip">رسمي</span>') + (selfIdInfo.masked ? ' <span class="lb-muted-chip">مجهول</span>' : '') + '</strong>' +
          '<span><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(foundRow.overallPctDisplay)) + '%</bdi> — <bdi dir="ltr" class="tabular-nums">' + esc(foundRow.gradedCourseCount) + '</bdi> مواد · <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(foundRow.overallEffectiveSum)) + ' / ' + esc(fmtNum(foundRow.overallEffectiveMaxSum)) + '</bdi></span>' +
          '<small>' + esc(formatPercentileLabel(foundRow.percentile, foundTotal, foundRow.rank)) + ' · <bdi dir="ltr" class="tabular-nums">#' + esc(foundRow.rank) + ' / ' + esc(foundTotal) + '</bdi></small>' +
          '</div>' +
          '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="toggleExpand" data-v="' + esc(foundRow.studentKey) + '">' + (exp ? 'إخفاء التفاصيل' : 'تفاصيل المواد') + '</button>' +
          '</div>' +
          renderBreakdownLazy(foundRow) +
          '</div>';
      }
    }

    const privacyPrompt = (state.privacyMode && !viewerId)
      ? '<div class="lb-privacy-prompt"><span>وضع الخصوصية مُفعّل — اختر ملفك الشخصي (رقمك الجامعي) لعرض ترتيبك بينما الزملاء مخفيّون.</span>' +
        '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="toggleLookup">تحديد ملفي</button></div>'
      : '';

    const q = String(state.searchQuery || '').trim().toLowerCase();
    const filtered = activeTierList.filter((r) => {
      if (state.privacyMode && !isSelfRow(r, 'overall', viewerId)) return false;
      return matchesSearch(r, q, 'overall', viewerId);
    });
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    const safePage = Math.max(1, Math.min(state.page, totalPages));
    state.page = safePage;
    const startIdx = (safePage - 1) * state.pageSize;
    const pageRows = filtered.slice(startIdx, startIdx + state.pageSize);

    let listHtml = '';
    if (!pageRows.length) {
      listHtml = state.privacyMode
        ? '<div class="lb-empty">' + (viewerId ? 'تم إخفاء جميع الزملاء (وضع الخصوصية مُفعّل) — لا يوجد صف مطابق لك في هذا التصنيف.' : 'تم إخفاء جميع الزملاء (وضع الخصوصية مُفعّل).') + '</div>'
        : '<div class="lb-empty">لا توجد نتائج مطابقة للبحث داخل هذا التصنيف.</div>';
    } else {
      listHtml = '<div class="lb-list" role="list" aria-label="ترتيب الطلاب العام">' + pageRows.map((row) => {
        const isSelf = isSelfRow(row, 'overall', viewerId);
        const ident = displayIdentityForRow(row, isSelf);
        const exp = state.expandedKeys.has(row.studentKey);
        return '<div class="lb-row-card' + (isSelf ? ' is-self' : '') + '" role="listitem">' +
          '<div class="lb-row-main">' +
          '<span class="lb-rank ' + rankClass(row.rank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(row.rank) + '</bdi></span>' +
          '<div class="lb-row-ident">' +
          '<strong><bdi>' + esc(ident.name) + '</bdi>' + (isSelf ? ' <span class="lb-self-chip">أنت</span>' : '') + (state.overallTier === 'provisional' ? ' <span class="lb-prov-chip">حمل جزئي</span>' : '') + '</strong>' +
          '<span class="lb-row-id"><bdi dir="ltr" class="tabular-nums">' + esc(ident.id) + '</bdi> · <bdi dir="ltr" class="tabular-nums">' + esc(row.gradedCourseCount) + '</bdi> مواد</span>' +
          '</div>' +
          '<div class="lb-row-metrics">' +
          '<strong class="lb-row-pct"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.overallPctDisplay)) + '%</bdi></strong>' +
          '<span class="lb-row-sub"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.overallEffectiveSum)) + ' / ' + esc(fmtNum(row.overallEffectiveMaxSum)) + '</bdi></span>' +
          '<span class="lb-row-pctile">' + esc(formatPercentileLabel(row.percentile, tierTotal, row.rank)) + '</span>' +
          '</div>' +
          '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="toggleExpand" data-v="' + esc(row.studentKey) + '" aria-expanded="' + (exp ? 'true' : 'false') + '">' + (exp ? 'إخفاء ▲' : 'تفاصيل المواد ▼') + '</button>' +
          '</div>' +
          renderBreakdownLazy(row) +
          '</div>';
      }).join('') + '</div>';
    }

    const footnote = '<div class="lb-footnote">ملاحظة شفافية: التوليفات الفريدة لدرجات الطالب عبر عدة مواد قد تظل قابلة للمطابقة مع شيتات PDF الرسمية الخارجية حتى عند إخفاء الاسم.</div>';

    return modeBar + tierInfo + privacyPrompt + pinnedHtml + listHtml + renderPagination(filtered.length, safePage, state.pageSize) + footnote;
  }

  function renderCourseView(course, viewerId) {
    const cfg = course.config || {};
    const st = course.stats || {};
    const cwMax = Number(cfg.officialCourseworkMax || 60);
    const fnMax = Number(cfg.officialFinalMax != null ? cfg.officialFinalMax : 40);
    const isDefaultSplit = cfg.configSource === 'default_fallback';
    const cohortN = Number(st.cohortSize || 0);
    const anonN = Number(st.anonymousCount || 0);
    const overMaxAmt = (st.rawMax != null && Number(st.rawMax) > cwMax)
      ? Math.round(((Number(st.rawMax) - cwMax) + Number.EPSILON) * 100) / 100
      : 0;

    const headHtml = '<div class="lb-course-head">' +
      '<div class="lb-course-title-wrap">' +
      '<h3><bdi>' + esc(course.displayName) + '</bdi>' + (course.courseCode ? ' <small><bdi>' + esc(course.courseCode) + '</bdi></small>' : '') + '</h3>' +
      '<div class="lb-course-chips">' +
      '<span class="lb-split-chip"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(cwMax)) + ' / ' + esc(fmtNum(fnMax)) + '</bdi></span>' +
      (isDefaultSplit ? '<span class="lb-warn-chip">تقسيمة افتراضية — راجعها</span>' : '') +
      '<span class="lb-stat-chip"><bdi dir="ltr" class="tabular-nums">' + esc(cohortN) + '</bdi> طالب</span>' +
      (anonN > 0 ? '<span class="lb-muted-chip"><bdi dir="ltr" class="tabular-nums">' + esc(anonN) + '</bdi> مجهول</span>' : '') +
      (st.partialGrading ? '<span class="lb-warn-chip"><span aria-hidden="true">⚠</span> رصد جزئي</span>' : '') +
      '</div></div>' +
      '<div class="lb-course-actions">' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="copyCourseSummary" data-v="' + esc(course.canonicalCourseId) + '">نسخ الملخص</button>' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="setScope" data-v="overall">الترتيب العام</button>' +
      '</div></div>';

    // Pinned Viewer Card for this course
    const cidKey = course.canonicalCourseId;
    let pinnedHtml = '';
    const myRow = viewerId ? course.rows.find((r) => isSelfRow(r, cidKey, viewerId)) : null;
    if (myRow) {
      const selfIdInfo = displayIdentityForRow(myRow, true);
      pinnedHtml = '<div class="lb-pinned">' +
        '<div class="lb-pinned-main">' +
        '<span class="lb-rank ' + rankClass(myRow.courseRank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(myRow.courseRank) + '</bdi></span>' +
        '<div class="lb-pinned-meta">' +
        '<strong>ترتيبك في هذه المادة' + (selfIdInfo.masked ? ' <span class="lb-muted-chip">مجهول</span>' : '') + '</strong>' +
        '<span><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(myRow.effectiveScore)) + ' / ' + esc(fmtNum(cwMax)) + '</bdi> · ' + renderDelta(myRow.deltaFromEffectiveAvg) + '</span>' +
        (myRow.overflowBonus > 0 ? '<small class="lb-ov-txt"><span aria-hidden="true">⚠</span> الأصلية: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(myRow.rawScore)) + '</bdi> | <bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(myRow.overflowBonus)) + '</bdi> فائض (لا يُرحّل للفاينال)</small>' : '') +
        '<small>' + esc(formatPercentileLabel(myRow.coursePercentile, cohortN, myRow.courseRank)) + ' · <bdi dir="ltr" class="tabular-nums">#' + esc(myRow.courseRank) + ' / ' + esc(cohortN) + '</bdi></small>' +
        '</div></div></div>';
    }

    const privacyPrompt = (state.privacyMode && !viewerId)
      ? '<div class="lb-privacy-prompt"><span>وضع الخصوصية مُفعّل — اختر ملفك الشخصي (رقمك الجامعي) لعرض ترتيبك بينما الزملاء مخفيّون.</span>' +
        '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="toggleLookup">تحديد ملفي</button></div>'
      : '';

    const statsStrip = '<div class="lb-stats-strip">' +
      '<div class="lb-st-box"><small>الأعلى</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.rawMax)) + '</bdi></strong>' + (overMaxAmt > 0 ? '<span>سقف <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(cwMax)) + '</bdi> (+<bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(overMaxAmt)) + '</bdi>)</span>' : '') + '</div>' +
      '<div class="lb-st-box"><small>الأدنى</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.rawMin)) + '</bdi></strong></div>' +
      '<div class="lb-st-box"><small>المتوسط</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.effectiveAvg)) + '</bdi></strong></div>' +
      '<div class="lb-st-box"><small>الوسيط</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.effectiveMedian)) + '</bdi></strong>' + (st.q1 != null && st.q3 != null ? '<span><bdi dir="ltr" class="tabular-nums">Q1 ' + esc(fmtNum(st.q1)) + ' · Q3 ' + esc(fmtNum(st.q3)) + '</bdi></span>' : '') + '</div>' +
      '</div>';

    let histHtml = '';
    const bins = Array.isArray(st.histogram) ? st.histogram : [];
    if (bins.length) {
      const maxCnt = bins.reduce((m, b) => Math.max(m, Number(b.count) || 0), 1);
      const myRaw = myRow ? Number(myRow.rawScore) : null;
      histHtml = '<div class="lb-hist">' + bins.map((b) => {
        const cnt = Number(b.count) || 0;
        const hPct = cnt > 0 ? Math.max(10, Math.round((cnt / maxCnt) * 100)) : 4;
        const isOv = Boolean(b.isOverflow || b.isOverflowBin);
        const isMine = myRaw != null && (isOv ? myRaw > cwMax : (myRaw <= cwMax && myRaw >= Number(b.min) && myRaw <= Number(b.max)));
        const lbl = isOv ? ('>' + fmtNum(cwMax)) : String(b.label || '');
        return '<div class="lb-hcol' + (isOv ? ' is-ov' : '') + (isMine ? ' is-mine' : '') + '" title="' + esc(lbl + ': ' + cnt) + '">' +
          '<span class="lb-hcnt"><bdi dir="ltr" class="tabular-nums">' + esc(cnt) + '</bdi></span>' +
          '<div class="lb-htrack"><div class="lb-hbar" style="height:' + hPct + '%"></div></div>' +
          '<span class="lb-hlbl"><bdi dir="ltr" class="tabular-nums">' + esc(lbl) + '</bdi></span></div>';
      }).join('') + '</div>';
    }

    const clarify = '<div class="lb-clarify">الترتيب داخل المادة يعتمد على الدرجة الأصلية (شاملة الفائض) لفضّ التعادل، بينما الدرجة الرسمية والمتوسط والفرق والترتيب العام تظل مسقّفة عند أعمال السنة بدون ترحيل للفاينال.</div>';

    const q = String(state.searchQuery || '').trim().toLowerCase();
    const grp = String(state.groupFilter || '').trim();
    const filtered = course.rows.filter((r) => {
      if (state.privacyMode && !isSelfRow(r, cidKey, viewerId)) return false;
      return (!grp || r.group === grp) && matchesSearch(r, q, cidKey, viewerId);
    });
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    const safePage = Math.max(1, Math.min(state.page, totalPages));
    state.page = safePage;
    const startIdx = (safePage - 1) * state.pageSize;
    const pageRows = filtered.slice(startIdx, startIdx + state.pageSize);

    let listHtml = '';
    if (!pageRows.length) {
      listHtml = state.privacyMode
        ? '<div class="lb-empty">' + (viewerId ? 'تم إخفاء جميع الزملاء (وضع الخصوصية مُفعّل) — لا يوجد صف لك في هذه المادة.' : 'تم إخفاء جميع الزملاء (وضع الخصوصية مُفعّل).') + '</div>'
        : '<div class="lb-empty">لا توجد نتائج مطابقة للبحث في هذه المادة.</div>';
    } else {
      listHtml = '<div class="lb-list" role="list" aria-label="ترتيب طلاب المادة">' + pageRows.map((row) => {
        const isSelf = isSelfRow(row, cidKey, viewerId);
        const ident = displayIdentityForRow(row, isSelf);
        const overChip = row.overflowBonus > 0
          ? '<span class="lb-ov-chip"><bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(row.overflowBonus)) + '</bdi> فائض</span>'
          : '';
        const finChip = row.finalScore == null
          ? (fnMax === 0 ? '<span class="lb-row-sub">بدون فاينال</span>' : '<span class="lb-row-sub">الفاينال: قيد الرصد</span>')
          : '<span class="lb-row-sub">الفاينال: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.officialFinalScore)) + ' / ' + esc(fmtNum(fnMax)) + '</bdi></span>';
        return '<div class="lb-row-card' + (isSelf ? ' is-self' : '') + '" role="listitem">' +
          '<div class="lb-row-main">' +
          '<span class="lb-rank ' + rankClass(row.courseRank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(row.courseRank) + '</bdi></span>' +
          '<div class="lb-row-ident">' +
          '<strong><bdi>' + esc(ident.name) + '</bdi>' + (isSelf ? ' <span class="lb-self-chip">أنت</span>' : '') + '</strong>' +
          '<span class="lb-row-id"><bdi dir="ltr" class="tabular-nums">' + esc(ident.id) + '</bdi>' + (row.group ? ' · ' + esc(row.group) : '') + '</span>' +
          '</div>' +
          '<div class="lb-row-metrics">' +
          '<strong class="lb-row-pct"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.effectiveScore)) + ' / ' + esc(fmtNum(cwMax)) + '</bdi></strong>' +
          overChip + finChip +
          '</div>' +
          '<div class="lb-row-side">' +
          renderDelta(row.deltaFromEffectiveAvg) +
          '<span class="lb-row-pctile">' + esc(formatPercentileLabel(row.coursePercentile, cohortN, row.courseRank)) + '</span>' +
          '</div>' +
          '</div></div>';
      }).join('') + '</div>';
    }

    const graphsOpen = state.expandedGraphsCids.has(cidKey);
    const graphsToggle = '<button type="button" class="lb-graphs-toggle' + (graphsOpen ? ' is-open' : '') + '" data-lb-act="toggleCourseGraphs" data-v="' + esc(cidKey) + '" aria-expanded="' + (graphsOpen ? 'true' : 'false') + '">' +
      '<span>' + (graphsOpen ? 'إخفاء الإحصائيات والمدرج ▴' : 'عرض الإحصائيات والمدرج ▾') + '</span>' +
      '<span class="lb-graphs-meta"><bdi dir="ltr" class="tabular-nums">' + esc(cohortN) + '</bdi> طالب' +
      (st.effectiveAvg != null ? ' · متوسط <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.effectiveAvg)) + '</bdi>' : '') +
      '</span></button>';
    const graphsSection = graphsOpen ? (statsStrip + histHtml + clarify) : '';

    return headHtml + privacyPrompt + pinnedHtml + graphsToggle + graphsSection + listHtml + renderPagination(filtered.length, safePage, state.pageSize);
  }

  function renderHub(opts) {
    if (!state.unpacked) {
      const cached = loadCache();
      if (cached) {
        setPayload(cached, { offline: true });
      }
    }
    const profile = (opts && opts.studentProfile) || null;
    const viewerId = getEffectiveViewerId(profile);
    const isDesktop = isDesktopServerMode();
    const anonActive = isDesktop ? state.viewerIsAnonymous : state.localAnonPreview;

    if (state.loading && !state.unpacked) {
      return '<div class="lb-wrap"><div class="lb-empty">جاري تحميل الليدربورد...</div></div>';
    }
    if (!state.unpacked) {
      return '<div class="lb-wrap">' +
        (state.errorMsg ? '<div class="pg-alert err">' + esc(state.errorMsg) + '</div>' : '') +
        '<div class="lb-empty">لا توجد بيانات ليدربورد متاحة حالياً. اضغط تحديث لجلب أحدث ترتيب.</div>' +
        '<div class="lb-toolbar-actions"><button type="button" class="lb-btn lb-btn-primary" data-lb-act="refresh">تحديث</button></div>' +
        '</div>';
    }

    const u = state.unpacked;
    const scopePills = '<nav class="lb-scopes" aria-label="اختيار نطاق الليدربورد">' +
      '<button type="button" class="lb-scope-pill' + (state.scope === 'overall' ? ' active' : '') + '" data-lb-act="setScope" data-v="overall" aria-pressed="' + (state.scope === 'overall') + '">الترتيب العام</button>' +
      u.coursesList.map((c) => (
        '<button type="button" class="lb-scope-pill' + (state.scope === c.canonicalCourseId ? ' active' : '') + '" data-lb-act="setScope" data-v="' + esc(c.canonicalCourseId) + '" aria-pressed="' + (state.scope === c.canonicalCourseId) + '">' +
        '<bdi>' + esc(c.displayName) + '</bdi> <span class="lb-cnt"><bdi dir="ltr" class="tabular-nums">' + esc(c.stats.cohortSize || 0) + '</bdi></span></button>'
      )).join('') +
      '</nav>';

    const activeCourse = state.scope !== 'overall' ? u.coursesById[state.scope] : null;
    const personalData = (opts && opts.personalData && typeof opts.personalData === 'object') ? opts.personalData : null;
    const globalHiddenForStudent = Boolean(state.peersHidden && !state.canTogglePeersHidden);
    const adminPeersBtn = state.canTogglePeersHidden
      ? '<button type="button" class="lb-toggle-btn lb-admin-privacy-btn' + (state.peersHidden ? ' is-danger' : '') + '" data-lb-act="toggleGlobalPeersHidden" aria-pressed="' + (state.peersHidden ? 'true' : 'false') + '"' + (state.privacyBusy ? ' disabled' : '') + '>' +
        (state.peersHidden ? 'الزملاء مخفيّون عن الطلاب (إظهار للجميع)' : 'إخفاء الزملاء عن الطلاب (وضع الخصوصية العام)') +
        '</button>'
      : '';
    const adminHiddenNote = (state.canTogglePeersHidden && state.peersHidden)
      ? '<div class="lb-honest-note">وضع الخصوصية العام مُفعّل للطلاب: كل طالب يرى ترتيبه ومكانه فقط، بينما أنت كأدمن ترى ترتيب الجميع هنا.</div>'
      : '';

    const groupOpts = (!globalHiddenForStudent && activeCourse && activeCourse.groups && activeCourse.groups.length)
      ? '<select class="lb-select" data-lb-group="1" aria-label="تصفية حسب المجموعة">' +
        '<option value="">كل المجموعات</option>' +
        activeCourse.groups.map((g) => '<option value="' + esc(g) + '"' + (g === state.groupFilter ? ' selected' : '') + '>' + esc(g) + '</option>').join('') +
        '</select>'
      : '';

    const toolbar = globalHiddenForStudent
      ? '<div class="lb-toolbar"><div class="lb-toolbar-actions">' +
        '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="refresh"' + (state.loading ? ' disabled' : '') + '>' + (state.loading ? 'جاري التحديث...' : 'تحديث') + '</button>' +
        '</div></div>'
      : '<div class="lb-toolbar">' +
        '<input type="search" class="lb-search" data-lb-search="1" value="' + esc(state.searchQuery) + '" placeholder="بحث بالاسم أو الرقم الجامعي..." aria-label="بحث في الليدربورد" />' +
        groupOpts +
        '<select class="lb-select" data-lb-pagesize="1" aria-label="عدد الصفوف في الصفحة">' +
        '<option value="25"' + (state.pageSize === 25 ? ' selected' : '') + '>25 صف</option>' +
        '<option value="50"' + (state.pageSize === 50 ? ' selected' : '') + '>50 صف</option>' +
        '</select>' +
        '<div class="lb-toolbar-actions">' +
        '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="copyDeepLink">نسخ الرابط</button>' +
        '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="refresh"' + (state.loading ? ' disabled' : '') + '>' + (state.loading ? 'جاري التحديث...' : 'تحديث') + '</button>' +
        '</div></div>';

    const togglesRow = globalHiddenForStudent
      ? ''
      : '<div class="lb-toggles-row">' +
        adminPeersBtn +
        '<button type="button" class="lb-toggle-btn' + (state.privacyMode ? ' is-on' : '') + '" data-lb-act="togglePrivacyMode" aria-pressed="' + (state.privacyMode ? 'true' : 'false') + '">وضع الخصوصية (إخفاء الزملاء)</button>' +
        '<button type="button" class="lb-toggle-btn' + (anonActive ? ' is-on' : '') + '" data-lb-act="toggleAnonymousMode" aria-pressed="' + (anonActive ? 'true' : 'false') + '"' + (state.anonBusy ? ' disabled' : '') + '>الوضع المجهول (إخفاء هويتي)</button>' +
        '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="toggleLookup">' + (viewerId ? ('ملفي: ' + esc(viewerId)) : 'تحديد ملفي') + '</button>' +
        '</div>';

    const lookupBar = (!globalHiddenForStudent && state.showLookupBar)
      ? '<div class="lb-lookup-bar">' +
        '<input type="text" class="lb-search" dir="ltr" data-lb-lookup-input="1" value="' + esc(state.lookupDraft || state.lookupViewerId) + '" placeholder="أدخل رقمك الجامعي (محلي فقط — لا يظهر في الرابط)" aria-label="تحديد رقمي الجامعي محلياً" />' +
        '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="saveLookup">حفظ</button>' +
        (state.lookupViewerId ? '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="clearLookup">مسح</button>' : '') +
        '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="toggleLookup">إغلاق</button>' +
        '</div>'
      : '';

    const honestAnonNote = (!globalHiddenForStudent && !isDesktop && state.localAnonPreview)
      ? '<div class="lb-honest-note">معاينة محلية فقط — تواصل مع الأدمن لإخفاء اسمك في النسخة المنشورة</div>'
      : '';

    const statusBar = (state.offlineUsed ? '<div class="pg-pill-offline">أوفلاين — آخر نسخة ليدربورد محفوظة</div>' : '')
      + (state.errorMsg ? '<div class="pg-alert err">' + esc(state.errorMsg) + '</div>' : '');

    let bodyHtml = '';
    if (globalHiddenForStudent) {
      const hiddenBanner = '<div class="lb-honest-note">وضع الخصوصية العام مُفعّل من الأدمن — ترى ترتيبك ومكانك وإحصائيات الدفعة فقط بدون عرض بيانات الزملاء.</div>';
      if (activeCourse) {
        const caStu = personalData && personalData.courseAnalytics && personalData.courseAnalytics[activeCourse.canonicalCourseId]
          ? personalData.courseAnalytics[activeCourse.canonicalCourseId].student
          : null;
        const st = activeCourse.stats || {};
        const cfg = activeCourse.config || {};
        const cwMax = Number(cfg.officialCourseworkMax || 60);
        const cohortN = Number(st.cohortSize || 0);
        const selfCard = caStu && caStu.courseRank != null
          ? '<div class="lb-pinned"><div class="lb-pinned-main">' +
            '<span class="lb-rank ' + rankClass(caStu.courseRank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(caStu.courseRank) + '</bdi></span>' +
            '<div class="lb-pinned-meta"><strong>ترتيبك في ' + esc(activeCourse.displayName) + '</strong>' +
            '<span><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(caStu.effectiveScore)) + ' / ' + esc(fmtNum(cwMax)) + '</bdi> · ' + renderDelta(caStu.deltaFromEffectiveAvg) + '</span>' +
            '<small>' + esc(formatPercentileLabel(caStu.coursePercentile, cohortN, caStu.courseRank)) + ' · <bdi dir="ltr" class="tabular-nums">#' + esc(caStu.courseRank) + ' / ' + esc(cohortN) + '</bdi></small>' +
            '</div></div></div>'
          : '<div class="lb-empty">لا توجد درجة مرصودة لك في هذه المادة بعد.</div>';
        const statsStrip = '<div class="lb-stats-strip">' +
          '<div class="lb-st-box"><small>الأعلى</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.rawMax)) + '</bdi></strong></div>' +
          '<div class="lb-st-box"><small>الأدنى</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.rawMin)) + '</bdi></strong></div>' +
          '<div class="lb-st-box"><small>المتوسط</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.effectiveAvg)) + '</bdi></strong></div>' +
          '<div class="lb-st-box"><small>الوسيط</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.effectiveMedian)) + '</bdi></strong></div>' +
          '</div>';
        bodyHtml = hiddenBanner + selfCard + statsStrip;
      } else {
        const myOv = state.overallRankSummary || (personalData && personalData.overallRankSummary) || null;
        if (myOv && myOv.rank != null) {
          const fakeRow = {
            studentKey: '__self_private__',
            breakdown: myOv.breakdown || [],
          };
          const exp = state.expandedKeys.has('__self_private__');
          bodyHtml = hiddenBanner + '<div class="lb-pinned"><div class="lb-pinned-main">' +
            '<span class="lb-rank ' + rankClass(myOv.rank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(myOv.rank) + '</bdi></span>' +
            '<div class="lb-pinned-meta">' +
            '<strong>ترتيبك العام الحالي ' + (myOv.tier === 'provisional' ? '<span class="lb-prov-chip">حمل جزئي</span>' : '<span class="lb-off-chip">رسمي</span>') + '</strong>' +
            '<span><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(myOv.overallPctDisplay)) + '%</bdi> — <bdi dir="ltr" class="tabular-nums">' + esc(myOv.gradedCourseCount) + '</bdi> مواد · <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(myOv.overallEffectiveSum)) + ' / ' + esc(fmtNum(myOv.overallEffectiveMaxSum)) + '</bdi></span>' +
            '<small>' + esc(formatPercentileLabel(myOv.percentile, myOv.tierTotal, myOv.rank)) + ' · <bdi dir="ltr" class="tabular-nums">#' + esc(myOv.rank) + ' / ' + esc(myOv.tierTotal) + '</bdi></small>' +
            '</div>' +
            '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="toggleExpand" data-v="__self_private__">' + (exp ? 'إخفاء التفاصيل' : 'تفاصيل المواد') + '</button>' +
            '</div>' + renderBreakdownLazy(fakeRow) + '</div>';
        } else {
          bodyHtml = hiddenBanner + '<div class="lb-empty">اضغط تحديث لجلب ترتيبك الشخصي — بيانات الزملاء مخفية لحماية الخصوصية.</div>';
        }
      }
    } else {
      bodyHtml = activeCourse
        ? renderCourseView(activeCourse, viewerId)
        : renderOverallView(u, viewerId);
    }

    return '<div class="lb-wrap">' + scopePills + togglesRow + adminHiddenNote + lookupBar + honestAnonNote + toolbar + statusBar + bodyHtml + '</div>';
  }

  async function refreshFromServer(onUpdate, opts) {
    const manual = Boolean(opts && opts.manual);
    state.loading = true;
    state.errorMsg = '';
    if (onUpdate) onUpdate();

    try {
      if (isDesktopServerMode()) {
        const resp = await fetch('/api/grades/leaderboard?t=' + Date.now(), { cache: 'no-store', headers: apiHeaders() });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data.ok && data.payload) {
          setPayload(data.payload, {
            offline: false,
            viewerId: data.viewerId || '',
            viewerIsAnonymous: Boolean(data.viewerIsAnonymous),
            viewerTokenMap: (data.viewerTokenMap && typeof data.viewerTokenMap === 'object') ? data.viewerTokenMap : {},
            peersHidden: Boolean(data.peersHidden),
            canTogglePeersHidden: Boolean(data.canTogglePeersHidden),
            overallRankSummary: data.overallRankSummary || null,
          });
          if (manual) notifyToast('تم تحديث الليدربورد ✓');
        } else {
          state.errorMsg = data.error || 'تعذر تحميل الليدربورد.';
          const cached = loadCache();
          if (cached && !state.unpacked) setPayload(cached, { offline: true });
        }
      } else if (typeof state._onMobileRefresh === 'function') {
        const res = await state._onMobileRefresh({ manual });
        if (res && res.ok && res.payload) {
          setPayload(res.payload, { offline: false, viewerId: res.viewerId || '' });
          if (manual) notifyToast('تم تحديث الليدربورد ✓');
        } else {
          const cached = loadCache();
          if (cached && !state.unpacked) setPayload(cached, { offline: true });
          if (res && res.error) state.errorMsg = res.error;
        }
      } else {
        const cached = loadCache();
        if (cached && !state.unpacked) setPayload(cached, { offline: true });
      }
    } catch {
      const cached = loadCache();
      if (cached && !state.unpacked) setPayload(cached, { offline: true });
      state.errorMsg = 'لا يوجد اتصال — يتم عرض آخر نسخة محفوظة.';
    } finally {
      state.loading = false;
      state.initialized = true;
      if (onUpdate) onUpdate();
    }
  }

  async function copyText(text, okMsg) {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else if (typeof document !== 'undefined') {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      notifyToast(okMsg);
    } catch {
      notifyToast('تعذر النسخ التلقائي — حاول مجدداً.');
    }
  }

  function bindEvents(getCtx) {
    const initCtx = (getCtx && getCtx()) || {};
    if (typeof initCtx.onToast === 'function') state._onToast = initCtx.onToast;
    if (typeof initCtx.onMobileRefresh === 'function') state._onMobileRefresh = initCtx.onMobileRefresh;
    if (typeof document === 'undefined' || global.__masarLbEventsBound) return;
    global.__masarLbEventsBound = true;

    const triggerRender = () => {
      const ctx = (getCtx && getCtx()) || {};
      if (typeof ctx.onToast === 'function') state._onToast = ctx.onToast;
      if (typeof ctx.onMobileRefresh === 'function') state._onMobileRefresh = ctx.onMobileRefresh;
      if (ctx.render) ctx.render();
    };

    document.addEventListener('click', async (ev) => {
      const el = ev.target && ev.target.closest ? ev.target.closest('[data-lb-act]') : null;
      if (!el) return;
      const act = el.dataset.lbAct;
      const v = el.dataset.v || '';

      if (act === 'setScope' || act === 'jumpCourse') {
        const nextScope = (!v || v === 'overall') ? 'overall' : slugCourse(v);
        if (nextScope) {
          state.scope = nextScope;
          state.page = 1;
          state.groupFilter = '';
          syncDeepLinkToUrl(nextScope);
          triggerRender();
        }
      } else if (act === 'setTier') {
        state.overallTier = v === 'provisional' ? 'provisional' : 'official';
        state.page = 1;
        triggerRender();
      } else if (act === 'setViewMode') {
        state.viewMode = v === 'with_finals' ? 'with_finals' : 'coursework_only';
        state.page = 1;
        triggerRender();
      } else if (act === 'toggleExpand' && v) {
        if (state.expandedKeys.has(v)) state.expandedKeys.delete(v);
        else state.expandedKeys.add(v);
        triggerRender();
      } else if (act === 'toggleCourseGraphs' && v) {
        if (state.expandedGraphsCids.has(v)) state.expandedGraphsCids.delete(v);
        else state.expandedGraphsCids.add(v);
        triggerRender();
      } else if (act === 'prevPage') {
        state.page = Math.max(1, state.page - 1);
        triggerRender();
      } else if (act === 'nextPage') {
        state.page += 1;
        triggerRender();
      } else if (act === 'copyDeepLink') {
        const url = buildDeepLinkUrl(state.scope);
        await copyText(url, 'تم نسخ رابط الليدربورد (بدون ID) ✓');
      } else if (act === 'copyCourseSummary' && v && state.unpacked && state.unpacked.coursesById[v]) {
        const eng = global.MasarGradingEngine;
        const course = state.unpacked.coursesById[v];
        if (eng && typeof eng.buildShareableCourseSummary === 'function') {
          const txt = eng.buildShareableCourseSummary({ config: course.config || {}, stats: course.stats || {} }, 'ar');
          await copyText(txt, 'تم نسخ ملخص المادة ✓');
        }
      } else if (act === 'togglePrivacyMode') {
        state.privacyMode = !state.privacyMode;
        saveBool(LS_PRIVACY_MODE, state.privacyMode);
        state.page = 1;
        triggerRender();
      } else if (act === 'toggleGlobalPeersHidden') {
        if (!isDesktopServerMode()) return;
        state.privacyBusy = true;
        triggerRender();
        try {
          const resp = await fetch('/api/grades/leaderboard-privacy', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ peersHidden: !state.peersHidden }),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok && data.payload) {
            setPayload(data.payload, {
              offline: false,
              viewerId: data.viewerId || '',
              viewerIsAnonymous: Boolean(data.viewerIsAnonymous),
              viewerTokenMap: (data.viewerTokenMap && typeof data.viewerTokenMap === 'object') ? data.viewerTokenMap : {},
              peersHidden: Boolean(data.peersHidden),
              canTogglePeersHidden: Boolean(data.canTogglePeersHidden),
            });
            notifyToast(data.peersHidden
              ? 'تم إخفاء ترتيب الزملاء عن جميع الطلاب (أنت كأدمن ترى الجميع) ✓'
              : 'تم إظهار ترتيب الزملاء للجميع ✓');
          } else {
            notifyToast(data.error || 'تعذر تغيير وضع الخصوصية العام.');
          }
        } catch {
          notifyToast('تعذر الاتصال بالسيرفر.');
        } finally {
          state.privacyBusy = false;
          triggerRender();
        }
      } else if (act === 'toggleAnonymousMode') {
        if (!isDesktopServerMode()) {
          state.localAnonPreview = !state.localAnonPreview;
          saveBool(LS_LOCAL_ANON_PREVIEW, state.localAnonPreview);
          notifyToast(state.localAnonPreview
            ? 'معاينة محلية فقط — تواصل مع الأدمن لإخفاء اسمك في النسخة المنشورة'
            : 'تم إيقاف المعاينة المحلية للوضع المجهول.');
          triggerRender();
        } else {
          state.anonBusy = true;
          triggerRender();
          try {
            const resp = await fetch('/api/grades/anonymity', {
              method: 'POST',
              headers: apiHeaders(),
              body: JSON.stringify({ isAnonymous: !state.viewerIsAnonymous }),
            });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok && data.ok && data.payload) {
              setPayload(data.payload, {
                offline: false,
                viewerId: data.viewerId || '',
                viewerIsAnonymous: Boolean(data.viewerIsAnonymous),
                viewerTokenMap: (data.viewerTokenMap && typeof data.viewerTokenMap === 'object') ? data.viewerTokenMap : {},
              });
              notifyToast(data.viewerIsAnonymous ? 'تم تفعيل الوضع المجهول على السيرفر ✓' : 'تم إلغاء الوضع المجهول ✓');
            } else {
              notifyToast(data.error || 'تعذر تغيير حالة الوضع المجهول.');
            }
          } catch {
            notifyToast('تعذر الاتصال بالسيرفر.');
          } finally {
            state.anonBusy = false;
            triggerRender();
          }
        }
      } else if (act === 'toggleLookup') {
        state.showLookupBar = !state.showLookupBar;
        if (state.showLookupBar) state.lookupDraft = state.lookupViewerId;
        triggerRender();
      } else if (act === 'saveLookup') {
        const clean = normId(state.lookupDraft);
        if (!clean || clean.length < 4) {
          notifyToast('أدخل رقم جامعي صحيح (4 إلى 15 خانة).');
          return;
        }
        state.lookupViewerId = clean;
        saveStr(LS_VIEWER_LOOKUP, clean);
        state.showLookupBar = false;
        state.page = 1;
        notifyToast('تم تحديد ملفك محلياً ✓');
        triggerRender();
      } else if (act === 'clearLookup') {
        state.lookupViewerId = '';
        state.lookupDraft = '';
        saveStr(LS_VIEWER_LOOKUP, '');
        state.showLookupBar = false;
        state.page = 1;
        triggerRender();
      } else if (act === 'refresh') {
        await refreshFromServer(triggerRender, { manual: true });
      }
    });

    document.addEventListener('change', (ev) => {
      const t = ev.target;
      if (!t || !t.dataset) return;
      if (t.dataset.lbPagesize === '1') {
        const sz = parseInt(t.value, 10);
        state.pageSize = sz === 50 ? 50 : 25;
        state.page = 1;
        triggerRender();
      } else if (t.dataset.lbGroup === '1') {
        state.groupFilter = String(t.value || '');
        state.page = 1;
        triggerRender();
      }
    });

    document.addEventListener('input', (ev) => {
      const t = ev.target;
      if (!t || !t.dataset) return;
      if (t.dataset.lbLookupInput === '1') {
        state.lookupDraft = t.value;
        return;
      }
      if (t.dataset.lbSearch !== '1') return;
      state.searchQuery = t.value;
      state.page = 1;
      if (ev.isComposing) return;
      const caret = t.selectionStart;
      triggerRender();
      const inp = document.querySelector('[data-lb-search="1"]');
      if (inp) {
        inp.focus();
        try { if (typeof caret === 'number') inp.setSelectionRange(caret, caret); } catch {}
      }
    });
  }

  global.MasarLeaderboardHub = {
    state,
    renderHub,
    refreshFromServer,
    setPayload,
    unpackPayload,
    readDeepLinkFromUrl,
    applyDeepLink,
    buildDeepLinkUrl,
    syncDeepLinkToUrl,
    bindEvents,
  };
})(typeof window !== 'undefined' ? window : globalThis);
