import { isChallenged, looksLikeChallenge, wallVendor } from "./bot-walls.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").PageView & { videoEmbeds?: string[] }} ErrorPageFacts */

const SHORT_PAGE_WORDS = 400;

const CLOUDFLARE_ERROR_TITLE = /\|\s*Cloudflare\s*$/i;
const CLOUDFLARE_ERROR_TEXT = /^\s*(?:Error|Error code)\s*(\d{3,4})\b/i;
const CLOUDFLARE_HEADING_CODE = /\bError(?: code)?\s*(\d{3,4})\b/i;
const CLOUDFLARE_TITLE_CODE = /^(\d{3,4}):\s*(.+)$/;
const HOST_LIKE = /^[\w-]+(?:\.[\w-]+)+$/;
const RAY_ID = /\bRay ID\b/i;

const PARKED_TEXT =
  /\b(?:this domain (?:name )?(?:is|may be) for sale|buy this domain|domain is parked|parked (?:free|domain)|parked by|this domain has expired|domain (?:has )?expired|renew (?:this|your) domain)\b/i;
const DEFAULT_SERVER_TITLE =
  /^\s*(?:welcome to nginx!?|apache2 (?:ubuntu|debian) default page|test page for the (?:apache|nginx)|it works!?|index of \/|iis windows server|default web site page|site not found|domain not configured|there is no website configured at this address)\s*$/i;

/** @param {ErrorPageFacts} [facts] */
const pageText = (facts = {}) => String(facts.bodyText || facts.bodySample || facts.leadText || "").slice(0, 3000);
/** @param {string} text */
const words = (text) => text.split(/\s+/).filter(Boolean).length;

/** @param {AuditPage} [page] */
const statusOf = (page = {}) => Number(page.rendered?.status) || Number(page.status) || 0;

/** @param {ErrorPageFacts} [facts] */
const markupSample = (facts = {}) =>
  [
    `<title>${facts.title || ""}</title>`,
    pageText(facts),
    ...(facts.scripts || []).map((script) => (typeof script === "string" ? "" : script?.src || "")),
    ...(facts.videoEmbeds || [])
  ].join(" ");

const ORIGIN_UNREACHABLE = new Set(["520", "521", "522", "523", "524", "525", "526", "527", "530"]);

/** @param {Record<string, string> | undefined} headers @param {string} name */
function headerValue(headers = {}, name) {
  return String(Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1] || "");
}

/** @param {ErrorPageFacts} facts @param {AuditPage} page */
function cloudflareError(facts, page) {
  const title = String(facts.title || "");
  const heading = String(facts.h1s?.[0] || "");
  const text = pageText(facts);
  const codeMatch =
    heading.match(CLOUDFLARE_ERROR_TEXT) || text.match(CLOUDFLARE_ERROR_TEXT) || heading.match(CLOUDFLARE_HEADING_CODE);
  if (!codeMatch) return null;
  const fromCloudflare =
    CLOUDFLARE_ERROR_TITLE.test(title) ||
    (RAY_ID.test(text) && /cloudflare/i.test(text)) ||
    /^cloudflare$/i.test(headerValue(page.headers, "server"));
  if (!fromCloudflare) return null;
  const segments = title
    .replace(CLOUDFLARE_ERROR_TITLE, "")
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  const titled = segments.map((part) => part.match(CLOUDFLARE_TITLE_CODE)).find(Boolean);
  const reason = titled ? titled[2] : segments.find((part) => !HOST_LIKE.test(part)) || "";
  return { code: codeMatch[1], reason };
}

