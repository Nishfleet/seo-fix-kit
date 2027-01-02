import { isBotWall } from "./bot-walls.js";
import { CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES, CRAWLRAVEN_PUBLIC_CRAWL_PAGES } from "./crawl-depth.js";
import { fetchPublicUrl } from "./url-safety.js";
import { cleanText } from "./text.js";
import { parseNewsSitemapBlock } from "./vertical-rules.js";
import { absoluteUrl, parseUrl, stripHash } from "./url.js";
import { normalizeHttpUrl } from "./url-safety.js";
import { forCount } from "./for-count.js";

const DEFAULT_MAX_SITEMAPS = 500;
const FETCH_TIMEOUT_MS = 7000;
const MAX_SITEMAP_BYTES = 20_000_000;

/** @typedef {import("./audit/types").FetchedText} FetchedText */
/** @typedef {import("./audit/types").AuditFetcher} AuditFetcher */
/** @typedef {import("./audit/types").PrivateDnsGuard} PrivateDnsGuard */
/** @typedef {import("./vertical-rules.js").NewsEntry} NewsEntry */
/** @typedef {{ hreflang: string, href: string }} SitemapAlternate */
/** @typedef {{ loc: string, lastmod: string, images: number, videos: number, news: NewsEntry | null, alternates: SitemapAlternate[] }} SitemapUrl */
/** @typedef {{ type: string, urls: SitemapUrl[], sitemaps: { loc: string, lastmod: string }[], error: string }} ParsedSitemap */
/** @typedef {{ source: string, parent?: string, ignoredVia?: string }} SitemapOrigin */
/** @typedef {{ url: string, ok?: boolean, status?: number | null, source: string, parent?: string, contentType?: string, html?: boolean, challenged?: boolean, nestedIndex?: boolean, ignoredVia?: string, type: string, urlCount: number, oversized: boolean, partial?: boolean, childSitemapCount: number, newsCount?: number, error: string, ignoredUrlCount?: number }} SitemapEntry */
/** @typedef {{ url: string, lastmod: string, news?: NewsEntry, alternates?: SitemapAlternate[] }} InventoryUrl */
/** @typedef {{ url?: string, ok?: boolean } | null} SitemapCheck */
/** @typedef {{ allowPrivate?: boolean, privateAddressResolver?: PrivateDnsGuard | null }} FetchAccess */
/** @typedef {FetchAccess & { maxUrls?: number, maxSitemaps?: number, fetcher?: AuditFetcher, robots?: FetchedText | null, sitemap?: SitemapCheck, pages?: { url?: string }[] | Promise<{ url?: string }[] | null> | null, includeUrls?: boolean }} CrawlInventoryOptions */

