import { registrableDomain } from "./link-graph.js";

export const BACKLINKS_PREFIX = "backlinks";
export const BACKLINKS_POINTER_KEY = `${BACKLINKS_PREFIX}/current.json`;
export const BACKLINKS_TARGETS_KEY = `${BACKLINKS_PREFIX}/targets.json`;
export const BACKLINKS_PER_DOMAIN = 1000;
export const BACKLINKS_SHOWN = 50;
export const BACKLINK_TARGETS_MAX = 5000;
export const BACKLINK_TARGET_DAYS = 120;

/** @param {string} crawl @param {string} domain */
export function backlinksKey(crawl, domain) {
  return `${BACKLINKS_PREFIX}/${crawl}/${domain}.json.gz`;
}

/** @param {unknown} value */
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

/** @param {unknown} value */
function cleanAnchor(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** @param {any} record one parsed WAT metadata record
 * @param {Set<string>} targets registrable domains to keep links to
 * @returns {{ source: string, target: string, domain: string, anchor: string, nofollow: boolean }[]}
 */
export function pageBacklinks(record, targets) {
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

/** @param {{ domains?: Record<string, string> } | null} current
 * @param {string[]} inputs
 * @param {string} today YYYY-MM-DD
 * @returns {{ changed: boolean, file: { updatedAt: string, domains: Record<string, string> } }}
 */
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

/** @param {{ source: string, target: string, anchor: string, nofollow: boolean }[]} links
 * @param {number} cap
 */
export function diverseLinks(links, cap) {
  /** @type {Map<string, typeof links>} */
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
