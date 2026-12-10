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
  const domains = new Map();
  for (const link of backlinks.links || []) {
    const domain = link?.isNew && link.source ? domainOf(link.source) : "";
    if (!domain) continue;
    const row = domains.get(domain) || { pages: new Set(), best: null };
    row.pages.add(String(link.source));
    if (!row.best || (authorityOf(link) ?? -1) > (authorityOf(row.best) ?? -1)) row.best = link;
    domains.set(domain, row);
  }
  const links = [...domains]
    .map(([domain, { pages, best }]) => ({
      source: String(best.source),
      target: String(best.target || ""),
      domain,
      pages: pages.size,
      anchor: String(best.anchor || "").slice(0, 200),
      nofollow: Boolean(best.nofollow),
      reason: best.nofollow ? "nofollow" : "follow",
      authority: authorityOf(best)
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
