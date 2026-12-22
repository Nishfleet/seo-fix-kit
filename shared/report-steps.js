import { issuePatternKey } from "./fix-patterns.js";
import { openIssueKeys } from "./report-delta.js";

const SHOWN_TITLES = 20;
export const HISTORY_STEPS = 12;

function patternTitle(title) {
  return String(title || "")
    .replace(/\s+on\s+(?:home|\/\S*?)(?=:?(?:\s|$))/gi, "")
    .trim();
}

export function openPatterns(report) {
  const patterns = new Map();
  for (const finding of report?.findings || []) {
    if (!finding || finding.severity === "good") continue;
    const key = issuePatternKey(finding.title);
    const known = patterns.get(key);
    if (known) known.pages += 1;
    else patterns.set(key, { title: patternTitle(finding.title), severity: finding.severity, pages: 1 });
  }
  return patterns;
}

function missingFrom(from, to) {
  return [...from.entries()].filter(([key]) => !to.has(key)).map(([, value]) => value);
}

function countMissing(from, to) {
  let count = 0;
  for (const key of from) if (!to.has(key)) count += 1;
  return count;
}

function pageChanges(before, now) {
  return [...now.entries()]
    .filter(([key, value]) => before.has(key) && before.get(key).pages !== value.pages)
    .map(([key, value]) => ({
      title: value.title,
      severity: value.severity,
      before: before.get(key).pages,
      now: value.pages
    }))
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before));
}

/** @param {Array<{ id: string, createdAt: string, score: number | null, report: any }>} checks oldest first */
export function reportSteps(checks) {
  let before = null;
  let beforeKeys = null;
  let previousScore = null;
  return checks.map((check) => {
    const now = openPatterns(check.report);
    const keys = openIssueKeys(check.report);
    const score = Number.isFinite(check.score) ? check.score : null;
    const fixed = before ? missingFrom(before, now) : null;
    const added = before ? missingFrom(now, before) : null;
    const changed = before ? pageChanges(before, now) : [];
    const step = {
      id: check.id,
      createdAt: check.createdAt,
      score,
      change: score !== null && previousScore !== null ? score - previousScore : null,
      open: now.size,
      fixedCount: fixed ? fixed.length : null,
      newCount: added ? added.length : null,
      pagesFixed: beforeKeys ? countMissing(beforeKeys, keys) : null,
      pagesNew: beforeKeys ? countMissing(keys, beforeKeys) : null,
      fixed: fixed ? fixed.slice(0, SHOWN_TITLES) : [],
      new: added ? added.slice(0, SHOWN_TITLES) : [],
      changed: changed.slice(0, SHOWN_TITLES),
      changedCount: changed.length
    };
    before = now;
    beforeKeys = keys;
    previousScore = score;
    return step;
  });
}
