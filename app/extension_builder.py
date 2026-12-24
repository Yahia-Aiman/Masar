#!/usr/bin/env python3
"""
Masar Auto-Sync Browser Extension Builder v3.0 (Chrome / Edge — Manifest V3)
- Clean Masar-UI 3-Step Workflow:
  Step 1: Discover & confirm your Teams courses
  Step 2: Pull Deadlines, Exams, Assignments & Grades from Posts (All courses or current channel)
  Step 3: Pull Lectures, Labs/Sheets & Sections from Shared/SharePoint (All courses or current channel)
- 3-Layer Course Attribution (Teams Header + document.title + SharePoint webTitle + /sites/ slug)
- Recursive SharePoint REST + DOM Folder Walker (captures ALL folders: Lectures, Labs, Sections, Sheets, etc.)
- Auto-fetches small Grade PDFs/Images using browser SharePoint session for instant inline preview in Masar!
- Safe Anti-Ban WhatsApp Web watcher for user-selected college groups
"""

import io
import json
import zipfile
from pathlib import Path


def build_extension_files(app_url: str, sync_token: str, allowed_groups: list) -> dict:
    clean_url = app_url.rstrip("/")
    groups_text = "\n".join([str(g).strip() for g in (allowed_groups or []) if str(g).strip()])

    manifest = {
        "manifest_version": 3,
        "name": "Masar Auto-Sync — Microsoft Teams & WhatsApp Web",
        "version": "4.0.0",
        "description": "Automatically syncs Microsoft Teams courses, Assignments, Calendar, deadlines, Shared lectures/labs/sections, auto-downloaded PDF library & WhatsApp Web announcements straight to Masar Desktop.",
        "permissions": ["storage", "activeTab", "scripting", "tabs", "contextMenus"],
        "host_permissions": list(dict.fromkeys([
            "https://teams.microsoft.com/*",
            "https://*.teams.microsoft.com/*",
            "https://teams.cloud.microsoft/*",
            "https://*.cloud.microsoft/*",
            "https://teams.live.com/*",
            "https://*.sharepoint.com/*",
            "https://*.sharepoint-df.com/*",
            "https://assignments.onenote.com/*",
            "https://web.whatsapp.com/*",
            f"{clean_url}/*",
            "http://127.0.0.1:47821/*",
            "http://localhost:47821/*",
        ])),
        "background": {"service_worker": "background.js"},
        "action": {
            "default_popup": "popup.html",
            "default_title": "مسار — المزامنة التلقائية",
        },
        "content_scripts": [
            {
                "matches": [
                    "https://teams.microsoft.com/*",
                    "https://*.teams.microsoft.com/*",
                    "https://teams.cloud.microsoft/*",
                    "https://teams.live.com/*",
                    "https://assignments.onenote.com/*",
                ],
                "js": ["teams-net-hook.js"],
                "world": "MAIN",
                "all_frames": True,
                "run_at": "document_start",
            },
            {
                "matches": [
                    "https://teams.microsoft.com/*",
                    "https://*.teams.microsoft.com/*",
                    "https://teams.cloud.microsoft/*",
                    "https://*.cloud.microsoft/*",
                    "https://teams.live.com/*",
                    "https://*.sharepoint.com/*",
                    "https://*.sharepoint-df.com/*",
                    "https://assignments.onenote.com/*",
                ],
                "js": ["teams-content.js"],
                "all_frames": True,
                "run_at": "document_idle",
            },
            {
                "matches": ["https://web.whatsapp.com/*"],
                "js": ["whatsapp-blob-hook.js"],
                "world": "MAIN",
                "run_at": "document_start",
            },
            {
                "matches": ["https://web.whatsapp.com/*"],
                "js": ["whatsapp-content.js"],
                "run_at": "document_idle",
            },
        ],
    }

    default_config = {
        "appUrl": clean_url,
        "syncToken": sync_token.strip(),
        "waGroups": groups_text,
        "autoSync": True,
    }

    background_js = r"""// Masar Desktop MV3 Service Worker v4.0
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
"""

    popup_html = f"""<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>مسار — المزامنة التلقائية</title>
  <style>
    :root {{
      --bg:#0d0f16; --surface:#151822; --lift:#1b1f2c; --edge:#272c3c;
      --text:#f3f5fd; --sub:#9aa3bc; --muted:#77819c; --brand:#5d69e6;
      --brand-h:#6d78f2; --accent:#a4afff; --good:#59daba; --bad:#ff7d88;
    }}
    * {{ box-sizing:border-box; margin:0; padding:0; }}
    body {{
      font-family:"Segoe UI", Tahoma, sans-serif;
      width:405px; background:var(--bg); color:var(--text);
      padding:14px; font-size:12.5px; line-height:1.45;
    }}
    .topbar {{
      display:flex; align-items:center; justify-content:space-between;
      margin-bottom:12px; padding-bottom:11px; border-bottom:1px solid var(--edge);
    }}
    .brand {{ display:flex; align-items:center; gap:9px; }}
    .logo {{
      width:32px; height:32px; border-radius:10px; background:var(--surface);
      border:1px solid var(--edge); display:grid; place-items:center;
    }}
    .brand h1 {{ font-size:15px; font-weight:700; letter-spacing:-.2px; }}
    .brand small {{ display:block; font-size:10.5px; color:var(--sub); }}
    .conn-pill {{
      display:inline-flex; align-items:center; gap:6px; padding:4px 9px;
      border-radius:999px; font-size:10.5px; font-weight:600;
      background:#1b1f2c; border:1px solid var(--edge); color:var(--sub);
    }}
    .conn-pill.ok {{ background:#112922; border-color:#205745; color:var(--good); }}
    .conn-pill.err {{ background:#2a171f; border-color:#612d3c; color:var(--bad); }}
    .dot {{ width:7px; height:7px; border-radius:50%; background:currentColor; }}

    .step-card {{
      background:var(--surface); border:1px solid var(--edge); border-radius:13px;
      padding:11px 12px; margin-bottom:9px;
    }}
    .step-head {{
      display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:7px;
    }}
    .step-title {{ display:flex; align-items:center; gap:8px; font-size:12.5px; font-weight:700; }}
    .num {{
      width:22px; height:22px; border-radius:7px; background:#23294d; color:var(--accent);
      font-size:11.5px; font-weight:800; display:grid; place-items:center; flex-shrink:0;
    }}
    .pill {{
      font-size:10.5px; font-weight:600; padding:2px 8px; border-radius:999px;
      background:var(--lift); color:var(--sub); border:1px solid var(--edge);
    }}
    .pill.good {{ background:#112922; color:var(--good); border-color:#205745; }}
    .desc {{ font-size:11px; color:var(--sub); margin-bottom:8px; }}
    .btn-row {{ display:grid; grid-template-columns:1fr auto; gap:6px; }}
    .btn-row.single {{ grid-template-columns:1fr; }}

    button {{
      font-family:inherit; border:0; border-radius:9px; padding:8px 11px;
      font-size:11.8px; font-weight:600; cursor:pointer;
      display:inline-flex; align-items:center; justify-content:center; gap:6px;
      transition:background .15s, border-color .15s, opacity .15s;
    }}
    button:disabled {{ opacity:.5; cursor:wait; }}
    .btn-primary {{ background:var(--brand); color:#fff; }}
    .btn-primary:hover:not(:disabled) {{ background:var(--brand-h); }}
    .btn-good {{ background:#197a5a; color:#fff; }}
    .btn-good:hover:not(:disabled) {{ background:#1f8f6a; }}
    .btn-soft {{ background:#202748; color:var(--accent); border:1px solid #3d487e; }}
    .btn-soft:hover:not(:disabled) {{ background:#283159; }}
    .btn-outline {{ background:var(--lift); color:var(--text); border:1px solid var(--edge); }}
    .btn-outline:hover:not(:disabled) {{ background:#23293a; border-color:#3d445c; }}
    .btn-danger {{ background:#4a1d2a; color:var(--bad); border:1px solid #7d3245; }}
    .btn-link {{ background:transparent; color:var(--accent); padding:2px 6px; font-size:11px; }}

    .checklist-box {{
      margin-top:8px; padding-top:8px; border-top:1px solid var(--edge); display:none;
    }}
    .list {{
      max-height:135px; overflow-y:auto; background:var(--bg);
      border:1px solid var(--edge); border-radius:9px; padding:4px 8px; margin:6px 0 8px;
    }}
    .item {{
      display:flex; align-items:center; gap:7px; padding:5px 2px;
      font-size:11.6px; border-bottom:1px solid #181c28;
    }}
    .item:last-child {{ border-bottom:0; }}
    .item label {{
      display:flex; align-items:center; gap:7px; flex:1; min-width:0; cursor:pointer;
    }}
    .item input {{ accent-color:var(--brand); width:14px; height:14px; flex-shrink:0; }}
    .item .cname {{
      flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
    }}
    .item.excluded .cname {{
      color:var(--muted); text-decoration:line-through; opacity:.75;
    }}
    .item-tag {{
      font-size:9.8px; font-weight:700; padding:1px 6px; border-radius:999px; flex-shrink:0;
    }}
    .item-tag.on {{ background:#112922; color:var(--good); border:1px solid #205745; }}
    .item-tag.off {{ background:#2a171f; color:var(--bad); border:1px solid #612d3c; }}
    .rm-btn {{
      background:transparent; color:var(--muted); padding:1px 5px; border-radius:6px;
      font-size:14px; line-height:1; flex-shrink:0;
    }}
    .rm-btn:hover {{ background:#2a171f; color:var(--bad); }}
    .inline-add-row {{
      display:flex; gap:6px; margin-bottom:8px;
    }}
    .inline-add-row input {{
      flex:1; min-width:0; padding:6px 8px; border-radius:8px; border:1px solid var(--edge);
      background:var(--bg); color:var(--text); font-size:11.4px;
    }}
    .tiny-note {{ font-size:10.3px; color:var(--muted); margin-top:6px; line-height:1.4; }}

    .prog-wrap {{
      display:none; background:#191f38; border:1px solid #3c477d;
      border-radius:11px; padding:9px 11px; margin-bottom:9px;
    }}
    .prog-top {{ display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; font-size:11.2px; color:#d0d7ff; }}
    .bar-bg {{ height:6px; border-radius:99px; background:#0d0f16; overflow:hidden; }}
    .bar-fill {{ height:100%; width:0%; background:linear-gradient(90deg,#5d69e6,#59daba); transition:width .25s; }}

    .status {{
      font-size:11.4px; padding:9px 11px; border-radius:10px;
      background:var(--surface); border:1px solid var(--edge);
      color:var(--sub); white-space:pre-line; line-height:1.55; margin-bottom:8px;
    }}
    .status.ok {{ background:#10251e; border-color:#1f5241; color:#7de6c3; }}
    .status.err {{ background:#28161e; border-color:#5e2b3a; color:#ff98a1; }}

    .footer-row {{
      display:flex; align-items:center; justify-content:space-between;
      padding:6px 2px; font-size:11.2px; color:var(--sub);
    }}
    .switch {{ display:inline-flex; align-items:center; gap:6px; cursor:pointer; }}
    .switch input {{ accent-color:var(--good); }}

    details {{ margin-top:6px; background:var(--surface); border:1px solid var(--edge); border-radius:10px; padding:8px 10px; }}
    summary {{ cursor:pointer; font-size:11.2px; font-weight:600; color:var(--sub); }}
    label.fld {{ display:block; font-size:10.8px; color:var(--sub); margin:8px 0 3px; }}
    input[type="url"], input[type="password"], textarea {{
      width:100%; padding:6px 8px; border-radius:8px; border:1px solid var(--edge);
      background:var(--bg); color:var(--text); font-size:11.5px; direction:ltr; text-align:left;
    }}
  </style>
</head>
<body>
  <div class="topbar">
    <div class="brand">
      <div class="logo">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M5 18L9.5 6H12.5L8 18H5Z" fill="#6874ee"/>
          <path d="M11 18L15.5 6H18.5L14 18H11Z" fill="#a4afff"/>
          <circle cx="18.2" cy="16.2" r="2.2" fill="#59daba"/>
        </svg>
      </div>
      <div>
        <h1>مسار — المزامنة التلقائية</h1>
        <small>Microsoft Teams · SharePoint · WhatsApp</small>
      </div>
    </div>
    <span id="connPill" class="conn-pill"><i class="dot"></i><span>جاري الفحص</span></span>
  </div>

  <!-- QUICK SMART ALL-IN-ONE SYNC (v4.0) -->
  <section class="step-card" style="border-color:#3c477d;background:linear-gradient(135deg,#191e36,#151822);">
    <div class="step-head">
      <div class="step-title"><span class="num" style="background:#5d69e6;color:#fff;">★</span>مزامنة ذكية شاملة</div>
      <span id="pdfBadge" class="pill good">0 PDF</span>
    </div>
    <p class="desc">يسحب المواعيد + الواجبات + ملفات الـ PDF الناقصة تلقائياً في الخلفية إلى مكتبة مسار.</p>
    <div class="btn-row single">
      <button id="smartAllBtn" class="btn-primary">مزامنة ذكية شاملة (المواعيد + الواجبات + تحميل الـ PDF)</button>
    </div>
    <div id="reviewPreviewBar" style="display:none;margin-top:7px;padding:6px 9px;border-radius:8px;background:#2b2114;border:1px solid #6b4e1e;color:#ffd082;font-size:11px;"></div>
  </section>

  <!-- STEP 1: Interactive Course Manager -->
  <section class="step-card">
    <div class="step-head">
      <div class="step-title"><span class="num">1</span>إدارة مواد السحب</div>
      <span id="courseBadge" class="pill">0 مفعّلة</span>
    </div>
    <p class="desc">تحكّم في المواد في أي وقت: ألغِ التحديد لاستبعاد مادة من السحب، أو أضف/احذف براحتك.</p>
    <div class="btn-row">
      <button id="manageCoursesBtn" class="btn-outline">تعديل / استبعاد المواد</button>
      <button id="scanCoursesBtn" class="btn-soft">اكتشاف من Teams</button>
    </div>
    <div id="confirmPanel" class="checklist-box">
      <div class="step-head" style="margin-bottom:4px;">
        <span id="courseCountHint" style="font-size:11px; color:var(--accent);">مفعّلة: 0 · مستبعدة: 0</span>
        <div>
          <button id="selectAllBtn" type="button" class="btn-link">الكل</button>
          <button id="selectNoneBtn" type="button" class="btn-link">لا شيء</button>
        </div>
      </div>
      <div id="courseList" class="list"></div>
      <div class="inline-add-row">
        <input id="manualCourseInput" type="text" dir="auto" placeholder="إضافة اسم مادة يدوياً..." />
        <button id="addCourseBtn" type="button" class="btn-outline" style="padding:6px 10px;">+ إضافة</button>
      </div>
      <div class="btn-row single">
        <button id="saveCoursesBtn" class="btn-good">حفظ ومزامنة القائمة ✓</button>
      </div>
      <div class="tiny-note">أي تعديل يُحفظ فوراً تلقائياً — المواد المستبعدة لن يُسحب منها أي منشورات أو ملفات.</div>
    </div>
  </section>

  <!-- STEP 2: Sync Deadlines & Posts -->
  <section class="step-card">
    <div class="step-head">
      <div class="step-title"><span class="num">2</span>سحب المواعيد والمنشورات</div>
      <span class="pill">امتحانات · تكليفات · درجات</span>
    </div>
    <p class="desc">يمر على منشورات الدكاترة والمعيدين (بدون ردود الطلبة) ويسحب المواعيد والدرجات.</p>
    <div class="btn-row">
      <button id="sweepPostsBtn" class="btn-primary">سحب مواعيد كل موادي</button>
      <button id="scanOpenPostsBtn" class="btn-outline" title="سحب منشورات القناة المفتوحة حالياً فقط">الحالية فقط</button>
    </div>
  </section>

  <!-- STEP 3: Sync Shared Files (Lectures, Labs/Sheets, Sections) -->
  <section class="step-card">
    <div class="step-head">
      <div class="step-title"><span class="num">3</span>سحب المحاضرات واللابات (Shared)</div>
      <span class="pill">كل المجلدات</span>
    </div>
    <p class="desc">يدخل تبويب Shared ويسحب كل مجلدات المحاضرات واللابات والشيتات والسكاشن والدرجات تحت كل مادة باسمها.</p>
    <div class="btn-row">
      <button id="sweepSharedBtn" class="btn-soft">سحب ملفات كل موادي</button>
      <button id="scanOpenSharedBtn" class="btn-outline" title="سحب ملفات Shared للقناة المفتوحة حالياً فقط">الحالية فقط</button>
    </div>
  </section>

  <!-- LIVE PROGRESS BAR -->
  <div id="progWrap" class="prog-wrap">
    <div class="prog-top">
      <span id="progText">جاري المسح...</span>
      <button id="stopBtn" type="button" class="btn-danger" style="padding:3px 9px; font-size:10.5px;">إيقاف</button>
    </div>
    <div class="bar-bg"><div id="progBar" class="bar-fill"></div></div>
  </div>

  <!-- STATUS OUTPUT -->
  <div id="status" class="status">جاهز للمزامنة مع برنامج مسار.</div>

  <div class="footer-row">
    <label class="switch"><input id="autoSync" type="checkbox" checked /> سحب تلقائي في الخلفية عند تصفح Teams وواتساب</label>
  </div>

  <details>
    <summary>سجل السحب الأخير (آخر 30 عملية)</summary>
    <div id="syncLogBox" style="max-height:130px;overflow-y:auto;margin-top:6px;font-size:10.5px;color:var(--sub);line-height:1.5;">لا توجد عمليات مسجلة بعد.</div>
  </details>
  <details>
    <summary>الإعدادات المتقدمة (رابط مسار · جروبات واتساب)</summary>
    <label class="fld" for="appUrl">رابط مسار المحلي</label>
    <input id="appUrl" type="url" value="{clean_url}" />
    <label class="fld" for="syncToken">رمز المزامنة (Sync Token)</label>
    <input id="syncToken" type="password" placeholder="msr_..." />
    <label class="fld" for="waGroups">جروبات واتساب المسموح بمراقبتها (سطر لكل جروب)</label>
    <textarea id="waGroups" rows="2" placeholder="جروب الدفعة&#10;CS101"></textarea>
    <button id="saveCfgBtn" class="btn-soft" style="width:100%; margin-top:8px;">حفظ الإعدادات</button>
  </details>
  <script src="popup.js"></script>
</body>
</html>"""

    popup_js = r"""// Masar Auto-Sync Popup Controller v3.0
const $ = (id) => document.getElementById(id);
const connPill = $('connPill');
const courseBadge = $('courseBadge');
const manageCoursesBtn = $('manageCoursesBtn');
const scanCoursesBtn = $('scanCoursesBtn');
const confirmPanel = $('confirmPanel');
const courseCountHint = $('courseCountHint');
const courseList = $('courseList');
const selectAllBtn = $('selectAllBtn');
const selectNoneBtn = $('selectNoneBtn');
const manualCourseInput = $('manualCourseInput');
const addCourseBtn = $('addCourseBtn');
const saveCoursesBtn = $('saveCoursesBtn');
const smartAllBtn = $('smartAllBtn');
const pdfBadge = $('pdfBadge');
const reviewPreviewBar = $('reviewPreviewBar');
const syncLogBox = $('syncLogBox');
const sweepPostsBtn = $('sweepPostsBtn');
const scanOpenPostsBtn = $('scanOpenPostsBtn');
const sweepSharedBtn = $('sweepSharedBtn');
const scanOpenSharedBtn = $('scanOpenSharedBtn');
const progWrap = $('progWrap');
const progText = $('progText');
const progBar = $('progBar');
const stopBtn = $('stopBtn');
const statusEl = $('status');
const autoSyncEl = $('autoSync');
const appUrlEl = $('appUrl');
const tokenEl = $('syncToken');
const waGroupsEl = $('waGroups');
const saveCfgBtn = $('saveCfgBtn');

let stopRequested = false;
let knownCourses = [];
let excludedSet = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const normCourse = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

function setStatus(text, kind = '') {
  statusEl.textContent = text;
  statusEl.className = 'status' + (kind ? ' ' + kind : '');
}
function setProgress(show, pct = 0, label = '') {
  progWrap.style.display = show ? 'block' : 'none';
  if (show) {
    progBar.style.width = Math.max(4, Math.min(100, pct)) + '%';
    progText.textContent = label;
  }
}
function setBusy(busy) {
  [manageCoursesBtn, scanCoursesBtn, addCourseBtn, saveCoursesBtn, sweepPostsBtn, scanOpenPostsBtn, sweepSharedBtn, scanOpenSharedBtn].forEach((b) => {
    if (b) b.disabled = busy;
  });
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
  for (const c of knownCourses) {
    if (excludedSet.has(normCourse(c))) excluded.push(c);
    else confirmed.push(c);
  }
  return { confirmed, excluded };
}
function updateCourseBadge() {
  const { confirmed, excluded } = getSplitCourses();
  const cLen = confirmed.length;
  const eLen = excluded.length;
  if (!cLen && !eLen) {
    courseBadge.textContent = 'لم تُحدد بعد';
    courseBadge.className = 'pill';
  } else {
    courseBadge.textContent = eLen ? (cLen + ' مفعّلة · ' + eLen + ' مستبعدة') : (cLen + ' مفعّلة');
    courseBadge.className = 'pill' + (cLen ? ' good' : '');
  }
  courseCountHint.textContent = 'مفعّلة: ' + cLen + ' · مستبعدة: ' + eLen;
}
function persistCourseSelection() {
  const { confirmed, excluded } = getSplitCourses();
  updateCourseBadge();
  return new Promise((resolve) => {
    chrome.storage.local.set({ confirmedCourses: confirmed, excludedCourses: excluded }, () => resolve({ confirmed, excluded }));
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
    const isOff = excludedSet.has(key);
    const row = document.createElement('div');
    row.className = 'item' + (isOff ? ' excluded' : '');

    const lbl = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = c;
    cb.checked = !isOff;

    const span = document.createElement('span');
    span.className = 'cname';
    span.textContent = c;
    span.title = c;

    const tag = document.createElement('span');
    tag.className = 'item-tag ' + (isOff ? 'off' : 'on');
    tag.textContent = isOff ? 'مستبعدة' : 'مفعّلة';

    cb.addEventListener('change', async () => {
      if (cb.checked) excludedSet.delete(key);
      else excludedSet.add(key);
      row.className = 'item' + (cb.checked ? '' : ' excluded');
      tag.className = 'item-tag ' + (cb.checked ? 'on' : 'off');
      tag.textContent = cb.checked ? 'مفعّلة' : 'مستبعدة';
      const { confirmed, excluded } = await persistCourseSelection();
      setStatus(
        cb.checked
          ? ('تم تفعيل «' + c + '» للسحب ✓ (' + confirmed.length + ' مفعّلة)')
          : ('تم استبعاد «' + c + '» من السحب ✓ لن يُسحب منها شيء (' + excluded.length + ' مستبعدة)'),
        'ok'
      );
    });

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'rm-btn';
    rm.textContent = '×';
    rm.title = 'حذف المادة من القائمة نهائياً';
    rm.addEventListener('click', async () => {
      knownCourses = knownCourses.filter((x) => normCourse(x) !== key);
      excludedSet.delete(key);
      renderDiscoveredCourses();
      await persistCourseSelection();
      setStatus('تم حذف «' + c + '» من قائمة الإضافة ✓', 'ok');
    });

    lbl.appendChild(cb);
    lbl.appendChild(span);
    lbl.appendChild(tag);
    row.appendChild(lbl);
    row.appendChild(rm);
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
  setStatus('تم استبعاد كل المواد مؤقتاً — لن يُسحب أي شيء حتى تعيد تفعيل مادة.', '');
});
stopBtn.addEventListener('click', () => { stopRequested = true; progText.textContent = 'جاري الإيقاف...'; });

chrome.runtime.sendMessage({ type: 'MASAR_GET_CONFIG' }, (cfg) => {
  if (!cfg) return;
  if (cfg.appUrl) appUrlEl.value = cfg.appUrl;
  if (cfg.syncToken) tokenEl.value = cfg.syncToken;
  if (cfg.waGroups) waGroupsEl.value = cfg.waGroups;
  else if (Array.isArray(cfg.remoteWaGroups) && cfg.remoteWaGroups.length) waGroupsEl.value = cfg.remoteWaGroups.join('\n');
  autoSyncEl.checked = cfg.autoSync !== false;

  knownCourses = [];
  const storedConfirmed = Array.isArray(cfg.confirmedCourses) ? cfg.confirmedCourses : [];
  const storedExcluded = Array.isArray(cfg.excludedCourses) ? cfg.excludedCourses : [];
  excludedSet = new Set(storedExcluded.map(normCourse).filter(Boolean));
  mergeKnownCourses(storedConfirmed);
  mergeKnownCourses(storedExcluded);
  if (!knownCourses.length && Array.isArray(cfg.desktopCourses) && cfg.desktopCourses.length) {
    mergeKnownCourses(cfg.desktopCourses);
  }
  renderDiscoveredCourses();
  if (!storedConfirmed.length && knownCourses.length > 0) {
    confirmPanel.style.display = 'block';
  }
  if (cfg.desktopOnline) {
    connPill.className = 'conn-pill ok';
    connPill.innerHTML = '<i class="dot"></i><span>متصل بمسار ✓</span>';
    if (pdfBadge) pdfBadge.textContent = (cfg.pdfCount || 0) + ' PDF';
    if (reviewPreviewBar && Number(cfg.reviewPendingCount || 0) > 0) {
      reviewPreviewBar.style.display = 'block';
      reviewPreviewBar.textContent = 'صندوق المراجعة: ' + cfg.reviewPendingCount + ' عنصر بانتظار اعتمادك في مسار.';
    }
    const { confirmed, excluded } = getSplitCourses();
    setStatus(
      confirmed.length
        ? ('متصل ببرنامج مسار v4.0 ✓\n• مواد مفعّلة للسحب: ' + confirmed.length + (excluded.length ? ' · مستبعدة: ' + excluded.length : '') + '\n• مكتبة PDF: ' + (cfg.pdfCount || 0) + ' ملف')
        : 'متصل ببرنامج مسار ✓\nابدأ بالخطوة 1 لتحديد موادك من Teams.',
      'ok'
    );
  } else {
    connPill.className = 'conn-pill err';
    connPill.innerHTML = '<i class="dot"></i><span>مسار غير مفتوح</span>';
    setStatus('افتح برنامج Masar.exe على جهازك أولاً ثم أعد فتح الإضافة.', 'err');
  }
  if (syncLogBox && Array.isArray(cfg.syncLog) && cfg.syncLog.length > 0) {
    syncLogBox.innerHTML = cfg.syncLog.slice(0, 30).map((ev) => {
      const t = ev.ts ? new Date(ev.ts).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : '';
      const row = document.createElement('div');
      row.textContent = '[' + t + '] ' + (ev.title || '') + (ev.detail ? ' — ' + ev.detail : '');
      return row.outerHTML;
    }).join('');
  }
  if (smartAllBtn) {
    smartAllBtn.addEventListener('click', async () => {
      if (typeof runSweepPosts === 'function' && typeof runSweepShared === 'function') {
        await runSweepPosts();
        if (!stopRequested) await runSweepShared();
      }
    });
  }
});

autoSyncEl.addEventListener('change', () => chrome.storage.local.set({ autoSync: autoSyncEl.checked }));
saveCfgBtn.addEventListener('click', () => {
  const candidateUrl = appUrlEl.value.trim().replace(/\/+$/, '');
  if (candidateUrl) {
    try {
      const pu = new URL(candidateUrl);
      if (pu.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(pu.hostname) || pu.port !== '47821') {
        setStatus('رابط الخادم يجب أن يكون http://127.0.0.1:47821 فقط.', 'err');
        return;
      }
    } catch {
      setStatus('رابط الخادم غير صالح.', 'err');
      return;
    }
  }
  chrome.storage.local.set({
    appUrl: candidateUrl || 'http://127.0.0.1:47821',
    syncToken: tokenEl.value.trim(),
    waGroups: waGroupsEl.value.trim(),
    autoSync: autoSyncEl.checked,
  }, () => setStatus('تم حفظ الإعدادات المتقدمة ✓', 'ok'));
});

function pushSyncPromise(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (r) => {
      if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
      else resolve(r || { ok: false, error: 'لم يرد خادم مسار.' });
    });
  });
}

// =========================================================
// IN-PAGE FRAME SCANNERS (RUN INSIDE TEAMS & SHAREPOINT)
// =========================================================
async function inlineFrameScanner(allowedGroups) {
  const host = location.hostname.toLowerCase();
  if (host.includes('sharepoint.com') || host.includes('sharepoint-df.com')) {
    return { sourceType: 'teams', sourceName: '', activeCourse: '', channelUrl: '', courses: [], items: [], pageText: '', links: [], note: '' };
  }
  const isWhatsApp = host.includes('whatsapp.com');
  const courses = new Set();
  const items = [];
  const links = new Set();

  if (isWhatsApp) {
    const headerEl = document.querySelector('header [dir="auto"], header span[title]');
    const activeGroup = (headerEl ? (headerEl.getAttribute('title') || headerEl.textContent) : '').trim();
    const allowed = (allowedGroups || []).map((g) => String(g).toLowerCase()).filter(Boolean);
    if (!activeGroup) return { sourceType: 'whatsapp', sourceName: '', activeCourse: '', courses: [], items: [], pageText: '', links: [], note: 'افتح جروب الكلية على WhatsApp Web أولاً.' };
    if (allowed.length > 0 && !allowed.some((g) => activeGroup.toLowerCase().includes(g))) {
      return { sourceType: 'whatsapp', sourceName: activeGroup, activeCourse: activeGroup, courses: [], items: [], pageText: '', links: [], note: 'الجروب "' + activeGroup + '" غير موجود بقائمة الجروبات المسموح بها.' };
    }
    const blobToBase64 = async (blobUrl) => {
      try {
        const r = await fetch(blobUrl);
        if (!r.ok) return null;
        const blob = await r.blob();
        if (!blob || blob.size < 400 || blob.size > 10500000) return null;
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return { b64: btoa(bin), mime: isPdfMagic ? 'application/pdf' : (blob.type || 'image/jpeg') };
      } catch { return null; }
    };
    const mainHdr = document.querySelector('#main header') || document.querySelector('header');
    const headerSpans = mainHdr ? Array.from(mainHdr.querySelectorAll('span[title], [dir="auto"]')) : [];
    const rawWaSub = headerSpans.length > 1 ? String(headerSpans[1].getAttribute('title') || headerSpans[1].textContent || '').trim() : '';
    const membersMatch = rawWaSub.match(/(\d{1,5})\s*(?:members?|participants?|عضو|أعضاء|مشارك)/i);
    const membersCount = membersMatch ? Math.min(100000, parseInt(membersMatch[1], 10)) : (rawWaSub.includes(',') ? rawWaSub.split(',').length : 0);
    const groupSubtitle = membersCount > 0 ? (membersCount + ' عضو') : '';
    const chatMessages = [];
    const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|png|jpe?g|mp4))/i;
    const msgNodes = Array.from(document.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out')).slice(-60);
    const chunks = [];
    let mediaCapLeft = 6;
    for (const node of msgNodes) {
      const textEl = node.querySelector('.selectable-text, [data-testid="msg-text"], [data-testid="media-caption"]');
      const rawBody = (textEl ? textEl.innerText : node.innerText || '').trim();
      const docEl = node.querySelector('[data-testid="document-thumb"], [title*=".pdf" i], [title*=".doc" i], [title*=".xls" i], [title*=".ppt" i]');
      const imgEl = node.querySelector('img[src^="blob:"]');
      const preMetaEl = node.querySelector('[data-pre-plain-text]');
      const preMeta = preMetaEl ? String(preMetaEl.getAttribute('data-pre-plain-text') || '').trim() : '';
      const isOut = node.classList.contains('message-out') || Boolean(node.closest('.message-out'));
      const dblEl = node.querySelector('[data-testid="msg-dblcheck"], [data-icon="msg-dblcheck"]');
      const sglEl = node.querySelector('[data-testid="msg-check"], [data-icon="msg-check"]');
      const msgStatus = isOut ? (dblEl ? (/53bdeb|blue|read|قراءة/i.test(String(dblEl.getAttribute('aria-label') || '') + String(dblEl.style?.color || '')) ? 'read' : 'delivered') : (sglEl ? 'sent' : 'delivered')) : '';
      const authorEl = node.querySelector('[data-testid="author"], span[dir="auto"][role="button"]');
      const senderMatch = preMeta.match(/\]\s*([^:\]]{1,80}):\s*$/);
      const msgSender = (senderMatch ? senderMatch[1] : (authorEl ? authorEl.textContent : '')).trim();
      const quoteEl = node.querySelector('[data-testid="quoted-message"]');
      const quotedSender = quoteEl ? String(quoteEl.querySelector('[data-testid="author"], span')?.textContent || '').trim() : '';
      const quotedText = quoteEl ? String(quoteEl.innerText || '').trim().slice(0, 300) : '';
      const msgId = String(node.getAttribute('data-id') || node.closest('[data-id]')?.getAttribute('data-id') || '').slice(0, 120);
      if (rawBody || docEl || imgEl) {
        chatMessages.push({
          externalMessageId: msgId ? ('wa:' + msgId) : '',
          direction: isOut ? 'out' : 'in',
          status: msgStatus,
          sender: isOut ? 'أنت' : msgSender,
          preMeta,
          text: (rawBody || (docEl ? 'ملف مرفق' : 'صورة')).slice(0, 2500),
          quotedSender,
          quotedText,
        });
      }
      if ((!rawBody || rawBody.length < 8) && !docEl && !imgEl) continue;
      const mediaFiles = [];
      let docName = '';
      if (docEl) {
        const cand = [docEl.getAttribute('title'), docEl.getAttribute('aria-label'), node.innerText].filter(Boolean).join(' ');
        const dm = cand.match(fileNameRe);
        if (dm) {
          docName = dm[1].trim();
          let docB64 = '';
          let docMime = 'application/pdf';
          const blobAnchor = node.querySelector('a[href^="blob:"]');
          if (blobAnchor && blobAnchor.href && mediaCapLeft > 0) {
            mediaCapLeft--;
            const pvDoc = await blobToBase64(blobAnchor.href);
            if (pvDoc) { docB64 = pvDoc.b64; docMime = pvDoc.mime; }
          }
          mediaFiles.push({ name: docName, base64Data: docB64, mimeType: docMime });
        }
      }
      if (imgEl && imgEl.src && mediaCapLeft > 0) {
        mediaCapLeft--;
        const pv = await blobToBase64(imgEl.src);
        if (pv) {
          const ext = pv.mime.includes('png') ? '.png' : '.jpg';
          const shortTitle = (rawBody.split('\n')[0] || 'صورة واتساب').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 48) || 'صورة واتساب';
          mediaFiles.push({ name: shortTitle + ext, base64Data: pv.b64, mimeType: pv.mime });
        }
      }
      const combinedBody = rawBody || (docName ? ('ملف من واتساب: ' + docName) : 'صورة مهمة من جروب واتساب');
      const rawText = preMeta ? '[Posted: ' + preMeta + '] ' + combinedBody : combinedBody;
      chunks.push(rawText);
      const msgLinkMeta = Array.from(node.querySelectorAll('a[href]')).map((a) => ({
        url: a.href, name: String(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      })).filter((m) => m.url.startsWith('https://'));
      const msgLinks = Array.from(new Set(msgLinkMeta.map((m) => m.url)));
      msgLinks.forEach((l) => links.add(l));
      items.push({
        sourceName: activeGroup, courseGuess: activeGroup, rawText: rawText.slice(0, 3000),
        attachmentUrls: msgLinks.slice(0, 6), attachmentMeta: msgLinkMeta.slice(0, 6), mediaFiles,
      });
    }
    return { sourceType: 'whatsapp', sourceName: activeGroup, activeCourse: activeGroup, courses: [], items, chatMessages, groupSubtitle, membersCount, pageText: chunks.join('\n---\n').slice(0, 12000), links: Array.from(links).slice(0, 30), note: '' };
  }

  const ignoreRe = /^(general|posts|files|shared|assignments|grades|class notebook|classwork|reflect|home page|activity|chat|teams|all teams|calendar|calls|apps|help|more|upcoming|past due|completed|assigned|returned|drafts|search|filter|all classes|load previous|your teams|classes|hidden teams|channels|main channels|pinned|recent|new post|start a post|reply|see more|microsoft teams|عامة|المنشورات|الملفات|المشتركة|الواجبات|الدرجات|النشاط|الدردشة|الفرق|جميع الفرق|التقويم|المكالمات|المعيّنة|المكتملة|المتأخرة|الفرق الخاصة بك|الفرق المخفية|منشور جديد)$/i;
  const cleanLabel = (raw) => String(raw || '').trim().replace(/\s+/g, ' ');

  let activeCourse = '';
  const headerSelectors = [
    '[data-tid="channel-header-team-name"]',
    '[data-tid="team-channel-header"] [dir="auto"]',
    '[data-tid="team-header-title"]',
    '[data-tid="channel-header-title"]',
    '[data-tid*="team-name-text"]',
    '[data-tid*="channel-header"] h1',
    '[data-tid*="channel-header"] h2',
  ];
  for (const sel of headerSelectors) {
    const el = document.querySelector(sel);
    const txt = cleanLabel(el ? el.textContent : '');
    if (txt.length >= 3 && txt.length <= 100 && !ignoreRe.test(txt)) { activeCourse = txt; break; }
  }
  if (!activeCourse && document.title) {
    const parts = document.title.split('|').map(cleanLabel).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreRe.test(p));
    if (parts.length > 0) activeCourse = parts[parts.length - 1];
  }

  const courseSelectors = ['[data-tid="team-name-text"]', '[data-tid="team-name"]', '[data-tid*="team-name"]', '[data-tid="channel-list-team-header-title"]', '[data-tid*="team-card"] [dir="auto"]', '[data-tid*="team-card"] span', '[data-tid="class-name"]', '[data-test*="class-name"]', '[role="treeitem"][aria-level="1"] [dir="auto"]', '[role="treeitem"][aria-level="1"] span', '[class*="fui-TreeItem"] [dir="auto"]'];
  document.querySelectorAll(courseSelectors.join(',')).forEach((el) => {
    const txt = cleanLabel(el.textContent);
    if (txt.length >= 3 && txt.length <= 95 && !ignoreRe.test(txt) && !/^\d+$/.test(txt) && !/^\d+\s*(unread|new|members|channels)/i.test(txt)) {
      courses.add(txt);
    }
  });
  if (activeCourse && activeCourse.length >= 3 && !ignoreRe.test(activeCourse)) courses.add(activeCourse);

  const seen = new Set();
  const postSelectors = ['[data-tid="channel-pane-message"]', '[data-tid="post-message-container"]', '[data-tid="chat-pane-message"]', '[data-tid*="channel-message"]', '[data-tid*="assignment"]', '[data-test*="assignment"]', '[data-tid*="submission"]', '[class*="assignment-card"]', 'article'];
  const mainPane = document.querySelector('[data-tid="message-pane-list-viewport"]') || document.querySelector('[data-tid="channel-pane-viewport"]') || document.querySelector('[role="main"]') || document.body;
  const academicRe = /due|deadline|assign|hw|homework|project|report|lab|sheet|task|presentation|exam|quiz|midterm|final|submit|submission|upload|form|pdf|doc|ppt|xls|mp4|zip|points|grade|grades|marks|scores|results|turned in|handed in|lecture|\blec\b|slides|recording|video|section|\bsec\b|material|notes|summary|chapter|موعد|تسليم|واجب|تكليف|اسايمنت|أساينمنت|ريبورت|تقرير|بروجكت|مشروع|لاب|برزنتيشن|امتحان|كويز|ميدتيرم|فاينال|شيت|درجة|درجات|نتائج|نتيجة|تم التسليم|مطلوب|مرفق|لينك|رابط|نزل|محاضرة|محاضرات|سكشن|سلايدز|فيديو|ريكورد|تسجيل|ماتيريال|ملخص|ملف|شابتر/i;
  const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|png|jpe?g|txt|java|py|cpp))/i;
  const fileCardSel = '[data-tid*="attachment"], [data-tid*="file-card"], [data-tid*="file-attachment"], [data-tid*="file-preview"], [aria-label*=".pdf" i], [aria-label*=".doc" i], [aria-label*=".ppt" i], [aria-label*=".xls" i], [aria-label*=".mp4" i], [aria-label*=".zip" i], [title*=".pdf" i], [title*=".doc" i], [title*=".ppt" i], [title*=".mp4" i]';

  if (mainPane) {
    mainPane.querySelectorAll('button, [role="button"], a').forEach((btn) => {
      const lbl = cleanLabel(btn.textContent || btn.getAttribute('aria-label') || '');
      if (/^(see more|show more|عرض المزيد|رؤية المزيد)$/i.test(lbl)) { try { btn.click(); } catch {} }
    });
    const extractPostTimestamp = (node) => {
      const container = node.closest('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="channel-message"], article, [role="listitem"]') || node;
      const timeEl = container.querySelector('time[datetime]') || container.querySelector('time') || container.querySelector('[data-tid="message-timestamp"], [data-tid*="timestamp"], [aria-label*="202"]');
      if (timeEl) {
        const dt = timeEl.getAttribute('datetime') || timeEl.getAttribute('title') || timeEl.getAttribute('aria-label') || cleanLabel(timeEl.textContent);
        if (dt && dt.length >= 3) return dt.slice(0, 60);
      }
      return '';
    };
    mainPane.querySelectorAll(postSelectors.join(',')).forEach((node) => {
      if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
      const text = (node.innerText || '').trim();
      if (!text || text.length < 15 || text.length > 3500 || seen.has(text)) return;
      const hasFileCard = Boolean(node.querySelector(fileCardSel));
      if (!academicRe.test(text) && !hasFileCard && !node.querySelector('a[href*="sharepoint"], a[href*="onedrive"], a[href*=".pdf"], a[href*="drive.google"]')) return;
      seen.add(text);
      const postLinkMeta = Array.from(node.querySelectorAll('a[href]')).map((a) => ({
        url: a.href, name: String(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      })).filter((m) => m.url.startsWith('https://') && !m.url.startsWith('https://teams.microsoft.com/#'));
      const seenCardNames = new Set(postLinkMeta.map((m) => m.name.toLowerCase()));
      node.querySelectorAll(fileCardSel).forEach((el) => {
        if (el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
        const cand = [el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent].filter(Boolean).join(' ');
        const fm = cand.match(fileNameRe);
        if (!fm) return;
        const fname = cleanLabel(fm[1]);
        if (!fname || seenCardNames.has(fname.toLowerCase())) return;
        const linkEl = el.closest('a[href]') || el.querySelector('a[href]');
        const href = (linkEl && linkEl.href && linkEl.href.startsWith('https://')) ? linkEl.href : location.href;
        seenCardNames.add(fname.toLowerCase());
        postLinkMeta.push({ url: href, name: fname.slice(0, 140) });
      });
      const postLinks = Array.from(new Set(postLinkMeta.map((m) => m.url).filter((u) => u && u !== location.href)));
      postLinks.forEach((l) => links.add(l));
      const postedAt = extractPostTimestamp(node);
      items.push({
        sourceName: activeCourse || '',
        courseGuess: activeCourse || '',
        rawText: (postedAt ? '[Posted: ' + postedAt + ']\n' + text : text).slice(0, 3000),
        attachmentUrls: postLinks.slice(0, 8),
        attachmentMeta: postLinkMeta.slice(0, 10),
        completedHint: /turned in|handed in|completed|تم التسليم|مكتمل/i.test(text),
      });
    });
  }

  return {
    sourceType: 'teams',
    sourceName: activeCourse || '',
    activeCourse,
    channelUrl: location.href,
    courses: Array.from(courses).slice(0, 40),
    items: items.slice(0, 30),
    pageText: ((mainPane && mainPane.innerText) || '').trim().slice(0, 12000),
    links: Array.from(links).slice(0, 30),
    note: '',
  };
}

function clickCourseInTeams(targetCourseName) {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  if (!target) return { clicked: false };

  const findGeneralChild = (teamEl) => {
    let cur = teamEl.nextElementSibling;
    while (cur && cur.getAttribute && cur.getAttribute('role') === 'treeitem') {
      const lvl = cur.getAttribute('aria-level');
      if (lvl === '1') break;
      const t = norm(cur.textContent);
      if (t === 'general' || t === 'عامة' || /^general\b/.test(t) || lvl === '2') return cur;
      cur = cur.nextElementSibling;
    }
    const allItems = Array.from(document.querySelectorAll('[role="treeitem"]'));
    const idx = allItems.indexOf(teamEl);
    if (idx >= 0) {
      for (let i = idx + 1; i < allItems.length; i++) {
        const it = allItems[i];
        if (it.getAttribute('aria-level') === '1') break;
        const t = norm(it.textContent);
        if (t === 'general' || t === 'عامة' || /^general\b/.test(t) || it.getAttribute('aria-level') === '2') return it;
      }
    }
    return null;
  };

  const leafCandidates = Array.from(document.querySelectorAll('[data-tid="team-name-text"], [data-tid="team-name"], [data-tid*="team-name"], [data-tid*="team-card"] [dir="auto"], [data-tid*="team-card"] span, [class*="fui-TreeItem"] [dir="auto"], [role="treeitem"][aria-level="1"] [dir="auto"], [role="treeitem"][aria-level="1"] span, [data-tid="class-name"], h2, h3, [dir="auto"]'));
  for (const el of leafCandidates) {
    if (!el || el.children.length > 2) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const txt = norm(el.textContent);
    if (!txt) continue;
    if (txt === target || (txt.includes(target) && txt.length <= target.length + 14) || (target.includes(txt) && txt.length >= 6 && txt.length >= target.length * 0.65)) {
      const treeItem = el.closest('[role="treeitem"]');
      if (treeItem && treeItem.getAttribute('aria-level') === '1') {
        treeItem.scrollIntoView({ block: 'center', behavior: 'instant' });
        if (treeItem.getAttribute('aria-expanded') === 'true') {
          const gen = findGeneralChild(treeItem);
          if (gen) {
            gen.scrollIntoView({ block: 'center', behavior: 'instant' });
            gen.click();
            return { clicked: true, openedChannel: true };
          }
          return { clicked: true, openedChannel: false, alreadyExpanded: true };
        }
        treeItem.click();
        return { clicked: true, openedChannel: false, wasCollapsed: true };
      }
      const clickable = el.closest('[data-tid*="team-card"], [role="treeitem"], [role="listitem"], [role="button"], button, a') || el;
      clickable.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickable.click();
      return { clicked: true, openedChannel: true };
    }
  }
  return { clicked: false };
}

function getVisibleTeamsChannelHeader() {
  const ignoreRe = /^(general|posts|shared|files|microsoft teams|all teams|teams|documents|activity|chat|عامة|الملفات|المشتركة)$/i;
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const sels = [
    '[data-tid="channel-header-team-name"]',
    '[data-tid="team-channel-header"] [dir="auto"]',
    '[data-tid="team-header-title"]',
    '[data-tid="channel-header-title"]',
    '[data-tid*="team-name-text"]',
  ];
  for (const sel of sels) {
    const el = document.querySelector(sel);
    const t = clean(el ? el.textContent : '');
    if (t.length >= 3 && t.length <= 120 && !ignoreRe.test(t)) return t;
  }
  if (document.title) {
    const parts = document.title.split('|').map(clean).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreRe.test(p));
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return '';
}

function goBackToAllTeams() {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const sel of ['[data-tid="back-to-teams-button"]', '[data-tid*="all-teams"]', 'button[aria-label*="All teams" i]', 'a[aria-label*="All teams" i]', 'button[aria-label*="جميع الفرق"]', '[data-tid="app-bar-teams"]', 'button[aria-label="Teams" i]', 'button[aria-label="الفرق"]']) {
    const el = document.querySelector(sel);
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) { el.click(); return { navigatedBack: true }; }
    }
  }
  for (const btn of document.querySelectorAll('button, a, [role="button"]')) {
    const txt = norm(btn.textContent);
    if (txt === 'all teams' || txt === 'جميع الفرق' || txt === 'كل الفرق') { btn.click(); return { navigatedBack: true }; }
  }
  return { navigatedBack: false };
}

function ensurePostsStreamOpen(targetCourseName) {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  let foundTeam = false;
  for (const item of document.querySelectorAll('[role="treeitem"]')) {
    const txt = norm(item.textContent);
    if (!foundTeam && (txt === target || txt.includes(target))) { foundTeam = true; continue; }
    if (foundTeam) {
      if (txt === 'general' || txt === 'عامة' || item.getAttribute('aria-level') === '2') { item.click(); break; }
      if (item.getAttribute('aria-level') === '1') break;
    }
  }
  for (const tabEl of document.querySelectorAll('[role="tab"], [data-tid*="channel-tab"], button, a')) {
    const txt = norm(tabEl.textContent);
    if (txt === 'posts' || txt === 'المنشورات') {
      if (tabEl.getAttribute('aria-selected') !== 'true') { tabEl.click(); return { switchedToPosts: true }; }
    }
  }
  return { switchedToPosts: false };
}

function ensureSharedTabOpen() {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const tabEl of document.querySelectorAll('[role="tab"], [data-tid*="channel-tab"], button, a')) {
    const txt = norm(tabEl.textContent || tabEl.getAttribute('aria-label') || '');
    if (txt === 'shared' || txt === 'files' || txt === 'المشتركة' || txt === 'الملفات' || /^shared\b/.test(txt) || /^files\b/.test(txt)) {
      const rect = tabEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (tabEl.getAttribute('aria-selected') !== 'true') {
        tabEl.click();
        return { switched: true };
      }
      return { switched: false, alreadyOpen: true };
    }
  }
  return { switched: false, alreadyOpen: false };
}

async function scanSharedFrameAsync(courseFallback, skipSiteUrls) {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const host = location.hostname.toLowerCase();
  const isSp = host.includes('sharepoint.com') || host.includes('sharepoint-df.com');
  const fileExtRe = /\.(pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|avi|png|jpe?g|txt|java|py|cpp|c|h|ipynb|html|js)$/i;
  const ignoreRowRe = /^(name|modified|modified by|file size|type|add column|all documents|in messages|add view|share|copy link|documents|general|microsoft teams|الاسم|تاريخ التعديل|تم التعديل بواسطة)$/i;
  const ignoreCourseRe = /^(general|posts|shared|files|microsoft teams|all teams|teams|documents|activity|chat|عامة|الملفات|المشتركة)$/i;
  const junkFileRe = /^(~\$|\.|desktop\.ini$|thumbs\.db$)/i;
  const skipExtRe = /\.(tmp|url|lnk)$/i;
  const gradeHintRe = /(?:midterm|mid-term|quiz|marks|grades|scores|results|درجات|ميدتيرم|ميدترم|كويز)/i;

  const stopWords = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course', 'shared', 'documents']);
  const sigTokens = (raw) => {
    const spaced = String(raw || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ');
    return new Set(spaced.split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t)));
  };
  const courseMatchesSp = (targetName, spTitle, spPath) => {
    if (!targetName) return true;
    const tSlug = String(targetName).toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    const pSlug = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    const wSlug = String(spTitle || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    if (tSlug && ((pSlug && (tSlug.includes(pSlug) || pSlug.includes(tSlug))) || (wSlug && (tSlug.includes(wSlug) || wSlug.includes(tSlug))))) return true;
    const tToks = sigTokens(targetName);
    const sToks = new Set([...sigTokens(spTitle), ...sigTokens(String(spPath || '').replace(/^\/(?:sites|teams)\//i, ''))]);
    if (!tToks.size || !sToks.size) return true;
    for (const tk of tToks) if (sToks.has(tk)) return true;
    return false;
  };

  const results = { usedRest: false, siteUrl: '', activeCourse: courseFallback || '', currentFolder: 'General', channelUrl: location.href, files: [], folders: [] };

  if (!isSp && !results.activeCourse) {
    const hdrSels = [
      '[data-tid="channel-header-team-name"]',
      '[data-tid="team-channel-header"] [dir="auto"]',
      '[data-tid="team-header-title"]',
      '[data-tid="channel-header-title"]',
      '[data-tid*="team-name-text"]',
      'nav h1', 'nav h2', 'aside h1', 'aside h2',
      '[data-tid*="channel-header"] h1', '[data-tid*="channel-header"] h2',
    ];
    for (const sel of hdrSels) {
      const el = document.querySelector(sel);
      const t = clean(el ? el.textContent : '');
      if (t.length >= 3 && t.length <= 100 && !ignoreCourseRe.test(t)) {
        results.activeCourse = t;
        break;
      }
    }
    if (!results.activeCourse && document.title) {
      const parts = document.title.split('|').map(clean).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreCourseRe.test(p));
      if (parts.length > 0) results.activeCourse = parts[parts.length - 1];
    }
  }

  // Strategy A: Full SharePoint Shared Documents Library Root REST walk (depth 4: inside AND outside General!)
  if (isSp) {
    try {
      const ctx = window._spPageContextInfo || {};
      const mSite = location.pathname.match(/^(\/(?:sites|teams)\/[^/]+)/i);
      const sitePath = ctx.webServerRelativeUrl || (mSite ? mSite[1] : '');
      const siteUrl = (ctx.webAbsoluteUrl || (sitePath ? (location.origin + sitePath) : '')).replace(/\/+$/, '');
      results.siteUrl = siteUrl;
      const skipList = Array.isArray(skipSiteUrls) ? skipSiteUrls.map((s) => String(s || '').toLowerCase()) : [];

      let webTitle = (ctx.webTitle && !ignoreCourseRe.test(clean(ctx.webTitle))) ? clean(ctx.webTitle) : '';
      if (!webTitle && siteUrl) {
        try {
          const wResp = await fetch(siteUrl + '/_api/web?$select=Title', { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
          if (wResp.ok) {
            const wData = await wResp.json();
            const wt = clean((wData && wData.d && wData.d.Title) || '');
            if (wt && !ignoreCourseRe.test(wt)) webTitle = wt;
          }
        } catch {}
      }

      // Reject stale already-scanned SharePoint iframes or iframes belonging to another course!
      if (siteUrl && skipList.includes(siteUrl.toLowerCase())) {
        return { skippedStale: true, siteUrl, activeCourse: webTitle, usedRest: false, files: [], folders: [] };
      }
      if (courseFallback && (webTitle || sitePath) && !courseMatchesSp(courseFallback, webTitle, sitePath)) {
        return { skippedMismatch: true, siteUrl, activeCourse: webTitle, usedRest: false, files: [], folders: [] };
      }
      if (!results.activeCourse && webTitle) results.activeCourse = webTitle;

      const qs = new URLSearchParams(location.search);
      let rootFolder = qs.get('id') || qs.get('RootFolder') || '';
      if (!rootFolder && sitePath) rootFolder = sitePath + '/Shared Documents/General';

      // Derive the Shared Documents root so we capture General + Class Materials + Sections + Labs + sibling folders!
      let libRoot = '';
      if (rootFolder) {
        const mLib = rootFolder.match(/^(.*?\/Shared Documents)(?:\/|$)/i);
        if (mLib) libRoot = mLib[1];
      }
      if (!libRoot && sitePath) libRoot = sitePath + '/Shared Documents';

      const collectedMeta = [];
      const seenPaths = new Set();
      const visitedFolders = new Set();

      const fetchSpFolder = async (folderPath, labelPrefix, depth) => {
        const fpKey = String(folderPath || '').toLowerCase().replace(/\/+$/, '');
        if (!fpKey || visitedFolders.has(fpKey)) return false;
        visitedFolders.add(fpKey);

        const safeFolder = String(folderPath || '').replace(/'/g, "''");
        const apiUrl = siteUrl + "/_api/web/GetFolderByServerRelativePath(decodedurl='" + encodeURIComponent(safeFolder) + "')?$expand=Folders,Files,Files/ModifiedBy";
        const resp = await fetch(apiUrl, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
        if (!resp.ok) return false;
        const data = await resp.json();
        const d = data && data.d;
        if (!d) return false;

        const spFiles = (d.Files && (d.Files.results || d.Files)) || [];
        for (const f of spFiles) {
          if (!f || !f.Name) continue;
          const fname = String(f.Name);
          if (junkFileRe.test(fname) || skipExtRe.test(fname)) continue;
          const rel = f.ServerRelativeUrl || '';
          const relKey = rel.toLowerCase() || (labelPrefix + '|' + fname).toLowerCase();
          if (seenPaths.has(relKey)) continue;
          seenPaths.add(relKey);
          const dlUrl = rel ? (siteUrl + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(rel)) : '';
          const viewUrl = rel ? (location.origin + rel) : location.href;
          collectedMeta.push({
            name: fname,
            folder: labelPrefix || 'General',
            courseGuess: results.activeCourse || webTitle,
            downloadUrl: dlUrl,
            viewUrl,
            sizeBytes: Number(f.Length || 0),
            modifiedBy: (f.ModifiedBy && f.ModifiedBy.Title) ? String(f.ModifiedBy.Title) : '',
            modifiedAt: f.TimeLastModified ? String(f.TimeLastModified).slice(0, 10) : '',
            previewBase64: '',
            previewMime: '',
          });
        }

        const spFolders = (d.Folders && (d.Folders.results || d.Folders)) || [];
        for (const sub of spFolders) {
          if (!sub || !sub.Name) continue;
          const sname = String(sub.Name);
          if (sname === 'Forms' || sname.startsWith('_') || sname.startsWith('.')) continue;
          if (depth === 0 || (depth === 1 && /^general$/i.test(labelPrefix))) results.folders.push(sname);
          if (depth < 4 && sub.ServerRelativeUrl) {
            const nextLabel = labelPrefix ? (labelPrefix + ' / ' + sname) : sname;
            await fetchSpFolder(sub.ServerRelativeUrl, nextLabel, depth + 1);
          }
        }
        return true;
      };

      let ok = false;
      if (siteUrl && libRoot) {
        ok = await fetchSpFolder(libRoot, '', 0);
      }
      if ((!ok || collectedMeta.length === 0) && siteUrl && rootFolder) {
        const okGen = await fetchSpFolder(rootFolder, 'General', 1);
        ok = ok || okGen;
        if (sitePath) {
          await fetchSpFolder(sitePath + '/Shared Documents/Class Materials', 'Class Materials', 1);
        }
      }

      if (ok && (collectedMeta.length > 0 || results.folders.length > 0)) {
        // Two-pass smart preview budget: Grades first, then smallest PDFs/images (4.5 MB/file, 10 MB total, max 15)
        const fetchBase64Preview = async (dlUrl) => {
          try {
            const r = await fetch(dlUrl, { credentials: 'include' });
            if (!r.ok) return null;
            const clLen = Number(r.headers.get('content-length') || 0);
            if (clLen > 4500000) return null;
            const ctype = String(r.headers.get('content-type') || '').toLowerCase();
            if (ctype.includes('text/html')) return null;
            const blob = await r.blob();
            if (!blob || blob.size < 400 || blob.size > 4500000) return null;
            const buf = await blob.arrayBuffer();
            const bytes = new Uint8Array(buf);
            const isPdf = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
            const isImg = ctype.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(String(dlUrl || '').split('?')[0]);
            if (!isPdf && !isImg) return null;
            const chunks = [];
            const step = 0x8000;
            for (let i = 0; i < bytes.length; i += step) {
              chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + step)));
            }
            return { b64: btoa(chunks.join('')), mime: isPdf ? 'application/pdf' : (ctype || 'image/jpeg'), size: blob.size };
          } catch {
            return null;
          }
        };

        const pvCandidates = collectedMeta
          .filter((fm) => fm.downloadUrl && /\.(pdf|png|jpe?g|webp)$/i.test(fm.name) && (fm.sizeBytes === 0 || fm.sizeBytes <= 4500000))
          .sort((a, b) => {
            const ga = gradeHintRe.test(a.name + ' ' + a.folder) ? 0 : 1;
            const gb = gradeHintRe.test(b.name + ' ' + b.folder) ? 0 : 1;
            if (ga !== gb) return ga - gb;
            return (a.sizeBytes || 9999999) - (b.sizeBytes || 9999999);
          });

        let totalPvBytes = 0;
        let pvCount = 0;
        for (const fm of pvCandidates) {
          if (pvCount >= 15 || totalPvBytes >= 10000000) break;
          if (fm.sizeBytes > 0 && totalPvBytes + fm.sizeBytes > 10000000) continue;
          const pv = await fetchBase64Preview(fm.downloadUrl);
          if (pv) {
            fm.previewBase64 = pv.b64;
            fm.previewMime = pv.mime;
            totalPvBytes += pv.size;
            pvCount++;
          }
        }

        results.files = collectedMeta.map(({ sizeBytes, ...rest }) => rest);
        results.usedRest = true;
        results.currentFolder = 'Shared Documents';
        return results;
      }
    } catch {}
  }

  // Strategy B: DOM Scraper fallback (skipped for stale/mismatched courses)
  if (courseFallback && results.activeCourse && !courseMatchesSp(courseFallback, results.activeCourse, '')) {
    return { skippedMismatch: true, siteUrl: results.siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
  }
  const bcNodes = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [class*="Breadcrumb"] button, [class*="breadcrumb"] a'));
  const bcParts = bcNodes.map((n) => clean(n.textContent)).filter((t) => t && t.length <= 60 && !/^(documents|المستندات)$/i.test(t));
  if (bcParts.length > 0) results.currentFolder = bcParts[bcParts.length - 1];

  const rows = Array.from(document.querySelectorAll('[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex]'));
  const seenNames = new Set();
  for (const row of rows) {
    if (row.getAttribute('aria-rowindex') === '1') continue;
    const nameEl = row.querySelector('[data-automationid="FieldRenderer-name"], [data-automationid="name"], button[data-automationid="FieldRenderer-name"], a[data-automationid="FieldRenderer-name"]')
      || row.querySelector('[role="gridcell"] button, [role="gridcell"] a');
    let name = clean(nameEl ? (nameEl.getAttribute('title') || nameEl.textContent) : '');
    const cells = Array.from(row.querySelectorAll('[role="gridcell"], [data-automationid="DetailsRowCell"]')).map((c) => clean(c.textContent)).filter(Boolean);
    if (!name && cells.length > 0) name = cells[0];
    if (!name || name.length < 2 || name.length > 140 || ignoreRowRe.test(name) || junkFileRe.test(name) || seenNames.has(name.toLowerCase())) continue;
    seenNames.add(name.toLowerCase());

    const linkEl = row.querySelector('a[href^="https://"]');
    const rowUrl = linkEl ? linkEl.href : location.href;
    const otherCells = cells.filter((c) => c !== name);
    const looksLikeFile = fileExtRe.test(name) || Boolean(row.querySelector('[data-icon-name*="PDF" i], [data-icon-name*="Doc" i], [data-icon-name*="Video" i], [aria-label*=".pdf" i]'));
    const looksLikeFolder = !looksLikeFile && (Boolean(row.querySelector('[data-icon-name*="Folder" i], [aria-label*="Folder" i], svg[class*="folder" i]')) || (!name.includes('.') && name.length <= 50));

    if (looksLikeFile) {
      results.files.push({
        name,
        folder: results.currentFolder || 'General',
        courseGuess: results.activeCourse,
        downloadUrl: rowUrl.includes('sharepoint.com') ? rowUrl : '',
        viewUrl: rowUrl,
        modifiedAt: otherCells[0] || '',
        modifiedBy: otherCells[1] || '',
      });
    } else if (looksLikeFolder) {
      results.folders.push(name);
    }
  }
  return results;
}

function clickSharedFolderInFrame(folderName) {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const target = norm(folderName);
  for (const el of document.querySelectorAll('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [role="row"] button, [role="row"] a, [role="gridcell"] button, [role="gridcell"] a')) {
    const txt = norm(el.getAttribute('title') || el.textContent);
    if (txt === target) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.click();
      return { clicked: true };
    }
  }
  return { clicked: false };
}

function goBackToGeneralSharedInFrame() {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  for (const el of document.querySelectorAll('[data-automationid="breadcrumb-item"], [class*="Breadcrumb"] button, [class*="breadcrumb"] a, button, a')) {
    const txt = norm(el.textContent);
    if (txt === 'general' || txt === 'عامة') {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (el.closest('[role="tablist"], [role="tree"]')) continue;
      el.click();
      return { clicked: true };
    }
  }
  return { clicked: false };
}

async function scanActiveTabFrames(tabId, allowedGroups) {
  const frameResults = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: inlineFrameScanner, args: [allowedGroups] });
  const allCourses = new Set(), allItems = [], allLinks = new Set(), textChunks = [], allChatMsgs = [];
  let sourceType = 'teams', sourceName = '', activeCourse = '', channelUrl = '', firstNote = '', groupSubtitle = '', membersCount = 0;
  for (const frame of frameResults || []) {
    const r = frame && frame.result;
    if (!r) continue;
    if (r.sourceType === 'whatsapp') sourceType = 'whatsapp';
    if (r.note && !firstNote) firstNote = r.note;
    if (r.activeCourse && !activeCourse) activeCourse = r.activeCourse;
    if (r.channelUrl && !channelUrl) channelUrl = r.channelUrl;
    if (r.sourceName && !sourceName) sourceName = r.sourceName;
    if (r.groupSubtitle && !groupSubtitle) groupSubtitle = r.groupSubtitle;
    if (r.membersCount && r.membersCount > membersCount) membersCount = r.membersCount;
    (r.courses || []).forEach((c) => allCourses.add(c));
    (r.items || []).forEach((it) => allItems.push(it));
    (r.chatMessages || []).forEach((cm) => allChatMsgs.push(cm));
    (r.links || []).forEach((l) => allLinks.add(l));
    if (r.pageText && r.pageText.length > 30) textChunks.push(r.pageText);
  }
  return { sourceType, sourceName: sourceName || activeCourse, activeCourse, channelUrl, courses: Array.from(allCourses), items: allItems, chatMessages: allChatMsgs.slice(-80), groupSubtitle, membersCount, links: Array.from(allLinks), pageText: textChunks.join('\n===\n').slice(0, 12000), note: firstNote };
}

async function waitForCourseHeader(tabId, targetCourseName, maxTries = 5) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
  const targetToks = norm(targetCourseName).split(/\s+/).filter((t) => t.length >= 3 && !['fall', 'spring', '2025', '2026', 'anu', 'fcds', 'intro'].includes(t));
  for (let t = 0; t < maxTries; t++) {
    try {
      const res = await chrome.scripting.executeScript({ target: { tabId }, func: getVisibleTeamsChannelHeader });
      const hdr = (res && res[0] && res[0].result) || '';
      if (hdr) {
        const hNorm = norm(hdr);
        if (!targetToks.length || targetToks.some((tk) => hNorm.includes(tk))) return hdr;
      }
    } catch {}
    await sleep(750);
  }
  return '';
}

async function scanSharedAcrossFrames(tabId, courseFallback, skipSiteUrls = []) {
  const frameResults = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: scanSharedFrameAsync, args: [courseFallback || '', skipSiteUrls || []] });
  const files = [], folders = new Set();
  const seenFileKeys = new Set();
  let usedRest = false, activeCourse = courseFallback || '', channelUrl = '', siteUrl = '';
  for (const fr of frameResults || []) {
    const r = fr && fr.result;
    if (!r || r.skippedStale || r.skippedMismatch) continue;
    if (r.usedRest) usedRest = true;
    if (r.siteUrl && !siteUrl) siteUrl = r.siteUrl;
    if (r.activeCourse && !activeCourse) activeCourse = r.activeCourse;
    if (r.channelUrl && !channelUrl) channelUrl = r.channelUrl;
    for (const f of (r.files || [])) {
      const k = (String(f.folder || '') + '|' + String(f.name || '')).toLowerCase();
      if (!seenFileKeys.has(k)) {
        seenFileKeys.add(k);
        files.push(f);
      }
    }
    for (const fld of (r.folders || [])) folders.add(fld);
  }
  const finalCourse = activeCourse || courseFallback || '';
  return {
    usedRest,
    siteUrl,
    activeCourse: finalCourse,
    channelUrl,
    files: files.map((f) => ({ ...f, courseGuess: finalCourse || f.courseGuess || '' })),
    folders: Array.from(folders),
  };
}

async function collectAllSharedFilesForCourse(tabId, courseName, progressLabel, basePct, skipSiteUrls = []) {
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: ensureSharedTabOpen });
  let base = { usedRest: false, siteUrl: '', activeCourse: courseName || '', channelUrl: '', files: [], folders: [] };

  // Poll up to 9s for the NEW course's SharePoint iframe to mount and respond cleanly (skipping stale iframes!)
  for (let attempt = 0; attempt < 9; attempt++) {
    if (stopRequested) break;
    await sleep(1000);
    if (attempt === 3 && !base.usedRest && base.files.length === 0) {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: ensureSharedTabOpen });
    }
    base = await scanSharedAcrossFrames(tabId, courseName, skipSiteUrls);
    if (base.usedRest && (base.files.length > 0 || attempt >= 2)) break;
    if (!base.usedRest && base.files.length > 0 && attempt >= 4) break;
  }

  const resolvedCourse = courseName || base.activeCourse;
  const allFiles = [...base.files];
  const seenKeys = new Set(allFiles.map((f) => (String(f.folder || '') + '|' + String(f.name || '')).toLowerCase()));

  if (!base.usedRest && base.folders.length > 0) {
    for (const fld of base.folders.slice(0, 10)) {
      if (stopRequested) break;
      setProgress(true, basePct, progressLabel + ' ← مجلد ' + fld);
      const clickRes = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: clickSharedFolderInFrame, args: [fld] });
      if (!(clickRes || []).some((r) => r && r.result && r.result.clicked)) continue;
      await sleep(2200);
      const sub = await scanSharedAcrossFrames(tabId, resolvedCourse, skipSiteUrls);
      for (const f of sub.files) {
        const tagged = { ...f, folder: f.folder && f.folder !== 'General' ? f.folder : fld, courseGuess: resolvedCourse || f.courseGuess };
        const k = (String(tagged.folder) + '|' + String(tagged.name)).toLowerCase();
        if (!seenKeys.has(k)) { seenKeys.add(k); allFiles.push(tagged); }
      }
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: goBackToGeneralSharedInFrame });
      await sleep(1400);
    }
  }
  return { siteUrl: base.siteUrl, activeCourse: resolvedCourse, channelUrl: base.channelUrl, files: allFiles, folders: base.folders };
}

async function tryClickCourseAcrossFrames(tabId, courseName) {
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: clickCourseInTeams, args: [courseName] });
  for (const r of results || []) if (r && r.result && r.result.clicked) return r.result;
  return { clicked: false };
}
async function tryGoBackAcrossFrames(tabId) {
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: goBackToAllTeams });
  for (const r of results || []) if (r && r.result && r.result.navigatedBack) return true;
  return false;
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

// =========================================================
// STEP 1: DISCOVER & MANAGE COURSES ANYTIME
// =========================================================
scanCoursesBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { tab, err } = await getActiveTeamsTab(true);
    if (err) { setStatus(err, 'err'); return; }
    setStatus('جاري اكتشاف موادك من صفحة Teams...', '');
    const allowedGroups = waGroupsEl.value.split('\n').map((s) => s.trim()).filter(Boolean);
    const scan = await scanActiveTabFrames(tab.id, allowedGroups);
    const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses']);
    excludedSet = new Set([...Array.from(excludedSet), ...((st.excludedCourses || []).map(normCourse))].filter(Boolean));
    mergeKnownCourses(st.confirmedCourses || []);
    mergeKnownCourses(st.excludedCourses || []);
    mergeKnownCourses(scan.courses || []);
    if (!knownCourses.length) {
      setStatus(scan.note || 'لم يتم العثور على مواد. افتح قائمة All teams في Teams ثم اضغط الزر مرة أخرى.', 'err');
      return;
    }
    confirmPanel.style.display = 'block';
    renderDiscoveredCourses();
    const { confirmed, excluded } = await persistCourseSelection();
    setStatus('تم تحديث القائمة (' + knownCourses.length + ' مادة) ✓\n• مفعّلة: ' + confirmed.length + ' · مستبعدة: ' + excluded.length + '\nألغِ علامة أي مادة لا تريد السحب منها أو اضغط × لحذفها.', 'ok');
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setBusy(false); }
});

saveCoursesBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { confirmed, excluded } = await persistCourseSelection();
    confirmPanel.style.display = 'none';
    if (!confirmed.length) {
      setStatus('تم حفظ القائمة ✓ (0 مواد مفعّلة · ' + excluded.length + ' مستبعدة).\nلن يتم سحب أي شيء حتى تعيد تفعيل مادة واحدة على الأقل.', 'ok');
      return;
    }
    const res = await pushSyncPromise({
      type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: 'Microsoft Teams',
      confirmedCoursesOnly: true, courses: confirmed, items: [], sharedFiles: [], force: true,
    });
    if (!res.ok) { setStatus('حُفظت القائمة في الإضافة لكن لم نصل لمسار:\n' + res.error, 'err'); return; }
    setStatus('تم حفظ ومزامنة القائمة بنجاح ✓\n• مفعّلة للسحب: ' + confirmed.length + ' مادة\n• مستبعدة من السحب: ' + excluded.length + ' مادة', 'ok');
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setBusy(false); }
});

// =========================================================
// STEP 2: SYNC DEADLINES & POSTS (ALL COURSES OR CURRENT)
// =========================================================
scanOpenPostsBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const { tab, err } = await getActiveTeamsTab(true);
    if (err) { setStatus(err, 'err'); return; }
    setProgress(true, 35, 'قراءة منشورات القناة المفتوحة...');
    const allowedGroups = waGroupsEl.value.split('\n').map((s) => s.trim()).filter(Boolean);
    const scan = await scanActiveTabFrames(tab.id, allowedGroups);
    const cname = scan.activeCourse || scan.sourceName || '';
    if (scan.sourceType === 'teams' && cname && excludedSet.has(normCourse(cname))) {
      setStatus('المادة «' + cname + '» مستبعدة من السحب حالياً — فعّلها من الخطوة 1 إذا أردت سحبها.', 'err');
      return;
    }
    if (!scan.items.length && scan.pageText.length < 30) {
      setStatus(scan.note || 'لم يتم العثور على منشورات في القناة المفتوحة.', 'err'); return;
    }
    setProgress(true, 80, 'إرسال منشورات «' + cname + '» لمسار...');
    const res = await pushSyncPromise({
      type: 'MASAR_PUSH_SYNC', sourceType: scan.sourceType, sourceName: cname, activeCourse: cname,
      channelUrl: scan.channelUrl || tab.url || '', confirmedCoursesOnly: true,
      courses: cname && scan.sourceType === 'teams' ? [cname] : [],
      items: scan.items.map((it) => ({ ...it, courseGuess: cname || it.courseGuess })),
      chatMessages: scan.chatMessages || [],
      groupSubtitle: scan.groupSubtitle || '',
      membersCount: scan.membersCount || 0,
      sharedFiles: [], pageText: scan.pageText, pageLinks: scan.links, force: true,
    });
    if (!res.ok) { setStatus('فشلت المزامنة:\n' + res.error, 'err'); return; }
    setStatus(
      'تم مسح منشورات «' + (cname || 'القناة') + '» ✓' +
      '\n• جديد أُضيف: ' + (res.addedCount || 0) +
      (res.updatedCount ? '\n• تم تحديثه: ' + res.updatedCount : '') +
      (res.duplicateCount ? '\n• مكرر (تم تخطيه): ' + res.duplicateCount : ''),
      'ok'
    );
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setProgress(false); setBusy(false); }
});

async function runSweepPosts() {
  setBusy(true);
  stopRequested = false;
  try {
    const { tab, err } = await getActiveTeamsTab(false);
    if (err) { setStatus(err, 'err'); return; }
    const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses']);
    const excl = new Set((st.excludedCourses || []).map(normCourse).filter(Boolean));
    const confirmed = (Array.isArray(st.confirmedCourses) ? st.confirmedCourses : []).filter((c) => !excl.has(normCourse(c)));
    if (!confirmed.length) { setStatus('لا توجد مواد مفعّلة للسحب — فعّل مادة واحدة على الأقل من الخطوة 1.', 'err'); return; }

    let visited = 0, added = 0, updated = 0, dupes = 0, errs = [];
    for (let i = 0; i < confirmed.length; i++) {
      if (stopRequested) break;
      const cname = confirmed[i];
      const pct = Math.round(((i + 0.3) / confirmed.length) * 100);
      setProgress(true, pct, 'المواعيد (' + (i + 1) + '/' + confirmed.length + '): ' + cname);
      let ck = await tryClickCourseAcrossFrames(tab.id, cname);
      if (!ck.clicked && await tryGoBackAcrossFrames(tab.id)) {
        await sleep(1700);
        if (stopRequested) break;
        ck = await tryClickCourseAcrossFrames(tab.id, cname);
      }
      if (!ck.clicked) continue;
      await sleep(1000);
      await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: ensurePostsStreamOpen, args: [cname] });
      await sleep(2200);
      if (stopRequested) break;
      const scan = await scanActiveTabFrames(tab.id, []);
      visited++;
      if (scan.items.length > 0 || scan.pageText.length >= 40) {
        const res = await pushSyncPromise({
          type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
          channelUrl: scan.channelUrl || tab.url || '', confirmedCoursesOnly: true, courses: [cname],
          items: scan.items.map((it) => ({ ...it, courseGuess: cname })),
          sharedFiles: [], pageText: scan.pageText, pageLinks: scan.links, force: true,
        });
        if (res.ok) { added += res.addedCount || 0; updated += res.updatedCount || 0; dupes += res.duplicateCount || 0; }
        else errs.push(res.error);
      }
    }
    if (errs.length && !added && !updated && !dupes) setStatus('فشلت المزامنة:\n' + errs[0], 'err');
    else setStatus(
      (errs.length ? 'انتهى سحب المواعيد مع أخطاء جزئية ⚠️' : 'انتهى سحب المواعيد والمنشورات ✓') +
      '\n• تم فحص: ' + visited + ' من ' + confirmed.length + ' مادة' +
      '\n• جديد: ' + added + (updated ? ' · محدّث: ' + updated : '') + (dupes ? ' · مكرر: ' + dupes : '') +
      (errs.length ? '\n• أخطاء (' + errs.length + '): ' + errs[0] : ''),
      errs.length ? 'err' : 'ok'
    );
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setProgress(false); setBusy(false); }
}
sweepPostsBtn.addEventListener('click', () => { void runSweepPosts(); });

// =========================================================
// STEP 3: SYNC SHARED FILES (ALL COURSES OR CURRENT)
// =========================================================
scanOpenSharedBtn.addEventListener('click', async () => {
  setBusy(true);
  stopRequested = false;
  try {
    const { tab, err } = await getActiveTeamsTab(false);
    if (err) { setStatus(err, 'err'); return; }
    setProgress(true, 25, 'فتح تبويب Shared وقراءة كل المجلدات...');
    const shared = await collectAllSharedFilesForCourse(tab.id, '', 'مسح Shared', 55);
    const cname = shared.activeCourse || '';
    if (cname && excludedSet.has(normCourse(cname))) {
      setStatus('المادة «' + cname + '» مستبعدة من السحب حالياً — فعّلها من الخطوة 1 إذا أردت سحبها.', 'err');
      return;
    }
    if (!shared.files.length) {
      setStatus('لم يتم العثور على ملفات داخل Shared لهذه القناة.', 'err'); return;
    }
    setProgress(true, 88, 'إرسال ' + shared.files.length + ' ملف (' + (cname || 'المادة') + ')...');
    const res = await pushSyncPromise({
      type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
      channelUrl: shared.channelUrl || tab.url || '', confirmedCoursesOnly: true,
      courses: cname ? [cname] : [], items: [], sharedFiles: shared.files, force: true,
    });
    if (!res.ok) { setStatus('فشلت المزامنة:\n' + res.error, 'err'); return; }
    const foldersTxt = Array.from(new Set(shared.files.map((f) => f.folder))).join('، ');
    setStatus(
      'تم سحب ملفات Shared ✓' +
      '\n• المادة: ' + (cname || 'تم تحديدها من SharePoint') +
      '\n• المجلدات: ' + foldersTxt +
      '\n• ملفات جديدة: ' + (res.addedCount || 0) + (res.updatedCount ? ' · محدّثة: ' + res.updatedCount : '') + (res.duplicateCount ? ' · مكرر: ' + res.duplicateCount : ''),
      'ok'
    );
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setProgress(false); setBusy(false); }
});

async function runSweepShared() {
  setBusy(true);
  stopRequested = false;
  try {
    const { tab, err } = await getActiveTeamsTab(false);
    if (err) { setStatus(err, 'err'); return; }
    const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses']);
    const excl = new Set((st.excludedCourses || []).map(normCourse).filter(Boolean));
    const confirmed = (Array.isArray(st.confirmedCourses) ? st.confirmedCourses : []).filter((c) => !excl.has(normCourse(c)));
    if (!confirmed.length) { setStatus('لا توجد مواد مفعّلة للسحب — فعّل مادة واحدة على الأقل من الخطوة 1.', 'err'); return; }

    let visited = 0, added = 0, updated = 0, dupes = 0, perCourseLog = [], errs = [];
    const seenSiteUrls = [];

    const pushSharedInChunks = async (cname, chUrl, fileList) => {
      let cAdd = 0, cUpd = 0, cDup = 0;
      for (let off = 0; off < fileList.length; off += 40) {
        const chunk = fileList.slice(off, off + 40);
        const res = await pushSyncPromise({
          type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
          channelUrl: chUrl || '', confirmedCoursesOnly: true, courses: [cname],
          items: [], sharedFiles: chunk, force: true,
        });
        if (!res.ok) return { ok: false, error: res.error };
        cAdd += res.addedCount || 0;
        cUpd += res.updatedCount || 0;
        cDup += res.duplicateCount || 0;
      }
      return { ok: true, addedCount: cAdd, updatedCount: cUpd, duplicateCount: cDup };
    };

    for (let i = 0; i < confirmed.length; i++) {
      if (stopRequested) break;
      const cname = confirmed[i];
      const pct = Math.round(((i + 0.2) / confirmed.length) * 100);
      setProgress(true, pct, 'ملفات Shared (' + (i + 1) + '/' + confirmed.length + '): ' + cname);
      let ck = await tryClickCourseAcrossFrames(tab.id, cname);
      if (!ck.clicked && await tryGoBackAcrossFrames(tab.id)) {
        await sleep(1700);
        if (stopRequested) break;
        ck = await tryClickCourseAcrossFrames(tab.id, cname);
      }
      if (!ck.clicked) {
        perCourseLog.push('⚠️ ' + cname + ': لم يُعثر على المادة في القائمة');
        continue;
      }
      await sleep(900);
      await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: ensurePostsStreamOpen, args: [cname] });
      await waitForCourseHeader(tab.id, cname, 5);
      if (stopRequested) break;

      const shared = await collectAllSharedFilesForCourse(tab.id, cname, '(' + (i + 1) + '/' + confirmed.length + ') ' + cname, Math.min(95, pct + 10), seenSiteUrls);
      visited++;
      if (shared.siteUrl && !seenSiteUrls.includes(shared.siteUrl.toLowerCase())) {
        seenSiteUrls.push(shared.siteUrl.toLowerCase());
      }
      if (shared.files.length > 0) {
        const res = await pushSharedInChunks(cname, shared.channelUrl || tab.url || '', shared.files);
        if (res.ok) {
          added += res.addedCount || 0;
          updated += res.updatedCount || 0;
          dupes += res.duplicateCount || 0;
          const flds = Array.from(new Set(shared.files.map((f) => f.folder || 'General'))).slice(0, 4).join('، ');
          perCourseLog.push('✓ ' + cname + ': ' + shared.files.length + ' ملف (' + flds + ')');
        } else {
          errs.push(res.error);
          perCourseLog.push('✗ ' + cname + ': ' + res.error);
        }
      } else {
        perCourseLog.push('• ' + cname + ': لم تُرصد ملفات جديدة في Shared');
      }
    }
    if (errs.length && !added && !updated && !dupes) setStatus('فشلت المزامنة:\n' + errs[0], 'err');
    else setStatus(
      (errs.length ? 'انتهى سحب ملفات المواد مع أخطاء جزئية ⚠️' : 'انتهى سحب ملفات كل المواد ✓') +
      '\n• تم فحص ' + visited + ' من ' + confirmed.length + ' مادة' +
      '\n• جديد: ' + added + (updated ? ' · محدّث: ' + updated : '') + (dupes ? ' · مكرر: ' + dupes : '') +
      (errs.length ? '\n• أخطاء (' + errs.length + '): ' + errs[0] : '') +
      (perCourseLog.length ? '\n' + perCourseLog.join('\n') : ''),
      errs.length ? 'err' : 'ok'
    );
  } catch (e) { setStatus('خطأ: ' + (e.message || e), 'err'); }
  finally { setProgress(false); setBusy(false); }
}
sweepSharedBtn.addEventListener('click', () => { void runSweepShared(); });
"""

    teams_net_hook_js = r"""// Masar Read-Only MAIN-World Network Observer for Microsoft Teams (v4.0)
// STRICTLY READ-ONLY: never modifies outgoing requests, never reads or stores auth headers/tokens.
(() => {
  if (window.__masarTeamsNetHookInstalled) return;
  window.__masarTeamsNetHookInstalled = true;
  const MAX_JSON_BYTES = 3 * 1024 * 1024;
  const interestingRe = /(conversations|messages|assignments|submissions|calendarView|events|classes)/i;

  function stripHtml(raw) {
    return String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function emit(kind, items) {
    if (!Array.isArray(items) || items.length === 0) return;
    try {
      window.postMessage({ __masarTeamsNet: true, kind, items: items.slice(0, 40) }, location.origin);
    } catch {}
  }

  function parsePayload(url, data) {
    if (!data || typeof data !== 'object') return;
    const u = String(url || '').toLowerCase();

    if (Array.isArray(data.messages)) {
      const out = [];
      for (const m of data.messages) {
        if (!m || !m.content) continue;
        const body = stripHtml(m.content);
        if (body.length < 10) continue;
        let files = [];
        try {
          const props = typeof m.properties === 'string' ? JSON.parse(m.properties) : (m.properties || {});
          const rawFiles = typeof props.files === 'string' ? JSON.parse(props.files) : (props.files || []);
          if (Array.isArray(rawFiles)) {
            files = rawFiles.map((f) => ({
              name: String(f.fileName || f.title || '').slice(0, 140),
              url: String(f.objectUrl || f.filePreviewUrl || '').startsWith('https://') ? String(f.objectUrl || f.filePreviewUrl) : '',
            })).filter((f) => f.name || f.url);
          }
        } catch {}
        out.push({
          externalMessageId: m.id ? ('teams:msg:' + String(m.id)) : '',
          postedAt: String(m.originalarrivaltime || m.composetime || ''),
          lastModifiedAt: String(m.version || m.editedtime || m.originalarrivaltime || ''),
          author: String(m.imdisplayname || '').slice(0, 120),
          body: body.slice(0, 3000),
          attachmentMeta: files,
        });
      }
      if (out.length) emit('messages', out);
      return;
    }

    const valList = Array.isArray(data.value) ? data.value : (Array.isArray(data.assignments) ? data.assignments : null);
    if (valList && valList.length > 0) {
      if (u.includes('assignment')) {
        const assigns = [];
        for (const a of valList) {
          if (!a || !(a.displayName || a.title)) continue;
          const resList = Array.isArray(a.resources) ? a.resources : [];
          const attMeta = resList.map((r) => ({
            name: String((r && (r.displayName || (r.resource && r.resource.displayName))) || '').slice(0, 140),
            url: String((r && r.resource && (r.resource.fileUrl || r.resource.link)) || ''),
          })).filter((x) => x.name || x.url.startsWith('https://'));
          assigns.push({
            externalMessageId: a.id ? ('teams:assign:' + String(a.id)) : '',
            title: String(a.displayName || a.title).slice(0, 200),
            type: 'assignment',
            dueAt: String(a.dueDateTime || ''),
            lastModifiedAt: String(a.lastModifiedDateTime || ''),
            status: String(a.status || ''),
            maxPoints: a.grading && a.grading.maxPoints ? Number(a.grading.maxPoints) : null,
            completedHint: /submitted|turned|returned/i.test(String(a.status || '')),
            notes: stripHtml(a.instructions && a.instructions.content ? a.instructions.content : '').slice(0, 2000),
            attachmentMeta: attMeta,
            structured: true,
          });
        }
        if (assigns.length) emit('assignments', assigns);
        return;
      }

      if (u.includes('calendar') || u.includes('events')) {
        const evs = [];
        for (const ev of valList) {
          if (!ev || !ev.subject) continue;
          let startIso = (ev.start && ev.start.dateTime) ? String(ev.start.dateTime) : '';
          const tz = (ev.start && ev.start.timeZone) ? String(ev.start.timeZone).toUpperCase() : '';
          if (startIso && tz === 'UTC' && !/[Z+\-]\d{0,4}$/i.test(startIso)) {
            startIso = startIso + 'Z';
          }
          evs.push({
            externalMessageId: ev.id ? ('teams:cal:' + String(ev.id)) : '',
            title: String(ev.subject).slice(0, 200),
            type: 'announcement',
            dueAt: startIso,
            notes: String((ev.onlineMeeting && ev.onlineMeeting.joinUrl) || ev.webLink || '').slice(0, 500),
            structured: true,
          });
        }
        if (evs.length) emit('calendar', evs);
      }
    }
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function (...args) {
      const resp = await origFetch.apply(this, args);
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
        if (resp && resp.ok && interestingRe.test(reqUrl)) {
          const ct = String(resp.headers.get('content-type') || '').toLowerCase();
          const cl = Number(resp.headers.get('content-length') || 0);
          if (ct.includes('application/json') && cl <= MAX_JSON_BYTES) {
            resp.clone().json().then((j) => parsePayload(reqUrl, j)).catch(() => {});
          }
        }
      } catch {}
      return resp;
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__masarUrl = String(url || '');
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__masarUrl && interestingRe.test(this.__masarUrl)) {
      this.addEventListener('load', () => {
        try {
          if (this.status >= 200 && this.status < 300) {
            const ct = String(this.getResponseHeader('content-type') || '').toLowerCase();
            if (ct.includes('application/json') && this.responseText && this.responseText.length <= MAX_JSON_BYTES) {
              parsePayload(this.__masarUrl, JSON.parse(this.responseText));
            }
          }
        } catch {}
      }, { once: true });
    }
    return origSend.apply(this, arguments);
  };
})();
"""

    teams_content_js = r"""// Passive Automatic Background Watcher & Clipper for Microsoft Teams & SharePoint v4.0
const capturedNetItems = { messages: [], assignments: [], calendar: [], channelUrl: '' };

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

window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin || !e.data || !e.data.__masarTeamsNet) return;
  const kind = e.data.kind;
  const items = Array.isArray(e.data.items) ? e.data.items : [];
  if (kind === 'messages' && capturedNetItems.channelUrl && capturedNetItems.channelUrl !== location.href) {
    capturedNetItems.messages = [];
  }
  capturedNetItems.channelUrl = location.href;
  if (kind && capturedNetItems[kind] && items.length) {
    capturedNetItems[kind] = [...items, ...capturedNetItems[kind]].slice(0, 40);
    scheduleTeamsAutoSync();
  }
});

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'MASAR_FETCH_PDF_BYTES' && msg.url) {
      (async () => {
        try {
          const u = String(msg.url || '').trim();
          if (!isAllowedPdfFetchUrl(u)) { sendResponse({ ok: false }); return; }
          const candidates = [];
          if (/sharepoint\.com/i.test(u) && !/download\.aspx/i.test(u)) {
            try {
              const p = new URL(u);
              const ms = p.pathname.match(/^(\/(?:sites|teams)\/[^/]+)/i);
              if (ms && /\.pdf$/i.test(decodeURIComponent(p.pathname))) {
                candidates.push(p.origin + ms[1] + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(decodeURIComponent(p.pathname)));
              }
            } catch {}
          }
          candidates.push(u);
          for (const cand of candidates) {
            const resp = await fetch(cand, { credentials: 'include' });
            if (!resp.ok) continue;
            const clLen = Number(resp.headers.get('content-length') || 0);
            if (clLen > 26214400) continue;
            const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
            if (ctype.includes('text/html')) continue;
            const blob = await resp.blob();
            if (!blob || blob.size < 400 || blob.size > 26214400) continue;
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
            if (!isPdfMagic) continue;
            let bin = '';
            for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            sendResponse({ ok: true, base64Data: btoa(bin), mimeType: 'application/pdf', sizeBytes: blob.size });
            return;
          }
          sendResponse({ ok: false });
        } catch {
          sendResponse({ ok: false });
        }
      })();
      return true;
    }
  });
}

function injectTeamsClipBadges() {
  const host = location.hostname.toLowerCase();
  if (host.includes('sharepoint.com') || host.includes('sharepoint-df.com')) return;
  const nodes = document.querySelectorAll('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="assignment"]');
  nodes.forEach((node) => {
    if (node.dataset.masarBound) return;
    if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
    node.dataset.masarBound = '1';
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '+ مسار';
    b.style.cssText = 'position:relative;margin:4px 6px;padding:2px 8px;border-radius:999px;border:1px solid #49549c;background:#202748;color:#d2d9ff;font-size:11px;font-weight:700;cursor:pointer;z-index:5;';
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const text = (node.innerText || '').trim();
      if (text.length < 6) return;
      b.disabled = true;
      b.textContent = '...';
      const activeCourse = detectActiveCourseAndPosts().activeCourse || '';
      const links = Array.from(node.querySelectorAll('a[href]')).map((a) => a.href).filter((h) => h.startsWith('https://')).slice(0, 8);
      safeSendExtMsg({
        type: 'MASAR_PUSH_SYNC',
        sourceType: 'teams',
        sourceName: activeCourse || 'Microsoft Teams',
        activeCourse,
        confirmedCoursesOnly: true,
        courses: activeCourse ? [activeCourse] : [],
        items: [{ sourceName: activeCourse, courseGuess: activeCourse, rawText: text.slice(0, 3000), attachmentUrls: links, manualClip: true }],
        force: true,
      }, (resp) => {
        b.disabled = false;
        b.textContent = (resp && resp.ok) ? '✓ في مسار' : '+ مسار';
        if (resp && resp.ok) {
          b.style.background = '#112922';
          b.style.borderColor = '#205745';
          b.style.color = '#7de6c3';
        }
      });
    });
    node.appendChild(b);
  });
}

function detectActiveCourseAndPosts() {
  const ignoreRe = /^(general|posts|files|shared|assignments|grades|home page|activity|chat|teams|all teams|calendar|calls|microsoft teams|عامة|المنشورات|الملفات|الواجبات|جميع الفرق)$/i;
  const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const host = location.hostname.toLowerCase();
  const isSp = host.includes('sharepoint.com') || host.includes('sharepoint-df.com');

  let activeCourse = '';
  if (isSp && window._spPageContextInfo && window._spPageContextInfo.webTitle) {
    const wt = clean(window._spPageContextInfo.webTitle);
    if (wt && !ignoreRe.test(wt)) activeCourse = wt;
  }
  if (!activeCourse && !isSp) {
    for (const sel of ['[data-tid="channel-header-team-name"]', '[data-tid="team-channel-header"] [dir="auto"]', '[data-tid="team-header-title"]', '[data-tid="channel-header-title"]']) {
      const el = document.querySelector(sel);
      const txt = clean(el ? el.textContent : '');
      if (txt.length >= 3 && txt.length <= 100 && !ignoreRe.test(txt)) { activeCourse = txt; break; }
    }
    if (!activeCourse && document.title) {
      const parts = document.title.split('|').map(clean).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreRe.test(p));
      if (parts.length > 0) activeCourse = parts[parts.length - 1];
    }
  }

  const items = [], links = new Set(), seen = new Set();
  if (!isSp) {
    const mainPane = document.querySelector('[data-tid="message-pane-list-viewport"]') || document.querySelector('[data-tid="channel-pane-viewport"]') || document.querySelector('[role="main"]');
    const academicRe = /due|deadline|assign|hw|homework|project|report|lab|sheet|task|presentation|exam|quiz|midterm|final|submit|submission|upload|form|pdf|doc|ppt|xls|mp4|zip|points|grade|grades|marks|scores|results|turned in|handed in|lecture|\blec\b|slides|recording|video|section|\bsec\b|material|notes|summary|chapter|موعد|تسليم|واجب|تكليف|اسايمنت|أساينمنت|ريبورت|تقرير|بروجكت|مشروع|لاب|برزنتيشن|امتحان|كويز|ميدتيرم|فاينال|شيت|درجة|درجات|نتائج|نتيجة|تم التسليم|مطلوب|مرفق|لينك|رابط|محاضرة|محاضرات|سكشن|سلايدز|فيديو|ريكورد|تسجيل|ماتيريال|ملخص|ملف|شابتر/i;
    const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|png|jpe?g|txt|java|py|cpp))/i;
    const fileCardSel = '[data-tid*="attachment"], [data-tid*="file-card"], [data-tid*="file-attachment"], [data-tid*="file-preview"], [aria-label*=".pdf" i], [aria-label*=".doc" i], [aria-label*=".ppt" i], [aria-label*=".mp4" i]';
    if (mainPane) {
      mainPane.querySelectorAll('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid="chat-pane-message"], [data-tid*="assignment"], [data-test*="assignment"], article').forEach((node) => {
        if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
        const text = (node.innerText || '').trim();
        const hasFileCard = Boolean(node.querySelector(fileCardSel));
        if (!text || text.length < 15 || text.length > 3500 || seen.has(text) || (!academicRe.test(text) && !hasFileCard)) return;
        seen.add(text);
        const postLinkMeta = Array.from(node.querySelectorAll('a[href]')).map((a) => ({
          url: a.href, name: String(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
        })).filter((m) => m.url.startsWith('https://') && !m.url.startsWith('https://teams.microsoft.com/#'));
        const seenCardNames = new Set(postLinkMeta.map((m) => m.name.toLowerCase()));
        node.querySelectorAll(fileCardSel).forEach((el) => {
          if (el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
          const fm = [el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent].filter(Boolean).join(' ').match(fileNameRe);
          if (!fm) return;
          const fname = clean(fm[1]);
          if (!fname || seenCardNames.has(fname.toLowerCase())) return;
          const linkEl = el.closest('a[href]') || el.querySelector('a[href]');
          seenCardNames.add(fname.toLowerCase());
          postLinkMeta.push({ url: (linkEl && linkEl.href && linkEl.href.startsWith('https://')) ? linkEl.href : location.href, name: fname.slice(0, 140) });
        });
        const postLinks = Array.from(new Set(postLinkMeta.map((m) => m.url).filter((u) => u && u !== location.href)));
        postLinks.forEach((l) => links.add(l));
        const timeEl = node.querySelector('time[datetime], time, [data-tid="message-timestamp"]');
        const postedAt = timeEl ? (timeEl.getAttribute('datetime') || timeEl.getAttribute('title') || clean(timeEl.textContent)).slice(0, 60) : '';
        items.push({
          sourceName: activeCourse, courseGuess: activeCourse,
          rawText: (postedAt ? '[Posted: ' + postedAt + ']\n' + text : text).slice(0, 3000),
          attachmentUrls: postLinks.slice(0, 8), attachmentMeta: postLinkMeta.slice(0, 10),
          completedHint: /turned in|handed in|completed|تم التسليم|مكتمل/i.test(text),
        });
      });
    }
  }

  const sharedFiles = [];
  const fileExtRe = /\.(pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|avi|png|jpe?g|txt|java|py|cpp|ipynb)$/i;
  const bcNodes = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [class*="Breadcrumb"] button'));
  const bcParts = bcNodes.map((n) => clean(n.textContent)).filter((t) => t && t.length <= 60 && !/^(documents|المستندات)$/i.test(t));
  const curFolder = bcParts.length ? bcParts[bcParts.length - 1] : 'General';
  document.querySelectorAll('[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex]').forEach((row) => {
    if (row.getAttribute('aria-rowindex') === '1') return;
    const nameEl = row.querySelector('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [role="gridcell"] button, [role="gridcell"] a');
    const nm = clean(nameEl ? (nameEl.getAttribute('title') || nameEl.textContent) : '');
    if (!nm || !fileExtRe.test(nm)) return;
    const linkEl = row.querySelector('a[href^="https://"]');
    const rowUrl = linkEl ? linkEl.href : location.href;
    const cells = Array.from(row.querySelectorAll('[role="gridcell"], [data-automationid="DetailsRowCell"]')).map((c) => clean(c.textContent)).filter((c) => c && c !== nm);
    sharedFiles.push({
      name: nm.slice(0, 140), folder: curFolder, courseGuess: activeCourse,
      downloadUrl: rowUrl.includes('sharepoint.com') ? rowUrl : '', viewUrl: rowUrl,
      modifiedAt: cells[0] || '', modifiedBy: cells[1] || '',
    });
  });

  return { activeCourse, channelUrl: location.href, items: items.slice(0, 20), sharedFiles: sharedFiles.slice(0, 40), links: Array.from(links).slice(0, 25) };
}

let autoTimer = null;
function safeSendExtMsg(payload, cb) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) return;
      if (typeof cb === 'function') cb(resp);
    });
  } catch {}
}

function scheduleTeamsAutoSync() {
  if (document.hidden) return;
  injectTeamsClipBadges();
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = setTimeout(() => {
    if (document.hidden) return;
    safeSendExtMsg({ type: 'MASAR_GET_CONFIG' }, (cfg) => {
      if (!cfg || !cfg.autoSync) return;
      const confirmed = Array.isArray(cfg.confirmedCourses) ? cfg.confirmedCourses : [];
      const excluded = new Set((Array.isArray(cfg.excludedCourses) ? cfg.excludedCourses : []).map((x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean));
      if (!confirmed.length) return;
      const result = detectActiveCourseAndPosts();
      if (capturedNetItems.channelUrl && capturedNetItems.channelUrl !== location.href) {
        capturedNetItems.messages = [];
        capturedNetItems.channelUrl = location.href;
      }
      const activeLower = (result.activeCourse || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (activeLower && excluded.has(activeLower)) return;
      const matchedCourse = confirmed.find((c) => {
        const cl = String(c || '').replace(/\s+/g, ' ').trim().toLowerCase();
        return cl && !excluded.has(cl) && activeLower && (activeLower.includes(cl) || cl.includes(activeLower));
      }) || '';
      const structured = [...capturedNetItems.assignments, ...capturedNetItems.calendar];
      if (!matchedCourse) {
        // Never leak channel messages without confirmed course; send only unscoped structured assignments/calendar
        if (!structured.length) return;
        capturedNetItems.assignments = [];
        capturedNetItems.calendar = [];
        safeSendExtMsg({
          type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: 'Microsoft Teams', activeCourse: '',
          channelUrl: location.href, confirmedCoursesOnly: true, courses: [],
          items: [], structuredItems: structured.map((st) => ({ ...st, courseGuess: st.courseGuess || '' })),
          sharedFiles: [], pageLinks: [], force: false,
        });
        return;
      }
      const netMsgItems = capturedNetItems.messages.map((m) => ({
        externalMessageId: m.externalMessageId || '',
        lastModifiedAt: m.lastModifiedAt || '',
        sourceName: matchedCourse,
        courseGuess: matchedCourse,
        rawText: (m.postedAt ? '[Posted: ' + m.postedAt + ']\n' : '') + (m.author ? m.author + '\n' : '') + m.body,
        attachmentMeta: m.attachmentMeta || [],
        attachmentUrls: (m.attachmentMeta || []).map((x) => x.url).filter(Boolean),
      }));
      const mergedItems = [...netMsgItems, ...result.items].slice(0, 30);
      if (!mergedItems.length && !result.sharedFiles.length && !structured.length) return;
      capturedNetItems.assignments = [];
      capturedNetItems.calendar = [];
      safeSendExtMsg({
        type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: matchedCourse, activeCourse: matchedCourse,
        channelUrl: result.channelUrl || location.href, confirmedCoursesOnly: true, courses: [matchedCourse],
        items: mergedItems.map((it) => ({ ...it, courseGuess: matchedCourse })),
        structuredItems: structured.map((st) => ({ ...st, courseGuess: st.courseGuess || '' })),
        sharedFiles: result.sharedFiles.map((sf) => ({ ...sf, courseGuess: matchedCourse })),
        pageLinks: result.links, force: false,
      });
    });
  }, 4500);
}
scheduleTeamsAutoSync();
const observer = new MutationObserver(() => scheduleTeamsAutoSync());
if (document.body) observer.observe(document.body, { childList: true, subtree: true });
"""

    whatsapp_blob_hook_js = r"""// Passive MAIN-world Blob Observer for WhatsApp Web PDF/Image Previews & Downloads (v4.0 — Anti-Ban safe)
(() => {
  if (window.__masarWaBlobHookInstalled) return;
  window.__masarWaBlobHookInstalled = true;
  const blobMeta = new Map();
  const postedUrls = new Set();
  const origCreate = URL.createObjectURL.bind(URL);

  URL.createObjectURL = function (obj) {
    const url = origCreate(obj);
    try {
      if (obj instanceof Blob && obj.size >= 400 && obj.size <= 26214400) {
        const mime = String(obj.type || '').toLowerCase();
        if (mime === 'application/pdf' || mime.startsWith('image/') || mime === 'application/octet-stream') {
          if (blobMeta.size >= 50) {
            const firstKey = blobMeta.keys().next().value;
            blobMeta.delete(firstKey);
          }
          blobMeta.set(url, { mime, size: obj.size, ts: Date.now() });
          if (mime === 'application/pdf' && !postedUrls.has(url)) {
            postedUrls.add(url);
            window.postMessage({ __masarWaBlob: true, blobUrl: url, name: '', mime: 'application/pdf' }, 'https://web.whatsapp.com');
          }
        }
      }
    } catch {}
    return url;
  };

  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    try {
      const href = String(this.href || '');
      if (href.startsWith('blob:') && !postedUrls.has(href + '|dl')) {
        const meta = blobMeta.get(href) || {};
        const dlName = String(this.download || '').trim();
        if (/\.(pdf|png|jpe?g|webp)$/i.test(dlName) || meta.mime === 'application/pdf') {
          postedUrls.add(href + '|dl');
          window.postMessage({
            __masarWaBlob: true,
            blobUrl: href,
            name: dlName || 'document.pdf',
            mime: meta.mime || 'application/pdf',
          }, 'https://web.whatsapp.com');
        }
      }
    } catch {}
    return origClick.apply(this, arguments);
  };
})();
"""

    whatsapp_content_js = r"""// Automatic Safe Anti-Ban Reader & Clipper for WhatsApp Web v4.0
async function waBlobToB64(blobUrl) {
  try {
    if (!String(blobUrl || '').startsWith('blob:')) return null;
    const r = await fetch(blobUrl);
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!blob || blob.size < 400 || blob.size > 26214400) return null;
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const isPdfMagic = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { b64: btoa(bin), mime: isPdfMagic ? 'application/pdf' : (blob.type || 'image/jpeg'), isPdfMagic };
  } catch { return null; }
}

function findWaParentCaption(fnameHint) {
  const nodes = Array.from(document.querySelectorAll('[data-testid="msg-container"], [data-id], .message-in, .message-out')).slice(-40);
  const lowHint = String(fnameHint || '').toLowerCase();
  for (let i = nodes.length - 1; i >= 0; i--) {
    const txt = String(nodes[i].innerText || '').trim();
    if (lowHint && txt.toLowerCase().includes(lowHint)) {
      const capEl = nodes[i].querySelector('[data-testid="media-caption"], .selectable-text, [data-testid="msg-text"]');
      const preEl = nodes[i].querySelector('[data-pre-plain-text]');
      return {
        caption: capEl ? String(capEl.innerText || '').trim() : txt.slice(0, 500),
        preMeta: preEl ? String(preEl.getAttribute('data-pre-plain-text') || '').trim() : '',
        msgId: String(nodes[i].getAttribute('data-id') || '').slice(0, 120),
      };
    }
  }
  return { caption: '', preMeta: '', msgId: '' };
}

function injectWaClipButtons(activeGroup) {
  if (!activeGroup) return;
  document.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out').forEach((node) => {
    if (node.dataset.masarWaBound) return;
    const rawBody = (node.querySelector('.selectable-text, [data-testid="msg-text"], [data-testid="media-caption"]')?.innerText || node.innerText || '').trim();
    if (rawBody.length < 12) return;
    node.dataset.masarWaBound = '1';
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '+ مسار';
    b.style.cssText = 'margin:2px 4px;padding:1px 7px;border-radius:999px;border:1px solid #205745;background:#112922;color:#7de6c3;font-size:10px;font-weight:700;cursor:pointer;';
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      b.disabled = true;
      const preMeta = String(node.querySelector('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '').trim();
      const msgId = String(node.getAttribute('data-id') || '').slice(0, 120);
      safeWaSend({
        type: 'MASAR_PUSH_SYNC',
        sourceType: 'whatsapp',
        sourceName: activeGroup,
        activeCourse: activeGroup,
        confirmedCoursesOnly: true,
        courses: [],
        items: [{
          externalMessageId: msgId ? ('wa:' + msgId) : '',
          sourceName: activeGroup,
          courseGuess: activeGroup,
          rawText: (preMeta ? '[Posted: ' + preMeta + '] ' : '') + rawBody.slice(0, 2500),
          manualClip: true,
        }],
        force: true,
      }, (resp) => {
        b.disabled = false;
        b.textContent = (resp && resp.ok) ? '✓' : '+ مسار';
      });
    });
    node.appendChild(b);
  });
}

const capturedWaBlobs = new Set();
const inFlightWaBlobs = new Set();
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== 'https://web.whatsapp.com' || !e.data || !e.data.__masarWaBlob || !e.data.blobUrl) return;
  const blobUrl = String(e.data.blobUrl);
  if (!blobUrl.startsWith('blob:')) return;
  if (capturedWaBlobs.has(blobUrl) || inFlightWaBlobs.has(blobUrl)) return;
  inFlightWaBlobs.add(blobUrl);
  safeWaSend({ type: 'MASAR_GET_CONFIG' }, async (cfg) => {
    try {
      if (!cfg || !cfg.autoSync) { inFlightWaBlobs.delete(blobUrl); return; }
      const headerEl = document.querySelector('header [dir="auto"], header span[title]');
      const activeGroup = (headerEl ? (headerEl.getAttribute('title') || headerEl.textContent) : '').trim();
      const localGroups = (cfg.waGroups || '').split('\n').map((s) => s.trim()).filter(Boolean);
      const allowed = Array.from(new Set([...localGroups, ...(cfg.remoteWaGroups || [])])).map((g) => g.toLowerCase()).filter(Boolean);
      if (!activeGroup || allowed.length === 0 || !allowed.some((g) => activeGroup.toLowerCase().includes(g))) {
        inFlightWaBlobs.delete(blobUrl); return;
      }

      const pv = await waBlobToB64(blobUrl);
      if (!pv || (e.data.mime === 'application/octet-stream' && !pv.isPdfMagic)) {
        inFlightWaBlobs.delete(blobUrl); return;
      }
      let fname = String(e.data.name || '').trim();
      if (!fname) {
        const pdfRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.pdf)/gi;
        const nodes = Array.from(document.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out')).slice(-40);
        for (let i = nodes.length - 1; i >= 0; i--) {
          const m = String(nodes[i].innerText || '').match(pdfRe);
          if (m && m.length) { fname = m[m.length - 1].trim(); break; }
        }
        if (!fname) fname = pv.isPdfMagic ? ('ملف_واتساب_' + Date.now() + '.pdf') : ('صورة_واتساب_' + Date.now() + '.jpg');
      }
      const parent = findWaParentCaption(fname);
      if (pv.isPdfMagic) {
        safeWaSend({
          type: 'MASAR_UPLOAD_PDF',
          fileName: fname,
          courseName: activeGroup,
          sourceType: 'whatsapp',
          caption: parent.caption || '',
          base64Data: pv.b64,
        }, (resp) => {
          inFlightWaBlobs.delete(blobUrl);
          if (resp && resp.ok) capturedWaBlobs.add(blobUrl);
        });
      } else {
        safeWaSend({
          type: 'MASAR_PUSH_SYNC',
          sourceType: 'whatsapp',
          sourceName: activeGroup,
          activeCourse: activeGroup,
          confirmedCoursesOnly: true,
          courses: [],
          items: [{
            externalMessageId: parent.msgId ? ('wa:' + parent.msgId) : '',
            sourceName: activeGroup,
            courseGuess: activeGroup,
            rawText: (parent.preMeta ? '[Posted: ' + parent.preMeta + '] ' : '') + (parent.caption || ('ملف من واتساب: ' + fname)),
            attachmentUrls: [],
            mediaFiles: [{ name: fname, base64Data: pv.b64, mimeType: pv.mime }],
          }],
          force: true,
        }, (resp) => {
          inFlightWaBlobs.delete(blobUrl);
          if (resp && resp.ok) capturedWaBlobs.add(blobUrl);
        });
      }
    } catch {
      inFlightWaBlobs.delete(blobUrl);
    }
  });
});

async function scanWaAuto(allowedGroups) {
  const headerEl = document.querySelector('header [dir="auto"], header span[title]');
  const activeGroup = (headerEl ? (headerEl.getAttribute('title') || headerEl.textContent) : '').trim();
  const allowed = (allowedGroups || []).map((g) => String(g).toLowerCase()).filter(Boolean);
  if (!activeGroup || allowed.length === 0) return { activeGroup: '', items: [] };
  if (!allowed.some((g) => activeGroup.toLowerCase().includes(g))) return { activeGroup: '', items: [] };
  const mainHdr = document.querySelector('#main header') || document.querySelector('header');
  const headerSpans = mainHdr ? Array.from(mainHdr.querySelectorAll('span[title], [dir="auto"]')) : [];
  const rawWaSub = headerSpans.length > 1 ? String(headerSpans[1].getAttribute('title') || headerSpans[1].textContent || '').trim() : '';
  const membersMatch = rawWaSub.match(/(\d{1,5})\s*(?:members?|participants?|عضو|أعضاء|مشارك)/i);
  const membersCount = membersMatch ? Math.min(100000, parseInt(membersMatch[1], 10)) : (rawWaSub.includes(',') ? rawWaSub.split(',').length : 0);
  const groupSubtitle = membersCount > 0 ? (membersCount + ' عضو') : '';
  const chatMessages = [];
  const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|png|jpe?g|mp4))/i;
  const messages = [];
  const nodes = Array.from(document.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out')).slice(-60);
  injectWaClipButtons(activeGroup);
  let mediaLeft = 6;
  for (const node of nodes) {
    const textEl = node.querySelector('.selectable-text, [data-testid="msg-text"], [data-testid="media-caption"]');
    const rawBody = (textEl ? textEl.innerText : node.innerText || '').trim();
    const docEl = node.querySelector('[data-testid="document-thumb"], [title*=".pdf" i], [title*=".doc" i], [title*=".xls" i], [title*=".ppt" i]');
    const imgEl = node.querySelector('img[src^="blob:"]');
    const preMetaEl = node.querySelector('[data-pre-plain-text]');
    const preMeta = preMetaEl ? String(preMetaEl.getAttribute('data-pre-plain-text') || '').trim() : '';
    const isOut = node.classList.contains('message-out') || Boolean(node.closest('.message-out'));
    const dblEl = node.querySelector('[data-testid="msg-dblcheck"], [data-icon="msg-dblcheck"]');
    const sglEl = node.querySelector('[data-testid="msg-check"], [data-icon="msg-check"]');
    const msgStatus = isOut ? (dblEl ? (/53bdeb|blue|read|قراءة/i.test(String(dblEl.getAttribute('aria-label') || '') + String(dblEl.style?.color || '')) ? 'read' : 'delivered') : (sglEl ? 'sent' : 'delivered')) : '';
    const authorEl = node.querySelector('[data-testid="author"], span[dir="auto"][role="button"]');
    const senderMatch = preMeta.match(/\]\s*([^:\]]{1,80}):\s*$/);
    const msgSender = (senderMatch ? senderMatch[1] : (authorEl ? authorEl.textContent : '')).trim();
    const quoteEl = node.querySelector('[data-testid="quoted-message"]');
    const quotedSender = quoteEl ? String(quoteEl.querySelector('[data-testid="author"], span')?.textContent || '').trim() : '';
    const quotedText = quoteEl ? String(quoteEl.innerText || '').trim().slice(0, 300) : '';
    const msgId = String(node.getAttribute('data-id') || node.closest('[data-id]')?.getAttribute('data-id') || '').slice(0, 120);
    if (rawBody || docEl || imgEl) {
      chatMessages.push({
        externalMessageId: msgId ? ('wa:' + msgId) : '',
        direction: isOut ? 'out' : 'in',
        status: msgStatus,
        sender: isOut ? 'أنت' : msgSender,
        preMeta,
        text: (rawBody || (docEl ? 'ملف مرفق' : 'صورة')).slice(0, 2500),
        quotedSender,
        quotedText,
      });
    }
    if ((!rawBody || rawBody.length < 10) && !docEl && !imgEl) continue;
    const links = Array.from(node.querySelectorAll('a[href]')).map((a) => a.href).filter((h) => h.startsWith('https://'));
    const mediaFiles = [];
    let docName = '';
    if (docEl) {
      const dm = [docEl.getAttribute('title'), docEl.getAttribute('aria-label'), node.innerText].filter(Boolean).join(' ').match(fileNameRe);
      if (dm) {
        docName = dm[1].trim();
        let docB64 = '';
        let docMime = 'application/pdf';
        const blobAnchor = node.querySelector('a[href^="blob:"]');
        if (blobAnchor && blobAnchor.href && mediaLeft > 0) {
          mediaLeft--;
          const pvDoc = await waBlobToB64(blobAnchor.href);
          if (pvDoc) { docB64 = pvDoc.b64; docMime = pvDoc.mime; }
        }
        mediaFiles.push({ name: docName, base64Data: docB64, mimeType: docMime });
      }
    }
    if (imgEl && imgEl.src && mediaLeft > 0) {
      mediaLeft--;
      const pv = await waBlobToB64(imgEl.src);
      if (pv) {
        const ext = pv.mime.includes('png') ? '.png' : '.jpg';
        const shortTitle = (rawBody.split('\n')[0] || 'صورة واتساب').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 48) || 'صورة واتساب';
        mediaFiles.push({ name: shortTitle + ext, base64Data: pv.b64, mimeType: pv.mime });
      }
    }
    const combinedBody = rawBody || (docName ? ('ملف من واتساب: ' + docName) : 'صورة مهمة من جروب واتساب');
    messages.push({
      sourceName: activeGroup,
      courseGuess: activeGroup,
      rawText: (preMeta ? '[Posted: ' + preMeta + '] ' + combinedBody : combinedBody).slice(0, 2500),
      attachmentUrls: links.slice(0, 6),
      mediaFiles,
    });
  }
  return { activeGroup, items: messages, chatMessages, groupSubtitle, membersCount };
}

let waTimer = null;
function safeWaSend(payload, cb) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) return;
      if (typeof cb === 'function') cb(resp);
    });
  } catch {}
}

function scheduleWaAutoSync() {
  if (document.hidden) return;
  if (waTimer) clearTimeout(waTimer);
  waTimer = setTimeout(() => {
    if (document.hidden) return;
    safeWaSend({ type: 'MASAR_GET_CONFIG' }, async (cfg) => {
      if (!cfg || !cfg.autoSync) return;
      const localGroups = (cfg.waGroups || '').split('\n').map((s) => s.trim()).filter(Boolean);
      const mergedGroups = Array.from(new Set([...localGroups, ...(cfg.remoteWaGroups || [])]));
      const result = await scanWaAuto(mergedGroups);
      if (result.items.length > 0 || (result.chatMessages && result.chatMessages.length > 0)) {
        safeWaSend({
          type: 'MASAR_PUSH_SYNC', sourceType: 'whatsapp', sourceName: result.activeGroup,
          activeCourse: result.activeGroup, confirmedCoursesOnly: true, courses: [],
          items: result.items, chatMessages: result.chatMessages || [],
          groupSubtitle: result.groupSubtitle || '', membersCount: result.membersCount || 0, force: false,
        });
      }
    });
  }, 5500);
}
const waObserver = new MutationObserver(() => scheduleWaAutoSync());
if (document.body) waObserver.observe(document.body, { childList: true, subtree: true });
"""

    readme = (
        "Masar Auto-Sync Extension v4.0 (Desktop Edition)\n"
        "================================================\n"
        "1. Open edge://extensions or chrome://extensions\n"
        "2. Enable 'Developer mode' -> 'Load unpacked' -> select this folder (or click Reload)\n"
        "3. Use Smart All-in-One Sync, + مسار inline clippers, or right-click Context Clipper!\n"
        "4. Missing PDFs are automatically downloaded to Masar's local PDF library in the background.\n"
    )

    return {
        "manifest.json": json.dumps(manifest, ensure_ascii=False, indent=2),
        "masar-config.json": json.dumps(default_config, ensure_ascii=False, indent=2),
        "background.js": background_js,
        "popup.html": popup_html,
        "popup.js": popup_js,
        "teams-net-hook.js": teams_net_hook_js,
        "teams-content.js": teams_content_js,
        "whatsapp-blob-hook.js": whatsapp_blob_hook_js,
        "whatsapp-content.js": whatsapp_content_js,
        "README.txt": readme,
    }


def write_unpacked_extension(target_dir: Path, app_url: str, sync_token: str, allowed_groups: list) -> Path:
    target_dir.mkdir(parents=True, exist_ok=True)
    files = build_extension_files(app_url, sync_token, allowed_groups)
    for name, content in files.items():
        (target_dir / name).write_text(content, encoding="utf-8")
    return target_dir


def build_extension_zip_bytes(app_url: str, sync_token: str, allowed_groups: list) -> bytes:
    buf = io.BytesIO()
    files = build_extension_files(app_url, sync_token, allowed_groups)
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, content in files.items():
            zf.writestr(name, content.encode("utf-8"))
    return buf.getvalue()
