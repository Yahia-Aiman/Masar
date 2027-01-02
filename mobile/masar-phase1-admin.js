/* Masar Shared Module: Phase 1 Admin Control Center (Supabase-Native)
 * Provides:
 *  - 4-Mode Global Leaderboard Policy (`app_settings`)
 *  - 2-Layer Per-Course Grading Config (`course_grade_configs`, Layer 2 collapsed accordion)
 *  - Safe Grade Upload (`Draft -> Review -> Publish`) + Last 3 Batches Rollback
 *  - Registered Users & Identities (`Unbind ID`, `Inspect Student`)
 *  - Filterable Read-Only Audit Log Viewer & 1-Click JSON Backup
 * Byte-identical between app/ui/ and mobile/. Zero raw innerHTML, strict XSS escaping.
 */
(function (global) {
  'use strict';

  const state = {
    tab: 'policy', // 'policy' | 'batches' | 'users' | 'audit'
    loading: false,
    busy: false,
    error: '',
    toastFn: null,
    rerenderFn: null,
    context: null,
    offeringsDraft: {},
    settingsDraft: { default_leaderboard_mode: 'rank_only', min_courses_for_official_rank: '' },
    batches: [],
    batchOfferingId: '',
    batchJsonText: '',
    lastStaged: null,
    users: { profiles: [], identities: [] },
    usersSearch: '',
    inspectResult: null,
    auditLogs: [],
    auditActionFilter: '',
    auditTableFilter: '',
    loadedOnce: false,
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => (
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
    ));
  }

  function fmtNum(val) {
    if (val == null || !Number.isFinite(Number(val))) return '—';
    const r = Math.round((Number(val) + Number.EPSILON) * 100) / 100;
    return String(Object.is(r, -0) ? 0 : r);
  }

  function toast(msg) {
    if (typeof state.toastFn === 'function' && msg) {
      try { state.toastFn(String(msg)); } catch {}
    }
  }

  function rerender() {
    if (typeof state.rerenderFn === 'function') {
      try { state.rerenderFn(); } catch {}
    }
  }

  function getMeta(name) {
    if (typeof document === 'undefined') return '';
    const m = document.querySelector('meta[name="' + name + '"]');
    return m ? String(m.getAttribute('content') || '').trim() : '';
  }

  function isDesktopMode() {
    return typeof location !== 'undefined'
      && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
      && Boolean(getMeta('masar-token'));
  }

  function desktopHeaders(adminToken) {
    const h = { 'Content-Type': 'application/json' };
    const s = getMeta('masar-token');
    const c = getMeta('masar-csrf');
    if (s) h['X-Masar-Session'] = s;
    if (c) h['X-Masar-CSRF'] = c;
    const adm = adminToken || (global.MasarAdminStudio && global.MasarAdminStudio.state && global.MasarAdminStudio.state.adminToken) || '';
    if (adm) h['X-Masar-Admin-Token'] = adm;
    return h;
  }

  async function api(op, args) {
    const a = args || {};
    if (isDesktopMode()) {
      let url = '';
      let method = 'GET';
      let body = null;
      if (op === 'context') url = '/api/phase1/context?t=' + Date.now();
      else if (op === 'saveSettings') { url = '/api/phase1/admin/app-settings'; method = 'POST'; body = a; }
      else if (op === 'saveCourseConfig') { url = '/api/phase1/admin/course-config'; method = 'POST'; body = a; }
      else if (op === 'batches') {
        url = '/api/phase1/admin/batches?t=' + Date.now() + (a.offeringId ? '&offeringId=' + encodeURIComponent(a.offeringId) : '');
      }
      else if (op === 'stageBatch') { url = '/api/phase1/admin/stage-batch'; method = 'POST'; body = a; }
      else if (op === 'publishBatch') { url = '/api/phase1/admin/publish-batch'; method = 'POST'; body = a; }
      else if (op === 'rollbackBatch') { url = '/api/phase1/admin/rollback-batch'; method = 'POST'; body = a; }
      else if (op === 'users') url = '/api/phase1/admin/users?t=' + Date.now();
      else if (op === 'unbind') { url = '/api/phase1/admin/unbind'; method = 'POST'; body = a; }
      else if (op === 'inspect') { url = '/api/phase1/admin/inspect'; method = 'POST'; body = a; }
      else if (op === 'audit') {
        const sp = new URLSearchParams({ t: String(Date.now()) });
        if (a.action) sp.set('action', a.action);
        if (a.table) sp.set('table', a.table);
        url = '/api/phase1/admin/audit-logs?' + sp.toString();
      }
      else if (op === 'backup') url = '/api/phase1/admin/backup?t=' + Date.now();
      else return { ok: false, error: 'Unsupported op' };
      const resp = await fetch(url, {
        method,
        cache: 'no-store',
        headers: desktopHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      });
      return await resp.json().catch(() => ({ ok: false, error: 'تعذر قراءة استجابة السيرفر.' }));
    }

    const br = global.MasarSupabasePhase1;
    if (!br) return { ok: false, error: 'غير متصل بـ Supabase.' };
    if (op === 'context') return br.getContext();
    if (op === 'saveSettings') return br.adminUpdateAppSettings(a.id, a.cohort_id, a);
    if (op === 'saveCourseConfig') return br.adminUpdateCourseGradeConfig(a.course_offering_id, a);
    if (op === 'batches') return br.adminFetchGradeBatches(a.offeringId || '');
    if (op === 'stageBatch') return br.adminStageGradeBatch(a.course_offering_id, a.rows);
    if (op === 'publishBatch') return br.adminPublishGradeBatch(a.batch_id);
    if (op === 'rollbackBatch') return br.adminRollbackGradeBatch(a.batch_id);
    if (op === 'users') return br.adminFetchUsersAndIdentities();
    if (op === 'unbind') return br.adminUnbindStudentIdentity(a.student_identity_id, a.reason || '');
    if (op === 'inspect') return br.adminInspectStudent(a.target_identity_id, a.term_id);
    if (op === 'audit') return br.adminFetchAuditLogs(a.action || '', a.table || '');
    if (op === 'backup') return br.adminExportBackupJson();
    return { ok: false, error: 'Unsupported op' };
  }

  function hydrateDraftsFromContext(ctx) {
    const s = (ctx && ctx.app_settings) || {};
    state.settingsDraft = {
      id: s.id || '',
      cohort_id: s.cohort_id || '',
      default_leaderboard_mode: s.default_leaderboard_mode || 'rank_only',
      min_courses_for_official_rank: s.min_courses_for_official_rank == null ? '' : String(s.min_courses_for_official_rank),
      squads_enabled: s.squads_enabled !== false,
      max_squad_members: s.max_squad_members == null ? 15 : Number(s.max_squad_members),
      max_squads_per_student: s.max_squads_per_student == null ? 5 : Number(s.max_squads_per_student),
      max_pending_invites_per_squad: s.max_pending_invites_per_squad == null ? 20 : Number(s.max_pending_invites_per_squad),
    };
    const nextMap = {};
    const offs = (ctx && Array.isArray(ctx.offerings)) ? ctx.offerings : [];
    for (const o of offs) {
      const prev = state.offeringsDraft[o.id];
      nextMap[o.id] = {
        course_offering_id: o.id,
        canonical_id: o.canonical_id || '',
        course_code: o.course_code || '',
        title: o.title || '',
        graded_count: Number(o.graded_count || 0),
        official_coursework_max: Number(o.official_coursework_max || 60),
        official_final_max: Number(o.official_final_max != null ? o.official_final_max : 40),
        bonus_input_mode: o.bonus_input_mode === 'separate' ? 'separate' : 'merged',
        course_rank_metric: o.course_rank_metric === 'effective' ? 'effective' : 'raw',
        leaderboard_mode_override: o.leaderboard_mode_override || '',
        is_default_fallback: Boolean(o.is_default_fallback),
        coursework_components_json: Array.isArray(o.coursework_components_json)
          ? o.coursework_components_json.map((c) => ({ key: String(c.key || ''), label: String(c.label || ''), max: Number(c.max || 0) }))
          : [],
        layer2Open: prev ? Boolean(prev.layer2Open) : false,
      };
    }
    state.offeringsDraft = nextMap;
    if (!state.batchOfferingId && offs.length) {
      const firstGraded = offs.find((o) => Number(o.graded_count || 0) > 0) || offs[0];
      state.batchOfferingId = firstGraded.id;
    }
  }

  async function loadAll(opts) {
    state.loading = true;
    state.error = '';
    if (opts && opts.onRender) state.rerenderFn = opts.onRender;
    if (opts && opts.onToast) state.toastFn = opts.onToast;
    rerender();
    try {
      const ctx = await api('context');
      if (!ctx || !ctx.ok) {
        state.error = (ctx && ctx.error) || 'تعذر تحميل إعدادات Supabase.';
        return;
      }
      state.context = ctx;
      hydrateDraftsFromContext(ctx);
      state.loadedOnce = true;
      if (state.tab === 'batches') {
        const b = await api('batches', { offeringId: '' });
        if (b && b.ok) state.batches = b.batches || [];
      } else if (state.tab === 'users') {
        const u = await api('users');
        if (u && u.ok) state.users = { profiles: u.profiles || [], identities: u.identities || [] };
      } else if (state.tab === 'audit') {
        const a = await api('audit', { action: state.auditActionFilter, table: state.auditTableFilter });
        if (a && a.ok) state.auditLogs = a.logs || [];
      }
    } catch {
      state.error = 'تعذر الاتصال بالسيرفر.';
    } finally {
      state.loading = false;
      rerender();
    }
  }

  function renderPolicyTab() {
    const sd = state.settingsDraft;
    const modes = [
      ['rank_only', 'ترتيبك فقط (Rank-Only)'],
      ['bound_only', 'المسجلين بالـ ID فقط (Bound-ID Only)'],
      ['all_graded', 'الدفعة كلها (All Graded)'],
      ['both_student_toggle', 'الاثنين مع تبديل الطالب (Both Toggle)'],
    ];

    const isRankOnlyNow = sd.default_leaderboard_mode === 'rank_only';
    const globalCard = '<div class="p1a-card">' +
      '<div class="p1a-card-head"><div><h3>السياسة العامة لليدربورد وجروبات الصحاب</h3>' +
      '<small>الوضع الافتراضي <strong>Rank-Only</strong> يمنع إرسال أي صفوف زملاء من السيرفر.</small></div>' +
      '<div class="p1a-actions">' +
      '<button type="button" class="p1a-btn' + (isRankOnlyNow ? ' p1a-btn-primary' : '') + '" data-p1a="forceRankOnlyToggle"' + (state.busy ? ' disabled' : '') + '>' +
      (isRankOnlyNow ? 'وضع الخصوصية مفعّل ✓ (إيقاف)' : 'فرض وضع الخصوصية (Rank-Only للجميع)') +
      '</button>' +
      '<button type="button" class="p1a-btn p1a-btn-primary" data-p1a="saveSettings"' + (state.busy ? ' disabled' : '') + '>حفظ السياسة</button>' +
      '</div></div>' +
      '<div class="p1a-grid-2">' +
      '<label class="p1a-field"><span>الوضع الافتراضي</span><select data-p1a-s="default_leaderboard_mode">' +
      modes.map(([k, lbl]) => '<option value="' + k + '"' + (sd.default_leaderboard_mode === k ? ' selected' : '') + '>' + lbl + '</option>').join('') +
      '</select></label>' +
      '<label class="p1a-field"><span>الحد الأدنى للمواد للترتيب الرسمي (اختياري)</span>' +
      '<input type="number" min="1" max="20" step="1" dir="ltr" data-p1a-s="min_courses_for_official_rank" value="' + esc(sd.min_courses_for_official_rank) + '" placeholder="تلقائي (max-1)" /></label>' +
      '</div>' +
      '<div class="p1a-grid-4" style="margin-top:10px">' +
      '<label class="p1a-field" style="flex-direction:row;align-items:center;gap:8px;padding-top:18px">' +
      '<input type="checkbox" data-p1a-sb="squads_enabled"' + (sd.squads_enabled !== false ? ' checked' : '') + ' />' +
      '<span>تفعيل جروبات الصحاب الخاصة</span></label>' +
      '<label class="p1a-field"><span>أقصى عدد أعضاء بالجروب</span><input type="number" min="2" max="100" step="1" dir="ltr" data-p1a-s="max_squad_members" value="' + esc(sd.max_squad_members) + '" /></label>' +
      '<label class="p1a-field"><span>أقصى جروبات لكل طالب</span><input type="number" min="1" max="50" step="1" dir="ltr" data-p1a-s="max_squads_per_student" value="' + esc(sd.max_squads_per_student) + '" /></label>' +
      '<label class="p1a-field"><span>أقصى دعوات معلقة بالجروب</span><input type="number" min="1" max="100" step="1" dir="ltr" data-p1a-s="max_pending_invites_per_squad" value="' + esc(sd.max_pending_invites_per_squad) + '" /></label>' +
      '</div></div>';

    const offList = Object.values(state.offeringsDraft);
    const coursesHtml = offList.map((o) => {
      const total = Math.round((Number(o.official_coursework_max || 0) + Number(o.official_final_max || 0)) * 100) / 100;
      const comps = Array.isArray(o.coursework_components_json) ? o.coursework_components_json : [];
      const compSum = Math.round(comps.reduce((acc, c) => acc + (Number(c.max) || 0), 0) * 100) / 100;
      const compMismatch = comps.length > 0 && Math.abs(compSum - Number(o.official_coursework_max || 0)) > 0.001;

      const l2Rows = comps.map((c, idx) => (
        '<div class="p1a-comp-row">' +
        '<input type="text" placeholder="key (mid)" dir="ltr" value="' + esc(c.key) + '" data-p1a-comp-field="key" data-oid="' + esc(o.course_offering_id) + '" data-idx="' + idx + '" />' +
        '<input type="text" placeholder="الاسم (مثال: Midterm)" value="' + esc(c.label) + '" data-p1a-comp-field="label" data-oid="' + esc(o.course_offering_id) + '" data-idx="' + idx + '" />' +
        '<input type="number" min="0.5" step="0.5" placeholder="الدرجة" dir="ltr" value="' + esc(c.max) + '" data-p1a-comp-field="max" data-oid="' + esc(o.course_offering_id) + '" data-idx="' + idx + '" />' +
        '<button type="button" class="p1a-btn p1a-btn-sm p1a-btn-danger" data-p1a="rmComp" data-oid="' + esc(o.course_offering_id) + '" data-idx="' + idx + '">حذف</button>' +
        '</div>'
      )).join('');

      return '<div class="p1a-card">' +
        '<div class="p1a-card-head"><div>' +
        '<h3><bdi>' + esc(o.title) + '</bdi> <span class="p1a-chip"><bdi dir="ltr" class="tabular-nums">' + esc(o.course_code) + '</bdi></span>' +
        (o.is_default_fallback ? ' <span class="p1a-chip is-warn">Default split — verify</span>' : '') + '</h3>' +
        '<small>المرصودين: <bdi dir="ltr" class="tabular-nums">' + esc(o.graded_count) + '</bdi> طالب · المجموع: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(o.official_coursework_max)) + ' / ' + esc(fmtNum(o.official_final_max)) + ' (' + esc(fmtNum(total)) + ')</bdi>' +
        (total !== 100 ? ' <span class="p1a-note-inline">مجموع مخصّص</span>' : '') + '</small>' +
        '</div>' +
        '<div class="p1a-actions">' +
        '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="preset" data-oid="' + esc(o.course_offering_id) + '" data-v="60/40"><bdi dir="ltr" class="tabular-nums">60 / 40</bdi></button>' +
        '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="preset" data-oid="' + esc(o.course_offering_id) + '" data-v="50/50"><bdi dir="ltr" class="tabular-nums">50 / 50</bdi></button>' +
        '<button type="button" class="p1a-btn p1a-btn-sm p1a-btn-primary" data-p1a="saveCourse" data-oid="' + esc(o.course_offering_id) + '"' + (state.busy ? ' disabled' : '') + '>حفظ</button>' +
        '</div></div>' +
        '<div class="p1a-grid-4">' +
        '<label class="p1a-field"><span>أعمال السنة (CW Max)</span><input type="number" min="1" step="0.5" dir="ltr" data-p1a-c="official_coursework_max" data-oid="' + esc(o.course_offering_id) + '" value="' + esc(o.official_coursework_max) + '" /></label>' +
        '<label class="p1a-field"><span>الفاينال (Final Max)</span><input type="number" min="0" step="0.5" dir="ltr" data-p1a-c="official_final_max" data-oid="' + esc(o.course_offering_id) + '" value="' + esc(o.official_final_max) + '" /></label>' +
        '<label class="p1a-field"><span>وضع البونص</span><select data-p1a-c="bonus_input_mode" data-oid="' + esc(o.course_offering_id) + '"><option value="merged"' + (o.bonus_input_mode === 'merged' ? ' selected' : '') + '>مُدمج (merged)</option><option value="separate"' + (o.bonus_input_mode === 'separate' ? ' selected' : '') + '>منفصل (separate)</option></select></label>' +
        '<label class="p1a-field"><span>معيار الترتيب</span><select data-p1a-c="course_rank_metric" data-oid="' + esc(o.course_offering_id) + '"><option value="raw"' + (o.course_rank_metric === 'raw' ? ' selected' : '') + '>الأصلية (raw)</option><option value="effective"' + (o.course_rank_metric === 'effective' ? ' selected' : '') + '>المسقّفة (effective)</option></select></label>' +
        '</div>' +
        '<div class="p1a-grid-2">' +
        '<label class="p1a-field"><span>تجاوز وضع الليدربورد للمادة</span><select data-p1a-c="leaderboard_mode_override" data-oid="' + esc(o.course_offering_id) + '">' +
        '<option value=""' + (!o.leaderboard_mode_override ? ' selected' : '') + '>وراثة الوضع العام (Inherit)</option>' +
        modes.map(([k, lbl]) => '<option value="' + k + '"' + (o.leaderboard_mode_override === k ? ' selected' : '') + '>' + lbl + '</option>').join('') +
        '</select></label>' +
        '<div class="p1a-reminder">الفائض فوق سقف أعمال السنة لا يُرحّل أبداً للفاينال.</div>' +
        '</div>' +
        '<div class="p1a-accordion">' +
        '<button type="button" class="p1a-acc-btn" data-p1a="toggleL2" data-oid="' + esc(o.course_offering_id) + '" aria-expanded="' + (o.layer2Open ? 'true' : 'false') + '">' +
        '<span>تفصيل أعمال السنة (اختياري) · <bdi dir="ltr" class="tabular-nums">' + comps.length + '</bdi> مكون</span><span>' + (o.layer2Open ? '▴' : '▾') + '</span></button>' +
        (o.layer2Open
          ? '<div class="p1a-acc-body">' +
            (comps.length ? '<div class="p1a-sum-note' + (compMismatch ? ' is-warn' : ' is-ok') + '">مجموع المكونات: <bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(compSum)) + ' / ' + esc(fmtNum(o.official_coursework_max)) + '</bdi>' + (compMismatch ? ' — تحذير: غير مطابق لسقف أعمال السنة' : ' ✓ مطابق') + '</div>' : '') +
            l2Rows +
            '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="addComp" data-oid="' + esc(o.course_offering_id) + '">+ إضافة مكون (Add Component)</button>' +
            '</div>'
          : '') +
        '</div></div>';
    }).join('');

    return globalCard + coursesHtml;
  }

  function renderAnomalies(an) {
    if (!an || typeof an !== 'object') return '';
    const dups = Array.isArray(an.duplicate_ids) ? an.duplicate_ids : [];
    const dc = Array.isArray(an.double_count_mismatches) ? an.double_count_mismatches : [];
    const cwOv = Array.isArray(an.coursework_overflow) ? an.coursework_overflow : [];
    const fnOv = Array.isArray(an.final_overflow) ? an.final_overflow : [];
    const unm = Array.isArray(an.unmatched_ids) ? an.unmatched_ids : [];
    return '<div class="p1a-anomalies">' +
      '<span class="p1a-chip">إجمالي: <bdi dir="ltr" class="tabular-nums">' + esc(an.total_rows || 0) + '</bdi></span>' +
      '<span class="p1a-chip is-ok">صالح: <bdi dir="ltr" class="tabular-nums">' + esc(an.valid_count || 0) + '</bdi></span>' +
      '<span class="p1a-chip' + (dups.length ? ' is-bad' : '') + '">مكرر: <bdi dir="ltr" class="tabular-nums">' + dups.length + '</bdi></span>' +
      '<span class="p1a-chip' + (dc.length ? ' is-bad' : '') + '">Total≠Base+Bonus: <bdi dir="ltr" class="tabular-nums">' + dc.length + '</bdi></span>' +
      '<span class="p1a-chip' + (cwOv.length ? ' is-warn' : '') + '">فائض أعمال سنة: <bdi dir="ltr" class="tabular-nums">' + cwOv.length + '</bdi></span>' +
      '<span class="p1a-chip' + (fnOv.length ? ' is-warn' : '') + '">فائض فاينال: <bdi dir="ltr" class="tabular-nums">' + fnOv.length + '</bdi></span>' +
      '<span class="p1a-chip' + (unm.length ? ' is-warn' : '') + '">غير مطابق: <bdi dir="ltr" class="tabular-nums">' + unm.length + '</bdi></span>' +
      '</div>';
  }

  function renderBatchesTab() {
    const offs = Object.values(state.offeringsDraft);
    const offOpts = offs.map((o) => '<option value="' + esc(o.course_offering_id) + '"' + (state.batchOfferingId === o.course_offering_id ? ' selected' : '') + '>' + esc(o.title) + ' (' + esc(o.course_code) + ')</option>').join('');
    const stagedCard = state.lastStaged
      ? '<div class="p1a-card"><div class="p1a-card-head"><div><h3>مسودة جاهزة للمراجعة</h3><small>المسودة مخفية عن الطلاب تماماً حتى تضغط Publish.</small></div>' +
        '<button type="button" class="p1a-btn p1a-btn-primary" data-p1a="publishBatch" data-v="' + esc(state.lastStaged.batch_id) + '"' + (state.busy ? ' disabled' : '') + '>نشر الدفعة (Publish)</button></div>' +
        renderAnomalies(state.lastStaged.anomalies) + '</div>'
      : '';

    const pubSeen = {};
    const listHtml = (state.batches || []).map((b) => {
      const off = state.offeringsDraft[b.course_offering_id];
      let canRollback = false;
      if (b.status === 'published') {
        pubSeen[b.course_offering_id] = (pubSeen[b.course_offering_id] || 0) + 1;
        canRollback = pubSeen[b.course_offering_id] <= 3;
      }
      return '<div class="p1a-batch-row">' +
        '<div class="p1a-batch-meta"><strong><bdi>' + esc(off ? off.title : b.course_offering_id) + '</bdi></strong>' +
        '<span class="p1a-chip ' + (b.status === 'published' ? 'is-ok' : (b.status === 'draft' ? 'is-warn' : '')) + '">' + esc(b.status) + '</span>' +
        '<small>' + esc(String(b.created_at || '').slice(0, 16).replace('T', ' ')) + '</small></div>' +
        renderAnomalies(b.anomalies_json) +
        '<div class="p1a-actions">' +
        (b.status === 'draft' ? '<button type="button" class="p1a-btn p1a-btn-sm p1a-btn-primary" data-p1a="publishBatch" data-v="' + esc(b.id) + '"' + (state.busy ? ' disabled' : '') + '>Publish</button>' : '') +
        (canRollback ? '<button type="button" class="p1a-btn p1a-btn-sm p1a-btn-danger" data-p1a="rollbackBatch" data-v="' + esc(b.id) + '"' + (state.busy ? ' disabled' : '') + '>Rollback</button>' : '') +
        '</div></div>';
    }).join('');

    return '<div class="p1a-card">' +
      '<div class="p1a-card-head"><div><h3>رفع مسودة جديدة (Draft → Review → Publish)</h3>' +
      '<small>الصق صفوف JSON بصيغة [{"university_id":"...","raw_score":55,"final_score":null}] لفحص الـ anomalies قبل النشر.</small></div>' +
      '<button type="button" class="p1a-btn p1a-btn-primary" data-p1a="stageBatch"' + (state.busy ? ' disabled' : '') + '>حفظ كمسودة (Stage Draft)</button></div>' +
      '<label class="p1a-field"><span>المادة</span><select data-p1a-batch="offeringId">' + offOpts + '</select></label>' +
      '<label class="p1a-field"><span>صفوف الدرجات (JSON)</span><textarea class="p1a-textarea" dir="ltr" rows="4" data-p1a-batch="json" placeholder=\'[{"university_id":"2605560","raw_score":58,"final_score":null}]\'>' + esc(state.batchJsonText) + '</textarea></label>' +
      '</div>' +
      stagedCard +
      '<div class="p1a-card"><div class="p1a-card-head"><h3>آخر الدفعات (Rollback لآخر 3 دفعات منشورة)</h3>' +
      '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="refreshBatches">تحديث</button></div>' +
      (listHtml || '<small class="p1a-muted">لا توجد دفعات رفع مسجّلة بعد.</small>') +
      '</div>';
  }

  function renderUsersTab() {
    const q = String(state.usersSearch || '').trim().toLowerCase();
    const profs = (state.users && Array.isArray(state.users.profiles)) ? state.users.profiles : [];
    const ids = (state.users && Array.isArray(state.users.identities)) ? state.users.identities : [];
    const boundIds = ids.filter((x) => x.bound_user_id);
    const idByUid = {};
    for (const x of boundIds) idByUid[x.bound_user_id] = x;

    const filteredProfs = profs.filter((p) => {
      if (!q) return true;
      const bi = idByUid[p.user_id];
      return [p.display_name, p.email, bi ? bi.university_id : ''].join(' ').toLowerCase().includes(q);
    });

    const filteredIds = ids.filter((x) => {
      if (!q) return true;
      return [x.university_id, x.full_name].join(' ').toLowerCase().includes(q);
    }).slice(0, 40);

    const inspectCard = state.inspectResult && state.inspectResult.ok
      ? '<div class="p1a-card"><div class="p1a-card-head"><div><h3>معاينة الطالب: <bdi>' + esc(state.inspectResult.student.full_name) + '</bdi> (<bdi dir="ltr">' + esc(state.inspectResult.student.university_id) + '</bdi>)</h3>' +
        '<small>تمت المعاينة بدون ربط حساب الأدمن وسُجّلت في Audit Log.</small></div>' +
        '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="closeInspect">إغلاق</button></div>' +
        '<div class="p1a-list">' + (state.inspectResult.grades || []).map((g) => (
          '<div class="p1a-list-row"><strong><bdi>' + esc(g.course_title) + '</bdi></strong>' +
          '<span><bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(g.effective_score)) + ' / ' + esc(fmtNum(g.official_coursework_max)) + '</bdi>' +
          (Number(g.overflow_bonus || 0) > 0 ? ' · +<bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(g.overflow_bonus)) + '</bdi> فائض' : '') +
          ' · الفاينال: ' + (g.final_score == null ? 'قيد الرصد' : ('<bdi dir="ltr" class="tabular-nums">' + esc(fmtNum(g.final_score)) + '</bdi>')) + '</span></div>'
        )).join('') + '</div></div>'
      : '';

    return '<div class="p1a-card"><div class="p1a-card-head"><div><h3>المستخدمون المسجّلون (<bdi dir="ltr" class="tabular-nums">' + profs.length + '</bdi>) والربط (<bdi dir="ltr" class="tabular-nums">' + boundIds.length + '</bdi>)</h3>' +
      '<small>فك الربط اليدوي لأي تعارض ID مع تسجيل السبب في Audit Log.</small></div>' +
      '<div class="p1a-actions"><button type="button" class="p1a-btn p1a-btn-sm" data-p1a="backupJson"' + (state.busy ? ' disabled' : '') + '>1-Click JSON Backup</button>' +
      '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="refreshUsers">تحديث</button></div></div>' +
      '<input type="search" class="p1a-search" data-p1a-u="search" value="' + esc(state.usersSearch) + '" placeholder="بحث بالاسم أو الإيميل أو الرقم الجامعي..." />' +
      '<div class="p1a-list">' + filteredProfs.map((p) => {
        const bi = idByUid[p.user_id];
        return '<div class="p1a-list-row"><div><strong><bdi>' + esc(p.display_name || 'مستخدم') + '</bdi></strong><br><small dir="ltr">' + esc(p.email || p.user_id) + '</small></div>' +
          '<div class="p1a-actions">' +
          (bi ? '<span class="p1a-chip is-ok"><bdi dir="ltr" class="tabular-nums">' + esc(bi.university_id) + '</bdi></span>' +
            '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="inspect" data-v="' + esc(bi.id) + '">معاينة</button>' +
            '<button type="button" class="p1a-btn p1a-btn-sm p1a-btn-danger" data-p1a="unbind" data-v="' + esc(bi.id) + '">Unbind</button>'
            : '<span class="p1a-chip">بدون ID</span>') +
          '</div></div>';
      }).join('') + '</div></div>' +
      inspectCard +
      '<div class="p1a-card"><h3>سجلات الطلاب (أول 40 نتيجة مطابقة)</h3><div class="p1a-list">' +
      filteredIds.map((x) => (
        '<div class="p1a-list-row"><div><strong><bdi>' + esc(x.full_name) + '</bdi></strong> · <bdi dir="ltr" class="tabular-nums">' + esc(x.university_id) + '</bdi>' +
        (x.is_anonymous ? ' <span class="p1a-chip">مجهول</span>' : '') + '</div>' +
        '<div class="p1a-actions">' +
        '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="inspect" data-v="' + esc(x.id) + '">معاينة</button>' +
        (x.bound_user_id ? '<button type="button" class="p1a-btn p1a-btn-sm p1a-btn-danger" data-p1a="unbind" data-v="' + esc(x.id) + '">Unbind</button>' : '<span class="p1a-chip">غير مربوط</span>') +
        '</div></div>'
      )).join('') + '</div></div>';
  }

  function renderAuditTab() {
    const rows = (state.auditLogs || []).map((l) => (
      '<div class="p1a-list-row"><div><strong>' + esc(l.action) + '</strong> · <span class="p1a-chip">' + esc(l.target_table) + '</span>' +
      '<br><small dir="ltr">' + esc(String(l.created_at || '').slice(0, 19).replace('T', ' ')) + '</small></div>' +
      '<small dir="ltr" class="p1a-muted">' + esc(String(l.target_id || '').slice(0, 16)) + '</small></div>'
    )).join('');

    return '<div class="p1a-card"><div class="p1a-card-head"><div><h3>سجل التدقيق (Read-Only Audit Log)</h3>' +
      '<small>جميع عمليات الربط، فك الربط، المعاينة، النشر، التراجع والنسخ الاحتياطي.</small></div>' +
      '<button type="button" class="p1a-btn p1a-btn-sm" data-p1a="backupJson"' + (state.busy ? ' disabled' : '') + '>1-Click JSON Backup</button></div>' +
      '<div class="p1a-grid-3">' +
      '<input type="text" dir="ltr" placeholder="Filter action..." data-p1a-a="action" value="' + esc(state.auditActionFilter) + '" />' +
      '<input type="text" dir="ltr" placeholder="Filter table..." data-p1a-a="table" value="' + esc(state.auditTableFilter) + '" />' +
      '<button type="button" class="p1a-btn p1a-btn-sm p1a-btn-primary" data-p1a="refreshAudit">تطبيق الفلتر</button>' +
      '</div><div class="p1a-list">' + (rows || '<small class="p1a-muted">لا توجد أحداث مسجّلة حتى الآن.</small>') + '</div></div>';
  }

  function render(opts) {
    if (opts && opts.onRender) state.rerenderFn = opts.onRender;
    if (opts && opts.onToast) state.toastFn = opts.onToast;
    if (!state.loadedOnce && !state.loading) {
      void loadAll(opts);
    }
    const nav = '<div class="p1a-tabs" role="tablist">' +
      [
        ['policy', 'المواد والأوضاع'],
        ['batches', 'الرفع والنشر (Draft)'],
        ['users', 'المستخدمون وفك الربط'],
        ['audit', 'Audit Log & Backup'],
      ].map(([id, lbl]) => '<button type="button" role="tab" aria-selected="' + (state.tab === id) + '" class="p1a-tab' + (state.tab === id ? ' is-on' : '') + '" data-p1a="tab" data-v="' + id + '">' + lbl + '</button>').join('') +
      '</div>';
    const status = (state.error ? '<div class="p1a-err" role="alert">' + esc(state.error) + '</div>' : '') +
      (state.loading ? '<div class="p1a-muted">جاري التحميل من Supabase...</div>' : '');
    let body = '';
    if (state.tab === 'batches') body = renderBatchesTab();
    else if (state.tab === 'users') body = renderUsersTab();
    else if (state.tab === 'audit') body = renderAuditTab();
    else body = renderPolicyTab();
    return '<div class="p1a-wrap">' + nav + status + body + '</div>';
  }

  function downloadJson(obj, filename) {
    try {
      const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      toast('تعذر تحميل ملف النسخة الاحتياطية.');
    }
  }

  function bindEvents() {
    if (typeof document === 'undefined' || global.__masarP1AdminBound) return;
    global.__masarP1AdminBound = true;

    document.addEventListener('click', async (ev) => {
      const el = ev.target && ev.target.closest ? ev.target.closest('[data-p1a]') : null;
      if (!el) return;
      const act = el.dataset.p1a;
      const v = el.dataset.v || '';
      const oid = el.dataset.oid || '';

      if (act === 'tab') {
        state.tab = v || 'policy';
        rerender();
        if (state.tab === 'batches') {
          const b = await api('batches', { offeringId: '' });
          if (b && b.ok) state.batches = b.batches || [];
          rerender();
        } else if (state.tab === 'users') {
          const u = await api('users');
          if (u && u.ok) state.users = { profiles: u.profiles || [], identities: u.identities || [] };
          rerender();
        } else if (state.tab === 'audit') {
          const a = await api('audit', { action: state.auditActionFilter, table: state.auditTableFilter });
          if (a && a.ok) state.auditLogs = a.logs || [];
          rerender();
        }
      } else if (act === 'preset' && oid && state.offeringsDraft[oid]) {
        const parts = v.split('/');
        state.offeringsDraft[oid].official_coursework_max = Number(parts[0]);
        state.offeringsDraft[oid].official_final_max = Number(parts[1]);
        state.offeringsDraft[oid].is_default_fallback = false;
        rerender();
      } else if (act === 'toggleL2' && oid && state.offeringsDraft[oid]) {
        state.offeringsDraft[oid].layer2Open = !state.offeringsDraft[oid].layer2Open;
        rerender();
      } else if (act === 'addComp' && oid && state.offeringsDraft[oid]) {
        state.offeringsDraft[oid].coursework_components_json.push({ key: 'comp_' + (state.offeringsDraft[oid].coursework_components_json.length + 1), label: 'مكون جديد', max: 10 });
        rerender();
      } else if (act === 'rmComp' && oid && state.offeringsDraft[oid]) {
        const idx = parseInt(el.dataset.idx, 10);
        if (Number.isInteger(idx)) state.offeringsDraft[oid].coursework_components_json.splice(idx, 1);
        rerender();
      } else if (act === 'forceRankOnlyToggle') {
        const nextMode = state.settingsDraft.default_leaderboard_mode === 'rank_only' ? 'both_student_toggle' : 'rank_only';
        state.settingsDraft.default_leaderboard_mode = nextMode;
        state.busy = true; rerender();
        const res = await api('saveSettings', state.settingsDraft);
        state.busy = false;
        if (res && res.ok) {
          toast(nextMode === 'rank_only'
            ? 'تم فرض وضع الخصوصية (Rank-Only) على جميع الطلاب ✓'
            : 'تم فتح الوضع المرن (تبديل الطالب) ✓');
          if (global.MasarLeaderboardHub?.refreshFromServer) void global.MasarLeaderboardHub.refreshFromServer(rerender);
        } else toast((res && res.error) || 'تعذر الحفظ.');
        rerender();
      } else if (act === 'saveSettings') {
        state.busy = true; rerender();
        const res = await api('saveSettings', state.settingsDraft);
        state.busy = false;
        if (res && res.ok) {
          toast('تم حفظ سياسة الليدربورد العامة ✓');
          if (global.MasarLeaderboardHub?.refreshFromServer) void global.MasarLeaderboardHub.refreshFromServer(rerender);
        } else toast((res && res.error) || 'تعذر الحفظ.');
        rerender();
      } else if (act === 'saveCourse' && oid && state.offeringsDraft[oid]) {
        const o = state.offeringsDraft[oid];
        state.busy = true; rerender();
        const res = await api('saveCourseConfig', {
          course_offering_id: oid,
          canonical_id: o.canonical_id,
          official_coursework_max: Number(o.official_coursework_max),
          official_final_max: Number(o.official_final_max),
          bonus_input_mode: o.bonus_input_mode,
          course_rank_metric: o.course_rank_metric,
          leaderboard_mode_override: o.leaderboard_mode_override || null,
          is_default_fallback: false,
          coursework_components_json: o.coursework_components_json,
        });
        state.busy = false;
        if (res && res.ok) {
          o.is_default_fallback = false;
          toast('تم تحديث إعدادات ' + o.title + ' ✓');
          if (global.MasarLeaderboardHub?.refreshFromServer) void global.MasarLeaderboardHub.refreshFromServer(rerender);
        } else toast((res && res.error) || 'تعذر حفظ المادة.');
        rerender();
      } else if (act === 'stageBatch') {
        let parsed = null;
        try { parsed = JSON.parse(state.batchJsonText || '[]'); } catch { toast('صيغة JSON غير صالحة.'); return; }
        if (!Array.isArray(parsed) || !parsed.length) { toast('أدخل مصفوفة JSON غير فارغة.'); return; }
        state.busy = true; rerender();
        const res = await api('stageBatch', { course_offering_id: state.batchOfferingId, rows: parsed });
        state.busy = false;
        if (res && res.ok) {
          state.lastStaged = res;
          toast('تم حفظ المسودة وفحص الـ anomalies ✓');
          const b = await api('batches', { offeringId: '' });
          if (b && b.ok) state.batches = b.batches || [];
        } else toast((res && res.error) || 'تعذر تجهيز المسودة.');
        rerender();
      } else if (act === 'publishBatch' && v) {
        state.busy = true; rerender();
        const res = await api('publishBatch', { batch_id: v });
        state.busy = false;
        if (res && res.ok) {
          state.lastStaged = null;
          toast('تم نشر الدفعة بنجاح ✓ (' + (res.published_count || 0) + ' صف)');
          const b = await api('batches', { offeringId: '' });
          if (b && b.ok) state.batches = b.batches || [];
          if (global.MasarLeaderboardHub?.refreshFromServer) void global.MasarLeaderboardHub.refreshFromServer(rerender);
        } else toast((res && res.error) || 'تعذر نشر الدفعة.');
        rerender();
      } else if (act === 'rollbackBatch' && v) {
        if (typeof global.confirm === 'function' && !global.confirm('هل أنت متأكد من التراجع عن هذه الدفعة واستعادة اللقطة السابقة؟')) return;
        state.busy = true; rerender();
        const res = await api('rollbackBatch', { batch_id: v });
        state.busy = false;
        if (res && res.ok) {
          toast('تم التراجع واستعادة الدرجات السابقة ✓');
          const b = await api('batches', { offeringId: '' });
          if (b && b.ok) state.batches = b.batches || [];
          if (global.MasarLeaderboardHub?.refreshFromServer) void global.MasarLeaderboardHub.refreshFromServer(rerender);
        } else toast((res && res.error) || 'تعذر التراجع.');
        rerender();
      } else if (act === 'refreshBatches') {
        const b = await api('batches', { offeringId: '' });
        if (b && b.ok) state.batches = b.batches || [];
        rerender();
      } else if (act === 'refreshUsers') {
        const u = await api('users');
        if (u && u.ok) state.users = { profiles: u.profiles || [], identities: u.identities || [] };
        rerender();
      } else if (act === 'unbind' && v) {
        const ident = ((state.users && state.users.identities) || []).find((x) => String(x.id) === String(v));
        const prof = ident && ident.bound_user_id
          ? ((state.users && state.users.profiles) || []).find((p) => String(p.user_id) === String(ident.bound_user_id))
          : null;
        const confirmMsg = 'هل تريد فك ربط الرقم الجامعي نهائياً؟\n' +
          '• الحساب / الإيميل: ' + ((prof && prof.email) || (ident && ident.bound_user_id) || 'غير معروف') + '\n' +
          '• الرقم الجامعي: ' + ((ident && ident.university_id) || '—') + '\n' +
          '• الاسم الرسمي: ' + ((ident && (ident.admin_override_name || ident.full_name)) || '—') + '\n' +
          'سيتم مسح درجات الحساب، إعادة تعيين الوضع المجهول، وإزالة عضويات/دعوات جروبات الصحاب.';
        if (typeof global.confirm === 'function' && !global.confirm(confirmMsg)) return;
        const reason = typeof global.prompt === 'function' ? (global.prompt('سبب فك الربط (يُسجّل في Audit Log):', 'Manual conflict resolution') || '') : 'Admin unbind';
        state.busy = true; rerender();
        const res = await api('unbind', { student_identity_id: v, reason });
        state.busy = false;
        if (res && res.ok) {
          toast('تم فك ربط الرقم الجامعي ومسح ارتباطاته بنجاح ✓');
          const u = await api('users');
          if (u && u.ok) state.users = { profiles: u.profiles || [], identities: u.identities || [] };
        } else toast((res && res.error) || 'تعذر فك الربط.');
        rerender();
      } else if (act === 'inspect' && v) {
        const termId = state.context && state.context.active_term && state.context.active_term.id;
        const res = await api('inspect', { target_identity_id: v, term_id: termId });
        if (res && res.ok) state.inspectResult = res;
        else toast((res && res.error) || 'تعذر معاينة الطالب.');
        rerender();
      } else if (act === 'closeInspect') {
        state.inspectResult = null;
        rerender();
      } else if (act === 'refreshAudit') {
        const a = await api('audit', { action: state.auditActionFilter, table: state.auditTableFilter });
        if (a && a.ok) state.auditLogs = a.logs || [];
        rerender();
      } else if (act === 'backupJson') {
        state.busy = true; rerender();
        const res = await api('backup');
        state.busy = false;
        if (res && res.ok && res.snapshot) {
          const d = new Date().toISOString().slice(0, 10);
          downloadJson(res.snapshot, 'masar_backup_' + d + '.json');
          toast('تم تحميل النسخة الاحتياطية JSON ✓');
        } else toast((res && res.error) || 'تعذر تصدير النسخة الاحتياطية.');
        rerender();
      }
    });

    document.addEventListener('change', (ev) => {
      const t = ev.target;
      if (!t || !t.dataset) return;
      if (t.dataset.p1aSb) {
        state.settingsDraft[t.dataset.p1aSb] = Boolean(t.checked);
      } else if (t.dataset.p1aS) {
        state.settingsDraft[t.dataset.p1aS] = t.value;
      } else if (t.dataset.p1aC && t.dataset.oid && state.offeringsDraft[t.dataset.oid]) {
        const f = t.dataset.p1aC;
        const o = state.offeringsDraft[t.dataset.oid];
        o[f] = (f === 'official_coursework_max' || f === 'official_final_max') ? Number(t.value) : t.value;
      } else if (t.dataset.p1aBatch === 'offeringId') {
        state.batchOfferingId = t.value;
      }
    });

    document.addEventListener('input', (ev) => {
      const t = ev.target;
      if (!t || !t.dataset) return;
      if (t.dataset.p1aCompField && t.dataset.oid && state.offeringsDraft[t.dataset.oid]) {
        const idx = parseInt(t.dataset.idx, 10);
        const f = t.dataset.p1aCompField;
        const arr = state.offeringsDraft[t.dataset.oid].coursework_components_json;
        if (arr[idx]) arr[idx][f] = f === 'max' ? Number(t.value) : t.value;
      } else if (t.dataset.p1aBatch === 'json') {
        state.batchJsonText = t.value;
      } else if (t.dataset.p1aU === 'search') {
        state.usersSearch = t.value;
        rerender();
      } else if (t.dataset.p1aA === 'action') {
        state.auditActionFilter = t.value;
      } else if (t.dataset.p1aA === 'table') {
        state.auditTableFilter = t.value;
      }
    });
  }

  bindEvents();
  global.MasarPhase1Admin = { state, render, loadAll };
})(typeof window !== 'undefined' ? window : globalThis);
