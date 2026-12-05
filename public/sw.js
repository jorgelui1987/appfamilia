'use strict';
/* Service worker: permite instalar la app y abrirla aunque falle la red. */
const CACHE = 'mi-iglesia-v10';
const CORE = [
  '/', '/index.html', '/manifest.webmanifest', '/css/styles.css',
  '/js/ui.js', '/js/api.js', '/js/verses.js', '/js/auth.js', '/js/home.js', '/js/chat.js',
  '/js/prayers.js', '/js/agenda.js', '/js/sermons.js', '/js/members.js', '/js/bible.js', '/js/main.js',
  '/icons/icon-192.png', '/icons/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Red primero (para tener siempre la ultima version); si no hay red, usa la copia guardada.
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok && !url.pathname.startsWith('/img/')) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then((hit) => hit || caches.match('/index.html')))
  );
});
