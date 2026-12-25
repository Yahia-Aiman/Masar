// Masar Auto-Sync Popup & Side Panel Controller v4.1
const $ = (id) => document.getElementById(id);
const connPill = $('connPill');
const openSidePanelBtn = $('openSidePanelBtn');
const courseBadge = $('courseBadge');
const manageCoursesBtn = $('manageCoursesBtn');
const scanCoursesBtn = $('scanCoursesBtn');
const confirmPanel = $('confirmPanel');
const courseCountHint = $('courseCountHint');
const courseList = $('courseList');
const selectAllBtn = $('selectAllBtn');
const selectNoneBtn = $('selectNoneBtn');
const selectAllCatalogBtn = $('selectAllCatalogBtn');
const selectNoneCatalogBtn = $('selectNoneCatalogBtn');
const catalogDraftOnlyEl = $('catalogDraftOnly');
const manualCourseInput = $('manualCourseInput');
const addCourseBtn = $('addCourseBtn');
const saveCoursesBtn = $('saveCoursesBtn');
const smartAllBtn = $('smartAllBtn');
const syncWaGroupBtn = $('syncWaGroupBtn');
const waScrollUpToggle = $('waScrollUpToggle');
const waSyncStatus = $('waSyncStatus');
const pdfBadge = $('pdfBadge');
const pdfQueueText = $('pdfQueueText');
const retryFailedPdfsBtn = $('retryFailedPdfsBtn');
const reviewPreviewBar = $('reviewPreviewBar');
const syncLogBox = $('syncLogBox');
const sweepPostsBtn = $('sweepPostsBtn');
const scanOpenPostsBtn = $('scanOpenPostsBtn');
const sweepSharedBtn = $('sweepSharedBtn');
const scanOpenSharedBtn = $('scanOpenSharedBtn');
const previewDiffCatalogBtn = $('previewDiffCatalogBtn');
const publishAllCatalogBtn = $('publishAllCatalogBtn');
const publishOpenCatalogBtn = $('publishOpenCatalogBtn');
const diffPreviewBox = $('diffPreviewBox');
const diffPreviewTitle = $('diffPreviewTitle');
const diffPreviewLines = $('diffPreviewLines');
const confirmDiffPublishBtn = $('confirmDiffPublishBtn');
const progWrap = $('progWrap');
const progText = $('progText');
const progBar = $('progBar');
const stopBtn = $('stopBtn');
const statusEl = $('status');
const autoSyncEl = $('autoSync');
const appUrlEl = $('appUrl');
const catalogUrlEl = $('catalogUrl');
const adminPasscodeEl = $('adminPasscode');
const tokenEl = $('syncToken');
const waGroupsEl = $('waGroups');
const saveCfgBtn = $('saveCfgBtn');

let knownCourses = [];
let excludedSet = new Set();
let catalogSet = new Set();
let hasSavedCatalogList = false;
let statusPollTimer = null;
const normCourse = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

function setStatus(text, kind = '') {
  if (!text) return;
  statusEl.textContent = text;
  statusEl.className = 'status' + (kind ? ' ' + kind : '');
}

function setProgress(show, pct = 0, label = '') {
  progWrap.style.display = show ? 'block' : 'none';
  if (show) {
    progBar.style.width = Math.max(4, Math.min(100, pct)) + '%';
    progText.textContent = label || 'جاري المسح في الخلفية...';
  }
}

function setBusy(busy) {
  [
    smartAllBtn, syncWaGroupBtn, manageCoursesBtn, scanCoursesBtn, addCourseBtn, saveCoursesBtn,
    sweepPostsBtn, scanOpenPostsBtn, sweepSharedBtn, scanOpenSharedBtn,
    previewDiffCatalogBtn, publishAllCatalogBtn, publishOpenCatalogBtn, confirmDiffPublishBtn,
  ].forEach((b) => {
    if (b) b.disabled = busy;
  });
}

function renderPdfQueueStats(stats) {
  if (!stats || !pdfQueueText) return;
  const dl = Number(stats.downloaded || 0);
  const pend = Number(stats.pending || 0);
  const fail = Number(stats.failed || 0);
  pdfQueueText.innerHTML =
    'طابور PDF: تم <strong>' + dl + '</strong> · جاري <strong>' + pend + '</strong> · ' +
    (fail > 0 ? '<span class="fail-txt">فشل ' + fail + '</span>' : 'فشل <strong>0</strong>');
  if (retryFailedPdfsBtn) {
    retryFailedPdfsBtn.style.display = fail > 0 ? 'inline-flex' : 'none';
    if (fail > 0 && Array.isArray(stats.failedNames) && stats.failedNames.length) {
      retryFailedPdfsBtn.title = 'فشل تحميل: ' + stats.failedNames.join('، ');
    }
  }
}

function renderSyncLog(list) {
  if (!syncLogBox || !Array.isArray(list) || !list.length) return;
  syncLogBox.innerHTML = list.slice(0, 30).map((ev) => {
    const t = ev.ts ? new Date(ev.ts).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : '';
    const row = document.createElement('div');
    row.textContent = '[' + t + '] ' + (ev.title || '') + (ev.detail ? ' — ' + ev.detail : '');
    return row.outerHTML;
  }).join('');
}

