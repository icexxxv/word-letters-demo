const cachePrefix = 'word-letters-';
const cacheName = `${cachePrefix}850717a2d9378eb3`;
const precache = ["assets/apple-touch-icon.png","assets/city.webp","assets/credits.txt","assets/garden.webp","assets/icon-192.png","assets/icon-512.png","assets/library.webp","assets/lighthouse.webp","assets/maskable-512.png","assets/mountains.webp","assets/science.webp","assets/train.webp","data/build.json","data/catalog.json","index.html","licenses/LICENSE-ECDICT.txt","licenses/PROVENANCE.md","licenses/SOURCES.md","manifest.webmanifest","src/app.js","src/icons.js","src/library.js","src/reader.js","src/review.js","src/settings.js","src/state.js","stories/01.json","stories/02.json","stories/03.json","styles/app.css","styles/reader.css","styles/review.css"];
const storyFiles = new Set(["stories/01.json","stories/02.json","stories/03.json"]);
const scope = new URL(self.registration.scope);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(precache.map(file => new Request(new URL(file, scope), {cache: 'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(cachePrefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const address = new URL(request.url);
  if (request.method !== 'GET' || !address.href.startsWith(scope.href)) return;
  const file = address.pathname.slice(scope.pathname.length);
  if (file.startsWith('api/') || (file.startsWith('stories/') && !storyFiles.has(file))) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.open(cacheName)).match(new URL('index.html', scope))));
    return;
  }

  const canonical = new URL(file, scope).href;
  if (!precache.includes(file) && !storyFiles.has(file)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(canonical);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && !response.headers.get('Cache-Control')?.includes('no-store')) {
      await cache.put(canonical, response.clone());
    }
    return response;
  })());
});
