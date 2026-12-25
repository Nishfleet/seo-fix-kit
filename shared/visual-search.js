/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./search-data.js").SearchConsoleRow} SearchConsoleRow */
/** @typedef {import("./search-data.js").DateRange} DateRange */
/** @typedef {{ pages?: AuditPage[], storeMarkup?: { status?: string } }} VisualSearchReport */
/** @typedef {{ range?: DateRange | null, current?: SearchConsoleRow[], previous?: SearchConsoleRow[] }} VisualSearchFeed */

export const IMAGE_HEAVY_PER_PAGE = 6;
const TOP_PAGES = 8;

/** @param {string} [url] */
const pathOf = (url) => {
  try {
    const parsed = new URL(String(url));
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};

/** @param {SearchConsoleRow[]} [rows] */
const totals = (rows = []) =>
  rows.reduce(
    (sum, row) => ({
      clicks: sum.clicks + Number(row.clicks || 0),
      impressions: sum.impressions + Number(row.impressions || 0)
    }),
    /** @type {{ clicks: number, impressions: number }} */ ({ clicks: 0, impressions: 0 })
  );

/** @param {AuditPage[]} [pages] */
function imageStats(pages = []) {
  const html = pages.filter((page) => page?.rendered && page.isHtml !== false);
  const images = html.reduce((sum, page) => sum + (page.rendered?.images?.length || 0), 0);
  const missingAlt = html.reduce((sum, page) => sum + (page.rendered?.imagesMissingAlt?.length || 0), 0);
  return {
    pages: html.length,
    images,
    perPage: html.length ? Math.round((images / html.length) * 10) / 10 : 0,
    altShare: images ? Math.round(((images - missingAlt) / images) * 100) : null
  };
}

/** @param {VisualSearchReport} [report] */
export function visualSearchFit(report = {}) {
  const stats = imageStats(report.pages || []);
  const store = report.storeMarkup?.status === "ready";
  const imageHeavy = stats.pages > 0 && stats.perPage >= IMAGE_HEAVY_PER_PAGE;
  return { fits: store || imageHeavy, reason: store ? "store" : imageHeavy ? "images" : "", stats };
}

/** @param {VisualSearchReport} [report] @param {VisualSearchFeed | null} [feed] */
export function buildVisualSearch(report = {}, feed = null) {
  const fit = visualSearchFit(report);
  if (!fit.fits) return { status: "not_applicable" };
  const base = {
    status: "ready",
    reason: fit.reason,
    imagesPerPage: fit.stats.perPage,
    altShare: fit.stats.altShare,
    connected: Boolean(feed)
  };
  if (!feed) return base;
  const now = totals(feed.current);
  const before = totals(feed.previous);
  const previous = new Map((feed.previous || []).map((row) => [pathOf(row.keys?.[0]), Number(row.clicks || 0)]));
  return {
    ...base,
    range: feed.range || null,
    clicks: now.clicks,
    impressions: now.impressions,
    previousClicks: before.clicks,
    change: before.clicks ? Math.round(((now.clicks - before.clicks) / before.clicks) * 100) : null,
    pages: (feed.current || [])
      .map((row) => {
        const path = pathOf(row.keys?.[0]);
        return {
          path,
          clicks: Number(row.clicks || 0),
          impressions: Number(row.impressions || 0),
          previousClicks: previous.get(path) || 0
        };
      })
      .sort((left, right) => right.clicks - left.clicks || right.impressions - left.impressions)
      .slice(0, TOP_PAGES)
  };
}
