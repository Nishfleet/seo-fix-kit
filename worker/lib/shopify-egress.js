import { safeFetch } from "../../shared/url-safety.js";
export const SHOPIFY_EGRESS_REGION = "enam";
export const SHOPIFY_HOST = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
const TIMEOUT_MS = 20_000;
/** @type {DurableObjectNamespace | null} */
let namespace = null;

export function useShopifyEgress(/** @type {Env} */ env) {
  namespace = env?.SHOPIFY_EGRESS || null;
}

function directFetch(/** @type {string} */ url, /** @type {RequestInit} */ init) {
  return safeFetch(url, { ...init, redirect: "manual", signal: init.signal || AbortSignal.timeout(TIMEOUT_MS) });
}

export function shopifyEgressFetch(/** @type {string} */ url, /** @type {RequestInit} */ init = {}) {
  const host = new URL(url).hostname;
  if (!SHOPIFY_HOST.test(host)) return Promise.reject(new Error(`Refusing to call ${host}.`));
  if (!namespace) return directFetch(url, init);
  const { signal, ...rest } = init;
  const stub = namespace.get(namespace.idFromName(host), { locationHint: SHOPIFY_EGRESS_REGION });
  const pending = stub.fetch(url, { ...rest, redirect: "manual" });
  if (!signal) return pending;
  return Promise.race([
    pending,
    new Promise((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    })
  ]);
}

export async function relayShopifyRequest(/** @type {Request} */ request) {
  if (!SHOPIFY_HOST.test(new URL(request.url).hostname)) return new Response("Refused", { status: 403 });
  return directFetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer()
  });
}
