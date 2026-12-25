// Masar Hybrid WhatsApp Web Mirror Scraper & One-Click Group Sync v4.3
// Captures loaded & virtual-scrolled WhatsApp messages accurately as-is (sender, color, timestamps,
// date dividers, quoted replies, attachments) with deterministic deduplication and zero CORS fetches.

function waStableHash(str) {
  const s = String(str || '');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
}

function waNormPart(v, maxLen = 160) {
  return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, maxLen);
}

function waBuildDedupKey(groupName, sender, timestamp, textSnippet) {
  return 'msg:' + waStableHash([
    'whatsapp',
    waNormPart(groupName || 'whatsapp', 120),
    waNormPart(sender || '', 80),
    waNormPart(timestamp || '', 40),
    waNormPart(textSnippet || '', 140),
  ].join('|'));
}

function toWaAsciiDigits(s) {
  return String(s || '').replace(/[٠-٩۰-۹]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    return ch;
  });
}

function parseWaPreMetaTimestamp(preMeta, visibleTimeText, currentDateDivider) {
  const raw = toWaAsciiDigits(preMeta).trim();
  const mBracket = raw.match(/^\[([^\]]+)\]/);
  if (mBracket) {
    const inner = mBracket[1].trim();
    const parts = inner.split(/[,،]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      let timeStr = '';
      let dateStr = '';
      for (const p of parts) {
        if (/\d{1,2}:\d{2}/.test(p)) timeStr = p;
        else if (/\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4}/.test(p)) dateStr = p;
      }
      if (dateStr && timeStr) {
        const dParts = dateStr.split(/[\/.\-]/).map((n) => parseInt(n, 10));
        if (dParts.length === 3 && dParts.every((n) => !Number.isNaN(n))) {
          let year = dParts[2] < 100 ? (2000 + dParts[2]) : dParts[2];
          let month = dParts[1];
          let day = dParts[0];
          if (dParts[0] > 1900) { year = dParts[0]; month = dParts[1]; day = dParts[2]; }
          else if (dParts[0] > 12) { day = dParts[0]; month = dParts[1]; }
          else if (dParts[1] > 12) { month = dParts[0]; day = dParts[1]; }
          else if (/\b(?:am|pm)\b/i.test(timeStr)) { month = dParts[0]; day = dParts[1]; }
          const tMatch = timeStr.match(/(\d{1,2}):(\d{2})\s*(am|pm|ص|م)?/i);
          if (tMatch) {
            let hh = parseInt(tMatch[1], 10);
            const mm = parseInt(tMatch[2], 10);
            const ampm = String(tMatch[3] || '').toLowerCase();
            if ((ampm === 'pm' || ampm === 'م') && hh < 12) hh += 12;
            if ((ampm === 'am' || ampm === 'ص') && hh === 12) hh = 0;
            const dt = new Date(year, month - 1, day, hh, mm, 0);
            if (!Number.isNaN(dt.getTime())) return dt.toISOString();
          }
        }
      }
    }
  }
  const divLow = String(currentDateDivider || '').trim().toLowerCase();
  if (divLow === 'today' || divLow === 'اليوم') {
    const vt = toWaAsciiDigits(visibleTimeText).trim();
    const vtMatch = vt.match(/^(\d{1,2}):(\d{2})\s*(am|pm|ص|م)?$/i);
    if (vtMatch) {
      const now = new Date();
      let hh = parseInt(vtMatch[1], 10);
      const mm = parseInt(vtMatch[2], 10);
      const ampm = String(vtMatch[3] || '').toLowerCase();
      if ((ampm === 'pm' || ampm === 'م') && hh < 12) hh += 12;
      if ((ampm === 'am' || ampm === 'ص') && hh === 12) hh = 0;
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
      if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    }
  }
  return '';
}

function sanitizeWaCssColor(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(?:#[0-9a-fA-F]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0|1|0?\.\d+)\s*\))$/.test(s)) {
    const low = s.toLowerCase().replace(/\s+/g, '');
    if (low === 'rgb(255,255,255)' || low === 'rgb(0,0,0)' || low === 'rgba(0,0,0,0)' || low === '#fff' || low === '#ffffff' || low === '#000' || low === '#000000') {
      return '';
    }
    return s;
  }
  return '';
}

function extractWaSenderColor(node) {
  try {
    const cand = node.querySelector('[data-testid="author"], span[dir="auto"][role="button"], [role="button"] span[dir="auto"]');
    if (!cand) return '';
    const styleColor = sanitizeWaCssColor(cand.style && cand.style.color);
    if (styleColor) return styleColor;
    const comp = window.getComputedStyle(cand);
    return sanitizeWaCssColor(comp && comp.color);
  } catch {
    return '';
  }
}

