// Masar Mobile PWA Service Worker — Offline App Shell, Catalog & PDF Cache + Android Notifications
const CACHE_NAME = 'masar-pwa-v49';
const PDF_CACHE_NAME = 'masar-pdfs-v1';
const ALERTS_CACHE_NAME = 'masar-alerts-v1';
const ALERTS_STATE_KEY = '/__masar_alerts_state.json';
const ALERTS_SENT_KEY = '/__masar_alerts_sent.json';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './masar-redesign.css',
  './masar-ui-core.js',
  './masar-idb.js',
  './masar-catalog.js',
  './masar-teams-explorer.js',
  './masar-teams-explorer.css',
  './masar-grading-engine.js',
  './masar-personal-grades.js',
  './masar-personal-grades.css',
  './masar-leaderboard-hub.js',
  './masar-leaderboard-hub.css',
  './masar-phase1-admin.js',
  './masar-phase1-admin.css',
  './masar-timeline-planner.js',
  './masar-timeline-planner.css',
  './ar.ttf',
  './arb.ttf',
  './en.ttf',
  './enb.ttf',
  './evening.svg',
  './Noto-license.txt',
  './Inter-license.txt',
  './style.css',
  './desktop-extras.css',
  './mobile-pwa.css',
  './firebase-config.js',
  './supabase-config.js',
  './masar-supabase-adapter.js',
  './mobile-app.js',
  './whatsapp-chat.js',
  './whatsapp-chat.css',
  './masar.svg',
  './masar-night.jpg',
  './icon-192.png',
  './icon-512.png',
  './ibm-plex-arabic-400.woff2',
  './ibm-plex-arabic-500.woff2',
  './ibm-plex-arabic-600.woff2',
  './ibm-plex-arabic-700.woff2',
  './inter-regular.woff2',
  './inter-bold.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(APP_SHELL.map((u) => cache.add(u)))
    ).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== ALERTS_CACHE_NAME && k !== PDF_CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache Firebase Auth / Firestore API calls, live version.json check, or private alert cache entries
  if (
    url.pathname.startsWith('/__masar_alerts_') ||
    url.pathname.endsWith('/version.json') ||
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('identitytoolkit') ||
    url.hostname.includes('securetoken.googleapis.com') ||
    url.hostname.includes('securetoken') ||
    url.hostname.includes('supabase.co')
  ) {
    return;
  }

  // Network-first for HTML/JS/CSS/manifest so deployed updates appear immediately on mobile!
  const isAppCode = url.origin === self.location.origin && (
    url.pathname === '/' ||
    url.pathname.endsWith('/index.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.webmanifest')
  );
  if (isAppCode) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (await caches.match('./index.html')) || new Response('Offline', { status: 503 }))
    );
    return;
  }

  // Cache-first for offline PDF/image materials (/api/files/*) with strict MIME & origin checks
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/files/')) {
    event.respondWith(
      caches.open(PDF_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const resp = await fetch(req);
          const ct = String(resp && resp.headers ? (resp.headers.get('content-type') || '') : '').toLowerCase();
          const safeType = ct.startsWith('application/pdf') || ct.startsWith('image/');
          if (resp && resp.ok && resp.type === 'basic' && !resp.redirected && safeType) {
            cache.put(req, resp.clone()).catch(() => {});
          }
          return resp;
        } catch {
          return new Response('PDF not cached offline yet', { status: 503 });
        }
      })
    );
    return;
  }

  // Stale-while-revalidate for shared Course Catalog index (never cache per-user /api/catalog/meta)
  if (url.origin === self.location.origin && url.pathname === '/api/catalog') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const netPromise = fetch(req)
          .then((resp) => {
            if (resp && resp.ok && resp.type === 'basic' && !resp.redirected) {
              cache.put(req, resp.clone()).catch(() => {});
            }
            return resp;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(netPromise);
          return cached;
        }
        const net = await netPromise;
        return net || new Response(JSON.stringify({ ok: false, offline: true }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
    return;
  }

  // Never cache any other authenticated /api/* endpoint (e.g., /api/grades/*, /api/catalog/meta)
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
    return;
  }

  // Cache-first for fonts, icons & Firebase SDK CDN (fast offline launch!)
  if (url.origin === self.location.origin || url.hostname === 'www.gstatic.com') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          const net = fetch(req)
            .then((resp) => {
              const okType = url.origin === self.location.origin ? resp.type === 'basic' : resp.type === 'cors';
              if (resp && resp.ok && !resp.redirected && okType) {
                const copy = resp.clone();
                cache.put(req, copy).catch(() => {});
              }
              return resp;
            })
            .catch(() => cached);
          return cached || net;
        })
      )
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const taskId = String(event.notification?.data?.taskId || '');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const c of clients) {
        if ('focus' in c) {
          if (taskId) c.postMessage({ type: 'OPEN_TASK', taskId });
          return c.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('./index.html' + (taskId ? '#task=' + encodeURIComponent(taskId) : ''));
      }
    })
  );
});

