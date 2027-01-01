import { DIRECTION, FIVE_STAR, GATING, INCENTIVE } from "./local-depth.js";
import { cleanText } from "./text.js";
import { sameSite } from "./google-listing-rules.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").GoogleLocation & { metadata?: { newReviewUri?: string, placeId?: string } }} ReviewLocation */
/** @typedef {ReturnType<typeof import("./local-depth.js").reviewVelocity>} ReviewTrend */

const WRITE_REVIEW = "https://search.google.com/local/writereview?placeid=";
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;
const GOOGLE_REVIEW_HOSTS = new Set(["g.page", "search.google.com", "www.google.com", "maps.google.com"]);

export const REVIEW_POLICY_RULES = Object.freeze([
  {
    id: "gating",
    patterns: GATING,
    message:
      "Ask every customer the same way. Asking only happy customers is review gating, which Google removes and the FTC fines."
  },
  {
    id: "incentive",
    patterns: INCENTIVE,
    message: "Don't offer anything for a review. Google and the FTC rule (16 CFR 465) ban paid or rewarded reviews."
  },
  {
    id: "stars",
    patterns: [FIVE_STAR, /\b(?:leave|give|write)(?: us)? an? (?:positive|good|great|glowing) review\b/i],
    message: "Ask for an honest review, not a 5-star or positive one."
  },
  {
    id: "direction",
    patterns: DIRECTION,
    message:
      "Don't tell customers what to write. Since April 2026 Google treats asking for staff names, keywords, services or places in a review as rating manipulation."
  }
]);

/** @param {{ newReviewUri?: unknown, placeId?: unknown }} [input] */
export function reviewLink({ newReviewUri = "", placeId = "" } = {}) {
  const uri = String(newReviewUri || "").trim();
  if (uri) {
    try {
      const parsed = new URL(uri);
      if (parsed.protocol === "https:" && GOOGLE_REVIEW_HOSTS.has(parsed.hostname)) return parsed.toString();
    } catch {
      return "";
    }
  }
  const id = String(placeId || "").trim();
  return PLACE_ID.test(id) ? `${WRITE_REVIEW}${encodeURIComponent(id)}` : "";
}

export const REVIEW_SITE_NAMES = Object.freeze({
  google: "Google",
  facebook: "Facebook",
  trustpilot: "Trustpilot",
  tripadvisor: "Tripadvisor"
});

/** @type {Record<string, (id: string) => string>} */
const SOURCE_TARGETS = {
  facebook: (id) => (/^\d{3,30}$/.test(id) ? `https://www.facebook.com/${id}/reviews` : ""),
  trustpilot: (domain) =>
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) ? `https://www.trustpilot.com/evaluate/${domain.toLowerCase()}` : "",
  tripadvisor: (id) => (/^\d{3,12}$/.test(id) ? `https://www.tripadvisor.com/UserReviewEdit-d${id}` : "")
};

