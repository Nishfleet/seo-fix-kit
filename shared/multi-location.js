import { listingAddress, reviewSummary, sameSite } from "./google-listing-rules.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").GoogleLocation} GoogleLocation */
/** @typedef {import("./audit/types").UrlCheckResult} UrlCheckResult */

const MAX_ROWS = 200;
const MAX_EXAMPLES = 3;
const LOCATION_PATH =
  /\/(locations?|stores?|store-locator|branch(es)?|dealers?|clinics?|offices?|showrooms?|shops?|near-me)\/[^/?#]+/i;
/** @type {[string, RegExp][]} */
const LOCATOR_WIDGETS = [
  ["StoreRocket", /storerocket\.io/i],
  ["Stockist", /stockist\.co/i],
  ["Storemapper", /storemapper/i],
  ["Yext", /yext(apis|cdn)?\.(com|net)|locator\.yext/i],
  ["Bullseye", /bullseyelocations/i],
  ["Store Locator Widgets", /storelocatorwidgets/i],
  ["Closeby", /closeby\.co/i],
  ["Locally", /locally\.com/i],
  ["Destini", /destini\.co/i],
  ["WP Store Locator", /wp-store-locator|wpsl/i],
  ["Agile Store Locator", /agile-store-locator/i]
];
const LOCATOR_WORDS =
  /\b(store locator|find a (store|location|branch|dealer)|find (your|a) nearest|stores near you|locations near you)\b/i;
const GOOGLE_MAPS_JS = /maps\.googleapis\.com\/maps\/api\/js/i;

/** @param {unknown} [value] */
export function urlKey(value = "") {
  try {
    const url = new URL(String(value));
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "") || "/"}`;
  } catch {
    return "";
  }
}

/** @param {unknown} value */
const isHomepage = (value) => {
  try {
    return new URL(String(value)).pathname.replace(/\/+$/, "") === "";
  } catch {
    return false;
  }
};

/** @param {unknown} [value] */
const digits = (value = "") => String(value).replace(/\D/g, "").slice(-9);
/** @param {unknown} [value] */
const squash = (value = "") =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const TEXT_CAP = 6000;

/** @param {AuditPage} page */
function pageText(page) {
  const links = [...(page.static?.links || []), ...(page.rendered?.links || [])].map((link) => link.href || "");
  return `${page.rendered?.bodyText || ""} ${page.static?.bodyText || ""} ${links.join(" ")}`;
}

/** @param {AuditPage} page */
const truncated = (page) =>
  (page.rendered?.bodyText || "").length >= TEXT_CAP || (page.static?.bodyText || "").length >= TEXT_CAP;

/** @param {boolean} found @param {AuditPage} page */
const seen = (found, page) => (found ? true : truncated(page) ? null : false);

/** @template {GoogleLocation} L @param {L[] | null} [locations] @param {string} [host] @returns {L[]} */
export function siteLocations(locations = [], host = "") {
  return (locations || []).filter((location) => sameSite(location.websiteUri, host));
}

/** @param {GoogleLocation} location @param {Map<string, AuditPage>} pagesByKey @param {Map<string, UrlCheckResult>} probes @param {number} now */
function locationRow(location, pagesByKey, probes, now) {
  const url = String(location.websiteUri || "");
  const page = pagesByKey.get(urlKey(url)) || null;
  const text = page ? pageText(page) : "";
  const phone = String(location.phoneNumbers?.primaryPhone || "");
  const street = squash(location.storefrontAddress?.addressLines?.[0] || "")
    .split(" ")
    .slice(0, 2)
    .join(" ");
  const summary = reviewSummary(location.reviews, now);
  const probe = page ? null : probes.get(urlKey(url)) || null;
  const status = Number((page || probe)?.status || 0);
  const state =
    page || probe
      ? status >= 400 ||
        /** @type {{ ok?: boolean }} a crawled page has no ok flag, so it reads undefined */ (page || probe).ok ===
          false
        ? "broken"
        : "ok"
      : "not crawled";
  return {
    name: String(location.title || "Unnamed location"),
    address: listingAddress(location),
    phone,
    url,
    mapsUrl: String(location.metadata?.mapsUri || ""),
    landing: isHomepage(url) ? "homepage" : "page",
    page: state,
    status: status || null,
    phoneOnPage: page && digits(phone) ? seen(text.replace(/\D/g, "").includes(digits(phone)), page) : null,
    addressOnPage: page && street ? seen(squash(text).includes(street), page) : null,
    rating: summary?.average || null,
    reviews: summary?.total ?? null,
    unanswered: summary?.unanswered ?? null
  };
}

/** @typedef {ReturnType<typeof locationRow>} LocationRow */

/** @param {LocationRow[]} rows */
function names(rows) {
  const shown = rows.slice(0, MAX_EXAMPLES).map((row) => row.name);
  return rows.length > MAX_EXAMPLES ? `${shown.join(", ")} and ${rows.length - MAX_EXAMPLES} more` : shown.join(", ");
}

/** @param {LocationRow[]} rows */
function locationFindings(rows) {
  const findings = [];
  const total = rows.length;
  const homepage = rows.filter((row) => row.landing === "homepage");
  if (homepage.length && homepage.length < total) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: `${homepage.length} of your ${total} Google ${forCount(total, "listing", "listings")} ${forCount(homepage.length, "links", "link")} to your homepage`,
      why: "When each listing links to its own location page, Google can match the listing to a page about that place, and people land on the right address, hours and phone number.",
      evidence: `Homepage links: ${names(homepage)}.`,
      fix: "Give each location its own page with its name, address, phone, hours and map, and set that page as the listing's website in Business Profile.",
      acceptance: "Every listing links to its own location page.",
      source: "https://support.google.com/business/answer/3038177",
      workType: "listing",
      effort: homepage.length > 10 ? "1 day" : "1 hour"
    });
  } else if (homepage.length === total && total > 1) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: `All ${total} of your Google listings link to your homepage`,
      why: "Location pages let each listing rank for its own area, and send people straight to the address, hours and phone they need.",
      evidence: `Listings: ${names(homepage)}.`,
      fix: "Publish one page per location and set it as that listing's website in Business Profile.",
      acceptance: "Every listing links to its own location page.",
      source: "https://support.google.com/business/answer/3038177",
      workType: "listing",
      effort: "1 day"
    });
  }
  const broken = rows.filter((row) => row.page === "broken");
  if (broken.length) {
    findings.push({
      type: "issue",
      severity: "critical",
      title: `${broken.length} Google ${broken.length === 1 ? "listing links" : "listings link"} to a broken page`,
      why: "People who tap Website on these listings land on an error, and Google sees a listing whose site doesn't work.",
      evidence: broken
        .slice(0, MAX_EXAMPLES)
        .map((row) => `${row.name}: ${row.url} (HTTP ${row.status || "error"})`)
        .join("; "),
      fix: "Point each listing at a working location page, or redirect the old URL to it.",
      acceptance: "Every listing's website loads with HTTP 200.",
      source: "https://support.google.com/business/answer/3038177",
      workType: "listing",
      effort: "15 min"
    });
  }
  const mismatch = rows.filter(
    (row) => row.landing === "page" && row.page === "ok" && (row.phoneOnPage === false || row.addressOnPage === false)
  );
  if (mismatch.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: `${mismatch.length} location ${mismatch.length === 1 ? "page doesn't" : "pages don't"} match ${mismatch.length === 1 ? "its" : "their"} Google listing`,
      why: "Google trusts a listing more when its landing page shows the same name, address and phone. A different number or a missing address weakens that match and confuses customers.",
      evidence: mismatch
        .slice(0, MAX_EXAMPLES)
        .map(
          (row) =>
            `${row.name}: ${[row.phoneOnPage === false ? `phone ${row.phone} not on the page` : "", row.addressOnPage === false ? "street address not on the page" : ""].filter(Boolean).join(", ")}`
        )
        .join("; "),
      fix: "Show the listing's exact address and phone number as text on each location page, and update whichever one is out of date.",
      acceptance: "Each location page shows the same address and phone as its listing.",
      source: "https://developers.google.com/search/docs/appearance/structured-data/local-business",
      workType: "content",
      effort: mismatch.length > 10 ? "1 day" : "1 hour"
    });
  }
  const weak = rows.filter(
    (row) => (row.unanswered || 0) >= 3 || (Number(row.reviews) >= 5 && row.rating && row.rating < 4)
  );
  if (weak.length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `${weak.length} ${weak.length === 1 ? "location needs" : "locations need"} review attention`,
      why: "Each location is judged on its own rating and replies in Maps, so one neglected branch can lose customers the others win.",
      evidence: weak
        .slice(0, MAX_EXAMPLES)
        .map(
          (row) =>
            `${row.name}: ${row.rating ?? "?"} ${forCount(row.rating, "star", "stars")}, ${row.unanswered ?? 0} without a reply`
        )
        .join("; "),
      fix: "Reply to every review at these locations, lowest ratings first, and ask recent customers there for a review.",
      acceptance: "Every location has its recent reviews answered and a rating of 4.0 or more.",
      source: "https://support.google.com/business/answer/3474050",
      workType: "listing",
      effort: "ongoing"
    });
  }
  return findings;
}

/** @param {{ locations?: GoogleLocation[] | null, host?: string, pages?: AuditPage[], probes?: Map<string, UrlCheckResult>, now?: number }} [input] */
export function multiLocationAudit({
  locations = [],
  host = "",
  pages = [],
  probes = new Map(),
  now = Date.now()
} = {}) {
  const mine = siteLocations(locations, host);
  if (mine.length < 2) return null;
  /** @type {Map<string, AuditPage>} */
  const pagesByKey = new Map();
  for (const page of pages) {
    for (const value of [page.url, page.finalUrl]) {
      const key = urlKey(value);
      if (key && !pagesByKey.has(key)) pagesByKey.set(key, page);
    }
  }
  const rows = mine.slice(0, MAX_ROWS).map((location) => locationRow(location, pagesByKey, probes, now));
  return {
    status: "ready",
    total: mine.length,
    shown: rows.length,
    homepage: rows.filter((row) => row.landing === "homepage").length,
    broken: rows.filter((row) => row.page === "broken").length,
    mismatched: rows.filter(
      (row) => row.landing === "page" && (row.phoneOnPage === false || row.addressOnPage === false)
    ).length,
    rows,
    findings: locationFindings(rows)
  };
}

/** @param {GoogleLocation[] | null} [locations] @param {string} [host] @param {AuditPage[]} [pages] @param {number} [cap] */
export function uncrawledLocationUrls(locations = [], host = "", pages = [], cap = 25) {
  const crawled = new Set(pages.flatMap((page) => [urlKey(page.url), urlKey(page.finalUrl)]));
  const urls = siteLocations(locations, host)
    .map((location) => String(location.websiteUri || ""))
    .filter((url) => urlKey(url) && !crawled.has(urlKey(url)));
  return siteLocations(locations, host).length < 2 ? [] : [...new Set(urls)].slice(0, cap);
}

/** @param {AuditPage} page */
export function locatorWidget(page) {
  const sources = [...(page.static?.scripts || []), ...(page.rendered?.scripts || [])].map((script) =>
    typeof script === "string" ? "" : script.src || ""
  );
  for (const [name, pattern] of LOCATOR_WIDGETS) if (sources.some((src) => pattern.test(src))) return name;
  const text = pageText(page);
  if (sources.some((src) => GOOGLE_MAPS_JS.test(src)) && LOCATOR_WORDS.test(`${page.url} ${text}`)) {
    return "Google Maps";
  }
  return "";
}

/** @param {{ pages?: AuditPage[], sitemapUrls?: unknown[] }} [input] */
export function storeLocatorFindings({ pages = [], sitemapUrls = [] } = {}) {
  const sitemapStores = sitemapUrls.filter((url) => LOCATION_PATH.test(String(url))).length;
  const hidden = [];
  for (const page of pages) {
    const widget = locatorWidget(page);
    if (!widget) continue;
    const raw = new Set(
      (page.static?.internalLinks || []).map((link) => link.href).filter((href) => LOCATION_PATH.test(href))
    ).size;
    const rendered = new Set(
      (page.rendered?.internalLinks || []).map((link) => link.href).filter((href) => LOCATION_PATH.test(href))
    ).size;
    if (raw < 2 && sitemapStores < 2) hidden.push({ url: page.url, widget, rendered });
  }
  if (!hidden.length) return [];
  const first = hidden[0];
  return [
    {
      type: "issue",
      severity: "warning",
      title: "Your store locator hides your stores from search engines",
      why: "A locator that draws stores with JavaScript, with no link to a page per store, gives Google nothing to crawl or rank for each place. Each store can only rank if it has its own URL.",
      evidence: `${first.url} uses ${first.widget}. Links to store pages in the HTML: 0 or 1${first.rendered ? `, after JavaScript: ${first.rendered}` : ""}. Store pages in the sitemap: ${sitemapStores}.`,
      fix: "Publish a page for each store (name, address, phone, hours, map) and a plain /locations/ index that links to every one, keep the locator for searching, and list the store pages in your sitemap.",
      acceptance: "Every store has its own URL, linked in the raw HTML and listed in the sitemap.",
      source: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable",
      workType: "development",
      effort: "1 day"
    }
  ];
}

/** @param {ReturnType<typeof multiLocationAudit>} audit */
export function multiLocationTeaser(audit) {
  if (!audit) return null;
  const problems = audit.rows.filter(
    (row) =>
      row.landing === "homepage" ||
      row.page === "broken" ||
      (row.landing === "page" && (row.phoneOnPage === false || row.addressOnPage === false)) ||
      (row.unanswered || 0) >= 3 ||
      (Number(row.reviews) >= 5 && row.rating && row.rating < 4)
  ).length;
  return { total: audit.total, problems };
}
