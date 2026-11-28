/* Steady service worker (classic script). Cache-first app shell, versioned cache.
   VERSION must equal APP_VERSION in config.js (checked by tests/logic.test.mjs). */
const VERSION = '1.1.2';
const CACHE = 'steady-' + VERSION;
const SHELL = [
  './',
  'index.html',
  'config.js',
  'manifest.webmanifest',
  'css/app.css',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon-180.png',
  'js/main.js',
  'js/router.js',
  'js/events.js',
  'js/db.js',
  'js/repo.js',
  'js/pwa.js',
  'js/reminders.js',
  'js/logic/dates.js',
  'js/logic/schedule.js',
  'js/logic/habits.js',
  'js/logic/entries.js',
  'js/logic/streaks.js',
  'js/logic/stats.js',
  'js/logic/backup-format.js',
  'js/logic/csv.js',
  'js/logic/ics.js',
  'js/backup/local.js',
  'js/backup/gdrive-auth.js',
  'js/backup/gdrive.js',
  'js/backup/auto-backup.js',
  'js/ui/dom.js',
  'js/ui/components.js',
  'js/ui/charts.js',
  'js/ui/format.js',
  'js/ui/chrome.js',
  'js/views/today.js',
  'js/views/habits.js',
  'js/views/habit-edit.js',
  'js/views/habit-detail.js',
  'js/views/stats.js',
  'js/views/settings.js',
  'js/views/backup.js',
];

self.addEventListener('install', (event) => {
  // Bypass the HTTP cache so a new version never precaches stale files.
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))));
  // No automatic skipWaiting: the page shows "Update available · Reload".
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('steady-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch Google or other origins

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cached = await caches.match('./index.html', { ignoreSearch: true }) || await caches.match('index.html', { ignoreSearch: true });
      if (cached) return cached;
      try { return await fetch(req); } catch (err) { return new Response('Steady is offline and not cached yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } }); }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
    }
    return res;
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './#/today', self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        await client.focus();
        if ('navigate' in client) { try { await client.navigate(target); } catch (e) { /* ignore */ } }
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