/** @param {string} source @param {{ externalId?: unknown, url?: unknown }} [ids] */
export function sourceReviewLink(source, { externalId = "", url = "" } = {}) {
  const make = SOURCE_TARGETS[source];
  if (!make) return "";
  if (source === "trustpilot") {
    const domain = String(url || "").match(/^https:\/\/[a-z.]*trustpilot\.com\/review\/([^/?#]+)/i)?.[1] || "";
    return make(domain);
  }
  return make(String(externalId || ""));
}

/** @param {unknown} link */
export function reviewTarget(link) {
  const google = reviewLink({ newReviewUri: link });
  if (google) return google;
  let parsed;
  try {
    parsed = new URL(String(link || ""));
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:") return "";
  const path = parsed.pathname;
  const ok =
    (parsed.hostname === "www.facebook.com" && /^\/\d{3,30}\/reviews$/.test(path)) ||
    (parsed.hostname === "www.trustpilot.com" && /^\/evaluate\/[a-z0-9.-]+$/i.test(path)) ||
    (parsed.hostname === "www.tripadvisor.com" && /^\/UserReviewEdit-d\d{3,12}$/.test(path));
  return ok ? parsed.toString() : "";
}

/** @param {unknown} text @param {(string | null | undefined)[]} links @param {string} link @param {string} site */
export function retargetText(text, links, link, site) {
  let out = String(text || "");
  for (const other of links) if (other && other !== link) out = out.split(other).join(link);
  return out.replace(/\bon (?:Google|Facebook|Trustpilot|Tripadvisor)\b/g, `on ${site}`);
}

/** @param {unknown} text */
export function reviewPolicyProblems(text) {
  const value = String(text || "");
  return REVIEW_POLICY_RULES.filter((rule) => rule.patterns.some((pattern) => pattern.test(value))).map(
    ({ id, message }) => ({ id, message })
  );
}

/** @param {unknown} businessName @param {string} link @param {string} [site] */
export function reviewRequestTemplates(businessName, link, site = "Google") {
  const name = cleanText(businessName || "us", 120);
  return {
    emailSubject: `How was your visit to ${name}?`,
    emailBody: [
      "Hi {first name},",
      "",
      `Thanks for choosing ${name}. Would you take a minute to tell other people about your experience on ${site}? Every review helps, and we read them all.`,
      "",
      link,
      "",
      "Thank you,",
      name
    ].join("\n"),
    sms: `Thanks for choosing ${name}. If you have a minute, we'd value your honest review on ${site}: ${link}`,
    card: `Tell us how we did. Scan to review ${name} on ${site}.`
  };
}

const DAY_MS = 86_400_000;
const PACE_MONTHS = 3;

/** @param {number} now clock
 * @returns {{ month: string, from: number, to: number }} this month, and the three full months before it */
function paceWindow(now) {
  const date = new Date(now);
  const to = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const from = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - PACE_MONTHS, 1);
  return { month: new Date(to).toISOString().slice(0, 7), from, to };
}

/** @param {{ locations?: ReviewLocation[] | null, host?: string, trend?: ReviewTrend, now?: number }} input the owner's Business Profile locations, the site host, and local rivals' review pace
 * @description The location whose new reviews trail its benchmark the most this month, with the reason. */
export function reviewFocus({ locations = [], host = "", trend = null, now = Date.now() } = {}) {
  const mine = (locations || []).filter((location) => sameSite(location?.websiteUri, host));
  if (mine.length < 2) return null;
  const window = paceWindow(now);
  const months = (window.to - window.from) / (DAY_MS * 30.4);
  const rows = mine
    .map((location) => {
      const link = reviewLink({ newReviewUri: location?.metadata?.newReviewUri, placeId: location?.metadata?.placeId });
      const list = location?.reviews?.reviews || [];
      const recent = list.filter((review) => {
        const time = Date.parse(review?.createTime || "");
        return Number.isFinite(time) && time >= window.from && time < window.to;
      }).length;
      return {
        name: cleanText(location?.title || "Unnamed location", 120),
        link,
        total: Number(location?.reviews?.totalReviewCount) || list.length,
        perMonth: Math.round((recent / months) * 10) / 10
      };
    })
    .filter((row) => row.link);
  if (rows.length < 2) return null;
  const rival = (trend?.rivals || [])
    .filter((row) => Number.isFinite(row?.perMonth))
    .sort((a, b) => b.perMonth - a.perMonth)[0];
  const best = rows.reduce((top, row) => (row.perMonth > top.perMonth ? row : top), rows[0]);
  const benchmark = rival?.perMonth > 0 ? rival.perMonth : best.perMonth;
  const from = rival?.perMonth > 0 ? "rival" : "locations";
  const pick = rows
    .map((row) => ({ ...row, gap: Math.round((benchmark - row.perMonth) * 10) / 10 }))
    .sort((a, b) => b.gap - a.gap || a.total - b.total || a.name.localeCompare(b.name))[0];
  const against =
    from === "rival"
      ? `${cleanText(rival.name, 120)}, your fastest local rival, gets about ${benchmark}`
      : `${best.name}, your best location, gets about ${benchmark}`;
  const reason =
    pick.gap > 0
      ? `${pick.name} gained about ${pick.perMonth} new Google ${forCount(pick.perMonth, "review", "reviews")} a month over the last three full months. ${against}. It trails the most, so this month's requests go to ${pick.name}.`
      : `Every location keeps pace with ${from === "rival" ? "your fastest local rival" : "the others"}. ${pick.name} has the fewest reviews, so this month's requests go there.`;
  return {
    month: window.month,
    name: pick.name,
    link: pick.link,
    perMonth: pick.perMonth,
    benchmark,
    benchmarkFrom: from,
    reason,
    locations: rows.map(({ name, perMonth, total }) => ({ name, perMonth, total }))
  };
}

/** @param {{ listing?: ReviewLocation | null, grid?: { business?: { placeId?: string, listedName?: string } | null } | null, businessName?: string, locations?: ReviewLocation[] | null, host?: string, trend?: ReviewTrend, now?: number }} [input] */
export function reviewRequestKit({
  listing = null,
  grid = null,
  businessName = "",
  locations = [],
  host = "",
  trend = null,
  now = Date.now()
} = {}) {
  const focus = reviewFocus({ locations, host, trend, now });
  if (focus) {
    return {
      link: focus.link,
      businessName: focus.name,
      source: "business-profile",
      destination: "google",
      focus,
      templates: reviewRequestTemplates(focus.name, focus.link)
    };
  }
  const link = reviewLink({
    newReviewUri: listing?.metadata?.newReviewUri,
    placeId: listing?.metadata?.placeId || grid?.business?.placeId
  });
  if (!link) return null;
  const name = cleanText(listing?.title || grid?.business?.listedName || businessName || "", 120);
  return {
    link,
    businessName: name,
    source: listing?.metadata?.newReviewUri || listing?.metadata?.placeId ? "business-profile" : "maps",
    destination: "google",
    templates: reviewRequestTemplates(name, link)
  };
}
