export const LOST_LINK_WEEKLY_CAP = 10;
export const NEW_LINK_WEEKLY_CAP = 20;

const median = (values) => {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const domainOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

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

/** @param {any} linkProfile @param {{ all?: boolean }} [options] */
export function profileNewLinks(linkProfile, { all = false } = {}) {
  const backlinks = linkProfile?.backlinks;
  if (!backlinks) return { floor: null, links: [] };
  const authorityOf = (link) => link.authority ?? link.vendorRank ?? null;
  const known = (backlinks.links || []).filter((link) => !link?.isNew);
  const floor = all ? null : median((known.length ? known : backlinks.links || []).map(authorityOf));
  const seen = new Set();
  const links = (backlinks.links || [])
    .filter((link) => link?.isNew && link.source && !seen.has(link.source) && seen.add(link.source))
    .map((link) => ({
      source: String(link.source),
      target: String(link.target || ""),
      domain: domainOf(link.source),
      anchor: String(link.anchor || "").slice(0, 200),
      nofollow: Boolean(link.nofollow),
      reason: link.nofollow ? "nofollow" : "follow",
      authority: authorityOf(link)
    }))
    .filter((link) => floor === null || (link.authority !== null && link.authority >= floor))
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
