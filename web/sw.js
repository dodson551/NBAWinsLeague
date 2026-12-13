// NBA Wins League service worker.
// - App files: network first (so a new deploy shows up right away), falling back to the saved copy offline.
// - League data isn't cached here; the app keeps its own last copy in localStorage.
// - Push: shows notifications sent by the notify Edge Function and opens the right screen on tap.
const CACHE = "league-shell-v1";
const SHELL = ["./", "index.html", "styles.css", "config.js", "manifest.webmanifest", "js/main.js",
  "icons/icon-192.png?v=2", "icons/icon.svg?v=2", "icons/apple-touch-icon.png?v=2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("message", (e) => {
  if (e.data?.type === "cache" && Array.isArray(e.data.urls)) {
    const same = e.data.urls.filter((u) => new URL(u).origin === self.location.origin);
    e.waitUntil(caches.open(CACHE).then((c) => Promise.all(same.map((u) => c.add(u).catch(() => {})))));
  }
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: req.mode === "navigate" });
      if (hit) return hit;
      if (req.mode === "navigate") { const shell = await caches.match("./") || await caches.match("index.html"); if (shell) return shell; }
      throw err;
    }
  })());
});

self.addEventListener("push", (e) => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { msg = { title: "NBA Wins League", body: e.data?.text() || "" }; }
  e.waitUntil(self.registration.showNotification(msg.title || "NBA Wins League", {
    body: msg.body || "", tag: msg.tag || undefined, renotify: !!msg.tag,
    icon: "icons/icon-192.png?v=2", badge: "icons/icon-192.png?v=2", data: { url: msg.url || "#/" }
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || "#/", self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); w.navigate ? await w.navigate(target).catch(() => w.postMessage({ type: "open", url: target })) : w.postMessage({ type: "open", url: target }); return; }
    }
    await self.clients.openWindow(target);
  })());
});
