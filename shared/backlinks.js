import { registrableDomain } from "./link-graph.js";

export const BACKLINKS_PREFIX = "backlinks";
export const BACKLINKS_POINTER_KEY = `${BACKLINKS_PREFIX}/current.json`;
export const BACKLINKS_TARGETS_KEY = `${BACKLINKS_PREFIX}/targets.json`;
export const BACKLINKS_PER_DOMAIN = 1000;
export const BACKLINKS_SHOWN = 50;
export const BACKLINK_TARGETS_MAX = 5000;
export const BACKLINK_TARGET_DAYS = 120;

export const BACKLINKS_LIVE_PREFIX = `${BACKLINKS_PREFIX}/live`;
export const NEWS_PROGRESS_KEY = `${BACKLINKS_PREFIX}/news/progress.json`;
export const OWN_BACKLINK_TARGET = "seofixkit.com";

/** @param {{ domains?: object }} stored the targets file paid audits write
 * @param {string} [extra] BACKLINKS_EXTRA_TARGETS
 * @returns {string[]} the domains the link jobs scan: stored targets, extra targets and always our own site, so the
 *   jobs keep our own backlink data fresh and never run with nothing to do
 */
export function backlinkTargetDomains(stored = {}, extra = "") {
  return [
    ...new Set([...Object.keys(stored?.domains || {}), ...String(extra || "").split(/[\s,]+/), OWN_BACKLINK_TARGET])
  ].filter(Boolean);
}
export const NEWS_LINKS_DAYS = 120;
export const NEWS_LINKS_KEEP = 1000;

/** @param {string} domain */
export function newsLinksKey(domain) {
  return `${BACKLINKS_PREFIX}/news/${domain}.json.gz`;
}

/** @param {string} crawl */
export function backlinksProgressKey(crawl) {
  return `${BACKLINKS_PREFIX}/${crawl}/progress.json`;
}

/** @param {string} domain */
export function backlinksLiveKey(domain) {
  return `${BACKLINKS_LIVE_PREFIX}/${domain}.json.gz`;
}

/** @param {string} crawl
 * @param {string} domain */
export function backlinksKey(crawl, domain) {
  return `${BACKLINKS_PREFIX}/${crawl}/${domain}.json.gz`;
}

/** @param {unknown} value
 * @param {string} [base]
 * @returns {URL | null} */
function cleanUrl(value, base = undefined) {
  try {
    const url = new URL(String(value || "").trim(), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return url.href.length <= 500 ? url : null;
  } catch {
    return null;
  }
}

const ASSET_HOST_LABEL =
  /^(?:cdn\d*|assets?\d*|static\d*|statics|img\d*|images?\d*|media\d*|files|uploads?|storage|res|fonts?|videos?|dl|download)$/;
const ASSET_PATH =
  /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|heic|mp4|webm|mov|m4v|mp3|wav|ogg|woff2?|ttf|otf|eot|css|js|mjs|map|wasm)$/i;

