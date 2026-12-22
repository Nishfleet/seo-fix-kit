import { issuePatternKey } from "./fix-patterns.js";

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
    if (!patterns.has(key)) patterns.set(key, { title: patternTitle(finding.title), severity: finding.severity });
  }
  return patterns;
}

function missingFrom(from, to) {
  return [...from.entries()].filter(([key]) => !to.has(key)).map(([, value]) => value);
}

/** @param {Array<{ id: string, createdAt: string, score: number | null, report: any }>} checks oldest first */
export function reportSteps(checks) {
  let before = null;
  let previousScore = null;
  return checks.map((check) => {
    const now = openPatterns(check.report);
    const score = Number.isFinite(check.score) ? check.score : null;
    const fixed = before ? missingFrom(before, now) : null;
    const added = before ? missingFrom(now, before) : null;
    const step = {
      id: check.id,
      createdAt: check.createdAt,
      score,
      change: score !== null && previousScore !== null ? score - previousScore : null,
      open: now.size,
      fixedCount: fixed ? fixed.length : null,
      newCount: added ? added.length : null,
      fixed: fixed ? fixed.slice(0, SHOWN_TITLES) : [],
      new: added ? added.slice(0, SHOWN_TITLES) : []
    };
    before = now;
    previousScore = score;
    return step;
  });
}
