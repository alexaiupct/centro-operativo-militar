const CACHE = "c2-ejercicio-v4";
const BASE = new URL("./", self.location).pathname;
const FILES = [
  BASE,
  `${BASE}index.html`,
  `${BASE}style.css?v=4`,
  `${BASE}app.js?v=4`,
  `${BASE}manifest.json`,
  `${BASE}icon.svg`,
  `${BASE}data/ejercicio.json?v=4`,
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  event.respondWith(
    caches.match(event.request).then(cached =>
      fetch(event.request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy));
        }
        return response;
      }).catch(() => cached || caches.match(`${BASE}index.html`))
    )
  );
});