function getActiveWaGroupMeta() {
  const mainHdr = document.querySelector('#main header') || document.querySelector('header');
  if (!mainHdr) return { activeGroup: '', groupSubtitle: '', membersCount: 0 };
  const headerEl = mainHdr.querySelector('span[title], [dir="auto"]');
  const activeGroup = String(headerEl ? (headerEl.getAttribute('title') || headerEl.textContent) : '').trim();
  const headerSpans = Array.from(mainHdr.querySelectorAll('span[title], [dir="auto"]'));
  const rawWaSub = headerSpans.length > 1 ? String(headerSpans[1].getAttribute('title') || headerSpans[1].textContent || '').trim() : '';
  const membersMatch = rawWaSub.match(/(\d{1,5})\s*(?:members?|participants?|عضو|أعضاء|مشارك)/i);
  const membersCount = membersMatch ? Math.min(100000, parseInt(membersMatch[1], 10)) : (rawWaSub.includes(',') ? rawWaSub.split(',').length : 0);
  const groupSubtitle = membersCount > 0 ? (membersCount + ' عضو') : (rawWaSub.length <= 60 ? rawWaSub : '');
  return { activeGroup, groupSubtitle, membersCount };
}

async function waBlobToB64(blobUrl) {
  try {
    const bu = String(blobUrl || '');
    if (!bu.startsWith('blob:') || !bu.startsWith('blob:https://web.whatsapp.com/')) return null;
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

function findWaMessageScroller() {
  const direct = [
    document.querySelector('#main [data-tab="8"]'),
    document.querySelector('#main [role="application"]'),
  ].filter(Boolean);
  for (const el of direct) {
    if (el.scrollHeight > el.clientHeight + 40) return el;
  }
  const firstMsg = document.querySelector('#main [data-testid="msg-container"], #main .message-in, #main .message-out');
  let cur = firstMsg ? firstMsg.parentElement : null;
  while (cur && cur !== document.body) {
    try {
      const st = window.getComputedStyle(cur);
      if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 40) return cur;
    } catch {}
    cur = cur.parentElement;
  }
  return null;
}

function waitWaDomSettle(root, quietMs = 500, maxMs = 1300) {
  return new Promise((resolve) => {
    let done = false;
    let qTimer = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (qTimer) clearTimeout(qTimer);
      try { obs.disconnect(); } catch {}
      resolve();
    };
    const obs = new MutationObserver(() => {
      if (qTimer) clearTimeout(qTimer);
      qTimer = setTimeout(finish, quietMs);
    });
    try { obs.observe(root || document.body, { childList: true, subtree: true }); } catch {}
    qTimer = setTimeout(finish, quietMs);
    setTimeout(finish, maxMs);
  });
}

const WA_DATE_DIVIDER_RE = /^(today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|اليوم|أمس|امس|الأحد|الاحد|الإثنين|الاثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة|السبت|\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}|\d{1,2}\s+[A-Za-z\u0600-\u06FF]{3,12}(?:\s+\d{4})?)$/i;

function isWaDateDividerNode(el) {
  if (!el || el.querySelector('[data-testid="msg-container"], .message-in, .message-out, [data-pre-plain-text]')) return '';
  const txt = String(el.innerText || '').replace(/\s+/g, ' ').trim();
  if (!txt || txt.length > 36) return '';
  if (WA_DATE_DIVIDER_RE.test(txt)) return txt;
  return '';
}

