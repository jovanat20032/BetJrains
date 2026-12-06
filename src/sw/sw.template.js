/* BetJrains service worker (offline play). Generated into dist/sw.js by the `betjrains-sw` plugin in
 * vite.config.ts: __VERSION__ is a hash of every built file and __PRECACHE__ lists them, so each deploy
 * gets a new worker and a fresh cache. Not used in `npm run dev`.
 *
 * - Navigations (index.html for every route): network first (4 s timeout), cached copy when offline.
 * - Same-origin build files in the precache list: cache first (the cache belongs to this exact build).
 * - Other /assets/ requests (loader fallbacks that do not exist): network; offline -> 404 like online.
 * - Everything else (Supabase API, Realtime, other origins): never touched, always network.
 */
const VERSION = '__VERSION__';
const CACHE = `betjrains-${VERSION}`;
const PRECACHE = __PRECACHE__;
const NAV_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith('betjrains-') && key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

function networkWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(request).then(
      (response) => {
        clearTimeout(timer);
        resolve(response);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function handleNavigation(request) {
  try {
    const response = await networkWithTimeout(request, NAV_TIMEOUT_MS);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      await cache.put('/index.html', response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match('/index.html', { cacheName: CACHE, ignoreVary: true });
    return cached ?? Response.error();
  }
}

async function handleAsset(request) {
  const cached = await caches.match(request, { cacheName: CACHE, ignoreSearch: true, ignoreVary: true });
  if (cached) return cached;
  try {
    return await fetch(request);
  } catch {
    return new Response('', { status: 404, statusText: 'Offline' });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(handleAsset(request));
  }
});
