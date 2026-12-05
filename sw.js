// Service Worker: macht die App offline nutzbar.
// Strategie "stale-while-revalidate": sofort aus dem Cache, im Hintergrund aktualisieren.
// Nach einem Update siehst du die neue Version beim übernächsten Öffnen.
// Für ein sofortiges, sauberes Update: VERSION erhöhen.

const VERSION = 'v2';
const CACHE = `comeback-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/utils.js',
  './js/logic.js',
  './js/store.js',
  './js/progress.js',
  './js/charts.js',
  './js/reports.js',
  './js/ai.js',
  './js/views/nutrition.js',
  './js/views/common.js',
  './js/views/today.js',
  './js/views/training.js',
  './js/views/phases.js',
  './js/views/dashboard.js',
  './js/views/week.js',
  './js/views/more.js',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('comeback-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => null);
      if (cached) { e.waitUntil(network); return cached; }
      const res = await network;
      return res || (req.mode === 'navigate' ? cache.match('./index.html') : Response.error());
    }),
  );
});