function extractVisibleWaSnapshot(activeGroup, includeMediaBlobs = false) {
  const mainEl = document.querySelector('#main');
  if (!mainEl || !activeGroup) return [];
  const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|png|jpe?g|mp4|mkv|mp3|wav))/i;
  const rows = Array.from(mainEl.querySelectorAll('[role="row"], [data-testid="msg-container"], .message-in, .message-out'));
  const processedMsgEls = new Set();
  let currentDateDivider = '';
  let lastInSender = '';
  let lastInColor = '';
  const results = [];

  for (const row of rows) {
    const maybeDiv = isWaDateDividerNode(row);
    if (maybeDiv) {
      currentDateDivider = maybeDiv;
      continue;
    }
    const node = row.matches('[data-testid="msg-container"], .message-in, .message-out')
      ? row
      : row.querySelector('[data-testid="msg-container"], .message-in, .message-out');
    if (!node || processedMsgEls.has(node)) continue;
    processedMsgEls.add(node);

    const textEl = node.querySelector('.selectable-text, [data-testid="msg-text"], [data-testid="media-caption"]');
    const rawBody = String(textEl ? textEl.innerText : node.innerText || '').replace(/\s*\+\s*(?:مسار|كتالوج|في الكتالوج)\s*/g, '').trim();
    const docEl = node.querySelector('[data-testid="document-thumb"], [title*=".pdf" i], [title*=".doc" i], [title*=".xls" i], [title*=".ppt" i], [title*=".zip" i]');
    const imgEl = node.querySelector('img[src^="blob:"]');
    const vidEl = node.querySelector('video, [data-testid="video-pip"], [data-icon="media-play"]');
    const audEl = node.querySelector('audio, [data-testid="audio-play"], [data-icon="audio-play"]');

    const preMetaEl = node.querySelector('[data-pre-plain-text]');
    const preMeta = preMetaEl ? String(preMetaEl.getAttribute('data-pre-plain-text') || '').trim() : '';
    const isOut = node.classList.contains('message-out') || Boolean(node.closest('.message-out'));
    const dblEl = node.querySelector('[data-testid="msg-dblcheck"], [data-icon="msg-dblcheck"]');
    const sglEl = node.querySelector('[data-testid="msg-check"], [data-icon="msg-check"]');
    const msgStatus = isOut
      ? (dblEl ? (/53bdeb|blue|read|قراءة/i.test(String(dblEl.getAttribute('aria-label') || '') + String(dblEl.style?.color || '')) ? 'read' : 'delivered') : (sglEl ? 'sent' : 'delivered'))
      : '';

    const authorEl = node.querySelector('[data-testid="author"], span[dir="auto"][role="button"]');
    const senderMatch = preMeta.match(/\]\s*([^:\]]{1,80}):\s*$/);
    let msgSender = String(senderMatch ? senderMatch[1] : (authorEl ? authorEl.textContent : '')).trim();
    let msgColor = extractWaSenderColor(node);
    if (!isOut) {
      if (msgSender) {
        lastInSender = msgSender;
        if (msgColor) lastInColor = msgColor;
      } else if (lastInSender) {
        msgSender = lastInSender;
        if (!msgColor && lastInColor) msgColor = lastInColor;
      }
    } else {
      msgSender = 'أنت';
      msgColor = '';
    }

    const timeMetaEl = node.querySelector('[data-testid="msg-meta"] span, [data-testid="msg-meta"]');
    const visibleTime = timeMetaEl ? String(timeMetaEl.innerText || '').trim().split('\n')[0].trim() : '';
    const isoTs = parseWaPreMetaTimestamp(preMeta, visibleTime, currentDateDivider);

    const quoteEl = node.querySelector('[data-testid="quoted-message"]');
    const quotedSender = quoteEl ? String(quoteEl.querySelector('[data-testid="author"], span[dir="auto"]')?.textContent || '').trim().slice(0, 80) : '';
    let quotedText = quoteEl ? String(quoteEl.innerText || '').trim() : '';
    if (quotedSender && quotedText.startsWith(quotedSender)) {
      quotedText = quotedText.slice(quotedSender.length).trim();
    }
    quotedText = quotedText.slice(0, 300);

    const msgId = String(node.getAttribute('data-id') || node.closest('[data-id]')?.getAttribute('data-id') || '').slice(0, 120);

    const attachments = [];
    const seenAtt = new Set();
    let docName = '';
    if (docEl) {
      const cand = [docEl.getAttribute('title'), docEl.getAttribute('aria-label'), node.innerText].filter(Boolean).join(' ');
      const dm = cand.match(fileNameRe);
      docName = dm ? dm[1].trim() : 'ملف مرفق';
      const isPdf = /\.pdf$/i.test(docName);
      if (!seenAtt.has(docName.toLowerCase())) {
        seenAtt.add(docName.toLowerCase());
        attachments.push({ name: docName.slice(0, 140), url: '', kind: isPdf ? 'pdf' : 'document' });
      }
    }
    if (imgEl && !seenAtt.has('__img')) {
      seenAtt.add('__img');
      attachments.push({ name: 'صورة مرفقة', url: '', kind: 'image' });
    }
    if (vidEl && !seenAtt.has('__vid')) {
      seenAtt.add('__vid');
      attachments.push({ name: 'فيديو مرفق', url: '', kind: 'video' });
    }
    if (audEl && !seenAtt.has('__aud')) {
      seenAtt.add('__aud');
      attachments.push({ name: 'رسالة صوتية', url: '', kind: 'audio' });
    }
    const links = [];
    node.querySelectorAll('a[href]').forEach((a) => {
      const href = String(a.href || '').trim();
      if (!href.startsWith('https://')) return;
      links.push(href);
      if (!seenAtt.has(href)) {
        seenAtt.add(href);
        const lbl = String(a.getAttribute('title') || a.textContent || href).replace(/\s+/g, ' ').trim().slice(0, 120);
        attachments.push({ name: lbl || href, url: href, kind: 'link' });
      }
    });

    const displayBody = rawBody || (docName ? ('ملف مرفق: ' + docName) : (imgEl ? 'صورة مرفقة' : (vidEl ? 'فيديو مرفق' : (audEl ? 'رسالة صوتية' : ''))));
    if (!displayBody && !attachments.length) continue;

    const dedupKey = waBuildDedupKey(activeGroup, msgSender, isoTs || preMeta || visibleTime, displayBody.slice(0, 140));
    const uniqueMapKey = msgId ? ('wa:' + msgId) : dedupKey;

    results.push({
      uniqueMapKey,
      dedupKey,
      externalMessageId: msgId ? ('wa:' + msgId) : '',
      direction: isOut ? 'out' : 'in',
      status: msgStatus,
      sender: msgSender,
      senderColor: msgColor,
      preMeta,
      timestamp: isoTs,
      dateDivider: currentDateDivider,
      text: displayBody.slice(0, 2500),
      quotedSender,
      quotedText,
      attachments: attachments.slice(0, 8),
      links: Array.from(new Set(links)).slice(0, 6),
      docName,
      blobDocHref: includeMediaBlobs ? (node.querySelector('a[href^="blob:"]')?.href || '') : '',
      blobImgSrc: includeMediaBlobs && imgEl ? String(imgEl.src || '') : '',
    });
  }
  return results;
}

