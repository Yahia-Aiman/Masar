// Masar Desktop MV3 Service Worker v4.1 — Resilient Background Runner, Chunked Diff Publish & PDF Retry Queue
importScripts('teams-scanners.js');

const MAX_SYNC_LOG = 30;
const PDF_CONCURRENCY = 1;
const FOLDER_MIN_DELAY_MS = 3000;
const FOLDER_MAX_DELAY_MS = 5000;
const MAX_CRAWL_DEPTH = 8;
const MAX_FOLDERS_PER_COURSE = 120;
const CATALOG_CHUNK_MAX_BYTES = 6 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const humanDelay = (minMs = FOLDER_MIN_DELAY_MS, maxMs = FOLDER_MAX_DELAY_MS) =>
  sleep(minMs + Math.floor(Math.random() * Math.max(1, maxMs - minMs + 1)));

const BREAKER_COOLDOWN_429_MS = 60000;
const AUTH_REDIRECT_HOST_RE = /^(?:login\.microsoftonline\.(?:com|us|de)|login\.windows\.net|login\.microsoft\.com|login\.live\.com|sts\.windows\.net|login\.chinacloudapi\.cn)$/i;
const isAuthRedirectUrl = (u) => {
  try {
    const parsed = new URL(String(u || ''));
    return parsed.protocol === 'https:' && AUTH_REDIRECT_HOST_RE.test(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
};
const authOrLimitStatus = (resp) => ((resp && (resp.status === 401 || resp.status === 429)) ? resp.status : 401);

// Shared persisted circuit breaker: immediately pauses crawling/downloads on 401/429 or auth redirect
const TeamsSafetyBreaker = {
  tripped: false,
  status: 0,
  reason: '',
  trippedAt: 0,
  loaded: false,
  async hydrate() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const st = await chrome.storage.local.get(['masarSafetyBreaker']);
      const b = st && st.masarSafetyBreaker;
      if (b && b.tripped) {
        this.tripped = true;
        this.status = Number(b.status || 401);
        this.reason = String(b.reason || '');
        this.trippedAt = Number(b.trippedAt || 0);
      }
    } catch {}
  },
  persist() {
    try {
      void chrome.storage.local.set({
        masarSafetyBreaker: {
          tripped: this.tripped,
          status: this.status,
          reason: this.reason,
          trippedAt: this.trippedAt,
        },
      });
    } catch {}
  },
  reset(force = false) {
    if (!force && this.tripped && this.status === 429) {
      const elapsed = Date.now() - this.trippedAt;
      if (elapsed < BREAKER_COOLDOWN_429_MS) return false;
    }
    this.tripped = false;
    this.status = 0;
    this.reason = '';
    this.trippedAt = 0;
    this.persist();
    return true;
  },
  isTripped() {
    return Boolean(this.tripped);
  },
  trip(status, reason = '') {
    if (this.tripped) return;
    this.tripped = true;
    this.status = (status === 401 || status === 429) ? status : 401;
    this.reason = reason || ('HTTP ' + this.status);
    this.trippedAt = Date.now();
    this.persist();
    void appendSyncLog({
      kind: 'safety',
      title: 'حماية جلسة Teams',
      detail: 'تم الإيقاف المؤقت (' + this.reason + ') لمنع تسجيل الخروج',
    });
  },
};

async function getConfig() {
  const stored = await chrome.storage.local.get([
    'appUrl',
    'catalogUrl',
    'adminPasscode',
    'syncToken',
    'waGroups',
    'autoSync',
    'confirmedCourses',
    'excludedCourses',
    'catalogCourses',
    'catalogPublishMode',
    'sentHashes',
    'sentExtIds',
    'pdfQueueStats',
    'syncLog',
    'remoteWaGroups',
  ]);
  let bundled = {};
  try {
    const resp = await fetch(chrome.runtime.getURL('masar-config.json'));
    bundled = await resp.json();
  } catch {}

  const merged = {
    remoteWaGroups: Array.isArray(stored.remoteWaGroups) ? stored.remoteWaGroups : [],
    appUrl: (stored.appUrl || bundled.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, ''),
    catalogUrl: (stored.catalogUrl || bundled.catalogUrl || '').replace(/\/+$/, ''),
    adminPasscode: stored.adminPasscode || '',
    syncToken: stored.syncToken || bundled.syncToken || '',
    waGroups: stored.waGroups !== undefined ? stored.waGroups : (bundled.waGroups || ''),
    autoSync: stored.autoSync !== undefined ? stored.autoSync : true,
    confirmedCourses: Array.isArray(stored.confirmedCourses) ? stored.confirmedCourses : [],
    excludedCourses: Array.isArray(stored.excludedCourses) ? stored.excludedCourses : [],
    catalogCourses: Array.isArray(stored.catalogCourses) ? stored.catalogCourses : undefined,
    catalogPublishMode: stored.catalogPublishMode === 'draft' ? 'draft' : 'published',
    sentHashes: Array.isArray(stored.sentHashes) ? stored.sentHashes : [],
    sentExtIds: stored.sentExtIds && typeof stored.sentExtIds === 'object' ? stored.sentExtIds : {},
    pdfQueueStats: stored.pdfQueueStats || { downloaded: 0, skipped: 0, failed: 0, pending: 0, failedNames: [] },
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

function normTitleKey(s) {
  return String(s || '')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .trim();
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
    return (
      p.protocol === 'http:' &&
      (p.hostname === '127.0.0.1' || p.hostname === 'localhost') &&
      (p.port === '47821' || p.port === '3000')
    );
  } catch {
    return false;
  }
}

function isAllowedCatalogUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    if (p.protocol === 'https:') return true;
    return isAllowedLocalAppUrl(u);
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

function isAllowedTeamsOrSpSenderUrl(u) {
  try {
    const p = new URL(String(u || '').trim());
    if (p.protocol !== 'https:') return false;
    const h = p.hostname.toLowerCase();
    return (
      h === 'teams.microsoft.com' || h.endsWith('.teams.microsoft.com')
      || h === 'teams.cloud.microsoft' || h === 'onedrive.cloud.microsoft' || h === 'teams.live.com'
      || h === 'sharepoint.com' || h.endsWith('.sharepoint.com')
      || h === 'sharepoint-df.com' || h.endsWith('.sharepoint-df.com')
    );
  } catch {
    return false;
  }
}

const SP_HOST_RE = /^[a-z0-9-]+\.sharepoint(?:-df)?\.com$/i;
const SP_STOP_WORDS = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course', 'shared', 'documents']);
const SP_WEAK_TOKENS = new Set(['data', 'computer', 'science', 'sciences', 'programming', 'lab', 'labs', 'systems', 'system', 'general', 'project']);
const SP_KQL_OPS_RE = /^(?:and|or|not|near|onear|words|xrank)$/i;

function normalizeSpTenantOrigin(rawUrlOrHost) {
  const s = String(rawUrlOrHost || '').trim();
  if (!s) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : ('https://' + s));
    if (u.protocol !== 'https:' || u.port !== '' || !SP_HOST_RE.test(u.hostname)) return '';
    return u.origin.replace(/-my(\.sharepoint(?:-df)?\.com)$/i, '$1').replace(/-admin(\.sharepoint(?:-df)?\.com)$/i, '$1');
  } catch {
    return '';
  }
}

async function spWorkerFetchJson(url, { tripOn401 = false, expectedOrigin = '' } = {}) {
  let reqOrigin = '';
  try {
    const u = new URL(String(url || '').trim());
    if (u.protocol !== 'https:' || u.port !== '' || !SP_HOST_RE.test(u.hostname)) return { ok: false, invalidUrl: true };
    if (expectedOrigin && u.origin !== expectedOrigin) return { ok: false, invalidUrl: true };
    reqOrigin = u.origin;
  } catch {
    return { ok: false, invalidUrl: true };
  }
  await TeamsSafetyBreaker.hydrate();
  if (TeamsSafetyBreaker.isTripped()) {
    return { ok: false, circuitBroken: true, status: TeamsSafetyBreaker.status };
  }
  try {
    const resp = await fetch(url, {
      headers: { Accept: 'application/json;odata=verbose' },
      credentials: 'include',
    });
    if (resp.status === 429) {
      TeamsSafetyBreaker.trip(429, 'HTTP 429 (معدل طلبات مرتفع)');
      return { ok: false, circuitBroken: true, status: 429 };
    }
    if (resp.status === 401 || (resp.redirected && isAuthRedirectUrl(resp.url))) {
      if (tripOn401) {
        TeamsSafetyBreaker.trip(401, 'HTTP 401 (انتهاء/رفض الجلسة)');
        return { ok: false, circuitBroken: true, status: 401 };
      }
      return { ok: false, authNeeded: true, status: 401 };
    }
    if (resp.redirected) {
      try {
        if (new URL(String(resp.url || '')).origin !== reqOrigin) {
          return { ok: false, authNeeded: false, crossOriginRedirect: true };
        }
      } catch {
        return { ok: false, crossOriginRedirect: true };
      }
    }
    if (!resp.ok) return { ok: false, status: resp.status };
    const data = await resp.json();
    return { ok: true, data };
  } catch {
    return { ok: false, networkError: true };
  }
}

function parseSpSearchSiteRows(data, expectedOrigin) {
  const table = data && data.d && data.d.query && data.d.query.PrimaryQueryResult
    && data.d.query.PrimaryQueryResult.RelevantResults
    && data.d.query.PrimaryQueryResult.RelevantResults.Table;
  const rows = (table && table.Rows && (table.Rows.results || table.Rows)) || [];
  const seen = new Set();
  const out = [];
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
      if (u.protocol !== 'https:' || !SP_HOST_RE.test(u.hostname)) continue;
      if (expectedOrigin && u.origin !== expectedOrigin) continue;
      let decPath = u.pathname;
      try { decPath = decodeURIComponent(decPath); } catch {}
      decPath = decPath.replace(/\/+$/, '');
      const m = decPath.match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
      if (!m) continue;
      const sitePath = m[1];
      const siteUrl = u.origin + sitePath;
      const key = siteUrl.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ title, siteUrl, sitePath });
    } catch {}
  }
  return out;
}

function spSigTokens(raw) {
  const spaced = String(raw || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ');
  return new Set(spaced.split(/\s+/).filter((t) => t.length >= 3 && !SP_STOP_WORDS.has(t)));
}

function spSiteMatchesCourseStrict(targetName, spTitle, spPath) {
  if (!targetName) return false;
  const cleanPath = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '');
  const tSlug = String(targetName).toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  const pSlug = cleanPath.toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  const wSlug = String(spTitle || '').toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  if (tSlug.length >= 3 && ((pSlug.length >= 3 && (tSlug.includes(pSlug) || pSlug.includes(tSlug))) || (wSlug.length >= 3 && (tSlug.includes(wSlug) || wSlug.includes(tSlug))))) return true;
  const tToks = spSigTokens(targetName);
  const sToks = new Set([...spSigTokens(spTitle), ...spSigTokens(cleanPath)]);
  if (!tToks.size || !sToks.size) return false;
  let strongHits = 0, weakHits = 0;
  for (const tk of tToks) {
    const matched = sToks.has(tk) || (tk.length >= 4 && ((pSlug && pSlug.includes(tk)) || (wSlug && wSlug.includes(tk))));
    if (!matched) continue;
    if (SP_WEAK_TOKENS.has(tk)) weakHits++;
    else strongHits++;
  }
  return strongHits >= 1 || weakHits >= 2;
}

