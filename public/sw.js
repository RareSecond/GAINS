// Only the empty shell (also the offline fallback for the installed app's start URL) and public, versioned assets are cached. API/auth/MCP responses never enter this cache.
const VERSION = '__BUILD_ID__';
const CACHE = `gains-shell-${VERSION}`;
const ASSETS = __ASSETS__;
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(['/offline', ...ASSETS]);
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('gains-shell-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
// A new version waits until the page asks it to take over, so a reload never interrupts recording.
self.addEventListener('message', event => { if (event.data?.type === 'skip-waiting') self.skipWaiting(); });
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request)).then(cached => cached || fetch(event.request)));
  } else if (event.request.mode === 'navigate' && (url.pathname === '/' || url.pathname.startsWith('/sessions/') || url.pathname === '/offline')) {
    event.respondWith(fetch(event.request).catch(async () => (await caches.open(CACHE)).match('/offline')));
  }
});
// Rest-complete alert, sent by the server when a rest ends; it reaches the installed app while another app is in front.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { /* A malformed payload still gets the default alert. */ }
  // iOS revokes a subscription whose pushes show no notification, so always show one.
  event.waitUntil(self.registration.showNotification(data.title || 'Rest complete', { body: data.body || 'Ready for your next set', tag: data.tag || 'gains-rest', renotify: true, icon: '/icon-192.png', badge: '/icon-192.png' }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find(w => new URL(w.url).pathname.startsWith('/sessions/')) ?? windows[0];
    if (open) return open.focus();
    return self.clients.openWindow('/');
  })());
});
