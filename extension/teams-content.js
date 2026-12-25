// Passive Automatic Background Watcher & Clipper for Microsoft Teams & SharePoint v4.0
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
      || h === 'teams.cloud.microsoft' || h === 'onedrive.cloud.microsoft' || h === 'teams.live.com'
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
          const restVal = String(msg.restValueUrl || '').trim();
          if (!isAllowedPdfFetchUrl(u) && !isAllowedPdfFetchUrl(restVal)) { sendResponse({ ok: false }); return; }
          const candidates = [];
          // 1. Prefer canonical SharePoint REST $value endpoint (most reliable same-origin binary download)
          if (restVal && isAllowedPdfFetchUrl(restVal)) {
            candidates.push(restVal);
          }
          // 2. SharePoint download.aspx fallback
          if (/sharepoint\.com/i.test(u) && !/download\.aspx/i.test(u)) {
            try {
              const p = new URL(u);
              const ms = p.pathname.match(/^(\/(?:sites|teams)\/[^/]+)/i);
              if (ms && /\.pdf$/i.test(decodeURIComponent(p.pathname))) {
                candidates.push(p.origin + ms[1] + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(decodeURIComponent(p.pathname)));
              }
            } catch {}
          }
          if (u && isAllowedPdfFetchUrl(u)) candidates.push(u);
          for (const cand of candidates) {
            const resp = await fetch(cand, { credentials: 'include' });
            if (resp.status === 401 || resp.status === 429 || (resp.redirected && /^https:\/\/(?:login\.microsoftonline\.(?:com|us|de)|login\.windows\.net|login\.microsoft\.com|login\.live\.com|sts\.windows\.net|login\.chinacloudapi\.cn)\//i.test(resp.url || ''))) {
              sendResponse({ ok: false, circuitBroken: true, status: (resp.status === 401 || resp.status === 429) ? resp.status : 401 });
              return;
            }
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
  const nodes = document.querySelectorAll('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="assignment-card"]');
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
      const text = (node.innerText || '').replace(/(?:\+|✓ في) مسار/g, '').trim();
      if (text.length < 6) return;
      b.disabled = true;
      b.style.opacity = '0.5';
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
        b.style.opacity = '1';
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
    const fileCardSel = '[data-tid*="attachment"], [data-tid*="file-card"], [data-tid*="file-attachment"], [data-tid*="file-preview"], [aria-label*=".pdf" i], [aria-label*=".doc" i], [aria-label*=".ppt" i], [aria-label*=".mp4" i]';
    if (mainPane) {
      mainPane.querySelectorAll('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid="chat-pane-message"], [data-tid*="assignment"], [data-test*="assignment"], article').forEach((node) => {
        if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
        const text = (node.innerText || '').replace(/(?:\+|✓ في) مسار/g, '').trim();
        const hasFileCard = Boolean(node.querySelector(fileCardSel));
        if (!text || text.length < 15 || text.length > 3500 || seen.has(text) || (!academicRe.test(text) && !hasFileCard)) return;
        seen.add(text);
        const postLinkMeta = Array.from(node.querySelectorAll('a[href]')).map((a) => ({
          url: a.href, name: String(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
        })).filter((m) => m.url.startsWith('https://') && !m.url.startsWith('https://teams.microsoft.com/#'));
        const seenCardNames = new Set(postLinkMeta.map((m) => m.name.toLowerCase()));
        node.querySelectorAll(fileCardSel).forEach((el) => {
          if (el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
          const fileNameReG = /([A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3 _().\-]{2,110}?\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|png|jpe?g|txt|java|py|cpp))(?![A-Za-z0-9])/gi;
          const linkEl = el.closest('a[href]') || el.querySelector('a[href]');
          const href = (linkEl && linkEl.href && linkEl.href.startsWith('https://') && linkEl.href !== location.href) ? linkEl.href : '';
          for (const rawSrc of [el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent]) {
            if (!rawSrc) continue;
            const cand = String(rawSrc).replace(/The message has (?:an|\d+) attachments?\.?\s*/gi, ' ');
            for (const fm of cand.matchAll(fileNameReG)) {
              const fname = clean(fm[1]);
              if (!fname || seenCardNames.has(fname.toLowerCase())) continue;
              seenCardNames.add(fname.toLowerCase());
              postLinkMeta.push({ url: href, name: fname.slice(0, 140) });
            }
          }
        });
        const postLinks = Array.from(new Set(postLinkMeta.map((m) => m.url).filter((u) => u && u !== location.href)));
        postLinks.forEach((l) => links.add(l));
        const timeEl = node.querySelector('time[datetime], time, [data-tid="message-timestamp"]');
        const postedAt = timeEl ? (timeEl.getAttribute('datetime') || timeEl.getAttribute('title') || clean(timeEl.textContent)).slice(0, 60) : '';
        const authorContainer = node.closest('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="channel-message"], article, [role="listitem"]') || node;
        const authorCandidates = Array.from(authorContainer.querySelectorAll('[data-tid="message-author-name"], [data-tid*="author-name"], [data-tid*="sender-name"]'));
        const authorEl = authorCandidates.find((el) => !el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) || null;
        const author = clean(authorEl ? (authorEl.getAttribute('title') || authorEl.textContent) : '').slice(0, 120);
        const isAssignmentCard = Boolean(
          (node.matches && node.matches('[data-tid*="assignment"], [data-test*="assignment"], [class*="assignment-card"]'))
          || node.querySelector('[data-tid*="assignment-card"], [data-test*="assignment"]')
        );
        items.push({
          sourceName: activeCourse, courseGuess: activeCourse,
          author, isAssignmentCard,
          rawText: (postedAt ? '[Posted: ' + postedAt + ']\n' + text : text).slice(0, 3000),
          attachmentUrls: postLinks.slice(0, 8), attachmentMeta: postLinkMeta.slice(0, 10),
          completedHint: /turned in|handed in|completed|تم التسليم|مكتمل/i.test(text),
        });
      });
    }
  }

  const sharedFiles = [];
  const fileExtRe = /\.(pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|avi|png|jpe?g|txt|java|py|cpp|ipynb)$/i;
  const isSpSharedHost = /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(host) || host === 'onedrive.cloud.microsoft' || host === 'onedrive.live.com';
  const bcNodes = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [data-automationid*="breadcrumb" i] button, [class*="Breadcrumb"] button, nav[aria-label*="breadcrumb" i] button'));
  const bcParts = bcNodes.map((n) => clean(n.textContent)).filter((t) => t && t.length <= 60 && !/^(documents|المستندات)$/i.test(t));
  const curFolder = bcParts.length ? bcParts[bcParts.length - 1] : 'General';
  const rowQuery = isSpSharedHost
    ? '[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex], [role="grid"] [role="row"], [role="treegrid"] [role="row"], [data-testid="list-row"], [data-automationid="list-row"]'
    : '[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex]';
  const isSpDownloadHost = (u) => {
    try { return /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(new URL(u).hostname); } catch { return false; }
  };
  document.querySelectorAll(rowQuery).forEach((row) => {
    if (row.getAttribute('aria-rowindex') === '1' || row.querySelector('[role="columnheader"]')) return;
    const nameEl = row.querySelector('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [data-automationid="field-LinkFilename"], [data-automationid*="LinkFilename" i], [data-automationid*="heroField" i]')
      || row.querySelector('[role="rowheader"] button, [role="rowheader"] a, [role="rowheader"] [title], [role="rowheader"]')
      || row.querySelector('[role="gridcell"] button, [role="gridcell"] a')
      || row.querySelector('button[title*="."], a[title*="."], span[title*="."]');
    const rawNameAttr = nameEl ? nameEl.getAttribute('title') : '';
    const rawNameText = nameEl ? nameEl.textContent : '';
    const titleChild = (nameEl && !rawNameAttr && !fileExtRe.test(clean(rawNameText))) ? nameEl.querySelector('[title]') : null;
    const nm = clean(rawNameAttr || (titleChild && titleChild.getAttribute('title')) || rawNameText);
    if (!nm || !fileExtRe.test(nm)) return;
    const linkEl = row.querySelector('a[href^="https://"]');
    const rowUrl = linkEl ? linkEl.href : location.href;
    const cells = Array.from(row.querySelectorAll('[role="gridcell"], [data-automationid="DetailsRowCell"]')).filter((c) => !nameEl || !c.contains(nameEl)).map((c) => clean(c.textContent)).filter((c) => c && c !== nm);
    sharedFiles.push({
      name: nm.slice(0, 140), folder: curFolder, courseGuess: activeCourse,
      downloadUrl: isSpDownloadHost(rowUrl) ? rowUrl : '', viewUrl: rowUrl,
      modifiedAt: cells[0] || '', modifiedBy: cells[1] || '',
    });
  });

  return { activeCourse, channelUrl: location.href, items: items.slice(0, 20), sharedFiles: sharedFiles.slice(0, 40), links: Array.from(links).slice(0, 25) };
}

let autoTimer = null;
let autoFirstQueuedAt = 0;
let lastTrackedHref = location.href;
let lastTrackedCourse = '';
let lastAutoDeepKey = '';
let lastAutoDeepAt = 0;

function safeSendExtMsg(payload, cb) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) return;
      if (typeof cb === 'function') cb(resp);
    });
  } catch {}
}