function spSiteExactScore(targetName, spTitle, spPath) {
  const cleanPath = String(spPath || '').replace(/^\/(?:sites|teams)\//i, '');
  const tSlug = String(targetName || '').toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  const pSlug = cleanPath.toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  const wSlug = String(spTitle || '').toLowerCase().replace(/[^a-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3]+/g, '');
  if (!tSlug) return 0;
  if (wSlug === tSlug || pSlug === tSlug) return 100;
  const tToks = spSigTokens(targetName);
  const sToks = new Set([...spSigTokens(spTitle), ...spSigTokens(cleanPath)]);
  let hits = 0;
  for (const tk of tToks) {
    const bonus = SP_WEAK_TOKENS.has(tk) ? 1 : 2;
    if (sToks.has(tk)) hits += bonus;
    else if (tk.length >= 4 && ((pSlug && pSlug.includes(tk)) || (wSlug && wSlug.includes(tk)))) hits += 1;
  }
  return hits;
}

function matchCourseToTenantSite(courseName, sites, otherCourseNames = []) {
  if (!courseName || !Array.isArray(sites) || !sites.length) return null;
  const cLow = String(courseName).trim().toLowerCase();
  const others = (Array.isArray(otherCourseNames) ? otherCourseNames : []).filter((o) => o && String(o).trim().toLowerCase() !== cLow);
  let best = null;
  let bestScore = 0;
  for (const s of sites) {
    if (!s || !s.siteUrl) continue;
    if (!spSiteMatchesCourseStrict(courseName, s.title, s.sitePath)) continue;
    const myScore = spSiteExactScore(courseName, s.title, s.sitePath);
    const conflictBetter = others.some((oc) => spSiteMatchesCourseStrict(oc, s.title, s.sitePath) && spSiteExactScore(oc, s.title, s.sitePath) >= myScore);
    if (conflictBetter) continue;
    if (myScore > bestScore) {
      bestScore = myScore;
      best = s;
    }
  }
  return best;
}

async function discoverTenantSpSitesInWorker(tenantOrigin, targetKeywords = '') {
  const origin = normalizeSpTenantOrigin(tenantOrigin);
  if (!origin) return { ok: false, sites: [] };
  const q1 = origin + "/_api/search/query?querytext=" + encodeURIComponent("'contentclass:STS_Site'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=100";
  const r1 = await spWorkerFetchJson(q1, { tripOn401: false, expectedOrigin: origin });
  if (r1.circuitBroken) return { ok: false, circuitBroken: true, circuitStatus: r1.status, sites: [] };
  if (r1.authNeeded) return { ok: false, authNeeded: true, sites: [] };
  const sites = r1.ok ? parseSpSearchSiteRows(r1.data, origin) : [];
  let q2Ok = false;
  if (targetKeywords) {
    const safeTokens = String(targetKeywords).replace(/[^A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0671-\u06D3 ]+/g, ' ').split(/\s+/).filter((t) => t.length >= 3 && !SP_STOP_WORDS.has(t.toLowerCase()) && !SP_KQL_OPS_RE.test(t)).slice(0, 4);
    if (safeTokens.length > 0) {
      const quoted = safeTokens.map((t) => '"' + t + '"').join(' ');
      const q2 = origin + "/_api/search/query?querytext=" + encodeURIComponent("'(contentclass:STS_Site OR contentclass:STS_Web) " + quoted + "'") + "&selectproperties=" + encodeURIComponent("'Title,Path'") + "&rowlimit=30";
      const r2 = await spWorkerFetchJson(q2, { tripOn401: false, expectedOrigin: origin });
      if (r2.circuitBroken) return { ok: false, circuitBroken: true, circuitStatus: r2.status, sites };
      if (r2.authNeeded) return { ok: false, authNeeded: true, sites };
      if (r2.ok) {
        q2Ok = true;
        const seen = new Set(sites.map((x) => x.siteUrl.toLowerCase()));
        for (const extra of parseSpSearchSiteRows(r2.data, origin)) {
          if (!seen.has(extra.siteUrl.toLowerCase())) {
            seen.add(extra.siteUrl.toLowerCase());
            sites.push(extra);
          }
        }
      }
    }
  }
  return { ok: Boolean(r1.ok || q2Ok), sites };
}

function spOdataEncode(p) {
  return encodeURIComponent(String(p || '').replace(/'/g, "''"));
}

async function crawlSpSiteViaRestInWorker(rawSiteUrl, courseName, siteTitle = '', expectedTenantOrigin = '') {
  let siteUrl = '', sitePath = '', origin = '';
  try {
    const u = new URL(String(rawSiteUrl || '').trim());
    if (u.protocol !== 'https:' || u.port !== '' || !SP_HOST_RE.test(u.hostname)) return null;
    if (/-(?:my|admin)\.sharepoint(?:-df)?\.com$/i.test(u.hostname)) return null;
    if (expectedTenantOrigin && u.origin !== expectedTenantOrigin) return null;
    let decPath = u.pathname;
    try { decPath = decodeURIComponent(decPath); } catch { return null; }
    const m = decPath.replace(/\/+$/, '').match(/^(\/(?:sites|teams)\/[^/?#]+)/i);
    if (!m) return null;
    const spath = m[1];
    if (spath.includes('\\') || /[\x00-\x1f\x7f]/.test(spath) || spath.split('/').some((seg) => seg === '..' || seg === '.')) return null;
    origin = u.origin;
    sitePath = spath;
    siteUrl = origin + sitePath;
  } catch {
    return null;
  }

  const cleanBidi = (s) => String(s || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const junkFileRe = /^(~\$|\.|desktop\.ini$|thumbs\.db$)/i;
  const skipExtRe = /\.(tmp|url|lnk)$/i;
  const detectFileType = (fname) => {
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
  const isSafeRelPath = (rawP, confineBase) => {
    const p = String(rawP || '').replace(/\/+$/, '');
    let dec = p;
    try { dec = decodeURIComponent(p); } catch { return false; }
    if (!p || /[\x00-\x1f\x7f\\]/.test(dec) || dec.split('/').some((seg) => seg === '..' || seg === '.')) return false;
    const base = String(confineBase || '').toLowerCase().replace(/\/+$/, '');
    if (!base) return false;
    const pLow = p.toLowerCase();
    return pLow === base || pLow.startsWith(base + '/');
  };
  const asArray = (node) => {
    if (!node) return [];
    if (Array.isArray(node.results)) return node.results;
    return Array.isArray(node) ? node : [];
  };

  let webSucceeded = false;
  let circuitBroken = false;
  let circuitStatus = 0;
  let authNeeded = false;
  const visitedFolders = new Set();
  const seenFilePaths = new Set();
  const seenDiscFolders = new Set();
  const files = [];
  const foldersSet = new Set();
  const discoveredFolders = [];

  const recordDiscFolder = (segs, modAt = '', modBy = '') => {
    const cleanSegs = (segs || []).map((s) => cleanBidi(String(s || '').trim())).filter(Boolean);
    if (!cleanSegs.length) return;
    const fk = cleanSegs.join('/').toLowerCase();
    if (seenDiscFolders.has(fk)) return;
    seenDiscFolders.add(fk);
    discoveredFolders.push({
      folder: cleanSegs.join(' / '),
      path: cleanSegs,
      modifiedAt: String(modAt || ''),
      modifiedBy: String(modBy || ''),
    });
  };

  const fetchSpFolder = async (folderPath, labelPrefix, depth, confineRoot) => {
    if (circuitBroken || authNeeded || visitedFolders.size >= MAX_FOLDERS_PER_COURSE) return false;
    const effConfine = confineRoot || sitePath;
    if (!isSafeRelPath(folderPath, effConfine)) return false;
    const fpKey = String(folderPath || '').toLowerCase().replace(/\/+$/, '');
    if (!fpKey || visitedFolders.has(fpKey)) return false;
    visitedFolders.add(fpKey);
    if (visitedFolders.size > 1) await humanDelay(600, 1000);
    if (depth > 0 && labelPrefix) recordDiscFolder(labelPrefix.split('/'));

    const apiPath = siteUrl + "/_api/web/GetFolderByServerRelativePath(decodedurl='" + spOdataEncode(folderPath) + "')?$expand=Folders,Files,Files/ModifiedBy";
    let resp = await spWorkerFetchJson(apiPath, { tripOn401: webSucceeded, expectedOrigin: origin });
    if (!resp.ok && !resp.circuitBroken && !resp.authNeeded && (resp.status === 400 || resp.status === 404 || resp.status === 501)) {
      const apiLegacy = siteUrl + "/_api/web/GetFolderByServerRelativeUrl('" + spOdataEncode(folderPath) + "')?$expand=Folders,Files,Files/ModifiedBy";
      resp = await spWorkerFetchJson(apiLegacy, { tripOn401: webSucceeded, expectedOrigin: origin });
    }
    if (resp.circuitBroken) { circuitBroken = true; circuitStatus = resp.status || 401; return false; }
    if (resp.authNeeded) { authNeeded = true; return false; }
    if (!resp.ok || !resp.data || !resp.data.d) return false;
    webSucceeded = true;

    const d = resp.data.d;
    const spFiles = asArray(d.Files);
    for (const f of spFiles) {
      if (!f || !f.Name || !f.ServerRelativeUrl) continue;
      const fname = cleanBidi(String(f.Name));
      if (!fname || junkFileRe.test(fname) || skipExtRe.test(fname)) continue;
      const srvUrl = String(f.ServerRelativeUrl);
      if (!isSafeRelPath(srvUrl, effConfine)) continue;
      if (seenFilePaths.has(srvUrl.toLowerCase())) continue;
      seenFilePaths.add(srvUrl.toLowerCase());
      const fSegs = (labelPrefix || 'General').split('/').map((s) => cleanBidi(s.trim())).filter(Boolean);
      const restValueUrl = siteUrl + "/_api/web/GetFileByServerRelativePath(decodedurl='" + spOdataEncode(srvUrl) + "')/$value";
      const dlUrl = siteUrl + '/_layouts/15/download.aspx?SourceUrl=' + encodeURIComponent(srvUrl);
      const viewUrl = origin + srvUrl.split('/').map((seg) => encodeURIComponent(seg)).join('/');
      files.push({
        name: fname.slice(0, 160),
        folder: fSegs.join(' / ') || 'General',
        folderPath: fSegs.length ? fSegs : ['General'],
        fileType: detectFileType(fname),
        courseGuess: courseName || siteTitle || '',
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

    const spFolders = asArray(d.Folders);
    for (const sub of spFolders) {
      if (circuitBroken || authNeeded || visitedFolders.size >= MAX_FOLDERS_PER_COURSE) break;
      if (!sub || !sub.Name) continue;
      const sname = cleanBidi(String(sub.Name));
      if (!sname || sname === 'Forms' || sname.startsWith('_') || sname.startsWith('.')) continue;
      if (depth === 0 || (depth === 1 && /^general$/i.test(labelPrefix))) foldersSet.add(sname);
      const basePrefix = labelPrefix ? labelPrefix : (/^(class materials|مواد الفئة)$/i.test(sname) ? 'General' : '');
      const nextLabel = basePrefix ? (basePrefix + ' / ' + sname) : sname;
      recordDiscFolder(nextLabel.split('/'), sub.TimeLastModified ? String(sub.TimeLastModified).slice(0, 10) : '', '');
      if (depth < MAX_CRAWL_DEPTH && sub.ServerRelativeUrl) {
        const confinePrefix = String(effConfine).toLowerCase().replace(/\/+$/, '');
        if (!String(sub.ServerRelativeUrl).toLowerCase().startsWith(confinePrefix + '/')) continue;
        await fetchSpFolder(sub.ServerRelativeUrl, nextLabel, depth + 1, effConfine);
      }
    }
    return true;
  };

  try {
    const libRoot = sitePath + '/Shared Documents';
    await fetchSpFolder(libRoot, '', 0, libRoot);
    if (!circuitBroken && !authNeeded && files.length === 0) {
      await fetchSpFolder(libRoot + '/General', 'General', 1, libRoot);
    }

    let cmLibCrawled = false;
    if (!circuitBroken && !authNeeded) {
      const listsApi = siteUrl + "/_api/web/lists?$filter=" + encodeURIComponent("BaseTemplate eq 101 and Hidden eq false") + "&$select=Title,RootFolder/ServerRelativeUrl&$expand=RootFolder";
      const lResp = await spWorkerFetchJson(listsApi, { tripOn401: webSucceeded, expectedOrigin: origin });
      if (lResp.circuitBroken) { circuitBroken = true; circuitStatus = lResp.status || 401; }
      else if (lResp.authNeeded && !webSucceeded) { authNeeded = true; }
      else if (lResp.ok && lResp.data && lResp.data.d) {
        webSucceeded = true;
        const lArr = asArray(lResp.data.d);
        for (const lst of lArr) {
          if (circuitBroken || visitedFolders.size >= MAX_FOLDERS_PER_COURSE) break;
          const lTitle = cleanBidi(String((lst && lst.Title) || ''));
          const lRoot = (lst && lst.RootFolder && lst.RootFolder.ServerRelativeUrl) ? String(lst.RootFolder.ServerRelativeUrl).replace(/\/+$/, '') : '';
          if (!lRoot) continue;
          const isSystemLib = /^(documents|shared documents|المستندات|site assets|style library|form templates|site pages|preservation hold library|drop off library|microfeed|content and structure reports)$/i.test(lTitle)
            || /\/(shared documents|siteassets|style library|formservertemplates|sitepages|preservationholdlibrary)$/i.test(lRoot);
          if (isSystemLib || !isSafeRelPath(lRoot, sitePath) || !lRoot.toLowerCase().startsWith(sitePath.toLowerCase() + '/')) continue;
          if (visitedFolders.has(lRoot.toLowerCase())) continue;
          const isClassMaterials = /^(class materials|مواد الفئة)$/i.test(lTitle) || /\/class materials$/i.test(lRoot);
          await humanDelay(600, 1000);
          const targetLabel = isClassMaterials ? 'General / Class Materials' : ('General / ' + (lTitle || lRoot.split('/').pop()));
          const okCm = await fetchSpFolder(lRoot, targetLabel, 1, lRoot);
          if (okCm && isClassMaterials) cmLibCrawled = true;
        }
      }
    }
    if (!circuitBroken && !authNeeded && !cmLibCrawled) {
      for (const cand of [
        { path: sitePath + '/Class Materials', confine: sitePath + '/Class Materials' },
        { path: libRoot + '/General/Class Materials', confine: libRoot },
        { path: libRoot + '/Class Materials', confine: libRoot },
      ]) {
        if (circuitBroken || visitedFolders.size >= MAX_FOLDERS_PER_COURSE) break;
        if (visitedFolders.has(cand.path.toLowerCase())) continue;
        const okCm = await fetchSpFolder(cand.path, 'General / Class Materials', 1, cand.confine);
        if (okCm) break;
      }
    }
  } catch {}

  return {
    usedRest: webSucceeded,
    circuitBroken,
    circuitStatus,
    authNeeded,
    siteUrl,
    sharePointFrameId: null,
    activeCourse: courseName || siteTitle || '',
    channelUrl: siteUrl,
    files,
    folders: Array.from(foldersSet),
    folderEntries: discoveredFolders,
    discoveredFolders,
  };
}

const autoDeepSharedCooldown = new Map();
let autoDeepSharedBusy = false;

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

async function fetchPdfBytesDirect(rawUrl, maxBytes = 26214400) {
  if (!isAllowedPdfFetchUrl(rawUrl)) return { ok: false };
  const candidates = [];
  const dl = buildSharePointDownloadUrl(rawUrl);
  if (dl && dl !== rawUrl && isAllowedPdfFetchUrl(dl)) candidates.push(dl);
  candidates.push(rawUrl);
  for (const cand of candidates) {
    if (TeamsSafetyBreaker.isTripped()) {
      return { ok: false, circuitBroken: true, status: TeamsSafetyBreaker.status };
    }
    try {
      const resp = await fetch(cand, { credentials: 'include' });
      if (resp.status === 401 || resp.status === 429 || (resp.redirected && isAuthRedirectUrl(resp.url))) {
        const st = authOrLimitStatus(resp);
        TeamsSafetyBreaker.trip(st, st === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
        return { ok: false, circuitBroken: true, status: st };
      }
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
    if (TeamsSafetyBreaker.isTripped()) {
      return { ok: false, circuitBroken: true, status: TeamsSafetyBreaker.status };
    }
    try {
      const resp = await fetch(cand, { credentials: 'include' });
      if (resp.status === 401 || resp.status === 429 || (resp.redirected && isAuthRedirectUrl(resp.url))) {
        const st = authOrLimitStatus(resp);
        TeamsSafetyBreaker.trip(st, st === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
        return { ok: false, circuitBroken: true, status: st };
      }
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
// BACKGROUND PDF DOWNLOAD QUEUE (CONCURRENCY = 1, HUMAN-PACED + CIRCUIT BREAKER)
// =========================================================
const PdfDownloadQueue = {
  items: [],
  failedJobs: [],
  active: 0,
  stats: { downloaded: 0, skipped: 0, failed: 0, pending: 0, failedNames: [] },
  seenKeys: new Set(),

  syncFailedNames() {
    this.stats.failed = this.failedJobs.length;
    this.stats.failedNames = this.failedJobs.slice(0, 10).map((j) => j.name || 'PDF');
  },

  recordFailure(job) {
    const key = String(job.restValueUrl || job.url || job.name || '').toLowerCase();
    if (key) this.seenKeys.delete(key);
    const exists = this.failedJobs.some((f) => String(f.restValueUrl || f.url || f.name || '').toLowerCase() === key);
    if (!exists) {
      this.failedJobs.unshift({
        name: job.name || 'document.pdf',
        url: job.url || '',
        restValueUrl: job.restValueUrl || '',
        course: job.course || 'General',
        taskId: job.taskId || '',
        tabId: job.tabId || null,
        frameId: typeof job.frameId === 'number' ? job.frameId : null,
      });
      this.failedJobs = this.failedJobs.slice(0, 30);
    }
    this.syncFailedNames();
  },

  async retryFailed() {
    await TeamsSafetyBreaker.hydrate();
    if (!this.failedJobs.length) return { ok: true, retried: 0 };
    if (!TeamsSafetyBreaker.reset(false)) {
      return { ok: false, retried: 0, error: 'فترة تهدئة نشطة بعد HTTP 429 — انتظر دقيقة ثم أعد المحاولة.' };
    }
    const toRetry = [...this.failedJobs];
    this.failedJobs = [];
    this.syncFailedNames();
    let added = 0;
    for (const job of toRetry) {
      const k = String(job.restValueUrl || job.url || job.name || '').toLowerCase();
      if (k) this.seenKeys.delete(k);
      this.items.push(job);
      added++;
    }
    this.stats.pending = this.items.length + this.active;
    await this.persistStats();
    this.pump();
    return { ok: true, retried: added };
  },

  async enqueue(candidates, tabId = null, defaultFrameId = null, forceRetry = false) {
    const cfg = await getConfig();
    if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) return { ok: false, enqueued: 0 };
    const clean = (Array.isArray(candidates) ? candidates : []).filter((c) => {
      if (!c) return false;
      const hasValidUrl = isAllowedPdfFetchUrl(c.url) || isAllowedPdfFetchUrl(c.restValueUrl);
      if (!hasValidUrl) return false;
      const nm = String(c.name || '').toLowerCase();
      const u = String(c.url || c.restValueUrl || '').toLowerCase();
      return nm.endsWith('.pdf') || u.includes('.pdf') || u.includes('download.aspx') || u.includes('/$value');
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
      const k = String(m.restValueUrl || m.url || m.name || '').toLowerCase();
      if (!k) continue;
      if (forceRetry) this.seenKeys.delete(k);
      if (this.seenKeys.has(k)) { this.stats.skipped++; continue; }
      this.seenKeys.add(k);
      const targetFrameId = typeof m.sharePointFrameId === 'number' ? m.sharePointFrameId : defaultFrameId;
      this.items.push({ ...m, tabId, frameId: targetFrameId });
      added++;
    }
    this.stats.pending = this.items.length + this.active;
    await this.persistStats();
    this.pump();
    return { ok: true, enqueued: added };
  },

  async persistStats() {
    this.syncFailedNames();
    try { await chrome.storage.local.set({ pdfQueueStats: { ...this.stats } }); } catch {}
  },

  pump() {
    if (TeamsSafetyBreaker.isTripped()) {
      this.stats.pending = this.items.length + this.active;
      void this.persistStats();
      return;
    }
    while (this.active < PDF_CONCURRENCY && this.items.length > 0 && !TeamsSafetyBreaker.isTripped()) {
      const job = this.items.shift();
      this.active++;
      this.stats.pending = this.items.length + this.active;
      this.runOne(job).finally(async () => {
        if (this.items.length > 0 && !TeamsSafetyBreaker.isTripped()) {
          await humanDelay(FOLDER_MIN_DELAY_MS, FOLDER_MAX_DELAY_MS);
        }
        this.active--;
        this.stats.pending = this.items.length + this.active;
        void this.persistStats();
        if (this.items.length > 0 && !TeamsSafetyBreaker.isTripped()) this.pump();
      });
    }
  },

  async runOne(job) {
    if (TeamsSafetyBreaker.isTripped()) { this.recordFailure(job); return; }
    const cfg = await getConfig();
    if (!isAllowedLocalAppUrl(cfg.appUrl) || !cfg.syncToken) { this.recordFailure(job); return; }
    let fetched = null;
    if (job.tabId) {
      try {
        const sendOpts = (typeof job.frameId === 'number' && job.frameId >= 0) ? { frameId: job.frameId } : undefined;
        fetched = await new Promise((resolve) => {
          const payload = {
            type: 'MASAR_FETCH_PDF_BYTES',
            url: job.url || '',
            restValueUrl: job.restValueUrl || '',
            fileName: job.name || 'document.pdf',
          };
          const cb = (r) => {
            if (chrome.runtime.lastError) resolve(null);
            else resolve(r || null);
          };
          if (sendOpts) chrome.tabs.sendMessage(job.tabId, payload, sendOpts, cb);
          else chrome.tabs.sendMessage(job.tabId, payload, cb);
        });
      } catch {}
    }
    if (fetched && fetched.circuitBroken) {
      TeamsSafetyBreaker.trip(fetched.status || 401, fetched.status === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
      this.recordFailure(job);
      return;
    }
    if (!fetched || !fetched.ok || !fetched.base64Data) {
      fetched = await fetchPdfBytesDirect(job.restValueUrl || job.url, 26214400);
    }
    if (fetched && fetched.circuitBroken) {
      TeamsSafetyBreaker.trip(fetched.status || 401, fetched.status === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
      this.recordFailure(job);
      return;
    }
    if (!fetched || !fetched.ok || !fetched.base64Data) {
      this.recordFailure(job);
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
        const k = String(job.restValueUrl || job.url || job.name || '').toLowerCase();
        this.failedJobs = this.failedJobs.filter((f) => String(f.restValueUrl || f.url || f.name || '').toLowerCase() !== k);
        this.syncFailedNames();
        await appendSyncLog({
          kind: 'pdf_ok',
          title: job.name || 'PDF',
          detail: data.scheduleQueued ? 'تم حفظه واكتشاف جدول امتحانات!' : ('تم حفظه (' + (data.pageCount || 0) + ' ص)'),
        });
      } else {
        this.recordFailure(job);
      }
    } catch {
      this.recordFailure(job);
    }
  },
};

// =========================================================
// CORE PUSH SYNC ENGINE (SHARED BY CONTENT SCRIPTS & BACKGROUND RUNNER)
// =========================================================
async function executePushSync(msg, sender) {
  if (typeof sender !== 'undefined' && sender && sender.id && sender.id !== chrome.runtime.id) {
    return { ok: false, error: 'مرسل غير موثوق.' };
  }
  const cfg = await getConfig();
  if (!isAllowedLocalAppUrl(cfg.appUrl)) {
    return { ok: false, error: 'رابط خادم مسار غير مسموح به — تحقق من إعدادات الإضافة.' };
  }
  const incomingSourceType = msg.sourceType || 'teams';
  if (incomingSourceType === 'teams') {
    const senderUrl = String((sender && sender.url) || '').toLowerCase();
    const fromInternal = !sender || !sender.tab;
    const isAllowedTeamsSender = /^https:\/\/(?:[a-z0-9-]+\.)*(?:teams\.microsoft\.com|teams\.cloud\.microsoft|onedrive\.cloud\.microsoft|teams\.live\.com|sharepoint(?:-df)?\.com|assignments\.onenote\.com)(?:\/|$)/.test(senderUrl);
    if (!fromInternal && !isAllowedTeamsSender) {
      return { ok: false, error: 'مصدر غير مصرح به لبيانات Teams.' };
    }
  }
  if (incomingSourceType === 'whatsapp') {
    const senderUrl = String((sender && sender.url) || '');
    const fromInternal = !sender || !sender.tab;
    if (!fromInternal && !senderUrl.startsWith('https://web.whatsapp.com/')) {
      return { ok: false, error: 'مصدر غير مصرح به لرسائل واتساب.' };
    }
    const localWa = String(cfg.waGroups || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const allowedWa = Array.from(new Set([...localWa, ...(cfg.remoteWaGroups || [])])).map((g) => String(g).toLowerCase()).filter(Boolean);
    const grpName = String(msg.activeCourse || msg.sourceName || '').trim().toLowerCase();
    const isManualGroupSync = Boolean(msg.manualGroupSync && grpName && senderUrl.startsWith('https://web.whatsapp.com/'));
    if (!fromInternal && !isManualGroupSync && (!grpName || allowedWa.length === 0 || !allowedWa.some((g) => grpName.includes(g)))) {
      return { ok: true, accepted: 0, skipped: true };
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
    return { ok: true, accepted: 0, addedCount: 0, updatedCount: 0, duplicateCount: 0, coursesAccepted: 0, skipped: true, skippedExcluded: true };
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
  const sanitizeCtrlBidi = (v, maxLen) => String(v || '').replace(/[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, maxLen);
  const filteredSharedFolders = (Array.isArray(msg.sharedFolders) ? msg.sharedFolders.slice(0, 300) : [])
    .filter((f) => f && typeof f === 'object')
    .map((f) => {
      const rawPath = Array.isArray(f.path) ? f.path : (Array.isArray(f.folderPath) ? f.folderPath : String(f.folder || '').split('/'));
      const cleanPath = rawPath.map((s) => sanitizeCtrlBidi(s, 80)).filter((s) => s && s !== '.' && s !== '..').slice(0, 8);
      return cleanPath.length ? {
        folder: cleanPath.join(' / ').slice(0, 300),
        path: cleanPath,
        modifiedAt: sanitizeCtrlBidi(f.modifiedAt, 80),
        modifiedBy: sanitizeCtrlBidi(f.modifiedBy, 120),
      } : null;
    })
    .filter(Boolean);

  const pageText = typeof msg.pageText === 'string' ? msg.pageText.trim() : '';
  const pageLinks = Array.isArray(msg.pageLinks) ? msg.pageLinks : [];
  const pageHash = pageText ? 'pg:' + simpleHash(activeCourse + '|' + pageText.slice(0, 4000)) : '';
  const shouldSendPageText = Boolean(pageText.length >= 20 && (msg.force || !sentSet.has(pageHash)));

  const rawChatMsgs = Array.isArray(msg.chatMessages) ? msg.chatMessages.slice(-200) : [];
  const sanitizedChatMsgs = (incomingSourceType === 'whatsapp' ? rawChatMsgs : [])
    .filter((cm) => cm && typeof cm === 'object' && (cm.text || cm.externalMessageId || (Array.isArray(cm.attachments) && cm.attachments.length)))
    .map((cm) => ({
      externalMessageId: String(cm.externalMessageId || '').slice(0, 160),
      direction: cm.direction === 'out' ? 'out' : 'in',
      status: cm.direction === 'out' && ['sent', 'delivered', 'read'].includes(String(cm.status || '')) ? String(cm.status) : (cm.direction === 'out' ? 'delivered' : ''),
      sender: String(cm.sender || '').slice(0, 80),
      senderColor: String(cm.senderColor || '').slice(0, 40),
      preMeta: String(cm.preMeta || '').slice(0, 160),
      timestamp: String(cm.timestamp || '').slice(0, 60),
      dateDivider: String(cm.dateDivider || '').slice(0, 48),
      text: String(cm.text || '').slice(0, 2500),
      quotedSender: String(cm.quotedSender || '').slice(0, 80),
      quotedText: String(cm.quotedText || '').slice(0, 300),
      attachments: Array.isArray(cm.attachments)
        ? cm.attachments.slice(0, 8).filter((a) => a && typeof a === 'object').map((a) => ({
            name: String(a.name || 'مرفق').slice(0, 140),
            originalUrl: String(a.originalUrl || a.url || '').startsWith('https://') ? String(a.originalUrl || a.url).slice(0, 600) : '',
            kind: String(a.kind || '').slice(0, 24),
          }))
        : [],
    }));

  if (newCourses.length === 0 && filteredItems.length === 0 && filteredStructured.length === 0 && filteredSharedFiles.length === 0 && filteredSharedFolders.length === 0 && sanitizedChatMsgs.length === 0 && !shouldSendPageText) {
    return { ok: true, accepted: 0, addedCount: 0, updatedCount: 0, duplicateCount: 0, coursesAccepted: 0, skipped: true };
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
        if (pv && pv.circuitBroken) break;
        if (pv && pv.base64Data && (totalPvB64 + pv.base64Data.length) <= MAX_TOTAL_B64) {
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
    sharedFolders: filteredSharedFolders,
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
      return { ok: false, error: data.error || ('خطأ من مسار (' + resp.status + ')') };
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
        if (sf && /\.pdf$/i.test(sf.name || '') && (sf.restValueUrl || sf.downloadUrl || sf.viewUrl)) {
          pdfCands.push({
            name: sf.name,
            url: sf.downloadUrl || sf.viewUrl || sf.restValueUrl,
            restValueUrl: sf.restValueUrl || '',
            course: sf.courseGuess || activeCourse || 'General',
            sharePointFrameId: typeof sf.sharePointFrameId === 'number' ? sf.sharePointFrameId : msg.sharePointFrameId,
          });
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
        const targetTabId = (typeof msg.sourceTabId === 'number' ? msg.sourceTabId : null) || (sender && sender.tab && sender.tab.id) || null;
        const targetFrameId = typeof msg.sharePointFrameId === 'number' ? msg.sharePointFrameId : ((sender && typeof sender.frameId === 'number') ? sender.frameId : null);
        void PdfDownloadQueue.enqueue(pdfCands, targetTabId, targetFrameId, Boolean(msg.force));
      }
    }

    return {
      ok: true,
      via: 'desktop',
      accepted: data.accepted || 0,
      addedCount: data.addedCount || 0,
      updatedCount: data.updatedCount || 0,
      duplicateCount: data.duplicateCount || 0,
      chatAddedCount: data.chatAddedCount || 0,
      chatDuplicateCount: data.chatDuplicateCount || 0,
      reviewQueuedCount: data.reviewQueuedCount || 0,
      duplicateTitles: Array.isArray(data.duplicateTitles) ? data.duplicateTitles : [],
      coursesAccepted: data.coursesAccepted || 0,
    };
  } catch {
    return {
      ok: false,
      error: 'برنامج مسار غير شغال حالياً — افتح Masar.exe ثم أعد المحاولة.',
    };
  }
}

// =========================================================
// CATALOG DIFF + CHUNKED COURSE-BY-COURSE PUBLISH HELPERS
// =========================================================
function computeCatalogDiffLocal(scrapedCourses, existingCatalogCourses) {
  const existingList = Array.isArray(existingCatalogCourses) ? existingCatalogCourses : [];
  const courses = [];
  let totalNewCourses = 0;
  let totalNewFiles = 0;
  let totalNewPdfs = 0;
  let totalAlreadySynced = 0;

  for (const sc of scrapedCourses || []) {
    if (!sc || !sc.name) continue;
    const scNameNorm = normTitleKey(sc.name);
    const scChanNorm = normTitleKey(sc.teamsChannel || sc.name);

    const matched = existingList.find((ec) => {
      const ecName = normTitleKey(ec.name || '');
      const ecChan = normTitleKey(ec.teamsChannel || '');
      const ecCode = normTitleKey(ec.code || '');
      return (
        (ecName && (ecName === scNameNorm || ecName.includes(scNameNorm) || scNameNorm.includes(ecName))) ||
        (ecChan && (ecChan === scChanNorm || ecChan === scNameNorm)) ||
        (ecCode && ecCode.length >= 3 && scNameNorm.includes(ecCode))
      );
    });

    const existingTitles = new Set();
    const existingFileNames = new Set();
    if (matched && Array.isArray(matched.lectures)) {
      for (const lec of matched.lectures) {
        const tk = normTitleKey(lec.title || '');
        if (tk) existingTitles.add(tk);
        for (const f of (lec.files || [])) {
          const fn = String(f.name || '').trim().toLowerCase();
          if (fn) existingFileNames.add(fn);
        }
      }
    }

    const newFiles = [];
    let alreadySyncedCount = 0;
    let newPdfCount = 0;
    for (const f of (sc.files || [])) {
      if (!f || !f.name) continue;
      const fnLower = f.name.trim().toLowerCase();
      const titleKey = normTitleKey(f.name);
      const alreadyExists = existingFileNames.has(fnLower) || (Boolean(titleKey) && existingTitles.has(titleKey));
      if (alreadyExists) {
        alreadySyncedCount++;
        totalAlreadySynced++;
      } else {
        newFiles.push(f);
        totalNewFiles++;
        if (/\.pdf$/i.test(f.name)) {
          newPdfCount++;
          totalNewPdfs++;
        }
      }
    }

    const isNewCourse = !matched;
    if (isNewCourse) totalNewCourses++;
    courses.push({
      name: sc.name,
      teamsChannel: sc.teamsChannel || sc.name,
      sharePointFrameId: typeof sc.sharePointFrameId === 'number' ? sc.sharePointFrameId : null,
      isNewCourse,
      newFiles,
      newPdfCount,
      alreadySyncedCount,
    });
  }

  return { courses, totalNewCourses, totalNewFiles, totalNewPdfs, totalAlreadySynced };
}

function chunkCatalogLecturesLocal(lectures, maxChunkBytes = CATALOG_CHUNK_MAX_BYTES) {
  const limit = Math.max(256 * 1024, Number(maxChunkBytes) || CATALOG_CHUNK_MAX_BYTES);
  const chunks = [];
  let current = [];
  let currentBytes = 0;
  for (const lec of (lectures || [])) {
    if (!lec || !lec.title) continue;
    let lecBytes = lec.title.length + (lec.notes || '').length + 256;
    for (const f of (lec.files || [])) {
      lecBytes += (f.base64Data ? f.base64Data.length : 0) + (f.name ? f.name.length : 0) + (f.url ? f.url.length : 0) + 128;
    }
    if (current.length > 0 && (currentBytes + lecBytes > limit || current.length >= 25)) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(lec);
    currentBytes += lecBytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function fetchRemoteCatalogCourses(targetBase, cfg) {
  try {
    const headers = {};
    if (cfg && cfg.syncToken && isAllowedLocalAppUrl(targetBase)) {
      headers.Authorization = 'Bearer ' + cfg.syncToken;
    }
    const resp = await fetch(targetBase + '/api/catalog', { method: 'GET', headers });
    if (!resp.ok) return null;
    const data = await resp.json();
    return Array.isArray(data.courses) ? data.courses : (data.catalog && Array.isArray(data.catalog.courses) ? data.catalog.courses : []);
  } catch {
    return null;
  }
}

const CATALOG_READ_ERROR = 'تعذر قراءة الكتالوج الحالي، فتم إيقاف النشر حتى لا تتكرر الملفات. تأكد من الرابط وأن الخادم يعمل.';

async function publishCoursesChunkedToCatalog(rawCourses, sourceTabId, { diffOnly = true, onProgress } = {}) {
  const cfg = await getConfig();
  const targetBase = (cfg.catalogUrl || cfg.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, '');
  if (!isAllowedCatalogUrl(targetBase)) {
    return { ok: false, error: 'رابط الكتالوج غير صالح — استخدم https:// أو http://localhost:3000' };
  }
  if (!Array.isArray(rawCourses) || !rawCourses.length) {
    return { ok: false, error: 'لا توجد مواد أو ملفات للنشر في الكتالوج.' };
  }

  let coursesToUpload = rawCourses;
  let skippedExisting = 0;
  if (diffOnly) {
    if (onProgress) onProgress(5, 'مقارنة الملفات المسحوبة مع الكتالوج الحالي...');
    const remoteCourses = await fetchRemoteCatalogCourses(targetBase, cfg);
    if (!remoteCourses) return { ok: false, error: CATALOG_READ_ERROR };
    const diff = computeCatalogDiffLocal(rawCourses, remoteCourses);
    skippedExisting = diff.totalAlreadySynced;
    coursesToUpload = diff.courses
      .filter((c) => c.newFiles.length > 0 || c.isNewCourse)
      .map((c) => ({
        name: c.name,
        teamsChannel: c.teamsChannel,
        sharePointFrameId: c.sharePointFrameId,
        files: c.newFiles,
      }));
    if (!coursesToUpload.length) {
      return {
        ok: true,
        alreadyUpToDate: true,
        skippedExisting,
        stats: { coursesCreated: 0, coursesUpdated: 0, lecturesAdded: 0, pdfsAdded: 0 },
      };
    }
  }

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.syncToken && isAllowedLocalAppUrl(targetBase)) {
    headers.Authorization = 'Bearer ' + cfg.syncToken;
  }
  if (cfg.adminPasscode) headers['X-Masar-Admin-Passcode'] = cfg.adminPasscode;

  let totalCoursesCreated = 0;
  let totalCoursesUpdated = 0;
  let totalLecturesAdded = 0;
  let totalPdfsAdded = 0;
  let lastCatalogVersion = 0;
  let totalBatchesSent = 0;

  for (let ci = 0; ci < coursesToUpload.slice(0, 30).length; ci++) {
    if (SweepRunner.stopRequested) break;
    const c = coursesToUpload[ci];
    const files = Array.isArray(c.files) ? c.files : [];
    const lectures = [];
    let binaryPdfsAttached = 0;

    if (onProgress) {
      const pct = Math.round(10 + (ci / Math.max(1, coursesToUpload.length)) * 85);
      onProgress(pct, 'تجهيز ورفع (' + (ci + 1) + '/' + coursesToUpload.length + '): ' + c.name);
    }

    for (const f of files.slice(0, 120)) {
      if (SweepRunner.stopRequested) break;
      const fname = String(f.name || '').trim();
      if (!fname) continue;
      const folder = String(f.folder || '').trim();
      const cleanTitle = fname.replace(/\.[^.]+$/, '');
      const isPdf = /\.pdf$/i.test(fname);
      const fileObj = {
        name: fname,
        url: f.downloadUrl || f.viewUrl || f.restValueUrl || '',
        sizeBytes: Number(f.sizeBytes) || 0,
        mimeType: isPdf ? 'application/pdf' : 'application/octet-stream',
      };

      if (isPdf && binaryPdfsAttached < 12 && (f.restValueUrl || f.downloadUrl)) {
        let fetched = null;
        const frameId = typeof f.sharePointFrameId === 'number' ? f.sharePointFrameId : (typeof c.sharePointFrameId === 'number' ? c.sharePointFrameId : null);
        if (sourceTabId != null) {
          try {
            const sendOpts = typeof frameId === 'number' ? { frameId } : undefined;
            const r = await chrome.tabs.sendMessage(
              sourceTabId,
              { type: 'MASAR_FETCH_PDF_BYTES', url: f.downloadUrl || f.viewUrl, restValueUrl: f.restValueUrl || '', maxBytes: 8 * 1024 * 1024 },
              sendOpts
            );
            if (r && r.ok && r.base64Data) fetched = r;
          } catch {}
        }
        if (!fetched) {
          const direct = await fetchPdfBytesDirect(f.restValueUrl || f.downloadUrl, 8 * 1024 * 1024);
          if (direct && direct.ok && direct.base64Data) fetched = direct;
        }
        if (fetched && fetched.base64Data) {
          fileObj.base64Data = fetched.base64Data;
          fileObj.sizeBytes = fetched.sizeBytes || fileObj.sizeBytes;
          binaryPdfsAttached += 1;
        }
      }

      lectures.push({
        title: cleanTitle,
        folder,
        notes: folder ? ('مجلد SharePoint: ' + folder) : '',
        files: fileObj.url || fileObj.base64Data ? [fileObj] : [],
      });
    }

    const lectureChunks = lectures.length ? chunkCatalogLecturesLocal(lectures, CATALOG_CHUNK_MAX_BYTES) : [[]];
    for (let bi = 0; bi < lectureChunks.length; bi++) {
      if (SweepRunner.stopRequested) break;
      if (onProgress && lectureChunks.length > 1) {
        const pct = Math.round(10 + ((ci + (bi + 0.5) / lectureChunks.length) / Math.max(1, coursesToUpload.length)) * 85);
        onProgress(pct, 'رفع ' + c.name + ' (دفعة ' + (bi + 1) + '/' + lectureChunks.length + ')...');
      }
      const resp = await fetch(targetBase + '/api/catalog/import-from-extension', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          defaultPublished: cfg.catalogPublishMode !== 'draft',
          courses: [{
            name: String(c.name || '').trim(),
            teamsChannel: String(c.teamsChannel || c.name || '').trim(),
            lectures: lectureChunks[bi],
          }],
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          error: data.error || ('رفض الخادم النشر (' + resp.status + ') — تأكد من كلمة مرور الأدمن وصلاحية رابط الكتالوج.'),
        };
      }
      totalBatchesSent++;
      totalCoursesCreated += Number(data.stats?.coursesCreated || 0);
      totalCoursesUpdated += Number(data.stats?.coursesUpdated || 0);
      totalLecturesAdded += Number(data.stats?.lecturesAdded || 0);
      totalPdfsAdded += Number(data.stats?.pdfsAdded || 0);
      if (data.catalogVersion) lastCatalogVersion = data.catalogVersion;
    }
  }

  await appendSyncLog({
    kind: 'catalog',
    title: 'نشر في كتالوج مسار (v' + (lastCatalogVersion || '?') + ')',
    detail: '+' + totalLecturesAdded + ' محاضرة · ' + totalPdfsAdded + ' PDF' + (skippedExisting ? ' · تخطي ' + skippedExisting + ' مكرر' : ''),
  });

  return {
    ok: true,
    catalogVersion: lastCatalogVersion,
    skippedExisting,
    batchesSent: totalBatchesSent,
    stats: {
      coursesCreated: totalCoursesCreated,
      coursesUpdated: totalCoursesUpdated,
      lecturesAdded: totalLecturesAdded,
      pdfsAdded: totalPdfsAdded,
    },
  };
}

// =========================================================
// RESILIENT BACKGROUND SWEEP RUNNER (SURVIVES POPUP CLOSE!)
// =========================================================
const SweepRunner = {
  stopRequested: false,
  pendingDiffBatch: null, // { tabId, courses, diff }
  state: {
    running: false,
    kind: '',
    pct: 0,
    label: '',
    statusText: '',
    statusKind: '',
    diffPreview: null,
    updatedAt: '',
  },

  async updateState(patch) {
    this.state = { ...this.state, ...patch, updatedAt: new Date().toISOString() };
    try {
      await chrome.storage.local.set({ activeJob: this.state });
    } catch {}
    try {
      chrome.runtime.sendMessage({ type: 'MASAR_JOB_PROGRESS', state: this.state, pdfQueueStats: PdfDownloadQueue.stats }, () => {
        void chrome.runtime.lastError;
      });
    } catch {}
  },

  async scanActiveTabFrames(tabId, allowedGroups) {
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
  },

  async tryClickCourse(tabId, courseName) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: clickCourseInTeams, args: [courseName] });
    for (const r of results || []) if (r && r.result && r.result.clicked) return r.result;
    return { clicked: false };
  },

  async tryGoBack(tabId) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: goBackToAllTeams });
    for (const r of results || []) if (r && r.result && r.result.navigatedBack) return true;
    return false;
  },

  async listChannels(tabId, courseName) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: listAcademicChannelsForTeam, args: [courseName] });
    for (const r of results || []) {
      if (r && Array.isArray(r.result) && r.result.length > 0) return r.result;
    }
    return [];
  },

  async clickChannel(tabId, courseName, channelName) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: clickChannelInTeam, args: [courseName, channelName] });
    for (const r of results || []) if (r && r.result && r.result.clicked) return true;
    return false;
  },

  async waitForCourseHeader(tabId, targetCourseName, maxTries = 6) {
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
  },

  async navigateToCourse(tabId, cname) {
    let ck = await this.tryClickCourse(tabId, cname);
    if (ck.clicked && !ck.openedChannel) {
      await sleep(800);
      if (this.stopRequested) return false;
      ck = await this.tryClickCourse(tabId, cname);
    }
    if (!ck.clicked && await this.tryGoBack(tabId)) {
      await sleep(1650);
      if (this.stopRequested) return false;
      ck = await this.tryClickCourse(tabId, cname);
      if (ck.clicked && !ck.openedChannel) {
        await sleep(800);
        ck = await this.tryClickCourse(tabId, cname);
      }
    }
    if (!ck.clicked) return false;
    await sleep(1000);
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: ensurePostsStreamOpen, args: [cname] });
    await this.waitForCourseHeader(tabId, cname, 7);
    return true;
  },

  async getKnownCourseNames() {
    try {
      const st = await chrome.storage.local.get(['confirmedCourses', 'catalogCourses', 'excludedCourses']);
      const all = [
        ...(Array.isArray(st.confirmedCourses) ? st.confirmedCourses : []),
        ...(Array.isArray(st.catalogCourses) ? st.catalogCourses : []),
        ...(Array.isArray(st.excludedCourses) ? st.excludedCourses : []),
      ];
      return Array.from(new Set(all.map((c) => String(c || '').trim()).filter((c) => c.length >= 3)));
    } catch {
      return [];
    }
  },

  async scanSharedAcrossFrames(tabId, courseFallback, skipSiteUrls = [], allowUnseenFallback = false, otherCourseNames = [], restOnly = false, explicitSiteUrl = '', targetFrameId = null) {
    const execTarget = (typeof targetFrameId === 'number') ? { tabId, frameIds: [targetFrameId] } : { tabId, allFrames: true };
    const frameResults = await chrome.scripting.executeScript({ target: execTarget, func: scanSharedFrameAsync, args: [courseFallback || '', skipSiteUrls || [], Boolean(allowUnseenFallback), Array.isArray(otherCourseNames) ? otherCourseNames : [], Boolean(restOnly), String(explicitSiteUrl || '')] });
    const files = [], folders = new Set(), folderItemsMap = new Map(), discoveredFoldersMap = new Map();
    const debugFrames = [];
    const seenFileKeys = new Set();
    let usedRest = false, hasClassMaterialsRest = false, activeCourse = courseFallback || '', channelUrl = '', siteUrl = '', sharePointFrameId = null;
    let circuitBroken = false, circuitStatus = 0, breadcrumbPath = [], rowSignature = '';
    let skippedMismatchInfo = null, skippedStaleCount = 0, staleOtherCourse = '';
    for (const fr of frameResults || []) {
      const r = fr && fr.result;
      if (!r) continue;
      let frameHost = '';
      try { frameHost = new URL(String(r.channelUrl || r.siteUrl || '')).hostname; } catch {}
      if (frameHost || r.usedRest || r.skippedHidden || r.skippedStale || r.skippedMismatch) {
        const tag = (frameHost || 'frame')
          + (r.usedRest ? ':REST' : '')
          + (r.skippedHidden ? ':hidden' : '')
          + (r.skippedStale ? ':stale' : '')
          + (r.skippedMismatch ? ':mismatch' : '')
          + ((r.files && r.files.length) ? (':' + r.files.length + 'f') : '');
        if (!debugFrames.includes(tag) && debugFrames.length < 8) debugFrames.push(tag);
      }
      if (r.skippedHidden) continue;
      if (r.skippedStale) {
        skippedStaleCount++;
        if (r.staleOtherCourse && !staleOtherCourse) staleOtherCourse = r.staleOtherCourse;
        continue;
      }
      if (r.skippedMismatch) {
        if (!skippedMismatchInfo && r.mismatchInfo) skippedMismatchInfo = r.mismatchInfo;
        continue;
      }
      if (r.circuitBroken) {
        circuitBroken = true;
        circuitStatus = Number(r.status || 401);
        TeamsSafetyBreaker.trip(circuitStatus, circuitStatus === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
      }
      if (r.usedRest) {
        usedRest = true;
        if (r.hasClassMaterialsRest) hasClassMaterialsRest = true;
        if (typeof fr.frameId === 'number') sharePointFrameId = fr.frameId;
      }
      if (r.siteUrl && !siteUrl) {
        siteUrl = r.siteUrl;
        if (sharePointFrameId == null && typeof fr.frameId === 'number') sharePointFrameId = fr.frameId;
      }
      if (r.activeCourse && !activeCourse) activeCourse = r.activeCourse;
      if (r.channelUrl && !channelUrl) channelUrl = r.channelUrl;
      if (Array.isArray(r.breadcrumbPath) && r.breadcrumbPath.length > breadcrumbPath.length) {
        breadcrumbPath = r.breadcrumbPath;
      }
      if (r.rowSignature && (!rowSignature || (r.files && r.files.length > 0) || (r.folders && r.folders.length > 0))) {
        rowSignature = r.rowSignature;
      }
      for (const f of (r.files || [])) {
        const k = (String(f.folder || '') + '|' + String(f.name || '')).toLowerCase();
        if (!seenFileKeys.has(k)) {
          seenFileKeys.add(k);
          files.push({ ...f, sharePointFrameId: typeof fr.frameId === 'number' ? fr.frameId : sharePointFrameId });
        }
      }
      for (const fld of (r.folders || [])) folders.add(fld);
      for (const fi of (r.folderItems || [])) {
        if (fi && fi.name && !folderItemsMap.has(fi.name.toLowerCase())) {
          folderItemsMap.set(fi.name.toLowerCase(), fi);
        }
      }
      for (const df of (r.discoveredFolders || [])) {
        if (!df) continue;
        const fp = Array.isArray(df.folderPath) ? df.folderPath.map((s) => String(s || '').trim()).filter(Boolean) : String(df.folder || '').split('/').map((s) => s.trim()).filter(Boolean);
        if (!fp.length) continue;
        const fk = fp.join('/').toLowerCase();
        const prev = discoveredFoldersMap.get(fk);
        if (!prev) {
          discoveredFoldersMap.set(fk, {
            folder: fp.join(' / '),
            path: fp,
            modifiedAt: String(df.modifiedAt || ''),
            modifiedBy: String(df.modifiedBy || ''),
          });
        } else {
          if (!prev.modifiedAt && df.modifiedAt) prev.modifiedAt = String(df.modifiedAt);
          if (!prev.modifiedBy && df.modifiedBy) prev.modifiedBy = String(df.modifiedBy);
        }
      }
    }
    const finalCourse = activeCourse || courseFallback || '';
    return {
      usedRest,
      hasClassMaterialsRest,
      circuitBroken,
      circuitStatus,
      siteUrl,
      sharePointFrameId,
      activeCourse: finalCourse,
      channelUrl,
      breadcrumbPath,
      rowSignature,
      files: files.map((f) => ({ ...f, courseGuess: finalCourse || f.courseGuess || '' })),
      folders: Array.from(folders),
      folderItems: Array.from(folderItemsMap.values()),
      discoveredFolders: Array.from(discoveredFoldersMap.values()),
      skippedMismatchInfo,
      skippedStaleCount,
      staleOtherCourse,
      debugFrames,
    };
  },

  async openSharedTabReliably(tabId, { forceBounce = false } = {}) {
    if (forceBounce && !TeamsSafetyBreaker.isTripped()) {
      try {
        await chrome.scripting.executeScript({ target: { tabId }, func: bounceTeamsSharedTab });
      } catch {}
      await sleep(1100);
    }
    for (let tryIdx = 0; tryIdx < 6; tryIdx++) {
      if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return { opened: false, stopped: true };
      const target = tryIdx < 3 ? { tabId } : { tabId, allFrames: true };
      let res = [];
      try {
        res = await chrome.scripting.executeScript({ target, func: ensureSharedTabOpen, args: [false] });
      } catch {}
      const list = (res || []).map((r) => r && r.result).filter(Boolean);
      if (list.some((r) => r.alreadyOpen && r.selected)) {
        return { opened: true, alreadyOpen: true };
      }
      if (list.some((r) => r.switched)) {
        // Read-only confirmation probe on the exact same target — never re-click Shared to confirm!
        for (let poll = 0; poll < 3; poll++) {
          await sleep(600);
          if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return { opened: false, stopped: true };
          try {
            const confirmRes = await chrome.scripting.executeScript({ target, func: isSharedTabSelectedOnly });
            const confirmList = (confirmRes || []).map((r) => r && r.result).filter(Boolean);
            if (confirmList.some((r) => r.selected)) {
              return { opened: true, switched: true };
            }
          } catch {}
        }
        continue;
      }
      if (list.some((r) => r.switchedToGeneral)) {
        await sleep(1600);
        continue;
      }
      if (list.some((r) => r.openedOverflow)) {
        await sleep(600);
        continue;
      }
      await sleep(850);
    }
    return { opened: false };
  },

  async resolveTenantSpContext(tabId) {
    let tenantOrigin = '';
    let mainSpFrameId = null;
    const sitesMap = new Map();
    let circuitBroken = false;
    let circuitStatus = 0;

    try {
      const res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: discoverTenantSpSitesAsync });
      for (const fr of res || []) {
        const r = fr && fr.result;
        if (!r || !r.isSp) continue;
        if (r.circuitBroken) {
          circuitBroken = true;
          circuitStatus = r.status || 401;
          TeamsSafetyBreaker.trip(circuitStatus, circuitStatus === 429 ? 'HTTP 429 (معدل طلبات مرتفع)' : 'HTTP 401 (انتهاء/رفض الجلسة)');
        }
        const normMain = normalizeSpTenantOrigin(r.mainTenantOrigin || r.origin);
        if (normMain && (!tenantOrigin || !r.isMyHost)) tenantOrigin = normMain;
        if (!r.isMyHost && typeof fr.frameId === 'number' && mainSpFrameId == null) {
          mainSpFrameId = fr.frameId;
        }
        for (const s of (r.sites || [])) {
          if (s && s.siteUrl && !sitesMap.has(s.siteUrl.toLowerCase())) {
            sitesMap.set(s.siteUrl.toLowerCase(), s);
          }
        }
      }
    } catch {}

    let workerAuthNeeded = false;
    if (tenantOrigin) {
      try {
        const prev = await chrome.storage.local.get('lastSpTenantOrigin');
        if (!prev || !prev.lastSpTenantOrigin || mainSpFrameId != null) {
          await chrome.storage.local.set({ lastSpTenantOrigin: tenantOrigin });
        }
      } catch {}
    } else {
      try {
        const st = await chrome.storage.local.get('lastSpTenantOrigin');
        tenantOrigin = normalizeSpTenantOrigin(st && st.lastSpTenantOrigin);
      } catch {}
    }

    if (tenantOrigin && !circuitBroken && !TeamsSafetyBreaker.isTripped()) {
      const wr = await discoverTenantSpSitesInWorker(tenantOrigin);
      if (wr.circuitBroken) {
        circuitBroken = true;
        circuitStatus = wr.circuitStatus || 401;
      } else if (wr.authNeeded) {
        workerAuthNeeded = true;
      } else if (wr.ok) {
        for (const s of (wr.sites || [])) {
          if (s && s.siteUrl && !sitesMap.has(s.siteUrl.toLowerCase())) {
            sitesMap.set(s.siteUrl.toLowerCase(), s);
          }
        }
      }
    }

    return {
      tenantOrigin,
      mainSpFrameId,
      workerAuthNeeded,
      sites: Array.from(sitesMap.values()),
      circuitBroken,
      circuitStatus,
    };
  },

  async tryDirectTenantCrawlForCourse(tabId, courseName, otherCourseNames = [], tenantCtx = null) {
    if (!courseName || TeamsSafetyBreaker.isTripped()) return null;
    const ctx = tenantCtx || await this.resolveTenantSpContext(tabId);
    if (ctx.circuitBroken || TeamsSafetyBreaker.isTripped()) {
      return { circuitBroken: true, circuitStatus: ctx.circuitStatus || TeamsSafetyBreaker.status || 401, activeCourse: courseName, files: [], folders: [], folderEntries: [] };
    }
    if (!ctx.tenantOrigin) return null;

    let matched = matchCourseToTenantSite(courseName, ctx.sites, otherCourseNames);
    if (!matched && !ctx.workerAuthNeeded) {
      const extra = await discoverTenantSpSitesInWorker(ctx.tenantOrigin, courseName);
      if (extra.circuitBroken) {
        return { circuitBroken: true, circuitStatus: extra.circuitStatus || 401, activeCourse: courseName, files: [], folders: [], folderEntries: [] };
      }
      if (extra.authNeeded) ctx.workerAuthNeeded = true;
      if (extra.ok && extra.sites.length) {
        const seen = new Set(ctx.sites.map((s) => s.siteUrl.toLowerCase()));
        for (const s of extra.sites) {
          if (!seen.has(s.siteUrl.toLowerCase())) {
            seen.add(s.siteUrl.toLowerCase());
            ctx.sites.push(s);
          }
        }
        matched = matchCourseToTenantSite(courseName, ctx.sites, otherCourseNames);
      }
    }
    if (!matched || !matched.siteUrl) return null;

    let wCrawl = null;
    if (!ctx.workerAuthNeeded) {
      wCrawl = await crawlSpSiteViaRestInWorker(matched.siteUrl, courseName, matched.title, ctx.tenantOrigin);
      if (wCrawl && wCrawl.circuitBroken) return wCrawl;
      if (wCrawl && wCrawl.authNeeded) ctx.workerAuthNeeded = true;
      if (wCrawl && wCrawl.usedRest && (wCrawl.files.length > 0 || (wCrawl.folderEntries && wCrawl.folderEntries.length > 0))) {
        return wCrawl;
      }
    }

    // Fallback: if worker cookies were unavailable and a main SharePoint frame is mounted, crawl ONLY that frame
    if ((!wCrawl || wCrawl.authNeeded) && ctx.mainSpFrameId != null) {
      const fScan = await this.scanSharedAcrossFrames(tabId, courseName, [], false, otherCourseNames, true, matched.siteUrl, ctx.mainSpFrameId);
      if (fScan && (fScan.circuitBroken || (fScan.usedRest && (fScan.files.length > 0 || (fScan.discoveredFolders && fScan.discoveredFolders.length > 0))))) {
        return {
          ...fScan,
          folderEntries: fScan.discoveredFolders || [],
        };
      }
    }
    return wCrawl && wCrawl.usedRest ? wCrawl : null;
  },

  async crawlSharedFolderTree(tabId, resolvedCourse, pathStack, currentFolders, progressLabel, basePct, skipSiteUrls, state) {
    if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;
    if (pathStack.length >= MAX_CRAWL_DEPTH) return;
    for (const fld of (currentFolders || [])) {
      if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;
      if (state.foldersVisited >= MAX_FOLDERS_PER_COURSE) return;
      const cleanFld = String(fld || '').trim();
      if (!cleanFld) continue;
      const nextPath = [...pathStack, cleanFld];
      const pathKey = nextPath.join('/').toLowerCase();
      if (state.visitedPaths.has(pathKey)) continue;
      state.visitedPaths.add(pathKey);
      state.foldersVisited++;

      const nextFolderLabel = nextPath.join(' / ');
      await this.updateState({
        pct: Math.min(92, basePct + Math.min(40, state.foldersVisited * 3)),
        label: progressLabel + ' ← ' + nextFolderLabel + ' (انتظار بشري آمن)',
      });

      const clickRes = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: clickSharedFolderInFrame,
        args: [cleanFld],
      });
      const clickedFrame = (clickRes || []).find((r) => r && r.result && r.result.clicked);
      if (!clickedFrame) continue;
      const activeFrameId = typeof clickedFrame.frameId === 'number' ? clickedFrame.frameId : null;

      await humanDelay(FOLDER_MIN_DELAY_MS, FOLDER_MAX_DELAY_MS);
      if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;

      let sub = await this.scanSharedAcrossFrames(tabId, resolvedCourse, skipSiteUrls);
      if (sub.circuitBroken) {
        state.circuitBroken = true;
        state.circuitStatus = sub.circuitStatus;
        return;
      }
      if (!sub.files.length && !sub.folders.length && (!sub.rowSignature || sub.rowSignature === state.lastSignature)) {
        await sleep(1800);
        if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;
        sub = await this.scanSharedAcrossFrames(tabId, resolvedCourse, skipSiteUrls);
        if (sub.circuitBroken) {
          state.circuitBroken = true;
          state.circuitStatus = sub.circuitStatus;
          return;
        }
      }
      const prevSig = state.lastSignature;
      const navChanged = Boolean(
        (sub.rowSignature && sub.rowSignature !== prevSig)
        || (Array.isArray(sub.breadcrumbPath) && sub.breadcrumbPath.some((seg) => seg.toLowerCase() === cleanFld.toLowerCase()))
      );
      if (!navChanged) {
        // Click did not navigate into the folder; skip without polluting parent files under child path
        continue;
      }
      if (sub.rowSignature) state.lastSignature = sub.rowSignature;

      for (const f of sub.files) {
        const tagged = {
          ...f,
          folder: nextFolderLabel,
          folderPath: [...nextPath],
          courseGuess: resolvedCourse || f.courseGuess,
        };
        const fk = (pathKey + '|' + String(tagged.name || '')).toLowerCase();
        if (!state.seenKeys.has(fk)) {
          state.seenKeys.add(fk);
          state.allFiles.push(tagged);
        }
      }
      state.allFolders.add(nextFolderLabel);
      if (state.allFolderEntries) {
        const parentMeta = state.folderMetaMap ? state.folderMetaMap.get(cleanFld.toLowerCase()) : null;
        if (!state.allFolderEntries.has(pathKey)) {
          state.allFolderEntries.set(pathKey, {
            folder: nextFolderLabel,
            path: [...nextPath],
            modifiedAt: (parentMeta && parentMeta.modifiedAt) || '',
            modifiedBy: (parentMeta && parentMeta.modifiedBy) || '',
          });
        }
        for (const fi of (sub.folderItems || [])) {
          if (!fi || !fi.name) continue;
          const childPath = [...nextPath, String(fi.name).trim()];
          const childKey = childPath.join('/').toLowerCase();
          if (!state.allFolderEntries.has(childKey)) {
            state.allFolderEntries.set(childKey, {
              folder: childPath.join(' / '),
              path: childPath,
              modifiedAt: String(fi.modifiedAt || ''),
              modifiedBy: String(fi.modifiedBy || ''),
            });
          }
        }
      }

      if (sub.folders.length > 0 && nextPath.length < MAX_CRAWL_DEPTH) {
        await this.crawlSharedFolderTree(tabId, resolvedCourse, nextPath, sub.folders, progressLabel, basePct, skipSiteUrls, state);
        if (this.stopRequested || TeamsSafetyBreaker.isTripped()) return;
      }

      // Navigate cleanly back to parent folder in the exact SharePoint frame that was clicked!
      const parentLabel = pathStack.length === 0 ? 'Documents' : (pathStack[pathStack.length - 1] || 'General');
      const isLeavingRootReplacement = pathStack.length === 0 || nextPath.length === 2;
      const backTarget = activeFrameId !== null ? { tabId, frameIds: [activeFrameId] } : { tabId, allFrames: true };
      const backRes = await chrome.scripting.executeScript({
        target: backTarget,
        func: navigateBackFromSharedFolder,
        args: [parentLabel, isLeavingRootReplacement],
      });
      let didNavBack = (backRes || []).some((r) => r && r.result && r.result.navigated);
      if (!didNavBack && isLeavingRootReplacement) {
        const rootBackRes = await chrome.scripting.executeScript({
          target: backTarget,
          func: goBackToGeneralSharedInFrame,
        });
        didNavBack = (rootBackRes || []).some((r) => r && r.result && r.result.clicked);
      }
      // Restore parent signature so sibling navigation compares against parent, NOT previous child!
      state.lastSignature = prevSig;
      await humanDelay(FOLDER_MIN_DELAY_MS, FOLDER_MAX_DELAY_MS);
      if (!didNavBack) {
        // Avoid clicking sibling folders while still stuck inside the previous child folder
        break;
      }
    }
  },

  async collectSharedForCourse(tabId, courseName, progressLabel, basePct, skipSiteUrls = [], tenantCtx = null, skipDirectFastPath = false) {
    const knownAll = await this.getKnownCourseNames();
    const otherCourseNames = knownAll.filter((c) => !courseName || c.toLowerCase() !== courseName.toLowerCase());
    const openState = await this.openSharedTabReliably(tabId);
    let base = { usedRest: false, circuitBroken: false, circuitStatus: 0, siteUrl: '', sharePointFrameId: null, activeCourse: courseName || '', channelUrl: '', breadcrumbPath: [], rowSignature: '', files: [], folders: [], skippedMismatchInfo: null, skippedStaleCount: 0, staleOtherCourse: '', debugFrames: [] };

    for (let attempt = 0; attempt < 13; attempt++) {
      if (this.stopRequested || TeamsSafetyBreaker.isTripped()) break;
      await sleep(1000);
      if ((attempt === 2 || attempt === 6) && base.skippedStaleCount > 0 && !base.usedRest && base.files.length === 0 && base.folders.length === 0) {
        await this.openSharedTabReliably(tabId, { forceBounce: true });
        await sleep(1200);
      } else if ((attempt === 3 || attempt === 7) && !base.usedRest && base.files.length === 0 && base.folders.length === 0) {
        await this.openSharedTabReliably(tabId, { forceBounce: attempt === 7 });
        await sleep(1000);
      }
      base = await this.scanSharedAcrossFrames(tabId, courseName, skipSiteUrls, attempt >= 3, otherCourseNames);
      if (base.circuitBroken) break;
      if (base.usedRest && (base.files.length > 0 || attempt >= 2)) break;
      if (!base.usedRest && (base.files.length > 0 || base.folders.length > 0) && attempt >= 2) break;
      if (!skipDirectFastPath && attempt === 1 && courseName && !base.usedRest && base.files.length === 0 && base.folders.length === 0) {
        const direct = await this.tryDirectTenantCrawlForCourse(tabId, courseName, otherCourseNames, tenantCtx);
        if (direct && (direct.circuitBroken || direct.files.length > 0 || (direct.folderEntries && direct.folderEntries.length > 0))) {
          return direct;
        }
      }
    }

    const resolvedCourse = courseName || base.activeCourse;
    if (base.circuitBroken || TeamsSafetyBreaker.isTripped()) {
      return {
        circuitBroken: true,
        circuitStatus: base.circuitStatus || TeamsSafetyBreaker.status || 401,
        siteUrl: base.siteUrl,
        sharePointFrameId: base.sharePointFrameId,
        activeCourse: resolvedCourse,
        channelUrl: base.channelUrl,
        files: [],
        folders: [],
      };
    }

    const hasGeneralFolderRow = base.folders.some((f) => /^(general|عامة)$/i.test(String(f || '').trim()));
    const isAtLibraryRoot = !base.usedRest && (hasGeneralFolderRow || (Array.isArray(base.breadcrumbPath) && base.breadcrumbPath.length === 0 && base.folders.length > 0 && base.files.length === 0));
    const rootStack = isAtLibraryRoot
      ? []
      : (Array.isArray(base.breadcrumbPath) && base.breadcrumbPath.length > 0 ? [...base.breadcrumbPath] : ['General']);
    const allFiles = base.files.map((f) => {
      if (Array.isArray(f.folderPath) && f.folderPath.length > 0) return f;
      const segs = String(f.folder || 'General').split('/').map((s) => s.trim()).filter(Boolean);
      return { ...f, folder: segs.join(' / ') || 'General', folderPath: segs.length ? segs : ['General'] };
    });
    const seenKeys = new Set(allFiles.map((f) => ((f.folderPath || [f.folder || 'General']).join('/') + '|' + String(f.name || '')).toLowerCase()));
    const allFolders = new Set(base.folders);
    const allFolderEntries = new Map();
    const folderMetaMap = new Map();
    for (const fi of (base.folderItems || [])) {
      if (fi && fi.name) folderMetaMap.set(String(fi.name).trim().toLowerCase(), fi);
    }
    const registerFolderEntry = (pathArr, modAt = '', modBy = '') => {
      const cleanArr = (pathArr || []).map((s) => String(s || '').trim()).filter(Boolean);
      if (!cleanArr.length) return;
      const fk = cleanArr.join('/').toLowerCase();
      const prev = allFolderEntries.get(fk);
      if (!prev) {
        allFolderEntries.set(fk, {
          folder: cleanArr.join(' / '),
          path: cleanArr,
          modifiedAt: String(modAt || ''),
          modifiedBy: String(modBy || ''),
        });
      } else {
        if (!prev.modifiedAt && modAt) prev.modifiedAt = String(modAt);
        if (!prev.modifiedBy && modBy) prev.modifiedBy = String(modBy);
      }
    };
    for (const df of (base.discoveredFolders || [])) {
      registerFolderEntry(df.path || String(df.folder || '').split('/'), df.modifiedAt, df.modifiedBy);
    }
    for (const fi of (base.folderItems || [])) {
      if (!fi || !fi.name) continue;
      registerFolderEntry([...rootStack, fi.name], fi.modifiedAt, fi.modifiedBy);
    }

    const cmFolderToCrawl = (base.usedRest && !base.hasClassMaterialsRest)
      ? base.folders.filter((f) => /^(class materials|مواد الفئة)$/i.test(String(f || '').trim()))
      : [];
    const domFoldersToCrawl = !base.usedRest ? base.folders : cmFolderToCrawl;

    if (domFoldersToCrawl.length > 0) {
      const domStartStack = !base.usedRest ? rootStack : ['General'];
      const crawlState = {
        allFiles,
        allFolders,
        allFolderEntries,
        folderMetaMap,
        seenKeys,
        visitedPaths: new Set(domStartStack.length ? [domStartStack.join('/').toLowerCase()] : []),
        foldersVisited: 0,
        lastSignature: base.rowSignature || '',
        circuitBroken: false,
        circuitStatus: 0,
      };
      await this.crawlSharedFolderTree(tabId, resolvedCourse, domStartStack, domFoldersToCrawl, progressLabel, basePct, skipSiteUrls, crawlState);
      if (crawlState.circuitBroken || TeamsSafetyBreaker.isTripped()) {
        return {
          circuitBroken: true,
          circuitStatus: crawlState.circuitStatus || TeamsSafetyBreaker.status || 401,
          siteUrl: base.siteUrl,
          sharePointFrameId: base.sharePointFrameId,
          activeCourse: resolvedCourse,
          channelUrl: base.channelUrl,
          files: allFiles,
          folders: Array.from(allFolders),
          folderEntries: Array.from(allFolderEntries.values()),
        };
      }
    }
    const diagHint = ' [shared=' + (openState && openState.opened ? 'ok' : 'no') + (Array.isArray(base.debugFrames) && base.debugFrames.length ? ('; frames=' + base.debugFrames.join(',')) : '') + ']';
    const skipReason = (!allFiles.length && !allFolders.size)
      ? (base.staleOtherCourse
        ? ('إطار Teams عالق على ملفات مادة أخرى («' + base.staleOtherCourse + '») — اضغط F5 لتحديث صفحة Teams داخل هذه المادة ثم أعد المحاولة' + diagHint)
        : (base.skippedMismatchInfo
          ? ('عدم تطابق اسم موقع SharePoint: ' + (base.skippedMismatchInfo.webTitle || base.skippedMismatchInfo.sitePath || base.skippedMismatchInfo.siteUrl) + diagHint)
          : (base.skippedStaleCount ? ('إطار SharePoint قديم من مادة سابقة — اضغط F5 في Teams ثم أعد المحاولة' + diagHint) : ('لم يتم فتح تبويب Shared أو المجلد فارغ' + diagHint))))
      : '';
    return {
      circuitBroken: false,
      circuitStatus: 0,
      siteUrl: base.siteUrl,
      sharePointFrameId: base.sharePointFrameId,
      activeCourse: resolvedCourse,
      channelUrl: base.channelUrl,
      files: allFiles,
      folders: Array.from(allFolders),
      folderEntries: Array.from(allFolderEntries.values()),
      skipReason,
    };
  },

  async runSweepPosts(tabId, confirmed) {
    let visited = 0, channelsScanned = 0, added = 0, updated = 0, dupes = 0, errs = [];
    for (let i = 0; i < confirmed.length; i++) {
      if (this.stopRequested) break;
      const cname = confirmed[i];
      const pct = Math.round(((i + 0.25) / confirmed.length) * 100);
      await this.updateState({ pct, label: 'المواعيد (' + (i + 1) + '/' + confirmed.length + '): ' + cname });
      const okNav = await this.navigateToCourse(tabId, cname);
      if (!okNav) continue;
      visited++;

      const channels = await this.listChannels(tabId, cname);
      const targets = channels.length > 0 ? channels : ['General'];
      for (let ci = 0; ci < targets.length; ci++) {
        if (this.stopRequested) break;
        const chName = targets[ci];
        if (ci > 0) {
          await this.updateState({ pct: Math.min(98, pct + 5), label: cname + ' ← قناة ' + chName });
          const clickedCh = await this.clickChannel(tabId, cname, chName);
          if (!clickedCh) continue;
          await sleep(1400);
          await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: ensurePostsTabSelectedOnly });
        } else {
          await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: ensurePostsTabSelectedOnly });
        }
        await sleep(1500);
        if (this.stopRequested) break;
        const scan = await this.scanActiveTabFrames(tabId, []);
        channelsScanned++;
        if (scan.items.length > 0 || scan.pageText.length >= 40) {
          const res = await executePushSync({
            type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
            channelUrl: scan.channelUrl || '', confirmedCoursesOnly: true, courses: [cname],
            items: scan.items.map((it) => ({ ...it, courseGuess: cname })),
            sharedFiles: [], pageText: scan.pageText, pageLinks: scan.links, force: true,
          });
          if (res.ok) { added += res.addedCount || 0; updated += res.updatedCount || 0; dupes += res.duplicateCount || 0; }
          else errs.push(res.error);
        }
      }
    }
    return {
      ok: !errs.length || added > 0 || updated > 0 || dupes > 0,
      text: (errs.length ? 'انتهى سحب المواعيد مع أخطاء جزئية ⚠️' : 'انتهى سحب المواعيد والمنشورات ✓') +
        '\n• تم فحص: ' + visited + ' مادة (' + channelsScanned + ' قناة)' +
        '\n• جديد: ' + added + (updated ? ' · محدّث: ' + updated : '') + (dupes ? ' · مكرر: ' + dupes : '') +
        (errs.length ? '\n• أخطاء (' + errs.length + '): ' + errs[0] : ''),
      kind: errs.length ? 'err' : 'ok',
    };
  },

  async runSweepShared(tabId, confirmed, { collectOnly = false } = {}) {
    let visited = 0, added = 0, updated = 0, dupes = 0, totalLectures = 0, totalPdfs = 0, perCourseLog = [], errs = [];
    const seenSiteUrls = [];
    const collectedCourses = [];

    const pushSharedInChunks = async (cname, chUrl, fileList, spFrameId, folderEntries = []) => {
      let cAdd = 0, cUpd = 0, cDup = 0;
      if (!fileList.length && folderEntries.length) {
        const res = await executePushSync({
          type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
          sourceTabId: tabId, sharePointFrameId: spFrameId,
          channelUrl: chUrl || '', confirmedCoursesOnly: true, courses: [cname],
          items: [], sharedFiles: [], sharedFolders: folderEntries.slice(0, 300), force: true,
        });
        if (!res.ok) return { ok: false, error: res.error };
        return { ok: true, addedCount: res.addedCount || 0, updatedCount: res.updatedCount || 0, duplicateCount: res.duplicateCount || 0 };
      }
      for (let off = 0; off < fileList.length; off += 40) {
        const chunk = fileList.slice(off, off + 40);
        const res = await executePushSync({
          type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
          sourceTabId: tabId, sharePointFrameId: spFrameId,
          channelUrl: chUrl || '', confirmedCoursesOnly: true, courses: [cname],
          items: [], sharedFiles: chunk, sharedFolders: off === 0 ? folderEntries.slice(0, 300) : [], force: true,
        });
        if (!res.ok) return { ok: false, error: res.error };
        cAdd += res.addedCount || 0;
        cUpd += res.updatedCount || 0;
        cDup += res.duplicateCount || 0;
      }
      return { ok: true, addedCount: cAdd, updatedCount: cUpd, duplicateCount: cDup };
    };

    const knownAll = await this.getKnownCourseNames();
    let tenantCtx = await this.resolveTenantSpContext(tabId);
    if (!tenantCtx.tenantOrigin && !this.stopRequested && !TeamsSafetyBreaker.isTripped()) {
      await this.openSharedTabReliably(tabId);
      await sleep(2000);
      tenantCtx = await this.resolveTenantSpContext(tabId);
    }

    for (let i = 0; i < confirmed.length; i++) {
      if (this.stopRequested) break;
      const cname = confirmed[i];
      const otherCourseNames = knownAll.filter((c) => !cname || c.toLowerCase() !== cname.toLowerCase());
      const pct = Math.round(((i + 0.2) / confirmed.length) * (collectOnly ? 78 : 100));
      await this.updateState({ pct, label: (collectOnly ? 'مسح للكتالوج' : 'ملفات Shared') + ' (' + (i + 1) + '/' + confirmed.length + '): ' + cname });

      let shared = null;
      if (tenantCtx && tenantCtx.tenantOrigin) {
        const direct = await this.tryDirectTenantCrawlForCourse(tabId, cname, otherCourseNames, tenantCtx);
        if (direct && (direct.circuitBroken || direct.files.length > 0 || (direct.folderEntries && direct.folderEntries.length > 0))) {
          shared = direct;
          if (!direct.circuitBroken && i < confirmed.length - 1) {
            await humanDelay(2000, 3500);
          }
        }
      }
      if (!shared) {
        const okNav = await this.navigateToCourse(tabId, cname);
        if (!okNav) {
          perCourseLog.push('⚠️ ' + cname + ': لم يُعثر على المادة في القائمة');
          continue;
        }
        shared = await this.collectSharedForCourse(tabId, cname, '(' + (i + 1) + '/' + confirmed.length + ') ' + cname, Math.min(95, pct + 8), seenSiteUrls, tenantCtx, true);
      }
      if (shared.circuitBroken || TeamsSafetyBreaker.isTripped()) {
        errs.push('تم إيقاف السحب مؤقتاً لحماية حساب Teams (HTTP ' + (shared.circuitStatus || TeamsSafetyBreaker.status || 401) + ')');
        perCourseLog.push('⚠️ ' + cname + ': إيقاف وقائي لحماية الجلسة');
        break;
      }
      visited++;
      if (shared.siteUrl && !seenSiteUrls.includes(shared.siteUrl.toLowerCase())) {
        seenSiteUrls.push(shared.siteUrl.toLowerCase());
      }
      if (shared.files.length > 0) {
        const coursePdfCount = shared.files.filter((f) => /\.pdf$/i.test(f.name || '')).length;
        totalLectures += shared.files.length;
        totalPdfs += coursePdfCount;
        collectedCourses.push({ name: cname, teamsChannel: cname, files: shared.files, sharePointFrameId: shared.sharePointFrameId });
        if (!collectOnly) {
          const res = await pushSharedInChunks(cname, shared.channelUrl || '', shared.files, shared.sharePointFrameId, shared.folderEntries || []);
          if (res.ok) {
            added += res.addedCount || 0;
            updated += res.updatedCount || 0;
            dupes += res.duplicateCount || 0;
            const flds = Array.from(new Set(shared.files.map((f) => f.folder || 'General'))).slice(0, 4).join('، ');
            perCourseLog.push('✓ ' + cname + ': ' + shared.files.length + ' ملف (' + coursePdfCount + ' PDF · ' + flds + ')');
          } else {
            errs.push(res.error);
            perCourseLog.push('✗ ' + cname + ': ' + res.error);
          }
        }
      } else if (!collectOnly && Array.isArray(shared.folderEntries) && shared.folderEntries.length > 0) {
        const fres = await pushSharedInChunks(cname, shared.channelUrl || '', [], shared.sharePointFrameId, shared.folderEntries);
        if (fres.ok) perCourseLog.push('• ' + cname + ': تم مزامنة ' + shared.folderEntries.length + ' مجلد (بدون ملفات)');
        else { errs.push(fres.error); perCourseLog.push('✗ ' + cname + ': ' + fres.error); }
      } else {
        perCourseLog.push('• ' + cname + ': لم تُرصد ملفات في Shared' + (shared.skipReason ? (' (' + shared.skipReason + ')') : ''));
      }
    }
    return {
      collectedCourses,
      ok: !errs.length || added > 0 || updated > 0 || dupes > 0,
      text: (errs.length ? 'انتهى سحب ملفات المواد مع أخطاء جزئية ⚠️' : 'انتهى سحب ملفات كل المواد ✓') +
        '\n• تم فحص ' + visited + ' من ' + confirmed.length + ' مادة · إجمالي: ' + totalLectures + ' ملف (' + totalPdfs + ' PDF)' +
        '\n• جديد: ' + added + (updated ? ' · محدّث: ' + updated : '') + (dupes ? ' · مكرر: ' + dupes : '') +
        (errs.length ? '\n• أخطاء (' + errs.length + '): ' + errs[0] : '') +
        (perCourseLog.length ? '\n' + perCourseLog.join('\n') : ''),
      kind: errs.length ? 'err' : 'ok',
    };
  },

  async start(kind, tabId) {
    if (this.state.running) return { ok: false, error: 'توجد عملية مسح جارية بالفعل.' };
    const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses', 'catalogCourses']);
    const excl = new Set((st.excludedCourses || []).map(normCourse).filter(Boolean));
    const confirmed = (Array.isArray(st.confirmedCourses) ? st.confirmedCourses : []).filter((c) => !excl.has(normCourse(c)));
    const catalogTargets = Array.isArray(st.catalogCourses) ? st.catalogCourses : confirmed;
    const isCatalogBatch = kind === 'preview_catalog_diff' || kind === 'publish_catalog_all';
    if (isCatalogBatch && !catalogTargets.length) {
      return { ok: false, error: 'فعّل مادة واحدة على الأقل في خانة «للكتالوج» من الخطوة 1 أولاً.' };
    }
    if (!isCatalogBatch && kind !== 'publish_catalog_open' && kind !== 'scan_shared_open' && kind !== 'publish_diff_confirmed' && !confirmed.length) {
      return { ok: false, error: 'فعّل مادة واحدة على الأقل في خانة «عندي» من الخطوة 1 أولاً.' };
    }

    await TeamsSafetyBreaker.hydrate();
    if (!TeamsSafetyBreaker.reset(false)) {
      return { ok: false, error: 'فترة تهدئة وقائية نشطة بعد HTTP 429 — انتظر دقيقة لحماية حساب Teams ثم أعد المحاولة.' };
    }
    this.stopRequested = false;
    await this.updateState({ running: true, kind, pct: 5, label: 'جاري البدء في الخلفية...', statusText: '', statusKind: '', diffPreview: null });
    updateBadge('...', '#5d69e6');

    const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
    void (async () => {
      try {
        if (kind === 'sweep_posts') {
          const r = await this.runSweepPosts(tabId, confirmed);
          await this.updateState({ running: false, pct: 100, label: 'اكتمل', statusText: r.text, statusKind: r.kind });
        } else if (kind === 'sweep_shared') {
          const r = await this.runSweepShared(tabId, confirmed, { collectOnly: false });
          await this.updateState({ running: false, pct: 100, label: 'اكتمل', statusText: r.text, statusKind: r.kind });
        } else if (kind === 'smart_all') {
          const r1 = await this.runSweepPosts(tabId, confirmed);
          let combined = r1.text;
          let finalKind = r1.kind;
          if (!this.stopRequested) {
            const r2 = await this.runSweepShared(tabId, confirmed, { collectOnly: false });
            combined += '\n\n' + r2.text;
            if (r2.kind === 'err') finalKind = 'err';
          }
          await this.updateState({ running: false, pct: 100, label: 'اكتمل', statusText: combined, statusKind: finalKind });
        } else if (kind === 'preview_catalog_diff') {
          const cfg = await getConfig();
          const targetBase = (cfg.catalogUrl || cfg.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, '');
          const r = await this.runSweepShared(tabId, catalogTargets, { collectOnly: true });
          await this.updateState({ pct: 88, label: 'مقارنة الملفات المسحوبة مع الكتالوج الحالي...' });
          const remoteCourses = isAllowedCatalogUrl(targetBase) ? await fetchRemoteCatalogCourses(targetBase, cfg) : [];
          if (!remoteCourses) throw new Error(CATALOG_READ_ERROR);
          const diff = computeCatalogDiffLocal(r.collectedCourses, remoteCourses);
          this.pendingDiffBatch = { tabId, courses: r.collectedCourses, diff };
          try {
            const slim = r.collectedCourses.map((c) => ({ ...c, files: c.files.map(({ previewBase64, previewMime, ...f }) => f) }));
            await chrome.storage.session.set({ pendingDiffBatch: { tabId, courses: slim } });
          } catch {}
          const summaryLines = diff.courses.map((c) => {
            const tag = c.isNewCourse ? ' [مادة جديدة]' : '';
            return '• ' + c.name + tag + ': +' + c.newFiles.length + ' جديد (' + c.newPdfCount + ' PDF)' + (c.alreadySyncedCount ? ' · ' + c.alreadySyncedCount + ' موجود' : '');
          });
          await this.updateState({
            running: false,
            pct: 100,
            label: 'معاينة الفروقات جاهزة',
            diffPreview: {
              totalNewCourses: diff.totalNewCourses,
              totalNewFiles: diff.totalNewFiles,
              totalNewPdfs: diff.totalNewPdfs,
              totalAlreadySynced: diff.totalAlreadySynced,
              lines: summaryLines,
            },
            statusText: diff.totalNewFiles > 0 || diff.totalNewCourses > 0
              ? ('جاهز للنشر: +' + diff.totalNewFiles + ' ملف جديد (' + diff.totalNewPdfs + ' PDF) · ' + diff.totalAlreadySynced + ' موجود بالفعل في الكتالوج.')
              : ('الكتالوج محدّث بالكامل ✓ (' + diff.totalAlreadySynced + ' ملف موجود مسبقاً).'),
            statusKind: 'ok',
          });
        } else if (kind === 'scan_shared_open') {
          await this.updateState({ pct: 18, label: 'فتح تبويب Shared وقراءة كل المجلدات الفرعية بإيقاع بشري آمن...' });
          let visibleCourse = '';
          try {
            const hdrRes = await chrome.scripting.executeScript({ target: { tabId }, func: getVisibleTeamsChannelHeader });
            visibleCourse = (hdrRes && hdrRes[0] && hdrRes[0].result) || '';
          } catch {}
          const shared = await this.collectSharedForCourse(tabId, visibleCourse, 'سحب ملفات القناة الحالية', 35, []);
          const cname = shared.activeCourse || 'SharePoint';
          if (shared.circuitBroken || TeamsSafetyBreaker.isTripped()) {
            await this.updateState({
              running: false,
              pct: 0,
              label: 'تم الإيقاف الوقائي',
              statusText: 'تم إيقاف السحب مؤقتاً لحماية حساب Teams (استجابة ' + (shared.circuitStatus || TeamsSafetyBreaker.status || 401) + '). انتظر قليلاً وتأكد أن الجلسة فعّالة ثم أعد المحاولة.',
              statusKind: 'err',
            });
          } else if (!shared.files.length && Array.isArray(shared.folderEntries) && shared.folderEntries.length > 0) {
            const fres = await executePushSync({
              type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
              sourceTabId: tabId, sharePointFrameId: shared.sharePointFrameId,
              channelUrl: shared.channelUrl || '', confirmedCoursesOnly: true,
              courses: shared.activeCourse ? [shared.activeCourse] : [], items: [],
              sharedFiles: [], sharedFolders: shared.folderEntries.slice(0, 300), force: true,
            });
            if (!fres.ok) {
              await this.updateState({ running: false, pct: 0, statusText: 'فشلت مزامنة المجلدات:\n' + (fres.error || 'خطأ غير معروف'), statusKind: 'err' });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                label: 'اكتمل',
                statusText: 'تمت مزامنة ' + shared.folderEntries.length + ' مجلد داخل Shared لـ «' + cname + '» (لا توجد ملفات حالياً) ✓',
                statusKind: 'ok',
              });
            }
          } else if (!shared.files.length) {
            await this.updateState({
              running: false,
              pct: 0,
              statusText: shared.skipReason
                ? ('تعذر سحب ملفات «' + cname + '»:\n• ' + shared.skipReason)
                : 'لم يتم العثور على ملفات داخل Shared لهذه القناة.\n• تأكد أن تبويب Shared مفتوح وظاهر فيه قائمة الملفات.\n• لو تستخدم Brave وتظهر أيقونة Shields مفعّلة على SharePoint أو Teams، جرّب إيقافها للموقع ثم أعد المحاولة.',
              statusKind: 'err',
            });
          } else {
            const pdfCount = shared.files.filter((f) => /\.pdf$/i.test(f.name || '')).length;
            const folderList = Array.from(new Set([...(shared.folders || []), ...shared.files.map((f) => f.folder || 'General')])).filter(Boolean);
            let added = 0, updated = 0, dupes = 0, sentFiles = 0, errMsg = '';
            for (let off = 0; off < shared.files.length; off += 40) {
              if (this.stopRequested) break;
              const chunk = shared.files.slice(off, off + 40);
              const pct = Math.min(96, Math.round(55 + ((off + chunk.length) / shared.files.length) * 40));
              await this.updateState({ pct, label: 'إرسال ' + Math.min(off + chunk.length, shared.files.length) + ' / ' + shared.files.length + ' ملف إلى مسار...' });
              const res = await executePushSync({
                type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: cname, activeCourse: cname,
                sourceTabId: tabId, sharePointFrameId: shared.sharePointFrameId,
                channelUrl: shared.channelUrl || '', confirmedCoursesOnly: true,
                courses: shared.activeCourse ? [shared.activeCourse] : [], items: [], sharedFiles: chunk, sharedFolders: off === 0 ? (shared.folderEntries || []).slice(0, 300) : [], force: true,
              });
              if (!res.ok) { errMsg = res.error || 'فشلت المزامنة.'; break; }
              sentFiles += chunk.length;
              added += res.addedCount || 0;
              updated += res.updatedCount || 0;
              dupes += res.duplicateCount || 0;
            }
            if (errMsg) {
              await this.updateState({ running: false, pct: 0, statusText: 'فشلت المزامنة:\n' + errMsg, statusKind: 'err' });
            } else if (this.stopRequested) {
              await this.updateState({
                running: false,
                pct: 0,
                label: 'تم الإيقاف',
                statusText: 'تم إيقاف سحب ملفات Shared\n• تم إرسال: ' + sentFiles + ' من ' + shared.files.length + ' ملف · جديد: ' + added,
                statusKind: 'err',
              });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                label: 'اكتمل',
                statusText: 'تم سحب ملفات Shared ✓\n• المادة: ' + cname +
                  '\n• إجمالي: ' + shared.files.length + ' ملف (' + pdfCount + ' PDF)' +
                  (folderList.length ? '\n• المجلدات: ' + folderList.slice(0, 6).join('، ') : '') +
                  '\n• جديد: ' + added + (updated ? ' · محدّث: ' + updated : '') + (dupes ? ' · مكرر: ' + dupes : ''),
                statusKind: 'ok',
              });
            }
          }
        } else if (kind === 'publish_catalog_open') {
          await this.updateState({ pct: 25, label: 'قراءة المحاضرات والـ PDF من القناة الحالية...' });
          let visibleCourse = '';
          try {
            const hdrRes = await chrome.scripting.executeScript({ target: { tabId }, func: getVisibleTeamsChannelHeader });
            visibleCourse = (hdrRes && hdrRes[0] && hdrRes[0].result) || '';
          } catch {}
          const shared = await this.collectSharedForCourse(tabId, visibleCourse, 'نشر للكتالوج', 55);
          const cname = shared.activeCourse || 'مادة Teams';
          if (shared.circuitBroken || TeamsSafetyBreaker.isTripped()) {
            await this.updateState({
              running: false,
              pct: 0,
              label: 'تم الإيقاف الوقائي',
              statusText: 'تم إيقاف النشر مؤقتاً لحماية حساب Teams (HTTP ' + (shared.circuitStatus || TeamsSafetyBreaker.status || 401) + ').',
              statusKind: 'err',
            });
          } else if (!shared.files.length) {
            await this.updateState({ running: false, pct: 0, statusText: 'لم يُعثر على ملفات في Shared لهذه المادة للنشر.', statusKind: 'err' });
          } else {
            const res = await publishCoursesChunkedToCatalog(
              [{ name: cname, teamsChannel: cname, files: shared.files, sharePointFrameId: shared.sharePointFrameId }],
              tabId,
              { diffOnly: true, onProgress: (pct, label) => { void this.updateState({ pct, label }); } }
            );
            if (!res.ok) {
              await this.updateState({ running: false, pct: 0, statusText: 'فشل النشر في الكتالوج:\n' + res.error, statusKind: 'err' });
            } else if (res.alreadyUpToDate) {
              await this.updateState({ running: false, pct: 100, statusText: 'المادة «' + cname + '» محدّثة بالفعل في الكتالوج ✓ (تخطي ' + res.skippedExisting + ' ملف موجود).', statusKind: 'ok' });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                statusText: 'تم النشر في كتالوج مسار بنجاح ✓ (الإصدار v' + (res.catalogVersion || '?') + ')' +
                  '\n• المادة: ' + cname +
                  '\n• محاضرات جديدة: ' + (res.stats?.lecturesAdded || 0) + ' · PDF: ' + (res.stats?.pdfsAdded || 0) +
                  (res.skippedExisting ? '\n• تم تخطي ' + res.skippedExisting + ' ملف موجود مسبقاً' : ''),
                statusKind: 'ok',
              });
            }
          }
        } else if (kind === 'publish_catalog_all') {
          const r = await this.runSweepShared(tabId, catalogTargets, { collectOnly: true });
          if (!r.collectedCourses.length) {
            await this.updateState({ running: false, pct: 0, statusText: 'لم تُرصد ملفات للنشر في الكتالوج.', statusKind: 'err' });
          } else {
            const res = await publishCoursesChunkedToCatalog(r.collectedCourses, tabId, {
              diffOnly: true,
              onProgress: (pct, label) => { void this.updateState({ pct: Math.min(99, 75 + Math.round(pct * 0.24)), label }); },
            });
            if (!res.ok) {
              await this.updateState({ running: false, pct: 0, statusText: 'فشل النشر في الكتالوج:\n' + res.error, statusKind: 'err' });
            } else if (res.alreadyUpToDate) {
              await this.updateState({ running: false, pct: 100, statusText: 'كل المواد محدّثة بالفعل في الكتالوج ✓ (' + res.skippedExisting + ' ملف موجود مسبقاً).', statusKind: 'ok' });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                statusText: 'تم نشر الجديد في كتالوج مسار ✓ (الإصدار v' + (res.catalogVersion || '?') + ')' +
                  '\n• مواد جديدة: ' + (res.stats?.coursesCreated || 0) + ' · محاضرات جديدة: ' + (res.stats?.lecturesAdded || 0) + ' · PDF: ' + (res.stats?.pdfsAdded || 0) +
                  (res.skippedExisting ? '\n• تخطي ' + res.skippedExisting + ' ملف موجود مسبقاً · ' + (res.batchesSent || 1) + ' دفعة رفع' : ''),
                statusKind: 'ok',
              });
            }
          }
        } else if (kind === 'publish_diff_confirmed') {
          const batch = this.pendingDiffBatch || (await chrome.storage.session.get('pendingDiffBatch')).pendingDiffBatch;
          if (!batch || !batch.courses || !batch.courses.length) {
            await this.updateState({ running: false, pct: 0, statusText: 'لا توجد معاينة محفوظة — اضغط «معاينة الجديد» أولاً.', statusKind: 'err' });
          } else {
            const res = await publishCoursesChunkedToCatalog(batch.courses, batch.tabId, {
              diffOnly: true,
              onProgress: (pct, label) => { void this.updateState({ pct, label }); },
            });
            this.pendingDiffBatch = null;
            if (res.ok) await chrome.storage.session.remove('pendingDiffBatch');
            if (!res.ok) {
              await this.updateState({ running: false, pct: 0, diffPreview: null, statusText: 'فشل النشر في الكتالوج:\n' + res.error, statusKind: 'err' });
            } else if (res.alreadyUpToDate) {
              await this.updateState({ running: false, pct: 100, diffPreview: null, statusText: 'كل الملفات موجودة بالفعل في الكتالوج ✓', statusKind: 'ok' });
            } else {
              await this.updateState({
                running: false,
                pct: 100,
                diffPreview: null,
                statusText: 'تم نشر الجديد فقط بنجاح ✓ (الإصدار v' + (res.catalogVersion || '?') + ')' +
                  '\n• محاضرات جديدة: ' + (res.stats?.lecturesAdded || 0) + ' · PDF: ' + (res.stats?.pdfsAdded || 0) +
                  (res.skippedExisting ? ' · تخطي ' + res.skippedExisting + ' مكرر' : ''),
                statusKind: 'ok',
              });
            }
          }
        }
      } catch (e) {
        await this.updateState({ running: false, pct: 0, statusText: 'خطأ أثناء التنفيذ: ' + (e && e.message ? e.message : String(e)), statusKind: 'err' });
      } finally {
        clearInterval(keepAlive);
        if (!this.stopRequested && this.state.statusText) {
          try {
            chrome.notifications.create({
              type: 'basic',
              iconUrl: 'icon128.png',
              title: this.state.statusKind === 'err' ? 'مسار: العملية فيها مشكلة' : 'مسار: العملية خلصت',
              message: this.state.statusText.slice(0, 220),
            });
          } catch {}
        }
        updateBadge(badgeCount ? String(badgeCount) : '', '#197a5a');
      }
    })();

    return { ok: true, started: true };
  },
};

