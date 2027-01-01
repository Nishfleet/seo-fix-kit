import { pageKey } from "./search-data.js";
import { pathOnly as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {import("./search-data.js").SearchPerformance} SearchPerformance */

const DAY = 24 * 60 * 60 * 1000;
const LIST_LIMIT = 25;
const DECLINE_SHARE = 0.3;
const MIN_PREVIOUS_CLICKS = 10;
const STALE_DAYS = 365;
const VALUABLE_CLICKS = 20;

/** @type {[string, RegExp][]} */
const TYPE_RULES = [
  ["legal", /\/(privacy|terms|cookies?|legal|gdpr|dpa|imprint|impressum|refunds?)(\/|$|-)/i],
  ["contact", /\/(contact|about|team|careers|jobs|press)(\/|$|-)/i],
  ["pricing", /\/(pricing|plans|price)(\/|$|-)/i],
  ["docs", /\/(docs?|documentation|help|support|faq|kb|knowledge-?base|guides?|api)(\/|$)/i],
  ["product", /\/(products?|item|p|shop\/[^/]+\/[^/]+|dp)\/[^/]+/i],
  ["category", /\/(collections?|categor(y|ies)|c|shop|store|tags?)(\/|$)/i],
  ["category", /^\/(blog|news|articles|posts|insights|stories)\/?$/i],
  ["article", /\/(blog|news|articles?|posts?|insights|resources|learn|stories|\d{4}\/\d{2})(\/|$)/i],
  ["tool", /\/(tools?|calculator|generator|checker|converter|templates?)(\/|$|-)/i],
  ["location", /\/(locations?|stores?|areas?|cities|near-me)(\/|$)/i]
];
/** @type {[string, string[]][]} */
const SCHEMA_TYPES = [
  ["product", ["Product", "ProductGroup"]],
  ["category", ["CollectionPage", "SearchResultsPage"]],
  ["article", ["Article", "BlogPosting", "NewsArticle", "TechArticle"]],
  ["category", ["CollectionPage", "ItemList"]],
  ["docs", ["FAQPage", "QAPage"]],
  ["location", ["LocalBusiness", "Store", "Restaurant"]],
  ["tool", ["SoftwareApplication", "WebApplication"]]
];

/** @type {Record<string, string>} */
export const PAGE_TYPE_LABELS = {
  home: "Home page",
  product: "Product pages",
  category: "Category and collection pages",
  article: "Blog and articles",
  docs: "Docs and help",
  pricing: "Pricing",
  tool: "Tools",
  location: "Location pages",
  contact: "About and contact",
  legal: "Legal",
  other: "Other pages"
};

/** @param {string} [url]
 * @param {unknown[]} [schemaTypes] */
export function pageTypeOf(url = "", schemaTypes = []) {
  let path;
  try {
    path = new URL(url).pathname;
  } catch {
    path = String(url || "/");
  }
  if (path === "/" || /^\/(index\.html?|[a-z]{2}(-[a-z]{2})?\/?)$/i.test(path)) return "home";
  const types = new Set(schemaTypes);
  for (const [type, names] of SCHEMA_TYPES) if (names.some((name) => types.has(name))) return type;
  for (const [type, pattern] of TYPE_RULES) if (pattern.test(path)) return type;
  return "other";
}

/** @param {AuditPage} [page] */
const crawledFacts = (page = {}) => ({
  pageType: pageTypeOf(page.finalUrl || page.url, page.rendered?.schemaTypes || page.static?.schemaTypes || []),
  lastUpdated: Number.isFinite(page.schemaArticle?.newestDate)
    ? /** @type {number} */ (page.schemaArticle?.newestDate)
    : null,
  wordCount: Number(page.rendered?.wordCount ?? page.static?.wordCount ?? 0)
});

/** @param {number | null} time */
const isoDay = (time) => (time ? new Date(time).toISOString().slice(0, 10) : "");

/** @param {{ pages?: AuditPage[], searchPerformance?: SearchPerformance | null, findings?: (AuditFinding | null | undefined)[], now?: number }} [input] */
export function buildContentRefresh({ pages = [], searchPerformance = null, findings = [], now = Date.now() } = {}) {
  /** @type {Map<string, AuditPage>} */
  const crawled = new Map();
  for (const page of pages) {
    if (page.isHtml === false) continue;
    for (const url of [page.url, page.finalUrl]) if (url) crawled.set(pageKey(url), page);
  }
  const traffic = searchPerformance?.status === "ready" ? searchPerformance.pages || [] : [];
  const trafficByKey = new Map(traffic.map((row) => [pageKey(row.url), row]));

  const queue = [];
  for (const row of traffic) {
    const page = crawled.get(pageKey(row.url));
    const facts = page ? crawledFacts(page) : { pageType: pageTypeOf(row.url), lastUpdated: null, wordCount: 0 };
    const ageDays = facts.lastUpdated ? Math.floor((now - facts.lastUpdated) / DAY) : null;
    const lost = Number(row.previousClicks) - row.clicks;
    const declining =
      Number(row.previousClicks) >= MIN_PREVIOUS_CLICKS && lost >= Number(row.previousClicks) * DECLINE_SHARE;
    const stale = ageDays !== null && ageDays > STALE_DAYS && row.clicks >= VALUABLE_CLICKS;
    if (!declining && !stale) continue;
    queue.push({
      url: row.url,
      pageType: facts.pageType,
      clicks: row.clicks,
      previousClicks: row.previousClicks,
      lostClicks: Math.max(0, lost),
      changePercent: row.previousClicks
        ? Math.round(((row.clicks - row.previousClicks) / row.previousClicks) * 100)
        : 0,
      position: row.position,
      lastUpdated: isoDay(facts.lastUpdated),
      ageDays,
      reason: declining ? "losing-clicks" : "stale",
      priority: Math.max(0, lost) * (ageDays !== null && ageDays > STALE_DAYS ? 2 : 1) + (stale ? row.clicks / 4 : 0)
    });
  }
  queue.sort((a, b) => b.priority - a.priority || Number(b.previousClicks) - Number(a.previousClicks));

  const openByPage = new Map();
  for (const finding of findings)
    if (finding?.pageUrl && finding.severity && finding.severity !== "good") {
      const key = pageKey(finding.pageUrl);
      openByPage.set(key, (openByPage.get(key) || 0) + 1);
    }
  const types = new Map();
  const seen = new Set();
  for (const page of pages) {
    if (page.isHtml === false) continue;
    const key = pageKey(page.finalUrl || page.url);
    if (seen.has(key)) continue;
    seen.add(key);
    const type = crawledFacts(page).pageType;
    const entry = types.get(type) || {
      type,
      label: PAGE_TYPE_LABELS[type],
      pages: 0,
      problems: 0,
      clicks: 0,
      impressions: 0,
      previousClicks: 0
    };
    entry.pages += 1;
    entry.problems += openByPage.get(key) || 0;
    const row = trafficByKey.get(key);
    if (row) {
      entry.clicks += row.clicks;
      entry.impressions += row.impressions;
      entry.previousClicks += Number(row.previousClicks);
    }
    types.set(type, entry);
  }
  const pageTypes = [...types.values()].sort((a, b) => b.clicks - a.clicks || b.pages - a.pages);
  return {
    status: pageTypes.length ? "ready" : "empty",
    hasSearchData: traffic.length > 0,
    refreshQueue: queue.slice(0, LIST_LIMIT),
    refreshCount: queue.length,
    pageTypes
  };
}

/** @param {Pick<ReturnType<typeof buildContentRefresh>, "refreshQueue"> | null | undefined} refresh */
export function contentRefreshRepairs(refresh) {
  const losing = (refresh?.refreshQueue || []).filter((item) => item.reason === "losing-clicks");
  const stale = (refresh?.refreshQueue || []).filter((item) => item.reason === "stale");
  const items = [];
  if (losing.length) {
    const lead = losing[0];
    const lost = losing.reduce((sum, item) => sum + item.lostClicks, 0);
    items.push({
      issueId: "content-refresh-declining",
      severity: "warning",
      confidence: "verified",
      title: "Pages are losing search clicks and need a refresh",
      affectedPages: losing.map((item) => ({ url: item.url })),
      pageUrl: lead.url,
      pageLabel: pathOf(lead.url),
      proof: `${losing.length} ${losing.length === 1 ? "page" : "pages"} lost ${lost} ${forCount(lost, "click", "clicks")} against the previous 28 days, led by ${pathOf(lead.url)} (${lead.previousClicks} to ${lead.clicks}${lead.lastUpdated ? `, last updated ${lead.lastUpdated}` : ""}).`,
      fix: "Open each page next to the pages that now outrank it. Update facts, prices, screenshots and examples, answer the questions searchers ask today, tighten the title, then update dateModified and request indexing.",
      acceptance: "Search Console shows the page's clicks holding or recovering four weeks after the update.",
      estimatedEffort: "1-3 hours",
      workType: "content",
      source: "search-console-content-refresh"
    });
  }
  if (stale.length) {
    items.push({
      issueId: "content-refresh-stale",
      severity: "notice",
      confidence: "needs-review",
      title: "Pages that still earn clicks haven't been updated in over a year",
      affectedPages: stale.map((item) => ({ url: item.url })),
      pageUrl: stale[0].url,
      pageLabel: pathOf(stale[0].url),
      proof: `${stale.length} ${stale.length === 1 ? "page" : "pages"} with steady clicks ${forCount(stale.length, "was", "were")} last dated over a year ago, led by ${pathOf(stale[0].url)} (${stale[0].clicks} ${forCount(stale[0].clicks, "click", "clicks")}, last updated ${stale[0].lastUpdated}).`,
      fix: "Refresh these before they slip: check every fact and link, add what changed this year, and update dateModified only after a real edit.",
      acceptance: "Each page shows a recent dateModified that matches a real content update.",
      estimatedEffort: "30-90 min",
      workType: "content",
      source: "search-console-content-refresh"
    });
  }
  return items;
}
