// Offline support. The build fills in the version and the list of files to keep offline.
const VERSION = '__BUILD__';
const SHELL = __SHELL__;
const SHELL_CACHE = 'shell-' + VERSION;
const DATA_CACHE = 'data-v1';
const IMAGE_CACHE = 'card-images-v1';
const LIB_CACHE = 'libs-v1';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(path => cache.add(new Request(path, {cache: 'reload'})).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('shell-') && name !== SHELL_CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function networkFirst(request, cacheName, timeout = 4000) {
  const cache = await caches.open(cacheName);
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeout)),
    ]);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const hit = await cache.match(request, {ignoreSearch: false});
    if (hit) return hit;
    throw error;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(request, {ignoreSearch: true});
  const update = fetch(request).then(response => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  }).catch(() => hit);
  if (hit) { event.waitUntil(update); return hit; }
  return update;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === location.origin) {
    if (url.pathname.endsWith('/data/index.bin')) {
      // Immutable per ?v=version; drop older versions once the new one is stored.
      event.respondWith((async () => {
        const response = await cacheFirst(request, DATA_CACHE);
        const cache = await caches.open(DATA_CACHE);
        for (const key of await cache.keys()) {
          if (key.url.includes('/data/index.bin') && key.url !== request.url) cache.delete(key);
        }
        return response;
      })());
    } else if (url.pathname.includes('/data/')) {
      event.respondWith(networkFirst(request, DATA_CACHE));
    } else {
      event.respondWith(staleWhileRevalidate(event, request));
    }
  } else if (request.destination === 'image') {
    event.respondWith(cacheFirst(request, IMAGE_CACHE).catch(() => fetch(request)));
  } else if (/opencv\.js$|tesseract|traineddata/.test(url.pathname)) {
    event.respondWith(cacheFirst(request, LIB_CACHE));
  }
});