// Restore the last job (and its catalog preview) after the worker is restarted
chrome.storage.local.get(['activeJob']).then(({ activeJob }) => {
  if (!activeJob || SweepRunner.state.updatedAt) return;
  SweepRunner.state = activeJob.running
    ? { ...activeJob, running: false, statusText: 'توقفت العملية السابقة قبل أن تكتمل. شغّلها مرة أخرى.', statusKind: 'err' }
    : activeJob;
});

// =========================================================
// CONTEXT MENUS & LIFECYCLE
// =========================================================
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

// =========================================================
// MESSAGE ROUTER
// =========================================================
function isAuthorizedPopupSender(sender) {
  const popupUrl = chrome.runtime.getURL('popup.html');
  return Boolean(
    sender &&
    sender.id === chrome.runtime.id &&
    !sender.tab &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(popupUrl)
  );
}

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
            if (Array.isArray(remote.monitoredWhatsAppGroups)) {
              cfg.remoteWaGroups = remote.monitoredWhatsAppGroups;
              await chrome.storage.local.set({ remoteWaGroups: cfg.remoteWaGroups });
            }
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
      const safeCfg = { ...cfg, hasAdminPasscode: Boolean(cfg.adminPasscode) };
      // SECURITY: Never expose syncToken or adminPasscode to web page content scripts!
      if (!isAuthorizedPopupSender(sender)) {
        delete safeCfg.syncToken;
        delete safeCfg.adminPasscode;
      }
      safeCfg.pdfQueueStats = { ...PdfDownloadQueue.stats };
      safeCfg.activeJob = { ...SweepRunner.state };
      sendResponse(safeCfg);
    });
    return true;
  }

  if (msg.type === 'MASAR_GET_STATUS') {
    getConfig().then((cfg) => {
      sendResponse({
        ok: true,
        pdfQueueStats: { ...PdfDownloadQueue.stats },
        activeJob: { ...SweepRunner.state },
        syncLog: cfg.syncLog || [],
      });
    });
    return true;
  }

  if (msg.type === 'MASAR_RETRY_FAILED_PDFS') {
    PdfDownloadQueue.retryFailed().then((r) => sendResponse({ ...r, pdfQueueStats: { ...PdfDownloadQueue.stats } }));
    return true;
  }

  if (msg.type === 'MASAR_START_JOB') {
    if (!isAuthorizedPopupSender(sender)) {
      sendResponse({ ok: false, error: 'غير مصرح ببدء المهمة من خارج نافذة الإضافة.' });
      return;
    }
    SweepRunner.start(msg.kind, msg.tabId).then((r) => sendResponse(r));
    return true;
  }

  if (msg.type === 'MASAR_STOP_JOB') {
    if (!isAuthorizedPopupSender(sender)) {
      sendResponse({ ok: false, error: 'غير مصرح بإيقاف المهمة من خارج نافذة الإضافة.' });
      return;
    }
    SweepRunner.stopRequested = true;
    void SweepRunner.updateState({ label: 'جاري الإيقاف...' });
    sendResponse({ ok: true });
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
    executePushSync(msg, sender).then((res) => sendResponse(res));
    return true;
  }

  if (msg.type === 'MASAR_AUTO_DEEP_SHARED') {
    const senderUrl = typeof (sender && sender.url) === 'string' ? sender.url : '';
    const tabId = sender && sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : null;
    if (!sender || sender.id !== chrome.runtime.id || tabId == null || !isAllowedTeamsOrSpSenderUrl(senderUrl)) {
      sendResponse({ ok: false, error: 'مصدر غير مصرح به.' });
      return;
    }
    if (SweepRunner.state.running || autoDeepSharedBusy || TeamsSafetyBreaker.isTripped()) {
      sendResponse({ ok: false, skipped: true });
      return;
    }
    // Acquire lock synchronously BEFORE any await to eliminate TOCTOU races across frames!
    autoDeepSharedBusy = true;
    sendResponse({ ok: true, accepted: true });
    void (async () => {
      try {
        await TeamsSafetyBreaker.hydrate();
        if (SweepRunner.state.running || TeamsSafetyBreaker.isTripped()) return;
        const cfg = await getConfig();
        if (!cfg || !cfg.autoSync) return;
        const st = await chrome.storage.local.get(['confirmedCourses', 'excludedCourses', 'catalogCourses']);
        const excl = new Set((Array.isArray(st.excludedCourses) ? st.excludedCourses : []).map(normCourse).filter(Boolean));
        const confirmed = (Array.isArray(st.confirmedCourses) ? st.confirmedCourses : []).filter((c) => !excl.has(normCourse(c)));
        if (!confirmed.length) return;

        let candidate = '';
        try {
          const hdrRes = await chrome.scripting.executeScript({ target: { tabId }, func: getVisibleTeamsChannelHeader });
          candidate = (hdrRes && hdrRes[0] && hdrRes[0].result) || '';
        } catch {}
        let senderHost = '';
        try { senderHost = new URL(senderUrl).hostname.toLowerCase(); } catch {}
        const isTeamsSender = /^(?:[a-z0-9-]+\.)*teams\.microsoft\.com$|^teams\.cloud\.microsoft$|^teams\.live\.com$/i.test(senderHost);
        if (!candidate && isTeamsSender) candidate = String(msg.courseName || '').trim();
        const candNorm = normCourse(candidate);
        if (candNorm.length < 3) return;

        const cStop = new Set(['fall', 'spring', 'summer', 'winter', '2024', '2025', '2026', '2027', '24', '25', '26', '27', 'anu', 'fcds', 'intro', 'introduction', 'to', 'and', 'of', 'the', 'in', 'for', 'level', 'course']);
        const cToks = (s) => normCourse(s).split(' ').filter((t) => t.length >= 3 && !cStop.has(t));
        const candToks = cToks(candidate);
        const matchedCourse = confirmed.find((c) => {
          const cn = normCourse(c);
          if (!cn) return false;
          if (cn === candNorm || cn.includes(candNorm) || candNorm.includes(cn)) return true;
          const ct = cToks(c);
          if (!ct.length || !candToks.length) return false;
          const sharedToks = ct.filter((tk) => candToks.includes(tk)).length;
          return (ct.length === 1 && sharedToks === 1) || sharedToks >= Math.min(2, ct.length);
        }) || '';
        if (!matchedCourse) return;

        const cdKey = normCourse(matchedCourse);
        try {
          const sCooldown = await chrome.storage.session.get('masarAutoDeepCooldown');
          if (sCooldown && sCooldown.masarAutoDeepCooldown && typeof sCooldown.masarAutoDeepCooldown === 'object') {
            for (const [k, v] of Object.entries(sCooldown.masarAutoDeepCooldown)) {
              if (!autoDeepSharedCooldown.has(k) && Number(v) > 0) autoDeepSharedCooldown.set(k, Number(v));
            }
          }
        } catch {}
        const lastAt = autoDeepSharedCooldown.get(cdKey) || 0;
        if ((Date.now() - lastAt) < 5 * 60 * 1000) return;

        const setCooldown = async (ts) => {
          if (autoDeepSharedCooldown.size > 50) {
            const oldestKey = autoDeepSharedCooldown.keys().next().value;
            if (oldestKey !== undefined) autoDeepSharedCooldown.delete(oldestKey);
          }
          autoDeepSharedCooldown.set(cdKey, ts);
          try {
            await chrome.storage.session.set({ masarAutoDeepCooldown: Object.fromEntries(autoDeepSharedCooldown.entries()) });
          } catch {}
        };

        await sleep(1500);
        if (SweepRunner.state.running || TeamsSafetyBreaker.isTripped()) return;
        const knownAll = Array.from(new Set([
          ...confirmed,
          ...(Array.isArray(st.catalogCourses) ? st.catalogCourses : []),
          ...(Array.isArray(st.excludedCourses) ? st.excludedCourses : []),
        ].map((x) => String(x || '').trim()).filter((x) => x.length >= 3)));
        const otherCourseNames = knownAll.filter((c) => normCourse(c) !== cdKey);
        // Passive auto-crawl MUST be REST-only (never scrape DOM or hijack scroll position!)
        let scan = await SweepRunner.scanSharedAcrossFrames(tabId, matchedCourse, [], false, otherCourseNames, true);
        if (scan.circuitBroken || TeamsSafetyBreaker.isTripped()) return;
        if (!scan.usedRest || (!scan.files.length && !scan.discoveredFolders.length)) {
          const direct = await SweepRunner.tryDirectTenantCrawlForCourse(tabId, matchedCourse, otherCourseNames);
          if (direct && direct.circuitBroken) return;
          if (direct && direct.usedRest && (direct.files.length || (direct.folderEntries && direct.folderEntries.length))) {
            scan = { ...direct, discoveredFolders: direct.folderEntries || direct.discoveredFolders || [] };
          }
        }
        if (!scan.usedRest || (!scan.files.length && !scan.discoveredFolders.length)) {
          // Record a 60s backoff so empty/DOM-only/stale tabs don't re-scan every pathname tweak
          await setCooldown(Date.now() - 4 * 60 * 1000);
          return;
        }
        await setCooldown(Date.now());

        let added = 0;
        if (!scan.files.length && scan.discoveredFolders.length > 0) {
          const res = await executePushSync({
            type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: matchedCourse, activeCourse: matchedCourse,
            sourceTabId: tabId, sharePointFrameId: scan.sharePointFrameId,
            channelUrl: scan.channelUrl || '', confirmedCoursesOnly: true, courses: [matchedCourse],
            items: [], sharedFiles: [], sharedFolders: scan.discoveredFolders.slice(0, 300), force: false,
          });
          if (res && res.ok) added += Number(res.addedCount || 0);
        } else {
          for (let off = 0; off < scan.files.length; off += 40) {
            const chunk = scan.files.slice(off, off + 40);
            const res = await executePushSync({
              type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: matchedCourse, activeCourse: matchedCourse,
              sourceTabId: tabId, sharePointFrameId: scan.sharePointFrameId,
              channelUrl: scan.channelUrl || '', confirmedCoursesOnly: true, courses: [matchedCourse],
              items: [], sharedFiles: chunk, sharedFolders: off === 0 ? scan.discoveredFolders.slice(0, 300) : [], force: false,
            });
            if (res && res.ok) added += Number(res.addedCount || 0);
          }
        }
        if (added > 0) {
          badgeCount += added;
          updateBadge(String(badgeCount), '#197a5a');
        }
        await appendSyncLog({
          kind: 'auto_shared',
          title: 'مسح عميق تلقائي: ' + matchedCourse.slice(0, 40),
          detail: scan.files.length + ' ملف' + (scan.discoveredFolders.length ? (' · ' + scan.discoveredFolders.length + ' مجلد') : '') + (added ? (' · جديد ' + added) : ''),
        });
      } catch {}
      finally {
        autoDeepSharedBusy = false;
      }
    })();
    return;
  }

  if (msg.type === 'MASAR_PUBLISH_CATALOG') {
    if (!isAuthorizedPopupSender(sender)) {
      sendResponse({ ok: false, error: 'غير مصرح بتنفيذ نشر الكتالوج من خارج نافذة الإضافة.' });
      return;
    }
    const sourceTabId = (typeof msg.sourceTabId === 'number' ? msg.sourceTabId : null) || (sender && sender.tab && sender.tab.id) || null;
    publishCoursesChunkedToCatalog(msg.courses || [], sourceTabId, { diffOnly: msg.diffOnly !== false })
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false, error: 'تعذر الاتصال بخادم الكتالوج.' }));
    return true;
  }

  if (msg.type === 'MASAR_WA_PUBLISH_TO_CATALOG') {
    (async () => {
      try {
        const senderUrl = String((sender && sender.url) || '');
        if (!sender || sender.id !== chrome.runtime.id || !senderUrl.startsWith('https://web.whatsapp.com/')) {
          sendResponse({ ok: false, error: 'مصدر غير مصرح به.' });
          return;
        }
        const cfg = await getConfig();
        const targetBase = (cfg.catalogUrl || cfg.appUrl || 'http://127.0.0.1:47821').replace(/\/+$/, '');
        if (!isAllowedCatalogUrl(targetBase)) {
          sendResponse({ ok: false, error: 'اضبط رابط الكتالوج في إعدادات الإضافة أولاً.' });
          return;
        }
        if (!cfg.adminPasscode) {
          sendResponse({ ok: false, error: 'أدخل كلمة مرور الأدمن في إعدادات الإضافة أولاً.' });
          return;
        }
        const courseName = String(msg.courseName || msg.groupName || 'تنبيهات الدفعة').trim().slice(0, 120);
        const title = String(msg.title || 'تحديث من واتساب').trim().slice(0, 180);
        const notes = String(msg.notes || '').trim().slice(0, 1000);
        const files = [];
        if (msg.fileName && (msg.base64Data || msg.fileUrl)) {
          files.push({
            name: String(msg.fileName).trim().slice(0, 140),
            url: msg.fileUrl || '',
            mimeType: msg.mimeType || 'application/pdf',
            base64Data: msg.base64Data || '',
          });
        }
        const headers = { 'Content-Type': 'application/json', 'X-Masar-Admin-Passcode': cfg.adminPasscode };
        if (cfg.syncToken && isAllowedLocalAppUrl(targetBase)) {
          headers.Authorization = 'Bearer ' + cfg.syncToken;
        }
        const resp = await fetch(targetBase + '/api/catalog/import-from-extension', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            courses: [{
              name: courseName,
              teamsChannel: courseName,
              lectures: [{ title, folder: 'WhatsApp', notes, files }],
            }],
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          sendResponse({ ok: false, error: data.error || 'رفض الخادم النشر (' + resp.status + ')' });
          return;
        }
        await appendSyncLog({
          kind: 'catalog',
          title: 'واتساب → كتالوج: ' + title.slice(0, 40),
          detail: courseName + ' (v' + (data.catalogVersion || '?') + ')',
        });
        sendResponse({ ok: true, catalogVersion: data.catalogVersion });
      } catch {
        sendResponse({ ok: false, error: 'تعذر الاتصال بخادم الكتالوج.' });
      }
    })();
    return true;
  }
});
