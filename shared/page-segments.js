export const SEGMENT_LIMIT = 20;
const NAME_CHARS = 40;
const PATTERN_CHARS = 200;
const AUTO_SEGMENTS = 8;
const BASELINE_PAGES = 1000;
export const OTHER_SEGMENT = "Other pages";

const pathOf = (value = "") => {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}` || "/";
  } catch {
    return String(value || "").startsWith("/") ? String(value) : "";
  }
};

/** @param {string} value @returns {string} */
const escapeRegex = (value) => value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

/** @param {unknown} [pattern] @returns {(path: string) => boolean} */
export function segmentMatcher(pattern = "") {
  const value = String(pattern || "").trim();
  if (!value) return () => false;
  const anchored = value.startsWith("/") ? value : `/${value}`;
  if (!anchored.includes("*")) return (path) => path.toLowerCase().startsWith(anchored.toLowerCase());
  const regex = new RegExp(`^${anchored.split("*").map(escapeRegex).join(".*")}`, "i");
  return (path) => regex.test(path);
}

/** @param {any} input @returns {{ error: string, row?: number, field?: "name" | "pattern", segments?: undefined } | { segments: Array<{ name: string, pattern: string }>, error?: undefined, row?: undefined, field?: undefined }}
 *   a refusal about one row's field names them */
export function cleanSegments(input) {
  const rows = Array.isArray(input) ? input : Array.isArray(input?.segments) ? input.segments : null;
  if (!rows) return { error: "Send a list of segments, each with a name and a URL pattern." };
  if (rows.length > SEGMENT_LIMIT) return { error: `Use up to ${SEGMENT_LIMIT} segments.` };
  const segments = [];
  const names = new Set();
  for (const [index, row] of rows.entries()) {
    const refused = (/** @type {"name" | "pattern"} */ field, /** @type {string} */ error) => ({
      error,
      row: index,
      field
    });
    const name = String(row?.name ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, NAME_CHARS);
    const pattern = String(row?.pattern ?? "")
      .trim()
      .slice(0, PATTERN_CHARS);
    if (!name || !pattern)
      return refused(name ? "pattern" : "name", "Give every segment a name and a URL pattern such as /blog/.");
    if (/\s/.test(pattern))
      return refused("pattern", `The pattern for ${name} has a space. Use a path like /blog/ or /shop/*/sale.`);
    if (/^https?:/i.test(pattern))
      return refused("pattern", `Use a path for ${name}, like /blog/, not a full address.`);
    if (names.has(name.toLowerCase()))
      return refused("name", `Two segments are called ${name}. Give each its own name.`);
    names.add(name.toLowerCase());
    segments.push({ name, pattern: pattern.startsWith("/") ? pattern : `/${pattern}` });
  }
  return { segments };
}

/** @param {any[]} [pageSummaries] @returns {Array<{ name: string, pattern: string }>} */
export function autoSegments(pageSummaries = []) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const page of pageSummaries) {
    const folder = pathOf(page.finalUrl || page.url).split(/[/?]/)[1];
    if (!folder) continue;
    counts.set(folder, (counts.get(folder) || 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, AUTO_SEGMENTS)
    .map(([folder]) => ({ name: `/${folder}/`, pattern: `/${folder}/` }));
}

/** @param {any} [report] */
export function segmentBaseline(report = {}) {
  if (!report?.id) return null;
  return {
    reportId: report.id,
    scannedAt: report.scannedAt || report.createdAt || "",
    pages: (report.pageSummaries || []).slice(0, BASELINE_PAGES).map((/** @type {any} */ page) => ({
      path: pathOf(page.finalUrl || page.url),
      score: Number(page.score) || 0,
      critical: Number(page.critical) || 0,
      warnings: Number(page.warnings) || 0,
      notices: Number(page.notices) || 0
    }))
  };
}

/** @param {{ losing: number, pages: number }} a @param {{ losing: number, pages: number }} b @returns {number} */
export const compareSections = (a, b) => b.losing - a.losing || b.pages - a.pages;

/** @param {any[]} [rows] @returns {number | null} */
export function segmentScore(rows = []) {
  if (!rows.length) return null;
  const average = Math.floor(rows.reduce((sum, row) => sum + (Number(row.score) || 0), 0) / rows.length);
  const troubled = rows.some((row) => Number(row.critical) > 0 || Number(row.warnings) > 0);
  return troubled ? Math.min(average, 99) : average;
}

/** @param {any[]} [rows] */
function totals(rows = []) {
  return {
    pages: rows.length,
    score: segmentScore(rows),
    losing: rows.filter((row) => Number(row.critical) > 0 || Number(row.warnings) > 0).length,
    critical: rows.reduce((sum, row) => sum + (Number(row.critical) || 0), 0),
    warnings: rows.reduce((sum, row) => sum + (Number(row.warnings) || 0), 0),
    notices: rows.reduce((sum, row) => sum + (Number(row.notices) || 0), 0)
  };
}

/** @param {any[]} rows @param {Array<{ name: string, pattern: string }>} segments @param {(row: any) => string} pathFor
 * @returns {{ groups: any[][], other: any[] }}
 */
function assign(rows, segments, pathFor) {
  const matchers = segments.map((segment) => segmentMatcher(segment.pattern));
  const groups = segments.map(() => /** @type {any[]} */ ([]));
  /** @type {any[]} */
  const other = [];
  for (const row of rows) {
    const index = matchers.findIndex((matches) => matches(pathFor(row)));
    (index === -1 ? other : groups[index]).push(row);
  }
  return { groups, other };
}

/** @param {any[]} [pageSummaries]
 * @param {Array<{ name: string, pattern: string }>} [segments]
 * @param {{ pages?: any[] } | null} [baseline]
 */
export function summarizeSegments(pageSummaries = [], segments = [], baseline = null) {
  const now = assign(pageSummaries, segments, (page) => pathOf(page.finalUrl || page.url));
  const before = baseline?.pages ? assign(baseline.pages, segments, (page) => page.path) : null;
  /** @param {string} name @param {string} pattern @param {any[]} current @param {any[] | null} previous */
  const row = (name, pattern, current, previous) => {
    const stats = totals(current);
    const prior = previous ? totals(previous) : null;
    const issues = stats.critical + stats.warnings + stats.notices;
    return {
      name,
      pattern,
      ...stats,
      issues,
      worst: [...current]
        .sort((a, b) => (Number(a.score) || 0) - (Number(b.score) || 0))
        .slice(0, 3)
        .map((page) => pathOf(page.finalUrl || page.url)),
      change:
        prior && prior.pages && stats.pages
          ? {
              score: /** @type {number} */ (stats.score) - /** @type {number} */ (prior.score),
              issues: issues - (prior.critical + prior.warnings + prior.notices),
              pages: stats.pages - prior.pages
            }
          : null
    };
  };
  const rows = segments.map((segment, index) =>
    row(segment.name, segment.pattern, now.groups[index], before ? before.groups[index] : null)
  );
  if (now.other.length) rows.push(row(OTHER_SEGMENT, "", now.other, before ? before.other : null));
  return rows;
}

/** @template {{ name: string, losing: number, pages: number }} T @param {T[]} [rows] @returns {T[]} */
export function inSectionOrder(rows = []) {
  const named = rows.filter((row) => row.name !== OTHER_SEGMENT).sort(compareSections);
  return [...named, ...rows.filter((row) => row.name === OTHER_SEGMENT)];
}
