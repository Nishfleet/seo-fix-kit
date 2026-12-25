import { parseCookie } from "cookie";

/** @param {Request} request
 * @param {string} name
 * @returns {string}
 */
const cookieValue = (request, name) => parseCookie(request.headers.get("cookie") || "")[name] || "";

/** @param {unknown} value
 * @param {number} [status]
 * @returns {Response}
 */
const json = (value, status = 200) =>
  new Response(JSON.stringify(value, null, 2), {
    status,
    headers: secureHeaders({ "content-type": "application/json; charset=utf-8" })
  });

/** @param {unknown} value
 * @param {number} [status]
 * @returns {Response}
 */
const jsonNoStore = (value, status = 200) =>
  new Response(JSON.stringify(value, null, 2), {
    status,
    headers: secureHeaders({
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      "x-robots-tag": "noindex, nofollow"
    })
  });

/** @param {Response} response
 * @returns {Response}
 */
function withPrivateHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store");
  headers.set("x-robots-tag", "noindex, nofollow");
  return withSecurityHeaders(
    new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  );
}

/** @param {Response} response
 * @returns {Response}
 */
function withSecurityHeaders(response) {
  const headers = secureHeaders(response.headers);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** @param {HeadersInit} [input]
 * @returns {Headers}
 */
function secureHeaders(input = {}) {
  const headers = new Headers(input);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
  headers.set("x-frame-options", "DENY");
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains; preload");
  if ((headers.get("content-type") || "").includes("text/html")) {
    headers.set("cross-origin-opener-policy", "same-origin");
    headers.set(
      "content-security-policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https:",
        "connect-src 'self' https://cloudflareinsights.com",
        "form-action 'self' https://live.dodopayments.com https://test.dodopayments.com https://cal.com https://calendly.com",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'"
      ].join("; ")
    );
  }
  return headers;
}

// upstream: OWASP ASVS 5.0 V3.4.3 - inline scripts run only with this response's nonce, and plugins never load.
/** @param {string} policy
 * @param {string} nonce
 * @returns {string}
 */
function nonceContentSecurityPolicy(policy, nonce) {
  const directives = policy
    .split(";")
    .map((/** @type {string} */ part) => part.trim())
    .filter(Boolean)
    .map((/** @type {string} */ directive) =>
      /^script-src\s/i.test(directive) ? directive.replace(/\s'unsafe-inline'/g, ` 'nonce-${nonce}'`) : directive
    );
  if (!directives.some((/** @type {string} */ directive) => /^object-src\s/i.test(directive)))
    directives.push("object-src 'none'");
  return directives.join("; ");
}

export const SCRIPT_NONCE_PLACEHOLDER = 'nonce="__SFK_NONCE__"';

/** @param {Response} response
 * @returns {Promise<Response>}
 */
async function withScriptNonce(response) {
  const policy = response.headers.get("content-security-policy") || "";
  if (!policy || response.status === 204 || response.status === 304) return response;
  if (/'(nonce|sha256|sha384|sha512)-/.test(policy)) return response;
  if (!(response.headers.get("content-type") || "").includes("text/html")) return response;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const nonce = btoa(String.fromCharCode(...bytes));
  const headers = new Headers(response.headers);
  headers.set("content-security-policy", nonceContentSecurityPolicy(policy, nonce));
  headers.delete("content-length");
  const html = response.body ? (await response.text()).replaceAll(SCRIPT_NONCE_PLACEHOLDER, `nonce="${nonce}"`) : null;
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}

export {
  cookieValue,
  json,
  jsonNoStore,
  nonceContentSecurityPolicy,
  secureHeaders,
  withPrivateHeaders,
  withScriptNonce,
  withSecurityHeaders
};
