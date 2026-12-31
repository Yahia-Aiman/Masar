/* Masar Shared Module: Extensible Source Separation & Microsoft Teams File Explorer
 * Zero dependencies, zero inline event handlers, zero sample data, strict XSS escaping.
 * Byte-identical between app/ui/ and mobile/.
 */
(function (global) {
  'use strict';

  const SOURCE_META = {
    teams: { key: 'teams', label: 'Microsoft Teams', shortLabel: 'Teams' },
    whatsapp: { key: 'whatsapp', label: 'WhatsApp', shortLabel: 'WhatsApp' },
    outlook: { key: 'outlook', label: 'Outlook', shortLabel: 'Outlook' },
    manual: { key: 'manual', label: 'يدوي / أخرى', shortLabel: 'يدوي' },
    all: { key: 'all', label: 'الكل / أخرى', shortLabel: 'الكل' },
  };

  const TYPE_EXT_MAP = {
    pdf: 'pdf',
    ppt: 'ppt', pptx: 'ppt', ppsx: 'ppt',
    doc: 'word', docx: 'word', rtf: 'word', odt: 'word',
    xls: 'excel', xlsx: 'excel', csv: 'excel', ods: 'excel',
    mp4: 'video', mkv: 'video', mov: 'video', avi: 'video', webm: 'video',
    png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image',
    zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive',
  };

  const FILTER_TYPES = [
    { key: 'all', label: 'All Documents' },
    { key: 'word', label: 'Word' },
    { key: 'excel', label: 'Excel' },
    { key: 'ppt', label: 'PowerPoint' },
    { key: 'pdf', label: 'PDF' },
    { key: 'video', label: 'Video' },
  ];

  function esc(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, (ch) => (
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
    ));
  }

  function safeHexColor(raw) {
    const s = String(raw || '').trim();
    return /^#[0-9a-f]{6}$/i.test(s) ? s : '#6874ee';
  }

  function safeHttpUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    try {
      const u = new URL(s);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
    } catch {}
    return '';
  }

  function extractDriveId(raw) {
    const s = safeHttpUrl(raw);
    if (!s) return '';
    try {
      const u = new URL(s);
      const h = (u.hostname || '').toLowerCase();
      if (h !== 'drive.google.com' && !h.endsWith('.drive.google.com')) return '';
      const m = (u.pathname || '').match(/\/file\/d\/([A-Za-z0-9_\-]{6,128})/);
      if (m) return m[1];
      const qid = u.searchParams.get('id') || '';
      if (/^[A-Za-z0-9_\-]{6,128}$/.test(qid)) return qid;
    } catch {}
    return '';
  }

  function driveDownloadHref(raw) {
    const safe = safeHttpUrl(raw);
    if (!safe) return '';
    const did = extractDriveId(safe);
    return did ? ('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(did)) : safe;
  }

  function getItemSource(task) {
    if (!task || typeof task !== 'object') return 'manual';
    const explicit = String(task.source || '').trim().toLowerCase();
    if (explicit === 'teams' || explicit === 'whatsapp' || explicit === 'outlook') {
      return explicit;
    }
    const st = String(task.sourceType || '').trim().toLowerCase();
    if (st === 'whatsapp' || task.whatsappGroup || task.type === 'wa_notice') return 'whatsapp';
    if (st === 'outlook') return 'outlook';
    if (st === 'teams') return 'teams';
    if (String(task.sourceName || '').toLowerCase().includes('shared/')) return 'teams';
    if (String(task.folder || '').trim()) return 'teams';
    if (task.catalogItemId && Array.isArray(task.attachments) && task.attachments.length) {
      const hasTeamsOrDrive = task.attachments.some((a) => {
        if (!a || typeof a !== 'object') return false;
        if (a.driveFileId || a.localFileId) return true;
        const u = String(a.originalUrl || a.url || '').trim();
        if (!u) return false;
        try {
          const h = new URL(u).hostname.toLowerCase();
          return (
            h === 'teams.cloud.microsoft' ||
            h === 'teams.microsoft.com' ||
            h === 'sharepoint.com' ||
            h.endsWith('.sharepoint.com') ||
            h === 'onedrive.live.com' ||
            h.endsWith('.onedrive.live.com') ||
            h === 'drive.google.com' ||
            h.endsWith('.drive.google.com') ||
            h === 'docs.google.com'
          );
        } catch { return false; }
      });
      if (hasTeamsOrDrive) return 'teams';
    }
    return 'manual';
  }

  function getSourceLabel(sourceKey) {
    const m = SOURCE_META[sourceKey] || SOURCE_META.manual;
    return m.shortLabel;
  }

  function detectFileType(name, task) {
    const cleanName = String(name || '').split('?')[0].split('#')[0].trim();
    if (cleanName.includes('.')) {
      const ext = cleanName.split('.').pop().toLowerCase();
      if (TYPE_EXT_MAP[ext]) return TYPE_EXT_MAP[ext];
    }
    const explicit = String((task && task.fileType) || '').trim().toLowerCase();
    if (explicit && ['pdf', 'ppt', 'word', 'excel', 'video', 'image', 'archive'].includes(explicit)) {
      return explicit;
    }
    return 'other';
  }

  function normalizeFolderSegments(task) {
    if (!task || typeof task !== 'object') return ['General'];
    let rawParts = [];
    if (Array.isArray(task.folderPath) && task.folderPath.length) {
      for (const item of task.folderPath.slice(0, 32)) {
        rawParts.push(...String(item || '').split(/[/\\]+/));
      }
    } else if (typeof task.folder === 'string' && task.folder.trim()) {
      rawParts = task.folder.split(/[/\\]+/);
    } else {
      const notes = String(task.notes || '');
      const m = notes.match(/مجلد Teams \(Shared\):\s*(.+)/);
      if (m && m[1]) {
        rawParts = m[1].split(/[/\\]+/);
      }
    }
    let segs = rawParts
      .map((s) => String(s || '').replace(/[\x00-\x1f\x7f\u2066-\u2069]/g, '').trim())
      .filter((s) => s && s !== '.' && s !== '..');
    while (segs.length && /^(documents|shared documents|المستندات)$/i.test(segs[0])) {
      segs.shift();
    }
    segs = segs.slice(0, 8);
    if (!segs.length) return ['General'];
    // Normalize Teams Education root replacement: Class Materials lives under General
    if (/^class materials$/i.test(segs[0])) {
      segs = ['General', ...segs];
    }
    return segs;
  }

  function makeFolderNode(name, path) {
    return {
      name,
      path: path.slice(),
      folders: new Map(),
      files: [],
      totalFiles: 0,
      latestModified: '',
      modifiedBy: '',
    };
  }

  function cleanAttachmentName(raw) {
    let s = String(raw == null ? '' : raw).replace(/[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
    s = s.replace(/^the\s+message\s+has\s+(?:an|\d+)\s+attachments?\.\s*/i, '').trim();
    const parts = s.split(/\s+/);
    if (parts.length >= 2 && parts.length % 2 === 0) {
      const half = parts.length / 2;
      if (parts.slice(0, half).join(' ').toLowerCase() === parts.slice(half).join(' ').toLowerCase()) {
        s = parts.slice(0, half).join(' ');
      }
    }
    return s;
  }

  function buildFolderTree(items, extraFolders) {
    const root = makeFolderNode('Documents', []);
    const ensurePathNode = (segs, modAt, modBy) => {
      let node = root;
      const accPath = [];
      for (const seg of segs) {
        accPath.push(seg);
        let child = null;
        for (const [k, v] of node.folders.entries()) {
          if (k.toLowerCase() === seg.toLowerCase()) { child = v; break; }
        }
        if (!child) {
          child = makeFolderNode(seg, accPath);
          node.folders.set(seg, child);
        }
        node = child;
      }
      if (modAt && (!node.latestModified || modAt > node.latestModified)) node.latestModified = modAt;
      if (modBy && !node.modifiedBy) node.modifiedBy = modBy;
      return node;
    };

    const extras = Array.isArray(extraFolders) ? extraFolders : [];
    for (const ef of extras) {
      if (!ef || typeof ef !== 'object') continue;
      const segs = normalizeFolderSegments({ folder: ef.folder, folderPath: ef.path || ef.folderPath });
      if (segs.length) {
        ensurePathNode(segs, String(ef.modifiedAt || '').trim(), String(ef.modifiedBy || '').trim());
      }
    }

    const list = Array.isArray(items) ? items : [];
    const NOISE_ATT_RE = /^the\s+message\s+has\s+(?:an|\d+)\s+attachments?\./i;
    const isExtTeamsUrl = (u) => {
      try {
        const h = new URL(String(u || '')).hostname.toLowerCase();
        return (
          h === 'teams.cloud.microsoft' ||
          h === 'teams.microsoft.com' ||
          h.endsWith('.teams.microsoft.com') ||
          h === 'sharepoint.com' ||
          h.endsWith('.sharepoint.com') ||
          h === 'onedrive.live.com' ||
          h.endsWith('.onedrive.live.com')
        );
      } catch { return false; }
    };
    const attDriveId = (att, url) => {
      const fromUrl = extractDriveId(url);
      if (fromUrl) return fromUrl;
      const rawDid = String((att && att.driveFileId) || '');
      return /^[A-Za-z0-9_\-]{6,128}$/.test(rawDid) ? rawDid : '';
    };
    // Pre-scan course items so root ghost Teams links are hidden when a Google Drive copy exists anywhere in the course
    const courseDriveKeys = new Set();
    for (const task of list) {
      if (!task || typeof task !== 'object') continue;
      const atts = Array.isArray(task.attachments) ? task.attachments : [];
      for (const att of atts) {
        const u = safeHttpUrl((att && (att.originalUrl || att.previewUrl)) || '');
        if (!attDriveId(att, u)) continue;
        const fn = cleanAttachmentName((att && att.name) || task.title || '');
        const nk = fn.toLowerCase().replace(/[\s_\-]+/g, '');
        if (nk) courseDriveKeys.add(nk);
      }
    }

    for (const task of list) {
      if (!task || typeof task !== 'object') continue;
      const segs = normalizeFolderSegments(task);
      const node = ensurePathNode(segs, '', '');

      const atts = Array.isArray(task.attachments) && task.attachments.length
        ? task.attachments
        : [{ id: '', name: task.title || 'ملف', originalUrl: '', localFileId: '' }];
      const modAt = String(task.modifiedAt || '').trim() || extractModFromNotes(task.notes);
      const modBy = String(task.modifiedBy || task.author || '').trim();

      if (!node._fileIndex) node._fileIndex = new Map();
      for (const att of atts) {
        const rawName = String((att && att.name) || task.title || 'ملف').trim();
        const fname = cleanAttachmentName(rawName) || 'ملف';
        const ftype = detectFileType(fname, task);
        const normKey = fname.toLowerCase().replace(/[\s_\-]+/g, '');
        const origUrl = safeHttpUrl((att && (att.originalUrl || att.previewUrl)) || '');
        const localFid = String((att && att.localFileId) || '');
        const drvId = attDriveId(att, origUrl);
        const isTeamsOnly = !drvId && !localFid && isExtTeamsUrl(origUrl);
        if (isTeamsOnly && (NOISE_ATT_RE.test(rawName) || courseDriveKeys.has(normKey))) {
          continue;
        }
        const entry = {
          task,
          att: att || {},
          name: fname,
          fileType: ftype,
          modifiedAt: modAt,
          modifiedBy: modBy,
          localFileId: localFid,
          driveId: drvId,
          originalUrl: origUrl,
          isReviewed: Boolean(task.reviewed),
          folderPath: segs.slice(),
        };
        const existingIdx = node._fileIndex.get(normKey);
        if (existingIdx !== undefined) {
          const prev = node.files[existingIdx];
          const urlScore = (e) => (e.driveId ? 8 : 0) + (e.localFileId ? 4 : 0) + (e.originalUrl && /sharepoint/i.test(e.originalUrl) ? 2 : (e.originalUrl ? 1 : 0));
          const best = urlScore(entry) > urlScore(prev) ? entry : prev;
          const other = urlScore(entry) > urlScore(prev) ? prev : entry;
          const bestUrl = best.driveId
            ? (extractDriveId(best.originalUrl) ? best.originalUrl : ('https://drive.google.com/file/d/' + encodeURIComponent(best.driveId) + '/view'))
            : (other.driveId
              ? (extractDriveId(other.originalUrl) ? other.originalUrl : ('https://drive.google.com/file/d/' + encodeURIComponent(other.driveId) + '/view'))
              : ((best.originalUrl && /sharepoint/i.test(best.originalUrl))
                ? best.originalUrl
                : ((other.originalUrl && /sharepoint/i.test(other.originalUrl)) ? other.originalUrl : (best.originalUrl || other.originalUrl))));
          node.files[existingIdx] = {
            ...best,
            att: best.driveId ? best.att : (other.driveId ? other.att : best.att),
            driveId: best.driveId || other.driveId,
            localFileId: best.localFileId || other.localFileId,
            originalUrl: bestUrl,
            modifiedAt: best.modifiedAt || other.modifiedAt,
            modifiedBy: best.modifiedBy || other.modifiedBy,
          };
        } else {
          node._fileIndex.set(normKey, node.files.length);
          node.files.push(entry);
        }
      }
    }

    // Ensure General folder always exists at root so breadcrumb Documents > General works even when empty
    if (!root.folders.has('General')) {
      let hasGen = false;
      for (const k of root.folders.keys()) if (k.toLowerCase() === 'general') hasGen = true;
      if (!hasGen) root.folders.set('General', makeFolderNode('General', ['General']));
    }

    function rollup(n) {
      let total = n.files.length;
      let latest = n.latestModified || '';
      let author = n.modifiedBy || '';
      for (const f of n.files) {
        if (f.modifiedAt && (!latest || f.modifiedAt > latest)) latest = f.modifiedAt;
        if (f.modifiedBy && !author) author = f.modifiedBy;
      }
      for (const child of n.folders.values()) {
        rollup(child);
        total += child.totalFiles;
        if (child.latestModified && (!latest || child.latestModified > latest)) latest = child.latestModified;
        if (child.modifiedBy && !author) author = child.modifiedBy;
      }
      n.totalFiles = total;
      n.latestModified = latest;
      n.modifiedBy = author;
    }
    rollup(root);
    return root;
  }

  function extractModFromNotes(notes) {
    const m = String(notes || '').match(/آخر تعديل:\s*(.+)/);
    return m && m[1] ? m[1].trim().slice(0, 60) : '';
  }

  function resolveNodeByPath(root, pathSegs) {
    let cur = root;
    const resolved = [];
    for (const seg of (pathSegs || [])) {
      const target = String(seg || '').trim().toLowerCase();
      if (!target) continue;
      let next = null;
      for (const [k, v] of cur.folders.entries()) {
        if (k.toLowerCase() === target) { next = v; break; }
      }
      if (!next) break;
      cur = next;
      resolved.push(cur.name);
    }
    return { node: cur, resolvedPath: resolved };
  }

  function collectSubtreeFiles(node, baseDepth, out) {
    for (const f of node.files) {
      out.push({ ...f, relSubPath: f.folderPath.slice(baseDepth).join(' / ') });
    }
    for (const child of node.folders.values()) {
      collectSubtreeFiles(child, baseDepth, out);
    }
    return out;
  }

  function folderColorVariant(name) {
    const low = String(name || '').toLowerCase();
    if (low === 'class materials') return 'amber';
    if (low === 'recordings') return 'amber';
    if (low.includes('makhlouf')) return 'purple';
    if (low.includes('tayel')) return 'green';
    if (low.includes('tamer')) return 'amber';
    if (low.includes('sheet')) return 'amber';
    let h = 0;
    for (let i = 0; i < low.length; i++) h = ((h << 5) - h + low.charCodeAt(i)) | 0;
    const pal = ['amber', 'blue', 'green', 'purple'];
    return pal[Math.abs(h) % pal.length];
  }

  function svgFolder(name) {
    const variant = folderColorVariant(name);
    const colors = {
      amber: ['#f4b400', '#ffd54f'],
      green: ['#16a34a', '#4ade80'],
      purple: ['#a855f7', '#d8b4fe'],
      blue: ['#2563eb', '#60a5fa'],
    }[variant];
    const isReadOnly = /^class materials$/i.test(String(name || '').trim());
    return '<svg class="te-ico te-ico-folder" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M2 6.5A2.5 2.5 0 0 1 4.5 4h4.2l2 2H19.5A2.5 2.5 0 0 1 22 8.5v9A2.5 2.5 0 0 1 19.5 20h-15A2.5 2.5 0 0 1 2 17.5v-11Z" fill="' + colors[0] + '"/>' +
      '<path d="M2 9h20v8.5A2.5 2.5 0 0 1 19.5 20h-15A2.5 2.5 0 0 1 2 17.5V9Z" fill="' + colors[1] + '" opacity=".92"/>' +
      (isReadOnly ? '<rect x="13" y="12.5" width="6.5" height="5" rx="1.2" fill="#1b1f2c" opacity=".88"/><path d="M14.7 12.5v-1.2a1.55 1.55 0 0 1 3.1 0v1.2" stroke="#1b1f2c" stroke-width="1.3" fill="none"/>' : '') +
      '</svg>';
  }

  function svgFileBadge(ftype) {
    const cfg = {
      pdf: { bg: '#d92d20', txt: 'PDF' },
      ppt: { bg: '#d24726', txt: 'P' },
      word: { bg: '#185abd', txt: 'W' },
      excel: { bg: '#107c41', txt: 'X' },
      video: { bg: '#6d28d9', txt: '▶' },
      image: { bg: '#0891b2', txt: 'IMG' },
      archive: { bg: '#6b7280', txt: 'ZIP' },
      other: { bg: '#475569', txt: 'F' },
    }[ftype] || { bg: '#475569', txt: 'F' };
    return '<span class="te-file-ico te-ft-' + esc(ftype) + '" style="--ft-bg:' + cfg.bg + '" aria-hidden="true">' + esc(cfg.txt) + '</span>';
  }

  function svgSourceIcon(key) {
    if (key === 'teams') {
      return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="3" y="7" width="13" height="11" rx="2.5" fill="#5b63d3"/><path d="M7.5 10.5h4M9.5 10.5v5" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/><circle cx="18.2" cy="8.5" r="2.6" fill="#7b83eb"/><path d="M17 12.5h2.5a1.8 1.8 0 0 1 1.8 1.8v2.2a2.3 2.3 0 0 1-2.3 2.3H17" fill="#7b83eb" opacity=".88"/></svg>';
    }
    if (key === 'whatsapp') {
      return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3a8.8 8.8 0 0 0-7.6 13.2L3 21l5-1.3A8.8 8.8 0 1 0 12 3Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.3 8.8c.4-.4 1-.2 1.2.3l.5 1.1c.1.3 0 .7-.2.9l-.4.4c.6 1 1.4 1.8 2.4 2.4l.4-.4c.2-.2.6-.3.9-.2l1.1.5c.5.2.7.8.3 1.2l-.6.6c-.6.6-1.5.8-2.3.4a9.2 9.2 0 0 1-4-4c-.4-.8-.2-1.7.4-2.3Z" fill="currentColor"/></svg>';
    }
    if (key === 'outlook') {
      return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  }

  function renderSourceTabs(opts) {
    const allMats = Array.isArray(opts.allMaterials) ? opts.allMaterials : [];
    const active = opts.activeSource || 'teams';
    const counts = { teams: 0, whatsapp: 0, outlook: 0, manual: 0, all: allMats.length };
    for (const t of allMats) {
      const src = getItemSource(t);
      counts[src] = (counts[src] || 0) + 1;
    }
    if (typeof opts.teamsCountOverride === 'number' && opts.teamsCountOverride >= 0) {
      counts.all = Math.max(0, counts.all + (opts.teamsCountOverride - counts.teams));
      counts.teams = opts.teamsCountOverride;
    }
    const tabList = [
      { key: 'teams', label: 'Microsoft Teams', count: counts.teams },
      { key: 'whatsapp', label: 'WhatsApp', count: counts.whatsapp },
    ];
    if (counts.outlook > 0 || active === 'outlook') {
      tabList.push({ key: 'outlook', label: 'Outlook', count: counts.outlook });
    }
    tabList.push({ key: 'all', label: 'الكل / أخرى', count: counts.all });

    return '<div class="te-source-tabs" role="tablist" aria-label="مصادر المحاضرات">' +
      tabList.map((tab) => {
        const isOn = active === tab.key;
        return '<button type="button" role="tab" class="te-src-tab te-src-' + esc(tab.key) + (isOn ? ' active' : '') +
          '" data-act="matSource" data-v="' + esc(tab.key) + '" aria-selected="' + isOn + '">' +
          svgSourceIcon(tab.key) +
          '<span>' + esc(tab.label) + '</span>' +
          '<span class="te-src-count">' + tab.count + '</span>' +
          '</button>';
      }).join('') +
      '</div>';
  }

  function sortFolders(entries) {
    return entries.sort((a, b) => {
      const an = a.name.toLowerCase();
      const bn = b.name.toLowerCase();
      const prio = (x) => (x === 'class materials' ? 0 : x === 'recordings' ? 1 : 2);
      const pa = prio(an), pb = prio(bn);
      if (pa !== pb) return pa - pb;
      return an.localeCompare(bn, 'ar');
    });
  }

  function renderTeamsExplorer(opts) {
    const courses = Array.isArray(opts.courses) ? opts.courses : [];
    const items = Array.isArray(opts.items) ? opts.items : [];
    const getCourseIdentity = opts.getCourseIdentity || ((c) => ({ name: (c && c.name) || 'عام', color: (c && c.color) || '#6874ee' }));
    const buildPreview = opts.buildPreview || (() => null);
    const directFileUrl = opts.directFileUrl || ((fid) => '/api/files/' + encodeURIComponent(fid) + '?download=1');
    const pdfStats = opts.pdfStats || {};
    const isMobile = Boolean(opts.isMobile);
    const fileTypeFilter = opts.fileTypeFilter || 'all';
    const searchQuery = String(opts.searchQuery || '').trim();
    const searchLow = searchQuery.toLowerCase();

    // Group items by courseId
    const byCourse = new Map();
    for (const t of items) {
      const cid = String(t.courseId || '_general');
      if (!byCourse.has(cid)) byCourse.set(cid, []);
      byCourse.get(cid).push(t);
    }

    // Build course list (all courses with Teams items, plus enrolled courses if requested)
    const courseEntries = [];
    const seenIds = new Set();
    for (const c of courses) {
      const cid = String(c.id || '');
      if (!cid || seenIds.has(cid)) continue;
      const cItems = byCourse.get(cid) || [];
      const cFolders = Array.isArray(c.teamsFolders) ? c.teamsFolders : [];
      if (!cItems.length && !cFolders.length && !opts.showEmptyCourses) continue;
      seenIds.add(cid);
      const ci = getCourseIdentity(c);
      courseEntries.push({ id: cid, name: ci.name, color: ci.color || '#6874ee', count: cItems.length, teamsFolders: cFolders });
    }
    if (byCourse.has('_general')) {
      courseEntries.push({ id: '_general', name: 'ملفات عامة', color: '#8f99ad', count: byCourse.get('_general').length, teamsFolders: [] });
    }
    courseEntries.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'));

    if (!courseEntries.length) {
      return '<div class="te-shell te-empty-shell">' +
        '<div class="te-empty">' + svgSourceIcon('teams') +
        '<h3>لا توجد ملفات Microsoft Teams مسحوبة بعد</h3>' +
        '<p>افتح تبويب <strong>Shared</strong> في أي مادة داخل Microsoft Teams واضغط زر <strong>«الحالية فقط»</strong> في الخطوة 3 بالإضافة لسحب كل المجلدات والملفات الفرعية.</p>' +
        '</div></div>';
    }

    const activeCourseId = (opts.activeCourseId && courseEntries.some((ce) => ce.id === opts.activeCourseId))
      ? opts.activeCourseId
      : courseEntries[0].id;
    const activeCourseObj = courseEntries.find((c) => c.id === activeCourseId) || courseEntries[0];
    const courseItems = byCourse.get(activeCourseId) || [];

    const tree = buildFolderTree(courseItems, activeCourseObj.teamsFolders || []);
    const reqPath = Array.isArray(opts.currentPath) ? opts.currentPath : ['General'];
    const { node: curNode, resolvedPath } = resolveNodeByPath(tree, reqPath);
    const activeDepth = resolvedPath.length;

    // Collect subtree files for live file-type pill counts & filtering
    const subtreeFiles = collectSubtreeFiles(curNode, activeDepth, []);
    const typeCounts = { all: subtreeFiles.length, word: 0, excel: 0, ppt: 0, pdf: 0, video: 0 };
    for (const f of subtreeFiles) {
      if (typeCounts[f.fileType] !== undefined) typeCounts[f.fileType]++;
    }

    const isFiltering = Boolean(fileTypeFilter !== 'all' || searchLow);
    const foldersToShow = isFiltering ? [] : sortFolders(Array.from(curNode.folders.values()));
    let filesToShow = isFiltering
      ? subtreeFiles.filter((f) => {
          if (fileTypeFilter !== 'all' && f.fileType !== fileTypeFilter) return false;
          if (searchLow) {
            const hay = (f.name + ' ' + f.modifiedBy + ' ' + f.folderPath.join(' ')).toLowerCase();
            if (!hay.includes(searchLow)) return false;
          }
          return true;
        })
      : curNode.files.map((f) => ({ ...f, relSubPath: '' }));

    filesToShow = filesToShow.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'ar'));

    // Sidebar / Course Rail (Desktop) + Compact Dropdown Picker (Mobile <= 768px)
    const courseRailHtml = '<aside class="te-rail" aria-label="مواد Microsoft Teams">' +
      '<div class="te-rail-title">مواد Teams</div>' +
      '<div class="te-rail-list">' +
      courseEntries.map((ce) => {
        const isOn = ce.id === activeCourseId;
        return '<button type="button" class="te-course-btn' + (isOn ? ' active' : '') +
          '" data-act="teamsCourse" data-v="' + esc(ce.id) + '" title="' + esc(ce.name) + '" aria-pressed="' + isOn + '">' +
          '<span class="te-course-dot" style="background:' + esc(safeHexColor(ce.color)) + '"></span>' +
          '<span class="te-course-name" dir="auto"><bdi>' + esc(ce.name) + '</bdi></span>' +
          '<span class="te-course-cnt">' + (Number(ce.count) || 0) + '</span>' +
          '</button>';
      }).join('') +
      '</div></aside>';

    const mobileCoursePickerHtml = '<div class="te-mobile-course-picker">' +
      '<label for="teCourseSelect" class="te-mobile-lbl">المادة</label>' +
      '<select id="teCourseSelect" class="te-course-select" data-teams-course-select="1" aria-label="اختر المادة">' +
      courseEntries.map((ce) => (
        '<option value="' + esc(ce.id) + '"' + (ce.id === activeCourseId ? ' selected' : '') + '>' +
        esc(ce.name) + ' (' + (Number(ce.count) || 0) + ')</option>'
      )).join('') +
      '</select></div>';

    // Breadcrumb Navigation (Documents > General > Class Materials > ...)
    const crumbs = ['Documents', ...resolvedPath];
    const breadcrumbHtml = '<div class="te-breadcrumb-bar">' +
      (activeDepth > 1
        ? '<button type="button" class="te-up-btn" data-act="teamsUp" title="الرجوع للمجلد السابق" aria-label="رجوع">↑</button>'
        : '') +
      '<nav class="te-breadcrumbs" aria-label="مسار المجلد" dir="ltr">' +
      crumbs.map((seg, idx) => {
        const isLast = idx === crumbs.length - 1;
        const depthVal = String(idx); // 0 = Documents (root), 1 = General, etc.
        return (idx > 0 ? '<span class="te-bc-sep" aria-hidden="true">›</span>' : '') +
          '<button type="button" class="te-bc-item' + (isLast ? ' current' : '') +
          '" data-act="teamsBreadcrumb" data-v="' + depthVal + '"' +
          (isLast ? ' aria-current="page"' : '') + '><bdi>' + esc(seg) + '</bdi></button>';
      }).join('') +
      '</nav>' +
      '<span class="te-course-chip" style="--tc:' + esc(safeHexColor(activeCourseObj.color)) + '"><bdi>' + esc(activeCourseObj.name) + '</bdi></span>' +
      '</div>';

    // Quick Filter Pills (All Documents + Word / Excel / PowerPoint / PDF / Video) + Inline Search
    const filterBarHtml = '<div class="te-filter-bar">' +
      '<div class="te-filter-pills" role="group" aria-label="تصفية حسب نوع الملف">' +
      FILTER_TYPES.map((ft) => {
        const isOn = fileTypeFilter === ft.key;
        const cnt = typeCounts[ft.key] || 0;
        if (ft.key === 'all') {
          return '<button type="button" class="te-pill-all' + (isOn ? ' active' : '') +
            '" data-act="teamsFileType" data-v="all" aria-pressed="' + isOn + '">' +
            '<span>All Documents</span><span class="te-pill-cnt">' + cnt + '</span></button>';
        }
        return '<button type="button" class="te-pill-type te-pt-' + ft.key + (isOn ? ' active' : '') +
          '" data-act="teamsFileType" data-v="' + ft.key + '" aria-pressed="' + isOn + '" title="' + esc(ft.label) + ' (' + cnt + ')">' +
          svgFileBadge(ft.key) +
          (cnt > 0 ? '<span class="te-pill-cnt">' + cnt + '</span>' : '') +
          '</button>';
      }).join('') +
      '</div>' +
      '<input type="search" class="te-search-input" data-teams-search="1" value="' + esc(searchQuery) + '" placeholder="بحث داخل ' + esc(curNode.name) + '..." aria-label="بحث داخل مجلد المادة" />' +
      '</div>';

    // Minimalist inline SVG helpers (no bulky text pills)
    const svgDriveSyncIcon = (mode, tooltip) => {
      const t = esc(tooltip || '');
      if (mode === 'both') {
        return '<span class="te-sync-ico is-both" title="' + t + '" aria-label="' + t + '">' +
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/><path d="m9 15 2 2 4-4"/></svg></span>';
      }
      if (mode === 'drive') {
        return '<span class="te-sync-ico is-drive" title="' + t + '" aria-label="' + t + '">' +
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg></span>';
      }
      if (mode === 'local') {
        return '<span class="te-sync-ico is-local" title="' + t + '" aria-label="' + t + '">' +
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg></span>';
      }
      return '<span class="te-sync-ico is-link" title="' + t + '" aria-label="' + t + '">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></span>';
    };

    const ICO = {
      eye: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
      dl: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
      ext: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
      check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
      circle: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>',
      more: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/></svg>',
      study: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3Z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3Z"/></svg>',
      print: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
      link: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
      cloudDl: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 13v8l-4-4"/><path d="m12 21 4-4"/><path d="M4.393 15.269A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.436 8.284"/></svg>',
      trash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
      chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    };

    // Folder Rows (Clean 2-Column Editorial Layout)
    const folderRowsHtml = foldersToShow.map((fld) => {
      const encPath = fld.path.map((s) => encodeURIComponent(s)).join('/');
      const metaParts = [fld.totalFiles + ' ملف'];
      if (fld.latestModified) metaParts.push(fld.latestModified);
      if (fld.modifiedBy) metaParts.push(fld.modifiedBy);
      return '<div class="te-row te-row-folder" role="row">' +
        '<div class="te-cell te-col-main" role="gridcell">' +
        '<button type="button" class="te-name-btn" data-act="teamsOpenFolder" data-v="' + esc(encPath) + '" title="' + esc(fld.name) + '">' +
        svgFolder(fld.name) +
        '<span class="te-item-body">' +
        '<span class="te-item-title"><bdi>' + esc(fld.name) + '</bdi></span>' +
        '<span class="te-meta-row">' +
        metaParts.map((part, idx) => (idx > 0 ? '<span class="te-meta-sep" aria-hidden="true">·</span>' : '') + '<span class="te-meta-txt"><bdi>' + esc(part) + '</bdi></span>').join('') +
        '</span></span></button>' +
        '</div>' +
        '<div class="te-cell te-col-acts" role="gridcell">' +
        '<button type="button" class="te-ico-btn" data-act="teamsOpenFolder" data-v="' + esc(encPath) + '" title="فتح المجلد" aria-label="فتح المجلد ' + esc(fld.name) + '">' + ICO.chev + '</button>' +
        '</div>' +
        '</div>';
    }).join('');

    // File Rows (Decluttered Focal Title + Subtle Secondary Meta Row + Icon Actions + Overflow Menu)
    const fileRowsHtml = filesToShow.map((f) => {
      const t = f.task;
      const a = f.att;
      const attId = String(a.id || '');
      const pv = buildPreview(a);
      const isInAppPreview = Boolean(pv && pv.mode !== 'external' && t.id && attId);
      const primaryAct = isInAppPreview
        ? 'data-act="previewModal" data-v="' + esc(t.id + '|' + attId) + '"'
        : (f.localFileId
          ? (isMobile
            ? 'data-act="openCloudFile" data-v="' + esc(f.localFileId + '|' + f.name) + '"'
            : 'data-act="openFile" data-v="' + esc(f.localFileId) + '"')
          : '');
      const rawDriveField = a && /^[A-Za-z0-9_\-]{6,128}$/.test(String(a.driveFileId || '')) ? String(a.driveFileId) : '';
      const driveId = f.driveId || extractDriveId(f.originalUrl) || rawDriveField;
      const isOnDrive = Boolean(driveId);
      const storageMap = opts.fileStorageMap || null;
      const smRec = (storageMap && f.localFileId) ? storageMap[f.localFileId] : null;
      const localAvail = smRec ? Boolean(smRec.localAvailable) : Boolean(f.localFileId);
      const cloudAvail = smRec ? Boolean(smRec.cloudAvailable) : isOnDrive;
      const localStat = localAvail && f.localFileId && pdfStats[f.localFileId];

      let statusMode = '';
      let statusLabel = '';
      if (localAvail && cloudAvail) {
        statusMode = 'both';
        statusLabel = (smRec && smRec.status && smRec.status.label) || 'متاح على الجهاز و Google Drive';
      } else if (!localAvail && cloudAvail) {
        statusMode = 'drive';
        statusLabel = (smRec && smRec.status && smRec.status.label) || 'محفوظ على Google Drive';
      } else if (localAvail) {
        statusMode = 'local';
        statusLabel = (smRec && smRec.status && smRec.status.label) || 'محفوظ على الجهاز';
      } else if (f.originalUrl && !isOnDrive) {
        statusMode = 'link';
        statusLabel = 'رابط Microsoft Teams فقط';
      }

      // Build quiet secondary metadata row (unboxed text + minimalist sync icon with tooltip)
      const metaNodes = [];
      if (statusMode) {
        const tip = localStat && localStat.pageCount ? (statusLabel + ' · ' + localStat.pageCount + ' صفحة') : statusLabel;
        metaNodes.push(svgDriveSyncIcon(statusMode, tip));
      }
      if (f.relSubPath) {
        metaNodes.push('<span class="te-meta-path" title="' + esc(f.relSubPath) + '"><bdi>' + esc(f.relSubPath) + '</bdi></span>');
      }
      if (f.modifiedAt) {
        metaNodes.push('<span class="te-meta-date"><bdi>' + esc(f.modifiedAt) + '</bdi></span>');
      }
      if (f.modifiedBy) {
        metaNodes.push('<span class="te-meta-tag"><bdi>' + esc(f.modifiedBy) + '</bdi></span>');
      }
      if (localStat && localStat.pageCount) {
        metaNodes.push('<span class="te-meta-txt">' + esc(localStat.pageCount + ' صفحة') + '</span>');
      }

      const metaRowHtml = metaNodes.length
        ? '<span class="te-meta-row">' + metaNodes.map((n, i) => (i > 0 ? '<span class="te-meta-sep" aria-hidden="true">·</span>' : '') + n).join('') + '</span>'
        : '';

      const titleInnerHtml =
        svgFileBadge(f.fileType) +
        '<span class="te-item-body">' +
        '<span class="te-item-title" title="' + esc(f.name) + '"><bdi>' + esc(f.name) + '</bdi></span>' +
        metaRowHtml +
        '</span>';

      const nameControl = primaryAct
        ? '<button type="button" class="te-name-btn" ' + primaryAct + ' title="' + esc(f.name) + '">' + titleInnerHtml + '</button>'
        : (safeHttpUrl(f.originalUrl)
          ? '<a class="te-name-btn" href="' + esc(safeHttpUrl(f.originalUrl)) + '" target="_blank" rel="noopener noreferrer" title="' + esc(f.name) + '">' + titleInnerHtml + '</a>'
          : '<span class="te-name-btn" title="' + esc(f.name) + '">' + titleInnerHtml + '</span>');

      // Primary Lightweight Icon-Only Controls
      const previewBtn = isInAppPreview
        ? '<button type="button" class="te-ico-btn te-ico-pv" data-act="previewModal" data-v="' + esc(t.id + '|' + attId) + '" title="معاينة الملف" aria-label="معاينة ' + esc(f.name) + '">' + ICO.eye + '</button>'
        : '';

      const driveDlUrl = isOnDrive
        ? ('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(driveId))
        : '';
      const driveViewUrl = isOnDrive
        ? ('https://drive.google.com/file/d/' + encodeURIComponent(driveId) + '/view')
        : '';
      const safeExtUrl = safeHttpUrl(f.originalUrl);

      const dlBtn = isOnDrive
        ? '<a class="te-ico-btn" href="' + esc(driveDlUrl) + '" target="_blank" rel="noopener noreferrer" title="تحميل مباشر من Google Drive" aria-label="تحميل ' + esc(f.name) + '">' + ICO.dl + '</a>'
        : (f.localFileId
          ? (isMobile
            ? '<button type="button" class="te-ico-btn" data-act="openCloudFile" data-v="' + esc(f.localFileId + '|' + f.name) + '" title="تحميل الملف" aria-label="تحميل ' + esc(f.name) + '">' + ICO.dl + '</button>'
            : '<a class="te-ico-btn" href="' + esc(directFileUrl(f.localFileId)) + '" download="' + esc(f.name) + '" title="تحميل الملف" aria-label="تحميل ' + esc(f.name) + '">' + ICO.dl + '</a>')
          : (safeExtUrl
            ? '<a class="te-ico-btn" href="' + esc(safeExtUrl) + '" target="_blank" rel="noopener noreferrer" title="فتح في Microsoft Teams" aria-label="فتح في Teams: ' + esc(f.name) + '">' + ICO.ext + '</a>'
            : ''));

      const revBtn = '<button type="button" class="te-ico-btn te-ico-rev' + (f.isReviewed ? ' done' : '') +
        '" data-act="toggleReviewed" data-v="' + esc(t.id) + '" title="' + (f.isReviewed ? 'تمت المراجعة' : 'تحديد كمُراجَعة') +
        '" aria-label="' + (f.isReviewed ? 'إلغاء علامة المراجعة' : 'تحديد كمُراجَعة') + '" aria-pressed="' + Boolean(f.isReviewed) + '">' +
        (f.isReviewed ? ICO.check : ICO.circle) + '</button>';

      // Secondary Actions consolidated cleanly inside compact overflow menu (⋮)
      const menuItems = [];
      if (!isMobile && t.id) {
        menuItems.push('<button type="button" class="te-menu-item" role="menuitem" data-act="openStudy" data-v="' + esc(t.id) + '">' + ICO.study + '<span>فتح في وضع المذاكرة</span></button>');
      }
      const printTarget = f.localFileId
        ? ('local|' + f.localFileId)
        : (driveViewUrl ? ('url|' + driveViewUrl) : (safeExtUrl ? ('url|' + safeExtUrl) : ''));
      if (printTarget) {
        menuItems.push('<button type="button" class="te-menu-item" role="menuitem" data-act="printFile" data-v="' + esc(printTarget) + '">' + ICO.print + '<span>طباعة الملف</span></button>');
      }
      const shareLink = driveViewUrl || safeExtUrl || '';
      if (shareLink) {
        menuItems.push('<button type="button" class="te-menu-item" role="menuitem" data-act="copyFileLink" data-v="' + esc(shareLink) + '">' + ICO.link + '<span>نسخ الرابط</span></button>');
      }
      if (!isMobile && f.localFileId && !localAvail && cloudAvail && driveId) {
        menuItems.push('<button type="button" class="te-menu-item" role="menuitem" data-act="downloadCloudLocal" data-v="' + esc(f.localFileId) + '">' + ICO.cloudDl + '<span>حفظ نسخة محلية</span></button>');
      }
      if (!isMobile && f.localFileId && localAvail && cloudAvail && driveId) {
        menuItems.push('<button type="button" class="te-menu-item is-warn" role="menuitem" data-act="freeLocalSpace" data-v="' + esc(f.localFileId) + '">' + ICO.trash + '<span>تحرير مساحة الجهاز</span></button>');
      }

      const moreMenuHtml = menuItems.length
        ? '<details class="te-more-wrap">' +
          '<summary class="te-ico-btn te-more-btn" title="المزيد من الإجراءات" aria-label="المزيد من الإجراءات للملف ' + esc(f.name) + '">' + ICO.more + '</summary>' +
          '<div class="te-more-menu" role="menu">' + menuItems.join('') + '</div></details>'
        : '';

      return '<div class="te-row te-row-file' + (f.isReviewed ? ' is-reviewed' : '') + '" role="row">' +
        '<div class="te-cell te-col-main" role="gridcell">' + nameControl + '</div>' +
        '<div class="te-cell te-col-acts" role="gridcell">' + previewBtn + dlBtn + revBtn + moreMenuHtml + '</div>' +
        '</div>';
    }).join('');

    const emptyFolderHtml = (!folderRowsHtml && !fileRowsHtml)
      ? '<div class="te-empty-folder">' +
        '<p>' + (isFiltering ? 'لا توجد ملفات مطابقة للفلتر أو البحث داخل هذا المجلد.' : 'هذا المجلد فارغ حالياً — اضغط «الحالية فقط» في الخطوة 3 بالإكستنشن لسحب محتواه.') + '</p>' +
        '</div>'
      : '';

    const tableHtml = '<div class="te-table" role="grid" aria-label="ملفات ' + esc(activeCourseObj.name) + '">' +
      '<div class="te-row te-header" role="row">' +
      '<div class="te-cell te-col-main" role="columnheader">الملف والتفاصيل</div>' +
      '<div class="te-cell te-col-acts" role="columnheader">إجراءات</div>' +
      '</div>' +
      folderRowsHtml +
      fileRowsHtml +
      emptyFolderHtml +
      '</div>';

    return '<div class="te-shell">' +
      courseRailHtml +
      mobileCoursePickerHtml +
      '<section class="te-main">' +
      breadcrumbHtml +
      filterBarHtml +
      tableHtml +
      '</section></div>';
  }

  global.MasarTeamsExplorer = {
    SOURCE_META,
    FILTER_TYPES,
    cleanAttachmentName,
    getItemSource,
    getSourceLabel,
    detectFileType,
    normalizeFolderSegments,
    buildFolderTree,
    resolveNodeByPath,
    renderSourceTabs,
    renderTeamsExplorer,
  };
})(typeof window !== 'undefined' ? window : globalThis);
