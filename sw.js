const CACHE = 'projectprivatekey-shell-v167';
const SHELL = ['./', './index.html', './features.js', './views.js', './news.js', './market.js', './scanner.js', './livechart.js', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Always fetch owner-configured public project settings; never cache config.js.
  if (url.pathname.endsWith('/config.js')) return;
  // v167: market.js & scanner.js ikut network-first — dulu bisa tersaji versi lama
  // separuh (HTML baru + skrip lama) sehingga chart kosong / minta masuk ulang.
  if (url.pathname.endsWith('/features.js') || url.pathname.endsWith('/views.js') || url.pathname.endsWith('/news.js') || url.pathname.endsWith('/market.js') || url.pathname.endsWith('/scanner.js') || url.pathname.endsWith('/livechart.js') || url.pathname.endsWith('/manifest.webmanifest') || url.pathname.endsWith('/icon.svg') || /\/icon-(192|512)\.png$/.test(url.pathname)) {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) caches.open(CACHE).then(cache => cache.put(request, response.clone()));
      return response;
    }).catch(() => caches.match(request)));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) caches.open(CACHE).then(cache => cache.put('./index.html', response.clone()));
      return response;
    }).catch(() => caches.match('./index.html')));
  }
});