function applyJobState(job) {
  if (!job) return;
  setBusy(Boolean(job.running));
  if (job.running) {
    setProgress(true, job.pct || 5, job.label || 'جاري التنفيذ في الخلفية...');
    startStatusPolling();
  } else {
    setProgress(false);
    stopStatusPolling();
  }
  if (job.statusText) {
    setStatus(job.statusText, job.statusKind || '');
  }
  if (diffPreviewBox) {
    const dp = job.diffPreview;
    if (dp && Array.isArray(dp.lines) && dp.lines.length) {
      diffPreviewBox.style.display = 'block';
      diffPreviewTitle.textContent =
        'الجديد للنشر: ' + dp.totalNewFiles + ' ملف (' + dp.totalNewPdfs + ' PDF) · موجود مسبقاً: ' + dp.totalAlreadySynced;
      diffPreviewLines.textContent = dp.lines.join('\n');
      if (confirmDiffPublishBtn) {
        confirmDiffPublishBtn.disabled = Boolean(job.running) || (dp.totalNewFiles === 0 && dp.totalNewCourses === 0);
      }
    } else {
      diffPreviewBox.style.display = 'none';
    }
  }
}

function startStatusPolling() {
  if (statusPollTimer) return;
  statusPollTimer = setInterval(() => {
    chrome.runtime.sendMessage({ type: 'MASAR_GET_STATUS' }, (resp) => {
      if (chrome.runtime.lastError || !resp) return;
      if (resp.pdfQueueStats) renderPdfQueueStats(resp.pdfQueueStats);
      if (resp.syncLog) renderSyncLog(resp.syncLog);
      if (resp.activeJob) applyJobState(resp.activeJob);
    });
  }, 1400);
}

function stopStatusPolling() {
  if (statusPollTimer) {
    clearInterval(statusPollTimer);
    statusPollTimer = null;
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'MASAR_JOB_PROGRESS') {
    if (msg.pdfQueueStats) renderPdfQueueStats(msg.pdfQueueStats);
    if (msg.state) applyJobState(msg.state);
  }
});

// Side Panel opener (so user can keep Masar pinned open permanently)
if (openSidePanelBtn) {
  openSidePanelBtn.addEventListener('click', async () => {
    try {
      if (chrome.sidePanel && chrome.sidePanel.open) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.windowId != null) {
          await chrome.sidePanel.open({ windowId: tab.windowId });
          window.close();
          return;
        }
      }
      setStatus('الشريط الجانبي غير مدعوم في هذا الإصدار — العمليات مستمرة في الخلفية حتى لو أغلقت النافذة ✓', 'ok');
    } catch {
      setStatus('العمليات مستمرة في الخلفية تلقائياً حتى لو أغلقت النافذة ✓', 'ok');
    }
  });
}

// Runtime optional HTTPS host permission helper for online Catalog URLs
async function ensureCatalogOriginPermission(rawCatalogUrl) {
  const target = String(rawCatalogUrl || '').trim();
  if (!target) return true;
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== 'https:') return true;
    if (!chrome.permissions || !chrome.permissions.request) return true;
    const originPattern = parsed.origin + '/*';
    const hasAlready = await chrome.permissions.contains({ origins: [originPattern] });
    if (hasAlready) return true;
    const granted = await chrome.permissions.request({ origins: [originPattern] });
    return Boolean(granted);
  } catch {
    return false;
  }
}

function mergeKnownCourses(list) {
  const seen = new Set(knownCourses.map(normCourse));
  for (const raw of (list || [])) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    const key = normCourse(clean);
    if (clean && !seen.has(key)) {
      seen.add(key);
      knownCourses.push(clean);
    }
  }
}

function getSplitCourses() {
  const confirmed = [];
  const excluded = [];
  const catalogCourses = [];
  for (const c of knownCourses) {
    const key = normCourse(c);
    if (excludedSet.has(key)) excluded.push(c);
    else confirmed.push(c);
    if (catalogSet.has(key)) catalogCourses.push(c);
  }
  return { confirmed, excluded, catalogCourses };
}

function updateCourseBadge() {
  const { confirmed, catalogCourses } = getSplitCourses();
  const cLen = confirmed.length;
  const catLen = catalogCourses.length;
  if (!knownCourses.length) {
    courseBadge.textContent = 'لم تُحدد بعد';
    courseBadge.className = 'pill';
  } else {
    courseBadge.textContent = 'عندي ' + cLen + ' · كتالوج ' + catLen;
    courseBadge.className = 'pill' + (cLen || catLen ? ' good' : '');
  }
  courseCountHint.textContent = 'عندي: ' + cLen + ' · للكتالوج: ' + catLen;
}

function persistCourseSelection() {
  const { confirmed, excluded, catalogCourses } = getSplitCourses();
  hasSavedCatalogList = true;
  updateCourseBadge();
  return new Promise((resolve) => {
    chrome.storage.local.set(
      { confirmedCourses: confirmed, excludedCourses: excluded, catalogCourses },
      () => resolve({ confirmed, excluded, catalogCourses })
    );
  });
}

