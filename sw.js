// sw.js — keeps The Palace Agenda working offline
const VERSION = 'palace-v1.3.0';
const INBOX = 'palace-inbox';
const FILES = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/storage.js', 'js/backup.js', 'js/sync.js', 'js/p2p.js', 'js/i18n.js',
  'vendor/sql-wasm.js', 'vendor/sql-wasm.wasm', 'vendor/jszip.min.js', 'vendor/qrcode.js', 'vendor/jsQR.min.js',
  'icons/ui.svg', 'icons/icon-32.png', 'icons/icon-48.png', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/maskable-192.png', 'icons/maskable-512.png',
  'fonts/baloo-2-latin-600-normal.woff2', 'fonts/baloo-2-latin-800-normal.woff2',
  'fonts/nunito-latin-400-normal.woff2', 'fonts/nunito-latin-700-normal.woff2', 'fonts/nunito-latin-800-normal.woff2'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== INBOX).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  // Android share menu → "The Palace Agenda": keep the file and open the app, which imports it
  if (req.method === 'POST' && new URL(req.url).searchParams.has('share-target')) {
    e.respondWith((async () => {
      try {
        const form = await req.formData();
        const cache = await caches.open(INBOX);
        let i = 0;
        for (const f of form.getAll('file')) {
          if (f && typeof f === 'object' && f.size) await cache.put(new Request('./__inbox/' + Date.now() + '-' + (i++)), new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream' } }));
        }
      } catch (err) { /* nothing to keep */ }
      return Response.redirect('./?received=1', 303);
    })());
    return;
  }
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
