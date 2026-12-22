const CACHE_NAME = "dharm-ai-shell-v1";
const SHELL_URLS = ["/manifest.json", "/dharm-icon.svg"];

async function cachePublicHome() {
  const response = await fetch("/dharm/", { credentials: "same-origin" });
  const cacheControl = response.headers.get("cache-control") || "";
  if (
    response.ok &&
    !/private|no-store|no-cache/i.test(cacheControl) &&
    response.headers.get("set-cookie") === null
  ) {
    await (await caches.open(CACHE_NAME)).put("/dharm/", response);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => cachePublicHome().catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return;

  const isShellAsset = SHELL_URLS.includes(url.pathname);
  const isDharmHomeNavigation = request.mode === "navigate" && url.pathname === "/dharm/";
  if (!isShellAsset && !isDharmHomeNavigation) return;

  if (isDharmHomeNavigation) {
    event.respondWith(
      fetch(request).then(async (response) => {
        const cacheControl = response.headers.get("cache-control") || "";
        const safeToCache = response.ok &&
          !/private|no-store|no-cache/i.test(cacheControl) &&
          response.headers.get("set-cookie") === null;
        if (safeToCache) {
          await (await caches.open(CACHE_NAME)).put(request, response.clone());
        }
        return response;
      }).catch(async () => (await caches.match(request)) || (await caches.match("/dharm/"))),
    );
    return;
  }

  event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
});
