// Forward Fitness Stock service worker.
// Opens instantly from the phone's copy, then quietly fetches the latest in the background.
// API calls to Google are never touched here, so saves always go straight to the sheet.
const CACHE = 'ff-stock-v2';
const CORE = ['./', 'index.html', 'parser.js', 'manifest.webmanifest', 'icons/ff-logo-192.png', 'icons/ff-logo-512.png', 'icons/ff-logo-180.png', 'icons/ff-wordmark.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function tellClients() {
  const all = await self.clients.matchAll();
  all.forEach(c => c.postMessage('ff-update'));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !isFont) return;

  const nav = req.mode === 'navigate';
  const key = nav ? 'index.html' : req;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key) || (nav ? await cache.match('./') : undefined);
    const fresh = fetch(req, sameOrigin ? { cache: 'no-cache' } : undefined).then(async res => {
      if (res && (res.ok || res.type === 'opaque')) {
        if (sameOrigin && hit) {
          const a = hit.headers.get('etag'), b = res.headers.get('etag');
          if (a && b && a !== b) tellClients();
        }
        cache.put(key, res.clone());
      }
      return res;
    }).catch(() => hit);
    return hit || fresh;
  })());
});
