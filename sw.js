// Offline support: precache the app shell, fetch fresh when online, fall back to the cache
// offline. GitHub's API is another origin and is never cached here.
// Bump VERSION whenever any file below changes.
const VERSION = 'v24';
const CACHE = `memex-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './styles.css',
  './app.js',
  './i18n.js',
  './languages/en.js',
  './languages/fr.js',
  './languages/es.js',
  './languages/de.js',
  './embed.html',
  './embed.js',
  './features.js',
  './store.js',
  './extension.js',
  './demo.js',
  './shared/lib.js',
  './shared/github.js',
  './shared/share.js',
  './shared/sites.js',
  './shared/summarize.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('memex-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Network first, so a new version shows up on the very next load.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(request, { cache: 'no-cache' });
      if (fresh.ok) event.waitUntil(cache.put(request, fresh.clone()));
      return fresh;
    } catch {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === 'navigate') return (await cache.match('./index.html')) ?? Response.error();
      return Response.error();
    }
  })());
});
