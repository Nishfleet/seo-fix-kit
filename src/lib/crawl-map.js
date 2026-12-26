import { compareSections } from "../../shared/page-segments.js";
import { summarizePages } from "./page-scoring.js";

const MAX_SECTIONS = 7;
export const TONES = [
  ["critical", "Critical"],
  ["warning", "Warning"],
  ["notice", "Notices only"],
  ["fixed", "Fixed since last audit"],
  ["clean", "No problems"]
];

function pathOf(url) {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return String(url || "/");
  }
}

function sectionOf(url) {
  const first = pathOf(url).split("/").filter(Boolean)[0];
  return first ? `/${first}` : "";
}

export function pagesOf(report) {
  if (!report) return [];
  if (Array.isArray(report.pageSummaries) && report.pageSummaries.length) return report.pageSummaries;
  if (Array.isArray(report.pages) && report.pages.length) {
    return summarizePages(report.pages, report.findings || [], report.url);
  }
  return [];
}

function hadProblem(page) {
  return Number(page.critical) > 0 || Number(page.warnings) > 0;
}

function toneOf(page, before) {
  if (Number(page.critical) > 0) return "critical";
  if (Number(page.warnings) > 0) return "warning";
  if (Number(page.notices) > 0) return "notice";
  const old = before?.get(pathOf(page.url));
  return old && hadProblem(old) ? "fixed" : "clean";
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function pageDetail(page) {
  const parts = [];
  if (Number(page.critical) > 0) parts.push(plural(Number(page.critical), "critical problem", "critical problems"));
  if (Number(page.warnings) > 0) parts.push(plural(Number(page.warnings), "warning", "warnings"));
  if (Number(page.notices) > 0) parts.push(plural(Number(page.notices), "notice", "notices"));
  return parts.join(", ");
}

export function squareText(page) {
  if (page.detail) return `${page.path}: ${page.detail}`;
  return `${page.path}: ${page.tone === "fixed" ? "fixed since last audit" : "no problems"}`;
}

export function crawlMapSections(pages, previous = null) {
  const before = previous ? new Map(previous.map((page) => [pathOf(page.url), page])) : null;
  const groups = new Map();
  for (const page of pages) {
    const key = sectionOf(page.url);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ path: pathOf(page.url), tone: toneOf(page, before), detail: pageDetail(page) });
  }
  const named = [...groups.entries()]
    .filter(([key, list]) => key && list.length > 1)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const shown = named.slice(0, MAX_SECTIONS - 1);
  const shownKeys = new Set(shown.map(([key]) => key));
  const other = [...groups.entries()].filter(([key]) => !shownKeys.has(key)).flatMap(([, list]) => list);
  const rank = ([, list]) => ({
    losing: list.filter((page) => page.tone === "critical" || page.tone === "warning").length,
    pages: list.length
  });
  const sections = [...shown]
    .sort((a, b) => compareSections(rank(a), rank(b)))
    .map(([key, list]) => ({ label: key, pages: list }));
  if (other.length) sections.push({ label: "Other", pages: other });
  return sections;
}

export function countBy(sections) {
  const counts = Object.fromEntries(TONES.map(([key]) => [key, 0]));
  for (const section of sections) for (const page of section.pages) counts[page.tone] += 1;
  return counts;
}

export function sectionSummary(section) {
  const counts = countBy([section]);
  const parts = TONES.filter(([key]) => counts[key]).map(([key, label]) => `${counts[key]} ${label.toLowerCase()}`);
  return `${section.label}: ${section.pages.length} pages, ${parts.join(", ")}`;
}

const BAND_MIN_PAGES = 10;

/** @param {any[]} pages
 * @returns {number} how many rows "Pages by section" draws for them, 0 when the report has no such map */
export const sectionRows = (pages) => (pages.length >= BAND_MIN_PAGES ? crawlMapSections(pages).length : 0);
