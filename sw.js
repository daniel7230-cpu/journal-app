// ?붾㈃ ?뚯씪留???ν빀?덈떎. ???뚯씪??癒쇱? 諛쏄퀬, ?명꽣?룹씠 ?놁쓣 ?뚮쭔 ??ν빐 ???붾㈃???곷땲??
// 援ш??먯꽌 遺덈윭???먮즺???ㅻⅨ 二쇱냼?쇱꽌 ?ш린????λ릺吏 ?딆뒿?덈떎.
const NAME = 'journal-app-32';
const FILES = ['./', 'index.html', 'app.js', 'cloud.js', 'quick.js', 'config.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(NAME).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('journal-app-') && k !== NAME).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request, { cache: 'no-cache' }).then(response => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(NAME).then(cache => cache.put(request, copy));
    }
    return response;
  }).catch(() => caches.match(request, { ignoreSearch: true }).then(found => found || Response.error())));
});