/** @param {string} [startUrl] @param {CrawlInventoryOptions} [options] */
export async function buildCrawlInventory(startUrl = "", options = {}) {
  const start = parseUrl(startUrl);
  if (!start)
    return {
      status: "skipped",
      source: "robots-and-sitemaps",
      summary: { urlsDiscovered: 0 },
      seeds: [],
      sitemaps: [],
      sampleUrls: [],
      warnings: ["Invalid start URL."]
    };

  const maxUrls = clampPositive(options.maxUrls || CRAWLRAVEN_PUBLIC_CRAWL_PAGES, CRAWLRAVEN_PUBLIC_CRAWL_PAGES);
  const maxSitemaps = clampPositive(options.maxSitemaps || DEFAULT_MAX_SITEMAPS, 5000);
  const targetHost = normalizedHost(start.href);
  const fetcher = options.fetcher;
  const seeds = sitemapSeeds(start, options.robots, options.sitemap);
  const robotsNamed = new Set(robotsSitemapSeeds(start, options.robots));

  /** @type {Map<string, SitemapOrigin>} */
  const origins = new Map(seeds.map((url) => [url, { source: robotsNamed.has(url) ? "robots" : "default" }]));
  const queue = [...seeds];
  /** @type {Map<string, number>} */
  const ignoredByIndex = new Map();
  /** @type {Set<string>} */
  const seenSitemaps = new Set();
  /** @type {Map<string, string>} */
  const seenUrls = new Map();
  /** @type {string[]} */
  const duplicateUrls = [];
  let imageEntries = 0;
  let videoEntries = 0;
  /** @type {InventoryUrl[]} */
  const urls = [];
  /** @type {SitemapEntry[]} */
  const sitemaps = [];
  /** @type {string[]} */
  const warnings = [];
  let truncated = false;
  let offHostUrlsIgnored = 0;

  while (queue.length && seenSitemaps.size < maxSitemaps && urls.length < maxUrls) {
    const sitemapUrl = /** @type {string} */ (queue.shift());
    const normalizedSitemap = normalizeHttpUrl(sitemapUrl);
    if (!normalizedSitemap || seenSitemaps.has(normalizedSitemap)) continue;
    if (!sameHost(normalizedSitemap, start.href)) {
      warnings.push(`Skipped off-host sitemap ${normalizedSitemap}.`);
      continue;
    }
    seenSitemaps.add(normalizedSitemap);

    const fetched = await fetchSitemap(normalizedSitemap, fetcher, {
      allowPrivate: options.allowPrivate,
      privateAddressResolver: options.privateAddressResolver
    });
    const parsed = parseSitemap(fetched.body || "", normalizedSitemap);
    const partial = (fetched.body || "").length >= MAX_SITEMAP_BYTES;
    if (partial) {
      truncated = true;
      warnings.push(
        `${normalizedSitemap} is over ${MAX_SITEMAP_BYTES / 1_000_000} MB, so only its first ${parsed.urls.length} ${forCount(parsed.urls.length, "URL was", "URLs were")} read.`
      );
    }
    const origin = origins.get(sitemapUrl) || origins.get(normalizedSitemap) || { source: "default" };

    const nestedIndex = origin.source === "index" && !origin.ignoredVia && parsed.type === "sitemapindex";
    const ignoredVia = origin.ignoredVia || (nestedIndex ? normalizedSitemap : "");
    const html = !parsed.urls.length && !parsed.sitemaps.length && looksLikeHtml(fetched);
    sitemaps.push({
      url: normalizedSitemap,
      ok: fetched.ok,
      status: fetched.status,
      source: origin.source,
      ...(origin.parent ? { parent: origin.parent } : {}),
      ...(fetched.contentType ? { contentType: fetched.contentType } : {}),
      ...(html ? { html: true } : {}),
      ...(html && isBotWall(fetched) ? { challenged: true } : {}),
      ...(nestedIndex ? { nestedIndex: true } : {}),
      ...(origin.ignoredVia ? { ignoredVia: origin.ignoredVia } : {}),
      type: parsed.type,
      urlCount: parsed.urls.length,
      oversized: parsed.urls.length > 50_000,
      ...(partial ? { partial: true } : {}),
      childSitemapCount: parsed.sitemaps.length,
      ...(parsed.urls.some((item) => item.news) ? { newsCount: parsed.urls.filter((item) => item.news).length } : {}),
      error: fetched.error || (html ? "Returned an HTML page, not a sitemap." : parsed.error) || ""
    });
    if (!fetched.ok) {
      warnings.push(`${normalizedSitemap} returned ${fetched.status || fetched.error || "no response"}.`);
      continue;
    }

    for (const child of parsed.sitemaps) {
      if (seenSitemaps.size + queue.length >= maxSitemaps) {
        truncated = true;
        break;
      }
      if (sameHost(child.loc, start.href)) {
        queue.push(child.loc);
        if (!origins.has(child.loc))
          origins.set(child.loc, {
            source: "index",
            parent: normalizedSitemap,
            ...(ignoredVia ? { ignoredVia } : {})
          });
      } else {
        offHostUrlsIgnored += 1;
        warnings.push(`Skipped off-host child sitemap ${child.loc}.`);
      }
    }

    if (ignoredVia) {
      ignoredByIndex.set(ignoredVia, (ignoredByIndex.get(ignoredVia) || 0) + parsed.urls.length);
      continue;
    }

    for (const item of parsed.urls) {
      if (urls.length >= maxUrls) {
        truncated = true;
        break;
      }
      const normalizedUrl = normalizeHttpUrl(item.loc);
      if (!normalizedUrl || normalizedHost(normalizedUrl) !== targetHost) {
        offHostUrlsIgnored += 1;
        if (item.loc) warnings.push(`Skipped off-host URL ${item.loc}.`);
        continue;
      }
      const earlier = seenUrls.get(normalizedUrl);
      if (earlier !== undefined) {
        if (earlier !== normalizedSitemap && duplicateUrls.length < 20) duplicateUrls.push(normalizedUrl);
        continue;
      }
      seenUrls.set(normalizedUrl, normalizedSitemap);
      imageEntries += item.images;
      videoEntries += item.videos;
      urls.push({
        url: normalizedUrl,
        lastmod: cleanText(item.lastmod || "", 80),
        ...(item.news ? { news: item.news } : {}),
        ...(item.alternates.length ? { alternates: item.alternates.slice(0, 50) } : {})
      });
    }
  }

  if (queue.length || seenSitemaps.size >= maxSitemaps) truncated = true;
  for (const entry of sitemaps) if (entry.nestedIndex) entry.ignoredUrlCount = ignoredByIndex.get(entry.url) || 0;
  const pages = (await options.pages) || [];
  const renderedUrls = new Set(pages.map((page) => stripHash(page.url || "")));
  const renderedInventoryUrls = urls.filter((item) => renderedUrls.has(stripHash(item.url))).length;
  const summary = {
    urlsDiscovered: urls.length,
    inventoryLimit: maxUrls,
    sitemapsFetched: sitemaps.length,
    sitemapSeeds: seeds.length,
    renderedPagesCovered: renderedInventoryUrls,
    renderedPagesScanned: pages.length,
    coveragePercent: urls.length ? Math.round((renderedInventoryUrls / urls.length) * 100) : 0,
    uncrawledInventoryUrls: Math.max(urls.length - renderedInventoryUrls, 0),
    truncated,
    offHostUrlsIgnored,
    imageEntries,
    videoEntries,
    hreflangEntries: urls.filter((item) => item.alternates).length,
    ...lastmodStats(urls),
    crawlRavenPublicPages: CRAWLRAVEN_PUBLIC_CRAWL_PAGES,
    crawlRavenEnterprisePages: CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES
  };

  return {
    status: urls.length ? "ready" : "empty",
    source: "robots-and-sitemaps",
    note: "Lists up to 50,000 URLs from your sitemaps. Only the pages loaded in this audit are checked for problems.",
    summary,
    seeds,
    sitemaps,
    urls: options.includeUrls ? urls : undefined,
    sampleUrls: urls.slice(0, 50).map(({ url, lastmod }) => ({ url, lastmod })),
    duplicateUrls,
    repairOpportunities: [],
    warnings: [...new Set(warnings)].slice(0, 20)
  };
}

