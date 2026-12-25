/* Shared Reusable WhatsApp Group Chat UI Module for Masar (Desktop + Mobile PWA)
 * Zero dependencies, immutable helpers, strict XSS sanitization.
 * Exposes window.MasarWhatsAppChat.
 */
(function (root) {
  'use strict';

  const DARK_SENDER_COLORS = [
    '#53bdeb', '#ffbc38', '#e542a3', '#00a884', '#fa6533',
    '#a5b337', '#b48bf2', '#ff8a8c', '#35cd96', '#6bcbef',
  ];
  const LIGHT_SENDER_COLORS = [
    '#1f7aec', '#d48200', '#c9237d', '#008069', '#d84315',
    '#6b8e23', '#7c4dff', '#c62828', '#00897b', '#0277bd',
  ];
  const AVATAR_PALETTE = [
    ['#00a884', '#0b3b31'],
    ['#027eb5', '#0e3347'],
    ['#6b5ce7', '#262052'],
    ['#d97706', '#4a2b09'],
    ['#db2777', '#4a1430'],
    ['#0f766e', '#103b38'],
  ];
  const AR_MONTHS = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ];
  const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const BURST_GAP_MS = 10 * 60 * 1000;
  const LONG_MSG_THRESHOLD = 520;
  const LONG_MSG_CUT = 500;
  const VALID_STATUSES = new Set(['sent', 'delivered', 'read']);
  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const STATUS_RANK = Object.assign(Object.create(null), { sent: 1, delivered: 2, read: 3 });

  const isSafeKey = (k) => {
    const s = String(k || '').trim();
    return Boolean(s) && !FORBIDDEN_KEYS.has(s.toLowerCase());
  };

  const esc = (v) => String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

  const safeHttpUrl = (u) => {
    const s = String(u || '').trim();
    if (!/^https?:\/\//i.test(s)) return '';
    try {
      const parsed = new URL(s);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname) return '';
      if (parsed.username || parsed.password) return '';
      return parsed.href;
    } catch {
      return '';
    }
  };

  function hashStr(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function senderColor(sender, isLight) {
    const palette = isLight ? LIGHT_SENDER_COLORS : DARK_SENDER_COLORS;
    const key = String(sender || 'عضو').trim().toLowerCase();
    return palette[hashStr(key) % palette.length];
  }

  function groupAvatarLabel(name) {
    const clean = String(name || 'جروب').trim().replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim();
    if (!clean) return 'WA';
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }

  function groupAvatarColors(name) {
    return AVATAR_PALETTE[hashStr(String(name || 'group').toLowerCase()) % AVATAR_PALETTE.length];
  }

  function linkifySafeText(rawText) {
    const escaped = esc(rawText || '');
    return escaped.replace(/(https?:\/\/[^\s<>"')]+)/gi, (match) => {
      const unescHref = match.replaceAll('&amp;', '&').replaceAll('&#39;', "'");
      const safe = safeHttpUrl(unescHref);
      if (!safe) return match;
      return '<a class="wa-link" href="' + esc(safe) + '" target="_blank" rel="noopener noreferrer">' + match + '</a>';
    });
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDayKey(dateObj) {
    return dateObj.getFullYear() + '-' + pad2(dateObj.getMonth() + 1) + '-' + pad2(dateObj.getDate());
  }

  function parseTimestampMs(val) {
    if (!val) return NaN;
    if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
    const s = String(val).trim();
    if (!s) return NaN;
    const ms = Date.parse(s);
    return Number.isNaN(ms) ? NaN : ms;
  }

  function parseWaBracketDateTime(str) {
    const s = String(str || '').trim();
    const m1 = s.match(/(\d{1,2}):(\d{2})(?:\s*(AM|PM|ص|م))?\s*,\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i);
    if (m1) {
      let hh = parseInt(m1[1], 10);
      const mm = parseInt(m1[2], 10);
      const ampm = String(m1[3] || '').toUpperCase();
      if ((ampm === 'PM' || ampm === 'م') && hh < 12) hh += 12;
      if ((ampm === 'AM' || ampm === 'ص') && hh === 12) hh = 0;
      const a = parseInt(m1[4], 10);
      const b = parseInt(m1[5], 10);
      let yy = parseInt(m1[6], 10);
      if (yy < 100) yy += 2000;
      let month = a;
      let day = b;
      if (a > 12 && b <= 12) { day = a; month = b; }
      else if (b > 12 && a <= 12) { month = a; day = b; }
      else if (ampm === 'AM' || ampm === 'PM') { month = a; day = b; }
      else { day = a; month = b; }
      const d = new Date(yy, month - 1, day, hh, mm, 0);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    const direct = Date.parse(s);
    if (!Number.isNaN(direct)) return new Date(direct).toISOString();
    return '';
  }

  function parsePostedMeta(rawText) {
    const txt = String(rawText || '').trim();
    const out = { sender: '', timestampIso: '', cleanText: txt };
    const mBracket = txt.match(/^\[Posted:\s*\[([^\]]+)\]\s*([^:\]]{1,80}):\s*\]\s*/i);
    if (mBracket) {
      out.sender = mBracket[2].trim();
      out.cleanText = txt.slice(mBracket[0].length).trim();
      const parsedIso = parseWaBracketDateTime(mBracket[1].trim());
      if (parsedIso) out.timestampIso = parsedIso;
      return out;
    }
    const mPlain = txt.match(/^\[([^\]]+)\]\s*([^:\]]{1,80}):\s*/);
    if (mPlain && /\d{1,2}:\d{2}/.test(mPlain[1])) {
      out.sender = mPlain[2].trim();
      out.cleanText = txt.slice(mPlain[0].length).trim();
      const parsedIso = parseWaBracketDateTime(mPlain[1].trim());
      if (parsedIso) out.timestampIso = parsedIso;
      return out;
    }
    const mAny = txt.match(/^\[Posted:\s*([^\]]+)\]\s*/i);
    if (mAny) {
      out.cleanText = txt.slice(mAny[0].length).trim();
      const inner = mAny[1].trim();
      const senderMatch = inner.match(/\s+([^,:\]]{2,60}):?$/);
      if (senderMatch && !/\d{4}|am|pm|ص|م/i.test(senderMatch[1])) {
        out.sender = senderMatch[1].trim();
      }
      const parsedIso = parseWaBracketDateTime(inner);
      if (parsedIso) out.timestampIso = parsedIso;
    }
    return out;
  }

  function formatChatTime(isoStr) {
    const ms = parseTimestampMs(isoStr);
    if (Number.isNaN(ms)) return '';
    const d = new Date(ms);
    const h24 = d.getHours();
    const h12 = h24 % 12 || 12;
    return h12 + ':' + pad2(d.getMinutes()) + ' ' + (h24 >= 12 ? 'م' : 'ص');
  }

  function formatChatDateDivider(isoStr, nowDate) {
    const ms = parseTimestampMs(isoStr);
    if (Number.isNaN(ms)) return { dayKey: 'unknown', label: 'رسائل سابقة' };
    const d = new Date(ms);
    const now = nowDate instanceof Date ? nowDate : new Date();
    const dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const nStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((nStart.getTime() - dStart.getTime()) / 86400000);
    const dayKey = toDayKey(d);
    if (diffDays === 0) return { dayKey, label: 'اليوم' };
    if (diffDays === 1) return { dayKey, label: 'أمس' };
    if (diffDays > 1 && diffDays < 7) return { dayKey, label: AR_DAYS[d.getDay()] };
    return {
      dayKey,
      label: d.getDate() + ' ' + AR_MONTHS[d.getMonth()] + ' ' + d.getFullYear(),
    };
  }

  function renderCheckmarkSvg(status) {
    const st = VALID_STATUSES.has(status) ? status : 'delivered';
    if (st === 'sent') {
      return '<svg class="wa-tick wa-tick-sent" viewBox="0 0 16 11" aria-label="تم الإرسال" role="img">' +
        '<path fill="currentColor" d="M11.071.653a.457.457 0 0 0-.304-.102.493.493 0 0 0-.381.178l-6.19 7.636-2.405-2.272a.463.463 0 0 0-.336-.146.47.47 0 0 0-.343.146l-.311.31a.445.445 0 0 0-.14.337c0 .136.047.25.14.343l2.996 2.996a.724.724 0 0 0 .501.203.697.697 0 0 0 .546-.266l6.646-8.417a.497.497 0 0 0 .108-.299.441.441 0 0 0-.19-.374l-.336-.273Z"/>' +
        '</svg>';
    }
    const cls = st === 'read' ? 'wa-tick wa-tick-read' : 'wa-tick wa-tick-delivered';
    const lbl = st === 'read' ? 'تمت القراءة' : 'تم التسليم';
    return '<svg class="' + cls + '" viewBox="0 0 16 11" aria-label="' + lbl + '" role="img">' +
      '<path fill="currentColor" d="M11.071.653a.457.457 0 0 0-.304-.102.493.493 0 0 0-.381.178l-6.19 7.636-2.405-2.272a.463.463 0 0 0-.336-.146.47.47 0 0 0-.343.146l-.311.31a.445.445 0 0 0-.14.337c0 .136.047.25.14.343l2.996 2.996a.724.724 0 0 0 .501.203.697.697 0 0 0 .546-.266l6.646-8.417a.497.497 0 0 0 .108-.299.441.441 0 0 0-.19-.374l-.336-.273Zm3.621 0a.457.457 0 0 0-.304-.102.493.493 0 0 0-.381.178l-6.19 7.636-1.2-1.134-.664.819 1.72 1.72a.724.724 0 0 0 .501.203.697.697 0 0 0 .546-.266l6.646-8.417a.497.497 0 0 0 .108-.299.441.441 0 0 0-.19-.374l-.336-.273Z"/>' +
      '</svg>';
  }

  function renderTailSvg(direction) {
    if (direction === 'out') {
      return '<svg class="wa-tail wa-tail-out" viewBox="0 0 8 13" width="8" height="13" aria-hidden="true">' +
        '<path opacity="0.13" fill="#000000" d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z"/>' +
        '<path fill="currentColor" d="M5.188 0H0v11.193l6.467-8.625C7.526 1.156 6.958 0 5.188 0z"/>' +
        '</svg>';
    }
    return '<svg class="wa-tail wa-tail-in" viewBox="0 0 8 13" width="8" height="13" aria-hidden="true">' +
      '<path opacity="0.13" fill="#000000" d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z"/>' +
      '<path fill="currentColor" d="M1.533 2.568L8 11.193V0H2.812C1.042 0 .474 1.156 1.533 2.568z"/>' +
      '</svg>';
  }

  function findChatEntry(groupName, whatsappChatsMap) {
    if (!groupName || !whatsappChatsMap || typeof whatsappChatsMap !== 'object') return null;
    if (isSafeKey(groupName) && Object.hasOwn(whatsappChatsMap, groupName)) return whatsappChatsMap[groupName];
    const target = String(groupName).trim().toLowerCase();
    for (const [k, v] of Object.entries(whatsappChatsMap)) {
      if (isSafeKey(k) && String(k).trim().toLowerCase() === target) return v;
    }
    return null;
  }

  function normalizeTextKey(txt) {
    return String(txt || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 80);
  }

  function taskGroupName(t) {
    return String(t?.whatsappGroup || (t?.sourceType === 'whatsapp' ? t?.sourceName : '') || 'واتساب عام').trim();
  }

  function sanitizeCssColor(val) {
    const s = String(val || '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
    if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(s)) return s;
    return '';
  }

  function normalizeRawMessage(raw, fallbackGroup) {
    const dir = raw?.direction === 'out' ? 'out' : 'in';
    const rawStatus = String(raw?.status || '').toLowerCase();
    const status = dir === 'out' ? (VALID_STATUSES.has(rawStatus) ? rawStatus : 'delivered') : '';
    const ts = String(raw?.timestamp || raw?.createdAt || '').trim();
    const text = String(raw?.text || '').trim();
    return {
      id: String(raw?.id || ('wam_' + hashStr(fallbackGroup + '|' + dir + '|' + text.slice(0, 40) + '|' + ts))),
      externalMessageId: String(raw?.externalMessageId || '').trim(),
      groupName: String(raw?.groupName || fallbackGroup || '').trim(),
      sender: String(raw?.sender || (dir === 'out' ? 'أنت' : 'عضو في الجروب')).trim(),
      senderColor: sanitizeCssColor(raw?.senderColor),
      direction: dir,
      status,
      text,
      timestamp: ts,
      dateDivider: String(raw?.dateDivider || '').trim().slice(0, 48),
      quotedSender: String(raw?.quotedSender || '').trim(),
      quotedText: String(raw?.quotedText || '').trim(),
      attachments: Array.isArray(raw?.attachments) ? raw.attachments.map((a) => ({ ...a })) : [],
      linkedTaskId: String(raw?.linkedTaskId || '').trim(),
      dueAt: String(raw?.dueAt || '').trim(),
    };
  }

  function buildGroupMessages(groupName, whatsappChatsMap, waTasks) {
    const grpKey = String(groupName || '').trim();
    if (!grpKey) return [];
    const lowGrp = grpKey.toLowerCase();
    const chatEntry = findChatEntry(grpKey, whatsappChatsMap);
    const out = [];
    const byExtId = new Map();
    const byTextDay = new Map();

    const registerMsg = (msg) => {
      const ext = msg.externalMessageId;
      const ms = parseTimestampMs(msg.timestamp);
      const dayKey = Number.isNaN(ms) ? 'unknown' : toDayKey(new Date(ms));
      const textDayKey = msg.direction + '|' + msg.sender.toLowerCase() + '|' + normalizeTextKey(msg.text) + '|' + dayKey;
      const existIdx = ext
        ? (byExtId.has(ext) ? byExtId.get(ext) : -1)
        : (msg.text && byTextDay.has(textDayKey) ? byTextDay.get(textDayKey) : -1);

      if (existIdx >= 0) {
        const prev = out[existIdx];
        const mergedAtts = [...prev.attachments];
        const attDedupKey = (a) => {
          const nm = String(a?.name || '').trim().toLowerCase();
          const loc = String(a?.localFileId || a?.originalUrl || '').trim().toLowerCase();
          return nm || loc || String(a?.id || '').trim().toLowerCase();
        };
        const seenAttIdx = new Map();
        mergedAtts.forEach((a, i) => {
          const k = attDedupKey(a);
          if (k) seenAttIdx.set(k, i);
        });
        for (const a of msg.attachments) {
          const ak = attDedupKey(a);
          if (!ak) continue;
          if (seenAttIdx.has(ak)) {
            const idxExist = seenAttIdx.get(ak);
            const cur = mergedAtts[idxExist];
            if ((!cur.localFileId && a.localFileId) || (!cur.originalUrl && a.originalUrl)) {
              mergedAtts[idxExist] = { ...cur, ...a };
            }
          } else {
            seenAttIdx.set(ak, mergedAtts.length);
            mergedAtts.push(a);
          }
        }
        const bestStatus = prev.direction === 'out'
          ? ((STATUS_RANK[msg.status] || 0) > (STATUS_RANK[prev.status] || 0) ? msg.status : prev.status)
          : prev.status;
        out[existIdx] = {
          ...prev,
          linkedTaskId: prev.linkedTaskId || msg.linkedTaskId,
          dueAt: prev.dueAt || msg.dueAt,
          attachments: mergedAtts,
          status: bestStatus,
          senderColor: prev.senderColor || msg.senderColor,
          dateDivider: prev.dateDivider || msg.dateDivider,
          quotedSender: prev.quotedSender || msg.quotedSender,
          quotedText: prev.quotedText || msg.quotedText,
        };
        return;
      }

      const idx = out.length;
      out.push({ ...msg, _tsMs: ms, _dayKey: dayKey });
      if (ext) byExtId.set(ext, idx);
      if (!ext && msg.text) byTextDay.set(textDayKey, idx);
    };

    const rawList = Array.isArray(chatEntry?.messages) ? chatEntry.messages : [];
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const msg = normalizeRawMessage(raw, grpKey);
      if (!msg.text && !msg.attachments.length) continue;
      registerMsg(msg);
    }

    const tasks = Array.isArray(waTasks) ? waTasks : [];
    for (const t of tasks) {
      if (!t || taskGroupName(t).toLowerCase() !== lowGrp) continue;
      const parsed = parsePostedMeta(t.originalMessage || '');
      const text = parsed.cleanText || String(t.notes || t.title || '').trim();
      const sender = String(t.author || parsed.sender || 'عضو في الجروب').trim();
      const ts = parsed.timestampIso || String(t.createdAt || t.updatedAt || '').trim();
      registerMsg({
        id: 'wat_' + String(t.id || ''),
        externalMessageId: String(t.externalMessageId || '').trim(),
        groupName: grpKey,
        sender,
        direction: 'in',
        status: '',
        text,
        timestamp: ts,
        quotedSender: '',
        quotedText: '',
        attachments: Array.isArray(t.attachments) ? t.attachments.map((a) => ({ ...a })) : [],
        linkedTaskId: String(t.id || ''),
        dueAt: String(t.dueAt || ''),
      });
    }

    out.sort((a, b) => {
      const am = a._tsMs;
      const bm = b._tsMs;
      if (Number.isNaN(am) && Number.isNaN(bm)) return a.id.localeCompare(b.id);
      if (Number.isNaN(am)) return -1;
      if (Number.isNaN(bm)) return 1;
      return am - bm || a.id.localeCompare(b.id);
    });
    return out;
  }

  function getGroupMeta(groupName, whatsappChatsMap, messages) {
    const cleanName = String(groupName || 'جروب واتساب').trim();
    const entry = findChatEntry(cleanName, whatsappChatsMap);
    const list = Array.isArray(messages) ? messages : [];
    const membersCount = Math.max(0, parseInt(entry?.membersCount || 0, 10) || 0);
    const seenSenders = [];
    const seenSet = new Set();
    for (const m of list) {
      if (m.direction !== 'in') continue;
      const s = String(m.sender || '').trim();
      if (!s || s === 'عضو في الجروب') continue;
      const low = s.toLowerCase();
      if (!seenSet.has(low)) { seenSet.add(low); seenSenders.push(s); }
    }
    const rawSubtitle = String(entry?.subtitle || '').trim();
    let subtitleText = '';
    if (membersCount > 0) {
      subtitleText = membersCount + ' عضو · ' + list.length + ' رسالة';
    } else if (seenSenders.length > 0) {
      const head = seenSenders.slice(0, 3).join('، ');
      const rest = seenSenders.length > 3 ? (' و' + (seenSenders.length - 3) + ' آخرين') : '';
      subtitleText = head + rest + ' · ' + list.length + ' رسالة';
    } else if (rawSubtitle) {
      subtitleText = rawSubtitle;
    } else {
      subtitleText = list.length > 0 ? (list.length + ' رسالة محفوظة') : 'جروب واتساب متزامن مع مسار';
    }
    const [avatarFg, avatarBg] = groupAvatarColors(cleanName);
    return {
      groupName: cleanName,
      initials: groupAvatarLabel(cleanName),
      avatarFg,
      avatarBg,
      membersCount,
      participantNames: seenSenders,
      subtitleText,
      lastSyncedAt: String(entry?.lastSyncedAt || ''),
      messageCount: list.length,
    };
  }

  function renderDefaultAttachment(att) {
    const name = String(att?.name || 'مرفق');
    const href = safeHttpUrl(att?.originalUrl || '');
    const isPdf = /\.pdf(\?|$)/i.test(name);
    const badge = isPdf ? 'PDF' : 'FILE';
    const inner = '<span class="wa-att-badge">' + badge + '</span><span class="wa-att-name"><bdi>' + esc(name) + '</bdi></span>';
    if (href) {
      return '<a class="wa-att-card" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + inner + '</a>';
    }
    return '<div class="wa-att-card">' + inner + '</div>';
  }

  function renderHeader(meta, opts) {
    const searchOpen = Boolean(opts?.searchOpen);
    return '<header class="wa-chat-header" role="region" aria-label="معلومات جروب واتساب">' +
      '<div class="wa-header-lead">' +
      '<div class="wa-avatar" style="--wa-av-fg:' + esc(meta.avatarFg) + ';--wa-av-bg:' + esc(meta.avatarBg) + '" aria-hidden="true">' +
      '<span>' + esc(meta.initials) + '</span><i class="wa-avatar-dot" title="متزامن مع مسار"></i></div>' +
      '<div class="wa-header-meta">' +
      '<h3 class="wa-header-name"><bdi>' + esc(meta.groupName) + '</bdi></h3>' +
      '<p class="wa-header-sub"><bdi>' + esc(meta.subtitleText) + '</bdi></p>' +
      '</div></div>' +
      '<div class="wa-header-actions">' +
      '<button type="button" class="wa-hbtn' + (searchOpen ? ' active' : '') + '" data-act="waChatToggleSearch" aria-label="بحث داخل المحادثة" title="بحث داخل المحادثة">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m15.5 15.5 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>' +
      '<button type="button" class="wa-hbtn" data-act="waChatRefresh" aria-label="تحديث الرسائل" title="تحديث الرسائل">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5v5h5m-5-1a8 8 0 1 1 .8 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '<a class="wa-hbtn" href="https://web.whatsapp.com" target="_blank" rel="noopener noreferrer" aria-label="فتح WhatsApp Web" title="فتح WhatsApp Web">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5m-9 4 9-9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>' +
      '</div></header>';
  }

  function renderSearchBar(query, matchCount) {
    const q = String(query || '');
    return '<div class="wa-search-bar" role="search">' +
      '<svg class="wa-search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m15.5 15.5 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
      '<input id="waChatSearchInput" type="search" dir="auto" value="' + esc(q) + '" placeholder="ابحث في رسائل هذا الجروب..." aria-label="ابحث في رسائل الجروب">' +
      (q ? '<span class="wa-search-count">' + matchCount + ' نتيجة</span>' : '') +
      '<button type="button" class="wa-hbtn wa-search-close" data-act="waChatClearSearch" aria-label="إغلاق البحث" title="إغلاق البحث">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>' +
      '</div>';
  }

  function renderLoadingState() {
    const rows = [
      { dir: 'in', w: '58%' },
      { dir: 'in', w: '42%' },
      { dir: 'out', w: '52%' },
      { dir: 'in', w: '66%' },
      { dir: 'out', w: '38%' },
    ];
    return '<div class="wa-loading" role="status" aria-live="polite" aria-label="جاري تحميل الرسائل">' +
      '<div class="wa-date-divider wa-skel-date"></div>' +
      rows.map((r) =>
        '<div class="wa-msg-row wa-msg-' + r.dir + ' wa-has-tail">' +
        '<div class="wa-bubble wa-skel-bubble" style="width:' + r.w + '">' +
        '<span class="wa-skel-line"></span><span class="wa-skel-line short"></span></div></div>'
      ).join('') +
      '</div>';
  }

  function renderEmptyState(groupName, isSearchEmpty) {
    if (isSearchEmpty) {
      return '<div class="wa-empty-wrap">' +
        '<div class="wa-info-pill">لا توجد رسائل مطابقة لعبارة البحث في «' + esc(groupName) + '».</div>' +
        '<button type="button" class="wa-empty-btn" data-act="waChatClearSearch">مسح البحث وعرض كل الرسائل</button>' +
        '</div>';
    }
    return '<div class="wa-empty-wrap">' +
      '<div class="wa-info-pill">الرسائل والتنبيهات المسحوبة من WhatsApp Web لهذا الجروب ستظهر هنا بنفس شكل محادثة واتساب الأصلية.</div>' +
      '<div class="wa-empty-card">' +
      '<strong>لا توجد رسائل مسحوبة من «<bdi>' + esc(groupName) + '</bdi>» بعد</strong>' +
      '<p>افتح الجروب على WhatsApp Web مع تفعيل إضافة مسار ليتم نقل الرسائل والملفات تلقائياً، أو اكتب ملاحظة سريعة في الأسفل.</p>' +
      '<div class="wa-empty-actions">' +
      '<button type="button" class="wa-empty-btn" data-act="waChatRefresh">تحديث المحادثة</button>' +
      '<a class="wa-empty-btn wa-empty-link" href="https://web.whatsapp.com" target="_blank" rel="noopener noreferrer">فتح WhatsApp Web</a>' +
      '</div></div></div>';
  }

  function renderMessageBubble(msg, prevMsg, opts) {
    const isLight = Boolean(opts?.isLight);
    const expandedIds = opts?.expandedIds instanceof Set ? opts.expandedIds : new Set();
    const renderAtt = typeof opts?.renderAttachment === 'function' ? opts.renderAttachment : renderDefaultAttachment;

    const curMs = Number.isFinite(msg._tsMs) ? msg._tsMs : parseTimestampMs(msg.timestamp);
    const prevMs = prevMsg ? (Number.isFinite(prevMsg._tsMs) ? prevMsg._tsMs : parseTimestampMs(prevMsg.timestamp)) : NaN;
    const curDay = msg._dayKey || formatChatDateDivider(msg.timestamp).dayKey;
    const prevDay = prevMsg ? (prevMsg._dayKey || formatChatDateDivider(prevMsg.timestamp).dayKey) : '';

    const isFirstInBurst = !prevMsg
      || prevDay !== curDay
      || prevMsg.direction !== msg.direction
      || (msg.direction === 'in' && prevMsg.sender !== msg.sender)
      || (!Number.isNaN(curMs) && !Number.isNaN(prevMs) && Math.abs(curMs - prevMs) > BURST_GAP_MS);

    const rowCls = 'wa-msg-row ' + (msg.direction === 'out' ? 'wa-msg-out' : 'wa-msg-in') +
      (isFirstInBurst ? ' wa-burst-start wa-has-tail' : '');

    const tail = isFirstInBurst ? renderTailSvg(msg.direction) : '';
    const resolvedSenderColor = sanitizeCssColor(msg.senderColor) || senderColor(msg.sender, isLight);
    const senderHtml = (msg.direction === 'in' && isFirstInBurst)
      ? '<div class="wa-sender" dir="auto" style="color:' + esc(resolvedSenderColor) + '"><bdi>' + esc(msg.sender) + '</bdi></div>'
      : '';

    const quoteHtml = msg.quotedText
      ? '<div class="wa-quote" dir="auto" style="--wa-q-color:' + senderColor(msg.quotedSender || msg.sender, isLight) + '">' +
        (msg.quotedSender ? '<strong><bdi>' + esc(msg.quotedSender) + '</bdi></strong>' : '') +
        '<span>' + esc(msg.quotedText.slice(0, 180)) + '</span></div>'
      : '';

    const attsHtml = (msg.attachments && msg.attachments.length)
      ? '<div class="wa-att-list">' + msg.attachments.map((a) => renderAtt(a, msg)).join('') + '</div>'
      : '';

    const rawText = String(msg.text || '');
    const isLong = rawText.length > LONG_MSG_THRESHOLD && !expandedIds.has(msg.id);
    const displayText = isLong ? rawText.slice(0, LONG_MSG_CUT).trimEnd() + '…' : rawText;
    const timeLabel = formatChatTime(msg.timestamp);
    const ticks = msg.direction === 'out' ? renderCheckmarkSvg(msg.status) : '';
    const metaHtml = '<span class="wa-meta" dir="ltr">' +
      (timeLabel ? '<span class="wa-time">' + esc(timeLabel) + '</span>' : '') + ticks +
      '</span>';
    const taskPill = msg.linkedTaskId
      ? '<button type="button" class="wa-task-pill" data-act="detail" data-v="' + esc(msg.linkedTaskId) + '">عرض التفاصيل في المهام</button>'
      : '';
    const textHtml = displayText
      ? '<div class="wa-text" dir="auto">' + linkifySafeText(displayText) +
        (isLong ? ' <button type="button" class="wa-read-more" data-act="waMsgExpand" data-v="' + esc(msg.id) + '">قراءة المزيد</button>' : '') +
        (taskPill ? '' : metaHtml) + '</div>'
      : '';
    const footerMeta = (displayText && !taskPill) ? '' : metaHtml;

    return '<div class="' + rowCls + '" data-msg-id="' + esc(msg.id) + '">' +
      '<div class="wa-bubble">' + tail + senderHtml + quoteHtml + attsHtml + textHtml + taskPill + footerMeta + '</div></div>';
  }

  function renderFooterComposer(groupName) {
    return '<form id="waChatComposerForm" class="wa-chat-footer" autocomplete="off">' +
      '<input type="hidden" name="groupName" value="' + esc(groupName) + '">' +
      '<input class="wa-composer-input" name="text" type="text" dir="auto" maxlength="2000" ' +
      'placeholder="اكتب ملاحظة سريعة في هذا الجروب..." aria-label="اكتب رسالة أو ملاحظة">' +
      '<button type="submit" class="wa-send-btn" aria-label="إرسال" title="إرسال">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>' +
      '</button></form>';
  }

  function buildChatBodyInner(opts, filtered, meta, lowQ) {
    if (opts.loading) return renderLoadingState();
    if (!filtered.length) return renderEmptyState(meta.groupName, Boolean(lowQ));
    const parts = [];
    let lastDayKey = '';
    let prevMsg = null;
    const nowRef = opts.nowDate instanceof Date ? opts.nowDate : new Date();
    for (const msg of filtered) {
      const divInfo = formatChatDateDivider(msg.timestamp, nowRef);
      const effectiveDayKey = divInfo.dayKey !== 'unknown' ? divInfo.dayKey : (msg.dateDivider || 'unknown');
      const effectiveLabel = divInfo.dayKey !== 'unknown' ? divInfo.label : (msg.dateDivider || divInfo.label);
      if (effectiveDayKey !== lastDayKey) {
        parts.push('<div class="wa-date-divider" role="separator"><bdi>' + esc(effectiveLabel) + '</bdi></div>');
        lastDayKey = effectiveDayKey;
        prevMsg = null;
      }
      parts.push(renderMessageBubble(msg, prevMsg, opts));
      prevMsg = msg;
    }
    return '<div class="wa-chat-stream" role="log" aria-live="polite" aria-label="رسائل ' + esc(meta.groupName) + '">' +
      parts.join('') + '</div>';
  }

  function filterMessagesByQuery(allMessages, query) {
    const lowQ = String(query || '').trim().toLowerCase();
    if (!lowQ) return { lowQ: '', filtered: allMessages };
    return {
      lowQ,
      filtered: allMessages.filter((m) =>
        m.text.toLowerCase().includes(lowQ)
        || m.sender.toLowerCase().includes(lowQ)
        || m.quotedText.toLowerCase().includes(lowQ)
        || m.attachments.some((a) => String(a.name || '').toLowerCase().includes(lowQ))),
    };
  }

  function renderChatShell(opts) {
    const o = opts || {};
    const groupName = String(o.groupName || '').trim();
    const allMessages = buildGroupMessages(groupName, o.whatsappChats || {}, o.waTasks || []);
    const meta = getGroupMeta(groupName, o.whatsappChats || {}, allMessages);
    const searchQuery = String(o.searchQuery || '').trim();
    const { lowQ, filtered } = filterMessagesByQuery(allMessages, searchQuery);
    const bodyHtml = buildChatBodyInner(o, filtered, meta, lowQ);

    return '<section class="wa-chat-window" data-wa-group="' + esc(meta.groupName) + '" aria-label="محادثة واتساب: ' + esc(meta.groupName) + '">' +
      renderHeader(meta, { searchOpen: Boolean(o.searchOpen || searchQuery) }) +
      ((o.searchOpen || searchQuery) ? renderSearchBar(searchQuery, filtered.length) : '') +
      '<div class="wa-chat-body" id="waChatBody">' + bodyHtml +
      '<button type="button" class="wa-scroll-bottom" id="waScrollBottomBtn" data-act="waChatScrollBottom" aria-label="الانتقال إلى آخر رسالة" title="آخر رسالة">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '</div>' +
      (o.allowComposer !== false ? renderFooterComposer(meta.groupName) : '') +
      '</section>';
  }

  function updateSearchResults(rootEl, opts) {
    const scope = rootEl || document;
    const body = scope.querySelector ? scope.querySelector('#waChatBody') : document.getElementById('waChatBody');
    if (!body) return false;
    const o = opts || {};
    const groupName = String(o.groupName || '').trim();
    const allMessages = buildGroupMessages(groupName, o.whatsappChats || {}, o.waTasks || []);
    const meta = getGroupMeta(groupName, o.whatsappChats || {}, allMessages);
    const { lowQ, filtered } = filterMessagesByQuery(allMessages, o.searchQuery || '');
    const fabHtml = '<button type="button" class="wa-scroll-bottom" id="waScrollBottomBtn" data-act="waChatScrollBottom" aria-label="الانتقال إلى آخر رسالة" title="آخر رسالة">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
    body.innerHTML = buildChatBodyInner(o, filtered, meta, lowQ) + fabHtml;
    const bar = scope.querySelector ? scope.querySelector('.wa-search-bar') : document.querySelector('.wa-search-bar');
    if (bar) {
      let cntEl = bar.querySelector('.wa-search-count');
      if (lowQ) {
        if (!cntEl) {
          cntEl = document.createElement('span');
          cntEl.className = 'wa-search-count';
          const closeBtn = bar.querySelector('.wa-search-close');
          bar.insertBefore(cntEl, closeBtn || null);
        }
        cntEl.textContent = filtered.length + ' نتيجة';
      } else if (cntEl) {
        cntEl.remove();
      }
    }
    afterRender(scope, { scroll: !lowQ, smooth: false });
    return true;
  }

  function scrollToBottom(rootEl, smooth) {
    const scope = rootEl || document;
    const body = scope.querySelector ? scope.querySelector('#waChatBody') : document.getElementById('waChatBody');
    if (!body) return;
    if (smooth && typeof body.scrollTo === 'function') {
      body.scrollTo({ top: body.scrollHeight, behavior: 'smooth' });
    } else {
      body.scrollTop = body.scrollHeight;
    }
  }

  function afterRender(rootEl, opts) {
    const scope = rootEl || document;
    const body = scope.querySelector ? scope.querySelector('#waChatBody') : document.getElementById('waChatBody');
    const fab = scope.querySelector ? scope.querySelector('#waScrollBottomBtn') : document.getElementById('waScrollBottomBtn');
    if (!body) return;
    const updateFab = () => {
      if (!fab) return;
      const dist = body.scrollHeight - body.scrollTop - body.clientHeight;
      fab.classList.toggle('show', dist > 140);
    };
    if (!body.dataset.waScrollBound) {
      body.dataset.waScrollBound = '1';
      body.addEventListener('scroll', updateFab, { passive: true });
    }
    if (opts?.scroll) {
      const smooth = Boolean(opts?.smooth);
      scrollToBottom(scope, smooth);
      requestAnimationFrame(() => {
        scrollToBottom(scope, smooth);
        updateFab();
      });
    } else {
      updateFab();
    }
  }

  const api = {
    esc,
    safeHttpUrl,
    senderColor,
    groupAvatarLabel,
    linkifySafeText,
    parsePostedMeta,
    formatChatTime,
    formatChatDateDivider,
    renderCheckmarkSvg,
    renderTailSvg,
    buildGroupMessages,
    getGroupMeta,
    renderHeader,
    renderSearchBar,
    renderLoadingState,
    renderEmptyState,
    renderMessageBubble,
    renderFooterComposer,
    renderChatShell,
    updateSearchResults,
    scrollToBottom,
    afterRender,
  };

  root.MasarWhatsAppChat = api;
})(typeof window !== 'undefined' ? window : globalThis);
