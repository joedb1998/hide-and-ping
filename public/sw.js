// Always tries the network first, so updates arrive straight away. The saved copy is only for bad signal.
const SHELL = ['/', 'config.js', 'app.js', 'game.js', 'practice.js', 'qrcode.js', 'leaflet/leaflet.js', 'leaflet/leaflet.css', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open('hp').then(c => c.addAll(SHELL))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname === '/healthz' || u.pathname === '/version') return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open('hp').then(k => k.put(e.request, c))); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
