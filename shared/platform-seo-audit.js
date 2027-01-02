import { cleanText } from "./text.js";
import { pathLabel } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").PageAsset} PageAsset */
/** @typedef {import("./resource-waterfall.js").WaterfallResource} WaterfallResource */
/** @typedef {ReturnType<typeof pageEvidence>} EvidenceRow */
/** @typedef {{ id: string, name: string, category: string, confidence: string, signals: string[] }} DetectedPlatform */
/** @typedef {{ id: string, name: string, signals: string[] }} SeoPlugin */
/** @typedef {{ name: string, resources: number, scriptBytes: number, styleBytes: number, mainThreadMs: number, pages: number }} ShopifyApp */
/** @typedef {"attachments" | "feeds" | "replytocom"} CrawlWasteKind */
/** @typedef {{ pageUrl: string, pageLabel: string, href: string, text: string }} PlatformLink */
/** @typedef {{ productSchema: ReturnType<typeof productSchemaCheck>, breadcrumbSchema: ReturnType<typeof breadcrumbSchemaCheck>, facetedNavigation: ReturnType<typeof facetedNavigationCheck>, categoryContent: ReturnType<typeof categoryContentCheck>, outOfStock: ReturnType<typeof outOfStockCheck>, wordpressArchives: ReturnType<typeof wordpressArchiveCheck>, wordpressCrawlCleanup: ReturnType<typeof wordpressCrawlCleanupCheck> | { status: "skipped", attachments?: undefined, feeds?: undefined, replytocom?: undefined }, wordpressPlugins: ReturnType<typeof wordpressPluginCheck>, shopifyApps: ReturnType<typeof shopifyAppCheck> | { status: "not_applicable", apps: never[] }, wordpressSeoPlugin: ReturnType<typeof wordpressSeoPluginCheck> }} PlatformChecks */
/** @typedef {{ severity: string, title: string, proof: string, fix: string, confidence?: string, estimatedEffort?: string, workType?: string, acceptance?: string }} PlatformRepairInput */
/** @typedef {ReturnType<typeof buildPlatformSeoAudit>} PlatformSeoAudit */

const FACET_PARAM_NAMES = new Set([
  "filter",
  "filter_color",
  "filter_size",
  "filter_brand",
  "variant",
  "sort",
  "orderby",
  "min_price",
  "max_price",
  "color",
  "size",
  "brand",
  "page",
  "paged"
]);