async function runPeriodicDeadlineCheck() {
  try {
    const cache = await caches.open(ALERTS_CACHE_NAME);
    const stResp = await cache.match(ALERTS_STATE_KEY);
    if (!stResp) return;
    const state = await stResp.json();
    const rules = state?.rules;
    if (!rules || rules.enabled === false) return;
    const tasks = Array.isArray(state?.tasks) ? state.tasks : [];
    if (!tasks.length) return;

    let sentArr = [];
    const sentResp = await cache.match(ALERTS_SENT_KEY);
    if (sentResp) {
      try { sentArr = await sentResp.json(); } catch {}
    }
    const sent = new Set(Array.isArray(sentArr) ? sentArr : []);
    const now = Date.now();
    const stages = (rules.stages || []).filter((s) => s.enabled).sort((a, b) => Number(b.withinDays) - Number(a.withinDays));
    let changed = false;

    for (const t of tasks) {
      const ms = Date.parse(t.dueAt || '');
      if (!ms || Number.isNaN(ms)) continue;
      if (t.snoozedUntil && Date.parse(t.snoozedUntil) > now) continue;
      const diff = ms - now;
      if (diff < -10 * 60000) continue;
      const title = 'مسار • ' + (t.typeLabel || 'تذكير');

      for (let i = 0; i < stages.length; i++) {
        const st = stages[i];
        const maxMs = Number(st.withinDays) * 86400000;
        const minMs = (i + 1 < stages.length) ? Number(stages[i + 1].withinDays) * 86400000 : 0;
        if (diff <= maxMs && diff > minMs) {
          const stepMs = Math.max(900000, Number(st.everyHours) * 3600000);
          const bucket = Math.floor((maxMs - diff) / stepMs);
          const key = `${t.id}:${ms}:st_${st.id}_${bucket}`;
          if (!sent.has(key)) {
            sent.add(key);
            changed = true;
            const hrsLeft = Math.max(0, Math.round(diff / 3600000));
            const leftTxt = hrsLeft >= 24 ? ('متبقي ' + Math.round(hrsLeft / 24) + ' يوم') : ('متبقي ' + hrsLeft + ' ساعة');
            await self.registration.showNotification(title, {
              body: `${t.title}\n${st.label || ''} (${leftTxt})`.trim(),
              icon: './icon-192.png',
              badge: './icon-192.png',
              dir: 'rtl',
              lang: 'ar',
              silent: false,
              vibrate: [260, 110, 260, 110, 320],
              tag: 'masar-bg-' + t.id + '-' + st.id + '-' + bucket,
              renotify: true,
              requireInteraction: true,
              data: { taskId: t.id }
            });
          }
        }
      }
      for (const mins of (rules.finalMinutes || [])) {
        const winMs = Number(mins) * 60000;
        const key = `${t.id}:${ms}:fin_${mins}`;
        if (diff <= winMs && diff > winMs - 15 * 60000 && !sent.has(key)) {
          sent.add(key);
          changed = true;
          const lbl = mins === 0 ? 'وصل الموعد النهائي الآن!' : ('متبقي ' + mins + ' دقيقة!');
          await self.registration.showNotification(title, {
            body: `${t.title}\n${lbl}`,
            icon: './icon-192.png',
            badge: './icon-192.png',
            dir: 'rtl',
            lang: 'ar',
            silent: false,
            vibrate: [260, 110, 260, 110, 320],
            tag: 'masar-bg-fin-' + t.id + '-' + mins,
            renotify: true,
            requireInteraction: true,
            data: { taskId: t.id }
          });
        }
      }
    }
    if (changed) {
      await cache.put(
        ALERTS_SENT_KEY,
        new Response(JSON.stringify([...sent].slice(-250)), { headers: { 'Content-Type': 'application/json' } })
      );
    }
  } catch {}
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'masar-deadline-check') {
    event.waitUntil(runPeriodicDeadlineCheck());
  }
});

// Background Sync hook: notifies active clients to flush IndexedDB offline outbox & check catalog delta
self.addEventListener('sync', (event) => {
  if (event.tag === 'masar-offline-sync') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const c of clients) {
          c.postMessage({ type: 'MASAR_RUN_OFFLINE_SYNC' });
        }
      })
    );
  }
});
