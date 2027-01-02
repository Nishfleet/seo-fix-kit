import { compareSections } from "../../shared/page-segments.js";
import { sitePagesPerSquare } from "./crawl-band.js";
import { BAND_MIN_PAGES } from "./foreseen-report.js";
import { summarizePages } from "./page-scoring.js";

const MAX_SECTIONS = 7;
/** @typedef {{ url?: string, path?: string, score?: number, critical?: number, warnings?: number, notices?: number,
 *   h1?: string, wordCount?: number, internalLinks?: number, schemaTypes?: string[] }} PageSummary */
/** @typedef {"critical" | "warning" | "notice" | "fixed" | "clean"} Tone */
/** @typedef {{ path: string, tone: Tone, detail: string }} Square */
/** @typedef {{ label: string, pages: Square[] }} Section */
export const TONES = [
  ["critical", "Critical"],
  ["warning", "Warning"],
  ["notice", "Notices only"],
  ["fixed", "Fixed since last audit"],
  ["clean", "No problems"]
];

/** @param {string | undefined} url */
function pathOf(url) {
  try {
    return new URL(String(url)).pathname || "/";
  } catch {
    return String(url || "/");
  }
}

/** @param {string | undefined} url */
function sectionOf(url) {
  const first = pathOf(url).split("/").filter(Boolean)[0];
  return first ? `/${first}` : "";
}

/** @param {{ pageSummaries?: unknown, pages?: unknown, findings?: unknown, url?: string } | null} [report]
 * @returns {PageSummary[]}
 */
export function pagesOf(report) {
  if (!report) return [];
  if (Array.isArray(report.pageSummaries) && report.pageSummaries.length)
    return /** @type {PageSummary[]} @description Saved by the audit. */ (report.pageSummaries);
  if (Array.isArray(report.pages) && report.pages.length) {
    return summarizePages(
      /** @type {import("./page-scoring.js").ScoredPage[]} @description Saved audit pages. */ (report.pages),
      /** @type {import("./page-scoring.js").ScoredFinding[]} @description Saved audit findings. */ (
        report.findings || []
      ),
      report.url
    );
  }
  return [];
}

/** @param {PageSummary} page */
function hadProblem(page) {
  return Number(page.critical) > 0 || Number(page.warnings) > 0;
}

/** @param {PageSummary} page
 * @param {Map<string, PageSummary> | null} before
 * @returns {Tone}
 */
function toneOf(page, before) {
  if (Number(page.critical) > 0) return "critical";
  if (Number(page.warnings) > 0) return "warning";
  if (Number(page.notices) > 0) return "notice";
  const old = before?.get(pathOf(page.url));
  return old && hadProblem(old) ? "fixed" : "clean";
}

/** @param {number} count
 * @param {string} one
 * @param {string} many
 */
function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

/** @param {PageSummary} page */
function pageDetail(page) {
  const parts = [];
  if (Number(page.critical) > 0) parts.push(plural(Number(page.critical), "critical problem", "critical problems"));
  if (Number(page.warnings) > 0) parts.push(plural(Number(page.warnings), "warning", "warnings"));
  if (Number(page.notices) > 0) parts.push(plural(Number(page.notices), "notice", "notices"));
  return parts.join(", ");
}

/** @param {Square} page */
export function squareText(page) {
  if (page.detail) return `${page.path}: ${page.detail}`;
  return `${page.path}: ${page.tone === "fixed" ? "fixed since last audit" : "no problems"}`;
}

/** @param {PageSummary[]} pages
 * @param {PageSummary[] | null} [previous]
 * @returns {Section[]}
 */
export function crawlMapSections(pages, previous = null) {
  const before = previous ? new Map(previous.map((page) => [pathOf(page.url), page])) : null;
  const groups = /** @type {Map<string, Square[]>} @description Squares by first path segment. */ (new Map());
  for (const page of pages) {
    const key = sectionOf(page.url);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push({ path: pathOf(page.url), tone: toneOf(page, before), detail: pageDetail(page) });
  }
  const named = [...groups.entries()]
    .filter(([key, list]) => key && list.length > 1)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const shown = named.slice(0, MAX_SECTIONS - 1);
  const shownKeys = new Set(shown.map(([key]) => key));
  const other = [...groups.entries()].filter(([key]) => !shownKeys.has(key)).flatMap(([, list]) => list);
  const rank = (/** @type {[string, Square[]]} */ [, list]) => ({
    losing: list.filter((page) => page.tone === "critical" || page.tone === "warning").length,
    pages: list.length
  });
  const sections = [...shown]
    .sort((a, b) => compareSections(rank(a), rank(b)))
    .map(([key, list]) => ({ label: key, pages: list }));
  if (other.length) sections.push({ label: "Other", pages: other });
  return sections;
}

/** @param {Section[]} sections */
export function countBy(sections) {
  const counts = Object.fromEntries(TONES.map(([key]) => [key, 0]));
  for (const section of sections) for (const page of section.pages) counts[page.tone] += 1;
  return counts;
}

/** @param {Section} section */
export function sectionSummary(section) {
  const counts = countBy([section]);
  const parts = TONES.filter(([key]) => counts[key]).map(([key, label]) => `${counts[key]} ${label.toLowerCase()}`);
  return `${section.label}: ${section.pages.length} page${section.pages.length === 1 ? "" : "s"}, ${parts.join(", ")}`;
}

/** @param {any[]} pages
 * @returns {number[]} the squares in each row "Pages by section" draws for them, empty when the report has no such
 *   map */
export function sectionSquares(pages) {
  if (pages.length < BAND_MIN_PAGES) return [];
  const per = sitePagesPerSquare(pages.length);
  return crawlMapSections(pages).map((section) => Math.ceil(section.pages.length / per));
}

/** @param {any[]} pages
 * @returns {number} how many rows "Pages by section" draws for them, 0 when the report has no such map */
export const sectionRows = (pages) => sectionSquares(pages).length;
