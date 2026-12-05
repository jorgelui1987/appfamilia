'use strict';
/* Service worker: permite instalar la app y abrirla aunque falle la red. */
const CACHE = 'mi-iglesia-v19';
const CORE = [
  '/', '/index.html', '/manifest.webmanifest', '/css/styles.css',
  '/js/ui.js', '/js/api.js', '/js/verses.js', '/js/auth.js', '/js/home.js', '/js/chat.js',
  '/js/prayers.js', '/js/agenda.js', '/js/sermons.js', '/js/members.js', '/js/bible.js', '/js/devotional.js', '/js/live.js', '/js/polls.js', '/js/gallery.js', '/js/stats.js', '/js/main.js',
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

// Notificaciones push: llegan aunque la app este cerrada.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'Dios es Amor', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      // Si la app esta abierta y a la vista, ya muestra el aviso por su cuenta.
      // (En iPhone siempre hay que mostrarla: Safari corta las notificaciones si no se muestran.)
      const ios = /iphone|ipad|ipod/i.test(self.navigator.userAgent);
      if (!ios && list.some((c) => c.visibilityState === 'visible' && c.focused)) return;
      return self.registration.showNotification(d.title || 'Dios es Amor', {
        body: d.body || '',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: d.tag || undefined,
        renotify: !!d.tag,
        data: { url: d.url || '/' }
      });
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => new URL(c.url).origin === location.origin);
      if (win) {
        win.postMessage({ type: 'open', url });
        return win.focus();
      }
      return self.clients.openWindow(url);
    })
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
