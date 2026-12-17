// OpenApply Solver service worker. Caches just this app's shell so it installs to the home screen and opens
// instantly, and shows the push notifications the local server sends the moment a run meets a bot check.
// Live data (/api/*, /files/*) is never cached: the phone must always see the server's own answer.

const CACHE = "openapply-solve-v1";
const SHELL = ["./", "./index.html", "./solver.js", "./icon.svg", "./manifest.webmanifest", "../app.css"];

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
    }).catch(() => caches.match(req).then((r) => r || caches.match("./")).then((r) => r || Response.error())),
  );
});

self.addEventListener("push", (e) => {
  let note = { title: "OpenApply", body: "A challenge needs you.", data: {} };
  try { if (e.data) note = { ...note, ...e.data.json() }; } catch { /* a plain-text payload: keep the defaults */ }
  e.waitUntil(self.registration.showNotification(note.title, {
    body: note.body, icon: "./icon.svg", badge: "./icon.svg", data: note.data, tag: note.tag,
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = e.notification.data?.url || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    for (const c of cs) { if ("focus" in c) { c.navigate(target).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow(target);
  }));
});
