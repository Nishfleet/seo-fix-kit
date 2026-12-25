const DEFAULT_ORIGIN = "https://seofixkit.com";

const UTM_EMAIL_TAGS = new Set([
  "checkout-reminder",
  "plan-welcome",
  "launch-announcement",
  "payment-failed",
  "plan-resumed",
  "payment-recovered",
  "plan-paused",
  "pause-ending",
  "renewal-notice",
  "trial-ending",
  "api-key-expiring",
  "cancel-confirmed",
  "discount-decision",
  "plan-cancelled",
  "pro-upsell",
  "win-back",
  "inactive-nudge",
  "referral-reward",
  "roadmap-shipped",
  "weekly-tasks",
  "data-allowance",
  "first-audit-nudge",
  "feedback-ask",
  "audit-ready",
  "weekly-check",
  "report-unlocked",
  "review-low-star",
  "review-reply-rejected",
  "ai-citation-lost",
  "ai-area-dropped",
  "ai-sentiment-dropped",
  "ai-visibility-dropped",
  "rank-drop",
  "rank-alert",
  "crawlers-silent",
  "connection-broken",
  "link-lost",
  "link-gained",
  "autopilot",
  "expiry-domain",
  "expiry-cert",
  "key-page-alert",
  "traffic-drop",
  "uptime-down",
  "uptime-up",
  "content-grade-drop",
  "listing-status",
  "team-assigned",
  "team-due",
  "team-mention",
  "client-comment",
  "client-summary-review",
  "client-report-failed",
  "client-portal-decision",
  "proposal-viewed",
  "intake-received",
  "widget-lead"
]);

const UTM_EMAIL_TAG_PREFIXES = ["dunning-day-"];

const UNTAGGED_PATH = new RegExp(
  "^/(?:account|auth|api|r|rv|p|intake|portal|client-portal|client|email|unsubscribe|email-change|recover|recovery|" +
    "invite|invites|accept|join|support/csat|feedback|verify|sign-in|signin|login|magic|reset)(?:[/?#.]|$)",
  "i"
);

const SECRET_PARAM = /^(?:token|code|sig|signature|key|secret|otp|nonce|auth|hash|access_token|t)$/i;

const OPAQUE_SEGMENT = /^[A-Za-z0-9_-]{32,}$/;
const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @param {string} tag
 * @returns {string}
 */
export function utmCampaignForTag(tag) {
  const base = String(tag || "")
    .split(":")[0]
    .trim()
    .toLowerCase();
  if (!base) return "";
  if (UTM_EMAIL_TAGS.has(base) || UTM_EMAIL_TAG_PREFIXES.some((prefix) => base.startsWith(prefix))) return base;
  return "";
}

/** @param {Record<string, unknown>} env
 * @returns {Set<string>}
 */
function ownOrigins(env) {
  const origins = new Set([DEFAULT_ORIGIN, "https://www.seofixkit.com"]);
  const configured = String(env?.SEOFIXKIT_APP_ORIGIN || "").trim();
  if (configured) {
    try {
      origins.add(new URL(configured).origin);
    } catch {
      return origins;
    }
  }
  return origins;
}

/** @param {string} raw
 * @param {Set<string>} origins
 * @returns {boolean}
 */
function canTag(raw, origins) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  if (!origins.has(url.origin)) return false;
  if (UNTAGGED_PATH.test(url.pathname)) return false;
  if (url.pathname.split("/").some((segment) => OPAQUE_SEGMENT.test(segment) && !UUID_SEGMENT.test(segment)))
    return false;
  for (const key of url.searchParams.keys()) {
    if (SECRET_PARAM.test(key)) return false;
    if (/^utm_/i.test(key)) return false;
  }
  return true;
}

/** @param {string} raw
 * @param {string} campaign */
function withUtm(raw, campaign) {
  const hashAt = raw.indexOf("#");
  const base = hashAt === -1 ? raw : raw.slice(0, hashAt);
  const hash = hashAt === -1 ? "" : raw.slice(hashAt);
  const params = `utm_source=email&utm_medium=email&utm_campaign=${encodeURIComponent(campaign)}`;
  const joiner = !base.includes("?") ? "?" : /[?&]$/.test(base) ? "" : "&";
  return `${base}${joiner}${params}${hash}`;
}

/** @param {string} raw
 * @param {Set<string>} origins
 * @param {string} campaign
 */
function tagUrl(raw, origins, campaign) {
  return canTag(raw, origins) ? withUtm(raw, campaign) : raw;
}

/** @param {string} value */
const unescapeAttr = (value) =>
  value
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"');

/** @param {string} html
 * @param {Set<string>} origins
 * @param {string} campaign
 */
function tagHtml(html, origins, campaign) {
  return html.replace(/(\shref\s*=\s*)(["'])([^"']*)\2/gi, (match, lead, quote, value) => {
    const raw = unescapeAttr(value.trim());
    if (!/^https?:\/\//i.test(raw)) return match;
    const tagged = tagUrl(raw, origins, campaign);
    if (tagged === raw) return match;
    return `${lead}${quote}${tagged.replace(/&/g, "&amp;")}${quote}`;
  });
}

/** @param {string} text
 * @param {Set<string>} origins
 * @param {string} campaign
 */
function tagText(text, origins, campaign) {
  return text.replace(/https?:\/\/[^\s<>"'`]+/gi, (match) => {
    const trailing = match.match(/[.,;:!?)\]}]+$/)?.[0] || "";
    const raw = trailing ? match.slice(0, -trailing.length) : match;
    return `${tagUrl(raw, origins, campaign)}${trailing}`;
  });
}

/** @param {Record<string, unknown>} env
 * @param {{ tag?: string, html?: string, text?: string, brand?: unknown, sender?: unknown }} message
 * @returns {{ html: string, text: string }} */
export function addEmailUtmTags(env, { tag = "", html = "", text = "", brand = null, sender = null }) {
  const campaign = utmCampaignForTag(tag);
  if (!campaign || brand || sender) return { html: html || "", text: text || "" };
  const origins = ownOrigins(env);
  return {
    html: html ? tagHtml(String(html), origins, campaign) : "",
    text: text ? tagText(String(text), origins, campaign) : ""
  };
}
