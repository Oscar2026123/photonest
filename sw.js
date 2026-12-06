/* 拾光相册 Service Worker：缓存应用外壳，离线也能打开（照片仍在本地处理） */
const CACHE = 'photonest-v8';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './favicon.ico',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './js/app.js',
  './js/auth.js',
  './js/classify.js',
  './js/export.js',
  './js/features.js',
  './js/library.js',
  './js/metadata.js',
  './js/pipeline.js',
  './js/taxonomy.js',
  './js/slideshow.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;

  const isCode = request.mode === 'navigate' || /\.(?:js|css|html|webmanifest)$/.test(url.pathname);

  // 代码与页面：网络优先，保证更新及时；断网时回退缓存
  if (isCode) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(request).then((hit) => {
          if (hit) return hit;
          if (request.mode === 'navigate') return caches.match('./index.html');
          return Response.error();
        }))
    );
    return;
  }

  // 图片等静态资源：缓存优先，同时后台更新
  event.respondWith(
    caches.match(request).then((hit) => {
      const refresh = fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
      if (hit) {
        refresh.catch(() => {});
        return hit;
      }
      return refresh;
    })
  );
});
