/* Masar Shared Image OCR (Tesseract.js ara+eng 2-pass) & Smart Duplicate-Merge Engine
 * Works identically on Mobile PWA and Desktop with zero API keys and zero backend dependency.
 * Supports:
 *   1) Single announcement / screenshot parsing & smart duplicate merge
 *   2) Multi-row exam hall & seat tables (Ibn Al-Haytham & general university tables)
 *      with bidi time-range fix, room-code/hall reconciliation, and batch 1-to-1 smart merge
 */
(function (root) {
  'use strict';

  const TESSERACT_CDN_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
  const MAX_CANVAS_PIXELS = 7_000_000;
  const ALLOWED_IMAGE_MIME = /^image\/(png|jpe?g|webp|gif|bmp)$/i;

  const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
  const ARABIC_INDIC_MAP = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  };

  const STOP_WORDS = new Set([
    'في', 'من', 'علي', 'على', 'الي', 'إلى', 'عن', 'مع', 'او', 'أو', 'ثم', 'هذا', 'هذه', 'ذلك', 'تلك',
    'هو', 'هي', 'تم', 'قد', 'لا', 'ما', 'ان', 'أن', 'إن', 'كل', 'بعد', 'قبل', 'حتى', 'يوم', 'الساعه',
    'الساعة', 'الموعد', 'الجديد', 'تنبيه', 'هام', 'مهم', 'اعلان', 'إعلان', 'تاجيل', 'تأجيل', 'تعديل',
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'will', 'new', 'due', 'date', 'time', 'note',
    'important', 'notice', 'update', 'updated', 'postponed', 'rescheduled', 'on', 'at', 'by', 'of', 'to', 'in',
  ]);

  const MONTH_MAP = {
    'يناير': 1, 'كانون الثاني': 1, 'jan': 1, 'january': 1,
    'فبراير': 2, 'شباط': 2, 'feb': 2, 'february': 2,
    'مارس': 3, 'اذار': 3, 'آذار': 3, 'mar': 3, 'march': 3,
    'ابريل': 4, 'أبريل': 4, 'نيسان': 4, 'apr': 4, 'april': 4,
    'مايو': 5, 'ايار': 5, 'أيار': 5, 'may': 5,
    'يونيو': 6, 'حزيران': 6, 'jun': 6, 'june': 6,
    'يوليو': 7, 'تموز': 7, 'jul': 7, 'july': 7,
    'اغسطس': 8, 'أغسطس': 8, 'اب': 8, 'آب': 8, 'aug': 8, 'august': 8,
    'سبتمبر': 9, 'ايلول': 9, 'أيلول': 9, 'sep': 9, 'sept': 9, 'september': 9,
    'اكتوبر': 10, 'أكتوبر': 10, 'تشرين الاول': 10, 'oct': 10, 'october': 10,
    'نوفمبر': 11, 'تشرين الثاني': 11, 'nov': 11, 'november': 11,
    'ديسمبر': 12, 'كانون الاول': 12, 'dec': 12, 'december': 12,
  };

  const FLOOR_WORD_TO_NUM = {
    ground: '0', first: '1', second: '2', third: '3', fourth: '4', fifth: '5',
    '0': '0', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5',
  };
  const FLOOR_NUM_TO_WORD = {
    '0': 'Ground', '1': 'First', '2': 'Second', '3': 'Third', '4': 'Fourth', '5': 'Fifth',
  };

  function toAsciiDigits(str) {
    return String(str || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] || ch);
  }

  function normalizeArabic(str) {
    return toAsciiDigits(str)
      .replace(ARABIC_DIACRITICS_RE, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي');
  }

  function normalizeTitle(str) {
    return normalizeArabic(str)
      .toLowerCase()
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeAcademicName(str) {
    let s = normalizeTitle(str);
    if (!s) return '';
    s = s
      .replace(/\bامتحان\s+الفاينال\b|\bامتحان\s+فاينال\b|\bفاينال\b|\bفاينل\b|\bfinal\s+exam\b|\bfinals?\b/g, ' ')
      .replace(/\b(?:fall|spring|summer|winter)\s*(?:20)?\d{2}\b/g, ' ')
      .replace(/\bterm\s*\d+\b/g, ' ')
      .replace(/\banu\b/g, ' ')
      .replace(/\bintroduction\b/g, 'intro')
      .replace(/\bprogramming\s+(?:ii|2)\b/g, 'programming 2')
      .replace(/\bprogramming\s+(?:i|1)\b/g, 'programming 1')
      .replace(/\bsciences\b/g, 'science')
      .replace(/\bsystems\b/g, 'system')
      .replace(/\bstructures\b/g, 'structure')
      .replace(/\bcomputer\s+and\s+data\s+science\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return s;
  }

  function contentTokens(str) {
    const norm = normalizeTitle(str);
    if (!norm) return [];
    const seen = new Set();
    const out = [];
    for (const tok of norm.split(' ')) {
      if (!tok || STOP_WORDS.has(tok)) continue;
      if (tok.length === 1 && !/^\d$/.test(tok)) continue;
      if (!seen.has(tok)) {
        seen.add(tok);
        out.push(tok);
      }
    }
    return out;
  }

  function tokenSimilarity(a, b) {
    const ta = contentTokens(a);
    const tb = contentTokens(b);
    if (!ta.length || !tb.length) return 0;
    const setA = new Set(ta);
    const setB = new Set(tb);
    let inter = 0;
    for (const tok of setA) {
      if (setB.has(tok)) inter++;
    }
    if (inter === 0) return 0;
    const union = setA.size + setB.size - inter;
    const jaccard = inter / union;
    const overlap = inter / Math.min(setA.size, setB.size);
    return Math.round(Math.max(jaccard, overlap * 0.85) * 1000) / 1000;
  }

  function pad2(n) {
    return ('0' + n).slice(-2);
  }

  function safeHttpUrl(u) {
    const s = String(u || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  function to24h(hhStr, mmStr, merStr) {
    let hh = parseInt(hhStr, 10);
    const mm = parseInt(mmStr, 10);
    if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
    const mer = String(merStr || '').toLowerCase();
    if ((mer === 'pm' || mer === 'م' || mer === 'مساء') && hh < 12) hh += 12;
    if ((mer === 'am' || mer === 'ص' || mer === 'صباحا') && hh === 12) hh = 0;
    return pad2(hh) + ':' + pad2(mm);
  }

  function extractTimeRange(asciiText) {
    const txt = toAsciiDigits(asciiText);
    // 1. Bidi-reordered RTL table pattern: "AM - 12:30 PM 11:30" (means 11:30 AM - 12:30 PM)
    const bidi = txt.match(/\b(AM|PM)\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s+(\d{1,2}):(\d{2})\b/i);
    if (bidi) {
      const start = to24h(bidi[5], bidi[6], bidi[1]);
      const end = to24h(bidi[2], bidi[3], bidi[4]);
      if (start && end) return { start, end, raw: bidi[0] };
    }
    // 2. Standard order: "11:30 AM - 12:30 PM" or "11:30 - 13:30"
    const std = txt.match(/\b(\d{1,2}):(\d{2})\s*(AM|PM|ص|م)?\s*(?:[-–—]|to|إلى|الي|حتى)\s*(\d{1,2}):(\d{2})\s*(AM|PM|ص|م)?\b/i);
    if (std) {
      const start = to24h(std[1], std[2], std[3] || '');
      const end = to24h(std[4], std[5], std[6] || '');
      if (start && end) return { start, end, raw: std[0] };
    }
    return { start: '', end: '', raw: '' };
  }

  function extractTime(asciiText) {
    const rng = extractTimeRange(asciiText);
    if (rng.start) return rng.start;
    const m1 = asciiText.match(/(?:الساعة|الساعه|at|@)?\s*(\d{1,2})\s*[:.]\s*(\d{2})\s*(am|pm|ص|م|مساء|صباحا)?/i);
    if (m1) {
      const t = to24h(m1[1], m1[2], m1[3] || '');
      if (t) return t;
    }
    const m2 = asciiText.match(/(?:الساعة|الساعه|at)\s+(\d{1,2})\s*(am|pm|ص|م|مساء|صباحا)?/i);
    if (m2) {
      const t = to24h(m2[1], '00', m2[2] || '');
      if (t) return t;
    }
    return '';
  }

  function detectTaskType(normText) {
    if (/\b(?:quiz|quizzes)\b|كويز|اختبار\s*قصير/.test(normText)) return 'quiz';
    if (/\b(?:final|midterm|exam|exams)\b|فاينال|فاينل|ميدتيرم|ميدترم|امتحان|اختبار/.test(normText)) return 'exam';
    if (/\b(?:project|capstone|presentation)\b|مشروع|برزنتيشن|مناقشه/.test(normText)) return 'project';
    if (/\b(?:grades?|marks?|scores?|results?)\b|درجات|درجه|نتيجه|النتائج|اعمال\s*السنه/.test(normText)) return 'grade';
    if (/\b(?:assignment|homework|hw|sheet|task|submit|submission|deadline)\b|تكليف|واجب|شيت|تسليم|هومورك/.test(normText)) return 'assignment';
    if (/\b(?:lecture|slides?|chapter|lab|section|tutorial)\b|محاضره|سلايد|شرح|لاب|سكشن|شابتر/.test(normText)) return 'material';
    return 'announcement';
  }

  function matchCourse(rawText, courses) {
    if (!Array.isArray(courses) || !courses.length) return '';
    const normFull = normalizeAcademicName(rawText) || normalizeTitle(rawText);
    const upperRaw = toAsciiDigits(rawText).toUpperCase();
    let bestId = '';
    let bestScore = 0;
    for (const c of courses) {
      if (!c || !c.id) continue;
      let score = 0;
      const code = String(c.code || '').trim().toUpperCase();
      if (code && code.length >= 2) {
        const escapedCode = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp('\\b' + escapedCode + '\\b').test(upperRaw)) {
          score += 5;
        }
      }
      const cNameNorm = normalizeAcademicName(c.name || '') || normalizeTitle(c.name || '');
      if (cNameNorm && normFull.includes(cNameNorm)) {
        score += 4;
      } else {
        const sim = tokenSimilarity(cNameNorm, normFull);
        if (sim >= 0.6) score += sim * 4;
        else {
          const toks = contentTokens(cNameNorm);
          if (toks.length) {
            const hits = toks.filter((t) => normFull.includes(t)).length;
            if (hits === toks.length) score += 3;
            else if (hits >= 1 && hits / toks.length >= 0.5) score += 1.5;
          }
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = String(c.id);
      }
    }
    return bestScore >= 1.5 ? bestId : '';
  }

  function isValidYmd(y, m, d) {
    if (y < 2020 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function extractDueDay(asciiText, normText, nowDate) {
    const base = nowDate instanceof Date && !isNaN(nowDate.getTime()) ? nowDate : new Date();
    const baseY = base.getFullYear();

    const iso = asciiText.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (iso) {
      const y = parseInt(iso[1], 10), m = parseInt(iso[2], 10), d = parseInt(iso[3], 10);
      if (isValidYmd(y, m, d)) return y + '-' + pad2(m) + '-' + pad2(d);
    }

    const dmy = asciiText.match(/\b(\d{1,2})[-/.](\d{1,2})(?:[-/.](20\d{2}|\d{2}))?\b/);
    if (dmy) {
      const d = parseInt(dmy[1], 10);
      const m = parseInt(dmy[2], 10);
      let y = dmy[3] ? parseInt(dmy[3], 10) : baseY;
      if (y < 100) y += 2000;
      if (isValidYmd(y, m, d)) return y + '-' + pad2(m) + '-' + pad2(d);
    }

    const monthNames = Object.keys(MONTH_MAP).sort((a, b) => b.length - a.length);
    const monthAlt = monthNames.map((k) => k.replace(/\s+/g, '\\s+')).join('|');
    const dm = normText.match(new RegExp('\\b(\\d{1,2})\\s+(?:من\\s+)?(' + monthAlt + ')(?:\\s+(20\\d{2}))?\\b', 'i'));
    if (dm) {
      const d = parseInt(dm[1], 10);
      const mKey = dm[2].toLowerCase().replace(/\s+/g, ' ');
      const m = MONTH_MAP[mKey];
      const y = dm[3] ? parseInt(dm[3], 10) : baseY;
      if (m && isValidYmd(y, m, d)) return y + '-' + pad2(m) + '-' + pad2(d);
    }
    const md = normText.match(new RegExp('\\b(' + monthAlt + ')\\s+(\\d{1,2})(?:,?\\s+(20\\d{2}))?\\b', 'i'));
    if (md) {
      const mKey = md[1].toLowerCase().replace(/\s+/g, ' ');
      const m = MONTH_MAP[mKey];
      const d = parseInt(md[2], 10);
      const y = md[3] ? parseInt(md[3], 10) : baseY;
      if (m && isValidYmd(y, m, d)) return y + '-' + pad2(m) + '-' + pad2(d);
    }

    const addDays = (n) => {
      const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + n, 12, 0, 0);
      return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
    };
    if (/بعد\s*بكره|بعد\s*غد|day\s*after\s*tomorrow/.test(normText)) return addDays(2);
    if (/بكره|غدا|\btomorrow\b/.test(normText)) return addDays(1);
    if (/اليوم|النهارده|النهاردة|\btoday\b/.test(normText)) return addDays(0);

    return '';
  }

  function buildIsoFromLocal(day, time) {
    if (!day) return '';
    const t = time || '23:59';
    const d = new Date(day + 'T' + t);
    return isNaN(d.getTime()) ? '' : d.toISOString();
  }

  function localDayFromIso(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function reconcileRoomAndHall(rawHall, rawRoomCode) {
    const hRaw = toAsciiDigits(String(rawHall || '').trim());
    const cRaw = toAsciiDigits(String(rawRoomCode || '').trim());

    // Normalize common OCR typos in room-code prefix (e.g. "Cc-2-11" -> "C-2-11", "D-2-l14" -> "D-2-l14")
    const codeMatch = cRaw.match(/\b([A-Za-z]){1,2}\s*[-–—]\s*([0-9])\s*[-–—]\s*([A-Za-z0-9]{1,4})\b/);
    const codeBldg = codeMatch ? codeMatch[1].toUpperCase() : '';
    const codeFloor = codeMatch ? codeMatch[2] : '';
    const codeRoom = codeMatch ? codeMatch[3].toUpperCase() : '';

    const hallMatch = hRaw.match(
      /(?:Building|Build|Buld|Bldg|Bld)\s*([A-Za-z])\s*[-–—,]?\s*(Ground|First|Second|Third|Fourth|Fifth|\d+)\s*(?:Floor|Flr|Fl)\s*[-–—,]?\s*(?:Room|Rm|Hall)\s*([A-Za-z0-9]{1,4})/i
    );
    if (hallMatch) {
      const bldg = hallMatch[1].toUpperCase();
      const flKey = hallMatch[2].toLowerCase();
      const floorNum = FLOOR_WORD_TO_NUM[flKey] || (codeFloor || '');
      const floorWord = FLOOR_NUM_TO_WORD[floorNum] || hallMatch[2];
      let room = hallMatch[3].toUpperCase();

      // Fix Tesseract L <-> 1 / 1L confusions by cross-checking hall room vs code room
      const cleanCodeRoom = codeRoom.replace(/^1L(\d)$/, 'L$1').replace(/^L1(\d)$/, 'L$1').replace(/^I(\d)$/, 'L$1');
      if (/^L\d$/.test(cleanCodeRoom) && (room === '1' + cleanCodeRoom[1] || room === 'I' + cleanCodeRoom[1] || room === '1' || room === '11')) {
        room = cleanCodeRoom;
      } else if (/^L\d$/.test(room)) {
        // Hall room is clean L# — trust it over noisy code
      } else if (/^1(\d)$/.test(room) && /^L\d$/.test(cleanCodeRoom)) {
        room = cleanCodeRoom;
      } else if (/^1(\d)$/.test(room) && /^1(\d)$/.test(codeRoom) && room[1] === codeRoom[1]) {
        // Both read "1#" (e.g. "Room 17" + "C-1-17" or "Cc-2-11" + "Room L1") -> L#
        room = 'L' + room[1];
      }

      const roomCode = (floorNum !== '' ? `${bldg}-${floorNum}-${room}` : `${bldg}-${room}`);
      const hallName = `Building ${bldg} - ${floorWord} Floor - Room ${room}`;
      return { roomCode, hallName, location: `${roomCode} · ${hallName}` };
    }

    if (codeMatch) {
      const fixedRoom = codeRoom.replace(/^1L(\d)$/, 'L$1').replace(/^L1(\d)$/, 'L$1').replace(/^I(\d)$/, 'L$1');
      const roomCode = `${codeBldg}-${codeFloor}-${fixedRoom}`;
      return { roomCode, hallName: hRaw || '', location: hRaw ? `${roomCode} · ${hRaw}` : roomCode };
    }

    // Fallback for Arabic halls (مدرج / قاعة / لجنة)
    const arHall = hRaw.match(/((?:مدرج|قاعة|قاعه|لجنة|لجنه|معمل|مبنى|مبني)\s*[^\s|,]{1,20}(?:\s+[^\s|,]{1,12})?)/i);
    if (arHall) {
      const hallName = arHall[1].trim();
      return { roomCode: '', hallName, location: hallName };
    }

    return { roomCode: '', hallName: hRaw, location: hRaw };
  }

  function looksLikeLatinExamTable(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let hits = 0;
    for (const l of lines) {
      const asc = toAsciiDigits(l);
      const hasDate = /\b\d{1,2}\/\d{1,2}\/20\d{2}\b|\b20\d{2}-\d{1,2}-\d{1,2}\b/.test(asc);
      const hasCue = /(?:Buld|Bldg|Building|Room|Floor|Hall)\b|\b(?:AM|PM)\b/i.test(asc);
      if (hasDate && hasCue) hits++;
    }
    return hits >= 2;
  }

  function parseExamTable(rawText, courses, existingTasks, semesterId, nowDate) {
    const cleanRaw = String(rawText || '').replace(/\r\n?/g, '\n');
    const lines = cleanRaw.split('\n').map((l) => l.trim()).filter(Boolean);
    const parsedRows = [];

    for (const rawLine of lines) {
      const asc = toAsciiDigits(rawLine);
      // Skip print-timestamp / header lines
      if (/نظام\s+ابن\s+الهيثم|ادار[ةهء]\s+ش[ئك]ون|التاريخ.*المقرر|المقعد.*ملاحظات/.test(rawLine)) continue;

      // Must contain an explicit exam date (DD/MM/YYYY or YYYY-MM-DD)
      const dateMatch = asc.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/) || asc.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
      if (!dateMatch) continue;

      let dueDay = '';
      if (dateMatch[1].length === 4) {
        const y = parseInt(dateMatch[1], 10), m = parseInt(dateMatch[2], 10), d = parseInt(dateMatch[3], 10);
        if (isValidYmd(y, m, d)) dueDay = `${y}-${pad2(m)}-${pad2(d)}`;
      } else {
        const d = parseInt(dateMatch[1], 10), m = parseInt(dateMatch[2], 10), y = parseInt(dateMatch[3], 10);
        if (isValidYmd(y, m, d)) dueDay = `${y}-${pad2(m)}-${pad2(d)}`;
      }
      if (!dueDay) continue;

      const timeRange = extractTimeRange(asc);
      const seatMatch = asc.match(/^\s*(\d{3,6})\b/) || asc.match(/\b(\d{4,6})\b/);
      const hasHallCue = /(?:Buld|Bldg|Building|Build|Room|Hall|Floor|مدرج|قاعة|قاعه|لجنة|لجنه)/i.test(asc);
      if (!timeRange.start && !hasHallCue) continue;

      const seatNumber = seatMatch ? seatMatch[1] : '';

      // Extract raw hall text (Buld/Building ... Room ...)
      const hallMatch = asc.match(/((?:Building|Build|Buld|Bldg|Bld)\s*[A-Za-z][^|]*?(?:Room|Rm|Hall)\s*[A-Za-z0-9]{1,4})/i);
      const rawHall = hallMatch ? hallMatch[1].trim() : '';

      // Extract raw room code token (e.g. D-2-L4, D-2-l14, C-1-1L8, Cc-2-11)
      const codeTokenMatch = asc.match(/\b([A-Za-z]{1,2}\s*[-–—]\s*\d\s*[-–—]\s*[A-Za-z0-9]{1,4})\b/);
      const rawRoomCode = codeTokenMatch ? codeTokenMatch[1].trim() : '';

      const { roomCode, hallName, location } = reconcileRoomAndHall(rawHall, rawRoomCode);

      // Strip extracted fields to cleanly isolate courseName + courseCode
      let rest = asc
        .replace(dateMatch[0], ' ')
        .replace(timeRange.raw || '____NOMATCH____', ' ')
        .replace(rawHall || '____NOMATCH____', ' ')
        .replace(rawRoomCode || '____NOMATCH____', ' ');
      if (seatMatch) rest = rest.replace(new RegExp('\\b' + seatMatch[1] + '\\b'), ' ');
      rest = rest.replace(/\s+/g, ' ').trim();

      // Extract course code at the end of rest (e.g. "ANU x61", "MTH 112", "DSC 131", "CIS 111")
      let courseCode = '';
      let courseName = rest;
      const ccMatch = rest.match(/\b([A-Za-z]{2,4}\s*[-–—]?\s*[xX\d]\d{2,3})\b\s*$/);
      if (ccMatch) {
        courseCode = ccMatch[1].replace(/\s+/g, ' ').trim();
        courseName = rest.slice(0, ccMatch.index).trim();
      }
      courseName = courseName.replace(/^[-–—:·•\s]+|[-–—:·•\s]+$/g, '').trim();
      if (!courseName) continue;

      const dueTime = timeRange.start || '11:30';
      const endTime = timeRange.end || '';
      const dueAt = buildIsoFromLocal(dueDay, dueTime);
      const courseId = matchCourse(courseName + ' ' + courseCode, courses);

      const locParts = [];
      if (hallName) locParts.push(`المبنى: ${hallName}`);
      if (roomCode) locParts.push(`القاعة: ${roomCode}`);
      if (seatNumber) locParts.push(`رقم المقعد: ${seatNumber}`);
      const metaParts = [];
      if (courseCode) metaParts.push(`كود المقرر: ${courseCode}`);
      if (timeRange.start && timeRange.end) metaParts.push(`الوقت: من ${timeRange.start} إلى ${timeRange.end}`);
      const notes = [locParts.join(' | '), metaParts.join(' | ')].filter(Boolean).join('\n');

      parsedRows.push({
        dueDay,
        dueTime,
        endTime,
        dueAt,
        courseCode,
        courseName,
        hallName,
        roomCode,
        seatNumber,
        location,
        courseId,
        type: 'exam',
        title: `امتحان الفاينال — ${courseName}`,
        notes,
        rawLine,
        matchedTaskId: '',
        matchedTaskTitle: '',
        matchScore: 0,
        action: 'create',
      });
    }

    // Score every (row, existingTask) pair and perform greedy 1-to-1 assignment
    const candidates = (Array.isArray(existingTasks) ? existingTasks : []).filter((t) => {
      if (!t || !t.id) return false;
      if (semesterId && t.semesterId && t.semesterId !== semesterId) return false;
      const tp = String(t.type || '');
      if (tp === 'material' || tp === 'grade') return false;
      return true;
    });

    const pairs = [];
    for (let ri = 0; ri < parsedRows.length; ri++) {
      const row = parsedRows[ri];
      const rowNorm = normalizeAcademicName(row.courseName);
      for (let ti = 0; ti < candidates.length; ti++) {
        const task = candidates[ti];
        const taskDay = localDayFromIso(task.dueAt);
        const courseObj = (Array.isArray(courses) ? courses : []).find((c) => c && c.id === task.courseId);
        const taskNorm = normalizeAcademicName(`${task.title || ''} ${courseObj?.name || ''}`);
        const sim = tokenSimilarity(rowNorm, taskNorm);
        let score = sim * 0.55;
        if (taskDay && taskDay === row.dueDay && task.type === 'exam') score += 0.45;
        else if (taskDay && taskDay === row.dueDay) score += 0.25;
        if (row.courseId && task.courseId && row.courseId === task.courseId) score += 0.15;
        score = Math.round(Math.min(1, score) * 100) / 100;
        if (score >= 0.45) pairs.push({ ri, ti, score });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    const usedRows = new Set();
    const usedTasks = new Set();
    for (const p of pairs) {
      if (usedRows.has(p.ri) || usedTasks.has(p.ti)) continue;
      usedRows.add(p.ri);
      usedTasks.add(p.ti);
      const task = candidates[p.ti];
      parsedRows[p.ri].matchedTaskId = String(task.id);
      parsedRows[p.ri].matchedTaskTitle = String(task.title || '');
      parsedRows[p.ri].matchScore = p.score;
      parsedRows[p.ri].action = 'merge';
    }

    return parsedRows;
  }

  function computeRowMergePreview(existingTask, row) {
    const ex = existingTask || {};
    const r = row || {};
    const prevDue = String(ex.dueAt || '');
    const nextDue = String(r.dueAt || prevDue || '');
    const prevDay = localDayFromIso(prevDue);
    const nextDay = r.dueDay || localDayFromIso(nextDue);
    const deadlineChanged = Boolean(nextDue && prevDue !== nextDue && prevDay !== nextDay);
    const prevLoc = String(ex.location || '').trim();
    const nextLoc = String(r.location || prevLoc || '').trim();
    const prevSeat = String(ex.seatNumber || '').trim();
    const nextSeat = String(r.seatNumber || prevSeat || '').trim();

    const exNotes = String(ex.notes || '').trim();
    const exNormLines = new Set(exNotes.split(/\r?\n/).map((l) => normalizeTitle(l)).filter(Boolean));
    const addLines = [];
    for (const line of String(r.notes || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
      const nl = normalizeTitle(line);
      if (!nl || exNormLines.has(nl)) continue;
      // Also skip if exact hall/seat values are already recorded in notes
      if (line.includes('رقم المقعد:') && r.seatNumber && exNotes.includes(r.seatNumber) && r.roomCode && exNotes.includes(r.roomCode)) continue;
      if (line.startsWith('الوقت:') && exNotes.includes('الوقت:')) continue;
      exNormLines.add(nl);
      addLines.push(line);
    }

    const mergedNotes = [exNotes, addLines.join('\n')].filter(Boolean).join('\n').slice(0, 4000);
    const nextCourseId = String(ex.courseId || r.courseId || '');
    const patch = {
      courseId: nextCourseId,
      location: nextLoc,
      seatNumber: nextSeat,
      notes: mergedNotes,
    };
    if (r.dueAt && (!prevDue || prevDay !== nextDay)) patch.dueAt = r.dueAt;

    return {
      deadlineChanged,
      previousDueAt: prevDue,
      nextDueAt: patch.dueAt || prevDue,
      locationChanged: nextLoc !== prevLoc,
      seatChanged: nextSeat !== prevSeat,
      notesChanged: mergedNotes !== exNotes,
      hasChanges: Boolean(deadlineChanged || nextLoc !== prevLoc || nextSeat !== prevSeat || mergedNotes !== exNotes || nextCourseId !== String(ex.courseId || '')),
      patch,
    };
  }

  function pickTitle(lines) {
    if (!lines.length) return '';
    const genericRe = /^(?:تنبيه\s*هام|مهم\s*جدا|اعلان|إعلان|notice|announcement|important|update)\s*[-:–—]*$/i;
    const taskCueRe = /كويز|امتحان|فاينال|فاينل|ميدتيرم|ميدترم|شيت|تكليف|واجب|مشروع|تسليم|محاضره|محاضرة|لاب|سكشن|درجات|quiz|exam|midterm|final|assignment|project|sheet|homework|lecture|lab|grade/i;
    const candidates = lines
      .map((l) => l.replace(/^[-•*▪◦\d.)\]]+\s*/, '').trim())
      .filter((l) => l && !/^https?:\/\//i.test(l) && !genericRe.test(normalizeArabic(l)));
    if (!candidates.length) return lines[0].slice(0, 140);
    const preferred = candidates.find((l) => l.length >= 6 && l.length <= 140 && taskCueRe.test(normalizeArabic(l)));
    if (preferred) return preferred.slice(0, 140);
    return candidates[0].slice(0, 140);
  }

  function parseAcademicText(rawText, courses, nowDate) {
    const cleanRaw = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    const asciiText = toAsciiDigits(cleanRaw);
    const normFull = normalizeArabic(cleanRaw).toLowerCase();
    const lines = cleanRaw.split('\n').map((l) => l.trim()).filter(Boolean);

    const urlMatches = asciiText.match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
    const urls = [];
    for (const u of urlMatches) {
      const s = safeHttpUrl(u.replace(/[.,;]+$/, ''));
      if (s && !urls.includes(s)) urls.push(s);
    }

    const requirements = [];
    for (const line of lines) {
      const m = line.match(/^(?:[-•*▪◦]|\d+[.)\-\]])\s+(.+)$/);
      if (m && m[1].trim().length >= 3) {
        const item = m[1].trim().slice(0, 240);
        if (!requirements.some((r) => normalizeTitle(r) === normalizeTitle(item))) {
          requirements.push(item);
        }
      }
    }

    const type = detectTaskType(normFull);
    const courseId = matchCourse(cleanRaw, courses);
    const isNoDue = type === 'material' || type === 'grade';
    const dueDay = isNoDue ? '' : extractDueDay(asciiText, normFull, nowDate);
    const dueTime = isNoDue ? '' : (extractTime(asciiText) || (dueDay ? '23:59' : ''));
    const dueAt = isNoDue ? '' : buildIsoFromLocal(dueDay, dueTime);
    const title = pickTitle(lines);

    const hallMatch = asciiText.match(/((?:Building|Build|Buld|Bldg|Bld)\s*[A-Za-z][^|\n]*?(?:Room|Rm|Hall)\s*[A-Za-z0-9]{1,4})/i);
    const codeMatch = asciiText.match(/\b([A-Za-z]{1,2}\s*[-–—]\s*\d\s*[-–—]\s*[A-Za-z0-9]{1,4})\b/);
    const { location } = reconcileRoomAndHall(hallMatch ? hallMatch[1] : '', codeMatch ? codeMatch[1] : '');
    const seatMatch = asciiText.match(/(?:مقعد|المقعد|جلوس|seat)\s*[:#：]?\s*(\d{2,6})/i);
    const seatNumber = seatMatch ? seatMatch[1] : '';

    return {
      title,
      type,
      courseId,
      dueDay,
      dueTime,
      dueAt,
      location,
      seatNumber,
      requirements: requirements.slice(0, 12),
      urls: urls.slice(0, 10),
      notes: cleanRaw.slice(0, 4000),
    };
  }

  function findBestMatches(parsed, tasks, semesterId) {
    if (!parsed || !Array.isArray(tasks) || !tasks.length) return [];
    const pTitle = String(parsed.title || '');
    const pType = String(parsed.type || '');
    const pCourse = String(parsed.courseId || '');
    const results = [];

    for (const task of tasks) {
      if (!task || !task.id) continue;
      if (semesterId && task.semesterId && task.semesterId !== semesterId) continue;

      const exType = String(task.type || 'assignment');
      const exIsSpecial = exType === 'material' || exType === 'grade';
      const pIsSpecial = pType === 'material' || pType === 'grade';
      if (exIsSpecial !== pIsSpecial) continue;

      if (pCourse && task.courseId && task.courseId !== pCourse) continue;

      const exTitle = String(task.title || '');
      const titleNormIn = normalizeTitle(pTitle);
      const titleNormEx = normalizeTitle(exTitle);

      let score = 0;
      if (titleNormIn && titleNormEx && titleNormIn === titleNormEx) {
        score = 0.95;
      } else {
        score = Math.max(
          tokenSimilarity(pTitle, exTitle),
          tokenSimilarity(pTitle + ' ' + String(parsed.notes || '').slice(0, 200), exTitle) * 0.85
        );
      }

      if (pCourse && task.courseId && task.courseId === pCourse) score += 0.12;
      if (pType && exType === pType) score += 0.10;
      if (parsed.dueDay && localDayFromIso(task.dueAt) === parsed.dueDay) score += 0.20;

      const inNums = new Set((toAsciiDigits(pTitle).match(/\d+/g) || []));
      const exNums = new Set((toAsciiDigits(exTitle).match(/\d+/g) || []));
      for (const n of inNums) {
        if (exNums.has(n)) {
          score += 0.08;
          break;
        }
      }

      score = Math.round(Math.min(1, score) * 100) / 100;
      if (score >= 0.32) {
        results.push({ task, score });
      }
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, 8);
  }

  function computeMergePreview(existingTask, parsed, edited) {
    const ex = existingTask || {};
    const ed = edited || parsed || {};
    const prevDue = String(ex.dueAt || '');
    const nextDue = String(ed.dueAt !== undefined ? ed.dueAt : (parsed?.dueAt || ''));
    const deadlineChanged = Boolean(nextDue && prevDue !== nextDue);
    const deadlineUpdatedFrom = Boolean(prevDue && nextDue && prevDue !== nextDue);

    const exNotesNormLines = new Set(
      String(ex.notes || '')
        .split(/\r?\n/)
        .map((l) => normalizeTitle(l))
        .filter(Boolean)
    );
    const exTitleNorm = normalizeTitle(ex.title || '');
    if (exTitleNorm) exNotesNormLines.add(exTitleNorm);

    const incomingLines = String(ed.notes !== undefined ? ed.notes : (parsed?.notes || ''))
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const extraNotesLines = [];
    const seenIncoming = new Set();
    for (const line of incomingLines) {
      const nl = normalizeTitle(line);
      const isUrl = /^https?:\/\//i.test(line);
      const key = isUrl ? line.toLowerCase() : nl;
      if (!key) continue;
      if (isUrl) {
        if (String(ex.notes || '').includes(line) || seenIncoming.has(key)) continue;
      } else {
        if (exNotesNormLines.has(nl) || seenIncoming.has(key)) continue;
      }
      seenIncoming.add(key);
      extraNotesLines.push(line);
    }

    for (const u of (parsed?.urls || [])) {
      const safeU = safeHttpUrl(u);
      if (safeU && !String(ex.notes || '').includes(safeU) && !extraNotesLines.includes(safeU)) {
        extraNotesLines.push(safeU);
      }
    }

    const mergedNotesParts = [];
    if (String(ex.notes || '').trim()) mergedNotesParts.push(String(ex.notes || '').trim());
    if (extraNotesLines.length) {
      mergedNotesParts.push('— معلومات إضافية من صورة —\n' + extraNotesLines.join('\n'));
    }
    const mergedNotes = mergedNotesParts.join('\n\n').slice(0, 4000);

    const exReqs = Array.isArray(ex.requirements) ? ex.requirements : [];
    const exReqNorms = new Set(exReqs.map((r) => normalizeTitle(typeof r === 'string' ? r : (r?.text || ''))));
    const inReqs = Array.isArray(ed.requirements) ? ed.requirements : (parsed?.requirements || []);
    const newRequirements = [];
    for (const r of inReqs) {
      const txt = String(typeof r === 'string' ? r : (r?.text || '')).trim().slice(0, 240);
      const nr = normalizeTitle(txt);
      if (!txt || !nr || exReqNorms.has(nr)) continue;
      exReqNorms.add(nr);
      newRequirements.push(txt);
    }

    const nextCourseId = String(ex.courseId || ed.courseId || parsed?.courseId || '');
    const courseFilled = !ex.courseId && Boolean(nextCourseId);

    const exType = String(ex.type || '');
    const inType = String(ed.type || parsed?.type || '');
    const nextType = (!exType || exType === 'announcement') && inType && inType !== 'announcement'
      ? inType
      : (exType || inType || 'assignment');
    const typeFilled = nextType !== exType && Boolean(nextType);

    const nextLoc = String(ed.location || parsed?.location || ex.location || '').trim();
    const nextSeat = String(ed.seatNumber || parsed?.seatNumber || ex.seatNumber || '').trim();

    const patch = {
      courseId: nextCourseId,
      type: nextType,
      notes: mergedNotes,
      newRequirements,
    };
    if (nextDue) patch.dueAt = nextDue;
    if (nextLoc) patch.location = nextLoc;
    if (nextSeat) patch.seatNumber = nextSeat;

    return {
      deadlineChanged,
      deadlineUpdatedFrom,
      previousDueAt: prevDue,
      nextDueAt: nextDue || prevDue,
      extraNotesLines,
      newRequirements,
      courseFilled,
      typeFilled,
      hasChanges: Boolean(deadlineChanged || extraNotesLines.length || newRequirements.length || courseFilled || typeFilled || (nextLoc && nextLoc !== ex.location) || (nextSeat && nextSeat !== ex.seatNumber)),
      patch,
    };
  }

  let tesseractPromise = null;
  function loadTesseract() {
    if (root.Tesseract && typeof root.Tesseract.createWorker === 'function') {
      return Promise.resolve(root.Tesseract);
    }
    if (tesseractPromise) return tesseractPromise;
    tesseractPromise = new Promise((resolve, reject) => {
      if (typeof document === 'undefined') {
        reject(new Error('المتصفح غير متاح لتشغيل محرك قراءة الصور'));
        return;
      }
      const existing = document.querySelector('script[data-masar-tesseract="1"]');
      if (existing) {
        existing.addEventListener('load', () => {
          if (root.Tesseract) resolve(root.Tesseract);
          else reject(new Error('تعذر تحميل محرك قراءة الصور'));
        });
        existing.addEventListener('error', () => reject(new Error('تعذر الاتصال بخادم محرك قراءة الصور')));
        return;
      }
      const s = document.createElement('script');
      s.src = TESSERACT_CDN_URL;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.dataset.masarTesseract = '1';
      s.onload = () => {
        if (root.Tesseract && typeof root.Tesseract.createWorker === 'function') {
          resolve(root.Tesseract);
        } else {
          tesseractPromise = null;
          reject(new Error('تعذر تهيئة محرك Tesseract.js'));
        }
      };
      s.onerror = () => {
        tesseractPromise = null;
        reject(new Error('تعذر تحميل محرك قراءة الصور — تأكد من الاتصال بالإنترنت في أول استخدام'));
      };
      document.head.appendChild(s);
    });
    return tesseractPromise;
  }

  async function preprocessImageToCanvas(fileOrBlob) {
    if (!fileOrBlob) throw new Error('اختر صورة أولاً');
    if (fileOrBlob.size > MAX_IMAGE_BYTES) {
      throw new Error('حجم الصورة أكبر من الحد المسموح (15 MB)');
    }
    if (fileOrBlob.type && !ALLOWED_IMAGE_MIME.test(fileOrBlob.type)) {
      throw new Error('صيغة الملف غير مدعومة — استخدم PNG أو JPG أو WebP');
    }
    const imgUrl = URL.createObjectURL(fileOrBlob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
        el.src = imgUrl;
      });
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      if (!natW || !natH) throw new Error('أبعاد الصورة غير صالحة');

      // Upscale small screenshots up to 3x (capped for mobile memory safety) so thin L / 1 / 8 glyphs stay sharp
      let scale = 1;
      if (natW < 1600) scale = Math.min(3, 2800 / natW);
      else if (natW > 2800) scale = 2800 / natW;
      const maxScaleByPixels = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, natW * natH));
      if (scale > maxScaleByPixels) scale = Math.max(1, maxScaleByPixels);
      const w = Math.round(natW * scale);
      const h = Math.round(natH * scale);

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);

      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      let sum = 0;
      const pxCount = w * h;
      for (let i = 0; i < d.length; i += 4) {
        sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      }
      const avg = sum / Math.max(1, pxCount);
      // Only invert dark-mode screenshots; on clean light tables keep crisp native tones so glyphs aren't degraded
      if (avg < 110) {
        for (let i = 0; i < d.length; i += 4) {
          let g = 255 - (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
          g = Math.max(0, Math.min(255, (g - 128) * 1.25 + 128));
          d[i] = d[i + 1] = d[i + 2] = g;
        }
        ctx.putImageData(imgData, 0, 0);
      } else if (avg < 195) {
        for (let i = 0; i < d.length; i += 4) {
          let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          g = Math.max(0, Math.min(255, (g - 128) * 1.15 + 128));
          d[i] = d[i + 1] = d[i + 2] = g;
        }
        ctx.putImageData(imgData, 0, 0);
      }
      return canvas;
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  async function extractTextFromImage(fileOrBlob, opts) {
    const options = opts || {};
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const langs = options.langs || 'ara+eng';

    onProgress({ status: 'loading_engine', progress: 5, label: 'جاري تحميل محرك قراءة الصور...' });
    const [Tesseract, canvas] = await Promise.all([
      loadTesseract(),
      preprocessImageToCanvas(fileOrBlob),
    ]);

    onProgress({ status: 'initializing', progress: 18, label: 'جاري تهيئة قراءة العربي والإنجليزي (قد يأخذ ثوانٍ أول مرة)...' });
    const runPass = async (passLangs, basePct, spanPct, labelPrefix) => {
      const worker = await Tesseract.createWorker(passLangs, 1, {
        logger: (m) => {
          if (!m) return;
          const p = typeof m.progress === 'number' ? m.progress : 0;
          if (m.status === 'loading language traineddata') {
            onProgress({ status: 'loading_lang', progress: basePct + Math.round(p * spanPct * 0.4), label: 'جاري تحميل بيانات اللغة...' });
          } else if (m.status === 'recognizing text') {
            onProgress({ status: 'recognizing', progress: basePct + Math.round(spanPct * (0.4 + p * 0.6)), label: labelPrefix });
          }
        },
      });
      try {
        if (typeof worker.setParameters === 'function') {
          await worker.setParameters({ tessedit_pageseg_mode: '6' });
        }
        const { data } = await worker.recognize(canvas);
        return {
          text: String(data?.text || '').replace(/\r\n?/g, '\n').trim(),
          confidence: Math.round(Number(data?.confidence || 0)),
        };
      } finally {
        try { await worker.terminate(); } catch {}
      }
    };

    const pass1 = await runPass(langs, 20, 50, 'جاري استخراج النص من الصورة...');
    let finalRes = pass1;

    // Pass 2: If an English-body exam table is detected (e.g. Ibn Al-Haytham), run a crisp pure-eng PSM-6 pass!
    if (langs !== 'ara' && looksLikeLatinExamTable(pass1.text)) {
      onProgress({ status: 'recognizing_table', progress: 74, label: 'تم اكتشاف جدول امتحانات — جاري رفع دقة أرقام القاعات والمقاعد...' });
      const pass2 = await runPass('eng', 74, 24, 'جاري قراءة أرقام القاعات والمقاعد بدقة عالية...');
      if (pass2.text && looksLikeLatinExamTable(pass2.text)) {
        const headerLines = pass1.text.split('\n').filter((l) => /[\u0600-\u06FF]/.test(l) && !/\b\d{1,2}\/\d{1,2}\/20\d{2}\b/.test(toAsciiDigits(l)));
        const dataLines = pass2.text.split('\n').filter((l) => /\b\d{1,2}\/\d{1,2}\/20\d{2}\b|\b20\d{2}-\d{1,2}-\d{1,2}\b/.test(toAsciiDigits(l)));
        finalRes = {
          text: [...headerLines.slice(0, 2), ...dataLines].join('\n').trim() || pass2.text,
          confidence: Math.max(pass1.confidence, pass2.confidence),
        };
      }
    }

    onProgress({ status: 'done', progress: 100, label: 'تم استخراج النص ✓' });
    return finalRes;
  }

  root.MasarImageOcr = {
    TESSERACT_CDN_URL,
    MAX_IMAGE_BYTES,
    normalizeTitle,
    normalizeAcademicName,
    tokenSimilarity,
    extractTimeRange,
    reconcileRoomAndHall,
    looksLikeLatinExamTable,
    parseAcademicText,
    parseExamTable,
    findBestMatches,
    computeMergePreview,
    computeRowMergePreview,
    preprocessImageToCanvas,
    loadTesseract,
    extractTextFromImage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
