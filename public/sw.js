const CACHE_NAME = "orion-ai-shell-v2";
const SHELL_URLS = ["/", "/offline-ai", "/manifest.json", "/orion-icon.svg", "/offline-webllm-worker.js"];
const RUNTIME_CACHE = "orion-ai-runtime-v1";
const WEBLLM_ORIGIN = "https://esm.run";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("orion-ai-") && ![CACHE_NAME, RUNTIME_CACHE].includes(key)).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET") return;

  if (url.origin === WEBLLM_ORIGIN) {
    event.respondWith(caches.open(RUNTIME_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type !== "opaque") await cache.put(request, response.clone());
      return response;
    }));
    return;
  }

  // DHARM owns a separate /dharm/ worker and cache namespace. The root ORION worker must never cache or intercept those routes.\n  if (url.pathname === "/dharm" || url.pathname.startsWith("/dharm/")) return;\n  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => { if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone())); return response; }).catch(async () => (await caches.match(request)) || (await caches.match("/"))));
    return;
  }
  if (SHELL_URLS.includes(url.pathname)) event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
});
