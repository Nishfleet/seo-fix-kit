import { sha256Hex } from "./security.js";

export const RECENT_CHECK_SECONDS = 15 * 60;

const defaultStore = () => globalThis.caches?.default || null;

async function recentKey(url, teaser) {
  return `https://recent-checks.cache.invalid/${await sha256Hex(`${teaser ? "teaser" : "full"}:${url}`)}`;
}

export async function recentCheck(url, teaser, { store = defaultStore(), now = Date.now() } = {}) {
  if (!store) return null;
  const hit = await store.match(await recentKey(url, teaser)).catch(() => null);
  const payload = hit ? await hit.json().catch(() => null) : null;
  const age = now - Date.parse(payload?.scannedAt || "");
  if (!payload?.ok || !(age >= 0 && age < RECENT_CHECK_SECONDS * 1000)) return null;
  return { ...payload, cached: true };
}

export async function rememberCheck(url, teaser, payload, { store = defaultStore() } = {}) {
  if (!store || !payload?.ok || !payload.scannedAt) return;
  const response = new Response(JSON.stringify(payload), {
    headers: { "content-type": "application/json", "cache-control": `max-age=${RECENT_CHECK_SECONDS}` }
  });
  await store.put(await recentKey(url, teaser), response).catch(() => null);
}