/** @param {{ status?: string, summary?: { urlsDiscovered?: number, inventoryLimit?: number, sitemapsFetched?: number, renderedPagesCovered?: number, uncrawledInventoryUrls?: number, truncated?: boolean }, warnings?: string[] }} [inventory] */
export function crawlInventoryBriefLines(inventory = {}) {
  if (!["ready", "empty"].includes(/** @type {string} */ (inventory.status))) return [];
  const summary = inventory.summary || {};
  const lines = [
    "## Crawl inventory",
    "",
    `Sitemap URLs discovered: ${summary.urlsDiscovered || 0}`,
    `Inventory cap: ${summary.inventoryLimit || CRAWLRAVEN_PUBLIC_CRAWL_PAGES}`,
    `Sitemaps fetched: ${summary.sitemapsFetched || 0}`,
    `Rendered proof pages overlapping inventory: ${summary.renderedPagesCovered || 0}/${summary.urlsDiscovered || 0}`,
    `Unrendered inventory URLs: ${summary.uncrawledInventoryUrls || 0}`,
    `Truncated by inventory cap: ${summary.truncated ? "yes" : "no"}`,
    ""
  ];
  if (inventory.warnings?.length) {
    lines.push("### Inventory warnings", "");
    for (const warning of inventory.warnings.slice(0, 8)) {
      lines.push(`- ${warning}`);
    }
    lines.push("");
  }
  return lines;
}

/** @param {URL} start @param {FetchedText | null} [robots] */
function robotsSitemapSeeds(start, robots = {}) {
  return sitemapLocationsFromRobots(robots?.body || "")
    .map((loc) => absoluteUrl(loc, start.origin))
    .filter((absolute) => absolute && sameHost(absolute, start.href))
    .map(normalizeHttpUrl)
    .filter(Boolean);
}

