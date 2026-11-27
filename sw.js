const CACHE = 'tj-v2';

const ASSETS = [
  './',
  'index.html',
  'app.js',
  'config.js',
  'manifest.json',

  // TradeGo 计算引擎
  'tradego-engine/trade-calculations.js',

  // 经纪商规格
  'broker-instruments.js',

  // 经纪商计算适配器
  'broker-calculation-adapter.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(ASSETS))
  );

  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();

      await Promise.all(
        keys
          .filter(key => key.startsWith('tj-') && key !== CACHE)
          .map(key => caches.delete(key))
      );

      await self.clients.claim();
    })()
  );
});

// 网络优先，断网时使用缓存
// Supabase 数据请求不经过这里
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  if (
    event.request.method !== 'GET' ||
    url.origin !== location.origin
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then(response => {
        const copy = response.clone();

        caches.open(CACHE).then(cache => {
          cache.put(event.request, copy);
        });

        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
