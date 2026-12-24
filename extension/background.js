// Masar Desktop MV3 Service Worker v4.0
const MAX_SYNC_LOG = 30;
const PDF_CONCURRENCY = 2;

async function getConfig() {
  const stored = await chrome.storage.local.get([
    'appUrl',
    'syncToken',
    'waGroups',
    'autoSync',
    'confirmedCourses',
    'excludedCourses',
    'sentHashes',
    'sentExtIds',
    'pdfQueueStats',
    'syncLog',
  ]);
  let bundled = {};
  try {
    const resp = await fetch(chrome.runtime.getURL('masar-config.json'));
    bundled = await resp.json();
  } catch {}

  const merged = {
    appUrl: (stored.appUrl || bundled.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, ''),
    syncToken: stored.syncToken || bundled.syncToken || '',
    waGroups: stored.waGroups !== undefined ? stored.waGroups : (bundled.waGroups || ''),
    autoSync: stored.autoSync !== undefined ? stored.autoSync : true,
    confirmedCourses: Array.isArray(stored.confirmedCourses) ? stored.confirmedCourses : [],
    excludedCourses: Array.isArray(stored.excludedCourses) ? stored.excludedCourses : [],
    sentHashes: Array.isArray(stored.sentHashes) ? stored.sentHashes : [],
    sentExtIds: stored.sentExtIds && typeof stored.sentExtIds === 'object' ? stored.sentExtIds : {},
    pdfQueueStats: stored.pdfQueueStats || { downloaded: 0, skipped: 0, failed: 0, pending: 0 },
    syncLog: Array.isArray(stored.syncLog) ? stored.syncLog : [],
  };

  if (!stored.syncToken && bundled.syncToken) {
    await chrome.storage.local.set({ appUrl: merged.appUrl, syncToken: merged.syncToken, waGroups: merged.waGroups, autoSync: merged.autoSync });
  }
  return merged;
}

async function appendSyncLog(entry) {
  try {
    const st = await chrome.storage.local.get(['syncLog']);
    const list = Array.isArray(st.syncLog) ? st.syncLog : [];
    list.unshift({ ts: new Date().toISOString(), ...entry });
    await chrome.storage.local.set({ syncLog: list.slice(0, MAX_SYNC_LOG) });
  } catch {}
}

let badgeCount = 0;
function updateBadge(text, color = '#5d69e6') {
  try {
    if (chrome.action && chrome.action.setBadgeText) {
      chrome.action.setBadgeText({ text: String(text || '') });
      if (chrome.action.setBadgeBackgroundColor) {
        chrome.action.setBadgeBackgroundColor({ color });
      }
    }
  } catch {}
}

function normCourse(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return String(h);
}

function isAllowedLocalAppUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    return p.protocol === 'http:' && (p.hostname === '127.0.0.1' || p.hostname === 'localhost') && p.port === '47821';
  } catch {
    return false;
  }
}

function buildSharePointDownloadUrl(rawUrl) {
  const u = String(rawUrl || '').trim();
  if (!u || !u.startsWith('https://')) return u;
  if (/sharepoint\.com/i.test(u) && !/download\.aspx/i.test(u)) {
    try {
      const parsed = new URL(u);
      const mSite = parsed.pathname.match(/^(\/(?:sites|teams)\/[^/]+)/i);
      const sitePath = mSite ? mSite[1] : '';
      if (sitePath && /\.pdf$/i.test(decodeURIComponent(parsed.pathname))) {
        return parsed.origin + sitePath + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(decodeURIComponent(parsed.pathname));
      }
    } catch {}
  }
  return u;
}

function isAllowedPdfFetchUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    if (p.protocol !== 'https:') return false;
    const h = p.hostname.toLowerCase();
    return (
      h === 'sharepoint.com' || h.endsWith('.sharepoint.com')
      || h === 'sharepoint-df.com' || h.endsWith('.sharepoint-df.com')
      || h === 'teams.microsoft.com' || h.endsWith('.teams.microsoft.com')
      || h === 'teams.cloud.microsoft' || h === 'teams.live.com'
      || h === 'assignments.onenote.com'
      || h === 'drive.google.com' || h === 'docs.google.com' || h.endsWith('.googleusercontent.com')
      || h === 'onedrive.live.com' || h === '1drv.ms'
    );
  } catch {
    return false;
  }
}

async function fetchPdfBytesDirect(rawUrl, maxBytes = 26214400) {
  if (!isAllowedPdfFetchUrl(rawUrl)) return { ok: false };
  const candidates = [];
  const dl = buildSharePointDownloadUrl(rawUrl);
  if (dl && dl !== rawUrl && isAllowedPdfFetchUrl(dl)) candidates.push(dl);
  candidates.push(rawUrl);
  for (const cand of candidates) {
    try {
      const resp = await fetch(cand, { credentials: 'include' });
      if (!resp.ok) continue;
      const clLen = Number(resp.headers.get('content-length') || 0);
      if (clLen > maxBytes) continue;
      const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html')) continue;
      const blob = await resp.blob();
      if (!blob || blob.size < 400 || blob.size > maxBytes) continue;
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
      if (!isPdfMagic) continue;
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return { ok: true, base64Data: btoa(bin), mimeType: 'application/pdf', sizeBytes: blob.size };
    } catch {}
  }
  return { ok: false };
}

