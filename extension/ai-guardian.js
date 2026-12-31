/* Masar Chrome Extension — Gemini AI Guardian (MV3 Service Worker + Popup/SidePanel)
 * - Runs pre-ingest verification via Masar server (/api/sync/ai-verify) with custom user prompt.
 * - Gracefully skips on API error / timeout so sync never stalls.
 * - Executes AI-recommended safe academic downloads, validates bytes (non-empty, non-HTML, %PDF),
 *   asks Gemini to diagnose download failures (/api/sync/ai-diagnose-download), auto-fixes & retries once.
 * - Saves & renders a Final AI Diagnostics Report (/api/sync/ai-report) of unresolved problems.
 */
(function initMasarAiGuardian(globalScope) {
  'use strict';

  const STORAGE_KEY_CFG = 'masarAiGuardianConfig';
  const STORAGE_KEY_REPORT = 'masarAiGuardianLastReport';

  const DEFAULT_PROMPT = [
    'أنت حارس البيانات الذكي (Gemini AI Guardian) لنظام مسار الدراسي.',
    '1) افحص كل رسالة أو إعلان أو ملف مسحوب من Teams أو SharePoint أو WhatsApp قبل حفظه.',
    '2) احذف تماماً الدردشة الجانبية، الشكر، والملفات المكررة أو غير الدراسية.',
    '3) صحّح اسم المادة، المجلد، العنوان الأكاديمي، والتواريخ بصيغة ISO.',
    '4) إذا ذُكر رابط ملف محاضرة أو PDF مهم ضمن الروابط المرفقة في نفس الحمولة ولم يُحمّل بعد، أضفه في downloadActions بنفس الرابط حرفياً.',
    '5) لا تخترع روابط خارجية أبداً، ولا تلمس كشوف درجات الطلاب الحساسة.',
    '6) سجّل أي مشاكل لم نتمكن من حلها تلقائياً في issues مع السبب وخطوة الحل بالعربية.',
  ].join('\n');

  const ALLOWED_HOST_SUFFIXES = [
    'sharepoint.com',
    'sharepoint-df.com',
    'teams.microsoft.com',
    'teams.live.com',
    'onedrive.live.com',
    '1drv.ms',
    '1drv.com',
    'microsoftonline.com',
    'svc.ms',
    'office.com',
    'office365.com',
    'drive.google.com',
    'docs.google.com',
    'googleusercontent.com',
    'classroom.google.com',
  ];

  const sessionState = {
    label: 'Masar Sync',
    verifiedCount: 0,
    fixedCount: 0,
    removedNoiseCount: 0,
    skippedApiCount: 0,
    downloadAttempts: 0,
    downloadSucceeded: 0,
    downloadAutoFixed: 0,
    unresolvedIssues: [],
  };

  function isSafeUrl(raw) {
    try {
      const u = new URL(String(raw || '').trim());
      if (u.protocol !== 'https:') return false;
      const h = u.hostname.toLowerCase();
      if (!h || h === 'localhost' || /^127\.|^10\.|^192\.168\.|^169\.254\./.test(h)) return false;
      if (h.endsWith('.edu') || h.endsWith('.edu.eg') || h.includes('.ac.')) return true;
      return ALLOWED_HOST_SUFFIXES.some((s) => h === s || h.endsWith('.' + s));
    } catch {
      return false;
    }
  }

  function resetSession(label) {
    sessionState.label = String(label || 'Masar Sync');
    sessionState.verifiedCount = 0;
    sessionState.fixedCount = 0;
    sessionState.removedNoiseCount = 0;
    sessionState.skippedApiCount = 0;
    sessionState.downloadAttempts = 0;
    sessionState.downloadSucceeded = 0;
    sessionState.downloadAutoFixed = 0;
    sessionState.unresolvedIssues = [];
  }

  function recordIssue(issue) {
    if (!issue || sessionState.unresolvedIssues.length >= 40) return;
    sessionState.unresolvedIssues.push({
      category: String(issue.category || 'unknown'),
      item: String(issue.item || 'عنصر').slice(0, 160),
      reason: String(issue.reason || 'تعذر الحل تلقائياً').slice(0, 260),
      userAction: String(issue.userAction || 'راجع العنصر يدوياً').slice(0, 260),
    });
  }

  async function loadConfig() {
    try {
      const st = await chrome.storage.local.get([STORAGE_KEY_CFG]);
      const saved = st && st[STORAGE_KEY_CFG] && typeof st[STORAGE_KEY_CFG] === 'object' ? st[STORAGE_KEY_CFG] : {};
      return {
        enabled: saved.enabled !== false,
        customPrompt: typeof saved.customPrompt === 'string' && saved.customPrompt.trim() ? saved.customPrompt : DEFAULT_PROMPT,
      };
    } catch {
      return { enabled: true, customPrompt: DEFAULT_PROMPT };
    }
  }

  async function saveConfig(partial) {
    const cur = await loadConfig();
    const next = {
      enabled: partial && typeof partial.enabled === 'boolean' ? partial.enabled : cur.enabled,
      customPrompt:
        partial && typeof partial.customPrompt === 'string'
          ? partial.customPrompt.trim() || DEFAULT_PROMPT
          : cur.customPrompt,
    };
    await chrome.storage.local.set({ [STORAGE_KEY_CFG]: next });
    return next;
  }

  async function fetchJsonWithTimeout(url, options, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
    try {
      const resp = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
      const data = await resp.json().catch(() => ({}));
      return { ok: resp.ok, status: resp.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyBeforeIngest(cfg, syncPayload) {
    const aiCfg = await loadConfig();
    if (!aiCfg.enabled || !cfg || !cfg.appUrl || !cfg.syncToken) {
      return { aiStatus: 'disabled', skipped: true, payload: syncPayload, downloadActions: [], stats: {} };
    }

    try {
      const res = await fetchJsonWithTimeout(
        cfg.appUrl.replace(/\/+$/, '') + '/api/sync/ai-verify',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + cfg.syncToken,
          },
          body: JSON.stringify({
            sourceType: syncPayload.sourceType || 'teams',
            sourceName: syncPayload.sourceName || syncPayload.activeCourse || '',
            activeCourse: syncPayload.activeCourse || '',
            courses: Array.isArray(syncPayload.courses) ? syncPayload.courses : [],
            items: Array.isArray(syncPayload.items) ? syncPayload.items : [],
            sharedFiles: Array.isArray(syncPayload.sharedFiles) ? syncPayload.sharedFiles : [],
            pageLinks: Array.isArray(syncPayload.pageLinks) ? syncPayload.pageLinks : [],
            timeZone: syncPayload.timeZone || 'Africa/Cairo',
            customPrompt: aiCfg.customPrompt,
            enabled: true,
          }),
        },
        20000
      );

      if (!res.ok || !res.data || !res.data.ok) {
        sessionState.skippedApiCount += 1;
        recordIssue({
          category: 'api',
          item: syncPayload.sourceName || 'Pre-Sync AI Verification',
          reason: 'خادم Gemini AI لم يستجب (HTTP ' + res.status + ') — تم التخطي والمتابعة.',
          userAction: 'تأكد من تشغيل مسار ومن إعداد مفتاح Gemini على الخادم.',
        });
        return { aiStatus: 'skipped', skipped: true, payload: syncPayload, downloadActions: [], stats: {} };
      }

      const d = res.data;
      if (d.skipped) {
        sessionState.skippedApiCount += 1;
      } else {
        sessionState.verifiedCount += 1;
        sessionState.fixedCount += Number((d.stats && d.stats.fixedItems) || 0);
        sessionState.removedNoiseCount += Number((d.stats && d.stats.removedNoise) || 0);
      }

      if (Array.isArray(d.issues)) {
        d.issues.forEach(recordIssue);
      }

      const nextPayload = Object.assign({}, syncPayload, {
        items: Array.isArray(d.items) ? d.items : syncPayload.items,
        sharedFiles: Array.isArray(d.sharedFiles) ? d.sharedFiles : syncPayload.sharedFiles,
      });

      return {
        aiStatus: d.aiStatus || 'verified',
        skipped: Boolean(d.skipped),
        payload: nextPayload,
        downloadActions: Array.isArray(d.downloadActions) ? d.downloadActions : [],
        stats: d.stats || {},
      };
    } catch (err) {
      sessionState.skippedApiCount += 1;
      recordIssue({
        category: 'api',
        item: syncPayload.sourceName || 'Gemini AI Guardian',
        reason: 'انتهت مهلة أو فشل الاتصال بـ Gemini API: ' + String(err && err.message ? err.message : err).slice(0, 120),
        userAction: 'تم التخطي تلقائياً حتى لا يتوقف السحب — تأكد من اتصال الإنترنت.',
      });
      return { aiStatus: 'skipped', skipped: true, payload: syncPayload, downloadActions: [], stats: {} };
    }
  }

  function decodeBase64Prefix(b64, maxBytes) {
    try {
      const bin = atob(String(b64 || '').slice(0, Math.ceil((maxBytes || 64) * 1.5)));
      return bin.slice(0, maxBytes || 64);
    } catch {
      return '';
    }
  }

  function validateDownloadedBytes(fileName, base64Data, contentType) {
    if (!base64Data || base64Data.length < 40) {
      return { ok: false, error: 'الملف المحمّل فارغ أو صغير جداً' };
    }
    const prefix = decodeBase64Prefix(base64Data, 80).trim();
    const lowPrefix = prefix.toLowerCase();
    const lowType = String(contentType || '').toLowerCase();
    if (lowType.includes('text/html') || lowPrefix.startsWith('<!doctype html') || lowPrefix.startsWith('<html')) {
      return { ok: false, error: 'ردّ الخادم بصفحة تسجيل دخول HTML بدلاً من الملف الفعلي' };
    }
    if (/\.pdf$/i.test(String(fileName || '')) && !prefix.startsWith('%PDF')) {
      return { ok: false, error: 'الملف لا يحتوي على ترويسة %PDF صحيحة' };
    }
    return { ok: true };
  }

  async function tryDownloadFile(url, fileName, ctx, preferInTab) {
    if (!isSafeUrl(url)) {
      return { ok: false, httpStatus: 0, contentType: '', error: 'الرابط خارج النطاقات الأكاديمية المسموحة' };
    }

    // Option A: In-tab authenticated fetch via content script (for Teams/SharePoint cookies)
    if (preferInTab && ctx && typeof ctx.tabId === 'number' && chrome.tabs && chrome.tabs.sendMessage) {
      try {
        const sendOpts = typeof ctx.frameId === 'number' ? { frameId: ctx.frameId } : undefined;
        const tabResp = await chrome.tabs.sendMessage(
          ctx.tabId,
          { type: 'MASAR_FETCH_PDF_BYTES', url: url, name: fileName },
          sendOpts
        );
        if (tabResp && tabResp.ok && tabResp.base64Data) {
          const v = validateDownloadedBytes(fileName, tabResp.base64Data, tabResp.contentType);
          if (v.ok) {
            return { ok: true, base64Data: tabResp.base64Data, contentType: tabResp.contentType || 'application/pdf' };
          }
          return { ok: false, httpStatus: 200, contentType: tabResp.contentType || 'text/html', error: v.error };
        }
      } catch {
        // Fall through to direct fetch
      }
    }

    // Option B: Direct credentialed fetch from Service Worker
    try {
      const resp = await fetch(url, { credentials: 'include', redirect: 'follow' });
      const ctype = resp.headers.get('content-type') || '';
      if (!resp.ok) {
        return { ok: false, httpStatus: resp.status, contentType: ctype, error: 'HTTP ' + resp.status };
      }
      const buf = await resp.arrayBuffer();
      if (!buf || buf.byteLength < 32) {
        return { ok: false, httpStatus: resp.status, contentType: ctype, error: 'ملف فارغ (0 bytes)' };
      }
      if (buf.byteLength > 25 * 1024 * 1024) {
        return { ok: false, httpStatus: resp.status, contentType: ctype, error: 'حجم الملف أكبر من 25MB' };
      }
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      const b64 = btoa(bin);
      const v = validateDownloadedBytes(fileName, b64, ctype);
      if (!v.ok) {
        return { ok: false, httpStatus: resp.status, contentType: ctype, error: v.error };
      }
      return { ok: true, base64Data: b64, contentType: ctype || 'application/pdf' };
    } catch (err) {
      return { ok: false, httpStatus: 0, contentType: '', error: String(err && err.message ? err.message : err) };
    }
  }

  async function uploadVerifiedFile(cfg, action, base64Data) {
    const resp = await fetchJsonWithTimeout(
      cfg.appUrl.replace(/\/+$/, '') + '/api/sync/files/upload',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + cfg.syncToken,
        },
        body: JSON.stringify({
          fileName: action.fileName || 'material.pdf',
          courseName: action.courseName || 'General',
          folder: action.folder || 'Lectures',
          base64Data: base64Data,
        }),
      },
      25000
    );
    return resp.ok && resp.data && resp.data.ok;
  }

  async function executeDownloadActions(cfg, actions, ctx) {
    if (!Array.isArray(actions) || actions.length === 0 || !cfg || !cfg.appUrl || !cfg.syncToken) {
      return { attempted: 0, succeeded: 0, autoFixed: 0 };
    }
    let attempted = 0;
    let succeeded = 0;
    let autoFixed = 0;

    for (const act of actions.slice(0, 8)) {
      if (!act || !act.url || !isSafeUrl(act.url)) continue;
      attempted += 1;
      sessionState.downloadAttempts += 1;

      let res = await tryDownloadFile(act.url, act.fileName, ctx, true);
      if (res.ok && res.base64Data) {
        const upOk = await uploadVerifiedFile(cfg, act, res.base64Data).catch(() => false);
        if (upOk) {
          succeeded += 1;
          sessionState.downloadSucceeded += 1;
          continue;
        }
        res = { ok: false, httpStatus: 500, contentType: '', error: 'فشل رفع الملف بعد تحميله إلى خادم مسار' };
      }

      // Download failed -> Ask Gemini AI to diagnose cause and suggest safe auto-fix
      let diag = null;
      try {
        const dRes = await fetchJsonWithTimeout(
          cfg.appUrl.replace(/\/+$/, '') + '/api/sync/ai-diagnose-download',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + cfg.syncToken,
            },
            body: JSON.stringify({
              url: act.url,
              fileName: act.fileName,
              courseName: act.courseName,
              httpStatus: res.httpStatus || 0,
              contentType: res.contentType || '',
              error: res.error || '',
              attempt: 1,
            }),
          },
          15000
        );
        if (dRes.ok && dRes.data && dRes.data.ok) diag = dRes.data;
      } catch {
        diag = null;
      }

      // Safe 1-time auto-fix retry if Gemini provided a valid strategy
      if (diag && diag.canAutoFix) {
        const retryUrl = diag.suggestedUrl && isSafeUrl(diag.suggestedUrl) ? diag.suggestedUrl : act.url;
        const preferTab = diag.strategy === 'in_tab_fetch';
        const retryRes = await tryDownloadFile(retryUrl, act.fileName, ctx, preferTab);
        if (retryRes.ok && retryRes.base64Data) {
          const upOk = await uploadVerifiedFile(cfg, act, retryRes.base64Data).catch(() => false);
          if (upOk) {
            succeeded += 1;
            autoFixed += 1;
            sessionState.downloadSucceeded += 1;
            sessionState.downloadAutoFixed += 1;
            continue;
          }
        }
      }

      // Still unresolved -> record in final AI Diagnostics Report
      recordIssue({
        category: 'download',
        item: act.fileName || act.url,
        reason: (diag && diag.cause) || res.error || 'تعذر تحميل الملف',
        userAction: (diag && diag.userAction) || 'افتح الملف داخل Microsoft Teams بحسابك الجامعي ثم أعد المحاولة.',
      });
    }

    return { attempted, succeeded, autoFixed };
  }

  async function finalizeSessionReport(cfg, sessionLabel) {
    const payload = {
      sessionLabel: sessionLabel || sessionState.label || 'Masar Sync',
      verifiedCount: sessionState.verifiedCount,
      fixedCount: sessionState.fixedCount,
      removedNoiseCount: sessionState.removedNoiseCount,
      skippedApiCount: sessionState.skippedApiCount,
      downloadAttempts: sessionState.downloadAttempts,
      downloadSucceeded: sessionState.downloadSucceeded,
      downloadAutoFixed: sessionState.downloadAutoFixed,
      unresolvedIssues: sessionState.unresolvedIssues.slice(0, 40),
    };

    let report = {
      generatedAt: new Date().toISOString(),
      sessionLabel: payload.sessionLabel,
      status: payload.unresolvedIssues.length > 0 ? 'warnings' : payload.skippedApiCount > 0 ? 'fallback' : 'clean',
      summary:
        'مراجعة ' +
        payload.verifiedCount +
        ' دفعة • تصحيح ' +
        payload.fixedCount +
        ' • استبعاد ' +
        payload.removedNoiseCount +
        ' • مشاكل عالقة: ' +
        payload.unresolvedIssues.length,
      totals: {
        verifiedCount: payload.verifiedCount,
        fixedCount: payload.fixedCount,
        removedNoiseCount: payload.removedNoiseCount,
        skippedApiCount: payload.skippedApiCount,
        downloadAttempts: payload.downloadAttempts,
        downloadSucceeded: payload.downloadSucceeded,
        downloadAutoFixed: payload.downloadAutoFixed,
        unresolvedCount: payload.unresolvedIssues.length,
      },
      unresolvedIssues: payload.unresolvedIssues,
      nextSteps: payload.unresolvedIssues.map((i) => i.userAction).filter(Boolean).slice(0, 6),
    };

    if (cfg && cfg.appUrl && cfg.syncToken) {
      try {
        const res = await fetchJsonWithTimeout(
          cfg.appUrl.replace(/\/+$/, '') + '/api/sync/ai-report',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + cfg.syncToken,
            },
            body: JSON.stringify(payload),
          },
          10000
        );
        if (res.ok && res.data && res.data.report) {
          report = res.data.report;
        }
      } catch {
        // Keep local report fallback
      }
    }

    try {
      await chrome.storage.local.set({ [STORAGE_KEY_REPORT]: report });
    } catch {
      // ignore storage errors
    }
    return report;
  }

  function renderPopupReport(report) {
    if (typeof document === 'undefined') return;
    const box = document.getElementById('aiReportBox');
    const summaryEl = document.getElementById('aiReportSummary');
    const listEl = document.getElementById('aiReportIssuesList');
    if (!box || !summaryEl || !listEl) return;

    if (!report) {
      box.style.display = 'none';
      return;
    }
    box.style.display = 'block';
    summaryEl.textContent = report.summary || 'اكتملت مراجعة Gemini AI.';
    listEl.textContent = '';

    const issues = Array.isArray(report.unresolvedIssues) ? report.unresolvedIssues : [];
    if (issues.length === 0) {
      const okRow = document.createElement('div');
      okRow.style.cssText = 'margin-top:5px;color:#7ee2b8;font-size:10.6px;';
      okRow.textContent = '✓ لا توجد مشاكل عالقة في آخر عملية سحب.';
      listEl.appendChild(okRow);
      return;
    }

    issues.slice(0, 8).forEach((iss) => {
      const row = document.createElement('div');
      row.style.cssText =
        'margin-top:6px;padding:6px 8px;border-radius:7px;background:#1c1724;border:1px solid #593b47;font-size:10.5px;line-height:1.45;';
      const title = document.createElement('div');
      title.style.cssText = 'font-weight:700;color:#ffb4c4;';
      title.textContent = (iss.item || 'مشكلة') + ' — ' + (iss.reason || '');
      const act = document.createElement('div');
      act.style.cssText = 'color:#cbd5ff;margin-top:2px;';
      act.textContent = 'الحل المقترح: ' + (iss.userAction || 'راجع العنصر يدوياً');
      row.appendChild(title);
      row.appendChild(act);
      listEl.appendChild(row);
    });
  }

  async function initPopupUi() {
    if (typeof document === 'undefined') return;
    const toggle = document.getElementById('aiGuardianEnabled');
    const badge = document.getElementById('aiGuardianBadge');
    const promptEl = document.getElementById('aiGuardianPrompt');
    const saveBtn = document.getElementById('saveAiPromptBtn');
    const resetBtn = document.getElementById('resetAiPromptBtn');
    const clearBtn = document.getElementById('clearAiReportBtn');
    if (!toggle || !promptEl) return;

    const refreshBadge = (on) => {
      if (!badge) return;
      badge.textContent = on ? 'Gemini ON' : 'Paused';
      badge.className = 'pill ' + (on ? 'good' : 'warn');
    };

    const cfg = await loadConfig();
    toggle.checked = cfg.enabled;
    promptEl.value = cfg.customPrompt;
    refreshBadge(cfg.enabled);

    const st = await chrome.storage.local.get([STORAGE_KEY_REPORT]).catch(() => ({}));
    if (st && st[STORAGE_KEY_REPORT]) {
      renderPopupReport(st[STORAGE_KEY_REPORT]);
    }

    toggle.addEventListener('change', async () => {
      const next = await saveConfig({ enabled: toggle.checked });
      refreshBadge(next.enabled);
    });

    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        await saveConfig({ customPrompt: promptEl.value });
        saveBtn.textContent = '✓ Saved';
        setTimeout(() => {
          saveBtn.textContent = 'حفظ البرومبت';
        }, 1200);
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        promptEl.value = DEFAULT_PROMPT;
        await saveConfig({ customPrompt: DEFAULT_PROMPT });
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', async () => {
        await chrome.storage.local.remove([STORAGE_KEY_REPORT]);
        renderPopupReport(null);
      });
    }

    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[STORAGE_KEY_REPORT]) {
          renderPopupReport(changes[STORAGE_KEY_REPORT].newValue || null);
        }
      });
    }
  }

  globalScope.MasarAiGuardian = {
    DEFAULT_PROMPT,
    loadConfig,
    saveConfig,
    resetSession,
    recordIssue,
    verifyBeforeIngest,
    executeDownloadActions,
    finalizeSessionReport,
    initPopupUi,
  };
})(typeof self !== 'undefined' ? self : window);