async function captureFullWhatsAppGroupChat({ scrollUp = false, maxScrollSteps = 6, includeMediaBlobs = true, onProgress } = {}) {
  const meta = getActiveWaGroupMeta();
  if (!meta.activeGroup) {
    return { ok: false, error: 'افتح جروب واتساب أولاً ثم أعد المحاولة.' };
  }

  const orderedEntries = [];
  const byKey = new Map();

  const mergePass = (batch, prepend = false) => {
    const newlyFound = [];
    for (const entry of batch) {
      if (byKey.has(entry.uniqueMapKey)) {
        const prev = byKey.get(entry.uniqueMapKey);
        if (!prev.dateDivider && entry.dateDivider) prev.dateDivider = entry.dateDivider;
        if (!prev.senderColor && entry.senderColor) prev.senderColor = entry.senderColor;
        continue;
      }
      byKey.set(entry.uniqueMapKey, entry);
      newlyFound.push(entry);
    }
    if (newlyFound.length) {
      if (prepend) orderedEntries.unshift(...newlyFound);
      else orderedEntries.push(...newlyFound);
    }
    return newlyFound.length;
  };

  mergePass(extractVisibleWaSnapshot(meta.activeGroup, includeMediaBlobs), false);

  if (scrollUp) {
    const scroller = findWaMessageScroller();
    if (scroller && scroller.scrollHeight > scroller.clientHeight + 60) {
      const origTop = scroller.scrollTop;
      const stepPx = Math.max(320, Math.round(scroller.clientHeight * 0.8));
      let stableSteps = 0;
      let prevCount = orderedEntries.length;
      const steps = Math.max(1, Math.min(12, Number(maxScrollSteps) || 6));

      for (let i = 0; i < steps; i++) {
        if (typeof onProgress === 'function') {
          onProgress('مراجعة الرسائل الأقدم (' + (i + 1) + '/' + steps + ') · ' + orderedEntries.length + ' رسالة...');
        }
        const nextTop = Math.max(0, scroller.scrollTop - stepPx);
        const moved = Math.abs(scroller.scrollTop - nextTop) >= 12;
        if (!moved) break;
        try { scroller.scrollTo({ top: nextTop, behavior: 'smooth' }); } catch { scroller.scrollTop = nextTop; }
        await waitWaDomSettle(scroller, 520, 1300);
        mergePass(extractVisibleWaSnapshot(meta.activeGroup, false), true);
        if (orderedEntries.length === prevCount) {
          stableSteps++;
          if (stableSteps >= 2) break;
        } else {
          stableSteps = 0;
        }
        prevCount = orderedEntries.length;
        if (scroller.scrollTop <= 5) break;
      }
      try { scroller.scrollTo({ top: origTop, behavior: 'instant' }); } catch { scroller.scrollTop = origTop; }
    }
  }

  const chatMessages = [];
  const items = [];
  let mediaLeft = includeMediaBlobs ? 4 : 0;

  for (const m of orderedEntries.slice(-200)) {
    chatMessages.push({
      dedupKey: m.dedupKey,
      externalMessageId: m.externalMessageId,
      direction: m.direction,
      status: m.status,
      sender: m.sender,
      senderColor: m.senderColor,
      preMeta: m.preMeta,
      timestamp: m.timestamp,
      dateDivider: m.dateDivider,
      text: m.text,
      quotedSender: m.quotedSender,
      quotedText: m.quotedText,
      attachments: m.attachments,
    });

    if (m.text.length < 8 && !m.attachments.length) continue;

    const mediaFiles = [];
    if (includeMediaBlobs && mediaLeft > 0 && m.docName && m.blobDocHref) {
      mediaLeft--;
      const pv = await waBlobToB64(m.blobDocHref);
      if (pv) mediaFiles.push({ name: m.docName, base64Data: pv.b64, mimeType: pv.mime });
    } else if (includeMediaBlobs && mediaLeft > 0 && m.blobImgSrc) {
      mediaLeft--;
      const pv = await waBlobToB64(m.blobImgSrc);
      if (pv) {
        const ext = pv.mime.includes('png') ? '.png' : '.jpg';
        const shortTitle = (m.text.split('\n')[0] || 'صورة واتساب').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 48) || 'صورة واتساب';
        mediaFiles.push({ name: shortTitle + ext, base64Data: pv.b64, mimeType: pv.mime });
      }
    }

    items.push({
      dedupKey: m.dedupKey,
      externalMessageId: m.externalMessageId,
      sourceName: meta.activeGroup,
      courseGuess: meta.activeGroup,
      sender: m.sender,
      timestamp: m.timestamp,
      rawText: (m.preMeta ? '[Posted: ' + m.preMeta + '] ' + m.text : m.text).slice(0, 2500),
      attachmentUrls: m.links,
      attachments: m.attachments,
      mediaFiles,
    });
  }

  return {
    ok: true,
    activeGroup: meta.activeGroup,
    groupSubtitle: meta.groupSubtitle,
    membersCount: meta.membersCount,
    totalScanned: chatMessages.length,
    chatMessages,
    items,
  };
}

