import { fixNextList } from "./fix-order.js";
import { countToFix, issuePatternKey, problemPoints, scoreFromPenalty, totalPenalty } from "./fix-patterns.js";
import { scoreKey } from "./rule-ids.js";

const LIST_LIMIT = 5;
/** @type {Record<string, number>} */
const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
const MAX_PAGES_SCORED = 2000;

/** @param {any} finding @returns {boolean} */
const counted = (finding) => finding?.severity && finding.severity !== "good";
/** @param {any} finding @param {any} report @returns {string} */
const pageOf = (finding, report) => String(finding.pageUrl || report?.url || "");
/** @param {string} url @returns {string} */
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {any} report @returns {Map<string, any[]>} */
function findingsByPage(report) {
  /** @type {Map<string, any[]>} */
  const pages = new Map();
  for (const finding of report?.findings || []) {
    if (!counted(finding)) continue;
    const url = pageOf(finding, report);
    if (!pages.has(url)) pages.set(url, []);
    /** @type {any[]} */ (pages.get(url)).push(finding);
  }
  return pages;
}

/** @param {any} report @param {any} previous */
function pageStates(report, previous) {
  const now = findingsByPage(report);
  let critical = 0;
  let warning = 0;
  let notice = 0;
  for (const findings of now.values()) {
    if (findings.some((finding) => finding.severity === "critical")) critical += 1;
    else if (findings.some((finding) => finding.severity === "warning")) warning += 1;
    else if (findings.some((finding) => finding.severity === "notice")) notice += 1;
  }
  const scanned = new Set(
    (report?.pages || []).map((/** @type {any} */ page) => String(page.finalUrl || page.url || ""))
  );
  let fixed = 0;
  if (previous)
    for (const [url, before] of findingsByPage(previous)) {
      const serious = before.some((finding) => finding.severity === "critical" || finding.severity === "warning");
      const stillScanned = scanned.size === 0 || scanned.has(url);
      if (serious && stillScanned && !now.has(url)) fixed += 1;
    }
  return { critical, warning, notice, fixed: previous ? fixed : null };
}

const SEVERITIES = ["critical", "warning", "notice"];

/** @param {any[]} findings @returns {Map<string, Record<string, number>>} */
function tally(findings) {
  /** @type {Map<string, Record<string, number>>} */
  const groups = new Map();
  for (const finding of findings) {
    if (!SEVERITIES.includes(finding.severity)) continue;
    const key = scoreKey(finding);
    const counts = groups.get(key) || { critical: 0, warning: 0, notice: 0 };
    counts[finding.severity] += 1;
    groups.set(key, counts);
  }
  return groups;
}

/** @param {any} report */
function topLosers(report) {
  const site = tally((report?.findings || []).filter(counted));
  if (!site.size) return [];
  const score = scoreFromPenalty(totalPenalty(site.values()));
  return [...findingsByPage(report)]
    .slice(0, MAX_PAGES_SCORED)
    .map(([url, findings]) => {
      const without = new Map(site);
      for (const [key, own] of tally(findings)) {
        const all = /** @type {Record<string, number>} */ (site.get(key));
        without.set(key, Object.fromEntries(SEVERITIES.map((severity) => [severity, all[severity] - own[severity]])));
      }
      const penalty = totalPenalty(without.values());
      const worst = [...findings].sort(
        (a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3)
      )[0];
      return {
        url,
        host: hostOf(url),
        points: scoreFromPenalty(penalty) - score,
        problem: issuePatternKey(worst?.title)
      };
    })
    .filter((page) => page.points > 0)
    .sort((a, b) => b.points - a.points || a.url.localeCompare(b.url))
    .slice(0, LIST_LIMIT);
}

/** @typedef {{ title: string, severity: string, url: string, pages: Set<string> }} ProblemGroup */

/** @param {any} report @returns {Map<string, ProblemGroup>} */
function problems(report) {
  /** @type {Map<string, ProblemGroup>} */
  const groups = new Map();
  for (const finding of report?.findings || []) {
    if (!finding || finding.severity === "good") continue;
    const title = issuePatternKey(finding.title);
    const group = groups.get(title) || {
      title,
      severity: finding.severity,
      url: pageOf(finding, report),
      pages: new Set()
    };
    if ((SEVERITY_ORDER[finding.severity] ?? 3) < (SEVERITY_ORDER[group.severity] ?? 3))
      group.severity = finding.severity;
    group.pages.add(pageOf(finding, report));
    groups.set(title, group);
  }
  return groups;
}

/** @param {Iterable<ProblemGroup>} groups */
function listed(groups) {
  return [...groups]
    .map((group) => ({ title: group.title, url: group.url, severity: group.severity, pages: group.pages.size }))
    .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) || b.pages - a.pages)
    .slice(0, LIST_LIMIT);
}

/** @param {any} report @param {any} previous */
function compareProblems(report, previous) {
  const now = problems(report);
  const before = problems(previous);
  const broke = [...now.values()].filter((group) => !before.has(group.title));
  const fixed = [...before.values()].filter((group) => !now.has(group.title));
  return { broke: listed(broke), fixed: listed(fixed), brokeCount: broke.length, fixedCount: fixed.length };
}

const GAINS_LIMIT = 40;

/** @param {any} report @returns {Record<string, number>} points by title for Home's repair items, from problemPoints:
 * the plan's items first, then the open findings it leaves out. */
function problemGains(report) {
  /** @type {Record<string, number>} */
  const gains = {};
  const points = problemPoints(report);
  const open = (report?.findings || []).filter(counted);
  for (const item of [...(report?.repairPlan || []), ...open]) {
    const gain = points(item);
    const title = String(item?.title || "");
    if (!title || !(gain > 0) || title in gains) continue;
    gains[title] = gain;
    if (Object.keys(gains).length >= GAINS_LIMIT) break;
  }
  return gains;
}

/** @param {any} report @param {any} [previous] @param {any} [delta] */
export function buildHomeDigest(report, previous = null, delta = null) {
  const earlier = previous?.id ? previous : null;
  return {
    toFix: countToFix(report),
    toFixBefore: earlier ? countToFix(earlier) : null,
    fixNext: fixNextList(report, Infinity),
    fixNextComplete: true,
    gains: problemGains(report),
    pageStates: pageStates(report, earlier),
    topLosers: topLosers(report),
    changes: earlier && (!delta || delta.status === "ready") ? compareProblems(report, earlier) : null
  };
}
