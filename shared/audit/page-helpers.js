import { escapeHtml } from "../html.js";
import { DESCRIPTION_PLACEHOLDER, TITLE_PLACEHOLDER, suggestDescription, suggestTitle } from "../snippet-builders.js";
import { withoutHash } from "../url.js";
import { RESOURCE_LIMITS } from "./limits.js";

/** @typedef {import("./types").AuditPage} AuditPage */
/** @typedef {import("./types").ResourceCheck} ResourceCheck */
/** @typedef {import("./types").SnippetFacts} SnippetFacts */

/** @param {AuditPage | null | undefined} page
 * @returns {string}
 */
export function landedAddress(page) {
  if (!page) return "";
  const served = page.finalUrl || page.url || "";
  const rendered = page.rendered?.finalUrl || "";
  if (rendered && (page.clientRedirect || originOf(rendered) !== originOf(served))) return rendered;
  return served;
}

/** @param {string} url
 * @returns {string}
 */
function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

/** @param {import("./types").FetchedText} [sitemap]
 * @returns {boolean}
 */
export function sitemapLooksHtml(sitemap = {}) {
  return (
    Boolean(sitemap.ok) &&
    !/<(?:urlset|sitemapindex)\b/i.test(String(sitemap.body || "")) &&
    (/text\/html|application\/xhtml/i.test(sitemap.contentType || "") ||
      /^\s*(?:<!doctype html|<html\b)/i.test(String(sitemap.body || "").slice(0, 2000)))
  );
}

/** @param {string} url
 * @param {SnippetFacts} facts
 * @param {ResourceCheck[]} [declaredImages]
 * @returns {string}
 */