async function fetchAttachmentPreviewB64(rawUrl, fileName) {
  const u = String(rawUrl || '').trim();
  const nm = String(fileName || '').trim();
  if (!isAllowedPdfFetchUrl(u)) return null;
  const looksPreviewable = /\.(pdf|png|jpe?g|webp)(\?|$|#)/i.test(nm)
    || /\.(pdf|png|jpe?g|webp)(\?|$|#)/i.test(u)
    || /sharepoint\.com/i.test(u);
  if (!looksPreviewable) return null;

  const candidates = [];
  const dl = buildSharePointDownloadUrl(u);
  if (dl && dl !== u) candidates.push(dl);
  candidates.push(u);

  for (const cand of candidates) {
    try {
      const resp = await fetch(cand, { credentials: 'include' });
      if (!resp.ok) continue;
      const clLen = Number(resp.headers.get('content-length') || 0);
      if (clLen > 10500000) continue;
      const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html')) continue;
      const blob = await resp.blob();
      if (!blob || blob.size < 400 || blob.size > 10500000) continue;
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
      const isImg = ctype.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(nm || cand);
      if (!isPdfMagic && !isImg) continue;
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return { base64Data: btoa(bin), mimeType: isPdfMagic ? 'application/pdf' : (ctype || 'image/jpeg') };
    } catch {}
  }
  return null;
}

// =========================================================
// BACKGROUND PDF DOWNLOAD QUEUE (CONCURRENCY = 2)
// =========================================================
const PdfDownloadQueue = {
  items: [],
  active: 0,
  stats: { downloaded: 0, skipped: 0, failed: 0, pending: 0 },
  seenKeys: new Set(),

  async enqueue(candidates, tabId = null) {
    const cfg = await getConfig();
    if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) return { ok: false, enqueued: 0 };
    const clean = (Array.isArray(candidates) ? candidates : []).filter((c) => {
      if (!c || !isAllowedPdfFetchUrl(c.url)) return false;
      const nm = String(c.name || '').toLowerCase();
      const u = String(c.url || '').toLowerCase();
      return nm.endsWith('.pdf') || u.includes('.pdf') || u.includes('download.aspx');
    });
    if (!clean.length) return { ok: true, enqueued: 0 };

    let missing = clean;
    try {
      const resp = await fetch(cfg.appUrl + '/api/sync/files/missing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
        body: JSON.stringify({ files: clean }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.autoDownloadPdfs === false) return { ok: true, enqueued: 0, disabled: true };
        missing = Array.isArray(data.missing) ? data.missing : [];
      }
    } catch {}

    let added = 0;
    for (const m of missing) {
      const k = String(m.url || m.name || '').toLowerCase();
      if (!k || this.seenKeys.has(k)) { this.stats.skipped++; continue; }
      this.seenKeys.add(k);
      this.items.push({ ...m, tabId });
      added++;
    }
    this.stats.pending = this.items.length + this.active;
    await this.persistStats();
    this.pump();
    return { ok: true, enqueued: added };
  },

  async persistStats() {
    try { await chrome.storage.local.set({ pdfQueueStats: { ...this.stats } }); } catch {}
  },

  pump() {
    while (this.active < PDF_CONCURRENCY && this.items.length > 0) {
      const job = this.items.shift();
      this.active++;
      this.stats.pending = this.items.length + this.active;
      this.runOne(job).finally(() => {
        this.active--;
        this.stats.pending = this.items.length + this.active;
        void this.persistStats();
        if (this.items.length > 0) this.pump();
      });
    }
  },

  async runOne(job) {
    const cfg = await getConfig();
    if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) { this.stats.failed++; return; }
    let fetched = null;
    if (job.tabId) {
      try {
        fetched = await new Promise((resolve) => {
          chrome.tabs.sendMessage(job.tabId, { type: 'MASAR_FETCH_PDF_BYTES', url: job.url, fileName: job.name }, (r) => {
            if (chrome.runtime.lastError) resolve(null);
            else resolve(r || null);
          });
        });
      } catch {}
    }
    if (!fetched || !fetched.ok || !fetched.base64Data) {
      fetched = await fetchPdfBytesDirect(job.url, 26214400);
    }
    if (!fetched || !fetched.ok || !fetched.base64Data) {
      this.stats.failed++;
      const failKey = String(job.url || job.name || '').toLowerCase();
      if (failKey) this.seenKeys.delete(failKey);
      await appendSyncLog({ kind: 'pdf_skip', title: job.name || 'PDF', detail: 'تعذر تحميل الملف بالجلسة الحالية' });
      return;
    }
    try {
      const up = await fetch(cfg.appUrl + '/api/sync/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
        body: JSON.stringify({
          fileName: job.name || 'document.pdf',
          courseName: job.course || 'General',
          taskId: job.taskId || '',
          sourceUrl: job.url || '',
          sourceType: 'teams',
          base64Data: fetched.base64Data,
        }),
      });
      const data = await up.json().catch(() => ({}));
      if (up.ok && data.ok) {
        this.stats.downloaded++;
        await appendSyncLog({
          kind: 'pdf_ok',
          title: job.name || 'PDF',
          detail: data.scheduleQueued ? 'تم حفظه واكتشاف جدول امتحانات!' : ('تم حفظه (' + (data.pageCount || 0) + ' ص)'),
        });
      } else {
        this.stats.failed++;
      }
    } catch {
      this.stats.failed++;
    }
  },
};

function setupContextMenus() {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'masar-clip-selection',
        title: 'أضف النص المحدد إلى مسار',
        contexts: ['selection'],
      });
      chrome.contextMenus.create({
        id: 'masar-save-link-pdf',
        title: 'حفظ الرابط / PDF في مكتبة مسار',
        contexts: ['link', 'page'],
      });
    });
  } catch {}
}

