// OpenApply dashboard service worker. Caches the app shell so the dashboard installs to the home screen and
// opens offline. Live data (/api/*, /files/*) is never cached: the phone must always see the server's own
// answer. Push notifications are not handled here — the standalone solver app (ui/solve/) owns them.

const CACHE = "openapply-v1";
const SHELL = ["/", "/index.html", "/app.js", "/app.css", "/demo-data.js", "/favicon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/files/")) return; // live data: straight from the server
  // network-first, so a local update is picked up at once; the cache is the offline fallback
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok && /\.(js|css|svg|webmanifest|html)$/.test(url.pathname)) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match("/")).then((r) => r || Response.error())),
  );
});
