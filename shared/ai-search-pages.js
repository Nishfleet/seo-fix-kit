import { GENERATIVE_AI_FIRST_DAY } from "./search-data.js";

export const GENERATIVE_AI_SCOPE = "GENERATIVE_AI";
export const AI_PAGE_LIMIT = 25;

/** @typedef {{ keys?: unknown[], clicks?: unknown, impressions?: unknown }} SearchRow */

/** @param {SearchRow | null | undefined} row */
const counts = (row) => ({
  clicks: Math.max(0, Math.round(Number(row?.clicks) || 0)),
  impressions: Math.max(0, Math.round(Number(row?.impressions) || 0))
});

/** @param {unknown} rows Search Console rows keyed by page @returns {Map<string, { clicks: number, impressions: number }>} */
function byPage(rows) {
  const pages = new Map();
  for (const row of Array.isArray(rows) ? /** @type {SearchRow[]} @description Search Console rows */ (rows) : []) {
    const url = String(row?.keys?.[0] || "");
    if (!/^https?:\/\//i.test(url)) continue;
    const value = counts(row);
    const seen = pages.get(url) || { clicks: 0, impressions: 0 };
    pages.set(url, { clicks: seen.clicks + value.clicks, impressions: seen.impressions + value.impressions });
  }
  return pages;
}

/** @param {number} part
 * @param {number} whole */
const share = (part, whole) => (whole > 0 ? Math.min(1, part / whole) : null);

/** @param {{ startDate: string, endDate: string }} range @returns {{ startDate: string, endDate: string } | null}
 * the part of the range that Search Console's generative AI scope covers (from 18 May 2026), or null when none does. */
export function generativeAiRange(range) {
  if (!range?.startDate || !range?.endDate || range.endDate < GENERATIVE_AI_FIRST_DAY) return null;
  return {
    startDate: range.startDate < GENERATIVE_AI_FIRST_DAY ? GENERATIVE_AI_FIRST_DAY : range.startDate,
    endDate: range.endDate
  };
}

/** @param {{ current: unknown, previous?: unknown, allPages?: unknown, range: { startDate: string, endDate: string },
 *   limit?: number }} input page rows from the generative AI scope (this period and the one before) and all web
 *   search page rows for the same period
 * @returns {{ source: string, range: object, totals: object, pages: object[], pageCount: number } | null} the pages
 *   that earn clicks and impressions in AI Overviews and AI Mode, most AI clicks first, each with the share of the
 *   page's own Search Console clicks and impressions that came from AI features and its AI clicks the period
 *   before. Null when no page shows up in AI features. */
export function aiSearchPages({ current, previous, allPages, range, limit = AI_PAGE_LIMIT }) {
  const now = byPage(current);
  const totals = { clicks: 0, impressions: 0 };
  for (const value of now.values()) {
    totals.clicks += value.clicks;
    totals.impressions += value.impressions;
  }
  if (!totals.impressions) return null;
  const before = byPage(previous);
  const all = byPage(allPages);
  let allClicks = 0;
  let allImpressions = 0;
  for (const value of all.values()) {
    allClicks += value.clicks;
    allImpressions += value.impressions;
  }
  const pages = [...now.entries()]
    .filter(([, value]) => value.impressions > 0)
    .map(([url, value]) => {
      const whole = all.get(url);
      return {
        url,
        clicks: value.clicks,
        impressions: value.impressions,
        previousClicks: before.has(url)
          ? /** @type {{ clicks: number }} @description has() was checked */ (before.get(url)).clicks
          : null,
        clickShare: whole ? share(value.clicks, whole.clicks) : null,
        impressionShare: whole ? share(value.impressions, whole.impressions) : null
      };
    })
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.url.localeCompare(b.url));
  return {
    source: "search-console-generative-ai",
    range,
    totals: {
      ...totals,
      clickShare: allPages ? share(totals.clicks, allClicks) : null,
      impressionShare: allPages ? share(totals.impressions, allImpressions) : null
    },
    pageCount: pages.length,
    pages: pages.slice(0, limit)
  };
}
