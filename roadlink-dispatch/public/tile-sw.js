/* RoadLink dispatch: keeps map tiles the console has already shown, so the map still draws when the control
   room's internet drops for a while. Only tile images are cached: never the API, never the app itself. */
const CACHE = 'roadlink-tiles-v1';
const MAX_TILES = 4000; // roughly 60–100 MB of 256 px PNGs: Harare and the main highways at working zooms

const isTile = (url) => /\/\d+\/\d+\/\d+(@2x)?\.(png|jpg|jpeg|webp)(\?.*)?$/.test(url.pathname);

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('roadlink-tiles-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i += 1) await cache.delete(keys[i]); // oldest first
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !isTile(url)) return;
  // Network first, so a tile server's updates show; the cached copy when the network fails.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      // Only readable (CORS) responses: an opaque one cannot be checked and costs megabytes of quota each.
      if (res.ok && res.type !== 'opaque') {
        await cache.put(e.request, res.clone());
        trim(cache);
      }
      return res;
    } catch (err) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      throw err;
    }
  })());
});