function renderDiscoveredCourses() {
  courseList.innerHTML = '';
  if (!knownCourses.length) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:10px 4px; text-align:center; font-size:11.2px; color:var(--muted);';
    empty.textContent = 'لا توجد مواد بعد — اضغط «اكتشاف من Teams» أو أضف مادة يدوياً بالأسفل.';
    courseList.appendChild(empty);
    updateCourseBadge();
    return;
  }
  for (const c of knownCourses) {
    const key = normCourse(c);
    const isMine = !excludedSet.has(key);
    const isCat = catalogSet.has(key);
    const row = document.createElement('div');
    row.className = 'item' + (!isMine && !isCat ? ' excluded' : '');

    const span = document.createElement('span');
    span.className = 'cname';
    span.style.flex = '1';
    span.style.minWidth = '0';
    span.textContent = c;
    span.title = c;

    const toggles = document.createElement('div');
    toggles.className = 'item-toggles';

    const mineLbl = document.createElement('label');
    mineLbl.className = 'mini-tgl' + (isMine ? ' on-mine' : '');
    mineLbl.title = 'تظهر في مخططك الشخصي';
    const mineCb = document.createElement('input');
    mineCb.type = 'checkbox';
    mineCb.checked = isMine;
    const mineTxt = document.createElement('span');
    mineTxt.textContent = 'عندي';
    mineLbl.appendChild(mineCb);
    mineLbl.appendChild(mineTxt);

    const catLbl = document.createElement('label');
    catLbl.className = 'mini-tgl' + (isCat ? ' on-cat' : '');
    catLbl.title = 'تُرفع إلى كتالوج الداتابيز لأصحابك (حتى لو مش عندك)';
    const catCb = document.createElement('input');
    catCb.type = 'checkbox';
    catCb.checked = isCat;
    const catTxt = document.createElement('span');
    catTxt.textContent = 'للكتالوج';
    catLbl.appendChild(catCb);
    catLbl.appendChild(catTxt);

    const refreshRow = () => {
      const mOn = !excludedSet.has(key);
      const cOn = catalogSet.has(key);
      row.className = 'item' + (!mOn && !cOn ? ' excluded' : '');
      mineLbl.className = 'mini-tgl' + (mOn ? ' on-mine' : '');
      catLbl.className = 'mini-tgl' + (cOn ? ' on-cat' : '');
    };

    mineCb.addEventListener('change', async () => {
      if (mineCb.checked) excludedSet.delete(key);
      else excludedSet.add(key);
      refreshRow();
      const { confirmed, catalogCourses } = await persistCourseSelection();
      setStatus('تم حفظ اختيارك ✓ (عندي: ' + confirmed.length + ' · للكتالوج: ' + catalogCourses.length + ')', 'ok');
    });

    catCb.addEventListener('change', async () => {
      if (catCb.checked) catalogSet.add(key);
      else catalogSet.delete(key);
      refreshRow();
      const { confirmed, catalogCourses } = await persistCourseSelection();
      setStatus('تم حفظ اختيار الكتالوج ✓ (عندي: ' + confirmed.length + ' · للكتالوج: ' + catalogCourses.length + ')', 'ok');
    });

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'rm-btn';
    rm.textContent = '×';
    rm.title = 'حذف المادة من القائمة نهائياً';
    rm.addEventListener('click', async () => {
      knownCourses = knownCourses.filter((x) => normCourse(x) !== key);
      excludedSet.delete(key);
      catalogSet.delete(key);
      renderDiscoveredCourses();
      await persistCourseSelection();
      setStatus('تم حذف «' + c + '» من قائمة الإضافة ✓', 'ok');
    });

    toggles.appendChild(mineLbl);
    toggles.appendChild(catLbl);
    toggles.appendChild(rm);
    row.appendChild(span);
    row.appendChild(toggles);
    courseList.appendChild(row);
  }
  updateCourseBadge();
}

function addManualCourse() {
  const val = String(manualCourseInput.value || '').replace(/\s+/g, ' ').trim();
  if (!val) return;
  const key = normCourse(val);
  mergeKnownCourses([val]);
  excludedSet.delete(key);
  catalogSet.add(key);
  manualCourseInput.value = '';
  renderDiscoveredCourses();
  void persistCourseSelection();
  setStatus('تمت إضافة «' + val + '» وتفعيلها للسحب ✓', 'ok');
}

manageCoursesBtn.addEventListener('click', () => {
  const openNow = confirmPanel.style.display === 'block';
  confirmPanel.style.display = openNow ? 'none' : 'block';
  if (!openNow) renderDiscoveredCourses();
});
addCourseBtn.addEventListener('click', addManualCourse);
manualCourseInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); addManualCourse(); }
});
selectAllBtn.addEventListener('click', async () => {
  excludedSet.clear();
  renderDiscoveredCourses();
  await persistCourseSelection();
  setStatus('تم تفعيل كل المواد (' + knownCourses.length + ') للسحب ✓', 'ok');
});
selectNoneBtn.addEventListener('click', async () => {
  excludedSet = new Set(knownCourses.map(normCourse));
  renderDiscoveredCourses();
  await persistCourseSelection();
  setStatus('تم استبعاد كل المواد من «عندي» (تبقى قائمة الكتالوج كما هي).', '');
});
if (selectAllCatalogBtn) {
  selectAllCatalogBtn.addEventListener('click', async () => {
    catalogSet = new Set(knownCourses.map(normCourse));
    renderDiscoveredCourses();
    await persistCourseSelection();
    setStatus('تم تفعيل كل المواد (' + knownCourses.length + ') للكتالوج ✓', 'ok');
  });
}
if (selectNoneCatalogBtn) {
  selectNoneCatalogBtn.addEventListener('click', async () => {
    catalogSet.clear();
    renderDiscoveredCourses();
    await persistCourseSelection();
    setStatus('تم إخلاء قائمة الكتالوج (تبقى قائمة «عندي» كما هي).', '');
  });
}
if (catalogDraftOnlyEl) {
  catalogDraftOnlyEl.addEventListener('change', () => {
    chrome.storage.local.set({ catalogPublishMode: catalogDraftOnlyEl.checked ? 'draft' : 'published' });
  });
}
stopBtn.addEventListener('click', () => {
  progText.textContent = 'جاري الإيقاف...';
  chrome.runtime.sendMessage({ type: 'MASAR_STOP_JOB' });
});