/** @param {URL} start @param {FetchedText | null} [robots] @param {SitemapCheck} [sitemap] */
function sitemapSeeds(start, robots = {}, sitemap = {}) {
  const seeds = new Set(robotsSitemapSeeds(start, robots));
  if (sitemap?.url && sitemap.ok) seeds.add(normalizeHttpUrl(sitemap.url));
  seeds.add(new URL("/sitemap.xml", start.origin).href);
  return [...seeds].filter(Boolean);
}

/** @param {string} url @param {AuditFetcher | undefined} fetcher @param {FetchAccess} [options] @returns {Promise<FetchedText & { headers?: Record<string, string> }>} */
async function fetchSitemap(url, fetcher, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      url,
      {
        headers: {
          accept: "application/xml,text/xml,text/plain,*/*",
          "user-agent": "SEOFixKit/0.9 (+https://seofixkit.com/bot; crawl-inventory)"
        },
        signal: controller.signal
      },
      { allowPrivate: options.allowPrivate, privateAddressResolver: options.privateAddressResolver }
    );
    const contentType = response.headers?.get?.("content-type") || "";
    const body = await sitemapBody(response, contentType, url);
    const headers = Object.fromEntries(response.headers?.entries?.() || []);
    return { ok: response.ok, status: response.status, body, contentType, headers };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      body: "",
      error: /** @type {Error | undefined} */ (error)?.message || "Could not fetch sitemap."
    };
  } finally {
    clearTimeout(timeout);
  }
}

const GZIP_TYPE = /gzip|octet-stream|x-compress/i;

/** @param {Response} response @param {string} contentType @param {string} url */
async function sitemapBody(response, contentType, url) {
  const textual = contentType.includes("xml") || contentType.includes("text") || contentType === "";
  const maybeGzip = GZIP_TYPE.test(contentType) || /\.gz(?:$|[?#])/i.test(String(url));
  if (typeof response.arrayBuffer !== "function")
    return textual ? (await response.text()).slice(0, MAX_SITEMAP_BYTES) : "";
  if (!textual && !maybeGzip) return "";
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return gunzipText(bytes);
  if (!textual && !/octet-stream/i.test(contentType)) return "";
  return new TextDecoder().decode(bytes.subarray(0, MAX_SITEMAP_BYTES));
}

/** @param {Uint8Array} bytes */
async function gunzipText(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < MAX_SITEMAP_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return text.slice(0, MAX_SITEMAP_BYTES);
  } finally {
    reader.cancel().catch(() => {});
  }
  return text.slice(0, MAX_SITEMAP_BYTES);
}

/** @param {{ body?: string, contentType?: string }} [fetched] */
const looksLikeHtml = ({ body = "", contentType = "" } = {}) =>
  /text\/html|application\/xhtml/i.test(contentType) ||
  /^\s*(?:<!doctype html|<html\b)/i.test(String(body).slice(0, 2000));

/** @type {Omit<SitemapUrl, "loc">} */
const plainUrl = { images: 0, videos: 0, news: null, alternates: [], lastmod: "" };

/** @param {unknown} [xml] @param {string} [baseUrl] @returns {ParsedSitemap} */
export function parseSitemap(xml = "", baseUrl = "") {
  const text = String(xml || "");
  if (!text.trim()) return { type: "empty", urls: [], sitemaps: [], error: "Sitemap body was empty." };
  if (!text.includes("<")) {
    const urls = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^https?:\/\/\S+$/i.test(line))
      .map((loc) => ({ ...plainUrl, loc }));
    return { type: "text", urls, sitemaps: [], error: urls.length ? "" : "No sitemap URLs were parsed." };
  }
  const sitemaps = [...text.matchAll(/<sitemap\b[\s\S]*?<\/sitemap>/gi)]
    .map((block) => ({ loc: absoluteUrl(tagValue(block[0], "loc"), baseUrl), lastmod: tagValue(block[0], "lastmod") }))
    .filter((item) => item.loc);
  const feed = parseFeed(text, baseUrl);
  if (feed) return feed;
  const urls = [...text.matchAll(/<url\b[\s\S]*?<\/url>/gi)]
    .map((block) => ({
      loc: absoluteUrl(tagValue(block[0], "loc"), baseUrl),
      lastmod: tagValue(block[0], "lastmod"),
      images: (block[0].match(/<image:image\b/gi) || []).length,
      videos: (block[0].match(/<video:video\b/gi) || []).length,
      news: parseNewsSitemapBlock(block[0]),
      alternates: [...block[0].matchAll(/<xhtml:link\b[^>]*>/gi)]
        .map((link) => ({
          hreflang: link[0].match(/hreflang=["']([^"']+)["']/i)?.[1] || "",
          href: absoluteUrl(decodeXml(link[0].match(/href=["']([^"']+)["']/i)?.[1] || ""), baseUrl)
        }))
        .filter((link) => link.hreflang && link.href)
    }))
    .filter((item) => item.loc);
  return {
    type: sitemaps.length ? "sitemapindex" : "urlset",
    urls,
    sitemaps,
    error: !urls.length && !sitemaps.length ? "No sitemap URLs were parsed." : ""
  };
}

