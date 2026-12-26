import { issuePatternKey } from "./fix-patterns.js";
import { openIssueKeys } from "./report-delta.js";

/** @typedef {{ title?: string, severity?: string }} StepFinding */
/** @typedef {{ findings?: (StepFinding | null | undefined)[] | null } | null | undefined} StepReport */
/** @typedef {{ title: string, severity: string | undefined, pages: number }} OpenPattern */
/** @typedef {{ id: string, createdAt: string, score: number | null, report: StepReport }} StepCheck */

const SHOWN_TITLES = 20;
export const HISTORY_STEPS = 12;

/** @param {string | undefined} title */
function patternTitle(title) {
  return String(title || "")
    .replace(/\s+on\s+(?:home|\/\S*?)(?=:?(?:\s|$))/gi, "")
    .trim();
}

/** @param {StepReport} report @returns {Map<string, OpenPattern>} */
export function openPatterns(report) {
  /** @type {Map<string, OpenPattern>} */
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

/** @param {Map<string, OpenPattern>} from @param {Map<string, OpenPattern>} to */
function missingFrom(from, to) {
  return [...from.entries()].filter(([key]) => !to.has(key)).map(([, value]) => value);
}

/** @param {Set<string>} from @param {Set<string>} to */
function countMissing(from, to) {
  let count = 0;
  for (const key of from) if (!to.has(key)) count += 1;
  return count;
}

/** @param {Map<string, OpenPattern>} before @param {Map<string, OpenPattern>} now */
function pageChanges(before, now) {
  return [...now.entries()]
    .flatMap(([key, value]) => {
      const old = before.get(key);
      return old && old.pages !== value.pages
        ? [{ title: value.title, severity: value.severity, before: old.pages, now: value.pages }]
        : [];
    })
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before));
}

/** @param {StepCheck[]} checks oldest first */
export function reportSteps(checks) {
  /** @type {Map<string, OpenPattern> | null} */
  let before = null;
  /** @type {Set<string> | null} */
  let beforeKeys = null;
  /** @type {number | null} */
  let previousScore = null;
  return checks.map((check) => {
    const now = openPatterns(check.report);
    const keys = openIssueKeys(check.report);
    const score = typeof check.score === "number" && Number.isFinite(check.score) ? check.score : null;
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