if (retryFailedPdfsBtn) {
  retryFailedPdfsBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'MASAR_RETRY_FAILED_PDFS' }, (resp) => {
      if (resp && resp.pdfQueueStats) renderPdfQueueStats(resp.pdfQueueStats);
      setStatus('تمت إعادة جدولة ' + (resp?.retried || 0) + ' ملف PDF للتحميل في الخلفية ✓', 'ok');
    });
  });
}

// Initial hydrate from Service Worker
chrome.runtime.sendMessage({ type: 'MASAR_GET_CONFIG' }, (cfg) => {
  if (!cfg) return;
  if (cfg.appUrl) appUrlEl.value = cfg.appUrl;
  if (catalogUrlEl && cfg.catalogUrl) catalogUrlEl.value = cfg.catalogUrl;
  if (adminPasscodeEl && cfg.adminPasscode) adminPasscodeEl.value = cfg.adminPasscode;
  if (cfg.syncToken) tokenEl.value = cfg.syncToken;
  if (cfg.waGroups) waGroupsEl.value = cfg.waGroups;
  else if (Array.isArray(cfg.remoteWaGroups) && cfg.remoteWaGroups.length) waGroupsEl.value = cfg.remoteWaGroups.join('\n');
  autoSyncEl.checked = cfg.autoSync !== false;

  knownCourses = [];
  if (catalogDraftOnlyEl) {
    catalogDraftOnlyEl.checked = cfg.catalogPublishMode === 'draft';
  }
  const storedConfirmed = Array.isArray(cfg.confirmedCourses) ? cfg.confirmedCourses : [];
  const storedExcluded = Array.isArray(cfg.excludedCourses) ? cfg.excludedCourses : [];
  const hasStoredCatalog = Array.isArray(cfg.catalogCourses);
  hasSavedCatalogList = hasStoredCatalog;
  excludedSet = new Set(storedExcluded.map(normCourse).filter(Boolean));
  catalogSet = new Set((hasStoredCatalog ? cfg.catalogCourses : storedConfirmed).map(normCourse).filter(Boolean));
  mergeKnownCourses(storedConfirmed);
  mergeKnownCourses(storedExcluded);
  if (hasStoredCatalog) mergeKnownCourses(cfg.catalogCourses);
  if (!knownCourses.length && Array.isArray(cfg.desktopCourses) && cfg.desktopCourses.length) {
    mergeKnownCourses(cfg.desktopCourses);
  }
  renderDiscoveredCourses();
  if (!storedConfirmed.length && knownCourses.length > 0) {
    confirmPanel.style.display = 'block';
  }
  if (cfg.pdfQueueStats) renderPdfQueueStats(cfg.pdfQueueStats);
  if (cfg.syncLog) renderSyncLog(cfg.syncLog);

  if (cfg.desktopOnline) {
    connPill.className = 'conn-pill ok';
    connPill.innerHTML = '<i class="dot"></i><span>متصل ✓</span>';
    if (pdfBadge) pdfBadge.textContent = (cfg.pdfCount || 0) + ' PDF';
    if (reviewPreviewBar && Number(cfg.reviewPendingCount || 0) > 0) {
      reviewPreviewBar.style.display = 'block';
      reviewPreviewBar.textContent = 'صندوق المراجعة: ' + cfg.reviewPendingCount + ' عنصر بانتظار اعتمادك في مسار.';
    }
    const { confirmed, excluded } = getSplitCourses();
    if (!cfg.activeJob || !cfg.activeJob.statusText) {
      setStatus(
        confirmed.length
          ? ('متصل بمسار v4.1 ✓\n• مواد مفعّلة: ' + confirmed.length + (excluded.length ? ' · مستبعدة: ' + excluded.length : '') + ' · مكتبة PDF: ' + (cfg.pdfCount || 0))
          : 'متصل بمسار ✓\nابدأ بالخطوة 1 لتحديد موادك من Teams.',
        'ok'
      );
    }
  } else {
    connPill.className = 'conn-pill err';
    connPill.innerHTML = '<i class="dot"></i><span>غير متصل</span>';
    if (!cfg.activeJob || !cfg.activeJob.running) {
      setStatus('مسار المحلي غير مفتوح حالياً (يمكنك مع ذلك النشر للكتالوج الأونلاين من الخطوة 4).', 'err');
    }
  }

  if (cfg.activeJob) {
    applyJobState(cfg.activeJob);
  }
});

autoSyncEl.addEventListener('change', () => chrome.storage.local.set({ autoSync: autoSyncEl.checked }));

