// Bump the version when the SHELL list changes.
const PREFIX = 'victoria-';
const CACHE = `${PREFIX}v3`;
const SHELL = [
  './',
  'css/style.css',
  'fonts/abril-latin-ext.woff2',
  'fonts/abril-latin.woff2',
  'fonts/oldstandard-bold-latin-ext.woff2',
  'fonts/oldstandard-bold-latin.woff2',
  'fonts/oldstandard-italic-latin-ext.woff2',
  'fonts/oldstandard-italic-latin.woff2',
  'fonts/oldstandard-latin-ext.woff2',
  'fonts/oldstandard-latin.woff2',
  'img/card.svg',
  'img/divider.svg',
  'img/frame.svg',
  'img/wallpaper.svg',
  'js/app.js',
  'js/payment-iyzico.js',
  'js/payment-sim.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'data/apps.json',
  'data/experiments.json',
  'data/journal.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  // github.io projects share one origin, so only remove this app's caches.
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.status === 200) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true })
      ?? (request.mode === 'navigate' ? await cache.match('./') : undefined);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Downloads and payment calls are cross-origin or non-GET: never intercepted or cached.
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  // Local payment server responses must always be live.
  if (/^(api|payment)\//.test(request.url.slice(self.registration.scope.length))) return;
  event.respondWith(networkFirst(request));
});
