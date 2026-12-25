/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {{ url?: string, lastmod?: string }} InventoryUrl */
/** @typedef {{ url?: string, stale?: boolean }} CacheStateRow */

const LIST = 4;
const DAY = 86_400_000;
const BEHIND_DAYS = 2;

const LOAD_MORE_TEXT =
  /<(?:button|a)\b[^>]*>\s*(?:<[^>]+>\s*)*(?:load more(?: (?:products|posts|articles|results|items|stories))?|(?:show|view|see) more (?:products|posts|articles|results|items|stories))\s*</i;
const INFINITE_HINTS =
  /\binfinite-?scroll(?:ing)?\b|\bdata-infinite\b|\bjscroll\b|\bajax-load-more\b|\balm-load-more\b|\bcollection-infinite\b|\bfacetwp-load-more\b|\bnext-page-observer\b/i;
const PAGE_LINK =
  /<a\b[^>]*href=["'][^"']*(?:[?&](?:page|p|pg|paged)=\d+|\/page\/\d+\/?)(?:["'&#])[^>]*>|<(?:a|link)\b(?=[^>]*rel=["']?next\b)[^>]*>/gi;
const SHOPIFY = /cdn\.shopify\.com|\bShopify\.theme\b|\bshopify-section\b/i;

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string[]} items
 * @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");