saveCfgBtn.addEventListener('click', async () => {
  const candidateUrl = appUrlEl.value.trim().replace(/\/+$/, '');
  const candidateCatalogUrl = catalogUrlEl ? catalogUrlEl.value.trim().replace(/\/+$/, '') : '';
  if (candidateUrl) {
    try {
      const pu = new URL(candidateUrl);
      if (pu.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(pu.hostname) || !['47821', '3000'].includes(pu.port)) {
        setStatus('رابط الخادم المحلي يجب أن يكون على منفذ 47821 أو 3000.', 'err');
        return;
      }
    } catch {
      setStatus('رابط الخادم غير صالح.', 'err');
      return;
    }
  }
  if (candidateCatalogUrl) {
    try {
      const cu = new URL(candidateCatalogUrl);
      const isLocal = cu.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(cu.hostname) && ['47821', '3000'].includes(cu.port);
      if (cu.protocol !== 'https:' && !isLocal) {
        setStatus('رابط الكتالوج يجب أن يبدأ بـ https:// أو http://localhost:3000', 'err');
        return;
      }
      if (cu.protocol === 'https:') {
        const granted = await ensureCatalogOriginPermission(candidateCatalogUrl);
        if (!granted) {
          setStatus('تم رفض صلاحية الوصول لرابط الكتالوج — وافق على الصلاحية لتمكين النشر الأونلاين.', 'err');
          return;
        }
      }
    } catch {
      setStatus('رابط الكتالوج غير صالح.', 'err');
      return;
    }
  }
  chrome.storage.local.set({
    appUrl: candidateUrl || 'http://127.0.0.1:47821',
    catalogUrl: candidateCatalogUrl,
    adminPasscode: adminPasscodeEl ? adminPasscodeEl.value.trim() : '',
    syncToken: tokenEl.value.trim(),
    waGroups: waGroupsEl.value.trim(),
    autoSync: autoSyncEl.checked,
  }, () => setStatus('تم حفظ الإعدادات المتقدمة وتفعيل صلاحية الكتالوج ✓', 'ok'));
});

function sendMsgPromise(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (r) => {
      if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
      else resolve(r || { ok: false, error: 'لم يرد خادم الإضافة.' });
    });
  });
}

async function getActiveTeamsTab(allowWhatsApp = false) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !tab.url) return { err: 'لم يتم العثور على تبويب نشط.' };
  try {
    const parsed = new URL(tab.url);
    const h = parsed.hostname.toLowerCase();
    const isTeams = parsed.protocol === 'https:' && (
      h === 'teams.microsoft.com' || h.endsWith('.teams.microsoft.com')
      || h === 'teams.cloud.microsoft' || h.endsWith('.cloud.microsoft')
      || h === 'teams.live.com'
      || h === 'assignments.onenote.com'
      || h.endsWith('.sharepoint.com') || h.endsWith('.sharepoint-df.com')
    );
    const isWa = allowWhatsApp && parsed.protocol === 'https:' && h === 'web.whatsapp.com';
    if (isTeams || isWa) return { tab };
  } catch {}
  return { err: allowWhatsApp ? 'افتح Microsoft Teams أو WhatsApp Web أولاً.' : 'افتح Microsoft Teams أولاً.' };
}

async function startBackgroundJob(kind, needsCatalogPermission = false) {
  const { tab, err } = await getActiveTeamsTab(false);
  if (err) { setStatus(err, 'err'); return; }
  if (needsCatalogPermission) {
    const catUrl = catalogUrlEl ? catalogUrlEl.value.trim() : '';
    if (catUrl.startsWith('https://')) {
      const okPerm = await ensureCatalogOriginPermission(catUrl);
      if (!okPerm) {
        setStatus('يلزم السماح للإضافة بالوصول إلى رابط الكتالوج الأونلاين أولاً.', 'err');
        return;
      }
    }
  }
  const res = await sendMsgPromise({ type: 'MASAR_START_JOB', kind, tabId: tab.id });
  if (!res.ok) {
    setStatus(res.error || 'تعذر بدء العملية.', 'err');
    return;
  }
  setBusy(true);
  setProgress(true, 6, 'بدء التنفيذ في الخلفية (لن يتوقف إذا أغلقت النافذة)...');
  startStatusPolling();
}

// =========================================================
// STEP 1: DISCOVER & MANAGE COURSES
// =========================================================
scanCoursesBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { tab, err } = await getActiveTeamsTab(true);
    if (err) { setStatus(err, 'err'); return; }
    setStatus('جاري اكتشاف موادك من صفحة Teams...', '');
    const allowedGroups = waGroupsEl.value.split('\n').map((s) => s.trim()).filter(Boolean);
    const frameResults = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: inlineFrameScanner, args: [allowedGroups] });
    const foundCourses = new Set();
    let firstNote = '';
    for (const fr of frameResults || []) {
      const r = fr && fr.result;
      if (!r) continue;
      if (r.note && !firstNote) firstNote = r.note;
      (r.courses || []).forEach((c) => foundCourses.add(c));
    }
    const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses', 'catalogCourses']);
    excludedSet = new Set([...Array.from(excludedSet), ...((st.excludedCourses || []).map(normCourse))].filter(Boolean));
    if (Array.isArray(st.catalogCourses)) {
      hasSavedCatalogList = true;
      catalogSet = new Set([...Array.from(catalogSet), ...st.catalogCourses.map(normCourse)].filter(Boolean));
    }
    mergeKnownCourses(st.confirmedCourses || []);
    mergeKnownCourses(st.excludedCourses || []);
    if (Array.isArray(st.catalogCourses)) mergeKnownCourses(st.catalogCourses);
    mergeKnownCourses(Array.from(foundCourses));
    if (!hasSavedCatalogList) {
      for (const fc of foundCourses) catalogSet.add(normCourse(fc));
    }
    if (!knownCourses.length) {
      setStatus(firstNote || 'لم يتم العثور على مواد. افتح قائمة All teams في Teams ثم أعد المحاولة.', 'err');
      return;
    }
    confirmPanel.style.display = 'block';
    renderDiscoveredCourses();
    const { confirmed, excluded } = await persistCourseSelection();
    setStatus('تم تحديث القائمة (' + knownCourses.length + ' مادة) ✓\n• مفعّلة: ' + confirmed.length + ' · مستبعدة: ' + excluded.length, 'ok');
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setBusy(false); }
});

saveCoursesBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { confirmed, excluded } = await persistCourseSelection();
    confirmPanel.style.display = 'none';
    if (!confirmed.length) {
      setStatus('تم حفظ القائمة ✓ (0 مواد مفعّلة · ' + excluded.length + ' مستبعدة).', 'ok');
      return;
    }
    const res = await sendMsgPromise({
      type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: 'Microsoft Teams',
      confirmedCoursesOnly: true, courses: confirmed, items: [], sharedFiles: [], force: true,
    });
    if (!res.ok) { setStatus('حُفظت القائمة في الإضافة لكن لم نصل لمسار المحلي:\n' + res.error, 'err'); return; }
    setStatus('تم حفظ ومزامنة القائمة بنجاح ✓\n• مفعّلة: ' + confirmed.length + ' · مستبعدة: ' + excluded.length, 'ok');
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setBusy(false); }
});

// =========================================================
// SINGLE-CHANNEL QUICK SCANS (FAST, DIRECT)
// =========================================================
scanOpenPostsBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { tab, err } = await getActiveTeamsTab(true);
    if (err) { setStatus(err, 'err'); return; }
    let isWaTab = false;
    try { isWaTab = new URL(tab.url || '').hostname.toLowerCase() === 'web.whatsapp.com'; } catch {}
    if (!isWaTab) {
      try {
        const swRes = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: ensurePostsTabSelectedOnly });
        if ((swRes || []).some((fr) => fr && fr.result && fr.result.switchedToPosts)) {
          setProgress(true, 22, 'الانتقال لتبويب Posts...');
          await new Promise((r) => setTimeout(r, 1800));
        }
      } catch {}
    }
    setProgress(true, 45, 'قراءة منشورات القناة المفتوحة...');
    const allowedGroups = waGroupsEl.value.split('\n').map((s) => s.trim()).filter(Boolean);
    const frameResults = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: inlineFrameScanner, args: [allowedGroups] });
    const items = [], links = new Set(), textChunks = [], chatMessages = [];
    let sourceType = 'teams', sourceName = '', activeCourse = '', channelUrl = '', note = '', groupSubtitle = '', membersCount = 0;
    for (const fr of frameResults || []) {
      const r = fr && fr.result;
      if (!r) continue;
      if (r.sourceType === 'whatsapp') sourceType = 'whatsapp';
      if (r.note && !note) note = r.note;
      if (r.activeCourse && !activeCourse) activeCourse = r.activeCourse;
      if (r.sourceName && !sourceName) sourceName = r.sourceName;
      if (r.channelUrl && !channelUrl) channelUrl = r.channelUrl;
      if (r.groupSubtitle && !groupSubtitle) groupSubtitle = r.groupSubtitle;
      if (r.membersCount > membersCount) membersCount = r.membersCount;
      (r.items || []).forEach((it) => items.push(it));
      (r.chatMessages || []).forEach((cm) => chatMessages.push(cm));
      (r.links || []).forEach((l) => links.add(l));
      if (r.pageText && r.pageText.length > 30) textChunks.push(r.pageText);
    }
    const cname = activeCourse || sourceName || '';
    if (sourceType === 'teams' && cname && excludedSet.has(normCourse(cname))) {
      setStatus('المادة «' + cname + '» مستبعدة من السحب حالياً.', 'err');
      return;
    }
    const pageText = textChunks.join('\n===\n').slice(0, 12000);
    if (!items.length && pageText.length < 30) {
      setStatus(note || 'لم يتم العثور على منشورات في تبويب Posts لهذه القناة — تأكد أن القناة بها منشورات، أو استخدم الخطوة 3 لسحب ملفات Shared.', 'err');
      return;
    }
    setProgress(true, 80, 'إرسال منشورات «' + cname + '» لمسار...');
    const res = await sendMsgPromise({
      type: 'MASAR_PUSH_SYNC', sourceType, sourceName: cname, activeCourse: cname,
      channelUrl: channelUrl || tab.url || '', confirmedCoursesOnly: true,
      courses: cname && sourceType === 'teams' ? [cname] : [],
      items: items.map((it) => ({ ...it, courseGuess: cname || it.courseGuess })),
      chatMessages: chatMessages.slice(-80), groupSubtitle, membersCount,
      sharedFiles: [], pageText, pageLinks: Array.from(links), force: true,
    });
    if (!res.ok) { setStatus('فشلت المزامنة:\n' + res.error, 'err'); return; }
    const totalHandled = (res.addedCount || 0) + (res.updatedCount || 0) + (res.duplicateCount || 0) + (res.reviewQueuedCount || 0);
    if (items.length === 0 && totalHandled === 0) {
      setStatus(
        sourceType === 'whatsapp'
          ? 'لم تُرصد رسائل أكاديمية جديدة في الجروب المفتوح على WhatsApp Web.'
          : 'لم تُرصد منشورات أكاديمية في تبويب Posts لهذه القناة — تأكد إن القناة فيها منشورات، أو استخدم الخطوة 3 لسحب ملفات Shared.',
        'err'
      );
      return;
    }
    setStatus(
      'تم مسح منشورات «' + (cname || 'القناة') + '» ✓\n• الممسوح: ' + items.length +
      ' · جديد: ' + (res.addedCount || 0) +
      (res.updatedCount ? ' · محدّث: ' + res.updatedCount : '') +
      (res.duplicateCount ? ' · مكرر: ' + res.duplicateCount : '') +
      (res.reviewQueuedCount ? ' · للمراجعة: ' + res.reviewQueuedCount : ''),
      'ok'
    );
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setProgress(false); setBusy(false); }
});

