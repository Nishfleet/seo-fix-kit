import { aiPausedResponse, isAiBudgetError } from "./ai-spend-guard.js";
import { secureHeaders, withSecurityHeaders } from "./http.js";

export const CANONICAL_HOST = "seofixkit.com";
export const CANONICAL_ORIGIN = `https://${CANONICAL_HOST}`;
export const API_PREFIXES = ["/api/", "/v1/", "/admin/"];
export const LLMS_LINK = '</llms.txt>; rel="describedby"; type="text/plain"';
export const MARKETING_HTML_CACHE = "private, max-age=60, stale-while-revalidate=86400";

export function executionContext(c) {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

export function route(handler) {
  return async (c) => {
    try {
      return await handler(c.req.raw, c.env, executionContext(c));
    } catch (error) {
      if (isAiBudgetError(error)) return aiPausedResponse();
      throw error;
    }
  };
}

export const paramRoute = (handler) => (c) => handler(c.req.raw, c.env, c.req.param(), executionContext(c));

export const badgeRoute = (handler) => (c) =>
  handler(c.req.raw, c.env, c.req.param(), originOf(c), executionContext(c));

export function lazy(load, name) {
  return async (...args) => (await load())[name](...args);
}

export function originOf(c) {
  const url = new URL(c.req.url);
  const hostname = url.hostname.toLowerCase();
  return hostname === CANONICAL_HOST || hostname === `www.${CANONICAL_HOST}` ? CANONICAL_ORIGIN : url.origin;
}

export function textResponse(body, contentType, extraHeaders = {}) {
  const html = contentType.startsWith("text/html");
  const defaults = html ? { link: LLMS_LINK, "cache-control": MARKETING_HTML_CACHE } : {};
  return new Response(body, { headers: secureHeaders({ "content-type": contentType, ...defaults, ...extraHeaders }) });
}

export function htmlPage(render) {
  return (c) => textResponse(render(originOf(c)), "text/html; charset=utf-8");
}

const IMMUTABLE_ASSET = /^\/assets\//;
const LONG_LIVED_ASSET = /^\/fonts\/|\.(?:png|webp|jpe?g|svg|ico|avif|woff2)$/;
const SHORT_LIVED_ASSET = /\.(?:css|js|txt|xml|json|webmanifest)$/;

export function withAssetHeaders(response, pathname) {
  const headers = new Headers(response.headers);
  if (response.ok || response.status === 304) {
    if (IMMUTABLE_ASSET.test(pathname)) headers.set("cache-control", "public, max-age=31536000, immutable");
    else if (LONG_LIVED_ASSET.test(pathname))
      headers.set("cache-control", "public, max-age=2592000, stale-while-revalidate=86400");
    else if (SHORT_LIVED_ASSET.test(pathname))
      headers.set("cache-control", "public, max-age=3600, stale-while-revalidate=86400");
  }
  const type = headers.get("content-type") || "";
  if (type.startsWith("text/html") && !(headers.get("link") || "").includes("/llms.txt"))
    headers.set("link", [headers.get("link"), LLMS_LINK].filter(Boolean).join(", "));
  if (/^text\/(html|css|plain)|javascript/.test(type) && !/charset/i.test(type)) {
    headers.set("content-type", `${type}; charset=utf-8`);
  }
  return withSecurityHeaders(
    new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  );
}
