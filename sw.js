// Service Worker: macht die App offline nutzbar.
// Strategie "stale-while-revalidate": sofort aus dem Cache, im Hintergrund aktualisieren.
// Nach einem Update siehst du die neue Version beim übernächsten Öffnen.
// Für ein sofortiges, sauberes Update: VERSION erhöhen.
//
// Sicherheit:
//  - Im Cache liegen ausschließlich die App-Dateien aus ASSETS – nie Gesundheitsdaten (die liegen nur in IndexedDB).
//  - Nur eigene Adresse, nur GET, nur vollständige Antworten (Status 200, Typ "basic", keine Weiterleitung).
//  - Alte Caches werden beim Aktivieren gelöscht; die Datenbank wird vom Service Worker nie angefasst.

const VERSION = 'v23';
const CACHE = `comeback-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './theme.js',
  './app.css',
  './app.js',
  './db.js',
  './crypto.js',
  './vault.js',
  './validate.js',
  './wipe.js',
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
  './garminlink.js',
  './calendar.js',
  './plan.js',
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
const ALLOWED = new Set(ASSETS.map((a) => new URL(a, self.location).pathname));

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

const cacheable = (res) => res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const isNav = req.mode === 'navigate';
  // Alles außerhalb der App-Dateien (z. B. tests.html, README) normal aus dem Netz – nicht zwischenspeichern
  if (!ALLOWED.has(url.pathname)) return;
  const key = isNav ? './index.html' : req;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(key, { ignoreSearch: true });
      // Seitenaufrufe (mode "navigate") dürfen nicht mit Optionen neu gebaut werden → über die URL laden
      const network = fetch(isNav ? new URL('./index.html', self.location).href : req, { cache: 'no-cache' })
        .then((res) => { if (cacheable(res)) cache.put(key, res.clone()); return res; })
        .catch(() => null);
      if (cached) { e.waitUntil(network); return cached; }
      const res = await network;
      return res || Response.error();
    }),
  );
});