scanOpenSharedBtn.addEventListener('click', () => { void startBackgroundJob('scan_shared_open', false); });

// =========================================================
// WHATSAPP WEB ONE-CLICK GROUP MIRROR SYNC
// =========================================================
if (syncWaGroupBtn) {
  syncWaGroupBtn.addEventListener('click', async () => {
    setBusy(true);
    if (waSyncStatus) {
      waSyncStatus.style.display = 'block';
      waSyncStatus.style.color = 'var(--accent)';
      waSyncStatus.textContent = 'جاري فحص رسائل الجروب المفتوح على WhatsApp Web...';
    }
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const isWaTab = Boolean(tab && tab.id && tab.url && tab.url.startsWith('https://web.whatsapp.com/'));
      if (!isWaTab) {
        const msg = 'افتح جروب واتساب على https://web.whatsapp.com/ أولاً.';
        if (waSyncStatus) { waSyncStatus.style.color = 'var(--bad)'; waSyncStatus.textContent = msg; }
        setStatus(msg, 'err');
        return;
      }
      const scrollUp = Boolean(waScrollUpToggle && waScrollUpToggle.checked);
      setProgress(true, 45, scrollUp ? 'سحب الرسائل الأقدم ومزامنة الجروب...' : 'مراجعة رسائل الجروب الحالي...');
      const res = await new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, { type: 'MASAR_WA_SYNC_CURRENT_GROUP', scrollUp }, (r) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: 'أعد تحميل تبويب WhatsApp Web (F5) ثم أعد المحاولة.' });
          } else {
            resolve(r || { ok: false, error: 'لم يرد سكربت واتساب.' });
          }
        });
      });
      if (!res.ok) {
        if (waSyncStatus) { waSyncStatus.style.color = 'var(--bad)'; waSyncStatus.textContent = res.error || 'تعذر المزامنة'; }
        setStatus('تعذر مزامنة جروب واتساب:\n' + (res.error || 'خطأ غير معروف'), 'err');
        return;
      }
      const summaryLine =
        'تمت مزامنة ' + (res.chatAddedCount || 0) + ' رسالة جديدة · تخطي ' + (res.chatDuplicateCount || 0) + ' مكررة' +
        (res.addedCount ? (' · +' + res.addedCount + ' موعد/مهمة') : '');
      if (waSyncStatus) {
        waSyncStatus.style.color = 'var(--good)';
        waSyncStatus.textContent = '✓ ' + (res.groupName || 'WhatsApp') + ': ' + summaryLine;
      }
      setStatus('تمت مزامنة جروب «' + (res.groupName || 'WhatsApp') + '» إلى مسار ✓\n• ' + summaryLine, 'ok');
    } catch (e) {
      const errTxt = 'خطأ: ' + (e && e.message ? e.message : String(e));
      if (waSyncStatus) { waSyncStatus.style.color = 'var(--bad)'; waSyncStatus.textContent = errTxt; }
      setStatus(errTxt, 'err');
    } finally {
      setProgress(false);
      setBusy(false);
    }
  });
}

// =========================================================
// RESILIENT BACKGROUND MULTI-COURSE & CATALOG JOBS
// =========================================================
if (smartAllBtn) smartAllBtn.addEventListener('click', () => { void startBackgroundJob('smart_all', false); });
sweepPostsBtn.addEventListener('click', () => { void startBackgroundJob('sweep_posts', false); });
sweepSharedBtn.addEventListener('click', () => { void startBackgroundJob('sweep_shared', false); });
if (previewDiffCatalogBtn) previewDiffCatalogBtn.addEventListener('click', () => { void startBackgroundJob('preview_catalog_diff', true); });
if (publishAllCatalogBtn) publishAllCatalogBtn.addEventListener('click', () => { void startBackgroundJob('publish_catalog_all', true); });
if (publishOpenCatalogBtn) publishOpenCatalogBtn.addEventListener('click', () => { void startBackgroundJob('publish_catalog_open', true); });
if (confirmDiffPublishBtn) confirmDiffPublishBtn.addEventListener('click', () => { void startBackgroundJob('publish_diff_confirmed', true); });

