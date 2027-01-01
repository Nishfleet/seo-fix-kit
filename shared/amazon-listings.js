/** @typedef {{ marketplaceId?: unknown, itemName?: unknown, status?: unknown, asin?: unknown }} ListingSummary */
/** @typedef {{ severity?: unknown, code?: unknown, message?: unknown, enforcements?: { actions?: ({ action?: unknown } | null)[] | null } | null }} ListingIssue */
/** @description A Selling Partner API listings item; no field is guaranteed.
 * @typedef {{ sku?: unknown, summaries?: (ListingSummary | null)[] | null, attributes?: { brand?: { value?: unknown }[] | null } | null, issues?: (ListingIssue | null)[] | null }} ListingItem
 */

import { forCount } from "./for-count.js";

export const AMAZON_MARKETPLACES = {
  US: { id: "ATVPDKIKX0DER", region: "na", sellerCentral: "sellercentral.amazon.com", label: "United States" },
  CA: { id: "A2EUQ1WTGCTBG2", region: "na", sellerCentral: "sellercentral.amazon.ca", label: "Canada" },
  MX: { id: "A1AM78C64UM0Y8", region: "na", sellerCentral: "sellercentral.amazon.com.mx", label: "Mexico" },
  UK: { id: "A1F83G8C2ARO7P", region: "eu", sellerCentral: "sellercentral.amazon.co.uk", label: "United Kingdom" },
  DE: { id: "A1PA6795UKMFR9", region: "eu", sellerCentral: "sellercentral.amazon.de", label: "Germany" },
  FR: { id: "A13V1IB3VIYZZH", region: "eu", sellerCentral: "sellercentral.amazon.fr", label: "France" },
  IT: { id: "APJ6JRA9NG5V4", region: "eu", sellerCentral: "sellercentral.amazon.it", label: "Italy" },
  ES: { id: "A1RKKUPIHCS9HS", region: "eu", sellerCentral: "sellercentral.amazon.es", label: "Spain" },
  IN: { id: "A21TJRUUN4KGV", region: "eu", sellerCentral: "sellercentral.amazon.in", label: "India" },
  JP: { id: "A1VC38T7YXB528", region: "fe", sellerCentral: "sellercentral.amazon.co.jp", label: "Japan" },
  AU: { id: "A39IBJ37TRP1C6", region: "fe", sellerCentral: "sellercentral.amazon.com.au", label: "Australia" }
};

export const AMAZON_TITLE_MAX = 200;
export const AMAZON_LISTING_LIMIT = 100;
const BANNED_CHARACTERS = ["!", "$", "?", "_", "{", "}", "^", "¬", "¦"];
const PROMO_PHRASES = [
  /free shipping/i,
  /best ?seller/i,
  /hot (item|sale)/i,
  /100% (quality|satisfaction)/i,
  /limited time/i
];
const MINOR_WORDS = new Set(
  "a an and as at but by for from in into nor of on or per the to with without vs x"
    .split(" ")
    .concat(["&", "+", "-", "/"])
);

/** @param {string} [region] */
export const spApiHost = (region) =>
  `sellingpartnerapi-${["na", "eu", "fe"].includes(/** @type {string} */ (region)) ? region : "na"}.amazon.com`;

/** @param {unknown} [title] @param {unknown} [brand] */
export function amazonTitleProblems(title = "", brand = "") {
  const text = String(title || "").trim();
  const problems = [];
  if (!text) return [{ severity: "critical", title: "Missing title", detail: "The listing has no title." }];
  if (text.length > AMAZON_TITLE_MAX)
    problems.push({
      severity: "critical",
      title: "Title too long",
      detail: `${text.length} ${forCount(text.length, "character", "characters")}. Amazon allows ${AMAZON_TITLE_MAX}, spaces included, and fewer in some categories.`
    });
  const brandText = String(brand || "");
  const banned = BANNED_CHARACTERS.filter((char) => text.includes(char) && !brandText.includes(char));
  if (banned.length)
    problems.push({
      severity: "critical",
      title: "Title uses characters Amazon doesn’t allow",
      detail: `Remove ${banned.join(" ")} unless they are part of the brand name.`
    });
  const counts = new Map();
  for (const word of text.toLowerCase().split(/[\s,;:()|]+/)) {
    const clean = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!clean || MINOR_WORDS.has(clean) || /^\d+$/.test(clean)) continue;
    counts.set(clean, (counts.get(clean) || 0) + 1);
  }
  const repeated = [...counts].filter(([, count]) => count > 2).map(([word]) => word);
  if (repeated.length)
    problems.push({
      severity: "critical",
      title: "Words repeated more than twice",
      detail: `Amazon allows a word at most twice in a title: ${repeated.slice(0, 5).join(", ")}.`
    });
  const promo = PROMO_PHRASES.filter((pattern) => pattern.test(text));
  if (promo.length)
    problems.push({
      severity: "warning",
      title: "Promotional wording in the title",
      detail: "Amazon doesn’t allow sales phrases such as “free shipping” or “best seller” in titles."
    });
  if (text.length < 40)
    problems.push({
      severity: "notice",
      title: "Short title",
      detail: "Name the brand, the product type and the key detail shoppers search for (size, material or count)."
    });
  return problems;
}

/** @type {Record<string, string>} */
const ISSUE_SEVERITY = { ERROR: "critical", WARNING: "warning", INFO: "notice" };

/** @param {ListingItem} [item] @param {string} [marketplaceId] */
export function auditAmazonListing(item = {}, marketplaceId = "") {
  const summaries = (item.summaries || []).filter((entry) => !!entry);
  /** @type {ListingSummary} */
  const summary =
    summaries.find((entry) => !marketplaceId || entry.marketplaceId === marketplaceId) || summaries[0] || {};
  const title = String(summary.itemName || "");
  const findings = amazonTitleProblems(title, item.attributes?.brand?.[0]?.value || "");
  let suppressed = false;
  for (const issue of (item.issues || []).filter((entry) => !!entry).slice(0, 20)) {
    const actions = (issue.enforcements?.actions || []).map((action) => String(action?.action || ""));
    if (actions.some((action) => /SUPPRESSED/.test(action))) suppressed = true;
    findings.push({
      severity: actions.some((action) => /SUPPRESSED/.test(action))
        ? "critical"
        : ISSUE_SEVERITY[String(issue.severity)] || "notice",
      title: actions.includes("LISTING_SUPPRESSED")
        ? "Listing suppressed"
        : actions.includes("SEARCH_SUPPRESSED")
          ? "Hidden from search"
          : `Amazon reports ${String(issue.code || "an issue")}`,
      detail: String(issue.message || "").slice(0, 400)
    });
  }
  const status = Array.isArray(summary.status) ? summary.status : [];
  if (!suppressed && status.length && !status.includes("DISCOVERABLE"))
    findings.push({
      severity: "warning",
      title: "Not discoverable",
      detail: "Amazon doesn’t show this listing in search or browse right now."
    });
  return {
    sku: String(item.sku || ""),
    asin: String(summary.asin || ""),
    title,
    status,
    suppressed,
    findings
  };
}

/** @param {ReturnType<typeof auditAmazonListing>[]} [listings] */
export function summarizeAmazonListings(listings = []) {
  return {
    listings: listings.length,
    suppressed: listings.filter((listing) => listing.suppressed).length,
    titleProblems: listings.filter((listing) =>
      listing.findings.some((finding) => /Title|Words|Promotional/.test(finding.title))
    ).length,
    clean: listings.filter((listing) => !listing.findings.some((finding) => finding.severity !== "notice")).length
  };
}