/** @param {string | undefined} value */
const urlKey = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "") || "/"}${url.search}`.toLowerCase();
  } catch {
    return String(value || "").toLowerCase();
  }
};

export function scrollFacts(html = "") {
  const source = String(html).slice(0, 1_500_000);
  return {
    loadMore: LOAD_MORE_TEXT.test(source),
    infinite: INFINITE_HINTS.test(source),
    pageLinks: (source.match(PAGE_LINK) || []).length,
    shopify: SHOPIFY.test(source)
  };
}

/** @param {Record<string, string> | null | undefined} headers
 * @param {string} name */
const header = (headers = {}, name) => String(headers?.[name] ?? "").trim();

/** @param {Record<string, string>} [headers] */
export function cacheState(headers = {}) {
  const statuses = [
    ["x-nextjs-cache", header(headers, "x-nextjs-cache")],
    ["x-vercel-cache", header(headers, "x-vercel-cache")],
    ["cf-cache-status", header(headers, "cf-cache-status")]
  ].filter(([, value]) => value);
  const age = Number.parseInt(header(headers, "age"), 10);
  const lastModified = Date.parse(header(headers, "last-modified"));
  return {
    statuses: Object.fromEntries(statuses.map(([name, value]) => [name, value.toUpperCase()])),
    stale: statuses.some(([, value]) => /^stale$/i.test(value)),
    age: Number.isFinite(age) && age >= 0 ? age : null,
    lastModified: Number.isFinite(lastModified) ? new Date(lastModified).toISOString() : ""
  };
}

/** @param {(AuditPage | null | undefined)[] | null} [pages] the previous audit's pages */
export function previousCacheStates(pages = []) {
  return /** @type {AuditPage[]} */ ((pages || []).filter((page) => page?.headers && cacheState(page.headers).stale))
    .slice(0, 500)
    .map((page) => ({ url: page.finalUrl || page.url, stale: true }));
}

/** @param {number} ms */
const days = (ms) => Math.round(ms / DAY);

/** @param {{ pages?: AuditPage[], inventoryUrls?: (InventoryUrl | null)[] | null, previousCache?: (CacheStateRow | null)[] | null, now?: Date | string | number }} [input] */
export function cacheFindings({ pages = [], inventoryUrls = [], previousCache = [], now = new Date() } = {}) {
  /** @type {AuditFinding[]} */
  const findings = [];
  const clock = new Date(now).getTime();
  const lastmods = new Map(
    /** @type {{ url: string, lastmod: string }[]} */ (
      (inventoryUrls || []).filter((item) => item?.url && item.lastmod && Number.isFinite(Date.parse(item.lastmod)))
    ).map((item) => [urlKey(item.url), Date.parse(item.lastmod)])
  );
  const wasStale = new Set(
    /** @type {CacheStateRow[]} */ ((previousCache || []).filter((row) => row?.stale)).map((row) => urlKey(row.url))
  );
  const rows = /** @type {(AuditPage & { status: number, headers: Record<string, string> })[]} */ (
    pages.filter(
      (page) =>
        page.isHtml !== false &&
        /** @type {number} */ (page.status) >= 200 &&
        /** @type {number} */ (page.status) < 300 &&
        page.headers
    )
  ).map((page) => ({ page, url: page.finalUrl || page.url, cache: cacheState(page.headers) }));

  const repeat = rows.filter((row) => row.cache.stale && wasStale.has(urlKey(row.url)));
  const behind = [];
  for (const row of rows) {
    const lastmod = lastmods.get(urlKey(row.url));
    if (!lastmod || lastmod > clock + DAY) continue;
    const cachedAt = row.cache.age !== null ? clock - row.cache.age * 1000 : null;
    const modified = row.cache.lastModified ? Date.parse(row.cache.lastModified) : null;
    const copy = [cachedAt, modified].filter((value) => value !== null);
    if (!copy.length) continue;
    const newest = Math.max(...copy);
    if (lastmod - newest >= BEHIND_DAYS * DAY) behind.push({ ...row, gap: days(lastmod - newest) });
  }
  if (!repeat.length && !behind.length) return findings;

  const evidence = [];
  if (repeat.length)
    evidence.push(
      `Served STALE in this audit and the last one: ${listed(
        repeat.map(
          (row) =>
            `${pathOf(row.url)} (${Object.entries(row.cache.statuses)
              .map(([name, value]) => `${name}: ${value}`)
              .join(", ")})`
        )
      )}.`
    );
  if (behind.length)
    evidence.push(
      `Cached copy is older than the sitemap lastmod: ${listed(behind.map((row) => `${pathOf(row.url)} (${row.gap} day${row.gap === 1 ? "" : "s"} behind${row.cache.age !== null ? `, Age ${row.cache.age}s` : ""}${row.cache.lastModified ? `, Last-Modified ${row.cache.lastModified.slice(0, 10)}` : ""})`))}.`
    );
  findings.push({
    type: "issue",
    severity: "warning",
    title: "Your CDN may be serving old copies of updated pages",
    why: "When a cache keeps serving an old copy, Google and AI crawlers read last week's page, so your edits, prices and fixes don't reach search. A page that is STALE on two audits in a row, or whose cached copy is days older than its sitemap date, usually means revalidation is failing.",
    evidence: evidence.join(" "),
    fix: "Check that the page's revalidation works: on Next.js, look for errors in revalidate or revalidatePath calls; on Vercel or Cloudflare, purge the URL and see whether the cache status turns to HIT or MISS with a fresh Age. Purge the cache whenever you publish, and keep sitemap lastmod in step with real edits.",
    acceptance:
      "Each listed page returns a fresh copy (cache status HIT or MISS, not STALE) with an Age or Last-Modified newer than its sitemap lastmod.",
    source: "https://nextjs.org/docs/app/guides/incremental-static-regeneration",
    confidence: "needs-review",
    effort: "15-45 min",
    workType: "technical"
  });
  return findings;
}

/** @param {{ pages?: AuditPage[] }} [input] */
export function scrollPaginationFindings({ pages = [] } = {}) {
  const hit = pages.filter((page) => {
    const facts = page.static?.hygiene?.scroll;
    if (!facts || page.isHtml === false || !(facts.loadMore || facts.infinite)) return false;
    const renderedPageLinks = (page.rendered?.internalLinks || []).some((link) =>
      /[?&](?:page|p|pg|paged)=\d+|\/page\/\d+\/?(?:$|[?#])/i.test(String(link.href || ""))
    );
    return !facts.pageLinks && !renderedPageLinks;
  });
  if (!hit.length) return [];
  return [
    {
      type: "issue",
      severity: "warning",
      title: "Infinite scroll or “load more” hides items from search",
      why: "Google doesn't scroll or click buttons, so it only sees the first batch of items. Without plain links to ?page=2, ?page=3 and so on, products or posts further down the list may never be found.",
      evidence: `${hit.length} page${hit.length === 1 ? "" : "s"} load more items by script with no crawlable page links: ${listed(hit.map((page) => pathOf(page.finalUrl || page.url)))}.`,
      fix: "Keep infinite scroll or the button for visitors, but also give each batch its own URL such as ?page=2, link to it with a normal <a href>, and update the address bar as visitors scroll. Each page should show its own items when loaded directly.",
      acceptance:
        "Each listed page has <a href> links to its next pages, and opening ?page=2 directly shows the second batch.",
      source: "https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading",
      confidence: "needs-review",
      effort: "1-3 hours",
      workType: "technical"
    }
  ];
}

/** @type {[string, RegExp][]} */
const SHOPIFY_THIN = [
  [
    "tag-filtered collection",
    /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?collections\/(?!vendors$|types$|all$)[^/]+\/(?!products$)[^/?#]+\/?$/i
  ],
  ["vendor collection", /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?collections\/vendors\?(?:.*&)?q=/i],
  ["type collection", /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?collections\/types\?(?:.*&)?q=/i],
  ["blog tag page", /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?blogs\/[^/]+\/tagged\/[^/?#]+/i]
];

/** @param {string | undefined} url */
const shopifyKind = (url) => {
  const path = pathOf(url);
  return SHOPIFY_THIN.find(([, pattern]) => pattern.test(path))?.[0] || "";
};

/** @param {AuditPage} page */
const isShopify = (page) =>
  Boolean(page.static?.hygiene?.scroll?.shopify) ||
  /shopify/i.test(header(page.headers, "powered-by")) ||
  Boolean(header(page.headers, "x-shopid") || header(page.headers, "x-shopify-stage"));

/** @param {{ pages?: AuditPage[] }} [input] */
export function shopifyThinPageFindings({ pages = [] } = {}) {
  if (!pages.some(isShopify)) return [];
  const crawled = pages
    .filter((page) => page.isHtml !== false && page.indexability?.indexable && shopifyKind(page.finalUrl || page.url))
    .map((page) => ({ url: page.finalUrl || page.url, kind: shopifyKind(page.finalUrl || page.url) }));
  if (!crawled.length) return [];
  const kinds = [...new Set(crawled.map((row) => row.kind))];
  return [
    {
      type: "issue",
      severity: "warning",
      title: "Shopify's auto-made tag and vendor pages are indexable",
      why: "Shopify makes a page for every product tag, vendor, product type and blog tag. They have no text of their own and repeat the main collection, so hundreds of thin near-copies compete with your real collections and use up crawl time.",
      evidence: `${crawled.length} indexable ${kinds.join(", ")} page${crawled.length === 1 ? "" : "s"}: ${listed(crawled.map((row) => pathOf(row.url)))}.`,
      fix: "Add a noindex robots tag to these templates in theme.liquid, for example when current_tags is set or the template is collection.vendors or collection.types, and keep them out of the sitemap. Give any tag page you want in search its own title, intro text and a canonical to itself.",
      acceptance:
        "Each listed URL returns noindex, or has its own title and intro text and is linked from your navigation.",
      source: "https://shopify.dev/docs/storefronts/themes/seo",
      confidence: "verified",
      effort: "30-90 min",
      workType: "technical"
    }
  ];
}