function sendManualWaGroupSync(scrollUp = false, onProgress = null) {
  return new Promise(async (resolve) => {
    try {
      const captured = await captureFullWhatsAppGroupChat({ scrollUp, maxScrollSteps: 6, includeMediaBlobs: true, onProgress });
      if (!captured.ok) {
        resolve(captured);
        return;
      }
      if (!captured.chatMessages.length) {
        resolve({ ok: false, error: 'لم تُرصد رسائل في الجروب المفتوح حالياً.' });
        return;
      }
      if (typeof onProgress === 'function') {
        onProgress('إرسال ' + captured.chatMessages.length + ' رسالة إلى مسار...');
      }
      safeWaSend({
        type: 'MASAR_PUSH_SYNC',
        sourceType: 'whatsapp',
        manualGroupSync: true,
        sourceName: captured.activeGroup,
        activeCourse: captured.activeGroup,
        confirmedCoursesOnly: true,
        courses: [],
        items: captured.items,
        chatMessages: captured.chatMessages,
        groupSubtitle: captured.groupSubtitle,
        membersCount: captured.membersCount,
        force: false,
      }, (resp) => {
        if (!resp || !resp.ok) {
          resolve({ ok: false, error: (resp && resp.error) || 'تعذر الاتصال بمسار — تأكد من تشغيل التطبيق.' });
          return;
        }
        if (resp.skipped) {
          resolve({ ok: false, error: 'تم تخطي الجروب — أضف اسم الجروب في إعدادات الإضافة أو أعد المحاولة.' });
          return;
        }
        resolve({
          ok: true,
          groupName: captured.activeGroup,
          totalScanned: captured.totalScanned,
          chatAddedCount: Number(resp.chatAddedCount || 0),
          chatDuplicateCount: Number(resp.chatDuplicateCount || 0),
          addedCount: Number(resp.addedCount || 0),
          updatedCount: Number(resp.updatedCount || 0),
          duplicateCount: Number(resp.duplicateCount || 0),
        });
      });
    } catch (err) {
      resolve({ ok: false, error: String((err && err.message) || err || 'خطأ غير متوقع') });
    }
  });
}

