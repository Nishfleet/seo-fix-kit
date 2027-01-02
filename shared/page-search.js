import { holdsTerm, searchTerm } from "./quoted-value.js";

export const PAGE_SEARCH_LIMIT = 8;
export const PAGE_SEARCH_SITES = 6;
export const PAGE_SEARCH_MIN = 2;

/** @param {unknown} value */
export function pageSearchWords(value) {
  return searchTerm(value).toLowerCase().slice(0, 80).split(/\s+/).filter(Boolean);
}

/** @param {string} url */
function pathOf(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return "";
  }
}

/** @param {{ id: string, host: string, report: any }[]} reports @param {string} query @param {number} [limit] */
export function matchReportPages(reports, query, limit = PAGE_SEARCH_LIMIT) {
  const words = pageSearchWords(query);
  if (words.join(" ").length < PAGE_SEARCH_MIN) return [];
  const found = [];
  for (const [order, { id, host, report }] of reports.entries()) {
    const pages = Array.isArray(report?.pageSummaries) ? report.pageSummaries : report?.pages;
    if (!Array.isArray(pages)) continue;
    const seen = new Set();
    for (const page of pages) {
      const path = pathOf(page?.url);
      if (!path || seen.has(path)) continue;
      seen.add(path);
      const title = String(page.title || "").slice(0, 160);
      const own = `${path} ${title}`.toLowerCase();
      if (!words.every((word) => holdsTerm(own, word) || holdsTerm(host, word))) continue;
      const score = Number.isFinite(Number(page.score)) && page.score !== null ? Number(page.score) : null;
      found.push({
        rank: holdsTerm(path.toLowerCase(), words[0]) ? 0 : holdsTerm(title.toLowerCase(), words[0]) ? 1 : 2,
        order,
        item: { host, path, title, score, reportId: id, reportPath: `/beta/reports/${encodeURIComponent(id)}` }
      });
    }
  }
  found.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.rank === 0 ? a.item.path.length - b.item.path.length : 0) ||
      (a.item.score ?? 101) - (b.item.score ?? 101) ||
      a.order - b.order ||
      a.item.path.localeCompare(b.item.path)
  );
  return found.slice(0, Math.max(1, Math.min(limit, PAGE_SEARCH_LIMIT))).map((entry) => entry.item);
}
