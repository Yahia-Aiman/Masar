/* Masar Admin Studio — Theme-Native Protected Mode (shared Desktop & Mobile PWA) */
(function (global) {
  'use strict';

  const NAV_GROUPS = [
    {
      label: 'مساحة العمل',
      items: [
        ['home', 'نظرة عامة'],
        ['courses', 'المواد الدراسية'],
        ['content', 'المحتوى'],
        ['dates', 'المواعيد'],
        ['files', 'مدير الملفات'],
        ['grades', 'كشوف الدرجات'],
      ],
    },
    {
      label: 'النشر والمتابعة',
      items: [
        ['publish', 'مركز النشر'],
        ['sync', 'الربط والمزامنة'],
        ['users', 'المستخدمون والتشخيص'],
        ['log', 'سجل النشاط'],
      ],
    },
    {
      label: 'النظام',
      items: [
        ['health', 'صحة النظام'],
        ['trash', 'سلة المحذوفات'],
        ['settings', 'الإعدادات'],
      ],
    },
  ];

  const KIND_LABELS = {
    courses: 'مادة',
    content: 'محتوى',
    dates: 'موعد',
    files: 'ملف',
    grades: 'كشف درجات',
  };

  const state = {
    open: false,
    page: 'home',
    layout: 'rows',
    tab: 'all',
    search: '',
    courseFilter: '',
    pageNo: 0,
    inlineId: '',
    selected: new Set(),
    drawer: null, // { kind: 'edit'|'bulk'|'paste'|'publish'|'preview'|'search', data }
    sidebarOpen: false,
    adminToken: '',
    hasPasscode: true,
    unlocked: false,
    desktopAvailable: true,
    studio: { items: [], versions: [], schedules: [], activityLog: [], autosave: {} },
    catalogVersion: 0,
    cloudStatus: null,
    alerts: [],
    integrations: [],
    queue: null,
    health: null,
    activityEvents: [],
    storageFiles: [],
    storageSummary: null,
    logFilters: { q: '', severity: '', integration: '', from: '' },
    usersData: null,
    usersLoading: false,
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

  function apiHeaders(extra) {
    const h = { 'Content-Type': 'application/json', ...(extra || {}) };
    const sess = getSessionToken();
    if (sess) h['X-Masar-Session'] = sess;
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

  function filteredRows(kind) {
    const q = state.search.trim().toLowerCase();
    return getItems(kind, false)
      .filter((it) => {
        if (state.courseFilter && it.kind !== 'courses' && it.courseId !== state.courseFilter) return false;
        if (state.tab === 'draft' && it.status !== 'draft') return false;
        if (state.tab === 'published' && it.status !== 'published') return false;
        if (state.tab === 'pinned' && !it.pinned) return false;
        if (!q) return true;
        const hay = [it.title, getCourseName(it), it.draft && it.draft.code, it.draft && it.draft.instructor, it.draft && it.draft.location, it.draft && it.draft.type].join(' ').toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(a.id).localeCompare(String(b.id)));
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
    document.addEventListener('keydown', onGlobalKeydown);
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
      state.unlocked = Boolean(st.data.unlocked);
      if (state.unlocked) {
        const [res, csRes] = await Promise.all([
          apiReq('GET', '/api/admin/studio/state'),
          apiReq('GET', '/api/admin/studio/cloud-status'),
        ]);
        if (csRes && csRes.ok && csRes.data) {
          state.cloudStatus = csRes.data;
          state.alerts = Array.isArray(csRes.data.activeAlerts) ? csRes.data.activeAlerts : [];
          state.integrations = Array.isArray(csRes.data.integrations) ? csRes.data.integrations : [];
          state.queue = csRes.data.queueSummary || null;
        }
        if (state.page === 'log') {
          await loadActivityLogs();
        } else if (state.page === 'sync' || state.page === 'files') {
          const fsRes = await apiReq('GET', '/api/files/storage-status');
          if (fsRes.ok && fsRes.data) {
            state.storageFiles = Array.isArray(fsRes.data.files) ? fsRes.data.files : [];
            state.storageSummary = fsRes.data.summary || null;
          }
        } else if (state.page === 'health' && !state.health) {
          const hRes = await apiReq('GET', '/api/health/full');
          if (hRes.ok) state.health = hRes.data;
        }
        syncQueuePolling();
        if (res.ok && res.data && res.data.studio) {
          state.studio = res.data.studio;
          state.catalogVersion = Number(res.data.catalogVersion || 0);
          const activeIds = new Set(getItems('', false).map((x) => x.id));
          for (const sid of Array.from(state.selected)) {
            if (!activeIds.has(sid)) state.selected.delete(sid);
          }
        } else if (res.status === 401 || res.status === 403) {
          state.unlocked = false;
        }
      }
    } catch {
      state.desktopAvailable = false;
      state.error = 'تعذر الاتصال بخادم مسار المحلي.';
    } finally {
      state.loading = false;
      render();
    }
  }

  function open(opts) {
    ensureDom();
    if (opts && opts.adminToken) state.adminToken = String(opts.adminToken);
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
    if (drawerBackdrop) {
      drawerBackdrop.hidden = true;
      drawerBackdrop.innerHTML = '';
    }
  }

  function pageTitle(pg) {
    for (const grp of NAV_GROUPS) {
      for (const [id, lbl] of grp.items) if (id === pg) return lbl;
    }
    return 'نظرة عامة';
  }

  function renderAuthScreen() {
    if (!state.desktopAvailable) {
      return '<div class="mas-auth-card">' +
        '<h2>لوحة الإدارة المتكاملة (Admin Studio)</h2>' +
        '<p class="muted">' + esc(state.error || 'متاحة على نسخة الكمبيوتر فقط لحماية بيانات الأدمن.') + '</p>' +
        '<button type="button" class="primary" data-mas="close">العودة لوضع الطالب</button>' +
        '</div>';
    }
    const mode = state.hasPasscode ? 'login' : 'setup';
    return '<div class="mas-auth-card">' +
      '<h2>' + (mode === 'setup' ? 'إعداد كلمة مرور الأدمن' : 'فتح لوحة الإدارة المتكاملة') + '</h2>' +
      '<p class="muted">' + (mode === 'setup' ? 'عيّن كلمة مرور الأدمن لحماية التعديلات والنشر.' : 'أدخل كلمة مرور الأدمن للمتابعة.') + '</p>' +
      '<form data-mas-form="auth" data-auth-mode="' + mode + '">' +
      '<label class="field">كلمة مرور الأدمن<input type="password" name="passcode" required minlength="4" autocomplete="current-password"></label>' +
      (state.error ? '<p style="color:var(--bad);font-size:13px;margin:8px 0 0">' + esc(state.error) + '</p>' : '') +
      '<div class="row wrap" style="margin-top:14px">' +
      '<button type="submit" class="primary grow">' + (mode === 'setup' ? 'حفظ والدخول' : 'دخول الإدارة') + '</button>' +
      '<button type="button" class="outline" data-mas="close">وضع الطالب</button>' +
      '</div></form></div>';
  }

  function renderSidebar() {
    const draftCnt = getDraftCount();
    let html = '<aside class="mas-side' + (state.sidebarOpen ? ' is-open' : '') + '">';
    html += '<div class="mas-brand"><span>مسار</span><span class="mas-badge">إدارة</span></div>';
    for (const grp of NAV_GROUPS) {
      html += '<div class="mas-side-label">' + esc(grp.label) + '</div>';
      for (const [id, lbl] of grp.items) {
        const badge = id === 'publish' && draftCnt > 0 ? '<span class="mas-pill-count">' + draftCnt + '</span>' : '';
        html += '<button type="button" class="mas-nav-btn' + (state.page === id ? ' is-active' : '') + '" data-mas="go" data-v="' + id + '">' +
          '<span>' + esc(lbl) + '</span>' + badge + '</button>';
      }
    }
    html += '<div class="mas-side-foot">' +
      '<button type="button" class="soft wide" data-mas="close">وضع الطالب</button>' +
      '<button type="button" class="outline wide" data-mas="lock">قفل الإدارة</button>' +
      '</div></aside>';
    return html;
  }

  function fileCloudBadge(it) {
    if (!it || it.kind !== 'files') return '';
    const u = String((it.draft && it.draft.url) || (it.live && it.live.url) || '').trim();
    if (u.startsWith('/api/files/')) return '<span class="mas-status-pill is-draft" style="margin-inline-start:6px">محلي — يحتاج رفع</span>';
    try {
      const h = new URL(u).hostname.toLowerCase();
      if (h === 'drive.google.com' || h === 'docs.google.com') return '<span class="mas-status-pill is-published" style="margin-inline-start:6px">على Drive ✓</span>';
      if (h === 'sharepoint.com' || h.endsWith('.sharepoint.com') || h === 'onedrive.live.com' || h.endsWith('.onedrive.live.com')) return '<span class="mas-status-pill" style="margin-inline-start:6px;opacity:.75">رابط Teams فقط</span>';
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
        if (mode !== '' && mode !== 'drive' && mode !== 'deploy' && mode !== 'switch') return '';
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

  function renderTableOrCards(list, perPage) {
    const total = list.length;
    const maxPage = Math.max(0, Math.ceil(total / perPage) - 1);
    if (state.pageNo > maxPage) state.pageNo = maxPage;
    const startIdx = state.pageNo * perPage;
    const pageRows = list.slice(startIdx, startIdx + perPage);

    if (!total) {
      return '<div class="panel pad" style="text-align:center;color:var(--sub)">لا توجد عناصر مطابقة حالياً.</div>';
    }

    let body = '';
    if (state.layout === 'cards') {
      body = '<div class="mas-cards-grid">' + pageRows.map((it) => {
        const sel = state.selected.has(it.id);
        const cColor = getCourseColor(it);
        return '<article class="mas-card' + (sel ? ' is-selected' : '') + '" style="--c:' + esc(cColor) + '">' +
          '<div class="space"><div class="row tight">' +
          '<input type="checkbox" data-mas-check="' + esc(it.id) + '"' + (sel ? ' checked' : '') + ' aria-label="تحديد ' + esc(it.title) + '">' +
          '<span class="mas-folder-dot">' + esc((KIND_LABELS[it.kind] || 'ع')[0]) + '</span></div>' +
          '<span class="mas-status-pill is-' + esc(it.status) + '">' + (it.status === 'published' ? 'منشور' : 'مسودة') + '</span></div>' +
          '<button type="button" class="mas-title-btn" data-mas="edit" data-v="' + esc(it.id) + '"><bdi>' + esc(it.title) + '</bdi></button>' +
          fileCloudBadge(it) +
          '<small class="muted">' + esc(getCourseName(it)) + ' · ' + esc(KIND_LABELS[it.kind] || '') + '</small>' +
          '<div class="row tight wrap">' +
          '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="edit" data-v="' + esc(it.id) + '">تعديل</button>' +
          (it.status === 'draft' ? '<button type="button" class="soft" style="height:32px;padding:0 10px;font-size:12px" data-mas="pubOne" data-v="' + esc(it.id) + '">نشر</button>' : '') +
          '</div></article>';
      }).join('') + '</div>';
    } else {
      const allPageChecked = pageRows.length > 0 && pageRows.every((r) => state.selected.has(r.id));
      body = '<div class="mas-table-wrap"><table class="mas-table"><thead><tr>' +
        '<th style="width:36px"><input type="checkbox" data-mas-check="__ALL__"' + (allPageChecked ? ' checked' : '') + ' aria-label="تحديد كل المعروض"></th>' +
        '<th>العنوان (انقر للتعديل السريع)</th><th>المادة</th><th>النوع</th><th>الحالة</th><th style="width:155px">إجراءات</th>' +
        '</tr></thead><tbody>' + pageRows.map((it) => {
          const sel = state.selected.has(it.id);
          const titleCell = state.inlineId === it.id
            ? '<input class="mas-inline-input" data-mas-inline="' + esc(it.id) + '" value="' + esc(it.title) + '" aria-label="تعديل العنوان">'
            : '<button type="button" class="mas-title-btn" data-mas="inlineStart" data-v="' + esc(it.id) + '"><bdi>' + esc(it.title) + '</bdi></button>';
          return '<tr class="' + (sel ? 'is-selected' : '') + '">' +
            '<td><input type="checkbox" data-mas-check="' + esc(it.id) + '"' + (sel ? ' checked' : '') + ' aria-label="تحديد"></td>' +
            '<td>' + titleCell + fileCloudBadge(it) + '</td>' +
            '<td><bdi>' + esc(getCourseName(it)) + '</bdi></td>' +
            '<td>' + esc((it.draft && it.draft.type) || KIND_LABELS[it.kind] || '') + '</td>' +
            '<td><span class="mas-status-pill is-' + esc(it.status) + '">' + (it.status === 'published' ? 'منشور' : 'مسودة') + '</span></td>' +
            '<td><div class="row tight">' +
            '<button type="button" class="outline" style="height:30px;padding:0 9px;font-size:12px" data-mas="edit" data-v="' + esc(it.id) + '">تفاصيل</button>' +
            (it.status === 'draft' ? '<button type="button" class="soft" style="height:30px;padding:0 9px;font-size:12px" data-mas="pubOne" data-v="' + esc(it.id) + '">نشر</button>' : '') +
            '<button type="button" class="ico" style="width:30px;height:30px;color:var(--bad)" data-mas="trashOne" data-v="' + esc(it.id) + '" title="نقل للسلة" aria-label="نقل للسلة">×</button>' +
            '</div></td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    const from = startIdx + 1;
    const to = Math.min(total, startIdx + pageRows.length);
    return body + '<div class="mas-pager">' +
      '<span>عرض ' + from + '–' + to + ' من ' + total + '</span>' +
      '<div class="row tight">' +
      '<button type="button" class="outline" style="height:32px;padding:0 10px" data-mas="pgPrev"' + (state.pageNo <= 0 ? ' disabled' : '') + '>السابق</button>' +
      '<button type="button" class="outline" style="height:32px;padding:0 10px" data-mas="pgNext"' + (state.pageNo >= maxPage ? ' disabled' : '') + '>التالي</button>' +
      '</div></div>';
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
          if (state.page === 'sync' && !state.inlineId) render();
          syncQueuePolling();
        }
      }, 2500);
    }
  }

  async function loadActivityLogs() {
    const f = state.logFilters;
    const qs = new URLSearchParams();
    if (f.q) qs.set('q', f.q);
    if (f.severity) qs.set('severity', f.severity);
    if (f.integration) qs.set('integration', f.integration);
    if (f.from) qs.set('from', f.from);
    const r = await apiReq('GET', '/api/activity/logs?' + qs.toString());
    if (r.ok && r.data) state.activityEvents = Array.isArray(r.data.events) ? r.data.events : [];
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
    if (code === 'connected_ready' || code === 'healthy' || code === 'completed') return 'is-ok';
    if (code === 'failed' || code === 'needs_reauth' || code === 'session_expired' || code === 'authorization_revoked') return 'is-bad';
    if (code === 'syncing' || code === 'uploading' || code === 'preparing' || code === 'verifying' || code === 'info') return 'is-info';
    return 'is-warn';
  }

  function renderAlertBar() {
    const list = Array.isArray(state.alerts) ? state.alerts : [];
    if (!list.length) return '';
    return '<div class="mas-alert-bar" role="alert">' + list.slice(0, 4).map((a) => {
      const act = a.recoveryAction;
      const sevCls = a.severity === 'critical' || a.severity === 'error' ? ' is-' + esc(a.severity) : '';
      const btnHtml = act && act.type
        ? '<button type="button" class="primary" style="height:34px;padding:0 12px;font-size:12.5px" data-mas="alertAction" data-v="' + esc(act.type) + '">' + esc(act.label || 'إصلاح الآن') + '</button>'
        : '';
      return '<div class="mas-alert-item' + sevCls + '">' +
        '<div class="mas-alert-msg"><strong>' + esc(a.userMessage) + '</strong>' +
        (a.errorCode ? '<small>رمز: ' + esc(a.errorCode) + (a.count > 1 ? ' · تكرر ' + a.count + ' مرات' : '') + '</small>' : '') +
        '</div><div class="row tight">' + btnHtml +
        '<button type="button" class="ico" style="width:30px;height:30px" data-mas="dismissAlert" data-v="' + esc(a.alertId || a.alertKey) + '" aria-label="إغلاق التنبيه">×</button>' +
        '</div></div>';
    }).join('') + '</div>';
  }

  function renderCloudCommandCard() {
    const cs = state.cloudStatus;
    const dr = (cs && cs.drive) || {};
    const gr = (cs && cs.grades) || {};
    const cl = (cs && cs.cloud) || {};
    const lv = (cs && cs.localVersion) || {};
    const dReady = Number(dr.driveReadyCount || 0);
    const dTotal = Number(dr.totalFiles || 0);
    const dLocal = Number(dr.localPendingCount || 0);
    const dExt = Number(dr.externalOnlyCount || 0);
    const dMissLoc = Number(dr.missingLocalCount || 0);
    const dFail = Number(dr.failedUploadCount || 0);
    return '<section class="panel pad" style="margin-bottom:18px;display:grid;gap:12px">' +
      '<div class="space" style="flex-wrap:wrap;gap:8px">' +
      '<div><h2 style="font-size:15.5px;margin:0">مركز التحكم السحابي و Google Drive</h2>' +
      '<small class="muted">' + (cl.signedIn ? ('متصل بحساب ' + esc(cl.email || cl.projectId)) : 'غير مسجّل دخول بحساب Google') +
      ' · الكتالوج v' + state.catalogVersion + (lv.build ? (' · بناء ' + esc(lv.build)) : '') + '</small></div>' +
      '<div class="row tight wrap">' +
      '<span class="mas-status-pill is-published">على Drive: ' + dReady + ' / ' + dTotal + '</span>' +
      (dLocal > 0 ? '<span class="mas-status-pill is-draft">متاح بانتظار الرفع: ' + dLocal + '</span>' : '') +
      (dFail > 0 ? '<span class="mas-state-badge is-bad">فشل: ' + dFail + '</span>' : '') +
      (dMissLoc > 0 ? '<span class="mas-state-badge is-warn">مفقود محلياً: ' + dMissLoc + '</span>' : '') +
      (dExt > 0 ? '<span class="mas-status-pill">روابط Teams فقط: ' + dExt + '</span>' : '') +
      '<span class="mas-status-pill">كشوف الدرجات: ' + Number(gr.sheetCount || 0) + '</span>' +
      '</div></div>' +
      '<div class="row tight wrap">' +
      '<button type="button" class="primary" data-mas="openImportGeneral">استيراد مجلد General (ZIP / مجلد)</button>' +
      '<button type="button" class="soft" data-mas="mirrorDrive">رفع الملفات الناقصة إلى Google Drive' + (dLocal > 0 ? ' (' + dLocal + ')' : '') + '</button>' +
      '<button type="button" class="outline" data-mas="pushCloudAll">نشر الكتالوج والدرجات للسحابة</button>' +
      '<button type="button" class="outline" data-mas="deployWeb">تحديث موقع الموبايل</button>' +
      '</div></section>';
  }

  function renderHome() {
    const cCnt = getItems('courses', false).length;
    const lCnt = getItems('content', false).length;
    const dCnt = getItems('dates', false).length;
    const fCnt = getItems('files', false).length;
    const draftCnt = getDraftCount();
    const recent = filteredRows('');
    return '<div class="mas-head"><div><h1>نظرة عامة</h1><small>إصدار الكتالوج المنشور: v' + state.catalogVersion + ' · مسودات بانتظار النشر: ' + draftCnt + ' · وضع الطالب منفصل وآمن</small></div>' +
      '<div class="row tight wrap">' +
      '<button type="button" class="primary" data-mas="new" data-v="courses">+ إضافة جديدة</button>' +
      '<button type="button" class="soft" data-mas="go" data-v="publish">مراجعة النشر (' + draftCnt + ')</button>' +
      '</div></div>' +
      '<div class="mas-shortcuts">' +
      '<button type="button" class="mas-shortcut-card" data-mas="go" data-v="courses"><strong>' + cCnt + '</strong><span>المواد الدراسية</span></button>' +
      '<button type="button" class="mas-shortcut-card" data-mas="go" data-v="content"><strong>' + lCnt + '</strong><span>المحتوى والمحاضرات</span></button>' +
      '<button type="button" class="mas-shortcut-card" data-mas="go" data-v="dates"><strong>' + dCnt + '</strong><span>المواعيد والامتحانات</span></button>' +
      '<button type="button" class="mas-shortcut-card" data-mas="go" data-v="files"><strong>' + fCnt + '</strong><span>مدير الملفات</span></button>' +
      '</div>' +
      renderCloudCommandCard() +
      '<h2 style="font-size:16px;margin-bottom:10px">آخر التعديلات</h2>' +
      renderTableOrCards(recent, 5);
  }

  function renderSection(kind) {
    const list = filteredRows(kind);
    const courseOpts = '<option value="">كل المواد</option>' + getItems('courses', false).map((c) => (
      '<option value="' + esc(c.id) + '"' + (state.courseFilter === c.id ? ' selected' : '') + '>' + esc(c.title) + '</option>'
    )).join('');
    const bulkBar = state.selected.size > 0
      ? '<div class="mas-bulk-bar"><span>تم تحديد <strong>' + state.selected.size + '</strong> عنصر</span>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="outline" style="height:32px;padding:0 10px" data-mas="openBulk">تعديل جماعي</button>' +
        '<button type="button" class="soft" style="height:32px;padding:0 10px" data-mas="pubSelected">نشر المحدد</button>' +
        '<button type="button" class="danger" style="height:32px;padding:0 10px" data-mas="trashSelected">نقل للسلة</button>' +
        '<button type="button" class="outline" style="height:32px;padding:0 10px" data-mas="clearSel">إلغاء</button>' +
        '</div></div>'
      : '';
    const extraGradeBtn = kind === 'grades'
      ? '<button type="button" class="outline" data-mas="openLegacyGrades">رفع / تحليل PDF أو Excel</button>'
      : (kind === 'files'
        ? '<button type="button" class="soft" data-mas="openImportGeneral">استيراد مجلد General (ZIP / مجلد)</button>'
        : '');
    return '<div class="mas-head"><div><h1>' + esc(pageTitle(kind)) + '</h1><small>انقر على أي عنوان لتعديل سريع، أو «تفاصيل» للدرج الجانبي.</small></div>' +
      '<div class="row tight wrap">' +
      extraGradeBtn +
      '<button type="button" class="outline" data-mas="openPaste" data-v="' + kind + '">لصق من جدول</button>' +
      '<button type="button" class="primary" data-mas="new" data-v="' + kind + '">+ إضافة ' + esc(KIND_LABELS[kind] || '') + '</button>' +
      '</div></div>' +
      '<div class="mas-toolbar">' +
      '<div class="mas-tabs">' +
      [['all', 'الكل'], ['draft', 'مسودة'], ['published', 'منشور'], ['pinned', 'مثبّت']].map(([k, lbl]) => (
        '<button type="button" class="mas-tab' + (state.tab === k ? ' is-on' : '') + '" data-mas="tab" data-v="' + k + '">' + lbl + '</button>'
      )).join('') + '</div>' +
      '<div class="row tight wrap">' +
      '<input class="mas-filter-input" data-mas-filter="search" value="' + esc(state.search) + '" placeholder="بحث..." aria-label="بحث في القسم">' +
      (kind !== 'courses' ? '<select class="mas-filter-input" style="width:auto;min-width:140px" data-mas-filter="course" aria-label="تصفية المادة">' + courseOpts + '</select>' : '') +
      '<button type="button" class="outline" style="height:38px;padding:0 12px" data-mas="toggleLayout">' + (state.layout === 'rows' ? 'عرض كروت' : 'عرض جدول') + '</button>' +
      '</div></div>' +
      bulkBar +
      renderTableOrCards(list, 9);
  }

  function renderPublishCenter() {
    const drafts = getItems('', false).filter((it) => it.status === 'draft');
    const schedules = Array.isArray(state.studio.schedules) ? state.studio.schedules : [];
    const versions = Array.isArray(state.studio.versions) ? state.studio.versions : [];
    const pendingScheds = schedules.filter((s) => s.status === 'pending');
    const failedScheds = schedules.filter((s) => s.status === 'failed');
    const recentExecScheds = schedules.filter((s) => s.status === 'executed').slice(0, 5);

    let html = '<div class="mas-head"><div><h1>مركز النشر</h1><small>مسودات معلّقة: ' + drafts.length + ' · إصدار الكتالوج الحالي: v' + state.catalogVersion + '</small></div>' +
      '<div class="row tight wrap">' +
      '<button type="button" class="outline" data-mas="previewStudent">معاينة الطالب الآمنة</button>' +
      (drafts.length ? '<button type="button" class="soft" data-mas="openSchedule">جدولة نشر</button><button type="button" class="primary" data-mas="pubAllDrafts">نشر كل المسودات (' + drafts.length + ')</button>' : '') +
      '</div></div>';

    const pr = (state.cloudStatus && state.cloudStatus.publishReadiness) || {};
    html += '<section class="panel pad" style="margin-bottom:14px"><div class="row tight wrap">' +
      '<span class="mas-state-badge is-info">الإصدار المنشور: v' + Number(pr.publishedVersion || state.catalogVersion) + '</span>' +
      '<span class="mas-state-badge ' + (drafts.length ? 'is-warn' : 'is-ok') + '">مسودات غير منشورة: ' + drafts.length + '</span>' +
      '<span class="mas-state-badge ' + (Number(pr.drivePendingUploads || 0) > 0 ? 'is-warn' : 'is-ok') + '">ملفات بانتظار Drive: ' + Number(pr.drivePendingUploads || 0) + '</span>' +
      '<span class="mas-state-badge ' + (pr.mobileWebStatus === 'up_to_date' ? 'is-ok' : 'is-warn') + '">موقع الموبايل: ' + (pr.mobileWebStatus === 'up_to_date' ? 'محدّث ✓' : pr.mobileWebStatus === 'outdated' ? 'يحتاج تحديث' : 'غير مفحوص') + '</span>' +
      '</div><small class="muted" style="display:block;margin-top:8px">ملاحظة: رفع الملفات إلى Google Drive لا ينشر المسودات أو الدرجات تلقائياً للطلاب — النشر يبقى دائماً بقرارك الصريح.</small></section>';

    html += '<section class="panel pad" style="margin-bottom:16px"><h2 style="margin-bottom:10px">المسودات الجاهزة للنشر (' + drafts.length + ')</h2>';
    if (!drafts.length) {
      html += '<p class="muted">لا توجد مسودات غير منشورة حالياً.</p>';
    } else {
      html += drafts.map((d) => (
        '<div class="mas-diff-row"><div><strong><bdi>' + esc(d.title) + '</bdi></strong><br><small class="muted">' + esc(getCourseName(d)) + ' · ' + esc(KIND_LABELS[d.kind] || '') + ' · مراجعة #' + (d.revision || 1) + '</small></div>' +
        '<div class="row tight"><button type="button" class="outline" style="height:32px;padding:0 10px" data-mas="edit" data-v="' + esc(d.id) + '">مراجعة</button>' +
        '<button type="button" class="primary" style="height:32px;padding:0 10px" data-mas="pubOne" data-v="' + esc(d.id) + '">نشر الآن</button></div></div>'
      )).join('');
    }
    html += '</section>';

    html += '<section class="panel pad" style="margin-bottom:16px"><h2 style="margin-bottom:10px">النشر المجدول (' + pendingScheds.length + ')</h2>' +
      '<small class="muted" style="margin-bottom:8px;display:block">يعمل طالما خادم مسار المحلي قيد التشغيل. المواعيد الفائتة تُنفَّذ عند إعادة التشغيل بعد التحقق من الإصدار.</small>';
    if (!pendingScheds.length && !failedScheds.length) {
      html += '<p class="muted">لا توجد عمليات نشر مجدولة.</p>';
    } else {
      html += pendingScheds.map((s) => (
        '<div class="mas-diff-row"><div><strong>' + (s.itemIds ? s.itemIds.length : 0) + ' عنصر</strong><br><small class="muted" dir="ltr">' + esc(s.scheduledAt) + '</small></div>' +
        '<button type="button" class="danger" style="height:30px;padding:0 10px;font-size:12px" data-mas="cancelSched" data-v="' + esc(s.id) + '">إلغاء</button></div>'
      )).join('');
      html += failedScheds.map((s) => (
        '<div class="mas-diff-row"><div><strong style="color:var(--danger,#ef4444)">فشلت جدولة (' + (s.itemIds ? s.itemIds.length : 0) + ' عنصر)</strong><br><small class="muted">' + esc(s.error || 'تعارض إصدار أو خطأ') + '</small><br><small class="muted" dir="ltr">' + esc(s.scheduledAt) + '</small></div>' +
        '<span class="mas-status-pill is-draft">فشلت</span></div>'
      )).join('');
    }
    if (recentExecScheds.length) {
      html += '<small class="muted" style="display:block;margin-top:10px">آخر عمليات مجدولة نُفّذت: ' + recentExecScheds.length + '</small>';
    }
    html += '</section>';

    html += '<section class="panel pad"><h2 style="margin-bottom:10px">تاريخ الإصدارات والاستعادة</h2>';
    if (!versions.length) {
      html += '<p class="muted">لم يُنشَأ أي إصدار نشر بعد.</p>';
    } else {
      html += versions.slice(0, 20).map((v) => (
        '<div class="mas-diff-row"><div><strong>كتالوج v' + esc(v.catalogVersion) + '</strong> · ' + (v.itemIds ? v.itemIds.length : 0) + ' عنصر<br><small class="muted" dir="ltr">' + esc(v.at) + '</small></div>' +
        '<button type="button" class="outline" style="height:32px;padding:0 10px" data-mas="rollback" data-v="' + esc(v.id) + '">استعادة ما قبل هذا النشر</button></div>'
      )).join('');
    }
    html += '</section>';
    return html;
  }

  function renderQueuePanel() {
    const q = state.queue;
    if (!q || !q.totalCount) return '';
    const pct = Number(q.progressPct || 0);
    return '<section class="panel pad" style="margin-bottom:16px">' +
      '<div class="space" style="flex-wrap:wrap;gap:8px">' +
      '<div><h2 style="font-size:15px;margin:0">طابور المزامنة والرفع الدائم (' + q.completedCount + ' / ' + q.totalCount + ')</h2>' +
      '<small class="muted">معلّق: ' + q.pendingCount + ' · جاري: ' + q.activeCount + ' · بانتظار الصلاحية: ' + q.waitingPermissionCount + ' · بانتظار الإنترنت: ' + q.waitingNetworkCount + ' · فشل: ' + q.failedCount + '</small></div>' +
      '<div class="row tight wrap">' +
      (q.waitingPermissionCount > 0 ? '<button type="button" class="primary" style="height:32px;padding:0 12px;font-size:12px" data-mas="mirrorDrive">منح الصلاحيات واستكمال الرفع</button>' : '') +
      (q.paused ? '<button type="button" class="soft" style="height:32px;padding:0 10px;font-size:12px" data-mas="qResume">استئناف</button>' : '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="qPause">إيقاف مؤقت</button>') +
      (q.failedCount > 0 || q.waitingNetworkCount > 0 ? '<button type="button" class="soft" style="height:32px;padding:0 10px;font-size:12px" data-mas="qRetry">إعادة الفاشل</button>' : '') +
      '<button type="button" class="outline" style="height:32px;padding:0 10px;font-size:12px" data-mas="qClear">مسح المكتمل</button>' +
      '<button type="button" class="danger" style="height:32px;padding:0 10px;font-size:12px" data-mas="qCancel">إلغاء المتبقي</button>' +
      '</div></div>' +
      '<div class="mas-queue-bar"><span style="width:' + pct + '%"></span></div>' +
      '<div class="mas-queue-list">' + (q.items || []).slice(0, 30).map((it) => (
        '<div class="mas-queue-row"><div><strong><bdi>' + esc(it.fileName) + '</bdi></strong><br><small class="muted">' + esc(it.courseName) + (it.lastError && it.lastError.userMessage ? ' — ' + esc(it.lastError.userMessage) : '') + '</small></div>' +
        '<span class="mas-state-badge ' + stateBadgeClass(it.status) + '">' + esc(it.statusLabel || it.status) + '</span></div>'
      )).join('') + '</div></section>';
  }

  function renderSimplePage(pg) {
    if (pg === 'sync') {
      const integCards = (state.integrations || []).length
        ? '<div class="mas-integ-grid">' + state.integrations.map((card) => (
            '<article class="mas-integ-card">' +
            '<div class="mas-integ-head"><strong>' + esc(card.name) + '</strong>' +
            '<span class="mas-state-badge ' + stateBadgeClass(card.statusCode) + '">' + esc(card.statusLabel) + '</span></div>' +
            '<div class="mas-integ-meta">' +
            (card.account ? '<span>الحساب / المصدر: <bdi dir="ltr">' + esc(card.account) + '</bdi></span>' : '') +
            '<span>الصلاحيات: ' + esc(card.permissionStatus || '—') + '</span>' +
            (card.lastVerifiedAt ? '<span>آخر تحقق: <bdi dir="ltr">' + esc(String(card.lastVerifiedAt).slice(0, 16).replace('T', ' ')) + '</bdi></span>' : '') +
            (card.lastSyncAt ? '<span>آخر مزامنة: <bdi dir="ltr">' + esc(String(card.lastSyncAt).slice(0, 16).replace('T', ' ')) + '</bdi></span>' : '') +
            (card.pendingCount > 0 ? '<span>عمليات معلّقة: <strong>' + Number(card.pendingCount) + '</strong></span>' : '') +
            '</div>' +
            (card.warning ? '<div class="mas-integ-warn">' + esc(card.warning) + '</div>' : '') +
            '<div class="row tight wrap">' + (card.actions || []).map((a) => (
              '<button type="button" class="' + (a.primary ? 'primary' : (a.danger ? 'danger' : 'outline')) + '" style="height:32px;padding:0 10px;font-size:12px" data-mas="integAct" data-v="' + esc(a.id) + '">' + esc(a.label) + '</button>'
            )).join('') + '</div></article>'
          )).join('') + '</div>'
        : '';

      const drCourses = (state.cloudStatus && state.cloudStatus.drive && Array.isArray(state.cloudStatus.drive.courses))
        ? state.cloudStatus.drive.courses
        : [];
      const matrixHtml = drCourses.length
        ? '<div class="mas-table-wrap" style="margin-top:12px"><table class="mas-table"><thead><tr>' +
          '<th>المادة</th><th>مجلدات Teams</th><th>محاضرات</th><th>على Drive</th><th>متاح بانتظار الرفع</th><th>فشل / مفقود</th><th>Teams فقط</th><th>إجراء</th>' +
          '</tr></thead><tbody>' +
          drCourses.map((c) => (
            '<tr><td><bdi>' + esc(c.name) + '</bdi></td>' +
            '<td>' + Number(c.teamsFoldersCount || 0) + '</td>' +
            '<td>' + Number(c.lecturesCount || 0) + '</td>' +
            '<td><span class="mas-status-pill is-published">' + Number(c.driveReadyCount || 0) + ' / ' + Number(c.totalFiles || 0) + '</span></td>' +
            '<td>' + (Number(c.localPendingCount || 0) > 0 ? '<span class="mas-status-pill is-draft">' + Number(c.localPendingCount || 0) + '</span>' : '0') + '</td>' +
            '<td>' + Number((c.failedUploadCount || 0) + (c.missingLocalCount || 0)) + '</td>' +
            '<td>' + Number(c.externalOnlyCount || 0) + '</td>' +
            '<td><button type="button" class="outline" style="height:30px;padding:0 10px;font-size:12px" data-mas="openImportGeneral" data-v="' + esc(c.id) + '">استيراد General</button></td></tr>'
          )).join('') +
          '</tbody></table></div>'
        : '<p class="muted" style="margin-top:10px">لا توجد مواد في الكتالوج بعد — استورد مجلد General أو انشر موادك من نافذة الكتالوج.</p>';
      const mFiles = Array.isArray(state.storageFiles) ? state.storageFiles : [];
      const mFilesHtml = mFiles.length
        ? '<div class="mas-table-wrap" style="margin-top:12px"><table class="mas-table"><thead><tr>' +
          '<th>الملف</th><th>المادة</th><th>حالة التخزين</th><th>المسار على Drive</th><th>إجراءات</th>' +
          '</tr></thead><tbody>' + mFiles.slice(0, 40).map((f) => {
            const st = f.status || {};
            const acts = [];
            if (f.cloudAvailable && f.driveFileId) acts.push('<button type="button" class="outline" style="height:28px;padding:0 8px;font-size:11.5px" data-mas="verifyCloudFile" data-v="' + esc(f.id) + '">تحقق</button>');
            if (!f.localAvailable && f.cloudAvailable && f.driveFileId) acts.push('<button type="button" class="soft" style="height:28px;padding:0 8px;font-size:11.5px" data-mas="downloadCloudLocal" data-v="' + esc(f.id) + '">تحميل محلي</button>');
            if (f.localAvailable && f.cloudAvailable && f.driveFileId && !f.localChanged) acts.push('<button type="button" class="outline" style="height:28px;padding:0 8px;font-size:11.5px" data-mas="freeLocalSpace" data-v="' + esc(f.id) + '">تحرير مساحة على الجهاز</button>');
            if (f.localAvailable && f.localChanged && f.driveFileId) acts.push('<button type="button" class="primary" style="height:28px;padding:0 8px;font-size:11.5px" data-mas="updateCloudVer" data-v="' + esc(f.id) + '">تحديث النسخة</button>');
            return '<tr><td><bdi>' + esc(f.name) + '</bdi></td><td><bdi>' + esc(f.courseName || 'عام') + '</bdi></td>' +
              '<td><span class="mas-state-badge ' + (st.code === 'both' || st.code === 'cloud_only' ? 'is-ok' : (st.code === 'failed' || st.code === 'cloud_unavailable' ? 'is-bad' : 'is-warn')) + '">' + esc(st.label || '') + '</span></td>' +
              '<td><small class="muted" dir="ltr">' + esc(f.driveFolderPath || (f.driveFileId ? 'Google Drive' : '—')) + '</small></td>' +
              '<td><div class="row tight wrap">' + acts.join('') + '</div></td></tr>';
          }).join('') + '</tbody></table></div>'
        : '<p class="muted" style="margin-top:8px">لا توجد ملفات مُدارة بعد.</p>';

      return '<div class="mas-head"><div><h1>مركز التكاملات والربط</h1><small>حالة Google Drive و Microsoft Teams وموقع الموبايل مع تخزين سحابي دائم واستعادة الكتالوج.</small></div>' +
        '<div class="row tight wrap">' +
        '<button type="button" class="soft" data-mas="recoverManifest">استعادة الكتالوج السحابي</button>' +
        '<button type="button" class="outline" data-mas="pushManifest">حفظ البيان السحابي الخاص</button>' +
        '<button type="button" class="outline" data-mas="verifyAuth">اختبار كل الاتصالات</button>' +
        '</div></div>' +
        integCards +
        renderQueuePanel() +
        renderCloudCommandCard() +
        '<div class="panel pad" style="display:grid;gap:12px;margin-bottom:16px">' +
        '<h2 style="font-size:15px;margin:0">التخزين الدائم وإدارة المساحة على الجهاز</h2>' +
        '<small class="muted">حذف النسخة المحلية عبر «تحرير مساحة على الجهاز» لا يحذف أبداً نسخة Google Drive أو ملفات OneDrive الأصلية.</small>' +
        mFilesHtml +
        '</div>' +
        '<div class="panel pad" style="display:grid;gap:12px">' +
        '<h2 style="font-size:15px;margin:0">جاهزية كل مادة على Google Drive والسحابة</h2>' +
        matrixHtml +
        '<div class="row tight wrap" style="margin-top:6px">' +
        '<button type="button" class="outline" data-mas="openLegacyCatalog">فتح إعدادات الكتالوج و OneDrive</button>' +
        '<button type="button" class="outline" data-mas="openLegacyGrades">فتح مدير شيتات الدرجات</button>' +
        '</div></div>';
    }
    if (pg === 'users') {
      const ud = state.usersData;
      if (state.usersLoading && !ud) {
        return '<div class="mas-head"><div><h1>المستخدمون والتشخيص</h1><small>جاري جلب قائمة الحسابات وحالة المزامنة من السحابة...</small></div></div>' +
          '<div class="panel pad muted">جاري التحميل...</div>';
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
      const fmtTs = (iso) => {
        const s = String(iso || '').trim();
        if (!s) return '—';
        try {
          const d = new Date(s);
          if (Number.isNaN(d.getTime())) return s.slice(0, 16).replace('T', ' ');
          return d.toLocaleString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        } catch { return s.slice(0, 16).replace('T', ' '); }
      };
      const rulesBanner = (ud && ud.needsRulesUpdate)
        ? '<div class="panel pad" style="border:1px solid var(--bad);display:grid;gap:10px;margin-bottom:14px">' +
          '<strong style="color:var(--bad)">يلزم تحديث قواعد Firestore مرة واحدة</strong>' +
          '<small class="muted">اضغط الزر بالأسفل لنسخ القواعد الجديدة (تضيف <code>user_presence</code> بحيث يقرأها الأدمن فقط وتحفظ خصوصية مهام وملاحظات الطلاب)، ثم الصقها في Firebase Console ← Firestore Database ← Rules واضغط Publish.</small>' +
          '<div class="row tight wrap"><button type="button" class="primary" data-mas="copyRulesFromStudio">نسخ قواعد Firestore المحدثة</button><button type="button" class="outline" data-mas="refreshUsers">إعادة المحاولة بعد النشر</button></div></div>'
        : (ud && ud.ok === false && ud.error
          ? '<div class="panel pad" style="border:1px solid var(--warn);margin-bottom:14px"><small style="color:var(--warn)">' + esc(ud.error) + '</small></div>'
          : '');
      const cr = state.claimResult;
      let claimResultHtml = '';
      if (cr) {
        if (!cr.ok) {
          claimResultHtml = '<div style="font-size:12px;color:var(--bad);background:rgba(244,63,94,.08);padding:8px 10px;border-radius:8px">' + esc(cr.error || 'تعذر فحص حالة الربط.') + '</div>';
        } else if (cr.resetDone) {
          claimResultHtml = '<div style="font-size:12px;color:var(--good);background:rgba(89,218,186,.10);padding:8px 10px;border-radius:8px">تم فك ربط الرقم الجامعي <bdi dir="ltr"><strong>' + esc(cr.studentId) + '</strong></bdi> بنجاح ✓ — يقدر الطالب دلوقتي يفتح «الدرجات» ويضغط «تحديث» من حسابه.</div>';
        } else if (cr.exists === false) {
          claimResultHtml = '<div style="font-size:12px;color:var(--warn);background:rgba(251,191,36,.10);padding:8px 10px;border-radius:8px">لا توجد درجات منشورة على السحابة للرقم <bdi dir="ltr"><strong>' + esc(cr.studentId) + '</strong></bdi> بعد — اضغط «نشر الكتالوج والدرجات للسحابة» أولاً.</div>';
        } else if (cr.claimed) {
          const who = cr.claimedName || cr.claimedEmail
            ? (esc(cr.claimedName || 'مستخدم مسار') + (cr.claimedEmail ? ' (<bdi dir="ltr">' + esc(cr.claimedEmail) + '</bdi>)' : ''))
            : ('UID: <bdi dir="ltr">' + esc(cr.claimedUid) + '</bdi>');
          claimResultHtml = '<div style="font-size:12px;color:var(--warn);background:rgba(251,191,36,.10);padding:8px 10px;border-radius:8px">الرقم <bdi dir="ltr"><strong>' + esc(cr.studentId) + '</strong></bdi> مرتبط حالياً بحساب: ' + who + ' — اضغط «فك الربط الآن» لإتاحته لصاحبه الحقيقي.</div>';
        } else {
          claimResultHtml = '<div style="font-size:12px;color:var(--good);background:rgba(89,218,186,.10);padding:8px 10px;border-radius:8px">الرقم <bdi dir="ltr"><strong>' + esc(cr.studentId) + '</strong></bdi> متاح للربط ✓ — غير مقفول على أي حساب Google حالياً.</div>';
        }
      }
      const claimCardHtml = '<div class="panel pad" style="display:grid;gap:10px;margin-bottom:14px">' +
        '<div><strong style="font-size:14px">فك ربط الرقم الجامعي (درجات الطلاب)</strong>' +
        '<div class="muted" style="font-size:12px;margin-top:2px">لو طالب جرب رقمه على حساب تاني أو ظهرت له رسالة «هذا الرقم الجامعي مرتبط بحساب جوجل آخر»، افحصه أو فك ربطه من هنا مباشرة.</div></div>' +
        '<div class="row tight wrap">' +
        '<input class="mas-filter-input" style="flex:1;min-width:190px" dir="ltr" data-mas-claim-id="1" placeholder="اكتب الرقم الجامعي (مثال: 2605560)" value="' + esc(state.claimStudentId) + '">' +
        '<button type="button" class="outline" style="height:38px;padding:0 14px" data-mas="checkGradeClaim"' + (state.claimBusy ? ' disabled' : '') + '>' + (state.claimBusy ? 'جاري التنفيذ...' : 'فحص الربط') + '</button>' +
        '<button type="button" class="primary" style="height:38px;padding:0 14px" data-mas="resetGradeClaim"' + (state.claimBusy ? ' disabled' : '') + '>فك الربط الآن</button>' +
        '</div>' +
        claimResultHtml +
        '</div>';
      const coursePills = Array.isArray(sum.courseCounts) && sum.courseCounts.length
        ? '<div class="panel pad" style="display:grid;gap:8px;margin-bottom:14px"><strong style="font-size:13px">توزيع المواد المسجّلة بين المستخدمين</strong>' +
          '<div class="row tight wrap">' + sum.courseCounts.map((c) => (
            '<span class="mas-status-pill"><bdi>' + esc(c.name) + '</bdi>: <strong>' + Number(c.count || 0) + '</strong></span>'
          )).join('') + '</div></div>'
        : '';
      const usersHtml = filteredUsers.length ? filteredUsers.map((u) => {
        const isOutdated = Boolean(latestBuild && u.deviceType !== 'Desktop' && u.appBuild && u.appBuild !== latestBuild);
        const coursesHtml = (Array.isArray(u.enrolledCourseNames) && u.enrolledCourseNames.length)
          ? u.enrolledCourseNames.map((nm) => '<span class="mas-status-pill"><bdi>' + esc(nm) + '</bdi></span>').join('')
          : '<span class="mas-state-badge is-warn">لم يسجّل أي مادة بعد</span>';
        return '<div class="panel pad" style="display:grid;gap:8px">' +
          '<div class="space" style="flex-wrap:wrap;gap:8px">' +
          '<div style="display:grid;gap:2px"><strong style="font-size:14px">' + esc(u.displayName || 'مستخدم مسار') + '</strong>' +
          '<small class="muted"><bdi dir="ltr">' + esc(u.email || u.uid) + '</bdi></small></div>' +
          '<div class="row tight wrap">' +
          (u.deviceType ? '<span class="mas-status-pill">' + esc(u.deviceType) + '</span>' : '') +
          '<span class="mas-state-badge ' + (isOutdated ? 'is-warn' : 'is-ok') + '" dir="ltr">' + esc(u.appBuild || 'قديم') + (isOutdated ? ' · قديم' : '') + '</span>' +
          '<span class="mas-status-pill">الكتالوج v' + Number(u.catalogVersion || 0) + '</span>' +
          '<span class="mas-state-badge ' + (u.hasUniversityId ? 'is-ok' : 'is-info') + '">' + (u.hasUniversityId ? 'ID مرتبط ✓' : 'بدون ID') + '</span>' +
          (u.lastSyncError ? '<span class="mas-state-badge is-bad">خطأ مزامنة</span>' : '<span class="mas-state-badge is-ok">متزامن</span>') +
          '</div></div>' +
          '<div class="row tight wrap" style="gap:6px"><small class="muted">المواد (' + Number(u.enrolledCount || 0) + '):</small>' + coursesHtml + '</div>' +
          '<div class="row tight wrap" style="font-size:12px;color:var(--sub)">' +
          '<span>آخر ظهور: <strong>' + esc(fmtTs(u.lastSeenAt)) + '</strong></span>' +
          '<span>· آخر مزامنة: <strong>' + esc(fmtTs(u.lastSyncAt)) + '</strong></span>' +
          '</div>' +
          (u.lastSyncError ? '<div style="font-size:12px;color:var(--bad);background:rgba(244,63,94,.08);padding:6px 10px;border-radius:8px">آخر خطأ: <bdi dir="auto">' + esc(u.lastSyncError) + '</bdi></div>' : '') +
          (u.diagNote ? '<div style="font-size:12px;color:var(--txt);background:rgba(193,175,255,.08);padding:6px 10px;border-radius:8px;white-space:pre-wrap"><strong>تشخيص مُرسَل من المستخدم:</strong>\n<bdi dir="ltr">' + esc(u.diagNote) + '</bdi></div>' : '') +
          '</div>';
      }).join('') : '<div class="panel pad muted">' + (allUsers.length ? 'لا توجد حسابات تطابق البحث الحالي.' : 'لا توجد حسابات مسجّلة في user_presence بعد — ستظهر تلقائياً بمجرد فتح الطلاب لنسخة v32.') + '</div>';
      return '<div class="mas-head"><div><h1>المستخدمون والتشخيص</h1><small>' +
        (ud && ud.fetchedAt ? ('آخر تحديث: ' + esc(fmtTs(ud.fetchedAt))) : 'بيانات تشخيص خفيفة فقط (< 2 KB) بدون مهام أو ملاحظات أو درجات الطلاب.') +
        '</small></div><div class="row tight wrap">' +
        '<button type="button" class="primary" data-mas="refreshUsers"' + (state.usersLoading ? ' disabled' : '') + '>' + (state.usersLoading ? 'جاري التحديث...' : 'تحديث القائمة') + '</button>' +
        '<button type="button" class="outline" data-mas="copyRulesFromStudio">نسخ قواعد Firestore</button>' +
        '</div></div>' +
        rulesBanner +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px">' +
        '<div class="panel pad"><small class="muted">إجمالي الحسابات</small><div style="font-size:24px;font-weight:700">' + Number(sum.totalUsers || 0) + '</div></div>' +
        '<div class="panel pad"><small class="muted">نشطون آخر 24 ساعة / 7 أيام</small><div style="font-size:24px;font-weight:700">' + Number(sum.activeToday || 0) + ' <small class="muted" style="font-size:14px">/ ' + Number(sum.active7Days || 0) + '</small></div></div>' +
        '<div class="panel pad"><small class="muted">على نسخة قديمة</small><div style="font-size:24px;font-weight:700;color:' + (Number(sum.outdatedUsers || 0) > 0 ? 'var(--warn)' : 'var(--good)') + '">' + Number(sum.outdatedUsers || 0) + '</div></div>' +
        '<div class="panel pad"><small class="muted">أخطاء مزامنة</small><div style="font-size:24px;font-weight:700;color:' + (Number(sum.errorUsers || 0) > 0 ? 'var(--bad)' : 'var(--good)') + '">' + Number(sum.errorUsers || 0) + '</div></div>' +
        '</div>' +
        claimCardHtml +
        coursePills +
        '<div class="mas-log-filters" style="margin-bottom:12px">' +
        '<input class="mas-filter-input" data-mas-users-q="1" placeholder="ابحث بالاسم، الإيميل، المادة، النسخة، أو الخطأ..." value="' + esc(state.usersFilter) + '">' +
        '<button type="button" class="' + (state.usersOnlyErrors ? 'primary' : 'outline') + '" style="height:38px;padding:0 14px" data-mas="toggleUsersErrors">' + (state.usersOnlyErrors ? 'عرض الكل' : 'أخطاء المزامنة فقط (' + Number(sum.errorUsers || 0) + ')') + '</button>' +
        '</div>' +
        '<div style="display:grid;gap:10px">' + usersHtml + '</div>';
    }
    if (pg === 'health') {
      const h = state.health;
      const checks = (h && Array.isArray(h.checks)) ? h.checks : [];
      const sum = (h && h.summary) || {};
      const stLabels = { healthy: 'سليم', warning: 'تحذير', failed: 'يحتاج إصلاح', checking: 'جاري الفحص', unavailable: 'غير متاح' };
      return '<div class="mas-head"><div><h1>صحة النظام</h1><small>' +
        (h && h.checkedAt ? ('آخر فحص: ' + esc(String(h.checkedAt).slice(0, 19).replace('T', ' ')) + ' · سليم: ' + (sum.healthy || 0) + ' · تحذير: ' + (sum.warning || 0) + ' · فشل: ' + (sum.failed || 0)) : 'اضغط فحص النظام لتشغيل 14 فحصاً تشخيصياً حقيقياً.') +
        '</small></div><div class="row tight wrap">' +
        '<button type="button" class="primary" data-mas="runHealth">فحص النظام</button>' +
        '<button type="button" class="outline" data-mas="exportDiag">تصدير تقرير تشخيصي آمن</button>' +
        '</div></div>' +
        '<div class="mas-health-grid">' +
        (checks.length ? checks.map((c) => (
          '<div class="mas-health-row"><div style="flex:1 1 260px"><strong>' + esc(c.title) + '</strong><br><small class="muted">' + esc(c.summary) + (c.detail ? ' — ' + esc(c.detail) : '') + '</small></div>' +
          '<div class="row tight">' +
          (c.repairAction && c.repairAction.id ? '<button type="button" class="soft" style="height:30px;padding:0 10px;font-size:12px" data-mas="repairHealth" data-v="' + esc(c.repairAction.id) + '">' + esc(c.repairAction.label || 'إصلاح') + '</button>' : '') +
          '<span class="mas-state-badge ' + stateBadgeClass(c.status) + '">' + esc(stLabels[c.status] || c.status) + '</span></div></div>'
        )).join('') : '<div class="panel pad muted">جاري تحميل نتائج الفحص...</div>') +
        '</div>';
    }
    if (pg === 'log') {
      const f = state.logFilters;
      const events = state.activityEvents.length ? state.activityEvents : (Array.isArray(state.studio.activityLog) ? state.studio.activityLog.map((e) => ({ timestamp: e.at, summary: e.summary, integration: 'catalog', severity: 'info', action: e.action, actor: e.actor })) : []);
      return '<div class="mas-head"><div><h1>سجل النشاط والمراقبة</h1><small>أحداث منقّاة بالكامل (بدون أي كلمات مرور أو توكنات).</small></div>' +
        '<div class="row tight wrap"><button type="button" class="outline" data-mas="exportActivity">تصدير السجل (JSON)</button></div></div>' +
        '<div class="mas-log-filters">' +
        '<input class="mas-filter-input" data-mas-log="q" placeholder="بحث في السجل..." value="' + esc(f.q) + '">' +
        '<select class="mas-filter-input" style="width:150px" data-mas-log="severity"><option value="">كل المستويات</option><option value="info"' + (f.severity === 'info' ? ' selected' : '') + '>معلومات</option><option value="warning"' + (f.severity === 'warning' ? ' selected' : '') + '>تحذير</option><option value="error"' + (f.severity === 'error' ? ' selected' : '') + '>خطأ</option><option value="critical"' + (f.severity === 'critical' ? ' selected' : '') + '>حرج</option></select>' +
        '<select class="mas-filter-input" style="width:160px" data-mas-log="integration"><option value="">كل التكاملات</option><option value="google_drive"' + (f.integration === 'google_drive' ? ' selected' : '') + '>Google Drive</option><option value="google_auth"' + (f.integration === 'google_auth' ? ' selected' : '') + '>حساب Google</option><option value="catalog"' + (f.integration === 'catalog' ? ' selected' : '') + '>الكتالوج</option><option value="backup"' + (f.integration === 'backup' ? ' selected' : '') + '>النسخ الاحتياطي</option><option value="system"' + (f.integration === 'system' ? ' selected' : '') + '>النظام</option></select>' +
        '<input type="date" class="mas-filter-input" style="width:160px" data-mas-log="from" value="' + esc(f.from) + '">' +
        '<button type="button" class="soft" style="height:38px;padding:0 14px" data-mas="filterLogs">تطبيق</button>' +
        '</div>' +
        '<div class="panel pad">' +
        (events.length ? events.slice(0, 120).map((e) => (
          '<div class="mas-diff-row"><div><strong>' + esc(e.summary) + '</strong><br><small class="muted">' + esc(e.integration || '') + ' · ' + esc(e.actor || 'system') + ' · ' + esc(e.action || '') + (e.operationId ? ' · ' + esc(e.operationId) : '') + '</small></div>' +
          '<div class="row tight"><span class="mas-state-badge ' + stateBadgeClass(e.severity === 'critical' || e.severity === 'error' ? 'failed' : e.severity) + '">' + esc(e.severity || 'info') + '</span><small class="muted" dir="ltr">' + esc(String(e.timestamp || '').slice(0, 19).replace('T', ' ')) + '</small></div></div>'
        )).join('') : '<p class="muted">لا توجد أحداث مطابقة حالياً.</p>') + '</div>';
    }
    if (pg === 'trash') {
      const trashed = getItems('', true);
      return '<div class="mas-head"><div><h1>سلة المحذوفات</h1><small>العناصر المحذوفة مؤقتاً (' + trashed.length + ')</small></div></div><div class="panel pad">' +
        (trashed.length ? trashed.map((t) => (
          '<div class="mas-diff-row"><div><strong><bdi>' + esc(t.title) + '</bdi></strong><br><small class="muted">' + esc(KIND_LABELS[t.kind] || '') + '</small></div>' +
          '<button type="button" class="soft" style="height:32px;padding:0 12px" data-mas="restoreOne" data-v="' + esc(t.id) + '">استعادة</button></div>'
        )).join('') : '<p class="muted">سلة المحذوفات فارغة.</p>') + '</div>';
    }
    return '<div class="mas-head"><h1>الإعدادات</h1></div><div class="panel pad" style="display:grid;gap:12px">' +
      '<p class="muted">النشر المجدول يعمل محلياً عبر خادم مسار. كل التعديلات تحفظ كمسودة أولاً ولا تظهر للطلاب إلا بعد نشر صريح.</p>' +
      '<div class="row tight wrap">' +
      '<button type="button" class="outline" data-mas="refresh">تحديث البيانات من الخادم</button>' +
      '<button type="button" class="danger" data-mas="lock">قفل وضع الإدارة</button>' +
      '</div></div>';
  }

  function render() {
    if (!rootEl || !state.open) return;
    if (state.loading) {
      rootEl.innerHTML = '<div style="grid-column:1/-1;display:grid;place-items:center;height:100vh;color:var(--sub)">جاري تحميل لوحة الإدارة...</div>';
      return;
    }
    if (!state.unlocked || !state.desktopAvailable) {
      rootEl.innerHTML = '<div style="grid-column:1/-1;overflow:auto">' + renderAuthScreen() + '</div>';
      return;
    }
    let body = '';
    if (state.page === 'home') body = renderHome();
    else if (['courses', 'content', 'dates', 'files', 'grades'].includes(state.page)) body = renderSection(state.page);
    else if (state.page === 'publish') body = renderPublishCenter();
    else body = renderSimplePage(state.page);

    rootEl.innerHTML = renderSidebar() +
      '<div class="mas-main-wrap">' +
      '<header class="mas-topbar">' +
      '<div class="mas-top-left">' +
      '<button type="button" class="ico mas-mobile-menu-btn" data-mas="toggleSide" aria-label="القائمة">☰</button>' +
      '<span class="mas-crumb">' + esc(pageTitle(state.page)) + '</span></div>' +
      '<button type="button" class="mas-search-trigger" data-mas="openSearch"><span>بحث سريع...</span><small dir="ltr">Ctrl+K</small></button>' +
      '<div class="mas-top-right">' +
      '<button type="button" class="outline" style="height:36px;padding:0 12px" data-mas="close">وضع الطالب</button>' +
      '</div></header>' +
      '<main class="mas-content">' + renderAlertBar() + body + '</main></div>';

    if (state.inlineId) {
      const safeSel = (global.CSS && typeof global.CSS.escape === 'function') ? global.CSS.escape(state.inlineId) : state.inlineId.replace(/[^A-Za-z0-9_\-]/g, '');
      const inp = rootEl.querySelector('[data-mas-inline="' + safeSel + '"]');
      if (inp) { inp.focus(); inp.select(); }
    }
  }

  function openEditDrawer(item, kindForNew) {
    const isNew = !item;
    const kind = isNew ? (kindForNew || 'courses') : item.kind;
    const d = isNew ? {} : (item.draft || {});
    const savedAuto = state.studio.autosave && state.studio.autosave[isNew ? ('new:' + kind) : item.id];
    const autoData = savedAuto && savedAuto.data ? savedAuto.data : null;
    const v = (k, defVal) => (autoData && autoData[k] !== undefined ? autoData[k] : (d[k] !== undefined ? d[k] : (defVal || '')));

    const selectedCid = (autoData && autoData.courseId !== undefined)
      ? autoData.courseId
      : (isNew ? state.courseFilter : item.courseId);
    const courseOpts = getItems('courses', false).map((c) => (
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
        '<label class="field">المجلد<input name="folder" value="' + esc(v('folder', 'General')) + '"></label>';
    } else if (kind === 'dates') {
      fields += '<label class="field">النوع<select name="type">' + [['exam', 'امتحان'], ['quiz', 'كويز'], ['assignment', 'تسليم'], ['project', 'مشروع']].map(([k, lbl]) => '<option value="' + k + '"' + (v('type', 'exam') === k ? ' selected' : '') + '>' + lbl + '</option>').join('') + '</select></label>' +
        '<label class="field">التاريخ<input type="date" name="date" value="' + esc(v('date')) + '"></label>' +
        '<label class="field">الوقت<input type="time" name="time" value="' + esc(v('time')) + '"></label>' +
        '<label class="field">القاعة / المكان<input name="location" value="' + esc(v('location')) + '"></label>';
    } else if (kind === 'files') {
      fields += '<label class="field">المصدر<input name="source" value="' + esc(v('source', 'Manual')) + '"></label>' +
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
      (autoData ? '<small style="color:var(--warn,#d97706)">تم استرجاع مسودة محفوظة تلقائياً.</small>' : '') +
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
      '<div class="mas-drawer-head"><h2>تعديل جماعي (' + ids.length + ' عنصر)</h2><button type="button" class="ico" data-mas-d="close">×</button></div>' +
      '<form class="mas-drawer-body" id="masBulkForm" data-mas-dform="bulk">' +
      '<small class="muted">اترك أي خانة فارغة للحفاظ على القيمة الحالية.</small>' +
      '<label class="field">بادئة للعنوان (اختياري)<input name="titlePrefix"></label>' +
      '<label class="field">نقل إلى مادة<select name="courseId">' + courseOpts + '</select></label>' +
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
      '<div class="mas-drawer-head"><h2>لصق من جدول (' + esc(KIND_LABELS[kind] || '') + ')</h2><button type="button" class="ico" data-mas-d="close">×</button></div>' +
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
      '<div class="mas-drawer-head"><h2>جدولة نشر (' + ids.length + ' مسودة)</h2><button type="button" class="ico" data-mas-d="close">×</button></div>' +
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
      '<div class="mas-drawer-head"><h2>معاينة الطالب الآمنة (' + items.length + ')</h2><button type="button" class="ico" data-mas-d="close">×</button></div>' +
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
    state.drawer = { kind: 'importGeneral', courseId: preselectCourseId || '' };
    const catCourses = (state.cloudStatus && state.cloudStatus.drive && Array.isArray(state.cloudStatus.drive.courses))
      ? state.cloudStatus.drive.courses
      : getItems('courses', false);
    const opts = '<option value="">— مادة جديدة (اكتب اسمها تحت) —</option>' +
      catCourses.map((c) => {
        const cid = String(c.id || '');
        const cname = String(c.name || c.title || cid);
        return '<option value="' + esc(cid) + '"' + (cid === preselectCourseId ? ' selected' : '') + '>' + esc(cname) + '</option>';
      }).join('');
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
      '<div class="mas-drawer-head"><h2>بحث سريع وأوامر</h2><button type="button" class="ico" data-mas-d="close">×</button></div>' +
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
        '<button type="button" class="mas-nav-btn" data-mas-d="jumpEdit" data-v="' + esc(it.id) + '"><span><bdi>' + esc(it.title) + '</bdi></span><span class="mas-pill-count">' + esc(KIND_LABELS[it.kind] || '') + '</span></button>'
      )).join('') || '<p class="muted">لا توجد نتائج.</p>';
    };
    inp.addEventListener('input', renderHits);
    renderHits();
    inp.focus();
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

  async function onRootClick(e) {
    const b = e.target.closest('[data-mas]');
    if (!b) return;
    const act = b.dataset.mas;
    const v = b.dataset.v || '';
    if (act === 'close') close();
    else if (act === 'toggleSide') { state.sidebarOpen = !state.sidebarOpen; render(); }
    else if (act === 'go') {
      state.page = v; state.pageNo = 0; state.selected.clear(); state.tab = 'all'; state.sidebarOpen = false;
      render();
      if (v === 'log') { loadActivityLogs().then(render); }
      else if (v === 'users' && !state.usersData) { void loadUsersPresence(); }
      else if (v === 'health' && !state.health) { apiReq('GET', '/api/health/full').then((r) => { if (r.ok) { state.health = r.data; render(); } }); }
    }
    else if (act === 'refreshUsers') { void loadUsersPresence(); }
    else if (act === 'toggleUsersErrors') { state.usersOnlyErrors = !state.usersOnlyErrors; render(); }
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
      if (!global.confirm('هل تريد فك ربط الرقم الجامعي ' + sid + ' من حساب Google المرتبط به حالياً ليتمكن صاحبه الحقيقي من الدخول به؟')) return;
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
    else if (act === 'tab') { state.tab = v; state.pageNo = 0; state.selected.clear(); render(); }
    else if (act === 'toggleLayout') { state.layout = state.layout === 'rows' ? 'cards' : 'rows'; render(); }
    else if (act === 'pgPrev') { state.pageNo = Math.max(0, state.pageNo - 1); render(); }
    else if (act === 'pgNext') { state.pageNo++; render(); }
    else if (act === 'clearSel') { state.selected.clear(); render(); }
    else if (act === 'refresh') refreshState();
    else if (act === 'lock') { state.unlocked = false; state.adminToken = ''; closeDrawer(); render(); }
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
    } else if (act === 'deployWeb') {
      const r = await apiReq('POST', '/api/cloud/deploy-web', {});
      const gAuth = r.data && r.data.needsAuth ? safeGoogleAuthUrl(r.data.authUrl) : '';
      if (gAuth) {
        openAuthPopup(gAuth, 'نشر الموبايل', false);
      } else if (r.ok) {
        showToast('تم تحديث موقع الموبايل بنجاح ✓');
      } else {
        showToast((r.data && r.data.error) || 'تعذر تحديث موقع الموبايل');
      }
    }
    else if (act === 'openLegacyCatalog') { close(); if (global.MasarCatalog && global.MasarCatalog.open) global.MasarCatalog.open('admin'); }
    else if (act === 'mirrorDrive') {
      if (driveActionBusy) return;
      driveActionBusy = true;
      try {
        const qRes = await apiReq('POST', '/api/sync/queue/start-drive', {});
        if (qRes.ok && qRes.data) {
          state.queue = qRes.data.queueSummary || state.queue;
          if (qRes.data.needsAuth) {
            const gAuth = safeGoogleAuthUrl(qRes.data.authUrl);
            const pendingCnt = Number(
              (state.queue && (state.queue.waitingPermissionCount || state.queue.pendingCount))
              || qRes.data.enqueuedCount || 0
            );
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
      else if (v === 'open_health') { state.page = 'health'; render(); const r = await apiReq('GET', '/api/health/full'); if (r.ok) { state.health = r.data; render(); } }
      else if (v === 'locate_file') openImportGeneralDrawer('');
    }
    else if (act === 'dismissAlert') {
      const r = await apiReq('POST', '/api/alerts/dismiss', { alertId: v });
      if (r.ok && r.data) { state.alerts = r.data.alerts || []; render(); }
    }
    else if (act === 'runHealth') {
      showToast('جاري تشغيل 14 فحصاً...');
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
    else if (act === 'exportDiag') {
      downloadAuthenticatedJson('/api/health/export-report', 'masar-diagnostics.json');
    }
    else if (act === 'exportActivity') {
      downloadAuthenticatedJson('/api/activity/export', 'masar-activity.json');
    }
    else if (act === 'filterLogs') {
      rootEl.querySelectorAll('[data-mas-log]').forEach((el) => { state.logFilters[el.dataset.masLog] = el.value || ''; });
      await loadActivityLogs();
      render();
    }
    else if (act === 'openLegacyGrades') { close(); if (global.MasarPersonalGrades && global.MasarPersonalGrades.openAdminModal) global.MasarPersonalGrades.openAdminModal(); else if (global.MasarCatalog && global.MasarCatalog.openModal) global.MasarCatalog.openModal('admin'); }
    else if (act === 'pubOne' || act === 'pubSelected' || act === 'pubAllDrafts') {
      const ids = act === 'pubOne' ? [v] : act === 'pubSelected' ? Array.from(state.selected) : getItems('', false).filter((it) => it.status === 'draft').map((it) => it.id);
      const r = await apiReq('POST', '/api/admin/studio/publish', { ids });
      if (r.ok) { state.selected.clear(); showToast('تم نشر ' + (r.data.publishedIds ? r.data.publishedIds.length : 0) + ' عنصر بنجاح'); refreshState(); }
      else showToast(r.data.error || 'تعذر النشر');
    } else if (act === 'trashOne' || act === 'trashSelected') {
      const ids = act === 'trashOne' ? [v] : Array.from(state.selected);
      const r = await apiReq('POST', '/api/admin/studio/trash', { ids });
      if (r.ok) { state.selected.clear(); showToast('تم النقل إلى سلة المحذوفات'); refreshState(); }
      else showToast(r.data.error || 'تعذر الحذف');
    } else if (act === 'restoreOne') {
      const r = await apiReq('POST', '/api/admin/studio/restore', { ids: [v] });
      if (r.ok) { showToast('تمت الاستعادة بنجاح'); refreshState(); }
      else showToast(r.data.error || 'تعذرت الاستعادة');
    } else if (act === 'rollback') {
      const r = await apiReq('POST', '/api/admin/studio/rollback', { versionId: v });
      if (r.ok) { showToast('تمت استعادة الإصدار بنجاح'); refreshState(); }
      else showToast(r.data.error || 'تعذرت الاستعادة');
    } else if (act === 'cancelSched') {
      const r = await apiReq('DELETE', '/api/admin/studio/schedules/' + encodeURIComponent(v));
      if (r.ok) { showToast('تم إلغاء الجدولة'); refreshState(); }
      else showToast(r.data.error || 'تعذر الإلغاء');
    }
  }

  async function onRootSubmit(e) {
    const form = e.target.closest('[data-mas-form="auth"]');
    if (!form) return;
    e.preventDefault();
    const mode = form.dataset.authMode || 'login';
    const passcode = String(form.elements.passcode.value || '');
    const res = await apiReq('POST', '/api/catalog/admin/' + (mode === 'setup' ? 'setup' : 'login'), { passcode });
    if (res.ok && res.data && res.data.token) {
      state.adminToken = String(res.data.token);
      state.unlocked = true;
      state.hasPasscode = true;
      state.error = '';
      await refreshState();
    } else {
      state.error = (res.data && res.data.error) || 'كلمة المرور غير صحيحة';
      render();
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

  function onRootChange(e) {
    if (e.target.dataset.masFilter === 'course') {
      state.courseFilter = e.target.value || '';
      state.pageNo = 0;
      state.selected.clear();
      render();
    } else if (e.target.dataset.masCheck) {
      const key = e.target.dataset.masCheck;
      const checked = e.target.checked;
      if (key === '__ALL__') {
        const list = filteredRows(state.page === 'home' ? '' : state.page).slice(state.pageNo * 9, state.pageNo * 9 + 9);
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
    if (r.ok) { showToast('تم الحفظ كمسودة'); refreshState(); }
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
            body: JSON.stringify({
              courseId,
              courseName,
              scope,
              published,
              fileName: file.name,
              totalSize: file.size,
            }),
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
    else if (act === 'jumpEdit') { closeDrawer(); openEditDrawer(getItems('', false).find((x) => x.id === b.dataset.v) || null); }
    else if (act === 'commitPaste' && state.pasteResult && state.pasteResult.validRows.length) {
      if (state.drawer.entityKind === 'grades') {
        showToast('للدرجات: افتح «مدير شيتات الدرجات» لتحديد المادة والتقييم والتحقق من التكرار.');
        return;
      }
      let okCnt = 0;
      let failCnt = 0;
      for (const row of state.pasteResult.validRows) {
        const res = await apiReq('POST', '/api/admin/studio/items', { kind: state.drawer.entityKind, courseId: state.courseFilter || '', draft: row });
        if (res.ok) okCnt++;
        else failCnt++;
      }
      closeDrawer();
      showToast(failCnt ? ('تمت إضافة ' + okCnt + ' صف وفشل ' + failCnt + ' صف') : ('تمت إضافة ' + okCnt + ' صف كمسودات'));
      refreshState();
    }
  }

  function onDrawerInput(e) {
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
          pv.innerHTML = '<small style="color:var(--good)">صالح: ' + (r.data.validRows || []).length + '</small> · <small style="color:var(--bad)">مرفوض: ' + rej.length + '</small>' +
            (rej.length ? '<div style="margin-top:8px;max-height:130px;overflow:auto">' + rej.map((x) => '<div class="mas-diff-row"><small>سطر ' + x.line + ': ' + esc(x.reason) + '</small></div>').join('') + '</div>' : '');
        }
      } else showToast(r.data.error || 'تعذر الفحص');
    } else if (kind === 'schedule') {
      const iso = fd.when ? new Date(fd.when).toISOString() : '';
      const r = await apiReq('POST', '/api/admin/studio/publish', { ids: state.drawer.ids, scheduledAt: iso });
      if (r.ok) { closeDrawer(); showToast('تمت جدولة النشر بنجاح'); refreshState(); }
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

  global.MasarAdminStudio = { open, close, refreshState, state };
})(typeof window !== 'undefined' ? window : this);
