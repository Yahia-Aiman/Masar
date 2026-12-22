// Passive Automatic Background Watcher for Microsoft Teams & SharePoint v3.0
function detectActiveCourseAndPosts() {
  const ignoreRe = /^(general|posts|files|shared|assignments|grades|home page|activity|chat|teams|all teams|calendar|calls|microsoft teams|عامة|المنشورات|الملفات|الواجبات|جميع الفرق)$/i;
  const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const host = location.hostname.toLowerCase();
  const isSp = host.includes('sharepoint.com') || host.includes('sharepoint-df.com');

  let activeCourse = '';
  if (isSp && window._spPageContextInfo && window._spPageContextInfo.webTitle) {
    const wt = clean(window._spPageContextInfo.webTitle);
    if (wt && !ignoreRe.test(wt)) activeCourse = wt;
  }
  if (!activeCourse && !isSp) {
    for (const sel of ['[data-tid="channel-header-team-name"]', '[data-tid="team-channel-header"] [dir="auto"]', '[data-tid="team-header-title"]', '[data-tid="channel-header-title"]']) {
      const el = document.querySelector(sel);
      const txt = clean(el ? el.textContent : '');
      if (txt.length >= 3 && txt.length <= 100 && !ignoreRe.test(txt)) { activeCourse = txt; break; }
    }
    if (!activeCourse && document.title) {
      const parts = document.title.split('|').map(clean).filter((p) => p && !/microsoft teams/i.test(p) && !ignoreRe.test(p));
      if (parts.length > 0) activeCourse = parts[parts.length - 1];
    }
  }

  const items = [], links = new Set(), seen = new Set();
  if (!isSp) {
    const mainPane = document.querySelector('[data-tid="message-pane-list-viewport"]') || document.querySelector('[data-tid="channel-pane-viewport"]') || document.querySelector('[role="main"]');
    const academicRe = /due|deadline|assign|hw|homework|project|report|lab|sheet|task|presentation|exam|quiz|midterm|final|submit|submission|upload|form|pdf|doc|ppt|xls|mp4|zip|points|grade|grades|marks|scores|results|turned in|handed in|lecture|\blec\b|slides|recording|video|section|\bsec\b|material|notes|summary|chapter|موعد|تسليم|واجب|تكليف|اسايمنت|أساينمنت|ريبورت|تقرير|بروجكت|مشروع|لاب|برزنتيشن|امتحان|كويز|ميدتيرم|فاينال|شيت|درجة|درجات|نتائج|نتيجة|تم التسليم|مطلوب|مرفق|لينك|رابط|محاضرة|محاضرات|سكشن|سلايدز|فيديو|ريكورد|تسجيل|ماتيريال|ملخص|ملف|شابتر/i;
    const fileNameRe = /([A-Za-z0-9\u0600-\u06FF _().\-]{2,110}\.(?:pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|png|jpe?g|txt|java|py|cpp))/i;
    const fileCardSel = '[data-tid*="attachment"], [data-tid*="file-card"], [data-tid*="file-attachment"], [data-tid*="file-preview"], [aria-label*=".pdf" i], [aria-label*=".doc" i], [aria-label*=".ppt" i], [aria-label*=".mp4" i]';
    if (mainPane) {
      mainPane.querySelectorAll('[data-tid="channel-pane-message"], [data-tid="post-message-container"], [data-tid="chat-pane-message"], [data-tid*="assignment"], [data-test*="assignment"], article').forEach((node) => {
        if (node.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
        const text = (node.innerText || '').trim();
        const hasFileCard = Boolean(node.querySelector(fileCardSel));
        if (!text || text.length < 15 || text.length > 3500 || seen.has(text) || (!academicRe.test(text) && !hasFileCard)) return;
        seen.add(text);
        const postLinkMeta = Array.from(node.querySelectorAll('a[href]')).map((a) => ({
          url: a.href, name: String(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
        })).filter((m) => m.url.startsWith('https://') && !m.url.startsWith('https://teams.microsoft.com/#'));
        const seenCardNames = new Set(postLinkMeta.map((m) => m.name.toLowerCase()));
        node.querySelectorAll(fileCardSel).forEach((el) => {
          if (el.closest('[data-tid*="reply-message"], [data-tid="reply-chain-item"]')) return;
          const fm = [el.getAttribute('title'), el.getAttribute('aria-label'), el.textContent].filter(Boolean).join(' ').match(fileNameRe);
          if (!fm) return;
          const fname = clean(fm[1]);
          if (!fname || seenCardNames.has(fname.toLowerCase())) return;
          const linkEl = el.closest('a[href]') || el.querySelector('a[href]');
          seenCardNames.add(fname.toLowerCase());
          postLinkMeta.push({ url: (linkEl && linkEl.href && linkEl.href.startsWith('https://')) ? linkEl.href : location.href, name: fname.slice(0, 140) });
        });
        const postLinks = Array.from(new Set(postLinkMeta.map((m) => m.url).filter((u) => u && u !== location.href)));
        postLinks.forEach((l) => links.add(l));
        const timeEl = node.querySelector('time[datetime], time, [data-tid="message-timestamp"]');
        const postedAt = timeEl ? (timeEl.getAttribute('datetime') || timeEl.getAttribute('title') || clean(timeEl.textContent)).slice(0, 60) : '';
        items.push({
          sourceName: activeCourse, courseGuess: activeCourse,
          rawText: (postedAt ? '[Posted: ' + postedAt + ']\n' + text : text).slice(0, 3000),
          attachmentUrls: postLinks.slice(0, 8), attachmentMeta: postLinkMeta.slice(0, 10),
          completedHint: /turned in|handed in|completed|تم التسليم|مكتمل/i.test(text),
        });
      });
    }
  }

  const sharedFiles = [];
  const fileExtRe = /\.(pdf|docx?|pptx?|xlsx?|csv|zip|rar|7z|mp4|mkv|mov|avi|png|jpe?g|txt|java|py|cpp|ipynb)$/i;
  const bcNodes = Array.from(document.querySelectorAll('[data-automationid="breadcrumb-item"], [class*="Breadcrumb"] button'));
  const bcParts = bcNodes.map((n) => clean(n.textContent)).filter((t) => t && t.length <= 60 && !/^(documents|المستندات)$/i.test(t));
  const curFolder = bcParts.length ? bcParts[bcParts.length - 1] : 'General';
  document.querySelectorAll('[data-automationid="DetailsRow"], [role="row"][data-item-index], [role="row"][aria-rowindex]').forEach((row) => {
    if (row.getAttribute('aria-rowindex') === '1') return;
    const nameEl = row.querySelector('[data-automationid="FieldRenderer-name"], [data-automationid="name"], [role="gridcell"] button, [role="gridcell"] a');
    const nm = clean(nameEl ? (nameEl.getAttribute('title') || nameEl.textContent) : '');
    if (!nm || !fileExtRe.test(nm)) return;
    const linkEl = row.querySelector('a[href^="https://"]');
    const rowUrl = linkEl ? linkEl.href : location.href;
    const cells = Array.from(row.querySelectorAll('[role="gridcell"], [data-automationid="DetailsRowCell"]')).map((c) => clean(c.textContent)).filter((c) => c && c !== nm);
    sharedFiles.push({
      name: nm.slice(0, 140), folder: curFolder, courseGuess: activeCourse,
      downloadUrl: rowUrl.includes('sharepoint.com') ? rowUrl : '', viewUrl: rowUrl,
      modifiedAt: cells[0] || '', modifiedBy: cells[1] || '',
    });
  });

  return { activeCourse, channelUrl: location.href, items: items.slice(0, 20), sharedFiles: sharedFiles.slice(0, 40), links: Array.from(links).slice(0, 25) };
}

let autoTimer = null;
function safeSendExtMsg(payload, cb) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) return;
      if (typeof cb === 'function') cb(resp);
    });
  } catch {}
}