/** @param {unknown} value */
export function isAssetUrl(value) {
  let url;
  try {
    url = value instanceof URL ? value : new URL(String(value || ""));
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const domain = registrableDomain(host);
  if (domain && host !== domain) {
    const labels = host.slice(0, -domain.length - 1).split(".");
    if (labels.some((label) => ASSET_HOST_LABEL.test(label))) return true;
  }
  return ASSET_PATH.test(url.pathname);
}

/** @param {unknown} value */
const cleanAnchor = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

/** @typedef {{ path?: unknown, url?: unknown, href?: unknown, text?: unknown, alt?: unknown, title?: unknown, rel?: unknown }} WatLink */
/** @typedef {{ Envelope?: { "WARC-Header-Metadata"?: { "WARC-Type"?: string, "WARC-Target-URI"?: unknown }, "Payload-Metadata"?: { "HTTP-Response-Metadata"?: { "HTML-Metadata"?: { Links?: WatLink[], Head?: { Base?: unknown }, Base?: unknown } } } } }} WatRecord */
/** @typedef {{ source: string, target: string, anchor?: string, nofollow?: boolean, authority?: number | null, vendorRank?: number | null, isNew?: boolean, firstSeen?: string, verified?: string | null, verifiedAt?: string | null, vendor?: boolean, news?: boolean, bing?: boolean, discovered?: boolean, sources?: string[] }} BacklinkEntry */
/** @typedef {{ links: BacklinkEntry[], lostLinks?: BacklinkEntry[], [field: string]: unknown }} BacklinkSet */
/** @typedef {{ sourceUrl?: string, targetUrl?: string, anchorText?: string }} BingLinkRow */

/** @param {WatRecord | null | undefined} record a Common Crawl WAT record, or one shaped like it
 * @param {Set<string>} targets
 * @param {Map<string, number> | null} [assetCounts] */
export function pageBacklinks(record, targets, assetCounts = null) {
  const envelope = record?.Envelope || {};
  const warc = envelope["WARC-Header-Metadata"] || {};
  if (warc["WARC-Type"] && warc["WARC-Type"] !== "response") return [];
  const page = cleanUrl(warc["WARC-Target-URI"]);
  const html = envelope["Payload-Metadata"]?.["HTTP-Response-Metadata"]?.["HTML-Metadata"];
  if (!page || !Array.isArray(html?.Links)) return [];
  const sourceDomain = registrableDomain(page.hostname);
  const base = cleanUrl(html.Head?.Base || html.Base, page.href) || page;
  const seen = new Set();
  const out = [];
  for (const link of html.Links) {
    if (link?.path && !/^(A|AREA)@\/href$/i.test(String(link.path))) continue;
    const url = cleanUrl(link?.url ?? link?.href, base.href);
    if (!url) continue;
    const domain = registrableDomain(url.hostname);
    if (!domain || domain === sourceDomain || !targets.has(domain)) continue;
    if (isAssetUrl(url)) {
      if (assetCounts) assetCounts.set(domain, (assetCounts.get(domain) || 0) + 1);
      continue;
    }
    const anchor = cleanAnchor(link.text || link.alt || link.title);
    const key = `${url.href} ${anchor}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      source: page.href,
      target: url.href,
      domain,
      anchor,
      nofollow: /\b(nofollow|ugc|sponsored)\b/i.test(String(link.rel || ""))
    });
  }
  return out;
}

/** @param {{ domains?: Record<string, string> } | null | undefined} current
 * @param {Iterable<unknown>} inputs
 * @param {string} today */
export function mergeBacklinkTargets(current, inputs, today) {
  const cutoff = new Date(Date.parse(today) - BACKLINK_TARGET_DAYS * 86_400_000).toISOString().slice(0, 10);
  const staleAfter = new Date(Date.parse(today) - 7 * 86_400_000).toISOString().slice(0, 10);
  /** @type {Record<string, string>} */
  const domains = {};
  for (const [domain, seen] of Object.entries(current?.domains || {})) if (seen >= cutoff) domains[domain] = seen;
  let changed = Object.keys(domains).length !== Object.keys(current?.domains || {}).length;
  for (const input of inputs) {
    const domain = registrableDomain(input);
    if (!domain || (domains[domain] && domains[domain] >= staleAfter)) continue;
    domains[domain] = today;
    changed = true;
  }
  const kept = Object.entries(domains)
    .sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, BACKLINK_TARGETS_MAX);
  return { changed, file: { updatedAt: today, domains: Object.fromEntries(kept) } };
}

/** @template {{ source: string, target: string }} T
 * @param {T[]} links
 * @param {number} cap */
export function diverseLinks(links, cap) {
  /** @type {Map<string, T[]>} */
  const bySource = new Map();
  for (const link of links) {
    const domain = registrableDomain(new URL(link.source).hostname);
    const list = bySource.get(domain);
    if (list) list.push(link);
    else bySource.set(domain, [link]);
  }
  const groups = [...bySource.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([, list]) => list.sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target)));
  const out = [];
  for (let round = 0; out.length < cap; round += 1) {
    let added = false;
    for (const list of groups) {
      if (round >= list.length) continue;
      out.push(list[round]);
      added = true;
      if (out.length >= cap) break;
    }
    if (!added) break;
  }
  return { links: out, sourceDomains: bySource.size };
}

export const VENDOR_BACKLINKS_LIMIT = 100;
const VENDOR_NEW_DAYS = 30;

/** @param {unknown} value */
const vendorDate = (value) => {
  const at = Date.parse(
    String(value || "")
      .replace(" +00:00", "Z")
      .replace(" ", "T")
  );
  return Number.isFinite(at) ? new Date(at).toISOString() : "";
};

/** @typedef {{ url_from?: unknown, url_to?: unknown, first_seen?: unknown, domain_from_rank?: unknown, anchor?: unknown, dofollow?: unknown }} DataForSeoBacklink */

/** @param {{ tasks?: { result?: { items?: unknown, total_count?: unknown }[] }[] } | null | undefined} payload DataForSEO's backlinks answer */
export function parseDataForSeoBacklinks(payload, now = Date.now()) {
  const result = payload?.tasks?.[0]?.result?.[0];
  if (!result) return null;
  const links = (Array.isArray(result.items) ? result.items : [])
    .map((/** @type {DataForSeoBacklink} */ item) => {
      const source = cleanUrl(item?.url_from)?.href;
      const target = cleanUrl(item?.url_to)?.href;
      if (!source || !target) return null;
      const firstSeen = vendorDate(item.first_seen);
      const rank = Number(item.domain_from_rank);
      return {
        source,
        target,
        anchor: String(item.anchor || "").slice(0, 200),
        nofollow: item.dofollow === false,
        vendorRank: Number.isFinite(rank) ? Math.round(rank) : null,
        firstSeen,
        isNew: Boolean(firstSeen) && now - Date.parse(firstSeen) < VENDOR_NEW_DAYS * 86_400_000,
        vendor: true
      };
    })
    .filter(Boolean);
  return { total: Math.max(0, Number(result.total_count) || 0), links };
}

/** @param {BacklinkEntry} link */
const rankOf = (link) => link.authority ?? link.vendorRank ?? -1;

/** @returns {BacklinkSet} */
const emptyBacklinks = () => ({
  crawl: "",
  previousCrawl: "",
  builtAt: "",
  total: 0,
  freshLinks: [],
  newsUpdatedAt: "",
  checkedAt: "",
  liveCounts: null,
  lostLinks: [],
  sourceDomains: 0,
  assetLinksFiltered: 0,
  links: [],
  lostSourceDomains: [],
  topTargets: []
});

/** @param {BacklinkSet | null | undefined} backlinks
 * @param {{ links?: BacklinkEntry[], total?: number, checkedAt?: string } | null | undefined} vendor
 * @param {Set<string>} [gone] */
export function mergeVendorBacklinks(backlinks, vendor, gone = new Set()) {
  if (!vendor?.links) return backlinks;
  const base = backlinks || emptyBacklinks();
  const known = new Set([...base.links, ...(base.lostLinks || [])].map((link) => linkKey(link.source)));
  for (const source of gone) known.add(linkKey(source));
  const added = vendor.links.filter((link) => !known.has(linkKey(link.source)));
  return {
    ...base,
    links: [...base.links, ...added].sort((a, b) => rankOf(b) - rankOf(a)).slice(0, BACKLINKS_SHOWN),
    vendor: {
      provider: "DataForSEO",
      total: vendor.total,
      referringDomains: vendor.links.length,
      added: added.length,
      newLast30: vendor.links.filter((link) => link.isNew).length,
      checkedAt: vendor.checkedAt
    }
  };
}

export const LINK_SOURCES = Object.freeze({
  "common-crawl": "Common Crawl",
  crawler: "Our crawler",
  news: "News",
  dataforseo: "DataForSEO",
  bing: "Bing Webmaster"
});
export const BING_LINKS_SHOWN = 50;

/** @param {unknown} url */
export const linkKey = (url) => {
  const clean = cleanUrl(url);
  return clean
    ? `${clean.host.replace(/^www\./, "")}${clean.pathname.replace(/\/+$/, "")}${clean.search}`.toLowerCase()
    : "";
};

/** @param {BacklinkEntry} link */
function firstSources(link) {
  if (link.bing) return ["bing"];
  if (link.vendor) return ["dataforseo"];
  if (link.news) return ["news"];
  if (link.discovered) return ["crawler"];
  return link.verified === "live" ? ["common-crawl", "crawler"] : ["common-crawl"];
}

/** @param {BacklinkSet | null | undefined} backlinks
 * @param {{ vendorLinks?: { source: string }[] | null, bingRows?: BingLinkRow[] | null, authority?: Map<string, number>, gone?: Iterable<string> }} [sources] */
export function withLinkSources(
  backlinks,
  { vendorLinks = [], bingRows = [], authority = new Map(), gone = new Set() } = {}
) {
  const goneKeys = new Set([...gone, ...(backlinks?.lostLinks || []).map((link) => link.source)].map(linkKey));
  const extra = (bingRows || []).filter(
    (row) => cleanUrl(row?.sourceUrl) && cleanUrl(row?.targetUrl) && !goneKeys.has(linkKey(row.sourceUrl))
  );
  if (!backlinks && !extra.length) return backlinks;
  const base = backlinks || emptyBacklinks();
  const vendorKeys = new Set((vendorLinks || []).map((link) => linkKey(link.source)).filter(Boolean));
  /** @type {Map<string, BacklinkEntry & { sources: string[] }>} */
  const byKey = new Map();
  const links = base.links.map((link) => {
    const sources = new Set(link.sources || firstSources(link));
    if (vendorKeys.has(linkKey(link.source))) sources.add("dataforseo");
    const entry = { ...link, sources: [...sources] };
    byKey.set(linkKey(link.source), entry);
    return entry;
  });
  /** @type {(BacklinkEntry & { sources: string[] })[]} */
  const added = [];
  for (const row of extra) {
    const key = linkKey(row.sourceUrl);
    const known = byKey.get(key);
    if (known) {
      if (!known.sources.includes("bing")) known.sources.push("bing");
      continue;
    }
    if (added.length >= BING_LINKS_SHOWN) continue;
    const entry = {
      source: cleanUrl(row.sourceUrl)?.href ?? "",
      target: cleanUrl(row.targetUrl)?.href ?? "",
      anchor: String(row.anchorText || "").slice(0, 200),
      nofollow: false,
      authority: authority.get(registrableDomain(row.sourceUrl)) ?? null,
      isNew: false,
      verified: null,
      verifiedAt: null,
      bing: true,
      sources: ["bing"]
    };
    byKey.set(key, entry);
    added.push(entry);
  }
  const all = [...links, ...added];
  /** @type {Record<string, number>} */
  const sourceCounts = {};
  for (const source of Object.keys(LINK_SOURCES)) {
    const total = all.filter((link) => link.sources.includes(source)).length;
    if (total) sourceCounts[source] = total;
  }
  return {
    ...base,
    links: all,
    sourceCounts,
    ...(extra.length ? { bing: { links: extra.length, added: added.length } } : {})
  };
}