let waFloatingSyncing = false;
function ensureWaFloatingSyncBar() {
  const mainEl = document.querySelector('#main');
  const { activeGroup } = getActiveWaGroupMeta();
  let bar = document.getElementById('masarWaFloatingBar');

  if (!mainEl || !activeGroup) {
    if (bar) bar.style.display = 'none';
    return;
  }

  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'masarWaFloatingBar';
    bar.setAttribute('dir', 'rtl');
    bar.style.cssText = [
      'position:fixed',
      'top:66px',
      'left:22px',
      'z-index:9999',
      'display:flex',
      'align-items:center',
      'gap:7px',
      'padding:6px 10px',
      'border-radius:12px',
      'background:rgba(15, 22, 34, 0.92)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(89, 218, 186, 0.35)',
      'box-shadow:0 8px 24px rgba(0,0,0,0.32)',
      'font-family:"Segoe UI", Tahoma, sans-serif',
      'font-size:11.5px',
      'color:#eef4ff',
    ].join(';');

    const syncBtn = document.createElement('button');
    syncBtn.id = 'masarWaSyncBtn';
    syncBtn.type = 'button';
    syncBtn.setAttribute('aria-label', 'Sync Current Group to Masar');
    syncBtn.title = 'مزامنة رسائل ومواعيد الجروب الحالي إلى مسار (Sync Current Group to Masar)';
    syncBtn.textContent = 'مزامنة الجروب الحالي';
    syncBtn.style.cssText = [
      'padding:5px 11px',
      'border-radius:8px',
      'border:0',
      'background:#197a5a',
      'color:#fff',
      'font-weight:700',
      'font-size:11.5px',
      'cursor:pointer',
      'white-space:nowrap',
    ].join(';');

    const scrollLabel = document.createElement('label');
    scrollLabel.title = 'سحب الرسائل الأقدم تدريجياً قبل الإرسال';
    scrollLabel.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:10.8px;color:#b8c7e0;cursor:pointer;user-select:none;white-space:nowrap;';
    const scrollCb = document.createElement('input');
    scrollCb.id = 'masarWaScrollUpCb';
    scrollCb.type = 'checkbox';
    scrollCb.style.cssText = 'accent-color:#59daba;width:13px;height:13px;cursor:pointer;';
    scrollLabel.appendChild(scrollCb);
    scrollLabel.appendChild(document.createTextNode('سحب الأقدم'));

    const statusBadge = document.createElement('span');
    statusBadge.id = 'masarWaSyncStatus';
    statusBadge.style.cssText = 'display:none;font-size:10.8px;color:#7de6c3;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

    syncBtn.addEventListener('click', async (ev) => {
      if (!ev || !ev.isTrusted) return;
      if (waFloatingSyncing) return;
      waFloatingSyncing = true;
      syncBtn.disabled = true;
      syncBtn.style.opacity = '0.65';
      syncBtn.textContent = 'جاري المزامنة...';
      statusBadge.style.display = 'inline';
      statusBadge.style.color = '#a4afff';
      statusBadge.textContent = 'قراءة رسائل الجروب...';

      const res = await sendManualWaGroupSync(Boolean(scrollCb.checked), (msg) => {
        statusBadge.textContent = msg;
      });

      waFloatingSyncing = false;
      syncBtn.disabled = false;
      syncBtn.style.opacity = '1';
      syncBtn.textContent = 'مزامنة الجروب الحالي';

      if (res && res.ok) {
        statusBadge.style.color = '#7de6c3';
        statusBadge.textContent =
          'تمت مزامنة ' + res.chatAddedCount + ' رسالة جديدة · تخطي ' + res.chatDuplicateCount + ' مكررة' +
          (res.addedCount ? (' · +' + res.addedCount + ' موعد/مهمة') : '');
      } else {
        statusBadge.style.color = '#ff98a1';
        statusBadge.textContent = (res && res.error) ? res.error : 'تعذر الاتصال بمسار';
      }
      statusBadge.title = statusBadge.textContent;
    });

    bar.appendChild(syncBtn);
    bar.appendChild(scrollLabel);
    bar.appendChild(statusBadge);
    document.body.appendChild(bar);
  }
  bar.style.display = 'flex';
}