function isCurrentlyViewingShared() {
  const host = String(location.hostname || '').toLowerCase();
  const isSpSharedHost = /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(host)
    || host === 'onedrive.cloud.microsoft'
    || host === 'onedrive.live.com';
  if (isSpSharedHost) {
    return window.innerWidth > 0 && window.innerHeight > 0;
  }
  const tabs = document.querySelectorAll('[role="tablist"] [role="tab"][aria-selected="true"], [data-tid*="channel-tab"][aria-selected="true"], [role="tab"][aria-selected="true"]');
  for (const t of tabs) {
    const rect = t.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
    const lbl = String(t.textContent || t.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    if (/^shared(?:\s|$)|^files(?:\s|$)|^(?:المشتركة|الملفات)$/i.test(lbl)) return true;
  }
  return false;
}

function runTeamsAutoSyncNow() {
  autoTimer = null;
  autoFirstQueuedAt = 0;
  if (document.hidden) return;
  safeSendExtMsg({ type: 'MASAR_GET_CONFIG' }, (cfg) => {
    if (!cfg || !cfg.autoSync) return;
    const confirmed = Array.isArray(cfg.confirmedCourses) ? cfg.confirmedCourses : [];
    const excluded = new Set((Array.isArray(cfg.excludedCourses) ? cfg.excludedCourses : []).map((x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean));
    if (!confirmed.length) return;
    const result = detectActiveCourseAndPosts();
    const courseChanged = Boolean(result.activeCourse && lastTrackedCourse && result.activeCourse !== lastTrackedCourse);
    if ((capturedNetItems.channelUrl && capturedNetItems.channelUrl !== location.href) || courseChanged) {
      capturedNetItems.messages = [];
      capturedNetItems.channelUrl = location.href;
    }
    if (result.activeCourse) lastTrackedCourse = result.activeCourse;
    const activeLower = (result.activeCourse || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (activeLower && excluded.has(activeLower)) return;
    const matchedCourse = confirmed.find((c) => {
      const cl = String(c || '').replace(/\s+/g, ' ').trim().toLowerCase();
      return cl && !excluded.has(cl) && activeLower && (activeLower.includes(cl) || cl.includes(activeLower));
    }) || '';
    if (isCurrentlyViewingShared()) {
      const deepKey = (matchedCourse || result.activeCourse || location.hostname) + '|' + location.pathname;
      if (deepKey !== lastAutoDeepKey || (Date.now() - lastAutoDeepAt) > 120000) {
        lastAutoDeepKey = deepKey;
        lastAutoDeepAt = Date.now();
        safeSendExtMsg({ type: 'MASAR_AUTO_DEEP_SHARED', courseName: matchedCourse || result.activeCourse || '' });
      }
    }
    const structured = [...capturedNetItems.assignments, ...capturedNetItems.calendar];
    if (!matchedCourse) {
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
      author: String(m.author || '').slice(0, 120),
      isReply: Boolean(m.isReply),
      rawText: (m.postedAt ? '[Posted: ' + m.postedAt + ']\n' : '') + m.body,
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
}

function scheduleTeamsAutoSync(immediate = false) {
  if (document.hidden) return;
  injectTeamsClipBadges();
  const now = Date.now();
  if (location.href !== lastTrackedHref) {
    lastTrackedHref = location.href;
    capturedNetItems.messages = [];
    capturedNetItems.channelUrl = location.href;
    immediate = true;
  }
  if (!autoFirstQueuedAt) autoFirstQueuedAt = now;
  const elapsed = now - autoFirstQueuedAt;
  // Max-wait cap (6s): prevent noisy Teams DOM mutations from infinitely starving Course #2+ auto-sync
  if (immediate || elapsed >= 6000) {
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(runTeamsAutoSyncNow, immediate ? 1200 : 150);
    return;
  }
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = setTimeout(runTeamsAutoSyncNow, 2500);
}

// SPA route change listeners so navigating between courses always resets stale state and triggers a fresh scan
const origPushState = history.pushState;
if (typeof origPushState === 'function') {
  history.pushState = function (...args) {
    const ret = origPushState.apply(this, args);
    scheduleTeamsAutoSync(true);
    return ret;
  };
}
const origReplaceState = history.replaceState;
if (typeof origReplaceState === 'function') {
  history.replaceState = function (...args) {
    const ret = origReplaceState.apply(this, args);
    scheduleTeamsAutoSync(true);
    return ret;
  };
}
window.addEventListener('popstate', () => scheduleTeamsAutoSync(true));
window.addEventListener('hashchange', () => scheduleTeamsAutoSync(true));

scheduleTeamsAutoSync(false);
const observer = new MutationObserver(() => scheduleTeamsAutoSync(false));
if (document.body) observer.observe(document.body, { childList: true, subtree: true });
