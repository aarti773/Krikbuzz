const assets = __ASSETS__;
const cacheName = "krikbuzz-shell-" + "__VERSION__";
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(assets)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) => key.startsWith("krikbuzz-shell-") && key !== cacheName,
          )
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !assets.includes(url.pathname)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      if (request.mode === "navigate") {
        try {
          return await fetch(request);
        } catch {
          return (await cache.match("/")) || Response.error();
        }
      }
      return (await cache.match(url.pathname)) || fetch(request);
    })(),
  );
});

self.addEventListener("push", (event) => {
  const { body, seq } = event.data.json();
  event.waitUntil(
    self.registration.showNotification("Krikbuzz | Wicket!", {
      body,
      tag: "wicket-" + seq,
      icon: "/icon-192.png",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const tab = tabs.find(
        (t) => new URL(t.url).origin === self.location.origin,
      );
      if (tab) return tab.focus();
      return self.clients.openWindow("/");
    })(),
  );
});
