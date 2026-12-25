// Masar Read-Only MAIN-World Network Observer for Microsoft Teams (v4.0)
// STRICTLY READ-ONLY: never modifies outgoing requests, never reads or stores auth headers/tokens.
(() => {
  if (window.__masarTeamsNetHookInstalled) return;
  window.__masarTeamsNetHookInstalled = true;
  const MAX_JSON_BYTES = 3 * 1024 * 1024;
  const interestingRe = /(conversations|messages|assignments|submissions|calendarView|events|classes)/i;

  function stripHtml(raw) {
    return String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function emit(kind, items) {
    if (!Array.isArray(items) || items.length === 0) return;
    try {
      window.postMessage({ __masarTeamsNet: true, kind, items: items.slice(0, 40) }, location.origin);
    } catch {}
  }

  function parsePayload(url, data) {
    if (!data || typeof data !== 'object') return;
    const u = String(url || '').toLowerCase();

    if (Array.isArray(data.messages)) {
      const out = [];
      for (const m of data.messages) {
        if (!m || !m.content) continue;
        const body = stripHtml(m.content);
        if (body.length < 10) continue;
        let files = [];
        let props = {};
        try {
          props = typeof m.properties === 'string' ? JSON.parse(m.properties) : (m.properties || {});
          const rawFiles = typeof props.files === 'string' ? JSON.parse(props.files) : (props.files || []);
          if (Array.isArray(rawFiles)) {
            files = rawFiles.map((f) => ({
              name: String(f.fileName || f.title || '').slice(0, 140),
              url: String(f.objectUrl || f.filePreviewUrl || '').startsWith('https://') ? String(f.objectUrl || f.filePreviewUrl) : '',
            })).filter((f) => f.name || f.url);
          }
        } catch {}
        const rootId = String(m.rootMessageId || m.replyToId || (props && props.rootMessageId) || '');
        out.push({
          externalMessageId: m.id ? ('teams:msg:' + String(m.id)) : '',
          postedAt: String(m.originalarrivaltime || m.composetime || ''),
          lastModifiedAt: String(m.version || m.editedtime || m.originalarrivaltime || ''),
          author: String(m.imdisplayname || '').slice(0, 120),
          isReply: Boolean(rootId && m.id && rootId !== String(m.id)),
          body: body.slice(0, 3000),
          attachmentMeta: files,
        });
      }
      if (out.length) emit('messages', out);
      return;
    }

    const valList = Array.isArray(data.value) ? data.value : (Array.isArray(data.assignments) ? data.assignments : null);
    if (valList && valList.length > 0) {
      if (u.includes('assignment')) {
        const assigns = [];
        for (const a of valList) {
          if (!a || !(a.displayName || a.title)) continue;
          const resList = Array.isArray(a.resources) ? a.resources : [];
          const attMeta = resList.map((r) => ({
            name: String((r && (r.displayName || (r.resource && r.resource.displayName))) || '').slice(0, 140),
            url: String((r && r.resource && (r.resource.fileUrl || r.resource.link)) || ''),
          })).filter((x) => x.name || x.url.startsWith('https://'));
          assigns.push({
            externalMessageId: a.id ? ('teams:assign:' + String(a.id)) : '',
            title: String(a.displayName || a.title).slice(0, 200),
            type: 'assignment',
            dueAt: String(a.dueDateTime || ''),
            lastModifiedAt: String(a.lastModifiedDateTime || ''),
            status: String(a.status || ''),
            maxPoints: a.grading && a.grading.maxPoints ? Number(a.grading.maxPoints) : null,
            completedHint: /submitted|turned|returned/i.test(String(a.status || '')),
            notes: stripHtml(a.instructions && a.instructions.content ? a.instructions.content : '').slice(0, 2000),
            attachmentMeta: attMeta,
            structured: true,
          });
        }
        if (assigns.length) emit('assignments', assigns);
        return;
      }

      if (u.includes('calendar') || u.includes('events')) {
        const evs = [];
        for (const ev of valList) {
          if (!ev || !ev.subject) continue;
          let startIso = (ev.start && ev.start.dateTime) ? String(ev.start.dateTime) : '';
          const tz = (ev.start && ev.start.timeZone) ? String(ev.start.timeZone).toUpperCase() : '';
          if (startIso && tz === 'UTC' && !/[Z+\-]\d{0,4}$/i.test(startIso)) {
            startIso = startIso + 'Z';
          }
          evs.push({
            externalMessageId: ev.id ? ('teams:cal:' + String(ev.id)) : '',
            title: String(ev.subject).slice(0, 200),
            type: 'announcement',
            dueAt: startIso,
            notes: String((ev.onlineMeeting && ev.onlineMeeting.joinUrl) || ev.webLink || '').slice(0, 500),
            structured: true,
          });
        }
        if (evs.length) emit('calendar', evs);
      }
    }
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function (...args) {
      const resp = await origFetch.apply(this, args);
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
        if (resp && resp.ok && interestingRe.test(reqUrl)) {
          const ct = String(resp.headers.get('content-type') || '').toLowerCase();
          const cl = Number(resp.headers.get('content-length') || 0);
          if (ct.includes('application/json') && cl <= MAX_JSON_BYTES) {
            resp.clone().json().then((j) => parsePayload(reqUrl, j)).catch(() => {});
          }
        }
      } catch {}
      return resp;
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__masarUrl = String(url || '');
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__masarUrl && interestingRe.test(this.__masarUrl)) {
      this.addEventListener('load', () => {
        try {
          if (this.status >= 200 && this.status < 300) {
            const ct = String(this.getResponseHeader('content-type') || '').toLowerCase();
            if (ct.includes('application/json') && this.responseText && this.responseText.length <= MAX_JSON_BYTES) {
              parsePayload(this.__masarUrl, JSON.parse(this.responseText));
            }
          }
        } catch {}
      }, { once: true });
    }
    return origSend.apply(this, arguments);
  };
})();
