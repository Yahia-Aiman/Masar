/* Masar Shared Module: Personal Grades Tracker (الدرجات) & Admin Grade-Sheet Uploader
 * Zero dependencies, zero inline event handlers, zero sample data, strict XSS escaping.
 * Byte-identical between app/ui/ and mobile/.
 */
(function (global) {
  'use strict';

  const LS_GRADES_CACHE = 'masar.mygrades.cache.v1';
  const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
  const COL_KEY_RE = /^col_\d+$/;
  const MAX_CLIENT_FILE_BYTES = 15 * 1024 * 1024;
  const ALLOWED_PG_INPUTS = new Set([
    'adminCourseId',
    'adminCustomCourse',
    'adminAssessmentOverride',
    'adminMaxOverride',
  ]);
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

  const state = {
    initialized: false,
    loading: false,
    editingProfile: false,
    showAdmin: false,
    offlineUsed: false,
    statusMsg: '',
    statusKind: '',
    data: null, // latest personal grades response
    // Admin state — token lives strictly in memory, NEVER persisted!
    adminToken: '',
    adminError: '',
    adminSheets: [],
    adminCourseId: '',
    adminCustomCourse: '',
    adminAssessmentOverride: '',
    adminMaxOverride: '',
    preview: null, // { format, assessments: [{ key, name, maxScore, selected }], rows: [...] }
    previewFilterFlagged: false,
    previewReplaceAll: false,
    busy: false,
  };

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

  function isDesktopServerMode() {
    return typeof location !== 'undefined' && (location.hostname === '127.0.0.1' || location.hostname === 'localhost') && Boolean(getSessionToken());
  }

  function apiHeaders(extra) {
    const h = { 'Content-Type': 'application/json', ...(extra || {}) };
    const tok = getSessionToken();
    if (tok) h['X-Masar-Session'] = tok;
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
    return '<section class="pg-onboard-card" aria-label="إدخال الرقم الجامعي">' +
      '<span class="pg-onboard-badge">خصوصية تامة — درجاتك أنت فقط</span>' +
      '<h2>' + (isEdit ? 'تعديل بياناتك الجامعية' : 'اعرض درجاتك تلقائياً') + '</h2>' +
      '<p>' + (isEdit
        ? 'يمكنك تصحيح الاسم أو الرقم الجامعي في أي وقت. يتم تحديث درجاتك المطابقة فوراً.'
        : 'أدخل اسمك بالكامل ورقمك الجامعي مرة واحدة فقط لعرض كل درجاتك في الكويزات والميدتيرم واللابات بشكل خاص وآمن. لن يظهر لك أي بيانات لأي طالب آخر.') + '</p>' +
      (state.statusMsg ? '<div class="pg-alert ' + esc(state.statusKind) + '">' + esc(state.statusMsg) + '</div>' : '') +
      '<form class="pg-form-grid" data-pg-form="profile">' +
      '<div class="pg-field"><label for="pgFullNameInput">الاسم بالكامل</label>' +
      '<input id="pgFullNameInput" name="fullName" type="text" dir="auto" required maxlength="140" value="' + esc(fullName) + '" placeholder="مثال: أحمد محمد علي" /></div>' +
      '<div class="pg-field"><label for="pgUnivIdInput">الرقم الجامعي (University ID)</label>' +
      '<input id="pgUnivIdInput" name="universityId" type="text" dir="ltr" required maxlength="15" value="' + esc(uid) + '" placeholder="مثال: 2505065" /></div>' +
      '<div class="pg-btn-row">' +
      '<button type="submit" class="pg-btn pg-btn-primary"' + (state.busy ? ' disabled' : '') + '>' + (state.busy ? 'جاري الحفظ...' : (isEdit ? 'حفظ التعديل وعرض درجاتي' : 'حفظ وعرض درجاتي')) + '</button>' +
      (isEdit ? '<button type="button" class="pg-btn" data-pg-act="cancelEditProfile">إلغاء</button>' : '') +
      (isDesktopServerMode() ? '<button type="button" class="pg-btn" data-pg-act="toggleAdmin">رفع شيت درجات (Admin)</button>' : '') +
      '</div></form></section>';
  }

  function renderCourseCard(card) {
    const clr = safeHexColor(card.color);
    const hasGrades = Boolean(card.hasPublishedGrades && Array.isArray(card.assessments) && card.assessments.length);
    const pct = Number(card.percentage || 0);
    const barClr = pctColor(pct);
    const headHtml = '<div class="pg-cc-head">' +
      '<div><h3><bdi>' + esc(card.courseName) + '</bdi></h3>' +
      (card.courseCode ? '<span class="pg-cc-code"><bdi>' + esc(card.courseCode) + '</bdi></span>' : '') +
      '</div>' +
      (hasGrades && card.gradedMaxTotal > 0
        ? '<div class="pg-cc-total" style="--bar-clr:' + barClr + '"><strong><bdi dir="ltr">' + esc(card.earnedTotal) + ' / ' + esc(card.gradedMaxTotal) + '</bdi></strong><span>' + esc(pct) + '%</span></div>'
        : '') +
      '</div>';

    if (!hasGrades) {
      return '<article class="pg-course-card" style="--cc:' + clr + '">' + headHtml +
        '<div class="pg-pending-note">لم تُنشر درجات لك في هذه المادة بعد — ستظهر تلقائياً هنا فور رفع الأدمن للشيت.</div></article>';
    }

    const barHtml = card.gradedMaxTotal > 0
      ? '<div class="pg-progress-track" role="progressbar" aria-valuenow="' + esc(pct) + '" aria-valuemin="0" aria-valuemax="100">' +
        '<div class="pg-progress-fill" style="width:' + Math.max(2, Math.min(100, pct)) + '%;--bar-clr:' + barClr + '"></div></div>'
      : '';

    const listHtml = '<div class="pg-assess-list">' + card.assessments.map((a) => {
      if (a.absent || a.score == null) {
        return '<div class="pg-assess-row"><span class="pg-assess-name"><bdi>' + esc(a.name) + '</bdi></span>' +
          '<span class="pg-absent-pill">غائب / لم تُرصد</span></div>';
      }
      const aPct = Number(a.percentage || 0);
      const aClr = pctColor(aPct);
      return '<div class="pg-assess-row"><span class="pg-assess-name"><bdi>' + esc(a.name) + '</bdi></span>' +
        '<span class="pg-assess-score" style="--bar-clr:' + aClr + '">' +
        '<bdi dir="ltr">' + esc(a.score) + ' / ' + esc(a.maxScore) + '</bdi>' +
        '<span class="pg-pct-pill">' + esc(aPct) + '%</span></span></div>';
    }).join('') + '</div>';

    return '<article class="pg-course-card" style="--cc:' + clr + '">' + headHtml + barHtml + listHtml + '</article>';
  }

  function renderAdminPanel(courses) {
    if (!state.adminToken) {
      return '<section class="pg-admin-card" aria-label="دخول الأدمن لرفع الدرجات">' +
        '<div class="between"><strong>لوحة رفع شيتات الدرجات (Admin)</strong>' +
        '<button type="button" class="pg-btn" data-pg-act="toggleAdmin">رجوع لدرجاتي</button></div>' +
        '<p style="margin:0;color:var(--sub);font-size:.84rem">أدخل كلمة مرور الأدمن لرفع ملفات PDF أو Excel أو CSV. لا يُحفظ الملف الكامل للطلاب أبداً.</p>' +
        (state.adminError ? '<div class="pg-alert err">' + esc(state.adminError) + '</div>' : '') +
        '<form class="pg-btn-row" data-pg-form="adminLogin">' +
        '<input type="password" name="passcode" required placeholder="كلمة مرور الأدمن" style="flex:1;min-width:180px;height:38px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(11,12,18,.88);color:var(--text);" />' +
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

    const sheetsHtml = state.adminSheets.length
      ? '<div class="pg-sheets-list"><strong>الشيتات المنشورة (' + (Number(state.adminSheets.length) || 0) + ')</strong>' +
        state.adminSheets.map((s) => (
          '<div class="pg-sheet-item">' +
          '<span><strong><bdi>' + esc(s.courseName) + '</bdi></strong> — <bdi>' + esc(s.assessmentName) + '</bdi> (من ' + esc(s.maxScore) + ') · ' + (Number(s.scoredCount) || 0) + '/' + (Number(s.recordCount) || 0) + ' طالب</span>' +
          '<button type="button" class="pg-btn pg-btn-danger" style="height:30px;padding:0 10px;font-size:.76rem" data-pg-act="delSheet" data-v="' + esc(s.id) + '">حذف</button>' +
          '</div>'
        )).join('') + '</div>'
      : '';

    return '<section class="pg-admin-card" aria-label="إدارة ورفع شيتات الدرجات">' +
      '<div class="pg-btn-row" style="justify-content:space-between;margin-top:0">' +
      '<strong>رفع شيت درجات (PDF / Excel .xlsx / CSV)</strong>' +
      '<div class="pg-btn-row" style="margin-top:0">' +
      '<button type="button" class="pg-btn" data-pg-act="toggleAdmin">عرض درجاتي</button>' +
      '<button type="button" class="pg-btn pg-btn-danger" data-pg-act="adminLogout">قفل الأدمن</button>' +
      '</div></div>' +
      (state.statusMsg ? '<div class="pg-alert ' + esc(state.statusKind) + '">' + esc(state.statusMsg) + '</div>' : '') +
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

    const idBar = '<div class="pg-id-bar">' +
      '<div class="pg-id-info">' +
      '<span class="pg-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
      '<div class="pg-id-meta"><strong><bdi>' + esc(profile.fullName || 'طالب مسار') + '</bdi></strong>' +
      '<span><bdi dir="ltr">ID: ' + esc(profile.universityId) + '</bdi>' +
      (state.offlineUsed ? '<span class="pg-pill-offline">أوفلاين — آخر نسخة محفوظة</span>' : '<span class="pg-pill-offline">خاص بك فقط</span>') +
      '</span></div></div>' +
      '<div class="pg-btn-row" style="margin-top:0">' +
      '<button type="button" class="pg-btn" data-pg-act="editProfile">تعديل البيانات</button>' +
      '<button type="button" class="pg-btn" data-pg-act="refresh"' + (state.loading ? ' disabled' : '') + '>' + (state.loading ? 'جاري التحديث...' : 'تحديث') + '</button>' +
      (isDesktopServerMode() ? '<button type="button" class="pg-btn pg-btn-primary" data-pg-act="toggleAdmin">رفع شيت درجات (Admin)</button>' : '') +
      '</div></div>';

    const statusHtml = state.statusMsg ? '<div class="pg-alert ' + esc(state.statusKind) + '">' + esc(state.statusMsg) + '</div>' : '';

    const kpisHtml = '<div class="pg-kpis">' +
      '<div class="pg-kpi"><small>المجموع التراكمي</small><strong><bdi dir="ltr">' + esc(summary.totalEarned) + ' / ' + esc(summary.totalGradedMax) + '</bdi></strong></div>' +
      '<div class="pg-kpi"><small>النسبة العامة</small><strong style="color:' + pctColor(summary.percentage) + '">' + esc(summary.percentage) + '%</strong></div>' +
      '<div class="pg-kpi"><small>التقييمات المرصودة</small><strong>' + esc(summary.assessmentCount) + '</strong></div>' +
      '<div class="pg-kpi"><small>المواد التي بها درجات</small><strong>' + esc(summary.courseCount) + '</strong></div>' +
      '</div>';

    const gridHtml = cards.length
      ? '<div class="pg-courses-grid">' + cards.map(renderCourseCard).join('') + '</div>'
      : '<div class="pg-pending-note">لا توجد درجات منشورة لرقمك الجامعي (' + esc(profile.universityId) + ') حتى الآن. عند نشر الأدمن لشيت أي مادة ستظهر درجاتك هنا تلقائياً.</div>';

    return '<div class="pg-wrap">' + idBar + statusHtml + kpisHtml + gridHtml + '</div>';
  }

  async function refreshFromServer(onUpdate) {
    if (!isDesktopServerMode()) {
      const cached = loadOfflineCache();
      if (cached) { state.data = cached; state.offlineUsed = true; }
      if (onUpdate) onUpdate();
      return;
    }
    state.loading = true;
    state.offlineUsed = false;
    try {
      const resp = await fetch('/api/grades/me', { headers: apiHeaders() });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.ok) {
        state.data = data;
        saveOfflineCache(data);
        state.statusMsg = '';
      } else {
        const cached = loadOfflineCache();
        if (cached) { state.data = cached; state.offlineUsed = true; }
        state.statusMsg = data.error || 'تعذر تحديث الدرجات.';
        state.statusKind = 'err';
      }
    } catch {
      const cached = loadOfflineCache();
      if (cached) { state.data = cached; state.offlineUsed = true; }
      state.statusMsg = 'لا يوجد اتصال — تم عرض آخر درجات محفوظة أوفلاين.';
      state.statusKind = 'err';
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
      } else if (resp.status === 401 || resp.status === 403) {
        state.adminToken = '';
        state.adminError = 'انتهت جلسة الأدمن — سجّل الدخول مجدداً.';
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
    if (typeof document === 'undefined' || global.__masarPgEventsBound) return;
    global.__masarPgEventsBound = true;

    const triggerRender = () => {
      const ctx = (getCtx && getCtx()) || {};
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
      } else if (act === 'refresh') {
        await refreshFromServer(triggerRender);
      } else if (act === 'toggleAdmin') {
        state.showAdmin = !state.showAdmin;
        state.statusMsg = '';
        state.adminError = '';
        if (state.showAdmin && state.adminToken) await loadAdminSheets(triggerRender);
        triggerRender();
      } else if (act === 'adminLogout') {
        state.adminToken = '';
        state.preview = null;
        state.adminSheets = [];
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
            await refreshFromServer();
          } else {
            if (resp.status === 401 || resp.status === 403) {
              state.adminToken = '';
              state.adminError = 'انتهت جلسة الأدمن — سجّل الدخول مجدداً.';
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
            await refreshFromServer();
          } else {
            if (resp.status === 401 || resp.status === 403) {
              state.adminToken = '';
              state.adminError = 'انتهت جلسة الأدمن — سجّل الدخول مجدداً.';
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
        const fullName = String(form.fullName ? form.fullName.value : '').trim();
        const universityId = String(form.universityId ? form.universityId.value : '').trim();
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
              state.statusMsg = 'تم حفظ بياناتك الجامعية بنجاح ✓';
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
            const prof = { fullName, universityId: cleanId, updatedAt: new Date().toISOString() };
            const prevCached = loadOfflineCache();
            const sameStudent = Boolean(prevCached && prevCached.profile && normalizeClientUniversityId(prevCached.profile.universityId) === cleanId);
            const base = sameStudent
              ? prevCached
              : { ok: true, courses: [], summary: { totalEarned: 0, totalGradedMax: 0, percentage: 0, assessmentCount: 0, courseCount: 0 } };
            const next = { ...base, needsOnboarding: false, profile: prof };
            state.data = next;
            saveOfflineCache(next);
            if (ctx.onProfileSaved) ctx.onProfileSaved(prof, next);
            state.editingProfile = false;
            state.statusMsg = 'تم حفظ رقمك الجامعي ✓';
            state.statusKind = 'ok';
          }
        } catch {
          state.statusMsg = 'تعذر حفظ البيانات — حاول مجدداً.';
          state.statusKind = 'err';
        } finally {
          state.busy = false;
          triggerRender();
        }
      } else if (kind === 'adminLogin') {
        const passcode = String(form.passcode ? form.passcode.value : '').trim();
        state.busy = true;
        state.adminError = '';
        triggerRender();
        try {
          const resp = await fetch('/api/catalog/admin/login', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ passcode }),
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
              state.adminToken = '';
              state.adminError = 'انتهت جلسة الأدمن — سجّل الدخول مجدداً.';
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
      if (t.dataset.pgInput && ALLOWED_PG_INPUTS.has(t.dataset.pgInput)) {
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
  }

  global.MasarPersonalGrades = {
    state,
    renderSection,
    refreshFromServer,
    bindEvents,
    saveOfflineCache,
    loadOfflineCache,
    normalizeClientUniversityId,
    toAsciiDigits,
  };
})(typeof window !== 'undefined' ? window : globalThis);