chrome.runtime.onInstalled.addListener(() => {
  void getConfig();
  setupContextMenus();
});
chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const cfg = await getConfig();
  if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) return;
  const pageTitle = String((tab && tab.title) || 'Web Clipper').slice(0, 120);
  const pageUrl = String((tab && tab.url) || '');

  if (info.menuItemId === 'masar-clip-selection' && info.selectionText) {
    const sel = String(info.selectionText || '').trim().slice(0, 2500);
    if (!sel) return;
    const title = sel.split('\n')[0].trim().slice(0, 140) || pageTitle;
    try {
      const resp = await fetch(cfg.appUrl + '/api/sync/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
        body: JSON.stringify({
          sourceType: 'teams',
          sourceName: pageTitle,
          activeCourse: '',
          channelUrl: pageUrl,
          confirmedCoursesOnly: true,
          courses: [],
          structuredItems: [{
            externalMessageId: 'clip:' + simpleHash(pageUrl + '|' + sel.slice(0, 200)),
            title,
            type: 'announcement',
            notes: sel,
            originalMessage: sel,
            attachmentUrls: pageUrl.startsWith('https://') ? [pageUrl] : [],
            manualClip: true,
            structured: true,
          }],
        }),
      });
      if (resp.ok) {
        badgeCount++;
        updateBadge(String(badgeCount), '#197a5a');
        await appendSyncLog({ kind: 'clip', title, detail: 'أُضيف عبر كليك يمين' });
      }
    } catch {}
    return;
  }

  if (info.menuItemId === 'masar-save-link-pdf') {
    const targetUrl = String(info.linkUrl || info.pageUrl || '').trim();
    if (!targetUrl.startsWith('https://')) return;
    let guessName = 'saved.pdf';
    try {
      const p = new URL(targetUrl);
      const seg = decodeURIComponent(p.pathname.split('/').pop() || '');
      if (seg) guessName = seg.slice(0, 120);
    } catch {}
    if (/\.pdf(\?|$|#)/i.test(targetUrl) || /\.pdf$/i.test(guessName)) {
      await PdfDownloadQueue.enqueue([{ name: guessName, url: targetUrl, course: 'General' }], tab ? tab.id : null);
    } else {
      try {
        await fetch(cfg.appUrl + '/api/sync/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
          body: JSON.stringify({
            sourceType: 'teams',
            sourceName: pageTitle,
            channelUrl: pageUrl,
            confirmedCoursesOnly: true,
            courses: [],
            structuredItems: [{
              externalMessageId: 'link:' + simpleHash(targetUrl),
              title: guessName || pageTitle,
              type: 'material',
              notes: 'رابط محفوظ من المتصفح: ' + targetUrl,
              attachmentUrls: [targetUrl],
              manualClip: true,
              structured: true,
            }],
          }),
        });
        await appendSyncLog({ kind: 'clip', title: guessName || pageTitle, detail: 'رابط محفوظ' });
      } catch {}
    }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'MASAR_GET_CONFIG') {
    getConfig().then(async (cfg) => {
      if (cfg.appUrl && !isAllowedLocalAppUrl(cfg.appUrl)) {
        cfg.appUrl = 'http://127.0.0.1:47821';
      }
      if (cfg.appUrl && cfg.syncToken) {
        try {
          const r = await fetch(cfg.appUrl + '/api/sync/config', {
            headers: { Authorization: 'Bearer ' + cfg.syncToken },
          });
          if (r.ok) {
            const remote = await r.json();
            if (Array.isArray(remote.monitoredWhatsAppGroups)) cfg.remoteWaGroups = remote.monitoredWhatsAppGroups;
            if (Array.isArray(remote.desktopCourses)) cfg.desktopCourses = remote.desktopCourses;
            cfg.autoDownloadPdfs = remote.autoDownloadPdfs !== false;
            cfg.maxAutoPdfMb = Number(remote.maxAutoPdfMb || 25);
            cfg.reviewPendingCount = Number(remote.reviewPendingCount || 0);
            cfg.pdfCount = Number(remote.pdfCount || 0);
            cfg.desktopOnline = true;
          }
        } catch {
          cfg.desktopOnline = false;
        }
      }
      const safeCfg = { ...cfg };
      const popupUrl = chrome.runtime.getURL('popup.html');
      const isPopup = Boolean(sender && typeof sender.url === 'string' && sender.url.startsWith(popupUrl));
      if (!isPopup || (sender && sender.tab)) {
        delete safeCfg.syncToken;
      }
      sendResponse(safeCfg);
    });
    return true;
  }

  if (msg.type === 'MASAR_GET_STATUS') {
    getConfig().then((cfg) => {
      sendResponse({
        ok: true,
        pdfQueueStats: PdfDownloadQueue.stats,
        syncLog: cfg.syncLog || [],
      });
    });
    return true;
  }

  if (msg.type === 'MASAR_GET_REVIEW_SUMMARY') {
    getConfig().then(async (cfg) => {
      if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) { sendResponse({ ok: false, pendingCount: 0, items: [] }); return; }
      try {
        const r = await fetch(cfg.appUrl + '/api/sync/review-summary', {
          headers: { Authorization: 'Bearer ' + cfg.syncToken },
        });
        if (!r.ok) { sendResponse({ ok: false, pendingCount: 0, items: [] }); return; }
        const data = await r.json();
        sendResponse(data);
      } catch {
        sendResponse({ ok: false, pendingCount: 0, items: [] });
      }
    });
    return true;
  }

  if (msg.type === 'MASAR_ENQUEUE_PDFS') {
    const tid = (sender && sender.tab && sender.tab.id) || null;
    PdfDownloadQueue.enqueue(msg.files || [], tid).then((res) => sendResponse(res));
    return true;
  }

  if (msg.type === 'MASAR_UPLOAD_PDF') {
    (async () => {
      const cfg = await getConfig();
      if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) { sendResponse({ ok: false, error: 'مسار غير متصل' }); return; }
      try {
        const resp = await fetch(cfg.appUrl + '/api/sync/files/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.syncToken },
          body: JSON.stringify({
            fileName: msg.fileName || 'document.pdf',
            courseName: msg.courseName || 'General',
            taskId: msg.taskId || '',
            sourceUrl: msg.sourceUrl || '',
            sourceType: msg.sourceType || 'whatsapp',
            caption: msg.caption || '',
            base64Data: msg.base64Data || '',
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data.ok) {
          PdfDownloadQueue.stats.downloaded++;
          await PdfDownloadQueue.persistStats();
          await appendSyncLog({
            kind: 'pdf_ok',
            title: msg.fileName || 'PDF',
            detail: data.scheduleQueued ? 'اكتشف جدول امتحانات!' : ('مكتبة مسار (' + (data.pageCount || 0) + ' ص)'),
          });
        }
        sendResponse(data);
      } catch {
        sendResponse({ ok: false, error: 'تعذر رفع ملف الـ PDF لمسار.' });
      }
    })();
    return true;
  }

  if (msg.type === 'MASAR_PUSH_SYNC') {
    (async () => {
      if (typeof sender !== 'undefined' && sender && sender.id && sender.id !== chrome.runtime.id) {
        sendResponse({ ok: false, error: 'مرسل غير موثوق.' });
        return;
      }
      const cfg = await getConfig();
      if (!isAllowedLocalAppUrl(cfg.appUrl)) {
        sendResponse({ ok: false, error: 'رابط خادم مسار غير مسموح به — تحقق من إعدادات الإضافة.' });
        return;
      }
      const incomingSourceType = msg.sourceType || 'teams';
      if (incomingSourceType === 'whatsapp') {
        const senderUrl = String((sender && sender.url) || '');
        const fromPopup = !sender || !sender.tab;
        if (!fromPopup && !senderUrl.startsWith('https://web.whatsapp.com/')) {
          sendResponse({ ok: false, error: 'مصدر غير مصرح به لرسائل واتساب.' });
          return;
        }
        const localWa = String(cfg.waGroups || '').split('\n').map((s) => s.trim()).filter(Boolean);
        const allowedWa = Array.from(new Set([...localWa, ...(cfg.remoteWaGroups || [])])).map((g) => String(g).toLowerCase()).filter(Boolean);
        const grpName = String(msg.activeCourse || msg.sourceName || '').trim().toLowerCase();
        if (!fromPopup && (!grpName || allowedWa.length === 0 || !allowedWa.some((g) => grpName.includes(g)))) {
          sendResponse({ ok: true, accepted: 0, skipped: true });
          return;
        }
      }
      const excluded = new Set((cfg.excludedCourses || []).map(normCourse).filter(Boolean));
      const isExcluded = (name) => {
        const n = normCourse(name);
        return Boolean(n && excluded.has(n));
      };
      const sentSet = new Set(cfg.sentHashes || []);
      const sentExt = { ...(cfg.sentExtIds || {}) };
      const activeCourse = typeof msg.activeCourse === 'string' ? msg.activeCourse.trim() : '';

      if (activeCourse && isExcluded(activeCourse) && (msg.sourceType || 'teams') === 'teams') {
        sendResponse({ ok: true, accepted: 0, addedCount: 0, updatedCount: 0, duplicateCount: 0, coursesAccepted: 0, skipped: true, skippedExcluded: true });
        return;
      }

      const rawCourses = Array.isArray(msg.courses) ? msg.courses : [];
      const filteredCourses = rawCourses.filter((c) => !isExcluded(c));
      const newCourses = msg.force
        ? filteredCourses
        : filteredCourses.filter((c) => !sentSet.has('crs:' + simpleHash(normCourse(c))));

      const rawItems = Array.isArray(msg.items) ? msg.items : [];
      const filteredItems = rawItems.filter((it) => {
        const guess = String(it.courseGuess || activeCourse || '');
        if (guess && isExcluded(guess)) return false;
        if (msg.force || it.manualClip) return true;
        const extId = String(it.externalMessageId || '').trim();
        const modAt = String(it.lastModifiedAt || '').trim();
        if (extId) {
          if (sentExt[extId] && (!modAt || sentExt[extId] === modAt)) return false;
          return true;
        }
        const fp = 'itm:' + simpleHash((it.rawText || '') + '|' + Boolean(it.completedHint));
        return !sentSet.has(fp);
      });

      const rawStructured = Array.isArray(msg.structuredItems) ? msg.structuredItems : [];
      const filteredStructured = rawStructured.filter((it) => {
        if (!it || !it.title) return false;
        const guess = String(it.courseGuess || activeCourse || '');
        if (guess && isExcluded(guess)) return false;
        if (msg.force || it.manualClip) return true;
        const extId = String(it.externalMessageId || '').trim();
        const modAt = String(it.lastModifiedAt || '').trim();
        if (extId && sentExt[extId] && (!modAt || sentExt[extId] === modAt)) return false;
        return true;
      });

      const rawSharedFiles = Array.isArray(msg.sharedFiles) ? msg.sharedFiles : [];
      const filteredSharedFiles = rawSharedFiles.filter((sf) => {
        if (!sf || !sf.name) return false;
        const guess = String(sf.courseGuess || activeCourse || '');
        if (guess && isExcluded(guess)) return false;
        if (msg.force) return true;
        const fp = 'sf:' + simpleHash(normCourse(guess) + '|' + (sf.folder || '') + '|' + sf.name + '|' + (sf.downloadUrl || ''));
        return !sentSet.has(fp);
      });

      const pageText = typeof msg.pageText === 'string' ? msg.pageText.trim() : '';
      const pageLinks = Array.isArray(msg.pageLinks) ? msg.pageLinks : [];
      const pageHash = pageText ? 'pg:' + simpleHash(activeCourse + '|' + pageText.slice(0, 4000)) : '';
      const shouldSendPageText = Boolean(pageText.length >= 20 && (msg.force || !sentSet.has(pageHash)));

      const rawChatMsgs = Array.isArray(msg.chatMessages) ? msg.chatMessages.slice(-80) : [];
      const sanitizedChatMsgs = (incomingSourceType === 'whatsapp' ? rawChatMsgs : [])
        .filter((cm) => cm && typeof cm === 'object' && (cm.text || cm.externalMessageId))
        .map((cm) => ({
          externalMessageId: String(cm.externalMessageId || '').slice(0, 160),
          direction: cm.direction === 'out' ? 'out' : 'in',
          status: cm.direction === 'out' && ['sent', 'delivered', 'read'].includes(String(cm.status || '')) ? String(cm.status) : (cm.direction === 'out' ? 'delivered' : ''),
          sender: String(cm.sender || '').slice(0, 80),
          preMeta: String(cm.preMeta || '').slice(0, 160),
          text: String(cm.text || '').slice(0, 2000),
          quotedSender: String(cm.quotedSender || '').slice(0, 80),
          quotedText: String(cm.quotedText || '').slice(0, 240),
        }));

      if (newCourses.length === 0 && filteredItems.length === 0 && filteredStructured.length === 0 && filteredSharedFiles.length === 0 && sanitizedChatMsgs.length === 0 && !shouldSendPageText) {
        sendResponse({ ok: true, accepted: 0, addedCount: 0, updatedCount: 0, duplicateCount: 0, coursesAccepted: 0, skipped: true });
        return;
      }

      if ((msg.sourceType || 'teams') === 'teams' && filteredItems.length > 0) {
        let enrichLeft = 6;
        let totalPvB64 = 0;
        const MAX_TOTAL_B64 = 12000000;
        for (const it of filteredItems) {
          if (enrichLeft <= 0 || totalPvB64 >= MAX_TOTAL_B64) break;
          const metas = Array.isArray(it.attachmentMeta) ? it.attachmentMeta.map((m) => ({ ...m })) : [];
          for (const m of metas) {
            if (enrichLeft <= 0 || totalPvB64 >= MAX_TOTAL_B64) break;
            if (!m || m.base64Data || !m.url) continue;
            const pv = await fetchAttachmentPreviewB64(m.url, m.name);
            if (pv && (totalPvB64 + pv.base64Data.length) <= MAX_TOTAL_B64) {
              m.base64Data = pv.base64Data;
              m.mimeType = pv.mimeType;
              totalPvB64 += pv.base64Data.length;
              enrichLeft--;
            }
          }
          if (metas.length > 0) it.attachmentMeta = metas;
        }
      }

      const syncPayload = {
        sourceType: msg.sourceType || 'teams',
        sourceName: msg.sourceName || activeCourse || (msg.sourceType === 'whatsapp' ? 'WhatsApp Web' : 'Microsoft Teams'),
        activeCourse,
        channelUrl: typeof msg.channelUrl === 'string' ? msg.channelUrl : '',
        confirmedCoursesOnly: Boolean(msg.confirmedCoursesOnly),
        courses: newCourses,
        items: filteredItems,
        structuredItems: filteredStructured,
        sharedFiles: filteredSharedFiles,
        chatMessages: sanitizedChatMsgs,
        groupSubtitle: incomingSourceType === 'whatsapp' && typeof msg.groupSubtitle === 'string' ? msg.groupSubtitle.slice(0, 120) : '',
        membersCount: incomingSourceType === 'whatsapp' ? Math.max(0, Math.min(100000, parseInt(msg.membersCount || 0, 10) || 0)) : 0,
        pageText: shouldSendPageText ? pageText : '',
        pageLinks,
        timeZone: (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) || 'Africa/Cairo',
      };

      try {
        const resp = await fetch(cfg.appUrl + '/api/sync/ingest', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + cfg.syncToken,
          },
          body: JSON.stringify(syncPayload),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          sendResponse({ ok: false, error: data.error || ('خطأ من مسار (' + resp.status + ')') });
          return;
        }

        const latestSt = await chrome.storage.local.get(['sentHashes', 'sentExtIds']);
        const mergedSentSet = new Set([...(Array.isArray(latestSt.sentHashes) ? latestSt.sentHashes : []), ...sentSet]);
        const mergedSentExt = { ...(latestSt.sentExtIds && typeof latestSt.sentExtIds === 'object' ? latestSt.sentExtIds : {}), ...sentExt };
        for (const c of newCourses) mergedSentSet.add('crs:' + simpleHash(normCourse(c)));
        for (const it of filteredItems) {
          const extId = String(it.externalMessageId || '').trim();
          if (extId) mergedSentExt[extId] = String(it.lastModifiedAt || '1');
          mergedSentSet.add('itm:' + simpleHash((it.rawText || '') + '|' + Boolean(it.completedHint)));
        }
        for (const sit of filteredStructured) {
          const extId = String(sit.externalMessageId || '').trim();
          if (extId) mergedSentExt[extId] = String(sit.lastModifiedAt || '1');
        }
        for (const sf of filteredSharedFiles) {
          const guess = normCourse(sf.courseGuess || activeCourse || '');
          mergedSentSet.add('sf:' + simpleHash(guess + '|' + (sf.folder || '') + '|' + sf.name + '|' + (sf.downloadUrl || '')));
        }
        if (shouldSendPageText && pageHash) mergedSentSet.add(pageHash);

        const extEntries = Object.entries(mergedSentExt).slice(-2000);
        await chrome.storage.local.set({
          sentHashes: Array.from(mergedSentSet).slice(-4000),
          sentExtIds: Object.fromEntries(extEntries),
          lastSyncAt: new Date().toISOString(),
        });

        const addedNow = Number(data.addedCount || 0) + Number(data.updatedCount || 0);
        if (addedNow > 0 || Number(data.reviewQueuedCount || 0) > 0) {
          badgeCount += addedNow;
          const badgeTxt = Number(data.reviewQueuedCount || 0) > 0 ? (badgeCount + '!') : String(badgeCount);
          updateBadge(badgeTxt, Number(data.reviewQueuedCount || 0) > 0 ? '#d97706' : '#197a5a');
          await appendSyncLog({
            kind: 'sync',
            title: syncPayload.sourceName,
            detail: '+' + (data.addedCount || 0) + ' جديد · ' + (data.updatedCount || 0) + ' محدّث' + (data.reviewQueuedCount ? (' · ' + data.reviewQueuedCount + ' مراجعة') : ''),
          });
        }

        if (cfg.autoDownloadPdfs !== false) {
          const pdfCands = [];
          for (const sf of filteredSharedFiles) {
            if (sf && /\.pdf$/i.test(sf.name || '') && (sf.downloadUrl || sf.viewUrl)) {
              pdfCands.push({ name: sf.name, url: sf.downloadUrl || sf.viewUrl, course: sf.courseGuess || activeCourse || 'General' });
            }
          }
          for (const it of [...filteredItems, ...filteredStructured]) {
            for (const m of (it.attachmentMeta || [])) {
              if (m && !m.base64Data && m.url && (/\.pdf/i.test(m.name || '') || /\.pdf/i.test(m.url))) {
                pdfCands.push({ name: m.name || 'document.pdf', url: m.url, course: it.courseGuess || activeCourse || 'General' });
              }
            }
          }
          if (pdfCands.length > 0) {
            void PdfDownloadQueue.enqueue(pdfCands, (sender && sender.tab && sender.tab.id) || null);
          }
        }

        sendResponse({
          ok: true,
          via: 'desktop',
          accepted: data.accepted || 0,
          addedCount: data.addedCount || 0,
          updatedCount: data.updatedCount || 0,
          duplicateCount: data.duplicateCount || 0,
          reviewQueuedCount: data.reviewQueuedCount || 0,
          duplicateTitles: Array.isArray(data.duplicateTitles) ? data.duplicateTitles : [],
          coursesAccepted: data.coursesAccepted || 0,
        });
      } catch {
        sendResponse({
          ok: false,
          error: 'برنامج مسار غير شغال حالياً — افتح Masar.exe ثم أعد المحاولة.',
        });
      }
    })();
    return true;
  }
});
