import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const uiEnginePath = path.resolve(__dirname, '../app/ui/masar-grading-engine.js');
const mobEnginePath = path.resolve(__dirname, '../mobile/masar-grading-engine.js');
const gle = require(uiEnginePath);

describe('Masar Grading & Leaderboard JS Engine (Phase 2 — Tests 1–10)', () => {
  it('maintains byte-identical parity between app/ui/ and mobile/', () => {
    const h1 = crypto.createHash('sha256').update(fs.readFileSync(uiEnginePath)).digest('hex');
    const h2 = crypto.createHash('sha256').update(fs.readFileSync(mobEnginePath)).digest('hex');
    assert.equal(h1, h2);
  });

  it('Test 1: 60/40 course dynamic cap & visible anonymous row', () => {
    const cfg = gle.resolveCourseGradeConfig('linear-algebra', 'Linear Algebra', 'MATH101');
    const res = gle.computeCourseLeaderboard('linear-algebra', [
      { studentId: '1001', studentName: 'Student A', rawScore: 70, sheetMax: 70 },
      { studentId: '1002', studentName: 'Secret B', rawScore: 67, sheetMax: 70, isAnonymous: true },
      { studentId: '1003', studentName: 'Student C', rawScore: 60, sheetMax: 70 },
      { studentId: '1004', studentName: 'Student D', rawScore: 55, sheetMax: 70 },
    ], cfg);
    const byKey = Object.fromEntries(res.records.map((r) => [r.studentKey, r]));
    assert.equal(res.stats.effectiveAvg, 58.75);
    assert.equal(byKey['1001'].courseRank, 1);
    assert.equal(byKey['1001'].overflowBonus, 10);
    assert.equal(byKey['1001'].coursePercentile, 75);
    assert.equal(byKey['1001'].deltaFromEffectiveAvg, 1.25);
    assert.equal(byKey['1002'].displayName, 'Anonymous Student');
    assert.equal(byKey['1002'].studentId, null);
    assert.equal(byKey['1002'].courseRank, 2);
    assert.equal(byKey['1002'].overflowBonus, 7);
    assert.equal(byKey['1003'].courseRank, 3);
    assert.equal(byKey['1003'].coursePercentile, 25);
    assert.equal(byKey['1004'].effectiveScore, 55);
    assert.equal(byKey['1004'].effectiveMax, 60);
    assert.equal(byKey['1004'].deltaFromEffectiveAvg, -3.75);
  });

  it('Test 2: 50/50 course bonus headroom & no rescaling', () => {
    const cfg = gle.resolveCourseGradeConfig('physics', 'Physics', '', {
      physics: { officialCourseworkMax: 50, officialFinalMax: 50 },
    });
    const res = gle.computeCourseLeaderboard('physics', [
      { studentId: '2001', studentName: 'P1', rawScore: 57, sheetMax: 55, finalScore: 42 },
      { studentId: '2002', studentName: 'P2', baseScore: 47, bonus: 6, sheetMax: 60 },
      { studentId: '2003', studentName: 'P3', rawScore: 44, sheetMax: 55 },
    ], cfg);
    const byKey = Object.fromEntries(res.records.map((r) => [r.studentKey, r]));
    assert.equal(byKey['2001'].totalOfficialCourseScore, 92);
    assert.equal(byKey['2002'].effectiveBonus, 3);
    assert.equal(byKey['2002'].overflowBonus, 3);
    assert.equal(byKey['2003'].effectiveScore, 44);
    assert.equal(byKey['2003'].effectiveMax, 50);
    assert.equal(byKey['2003'].deltaFromEffectiveAvg, -4);
  });

  it('Test 3: double-count guard & zero Final carryover', () => {
    const dec = gle.decomposeCourseworkScore({ effectiveMax: 60, officialFinalMax: 40, baseScore: 56, bonus: 6, total: 62 });
    assert.equal(dec.rawScore, 62);
    assert.equal(dec.effectiveScore, 60);
    assert.equal(dec.overflowBonus, 2);
    const nc = gle.decomposeCourseworkScore({ effectiveMax: 60, officialFinalMax: 40, rawScore: 67, finalScore: 30 });
    assert.equal(nc.totalOfficialCourseScore, 90);
    const fo = gle.decomposeCourseworkScore({ effectiveMax: 60, officialFinalMax: 40, rawScore: 55, finalScore: 45 });
    assert.equal(fo.officialFinalScore, 40);
    assert.ok(fo.warnings.some((w) => w.includes('Final exceeds max')));
  });

  it('Test 4: Final null vs explicit zero', () => {
    const cfg = gle.resolveCourseGradeConfig('math', 'Math');
    const res = gle.computeCourseLeaderboard('math', [
      { studentId: '1', studentName: 'Pending', rawScore: 60, finalScore: null },
      { studentId: '2', studentName: 'Zero', rawScore: 60, finalScore: 0 },
    ], cfg);
    const byKey = Object.fromEntries(res.records.map((r) => [r.studentKey, r]));
    assert.equal(byKey['1'].totalOfficialCourseScore, null);
    assert.equal(byKey['2'].totalOfficialCourseScore, 60);
    const ov = gle.computeOverallLeaderboard([res], { viewMode: 'with_finals' });
    assert.equal(ov.official.length, 1);
    assert.equal(ov.official[0].studentKey, '2');
  });

  it('Test 5: dual-tier overall ranking prevents cherry-picking', () => {
    const defs = [['c1', 60, 40], ['c2', 60, 40], ['c3', 60, 40], ['c4', 60, 40], ['c5', 50, 50], ['c6', 50, 50]];
    const map = {
      c1: { X: 54, Y: 51, Z: 59 }, c2: { X: 54, Y: 51 }, c3: { X: 54, Y: 51 },
      c4: { X: 54, Y: 51 }, c5: { X: 45, Y: 42.5 }, c6: { Y: 42.5 },
    };
    const cres = defs.map(([cid, cw, fn]) => {
      const cfg = gle.resolveCourseGradeConfig(cid, cid, '', { [cid]: { officialCourseworkMax: cw, officialFinalMax: fn } });
      const rows = Object.entries(map[cid]).map(([sid, sc]) => ({ studentId: sid, studentName: sid, rawScore: sc }));
      return gle.computeCourseLeaderboard(cid, rows, cfg);
    });
    const ov = gle.computeOverallLeaderboard(cres);
    assert.deepEqual(ov.official.map((e) => e.studentKey), ['X', 'Y']);
    assert.equal(gle.round2(ov.official[0].overallPct), 90);
    assert.equal(gle.round2(ov.official[1].overallPct), 85);
    assert.deepEqual(ov.provisional.map((e) => e.studentKey), ['Z']);
  });

  it('Test 6: canonical alias map & custom split total != 100', () => {
    assert.equal(gle.resolveCanonicalCourseId('Linear Algebra'), 'linear-algebra');
    assert.equal(gle.resolveCanonicalCourseId('MATH101'), 'linear-algebra');
    assert.equal(gle.resolveCanonicalCourseId('  linear  algebra  '), 'linear-algebra');
    const cfg = gle.resolveCourseGradeConfig('lab', 'Lab', '', { lab: { officialCourseworkMax: 40, officialFinalMax: 30 } });
    assert.equal(cfg.customTotalNote, 'Custom total: 70');
  });

  it('Test 7 & 8: ties, locale parsing, real 0 vs ABS, leading-zero dedup', () => {
    assert.equal(gle.parseLocaleNumber('٥٨٫٥'), 58.5);
    assert.equal(gle.parseLocaleNumber('58,5'), 58.5);
    assert.equal(gle.parseLocaleNumber('غائب'), null);
    assert.equal(gle.parseLocaleNumber(0), 0);

    const cfg = gle.resolveCourseGradeConfig('algo', 'Algo');
    const res = gle.computeCourseLeaderboard('algo', [
      { studentId: '01234', studentName: 'Same', rawScore: 60 },
      { studentId: '1234', studentName: 'Same', rawScore: 60 },
      { studentId: '2', studentName: 'T2', rawScore: 60 },
      { studentId: '3', studentName: 'T3', rawScore: 55 },
      { studentId: '4', studentName: 'T4', rawScore: 0 },
      { studentId: '5', studentName: 'Abs', rawScore: 'ABS' },
    ], cfg);
    assert.equal(res.stats.cohortSize, 4);
    assert.equal(res.stats.rawMin, 0);
    assert.deepEqual(res.records.filter((r) => r.rawScore !== null).map((r) => r.courseRank), [1, 1, 3, 4]);
    assert.ok(res.stats.warnings.some((w) => w.includes('Duplicate student ID deduplicated (1234)')));
  });

  it('Test 9 & 10: search invariance, privacy/anonymity scrub, overflow histogram & summary guard', () => {
    const cfg = gle.resolveCourseGradeConfig('linear-algebra', 'Linear Algebra');
    const res = gle.computeCourseLeaderboard('linear-algebra', [
      { studentId: '1', studentName: 'S1', rawScore: 70 },
      { studentId: '2', studentName: 'HiddenReal', rawScore: 62, isAnonymous: true },
      { studentId: '3', studentName: 'S3', rawScore: 58 },
      { studentId: '4', studentName: 'Student D', rawScore: 15 },
    ], cfg);
    const found = gle.applyDisplayProjection(res.records, { searchQuery: 'Student D' });
    assert.equal(found[0].courseRank, 4);
    assert.equal(gle.applyDisplayProjection(res.records, { searchQuery: 'HiddenReal' }).length, 0);
    assert.equal(gle.applyDisplayProjection(res.records, { privacyMode: true }).length, 0);
    const scrubbed = gle.scrubDatasetForPublication(res, ['2']);
    assert.ok(!JSON.stringify(scrubbed).includes('HiddenReal'));
    const hist = res.stats.histogram;
    assert.equal(hist[hist.length - 1].isOverflowBin, true);
    assert.equal(hist[hist.length - 1].count, 2);
    const summary = gle.buildShareableCourseSummary(res, 'en');
    assert.ok(!summary.includes('Highest:'));
    assert.ok(!summary.includes('S1'));
    assert.deepEqual(gle.buildCleanDeepLinkParams('Linear Algebra', 'leaderboard'), { course: 'linear-algebra', tab: 'leaderboard' });
  });
});
