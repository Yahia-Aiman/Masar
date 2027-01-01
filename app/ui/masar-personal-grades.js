/* Masar Shared Module: Personal Grades Tracker (الدرجات) & Admin Grade-Sheet Uploader
 * Zero dependencies, zero inline event handlers, zero sample data, strict XSS escaping.
 * Byte-identical between app/ui/ and mobile/.
 */
(function (global) {
  'use strict';

  const LS_GRADES_CACHE = 'masar.mygrades.cache.v1';
  const LS_COURSE_CONFIGS = 'masar.courseGradeConfigs.v1';
  const LS_ASSESS_CATS = 'masar.assessmentCategories.v1';
  const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
  const COL_KEY_RE = /^col_\d+$/;
  const CANON_ID_RE = /^[a-z0-9_-]{1,80}$/;
  const MAX_CLIENT_FILE_BYTES = 15 * 1024 * 1024;
  const ALLOWED_PG_INPUTS = new Set([
    'adminCourseId',
    'adminCustomCourse',
    'adminAssessmentOverride',
    'adminMaxOverride',
  ]);
  const ALLOWED_PG_EDIT_NEW = new Set(['id', 'name', 'score']);
  const ALLOWED_PG_EDIT_META = new Set(['courseId', 'courseName', 'assessmentName', 'maxScore']);
  const ARABIC_DIGIT_MAP = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  };

  function toAsciiDigits(raw) {
    return String(raw == null ? '' : raw).replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] || ch);
  }

  function normalizeClientUniversityId(raw) {
    let s = toAsciiDigits(raw).trim();
    if (/^\d+\.0+$/.test(s)) s = s.split('.')[0];
    const cleaned = s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (cleaned.length < 4 || cleaned.length > 15) return '';
    if (cleaned.replace(/\D/g, '').length < 4) return '';
    return cleaned;
  }

  function recomputePreviewStats() {
    if (!state.preview || !Array.isArray(state.preview.rows)) return;
    const cols = Array.isArray(state.preview.assessments) ? state.preview.assessments : [];
    let okCount = 0;
    let blankCount = 0;
    let errorCount = 0;
    const colCounts = {};
    for (const a of cols) {
      colCounts[a.key] = { scored: 0, blank: 0 };
    }
    for (const r of state.preview.rows) {
      const uid = normalizeClientUniversityId(r.studentId);
      const invalidMap = (r.invalidScores && typeof r.invalidScores === 'object') ? r.invalidScores : {};
      const hasInvalid = cols.some((a) => Boolean(invalidMap[a.key]));
      let scoredAny = false;
      for (const a of cols) {
        const val = r.scores ? r.scores[a.key] : null;
        if (val != null && Number.isFinite(Number(val))) {
          scoredAny = true;
          colCounts[a.key].scored += 1;
        } else {
          colCounts[a.key].blank += 1;
        }
      }
      if (!uid) {
        r.status = 'error';
        r.issue = 'رقم جامعي غير صالح';
        errorCount += 1;
      } else if (hasInvalid) {
        r.status = 'error';
        r.issue = 'درجة غير رقمية — صحّحها أو امسحها لتصبح غائب';
        errorCount += 1;
      } else if (!scoredAny) {
        r.status = 'blank';
        r.issue = '';
        blankCount += 1;
      } else {
        r.status = 'ok';
        r.issue = '';
        okCount += 1;
      }
    }
    for (const a of cols) {
      a.scoredCount = colCounts[a.key].scored;
      a.blankCount = colCounts[a.key].blank;
    }
    state.preview.stats = {
      ...(state.preview.stats || {}),
      totalRows: state.preview.rows.length,
      okCount,
      blankCount,
      errorCount,
    };
  }

  function loadLocalCourseConfigs() {
    try {
      if (typeof localStorage === 'undefined') return {};
      const raw = localStorage.getItem(LS_COURSE_CONFIGS);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return sanitizeCourseConfigsMap(parsed);
    } catch {
      return {};
    }
  }

  function saveLocalCourseConfigs(map) {
    try {
      if (typeof localStorage === 'undefined') return;
      const clean = sanitizeCourseConfigsMap(map);
      if (Object.keys(clean).length) localStorage.setItem(LS_COURSE_CONFIGS, JSON.stringify(clean));
      else localStorage.removeItem(LS_COURSE_CONFIGS);
    } catch {}
  }

  function sanitizeCourseConfigsMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [k, v] of Object.entries(raw)) {
      const cid = String(k || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
      if (!cid || !v || typeof v !== 'object') continue;
      const cw = Number(v.officialCourseworkMax);
      const fn = Number(v.officialFinalMax);
      if (Number.isFinite(cw) && cw > 0 && cw <= 1000 && Number.isFinite(fn) && fn >= 0 && fn <= 1000) {
        out[cid] = {
          officialCourseworkMax: Math.round((cw + Number.EPSILON) * 100) / 100,
          officialFinalMax: Math.round((fn + Number.EPSILON) * 100) / 100,
        };
      }
    }
    return out;
  }

  function loadLocalAssessmentCategories() {
    try {
      if (typeof localStorage === 'undefined') return {};
      const raw = localStorage.getItem(LS_ASSESS_CATS);
      return raw ? sanitizeAssessmentCategoriesMap(JSON.parse(raw)) : {};
    } catch {
      return {};
    }
  }

  function saveLocalAssessmentCategories(map) {
    try {
      if (typeof localStorage === 'undefined') return;
      const clean = sanitizeAssessmentCategoriesMap(map);
      if (Object.keys(clean).length) localStorage.setItem(LS_ASSESS_CATS, JSON.stringify(clean));
      else localStorage.removeItem(LS_ASSESS_CATS);
    } catch {}
  }

  function sanitizeAssessmentCategoriesMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [k, v] of Object.entries(raw)) {
      const sid = String(k || '').trim().slice(0, 80);
      const cat = String(v || '').trim().toLowerCase();
      if (sid && (cat === 'coursework' || cat === 'final')) out[sid] = cat;
    }
    return out;
  }

  const state = {
    initialized: false,
    loading: false,
    editingProfile: false,
    showAdmin: false,
    offlineUsed: false,
    statusMsg: '',
    statusKind: '',
    data: null, // latest personal grades response
    // Phase 3 Course Split Editor & CW/Final Bucket state
    openSplitEditorCid: '',
    splitDrafts: {},
    expandedStatsCids: new Set(),
    localCourseConfigs: loadLocalCourseConfigs(),
    localAssessmentCategories: loadLocalAssessmentCategories(),
    dragSheetPayload: '',
    // Admin state — token lives strictly in memory, NEVER persisted!
    adminToken: '',
    adminError: '',
    adminSheets: [],
    adminAnonymousIds: [],
    adminAnonDraft: '',
    adminCourseId: '',
    adminCustomCourse: '',
    adminAssessmentOverride: '',
    adminMaxOverride: '',
    preview: null, // { format, assessments: [{ key, name, maxScore, selected }], rows: [...] }
    previewFilterFlagged: false,
    previewReplaceAll: false,
    editingSheet: null, // { id, courseId, courseName, courseCode, assessmentName, maxScore, rows: [...] }
    editSearch: '',
    editNewId: '',
    editNewName: '',
    editNewScore: '',
    busy: false,
    _onToast: null,
    _onMobileRefresh: null,
  };

  function notifyToast(msg) {
    if (typeof state._onToast === 'function' && msg) {
      try { state._onToast(msg); } catch {}
    }
  }

  function clearAdminSession(errMsg) {
    state.adminToken = '';
    state.adminSheets = [];
    state.adminAnonymousIds = [];
    state.adminAnonDraft = '';
    state.preview = null;
    state.previewFilterFlagged = false;
    state.previewReplaceAll = false;
    state.editingSheet = null;
    state.editSearch = '';
    state.editNewId = '';
    state.editNewName = '';
    state.editNewScore = '';
    state.adminError = errMsg || '';
  }

  function setSyncedData(payload, isOffline) {
    if (payload && typeof payload === 'object') {
      state.data = payload;
      state.offlineUsed = Boolean(isOffline);
      saveOfflineCache(payload);
    }
  }

  function esc(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, (ch) => (
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
    ));
  }

  function safeHexColor(raw) {
    const s = String(raw || '').trim();
    return HEX_COLOR_RE.test(s) ? s : '#6874ee';
  }

  function pctColor(pct) {
    const n = Number(pct) || 0;
    if (n >= 80) return '#59daba';
    if (n >= 65) return '#60a5fa';
    if (n >= 50) return '#fbbf24';
    return '#f87171';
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

  function sanitizeDisplayName(raw, maxLen) {
    const cap = Math.max(1, Number(maxLen) || 80);
    return String(raw || '')
      .replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, cap);
  }

  function clearCache() {
    state.data = null;
    state.editingProfile = false;
    state.statusMsg = '';
    state.statusKind = 'info';
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(LS_GRADES_CACHE);
    } catch {}
  }

  function isDesktopServerMode() {
    return typeof location !== 'undefined' && (location.hostname === '127.0.0.1' || location.hostname === 'localhost') && Boolean(getSessionToken());
  }

  function canEditGradingConfig() {
    return Boolean(isDesktopServerMode() && !global.MASAR_IS_FRIEND_DIST);
  }

  function isUniversityIdLocked(profile) {
    const uid = String((profile && profile.universityId) || '').trim();
    if (!uid) return false;
    if (global.MASAR_IS_MOBILE_ADMIN) return false;
    if (!isDesktopServerMode()) return true;
    return Boolean(global.MASAR_IS_FRIEND_DIST);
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

  function saveOfflineCache(payload) {
    try {
      if (typeof localStorage !== 'undefined' && payload && typeof payload === 'object') {
        localStorage.setItem(LS_GRADES_CACHE, JSON.stringify(payload));
      }
    } catch {}
  }

  function loadOfflineCache() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(LS_GRADES_CACHE);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function renderOnboardingCard(profile, isEdit) {
    const fullName = String((profile && profile.fullName) || '');
    const uid = String((profile && profile.universityId) || '');
    const idLocked = Boolean(isEdit && isUniversityIdLocked(profile));
    return '<section class="pg-onboard-card" aria-label="إدخال الرقم الجامعي">' +
      '<span class="pg-onboard-badge">خصوصية تامة — درجاتك أنت فقط</span>' +
      '<h2>' + (idLocked ? 'تعديل الاسم فقط' : (isEdit ? 'تعديل بياناتك الجامعية' : 'اعرض درجاتك تلقائياً')) + '</h2>' +
      '<p>' + (idLocked
        ? 'الرقم الجامعي مرتبط بحسابك نهائياً ولا يمكن تغييره لحماية خصوصية الطلاب. يمكنك تعديل الاسم فقط، أو التواصل مع الأدمن إذا أردت فك الربط.'
        : (isEdit
          ? 'يمكنك تصحيح الاسم أو الرقم الجامعي في أي وقت. يتم تحديث درجاتك المطابقة فوراً.'
          : 'أدخل اسمك بالكامل ورقمك الجامعي مرة واحدة فقط لعرض درجاتك بشكل خاص وآمن. تنبيه: سيتم ربط هذا الرقم بحسابك نهائياً ولا يمكن تغييره لاحقاً إلا عبر الأدمن — تأكد من كتابة رقمك الصحيح.')) + '</p>' +
      (state.statusMsg ? '<div class="pg-alert ' + esc(state.statusKind) + '">' + esc(state.statusMsg) + '</div>' : '') +
      '<form class="pg-form-grid" data-pg-form="profile">' +
      '<div class="pg-field"><label for="pgFullNameInput">الاسم بالكامل</label>' +
      '<input id="pgFullNameInput" name="fullName" type="text" dir="auto" required maxlength="80" value="' + esc(fullName) + '" placeholder="مثال: أحمد محمد علي" /></div>' +
      '<div class="pg-field"><label for="pgUnivIdInput">الرقم الجامعي (University ID)</label>' +
      '<input id="pgUnivIdInput" name="universityId" type="text" dir="ltr" required maxlength="15" value="' + esc(uid) + '" placeholder="مثال: 2505065"' + (idLocked ? ' readonly disabled aria-readonly="true"' : '') + ' />' +
      (idLocked ? '<small style="color:var(--sub);font-size:.76rem">الرقم الجامعي مقفول ومرتبط بحسابك نهائياً</small>' : '') +
      '</div>' +
      ((!isDesktopServerMode() && !idLocked && !global.MASAR_IS_MOBILE_ADMIN && global.MASAR_REQUIRE_CLAIM_CODE)
        ? '<div class="pg-field"><label for="pgClaimCodeInput">كود التفعيل السري (Claim Code)</label>' +
          '<input id="pgClaimCodeInput" name="claimCode" type="text" dir="ltr" required minlength="6" maxlength="12" autocomplete="one-time-code" placeholder="مثال: A7K9M2P4" />' +
          '<small style="color:var(--sub);font-size:.76rem">احصل على كود التفعيل الخاص بك من الأدمن لحماية رقمك الجامعي</small></div>'
        : '') +
      '<div class="pg-btn-row">' +
      '<button type="submit" class="pg-btn pg-btn-primary"' + (state.busy ? ' disabled' : '') + '>' + (state.busy ? 'جاري الحفظ...' : (idLocked ? 'حفظ الاسم' : (isEdit ? 'حفظ التعديل وعرض درجاتي' : 'ربط وعرض درجاتي'))) + '</button>' +
      (isEdit ? '<button type="button" class="pg-btn" data-pg-act="cancelEditProfile">إلغاء</button>' : '') +
      (isDesktopServerMode() ? '<button type="button" class="pg-btn" data-pg-act="toggleAdmin">رفع شيت درجات (Admin)</button>' : '') +
      '</div></form></section>';
  }

  function fmtNum(val) {
    const eng = global.MasarGradingEngine;
    if (eng && typeof eng.formatScore === 'function') return eng.formatScore(val);
    if (val == null || !Number.isFinite(Number(val))) return '—';
    const r = Math.round((Number(val) + Number.EPSILON) * 100) / 100;
    return String(Object.is(r, -0) ? 0 : r);
  }

  function getRound2(val) {
    const eng = global.MasarGradingEngine;
    if (eng && typeof eng.round2 === 'function') return eng.round2(Number(val));
    const r = Math.round((Number(val) + Number.EPSILON) * 100) / 100;
    return Object.is(r, -0) ? 0 : r;
  }

  function getEffectiveCourseOverrides(activeData) {
    const serverMap = sanitizeCourseConfigsMap(activeData && activeData.courseGradeConfigs);
    if (!canEditGradingConfig()) return serverMap;
    const localMap = sanitizeCourseConfigsMap(state.localCourseConfigs);
    return { ...localMap, ...serverMap };
  }

  function getEffectiveAssessmentCategories(activeData) {
    const serverMap = sanitizeAssessmentCategoriesMap(activeData && activeData.assessmentCategories);
    if (!canEditGradingConfig()) return serverMap;
    const localMap = sanitizeAssessmentCategoriesMap(state.localAssessmentCategories);
    return { ...localMap, ...serverMap };
  }

  function resolveCardAnalytics(card, activeData) {
    const eng = global.MasarGradingEngine;
    const rawCid = card.canonicalCourseId
      || (eng && typeof eng.resolveCanonicalCourseId === 'function'
        ? eng.resolveCanonicalCourseId(card.courseName, card.courseCode, card.courseId)
        : String(card.courseId || card.courseName || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, ''));
    const cid = CANON_ID_RE.test(String(rawCid || '')) ? String(rawCid) : 'course';
    const allAnalytics = (activeData && activeData.courseAnalytics && typeof activeData.courseAnalytics === 'object')
      ? activeData.courseAnalytics
      : {};
    const base = allAnalytics[cid] && typeof allAnalytics[cid] === 'object' ? allAnalytics[cid] : null;
    const baseStats = base && base.stats && typeof base.stats === 'object' ? base.stats : null;
    const baseStudent = base && base.student && typeof base.student === 'object' ? base.student : null;
    const overrides = getEffectiveCourseOverrides(activeData);
    const catsMap = getEffectiveAssessmentCategories(activeData);

    const cfg = (eng && typeof eng.resolveCourseGradeConfig === 'function')
      ? eng.resolveCourseGradeConfig(cid, card.courseName, card.courseCode, overrides)
      : {
        canonicalCourseId: cid,
        displayName: card.courseName,
        courseCode: card.courseCode || '',
        officialCourseworkMax: (overrides[cid] && overrides[cid].officialCourseworkMax) || 60,
        officialFinalMax: (overrides[cid] && overrides[cid].officialFinalMax != null) ? overrides[cid].officialFinalMax : 40,
        configSource: overrides[cid] ? 'user_override' : 'default_fallback',
      };

    let cwMax = Number(cfg.officialCourseworkMax) || 60;
    let fnMax = Number(cfg.officialFinalMax) >= 0 ? Number(cfg.officialFinalMax) : 40;
    const hasOverride = Boolean(overrides[cid]);
    const isDefaultSplit = cfg.configSource === 'default_fallback';

    // Partition assessments into coursework vs final buckets (interactive drag/move!)
    const hasGrades = Boolean(card.hasPublishedGrades && Array.isArray(card.assessments) && card.assessments.length);
    const cwAssessments = [];
    const fnAssessments = [];
    let cwEarned = 0;
    let cwSheetMax = 0;
    let fnEarned = 0;
    let fnSheetMax = 0;
    let hasScoredCw = false;
    let hasScoredFn = false;
    for (const a of (Array.isArray(card.assessments) ? card.assessments : [])) {
      const shId = String(a.sheetId || '').trim();
      const cat = (shId && catsMap[shId] === 'final') ? 'final' : 'coursework';
      const ms = Number(a.maxScore) > 0 ? Number(a.maxScore) : 0;
      const scored = !(a.absent || a.score == null) && Number.isFinite(Number(a.score));
      if (cat === 'final') {
        fnAssessments.push(a);
        fnSheetMax += ms;
        if (scored) { fnEarned += Number(a.score); hasScoredFn = true; }
      } else {
        cwAssessments.push(a);
        cwSheetMax += ms;
        if (scored) { cwEarned += Number(a.score); hasScoredCw = true; }
      }
    }

    // Auto-cap below 60 when no explicit override exists and coursework sheets total < 60 (e.g., 50-mark Technical Writing)
    if (isDefaultSplit && !hasOverride && cwSheetMax > 0 && cwSheetMax < 60) {
      cwMax = getRound2(cwSheetMax);
      fnMax = getRound2(Math.max(0, 100 - cwMax));
    }
    const customTotal = getRound2(cwMax + fnMax);
    const customTotalNote = customTotal !== 100 ? ('مجموع مخصّص: ' + fmtNum(customTotal)) : '';

    let rawScore = null;
    if (fnAssessments.length) {
      rawScore = hasScoredCw ? getRound2(cwEarned) : null;
    } else if (baseStudent && baseStudent.rawScore != null && Number.isFinite(Number(baseStudent.rawScore))) {
      rawScore = Number(baseStudent.rawScore);
    } else if (hasScoredCw) {
      rawScore = getRound2(cwEarned);
    }
    const finalScore = fnAssessments.length
      ? (hasScoredFn ? getRound2(fnEarned) : null)
      : ((baseStudent && baseStudent.finalScore != null && Number.isFinite(Number(baseStudent.finalScore)))
        ? Number(baseStudent.finalScore)
        : null);

    const dec = (eng && typeof eng.decomposeCourseworkScore === 'function')
      ? eng.decomposeCourseworkScore({
        effectiveMax: cwMax,
        officialFinalMax: fnMax,
        rawScore,
        finalScore,
      })
      : {
        rawScore,
        effectiveScore: rawScore != null ? Math.min(rawScore, cwMax) : null,
        overflowBonus: rawScore != null ? Math.max(0, getRound2(rawScore - cwMax)) : 0,
        finalScore,
        officialFinalScore: finalScore != null ? Math.min(finalScore, fnMax) : null,
        totalOfficialCourseScore: null,
        totalOfficialCourseMax: customTotal,
        warnings: [],
      };

    const warnings = [];
    const pushWarn = (w) => {
      const s = String(w || '').trim();
      if (s && !warnings.includes(s) && warnings.length < 8) warnings.push(s);
    };
    for (const w of ((baseStudent && baseStudent.warnings) || [])) pushWarn(w);
    for (const w of (dec.warnings || [])) pushWarn(w);

    const statsCwMatches = Boolean(
      baseStats
      && baseStats.config
      && Math.abs(Number(baseStats.config.officialCourseworkMax) - cwMax) < 0.001
    );
    let deltaFromAvg = null;
    if (baseStats && baseStats.effectiveAvg != null && dec.effectiveScore != null && statsCwMatches) {
      deltaFromAvg = getRound2(Number(dec.effectiveScore) - Number(baseStats.effectiveAvg));
    } else if (baseStudent && baseStudent.deltaFromEffectiveAvg != null && statsCwMatches) {
      deltaFromAvg = Number(baseStudent.deltaFromEffectiveAvg);
    }

    const effPct = (dec.effectiveScore != null && cwMax > 0)
      ? Math.round((((Number(dec.effectiveScore) / cwMax) * 100) + Number.EPSILON) * 10) / 10
      : 0;

    return {
      cid,
      cfg,
      cwMax,
      fnMax,
      customTotal,
      customTotalNote,
      isDefaultSplit,
      hasOverride,
      hasGrades,
      rawScore,
      effectiveScore: dec.effectiveScore,
      overflowBonus: Number(dec.overflowBonus || 0),
      effectivePct: effPct,
      finalScore: dec.finalScore,
      officialFinalScore: dec.officialFinalScore,
      totalOfficialCourseScore: dec.totalOfficialCourseScore,
      deltaFromAvg,
      stats: baseStats,
      statsCwMatches,
      warnings,
      cwAssessments,
      fnAssessments,
      cwEarned: getRound2(cwEarned),
      cwSheetMax: getRound2(cwSheetMax),
      fnEarned: getRound2(fnEarned),
      fnSheetMax: getRound2(fnSheetMax),
    };
  }

  function renderSplitEditor(an) {
    if (state.openSplitEditorCid !== an.cid) return '';
    const draft = state.splitDrafts[an.cid] || {
      cw: fmtNum(an.cwMax),
      fn: fmtNum(an.fnMax),
      err: '',
    };
    const dCw = Number(toAsciiDigits(draft.cw));
    const dFn = Number(toAsciiDigits(draft.fn));
    const dSumValid = Number.isFinite(dCw) && dCw > 0 && Number.isFinite(dFn) && dFn >= 0;
    const dSum = dSumValid ? getRound2(dCw + dFn) : null;
    const isDesktop = isDesktopServerMode();
    const sliderMax = dSum !== null && dSum > 0 && dSum <= 100 ? 100 : (dSum || 100);
    const sliderVal = dSumValid ? Math.min(sliderMax, Math.max(0, dCw)) : 60;
    return '<div class="pg-split-editor" role="region" aria-label="تعديل تقسيمة الدرجات">' +
      '<div class="pg-split-presets">' +
      '<span class="pg-split-presets-lbl">تقسيمة سريعة:</span>' +
      '<button type="button" class="pg-chip-btn" data-pg-act="applySplitPreset" data-v="' + esc(an.cid) + '|60|40"><bdi dir="ltr" class="tabular-nums">60 / 40</bdi></button>' +
      '<button type="button" class="pg-chip-btn" data-pg-act="applySplitPreset" data-v="' + esc(an.cid) + '|50|50"><bdi dir="ltr" class="tabular-nums">50 / 50</bdi></button>' +
      '<button type="button" class="pg-chip-btn" data-pg-act="applySplitPreset" data-v="' + esc(an.cid) + '|65|35"><bdi dir="ltr" class="tabular-nums">65 / 35</bdi></button>' +
      '<button type="button" class="pg-chip-btn" data-pg-act="applySplitPreset" data-v="' + esc(an.cid) + '|50|0"><bdi dir="ltr" class="tabular-nums">50 / 0</bdi> (بدون فاينال)</button>' +
      '<button type="button" class="pg-chip-btn" data-pg-act="autoSplitFromSheets" data-v="' + esc(an.cid) + '">حساب تلقائي من الشيتات</button>' +
      '</div>' +
      '<div class="pg-split-slider-wrap">' +
      '<small>اسحب لضبط أعمال السنة / الفاينال:</small>' +
      '<input type="range" class="pg-split-slider" min="5" max="' + esc(sliderMax) + '" step="5" data-pg-split-slider="' + esc(an.cid) + '|' + esc(sliderMax) + '" value="' + esc(sliderVal) + '" aria-label="شريط تقسيمة أعمال السنة والفاينال" />' +
      '</div>' +
      '<div class="pg-split-inputs">' +
      '<label class="pg-split-field"><span>أعمال السنة / الميد (CW)</span>' +
      '<input type="number" step="0.5" min="0.5" max="1000" dir="ltr" class="tabular-nums" data-pg-split-cw="' + esc(an.cid) + '" value="' + esc(draft.cw) + '" /></label>' +
      '<label class="pg-split-field"><span>الفاينال (Final)</span>' +
      '<input type="number" step="0.5" min="0" max="1000" dir="ltr" class="tabular-nums" data-pg-split-fn="' + esc(an.cid) + '" value="' + esc(draft.fn) + '" /></label>' +
      '</div>' +
      (dSum !== null && dSum !== 100
        ? '<div class="pg-split-note">مجموع مخصّص: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(dSum)) + '</bdi> (يُحفظ عادي بدون منع)</div>'
        : '') +
      (draft.err ? '<div class="pg-alert err" style="padding:7px 10px;font-size:.78rem">' + esc(draft.err) + '</div>' : '') +
      '<div class="pg-split-actions">' +
      '<button type="button" class="pg-btn pg-btn-primary pg-btn-sm" data-pg-act="saveSplitConfig" data-v="' + esc(an.cid) + '">حفظ التقسيمة</button>' +
      (an.hasOverride ? '<button type="button" class="pg-btn pg-btn-sm" data-pg-act="resetCourseSplit" data-v="' + esc(an.cid) + '">إعادة ضبط</button>' : '') +
      '<button type="button" class="pg-btn pg-btn-sm" data-pg-act="closeSplitEditor">إغلاق</button>' +
      '</div>' +
      '<div class="pg-split-persist">' + (isDesktop ? 'محفوظ في مسار على هذا الجهاز — اسحب أي تقييم بين الميد والفاينال لإعادة الحساب تلقائياً' : 'محفوظ محلياً على هذا الجهاز') + '</div>' +
      '</div>';
  }

  function renderDeltaChip(delta) {
    if (delta == null || !Number.isFinite(Number(delta))) return '<span class="pg-delta is-flat"><bdi dir="ltr" class="tabular-nums">—</bdi></span>';
    const d = getRound2(delta);
    if (d > 0) {
      return '<span class="pg-delta is-up"><span aria-hidden="true">▲</span> <bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(d)) + '</bdi></span>';
    }
    if (d < 0) {
      return '<span class="pg-delta is-down"><span aria-hidden="true">▼</span> <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(d)) + '</bdi></span>';
    }
    return '<span class="pg-delta is-flat"><span aria-hidden="true">●</span> <bdi dir="ltr" class="tabular-nums">0</bdi></span>';
  }

  function renderCourseStatsAndHistogram(an) {
    const st = an.stats;
    if (!st || !Number(st.cohortSize)) return '';
    const cohortN = Number(st.cohortSize) || 0;
    const anonN = Number(st.anonymousCount) || 0;
    const rawMax = st.rawMax;
    const rawMin = st.rawMin;
    const effAvg = st.effectiveAvg;
    const rawAvg = st.rawAvg;
    const effMed = st.effectiveMedian;
    const q1 = st.q1;
    const q3 = st.q3;
    const overMaxAmt = (rawMax != null && Number(rawMax) > an.cwMax) ? getRound2(Number(rawMax) - an.cwMax) : 0;

    const avgTitle = (rawAvg != null && effAvg != null && Math.abs(Number(rawAvg) - Number(effAvg)) > 0.009)
      ? 'المتوسط الأصلي قبل السقف: ' + fmtNum(rawAvg)
      : '';

    const chips = [
      '<span class="pg-stat-chip"><bdi dir="ltr" class="tabular-nums">' + esc(cohortN) + '</bdi> طالب</span>',
    ];
    if (anonN > 0) {
      chips.push('<span class="pg-stat-chip is-muted"><bdi dir="ltr" class="tabular-nums">' + esc(anonN) + '</bdi> مجهول</span>');
    }
    if (st.partialGrading) {
      chips.push('<span class="pg-stat-chip is-warn"><span aria-hidden="true">⚠</span> رصد جزئي</span>');
    }
    if (an.warnings.length) {
      chips.push('<span class="pg-stat-chip is-warn" title="' + esc(an.warnings.join(' | ')) + '"><span aria-hidden="true">⚠</span> ' + esc(an.warnings.length) + ' تنبيه بيانات</span>');
    }

    const metricsHtml = '<div class="pg-stats-grid">' +
      '<div class="pg-stat-tile"><small>الأعلى</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(rawMax)) + '</bdi></strong>' +
      (overMaxAmt > 0 ? '<span class="pg-stat-sub">سقف: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(an.cwMax)) + '</bdi> | <bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(overMaxAmt)) + '</bdi> لا يُرحّل</span>' : '') +
      '</div>' +
      '<div class="pg-stat-tile"><small>الأدنى</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(rawMin)) + '</bdi></strong></div>' +
      '<div class="pg-stat-tile"' + (avgTitle ? ' title="' + esc(avgTitle) + '"' : '') + '><small>المتوسط</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(effAvg)) + '</bdi></strong></div>' +
      '<div class="pg-stat-tile"><small>الوسيط</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(effMed)) + '</bdi></strong>' +
      ((q1 != null && q3 != null) ? '<span class="pg-stat-sub"><bdi dir="ltr" class="tabular-nums">Q1 ' + esc(fmtNum(q1)) + ' · Q3 ' + esc(fmtNum(q3)) + '</bdi></span>' : '') +
      '</div>' +
      '<div class="pg-stat-tile"><small>عن المتوسط</small><strong>' + renderDeltaChip(an.deltaFromAvg) + '</strong></div>' +
      '</div>';

    let histHtml = '';
    const bins = Array.isArray(st.histogram) ? st.histogram : [];
    if (bins.length) {
      const maxCount = bins.reduce((m, b) => Math.max(m, Number(b.count) || 0), 1);
      const stuRaw = an.rawScore;
      const barsHtml = bins.map((b) => {
        const cnt = Number(b.count) || 0;
        const hPct = cnt > 0 ? Math.max(10, Math.round((cnt / maxCount) * 100)) : 4;
        const isOverflow = Boolean(b.isOverflow || b.isOverflowBin);
        let isMine = false;
        if (stuRaw != null && Number.isFinite(Number(stuRaw))) {
          if (isOverflow) {
            isMine = Number(stuRaw) > an.cwMax;
          } else {
            const mn = Number(b.min);
            const mx = Number(b.max);
            isMine = Number(stuRaw) <= an.cwMax && Number(stuRaw) >= mn && Number(stuRaw) <= mx;
          }
        }
        const lbl = isOverflow ? ('>' + fmtNum(an.cwMax)) : String(b.label || '');
        const cls = 'pg-hist-col' + (isOverflow ? ' is-overflow' : '') + (isMine ? ' is-mine' : '');
        const ariaTxt = (isOverflow ? ('فائض أعلى من ' + fmtNum(an.cwMax)) : ('نطاق ' + lbl)) + ': ' + cnt + ' طالب' + (isMine ? ' (نطاقك)' : '');
        return '<div class="' + cls + '" role="listitem" aria-label="' + esc(ariaTxt) + '" title="' + esc(ariaTxt) + '">' +
          '<span class="pg-hist-cnt"><bdi dir="ltr" class="tabular-nums">' + esc(cnt) + '</bdi></span>' +
          '<div class="pg-hist-track"><div class="pg-hist-bar" style="height:' + hPct + '%"></div></div>' +
          '<span class="pg-hist-lbl"><bdi dir="ltr" class="tabular-nums">' + esc(lbl) + '</bdi></span>' +
          '</div>';
      }).join('');
      histHtml = '<div class="pg-hist-wrap">' +
        '<div class="pg-hist-head"><span>توزيع الدرجات</span>' +
        (stuRaw != null ? '<span class="pg-hist-legend">● نطاقك مظلّل</span>' : '') +
        '</div>' +
        '<div class="pg-hist-bars" role="list" aria-label="مدرج توزيع الدرجات">' + barsHtml + '</div>' +
        '</div>';
    }

    const recalcNote = (!an.statsCwMatches)
      ? '<div class="pg-split-note">تم تحديث السقف محلياً لحساب درجتك فوراً — الإحصائيات والمدرج أعلاه لآخر تقسيمة متزامنة.</div>'
      : '';

    const warnPills = an.warnings.length
      ? '<div class="pg-warn-list">' + an.warnings.slice(0, 3).map((w) => (
        '<span class="pg-warn-pill"><span aria-hidden="true">⚠</span> ' + esc(w) + '</span>'
      )).join('') + '</div>'
      : '';

    const clarifyNote = '<div class="pg-clarify-note">ملاحظة: الترتيب داخل المادة يعتمد على الدرجة الأصلية (شاملة الفائض) لفضّ التعادل، بينما الدرجة الرسمية والمتوسط والفرق والترتيب العام تظل مسقّفة عند أعمال السنة بدون ترحيل للفاينال.</div>';

    const copyBtn = '<div class="pg-card-footer">' +
      '<button type="button" class="pg-btn pg-btn-sm" data-pg-act="copyCourseSummary" data-v="' + esc(an.cid) + '">نسخ الملخص</button>' +
      '</div>';

    const isExpanded = state.expandedStatsCids.has(an.cid);
    const toggleBtn = '<button type="button" class="pg-stats-toggle' + (isExpanded ? ' is-open' : '') + '" data-pg-act="toggleCourseStats" data-v="' + esc(an.cid) + '" aria-expanded="' + (isExpanded ? 'true' : 'false') + '">' +
      '<span>' + (isExpanded ? 'إخفاء إحصائيات الدفعة والمدرج ▴' : 'عرض إحصائيات الدفعة والمدرج ▾') + '</span>' +
      '<span class="pg-stats-toggle-meta"><bdi dir="ltr" class="tabular-nums">' + esc(cohortN) + '</bdi> طالب' +
      (effAvg != null ? ' · متوسط <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(effAvg)) + '</bdi>' : '') +
      '</span></button>';

    if (!isExpanded) {
      return toggleBtn;
    }

    return toggleBtn + '<div class="pg-stats-card">' +
      '<div class="pg-stats-chips">' + chips.join('') + '</div>' +
      recalcNote +
      metricsHtml +
      histHtml +
      warnPills +
      clarifyNote +
      copyBtn +
      '</div>';
  }

  function renderCourseCard(card, activeData) {
    const clr = safeHexColor(card.color);
    const an = resolveCardAnalytics(card, activeData);
    const hasGrades = an.hasGrades;
    const pct = an.effectivePct;
    const barClr = pctColor(pct);
    const splitLabel = fmtNum(an.cwMax) + ' / ' + fmtNum(an.fnMax);
    const editable = canEditGradingConfig();
    const isEditorOpen = editable && state.openSplitEditorCid === an.cid;

    const splitBadges = '<div class="pg-split-row">' +
      (editable
        ? '<button type="button" class="pg-split-badge' + (isEditorOpen ? ' is-open' : '') + '" data-pg-act="toggleSplitEditor" data-v="' + esc(an.cid) + '" aria-expanded="' + (isEditorOpen ? 'true' : 'false') + '" title="اضغط لتعديل تقسيمة أعمال السنة / الفاينال">' +
          '<bdi dir="ltr" class="tabular-nums">' + esc(splitLabel) + '</bdi> <span aria-hidden="true">✎</span></button>'
        : '<span class="pg-split-badge is-readonly" title="التقسيمة الرسمية الموحّدة من الإدارة"><bdi dir="ltr" class="tabular-nums">' + esc(splitLabel) + '</bdi></span>') +
      (editable && an.isDefaultSplit ? '<span class="pg-default-split-chip">تقسيمة افتراضية — راجعها</span>' : '') +
      (an.customTotalNote ? '<span class="pg-custom-total-chip"><bdi dir="ltr" class="tabular-nums">' + esc(an.customTotalNote) + '</bdi></span>' : '') +
      '</div>';

    const headHtml = '<div class="pg-cc-head">' +
      '<div class="pg-cc-title-wrap"><h3><bdi>' + esc(card.courseName) + '</bdi></h3>' +
      (card.courseCode ? '<span class="pg-cc-code"><bdi>' + esc(card.courseCode) + '</bdi></span>' : '') +
      splitBadges +
      '</div>' +
      (hasGrades && an.effectiveScore != null && an.cwMax > 0
        ? '<div class="pg-cc-total" style="--bar-clr:' + barClr + '"><strong><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(an.effectiveScore)) + ' / ' + esc(fmtNum(an.cwMax)) + '</bdi></strong><span><bdi dir="ltr" class="tabular-nums">' + esc(pct) + '%</bdi></span></div>'
        : '') +
      '</div>';

    const editorHtml = editable ? renderSplitEditor(an) : '';

    if (!hasGrades) {
      return '<article class="pg-course-card" style="--cc:' + clr + '">' + headHtml + editorHtml +
        '<div class="pg-pending-note">لم تُنشر درجات لك في هذه المادة بعد — ستظهر تلقائياً هنا فور رفع الأدمن للشيت.</div>' +
        renderCourseStatsAndHistogram(an) +
        '</article>';
    }

    const overflowHtml = an.overflowBonus > 0
      ? '<div class="pg-overflow-note"><span aria-hidden="true">⚠</span> الأصلية: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(an.rawScore)) + '</bdi> | <bdi dir="ltr" class="tabular-nums">+' + esc(fmtNum(an.overflowBonus)) + '</bdi> فائض (لا يُرحّل للفاينال)</div>'
      : '';

    const renderAssessmentRow = (a, currentBucket) => {
      const shId = String(a.sheetId || '').trim();
      const targetBucket = currentBucket === 'final' ? 'coursework' : 'final';
      const moveLabel = currentBucket === 'final' ? '↑ للميد' : '↓ للفاينال';
      const moveBtn = (editable && shId)
        ? '<button type="button" class="pg-move-btn" data-pg-act="moveAssessmentBucket" data-v="' + esc(shId) + '|' + esc(an.cid) + '|' + targetBucket + '" title="انقل بين أعمال السنة والفاينال (أو اسحب الصف)">' + moveLabel + '</button>'
        : '';
      const dragAttrs = (editable && shId) ? (' draggable="true" data-pg-drag-sheet="' + esc(shId) + '|' + esc(an.cid) + '"') : '';
      const gripHtml = editable ? '<span class="pg-drag-grip" aria-hidden="true">⋮⋮</span> ' : '';
      if (a.absent || a.score == null) {
        return '<div class="pg-assess-row"' + dragAttrs + '><span class="pg-assess-name">' + gripHtml + '<bdi>' + esc(a.name) + '</bdi></span>' +
          '<span class="pg-assess-right"><span class="pg-absent-pill">غائب / لم تُرصد</span>' + moveBtn + '</span></div>';
      }
      const aPct = Number(a.percentage || 0);
      const aClr = pctColor(aPct);
      return '<div class="pg-assess-row"' + dragAttrs + '><span class="pg-assess-name">' + gripHtml + '<bdi>' + esc(a.name) + '</bdi></span>' +
        '<span class="pg-assess-right"><span class="pg-assess-score" style="--bar-clr:' + aClr + '">' +
        '<bdi dir="ltr" class="tabular-nums">' + esc(a.score) + ' / ' + esc(a.maxScore) + '</bdi>' +
        '<span class="pg-pct-pill"><bdi dir="ltr" class="tabular-nums">' + esc(aPct) + '%</bdi></span></span>' + moveBtn + '</span></div>';
    };

    const cwBucketHtml = '<div class="pg-bucket-zone"' + (editable ? ' data-pg-drop-bucket="' + esc(an.cid) + '|coursework"' : '') + '>' +
      '<div class="pg-bucket-head"><span>أعمال السنة / الميد</span><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(an.cwEarned)) + ' / ' + esc(fmtNum(an.cwSheetMax)) + '</bdi></div>' +
      '<div class="pg-assess-list">' + (an.cwAssessments.length
        ? an.cwAssessments.map((a) => renderAssessmentRow(a, 'coursework')).join('')
        : (editable ? '<div class="pg-bucket-empty">اسحب تقييمات هنا لأعمال السنة</div>' : '')) + '</div></div>';

    const showFinalBucket = an.fnMax > 0 || an.fnAssessments.length > 0 || isEditorOpen;
    const finalHtml = !showFinalBucket
      ? '<div class="pg-final-row"><span class="pg-no-final-chip">بدون فاينال (تقسيمة <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(an.cwMax)) + ' / 0</bdi>)</span></div>'
      : '<div class="pg-bucket-zone is-final"' + (editable ? ' data-pg-drop-bucket="' + esc(an.cid) + '|final"' : '') + '>' +
        '<div class="pg-bucket-head"><span>الفاينال</span>' +
        (an.finalScore === null
          ? '<span class="pg-final-pending">قيد الرصد</span>'
          : '<bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(an.officialFinalScore)) + ' / ' + esc(fmtNum(an.fnMax || an.fnSheetMax)) + '</bdi>') +
        '</div>' +
        (an.fnAssessments.length
          ? '<div class="pg-assess-list">' + an.fnAssessments.map((a) => renderAssessmentRow(a, 'final')).join('') + '</div>'
          : (isEditorOpen ? '<div class="pg-bucket-empty">اسحب شيت الفاينال هنا عند صدوره</div>' : '')) +
        '</div>';

    const barHtml = an.cwMax > 0
      ? '<div class="pg-progress-track" role="progressbar" aria-valuenow="' + esc(pct) + '" aria-valuemin="0" aria-valuemax="100">' +
        '<div class="pg-progress-fill" style="width:' + Math.max(2, Math.min(100, pct)) + '%;--bar-clr:' + barClr + '"></div></div>'
      : '';

    return '<article class="pg-course-card" style="--cc:' + clr + '">' +
      headHtml + editorHtml + overflowHtml + barHtml + cwBucketHtml + finalHtml +
      renderCourseStatsAndHistogram(an) +
      '</article>';
  }

  function renderAdminPanel(courses) {
    if (!state.adminToken) {
      return '<section class="pg-admin-card" aria-label="دخول الأدمن لرفع الدرجات">' +
        '<div class="between"><strong>لوحة رفع شيتات الدرجات (Admin)</strong>' +
        '<button type="button" class="pg-btn" data-pg-act="toggleAdmin">رجوع لدرجاتي</button></div>' +
        '<p style="margin:0;color:var(--sub);font-size:.84rem">أدخل كلمة مرور الأدمن لرفع ملفات PDF أو Excel أو CSV. لا يُحفظ الملف الكامل للطلاب أبداً.</p>' +
        (state.adminError ? '<div class="pg-alert err">' + esc(state.adminError) + '</div>' : '') +
        '<form class="pg-btn-row" data-pg-form="adminLogin">' +
        '<input type="text" name="username" autocomplete="username" placeholder="اسم مستخدم الأدمن (إن وُجد)" style="flex:1;min-width:160px;height:38px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(11,12,18,.88);color:var(--text);" />' +
        '<input type="password" name="passcode" required autocomplete="current-password" placeholder="كلمة مرور الأدمن" style="flex:1;min-width:180px;height:38px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(11,12,18,.88);color:var(--text);" />' +
        '<button type="submit" class="pg-btn pg-btn-primary"' + (state.busy ? ' disabled' : '') + '>فتح لوحة الأدمن</button>' +
        '</form></section>';
    }

    const courseOpts = (courses || []).map((c) => (
      '<option value="' + esc(c.id) + '"' + (c.id === state.adminCourseId ? ' selected' : '') + '>' + esc(c.name) + '</option>'
    )).join('');

    let previewHtml = '';
    if (state.preview && Array.isArray(state.preview.assessments) && state.preview.assessments.length) {
      const pv = state.preview;
      const shownRows = pv.rows.filter((r) => !state.previewFilterFlagged || r.status === 'error' || r.status === 'warning');
      const colCfgHtml = pv.assessments.map((a, idx) => (
        '<div class="pg-col-cfg">' +
        '<input type="checkbox" data-pg-col-toggle="' + idx + '"' + (a.selected ? ' checked' : '') + ' />' +
        '<input type="text" data-pg-col-name="' + idx + '" value="' + esc(a.name) + '" placeholder="اسم التقييم" />' +
        '<input type="number" step="0.5" min="0.5" max="1000" data-pg-col-max="' + idx + '" value="' + esc(a.maxScore === '' ? '' : (a.maxScore != null ? a.maxScore : 10)) + '" placeholder="العظمى" />' +
        '<span style="font-size:.76rem;color:var(--sub)">' + (Number(a.scoredCount) || 0) + ' مرصود · ' + (Number(a.blankCount) || 0) + ' فارغ</span>' +
        '</div>'
      )).join('');

      const thAssess = pv.assessments.map((a) => '<th><bdi>' + esc(a.name) + '</bdi> (' + esc(a.maxScore != null && a.maxScore !== '' ? a.maxScore : '?') + ')</th>').join('');
      const trRows = shownRows.slice(0, 250).map((r) => {
        const rn = Number(r.rowNum) || 0;
        const cls = r.status === 'error' ? 'is-error' : (r.status === 'warning' ? 'is-warning' : '');
        const scoreCells = pv.assessments.map((a) => {
          const invText = r.invalidScores && Object.prototype.hasOwnProperty.call(r.invalidScores, a.key) ? r.invalidScores[a.key] : null;
          const val = invText != null ? invText : (r.scores ? r.scores[a.key] : null);
          return '<td><input type="text" style="width:68px" data-pg-row-score="' + rn + '|' + esc(a.key) + '" value="' + esc(val == null ? '' : val) + '" placeholder="غائب" /></td>';
        }).join('');
        return '<tr class="' + cls + '">' +
          '<td><input type="text" style="width:105px" dir="ltr" data-pg-row-id="' + rn + '" value="' + esc(r.studentId) + '" /></td>' +
          '<td><input type="text" style="width:170px" dir="auto" data-pg-row-name="' + rn + '" value="' + esc(r.studentName) + '" /></td>' +
          scoreCells +
          '<td style="color:' + (r.status === 'error' ? '#fca5a5' : (r.status === 'warning' ? '#fcd34d' : '#8bf0d0')) + '">' + esc(r.issue || (r.status === 'blank' ? 'فارغ' : '✓')) + '</td>' +
          '<td><button type="button" class="pg-btn pg-btn-danger" style="height:26px;padding:0 8px;font-size:.72rem" data-pg-act="delPreviewRow" data-v="' + rn + '">حذف</button></td>' +
          '</tr>';
      }).join('');
      const truncNotice = shownRows.length > 250
        ? '<div class="pg-alert">يتم عرض أول 250 صف من أصل ' + (Number(shownRows.length) || 0) + ' — سيتم نشر جميع الصفوف (' + (Number(pv.rows.length) || 0) + ') عند الضغط على نشر.</div>'
        : '';

      previewHtml = '<div class="pg-col-checks">' +
        '<strong>التقييمات المكتشفة (عدّل الاسم أو الدرجة العظمى قبل النشر):</strong>' +
        colCfgHtml +
        '<label style="display:flex;align-items:center;gap:8px;font-size:.82rem;color:var(--sub);margin-top:4px">' +
        '<input type="checkbox" data-pg-replace-all="1"' + (state.previewReplaceAll ? ' checked' : '') + ' />' +
        'استبدال كل الطلاب السابقين لنفس التقييم (اتركه فارغاً لدمج سكشن جديد مع الموجود)</label>' +
        '</div>' +
        '<div class="pg-btn-row">' +
        '<span class="pg-pill-offline">إجمالي: ' + (Number(pv.stats.totalRows) || 0) + '</span>' +
        '<span class="pg-pill-offline">صالح: ' + (Number(pv.stats.okCount) || 0) + '</span>' +
        '<button type="button" class="pg-btn" data-pg-act="toggleFlagged">' +
        (state.previewFilterFlagged ? 'عرض كل الصفوف' : 'عرض الأخطاء والتحذيرات فقط (' + (Number(pv.stats.errorCount) || 0) + ')') + '</button>' +
        '<button type="button" class="pg-btn pg-btn-good" data-pg-act="publishPreview"' + (state.busy ? ' disabled' : '') + '>' +
        (state.busy ? 'جاري النشر...' : 'نشر الدرجات للطلاب ✓') + '</button>' +
        '</div>' +
        truncNotice +
        '<div class="pg-preview-wrap"><table class="pg-preview-table">' +
        '<thead><tr><th>ID</th><th>الاسم</th>' + thAssess + '<th>الحالة</th><th></th></tr></thead>' +
        '<tbody>' + trRows + '</tbody></table></div>';
    }

    const editSheetHtml = state.editingSheet ? (() => {
      const es = state.editingSheet;
      const q = String(state.editSearch || '').trim().toLowerCase();
      const filteredRows = (es.rows || []).filter((r) => {
        if (!q) return true;
        return String(r.studentId || '').toLowerCase().includes(q) || String(r.studentName || '').toLowerCase().includes(q);
      });
      const editCourseOpts = (courses || []).map((c) => (
        '<option value="' + esc(c.id) + '"' + (c.id === es.courseId ? ' selected' : '') + '>' + esc(c.name) + '</option>'
      )).join('');
      const editRowsHtml = filteredRows.slice(0, 250).map((r) => {
        const rn = Number(r.rowNum) || 0;
        const val = r.invalidText != null ? r.invalidText : (r.score == null ? '' : r.score);
        const rowCls = r.invalidText != null || !normalizeClientUniversityId(r.studentId) ? 'is-error' : '';
        return '<tr class="' + rowCls + '">' +
          '<td><input type="text" style="width:105px" dir="ltr" data-pg-edit-row-id="' + rn + '" value="' + esc(r.studentId) + '" /></td>' +
          '<td><input type="text" style="width:170px" dir="auto" data-pg-edit-row-name="' + rn + '" value="' + esc(r.studentName) + '" /></td>' +
          '<td><input type="text" style="width:76px" dir="ltr" data-pg-edit-row-score="' + rn + '" value="' + esc(val) + '" placeholder="غائب" /></td>' +
          '<td><button type="button" class="pg-btn pg-btn-danger" style="height:28px;padding:0 8px;font-size:.72rem" data-pg-act="delEditRow" data-v="' + rn + '">حذف</button></td>' +
          '</tr>';
      }).join('');
      const editTruncNotice = filteredRows.length > 250
        ? '<div class="pg-alert">يتم عرض أول 250 طالب من أصل ' + (Number(filteredRows.length) || 0) + ' — استخدم البحث للوصول لأي طالب.</div>'
        : '';
      return '<div class="pg-edit-card" aria-label="تعديل شيت درجات منشور">' +
        '<div class="pg-btn-row" style="justify-content:space-between;margin-top:0">' +
        '<strong>تعديل الشيت: <bdi>' + esc(es.courseName) + '</bdi> — <bdi>' + esc(es.assessmentName) + '</bdi></strong>' +
        '<button type="button" class="pg-btn" data-pg-act="cancelEditSheet">إلغاء</button>' +
        '</div>' +
        '<div class="pg-admin-grid">' +
        '<div class="pg-field"><label for="pgEditCourseSel">المادة من قائمتك</label>' +
        '<select id="pgEditCourseSel" data-pg-edit-meta="courseId"><option value="">-- مخصص --</option>' + editCourseOpts + '</select></div>' +
        '<div class="pg-field"><label for="pgEditCourseName">اسم المادة</label>' +
        '<input id="pgEditCourseName" type="text" dir="auto" data-pg-edit-meta="courseName" value="' + esc(es.courseName) + '" placeholder="Linear Algebra" /></div>' +
        '<div class="pg-field"><label for="pgEditAssessName">اسم التقييم</label>' +
        '<input id="pgEditAssessName" type="text" dir="auto" data-pg-edit-meta="assessmentName" value="' + esc(es.assessmentName) + '" placeholder="Quiz 1" /></div>' +
        '<div class="pg-field"><label for="pgEditMaxScore">الدرجة العظمى</label>' +
        '<input id="pgEditMaxScore" type="number" step="0.5" min="0.5" max="1000" data-pg-edit-meta="maxScore" value="' + esc(es.maxScore) + '" /></div>' +
        '</div>' +
        '<div class="pg-file-box">' +
        '<div><strong>استبدال اختياري بملف مصحّح</strong><div style="font-size:.76rem;color:var(--sub)">ارفع PDF / Excel / CSV لاستبدال درجات هذا الشيت فقط ثم اضغط حفظ التعديلات.</div></div>' +
        '<input type="file" accept=".pdf,.xlsx,.csv" data-pg-edit-replace-file="1" />' +
        '</div>' +
        '<div class="pg-edit-toolbar">' +
        '<input type="search" class="pg-edit-search" data-pg-edit-search="1" value="' + esc(state.editSearch) + '" placeholder="بحث بالرقم الجامعي أو الاسم..." aria-label="بحث في طلاب الشيت" />' +
        '<span class="pg-pill-offline">عدد الطلاب: ' + (Number((es.rows || []).length) || 0) + '</span>' +
        '</div>' +
        '<div class="pg-edit-add-row">' +
        '<input type="text" dir="ltr" data-pg-edit-new="id" value="' + esc(state.editNewId) + '" placeholder="ID طالب جديد" aria-label="الرقم الجامعي للطالب الجديد" />' +
        '<input type="text" dir="auto" data-pg-edit-new="name" value="' + esc(state.editNewName) + '" placeholder="اسم الطالب (اختياري)" aria-label="اسم الطالب الجديد" />' +
        '<input type="text" dir="ltr" data-pg-edit-new="score" value="' + esc(state.editNewScore) + '" placeholder="الدرجة" aria-label="درجة الطالب الجديد" />' +
        '<button type="button" class="pg-btn pg-btn-primary" data-pg-act="addEditRow">+ إضافة طالب</button>' +
        '</div>' +
        editTruncNotice +
        '<div class="pg-preview-wrap"><table class="pg-preview-table">' +
        '<thead><tr><th>ID</th><th>الاسم</th><th>الدرجة</th><th></th></tr></thead>' +
        '<tbody>' + (editRowsHtml || '<tr><td colspan="4" style="text-align:center;color:var(--sub);padding:16px">لا توجد نتائج مطابقة للبحث.</td></tr>') + '</tbody></table></div>' +
        '<div class="pg-btn-row" style="justify-content:flex-end">' +
        '<button type="button" class="pg-btn" data-pg-act="cancelEditSheet">إلغاء</button>' +
        '<button type="button" class="pg-btn pg-btn-good" data-pg-act="saveEditSheet"' + (state.busy ? ' disabled' : '') + '>' +
        (state.busy ? '<span class="pg-spin" aria-hidden="true"></span> جاري الحفظ...' : 'حفظ التعديلات ✓') + '</button>' +
        '</div></div>';
    })() : '';

    const sheetsHtml = state.adminSheets.length
      ? '<div class="pg-sheets-list"><strong>الشيتات المنشورة (' + (Number(state.adminSheets.length) || 0) + ')</strong>' +
        state.adminSheets.map((s) => (
          '<div class="pg-sheet-item">' +
          '<span><strong><bdi>' + esc(s.courseName) + '</bdi></strong> — <bdi>' + esc(s.assessmentName) + '</bdi> (من ' + esc(s.maxScore) + ') · ' + (Number(s.scoredCount) || 0) + '/' + (Number(s.recordCount) || 0) + ' طالب</span>' +
          '<div class="pg-btn-row" style="margin-top:0;gap:6px">' +
          '<button type="button" class="pg-btn" style="height:30px;padding:0 10px;font-size:.76rem" data-pg-act="editSheet" data-v="' + esc(s.id) + '">تعديل</button>' +
          '<button type="button" class="pg-btn pg-btn-danger" style="height:30px;padding:0 10px;font-size:.76rem" data-pg-act="delSheet" data-v="' + esc(s.id) + '">حذف</button>' +
          '</div></div>'
        )).join('') + '</div>'
      : '';

    const anonChipsHtml = (state.adminAnonymousIds || []).length
      ? '<div class="pg-btn-row" style="margin-top:4px">' + state.adminAnonymousIds.map((aid) => (
        '<span class="pg-pill-offline"><bdi dir="ltr" class="tabular-nums">' + esc(aid) + '</bdi> ' +
        '<button type="button" class="pg-btn pg-btn-sm" style="height:20px;padding:0 5px;font-size:.68rem" data-pg-act="removeAnonId" data-v="' + esc(aid) + '" aria-label="إزالة ' + esc(aid) + '">×</button></span>'
      )).join('') + '</div>'
      : '<div style="font-size:.76rem;color:var(--sub)">لا يوجد طلاب في قائمة الإخفاء حالياً.</div>';

    const anonScrubHtml = '<div class="pg-edit-card" aria-label="إدارة إخفاء الهوية وتصدير ليدربورد منقّح">' +
      '<strong>إخفاء الهوية في الليدربورد (<bdi dir="ltr">anonymousIds</bdi>) وتصدير نسخة منقّحة</strong>' +
      '<div style="font-size:.76rem;color:var(--sub)">أي رقم هنا يُمسح اسمه ورقمه الجامعي نهائياً من السيرفر ومن ملف التصدير المنقّح بينما يظل ظاهر بترتيبه ودرجته.</div>' +
      '<div class="pg-btn-row" style="margin-top:2px">' +
      '<input type="text" dir="ltr" data-pg-anon-draft="1" value="' + esc(state.adminAnonDraft) + '" placeholder="أدخل رقم جامعي لإخفائه" style="flex:1;min-width:160px;height:36px;padding:0 10px;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:rgba(11,12,18,.88);color:var(--text);" />' +
      '<button type="button" class="pg-btn pg-btn-sm" data-pg-act="addAnonId">+ إضافة</button>' +
      '<button type="button" class="pg-btn pg-btn-sm pg-btn-primary" data-pg-act="exportScrubbedLeaderboard">تصدير ليدربورد منقّح (JSON)</button>' +
      '</div>' + anonChipsHtml + '</div>';

    const savedCfgsObj = sanitizeCourseConfigsMap((state.data && state.data.courseGradeConfigs) || state.localCourseConfigs);
    const savedCfgKeys = Object.keys(savedCfgsObj);
    const gradingPolicyBoxHtml = '<div class="pg-edit-card" aria-label="إعدادات الحسبة الرسمية الموحّدة للجميع">' +
      '<strong>إعدادات الحسبة الرسمية الموحّدة للجميع (Admin فقط)</strong>' +
      '<div style="font-size:.76rem;color:var(--sub)">التقسيمة وتصنيف أعمال السنة/الفاينال مقفولان للأدمن فقط وموحّدان لكل الطلاب — لا يمكن لأي طالب تغيير الحسبة أو التلاعب بالسقف. اضغط «عرض درجاتي» ثم علامة القلم (✎) أو اسحب التقييمات لتعديل أي مادة، وبعدها زامن السحابة.</div>' +
      (savedCfgKeys.length
        ? '<div class="pg-btn-row" style="margin-top:4px">' + savedCfgKeys.map((cid) => (
          '<span class="pg-pill-offline"><bdi dir="ltr" class="tabular-nums">' + esc(cid) + ': ' + esc(fmtNum(savedCfgsObj[cid].officialCourseworkMax)) + ' / ' + esc(fmtNum(savedCfgsObj[cid].officialFinalMax)) + '</bdi></span>'
        )).join('') + '<button type="button" class="pg-btn pg-btn-sm pg-btn-danger" data-pg-act="resetAllSplits">إعادة ضبط الكل</button></div>'
        : '<div style="font-size:.76rem;color:var(--sub)">جميع المواد تستخدم السقف التلقائي الرسمي حالياً.</div>') +
      '</div>';

    return '<section class="pg-admin-card" aria-label="إدارة ورفع شيتات الدرجات">' +
      '<div class="pg-btn-row" style="justify-content:space-between;margin-top:0">' +
      '<strong>رفع شيت درجات (PDF / Excel .xlsx / CSV)</strong>' +
      '<div class="pg-btn-row" style="margin-top:0">' +
      '<button type="button" class="pg-btn" data-pg-act="toggleAdmin">عرض درجاتي</button>' +
      '<button type="button" class="pg-btn pg-btn-danger" data-pg-act="adminLogout">قفل الأدمن</button>' +
      '</div></div>' +
      (state.statusMsg ? '<div class="pg-alert ' + esc(state.statusKind) + '">' + esc(state.statusMsg) + '</div>' : '') +
      gradingPolicyBoxHtml +
      anonScrubHtml +
      editSheetHtml +
      '<div class="pg-admin-grid">' +
      '<div class="pg-field"><label for="pgAdminCourseSel">المادة</label>' +
      '<select id="pgAdminCourseSel" data-pg-input="adminCourseId"><option value="">-- اختر مادة أو اكتب اسمها --</option>' + courseOpts + '</select></div>' +
      '<div class="pg-field"><label for="pgAdminCustomCourse">أو اسم مادة مخصص</label>' +
      '<input id="pgAdminCustomCourse" type="text" dir="auto" data-pg-input="adminCustomCourse" value="' + esc(state.adminCustomCourse) + '" placeholder="مثال: Linear Algebra" /></div>' +
      '<div class="pg-field"><label for="pgAdminAssessName">اسم التقييم (اختياري — يُكتشف تلقائياً)</label>' +
      '<input id="pgAdminAssessName" type="text" dir="auto" data-pg-input="adminAssessmentOverride" value="' + esc(state.adminAssessmentOverride) + '" placeholder="مثال: Quiz 1" /></div>' +
      '<div class="pg-field"><label for="pgAdminMaxScore">الدرجة العظمى (اختياري)</label>' +
      '<input id="pgAdminMaxScore" type="number" step="0.5" min="1" data-pg-input="adminMaxOverride" value="' + esc(state.adminMaxOverride) + '" placeholder="10" /></div>' +
      '</div>' +
      '<div class="pg-file-box">' +
      '<div><strong>اختر ملف شيت الدرجات</strong><div style="font-size:.78rem;color:var(--sub)">يدعم كل جداول PDF العربية والإنجليزية + Excel (.xlsx) + CSV. الملف الخام يُقرأ في الذاكرة فقط ولا يُشارك مع الطلاب.</div></div>' +
      '<input id="pgFileInput" type="file" accept=".pdf,.xlsx,.csv" data-pg-file="1" />' +
      '</div>' +
      previewHtml +
      sheetsHtml +
      '</section>';
  }

  function renderSection(opts) {
    const courses = Array.isArray(opts && opts.courses) ? opts.courses : [];
    const fallbackProfile = (opts && opts.studentProfile) || null;
    const fallbackData = (opts && opts.myGradesCache) || loadOfflineCache();

    const activeData = state.data || fallbackData || null;
    const profile = (activeData && activeData.profile) || fallbackProfile || { fullName: '', universityId: '' };

    if (state.showAdmin && isDesktopServerMode()) {
      return '<div class="pg-wrap">' + renderAdminPanel(courses) + '</div>';
    }

    if (!profile.universityId || state.editingProfile) {
      return '<div class="pg-wrap">' + renderOnboardingCard(profile, Boolean(profile.universityId && state.editingProfile)) + '</div>';
    }

    const cards = (activeData && Array.isArray(activeData.courses)) ? activeData.courses : [];
    const summary = (activeData && activeData.summary) || { totalEarned: 0, totalGradedMax: 0, percentage: 0, assessmentCount: 0, courseCount: 0 };
    const initial = (profile.fullName || 'م').trim().charAt(0).toUpperCase();

    const idLocked = isUniversityIdLocked(profile);
    const editableGrading = canEditGradingConfig();
    const hasAnyOverrides = editableGrading && Object.keys(getEffectiveCourseOverrides(activeData)).length > 0;
    const idBar = '<div class="pg-id-bar">' +
      '<div class="pg-id-info">' +
      '<span class="pg-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
      '<div class="pg-id-meta"><strong><bdi>' + esc(profile.fullName || 'طالب مسار') + '</bdi></strong>' +
      '<span><bdi dir="ltr" class="tabular-nums">ID: ' + esc(profile.universityId) + '</bdi>' +
      (state.offlineUsed ? '<span class="pg-pill-offline">أوفلاين — آخر نسخة محفوظة</span>' : (idLocked ? '<span class="pg-pill-offline">مرتبط بحسابك 🔒</span>' : '<span class="pg-pill-offline">خاص بك فقط</span>')) +
      '</span></div></div>' +
      '<div class="pg-btn-row" style="margin-top:0">' +
      (hasAnyOverrides ? '<button type="button" class="pg-btn" data-pg-act="resetAllSplits">إعادة ضبط التقسيمات</button>' : '') +
      '<button type="button" class="pg-btn" data-pg-act="editProfile">' + (idLocked ? 'تعديل الاسم' : 'تعديل البيانات') + '</button>' +
      '<button type="button" class="pg-btn" data-pg-act="refresh"' + (state.loading ? ' disabled aria-busy="true"' : '') + '>' +
      (state.loading ? '<span class="pg-spin" aria-hidden="true"></span> جاري التحديث...' : 'تحديث') + '</button>' +
      (isDesktopServerMode() ? '<button type="button" class="pg-btn pg-btn-primary" data-pg-act="toggleAdmin">رفع شيت درجات (Admin)</button>' : '') +
      '</div></div>';

    const statusHtml = state.statusMsg ? '<div class="pg-alert ' + esc(state.statusKind) + '">' + esc(state.statusMsg) + '</div>' : '';

    const kpisHtml = '<div class="pg-kpis">' +
      '<div class="pg-kpi"><small>المجموع التراكمي</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(summary.totalEarned) + ' / ' + esc(summary.totalGradedMax) + '</bdi></strong></div>' +
      '<div class="pg-kpi"><small>النسبة العامة</small><strong style="color:' + pctColor(summary.percentage) + '"><bdi dir="ltr" class="tabular-nums">' + esc(summary.percentage) + '%</bdi></strong></div>' +
      '<div class="pg-kpi"><small>التقييمات المرصودة</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(summary.assessmentCount) + '</bdi></strong></div>' +
      '<div class="pg-kpi"><small>المواد التي بها درجات</small><strong><bdi dir="ltr" class="tabular-nums">' + esc(summary.courseCount) + '</bdi></strong></div>' +
      '</div>';

    const gridHtml = cards.length
      ? '<div class="pg-courses-grid">' + cards.map((c) => renderCourseCard(c, activeData)).join('') + '</div>'
      : '<div class="pg-pending-note">لا توجد درجات منشورة لرقمك الجامعي (' + esc(profile.universityId) + ') حتى الآن. عند نشر الأدمن لشيت أي مادة ستظهر درجاتك هنا تلقائياً.</div>';

    return '<div class="pg-wrap">' + idBar + statusHtml + kpisHtml + gridHtml + '</div>';
  }

  async function refreshFromServer(onUpdate, opts) {
    const manual = Boolean(opts && opts.manual);
    const keepStatus = Boolean(opts && opts.keepStatus);
    state.loading = true;
    if (!keepStatus) state.statusMsg = '';
    if (onUpdate) onUpdate();

    if (!isDesktopServerMode()) {
      try {
        if (typeof state._onMobileRefresh === 'function') {
          const res = await state._onMobileRefresh({ manual });
          if (res && res.ok) {
            if (res.data && typeof res.data === 'object') {
              setSyncedData(res.data, false);
            } else {
              state.offlineUsed = false;
            }
            if (manual) {
              state.statusMsg = 'تم التحديث ✓';
              state.statusKind = 'ok';
              notifyToast('تم التحديث ✓');
            }
          } else {
            const cached = loadOfflineCache();
            if (cached && !state.data) state.data = cached;
            state.offlineUsed = true;
            const errTxt = (res && res.error) || 'تعذر تحديث الدرجات — تحقق من الاتصال أو تسجيل الدخول.';
            if (manual) {
              state.statusMsg = errTxt;
              state.statusKind = 'err';
              notifyToast(errTxt);
            }
          }
        } else {
          const cached = loadOfflineCache();
          if (cached) { state.data = cached; state.offlineUsed = true; }
          if (manual) {
            state.statusMsg = 'تعذر الاتصال بالسحابة — يتم عرض آخر نسخة محفوظة أوفلاين.';
            state.statusKind = 'err';
            notifyToast(state.statusMsg);
          }
        }
      } catch {
        const cached = loadOfflineCache();
        if (cached && !state.data) state.data = cached;
        state.offlineUsed = true;
        if (manual) {
          state.statusMsg = 'لا يوجد اتصال — تم عرض آخر درجات محفوظة أوفلاين.';
          state.statusKind = 'err';
          notifyToast(state.statusMsg);
        }
      } finally {
        state.loading = false;
        state.initialized = true;
        if (onUpdate) onUpdate();
      }
      return;
    }

    state.offlineUsed = false;
    try {
      const resp = await fetch('/api/grades/me?t=' + Date.now(), { cache: 'no-store', headers: apiHeaders() });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.ok) {
        state.data = data;
        saveOfflineCache(data);
        if (manual) {
          state.statusMsg = 'تم التحديث ✓';
          state.statusKind = 'ok';
          notifyToast('تم التحديث ✓');
        } else if (!keepStatus) {
          state.statusMsg = '';
        }
      } else {
        const cached = loadOfflineCache();
        if (cached) { state.data = cached; state.offlineUsed = true; }
        state.statusMsg = data.error || 'تعذر تحديث الدرجات.';
        state.statusKind = 'err';
        if (manual) notifyToast(state.statusMsg);
      }
    } catch {
      const cached = loadOfflineCache();
      if (cached) { state.data = cached; state.offlineUsed = true; }
      state.statusMsg = 'لا يوجد اتصال — تم عرض آخر درجات محفوظة أوفلاين.';
      state.statusKind = 'err';
      if (manual) notifyToast(state.statusMsg);
    } finally {
      state.loading = false;
      state.initialized = true;
      if (onUpdate) onUpdate();
    }
  }

  async function loadAdminSheets(onUpdate) {
    if (!state.adminToken) return;
    try {
      const resp = await fetch('/api/grades/admin/sheets', { headers: apiHeaders() });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.ok) {
        state.adminSheets = Array.isArray(data.sheets) ? data.sheets : [];
        try {
          const ar = await fetch('/api/grades/admin/anonymous-ids', { headers: apiHeaders() });
          const ad = await ar.json().catch(() => ({}));
          if (ar.ok && ad.ok && Array.isArray(ad.anonymousIds)) state.adminAnonymousIds = ad.anonymousIds;
        } catch {}
      } else if (resp.status === 401 || resp.status === 403) {
        clearAdminSession('انتهت جلسة الأدمن — سجّل الدخول مجدداً.');
      } else {
        state.statusMsg = data.error || 'تعذر تحميل قائمة الشيتات المنشورة.';
        state.statusKind = 'err';
      }
    } catch {
      state.statusMsg = 'تعذر الاتصال بالسيرفر لتحميل قائمة الشيتات.';
      state.statusKind = 'err';
    }
    if (onUpdate) onUpdate();
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const comma = res.indexOf(',');
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(new Error('تعذر قراءة الملف.'));
      reader.readAsDataURL(file);
    });
  }

  function bindEvents(getCtx) {
    const initCtx = (getCtx && getCtx()) || {};
    if (typeof initCtx.onToast === 'function') state._onToast = initCtx.onToast;
    if (typeof initCtx.onMobileRefresh === 'function') state._onMobileRefresh = initCtx.onMobileRefresh;
    if (typeof document === 'undefined' || global.__masarPgEventsBound) return;
    global.__masarPgEventsBound = true;

    const triggerRender = () => {
      const ctx = (getCtx && getCtx()) || {};
      if (typeof ctx.onToast === 'function') state._onToast = ctx.onToast;
      if (typeof ctx.onMobileRefresh === 'function') state._onMobileRefresh = ctx.onMobileRefresh;
      if (ctx.render) ctx.render();
    };

    document.addEventListener('click', async (ev) => {
      const el = ev.target && ev.target.closest ? ev.target.closest('[data-pg-act]') : null;
      if (!el) return;
      const act = el.dataset.pgAct;
      const v = el.dataset.v || '';

      if (act === 'editProfile') {
        state.editingProfile = true; state.statusMsg = ''; triggerRender();
      } else if (act === 'cancelEditProfile') {
        state.editingProfile = false; state.statusMsg = ''; triggerRender();
      } else if (act === 'toggleSplitEditor' && v) {
        if (!canEditGradingConfig()) return;
        if (state.openSplitEditorCid === v) {
          state.openSplitEditorCid = '';
        } else {
          state.openSplitEditorCid = v;
          const activeData = state.data || loadOfflineCache() || {};
          const overrides = getEffectiveCourseOverrides(activeData);
          const ov = overrides[v];
          const baseCfg = activeData.courseAnalytics && activeData.courseAnalytics[v] && activeData.courseAnalytics[v].config;
          state.splitDrafts[v] = {
            cw: fmtNum(ov ? ov.officialCourseworkMax : (baseCfg ? baseCfg.officialCourseworkMax : 60)),
            fn: fmtNum(ov ? ov.officialFinalMax : (baseCfg ? baseCfg.officialFinalMax : 40)),
            err: '',
          };
        }
        triggerRender();
      } else if (act === 'closeSplitEditor') {
        state.openSplitEditorCid = '';
        triggerRender();
      } else if (act === 'toggleCourseStats' && v) {
        if (state.expandedStatsCids.has(v)) state.expandedStatsCids.delete(v);
        else state.expandedStatsCids.add(v);
        triggerRender();
      } else if (act === 'applySplitPreset' && v) {
        if (!canEditGradingConfig()) return;
        const parts = String(v).split('|');
        const cid = parts[0];
        const cwVal = Number(parts[1]);
        const fnVal = Number(parts[2]);
        if (cid && CANON_ID_RE.test(cid) && cwVal > 0 && fnVal >= 0) {
          state.splitDrafts[cid] = { cw: fmtNum(cwVal), fn: fmtNum(fnVal), err: '' };
          await saveCourseSplitOverride(cid, cwVal, fnVal, triggerRender);
        }
      } else if (act === 'saveSplitConfig' && v) {
        if (!canEditGradingConfig()) return;
        const draft = state.splitDrafts[v] || { cw: '', fn: '', err: '' };
        const cwVal = Number(toAsciiDigits(draft.cw).replace(',', '.'));
        const fnVal = Number(toAsciiDigits(draft.fn).replace(',', '.'));
        if (!Number.isFinite(cwVal) || cwVal <= 0 || cwVal > 1000) {
          draft.err = 'أعمال السنة يجب أن تكون أكبر من 0 وحتى 1000.';
          state.splitDrafts[v] = draft;
          triggerRender();
          return;
        }
        if (!Number.isFinite(fnVal) || fnVal < 0 || fnVal > 1000) {
          draft.err = 'درجة الفاينال يجب أن تكون 0 أو أكثر وحتى 1000.';
          state.splitDrafts[v] = draft;
          triggerRender();
          return;
        }
        draft.err = '';
        state.splitDrafts[v] = draft;
        await saveCourseSplitOverride(v, cwVal, fnVal, triggerRender);
      } else if (act === 'resetCourseSplit' && v) {
        if (!canEditGradingConfig()) return;
        await resetCourseSplitOverride(v, triggerRender);
      } else if (act === 'resetAllSplits') {
        if (!canEditGradingConfig()) return;
        await resetCourseSplitOverride('', triggerRender);
      } else if (act === 'autoSplitFromSheets' && v) {
        if (!canEditGradingConfig()) return;
        const activeData = state.data || loadOfflineCache() || {};
        const card = ((activeData && activeData.courses) || []).find((c) => {
          const eng = global.MasarGradingEngine;
          const cc = c.canonicalCourseId || (eng && eng.resolveCanonicalCourseId ? eng.resolveCanonicalCourseId(c.courseName, c.courseCode, c.courseId) : '');
          return cc === v;
        });
        if (card) {
          const an = resolveCardAnalytics(card, activeData);
          const cwAuto = an.cwSheetMax > 0 ? an.cwSheetMax : an.cwMax;
          const fnAuto = an.fnSheetMax >= 0 ? an.fnSheetMax : 0;
          state.splitDrafts[v] = { cw: fmtNum(cwAuto), fn: fmtNum(fnAuto), err: '' };
          await saveCourseSplitOverride(v, cwAuto, fnAuto, triggerRender);
        }
      } else if (act === 'moveAssessmentBucket' && v) {
        if (!canEditGradingConfig()) return;
        const parts = String(v).split('|');
        const shId = parts[0];
        const cid = parts[1];
        const targetCat = parts[2] === 'final' ? 'final' : 'coursework';
        if (shId && cid) {
          await moveAssessmentToBucket(shId, cid, targetCat, triggerRender);
        }
      } else if (act === 'copyCourseSummary' && v) {
        const activeData = state.data || loadOfflineCache() || {};
        const entry = activeData.courseAnalytics && activeData.courseAnalytics[v];
        const eng = global.MasarGradingEngine;
        if (entry && entry.stats && eng && typeof eng.buildShareableCourseSummary === 'function') {
          const text = eng.buildShareableCourseSummary({ config: entry.config || {}, stats: entry.stats }, 'ar');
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
            notifyToast('تم نسخ ملخص المادة ✓');
          } catch {
            notifyToast('تعذر النسخ التلقائي — حاول مرة أخرى.');
          }
        }
      } else if (act === 'refresh') {
        await refreshFromServer(triggerRender, { manual: true });
      } else if (act === 'editSheet' && v) {
        state.busy = true;
        state.statusMsg = '';
        triggerRender();
        try {
          const resp = await fetch('/api/grades/admin/sheets?sheetId=' + encodeURIComponent(v) + '&t=' + Date.now(), {
            cache: 'no-store',
            headers: apiHeaders(),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok && data.sheet) {
            const sh = data.sheet;
            const recs = sh.records && typeof sh.records === 'object' ? Object.values(sh.records) : [];
            state.editingSheet = {
              id: sh.id,
              courseId: String(sh.courseId || ''),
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
            };
            state.editSearch = '';
            state.editNewId = '';
            state.editNewName = '';
            state.editNewScore = '';
          } else {
            if (resp.status === 401 || resp.status === 403) {
              clearAdminSession('انتهت جلسة الأدمن — سجّل الدخول مجدداً.');
            }
            state.statusMsg = data.error || 'تعذر تحميل بيانات الشيت للتعديل.';
            state.statusKind = 'err';
          }
        } catch {
          state.statusMsg = 'تعذر الاتصال بالسيرفر لتحميل الشيت.';
          state.statusKind = 'err';
        } finally {
          state.busy = false;
          triggerRender();
        }
      } else if (act === 'cancelEditSheet') {
        state.editingSheet = null;
        state.editSearch = '';
        state.editNewId = '';
        state.editNewName = '';
        state.editNewScore = '';
        triggerRender();
      } else if (act === 'delEditRow' && state.editingSheet) {
        const rnum = parseInt(v, 10);
        state.editingSheet.rows = state.editingSheet.rows.filter((r) => r.rowNum !== rnum);
        triggerRender();
      } else if (act === 'addEditRow' && state.editingSheet) {
        const cleanId = normalizeClientUniversityId(state.editNewId);
        if (!cleanId) {
          state.statusMsg = 'أدخل رقم جامعي صحيح (4 إلى 15 خانة) لإضافة الطالب.';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        const rawScore = toAsciiDigits(state.editNewScore).trim();
        let scVal = null;
        if (rawScore !== '') {
          const parsedSc = Number(rawScore.replace(',', '.'));
          if (!Number.isFinite(parsedSc) || parsedSc < 0 || parsedSc > 1000) {
            state.statusMsg = 'أدخل درجة رقمية صالحة أو اتركها فارغة للغائب.';
            state.statusKind = 'err';
            triggerRender();
            return;
          }
          scVal = parsedSc;
        }
        const existingIdx = state.editingSheet.rows.findIndex((r) => normalizeClientUniversityId(r.studentId) === cleanId);
        if (existingIdx >= 0) {
          state.editingSheet.rows[existingIdx].studentName = state.editNewName.trim() || state.editingSheet.rows[existingIdx].studentName;
          state.editingSheet.rows[existingIdx].score = scVal;
          state.editingSheet.rows[existingIdx].invalidText = null;
        } else {
          const nextNum = state.editingSheet.rows.reduce((m, r) => Math.max(m, Number(r.rowNum) || 0), 0) + 1;
          state.editingSheet.rows.unshift({
            rowNum: nextNum,
            studentId: cleanId,
            studentName: state.editNewName.trim(),
            score: scVal,
            invalidText: null,
          });
        }
        state.editNewId = '';
        state.editNewName = '';
        state.editNewScore = '';
        state.statusMsg = 'تم تحديث الطالب في الجدول — اضغط حفظ التعديلات للتأكيد.';
        state.statusKind = 'ok';
        triggerRender();
      } else if (act === 'saveEditSheet' && state.editingSheet) {
        const es = state.editingSheet;
        const cname = String(es.courseName || '').trim();
        const aname = String(es.assessmentName || '').trim();
        const maxS = Number(toAsciiDigits(es.maxScore));
        if (!cname || !aname || !Number.isFinite(maxS) || maxS <= 0 || maxS > 1000) {
          state.statusMsg = 'تأكد من اسم المادة واسم التقييم والدرجة العظمى (أكبر من 0 وحتى 1000).';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        const badRow = (es.rows || []).find((r) => r.invalidText != null || !normalizeClientUniversityId(r.studentId));
        if (badRow) {
          state.statusMsg = 'يوجد صف برقم جامعي أو درجة غير صالحة — صحّحه أو احذفه قبل الحفظ.';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        if (!(es.rows || []).length) {
          state.statusMsg = 'يجب أن يحتوي الشيت على طالب واحد على الأقل.';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        const seenIds = new Set();
        for (const r of es.rows) {
          const uid = normalizeClientUniversityId(r.studentId);
          if (seenIds.has(uid)) {
            state.statusMsg = 'يوجد رقم جامعي مكرر (' + uid + ') — احذف أو عدّل الصف المكرر قبل الحفظ.';
            state.statusKind = 'err';
            triggerRender();
            return;
          }
          seenIds.add(uid);
        }
        state.busy = true;
        triggerRender();
        try {
          const resp = await fetch('/api/grades/admin/sheets/' + encodeURIComponent(es.id) + '/update', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({
              courseId: es.courseId || '',
              courseName: cname,
              courseCode: es.courseCode || '',
              assessmentName: aname,
              maxScore: maxS,
              rows: es.rows.map((r) => ({
                studentId: normalizeClientUniversityId(r.studentId),
                studentName: String(r.studentName || '').trim(),
                score: r.score,
                absent: r.score == null,
              })),
            }),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok) {
            state.editingSheet = null;
            state.statusMsg = 'تم حفظ تعديلات الشيت بنجاح ✓';
            state.statusKind = 'ok';
            notifyToast('تم حفظ تعديلات الشيت ✓');
            await loadAdminSheets();
            await refreshFromServer(null, { keepStatus: true });
          } else {
            if (resp.status === 401 || resp.status === 403) {
              clearAdminSession('انتهت جلسة الأدمن — سجّل الدخول مجدداً.');
            }
            state.statusMsg = data.error || 'تعذر حفظ التعديلات.';
            state.statusKind = 'err';
          }
        } catch {
          state.statusMsg = 'تعذر الاتصال بالسيرفر أثناء حفظ التعديلات.';
          state.statusKind = 'err';
        } finally {
          state.busy = false;
          triggerRender();
        }
      } else if (act === 'toggleAdmin') {
        state.showAdmin = !state.showAdmin;
        state.statusMsg = '';
        state.adminError = '';
        if (state.showAdmin && state.adminToken) await loadAdminSheets(triggerRender);
        triggerRender();
      } else if (act === 'addAnonId') {
        const cleanId = normalizeClientUniversityId(state.adminAnonDraft);
        if (!cleanId) {
          state.statusMsg = 'أدخل رقم جامعي صحيح (4 إلى 15 خانة) لإخفائه.';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        try {
          const resp = await fetch('/api/grades/admin/anonymous-ids', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ add: cleanId }),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok) {
            state.adminAnonymousIds = Array.isArray(data.anonymousIds) ? data.anonymousIds : [];
            state.adminAnonDraft = '';
            state.statusMsg = 'تمت إضافة الرقم الجامعي إلى قائمة الإخفاء ✓';
            state.statusKind = 'ok';
          } else {
            state.statusMsg = data.error || 'تعذر تحديث قائمة الإخفاء.';
            state.statusKind = 'err';
          }
        } catch {
          state.statusMsg = 'تعذر الاتصال بالسيرفر.';
          state.statusKind = 'err';
        }
        triggerRender();
      } else if (act === 'removeAnonId' && v) {
        try {
          const resp = await fetch('/api/grades/admin/anonymous-ids', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ remove: v }),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok) {
            state.adminAnonymousIds = Array.isArray(data.anonymousIds) ? data.anonymousIds : [];
            state.statusMsg = 'تمت إزالة الرقم الجامعي من قائمة الإخفاء ✓';
            state.statusKind = 'ok';
          }
        } catch {}
        triggerRender();
      } else if (act === 'exportScrubbedLeaderboard') {
        try {
          const resp = await fetch('/api/grades/admin/leaderboard-export?t=' + Date.now(), { headers: apiHeaders() });
          if (resp.ok) {
            const blob = await resp.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'masar-leaderboard-scrubbed.json';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            state.statusMsg = 'تم تصدير الليدربورد المنقّح بنجاح ✓';
            state.statusKind = 'ok';
          } else {
            state.statusMsg = 'تعذر تصدير الليدربورد المنقّح.';
            state.statusKind = 'err';
          }
        } catch {
          state.statusMsg = 'تعذر الاتصال بالسيرفر للتصدير.';
          state.statusKind = 'err';
        }
        triggerRender();
      } else if (act === 'adminLogout') {
        clearAdminSession('');
        state.statusMsg = '';
        triggerRender();
      } else if (act === 'toggleFlagged') {
        state.previewFilterFlagged = !state.previewFilterFlagged;
        triggerRender();
      } else if (act === 'delPreviewRow' && state.preview) {
        const rnum = parseInt(v, 10);
        state.preview.rows = state.preview.rows.filter((r) => r.rowNum !== rnum);
        recomputePreviewStats();
        triggerRender();
      } else if (act === 'publishPreview' && state.preview) {
        const ctx = (getCtx && getCtx()) || {};
        const selectedCols = state.preview.assessments.filter((a) => a.selected);
        if (!selectedCols.length) {
          state.statusMsg = 'اختر عمود تقييم واحد على الأقل للنشر.';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        const hasInvalidScores = state.preview.rows.some((r) =>
          r.invalidScores && selectedCols.some((a) => Boolean(r.invalidScores[a.key]))
        );
        if (hasInvalidScores) {
          state.statusMsg = 'يوجد صفوف بها درجات غير رقمية — صحّحها أو امسحها لتصبح غائب قبل النشر.';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        const cid = state.adminCourseId || '';
        const cobj = (ctx.courses || []).find((c) => c.id === cid);
        const cname = (cobj && cobj.name) || state.adminCustomCourse.trim();
        if (!cname) {
          state.statusMsg = 'اختر المادة أو اكتب اسمها قبل النشر.';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        const sheetsPayload = selectedCols.map((a) => ({
          assessmentName: a.name,
          maxScore: Number(a.maxScore) > 0 ? Number(a.maxScore) : 10,
          rows: state.preview.rows.map((r) => ({
            studentId: normalizeClientUniversityId(r.studentId) || r.studentId,
            studentName: r.studentName,
            score: r.scores[a.key],
            absent: r.scores[a.key] == null,
          })),
        }));
        state.busy = true;
        triggerRender();
        try {
          const resp = await fetch('/api/grades/admin/publish', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({
              courseId: cid,
              courseName: cname,
              courseCode: (cobj && cobj.code) || '',
              replaceAll: Boolean(state.previewReplaceAll),
              sheets: sheetsPayload,
            }),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok) {
            state.statusMsg = 'تم نشر ' + (Number(data.publishedCount) || 0) + ' شيت درجات بنجاح ✓ (محمية بالرقم الجامعي فقط).';
            state.statusKind = 'ok';
            state.preview = null;
            state.previewReplaceAll = false;
            await loadAdminSheets();
            await refreshFromServer(null, { keepStatus: true });
          } else {
            if (resp.status === 401 || resp.status === 403) {
              clearAdminSession('انتهت جلسة الأدمن — سجّل الدخول مجدداً.');
            }
            state.statusMsg = data.error || 'فشل نشر الدرجات.';
            state.statusKind = 'err';
          }
        } catch {
          state.statusMsg = 'تعذر الاتصال بالسيرفر أثناء النشر.';
          state.statusKind = 'err';
        } finally {
          state.busy = false;
          triggerRender();
        }
      } else if (act === 'delSheet' && v) {
        if (typeof confirm === 'function' && !confirm('هل أنت متأكد من حذف شيت الدرجات ده نهائياً؟')) return;
        try {
          const resp = await fetch('/api/grades/admin/sheets/' + encodeURIComponent(v) + '/delete', {
            method: 'POST',
            headers: apiHeaders(),
            body: '{}',
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok) {
            state.statusMsg = 'تم حذف شيت الدرجات ✓';
            state.statusKind = 'ok';
            await loadAdminSheets();
            await refreshFromServer(null, { keepStatus: true });
          } else {
            if (resp.status === 401 || resp.status === 403) {
              clearAdminSession('انتهت جلسة الأدمن — سجّل الدخول مجدداً.');
            }
            state.statusMsg = data.error || 'تعذر حذف شيت الدرجات.';
            state.statusKind = 'err';
          }
        } catch {
          state.statusMsg = 'تعذر الاتصال بالسيرفر أثناء الحذف.';
          state.statusKind = 'err';
        }
        triggerRender();
      }
    });

    document.addEventListener('submit', async (ev) => {
      const form = ev.target;
      if (!form || !form.dataset || !form.dataset.pgForm) return;
      ev.preventDefault();
      const kind = form.dataset.pgForm;
      const ctx = (getCtx && getCtx()) || {};

      if (kind === 'profile') {
        const activeProfile = (state.data && state.data.profile) || (loadOfflineCache() && loadOfflineCache().profile) || {};
        const idLocked = isUniversityIdLocked(activeProfile);
        const fullName = sanitizeDisplayName(form.fullName ? form.fullName.value : '', 80);
        const universityId = idLocked
          ? String(activeProfile.universityId || '').trim()
          : String(form.universityId ? form.universityId.value : '').trim();
        const claimCode = form.claimCode ? String(form.claimCode.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) : '';
        if (!fullName || !universityId) return;
        state.busy = true;
        state.statusMsg = '';
        triggerRender();
        try {
          if (isDesktopServerMode()) {
            const resp = await fetch('/api/profile/student', {
              method: 'POST',
              headers: apiHeaders(),
              body: JSON.stringify({ fullName, universityId }),
            });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok && data.ok) {
              state.data = data.personalGrades;
              saveOfflineCache(data.personalGrades);
              if (ctx.onProfileSaved) ctx.onProfileSaved(data.profile, data.personalGrades);
              state.editingProfile = false;
              state.statusMsg = idLocked ? 'تم تحديث الاسم بنجاح ✓' : 'تم حفظ بياناتك الجامعية بنجاح ✓';
              state.statusKind = 'ok';
            } else {
              state.statusMsg = data.error || 'بيانات غير صالحة.';
              state.statusKind = 'err';
            }
          } else {
            const cleanId = normalizeClientUniversityId(universityId);
            if (!cleanId) {
              state.statusMsg = 'أدخل رقم جامعي صحيح (4 إلى 15 خانة، أرقام أساسية).';
              state.statusKind = 'err';
              return;
            }
            if (typeof ctx.onClaimProfile === 'function') {
              const claimRes = await ctx.onClaimProfile(fullName, cleanId, claimCode);
              if (!claimRes || !claimRes.ok) {
                if (claimRes && claimRes.lockedUniversityId) {
                  state.editingProfile = false;
                  if (claimRes.data) {
                    state.data = claimRes.data;
                    saveOfflineCache(claimRes.data);
                  }
                }
                state.statusMsg = (claimRes && claimRes.error) || 'تعذر ربط الرقم الجامعي بحسابك.';
                state.statusKind = 'err';
                return;
              }
              const prof = claimRes.profile || { fullName, universityId: cleanId, locked: true, updatedAt: new Date().toISOString() };
              const next = claimRes.data || {
                ok: true,
                needsOnboarding: false,
                profile: prof,
                courses: [],
                summary: { totalEarned: 0, totalGradedMax: 0, percentage: 0, assessmentCount: 0, courseCount: 0 },
              };
              state.data = next;
              saveOfflineCache(next);
              state.editingProfile = false;
              state.statusMsg = idLocked ? 'تم تحديث الاسم بنجاح ✓' : 'تم ربط رقمك الجامعي بحسابك بنجاح ✓';
              state.statusKind = 'ok';
            } else {
              state.statusMsg = 'تعذر التحقق من ربط الرقم الجامعي — حدّث التطبيق وسجّل الدخول بحساب جوجل.';
              state.statusKind = 'err';
            }
          }
        } catch {
          state.statusMsg = 'تعذر حفظ البيانات — حاول مجدداً.';
          state.statusKind = 'err';
        } finally {
          state.busy = false;
          triggerRender();
        }
      } else if (kind === 'adminLogin') {
        const username = String(form.username ? form.username.value : '').trim();
        const passcode = String(form.passcode ? form.passcode.value : '').trim();
        state.busy = true;
        state.adminError = '';
        triggerRender();
        try {
          const resp = await fetch('/api/catalog/admin/login', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ username, passcode }),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.token) {
            state.adminToken = data.token;
            await loadAdminSheets();
          } else {
            state.adminError = data.error || 'كلمة مرور الأدمن غير صحيحة.';
          }
        } catch {
          state.adminError = 'تعذر الاتصال بالسيرفر.';
        } finally {
          state.busy = false;
          triggerRender();
        }
      }
    });

    document.addEventListener('change', async (ev) => {
      const t = ev.target;
      if (!t) return;
      if (t.dataset && t.dataset.pgFile === '1' && t.files && t.files[0]) {
        const file = t.files[0];
        if (file.size > MAX_CLIENT_FILE_BYTES) {
          state.preview = null;
          state.statusMsg = 'حجم الملف يتجاوز الحد الأقصى المسموح به (15 ميجابايت).';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        state.busy = true;
        state.statusMsg = 'جاري تحليل ملف «' + file.name + '»...';
        state.statusKind = '';
        triggerRender();
        try {
          const b64 = await fileToBase64(file);
          const resp = await fetch('/api/grades/admin/parse', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({
              fileName: file.name,
              base64Data: b64,
              assessmentName: state.adminAssessmentOverride,
              maxScore: state.adminMaxOverride ? Number(state.adminMaxOverride) : null,
            }),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok) {
            state.preview = {
              format: data.format,
              stats: data.stats || { totalRows: 0, okCount: 0, blankCount: 0, errorCount: 0 },
              assessments: (data.assessments || []).map((a) => ({ ...a, selected: true })),
              rows: Array.isArray(data.rows) ? data.rows : [],
            };
            state.previewFilterFlagged = false;
            state.previewReplaceAll = false;
            state.statusMsg = 'تم استخراج ' + state.preview.rows.length + ' صف من ' + file.name + ' — راجع الجدول ثم اضغط نشر.';
            state.statusKind = 'ok';
          } else {
            if (resp.status === 401 || resp.status === 403) {
              clearAdminSession('انتهت جلسة الأدمن — سجّل الدخول مجدداً.');
            }
            state.preview = null;
            state.statusMsg = data.error || 'تعذر قراءة جدول الدرجات.';
            state.statusKind = 'err';
          }
        } catch {
          state.preview = null;
          state.statusMsg = 'تعذر رفع أو تحليل الملف.';
          state.statusKind = 'err';
        } finally {
          state.busy = false;
          triggerRender();
        }
      } else if (t.dataset && t.dataset.pgEditReplaceFile === '1' && t.files && t.files[0] && state.editingSheet) {
        const file = t.files[0];
        if (file.size > MAX_CLIENT_FILE_BYTES) {
          state.statusMsg = 'حجم الملف يتجاوز الحد الأقصى المسموح به (15 ميجابايت).';
          state.statusKind = 'err';
          triggerRender();
          return;
        }
        state.busy = true;
        state.statusMsg = 'جاري تحليل الملف البديل «' + file.name + '»...';
        state.statusKind = '';
        triggerRender();
        try {
          const b64 = await fileToBase64(file);
          const resp = await fetch('/api/grades/admin/parse', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({
              fileName: file.name,
              base64Data: b64,
              assessmentName: state.editingSheet.assessmentName,
              maxScore: Number(state.editingSheet.maxScore) > 0 ? Number(state.editingSheet.maxScore) : null,
            }),
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok && Array.isArray(data.assessments) && data.assessments.length) {
            const parsedRows = Array.isArray(data.rows) ? data.rows : [];
            if (!parsedRows.length) {
              state.statusMsg = 'الملف البديل لا يحتوي على صفوف درجات — تم الإبقاء على الصفوف الحالية.';
              state.statusKind = 'err';
            } else {
              const firstCol = data.assessments[0];
              state.editingSheet.rows = parsedRows.map((r, i) => {
                const rawScore = r.scores ? r.scores[firstCol.key] : null;
                const invMap = (r.invalidScores && typeof r.invalidScores === 'object') ? r.invalidScores : {};
                const hasInvObj = Object.prototype.hasOwnProperty.call(invMap, firstCol.key);
                const isAbsent = Boolean(r.absent && r.absent[firstCol.key]);
                const invText = hasInvObj
                  ? String(invMap[firstCol.key])
                  : (rawScore == null && !isAbsent ? 'غير صالح' : null);
                return {
                  rowNum: i + 1,
                  studentId: String(r.studentId || ''),
                  studentName: String(r.studentName || ''),
                  score: invText != null ? null : rawScore,
                  invalidText: invText,
                };
              });
              const fm = Number(firstCol.maxScore);
              if (Number.isFinite(fm) && fm > 0 && fm <= 1000) {
                state.editingSheet.maxScore = fm;
              }
              const multiWarn = data.assessments.length > 1
                ? ' (تنبيه: الملف يحتوي على ' + data.assessments.length + ' تقييمات — تم اختيار العمود الأول «' + String(firstCol.name || '') + '» فقط)'
                : '';
              state.statusMsg = 'تم تحميل ' + state.editingSheet.rows.length + ' صف من الملف البديل' + multiWarn + ' — راجعهم ثم اضغط حفظ التعديلات.';
              state.statusKind = data.assessments.length > 1 ? '' : 'ok';
            }
          } else {
            if (resp.status === 401 || resp.status === 403) {
              clearAdminSession('انتهت جلسة الأدمن — سجّل الدخول مجدداً.');
            }
            state.statusMsg = data.error || 'تعذر قراءة الملف البديل.';
            state.statusKind = 'err';
          }
        } catch {
          state.statusMsg = 'تعذر رفع أو تحليل الملف البديل.';
          state.statusKind = 'err';
        } finally {
          t.value = '';
          state.busy = false;
          triggerRender();
        }
      } else if (t.dataset && t.dataset.pgEditMeta && state.editingSheet && ALLOWED_PG_EDIT_META.has(t.dataset.pgEditMeta)) {
        const key = t.dataset.pgEditMeta;
        const ctx = (getCtx && getCtx()) || {};
        if (key === 'courseId') {
          state.editingSheet.courseId = t.value;
          const cobj = (ctx.courses || []).find((c) => c.id === t.value);
          if (cobj) {
            state.editingSheet.courseName = cobj.name || state.editingSheet.courseName;
            state.editingSheet.courseCode = cobj.code || '';
          } else if (!t.value) {
            state.editingSheet.courseCode = '';
          }
          triggerRender();
        } else {
          state.editingSheet[key] = t.value;
        }
      } else if (t.dataset && t.dataset.pgColToggle != null && state.preview) {
        const idx = parseInt(t.dataset.pgColToggle, 10);
        if (state.preview.assessments[idx]) state.preview.assessments[idx].selected = Boolean(t.checked);
      } else if (t.dataset && t.dataset.pgReplaceAll === '1') {
        state.previewReplaceAll = Boolean(t.checked);
      } else if (t.dataset && t.dataset.pgInput && ALLOWED_PG_INPUTS.has(t.dataset.pgInput)) {
        const key = t.dataset.pgInput;
        state[key] = t.value;
        if (key === 'adminCourseId' && t.value) state.adminCustomCourse = '';
        else if (key === 'adminCustomCourse' && t.value.trim()) state.adminCourseId = '';
      }
    });

    document.addEventListener('input', (ev) => {
      const t = ev.target;
      if (!t || !t.dataset) return;
      if (t.dataset.pgAnonDraft === '1') {
        state.adminAnonDraft = t.value;
        return;
      }
      if (t.dataset.pgSplitSlider) {
        const parts = String(t.dataset.pgSplitSlider).split('|');
        const cid = parts[0];
        const totalCap = Number(parts[1]) || 100;
        const cwNum = getRound2(Number(t.value));
        const fnNum = getRound2(Math.max(0, totalCap - cwNum));
        if (CANON_ID_RE.test(cid)) {
          state.splitDrafts[cid] = { cw: fmtNum(cwNum), fn: fmtNum(fnNum), err: '' };
          const cwInp = document.querySelector('[data-pg-split-cw="' + cid + '"]');
          const fnInp = document.querySelector('[data-pg-split-fn="' + cid + '"]');
          if (cwInp) cwInp.value = fmtNum(cwNum);
          if (fnInp) fnInp.value = fmtNum(fnNum);
        }
        return;
      }
      if (t.dataset.pgSplitCw && CANON_ID_RE.test(t.dataset.pgSplitCw)) {
        const cid = t.dataset.pgSplitCw;
        state.splitDrafts[cid] = { ...(state.splitDrafts[cid] || { fn: '40', err: '' }), cw: t.value, err: '' };
        return;
      }
      if (t.dataset.pgSplitFn && CANON_ID_RE.test(t.dataset.pgSplitFn)) {
        const cid = t.dataset.pgSplitFn;
        state.splitDrafts[cid] = { ...(state.splitDrafts[cid] || { cw: '60', err: '' }), fn: t.value, err: '' };
        return;
      }
      if (t.dataset.pgEditSearch === '1') {
        state.editSearch = t.value;
        if (ev.isComposing) return;
        const caret = t.selectionStart;
        triggerRender();
        const inp = document.querySelector('[data-pg-edit-search="1"]');
        if (inp) {
          inp.focus();
          try { if (typeof caret === 'number') inp.setSelectionRange(caret, caret); } catch {}
        }
      } else if (t.dataset.pgEditMeta && state.editingSheet && ALLOWED_PG_EDIT_META.has(t.dataset.pgEditMeta)) {
        if (t.dataset.pgEditMeta !== 'courseId') state.editingSheet[t.dataset.pgEditMeta] = t.value;
      } else if (t.dataset.pgEditNew && ALLOWED_PG_EDIT_NEW.has(t.dataset.pgEditNew)) {
        const mapKey = t.dataset.pgEditNew === 'id' ? 'editNewId' : (t.dataset.pgEditNew === 'name' ? 'editNewName' : 'editNewScore');
        state[mapKey] = t.value;
      } else if (t.dataset.pgEditRowId != null && state.editingSheet) {
        const rnum = parseInt(t.dataset.pgEditRowId, 10);
        const row = state.editingSheet.rows.find((r) => r.rowNum === rnum);
        if (row) row.studentId = toAsciiDigits(t.value);
      } else if (t.dataset.pgEditRowName != null && state.editingSheet) {
        const rnum = parseInt(t.dataset.pgEditRowName, 10);
        const row = state.editingSheet.rows.find((r) => r.rowNum === rnum);
        if (row) row.studentName = t.value;
      } else if (t.dataset.pgEditRowScore != null && state.editingSheet) {
        const rnum = parseInt(t.dataset.pgEditRowScore, 10);
        const row = state.editingSheet.rows.find((r) => r.rowNum === rnum);
        if (row) {
          const raw = toAsciiDigits(t.value).trim();
          if (raw === '') {
            row.score = null;
            row.invalidText = null;
          } else {
            const num = Number(raw.replace(',', '.'));
            if (Number.isFinite(num) && num >= 0 && num <= 1000) {
              row.score = num;
              row.invalidText = null;
            } else {
              row.score = null;
              row.invalidText = t.value;
            }
          }
        }
      } else if (t.dataset.pgInput && ALLOWED_PG_INPUTS.has(t.dataset.pgInput)) {
        const key = t.dataset.pgInput;
        state[key] = t.value;
        if (key === 'adminCustomCourse' && t.value.trim()) state.adminCourseId = '';
        else if (key === 'adminCourseId' && t.value) state.adminCustomCourse = '';
      } else if (t.dataset.pgColName != null && state.preview) {
        const idx = parseInt(t.dataset.pgColName, 10);
        if (state.preview.assessments[idx]) state.preview.assessments[idx].name = t.value;
      } else if (t.dataset.pgColMax != null && state.preview) {
        const idx = parseInt(t.dataset.pgColMax, 10);
        if (state.preview.assessments[idx]) {
          const rawMax = toAsciiDigits(t.value).trim();
          state.preview.assessments[idx].maxScore = rawMax === '' ? '' : (Number(rawMax) > 0 ? Number(rawMax) : '');
        }
      } else if (t.dataset.pgRowId != null && state.preview) {
        const rnum = parseInt(t.dataset.pgRowId, 10);
        const row = state.preview.rows.find((r) => r.rowNum === rnum);
        if (row) {
          row.studentId = toAsciiDigits(t.value);
          recomputePreviewStats();
        }
      } else if (t.dataset.pgRowName != null && state.preview) {
        const rnum = parseInt(t.dataset.pgRowName, 10);
        const row = state.preview.rows.find((r) => r.rowNum === rnum);
        if (row) row.studentName = t.value;
      } else if (t.dataset.pgRowScore && state.preview) {
        const parts = String(t.dataset.pgRowScore).split('|');
        const rnum = parseInt(parts[0], 10);
        const colKey = parts[1];
        const row = state.preview.rows.find((r) => r.rowNum === rnum);
        if (row && colKey && COL_KEY_RE.test(colKey) && row.scores && Object.prototype.hasOwnProperty.call(row.scores, colKey)) {
          const raw = toAsciiDigits(t.value).trim();
          if (!row.invalidScores) row.invalidScores = {};
          if (raw === '') {
            row.scores[colKey] = null;
            row.absent[colKey] = true;
            delete row.invalidScores[colKey];
          } else {
            const num = Number(raw.replace(',', '.'));
            if (Number.isFinite(num) && num >= 0 && num <= 1000) {
              row.scores[colKey] = num;
              row.absent[colKey] = false;
              delete row.invalidScores[colKey];
            } else {
              row.scores[colKey] = null;
              row.absent[colKey] = false;
              row.invalidScores[colKey] = t.value;
            }
          }
          recomputePreviewStats();
        }
      }
    });

    // HTML5 Drag & Drop between Coursework and Final buckets (Admin/Owner only)
    document.addEventListener('dragstart', (ev) => {
      if (!canEditGradingConfig()) return;
      const row = ev.target && ev.target.closest ? ev.target.closest('[data-pg-drag-sheet]') : null;
      if (!row) return;
      state.dragSheetPayload = String(row.dataset.pgDragSheet || '');
      row.classList.add('is-dragging');
      try { ev.dataTransfer.setData('text/plain', state.dragSheetPayload); ev.dataTransfer.effectAllowed = 'move'; } catch {}
    });
    document.addEventListener('dragend', () => {
      state.dragSheetPayload = '';
      if (typeof document !== 'undefined') {
        document.querySelectorAll('.is-dragging,.is-drag-over').forEach((el) => el.classList.remove('is-dragging', 'is-drag-over'));
      }
    });
    document.addEventListener('dragover', (ev) => {
      const zone = ev.target && ev.target.closest ? ev.target.closest('[data-pg-drop-bucket]') : null;
      if (!zone || !state.dragSheetPayload) return;
      const dParts = state.dragSheetPayload.split('|');
      const zParts = String(zone.dataset.pgDropBucket || '').split('|');
      if (dParts[1] !== zParts[0]) return;
      ev.preventDefault();
      zone.classList.add('is-drag-over');
    });
    document.addEventListener('dragleave', (ev) => {
      const zone = ev.target && ev.target.closest ? ev.target.closest('[data-pg-drop-bucket]') : null;
      if (zone) zone.classList.remove('is-drag-over');
    });
    document.addEventListener('drop', async (ev) => {
      if (!canEditGradingConfig()) return;
      const zone = ev.target && ev.target.closest ? ev.target.closest('[data-pg-drop-bucket]') : null;
      if (!zone || !state.dragSheetPayload) return;
      const dParts = state.dragSheetPayload.split('|');
      const zParts = String(zone.dataset.pgDropBucket || '').split('|');
      zone.classList.remove('is-drag-over');
      if (dParts[1] !== zParts[0]) return;
      ev.preventDefault();
      const shId = dParts[0];
      const cid = zParts[0];
      const targetCat = zParts[1] === 'final' ? 'final' : 'coursework';
      state.dragSheetPayload = '';
      if (shId && cid) await moveAssessmentToBucket(shId, cid, targetCat, triggerRender);
    });
  }

  async function moveAssessmentToBucket(sheetId, cid, targetCat, onUpdate) {
    if (!canEditGradingConfig()) return;
    const cleanCat = targetCat === 'final' ? 'final' : 'coursework';
    state.localAssessmentCategories = { ...state.localAssessmentCategories, [sheetId]: cleanCat };
    saveLocalAssessmentCategories(state.localAssessmentCategories);
    if (state.data && typeof state.data === 'object') {
      state.data.assessmentCategories = { ...(state.data.assessmentCategories || {}), [sheetId]: cleanCat };
      saveOfflineCache(state.data);
    }
    if (!isDesktopServerMode()) {
      notifyToast(cleanCat === 'final' ? 'تم نقل التقييم إلى الفاينال محلياً ✓' : 'تم نقل التقييم إلى أعمال السنة محلياً ✓');
      if (onUpdate) onUpdate();
      return;
    }
    if (onUpdate) onUpdate();
    try {
      const resp = await fetch('/api/grades/assessment-category', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          sheetId,
          canonicalCourseId: cid,
          category: cleanCat,
          autoUpdateSplit: true,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.ok) {
        state.localAssessmentCategories = sanitizeAssessmentCategoriesMap(data.assessmentCategories);
        saveLocalAssessmentCategories(state.localAssessmentCategories);
        state.localCourseConfigs = sanitizeCourseConfigsMap(data.courseGradeConfigs);
        saveLocalCourseConfigs(state.localCourseConfigs);
        if (state.data && typeof state.data === 'object') {
          state.data.assessmentCategories = data.assessmentCategories || {};
          state.data.courseGradeConfigs = data.courseGradeConfigs || {};
          state.data.courseAnalytics = data.courseAnalytics || {};
          saveOfflineCache(state.data);
        }
        notifyToast(cleanCat === 'final' ? 'نُقل إلى الفاينال وأُعيد حساب المجموع تلقائياً ✓' : 'نُقل إلى أعمال السنة وأُعيد حساب المجموع تلقائياً ✓');
      } else {
        notifyToast(data.error || 'تعذر نقل التقييم على السيرفر.');
      }
    } catch {
      notifyToast('تم النقل محلياً على هذا الجهاز ✓');
    }
    if (onUpdate) onUpdate();
  }

  async function saveCourseSplitOverride(cid, cwVal, fnVal, onUpdate) {
    if (!canEditGradingConfig()) return;
    const cw = getRound2(cwVal);
    const fn = getRound2(fnVal);
    state.localCourseConfigs = { ...state.localCourseConfigs, [cid]: { officialCourseworkMax: cw, officialFinalMax: fn } };
    saveLocalCourseConfigs(state.localCourseConfigs);
    if (state.data && typeof state.data === 'object') {
      state.data.courseGradeConfigs = { ...(state.data.courseGradeConfigs || {}), [cid]: { officialCourseworkMax: cw, officialFinalMax: fn } };
      saveOfflineCache(state.data);
    }
    state.openSplitEditorCid = '';
    const sum = getRound2(cw + fn);
    const note = sum !== 100 ? (' (مجموع مخصّص: ' + fmtNum(sum) + ')') : '';
    if (!isDesktopServerMode()) {
      notifyToast('تم حفظ التقسيمة محلياً على هذا الجهاز ✓' + note);
      if (onUpdate) onUpdate();
      return;
    }
    if (onUpdate) onUpdate();
    try {
      const resp = await fetch('/api/grades/course-config', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          canonicalCourseId: cid,
          officialCourseworkMax: cw,
          officialFinalMax: fn,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.ok) {
        state.localCourseConfigs = sanitizeCourseConfigsMap(data.courseGradeConfigs);
        saveLocalCourseConfigs(state.localCourseConfigs);
        if (state.data && typeof state.data === 'object') {
          state.data.courseGradeConfigs = data.courseGradeConfigs || {};
          state.data.courseAnalytics = data.courseAnalytics || {};
          saveOfflineCache(state.data);
        }
        notifyToast('تم حفظ التقسيمة وتحديث الإحصائيات ✓' + note);
      } else {
        notifyToast(data.error || 'تعذر حفظ التقسيمة على السيرفر — محفوظة محلياً.');
      }
    } catch {
      notifyToast('تم حفظ التقسيمة محلياً على هذا الجهاز ✓' + note);
    }
    if (onUpdate) onUpdate();
  }

  async function resetCourseSplitOverride(cid, onUpdate) {
    if (!canEditGradingConfig()) return;
    const nextLocal = { ...state.localCourseConfigs };
    if (cid) delete nextLocal[cid];
    else {
      for (const k of Object.keys(nextLocal)) delete nextLocal[k];
    }
    state.localCourseConfigs = nextLocal;
    saveLocalCourseConfigs(nextLocal);
    if (state.data && typeof state.data === 'object') {
      const nextSrv = { ...(state.data.courseGradeConfigs || {}) };
      if (cid) delete nextSrv[cid];
      else {
        for (const k of Object.keys(nextSrv)) delete nextSrv[k];
      }
      state.data.courseGradeConfigs = nextSrv;
      saveOfflineCache(state.data);
    }
    state.openSplitEditorCid = '';
    if (!isDesktopServerMode()) {
      notifyToast(cid ? 'تمت إعادة ضبط تقسيمة المادة ✓' : 'تمت إعادة ضبط جميع التقسيمات ✓');
      if (onUpdate) onUpdate();
      return;
    }
    if (onUpdate) onUpdate();
    try {
      const resp = await fetch('/api/grades/course-config', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify(cid ? { reset: true, canonicalCourseId: cid } : { reset: true }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.ok) {
        state.localCourseConfigs = sanitizeCourseConfigsMap(data.courseGradeConfigs);
        saveLocalCourseConfigs(state.localCourseConfigs);
        if (state.data && typeof state.data === 'object') {
          state.data.courseGradeConfigs = data.courseGradeConfigs || {};
          state.data.courseAnalytics = data.courseAnalytics || {};
          saveOfflineCache(state.data);
        }
        notifyToast(cid ? 'تمت إعادة ضبط تقسيمة المادة ✓' : 'تمت إعادة ضبط جميع التقسيمات ✓');
      }
    } catch {
      notifyToast('تمت إعادة الضبط محلياً ✓');
    }
    if (onUpdate) onUpdate();
  }

  global.MasarPersonalGrades = {
    state,
    renderSection,
    refreshFromServer,
    setSyncedData,
    bindEvents,
    saveOfflineCache,
    loadOfflineCache,
    normalizeClientUniversityId,
    isUniversityIdLocked,
    sanitizeDisplayName,
    clearCache,
    toAsciiDigits,
  };
})(typeof window !== 'undefined' ? window : globalThis);
