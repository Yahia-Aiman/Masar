// Masar Desktop MV3 Service Worker v3.0
async function getConfig() {
  const stored = await chrome.storage.local.get([
    'appUrl',
    'syncToken',
    'waGroups',
    'autoSync',
    'confirmedCourses',
    'excludedCourses',
    'sentHashes',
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
  };

  if (!stored.syncToken && bundled.syncToken) {
    await chrome.storage.local.set({ appUrl: merged.appUrl, syncToken: merged.syncToken, waGroups: merged.waGroups, autoSync: merged.autoSync });
  }
  return merged;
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

async function fetchAttachmentPreviewB64(rawUrl, fileName) {
  const u = String(rawUrl || '').trim();
  const nm = String(fileName || '').trim();
  if (!u || !u.startsWith('https://')) return null;
  const looksPreviewable = /\.(pdf|png|jpe?g|webp)(\?|$|#)/i.test(nm)
    || /\.(pdf|png|jpe?g|webp)(\?|$|#)/i.test(u)
    || /sharepoint\.com/i.test(u);
  if (!looksPreviewable) return null;

  const candidates = [];
  if (/sharepoint\.com/i.test(u) && !/download\.aspx/i.test(u)) {
    try {
      const parsed = new URL(u);
      const mSite = parsed.pathname.match(/^(\/(?:sites|teams)\/[^/]+)/i);
      const sitePath = mSite ? mSite[1] : '';
      if (sitePath && /\.(pdf|png|jpe?g|webp)$/i.test(decodeURIComponent(parsed.pathname))) {
        candidates.push(parsed.origin + sitePath + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(decodeURIComponent(parsed.pathname)));
      }
    } catch {}
  }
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

chrome.runtime.onInstalled.addListener(() => {
  void getConfig();
});

function isAllowedLocalAppUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    return p.protocol === 'http:' && (p.hostname === '127.0.0.1' || p.hostname === 'localhost') && p.port === '47821';
  } catch {
    return false;
  }
}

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
            if (Array.isArray(remote.monitoredWhatsAppGroups)) {
              cfg.remoteWaGroups = remote.monitoredWhatsAppGroups;
            }
            if (Array.isArray(remote.desktopCourses)) {
              cfg.desktopCourses = remote.desktopCourses;
            }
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

  if (msg.type === 'MASAR_PUSH_SYNC') {
    (async () => {
      const cfg = await getConfig();
      if (!isAllowedLocalAppUrl(cfg.appUrl)) {
        sendResponse({ ok: false, error: 'رابط خادم مسار غير مسموح به — تحقق من إعدادات الإضافة.' });
        return;
      }
      const excluded = new Set((cfg.excludedCourses || []).map(normCourse).filter(Boolean));
      const isExcluded = (name) => {
        const n = normCourse(name);
        return Boolean(n && excluded.has(n));
      };
      const sentSet = new Set(cfg.sentHashes || []);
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
        if (msg.force) return true;
        const fp = 'itm:' + simpleHash((it.rawText || '') + '|' + Boolean(it.completedHint));
        return !sentSet.has(fp);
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

      if (newCourses.length === 0 && filteredItems.length === 0 && filteredSharedFiles.length === 0 && !shouldSendPageText) {
        sendResponse({ ok: true, accepted: 0, addedCount: 0, updatedCount: 0, duplicateCount: 0, coursesAccepted: 0, skipped: true });
        return;
      }

      // Enrich Teams post PDF/image attachments with inline preview bytes (capped at 14 MB total)
      if ((msg.sourceType || 'teams') === 'teams' && filteredItems.length > 0) {
        let enrichLeft = 8;
        let totalPvB64 = 0;
        const MAX_TOTAL_B64 = 14000000;
        for (const it of filteredItems) {
          if (enrichLeft <= 0 || totalPvB64 >= MAX_TOTAL_B64) break;
          const metas = Array.isArray(it.attachmentMeta) ? it.attachmentMeta.map((m) => ({ ...m })) : [];
          const seenMetaUrls = new Set(metas.map((m) => String(m.url || '').toLowerCase()).filter(Boolean));
          for (const rawU of (Array.isArray(it.attachmentUrls) ? it.attachmentUrls : [])) {
            const uStr = String(rawU || '').trim();
            if (uStr && !seenMetaUrls.has(uStr.toLowerCase()) && /\.(pdf|png|jpe?g|webp)(\?|$|#)/i.test(uStr)) {
              let nmGuess = (uStr.split('/').pop() || 'file.pdf').split('?')[0];
              try { nmGuess = decodeURIComponent(nmGuess); } catch {}
              nmGuess = nmGuess.slice(0, 140);
              metas.push({ url: uStr, name: nmGuess });
              seenMetaUrls.add(uStr.toLowerCase());
            }
          }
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
        sharedFiles: filteredSharedFiles,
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

        for (const c of newCourses) sentSet.add('crs:' + simpleHash(normCourse(c)));
        for (const it of filteredItems) sentSet.add('itm:' + simpleHash((it.rawText || '') + '|' + Boolean(it.completedHint)));
        for (const sf of filteredSharedFiles) {
          const guess = normCourse(sf.courseGuess || activeCourse || '');
          sentSet.add('sf:' + simpleHash(guess + '|' + (sf.folder || '') + '|' + sf.name + '|' + (sf.downloadUrl || '')));
        }
        if (shouldSendPageText && pageHash) sentSet.add(pageHash);

        await chrome.storage.local.set({
          sentHashes: Array.from(sentSet).slice(-4000),
          lastSyncAt: new Date().toISOString(),
        });

        sendResponse({
          ok: true,
          via: 'desktop',
          accepted: data.accepted || 0,
          addedCount: data.addedCount || 0,
          updatedCount: data.updatedCount || 0,
          duplicateCount: data.duplicateCount || 0,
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
