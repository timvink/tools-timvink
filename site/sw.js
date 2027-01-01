const CACHE = 'tim-tools-v1';
const offlineTools = [
  'bommen-graven', 'kikkersprong', 'knikkerbank', 'rekenrace', 'romeinse-cijfers', 'zonnekalender',
];
const assets = new Set([
  '/', '/manifest.webmanifest', '/icons/tools-192.png', '/icons/tools-512.png', '/icons/tools-maskable-512.png',
  ...offlineTools.map(name => `/${name}.html`),
  ...[...offlineTools, 'adams-pokedex', 'adhd-self-test', 'ai-race', 'altalpha', 'city-comparison',
    'compounding-growth', 'family-code', 'midnight-sky', 'planet-positions', 'precession-equinoxes',
    'rsvp-reader', 'you-are-here'].map(name => `/thumbs/${name}.webp`),
]);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...assets])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('tim-tools-') && key !== CACHE)
      .map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const path = url.pathname === '/index.html' ? '/' : url.pathname;
  if (!assets.has(path)) return;

  // Prefer live pages. Keep only the public, self-contained files above for offline use.
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && !response.redirected) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(path, copy)).catch(() => {}));
      }
      return response;
    } catch (error) {
      const cached = await caches.match(path, { cacheName: CACHE });
      if (cached) return cached;
      throw error;
    }
  })());
});
