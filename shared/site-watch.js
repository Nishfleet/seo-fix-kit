import { fnv1a } from "./link-graph.js";

/** @typedef {{ url: string, title: string, date: string }} FeedItem */
/** @typedef {{ url: string, title?: string, date: string, source?: string }} WatchPage */
/** @typedef {{ url: string, title: string, firstSeen: string, lastmod: string, source?: string }} RecentPage */
/** @typedef {{ domain: string, checkedAt: string, urlCount: number, known: string, recent: RecentPage[] }} WatchFile */

export const SITE_WATCH_PREFIX = "watch";
export const SITE_WATCH_KNOWN_CAP = 50_000;
export const SITE_WATCH_RECENT_CAP = 300;
export const SITE_WATCH_RECENT_DAYS = 90;

/** @param {string} domain */
export const siteWatchKey = (domain) => `${SITE_WATCH_PREFIX}/${domain}.json.gz`;

/** @type {Record<string, string>} */
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
/** @param {unknown} value */
const decode = (value) =>
  String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#?\w+);/g, (/** @type {string} */ match, /** @type {string} */ name) => ENTITIES[name] ?? match)
    .trim();

/** @param {string} block @param {string} name */
function tag(block, name) {
  const match = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return match ? decode(match[1]) : "";
}

/** @param {string} value */
function textOnly(value) {
  let out = "";
  let inTag = false;
  for (const char of value) {
    if (char === "<") inTag = true;
    else if (char === ">") inTag = false;
    else if (!inTag) out += char;
  }
  return out.trim();
}

/** @param {string} value */
const day = (value) => {
  const at = Date.parse(value || "");
  return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : "";
};

/** @param {unknown} xml @param {string | URL} baseUrl */
export function parseFeed(xml, baseUrl) {
  /** @type {FeedItem[]} */
  const items = [];
  /** @param {string} href */
  const resolve = (href) => {
    try {
      const url = new URL(href, baseUrl);
      return /^https?:$/.test(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  };
  for (const match of String(xml || "").matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)) {
    const block = match[0];
    const href = /<link\b[^>]*\bhref=["']([^"']+)["']/i.exec(block)?.[1] || tag(block, "link");
    const url = decode(href) ? resolve(decode(href)) : "";
    if (!url) continue;
    items.push({
      url,
      title: textOnly(tag(block, "title")).slice(0, 200),
      date: day(tag(block, "pubDate") || tag(block, "published") || tag(block, "updated") || tag(block, "dc:date"))
    });
  }
  return items;
}

/** @param {unknown} html @param {string | URL} baseUrl */
export function feedLinks(html, baseUrl) {
  /** @type {string[]} */
  const out = [];
  for (const match of String(html || "").matchAll(/<link\b[^>]*>/gi)) {
    const link = match[0];
    if (!/rel=["']?alternate/i.test(link) || !/type=["']?application\/(rss|atom)\+xml/i.test(link)) continue;
    const href = /href=["']([^"']+)["']/i.exec(link)?.[1];
    try {
      if (href) out.push(new URL(decode(href), baseUrl).href);
    } catch {
      continue;
    }
  }
  return [...new Set(out)].slice(0, 2);
}

/** @param {number[]} hashes */
const encodeHashes = (hashes) => Buffer.from(new Uint32Array(hashes).buffer).toString("base64");
/** @param {string | undefined} text */
const decodeHashes = (text) => {
  const bytes = Buffer.from(text || "", "base64");
  return new Uint32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / 4));
};

/** @param {WatchFile | null | undefined} previous @param {{ domain: string, today: string, pages: WatchPage[] }} run
 * @returns {{ added: number, file: WatchFile }}
 * @description A page in the recent list is known even when the known-URL set is full and could not take its hash. */
export function mergeWatch(previous, { domain, today, pages }) {
  const known = new Set(previous ? decodeHashes(previous.known) : []);
  const firstRun = !previous;
  const cutoff = new Date(Date.parse(today) - SITE_WATCH_RECENT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const recent = new Map(
    (previous?.recent || []).filter((row) => row.firstSeen >= cutoff).map((row) => [row.url, row])
  );
  let added = 0;
  for (const page of pages) {
    const hash = fnv1a(page.url);
    if (known.has(hash) || recent.has(page.url)) {
      const row = recent.get(page.url);
      if (row && page.date && page.date > (row.lastmod || "")) row.lastmod = page.date;
      continue;
    }
    if (known.size < SITE_WATCH_KNOWN_CAP) known.add(hash);
    const fresh = firstRun ? page.date >= cutoff : true;
    if (!fresh) continue;
    added += 1;
    recent.set(page.url, {
      url: page.url,
      title: page.title || "",
      firstSeen: firstRun && page.date ? page.date : today,
      lastmod: page.date || "",
      source: page.source
    });
  }
  return {
    added,
    file: {
      domain,
      checkedAt: today,
      urlCount: known.size,
      known: encodeHashes([...known]),
      recent: [...recent.values()]
        .sort((a, b) => b.firstSeen.localeCompare(a.firstSeen) || a.url.localeCompare(b.url))
        .slice(0, SITE_WATCH_RECENT_CAP)
    }
  };
}

/** @param {WatchFile | null | undefined} file @param {number} [now] */
export function watchSummary(file, now = Date.now()) {
  if (!file) return null;
  /** @param {number} days */
  const since = (days) => new Date(now - days * 86_400_000).toISOString().slice(0, 10);
  const recent = file.recent || [];
  return {
    domain: file.domain,
    checkedAt: file.checkedAt,
    urlCount: file.urlCount || 0,
    newLast7: recent.filter((row) => row.firstSeen >= since(7)).length,
    newLast30: recent.filter((row) => row.firstSeen >= since(30)).length,
    pages: recent.slice(0, 10).map(({ url, title, firstSeen, source }) => ({ url, title, firstSeen, source }))
  };
}