export function buildSocialSnippet(url, facts, declaredImages = []) {
  const title = escapeHtml(facts.title || suggestTitle(facts) || TITLE_PLACEHOLDER);
  const description = escapeHtml(facts.description || suggestDescription(facts) || DESCRIPTION_PLACEHOLDER);
  const origin = new URL(url).origin;
  const liveImage =
    declaredImages.find((check) => check.key === "og" && check.ok && check.url.startsWith(origin)) ||
    declaredImages.find((check) => check.key === "twitter" && check.ok && check.url.startsWith(origin));
  const image = liveImage ? liveImage.url : `${origin}/og-image.png`;
  const placeholderNote = liveImage
    ? ""
    : `<!-- The audited page had no working og:image. Create ${origin}/og-image.png (1200x630) or replace it with your real share image. -->\n`;
  return [
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`
  ]
    .join("\n")
    .replace(/^/, placeholderNote);
}

/** @param {import("./types").PageSpeedOpportunity} opportunity
 * @returns {string}
 */
export function performanceOpportunityEvidence(opportunity) {
  const savings = [];
  if (opportunity.savingsMs) savings.push(`${Math.round(opportunity.savingsMs)}ms potential savings`);
  if (opportunity.savingsBytes) savings.push(`${formatBytes(opportunity.savingsBytes)} potential transfer savings`);
  if (opportunity.displayValue) savings.push(opportunity.displayValue);
  if (opportunity.score !== null) savings.push(`audit score ${opportunity.score}/100`);
  return savings.join("; ") || opportunity.title;
}

export function isSameSiteOrigin(originA = "", originB = "") {
  if (!originA || !originB) return false;
  if (originA === originB) return true;
  try {
    /** @param {string} value */
    const host = (value) => new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    return host(originA) === host(originB);
  } catch {
    return false;
  }
}

/** @param {ResourceCheck | null | undefined} check
 * @returns {boolean}
 */
export function isThrottledResource(check) {
  return Boolean(check && check.status && [408, 425, 429, 503].includes(check.status));
}

/** @param {ResourceCheck | null | undefined} check
 * @returns {boolean}
 */
export function isSameOriginInfraFailure(check) {
  return Boolean(
    check && check.kind === "internal" && check.status && [520, 521, 522, 523, 524, 525, 526].includes(check.status)
  );
}

/** @param {ResourceCheck | null | undefined} check
 * @returns {boolean}
 */
export function isBrokenResource(check) {
  if (isThrottledResource(check)) return false;
  if (isSameOriginInfraFailure(check)) return false;
  return !check || !check.ok || !check.status || check.status >= 400;
}

/** @param {Record<string, string>} headers
 * @param {string} name
 * @returns {string}
 */
export function headerValue(headers = {}, name) {
  return headers[String(name).toLowerCase()] || "";
}

export function formatBytes(bytes = 0) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isLocalhost(hostname = "") {
  return ["localhost", "127.0.0.1", "::1"].includes(hostname) || hostname.endsWith(".local");
}

/** @param {string} value
 * @returns {string}
 */
export function crawlKey(value) {
  const href = withoutHash(value);
  return new URL(href).pathname === "/" ? href : href.replace(/\/$/, "");
}

/** @param {string} url
 * @param {string} startUrl
 * @returns {string}
 */
export function pathLabel(url, startUrl) {
  const parsed = new URL(url);
  if (parsed.pathname === "/" && (!parsed.search || crawlKey(url) === crawlKey(startUrl))) return "home";
  return parsed.pathname || "page";
}

/** @param {unknown} error
 * @returns {string}
 */
export function resourceErrorText(error) {
  if (!error) return "no response";
  return /timeout|timed out|aborted/i.test(String(error))
    ? `no response within ${RESOURCE_LIMITS.timeoutMs / 1000} s`
    : String(error);
}

export function formatResourceUrl(value = "") {
  try {
    const url = new URL(value);
    return `${url.hostname}${url.pathname}${url.search}`.replace(/\/$/, url.pathname === "/" ? "/" : "");
  } catch {
    return String(value || "unknown");
  }
}

/** @param {ResourceCheck[]} [resources]
 * @returns {string}
 */
export function formatResourceEvidence(resources = []) {
  const shown = resources.slice(0, 5).map((resource) => {
    const status = resource.status || resourceErrorText(resource.error);
    const destination =
      resource.redirected && resource.finalUrl && resource.finalUrl !== resource.url
        ? ` -> ${formatResourceUrl(resource.finalUrl)}`
        : "";
    const size = resource.contentLength ? ` (${formatBytes(resource.contentLength)})` : "";
    return `${formatResourceUrl(resource.url)} returned ${status}${destination}${size}`;
  });
  const extra = resources.length > shown.length ? `; ${resources.length - shown.length} more` : "";
  return `${shown.join("; ")}${extra}.`;
}

export function canonicalKey(value = "") {
  try {
    const url = new URL(value);
    url.hash = "";
    url.searchParams.sort?.();
    return url.href.replace(/\/$/, "");
  } catch {
    return String(value || "");
  }
}

/** @description Wraps a one-argument function so each distinct argument is computed once and every repeat call gets the stored result (or the same pending promise).
 * @template K, V
 * @param {(key: K) => V} compute
 * @returns {(key: K) => V}
 */
export function memoized(compute) {
  /** @type {Map<K, V>} */
  const results = new Map();
  return (key) => {
    if (!results.has(key)) results.set(key, compute(key));
    return /** @type {V} */ (results.get(key));
  };
}

/** @description The URL as an absolute href, or the value as text when it does not parse.
 * @param {string | URL} url
 */
export function hrefOf(url) {
  try {
    return new URL(url).href;
  } catch {
    return String(url || "");
  }
}

/** @description Whether a fetch result is an HTML page, from its content type, or from the address when the type is missing or generic.
 * @param {import("./types").FetchedText} fetchResult
 * @param {string} url
 */
export function isHtmlResponse(fetchResult, url) {
  const contentType = (fetchResult.contentType || "").toLowerCase();
  if (contentType.includes("text/html") || contentType.includes("application/xhtml+xml")) return true;
  if (
    isLikelyHtmlUrl(url) &&
    (contentType.includes("application/octet-stream") ||
      contentType.includes("binary/octet-stream") ||
      contentType.includes("text/plain"))
  ) {
    return true;
  }
  if (contentType) return false;
  return isLikelyHtmlUrl(url);
}

/** @description Whether an address looks like a page rather than a file such as an image, feed or script.
 * @param {string} value
 */
export function isLikelyHtmlUrl(value) {
  try {
    const pathname = new URL(value).pathname.toLowerCase();
    return !/\.(txt|xml|json|csv|pdf|png|jpe?g|gif|webp|svg|ico|css|js|map|zip)$/i.test(pathname);
  } catch {
    return false;
  }
}

/** @description Whether a URL is a site root with no query string.
 * @param {string | undefined} value
 */
export function isSiteHomeUrl(value) {
  try {
    const url = new URL(String(value));
    return url.pathname === "/" && !url.search;
  } catch {
    return false;
  }
}

/** @description Whether a fetched page is a working site home page.
 * @param {(import("./types").AuditPage & { robotsStopped?: boolean }) | null | undefined} page
 */
export function isSiteHomePage(page) {
  if (!page || page.isHtml === false || page.robotsStopped) return false;
  const status = Number(page.rendered?.status || page.status || 0);
  return status >= 200 && status < 300 && (isSiteHomeUrl(page.url) || isSiteHomeUrl(landedAddress(page)));
}
