// Automatic Safe Anti-Ban Reader & Clipper for WhatsApp Web v4.0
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
    }

    // Admin Quick-Publish to Central Student Catalog (passcode stays strictly in background.js!)
    if (hasAdminCatalog && !node.dataset.masarWaCatalogBound) {
      node.dataset.masarWaCatalogBound = '1';
      const cb = document.createElement('button');
      cb.type = 'button';
      cb.textContent = '+ كتالوج';
      cb.title = 'نشر هذه الرسالة أو الملف مباشرة في كتالوج الطلاب المركزي (Admin)';
      cb.style.cssText = 'margin:2px 4px;padding:1px 7px;border-radius:999px;border:1px solid #49549c;background:#202748;color:#d2d9ff;font-size:10px;font-weight:700;cursor:pointer;';
      cb.addEventListener('click', async (ev) => {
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

async function scanWaAuto(allowedGroups, hasAdminCatalog = false) {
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
  injectWaClipButtons(activeGroup, hasAdminCatalog);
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
let waFirstQueuedAt = 0;
function safeWaSend(payload, cb) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) return;
      if (typeof cb === 'function') cb(resp);
    });
  } catch {}
}

function runWaAutoSyncNow() {
  waTimer = null;
  waFirstQueuedAt = 0;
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
      });
    }
  });
}

function scheduleWaAutoSync() {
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
