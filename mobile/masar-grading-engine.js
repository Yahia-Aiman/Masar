/* Masar Grading & Leaderboard Pure Calculation Engine (v3 — Phase 2)
 * Zero dependencies, ZERO DOM access, byte-identical between app/ui/ and mobile/.
 * Exposes window.MasarGradingEngine in browsers and module.exports in Node.js.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MasarGradingEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const ARABIC_DIGIT_MAP = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
    '٫': '.', '،': '.',
  };
  const ABSENT_TOKENS = new Set([
    '', '-', '—', '–', 'n/a', 'na', 'ab', 'abs', 'absent',
    'غ', 'غائب', 'غائبه', 'غائبة', 'لم يحضر', 'none', 'null', 'undefined',
  ]);
  const CTRL_BIDI_RE = /[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
  const TERM_SUFFIX_RE = /[\s\-–—]+(?:fall|spring|summer|winter)\s*(?:20)?\d{2}\s*$/i;
  const ANON_LABEL_EN = 'Anonymous Student';
  const ANON_LABEL_AR = 'طالب مجهول';
  const DEFAULT_COURSEWORK_MAX = 60;
  const DEFAULT_FINAL_MAX = 40;
  const DOUBLE_COUNT_TOLERANCE = 0.05;

  const DEFAULT_COURSE_ALIAS_MAP = {
    // Linear Algebra
    'linear algebra': 'linear-algebra',
    'anu-linear algebra-computer and data sciences-fall 2026': 'linear-algebra',
    'math101': 'linear-algebra',
    'crs101': 'linear-algebra',
    'crs_714833d5f03c': 'linear-algebra',
    'cat_a6f20037fe40': 'linear-algebra',
    // Programming I
    'programming i': 'programming-1',
    'programming 1': 'programming-1',
    'programming i fall 2026': 'programming-1',
    'crs100': 'programming-1',
    'crs_be5aa14d3874': 'programming-1',
    'cat_a5e18b8586c1': 'programming-1',
    // Discrete Math
    'discrete': 'discrete-math',
    'discrete math': 'discrete-math',
    'discrete fall 2026': 'discrete-math',
    'crs102': 'discrete-math',
    'crs_e51ec4302b98': 'discrete-math',
    'crs_37dd775e90d0': 'discrete-math',
    'cat_743d1dbde4fc': 'discrete-math',
    // Intro to Data Science
    'intro to data science': 'intro-data-science',
    'intro to data science fall 26': 'intro-data-science',
    'data science': 'intro-data-science',
    'crs103': 'intro-data-science',
    'crs_c7f67b9bf303': 'intro-data-science',
    'crs_bc9df4ecd1df': 'intro-data-science',
    'cat_d11a76740aca': 'intro-data-science',
    // Intro to Computer Systems
    'intro to computer system': 'intro-computer-systems',
    'intro to computer systems': 'intro-computer-systems',
    'computer systems': 'intro-computer-systems',
    'crs104': 'intro-computer-systems',
    'crs_665ac0360cf8': 'intro-computer-systems',
    'crs_de7880dba444': 'intro-computer-systems',
    'cat_5b59a311ccae': 'intro-computer-systems',
    // Technical Writing
    'technical writing': 'technical-writing',
    'technical writing fall 2026': 'technical-writing',
    'crs107': 'technical-writing',
    'crs_bd5b719f1abc': 'technical-writing',
    'cat_4141e8709881': 'technical-writing',
  };

  const DEFAULT_COURSE_DISPLAY_NAMES = {
    'linear-algebra': 'Linear Algebra',
    'programming-1': 'Programming I',
    'discrete-math': 'Discrete Math',
    'intro-data-science': 'Intro to Data Science',
    'intro-computer-systems': 'Intro to Computer Systems',
    'technical-writing': 'Technical Writing',
  };

  function round2(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return 0;
    const r = Math.round((v + Number.EPSILON) * 100) / 100;
    return Object.is(r, -0) ? 0 : r;
  }

  function round1(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return 0;
    const r = Math.round((v + Number.EPSILON) * 10) / 10;
    return Object.is(r, -0) ? 0 : r;
  }

  function formatScore(n) {
    if (n === null || n === undefined) return '—';
    const r = round2(n);
    if (Number.isInteger(r)) return String(r);
    const s = r.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  }

  function sanitizeCsvCell(val) {
    const s = String(val == null ? '' : val);
    return (s && ['=', '+', '-', '@', '\t', '\r'].includes(s[0])) ? ("'" + s) : s;
  }

  function cleanText(raw) {
    const s = String(raw == null ? '' : raw);
    const norm = typeof s.normalize === 'function' ? s.normalize('NFKC') : s;
    return norm.replace(CTRL_BIDI_RE, '').replace(/\s+/g, ' ').trim();
  }

  function toLocaleAscii(raw) {
    return cleanText(raw).replace(/[٠-٩۰-۹٫،]/g, (ch) => ARABIC_DIGIT_MAP[ch] || ch);
  }

  function normAliasKey(raw) {
    return cleanText(raw).toLowerCase();
  }

  function slugifyCourse(raw) {
    const base = cleanText(raw).replace(TERM_SUFFIX_RE, '').trim().toLowerCase();
    return base.replace(/[^a-z0-9\u0600-\u06FF]+/g, '-').replace(/^-+|-+$/g, '') || 'course';
  }

  function resolveCanonicalCourseId(courseName, courseCode, courseId, aliasMap) {
    const amap = {};
    for (const [k, v] of Object.entries(DEFAULT_COURSE_ALIAS_MAP)) {
      amap[normAliasKey(k)] = String(v).trim().toLowerCase();
    }
    if (aliasMap && typeof aliasMap === 'object') {
      for (const [k, v] of Object.entries(aliasMap)) {
        const nk = normAliasKey(k);
        const nv = String(v || '').trim().toLowerCase();
        if (nk && nv) amap[nk] = nv;
      }
    }
    for (const cand of [courseId, courseCode, courseName]) {
      const nk = normAliasKey(cand);
      if (nk && Object.prototype.hasOwnProperty.call(amap, nk)) return amap[nk];
    }
    const stripped = cleanText(courseName).replace(TERM_SUFFIX_RE, '').trim().toLowerCase();
    if (stripped && Object.prototype.hasOwnProperty.call(amap, stripped)) return amap[stripped];
    if (cleanText(courseName)) return slugifyCourse(courseName);
    if (cleanText(courseCode)) return slugifyCourse(courseCode);
    return slugifyCourse(courseId || 'course');
  }

  function parseLocaleNumber(raw) {
    if (typeof raw === 'boolean' || raw === null || raw === undefined) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const s = toLocaleAscii(raw);
    if (ABSENT_TOKENS.has(s.toLowerCase())) return null;
    const cand = s.replace(/,/g, '.').replace(/[٪%]/g, '').trim();
    if (!/^-?\d+(?:\.\d+)?$/.test(cand)) return null;
    const val = Number(cand);
    return Number.isFinite(val) ? val : null;
  }

  function normalizeStudentId(raw) {
    let s = toLocaleAscii(raw);
    if (!s) return '';
    if (/^\d+\.0+$/.test(s)) s = s.split('.')[0];
    const cleaned = s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!cleaned) return '';
    if (/^\d+$/.test(cleaned)) return cleaned.replace(/^0+/, '') || '0';
    return cleaned;
  }

  function normalizeStudentKey(studentId, studentName) {
    const nid = normalizeStudentId(studentId);
    if (nid) return { studentKey: nid, normalizedId: nid, warning: null };
    const nname = cleanText(studentName).toLowerCase();
    if (nname) {
      return { studentKey: 'name:' + nname, normalizedId: null, warning: 'Missing studentId — matched by normalized name' };
    }
    return { studentKey: '', normalizedId: null, warning: 'Missing both studentId and studentName' };
  }

  function fnv1a32(str) {
    let h = 0x811c9dc5;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function makeOpaqueCourseToken(canonicalCourseId, studentKey) {
    const h = fnv1a32('masar-anon-v3|' + canonicalCourseId + '|' + studentKey);
    const h2 = fnv1a32('masar-salt|' + studentKey + '|' + canonicalCourseId);
    return 'anon-' + h.toString(16).padStart(4, '0').slice(-4) + h2.toString(16).padStart(4, '0').slice(-4);
  }

  function resolveCourseGradeConfig(canonicalCourseId, displayName, courseCode, userOverrides, courseMetadata) {
    if (displayName && typeof displayName === 'object' && !Array.isArray(displayName)) {
      const opts = displayName;
      courseMetadata = opts.courseMetadata;
      userOverrides = opts.userOverrides;
      courseCode = opts.courseCode;
      displayName = opts.displayName;
    }
    const cid = String(canonicalCourseId || '').trim().toLowerCase();
    const disp = cleanText(displayName) || DEFAULT_COURSE_DISPLAY_NAMES[cid] || cid;
    const code = cleanText(courseCode);

    const validPair = (obj) => {
      if (!obj || typeof obj !== 'object') return null;
      const cw = parseLocaleNumber(obj.officialCourseworkMax !== undefined ? obj.officialCourseworkMax : obj.courseworkMax);
      const fn = parseLocaleNumber(obj.officialFinalMax !== undefined ? obj.officialFinalMax : obj.finalMax);
      if (cw === null || cw <= 0 || fn === null || fn < 0) return null;
      return [cw, fn];
    };

    let chosen = null;
    let source = 'default_fallback';
    if (userOverrides && typeof userOverrides === 'object') {
      const p = validPair(userOverrides[cid]);
      if (p) { chosen = p; source = 'user_override'; }
    }
    if (!chosen && courseMetadata && typeof courseMetadata === 'object') {
      const p = validPair(courseMetadata[cid]);
      if (p) { chosen = p; source = 'course_metadata'; }
    }
    if (!chosen) {
      chosen = [DEFAULT_COURSEWORK_MAX, DEFAULT_FINAL_MAX];
      source = 'default_fallback';
    }
    const [cwMax, fnMax] = chosen;
    const total = round2(cwMax + fnMax);
    const customTotalNote = Math.abs(total - 100) < 1e-9 ? null : ('Custom total: ' + formatScore(total));
    return {
      canonicalCourseId: cid,
      displayName: disp,
      courseCode: code,
      officialCourseworkMax: cwMax,
      officialFinalMax: fnMax,
      configSource: source,
      customTotalNote,
    };
  }

  function decomposeCourseworkScore(opts) {
    const o = opts || {};
    const warnings = [];
    const effMax = Number(o.effectiveMax);
    const finMax = Number(o.officialFinalMax);
    const pRaw = parseLocaleNumber(o.rawScore);
    const pBase = parseLocaleNumber(o.baseScore);
    const pBonus = parseLocaleNumber(o.bonus);
    const pTotal = parseLocaleNumber(o.total);
    const pFinal = parseLocaleNumber(o.finalScore);

    if (Array.isArray(o.subItems)) {
      for (const item of o.subItems) {
        if (!item || typeof item !== 'object') continue;
        const sc = parseLocaleNumber(item.score);
        const mx = parseLocaleNumber(item.maxScore);
        if (sc !== null && mx !== null && mx > 0 && sc > mx) {
          warnings.push('Sub-item anomaly: ' + (cleanText(item.name) || 'item') + ' (' + formatScore(sc) + ' / ' + formatScore(mx) + ')');
        }
      }
    }

    let outRaw = null;
    let outEffBonus = null;
    let outEff = null;
    let outOverflow = 0;

    if (pBase !== null && pBonus !== null && pTotal !== null) {
      if (Math.abs(pTotal - (pBase + pBonus)) <= DOUBLE_COUNT_TOLERANCE) {
        outRaw = pTotal;
      } else {
        warnings.push('Total ≠ Base + Bonus — verify OCR');
        outRaw = (pBase >= 0 && pBonus >= 0) ? (pBase + pBonus) : pTotal;
      }
      const headroom = Math.max(0, effMax - pBase);
      outEffBonus = pBonus >= 0 ? Math.min(pBonus, headroom) : 0;
      outEff = Math.min(Math.max(0, outRaw), effMax);
      outOverflow = Math.max(0, round2(outRaw - effMax));
    } else if (pBase !== null && pBonus !== null) {
      outRaw = pBase + pBonus;
      const headroom = Math.max(0, effMax - pBase);
      outEffBonus = pBonus >= 0 ? Math.min(pBonus, headroom) : 0;
      outEff = pBonus >= 0 ? Math.min(pBase + outEffBonus, effMax) : Math.min(outRaw, effMax);
      outOverflow = Math.max(0, round2(outRaw - effMax));
    } else {
      const merged = pRaw !== null ? pRaw : (pTotal !== null ? pTotal : pBase);
      if (merged !== null && merged >= 0) {
        outRaw = merged;
        outEffBonus = null;
        outEff = Math.min(merged, effMax);
        outOverflow = Math.max(0, round2(merged - effMax));
      } else if (merged !== null && merged < 0) {
        warnings.push('Negative score ignored (' + formatScore(merged) + ')');
      }
    }

    let officialFinal = null;
    let totalOfficial = null;
    let validFinal = null;
    if (pFinal !== null) {
      if (pFinal < 0) {
        warnings.push('Negative final score ignored (' + formatScore(pFinal) + ')');
      } else {
        validFinal = pFinal;
        if (pFinal > finMax) {
          warnings.push('Final exceeds max (' + formatScore(pFinal) + ' / ' + formatScore(finMax) + ')');
        }
        officialFinal = Math.min(pFinal, finMax);
        if (outEff !== null) totalOfficial = outEff + officialFinal;
      }
    }

    return {
      baseScore: pBase,
      bonusInput: pBonus,
      rawScore: outRaw,
      effectiveMax: effMax,
      effectiveBonus: outEffBonus,
      effectiveScore: outEff,
      overflowBonus: outOverflow,
      finalScore: validFinal,
      officialFinalScore: officialFinal,
      totalOfficialCourseScore: totalOfficial,
      totalOfficialCourseMax: effMax + finMax,
      warnings,
    };
  }

  function quantile(sortedVals, q) {
    if (!sortedVals.length) return null;
    const n = sortedVals.length;
    if (n === 1) return sortedVals[0];
    const pos = q * (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return sortedVals[lo];
    return sortedVals[lo] + (sortedVals[hi] - sortedVals[lo]) * (pos - lo);
  }

  function buildOverflowHistogram(effectiveMax, rawScores) {
    const cap = Number(effectiveMax);
    const step = 5;
    const bins = [];
    if (cap > 25) {
      const firstTop = 20;
      bins.push({ label: '0–20', minInclusive: 0, maxInclusive: firstTop, isOverflowBin: false, count: 0 });
      let cursor = firstTop;
      while (cursor < cap - 1e-9) {
        const nxt = Math.min(cap, cursor + step);
        const lowLbl = Number.isInteger(cursor) ? cursor + 1 : round2(cursor + 0.01);
        const highLbl = Number.isInteger(nxt) ? nxt : round2(nxt);
        bins.push({
          label: formatScore(lowLbl) + '–' + formatScore(highLbl),
          minInclusive: cursor,
          maxInclusive: nxt,
          isOverflowBin: false,
          count: 0,
        });
        cursor = nxt;
      }
    } else {
      let cursor = 0;
      let first = true;
      while (cursor < cap - 1e-9) {
        const nxt = Math.min(cap, cursor + step);
        const lowLbl = first ? 0 : (Number.isInteger(cursor) ? cursor + 1 : round2(cursor + 0.01));
        const highLbl = Number.isInteger(nxt) ? nxt : round2(nxt);
        bins.push({
          label: formatScore(lowLbl) + '–' + formatScore(highLbl),
          minInclusive: cursor,
          maxInclusive: nxt,
          isOverflowBin: false,
          count: 0,
        });
        cursor = nxt;
        first = false;
      }
    }
    const overflowBin = {
      label: '> ' + formatScore(cap) + ' (Overflow)',
      minInclusive: cap,
      maxInclusive: null,
      isOverflowBin: true,
      count: 0,
    };
    for (const sc of (rawScores || [])) {
      if (sc === null || sc === undefined || !Number.isFinite(sc) || sc < 0) continue;
      if (sc > cap) { overflowBin.count += 1; continue; }
      let placed = false;
      for (let i = 0; i < bins.length; i++) {
        const b = bins[i];
        if (i === 0 ? (sc >= b.minInclusive && sc <= b.maxInclusive) : (sc > b.minInclusive && sc <= b.maxInclusive)) {
          b.count += 1;
          placed = true;
          break;
        }
      }
      if (!placed && bins.length) bins[bins.length - 1].count += 1;
    }
    bins.push(overflowBin);
    return bins;
  }

  function assignRanks(entries, metricFn, keyFn) {
    const n = entries.length;
    if (!n) return [];
    const decorated = entries.map((e) => {
      const m = Number(metricFn(e));
      return {
        rm: round2(m),
        em: Math.round((m + Number.EPSILON) * 1e6) / 1e6,
        tb: fnv1a32(keyFn(e)),
        e,
      };
    });
    decorated.sort((a, b) => (b.rm !== a.rm ? b.rm - a.rm : (b.em !== a.em ? b.em - a.em : a.tb - b.tb)));
    const vals = decorated.map((x) => x.rm);
    let prev = null;
    let rank = 0;
    for (let i = 0; i < decorated.length; i++) {
      const { rm, tb, e } = decorated[i];
      if (prev === null || rm !== prev) { rank = i + 1; prev = rm; }
      const strictlyBelow = vals.filter((v) => v < rm).length;
      const pct = n === 1 ? 100 : round1((strictlyBelow / n) * 100);
      e._rank = rank;
      e._percentile = pct;
      e._cohortSize = n;
      e._tieBreakerOrder = tb;
    }
    return decorated.map((x) => x.e);
  }

  function computeCourseLeaderboard(canonicalCourseId, rawRows, config, opts) {
    const o = opts || {};
    const anonSet = new Set((o.anonymousIds || []).map(normalizeStudentId).filter(Boolean));
    const metricKey = o.courseRankMetric === 'effective' ? 'effectiveScore' : 'rawScore';
    const effMax = Number(config.officialCourseworkMax);
    const finMax = Number(config.officialFinalMax);
    const warnings = [];
    const deduped = new Map();
    const dupWarnings = new Map();

    for (const row of (rawRows || [])) {
      if (!row || typeof row !== 'object') continue;
      const { studentKey, warning } = normalizeStudentKey(row.studentId, row.studentName);
      if (!studentKey) {
        if (warning) warnings.push(warning);
        continue;
      }
      if (warning) {
        if (!dupWarnings.has(studentKey)) dupWarnings.set(studentKey, []);
        dupWarnings.get(studentKey).push(warning);
      }
      if (deduped.has(studentKey)) {
        if (!dupWarnings.has(studentKey)) dupWarnings.set(studentKey, []);
        dupWarnings.get(studentKey).push('Duplicate student ID deduplicated (' + studentKey + ')');
        const merged = { ...deduped.get(studentKey) };
        for (const [k, v] of Object.entries(row)) {
          if (v !== null && v !== undefined && v !== '') merged[k] = v;
        }
        deduped.set(studentKey, merged);
      } else {
        deduped.set(studentKey, { ...row });
      }
    }

    const records = [];
    const scoredRaws = [];
    const scoredEffs = [];
    let absentCount = 0;
    let anonCount = 0;

    for (const [skey, row] of deduped.entries()) {
      const normId = normalizeStudentId(row.studentId) || null;
      const isAnon = Boolean(row.isAnonymous || (normId && anonSet.has(normId)) || anonSet.has(skey));
      const pSheetMax = parseLocaleNumber(row.sheetMax);
      const sheetMax = (pSheetMax !== null && pSheetMax > 0) ? pSheetMax : effMax;
      const dec = decomposeCourseworkScore({
        effectiveMax: effMax,
        officialFinalMax: finMax,
        rawScore: row.rawScore,
        baseScore: row.baseScore,
        bonus: row.bonus,
        total: row.total,
        finalScore: row.finalScore,
        subItems: row.subItems,
      });
      const recWarnings = [...(dupWarnings.get(skey) || []), ...dec.warnings];
      if (dec.rawScore === null) {
        absentCount += 1;
      } else {
        scoredRaws.push(dec.rawScore);
        scoredEffs.push(dec.effectiveScore);
        if (isAnon) anonCount += 1;
      }
      const realName = cleanText(row.studentName || row.displayName || '');
      records.push({
        canonicalCourseId,
        studentKey: skey,
        studentId: isAnon ? null : normId,
        displayName: isAnon ? ANON_LABEL_EN : (realName || (normId ? ('ID ' + normId) : 'Student')),
        isAnonymous: isAnon,
        opaqueCourseToken: isAnon ? makeOpaqueCourseToken(canonicalCourseId, skey) : null,
        group: cleanText(row.group || '') || null,
        baseScore: dec.baseScore,
        bonusInput: dec.bonusInput,
        rawScore: dec.rawScore,
        sheetMax,
        effectiveMax: effMax,
        effectiveBonus: dec.effectiveBonus,
        effectiveScore: dec.effectiveScore,
        overflowBonus: dec.overflowBonus,
        finalScore: dec.finalScore,
        officialFinalScore: dec.officialFinalScore,
        totalOfficialCourseScore: dec.totalOfficialCourseScore,
        totalOfficialCourseMax: dec.totalOfficialCourseMax,
        courseRank: null,
        courseCohortSize: 0,
        coursePercentile: null,
        deltaFromEffectiveAvg: null,
        tieBreakerOrder: fnv1a32(canonicalCourseId + '|' + skey),
        warnings: recWarnings,
        _realName: realName,
        _realId: normId,
      });
    }

    const scoredEntries = records.filter((r) => r.rawScore !== null);
    const effAvgExact = scoredEffs.length ? (scoredEffs.reduce((a, b) => a + b, 0) / scoredEffs.length) : null;
    const rawAvgExact = scoredRaws.length ? (scoredRaws.reduce((a, b) => a + b, 0) / scoredRaws.length) : null;
    const sortedEffs = [...scoredEffs].sort((a, b) => a - b);

    const ranked = assignRanks(
      scoredEntries,
      (r) => r[metricKey],
      (r) => canonicalCourseId + '|' + r.studentKey,
    );
    for (const r of ranked) {
      r.courseRank = r._rank;
      r.coursePercentile = r._percentile;
      r.courseCohortSize = r._cohortSize;
      r.tieBreakerOrder = r._tieBreakerOrder;
      delete r._rank; delete r._percentile; delete r._cohortSize; delete r._tieBreakerOrder;
      if (effAvgExact !== null && r.effectiveScore !== null) {
        r.deltaFromEffectiveAvg = round2(r.effectiveScore - effAvgExact);
      }
    }

    const unscored = records.filter((r) => r.rawScore === null).sort((a, b) => a.tieBreakerOrder - b.tieBreakerOrder);
    const orderedRecords = [...ranked, ...unscored];
    const cohortSize = scoredEntries.length;
    const expectedN = Number(o.expectedCohortSize || 0);
    const partialGrading = Boolean(expectedN > 0 && cohortSize < expectedN * 0.7);
    const histogram = buildOverflowHistogram(effMax, scoredRaws);
    for (const r of orderedRecords) {
      for (const w of r.warnings) {
        if (!warnings.includes(w) && warnings.length < 50) warnings.push(w);
      }
    }

    return {
      canonicalCourseId,
      config: { ...config },
      stats: {
        canonicalCourseId,
        config: { ...config },
        cohortSize,
        anonymousCount: anonCount,
        absentCount,
        partialGrading,
        rawMax: scoredRaws.length ? Math.max(...scoredRaws) : null,
        rawMin: scoredRaws.length ? Math.min(...scoredRaws) : null,
        effectiveAvg: effAvgExact !== null ? round2(effAvgExact) : null,
        rawAvg: rawAvgExact !== null ? round2(rawAvgExact) : null,
        effectiveMedian: sortedEffs.length ? round2(quantile(sortedEffs, 0.5)) : null,
        q1: sortedEffs.length ? round2(quantile(sortedEffs, 0.25)) : null,
        q3: sortedEffs.length ? round2(quantile(sortedEffs, 0.75)) : null,
        overflowStudentCount: scoredRaws.filter((s) => s > effMax).length,
        passCount: scoredEffs.filter((v) => v >= effMax * 0.5).length,
        topTierCount: scoredEffs.filter((v) => v >= effMax * 0.9).length,
        histogram,
        warnings,
      },
      records: orderedRecords,
    };
  }

  function computeOverallLeaderboard(courseResults, opts) {
    const o = opts || {};
    const viewModeReq = o.viewMode || 'coursework_only';
    const weightMode = o.weightMode || 'weighted';
    const byStudent = new Map();
    let hasAnyFinals = false;

    for (const cres of (courseResults || [])) {
      const cid = cres.canonicalCourseId;
      const cname = cres.config.displayName;
      for (const r of (cres.records || [])) {
        if (r.finalScore !== null) hasAnyFinals = true;
        if (r.rawScore === null) continue;
        const skey = r.studentKey;
        if (!byStudent.has(skey)) {
          byStudent.set(skey, {
            studentKey: skey,
            studentId: r.studentId,
            displayName: r.displayName,
            isAnonymous: Boolean(r.isAnonymous),
            _realName: r._realName || '',
            _realId: r._realId || null,
            courses: [],
          });
        }
        const b = byStudent.get(skey);
        if (r.isAnonymous) {
          b.isAnonymous = true; b.studentId = null; b.displayName = ANON_LABEL_EN;
        } else if (!b.isAnonymous && !b.studentId && r.studentId) {
          b.studentId = r.studentId;
        }
        b.courses.push({
          canonicalCourseId: cid,
          displayName: cname,
          effectiveScore: r.effectiveScore,
          effectiveMax: r.effectiveMax,
          rawScore: r.rawScore,
          overflowBonus: r.overflowBonus,
          finalScore: r.finalScore,
          officialFinalScore: r.officialFinalScore,
          officialFinalMax: cres.config.officialFinalMax,
          courseRank: r.courseRank,
          courseCohortSize: r.courseCohortSize,
        });
      }
    }

    const effectiveMode = (viewModeReq === 'with_finals' && hasAnyFinals) ? 'with_finals' : 'coursework_only';
    let maxCourses = 0;
    const entries = [];
    for (const [skey, info] of byStudent.entries()) {
      const eligible = effectiveMode === 'with_finals'
        ? info.courses.filter((c) => c.finalScore !== null)
        : info.courses;
      const cnt = eligible.length;
      if (cnt > maxCourses) maxCourses = cnt;
      let effSum = 0;
      let maxSum = 0;
      let pctSum = 0;
      for (const c of eligible) {
        const num = effectiveMode === 'with_finals' ? (c.effectiveScore + (c.officialFinalScore || 0)) : c.effectiveScore;
        const den = effectiveMode === 'with_finals' ? (c.effectiveMax + c.officialFinalMax) : c.effectiveMax;
        effSum += num;
        maxSum += den;
        if (den > 0) pctSum += (num / den) * 100;
      }
      const pctExact = (weightMode === 'equal_course_weight' && cnt > 0)
        ? (pctSum / cnt)
        : (maxSum > 0 ? (effSum / maxSum) * 100 : 0);
      entries.push({
        studentKey: skey,
        studentId: info.isAnonymous ? null : info.studentId,
        displayName: info.isAnonymous ? ANON_LABEL_EN : info.displayName,
        isAnonymous: info.isAnonymous,
        tier: 'unranked',
        viewMode: effectiveMode,
        gradedCourseCount: cnt,
        officialMinCourses: 1,
        overallEffectiveSum: round2(effSum),
        overallEffectiveMaxSum: round2(maxSum),
        overallPct: pctExact,
        overallPctDisplay: round2(pctExact),
        rank: null,
        tierCohortSize: 0,
        percentile: null,
        tieBreakerOrder: fnv1a32('overall|' + skey),
        breakdown: info.courses,
        _realName: info._realName,
        _realId: info._realId,
      });
    }

    const minCourses = (o.officialMinCourses !== undefined && o.officialMinCourses !== null)
      ? Math.max(1, Number(o.officialMinCourses))
      : Math.max(1, maxCourses - 1);

    const officialPool = [];
    const provisionalPool = [];
    const unrankedPool = [];
    for (const e of entries) {
      e.officialMinCourses = minCourses;
      if (e.gradedCourseCount === 0) { e.tier = 'unranked'; unrankedPool.push(e); }
      else if (e.gradedCourseCount >= minCourses) { e.tier = 'official'; officialPool.push(e); }
      else { e.tier = 'provisional'; provisionalPool.push(e); }
    }

    const finalize = (pool, tag) => {
      const ranked = assignRanks(pool, (x) => x.overallPct, (x) => 'overall:' + tag + '|' + x.studentKey);
      for (const e of ranked) {
        e.rank = e._rank;
        e.percentile = e._percentile;
        e.tierCohortSize = e._cohortSize;
        e.tieBreakerOrder = e._tieBreakerOrder;
        delete e._rank; delete e._percentile; delete e._cohortSize; delete e._tieBreakerOrder;
      }
      return ranked;
    };

    return {
      viewMode: effectiveMode,
      weightMode,
      hasAnyFinals,
      maxCoursesInCohort: maxCourses,
      officialMinCourses: minCourses,
      official: finalize(officialPool, 'official'),
      provisional: finalize(provisionalPool, 'provisional'),
      unranked: unrankedPool.sort((a, b) => a.tieBreakerOrder - b.tieBreakerOrder),
    };
  }

  function applyDisplayProjection(rows, opts) {
    const o = opts || {};
    const viewerKey = o.currentUserId ? normalizeStudentId(o.currentUserId) : '';
    const q = cleanText(o.searchQuery || '').toLowerCase();
    const privacyMode = Boolean(o.privacyMode);
    const isOwnerViewer = Boolean(o.isOwnerViewer);
    const out = [];
    for (const r of (rows || [])) {
      const skey = String(r.studentKey || '');
      const isSelf = Boolean(viewerKey && (skey === viewerKey || String(r._realId || '') === viewerKey));
      const isAnon = Boolean(r.isAnonymous);
      if (q) {
        const hay = (isAnon && !isSelf)
          ? String((r.displayName || '') + ' ' + (r.opaqueCourseToken || '')).toLowerCase()
          : String((r.displayName || '') + ' ' + (r.studentId || '') + ' ' + (r._realName || '') + ' ' + (r._realId || '')).toLowerCase();
        if (!hay.includes(q)) continue;
      }
      if (privacyMode && !isSelf) continue;
      const clean = {};
      for (const [k, v] of Object.entries(r)) {
        if (!k.startsWith('_')) clean[k] = v;
      }
      if (isAnon && !isSelf && !isOwnerViewer) {
        clean.studentId = null;
        clean.displayName = ANON_LABEL_EN;
      }
      out.push(clean);
    }
    return out;
  }

  function scrubDatasetForPublication(courseResult, anonymousIds) {
    const anonSet = new Set((anonymousIds || []).map(normalizeStudentId).filter(Boolean));
    const cid = courseResult.canonicalCourseId;
    const scrubbedRecords = (courseResult.records || []).map((r) => {
      const recId = normalizeStudentId(r._realId || r.studentId || '');
      const skey = String(r.studentKey || '');
      const isAnon = Boolean(r.isAnonymous || (recId && anonSet.has(recId)) || anonSet.has(skey));
      const clean = {};
      for (const [k, v] of Object.entries(r)) {
        if (!k.startsWith('_')) clean[k] = v;
      }
      if (isAnon) {
        const tok = makeOpaqueCourseToken(cid, skey);
        clean.isAnonymous = true;
        clean.studentKey = tok;
        clean.studentId = null;
        clean.displayName = ANON_LABEL_EN;
        clean.opaqueCourseToken = tok;
      }
      return clean;
    });
    const stats = { ...courseResult.stats };
    stats.anonymousCount = scrubbedRecords.filter((r) => r.isAnonymous && r.rawScore !== null).length;
    return { canonicalCourseId: cid, config: { ...courseResult.config }, stats, records: scrubbedRecords };
  }

  function buildShareableCourseSummary(courseResult, lang) {
    const st = courseResult.stats;
    const cfg = courseResult.config;
    const n = Number(st.cohortSize || 0);
    const cw = formatScore(cfg.officialCourseworkMax);
    const fn = formatScore(cfg.officialFinalMax);
    const avg = formatScore(st.effectiveAvg);
    const med = formatScore(st.effectiveMedian);
    const passMark = Number(cfg.officialCourseworkMax) * 0.5;
    const topMark = Number(cfg.officialCourseworkMax) * 0.9;
    const recs = Array.isArray(courseResult.records) ? courseResult.records : [];
    let passCnt = 0;
    let topCnt = 0;
    if (recs.length) {
      const scored = recs.filter((r) => r.effectiveScore !== null).map((r) => r.effectiveScore);
      passCnt = scored.filter((v) => v >= passMark).length;
      topCnt = scored.filter((v) => v >= topMark).length;
    } else {
      passCnt = Number(st.passCount || 0);
      topCnt = Number(st.topTierCount || 0);
    }

    if (lang === 'en') {
      const lines = [
        'Course: ' + cfg.displayName + ' (' + cw + ' / ' + fn + ')',
        'Graded Students: {N}'.replace('{N}', String(n)),
        'Average: ' + avg + ' / ' + cw + ' | Median: ' + med + ' / ' + cw,
      ];
      if (n >= 5) lines.push('Highest: ' + formatScore(st.rawMax) + ' | Lowest: ' + formatScore(st.rawMin));
      lines.push('Pass (>=50%): ' + passCnt + ' | Top Tier (>=90%): ' + topCnt);
      return lines.join('\n');
    }
    const lines = [
      'المادة: ' + cfg.displayName + ' (' + cw + ' / ' + fn + ')',
      'عدد الطلاب المرصودين: ' + n,
      'المتوسط: ' + avg + ' / ' + cw + ' | الوسيط: ' + med + ' / ' + cw,
    ];
    if (n >= 5) lines.push('الأعلى: ' + formatScore(st.rawMax) + ' | الأدنى: ' + formatScore(st.rawMin));
    lines.push('الناجحون (≥50%): ' + passCnt + ' | المتميزون (≥90%): ' + topCnt);
    return lines.join('\n');
  }

  function buildCleanDeepLinkParams(course, tab) {
    const out = {};
    if (course) out.course = slugifyCourse(course);
    if (['official', 'leaderboard', 'overall', 'tracker'].includes(tab)) out.tab = tab;
    return out;
  }

  return {
    ANON_LABEL_EN,
    ANON_LABEL_AR,
    DEFAULT_COURSE_ALIAS_MAP,
    DEFAULT_COURSE_DISPLAY_NAMES,
    round2,
    round1,
    formatScore,
    sanitizeCsvCell,
    resolveCanonicalCourseId,
    parseLocaleNumber,
    normalizeStudentId,
    normalizeStudentKey,
    makeOpaqueCourseToken,
    resolveCourseGradeConfig,
    decomposeCourseworkScore,
    buildOverflowHistogram,
    computeCourseLeaderboard,
    computeOverallLeaderboard,
    applyDisplayProjection,
    scrubDatasetForPublication,
    buildShareableCourseSummary,
    buildCleanDeepLinkParams,
  };
});