function injectWaClipButtons(activeGroup, hasAdminCatalog) {
  if (!activeGroup) return;
  const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|png|jpe?g|mp4))/i;
  document.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out').forEach((node) => {
    const rawBody = (node.querySelector('.selectable-text, [data-testid="msg-text"], [data-testid="media-caption"]')?.innerText || node.innerText || '').trim();
    const docEl = node.querySelector('[data-testid="document-thumb"], [title*=".pdf" i], [title*=".doc" i], [title*=".ppt" i]');
    if (rawBody.length < 12 && !docEl) return;

    if (!node.dataset.masarWaBound) {
      node.dataset.masarWaBound = '1';
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = '+ مسار';
      b.style.cssText = 'margin:2px 4px;padding:1px 7px;border-radius:999px;border:1px solid #205745;background:#112922;color:#7de6c3;font-size:10px;font-weight:700;cursor:pointer;';
      b.addEventListener('click', (ev) => {
        if (!ev || !ev.isTrusted) return;
        ev.stopPropagation();
        b.disabled = true;
        const preMeta = String(node.querySelector('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '').trim();
        const msgId = String(node.getAttribute('data-id') || '').slice(0, 120);
        const senderMatch = preMeta.match(/\]\s*([^:\]]{1,80}):\s*$/);
        const sender = senderMatch ? senderMatch[1].trim() : '';
        const ts = parseWaPreMetaTimestamp(preMeta, '');
        safeWaSend({
          type: 'MASAR_PUSH_SYNC',
          sourceType: 'whatsapp',
          manualGroupSync: true,
          sourceName: activeGroup,
          activeCourse: activeGroup,
          confirmedCoursesOnly: true,
          courses: [],
          items: [{
            dedupKey: waBuildDedupKey(activeGroup, sender, ts || preMeta, rawBody.slice(0, 140)),
            externalMessageId: msgId ? ('wa:' + msgId) : '',
            sourceName: activeGroup,
            courseGuess: activeGroup,
            sender,
            timestamp: ts,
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
    }

    if (hasAdminCatalog && !node.dataset.masarWaCatalogBound) {
      node.dataset.masarWaCatalogBound = '1';
      const cb = document.createElement('button');
      cb.type = 'button';
      cb.textContent = '+ كتالوج';
      cb.title = 'نشر هذه الرسالة أو الملف مباشرة في كتالوج الطلاب المركزي (Admin)';
      cb.style.cssText = 'margin:2px 4px;padding:1px 7px;border-radius:999px;border:1px solid #49549c;background:#202748;color:#d2d9ff;font-size:10px;font-weight:700;cursor:pointer;';
      cb.addEventListener('click', async (ev) => {
        if (!ev || !ev.isTrusted) return;
        ev.stopPropagation();
        cb.disabled = true;
        cb.textContent = '...';
        let fileName = '';
        let base64Data = '';
        let mimeType = 'application/pdf';
        let fileUrl = '';
        if (docEl) {
          const dm = [docEl.getAttribute('title'), docEl.getAttribute('aria-label'), node.innerText].filter(Boolean).join(' ').match(fileNameRe);
          if (dm) fileName = dm[1].trim();
          const blobAnchor = node.querySelector('a[href^="blob:"]');
          if (blobAnchor && blobAnchor.href) {
            const pv = await waBlobToB64(blobAnchor.href);
            if (pv) {
              base64Data = pv.b64;
              mimeType = pv.mime;
              if (!fileName) fileName = pv.isPdfMagic ? ('whatsapp_' + Date.now() + '.pdf') : ('whatsapp_' + Date.now() + '.jpg');
            }
          }
        }
        if (!fileUrl) {
          const extLink = node.querySelector('a[href^="https://"]');
          if (extLink && extLink.href) fileUrl = extLink.href;
        }
        const firstLine = (rawBody.split('\n')[0] || '').trim();
        const title = (fileName ? fileName.replace(/\.[^.]+$/, '') : firstLine).slice(0, 140) || ('تنبيه — ' + activeGroup);
        safeWaSend({
          type: 'MASAR_WA_PUBLISH_TO_CATALOG',
          groupName: activeGroup,
          courseName: activeGroup,
          title,
          notes: rawBody.slice(0, 1000),
          fileName,
          fileUrl,
          mimeType,
          base64Data,
        }, (resp) => {
          cb.disabled = false;
          if (resp && resp.ok) {
            cb.textContent = '✓ في الكتالوج';
            cb.style.background = '#112922';
            cb.style.borderColor = '#205745';
            cb.style.color = '#7de6c3';
          } else {
            cb.textContent = '+ كتالوج';
            cb.title = (resp && resp.error) ? resp.error : 'تعذر النشر للكتالوج';
          }
        });
      });
      node.appendChild(cb);
    }
  });
}

const capturedWaBlobs = new Set();
const inFlightWaBlobs = new Set();
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== 'https://web.whatsapp.com' || !e.data || !e.data.__masarWaBlob || !e.data.blobUrl) return;
  const blobUrl = String(e.data.blobUrl);
  if (!blobUrl.startsWith('blob:https://web.whatsapp.com/')) return;
  if (capturedWaBlobs.has(blobUrl) || inFlightWaBlobs.has(blobUrl)) return;
  inFlightWaBlobs.add(blobUrl);
  safeWaSend({ type: 'MASAR_GET_CONFIG' }, async (cfg) => {
    try {
      if (!cfg || !cfg.autoSync) { inFlightWaBlobs.delete(blobUrl); return; }
      const { activeGroup } = getActiveWaGroupMeta();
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

let waLastSig = '';

async function scanWaAuto(allowedGroups, hasAdminCatalog = false) {
  const { activeGroup } = getActiveWaGroupMeta();
  const allowed = (allowedGroups || []).map((g) => String(g).toLowerCase()).filter(Boolean);
  if (!activeGroup || allowed.length === 0) return { activeGroup: '', items: [], chatMessages: [] };
  if (!allowed.some((g) => activeGroup.toLowerCase().includes(g))) return { activeGroup: '', items: [], chatMessages: [] };
  injectWaClipButtons(activeGroup, hasAdminCatalog);
  // Skip the heavy capture and upload when no message or attachment changed
  const sig = activeGroup + '|' + extractVisibleWaSnapshot(activeGroup, false).map((m) => m.uniqueMapKey + ':' + m.attachments.length).join(',');
  if (sig === waLastSig) return { activeGroup: '', items: [], chatMessages: [] };
  const captured = await captureFullWhatsAppGroupChat({ scrollUp: false, includeMediaBlobs: true });
  if (!captured.ok) return { activeGroup: '', items: [], chatMessages: [] };
  return { ...captured, sig };
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'MASAR_WA_SYNC_CURRENT_GROUP') {
      const popupUrl = chrome.runtime.getURL('popup.html');
      const okSender = Boolean(
        sender && sender.id === chrome.runtime.id && !sender.tab &&
        typeof sender.url === 'string' && sender.url.startsWith(popupUrl)
      );
      if (!okSender) {
        sendResponse({ ok: false, error: 'مصدر غير مصرح به.' });
        return false;
      }
      sendManualWaGroupSync(Boolean(msg.scrollUp)).then((res) => sendResponse(res));
      return true;
    }
  });
}

let waTimer = null;
let waFirstQueuedAt = 0;
function safeWaSend(payload, cb) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
      if (typeof cb === 'function') cb({ ok: false, error: 'أعد تحميل صفحة WhatsApp Web (F5) بعد تحديث الإضافة.' });
      return;
    }
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) {
        if (typeof cb === 'function') cb({ ok: false, error: chrome.runtime.lastError.message || 'تعذر الاتصال بخلفية الإضافة.' });
        return;
      }
      if (typeof cb === 'function') cb(resp);
    });
  } catch (err) {
    if (typeof cb === 'function') cb({ ok: false, error: String((err && err.message) || err || 'خطأ في الإرسال.') });
  }
}

