// Service Worker: macht die App offline nutzbar.
// Strategie "stale-while-revalidate": sofort aus dem Cache, im Hintergrund aktualisieren.
// Nach einem Update siehst du die neue Version beim übernächsten Öffnen.
// Für ein sofortiges, sauberes Update: VERSION erhöhen.

const VERSION = 'v19';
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
  './knee.js',
  './trainstats.js',
  './foods.js',
  './zip.js',
  './healthimport.js',
  './calendar.js',
  './backup.js',
  './correlate.js',
  './timeline.js',
  './ai.js',
  './nutrition.js',
  './common.js',
  './today.js',
  './glance.js',
  './workouts.js',
  './share.js',
  './insights.js',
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
  // cache: 'reload' umgeht den Browser-Cache (GitHub Pages: 10 min), damit eine neue Version wirklich neue Dateien bekommt
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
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
      // Seitenaufrufe (mode "navigate") dürfen nicht mit Optionen neu gebaut werden → über die URL laden
      const network = fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' })
        .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => null);
      if (cached) { e.waitUntil(network); return cached; }
      const res = await network;
      return res || (req.mode === 'navigate' ? cache.match('./index.html') : Response.error());
    }),
  );
});
