import { issuePatternKey, scoreFindingKey, scoreFromPenalty, severityPenalty } from "./fix-patterns.js";

const LIST_LIMIT = 5;
const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
const MAX_PAGES_SCORED = 2000;

const counted = (finding) => finding?.severity && finding.severity !== "good";
const pageOf = (finding, report) => String(finding.pageUrl || report?.url || "");
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

function findingsByPage(report) {
  const pages = new Map();
  for (const finding of report?.findings || []) {
    if (!counted(finding)) continue;
    const url = pageOf(finding, report);
    if (!pages.has(url)) pages.set(url, []);
    pages.get(url).push(finding);
  }
  return pages;
}

function pageStates(report, previous) {
  const now = findingsByPage(report);
  let critical = 0;
  let warning = 0;
  for (const findings of now.values()) {
    if (findings.some((finding) => finding.severity === "critical")) critical += 1;
    else if (findings.some((finding) => finding.severity === "warning")) warning += 1;
  }
  const scanned = new Set((report?.pages || []).map((page) => String(page.finalUrl || page.url || "")));
  let fixed = 0;
  if (previous)
    for (const [url, before] of findingsByPage(previous)) {
      const serious = before.some((finding) => finding.severity === "critical" || finding.severity === "warning");
      const stillScanned = scanned.size === 0 || scanned.has(url);
      if (serious && stillScanned && !now.has(url)) fixed += 1;
    }
  return { critical, warning, fixed: previous ? fixed : null };
}

const SEVERITIES = ["critical", "warning", "notice"];
const groupPenalty = (counts) =>
  SEVERITIES.reduce((sum, severity) => sum + severityPenalty(counts[severity] || 0, severity), 0);

function tally(findings) {
  const groups = new Map();
  for (const finding of findings) {
    if (!SEVERITIES.includes(finding.severity)) continue;
    const key = scoreFindingKey(finding);
    const counts = groups.get(key) || { critical: 0, warning: 0, notice: 0 };
    counts[finding.severity] += 1;
    groups.set(key, counts);
  }
  return groups;
}

function topLosers(report) {
  const site = tally((report?.findings || []).filter(counted));
  if (!site.size) return [];
  let total = 0;
  for (const counts of site.values()) total += groupPenalty(counts);
  const score = scoreFromPenalty(total);
  return [...findingsByPage(report)]
    .slice(0, MAX_PAGES_SCORED)
    .map(([url, findings]) => {
      let penalty = total;
      for (const [key, own] of tally(findings)) {
        const all = site.get(key);
        const rest = Object.fromEntries(SEVERITIES.map((severity) => [severity, all[severity] - own[severity]]));
        penalty -= groupPenalty(all) - groupPenalty(rest);
      }
      return { url, host: hostOf(url), points: scoreFromPenalty(penalty) - score };
    })
    .filter((page) => page.points > 0)
    .sort((a, b) => b.points - a.points || a.url.localeCompare(b.url))
    .slice(0, LIST_LIMIT);
}

function listed(issues = []) {
  return [...issues]
    .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3))
    .slice(0, LIST_LIMIT)
    .map((issue) => ({ title: String(issue.title || ""), url: String(issue.pageUrl || ""), severity: issue.severity }));
}

const GAINS_LIMIT = 40;

function planGains(report) {
  const gains = {};
  for (const item of report?.repairPlan || []) {
    const gain = Number(item?.scoreGain);
    const title = String(item?.title || "");
    if (!title || !(gain > 0) || title in gains) continue;
    gains[title] = gain;
    if (Object.keys(gains).length >= GAINS_LIMIT) break;
  }
  return gains;
}

/** @returns {number} problems on the report's To fix list: open findings grouped by problem, as ReportView does. */
export function countToFix(report) {
  const open = (report?.findings || []).filter((finding) => finding && finding.severity !== "good");
  return new Set(open.map((finding) => issuePatternKey(finding.title))).size;
}

/** @param {any} report @param {any} [previous] @param {any} [delta] */
export function buildHomeDigest(report, previous = null, delta = null) {
  const compared = delta?.status === "ready";
  return {
    toFix: countToFix(report),
    gains: planGains(report),
    pageStates: pageStates(report, previous?.id ? previous : null),
    topLosers: topLosers(report),
    changes: compared
      ? {
          broke: listed(delta.newIssues),
          fixed: listed(delta.fixedIssues),
          brokeCount: (delta.newIssues || []).length,
          fixedCount: (delta.fixedIssues || []).length
        }
      : null
  };
}
