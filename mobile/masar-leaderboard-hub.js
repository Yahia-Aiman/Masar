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
    // Phase 1 Supabase-Native RPC state
    p1Context: null,
    p1CourseData: null,
    p1OverallData: null,
    p1ViewScope: '', // '' | 'bound' | 'all'
    p1BindDraft: '',
    p1BindBusy: false,
    p1BindError: '',
    p1Active: false,
    p1ForceLegacy: false,
    p1RequestSeq: 0,
    // Private Friend Squads state (Dual Invite: Code/Link + Blind ID)
    mainTab: 'cohort', // 'cohort' | 'squads'
    squadsList: [],
    squadInvites: [],
    activeSquadId: '',
    squadCourseOfferingId: '', // '' = Overall
    squadLeaderboard: null,
    squadLoading: false,
    squadBusy: false,
    squadError: '',
    squadNotice: '',
    squadShowCreate: false,
    squadCreateName: '',
    squadShowJoin: false,
    squadJoinCodeDraft: '',
    squadPreview: null,
    squadShowInvites: false,
    squadInviteIdDraft: '',
    squadPendingDeepLinkCode: '',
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

  function hasPhase1Transport() {
    if (state.p1ForceLegacy) return false;
    if (isDesktopServerMode()) return true;
    return Boolean(global.MasarSupabasePhase1 && typeof global.MasarSupabasePhase1.getContext === 'function');
  }

  async function p1Call(op, args) {
    const a = args || {};
    if (isDesktopServerMode()) {
      let url = '';
      let method = 'GET';
      let body = null;
      if (op === 'getContext') {
        url = '/api/phase1/context?t=' + Date.now();
      } else if (op === 'getCourse') {
        const sp = new URLSearchParams({ offeringId: a.offeringId || '', t: String(Date.now()) });
        if (a.viewScope) sp.set('viewScope', a.viewScope);
        if (a.sectionFilter) sp.set('sectionFilter', a.sectionFilter);
        url = '/api/phase1/leaderboard/course?' + sp.toString();
      } else if (op === 'getOverall') {
        const sp = new URLSearchParams({ termId: a.termId || '', t: String(Date.now()) });
        if (a.viewScope) sp.set('viewScope', a.viewScope);
        if (a.sectionFilter) sp.set('sectionFilter', a.sectionFilter);
        url = '/api/phase1/leaderboard/overall?' + sp.toString();
      } else if (op === 'bindId') {
        url = '/api/phase1/bind';
        method = 'POST';
        body = { program_id: a.programId, university_id: a.universityId };
      } else if (op === 'setAnonymity') {
        url = '/api/phase1/anonymity';
        method = 'POST';
        body = { is_anonymous: Boolean(a.isAnonymous) };
      } else if (op === 'squadsMine') {
        url = '/api/phase1/squads/mine?termId=' + encodeURIComponent(a.termId || '') + '&t=' + Date.now();
      } else if (op === 'squadInvites') {
        url = '/api/phase1/squads/invites?t=' + Date.now();
      } else if (op === 'squadPreview') {
        url = '/api/phase1/squads/preview?code=' + encodeURIComponent(a.code || '') + '&t=' + Date.now();
      } else if (op === 'squadLeaderboard') {
        const sp = new URLSearchParams({ squadId: a.squadId || '', termId: a.termId || '', t: String(Date.now()) });
        if (a.offeringId) sp.set('offeringId', a.offeringId);
        url = '/api/phase1/squads/leaderboard?' + sp.toString();
      } else if (op === 'squadCreate') {
        url = '/api/phase1/squads/create'; method = 'POST'; body = { name: a.name, term_id: a.termId };
      } else if (op === 'squadJoin') {
        url = '/api/phase1/squads/join'; method = 'POST'; body = { invite_code: a.code };
      } else if (op === 'squadInviteById') {
        url = '/api/phase1/squads/invite'; method = 'POST'; body = { squad_id: a.squadId, university_id: a.universityId };
      } else if (op === 'squadRespondInvite') {
        url = '/api/phase1/squads/respond-invite'; method = 'POST'; body = { invite_id: a.inviteId, action: a.action };
      } else if (op === 'squadLeave') {
        url = '/api/phase1/squads/leave'; method = 'POST'; body = { squad_id: a.squadId };
      } else if (op === 'squadRemoveMember') {
        url = '/api/phase1/squads/remove-member'; method = 'POST'; body = { squad_id: a.squadId, target_identity_id: a.targetIdentityId };
      } else if (op === 'squadRegenCode') {
        url = '/api/phase1/squads/regen-code'; method = 'POST'; body = { squad_id: a.squadId };
      } else if (op === 'squadToggleInvites') {
        url = '/api/phase1/squads/toggle-invites'; method = 'POST'; body = { squad_id: a.squadId, enabled: Boolean(a.enabled) };
      } else if (op === 'squadDelete') {
        url = '/api/phase1/squads/delete'; method = 'POST'; body = { squad_id: a.squadId };
      } else {
        return { ok: false, error: 'Unsupported Phase 1 op' };
      }
      const resp = await fetch(url, {
        method,
        cache: 'no-store',
        headers: apiHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      });
      return await resp.json().catch(() => ({ ok: false, error: 'تعذر قراءة الاستجابة.' }));
    }
    const bridge = global.MasarSupabasePhase1;
    if (!bridge) return { ok: false, error: 'غير متصل بـ Supabase.' };
    if (op === 'getContext') return bridge.getContext();
    if (op === 'getCourse') return bridge.getCourseLeaderboard(a.offeringId, a.viewScope, a.sectionFilter);
    if (op === 'getOverall') return bridge.getOverallLeaderboard(a.termId, a.viewScope, a.sectionFilter);
    if (op === 'bindId') return bridge.bindMyStudentId(a.programId, a.universityId);
    if (op === 'setAnonymity') return bridge.setMyAnonymity(Boolean(a.isAnonymous));
    if (op === 'squadsMine') return bridge.getMyFriendSquads(a.termId);
    if (op === 'squadInvites') return bridge.getMySquadInvites();
    if (op === 'squadPreview') return bridge.previewFriendSquadByCode(a.code);
    if (op === 'squadLeaderboard') return bridge.getSquadLeaderboard(a.squadId, a.termId, a.offeringId || null);
    if (op === 'squadCreate') return bridge.createFriendSquad(a.name, a.termId);
    if (op === 'squadJoin') return bridge.joinFriendSquad(a.code);
    if (op === 'squadInviteById') return bridge.sendSquadInviteById(a.squadId, a.universityId);
    if (op === 'squadRespondInvite') return bridge.respondSquadInvite(a.inviteId, a.action);
    if (op === 'squadLeave') return bridge.leaveFriendSquad(a.squadId);
    if (op === 'squadRemoveMember') return bridge.removeSquadMember(a.squadId, a.targetIdentityId);
    if (op === 'squadRegenCode') return bridge.regenerateSquadInviteCode(a.squadId);
    if (op === 'squadToggleInvites') return bridge.toggleSquadInvites(a.squadId, Boolean(a.enabled));
    if (op === 'squadDelete') return bridge.deleteFriendSquad(a.squadId);
    return { ok: false, error: 'Unsupported Phase 1 op' };
  }

  function p1OfferingByCanonical(canonicalId) {
    const offs = (state.p1Context && Array.isArray(state.p1Context.offerings)) ? state.p1Context.offerings : [];
    const target = slugCourse(canonicalId);
    return offs.find((o) => slugCourse(o.canonical_id || o.course_code) === target) || null;
  }

  function p1ModeLabel(mode) {
    if (mode === 'rank_only') return 'ترتيبك فقط (Rank-Only)';
    if (mode === 'bound_only') return 'المسجلين بالـ ID فقط';
    if (mode === 'all_graded') return 'الدفعة كلها';
    if (mode === 'both_student_toggle') return 'مرن (تبديل الطالب)';
    return 'ترتيبك فقط';
  }

  function p1BuildShareableSummary(courseData) {
    const st = courseData.stats || {};
    const n = Number(st.n_course || 0);
    const cwMax = Number(courseData.official_coursework_max || 60);
    const fnMax = Number(courseData.official_final_max || 0);
    const lines = [
      String(courseData.course_title || courseData.course_code || 'مادة') + ' (' + fmtNum(cwMax) + ' / ' + fmtNum(fnMax) + ')',
      'عدد الطلاب المرصودين: ' + n,
      'المتوسط: ' + fmtNum(st.effective_avg) + ' / ' + fmtNum(cwMax),
      'الوسيط: ' + fmtNum(st.effective_median) + ' / ' + fmtNum(cwMax),
    ];
    if (n >= 5) {
      lines.push('الأعلى: ' + fmtNum(st.raw_max) + ' | الأدنى: ' + fmtNum(st.raw_min));
    }
    return lines.join('\n');
  }

  function p1RenderBindCard() {
    const viewer = (state.p1Context && state.p1Context.viewer) || {};
    if (viewer.university_id) return '';
    return '<div class="lb-bind-card" role="region" aria-label="ربط الرقم الجامعي">' +
      '<div class="lb-bind-head">' +
      '<strong>اربط رقمك الجامعي لعرض درجاتك وترتيبك</strong>' +
      '<small>الربط فوري ومقفول 1:1 لحماية خصوصيتك. لا يُكشف لأي طالب آخر.</small>' +
      '</div>' +
      '<div class="lb-bind-form">' +
      '<input type="text" class="lb-search" dir="ltr" data-lb-p1-bind-input="1" maxlength="32" value="' + esc(state.p1BindDraft) + '" placeholder="مثال: 2605560" aria-label="الرقم الجامعي" />' +
      '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="p1BindId"' + (state.p1BindBusy ? ' disabled' : '') + '>' + (state.p1BindBusy ? 'جاري الربط...' : 'ربط الرقم الجامعي') + '</button>' +
      '</div>' +
      (state.p1BindError ? '<div class="lb-bind-err" role="alert">' + esc(state.p1BindError) + '</div>' : '') +
      '</div>';
  }

  function p1RenderScopeToggle(data) {
    if (!data || !data.can_toggle_scope) return '';
    const cur = data.view_scope === 'all' ? 'all' : 'bound';
    return '<div class="lb-seg" role="group" aria-label="نطاق العرض">' +
      '<button type="button" class="lb-seg-btn' + (cur === 'bound' ? ' active' : '') + '" data-lb-act="p1SetViewScope" data-v="bound" aria-pressed="' + (cur === 'bound') + '">المسجلين بالـ ID فقط</button>' +
      '<button type="button" class="lb-seg-btn' + (cur === 'all' ? ' active' : '') + '" data-lb-act="p1SetViewScope" data-v="all" aria-pressed="' + (cur === 'all') + '">الدفعة كلها</button>' +
      '</div>';
  }

  function p1RenderBreakdown(row) {
    const rowKey = 'p1:' + String(row.university_id || row.opaque_tag || row.true_rank || 'self');
    if (!state.expandedKeys.has(rowKey)) return '';
    const items = (Array.isArray(row.breakdown) ? row.breakdown : []).map((b) => {
      const ovChip = Number(b.overflow_bonus || 0) > 0
        ? '<span class="lb-ov-chip"><bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(b.overflow_bonus)) + '</bdi> فائض — لا يُرحّل</span>'
        : '';
      const finTxt = b.final_score == null
        ? (Number(b.official_final_max || 0) === 0 ? '<span class="lb-bd-fin">بدون فاينال</span>' : '<span class="lb-bd-fin">الفاينال: قيد الرصد</span>')
        : '<span class="lb-bd-fin">الفاينال: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(b.final_score)) + ' / ' + esc(fmtNum(b.official_final_max)) + '</bdi></span>';
      return '<button type="button" class="lb-bd-card" data-lb-act="jumpCourse" data-v="' + esc(slugCourse(b.canonical_id || b.course_code)) + '">' +
        '<div class="lb-bd-top"><strong><bdi>' + esc(b.course_title || b.course_code) + '</bdi></strong>' +
        '<span class="lb-bd-rank"><bdi dir="ltr" class="tabular-nums">#' + esc(b.course_rank) + ' / ' + esc(b.course_cohort_size) + '</bdi></span></div>' +
        '<div class="lb-bd-bot">' +
        '<span class="lb-split-chip"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(b.official_coursework_max)) + ' / ' + esc(fmtNum(b.official_final_max)) + '</bdi></span>' +
        '<span class="lb-bd-score"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(b.effective_score)) + ' / ' + esc(fmtNum(b.official_coursework_max)) + '</bdi></span>' +
        overChip + finTxt + '</div>' +
        '<span class="lb-bd-go">فتح ليدربورد المادة ←</span>' +
        '</button>';
    }).join('');
    return '<div class="lb-breakdown"><div class="lb-bd-grid">' + items + '</div></div>';
  }

  function p1RenderRowIdentity(row) {
    const isSelf = Boolean(row.is_self);
    const isAnon = Boolean(row.is_anonymous && !isSelf);
    if (isAnon) {
      return {
        name: 'طالب مجهول',
        id: row.opaque_tag ? String(row.opaque_tag) : '••••',
        isAnon: true,
      };
    }
    return {
      name: String(row.display_name || 'طالب'),
      id: String(row.university_id || '••••'),
      isAnon: false,
    };
  }

  function p1RenderCourseView(data) {
    const st = data.stats || {};
    const cwMax = Number(data.official_coursework_max || 60);
    const fnMax = Number(data.official_final_max != null ? data.official_final_max : 40);
    const nCourse = Number(st.n_course || 0);
    const boundCount = Number(st.bound_count || 0);
    const anonCount = Number(st.anonymous_count || 0);
    const overMaxAmt = (st.raw_max != null && Number(st.raw_max) > cwMax)
      ? Math.round(((Number(st.raw_max) - cwMax) + Number.EPSILON) * 100) / 100
      : 0;
    const isBoundView = data.view_scope === 'bound';
    const isRankOnly = data.view_scope === 'rank_only';
    const myRow = data.my_row || null;

    const headHtml = '<div class="lb-course-head">' +
      '<div class="lb-course-title-wrap">' +
      '<h3><bdi>' + esc(data.course_title || data.course_code) + '</bdi>' + (data.course_code ? ' <small><bdi>' + esc(data.course_code) + '</bdi></small>' : '') + '</h3>' +
      '<div class="lb-course-chips">' +
      '<span class="lb-split-chip"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(cwMax)) + ' / ' + esc(fmtNum(fnMax)) + '</bdi></span>' +
      (data.is_default_fallback ? '<span class="lb-warn-chip">تقسيمة افتراضية — راجعها</span>' : '') +
      '<span class="lb-stat-chip"><bdi dir="ltr" class="tabular-nums">' + esc(nCourse) + '</bdi> طالب</span>' +
      '<span class="lb-stat-chip"><bdi dir="ltr" class="tabular-nums">' + esc(boundCount) + '</bdi> مسجل</span>' +
      (anonCount > 0 ? '<span class="lb-muted-chip"><bdi dir="ltr" class="tabular-nums">' + esc(anonCount) + '</bdi> مجهول</span>' : '') +
      '<span class="lb-mode-chip">' + esc(p1ModeLabel(data.effective_mode)) + '</span>' +
      '</div></div>' +
      '<div class="lb-course-actions">' +
      p1RenderScopeToggle(data) +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="p1CopyCourseSummary">نسخ الملخص</button>' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="setScope" data-v="overall">الترتيب العام</button>' +
      '</div></div>';

    let pinnedHtml = '';
    if (myRow) {
      const ovNote = Number(myRow.overflow_bonus || 0) > 0
        ? '<small class="lb-ov-txt"><span aria-hidden="true">⚠</span> الأصلية: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(myRow.raw_score)) + '</bdi> | <bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(myRow.overflow_bonus)) + '</bdi> فائض — لا يُرحّل للفاينال</small>'
        : '';
      const finTxt = myRow.final_score == null
        ? (fnMax === 0 ? ' · بدون فاينال' : ' · الفاينال: قيد الرصد')
        : (' · الفاينال: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(myRow.final_score)) + ' / ' + esc(fmtNum(fnMax)) + '</bdi>');
      const boundLine = (isBoundView && myRow.bound_rank != null)
        ? ' · بين المسجلين: <bdi dir="ltr" class="tabular-nums">#' + esc(myRow.bound_rank) + ' / ' + esc(boundCount) + '</bdi>'
        : '';
      pinnedHtml = '<div class="lb-pinned">' +
        '<div class="lb-pinned-main">' +
        '<span class="lb-rank ' + rankClass(myRow.true_rank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(myRow.true_rank) + '</bdi></span>' +
        '<div class="lb-pinned-meta">' +
        '<strong>ترتيبك في المادة' + (myRow.is_anonymous ? ' <span class="lb-muted-chip">مجهول للزملاء</span>' : '') + '</strong>' +
        '<span><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(myRow.effective_score)) + ' / ' + esc(fmtNum(cwMax)) + '</bdi> · ' + renderDelta(myRow.delta_from_avg) + finTxt + '</span>' +
        ovNote +
        '<small>' + esc(formatPercentileLabel(myRow.percentile, nCourse, myRow.true_rank)) + ' · <bdi dir="ltr" class="tabular-nums">#' + esc(myRow.true_rank) + ' / ' + esc(nCourse) + '</bdi>' + boundLine + '</small>' +
        '</div></div></div>';
    }

    const statsStrip = '<div class="lb-stats-strip">' +
      '<div class="lb-st-box"><small>الأعلى</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.raw_max)) + '</bdi></strong>' +
      (overMaxAmt > 0 ? '<span>سقف <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(cwMax)) + '</bdi> | <bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(overMaxAmt)) + '</bdi> بدون ترحيل</span>' : '') + '</div>' +
      '<div class="lb-st-box"><small>الأدنى</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.raw_min)) + '</bdi></strong></div>' +
      '<div class="lb-st-box"><small>المتوسط</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.effective_avg)) + '</bdi></strong></div>' +
      '<div class="lb-st-box"><small>الوسيط</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(st.effective_median)) + '</bdi></strong></div>' +
      '</div>';

    let histHtml = '';
    const bins = Array.isArray(data.histogram) ? data.histogram : [];
    if (bins.length) {
      const maxCnt = bins.reduce((m, b) => Math.max(m, Number(b.count) || 0), 1);
      const myRaw = myRow ? Number(myRow.raw_score) : null;
      histHtml = '<div class="lb-hist">' + bins.map((b) => {
        const cnt = Number(b.count) || 0;
        const hPct = cnt > 0 ? Math.max(10, Math.round((cnt / maxCnt) * 100)) : 4;
        const isOv = Boolean(b.is_overflow);
        const bMin = Number(b.bin_min || 0);
        const bMax = b.bin_max != null ? Number(b.bin_max) : null;
        const isMine = myRaw != null && (isOv ? myRaw > cwMax : (myRaw <= cwMax && myRaw >= bMin && (bMax == null || myRaw <= bMax)));
        const lbl = isOv ? ('>' + fmtNum(cwMax)) : String(b.label || '');
        if (isOv && cnt === 0) return '';
        return '<div class="lb-hcol' + (isOv ? ' is-ov' : '') + (isMine ? ' is-mine' : '') + '">' +
          '<span class="lb-hcnt"><bdi dir="ltr" class="tabular-nums">' + esc(cnt) + '</bdi></span>' +
          '<div class="lb-htrack"><div class="lb-hbar" style="height:' + hPct + '%"></div></div>' +
          '<span class="lb-hlbl"><bdi dir="ltr" class="tabular-nums">' + esc(lbl) + '</bdi></span></div>';
      }).join('') + '</div>';
    }

    const clarify = '<div class="lb-clarify">ملاحظة: قد يفضّ الترتيب داخل المادة التعادل باستخدام الدرجة الأصلية فوق السقف، بينما تظل أعمال السنة الرسمية والمتوسط والترتيب العام مسقّفة عند <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(cwMax)) + '</bdi> بدون ترحيل للفاينال.</div>';

    let listHtml = '';
    if (isRankOnly) {
      listHtml = '<div class="lb-empty">وضع <strong>ترتيبك فقط</strong> مُفعّل من الأدمن — لا يتم إرسال أو عرض صفوف الزملاء، بينما ترى ترتيبك وإحصائيات المادة والمدرج كاملاً.</div>';
    } else {
      const q = String(state.searchQuery || '').trim().toLowerCase();
      const rawRows = Array.isArray(data.rows) ? data.rows : [];
      const filtered = rawRows.filter((r) => {
        if (state.privacyMode && !r.is_self) return false;
        if (!q) return true;
        if (r.is_anonymous && !r.is_self) return 'طالب مجهول'.includes(q) || String(r.opaque_tag || '').toLowerCase().includes(q);
        return String(r.display_name || '').toLowerCase().includes(q) || String(r.university_id || '').toLowerCase().includes(q);
      });
      const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
      const safePage = Math.max(1, Math.min(state.page, totalPages));
      state.page = safePage;
      const pageRows = filtered.slice((safePage - 1) * state.pageSize, safePage * state.pageSize);

      if (!pageRows.length) {
        listHtml = state.privacyMode
          ? '<div class="lb-empty">تم إخفاء جميع الزملاء محلياً (وضع الخصوصية مُفعّل).</div>'
          : '<div class="lb-empty">لا توجد نتائج مطابقة للبحث في هذه المادة.</div>';
      } else {
        listHtml = '<div class="lb-list" role="list" aria-label="ترتيب طلاب المادة">' + pageRows.map((row) => {
          const isSelf = Boolean(row.is_self);
          const ident = p1RenderRowIdentity(row);
          const overChip = Number(row.overflow_bonus || 0) > 0
            ? '<span class="lb-ov-chip"><bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(row.overflow_bonus)) + '</bdi> فائض</span>'
            : '';
          const finChip = row.final_score == null
            ? (fnMax === 0 ? '<span class="lb-row-sub">بدون فاينال</span>' : '<span class="lb-row-sub">الفاينال: قيد الرصد</span>')
            : '<span class="lb-row-sub">الفاينال: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.final_score)) + ' / ' + esc(fmtNum(fnMax)) + '</bdi></span>';
          const boundTag = (isBoundView && row.bound_rank != null)
            ? '<span class="lb-bound-chip"><bdi dir="ltr" class="tabular-nums">#' + esc(row.bound_rank) + '</bdi> مسجل · إجمالي <bdi dir="ltr" class="tabular-nums">#' + esc(row.true_rank) + ' / ' + esc(nCourse) + '</bdi></span>'
            : '';
          return '<div class="lb-row-card' + (isSelf ? ' is-self' : '') + '" role="listitem">' +
            '<div class="lb-row-main">' +
            '<span class="lb-rank ' + rankClass(row.true_rank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(row.true_rank) + '</bdi></span>' +
            '<div class="lb-row-ident">' +
            '<strong><bdi>' + esc(ident.name) + '</bdi>' + (isSelf ? ' <span class="lb-self-chip">أنت</span>' : '') + (ident.isAnon ? ' <span class="lb-muted-chip">مجهول</span>' : '') + '</strong>' +
            '<span class="lb-row-id"><bdi dir="ltr" class="tabular-nums">' + esc(ident.id) + '</bdi>' + (row.section_group ? ' · ' + esc(row.section_group) : '') + '</span>' +
            boundTag +
            '</div>' +
            '<div class="lb-row-metrics">' +
            '<strong class="lb-row-pct"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.effective_score)) + ' / ' + esc(fmtNum(cwMax)) + '</bdi></strong>' +
            overChip + finChip +
            '</div>' +
            '<div class="lb-row-side">' +
            renderDelta(row.delta_from_avg) +
            '<span class="lb-row-pctile">' + esc(formatPercentileLabel(row.percentile, nCourse, row.true_rank)) + '</span>' +
            '</div></div></div>';
        }).join('') + '</div>' + renderPagination(filtered.length, safePage, state.pageSize);
      }
    }

    return headHtml + pinnedHtml + statsStrip + histHtml + clarify + listHtml;
  }

  function p1RenderOverallView(data) {
    const st = data.stats || {};
    const hasFinals = Boolean(st.has_any_finals);
    const isBoundView = data.view_scope === 'bound';
    const isRankOnly = data.view_scope === 'rank_only';
    const rawRows = Array.isArray(data.rows) ? data.rows : [];
    const tierFilter = state.overallTier === 'provisional' ? 'provisional' : 'official';
    const tierRows = rawRows.filter((r) => (r.load_status === 'provisional' ? 'provisional' : 'official') === tierFilter);
    const tierTotal = tierFilter === 'provisional' ? Number(st.provisional_count || tierRows.length) : Number(st.official_count || tierRows.length);
    const myRow = data.my_row || null;

    const modeBar = '<div class="lb-mode-row">' +
      '<div class="lb-seg" role="group" aria-label="نطاق الحساب">' +
      '<button type="button" class="lb-seg-btn' + (state.viewMode === 'coursework_only' ? ' active' : '') + '" data-lb-act="setViewMode" data-v="coursework_only">أعمال السنة فقط</button>' +
      '<button type="button" class="lb-seg-btn' + (state.viewMode === 'with_finals' ? ' active' : '') + '" data-lb-act="setViewMode" data-v="with_finals"' + (!hasFinals ? ' disabled' : '') + '>الإجمالي بالفاينال</button>' +
      '</div>' +
      '<div class="lb-seg" role="group" aria-label="تصنيف الحمل الدراسي">' +
      '<button type="button" class="lb-seg-btn' + (tierFilter === 'official' ? ' active' : '') + '" data-lb-act="setTier" data-v="official">الترتيب الرسمي <span class="lb-cnt"><bdi dir="ltr" class="tabular-nums">' + esc(st.official_count || 0) + '</bdi></span></button>' +
      '<button type="button" class="lb-seg-btn' + (tierFilter === 'provisional' ? ' active' : '') + '" data-lb-act="setTier" data-v="provisional">رصد جزئي <span class="lb-cnt"><bdi dir="ltr" class="tabular-nums">' + esc(st.provisional_count || 0) + '</bdi></span></button>' +
      '</div>' +
      p1RenderScopeToggle(data) +
      '</div>';

    const tierInfo = '<div class="lb-tier-note' + (tierFilter === 'provisional' ? ' is-prov' : '') + '">' +
      (tierFilter === 'official'
        ? 'الترتيب الرسمي: طلاب مرصودين في <bdi dir="ltr" class="tabular-nums">≥ ' + esc(st.min_courses_for_official_rank || 1) + '</bdi> من <bdi dir="ltr" class="tabular-nums">' + esc(st.max_courses_in_cohort || 1) + '</bdi> مواد.'
        : 'ترتيب مؤقت (حمل جزئي): طلاب بأقل من <bdi dir="ltr" class="tabular-nums">' + esc(st.min_courses_for_official_rank || 1) + '</bdi> مواد — مفصولون عن الترتيب الرسمي.') +
      ' · <span class="lb-mode-chip">' + esc(p1ModeLabel(data.effective_mode)) + '</span>' +
      '</div>';

    let pinnedHtml = '';
    if (myRow) {
      const mKey = 'p1:' + String(myRow.university_id || myRow.opaque_tag || myRow.true_rank || 'self');
      const exp = state.expandedKeys.has(mKey);
      const useFin = state.viewMode === 'with_finals' && hasFinals && myRow.with_finals_pct != null;
      const pctVal = useFin ? myRow.with_finals_pct : myRow.weighted_pct;
      const sumVal = useFin ? myRow.sum_official_total : myRow.sum_effective;
      const maxVal = useFin ? myRow.sum_total_max : myRow.sum_effective_max;
      const boundLine = (isBoundView && myRow.bound_rank != null)
        ? ' · بين المسجلين: <bdi dir="ltr" class="tabular-nums">#' + esc(myRow.bound_rank) + '</bdi>'
        : '';
      pinnedHtml = '<div class="lb-pinned">' +
        '<div class="lb-pinned-main">' +
        '<span class="lb-rank ' + rankClass(myRow.true_rank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(myRow.true_rank) + '</bdi></span>' +
        '<div class="lb-pinned-meta">' +
        '<strong>ترتيبك العام ' + (myRow.load_status === 'provisional' ? '<span class="lb-prov-chip">رصد جزئي</span>' : '<span class="lb-off-chip">رسمي</span>') + '</strong>' +
        '<span><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(pctVal)) + '%</bdi> · <bdi dir="ltr" class="tabular-nums">' + esc(myRow.graded_course_count) + '</bdi> مواد · <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(sumVal)) + ' / ' + esc(fmtNum(maxVal)) + '</bdi></span>' +
        '<small>' + esc(formatPercentileLabel(myRow.percentile, tierTotal, myRow.true_rank)) + ' · <bdi dir="ltr" class="tabular-nums">#' + esc(myRow.true_rank) + ' / ' + esc(tierTotal) + '</bdi>' + boundLine + '</small>' +
        '</div>' +
        '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="toggleExpand" data-v="' + esc(mKey) + '">' + (exp ? 'إخفاء التفاصيل' : 'تفاصيل المواد') + '</button>' +
        '</div>' + p1RenderBreakdown(myRow) + '</div>';
    }

    let listHtml = '';
    if (isRankOnly) {
      listHtml = '<div class="lb-empty">وضع <strong>ترتيبك فقط</strong> مُفعّل من الأدمن — ترى ترتيبك العام وتفصيل موادك فقط بدون بيانات الزملاء.</div>';
    } else {
      const q = String(state.searchQuery || '').trim().toLowerCase();
      const filtered = tierRows.filter((r) => {
        if (state.privacyMode && !r.is_self) return false;
        if (!q) return true;
        if (r.is_anonymous && !r.is_self) return 'طالب مجهول'.includes(q) || String(r.opaque_tag || '').toLowerCase().includes(q);
        return String(r.display_name || '').toLowerCase().includes(q) || String(r.university_id || '').toLowerCase().includes(q);
      });
      const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
      const safePage = Math.max(1, Math.min(state.page, totalPages));
      state.page = safePage;
      const pageRows = filtered.slice((safePage - 1) * state.pageSize, safePage * state.pageSize);

      if (!pageRows.length) {
        listHtml = state.privacyMode
          ? '<div class="lb-empty">تم إخفاء جميع الزملاء محلياً (وضع الخصوصية مُفعّل).</div>'
          : '<div class="lb-empty">لا توجد نتائج مطابقة في هذا التصنيف.</div>';
      } else {
        listHtml = '<div class="lb-list" role="list" aria-label="الترتيب العام">' + pageRows.map((row) => {
          const isSelf = Boolean(row.is_self);
          const ident = p1RenderRowIdentity(row);
          const rKey = 'p1:' + String(row.university_id || row.opaque_tag || row.true_rank || 'self');
          const exp = state.expandedKeys.has(rKey);
          const useFin = state.viewMode === 'with_finals' && hasFinals && row.with_finals_pct != null;
          const pctVal = useFin ? row.with_finals_pct : row.weighted_pct;
          const sumVal = useFin ? row.sum_official_total : row.sum_effective;
          const maxVal = useFin ? row.sum_total_max : row.sum_effective_max;
          const boundTag = (isBoundView && row.bound_rank != null)
            ? '<span class="lb-bound-chip"><bdi dir="ltr" class="tabular-nums">#' + esc(row.bound_rank) + '</bdi> مسجل · إجمالي <bdi dir="ltr" class="tabular-nums">#' + esc(row.true_rank) + '</bdi></span>'
            : '';
          return '<div class="lb-row-card' + (isSelf ? ' is-self' : '') + '" role="listitem">' +
            '<div class="lb-row-main">' +
            '<span class="lb-rank ' + rankClass(row.true_rank) + '"><bdi dir="ltr" class="tabular-nums">#' + esc(row.true_rank) + '</bdi></span>' +
            '<div class="lb-row-ident">' +
            '<strong><bdi>' + esc(ident.name) + '</bdi>' + (isSelf ? ' <span class="lb-self-chip">أنت</span>' : '') + (ident.isAnon ? ' <span class="lb-muted-chip">مجهول</span>' : '') + '</strong>' +
            '<span class="lb-row-id"><bdi dir="ltr" class="tabular-nums">' + esc(ident.id) + '</bdi> · <bdi dir="ltr" class="tabular-nums">' + esc(row.graded_course_count) + '</bdi> مواد</span>' +
            boundTag +
            '</div>' +
            '<div class="lb-row-metrics">' +
            '<strong class="lb-row-pct"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(pctVal)) + '%</bdi></strong>' +
            '<span class="lb-row-sub"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(sumVal)) + ' / ' + esc(fmtNum(maxVal)) + '</bdi></span>' +
            '<span class="lb-row-pctile">' + esc(formatPercentileLabel(row.percentile, tierTotal, row.true_rank)) + '</span>' +
            '</div>' +
            '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="toggleExpand" data-v="' + esc(rKey) + '" aria-expanded="' + (exp ? 'true' : 'false') + '">' + (exp ? 'إخفاء ▲' : 'تفاصيل المواد ▼') + '</button>' +
            '</div>' + p1RenderBreakdown(row) + '</div>';
        }).join('') + '</div>' + renderPagination(filtered.length, safePage, state.pageSize);
      }
    }

    return modeBar + tierInfo + pinnedHtml + listHtml;
  }

  function buildSquadInviteUrl(code) {
    const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (typeof location === 'undefined') return '?joinSquad=' + encodeURIComponent(clean);
    return location.origin + location.pathname + '?joinSquad=' + encodeURIComponent(clean);
  }

  function p1RenderPrivacyBanner(squadsEnabled) {
    const btn = squadsEnabled
      ? '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="setMainTab" data-v="squads">جروبات الصحاب</button>'
      : '';
    return '<div class="lb-privacy-banner" role="note">' +
      '<span>وضع الخصوصية مفعّل — يظهر ترتيبك وإحصائيات الدفعة فقط. عايز تتنافس مع صحابك؟ اعمل أو انضم لجروب صحاب خاص.</span>' +
      btn + '</div>';
  }

  async function p1LoadSquadsAll(onUpdate) {
    if (!state.p1Context || !state.p1Context.ok) return;
    const termId = state.p1Context.active_term && state.p1Context.active_term.id;
    const viewer = state.p1Context.viewer || {};
    if (!termId || !viewer.student_identity_id) return;
    state.squadLoading = true;
    state.squadError = '';
    if (onUpdate) onUpdate();
    try {
      const [sqRes, invRes] = await Promise.all([
        p1Call('squadsMine', { termId }),
        p1Call('squadInvites', {}),
      ]);
      if (sqRes && sqRes.ok) {
        state.squadsList = Array.isArray(sqRes.squads) ? sqRes.squads : [];
        if (state.activeSquadId && !state.squadsList.some((s) => s.id === state.activeSquadId)) {
          state.activeSquadId = '';
          state.squadLeaderboard = null;
        }
        if (!state.activeSquadId && state.squadsList.length) {
          state.activeSquadId = state.squadsList[0].id;
        }
      }
      if (invRes && invRes.ok) {
        state.squadInvites = Array.isArray(invRes.invites) ? invRes.invites : [];
        if (state.p1Context.viewer) {
          state.p1Context.viewer.pending_squad_invites_count = state.squadInvites.length;
        }
      }
      if (state.activeSquadId) {
        const lbRes = await p1Call('squadLeaderboard', {
          squadId: state.activeSquadId,
          termId,
          offeringId: state.squadCourseOfferingId || null,
        });
        if (lbRes && lbRes.ok) state.squadLeaderboard = lbRes;
        else state.squadError = (lbRes && lbRes.error) || 'تعذر جلب ترتيب الجروب.';
      }
      if (state.squadPendingDeepLinkCode) {
        const code = state.squadPendingDeepLinkCode;
        state.squadPendingDeepLinkCode = '';
        state.squadShowJoin = true;
        state.squadJoinCodeDraft = code;
        const pRes = await p1Call('squadPreview', { code });
        if (pRes && pRes.ok) state.squadPreview = pRes;
        else state.squadError = (pRes && pRes.error) || 'كود الدعوة غير صالح.';
      }
    } catch {
      state.squadError = 'تعذر الاتصال بـ Supabase.';
    } finally {
      state.squadLoading = false;
      if (onUpdate) onUpdate();
    }
  }

  async function p1LoadSquadLeaderboard(onUpdate) {
    if (!state.p1Context || !state.p1Context.ok || !state.activeSquadId) return;
    const termId = state.p1Context.active_term && state.p1Context.active_term.id;
    state.squadLoading = true;
    state.squadError = '';
    if (onUpdate) onUpdate();
    try {
      const lbRes = await p1Call('squadLeaderboard', {
        squadId: state.activeSquadId,
        termId,
        offeringId: state.squadCourseOfferingId || null,
      });
      if (lbRes && lbRes.ok) state.squadLeaderboard = lbRes;
      else state.squadError = (lbRes && lbRes.error) || 'تعذر جلب ترتيب الجروب.';
    } catch {
      state.squadError = 'تعذر الاتصال بـ Supabase.';
    } finally {
      state.squadLoading = false;
      if (onUpdate) onUpdate();
    }
  }

  function p1RenderSquadsView() {
    const ctx = state.p1Context || {};
    const viewer = ctx.viewer || {};
    const settings = ctx.app_settings || {};
    if (settings.squads_enabled === false && !viewer.is_super_admin) {
      return '<div class="lb-empty">ميزة جروبات الصحاب متوقفة مؤقتاً من الأدمن.</div>';
    }
    if (!viewer.student_identity_id) {
      return p1RenderBindCard() + '<div class="lb-empty">اربط رقمك الجامعي أولاً لإنشاء أو الانضمام لجروبات الصحاب الخاصة.</div>';
    }

    const invCount = Array.isArray(state.squadInvites) ? state.squadInvites.length : Number(viewer.pending_squad_invites_count || 0);
    const topBar = '<div class="lb-sq-topbar">' +
      '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="sqToggleCreate">+ إنشاء جروب جديد</button>' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="sqToggleJoin">انضمام بكود</button>' +
      '<button type="button" class="lb-btn lb-btn-sm' + (state.squadShowInvites ? ' lb-btn-active' : '') + '" data-lb-act="sqToggleInvites">الدعوات الواردة' +
      (invCount > 0 ? ' <span class="lb-sq-badge"><bdi dir="ltr" class="tabular-nums">' + esc(invCount) + '</bdi></span>' : '') +
      '</button>' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="sqRefresh"' + (state.squadLoading ? ' disabled' : '') + '>تحديث</button>' +
      '</div>';

    const createPanel = state.squadShowCreate
      ? '<div class="lb-sq-panel">' +
        '<strong>إنشاء جروب صحاب خاص</strong>' +
        '<div class="lb-bind-form">' +
        '<input type="text" class="lb-search" data-lb-sq-create="1" maxlength="40" value="' + esc(state.squadCreateName) + '" placeholder="اسم الجروب (مثال: شلة CS)" aria-label="اسم الجروب" />' +
        '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="sqCreate"' + (state.squadBusy ? ' disabled' : '') + '>إنشاء</button>' +
        '</div></div>'
      : '';

    let joinPanel = '';
    if (state.squadShowJoin) {
      const pv = state.squadPreview;
      const pvHtml = pv
        ? '<div class="lb-sq-preview">' +
          '<div><strong>' + esc(pv.name) + '</strong> · <span dir="ltr" class="tabular-nums">' + esc(pv.member_count) + ' / ' + esc(pv.max_members) + '</span> عضو · ' + esc(pv.term_name) + '</div>' +
          '<small>بانضمامك توافق على ظهور درجاتك وترتيبك لأعضاء هذا الجروب فقط. باقي الدفعة تظل مخفية تماماً.</small>' +
          '<div class="lb-sq-actions">' +
          '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="sqJoinConfirm"' + (state.squadBusy || pv.invite_enabled === false ? ' disabled' : '') + '>موافقة وانضمام</button>' +
          '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="sqCloseJoin">إلغاء</button>' +
          '</div></div>'
        : '';
      joinPanel = '<div class="lb-sq-panel">' +
        '<strong>انضمام بكود الدعوة</strong>' +
        '<div class="lb-bind-form">' +
        '<input type="text" class="lb-search" dir="ltr" data-lb-sq-join="1" maxlength="16" value="' + esc(state.squadJoinCodeDraft) + '" placeholder="أدخل كود الدعوة (8 حروف/أرقام)" aria-label="كود الدعوة" />' +
        '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="sqPreview"' + (state.squadBusy ? ' disabled' : '') + '>معاينة</button>' +
        '</div>' + pvHtml + '</div>';
    }

    let invitesPanel = '';
    if (state.squadShowInvites) {
      const invs = Array.isArray(state.squadInvites) ? state.squadInvites : [];
      invitesPanel = '<div class="lb-sq-panel">' +
        '<strong>الدعوات الواردة (' + esc(invs.length) + ')</strong>' +
        (!invs.length
          ? '<small class="lb-sq-muted">لا توجد دعوات معلقة حالياً.</small>'
          : invs.map((iv) => (
            '<div class="lb-sq-invite-row">' +
            '<div class="lb-sq-invite-meta"><strong>' + esc(iv.squad_name) + '</strong>' +
            '<small>من: ' + esc(iv.inviter_display_name) + ' · <span dir="ltr" class="tabular-nums">' + esc(iv.member_count) + ' / ' + esc(iv.max_members) + '</span> عضو · ' + esc(iv.term_name) + '</small></div>' +
            '<div class="lb-sq-actions">' +
            '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="sqRespondInv" data-v="' + esc(iv.invite_id) + '" data-a="accept"' + (state.squadBusy ? ' disabled' : '') + '>قبول</button>' +
            '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="sqRespondInv" data-v="' + esc(iv.invite_id) + '" data-a="decline"' + (state.squadBusy ? ' disabled' : '') + '>رفض</button>' +
            '<button type="button" class="lb-btn lb-btn-sm lb-btn-danger" data-lb-act="sqRespondInv" data-v="' + esc(iv.invite_id) + '" data-a="block"' + (state.squadBusy ? ' disabled' : '') + '>تجاهل هذا الجروب</button>' +
            '</div></div>'
          )).join('')) +
        '</div>';
    }

    const msgBars = (state.squadNotice ? '<div class="lb-honest-note">' + esc(state.squadNotice) + '</div>' : '')
      + (state.squadError ? '<div class="pg-alert err">' + esc(state.squadError) + '</div>' : '');

    if (!state.squadsList.length) {
      return topBar + createPanel + joinPanel + invitesPanel + msgBars +
        (state.squadLoading ? '<div class="lb-empty">جاري تحميل جروباتك...</div>' : '<div class="lb-empty">لسه مش في أي جروب صحاب — اعمل جروب جديد أو انضم بكود من صحابك!</div>');
    }

    const pills = '<nav class="lb-scopes" aria-label="اختيار الجروب">' +
      state.squadsList.map((sq) => (
        '<button type="button" class="lb-scope-pill' + (state.activeSquadId === sq.id ? ' active' : '') + '" data-lb-act="sqSelect" data-v="' + esc(sq.id) + '">' +
        '<bdi>' + esc(sq.name) + '</bdi> <span class="lb-cnt"><bdi dir="ltr" class="tabular-nums">' + esc(sq.member_count) + '/' + esc(sq.max_members) + '</bdi></span></button>'
      )).join('') + '</nav>';

    const lb = state.squadLeaderboard;
    let bodyHtml = '';
    if (state.squadLoading && !lb) {
      bodyHtml = '<div class="lb-empty">جاري تحميل ترتيب الجروب...</div>';
    } else if (lb && lb.ok) {
      const meta = lb.squad_meta || {};
      const isOwner = Boolean(meta.is_owner);
      const offs = (ctx.offerings || []).filter((o) => Number(o.graded_count || 0) > 0);
      const coursePills = '<nav class="lb-scopes" aria-label="مادة المقارنة">' +
        '<button type="button" class="lb-scope-pill' + (!state.squadCourseOfferingId ? ' active' : '') + '" data-lb-act="sqCourse" data-v="">المجموع الكلي (Overall)</button>' +
        offs.map((o) => (
          '<button type="button" class="lb-scope-pill' + (state.squadCourseOfferingId === o.id ? ' active' : '') + '" data-lb-act="sqCourse" data-v="' + esc(o.id) + '"><bdi>' + esc(o.title) + '</bdi></button>'
        )).join('') + '</nav>';

      const invitePanel = '<div class="lb-sq-panel">' +
        '<div class="lb-sq-head">' +
        '<div><strong><bdi>' + esc(meta.name) + '</bdi></strong> · <span dir="ltr" class="tabular-nums">' + esc(meta.member_count) + ' / ' + esc(meta.max_members) + '</span> عضو</div>' +
        '<div class="lb-sq-actions">' +
        '<button type="button" class="lb-btn lb-btn-sm lb-btn-danger" data-lb-act="sqLeave" data-v="' + esc(meta.id) + '"' + (state.squadBusy ? ' disabled' : '') + '>مغادرة الجروب</button>' +
        (isOwner ? '<button type="button" class="lb-btn lb-btn-sm lb-btn-danger" data-lb-act="sqDelete" data-v="' + esc(meta.id) + '"' + (state.squadBusy ? ' disabled' : '') + '>حذف الجروب</button>' : '') +
        '</div></div>' +
        '<div class="lb-sq-invite-grid">' +
        '<div class="lb-sq-code-box">' +
        '<small>كود الدعوة: <strong dir="ltr" class="tabular-nums">' + esc(meta.invite_code) + '</strong></small>' +
        '<div class="lb-sq-actions">' +
        '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="sqCopyLink" data-v="' + esc(meta.invite_code) + '">نسخ رابط الدعوة</button>' +
        '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="sqCopyCode" data-v="' + esc(meta.invite_code) + '">نسخ الكود</button>' +
        (isOwner ? '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="sqRegenCode" data-v="' + esc(meta.id) + '">تجديد الكود</button>' : '') +
        (isOwner ? '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="sqToggleInvEnabled" data-v="' + esc(meta.id) + '" data-en="' + (meta.invite_enabled ? '0' : '1') + '">' + (meta.invite_enabled ? 'إيقاف الانضمام بالكود' : 'تفعيل الانضمام بالكود') + '</button>' : '') +
        '</div></div>' +
        '<div class="lb-sq-id-box">' +
        '<small>دعوة صديق بالـ ID (عمياء لحماية الخصوصية)</small>' +
        '<div class="lb-bind-form">' +
        '<input type="text" class="lb-search" dir="ltr" data-lb-sq-invite-id="1" maxlength="32" value="' + esc(state.squadInviteIdDraft) + '" placeholder="الرقم الجامعي" aria-label="دعوة صديق بالرقم الجامعي" />' +
        '<button type="button" class="lb-btn lb-btn-sm lb-btn-primary" data-lb-act="sqSendInviteId" data-v="' + esc(meta.id) + '"' + (state.squadBusy ? ' disabled' : '') + '>إرسال دعوة</button>' +
        '</div></div>' +
        '</div></div>';

      const rows = Array.isArray(lb.rows) ? lb.rows : [];
      const nSquad = Number(lb.squad_ranked_count || 0);
      const isCourse = lb.mode === 'course';
      const rowsHtml = '<div class="lb-list" role="list" aria-label="ترتيب أعضاء الجروب">' + rows.map((row) => {
        const isSelf = Boolean(row.is_self);
        const unranked = Boolean(row.is_unranked);
        const dualBadges = unranked
          ? '<span class="lb-muted-chip">غير مرصود في هذه المادة</span>'
          : '<div class="lb-sq-badges">' +
            '<span class="lb-sq-rank-primary"><span dir="ltr" class="tabular-nums">#' + esc(row.squad_rank) + ' / ' + esc(nSquad) + '</span> في الجروب</span>' +
            '<span class="lb-sq-rank-secondary"><span dir="ltr" class="tabular-nums">#' + esc(row.cohort_rank) + ' / ' + esc(row.cohort_total) + '</span> على الدفعة (أعلى من ' + esc(fmtNum(row.cohort_percentile)) + '%)</span>' +
            '</div>';
        const scoreHtml = unranked
          ? '<span class="lb-row-sub">—</span>'
          : (isCourse
            ? '<strong class="lb-row-pct"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.effective_score)) + ' / ' + esc(fmtNum(row.official_coursework_max)) + '</bdi></strong>' +
              (Number(row.overflow_bonus || 0) > 0 ? '<span class="lb-ov-chip"><bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(row.overflow_bonus)) + '</bdi> فائض</span>' : '')
            : '<strong class="lb-row-pct"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.weighted_pct)) + '%</bdi></strong>' +
              '<span class="lb-row-sub"><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(row.sum_effective)) + ' / ' + esc(fmtNum(row.sum_effective_max)) + '</bdi></span>');
        const rmBtn = (isOwner && !isSelf && row.role !== 'owner')
          ? '<button type="button" class="lb-btn lb-btn-sm lb-btn-danger" data-lb-act="sqRemoveMember" data-v="' + esc(meta.id) + '" data-t="' + esc(row.student_identity_id) + '">إزالة</button>'
          : '';
        return '<div class="lb-row-card' + (isSelf ? ' is-self' : '') + (unranked ? ' is-unranked' : '') + '" role="listitem">' +
          '<div class="lb-row-main">' +
          '<span class="lb-rank ' + (unranked ? '' : rankClass(row.squad_rank)) + '"><bdi dir="ltr" class="tabular-nums">' + (unranked ? '—' : ('#' + row.squad_rank)) + '</bdi></span>' +
          '<div class="lb-row-ident">' +
          '<strong><bdi>' + esc(row.display_name) + '</bdi>' + (isSelf ? ' <span class="lb-self-chip">أنت</span>' : '') + (row.role === 'owner' ? ' <span class="lb-split-chip">مشرف</span>' : '') + '</strong>' +
          dualBadges +
          '</div>' +
          '<div class="lb-row-metrics">' + scoreHtml + (unranked ? '' : renderDelta(row.diff_from_cohort_avg)) + '</div>' +
          rmBtn +
          '</div></div>';
      }).join('') + '</div>';

      bodyHtml = invitePanel + coursePills + rowsHtml;
    }

    return topBar + createPanel + joinPanel + invitesPanel + msgBars + pills + bodyHtml;
  }

  function p1RenderHub() {
    const ctx = state.p1Context;
    const viewer = (ctx && ctx.viewer) || {};
    const settings = (ctx && ctx.app_settings) || {};
    const squadsEnabled = settings.squads_enabled !== false || Boolean(viewer.is_super_admin);
    const invCount = Array.isArray(state.squadInvites) && state.squadInvites.length ? state.squadInvites.length : Number(viewer.pending_squad_invites_count || 0);

    const topTabs = '<div class="lb-main-tabs" role="tablist" aria-label="أقسام الليدربورد">' +
      '<button type="button" role="tab" class="lb-main-tab' + (state.mainTab === 'cohort' ? ' active' : '') + '" data-lb-act="setMainTab" data-v="cohort" aria-selected="' + (state.mainTab === 'cohort') + '">ترتيبي على الدفعة</button>' +
      (squadsEnabled
        ? '<button type="button" role="tab" class="lb-main-tab' + (state.mainTab === 'squads' ? ' active' : '') + '" data-lb-act="setMainTab" data-v="squads" aria-selected="' + (state.mainTab === 'squads') + '">جروبات الصحاب' +
          (invCount > 0 ? ' <span class="lb-sq-badge"><bdi dir="ltr" class="tabular-nums">' + esc(invCount) + '</bdi></span>' : '') +
          '</button>'
        : '') +
      '</div>';

    if (state.mainTab === 'squads' && squadsEnabled) {
      return '<div class="lb-wrap">' + topTabs + p1RenderSquadsView() + '</div>';
    }

    const offs = (ctx && Array.isArray(ctx.offerings)) ? ctx.offerings : [];
    const gradedOffs = offs.filter((o) => Number(o.graded_count || 0) > 0);
    const pillOffs = gradedOffs.length ? gradedOffs : offs;
    const activeOff = state.scope !== 'overall' ? p1OfferingByCanonical(state.scope) : null;

    const scopePills = '<nav class="lb-scopes" aria-label="اختيار نطاق الليدربورد">' +
      '<button type="button" class="lb-scope-pill' + (state.scope === 'overall' ? ' active' : '') + '" data-lb-act="setScope" data-v="overall" aria-pressed="' + (state.scope === 'overall') + '">التوتال (Overall)</button>' +
      pillOffs.map((o) => {
        const slug = slugCourse(o.canonical_id || o.course_code);
        return '<button type="button" class="lb-scope-pill' + (state.scope === slug ? ' active' : '') + '" data-lb-act="setScope" data-v="' + esc(slug) + '" aria-pressed="' + (state.scope === slug) + '">' +
          '<bdi>' + esc(o.title) + '</bdi> <span class="lb-cnt"><bdi dir="ltr" class="tabular-nums">' + esc(o.graded_count || 0) + '</bdi></span></button>';
      }).join('') +
      '</nav>';

    const anonActive = Boolean(viewer.is_anonymous);
    const anonDisabled = Boolean(state.anonBusy || !viewer.student_identity_id);
    const togglesRow = '<div class="lb-toggles-row">' +
      '<button type="button" class="lb-toggle-btn' + (state.privacyMode ? ' is-on' : '') + '" data-lb-act="togglePrivacyMode" aria-pressed="' + (state.privacyMode ? 'true' : 'false') + '">وضع الخصوصية (محلي)</button>' +
      '<button type="button" class="lb-toggle-btn' + (anonActive ? ' is-on' : '') + '" data-lb-act="p1ToggleAnon" aria-pressed="' + (anonActive ? 'true' : 'false') + '"' + (anonDisabled ? ' disabled' : '') + '>' +
      (anonActive ? 'الوضع المجهول: مفعّل ✓' : 'الوضع المجهول (إخفاء هويتي)') +
      '</button>' +
      (viewer.university_id ? '<span class="lb-stat-chip"><bdi dir="ltr" class="tabular-nums">ID: ' + esc(viewer.university_id) + '</bdi></span>' : '') +
      '</div>';

    const anonNote = viewer.student_identity_id
      ? '<div class="lb-honest-note">الوضع المجهول يخفي اسمك ورقمك الجامعي فقط — يظل صفّك وترتيبك ظاهرين في الليدربورد.</div>'
      : '';

    const activeData = activeOff ? state.p1CourseData : state.p1OverallData;
    const isRankOnlyMode = Boolean(activeData && activeData.view_scope === 'rank_only');
    const privacyBanner = isRankOnlyMode ? p1RenderPrivacyBanner(squadsEnabled) : '';
    const hideSearch = isRankOnlyMode;
    const toolbar = '<div class="lb-toolbar">' +
      (hideSearch ? '' : '<input type="search" class="lb-search" data-lb-search="1" value="' + esc(state.searchQuery) + '" placeholder="بحث بالاسم أو الرقم الجامعي..." aria-label="بحث في الليدربورد" />') +
      (hideSearch ? '' : '<select class="lb-select" data-lb-pagesize="1" aria-label="عدد الصفوف في الصفحة"><option value="25"' + (state.pageSize === 25 ? ' selected' : '') + '>25 صف</option><option value="50"' + (state.pageSize === 50 ? ' selected' : '') + '>50 صف</option></select>') +
      '<div class="lb-toolbar-actions">' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="copyDeepLink">نسخ الرابط</button>' +
      '<button type="button" class="lb-btn lb-btn-sm" data-lb-act="refresh"' + (state.loading ? ' disabled' : '') + '>' + (state.loading ? 'جاري التحديث...' : 'تحديث') + '</button>' +
      '</div></div>';

    const errBar = state.errorMsg ? '<div class="pg-alert err">' + esc(state.errorMsg) + '</div>' : '';
    let bodyHtml = '';
    if (state.loading && !activeData) {
      bodyHtml = '<div class="lb-empty">جاري تحميل الليدربورد من Supabase...</div>';
    } else if (activeOff) {
      bodyHtml = state.p1CourseData ? p1RenderCourseView(state.p1CourseData) : '<div class="lb-empty">لا توجد بيانات درجات منشورة لهذه المادة بعد.</div>';
    } else {
      bodyHtml = state.p1OverallData ? p1RenderOverallView(state.p1OverallData) : '<div class="lb-empty">لا توجد بيانات ترتيب عام بعد.</div>';
    }

    return '<div class="lb-wrap">' + topTabs + scopePills + privacyBanner + p1RenderBindCard() + togglesRow + anonNote + toolbar + errBar + bodyHtml + '</div>';
  }

  async function p1LoadActiveScope(onUpdate) {
    if (!state.p1Context || !state.p1Context.ok) return;
    const seq = ++state.p1RequestSeq;
    state.loading = true;
    state.errorMsg = '';
    if (onUpdate) onUpdate();
    try {
      const termId = state.p1Context.active_term && state.p1Context.active_term.id;
      const off = state.scope !== 'overall' ? p1OfferingByCanonical(state.scope) : null;
      if (off) {
        const res = await p1Call('getCourse', { offeringId: off.id, viewScope: state.p1ViewScope || null });
        if (seq !== state.p1RequestSeq) return;
        if (res && res.ok) state.p1CourseData = res;
        else state.errorMsg = (res && res.error) || 'تعذر جلب ليدربورد المادة.';
      } else if (termId) {
        const res = await p1Call('getOverall', { termId, viewScope: state.p1ViewScope || null });
        if (seq !== state.p1RequestSeq) return;
        if (res && res.ok) state.p1OverallData = res;
        else state.errorMsg = (res && res.error) || 'تعذر جلب الترتيب العام.';
      }
    } catch {
      if (seq === state.p1RequestSeq) state.errorMsg = 'تعذر الاتصال بـ Supabase.';
    } finally {
      if (seq === state.p1RequestSeq) {
        state.loading = false;
        state.initialized = true;
        if (onUpdate) onUpdate();
      }
    }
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
      const rawJoin = String(sp.get('joinSquad') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const allowedTabs = new Set(['official', 'leaderboard', 'overall', 'tracker', 'squads']);
      const tab = allowedTabs.has(rawTab) ? rawTab : '';
      const course = CANON_ID_RE.test(rawCourse) ? rawCourse : '';
      const joinSquad = /^[A-Z0-9]{6,16}$/.test(rawJoin) ? rawJoin : '';
      if (!tab && !course && !joinSquad) return null;
      return { tab, course, joinSquad };
    } catch {
      return null;
    }
  }

  function applyDeepLink(dl) {
    if (!dl || typeof dl !== 'object') return false;
    if (dl.joinSquad) {
      state.mainTab = 'squads';
      state.squadPendingDeepLinkCode = dl.joinSquad;
      return true;
    }
    if (dl.tab === 'squads') {
      state.mainTab = 'squads';
      return true;
    }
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
    if (state.p1Active && state.p1Context && state.p1Context.ok) {
      return p1RenderHub();
    }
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

    if (hasPhase1Transport()) {
      try {
        const ctx = await p1Call('getContext');
        if (ctx && ctx.ok && ctx.active_term) {
          state.p1Context = ctx;
          state.p1Active = true;
          if (state.scope !== 'overall' && !p1OfferingByCanonical(state.scope)) {
            state.scope = 'overall';
          }
          await p1LoadActiveScope(onUpdate);
          if (state.mainTab === 'squads' || state.squadPendingDeepLinkCode) {
            state.mainTab = 'squads';
            await p1LoadSquadsAll(onUpdate);
          }
          if (manual) notifyToast('تم تحديث الليدربورد من Supabase ✓');
          return;
        }
      } catch {}
    }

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

      if (act === 'setMainTab') {
        state.mainTab = v === 'squads' ? 'squads' : 'cohort';
        state.squadError = '';
        state.squadNotice = '';
        if (state.mainTab === 'squads' && state.p1Active) {
          await p1LoadSquadsAll(triggerRender);
        } else {
          triggerRender();
        }
      } else if (act === 'sqToggleCreate') {
        state.squadShowCreate = !state.squadShowCreate;
        state.squadShowJoin = false;
        state.squadShowInvites = false;
        triggerRender();
      } else if (act === 'sqToggleJoin') {
        state.squadShowJoin = !state.squadShowJoin;
        state.squadShowCreate = false;
        state.squadShowInvites = false;
        state.squadPreview = null;
        triggerRender();
      } else if (act === 'sqCloseJoin') {
        state.squadShowJoin = false;
        state.squadPreview = null;
        triggerRender();
      } else if (act === 'sqToggleInvites') {
        state.squadShowInvites = !state.squadShowInvites;
        state.squadShowCreate = false;
        state.squadShowJoin = false;
        if (state.squadShowInvites) {
          const invRes = await p1Call('squadInvites', {});
          if (invRes && invRes.ok) state.squadInvites = invRes.invites || [];
        }
        triggerRender();
      } else if (act === 'sqRefresh') {
        await p1LoadSquadsAll(triggerRender);
      } else if (act === 'sqCreate') {
        const name = String(state.squadCreateName || '').trim();
        const termId = state.p1Context && state.p1Context.active_term && state.p1Context.active_term.id;
        state.squadBusy = true; state.squadError = ''; state.squadNotice = ''; triggerRender();
        const res = await p1Call('squadCreate', { name, termId });
        state.squadBusy = false;
        if (res && res.ok && res.squad) {
          state.squadCreateName = '';
          state.squadShowCreate = false;
          state.activeSquadId = res.squad.id;
          notifyToast('تم إنشاء الجروب بنجاح ✓');
          await p1LoadSquadsAll(triggerRender);
        } else {
          state.squadError = (res && res.error) || 'تعذر إنشاء الجروب.';
          triggerRender();
        }
      } else if (act === 'sqPreview') {
        const code = String(state.squadJoinCodeDraft || '').trim().toUpperCase();
        state.squadBusy = true; state.squadError = ''; state.squadPreview = null; triggerRender();
        const res = await p1Call('squadPreview', { code });
        state.squadBusy = false;
        if (res && res.ok) state.squadPreview = res;
        else state.squadError = (res && res.error) || 'لا يوجد جروب بهذا الكود.';
        triggerRender();
      } else if (act === 'sqJoinConfirm') {
        const code = String(state.squadJoinCodeDraft || '').trim().toUpperCase();
        state.squadBusy = true; state.squadError = ''; triggerRender();
        const res = await p1Call('squadJoin', { code });
        state.squadBusy = false;
        if (res && res.ok) {
          state.squadShowJoin = false;
          state.squadPreview = null;
          state.squadJoinCodeDraft = '';
          state.activeSquadId = res.squad_id || '';
          notifyToast('تم الانضمام للجروب بنجاح ✓');
          await p1LoadSquadsAll(triggerRender);
        } else {
          state.squadError = (res && res.error) || 'تعذر الانضمام للجروب.';
          triggerRender();
        }
      } else if (act === 'sqRespondInv' && v) {
        const action = el.dataset.a || 'decline';
        state.squadBusy = true; state.squadError = ''; triggerRender();
        const res = await p1Call('squadRespondInvite', { inviteId: v, action });
        state.squadBusy = false;
        if (res && res.ok) {
          if (action === 'accept' && res.squad_id) state.activeSquadId = res.squad_id;
          notifyToast(action === 'accept' ? 'تم قبول الدعوة والانضمام ✓' : (action === 'block' ? 'تم تجاهل هذا الجروب ✓' : 'تم رفض الدعوة ✓'));
          await p1LoadSquadsAll(triggerRender);
        } else {
          state.squadError = (res && res.error) || 'تعذر تنفيذ الإجراء.';
          triggerRender();
        }
      } else if (act === 'sqSelect' && v) {
        state.activeSquadId = v;
        await p1LoadSquadLeaderboard(triggerRender);
      } else if (act === 'sqCourse') {
        state.squadCourseOfferingId = v || '';
        await p1LoadSquadLeaderboard(triggerRender);
      } else if (act === 'sqCopyLink' && v) {
        await copyText(buildSquadInviteUrl(v), 'تم نسخ رابط دعوة الجروب (بدون ID) ✓');
      } else if (act === 'sqCopyCode' && v) {
        await copyText(v, 'تم نسخ كود الدعوة ✓');
      } else if (act === 'sqRegenCode' && v) {
        state.squadBusy = true; triggerRender();
        const res = await p1Call('squadRegenCode', { squadId: v });
        state.squadBusy = false;
        if (res && res.ok) {
          notifyToast('تم تجديد كود الدعوة ✓');
          await p1LoadSquadsAll(triggerRender);
        } else {
          state.squadError = (res && res.error) || 'تعذر تجديد الكود.';
          triggerRender();
        }
      } else if (act === 'sqToggleInvEnabled' && v) {
        const en = el.dataset.en === '1';
        state.squadBusy = true; triggerRender();
        const res = await p1Call('squadToggleInvites', { squadId: v, enabled: en });
        state.squadBusy = false;
        if (res && res.ok) {
          notifyToast(en ? 'تم تفعيل الانضمام عبر الكود ✓' : 'تم إيقاف الانضمام عبر الكود مؤقتاً ✓');
          await p1LoadSquadsAll(triggerRender);
        } else {
          state.squadError = (res && res.error) || 'تعذر تعديل الحالة.';
          triggerRender();
        }
      } else if (act === 'sqSendInviteId' && v) {
        const cleanId = normId(state.squadInviteIdDraft);
        if (!cleanId) {
          state.squadError = 'أدخل الرقم الجامعي.';
          triggerRender();
          return;
        }
        state.squadBusy = true; state.squadError = ''; state.squadNotice = ''; triggerRender();
        const res = await p1Call('squadInviteById', { squadId: v, universityId: cleanId });
        state.squadBusy = false;
        if (res && res.ok) {
          state.squadInviteIdDraft = '';
          state.squadNotice = res.message || 'تم إرسال الدعوة إذا كان الحساب مفعّلاً ومطابقاً للدفعة';
        } else {
          state.squadError = (res && res.error) || 'تعذر إرسال الدعوة.';
        }
        triggerRender();
      } else if (act === 'sqLeave' && v) {
        if (typeof global.confirm === 'function' && !global.confirm('هل تريد مغادرة الجروب؟ ستختفي درجاتك فوراً من الجروب.')) return;
        state.squadBusy = true; triggerRender();
        const res = await p1Call('squadLeave', { squadId: v });
        state.squadBusy = false;
        if (res && res.ok) {
          state.activeSquadId = '';
          state.squadLeaderboard = null;
          notifyToast('تمت مغادرة الجروب بنجاح ✓');
          await p1LoadSquadsAll(triggerRender);
        } else {
          state.squadError = (res && res.error) || 'تعذر مغادرة الجروب.';
          triggerRender();
        }
      } else if (act === 'sqDelete' && v) {
        if (typeof global.confirm === 'function' && !global.confirm('هل تريد حذف الجروب نهائياً لجميع الأعضاء؟')) return;
        state.squadBusy = true; triggerRender();
        const res = await p1Call('squadDelete', { squadId: v });
        state.squadBusy = false;
        if (res && res.ok) {
          state.activeSquadId = '';
          state.squadLeaderboard = null;
          notifyToast('تم حذف الجروب بنجاح ✓');
          await p1LoadSquadsAll(triggerRender);
        } else {
          state.squadError = (res && res.error) || 'تعذر حذف الجروب.';
          triggerRender();
        }
      } else if (act === 'sqRemoveMember' && v) {
        const tid = el.dataset.t || '';
        if (typeof global.confirm === 'function' && !global.confirm('إزالة هذا العضو من الجروب؟')) return;
        state.squadBusy = true; triggerRender();
        const res = await p1Call('squadRemoveMember', { squadId: v, targetIdentityId: tid });
        state.squadBusy = false;
        if (res && res.ok) {
          notifyToast('تمت إزالة العضو ✓');
          await p1LoadSquadsAll(triggerRender);
        } else {
          state.squadError = (res && res.error) || 'تعذر إزالة العضو.';
          triggerRender();
        }
      } else if (act === 'setScope' || act === 'jumpCourse') {
        const nextScope = (!v || v === 'overall') ? 'overall' : slugCourse(v);
        if (nextScope) {
          state.scope = nextScope;
          state.page = 1;
          state.groupFilter = '';
          syncDeepLinkToUrl(nextScope);
          if (state.p1Active) {
            await p1LoadActiveScope(triggerRender);
          } else {
            triggerRender();
          }
        }
      } else if (act === 'p1SetViewScope') {
        state.p1ViewScope = v === 'all' ? 'all' : 'bound';
        state.page = 1;
        await p1LoadActiveScope(triggerRender);
      } else if (act === 'p1CopyCourseSummary' && state.p1CourseData) {
        await copyText(p1BuildShareableSummary(state.p1CourseData), 'تم نسخ ملخص المادة ✓');
      } else if (act === 'p1BindId') {
        const progId = state.p1Context && state.p1Context.active_term && state.p1Context.active_term.program_id;
        const cleanId = normId(state.p1BindDraft);
        if (!cleanId || cleanId.length < 4) {
          state.p1BindError = 'أدخل رقم جامعي صحيح (4 إلى 15 خانة).';
          triggerRender();
          return;
        }
        state.p1BindBusy = true;
        state.p1BindError = '';
        triggerRender();
        try {
          const res = await p1Call('bindId', { programId: progId, universityId: cleanId });
          if (res && res.ok) {
            state.p1BindDraft = '';
            notifyToast('تم ربط رقمك الجامعي بنجاح ✓');
            await refreshFromServer(triggerRender, { manual: false });
          } else if (res && res.code === 'ID_ALREADY_BOUND') {
            state.p1BindError = 'هذا الرقم الجامعي مرتبط بحساب آخر بالفعل — تواصل مع الأدمن لحل التعارض.';
          } else {
            state.p1BindError = (res && res.error) || 'تعذر ربط الرقم الجامعي.';
          }
        } catch {
          state.p1BindError = 'تعذر الاتصال بـ Supabase.';
        } finally {
          state.p1BindBusy = false;
          triggerRender();
        }
      } else if (act === 'p1ToggleAnon') {
        if (!state.p1Context || !state.p1Context.viewer || !state.p1Context.viewer.student_identity_id) {
          notifyToast('اربط رقمك الجامعي أولاً لتفعيل الوضع المجهول.');
          return;
        }
        const nextAnon = !Boolean(state.p1Context.viewer.is_anonymous);
        state.anonBusy = true;
        triggerRender();
        try {
          const res = await p1Call('setAnonymity', { isAnonymous: nextAnon });
          if (res && res.ok) {
            state.p1Context.viewer.is_anonymous = Boolean(res.is_anonymous);
            notifyToast(res.is_anonymous ? 'تم تفعيل الوضع المجهول على السيرفر ✓' : 'تم إلغاء الوضع المجهول ✓');
            await p1LoadActiveScope(triggerRender);
          } else {
            notifyToast((res && res.error) || 'تعذر تحديث الوضع المجهول.');
          }
        } catch {
          notifyToast('تعذر الاتصال بـ Supabase.');
        } finally {
          state.anonBusy = false;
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
      if (t.dataset.lbP1BindInput === '1') {
        state.p1BindDraft = t.value;
        return;
      }
      if (t.dataset.lbSqCreate === '1') { state.squadCreateName = t.value; return; }
      if (t.dataset.lbSqJoin === '1') { state.squadJoinCodeDraft = t.value; return; }
      if (t.dataset.lbSqInviteId === '1') { state.squadInviteIdDraft = t.value; return; }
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
