// The app shell is cached on install so the first visit already works offline; it stays
// network-first, so updates still arrive. Artwork and recordings are cached the first time they
// are used: scrolling back is instant and they work offline.
const SHELL = 'adams-pokedex-shell-v7';
const MEDIA = 'adams-pokedex-media-v1';

self.addEventListener('install', e => e.waitUntil(
  caches.open(SHELL).then(c => c.addAll(['./', 'data.js', 'manifest.webmanifest', 'icon.svg', 'apple-touch-icon.png',
    'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'icon-monochrome-512.png'])).then(() => self.skipWaiting())
));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('adams-pokedex-') && k !== SHELL && k !== MEDIA).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

function store(e, cacheName, req, res) {
  if (res.ok) {
    const copy = res.clone();  // clone before the page starts reading the body
    e.waitUntil(caches.open(cacheName).then(c => c.put(req, copy)).catch(() => {}));
  }
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'raw.githubusercontent.com' || url.origin === location.origin && url.pathname.includes('/voice/')) {
    e.respondWith(caches.open(MEDIA).then(c => c.match(req)).then(hit => hit || fetch(req).then(res => store(e, MEDIA, req, res))));
  } else if (url.origin === location.origin) {
    const cached = () => caches.open(SHELL).then(c => c.match(req, {ignoreSearch: true})
      .then(hit => hit || (req.mode === 'navigate' ? c.match('./') : undefined)));  // e.g. index.html
    e.respondWith(fetch(req)
      .then(res => res.ok ? store(e, SHELL, req, res) : cached().then(hit => hit || res))
      .catch(() => cached()));
  }
});
