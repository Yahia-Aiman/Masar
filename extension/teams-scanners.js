// Shared in-page scanner functions injected into Teams, SharePoint & WhatsApp tabs
// Loaded by background.js (importScripts) and popup.html (<script>).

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
    '[data-tid*="team-header"] [title]',
    '[data-tid*="team-name-text"]',
    '[data-tid*="channel-header"] h1',
    '[data-tid*="channel-header"] h2',
  ];
  for (const sel of headerSelectors) {
    const el = document.querySelector(sel);
    const txt = cleanLabel(el ? (el.getAttribute('title') || el.textContent) : '');
    if (txt.length >= 3 && txt.length <= 100 && !ignoreRe.test(txt)) { activeCourse = txt; break; }
  }
  if (!activeCourse && document.title) {
    const parts = document.title.split('|').map(cleanLabel).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreRe.test(p));
    if (parts.length > 0) activeCourse = parts[parts.length - 1];
  }

  const courseSelectors = ['[data-tid="team-name-text"]', '[data-tid="team-name"]', '[data-tid*="team-name"]', '[data-tid="channel-list-team-header-title"]', '[data-tid*="team-header"] [title]', '[data-tid*="team-card"] [dir="auto"]', '[data-tid*="team-card"] span', '[data-tid*="team-card"]', '[data-tid="class-name"]', '[data-test*="class-name"]', '[role="treeitem"][aria-level="1"] [dir="auto"]', '[role="treeitem"][aria-level="1"] span', '[class*="fui-TreeItem"] [dir="auto"]'];
  document.querySelectorAll(courseSelectors.join(',')).forEach((el) => {
    const txt = cleanLabel(el.getAttribute('title') || el.textContent);
    if (txt.length >= 3 && txt.length <= 95 && !ignoreRe.test(txt) && !/^\d+$/.test(txt) && !/^\d+\s*(unread|new|members|channels)/i.test(txt)) {
      courses.add(txt);
    }
  });
  if (activeCourse && activeCourse.length >= 3 && !ignoreRe.test(activeCourse)) courses.add(activeCourse);

  const seen = new Set();
  const postSelectors = ['[data-tid="channel-pane-message"]', '[data-tid="post-message-container"]', '[data-tid="chat-pane-message"]', '[data-tid*="channel-message"]', '[data-tid="message-body"]', '[role="listitem"][data-tid*="message"]', '[data-tid="control-message-renderer"]', '[data-tid*="assignment"]', '[data-test*="assignment"]', '[data-tid*="submission"]', '[class*="assignment-card"]', 'article'];
  const mainPane = document.querySelector('[data-tid="message-pane-list-viewport"]') || document.querySelector('[data-tid="channel-pane-viewport"]') || document.querySelector('[role="main"]') || document.body;
  const academicRe = /due|deadline|assign|hw|homework|project|report|lab|sheet|task|presentation|exam|quiz|midterm|final|submit|submission|upload|form|pdf|doc|ppt|xls|mp4|zip|points|grade|grades|marks|scores|results|turned in|handed in|lecture|\blec\b|slides|recording|video|section|\bsec\b|material|notes|summary|chapter|موعد|تسليم|واجب|تكليف|اسايمنت|أساينمنت|ريبورت|تقرير|بروجكت|مشروع|لاب|برزنتيشن|امتحان|كويز|ميدتيرم|فاينال|شيت|درجة|درجات|نتائج|نتيجة|تم التسليم|مطلوب|مرفق|لينك|رابط|نزل|محاضرة|محاضرات|سكشن|سلايدز|فيديو|ريكورد|تسجيل|ماتيريال|ملخص|ملف|شابتر/i;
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
    const postSelectorStr = postSelectors.join(',');
    mainPane.querySelectorAll(postSelectorStr).forEach((node) => {
      if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
      if (node.parentElement && node.parentElement.closest(postSelectorStr)) return;
      const text = (node.innerText || '').replace(/(?:\+|✓ في) مسار/g, '').trim();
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
        const fileNameReG = /([A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3 _().\-]{2,110}?\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|png|jpe?g|txt|java|py|cpp))(?![A-Za-z0-9])/gi;
        const linkEl = el.closest('a[href]') || el.querySelector('a[href]');
        const href = (linkEl && linkEl.href && linkEl.href.startsWith('https://') && linkEl.href !== location.href) ? linkEl.href : '';
        const sources = [el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent];
        for (const rawSrc of sources) {
          if (!rawSrc) continue;
          const cand = String(rawSrc).replace(/The message has (?:an|\d+) attachments?\.?\s*/gi, ' ');
          for (const fm of cand.matchAll(fileNameReG)) {
            const fname = cleanLabel(fm[1]);
            if (!fname || seenCardNames.has(fname.toLowerCase())) continue;
            seenCardNames.add(fname.toLowerCase());
            postLinkMeta.push({ url: href, name: fname.slice(0, 140) });
          }
        }
      });
      const postLinks = Array.from(new Set(postLinkMeta.map((m) => m.url).filter((u) => u && u !== location.href)));
      postLinks.forEach((l) => links.add(l));
      const postedAt = extractPostTimestamp(node);
      const authorContainer = node.closest('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid*="channel-message"], article, [role="listitem"]') || node;
      const authorCandidates = Array.from(authorContainer.querySelectorAll('[data-tid="message-author-name"], [data-tid*="author-name"], [data-tid*="sender-name"]'));
      const authorEl = authorCandidates.find((el) => !el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) || null;
      const author = cleanLabel(authorEl ? (authorEl.getAttribute('title') || authorEl.textContent) : '').slice(0, 120);
      const isAssignmentCard = Boolean(
        (node.matches && node.matches('[data-tid*="assignment"], [data-test*="assignment"], [class*="assignment-card"]'))
        || node.querySelector('[data-tid*="assignment-card"], [data-test*="assignment"]')
      );
      items.push({
        sourceName: activeCourse || '',
        courseGuess: activeCourse || '',
        author,
        isAssignmentCard,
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

  const navScopeSelectors = [
    '[data-tid="team-name-text"]',
    '[data-tid="team-name"]',
    '[data-tid*="team-name"]',
    '[data-tid*="team-card"] [dir="auto"]',
    '[data-tid*="team-card"] span',
    '[data-tid*="team-card"]',
    '[data-tid*="class-card"]',
    '[class*="fui-TreeItem"] [dir="auto"]',
    '[role="treeitem"][aria-level="1"] [dir="auto"]',
    '[role="treeitem"][aria-level="1"] span',
    '[data-tid="class-name"]',
    'nav [role="treeitem"] [dir="auto"]',
    'aside [role="treeitem"] [dir="auto"]',
  ];
  const stripEllipsis = (s) => norm(String(s || '').replace(/(\.\.\.|…)+$/g, ''));
  const cStop = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course']);
  const cToks = (s) => stripEllipsis(s).split(/[^a-z0-9\u0600-\u06ff]+/).filter((t) => t.length >= 3 && !cStop.has(t));
  const targetClean = stripEllipsis(targetCourseName);
  const targetToks = cToks(targetCourseName);
  const leafCandidates = Array.from(document.querySelectorAll(navScopeSelectors.join(',')));
  for (const el of leafCandidates) {
    if (!el) continue;
    const isCard = Boolean(el.matches && el.matches('[data-tid*="team-card"], [data-tid*="class-card"]'));
    if (!isCard && el.children.length > 3) continue;
    if (el.closest('[data-tid*="channel-header"], [data-tid="message-pane-list-viewport"], [role="main"] article')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const rawTxt = el.getAttribute('title') || el.getAttribute('aria-label') || el.textContent;
    const txt = stripEllipsis(rawTxt);
    if (!txt) continue;
    const elToks = cToks(rawTxt);
    const tokMatches = targetToks.length > 0 && elToks.length > 0 && (
      (targetToks.length === 1 && elToks.includes(targetToks[0]))
      || targetToks.filter((tk) => elToks.includes(tk)).length >= Math.min(2, targetToks.length)
    );
    const directMatch = txt === targetClean
      || (txt.includes(targetClean) && txt.length <= targetClean.length + 18)
      || (targetClean.includes(txt) && txt.length >= 5 && txt.length >= targetClean.length * 0.45);
    if (directMatch || (tokMatches && txt.length <= 120)) {
      const humanClick = (node) => {
        if (!node) return;
        node.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = node.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
        try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
        try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
        try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
        try { node.focus({ preventScroll: true }); } catch {}
        try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
        try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
        try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
      };
      const treeItem = el.closest('[role="treeitem"]');
      if (treeItem && treeItem.getAttribute('aria-level') === '1') {
        if (treeItem.getAttribute('aria-expanded') === 'true') {
          const gen = findGeneralChild(treeItem);
          if (gen) {
            humanClick(gen);
            return { clicked: true, openedChannel: true };
          }
          return { clicked: true, openedChannel: false, alreadyExpanded: true };
        }
        humanClick(treeItem);
        return { clicked: true, openedChannel: false, wasCollapsed: true };
      }
      const clickable = el.closest('[data-tid*="team-card"], [role="treeitem"], [role="listitem"], [role="button"], button, a') || el;
      humanClick(clickable);
      return { clicked: true, openedChannel: true };
    }
  }
  return { clicked: false };
}

function listAcademicChannelsForTeam(targetCourseName) {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  const academicChRe = /^(general|عامة|lectures?|محاضرات|المحاضرات|labs?|معامل|المعامل|اللابات|sections?|سكاشن|السكاشن|tutorials?|تمارين|sheets?|شيتات|الشيتات|assignments?|واجبات|الواجبات|materials?|ماتيريال|exams?|امتحانات|projects?|مشاريع|announcements?|إعلانات)/i;
  const allItems = Array.from(document.querySelectorAll('[role="treeitem"]'));
  let foundIdx = -1;
  for (let i = 0; i < allItems.length; i++) {
    const it = allItems[i];
    if (it.getAttribute('aria-level') !== '1') continue;
    const txt = norm(it.textContent);
    if (txt === target || (txt.includes(target) && txt.length <= target.length + 14) || (target.includes(txt) && txt.length >= 6)) {
      foundIdx = i;
      break;
    }
  }
  const rawNames = [];
  if (foundIdx >= 0) {
    for (let i = foundIdx + 1; i < allItems.length; i++) {
      const it = allItems[i];
      if (it.getAttribute('aria-level') === '1') break;
      const lbl = clean(it.textContent).replace(/\d+\s*(unread|new)$/i, '').trim();
      if (lbl && lbl.length <= 60) rawNames.push(lbl);
    }
  }
  const seen = new Set();
  const chosen = [];
  for (const ch of rawNames) {
    const low = ch.toLowerCase();
    if ((low === 'general' || low === 'عامة' || /^general\b/.test(low)) && !seen.has(low)) {
      seen.add(low);
      chosen.push(ch);
    }
  }
  for (const ch of rawNames) {
    if (chosen.length >= 5) break;
    const low = ch.toLowerCase();
    if (seen.has(low)) continue;
    if (academicChRe.test(ch)) {
      seen.add(low);
      chosen.push(ch);
    }
  }
  return chosen;
}

function clickChannelInTeam(targetCourseName, channelName) {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  const chan = norm(channelName);
  if (!target || !chan) return { clicked: false };
  const allItems = Array.from(document.querySelectorAll('[role="treeitem"]'));
  let foundIdx = -1;
  for (let i = 0; i < allItems.length; i++) {
    const it = allItems[i];
    if (it.getAttribute('aria-level') !== '1') continue;
    const txt = norm(it.textContent);
    if (txt === target || (txt.includes(target) && txt.length <= target.length + 14) || (target.includes(txt) && txt.length >= 6)) {
      foundIdx = i;
      break;
    }
  }
  if (foundIdx >= 0) {
    for (let i = foundIdx + 1; i < allItems.length; i++) {
      const it = allItems[i];
      if (it.getAttribute('aria-level') === '1') break;
      const txt = norm(it.textContent);
      if (txt === chan || txt.startsWith(chan)) {
        const humanClick = (node) => {
          if (!node) return;
          node.scrollIntoView({ block: 'center', behavior: 'instant' });
          const r = node.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
          try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
          try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
          try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
          try { node.focus({ preventScroll: true }); } catch {}
          try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
          try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
          try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
        };
        humanClick(it);
        return { clicked: true, channel: channelName };
      }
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
    '[data-tid*="team-header"] [title]',
    '[data-tid*="team-name-text"]',
    'nav h1', 'nav h2', 'aside h1', 'aside h2',
  ];
  for (const sel of sels) {
    const el = document.querySelector(sel);
    const t = clean(el ? (el.getAttribute('title') || el.textContent) : '');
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
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { switchedToPosts: false, skippedNonTeams: true };
  }
  const humanClick = (node) => {
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { node.focus({ preventScroll: true }); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
  };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = norm(targetCourseName);
  let foundTeam = false;
  for (const item of document.querySelectorAll('[role="treeitem"]')) {
    const txt = norm(item.textContent);
    if (!foundTeam && (txt === target || txt.includes(target))) { foundTeam = true; continue; }
    if (foundTeam) {
      if (txt === 'general' || txt === 'عامة' || item.getAttribute('aria-level') === '2') { humanClick(item); break; }
      if (item.getAttribute('aria-level') === '1') break;
    }
  }
  let hasChannelTabs = false;
  for (const tabEl of document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]')) {
    const txt = norm(tabEl.textContent || tabEl.getAttribute('aria-label') || '');
    if (txt === 'posts' || txt === 'المنشورات' || txt === 'shared' || txt === 'files' || txt === 'المشتركة' || txt === 'الملفات' || /^shared(?:\s|$)/.test(txt) || /^files(?:\s|$)/.test(txt)) {
      hasChannelTabs = true;
      if (txt === 'posts' || txt === 'المنشورات') {
        const rect = tabEl.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
        if (tabEl.getAttribute('aria-selected') !== 'true') { humanClick(tabEl); return { switchedToPosts: true }; }
      }
    }
  }
  if (!foundTeam && !hasChannelTabs) {
    for (const el of document.querySelectorAll('[role="treeitem"], nav a, nav button, aside a, aside button, [data-tid*="channel-list"] [role="button"], [data-tid*="channel-list"] a')) {
      if (el.closest('[data-automationid*="breadcrumb" i], [role="row"], [role="tablist"], [role="main"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const t = norm(el.textContent);
      if (t === 'general' || t === 'عامة') {
        humanClick(el);
        return { switchedToPosts: true, clickedGeneralFallback: true };
      }
    }
  }
  return { switchedToPosts: false };
}

function ensurePostsTabSelectedOnly() {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { switchedToPosts: false, skippedNonTeams: true };
  }
  const humanClick = (node) => {
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { node.focus({ preventScroll: true }); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
  };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const tabEl of document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]')) {
    const txt = norm(tabEl.textContent || tabEl.getAttribute('aria-label') || '');
    if (txt === 'posts' || txt === 'المنشورات' || /^posts(?:\s|$)/.test(txt)) {
      const rect = tabEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
      if (tabEl.getAttribute('aria-selected') !== 'true') { humanClick(tabEl); return { switchedToPosts: true }; }
    }
  }
  return { switchedToPosts: false };
}

function bounceTeamsSharedTab() {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { bouncedToPosts: false, skippedNonTeams: true };
  }
  const humanClick = (node) => {
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { node.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { node.focus({ preventScroll: true }); } catch {}
    try { node.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try { node.dispatchEvent(new MouseEvent('click', opts)); } catch { node.click(); }
  };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const tabEl of document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]')) {
    const txt = norm(tabEl.textContent || tabEl.getAttribute('aria-label') || '');
    if (txt === 'posts' || txt === 'المنشورات' || /^posts(?:\s|$)/.test(txt)) {
      const rect = tabEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
      humanClick(tabEl);
      return { bouncedToPosts: true };
    }
  }
  return { bouncedToPosts: false };
}

function isSharedTabSelectedOnly() {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { selected: false, skippedNonTeams: true };
  }
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const isSharedTabText = (raw) => {
    const t = norm(raw);
    if (!t || t.length > 36) return false;
    if (/\b(shared with|share|copy link|my files|all files|recent files|options|menu|more|actions|dropdown|settings)\b/i.test(t)) return false;
    return t === 'shared' || t === 'files' || t === 'المشتركة' || t === 'الملفات'
      || /^shared(?:\s|$)/i.test(t) || /^files(?:\s|$)/i.test(t);
  };
  const tabs = document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]');
  for (const el of tabs) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
    if (!isSharedTabText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '')) continue;
    const parentTab = el.closest('[role="tab"]');
    const isSelected = el.getAttribute('aria-selected') === 'true'
      || el.getAttribute('aria-current') === 'page'
      || Boolean(parentTab && parentTab.getAttribute('aria-selected') === 'true');
    if (isSelected) return { selected: true, foundTab: true };
  }
  return { selected: false };
}