/** @param {string} text @param {string} baseUrl @returns {ParsedSitemap | null} */
function parseFeed(text, baseUrl) {
  const head = text.slice(0, 4000);
  const rss = /<rss\b|<rdf:RDF\b/i.test(head);
  const atom = !rss && /<feed\b[^>]*>/i.test(head) && !/<urlset\b|<sitemapindex\b/i.test(head);
  if (!rss && !atom) return null;
  const urls = rss
    ? [...text.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((block) => ({
        ...plainUrl,
        loc: absoluteUrl(tagValue(block[0], "link"), baseUrl),
        lastmod: tagValue(block[0], "pubDate") || tagValue(block[0], "dc:date")
      }))
    : [...text.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((block) => ({
        ...plainUrl,
        loc: absoluteUrl(decodeXml(atomLink(block[0])), baseUrl),
        lastmod: tagValue(block[0], "updated") || tagValue(block[0], "published")
      }));
  const found = urls.filter((item) => item.loc);
  return {
    type: rss ? "rss" : "atom",
    urls: found,
    sitemaps: [],
    error: found.length ? "" : "No sitemap URLs were parsed."
  };
}

/** @param {string} block */
function atomLink(block) {
  const links = [...block.matchAll(/<link\b[^>]*>/gi)].map((link) => link[0]);
  const pick = links.find((link) => !/rel=["']/i.test(link) || /rel=["']alternate["']/i.test(link)) || "";
  return pick.match(/href=["']([^"']+)["']/i)?.[1] || "";
}

/** @param {unknown} [body] */
export const sitemapLocationsFromRobots = (body = "") =>
  String(body || "")
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*sitemap\s*:\s*(\S+)/i)?.[1] || "")
    .filter(Boolean);

function tagValue(block = "", tag = "") {
  const match = String(block).match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return decodeXml(match?.[1] || "").trim();
}

const decodeXml = (value = "") =>
  String(value)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

const sameHost = (left = "", right = "") => normalizedHost(left) === normalizedHost(right);

function normalizedHost(value = "") {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** @param {unknown} value @param {number} max */
function clampPositive(value, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return max;
  return Math.min(Math.max(Math.round(parsed), 1), max);
}

/** @param {({ lastmod?: unknown } | null | undefined)[]} [urls] */
export function lastmodStats(urls = []) {
  /** @type {Map<string, number>} */
  const days = new Map();
  let withLastmod = 0;
  let newest = "";
  for (const item of urls) {
    const day = String(item?.lastmod || "")
      .trim()
      .slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) continue;
    withLastmod += 1;
    days.set(day, (days.get(day) || 0) + 1);
    if (day > newest) newest = day;
  }
  let topDay = "";
  let topCount = 0;
  for (const [day, count] of days) {
    if (count > topCount || (count === topCount && day > topDay)) {
      topDay = day;
      topCount = count;
    }
  }
  return {
    urlsWithLastmod: withLastmod,
    newestLastmod: newest,
    topLastmodDate: topDay,
    topLastmodShare: withLastmod ? Math.round((topCount / withLastmod) * 100) : 0
  };
}