function runWaAutoSyncNow() {
  waTimer = null;
  waFirstQueuedAt = 0;
  ensureWaFloatingSyncBar();
  if (document.hidden) return;
  safeWaSend({ type: 'MASAR_GET_CONFIG' }, async (cfg) => {
    if (!cfg || !cfg.autoSync) return;
    const localGroups = (cfg.waGroups || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const mergedGroups = Array.from(new Set([...localGroups, ...(cfg.remoteWaGroups || [])]));
    const result = await scanWaAuto(mergedGroups, Boolean(cfg.hasAdminPasscode));
    if (result.items.length > 0 || (result.chatMessages && result.chatMessages.length > 0)) {
      safeWaSend({
        type: 'MASAR_PUSH_SYNC', sourceType: 'whatsapp', sourceName: result.activeGroup,
        activeCourse: result.activeGroup, confirmedCoursesOnly: true, courses: [],
        items: result.items, chatMessages: result.chatMessages || [],
        groupSubtitle: result.groupSubtitle || '', membersCount: result.membersCount || 0, force: false,
      }, (resp) => { if (resp && resp.ok) waLastSig = result.sig; });
    }
  });
}

function scheduleWaAutoSync() {
  ensureWaFloatingSyncBar();
  if (document.hidden) return;
  const now = Date.now();
  if (!waFirstQueuedAt) waFirstQueuedAt = now;
  const elapsed = now - waFirstQueuedAt;
  // Max-wait cap (6s): prevent busy college WhatsApp groups from endlessly starving auto-sync
  if (elapsed >= 6000) {
    if (waTimer) clearTimeout(waTimer);
    waTimer = setTimeout(runWaAutoSyncNow, 250);
    return;
  }
  if (waTimer) clearTimeout(waTimer);
  waTimer = setTimeout(runWaAutoSyncNow, 4000);
}

scheduleWaAutoSync();
const waObserver = new MutationObserver(() => scheduleWaAutoSync());
if (document.body) waObserver.observe(document.body, { childList: true, subtree: true });