// =========================================================
// TOOLS: DIAGNOSTICS + SETTINGS BACKUP (secrets are never included)
// =========================================================
const BACKUP_TEXT_KEYS = ['appUrl', 'catalogUrl', 'waGroups', 'catalogPublishMode'];
const BACKUP_LIST_KEYS = ['confirmedCourses', 'excludedCourses', 'catalogCourses'];

async function showInToolsBox(text, doneMsg) {
  $('toolsBox').value = text;
  try {
    await navigator.clipboard.writeText(text);
    setStatus(doneMsg + ' واتنسخ ✓', 'ok');
  } catch {
    setStatus(doneMsg + ' في المربع، انسخه يدوياً.', 'ok');
  }
}

// Runs inside the page: counts what the scrapers can actually see
function probePage() {
  const n = (sel) => document.querySelectorAll(sel).length;
  return {
    host: location.hostname,
    teamsTree: n('[role="treeitem"]'),
    teamsPosts: n('[data-tid="channel-pane-message"], [data-tid="post-message-container"]'),
    tabs: n('[role="tab"]'),
    fileRows: n('[data-automationid="DetailsRow"], [role="row"][aria-rowindex]'),
    waMain: n('#main'),
    waMessages: n('#main .message-in, #main .message-out, #main [data-testid="msg-container"]'),
    waDataIds: n('#main [data-id]'),
  };
}

$('diagBtn').addEventListener('click', async () => {
  setStatus('جاري الفحص...');
  const cfg = await sendMsgPromise({ type: 'MASAR_GET_CONFIG' });
  const st = await chrome.storage.local.get(['masarSafetyBreaker']);
  const lines = [
    'مسار ' + chrome.runtime.getManifest().version + ' — ' + new Date().toLocaleString('ar-EG'),
    'برنامج مسار: ' + (cfg.desktopOnline ? 'متصل' : 'غير متصل'),
    'رمز المزامنة: ' + (cfg.syncToken ? 'موجود' : 'غير موجود'),
    'كلمة مرور الأدمن: ' + (cfg.hasAdminPasscode ? 'موجودة' : 'غير موجودة'),
    'المزامنة التلقائية: ' + (cfg.autoSync ? 'شغالة' : 'مقفولة'),
    'مواد عندي: ' + (cfg.confirmedCourses || []).length,
    'إيقاف وقائي: ' + (st.masarSafetyBreaker?.tripped ? st.masarSafetyBreaker.reason : 'لا'),
    'ملفات PDF فاشلة: ' + (cfg.pdfQueueStats?.failed || 0),
  ];
  const { tab, err } = await getActiveTeamsTab(true);
  if (err) {
    lines.push('التبويب: ' + err);
  } else {
    try {
      const target = { tabId: tab.id, allFrames: true };
      for (const fr of await chrome.scripting.executeScript({ target, func: probePage })) {
        if (fr.result) lines.push('إطار: ' + JSON.stringify(fr.result));
      }
      for (const fr of await chrome.scripting.executeScript({ target, func: inlineFrameScanner, args: [[]] })) {
        const r = fr.result;
        if (!r || !(r.activeCourse || r.courses?.length || r.items?.length)) continue;
        lines.push('المادة/الجروب: ' + (r.activeCourse || 'لم تُكتشف') + ' · مواد: ' + (r.courses?.length || 0) + ' · منشورات: ' + (r.items?.length || 0));
      }
      for (const fr of await chrome.scripting.executeScript({ target, func: () => ({ spHost: location.hostname, hasSpCtx: Boolean(window._spPageContextInfo), spTitle: (window._spPageContextInfo && window._spPageContextInfo.webTitle) || '', spPath: (window._spPageContextInfo && window._spPageContextInfo.webServerRelativeUrl) || '' }) })) {
        const s = fr.result;
        if (s && /sharepoint/i.test(s.spHost || '')) lines.push('SharePoint: ' + s.spHost + ' · title=' + s.spTitle + ' · path=' + s.spPath);
      }
    } catch (e) {
      lines.push('تعذر فحص الصفحة: ' + e.message);
    }
  }
  (cfg.syncLog || []).slice(0, 5).forEach((l) => lines.push('سجل: ' + (l.title || '') + ' — ' + (l.detail || '')));
  await showInToolsBox(lines.join('\n'), 'التقرير جاهز');
});

$('exportCfgBtn').addEventListener('click', async () => {
  const data = await chrome.storage.local.get([...BACKUP_TEXT_KEYS, ...BACKUP_LIST_KEYS, 'autoSync']);
  await showInToolsBox(JSON.stringify(data), 'نسخة الإعدادات جاهزة (بدون الرمز وكلمة المرور)');
});

$('importCfgBtn').addEventListener('click', async () => {
  try {
    const data = JSON.parse($('toolsBox').value);
    const clean = {};
    for (const k of BACKUP_TEXT_KEYS) if (typeof data[k] === 'string') clean[k] = data[k];
    for (const k of BACKUP_LIST_KEYS) if (Array.isArray(data[k])) clean[k] = data[k].filter((x) => typeof x === 'string');
    if (typeof data.autoSync === 'boolean') clean.autoSync = data.autoSync;
    if (!Object.keys(clean).length) throw new Error('empty');
    await chrome.storage.local.set(clean);
    location.reload();
  } catch {
    setStatus('النص في المربع مش نسخة إعدادات صالحة.', 'err');
  }
});