const WORDPRESS_ARCHIVE_PATTERNS = [/\/category\//i, /\/tag\//i, /\/author\//i, /\/\d{4}\/\d{2}\//i, /[?&]author=/i];

const PRODUCT_PATH_PATTERNS = [
  /\/products?\//i,
  /\/product\//i,
  /\/shop\//i,
  /\/collections?\//i,
  /\/catalog\//i,
  /\/item\//i,
  /\/sku\//i
];

const CATEGORY_PATH_PATTERNS = [/\/collections?\//i, /\/categories?\//i, /\/category\//i, /\/shop\//i, /\/catalog\//i];

const PLATFORM_SIGNATURES = [
  {
    id: "wordpress",
    name: "WordPress",
    category: "cms",
    names: [/wordpress/i],
    patterns: [/\/wp-content\//i, /\/wp-includes\//i, /\/wp-json\b/i]
  },
  {
    id: "woocommerce",
    name: "WooCommerce",
    category: "ecommerce",
    names: [/woocommerce/i],
    patterns: [/\/wp-content\/plugins\/woocommerce\//i, /wc-ajax=/i]
  },
  {
    id: "shopify",
    name: "Shopify",
    category: "ecommerce",
    names: [/shopify/i],
    patterns: [/cdn\.shopify\.com/i, /\.myshopify\.com/i]
  },
  {
    id: "magento",
    name: "Magento",
    category: "ecommerce",
    names: [/magento/i],
    patterns: [/\/static\/frontend\//i, /\/media\/catalog\/product\//i, /mage\//i]
  },
  {
    id: "bigcommerce",
    name: "BigCommerce",
    category: "ecommerce",
    names: [/bigcommerce/i],
    patterns: [/cdn\d+\.bigcommerce\.com/i, /\/stencil\//i]
  },
  { id: "prestashop", name: "PrestaShop", category: "ecommerce", names: [/prestashop/i], patterns: [/\/modules\/ps_/i] }
];

const SEO_PLUGIN_PATTERNS = [
  { id: "yoast", name: "Yoast SEO", patterns: [/yoast/i, /yoast-seo/i] },
  { id: "rankmath", name: "Rank Math", patterns: [/rank-?math/i] },
  { id: "aioseo", name: "AIOSEO", patterns: [/aioseo/i, /all-in-one-seo/i] },
  { id: "seopress", name: "SEOPress", patterns: [/seopress/i] },
  { id: "tsf", name: "The SEO Framework", patterns: [/the[- ]?seo[- ]?framework/i, /autodescription/i] },
  { id: "slimseo", name: "Slim SEO", patterns: [/slim-?seo/i] },
  { id: "squirrly", name: "Squirrly SEO", patterns: [/squirrly/i] },
  { id: "smartcrawl", name: "SmartCrawl", patterns: [/smartcrawl/i] }
];

/** @param {string} [text] */
export function seoPluginIdsIn(text = "") {
  return SEO_PLUGIN_PATTERNS.filter((plugin) => plugin.patterns.some((pattern) => pattern.test(text))).map(
    (plugin) => plugin.id
  );
}

/** @param {{ pages?: AuditPage[] }} [report] */
export function buildPlatformSeoAudit(report = {}) {
  const pages = Array.isArray(report.pages) ? report.pages : [];
  const evidenceRows = pages.map(pageEvidence);
  const signals = evidenceRows.flatMap((row) => row.signals);
  const detectedPlatforms = detectPlatforms(
    signals,
    evidenceRows.flatMap((row) => row.generators)
  );
  const pluginResources = wordpressPluginResources(evidenceRows);
  const appResources = shopifyAppResources(evidenceRows);
  const seoPlugins = detectSeoPlugins(signals);
  const productPages = evidenceRows.filter(isProductLikePage);
  const categoryPages = evidenceRows.filter(isCategoryLikePage);
  const ecommerceDetected =
    detectedPlatforms.some((platform) => platform.category === "ecommerce") ||
    productPages.length > 0 ||
    categoryPages.length > 0;
  const wordpressDetected = detectedPlatforms.some((platform) => platform.id === "wordpress");
  const shopifyDetected = detectedPlatforms.some((platform) => platform.id === "shopify");

  if (!wordpressDetected && !ecommerceDetected) {
    return {
      status: /** @type {const} */ ("skipped"),
      source: "rendered-platform-proof",
      summary: { detectedPlatforms: 0, ecommerceDetected: false, wordpressDetected: false },
      repairOpportunities: []
    };
  }

  /** @type {PlatformChecks} */
  const checks = {
    productSchema: productSchemaCheck(productPages),
    breadcrumbSchema: breadcrumbSchemaCheck(productPages, categoryPages),
    facetedNavigation: facetedNavigationCheck(evidenceRows),
    categoryContent: categoryContentCheck(categoryPages),
    outOfStock: outOfStockCheck(productPages),
    wordpressArchives: wordpressArchiveCheck(evidenceRows),
    wordpressCrawlCleanup: wordpressDetected ? wordpressCrawlCleanupCheck(evidenceRows) : { status: "skipped" },
    wordpressPlugins: wordpressPluginCheck(pluginResources),
    shopifyApps: shopifyDetected ? shopifyAppCheck(appResources) : { status: "not_applicable", apps: [] },
    wordpressSeoPlugin: wordpressSeoPluginCheck(wordpressDetected, seoPlugins, evidenceRows)
  };
  const repairOpportunities = platformRepairOpportunities({
    checks,
    wordpressDetected,
    shopifyDetected,
    ecommerceDetected
  });
  const summary = {
    detectedPlatforms: detectedPlatforms.length,
    detectedPlatformNames: detectedPlatforms.map((platform) => platform.name),
    ecommerceDetected,
    wordpressDetected,
    productLikePages: productPages.length,
    productSchemaPages: checks.productSchema.pagesWithSchema,
    productSchemaCoveragePercent: percent(checks.productSchema.pagesWithSchema, Math.max(productPages.length, 1)),
    breadcrumbSchemaPages: checks.breadcrumbSchema.pagesWithSchema,
    facetedLinks: checks.facetedNavigation.links.length,
    wordpressArchiveLinks: checks.wordpressArchives.links.length,
    wordpressCrawlWaste:
      (checks.wordpressCrawlCleanup.attachments || []).length +
      (checks.wordpressCrawlCleanup.feeds || []).length +
      (checks.wordpressCrawlCleanup.replytocom || []).length,
    wordpressPlugins: pluginResources.plugins.length,
    wordpressPluginResources: pluginResources.resources.length,
    shopifyApps: shopifyDetected ? appResources.apps.length : 0,
    seoPluginsDetected: seoPlugins.map((plugin) => plugin.name),
    repairOpportunityCount: repairOpportunities.length
  };

  return {
    status: /** @type {const} */ ("ready"),
    source: "rendered-platform-proof",
    note: "The platform audit checks only your public pages and files. It does not log into your CMS, Google Business Profile, Shopify admin, or private plugin settings.",
    detectedPlatforms,
    summary,
    checks,
    repairOpportunities
  };
}

/** @param {Partial<PlatformSeoAudit>} [audit] */
export function platformSeoAuditBriefLines(audit = {}) {
  if (audit.status !== "ready") return [];
  const lines = [
    "## Platform SEO audit",
    "",
    `Detected platforms: ${audit.summary?.detectedPlatformNames?.join(", ") || "none"}`,
    `Product-like pages checked: ${audit.summary?.productLikePages || 0}`,
    `Product schema coverage: ${audit.summary?.productSchemaCoveragePercent || 0}%`,
    `Faceted or variant links: ${audit.summary?.facetedLinks || 0}`,
    `WordPress plugin resources: ${audit.summary?.wordpressPluginResources || 0}`,
    `WordPress archive links: ${audit.summary?.wordpressArchiveLinks || 0}`,
    ""
  ];

  if (audit.repairOpportunities?.length) {
    lines.push("### Platform repair actions", "");
    for (const item of audit.repairOpportunities.slice(0, 8)) {
      lines.push(
        `${item.priority}. [${String(item.severity).replace(/^./, (first) => first.toUpperCase())}] ${item.title}`
      );
      lines.push(`   Proof: ${item.proof}`);
      lines.push(`   Fix: ${item.fix}`);
      lines.push(`   Done when: ${item.acceptance}`);
    }
    lines.push("");
  } else {
    lines.push("No platform-specific problems found.", "");
  }

  return lines;
}

/** @param {Partial<PlatformSeoAudit>} [audit] */
export function platformSeoSummaryCopy(audit = {}) {
  if (audit.status !== "ready") return "No WordPress or ecommerce platform detected.";
  const names = audit.summary?.detectedPlatformNames?.join(", ") || "platform";
  return `${names} proof was detected from rendered pages. The audit checked product schema, breadcrumbs, faceted links, WordPress archives, and plugin resource impact.`;
}

/** @param {AuditPage} [page] */
function pageEvidence(page = {}) {
  const rendered = page.rendered || {};
  const staticFacts = page.static || {};
  const url = rendered.finalUrl || page.finalUrl || page.url || "";
  const resources = page.resourceWaterfall?.resources || [];
  const allLinks = [...(rendered.links || []), ...(staticFacts.links || [])];
  const scripts = [...(rendered.scripts || []), ...(staticFacts.scripts || [])];
  const stylesheets = [...(rendered.stylesheets || []), ...(staticFacts.stylesheets || [])];
  const imageChecks = page.imageChecks || [];
  const generators = [rendered.generator || "", staticFacts.generator || ""].filter(Boolean);
  const signals = [
    url,
    ...generators,
    ...allLinks.map((link) => link.href || ""),
    ...scripts.map((script) => (typeof script === "string" ? "" : script.src) || script),
    ...stylesheets.map((sheet) => (typeof sheet === "string" ? "" : sheet.href) || sheet),
    ...resources.map((resource) => `${resource.url || ""} ${resource.label || ""} ${resource.type || ""}`)
  ].filter(Boolean);

  return {
    url,
    pageUrl: page.url || url,
    label: pathLabel(url || page.url || ""),
    title: rendered.title || staticFacts.title || "",
    description: rendered.description || staticFacts.description || "",
    h1s: rendered.h1s || staticFacts.h1s || [],
    robots: rendered.robots || staticFacts.robots || "",
    canonical: rendered.canonical || staticFacts.canonical || "",
    wordCount: Number(rendered.wordCount || staticFacts.wordCount || 0),
    bodyText: rendered.bodyText || staticFacts.bodyText || "",
    schemaTypes: rendered.schemaTypes || staticFacts.schemaTypes || [],
    imageChecks,
    links: allLinks,
    scripts,
    resources,
    scriptMainThread: Array.isArray(rendered.scriptMainThread) ? rendered.scriptMainThread : [],
    signals,
    generators
  };
}

/** @param {unknown[]} [signals] @param {unknown[]} [generators] @returns {DetectedPlatform[]} */
function detectPlatforms(signals = [], generators = []) {
  const textRows = signals.map((signal) => String(signal || ""));
  const generatorRows = new Set(generators.map((signal) => String(signal || "")));
  return /** @type {DetectedPlatform[]} filter(Boolean) drops the platforms with no match */ (
    PLATFORM_SIGNATURES.map((platform) => {
      /** @type {string[]} */
      const matches = [];
      for (const row of textRows) {
        const patterns = generatorRows.has(row) ? [...platform.names, ...platform.patterns] : platform.patterns;
        for (const pattern of patterns) {
          if (pattern.test(row)) {
            matches.push(cleanEvidence(row));
            break;
          }
        }
        if (matches.length >= 4) break;
      }
      if (!matches.length) return null;
      return {
        id: platform.id,
        name: platform.name,
        category: platform.category,
        confidence: matches.length >= 2 ? "high" : "medium",
        signals: [...new Set(matches)].slice(0, 4)
      };
    }).filter(Boolean)
  );
}

/** @param {unknown[]} [signals] @returns {SeoPlugin[]} */
const detectSeoPlugins = (signals = []) =>
  /** @type {SeoPlugin[]} filter(Boolean) drops the plugins with no match */ (
    SEO_PLUGIN_PATTERNS.map((plugin) => {
      const matches = signals
        .map((signal) => String(signal || ""))
        .filter((signal) => plugin.patterns.some((pattern) => pattern.test(signal)))
        .map(cleanEvidence)
        .slice(0, 3);
      if (!matches.length) return null;
      return { id: plugin.id, name: plugin.name, signals: [...new Set(matches)] };
    }).filter(Boolean)
  );

/** @param {EvidenceRow[]} [evidenceRows] */
function wordpressPluginResources(evidenceRows = []) {
  /** @type {{ plugin: string, url: string, label: string, type: string, sizeBytes: number, durationMs: number, renderBlocking: boolean }[]} */
  const resources = [];
  /** @type {Map<string, { name: string, resources: number, transferBytes: number, slowResources: number }>} */
  const plugins = new Map();
  for (const row of evidenceRows) {
    for (const resource of row.resources || []) {
      const plugin = wordpressPluginName(resource.url || "");
      if (!plugin) continue;
      const item = {
        plugin,
        url: resource.url,
        label: resource.label || plugin,
        type: resource.type || "resource",
        sizeBytes: Number(resource.sizeBytes || 0),
        durationMs: Number(resource.durationMs || 0),
        renderBlocking: isRenderBlockingResource(resource, row.scripts || [])
      };
      resources.push(item);
      const current = plugins.get(plugin) || { name: plugin, resources: 0, transferBytes: 0, slowResources: 0 };
      current.resources += 1;
      current.transferBytes += item.sizeBytes;
      if (item.durationMs >= 1000) current.slowResources += 1;
      plugins.set(plugin, current);
    }
  }
  return {
    resources: resources.slice(0, 50),
    plugins: [...plugins.values()].sort((a, b) => b.resources - a.resources || b.transferBytes - a.transferBytes)
  };
}

/** @type {[string, RegExp][]} */
const SHOPIFY_APP_HOSTS = [
  ["Klaviyo", /(^|\.)klaviyo\.com$/],
  ["Judge.me", /(^|\.)judge\.me$/],
  ["Yotpo", /(^|\.)yotpo\.com$/],
  ["Okendo", /(^|\.)okendo\.io$/],
  ["Loox", /(^|\.)loox\.io$/],
  ["Stamped", /(^|\.)stamped\.io$/],
  ["Reviews.io", /(^|\.)reviews\.io$/],
  ["Trustpilot", /(^|\.)trustpilot\.com$/],
  ["Privy", /(^|\.)privy\.com$/],
  ["Recharge", /(^|\.)rechargecdn\.com$|(^|\.)rechargepayments\.com$/],
  ["Rebuy", /(^|\.)rebuyengine\.com$/],
  ["Gorgias", /(^|\.)gorgias\.(chat|io)$/],
  ["Tidio", /(^|\.)tidio\.co$/],
  ["Smile.io", /(^|\.)smile\.io$|(^|\.)sweettooth\.io$/],
  ["Omnisend", /(^|\.)omnisend\.com$|(^|\.)omnisnippet1\.com$/],
  ["Postscript", /(^|\.)postscript\.io$/],
  ["Attentive", /(^|\.)attn\.tv$/],
  ["Justuno", /(^|\.)justuno\.com$/],
  ["Searchanise", /(^|\.)searchanise\.(com|io)$/],
  ["Boost Commerce", /(^|\.)boostcommerce\.(net|io)$|(^|\.)bc-solutions\.net$/],
  ["PageFly", /(^|\.)pagefly\.io$/],
  ["GemPages", /(^|\.)gempages\.net$/],
  ["Shogun", /(^|\.)getshogun\.com$/],
  ["Bold", /(^|\.)boldapps\.net$|(^|\.)boldcommerce\.com$/],
  ["Weglot", /(^|\.)weglot\.com$/],
  ["Growave", /(^|\.)growave\.io$/],
  ["Fera", /(^|\.)fera\.ai$/],
  ["Elfsight", /(^|\.)elfsight\.com$|(^|\.)elfsightcdn\.com$/],
  ["Lucky Orange", /(^|\.)luckyorange\.(com|net)$/],
  ["Hextom", /(^|\.)hextom\.com$/],
  ["Vitals", /(^|\.)vitals\.co$|(^|\.)appsolve\.io$/],
  ["Afterpay", /(^|\.)afterpay\.com$/],
  ["Klarna", /(^|\.)klarna\.com$|(^|\.)klarnaservices\.com$/],
  ["Sezzle", /(^|\.)sezzle\.com$/]
];

/** @param {string} [url] */
export function shopifyAppName(url = "") {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return "";
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "cdn.shopify.com" || host.endsWith(".myshopify.com") || parsed.pathname.startsWith("/cdn/")) {
    const extension = parsed.pathname.match(/\/extensions\/([0-9a-f-]{8,})\/([^/]+)\/assets\/([^/?#]+)/i);
    if (extension) {
      const handle = extension[2].replace(/-\d+$/, "");
      if (/[a-z]/i.test(handle) && !/^\d+(\.\d+)*$/.test(extension[2]))
        return handle.replace(/[-_]+/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
      return `App extension ${extension[1].slice(0, 8)} (${extension[3].replace(/\.(js|css)$/i, "")})`;
    }
    if (/\/shopifycloud\/shopify[_-]chat\//i.test(parsed.pathname)) return "Shopify Inbox";
    return "";
  }
  const proxied = parsed.pathname.match(/^\/apps\/([^/?#]+)/);
  if (proxied) return decodeURIComponent(proxied[1]).replace(/[-_]+/g, " ");
  return SHOPIFY_APP_HOSTS.find(([, pattern]) => pattern.test(host))?.[0] || "";
}

/** @param {EvidenceRow[]} [evidenceRows] */
function shopifyAppResources(evidenceRows = []) {
  /** @type {Map<string, ShopifyApp>} */
  const apps = new Map();
  /** @param {string} name */
  const entry = (name) => {
    if (!apps.has(name))
      apps.set(name, { name, resources: 0, scriptBytes: 0, styleBytes: 0, mainThreadMs: 0, pages: 0 });
    return /** @type {ShopifyApp} set just above when it was missing */ (apps.get(name));
  };
  for (const row of evidenceRows) {
    /** @type {Set<string>} */
    const seen = new Set();
    for (const resource of row.resources || []) {
      const name = shopifyAppName(resource.url || "");
      if (!name || !/^(script|stylesheet)$/.test(resource.type || "")) continue;
      const app = entry(name);
      app.resources += 1;
      if (resource.type === "script") app.scriptBytes += Number(resource.sizeBytes || 0);
      else app.styleBytes += Number(resource.sizeBytes || 0);
      seen.add(name);
    }
    for (const script of row.scriptMainThread || []) {
      const name = shopifyAppName(script.url || "");
      if (!name) continue;
      entry(name).mainThreadMs += Number(script.ms || 0);
      seen.add(name);
    }
    for (const name of seen) entry(name).pages += 1;
  }
  return {
    apps: [...apps.values()]
      .map((app) => ({
        ...app,
        perPageKb: Math.round((app.scriptBytes + app.styleBytes) / 1024 / Math.max(1, app.pages)),
        perPageMs: Math.round(app.mainThreadMs / Math.max(1, app.pages))
      }))
      .sort((a, b) => b.perPageMs - a.perPageMs || b.perPageKb - a.perPageKb)
  };
}

/** @param {ReturnType<typeof shopifyAppResources>} appResources */
function shopifyAppCheck(appResources) {
  const apps = appResources.apps;
  const heavy = apps.filter((app) => app.perPageMs >= 100 || app.perPageKb >= 100);
  const totalMs = apps.reduce((sum, app) => sum + app.perPageMs, 0);
  const totalKb = apps.reduce((sum, app) => sum + app.perPageKb, 0);
  return {
    status: /** @type {"needs_review" | "passed"} */ (
      heavy.length || totalMs >= 250 || totalKb >= 300 ? "needs_review" : "passed"
    ),
    appCount: apps.length,
    totalMs,
    totalKb,
    apps: apps.slice(0, 10)
  };
}

/** @param {string} [url] */
function wordpressPluginName(url = "") {
  const match = String(url || "").match(/\/wp-content\/plugins\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]).replace(/[-_]+/g, " ") : "";
}

/** @param {Partial<WaterfallResource>} [resource] @param {PageAsset[]} [scripts] */
function isRenderBlockingResource(resource = {}, scripts = []) {
  if (resource.renderBlockingStatus === "blocking") return true;
  if (resource.renderBlockingStatus === "non-blocking") return false;
  if (resource.type === "stylesheet") return true;
  if (resource.type !== "script") return false;
  /** @param {PageAsset} script @returns {script is Exclude<PageAsset, string>} */
  const isTag = (script) => Boolean(script && typeof script === "object" && script.src === resource.url);
  const tag = scripts.find(isTag);
  if (!tag) return false;
  return !tag.async && !tag.defer && String(tag.type || "").toLowerCase() !== "module";
}

/** @param {Partial<EvidenceRow>} [row] */
function isProductLikePage(row = {}) {
  if (hasSchema(row, "Product")) return true;
  if (PRODUCT_PATH_PATTERNS.some((pattern) => pattern.test(row.url || ""))) return true;
  const text = `${row.title} ${row.bodyText}`.toLowerCase();
  return /\b(add to cart|buy now|sku|sale price|regular price|out of stock|sold out)\b/.test(text);
}

/** @param {Partial<EvidenceRow>} [row] */
function isCategoryLikePage(row = {}) {
  if (CATEGORY_PATH_PATTERNS.some((pattern) => pattern.test(row.url || ""))) return true;
  const text = `${row.title} ${row.bodyText}`.toLowerCase();
  return /\b(filter by|sort by|products|collection|category)\b/.test(text);
}

/** @param {EvidenceRow[]} [productPages] */
function productSchemaCheck(productPages = []) {
  const missing = productPages.filter((row) => !hasSchema(row, "Product"));
  return {
    status: productPages.length ? (missing.length ? "needs_repair" : "passed") : "not_applicable",
    pagesChecked: productPages.length,
    pagesWithSchema: productPages.length - missing.length,
    missingPages: missing.map(pageSummary).slice(0, 10)
  };
}

/** @param {EvidenceRow[]} [productPages] @param {EvidenceRow[]} [categoryPages] */
function breadcrumbSchemaCheck(productPages = [], categoryPages = []) {
  const pages = uniqueRows([...productPages, ...categoryPages]);
  const missing = pages.filter((row) => !hasSchema(row, "BreadcrumbList"));
  return {
    status: pages.length ? (missing.length ? "needs_review" : "passed") : "not_applicable",
    pagesChecked: pages.length,
    pagesWithSchema: pages.length - missing.length,
    missingPages: missing.map(pageSummary).slice(0, 10)
  };
}

/** @param {EvidenceRow[]} [evidenceRows] */
function facetedNavigationCheck(evidenceRows = []) {
  /** @type {PlatformLink[]} */
  const links = [];
  for (const row of evidenceRows) {
    for (const link of row.links || []) {
      const href = link.href || "";
      if (!isFacetedUrl(href)) continue;
      links.push({ pageUrl: row.pageUrl, pageLabel: row.label, href, text: cleanText(link.text || "", 80) });
    }
  }
  return { status: links.length ? "needs_review" : "passed", links: dedupeBy(links, (link) => link.href).slice(0, 20) };
}

/** @param {EvidenceRow[]} [categoryPages] */
function categoryContentCheck(categoryPages = []) {
  const thin = categoryPages.filter((row) => row.wordCount > 0 && row.wordCount < 120);
  return { status: thin.length ? "needs_review" : "passed", thinPages: thin.map(pageSummary).slice(0, 10) };
}

/** @param {EvidenceRow[]} [productPages] */
function outOfStockCheck(productPages = []) {
  const pages = productPages.filter((row) => /\b(out of stock|sold out|unavailable)\b/i.test(row.bodyText || ""));
  return { status: pages.length ? "needs_review" : "passed", pages: pages.map(pageSummary).slice(0, 10) };
}

/** @param {EvidenceRow[]} [evidenceRows] */
function wordpressArchiveCheck(evidenceRows = []) {
  /** @type {PlatformLink[]} */
  const links = [];
  for (const row of evidenceRows) {
    for (const link of row.links || []) {
      const href = link.href || "";
      if (!WORDPRESS_ARCHIVE_PATTERNS.some((pattern) => pattern.test(href))) continue;
      links.push({ pageUrl: row.pageUrl, pageLabel: row.label, href, text: cleanText(link.text || "", 80) });
    }
  }
  return { status: links.length ? "needs_review" : "passed", links: dedupeBy(links, (link) => link.href).slice(0, 20) };
}

/** @type {Record<CrawlWasteKind, (url: URL) => boolean>} */
const CRAWL_WASTE = {
  attachments: (url) => /\/attachment\/|[?&]attachment_id=/i.test(url.pathname + url.search),
  feeds: (url) =>
    /[?&]feed=/i.test(url.search) || (/\/feed\/?$/i.test(url.pathname) && !/^\/feed\/?$/i.test(url.pathname)),
  replytocom: (url) => /[?&]replytocom=/i.test(url.search)
};

/** @param {EvidenceRow[]} [evidenceRows] */
function wordpressCrawlCleanupCheck(evidenceRows = []) {
  /** @type {Record<CrawlWasteKind, string[]>} */
  const found = { attachments: [], feeds: [], replytocom: [] };
  /** @type {Set<string>} */
  const seen = new Set();
  const hrefs = evidenceRows.flatMap((row) => [row.url, ...(row.links || []).map((link) => link.href || "")]);
  const host = (() => {
    try {
      return new URL(evidenceRows[0]?.url || "").host;
    } catch {
      return "";
    }
  })();
  for (const href of hrefs) {
    let url;
    try {
      url = new URL(href);
    } catch {
      continue;
    }
    if (url.host !== host || seen.has(url.href)) continue;
    seen.add(url.href);
    for (const [
      kind,
      test
    ] of /** @type {[CrawlWasteKind, (url: URL) => boolean][]} Object.entries keeps the keys of CRAWL_WASTE */ (
      Object.entries(CRAWL_WASTE)
    )) {
      if (test(url) && found[kind].length < 10) found[kind].push(url.href);
    }
  }
  const total = found.attachments.length + found.feeds.length + found.replytocom.length;
  return { status: /** @type {"needs_review" | "passed"} */ (total ? "needs_review" : "passed"), ...found };
}

/** @param {ReturnType<typeof wordpressPluginResources>} pluginResources */
function wordpressPluginCheck(pluginResources) {
  const blockingUrls = new Set(
    pluginResources.resources.filter((resource) => resource.renderBlocking).map((resource) => resource.url)
  );
  const pluginCount = pluginResources.plugins.length;
  const resourceCount = pluginResources.resources.length;
  return {
    status: pluginCount >= 5 || resourceCount >= 10 || blockingUrls.size >= 4 ? "needs_review" : "passed",
    pluginCount,
    resourceCount,
    blockingResources: pluginResources.resources.filter((resource) => blockingUrls.has(resource.url)).slice(0, 10),
    plugins: pluginResources.plugins.slice(0, 10)
  };
}

/** @param {boolean} wordpressDetected @param {SeoPlugin[]} seoPlugins @param {EvidenceRow[]} [evidenceRows] */
function wordpressSeoPluginCheck(wordpressDetected, seoPlugins, evidenceRows = []) {
  if (!wordpressDetected) return { status: "not_applicable", plugins: [] };
  const hasCoreSeoTags = evidenceRows.some((row) => row.canonical && row.description);
  return {
    status: seoPlugins.length || hasCoreSeoTags ? "passed" : "needs_review",
    plugins: seoPlugins,
    hasCoreSeoTags
  };
}

/** @param {{ checks: PlatformChecks, wordpressDetected: boolean, shopifyDetected: boolean, ecommerceDetected: boolean }} input */
function platformRepairOpportunities({ checks, wordpressDetected, shopifyDetected, ecommerceDetected }) {
  /** @type {(PlatformRepairInput & { priority: number, confidence: string, estimatedEffort: string, workType: string, acceptance: string })[]} */
  const items = [];
  /** @param {PlatformRepairInput} item */
  const add = (item) => {
    items.push({
      priority: items.length + 1,
      confidence: item.confidence || "needs-review",
      estimatedEffort: item.estimatedEffort || "30-90 min",
      workType: item.workType || "technical",
      acceptance: item.acceptance || "Rerun the audit. This problem no longer shows.",
      ...item
    });
  };

  if (ecommerceDetected && checks.productSchema.status === "needs_repair") {
    add({
      severity: "warning",
      title: "Ecommerce product pages are missing Product schema",
      proof: `${checks.productSchema.missingPages.length} product-like page${checks.productSchema.missingPages.length === 1 ? "" : "s"} lacked rendered Product schema, including ${checks.productSchema.missingPages[0]?.url || "a product page"}.`,
      fix: "Add Product schema with the name, image, price, stock status and offer details shown on the product page.",
      workType: "code",
      acceptance: "Product pages have valid Product JSON-LD that matches the price and stock status shown."
    });
  }

  if (ecommerceDetected && checks.breadcrumbSchema.status === "needs_review") {
    add({
      severity: "notice",
      title: "Ecommerce pages lack BreadcrumbList schema",
      proof: `${checks.breadcrumbSchema.missingPages.length} product or category page${checks.breadcrumbSchema.missingPages.length === 1 ? "" : "s"} lacked rendered BreadcrumbList schema.`,
      fix: "Add visible breadcrumbs (Home > Category > Product) and BreadcrumbList schema that matches them.",
      workType: "code"
    });
  }

  if (ecommerceDetected && checks.facetedNavigation.links.length) {
    add({
      severity: "warning",
      title: "Faceted or variant URLs are crawlable",
      proof: `${checks.facetedNavigation.links.length} filter, sort, pagination, or variant URL${checks.facetedNavigation.links.length === 1 ? "" : "s"} appeared in rendered links, including ${checks.facetedNavigation.links[0].href}.`,
      fix: "Decide which filtered URLs should be in search. Point the rest at the plain category or product URL with a canonical tag, and block or noindex filter parameters that only waste crawling.",
      estimatedEffort: "1-3 hours"
    });
  }

  if (ecommerceDetected && checks.categoryContent.thinPages.length) {
    add({
      severity: "notice",
      title: "Thin ecommerce category content",
      proof: `${checks.categoryContent.thinPages.length} category-like page${checks.categoryContent.thinPages.length === 1 ? "" : "s"} had very little rendered text.`,
      fix: "Add category text that helps shoppers choose: buying tips, common questions (FAQs) and internal links to related products.",
      workType: "content"
    });
  }

  if (ecommerceDetected && checks.outOfStock.pages.length) {
    add({
      severity: "notice",
      title: "Out-of-stock product handling needs review",
      proof: `${checks.outOfStock.pages.length} product-like page${checks.outOfStock.pages.length === 1 ? "" : "s"} contained sold-out or unavailable language.`,
      fix: "If an item is only out of stock for now, keep the page in search and show alternatives. If it's discontinued, redirect it or set a canonical to the closest replacement.",
      workType: "review"
    });
  }

  if (wordpressDetected && checks.wordpressArchives.links.length) {
    add({
      severity: "notice",
      title: "WordPress archive URLs are crawlable",
      proof: `${checks.wordpressArchives.links.length} category, tag, author, or date archive URL${checks.wordpressArchives.links.length === 1 ? "" : "s"} appeared in rendered links, including ${checks.wordpressArchives.links[0].href}.`,
      fix: "Noindex thin tag, date and author archives. Add unique text to archives you want in search, and keep important categories in your navigation.",
      estimatedEffort: "30-90 min"
    });
  }

  if (wordpressDetected && checks.wordpressCrawlCleanup?.status === "needs_review") {
    const cleanup = checks.wordpressCrawlCleanup;
    const parts = [
      cleanup.attachments.length &&
        `${cleanup.attachments.length} attachment page${cleanup.attachments.length === 1 ? "" : "s"}`,
      cleanup.feeds.length && `${cleanup.feeds.length} post or comment feed${cleanup.feeds.length === 1 ? "" : "s"}`,
      cleanup.replytocom.length &&
        `${cleanup.replytocom.length} ?replytocom link${cleanup.replytocom.length === 1 ? "" : "s"}`
    ].filter(Boolean);
    const sample = cleanup.attachments[0] || cleanup.feeds[0] || cleanup.replytocom[0];
    add({
      severity: "notice",
      title: "WordPress crawl waste: attachment pages, feeds or reply links",
      proof: `Crawlers can reach ${parts.join(", ")}, including ${sample}.`,
      fix: "Redirect attachment pages to the post they belong to, mark post and comment feeds noindex, and drop ?replytocom from reply links. The SEO Fix Kit Connector plugin does all three in one switch, with undo.",
      estimatedEffort: "5 min"
    });
  }

  if (wordpressDetected && checks.wordpressPlugins.status === "needs_review") {
    add({
      severity: "warning",
      title: "WordPress plugin resources may be slowing the page",
      proof: `${checks.wordpressPlugins.resourceCount} plugin resource${checks.wordpressPlugins.resourceCount === 1 ? "" : "s"} from ${checks.wordpressPlugins.pluginCount} plugin${checks.wordpressPlugins.pluginCount === 1 ? "" : "s"} loaded in the rendered browser.`,
      fix: "Turn off plugins you don't use, load plugin files only on pages that need them, and defer plugin scripts the first view doesn't need.",
      estimatedEffort: "1-3 hours"
    });
  }

  if (shopifyDetected && checks.shopifyApps.status === "needs_review") {
    const named = checks.shopifyApps.apps
      .slice(0, 5)
      .map(
        (app) => `${app.name} (${app.perPageKb} KB${app.perPageMs ? `, ${app.perPageMs} ms main thread` : ""} per page)`
      );
    add({
      severity: "warning",
      title: "Shopify apps are slowing your store",
      proof: `${checks.shopifyApps.appCount} app${checks.shopifyApps.appCount === 1 ? "" : "s"} ${forCount(checks.shopifyApps.appCount, "adds", "add")} about ${checks.shopifyApps.totalKb} KB of scripts and styles${checks.shopifyApps.totalMs ? ` and ${checks.shopifyApps.totalMs} ms of main-thread work` : ""} to each page. Heaviest: ${named.join(", ")}.`,
      fix: "Remove apps you no longer use (and delete the code they left in your theme), turn off app embeds on pages that don't need them in the theme editor, and ask the heaviest app's developer for a lighter, deferred embed or switch to a lighter app.",
      estimatedEffort: "1-3 hours"
    });
  }

  if (wordpressDetected && checks.wordpressSeoPlugin.status === "needs_review") {
    add({
      severity: "notice",
      title: "WordPress SEO plugin configuration was not proven",
      proof:
        "The page runs on WordPress, but we found no known SEO plugin and no canonical tag plus meta description pair.",
      fix: "Set up Yoast, Rank Math, AIOSEO or a similar plugin to output canonical tags, meta descriptions, robots rules and sitemaps.",
      workType: "review"
    });
  }

  return items;
}

/** @param {string} [value] */
function isFacetedUrl(value = "") {
  try {
    const url = new URL(value);
    if (!url.search) return false;
    for (const key of url.searchParams.keys()) {
      if (FACET_PARAM_NAMES.has(key.toLowerCase())) return true;
      if (/^(filter|attribute|pa_|utm_)/i.test(key)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** @param {{ schemaTypes?: unknown[] }} row @param {string} type */
function hasSchema(row, type) {
  const expected = String(type || "").toLowerCase();
  return (row.schemaTypes || []).some((item) => String(item || "").toLowerCase() === expected);
}

/** @param {Partial<EvidenceRow>} [row] */
const pageSummary = (row = {}) => ({
  url: row.pageUrl || row.url || "",
  label: row.label || pathLabel(row.pageUrl || row.url || ""),
  title: row.title || "",
  wordCount: row.wordCount || 0
});

/** @param {EvidenceRow[]} [rows] */
function uniqueRows(rows = []) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = row.pageUrl || row.url || "";
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** @template T @param {T[]} items @param {(item: T) => unknown} keyFn */
function dedupeBy(items = [], keyFn) {
  const seen = new Set();
  return items.filter((item) => {
    const key = keyFn(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** @param {unknown} numerator @param {unknown} denominator */
function percent(numerator, denominator) {
  const top = Number(numerator || 0);
  const bottom = Number(denominator || 0);
  if (!bottom) return 0;
  return Math.round((top / bottom) * 100);
}

/** @param {unknown} [value] */
const cleanEvidence = (value = "") => cleanText(String(value || "").replace(/\s+/g, " "), 180);
