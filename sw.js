/* Thessaloniki Trip service worker: precache the whole app, then serve cache-first
   and refresh in the background (stale-while-revalidate). Same-origin GETs only. */
const VERSION = 'v10';
const CACHE = `thessaloniki-trip-${VERSION}`;
const ASSETS = [
  './',
  'index.html',
  'style.css',
  'theme.js',
  'app.js',
  'manifest.json',
  'fonts/fraunces-latin.woff2',
  'fonts/atkinson-hyperlegible-400-latin.woff2',
  'fonts/atkinson-hyperlegible-700-latin.woff2',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('thessaloniki-trip-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // Any page load (with or without ?now=… or #tab) gets the app shell.
    const shell = new URL('index.html', self.registration.scope).href;
    event.respondWith(swr(shell, event));
    return;
  }
  event.respondWith(swr(url.origin + url.pathname, event));
});

async function swr(key, event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key, { ignoreSearch: true });
  const network = fetch(key, { cache: 'no-cache' })
    .then((res) => {
      if (res && res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const res = await network;
  if (res) return res;
  const shell = await cache.match(new URL('index.html', self.registration.scope).href);
  return shell || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}
