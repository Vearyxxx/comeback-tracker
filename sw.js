// Service Worker: macht die App offline nutzbar.
// Strategie "stale-while-revalidate": sofort aus dem Cache, im Hintergrund aktualisieren.
// Nach einem Update siehst du die neue Version beim übernächsten Öffnen.
// Für ein sofortiges, sauberes Update: VERSION erhöhen.

const VERSION = 'v6';
const CACHE = `comeback-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './app.css',
  './app.js',
  './db.js',
  './utils.js',
  './logic.js',
  './store.js',
  './progress.js',
  './charts.js',
  './reports.js',
  './ai.js',
  './nutrition.js',
  './common.js',
  './today.js',
  './glance.js',
  './workouts.js',
  './training.js',
  './phases.js',
  './dashboard.js',
  './week.js',
  './more.js',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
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
