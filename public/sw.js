self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Built files under /assets/ carry a content hash in their name and never change. Safari revalidates them on
// every reload (one round trip per file, and module imports chain), so they are served from this cache first.
const ASSET_CACHE = "sfk-assets-v1";
const ASSET_PATH = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|svg|png|webp|avif)$/;
const ASSET_LIMIT = 200;

async function keepAsset(cache, request, response) {
  await cache.put(request, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - ASSET_LIMIT)).map((key) => cache.delete(key)));
}

async function cachedAsset(event) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.ok && response.type === "basic") event.waitUntil(keepAsset(cache, event.request, response.clone()));
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !ASSET_PATH.test(url.pathname)) return;
  event.respondWith(cachedAsset(event).catch(() => fetch(request)));
});

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { title: "SEO Fix Kit", body: event.data ? event.data.text() : "" };
  }
  const url = new URL(message.url || "/beta", self.location.origin);
  const target = url.origin === self.location.origin ? url.href : `${self.location.origin}/beta`;
  event.waitUntil(
    self.registration.showNotification(message.title || "SEO Fix Kit", {
      body: message.body || "",
      tag: message.tag || undefined,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: target }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || `${self.location.origin}/beta`;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url.startsWith(self.location.origin));
      if (open) return open.focus().then((client) => client.navigate(url));
      return self.clients.openWindow(url);
    })
  );
});
