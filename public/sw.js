self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Built files under /assets/ carry a content hash in their name and never change. Safari revalidates them on
// every reload (one round trip per file, and module imports chain), so they are served from this cache first.
const ASSET_CACHE = "sfk-assets-v1";
const ASSET_PATH = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|svg|png|webp|avif)$/;
const ASSET_LIMIT = 200;

const ASSET_MAX_AGE_MS = 30 * 86_400_000;

// Each deploy gives changed files new names, so a page never gets an old copy of a file it asks for. Files from
// old deploys are cleared out: anything fetched over 30 days ago, and the oldest beyond 200 files.
async function keepAsset(cache, request, response) {
  await cache.put(request, response);
  const keys = await cache.keys();
  const extra = new Set(keys.slice(0, Math.max(0, keys.length - ASSET_LIMIT)));
  const now = Date.now();
  await Promise.all(
    keys.map(async (key) => {
      const saved = extra.has(key) ? null : await cache.match(key);
      const fetchedAt = Date.parse(saved?.headers.get("date") || "");
      if (extra.has(key) || now - fetchedAt > ASSET_MAX_AGE_MS) await cache.delete(key);
    })
  );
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
  event.respondWith(cachedAsset(event).catch(() => networkAsset(request)));
});

// A page that moves on cancels its pending file loads. Without this worker the browser drops those quietly;
// a rejected respondWith makes Firefox log it as a failed load, so a cancelled load gets an empty answer.
async function networkAsset(request) {
  try {
    return await fetch(request);
  } catch (error) {
    if (request.signal?.aborted || error?.name === "AbortError") return new Response(null, { status: 499 });
    throw error;
  }
}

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
