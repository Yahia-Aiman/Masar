// Masar Auto-Sync Popup Controller v3.0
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
