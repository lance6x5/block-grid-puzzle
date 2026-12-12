// Family Arcade service worker (kit template). Per game, change ONLY:
//   GAME_ID        = the repo/folder name (same as arcade.config.js id)
//   CACHE_VERSION  = version.js VERSION (bump on every release so players get the update)
//   ASSETS         = every file the game needs offline (tests/kit.test.mjs checks the list)
// Everything else stays as-is. It precaches the game, serves it cache-first, and on activate
// deletes ONLY this game's old caches ("familyArcade-<id>-*"): other apps share this origin.
// Cross-origin requests (e.g. the anonymous visit counter) are never cached or intercepted.

const GAME_ID = 'block-grid-puzzle';
const CACHE_VERSION = '1.1.0';
const CACHE_PREFIX = `familyArcade-${GAME_ID}-`;
const CACHE = `${CACHE_PREFIX}v${CACHE_VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './style.base.css',
  './style.css',
  './game.js',
  './logic.js',
  './arcade.config.js',
  './version.js',
  './manifest.json',
  './shared/arcade.js',
  './shared/audio.js',
  './shared/engine.js',
  './shared/feedback.js',
  './shared/fx.js',
  './shared/input.js',
  './shared/install.css',
  './shared/install.js',
  './shared/scores.js',
  './shared/ui.js',
  './shared/visits.js',
  './icons/logo.svg',
  './icons/logo-dark.svg',
  './icons/mark.svg',
  './icons/favicon.svg',
  './icons/maskable.svg',
  './icons/silverlight-mark.svg',
  './icons/meander.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './fonts/cinzel-latin-600-normal.woff2',
  './fonts/cinzel-latin-700-normal.woff2',
  './fonts/alegreya-sans-latin-400-normal.woff2',
  './fonts/alegreya-sans-latin-500-normal.woff2',
  './fonts/alegreya-sans-latin-700-normal.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch cross-origin (visit counter)
  if (!url.pathname.startsWith(new URL('./', self.registration.scope).pathname)) return;

  if (req.mode === 'navigate') {
    // Network first for the page so updates arrive quickly; fall back to the cached page offline.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }).then((r) => r || caches.match('./')))
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