const REAL_CONTENT_WORDS = 150;
const NOT_FOUND_TEXT =
  /\b(?:404|not found|page (?:is )?missing|(?:doesn't|does not|no longer) exists?|no longer available|can't be found|cannot be found|couldn't find|could not find)\b/i;
const NOT_CONTENT_STATUS = new Set([401, 403, 407, 429]);

/** @description Whether a 4xx page still carries real content, such as a full article served with the wrong status, rather than a not-found page.
 * @param {AuditPage | null | undefined} page
 */
export function contentOnErrorStatus(page) {
  if (!page || page.isHtml === false) return false;
  const status = statusOf(page);
  if (status < 400 || status >= 500 || NOT_CONTENT_STATUS.has(status)) return false;
  const facts = page.rendered || page.static || {};
  const heading = String(facts.h1s?.[0] || "").trim();
  if (!heading || NOT_FOUND_TEXT.test(heading) || NOT_FOUND_TEXT.test(String(facts.title || ""))) return false;
  const count = Number(facts.wordCount) || words(pageText(facts));
  return count >= REAL_CONTENT_WORDS;
}

/** @description What the page really is when it is not the site: a CDN error, a bot check, an HTTP error, a parked domain or a default server page. Null for a real page.
 * @param {AuditPage | null | undefined} page
 */
export function servedErrorPage(page) {
  if (!page || page.isHtml === false) return null;
  const facts = page.rendered || page.static || {};
  const text = pageText(facts);
  const short = words(text) < SHORT_PAGE_WORDS;
  const status = statusOf(page);
  const title = String(facts.title || "").trim();

  const cdn = cloudflareError(facts, page);
  if (cdn) {
    const label = `Cloudflare error ${cdn.code}${cdn.reason ? ` (${cdn.reason})` : ""}`;
    return {
      kind: "cdn-error",
      status,
      vendor: "Cloudflare",
      code: cdn.code,
      label,
      message: ORIGIN_UNREACHABLE.has(cdn.code)
        ? `We got a ${label} page, not your site. Cloudflare is up, but it couldn't get an answer from your own server, so there is nothing to grade yet. Make sure your server is running and allows Cloudflare's IP addresses, then check again.`
        : `We got a ${label} page, not your site. Cloudflare shows this page instead of your site, so there is nothing to grade yet. Fix the error in your Cloudflare and DNS settings, then check again.`
    };
  }

  const sample = markupSample(facts);
  const [, wallVendorName = "", , wallTitle = ""] = String(page.plainWall || "").split("|");
  const sameAsWall = short && Boolean(wallTitle) && wallTitle === title.toLowerCase().slice(0, 80);
  if (
    sameAsWall ||
    (short && looksLikeChallenge(`${title} ${text}`)) ||
    (short && isChallenged({ status, headers: page.headers, body: sample }))
  ) {
    const vendor = wallVendor({ headers: page.headers, body: sample }) || wallVendorName;
    return {
      kind: "challenge",
      status,
      vendor,
      code: "",
      label: vendor ? `a ${vendor} bot check` : "a bot check",
      message: `We got ${vendor ? `a ${vendor} bot check` : "a bot check"}, not your page. Your firewall asked our browser to prove it is human, so search engines and AI tools may be stopped too. Allow verified bots in your firewall settings, then check again.`
    };
  }

  if (status >= 400 && !contentOnErrorStatus(page)) {
    return {
      kind: "http-error",
      status,
      vendor: "",
      code: String(status),
      label: `HTTP ${status}`,
      message:
        status === 404 || status === 410
          ? `That address answered with HTTP ${status} (page not found), so there is no page to check. Check the URL, or check your homepage instead.`
          : status >= 500
            ? `The site answered with HTTP ${status}, a server error, so we got an error page, not your site. Try again once the site is back up.`
            : `The site answered with HTTP ${status}, so we got an error page, not your site. If a firewall blocks checkers, allow verified bots, then check again.`
    };
  }

  if (short && (PARKED_TEXT.test(title) || PARKED_TEXT.test(text.slice(0, 300)))) {
    return {
      kind: "parked",
      status,
      vendor: "",
      code: "",
      label: "a parked domain page",
      message:
        "We got a parked domain page, not a website. The domain doesn't point at a site yet, or its registration has lapsed. Point it at your site, then check again."
    };
  }

  if (short && DEFAULT_SERVER_TITLE.test(title)) {
    return {
      kind: "server-default",
      status,
      vendor: "",
      code: "",
      label: `a default server page ("${title}")`,
      message: `We got a default server page ("${title}"), not your site. The server is up but isn't serving your site at this address yet. Check your hosting setup, then check again.`
    };
  }

  return null;
}
