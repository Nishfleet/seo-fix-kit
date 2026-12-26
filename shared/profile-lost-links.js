/** @typedef {{ source?: string, target?: string, anchor?: string, authority?: number | null, vendorRank?: number | null,
 *   isNew?: boolean, nofollow?: boolean, reason?: string, status?: string }} ProfileLink */
/** @typedef {{ backlinks?: { links?: ProfileLink[], lostLinks?: ProfileLink[], nofollowedLinks?: ProfileLink[] } | null }} LinkProfile */

export const LOST_LINK_WEEKLY_CAP = 10;
export const NEW_LINK_WEEKLY_CAP = 20;

/** @param {(number | null | undefined)[]} values */
const median = (values) => {
  const sorted = /** @type {number[]} */ (values.filter((value) => Number.isFinite(value))).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** @param {string | undefined} url */
const domainOf = (url) => {
  try {
    return new URL(/** @type {string} */ (url)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {LinkProfile | null | undefined} linkProfile */
export function profileLostLinks(linkProfile) {
  const backlinks = linkProfile?.backlinks;
  if (!backlinks) return { floor: null, links: [] };
  const authority = new Map((backlinks.links || []).map((link) => [link.source, link.authority ?? null]));
  const floor = median((backlinks.links || []).map((link) => link.authority));
  const links = [...(backlinks.lostLinks || []), ...(backlinks.nofollowedLinks || [])]
    .filter((link) => link?.source)
    .map((link) => ({
      source: String(link.source),
      target: String(link.target || ""),
      domain: domainOf(link.source),
      reason: String(link.reason || link.status || "link-removed"),
      authority: link.authority ?? authority.get(link.source) ?? null
    }))
    .filter((link) => floor === null || link.authority === null || link.authority >= floor)
    .sort((a, b) => (b.authority ?? -1) - (a.authority ?? -1));
  return { floor, links };
}

/** @param {LinkProfile | null | undefined} linkProfile @param {{ all?: boolean }} [options] */
export function profileNewLinks(linkProfile, { all = false } = {}) {
  const backlinks = linkProfile?.backlinks;
  if (!backlinks) return { floor: null, links: [] };
  const authorityOf = (/** @type {ProfileLink} */ link) => link.authority ?? link.vendorRank ?? null;
  const known = (backlinks.links || []).filter((link) => !link?.isNew);
  const floor = all ? null : median((known.length ? known : backlinks.links || []).map(authorityOf));
  /** @type {Map<string, Map<string, ProfileLink>>} */
  const domains = new Map();
  for (const link of backlinks.links || []) {
    const domain = link?.isNew && link.source ? domainOf(link.source) : "";
    if (!domain) continue;
    const row = domains.get(domain) || new Map();
    if (!row.has(String(link.source))) row.set(String(link.source), link);
    domains.set(domain, row);
  }
  const entry = (/** @type {ProfileLink} */ link) => ({
    source: String(link.source),
    target: String(link.target || ""),
    anchor: String(link.anchor || "").slice(0, 200),
    nofollow: Boolean(link.nofollow),
    authority: authorityOf(link)
  });
  const links = [...domains]
    .map(([domain, pages]) => {
      const entries = [...pages.values()]
        .map(entry)
        .filter((link) => floor === null || (link.authority !== null && link.authority >= floor))
        .sort((a, b) => (b.authority ?? -1) - (a.authority ?? -1));
      return entries.length
        ? {
            ...entries[0],
            domain,
            pages: pages.size,
            reason: entries[0].nofollow ? "nofollow" : "follow",
            entries: entries.slice(0, 50)
          }
        : null;
    })
    .filter((link) => link !== null)
    .sort((a, b) => (b.authority ?? -1) - (a.authority ?? -1));
  return { floor, links };
}

export const LOST_REASON_LABELS = Object.freeze({
  "page-gone": "page deleted",
  redirected: "page redirects elsewhere",
  noindex: "page noindexed",
  "link-removed": "link taken out",
  "now-nofollow": "link made nofollow"
});
