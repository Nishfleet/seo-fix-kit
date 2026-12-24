import { json } from "./http.js";

/** @description Browser-only form endpoints that answer the site's own pages and server-side callers, never another site's page. */
const SAME_SITE_FORM_PATHS = new Set([
  "/api/access/request",
  "/api/access/track",
  "/api/public-check",
  "/api/support/messages",
  "/api/tools/live",
  "/api/waitlist"
]);

const OWN_ORIGINS = new Set(["https://seofixkit.com", "https://www.seofixkit.com"]);

/** @param {string | undefined} value
 * @returns {string}
 */
const originOf = (value) => {
  try {
    return value ? new URL(value).origin : "";
  } catch {
    return "";
  }
};

/** @param {string} contentType
 * @returns {boolean}
 */
const isJsonContentType = (contentType) => contentType.split(";")[0].trim().toLowerCase() === "application/json";

/** @param {Request} request
 * @param {{ SEOFIXKIT_APP_ORIGIN?: string }} [env]
 * @returns {Response | null}
 */
function crossSiteRefusal(request, env = {}) {
  const fetchSite = (request.headers.get("sec-fetch-site") || "").toLowerCase();
  const origin = request.headers.get("origin");
  const allowed = new Set(
    [...OWN_ORIGINS, new URL(request.url).origin, originOf(env.SEOFIXKIT_APP_ORIGIN)].filter(Boolean)
  );
  if (fetchSite === "cross-site" || (origin !== null && !allowed.has(origin))) {
    return json({ error: "This form only accepts requests from SEO Fix Kit's own pages.", code: "CROSS_SITE" }, 403);
  }
  return null;
}

/** @param {Request} request
 * @param {{ SEOFIXKIT_APP_ORIGIN?: string }} [env]
 * @returns {Response | null}
 */
function sameSiteFormRefusal(request, env = {}) {
  if (request.method !== "POST" || !SAME_SITE_FORM_PATHS.has(new URL(request.url).pathname)) return null;
  const refused = crossSiteRefusal(request, env);
  if (refused) return refused;
  if (!isJsonContentType(request.headers.get("content-type") || "")) {
    return json({ error: "Send the request body as JSON (content-type: application/json).", code: "JSON_ONLY" }, 415);
  }
  return null;
}

export { SAME_SITE_FORM_PATHS, crossSiteRefusal, sameSiteFormRefusal };
