import { fixNextList } from "./fix-order.js";
import { countToFix, issuePatternKey, scoreFromPenalty, severityPenalty } from "./fix-patterns.js";
import { scoreKey } from "./rule-ids.js";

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
  let notice = 0;
  for (const findings of now.values()) {
    if (findings.some((finding) => finding.severity === "critical")) critical += 1;
    else if (findings.some((finding) => finding.severity === "warning")) warning += 1;
    else if (findings.some((finding) => finding.severity === "notice")) notice += 1;
  }
  const scanned = new Set((report?.pages || []).map((page) => String(page.finalUrl || page.url || "")));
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
const groupPenalty = (counts) =>
  SEVERITIES.reduce((sum, severity) => sum + severityPenalty(counts[severity] || 0, severity), 0);

function tally(findings) {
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

function planGainsByProblem(report) {
  const gains = new Map();
  for (const item of report?.repairPlan || []) {
    const gain = Number(item?.scoreGain);
    const key = item?.title ? scoreKey(item) : "";
    if (key && gain > 0 && !gains.has(key)) gains.set(key, gain);
  }
  return gains;
}

function topLosers(report) {
  const site = tally((report?.findings || []).filter(counted));
  if (!site.size) return [];
  let total = 0;
  for (const counts of site.values()) total += groupPenalty(counts);
  const score = scoreFromPenalty(total);
  const planned = planGainsByProblem(report);
  return [...findingsByPage(report)]
    .slice(0, MAX_PAGES_SCORED)
    .map(([url, findings]) => {
      let penalty = total;
      let wholeProblems = 0;
      for (const [key, own] of tally(findings)) {
        const all = site.get(key);
        const rest = Object.fromEntries(SEVERITIES.map((severity) => [severity, all[severity] - own[severity]]));
        penalty -= groupPenalty(all) - groupPenalty(rest);
        if (SEVERITIES.every((severity) => rest[severity] === 0))
          wholeProblems = Math.max(wholeProblems, planned.get(key) || 0);
      }
      const worst = [...findings].sort(
        (a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3)
      )[0];
      return {
        url,
        host: hostOf(url),
        points: Math.max(scoreFromPenalty(penalty) - score, wholeProblems),
        problem: issuePatternKey(worst?.title)
      };
    })
    .filter((page) => page.points > 0)
    .sort((a, b) => b.points - a.points || a.url.localeCompare(b.url))
    .slice(0, LIST_LIMIT);
}

function problems(report) {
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

function listed(groups) {
  return [...groups]
    .map((group) => ({ title: group.title, url: group.url, severity: group.severity, pages: group.pages.size }))
    .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) || b.pages - a.pages)
    .slice(0, LIST_LIMIT);
}

function compareProblems(report, previous) {
  const now = problems(report);
  const before = problems(previous);
  const broke = [...now.values()].filter((group) => !before.has(group.title));
  const fixed = [...before.values()].filter((group) => !now.has(group.title));
  return { broke: listed(broke), fixed: listed(fixed), brokeCount: broke.length, fixedCount: fixed.length };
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

/** @param {any} report @param {any} [previous] @param {any} [delta] */
export function buildHomeDigest(report, previous = null, delta = null) {
  const earlier = previous?.id ? previous : null;
  return {
    toFix: countToFix(report),
    toFixBefore: earlier ? countToFix(earlier) : null,
    fixNext: fixNextList(report, Infinity),
    fixNextComplete: true,
    gains: planGains(report),
    pageStates: pageStates(report, earlier),
    topLosers: topLosers(report),
    changes: earlier && (!delta || delta.status === "ready") ? compareProblems(report, earlier) : null
  };
}
