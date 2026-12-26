export const WAYBACK_CDX = "https://web.archive.org/cdx/search/cdx";

/** @param {string} url */
export const lastGoodCaptureUrl = (url) =>
  `${WAYBACK_CDX}?${new URLSearchParams({
    url,
    output: "json",
    fl: "timestamp,original",
    filter: "statuscode:200",
    limit: "-1",
    fastLatest: "true"
  })}`;

/** @param {unknown} payload the Wayback CDX answer: a header row, then captures */
export function parseLastCapture(payload) {
  if (!Array.isArray(payload) || payload.length < 2) return null;
  const header = payload[0];
  const row = payload.at(-1);
  if (!Array.isArray(header) || !Array.isArray(row)) return null;
  const timestamp = String(row[header.indexOf("timestamp")] || "");
  const original = String(row[header.indexOf("original")] || "");
  if (!/^\d{14}$/.test(timestamp) || !/^https?:\/\//i.test(original)) return null;
  return {
    archivedAt: `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`,
    archiveUrl: `https://web.archive.org/web/${timestamp}/${original}`,
    rawUrl: `https://web.archive.org/web/${timestamp}id_/${original}`
  };
}

/** @type {Record<string, string>} */
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };

/** @param {unknown} html */
export function htmlTitle(html) {
  const match = /<title\b[^>]*>([\s\S]{0,600}?)<\/title>/i.exec(String(html || ""));
  if (!match) return "";
  return match[1]
    .replace(/&(#?\w+);/g, (/** @type {string} */ all, /** @type {string} */ name) => ENTITIES[name] ?? all)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** @param {unknown} value */
function hostOf(value) {
  try {
    return new URL(String(value)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** @param {unknown} links backlinks, each with a target and a source @param {number} [limit] */
export function linkTargets(links, limit) {
  /** @type {Map<string, { url: string, links: number, sources: Set<string> }>} */
  const byTarget = new Map();
  for (const link of Array.isArray(links) ? links : []) {
    const target = String(link?.target || "");
    if (!/^https?:\/\//i.test(target)) continue;
    const entry = byTarget.get(target) || { url: target, links: 0, sources: new Set() };
    entry.links += 1;
    const source = hostOf(link.source);
    if (source) entry.sources.add(source);
    byTarget.set(target, entry);
  }
  return [...byTarget.values()]
    .map((entry) => ({ url: entry.url, links: entry.links, sourceDomains: [...entry.sources].sort() }))
    .sort((a, b) => b.sourceDomains.length - a.sourceDomains.length || b.links - a.links || a.url.localeCompare(b.url))
    .slice(0, limit);
}