function scheduleTeamsAutoSync() {
  if (document.hidden) return;
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = setTimeout(() => {
    if (document.hidden) return;
    safeSendExtMsg({ type: 'MASAR_GET_CONFIG' }, (cfg) => {
      if (!cfg || !cfg.autoSync) return;
      const confirmed = Array.isArray(cfg.confirmedCourses) ? cfg.confirmedCourses : [];
      const excluded = new Set((Array.isArray(cfg.excludedCourses) ? cfg.excludedCourses : []).map((x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean));
      if (!confirmed.length) return;
      const result = detectActiveCourseAndPosts();
      if (!result.activeCourse || (!result.items.length && !result.sharedFiles.length)) return;
      const activeLower = result.activeCourse.replace(/\s+/g, ' ').trim().toLowerCase();
      if (excluded.has(activeLower)) return;
      const matchedCourse = confirmed.find((c) => {
        const cl = String(c || '').replace(/\s+/g, ' ').trim().toLowerCase();
        return cl && !excluded.has(cl) && (activeLower.includes(cl) || cl.includes(activeLower));
      });
      if (!matchedCourse) return;
      safeSendExtMsg({
        type: 'MASAR_PUSH_SYNC', sourceType: 'teams', sourceName: matchedCourse, activeCourse: matchedCourse,
        channelUrl: result.channelUrl || location.href, confirmedCoursesOnly: true, courses: [matchedCourse],
        items: result.items.map((it) => ({ ...it, courseGuess: matchedCourse })),
        sharedFiles: result.sharedFiles.map((sf) => ({ ...sf, courseGuess: matchedCourse })),
        pageLinks: result.links, force: false,
      });
    });
  }, 4500);
}
scheduleTeamsAutoSync();
const observer = new MutationObserver(() => scheduleTeamsAutoSync());
if (document.body) observer.observe(document.body, { childList: true, subtree: true });
