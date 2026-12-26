import { maintenanceHtml, notFoundHtml, serverErrorHtml } from "../routes/pages/system-pages.js";
import { jsonNoStore, secureHeaders, withScriptNonce } from "./http.js";

const MACHINE_PREFIXES = [
  "/api/",
  "/v1/",
  "/admin/",
  "/mcp",
  "/oauth/token",
  "/oauth/register",
  "/.well-known/",
  "/agent-desk/",
  "/indexnow/",
  "/badge/",
  "/fixture/",
  "/__e2e/"
];
const MACHINE_PATHS = new Set(["/ask", "/a2a"]);

const FILE_PATH = /\/[^/]*\.(?!html?$)[a-z0-9]+$/i;

/** @param {string} pathname */
export function isMachinePath(pathname) {
  return MACHINE_PATHS.has(pathname) || MACHINE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function acceptQuality(/** @type {string} */ accept, /** @type {string[]} */ types) {
  let best = 0;
  for (const part of accept.split(",")) {
    const [range, ...params] = part.trim().toLowerCase().split(";");
    if (!types.includes(range.trim())) continue;
    const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
    const value = q ? Number(q.slice(2)) : 1;
    if (Number.isFinite(value)) best = Math.max(best, value);
  }
  return best;
}

export function isPageRequest(/** @type {Request} */ request) {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const { pathname } = new URL(request.url);
  if (isMachinePath(pathname) || FILE_PATH.test(pathname)) return false;
  const accept = request.headers.get("accept") || "";
  const html = acceptQuality(accept, ["text/html", "application/xhtml+xml"]);
  return html > 0 && html >= acceptQuality(accept, ["application/json"]);
}

/** @param {Request} request */
export function wantsJsonNotFound(request) {
  const accept = request.headers.get("accept") || "";
  return acceptQuality(accept, ["application/json"]) > 0 && !isPageRequest(request);
}

/** @description A short random reference a customer can quote, for errors that have no request to name them. */
export function newReference() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function requestReference(/** @type {Request} */ request) {
  const ray = (request.headers.get("cf-ray") || "").trim();
  if (/^[A-Za-z0-9-]{8,64}$/.test(ray)) return ray;
  return newReference();
}

/** @param {Request} request @param {{ error: string, code: string }} body @param {number} status @param {string} [reference] */
export function jsonErrorResponse(request, body, status, reference = requestReference(request)) {
  const response = jsonNoStore({ ...body, reference }, status);
  response.headers.set("x-request-id", reference);
  return response;
}

export const MALFORMED_URL_MESSAGE = "This URL is malformed. Check the address and try again.";

/** @param {Request} request */
export function malformedUrlResponse(request) {
  const pageAddress = ["GET", "HEAD"].includes(request.method) && !isMachinePath(new URL(request.url).pathname);
  if (pageAddress && !wantsJsonNotFound(request)) return htmlResponse(notFoundHtml(), 400);
  return jsonErrorResponse(request, { error: MALFORMED_URL_MESSAGE, code: "MALFORMED_URL" }, 400);
}

/** @param {Request} request */
function retryHref(request) {
  const url = new URL(request.url);
  return `${url.pathname}${url.search}`;
}

/** @param {string} html @param {number} status @param {Record<string, string>} [extra] */
async function htmlResponse(html, status, extra = {}) {
  const headers = secureHeaders({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow",
    ...extra
  });
  return withScriptNonce(new Response(html, { status, headers }));
}

/** @param {Request} request @param {string} reference */
export function serverErrorPage(request, reference) {
  return htmlResponse(
    serverErrorHtml({ path: new URL(request.url).pathname, retryHref: retryHref(request), reference }),
    500,
    { "x-request-id": reference }
  );
}

const DEFAULT_RETRY_AFTER = 600;
export const MAINTENANCE_MESSAGE =
  "SEO Fix Kit is down for planned maintenance. Try again in a few minutes, or see https://seofixkit.com/status.";

const MAINTENANCE_OPEN_PATHS = new Set([
  "/status",
  "/status/feed.xml",
  "/api/status",
  "/api/health",
  "/api/health/synthetic",
  "/api/health/cron",
  "/robots.txt"
]);
const STATIC_FILE = /^\/(?:(?:assets|fonts|brand|tour)\/.+|[\w.-]+\.(?:css|js|svg|png|ico|webmanifest|woff2))$/;

/** @param {{ MAINTENANCE_MODE?: string } | undefined} env */
export function maintenanceOn(env) {
  return ["true", "1", "on"].includes(
    String(env?.MAINTENANCE_MODE || "")
      .trim()
      .toLowerCase()
  );
}

/** @param {{ MAINTENANCE_RETRY_AFTER?: string } | undefined} env */
export function maintenanceRetryAfter(env) {
  const seconds = Math.round(Number(env?.MAINTENANCE_RETRY_AFTER));
  return Number.isFinite(seconds) && seconds >= 30 && seconds <= 86400 ? seconds : DEFAULT_RETRY_AFTER;
}

const OPERATOR_PATH = /^\/(?:admin\/.+|beta\/admin|api\/deep-health|api\/ops\/[\w-]+)$/;

/** @param {string} pathname */
export function openDuringMaintenance(pathname) {
  return MAINTENANCE_OPEN_PATHS.has(pathname) || STATIC_FILE.test(pathname) || OPERATOR_PATH.test(pathname);
}

/** @typedef {{ badge?: (request: Request, env: any) => Promise<Response>, widget?: (retryAfterSeconds: number) => Promise<Response> }} MaintenanceRoutes */

/** @param {Request} request @param {any} env @param {MaintenanceRoutes} [routes] the badge and widget routes, passed in by the router */
export async function maintenanceResponse(request, env, routes = {}) {
  const retryAfterSeconds = maintenanceRetryAfter(env);
  const retryAfter = String(retryAfterSeconds);
  const { pathname } = new URL(request.url);
  if (request.method === "GET" || request.method === "HEAD") {
    if (routes.badge && /^\/badge\/[a-f0-9]+\.svg$/.test(pathname)) return routes.badge(request, env);
    if (routes.widget && pathname.startsWith("/embed/")) return routes.widget(retryAfterSeconds);
  }
  if (isPageRequest(request)) {
    return htmlResponse(maintenanceHtml({ retryHref: retryHref(request), retryAfterSeconds }), 503, {
      "retry-after": retryAfter
    });
  }
  const response = jsonErrorResponse(request, { error: MAINTENANCE_MESSAGE, code: "MAINTENANCE" }, 503);
  response.headers.set("retry-after", retryAfter);
  return response;
}