function ensureSharedTabOpen(forceClick = false) {
  const host = String(location.hostname || '').toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(host)) {
    return { switched: false, skippedNonTeams: true };
  }
  const humanClick = (el, avoidChevron = false) => {
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const rect = el.getBoundingClientRect();
    const isRtl = (window.getComputedStyle && getComputedStyle(el).direction === 'rtl');
    const offset = Math.min(26, Math.max(8, rect.width * 0.32));
    const cx = avoidChevron
      ? (isRtl ? (rect.right - offset) : (rect.left + offset))
      : (rect.left + rect.width / 2);
    const cy = rect.top + rect.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
    try { el.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { el.focus({ preventScroll: true }); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try {
      el.dispatchEvent(new MouseEvent('click', opts));
    } catch {
      try { el.click(); } catch {}
    }
  };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const isSharedTabText = (raw) => {
    const t = norm(raw);
    if (!t || t.length > 36) return false;
    if (/\b(shared with|share|copy link|my files|all files|recent files|options|menu|more|actions|dropdown|settings)\b/i.test(t)) return false;
    return t === 'shared' || t === 'files' || t === 'المشتركة' || t === 'الملفات'
      || /^shared(?:\s|$)/i.test(t) || /^files(?:\s|$)/i.test(t);
  };
  const isPostsTabText = (raw) => {
    const t = norm(raw);
    return t === 'posts' || t === 'المنشورات' || /^posts(?:\s|$)/i.test(t);
  };
  const tablistHasPosts = (el) => {
    const list = el && el.closest ? el.closest('[role="tablist"]') : null;
    if (!list) return false;
    return Array.from(list.querySelectorAll('[role="tab"], button, a')).some((t) => isPostsTabText(t.textContent || t.getAttribute('aria-label') || ''));
  };

  let foundTab = null;
  let fromOverflowMenu = false;

  // Pass 1: Channel [role="tab"] elements near top of viewport, preferring tablist that contains Posts
  // Note: Teams v2 sets aria-haspopup="menu" on the Shared v [role="tab"] itself, so do NOT reject it here.
  const pass1 = Array.from(document.querySelectorAll('[role="tablist"] [role="tab"], [data-tid*="channel-header"] [role="tab"], [data-tid*="channel-tab"], [role="tab"]'));
  const pass1Matches = pass1.filter((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.top >= 260) return false;
    return isSharedTabText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '');
  });
  if (pass1Matches.length > 0) {
    foundTab = pass1Matches.find((el) => tablistHasPosts(el)) || pass1Matches[0];
  }

  // Pass 2: Header button/link fallback (excluding chevron-only menu buttons)
  if (!foundTab) {
    const pass2 = Array.from(document.querySelectorAll('[data-tid*="channel-header"] button, [data-tid*="channel-header"] a, header [role="tablist"] button, [role="tablist"] button'));
    const pass2Matches = pass2.filter((el) => {
      if (el.getAttribute('aria-haspopup') === 'menu') return false;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.top >= 260) return false;
      return isSharedTabText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '');
    });
    if (pass2Matches.length > 0) {
      foundTab = pass2Matches.find((el) => tablistHasPosts(el)) || pass2Matches[0];
    }
  }

  // Pass 3: Already-open overflow menu item
  if (!foundTab) {
    const pass3 = Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] button'));
    const pass3Match = pass3.find((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      return isSharedTabText(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '');
    });
    if (pass3Match) {
      foundTab = pass3Match;
      fromOverflowMenu = true;
    }
  }

  if (foundTab) {
    const parentTab = foundTab.closest('[role="tab"]');
    const isSelected = !fromOverflowMenu && (
      foundTab.getAttribute('aria-selected') === 'true'
      || foundTab.getAttribute('aria-current') === 'page'
      || Boolean(parentTab && parentTab.getAttribute('aria-selected') === 'true')
    );
    // NEVER click Shared when already selected — clicking again opens the "Shared v" dropdown menu!
    if (isSelected) {
      return { switched: false, alreadyOpen: true, selected: true, needsBounce: Boolean(forceClick), foundTab: true };
    }
    let target = foundTab;
    if (!fromOverflowMenu) {
      const innerCandidates = Array.from(foundTab.querySelectorAll('span, button')).filter((c) => {
        if (c.getAttribute && c.getAttribute('aria-haspopup') === 'menu') return false;
        const h = c.closest && c.closest('[aria-haspopup="menu"]');
        if (h && h !== foundTab) return false;
        if (c.querySelector && c.querySelector('svg')) return false;
        return isSharedTabText(c.textContent || '');
      });
      if (innerCandidates.length > 0) target = innerCandidates[innerCandidates.length - 1];
    }
    humanClick(target, !fromOverflowMenu);
    const selectedAfter = foundTab.getAttribute('aria-selected') === 'true'
      || foundTab.getAttribute('aria-current') === 'page'
      || Boolean(parentTab && parentTab.getAttribute('aria-selected') === 'true');
    return { switched: true, foundTab: true, selected: selectedAfter };
  }

  // Pass 4: Channel tablist overflow ("More" / "...") button
  const tablists = Array.from(document.querySelectorAll('[role="tablist"]'));
  for (const tl of tablists) {
    const rect = tl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.top >= 260) continue;
    const hasPosts = Array.from(tl.querySelectorAll('[role="tab"], button, a')).some((t) => isPostsTabText(t.textContent || t.getAttribute('aria-label') || ''));
    if (!hasPosts) continue;
    const moreBtn = Array.from(tl.querySelectorAll('button, [role="button"], [role="tab"]')).find((b) => {
      const br = b.getBoundingClientRect();
      if (br.width === 0 || br.height === 0 || br.top >= 260) return false;
      const lbl = norm((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '') + ' ' + (b.textContent || ''));
      const tid = String(b.getAttribute('data-tid') || '').toLowerCase();
      return tid.includes('overflow') || /\bmore\b|المزيد|^\.\.\.$|^…$/i.test(lbl);
    });
    if (moreBtn) {
      if (moreBtn.getAttribute('aria-expanded') === 'true') {
        return { switched: false, openedOverflow: true, foundTab: false };
      }
      humanClick(moreBtn, false);
      return { switched: false, openedOverflow: true, foundTab: false };
    }
  }

  // Pass 5: Single-team sidebar (teams.cloud.microsoft): course may open on Home page/Classwork where Shared tab is hidden until General is clicked
  for (const el of document.querySelectorAll('[role="treeitem"], nav a, nav button, aside a, aside button, [data-tid*="channel-list"] [role="button"], [data-tid*="channel-list"] a')) {
    if (el.closest('[data-automationid*="breadcrumb" i], [role="row"], [role="tablist"], [role="main"]')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const t = norm(el.textContent);
    if (t === 'general' || t === 'عامة') {
      humanClick(el, false);
      return { switched: false, switchedToGeneral: true, alreadyOpen: false, foundTab: false };
    }
  }
  return { switched: false, alreadyOpen: false, foundTab: false };
}

