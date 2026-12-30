// Dictée service worker: offline app shell + long-lived piano sample cache.
const BUILD = '__BUILD__';
const APP_CACHE = 'dictee-app-' + BUILD;
const SAMPLE_CACHE = 'dictee-samples-v1';
const APP_FILES = __APP_FILES__;
const SAMPLE_FILES = __SAMPLE_FILES__;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const app = await caches.open(APP_CACHE);
    await app.addAll(APP_FILES);
    const samples = await caches.open(SAMPLE_CACHE);
    const have = new Set((await samples.keys()).map(r => new URL(r.url).pathname.split('/').pop()));
    const missing = SAMPLE_FILES.filter(f => f.endsWith('manifest.json') || !have.has(f.split('/').pop()));
    // fetch samples in small batches so install doesn't hog the network
    for (let i = 0; i < missing.length; i += 8) await samples.addAll(missing.slice(i, i + 8));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('dictee-app-') && k !== APP_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // network first for the page so updates arrive promptly; fall back to cache offline
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        const c = await caches.open(APP_CACHE); c.put('./', res.clone());
        return res;
      } catch {
        return (await caches.match('./', { ignoreSearch: true })) || (await caches.match(req, { ignoreSearch: true })) || Response.error();
      }
    })());
    return;
  }
  const isSample = url.pathname.includes('/samples/');
  event.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) { const c = await caches.open(isSample ? SAMPLE_CACHE : APP_CACHE); c.put(req, res.clone()); }
    return res;
  })());
});