async function discoverTenantSpSitesAsync() {
  const host = String(location.hostname || '').toLowerCase();
  const isSp = /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(host);
  if (!isSp) return { isSp: false, origin: '', mainTenantOrigin: '', sites: [] };
  const mainTenantOrigin = location.origin.replace(/-my(\.sharepoint(?:-df)?\.com)$/i, '$1');
  const isMyHost = /-my\.sharepoint(?:-df)?\.com$/i.test(host);
  if (isMyHost) {
    return { isSp: true, isMyHost: true, origin: location.origin, mainTenantOrigin, sites: [] };
  }
  const isSpAuthRedirect = (resp) => {
    if (!resp || !resp.redirected) return false;
    try {
      const u = new URL(String(resp.url || ''));
      return u.protocol === 'https:' && /^(?:login\.microsoftonline\.(?:com|us|de)|login\.windows\.net|login\.microsoft\.com|login\.live\.com|sts\.windows\.net|login\.chinacloudapi\.cn)$/i.test(u.hostname);
    } catch {
      return false;
    }
  };
  try {
    const qUrl = location.origin + "/_api/search/query?querytext=" + encodeURIComponent("'contentclass:STS_Site'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=100";
    const resp = await fetch(qUrl, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
    if (resp.status === 401 || resp.status === 429 || isSpAuthRedirect(resp)) {
      return { isSp: true, isMyHost: false, circuitBroken: true, status: (resp.status === 401 || resp.status === 429) ? resp.status : 401, origin: location.origin, mainTenantOrigin, sites: [] };
    }
    if (!resp.ok) return { isSp: true, isMyHost: false, origin: location.origin, mainTenantOrigin, sites: [] };
    const data = await resp.json();
    const rows = (data && data.d && data.d.query && data.d.query.PrimaryQueryResult && data.d.query.PrimaryQueryResult.RelevantResults && data.d.query.PrimaryQueryResult.RelevantResults.Table && (data.d.query.PrimaryQueryResult.RelevantResults.Table.Rows.results || data.d.query.PrimaryQueryResult.RelevantResults.Table.Rows)) || [];
    const seen = new Set();
    const sites = [];
    for (const row of rows) {
      const cells = (row && row.Cells && (row.Cells.results || row.Cells)) || [];
      let title = '', path = '';
      for (const c of cells) {
        if (!c || !c.Key) continue;
        if (c.Key === 'Title') title = String(c.Value || '').trim();
        else if (c.Key === 'Path') path = String(c.Value || '').trim();
      }
      if (!path) continue;
      try {
        const u = new URL(path);
        if (u.protocol !== 'https:' || u.origin !== location.origin) continue;
        const decPath = decodeURIComponent(u.pathname).replace(/\/+$/, '');
        const m = decPath.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
        if (!m) continue;
        const sitePath = m[1];
        const siteUrl = u.origin + sitePath;
        const key = siteUrl.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        sites.push({ title, siteUrl, sitePath });
      } catch {}
    }
    return { isSp: true, isMyHost: false, origin: location.origin, mainTenantOrigin, sites };
  } catch {
    return { isSp: true, isMyHost: false, origin: location.origin, mainTenantOrigin, sites: [] };
  }
}

async function scanSharedFrameAsync(courseFallback, skipSiteUrls, allowUnseenFallback = false, otherCourseNames = [], restOnly = false, explicitSiteUrl = '') {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const safeDecode = (s) => { try { return decodeURIComponent(String(s || '')); } catch { return String(s || ''); } };
  const isSpHost = (h) => /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(String(h || ''));
  const isOneDriveHost = (h) => {
    const low = String(h || '').toLowerCase();
    return low === 'onedrive.cloud.microsoft' || low === 'onedrive.live.com';
  };
  const isSpUrl = (raw) => {
    try {
      const u = new URL(String(raw || ''));
      return u.protocol === 'https:' && isSpHost(u.hostname);
    } catch {
      return false;
    }
  };
  const host = location.hostname.toLowerCase();
  const isSp = isSpHost(host) || isOneDriveHost(host);
  if (isSp && typeof window !== 'undefined' && window.innerWidth === 0 && window.innerHeight === 0) {
    return { skippedHidden: true, usedRest: false, files: [], folders: [] };
  }
  const fileExtRe = /\.(pdf|docx?|pptx?|ppsx|xlsx?|csv|zip|rar|7z|tar|gz|bz2|mp4|mkv|mov|avi|webm|mp3|m4a|wav|png|jpe?g|webp|gif|bmp|heic|svg|txt|md|rtf|odt|ods|json|xml|sql|java|py|cpp|c|h|cs|ts|tsx|jsx|ipynb|html|js|m|mat|r|rmd|pbix|apk|exe|iso)$/i;
  const ignoreRowRe = /^(name|modified|modified by|file size|type|add column|all documents|in messages|in channels|add view|share|copy link|documents|microsoft teams|الاسم|تاريخ التعديل|تم التعديل بواسطة)$/i;
  const cleanBidi = (s) => String(s || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const ignoreCourseRe = /^(general|posts|shared|files|microsoft teams|all teams|teams|documents|activity|chat|عامة|الملفات|المشتركة)$/i;
  const junkFileRe = /^(~\$|\.|desktop\.ini$|thumbs\.db$)/i;
  const skipExtRe = /\.(tmp|url|lnk)$/i;
  const gradeHintRe = /(?:midterm|mid-term|quiz|marks|grades|scores|results|درجات|ميدتيرم|ميدترم|كويز)/i;

  const resolveSpSiteInfo = () => {
    const ctx = window._spPageContextInfo || {};
    let siteUrl = (ctx.webAbsoluteUrl && isSpUrl(ctx.webAbsoluteUrl)) ? String(ctx.webAbsoluteUrl).replace(/\/+$/, '') : '';
    let sitePath = siteUrl && ctx.webServerRelativeUrl ? safeDecode(ctx.webServerRelativeUrl).replace(/\/+$/, '') : '';
    if (siteUrl && !sitePath) {
      try {
        const spm = safeDecode(new URL(siteUrl).pathname).match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
        if (spm) sitePath = spm[1].replace(/\/+$/, '');
      } catch {}
    }
    let rootFolder = '';
    const webTitle = (ctx.webTitle && !ignoreCourseRe.test(clean(ctx.webTitle))) ? clean(ctx.webTitle) : '';

    const setSitePair = (url, path) => {
      if (siteUrl || !isSpUrl(url)) return;
      const cleanPath = safeDecode(path).replace(/\/+$/, '');
      if (!/^\/(?:sites|teams)\/[^/?#]+$/i.test(cleanPath)) return;
      siteUrl = String(url).replace(/\/+$/, '');
      sitePath = cleanPath;
    };

    const parseSpCandidate = (rawVal) => {
      const val = String(rawVal || '').trim();
      if (!val) return;
      try {
        if (/^https?:\/\//i.test(val)) {
          const u = new URL(val);
          if (u.protocol === 'https:' && isSpHost(u.hostname)) {
            const decPath = safeDecode(u.pathname);
            const mp = decPath.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
            if (mp) {
              setSitePair(u.origin + mp[1], mp[1]);
              if (!rootFolder && /^\/(?:sites|teams|personal)\//i.test(decPath) && /\/Shared Documents/i.test(decPath)) {
                rootFolder = decPath.replace(/\/+$/, '');
              }
            }
          }
          return;
        }
      } catch {}
      const decoded = safeDecode(val);
      const mp = decoded.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
      if (mp && isSpHost(location.hostname)) {
        setSitePair(location.origin + mp[1], mp[1]);
      }
      if (!rootFolder && /^\/(?:sites|teams|personal)\//i.test(decoded) && /\/Shared Documents/i.test(decoded)) {
        rootFolder = decoded.replace(/\/+$/, '');
      }
    };

    const mPath = safeDecode(location.pathname).match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
    if (mPath && isSpHost(location.hostname)) {
      setSitePair(location.origin + mPath[1], mPath[1]);
    }

    const qs = new URLSearchParams(location.search);
    for (const k of ['RootFolder', 'rootFolder', 'id', 'siteUrl', 'webUrl', 'listurl']) {
      const v = qs.get(k);
      if (!v) continue;
      if (k === 'RootFolder' || k === 'rootFolder' || k === 'id') {
        const dec = safeDecode(v).trim();
        if (!rootFolder && /^\/(?:sites|teams|personal)\//i.test(dec)) {
          rootFolder = dec.replace(/\/+$/, '');
        }
      }
      parseSpCandidate(v);
    }

    const skipUrlSet = new Set((Array.isArray(skipSiteUrls) ? skipSiteUrls : []).map((s) => String(s || '').toLowerCase().replace(/\/+$/, '')));
    const isSkippedSite = (u) => skipUrlSet.has(String(u || '').toLowerCase().replace(/\/+$/, ''));
    if (!siteUrl && typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      try {
        const resEntries = performance.getEntriesByType('resource') || [];
        const spResRe = /^(https:\/\/(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com)(\/(?:sites|teams)\/[^/?#]+)/i;
        let fallbackMatch = null;
        for (let i = resEntries.length - 1; i >= 0; i--) {
          const name = String((resEntries[i] && resEntries[i].name) || '');
          const mr = name.match(spResRe);
          if (!mr) continue;
          const candSite = mr[1] + mr[2];
          if (isSkippedSite(candSite)) continue;
          if (/\/_api\/|\/Shared(?:%20|\s)Documents/i.test(name)) {
            setSitePair(candSite, mr[2]);
            break;
          }
          if (!fallbackMatch) fallbackMatch = mr;
        }
        if (!siteUrl && fallbackMatch) {
          setSitePair(fallbackMatch[1] + fallbackMatch[2], fallbackMatch[2]);
        }
      } catch {}
    }

    if (!siteUrl) {
      const els = document.querySelectorAll('a[href*=".sharepoint.com/sites/"], a[href*=".sharepoint.com/teams/"], link[href*=".sharepoint.com/sites/"], link[href*=".sharepoint.com/teams/"]');
      for (const el of els) {
        const href = el.getAttribute('href') || '';
        const hm = href.match(/^(https:\/\/(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com\/(?:sites|teams)\/[^/?#]+)/i);
        if (hm && isSkippedSite(hm[1])) continue;
        parseSpCandidate(href);
        if (siteUrl) break;
      }
    }

    let origin = '';
    if (siteUrl && isSpUrl(siteUrl)) {
      try { origin = new URL(siteUrl).origin; } catch {}
    }
    if (!origin && isSpHost(location.hostname)) origin = location.origin;
    if (!rootFolder && sitePath) rootFolder = sitePath + '/Shared Documents/General';
    return { siteUrl, sitePath, origin, rootFolder, webTitle };
  };

  const stopWords = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course', 'shared', 'documents']);
  const sigTokens = (raw) => {
    const spaced = String(raw || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ');
    return new Set(spaced.split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t)));
  };
  const hasArabic = (s) => /[\u0600-\u06ff]/.test(String(s || ''));
  const hasLatin = (s) => /[a-zA-Z]/.test(String(s || ''));
  const courseMatchesStrict = (targetName, spTitle, spPath, isUnseenSite = false) => {
    if (!targetName) return true;
    const cleanPath = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '');
    const tSlug = String(targetName).toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    const pSlug = cleanPath.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    const wSlug = String(spTitle || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
    if (tSlug && ((pSlug && (tSlug.includes(pSlug) || pSlug.includes(tSlug))) || (wSlug && (tSlug.includes(wSlug) || wSlug.includes(tSlug))))) return true;
    const tToks = sigTokens(targetName);
    const sToks = new Set([...sigTokens(spTitle), ...sigTokens(cleanPath)]);
    if (!tToks.size || !sToks.size) return false;
    for (const tk of tToks) {
      if (sToks.has(tk)) return true;
      if (tk.length >= 4 && ((pSlug && pSlug.includes(tk)) || (wSlug && wSlug.includes(tk)))) return true;
    }
    if (isUnseenSite) {
      const ordered = String(targetName).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter((t) => t.length >= 2 && !stopWords.has(t));
      const acr = ordered.map((t) => t[0]).join('');
      if (acr.length >= 2 && ((pSlug && pSlug.includes(acr)) || sToks.has(acr) || (wSlug && wSlug.startsWith(acr)))) return true;
      const spCombined = String(spTitle || '') + ' ' + cleanPath;
      const isCrossScript = (hasArabic(targetName) && !hasArabic(spCombined) && hasLatin(spCombined))
        || (hasLatin(targetName) && !hasLatin(spCombined) && hasArabic(spCombined));
      if (isCrossScript) return true;
    }
    return false;
  };
  const courseMatchesSp = (targetName, spTitle, spPath, isUnseenSite = false, allowUnseen = false) => {
    if (!targetName) return true;
    if (courseMatchesStrict(targetName, spTitle, spPath, isUnseenSite)) return true;
    const cleanPath = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '');
    const tToks = sigTokens(targetName);
    const sToks = new Set([...sigTokens(spTitle), ...sigTokens(cleanPath)]);
    if (!tToks.size || !sToks.size) return true;
    if (isUnseenSite && allowUnseen) return true;
    return false;
  };

  const results = { usedRest: false, hasClassMaterialsRest: false, siteUrl: '', activeCourse: courseFallback || '', currentFolder: 'General', channelUrl: location.href, files: [], folders: [], discoveredFolders: [] };

  if (!isSp && !results.activeCourse) {
    const hdrSels = [
      '[data-tid="channel-header-team-name"]',
      '[data-tid="team-channel-header"] [dir="auto"]',
      '[data-tid="team-header-title"]',
      '[data-tid="channel-header-title"]',
      '[data-tid*="team-header"] [title]',
      '[data-tid*="team-name-text"]',
      'nav h1', 'nav h2', 'aside h1', 'aside h2',
      '[data-tid*="channel-header"] h1', '[data-tid*="channel-header"] h2',
    ];
    for (const sel of hdrSels) {
      const el = document.querySelector(sel);
      const t = clean(el ? (el.getAttribute('title') || el.textContent) : '');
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

  const spInfo = resolveSpSiteInfo();
  if (spInfo.siteUrl) results.siteUrl = spInfo.siteUrl;

  if (isSp && ((spInfo.siteUrl && isSpUrl(spInfo.siteUrl)) || (explicitSiteUrl && isSpUrl(explicitSiteUrl)))) {
    try {
      let sitePath = spInfo.sitePath;
      let siteUrl = spInfo.siteUrl;
      let webTitle = spInfo.webTitle;
      let rootFolder = spInfo.rootFolder || '';
      let usedExplicitSite = false;
      const skipList = Array.isArray(skipSiteUrls) ? skipSiteUrls.map((s) => String(s || '').toLowerCase()) : [];

      const isSpAuthRedirect = (resp) => {
        if (!resp || !resp.redirected) return false;
        try {
          const u = new URL(String(resp.url || ''));
          return u.protocol === 'https:' && /^(?:login\.microsoftonline\.(?:com|us|de)|login\.windows\.net|login\.microsoft\.com|login\.live\.com|sts\.windows\.net|login\.chinacloudapi\.cn)$/i.test(u.hostname);
        } catch {
          return false;
        }
      };
      const spFailStatus = (resp) => ((resp && (resp.status === 401 || resp.status === 429)) ? resp.status : 401);

      // Validate optional explicitSiteUrl (same-origin only)
      if (explicitSiteUrl) {
        try {
          const eu = new URL(String(explicitSiteUrl).trim());
          const ePathM = safeDecode(eu.pathname).match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
          const ePathClean = ePathM ? ePathM[1].replace(/\/+$/, '') : '';
          const eBadSeg = !ePathClean || ePathClean.includes('\\') || /[\x00-\x1f\x7f]/.test(ePathClean) || ePathClean.split('/').some((s) => s === '..' || s === '.');
          if (eu.protocol === 'https:' && eu.port === '' && isSpHost(eu.hostname) && eu.origin === location.origin && !eBadSeg) {
            sitePath = ePathClean;
            siteUrl = eu.origin + sitePath;
            results.siteUrl = siteUrl;
            rootFolder = sitePath + '/Shared Documents/General';
            webTitle = '';
            usedExplicitSite = true;
          }
        } catch {}
      }

      if (!webTitle && siteUrl) {
        try {
          const wResp = await fetch(siteUrl + '/_api/web?$select=Title', { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
          if (wResp.status === 401 || wResp.status === 429 || isSpAuthRedirect(wResp)) {
            return { circuitBroken: true, status: spFailStatus(wResp), siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
          }
          if (wResp.ok) {
            const wData = await wResp.json();
            const wt = clean((wData && wData.d && wData.d.Title) || '');
            if (wt && !ignoreCourseRe.test(wt)) webTitle = wt;
          }
        } catch {}
      }

      const isAlreadySeen = !usedExplicitSite && Boolean(siteUrl && skipList.includes(siteUrl.toLowerCase()));
      const matchesTargetStrict = usedExplicitSite || (courseFallback ? courseMatchesStrict(courseFallback, webTitle, sitePath, !isAlreadySeen) : true);
      const matchedOtherCourse = (!usedExplicitSite && courseFallback && !matchesTargetStrict && Array.isArray(otherCourseNames))
        ? (otherCourseNames.find((oc) => oc && oc.toLowerCase() !== courseFallback.toLowerCase() && courseMatchesStrict(oc, webTitle, sitePath, true)) || '')
        : '';
      const isMismatch = !usedExplicitSite && Boolean(courseFallback && (webTitle || sitePath) && !courseMatchesSp(courseFallback, webTitle, sitePath, !isAlreadySeen, Boolean(allowUnseenFallback)));

      // Inline same-origin stale-iframe rescue via SharePoint Search API
      if (!usedExplicitSite && courseFallback && !/-my\.sharepoint(?:-df)?\.com$/i.test(location.hostname) && (isAlreadySeen || matchedOtherCourse || isMismatch)) {
        const parseSearchRows = (data) => {
          const rows = (data && data.d && data.d.query && data.d.query.PrimaryQueryResult && data.d.query.PrimaryQueryResult.RelevantResults && data.d.query.PrimaryQueryResult.RelevantResults.Table && (data.d.query.PrimaryQueryResult.RelevantResults.Table.Rows.results || data.d.query.PrimaryQueryResult.RelevantResults.Table.Rows)) || [];
          const out = [], seenU = new Set();
          for (const row of rows) {
            const cells = (row && row.Cells && (row.Cells.results || row.Cells)) || [];
            let title = '', path = '';
            for (const c of cells) {
              if (!c || !c.Key) continue;
              if (c.Key === 'Title') title = String(c.Value || '').trim();
              else if (c.Key === 'Path') path = String(c.Value || '').trim();
            }
            if (!path) continue;
            try {
              const u = new URL(path);
              if (u.protocol !== 'https:' || u.origin !== location.origin) continue;
              const dec = safeDecode(u.pathname).replace(/\/+$/, '');
              const pm = dec.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
              if (!pm) continue;
              const sPath = pm[1];
              const sUrl = u.origin + sPath;
              if (seenU.has(sUrl.toLowerCase())) continue;
              seenU.add(sUrl.toLowerCase());
              out.push({ title, siteUrl: sUrl, sitePath: sPath });
            } catch {}
          }
          return out;
        };
        const pickSafeCandidate = (cands) => cands.find((cand) => {
          if (skipList.includes(cand.siteUrl.toLowerCase())) return false;
          if (!courseMatchesStrict(courseFallback, cand.title, cand.sitePath, false)) return false;
          const conflicts = Array.isArray(otherCourseNames) && otherCourseNames.some((oc) => oc && oc.toLowerCase() !== courseFallback.toLowerCase() && courseMatchesStrict(oc, cand.title, cand.sitePath, false));
          return !conflicts;
        }) || null;

        const isUnexpectedRedirect = (resp) => {
          if (!resp || !resp.redirected) return false;
          try { return new URL(String(resp.url || '')).origin !== location.origin; } catch { return true; }
        };
        let rescueSite = null;
        try {
          const q1 = location.origin + "/_api/search/query?querytext=" + encodeURIComponent("'contentclass:STS_Site'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=100";
          const r1 = await fetch(q1, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
          if (r1.status === 401 || r1.status === 429 || isSpAuthRedirect(r1)) {
            return { circuitBroken: true, status: spFailStatus(r1), siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
          }
          if (r1.ok && !isUnexpectedRedirect(r1)) rescueSite = pickSafeCandidate(parseSearchRows(await r1.json()));
          if (!rescueSite) {
            const kqlOps = /^(?:and|or|not|near|onear|words|xrank)$/i;
            const safeTokens = String(courseFallback || '').replace(/[^A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3 ]+/g, ' ').split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t.toLowerCase()) && !kqlOps.test(t)).slice(0, 4);
            if (safeTokens.length > 0) {
              const quoted = safeTokens.map((t) => '"' + t + '"').join(' ');
              const q2 = location.origin + "/_api/search/query?querytext=" + encodeURIComponent("'(contentclass:STS_Site OR contentclass:STS_Web) " + quoted + "'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=30";
              const r2 = await fetch(q2, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
              if (r2.status === 401 || r2.status === 429 || isSpAuthRedirect(r2)) {
                return { circuitBroken: true, status: spFailStatus(r2), siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
              }
              if (r2.ok && !isUnexpectedRedirect(r2)) rescueSite = pickSafeCandidate(parseSearchRows(await r2.json()));
            }
          }
        } catch {}

        if (rescueSite) {
          siteUrl = rescueSite.siteUrl;
          sitePath = rescueSite.sitePath;
          webTitle = rescueSite.title || courseFallback;
          rootFolder = sitePath + '/Shared Documents/General';
          results.siteUrl = siteUrl;
          results.resolvedViaTenantSearch = true;
          usedExplicitSite = true;
        }
      }

      if (!usedExplicitSite) {
        if (isAlreadySeen) {
          return { skippedStale: true, siteUrl, activeCourse: webTitle, usedRest: false, files: [], folders: [] };
        }
        if (matchedOtherCourse) {
          return {
            skippedStale: true,
            staleOtherCourse: matchedOtherCourse,
            mismatchInfo: { siteUrl, webTitle, sitePath, staleOtherCourse: matchedOtherCourse },
            siteUrl,
            activeCourse: webTitle,
            usedRest: false,
            files: [],
            folders: [],
          };
        }
        if (isMismatch) {
          return { skippedMismatch: true, mismatchInfo: { siteUrl, webTitle, sitePath }, siteUrl, activeCourse: webTitle, usedRest: false, files: [], folders: [] };
        }
      }
      if (!results.activeCourse && webTitle) results.activeCourse = webTitle;

      if (!rootFolder && sitePath) rootFolder = sitePath + '/Shared Documents/General';

      let libRoot = '';
      if (rootFolder) {
        const mLib = rootFolder.match(/^(.*?\/Shared Documents)(?:\/|$)/i);
        if (mLib) libRoot = mLib[1];
      }
      if (!libRoot && sitePath) libRoot = sitePath + '/Shared Documents';

      const collectedMeta = [];
      const seenPaths = new Set();
      const visitedFolders = new Set();
      const discoveredFolders = [];
      const seenDiscFolders = new Set();
      const recordDiscFolder = (segs, modAt = '', modBy = '') => {
        const cleanSegs = (segs || []).map((s) => cleanBidi(String(s || '').trim())).filter(Boolean);
        if (!cleanSegs.length) return;
        const fk = cleanSegs.join('/').toLowerCase();
        if (seenDiscFolders.has(fk)) return;
        seenDiscFolders.add(fk);
        discoveredFolders.push({
          folder: cleanSegs.join(' / '),
          folderPath: cleanSegs,
          modifiedAt: String(modAt || ''),
          modifiedBy: String(modBy || ''),
        });
      };
      const REST_MAX_DEPTH = 8;
      const REST_MAX_FOLDERS = 120;
      let restCircuitBroken = false;
      let restCircuitStatus = 0;

      const detectFileTypeLocal = (fname) => {
        const ext = (String(fname || '').split('?')[0].split('.').pop() || '').toLowerCase();
        if (ext === 'pdf') return 'pdf';
        if (['ppt', 'pptx', 'ppsx'].includes(ext)) return 'ppt';
        if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return 'word';
        if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'excel';
        if (['mp4', 'mkv', 'mov', 'avi', 'webm'].includes(ext)) return 'video';
        if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
        if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
        return 'other';
      };

      const isSafeSpRelPath = (rawP, confineBase) => {
        const p = String(rawP || '').replace(/\/+$/, '');
        if (!p || /[\x00-\x1f\x7f\\]/.test(p) || p.split('/').some((seg) => seg === '..' || seg === '.')) return false;
        const base = String(confineBase || '').toLowerCase().replace(/\/+$/, '');
        if (!base) return false;
        const pLow = p.toLowerCase();
        return pLow === base || pLow.startsWith(base + '/');
      };
      const fetchSpFolder = async (folderPath, labelPrefix, depth, confineRoot = '') => {
        if (!siteUrl || restCircuitBroken || visitedFolders.size >= REST_MAX_FOLDERS) return false;
        const effConfine = confineRoot || libRoot || sitePath;
        if (!isSafeSpRelPath(folderPath, effConfine)) return false;
        const fpKey = String(folderPath || '').toLowerCase().replace(/\/+$/, '');
        if (!fpKey || visitedFolders.has(fpKey)) return false;
        visitedFolders.add(fpKey);
        if (depth > 0) {
          await new Promise((r) => setTimeout(r, 800 + Math.floor(Math.random() * 700)));
        }

        const safeFolder = String(folderPath || '').replace(/'/g, "''");
        let resp = await fetch(
          siteUrl + "/_api/web/GetFolderByServerRelativePath(decodedurl='" + encodeURIComponent(safeFolder) + "')?$expand=Folders,Files,Files/ModifiedBy",
          { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' }
        );
        if (resp.status === 401 || resp.status === 429 || isSpAuthRedirect(resp)) {
          restCircuitBroken = true;
          restCircuitStatus = spFailStatus(resp);
          return false;
        }
        if (resp.status === 400 || resp.status === 404 || resp.status === 501) {
          resp = await fetch(
            siteUrl + "/_api/web/GetFolderByServerRelativeUrl('" + encodeURIComponent(safeFolder) + "')?$expand=Folders,Files,Files/ModifiedBy",
            { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' }
          );
          if (resp.status === 401 || resp.status === 429 || isSpAuthRedirect(resp)) {
            restCircuitBroken = true;
            restCircuitStatus = spFailStatus(resp);
            return false;
          }
        }
        if (!resp.ok) return false;
        const data = await resp.json();
        const d = data && data.d;
        if (!d) return false;

        const folderSegs = (labelPrefix || 'General').split('/').map((s) => s.trim()).filter(Boolean);
        const normLabel = folderSegs.join(' / ') || 'General';
        if (labelPrefix) {
          recordDiscFolder(folderSegs, d.TimeLastModified ? String(d.TimeLastModified).slice(0, 10) : '', '');
        }
        const spFiles = (d.Files && (d.Files.results || d.Files)) || [];
        for (const f of spFiles) {
          if (!f || !f.Name) continue;
          const rawFname = String(f.Name);
          const fname = cleanBidi(rawFname) || rawFname;
          if (junkFileRe.test(fname) || skipExtRe.test(fname)) continue;
          const rel = f.ServerRelativeUrl || '';
          if (rel && !isSafeSpRelPath(rel, effConfine)) continue;
          const relKey = rel.toLowerCase() || (normLabel + '|' + fname).toLowerCase();
          if (seenPaths.has(relKey)) continue;
          seenPaths.add(relKey);
          const safeRel = String(rel || '').replace(/'/g, "''");
          const restValueUrl = (siteUrl && rel)
            ? (siteUrl + "/_api/web/GetFileByServerRelativePath(decodedurl='" + encodeURIComponent(safeRel) + "')/$value")
            : '';
          const dlUrl = rel ? (siteUrl + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(rel)) : '';
          const viewUrl = rel ? ((spInfo.origin || location.origin) + rel) : location.href;
          collectedMeta.push({
            name: fname,
            fileType: detectFileTypeLocal(fname),
            folder: normLabel,
            folderPath: folderSegs,
            courseGuess: results.activeCourse || webTitle,
            serverRelativeUrl: rel,
            restValueUrl,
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
          if (restCircuitBroken || visitedFolders.size >= REST_MAX_FOLDERS) break;
          if (!sub || !sub.Name) continue;
          const sname = cleanBidi(String(sub.Name));
          if (!sname || sname === 'Forms' || sname.startsWith('_') || sname.startsWith('.')) continue;
          if (depth === 0 || (depth === 1 && /^general$/i.test(labelPrefix))) results.folders.push(sname);
          const basePrefix = labelPrefix ? labelPrefix : (/^(class materials|مواد الفئة)$/i.test(sname) ? 'General' : '');
          const nextLabel = basePrefix ? (basePrefix + ' / ' + sname) : sname;
          const subModAt = sub.TimeLastModified ? String(sub.TimeLastModified).slice(0, 10) : '';
          recordDiscFolder(nextLabel.split('/'), subModAt, '');
          if (depth < REST_MAX_DEPTH && sub.ServerRelativeUrl) {
            const confinePrefix = String(confineRoot || libRoot || sitePath || '').toLowerCase().replace(/\/+$/, '');
            const subRelLow = String(sub.ServerRelativeUrl || '').toLowerCase();
            if (confinePrefix && !subRelLow.startsWith(confinePrefix + '/')) continue;
            await fetchSpFolder(sub.ServerRelativeUrl, nextLabel, depth + 1, confineRoot || libRoot || sitePath);
          }
        }
        return true;
      };

      let ok = false;
      if (siteUrl && libRoot) {
        ok = await fetchSpFolder(libRoot, '', 0, libRoot);
      }
      if (!restCircuitBroken && (!ok || collectedMeta.length === 0) && siteUrl && rootFolder) {
        const okGen = await fetchSpFolder(rootFolder, 'General', 1, libRoot || sitePath);
        ok = ok || okGen;
      }

      // CRITICAL FIX (Teams for Education): Class Materials is a SEPARATE SharePoint Document Library!
      // Always discover & crawl it even when Shared Documents already returned files.
      let cmLibCrawled = false;
      if (!restCircuitBroken && siteUrl) {
        try {
          const listsResp = await fetch(
            siteUrl + "/_api/web/lists?$filter=" + encodeURIComponent("BaseTemplate eq 101 and Hidden eq false") + "&$select=Title,RootFolder/ServerRelativeUrl&$expand=RootFolder",
            { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' }
          );
          if (listsResp.status === 401 || listsResp.status === 429 || isSpAuthRedirect(listsResp)) {
            restCircuitBroken = true;
            restCircuitStatus = spFailStatus(listsResp);
          } else if (listsResp.ok) {
            const lData = await listsResp.json();
            const lArr = (lData && lData.d && (lData.d.results || lData.d)) || [];
            for (const lst of lArr) {
              if (restCircuitBroken || visitedFolders.size >= REST_MAX_FOLDERS) break;
              const lTitle = cleanBidi(String((lst && lst.Title) || ''));
              const lRoot = (lst && lst.RootFolder && lst.RootFolder.ServerRelativeUrl) ? String(lst.RootFolder.ServerRelativeUrl).replace(/\/+$/, '') : '';
              if (!lRoot) continue;
              const isSystemLib = /^(documents|shared documents|المستندات|site assets|style library|form templates|site pages|preservation hold library|drop off library|microfeed|content and structure reports)$/i.test(lTitle)
                || /\/(shared documents|siteassets|style library|formservertemplates|sitepages|preservationholdlibrary)$/i.test(lRoot);
              if (isSystemLib) continue;
              const isClassMaterials = /^(class materials|مواد الفئة)$/i.test(lTitle) || /\/class materials$/i.test(lRoot);
              if (!sitePath || !isSafeSpRelPath(lRoot, sitePath) || !lRoot.toLowerCase().startsWith(sitePath.toLowerCase() + '/')) continue;
              if (visitedFolders.has(lRoot.toLowerCase())) continue;
              await new Promise((r) => setTimeout(r, 600 + Math.floor(Math.random() * 400)));
              const targetLabel = isClassMaterials ? 'General / Class Materials' : ('General / ' + (lTitle || lRoot.split('/').pop()));
              const okCm = await fetchSpFolder(lRoot, targetLabel, 1, lRoot);
              if (okCm) {
                if (isClassMaterials) cmLibCrawled = true;
                ok = true;
              }
            }
          }
        } catch {}
      }
      if (!restCircuitBroken && siteUrl && sitePath && !cmLibCrawled) {
        const cmCandidates = [
          { path: sitePath + '/Class Materials', confine: sitePath + '/Class Materials' },
          { path: sitePath + '/Shared Documents/General/Class Materials', confine: libRoot || sitePath },
          { path: sitePath + '/Shared Documents/Class Materials', confine: libRoot || sitePath },
        ];
        for (const cand of cmCandidates) {
          if (restCircuitBroken || visitedFolders.size >= REST_MAX_FOLDERS) break;
          if (visitedFolders.has(cand.path.toLowerCase())) continue;
          const okCm = await fetchSpFolder(cand.path, 'General / Class Materials', 1, cand.confine);
          if (okCm) { cmLibCrawled = true; ok = true; break; }
        }
      }
      if (restCircuitBroken) {
        return { circuitBroken: true, status: restCircuitStatus || 401, siteUrl, activeCourse: results.activeCourse || webTitle, usedRest: false, files: [], folders: [] };
      }

      if (ok && (collectedMeta.length > 0 || results.folders.length > 0)) {
        const fetchBase64Preview = async (dlUrl) => {
          if (!isSpUrl(dlUrl) || restCircuitBroken) return null;
          try {
            const r = await fetch(dlUrl, { credentials: 'include' });
            if (r.status === 401 || r.status === 429 || isSpAuthRedirect(r)) {
              restCircuitBroken = true;
              restCircuitStatus = spFailStatus(r);
              return null;
            }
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
            const isImg = (ctype.startsWith('image/') && !ctype.includes('svg')) || /\.(png|jpe?g|webp|gif)$/i.test(String(dlUrl || '').split('?')[0]);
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
          .filter((fm) => fm.downloadUrl && isSpUrl(fm.downloadUrl) && /\.(pdf|png|jpe?g|webp)$/i.test(fm.name) && (fm.sizeBytes === 0 || fm.sizeBytes <= 4500000))
          .sort((a, b) => {
            const ga = gradeHintRe.test(a.name + ' ' + a.folder) ? 0 : 1;
            const gb = gradeHintRe.test(b.name + ' ' + b.folder) ? 0 : 1;
            if (ga !== gb) return ga - gb;
            return (a.sizeBytes || 9999999) - (b.sizeBytes || 9999999);
          });

        let totalPvBytes = 0;
        let pvCount = 0;
        for (const fm of pvCandidates) {
          if (restCircuitBroken || pvCount >= 15 || totalPvBytes >= 10000000) break;
          if (fm.sizeBytes > 0 && totalPvBytes + fm.sizeBytes > 10000000) continue;
          if (pvCount > 0) await new Promise((r) => setTimeout(r, 500 + Math.floor(Math.random() * 400)));
          const pv = await fetchBase64Preview(fm.downloadUrl);
          if (restCircuitBroken) {
            return { circuitBroken: true, status: restCircuitStatus || 401, siteUrl, activeCourse: results.activeCourse || webTitle, usedRest: false, files: [], folders: [] };
          }
          if (pv) {
            fm.previewBase64 = pv.b64;
            fm.previewMime = pv.mime;
            totalPvBytes += pv.size;
            pvCount++;
          }
        }

        results.files = collectedMeta;
        results.discoveredFolders = discoveredFolders;
        results.hasClassMaterialsRest = Boolean(
          cmLibCrawled
          || collectedMeta.some((f) => String(f.folder || '').toLowerCase().includes('class materials'))
          || discoveredFolders.some((d) => String(d.folder || '').toLowerCase().includes('class materials'))
        );
        results.usedRest = true;
        results.currentFolder = 'Shared Documents';
        return results;
      }
    } catch {}
  }

  if (restOnly) {
    return { skippedRestOnly: true, siteUrl: results.siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
  }
  if (courseFallback && results.activeCourse && !courseMatchesSp(courseFallback, results.activeCourse, '', true, Boolean(allowUnseenFallback))) {
    return { skippedMismatch: true, mismatchInfo: { siteUrl: results.siteUrl, webTitle: results.activeCourse, sitePath: '' }, siteUrl: results.siteUrl, activeCourse: results.activeCourse, usedRest: false, files: [], folders: [] };
  }
  const bcNodes = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [data-automationid*="breadcrumb" i] button, [class*="Breadcrumb"] button, [class*="breadcrumb"] a, nav[aria-label*="breadcrumb" i] button'));
  const bcParts = bcNodes.map((n) => clean(n.textContent)).filter((t) => t && t.length <= 60 && !/^(documents|المستندات)$/i.test(t));
  if (bcParts.length > 0) results.currentFolder = bcParts[bcParts.length - 1];
  results.breadcrumbPath = bcParts;
  results.folderItems = [];
  const detectFileTypeDom = (fname) => {
    const ext = (String(fname || '').split('?')[0].split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return 'pdf';
    if (['ppt', 'pptx', 'ppsx'].includes(ext)) return 'ppt';
    if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return 'word';
    if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'excel';
    if (['mp4', 'mkv', 'mov', 'avi', 'webm'].includes(ext)) return 'video';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
    return 'other';
  };

  const sitePathB = spInfo.sitePath || '';
  const siteUrlB = spInfo.siteUrl || '';
  const originB = spInfo.origin || '';
  const currentRelFolderB = spInfo.rootFolder || (sitePathB ? (sitePathB + '/Shared Documents/' + (results.currentFolder || 'General')) : '');

  const rowSelectorB = isSp
    ? '[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex], [role="grid"] [role="row"], [role="treegrid"] [role="row"], [data-testid="list-row"], [data-automationid="list-row"]'
    : '[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex]';
  const seenNames = new Set();
  const collectVisibleRows = () => {
    let added = 0;
    const rows = Array.from(document.querySelectorAll(rowSelectorB));
    for (const row of rows) {
      if (row.getAttribute('aria-rowindex') === '1' || row.querySelector('[role="columnheader"]')) continue;
      const nameEl = row.querySelector('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [data-automationid="field-LinkFilename"], [data-automationid*="LinkFilename" i], [data-automationid*="heroField" i]')
        || row.querySelector('[role="rowheader"] button, [role="rowheader"] a, [role="rowheader"] [title], [role="rowheader"]')
        || row.querySelector('[role="gridcell"] button, [role="gridcell"] a')
        || row.querySelector('button[title*="."], a[title*="."], span[title*="."]');
      const rawNameAttr = nameEl ? nameEl.getAttribute('title') : '';
      const rawNameText = nameEl ? nameEl.textContent : '';
      const titleChild = (nameEl && !rawNameAttr && !fileExtRe.test(clean(rawNameText))) ? nameEl.querySelector('[title]') : null;
      let name = cleanBidi(clean(rawNameAttr || (titleChild && titleChild.getAttribute('title')) || rawNameText));
      const cells = Array.from(row.querySelectorAll('[role="gridcell"], [data-automationid="DetailsRowCell"]')).filter((c) => !nameEl || !c.contains(nameEl)).map((c) => cleanBidi(clean(c.textContent))).filter(Boolean);
      if (!name && cells.length > 0) name = cells[0];
      if (!name || name.length < 2 || name.length > 140 || ignoreRowRe.test(name) || junkFileRe.test(name) || seenNames.has(name.toLowerCase())) continue;
      seenNames.add(name.toLowerCase());
      added++;

      const linkEl = row.querySelector('a[href^="https://"]');
      const rowUrl = linkEl ? linkEl.href : location.href;
      const otherCells = cells.filter((c) => c !== name);
      const hasFolderIcon = Boolean(row.querySelector('[data-icon-name*="Folder" i], [aria-label*="Folder" i], [data-automationid*="folder" i], svg[class*="folder" i], img[src*="folder" i]'));
      const hasFileIcon = Boolean(row.querySelector('[data-icon-name*="PDF" i], [data-icon-name*="Doc" i], [data-icon-name*="Video" i], [aria-label*=".pdf" i], [aria-label*="pdf" i], img[alt*="pdf" i], img[src*="pdf" i]'));
      const looksLikeFile = !hasFolderIcon && (fileExtRe.test(name) || hasFileIcon);
      const looksLikeFolder = hasFolderIcon || (!looksLikeFile && !name.includes('.') && name.length <= 60);

      if (looksLikeFile) {
        const isSafeDomName = Boolean(name && !/[/\\?#\x00-\x1f\x7f]/.test(name) && name !== '.' && name !== '..');
        const derivedRel = (currentRelFolderB && isSafeDomName) ? (currentRelFolderB.replace(/\/+$/, '') + '/' + name) : '';
        const safeRelB = derivedRel.replace(/'/g, "''");
        const restValueUrlB = (siteUrlB && derivedRel)
          ? (siteUrlB + "/_api/web/GetFileByServerRelativePath(decodedurl='" + encodeURIComponent(safeRelB) + "')/$value")
          : '';
        const dlUrlB = isSpUrl(rowUrl) && rowUrl !== location.href
          ? rowUrl
          : ((siteUrlB && derivedRel) ? (siteUrlB + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(derivedRel)) : '');
        const viewUrlB = (isSpUrl(rowUrl) && rowUrl !== location.href)
          ? rowUrl
          : (derivedRel && originB ? (originB + derivedRel) : location.href);
        results.files.push({
          name,
          fileType: detectFileTypeDom(name),
          folder: bcParts.length ? bcParts.join(' / ') : (results.currentFolder || 'General'),
          folderPath: bcParts.length ? [...bcParts] : [results.currentFolder || 'General'],
          courseGuess: results.activeCourse,
          serverRelativeUrl: derivedRel,
          restValueUrl: restValueUrlB,
          downloadUrl: dlUrlB,
          viewUrl: viewUrlB,
          modifiedAt: otherCells[0] || '',
          modifiedBy: otherCells[1] || '',
        });
      } else if (looksLikeFolder) {
        results.folders.push(name);
        results.folderItems.push({
          name,
          modifiedAt: otherCells[0] || '',
          modifiedBy: otherCells[1] || '',
        });
        if (bcParts.length > 0) {
          const fPath = [...bcParts, name];
          results.discoveredFolders.push({
            folder: fPath.join(' / '),
            folderPath: fPath,
            modifiedAt: otherCells[0] || '',
            modifiedBy: otherCells[1] || '',
          });
        }
      }
    }
    return added;
  };
  collectVisibleRows();
  let scrollHost = null;
  const gridEl = document.querySelector('[role="grid"], [role="treegrid"], [data-automationid="DetailsRow"]');
  let anc = gridEl ? gridEl.parentElement : null;
  while (anc && anc !== document.body) {
    if (anc.scrollHeight > anc.clientHeight + 60) { scrollHost = anc; break; }
    anc = anc.parentElement;
  }
  if (!scrollHost) {
    scrollHost = document.querySelector('.ms-ScrollablePane--contentContainer, [data-is-scrollable="true"]');
  }
  if (scrollHost && scrollHost.scrollHeight > scrollHost.clientHeight + 60) {
    let staleSteps = 0;
    const stepPx = Math.max(320, Math.floor(scrollHost.clientHeight * 0.8));
    for (let si = 0; si < 12; si++) {
      const prevTop = scrollHost.scrollTop;
      scrollHost.scrollTop = Math.min(scrollHost.scrollHeight, prevTop + stepPx);
      if (scrollHost.scrollTop === prevTop) break;
      await new Promise((r) => setTimeout(r, 220));
      const addedNow = collectVisibleRows();
      if (addedNow === 0) {
        staleSteps++;
        if (staleSteps >= 2) break;
      } else {
        staleSteps = 0;
      }
    }
    try { scrollHost.scrollTop = 0; } catch {}
  }
  results.rowSignature = [...results.folders, ...results.files.map((f) => f.name)].sort().join('|').slice(0, 600);
  return results;
}

function clickSharedFolderInFrame(folderName) {
  const norm = (s) => String(s || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const target = norm(folderName);
  const rows = document.querySelectorAll('[role="row"], [data-automationid="DetailsRow"], [data-testid="list-row"], [data-automationid="list-row"]');
  for (const row of rows) {
    if (row.getAttribute('aria-rowindex') === '1' || row.querySelector('[role="columnheader"]')) continue;
    if (row.closest('[role="tablist"], [role="tree"], nav, [data-automationid*="breadcrumb" i]')) continue;
    const candidates = row.querySelectorAll('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [data-automationid*="LinkFilename" i], [role="rowheader"] button, [role="rowheader"] a, [role="rowheader"] [title], [role="rowheader"], [role="gridcell"] button, [role="gridcell"] a');
    for (const el of candidates) {
      const txt = norm(el.getAttribute('title') || el.textContent);
      if (txt !== target) continue;
      const clickTarget = (el.matches('button, a') ? el : el.querySelector('button, a')) || el;
      const rect = clickTarget.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      clickTarget.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickTarget.click();
      if (!clickTarget.matches('button, a')) {
        try { clickTarget.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); } catch {}
      }
      return { clicked: true };
    }
  }
  return { clicked: false };
}

function goBackToGeneralSharedInFrame() {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  for (const el of document.querySelectorAll('[data-automationid="breadcrumb-item"], [data-automationid*="breadcrumb" i] button, [class*="Breadcrumb"] button, [class*="breadcrumb"] a, nav[aria-label*="breadcrumb" i] button, button, a')) {
    const txt = norm(el.textContent);
    if (txt === 'general' || txt === 'عامة' || txt === 'documents' || txt === 'المستندات') {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (el.closest('[role="tablist"], [role="tree"]')) continue;
      el.click();
      return { clicked: true };
    }
  }
  return { clicked: false };
}

function navigateBackFromSharedFolder(parentLabel, isLeavingRootReplacement = false) {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const targetParent = norm(parentLabel);
  const bcEls = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [data-automationid*="breadcrumb" i] button, [class*="Breadcrumb"] button, [class*="breadcrumb"] a, nav[aria-label*="breadcrumb" i] button, button[aria-label*="Documents" i]'));
  const elLabel = (el) => norm(el.textContent || el.getAttribute('aria-label') || '');
  const elAria = (el) => norm(el.getAttribute('aria-label') || '');
  if (targetParent) {
    for (const el of bcEls) {
      if (el.closest('[role="tablist"], [role="tree"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (elLabel(el) === targetParent || elAria(el) === targetParent || (targetParent === 'documents' && (elLabel(el) === 'المستندات' || elAria(el).includes('documents')))) {
        el.click();
        return { navigated: true, method: 'breadcrumb' };
      }
    }
  }
  if (isLeavingRootReplacement) {
    for (const el of bcEls) {
      if (el.closest('[role="tablist"], [role="tree"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const t = elLabel(el);
      const isRootDoc = t === 'documents' || t === 'المستندات';
      const isGeneral = t === 'general' || t === 'عامة';
      if (isRootDoc || (targetParent !== 'documents' && isGeneral)) {
        el.click();
        return { navigated: true, method: 'root_breadcrumb' };
      }
    }
  }
  const h = location.hostname.toLowerCase();
  const isSp = /^(?:[a-z0-9-]+\.)*sharepoint(?:-df)?\.com$/i.test(h) || h === 'onedrive.cloud.microsoft' || h === 'onedrive.live.com';
  if (isSp && history.length > 1) {
    try {
      history.back();
      return { navigated: true, method: 'history_back' };
    } catch {}
  }
  return { navigated: false, method: 'none' };
}
