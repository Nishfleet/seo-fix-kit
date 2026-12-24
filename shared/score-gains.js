import { distinctFixes, problemPoints, scoreFindingKey, scoreFindings } from "./fix-patterns.js";
import { scoreKey } from "./rule-ids.js";

/** @param {any[]} [plan]
 * @param {any[]} [findings]
 * @returns {any[]} the plan with each item's scoreGain and sameIssueCount, from problemPoints over the findings, so
 * the stored plan and every screen that reads points give the same number. An item matches its findings by rule id,
 * by the rule its title resolves to, or by the finding it names; an item no open finding backs gets neither field.
 */
export function withScoreGains(plan = [], findings = []) {
  const points = problemPoints({ findings });
  const counts = new Map();
  const byRule = new Map();
  for (const finding of findings) {
    if (!finding || finding.severity === "good" || finding.advisory) continue;
    const key = scoreFindingKey(finding);
    counts.set(key, (counts.get(key) || 0) + 1);
    if (!byRule.has(scoreKey(finding))) byRule.set(scoreKey(finding), finding);
  }
  /** @param {any} item */
  const titled = (item) =>
    findings.find((finding) => finding && finding.title === item.title && counts.has(scoreFindingKey(finding)));
  return plan.map((item) => {
    const finding = counts.has(scoreFindingKey(item)) ? item : byRule.get(scoreKey(item)) || titled(item);
    const count = finding ? counts.get(scoreFindingKey(finding)) || 0 : 0;
    return count ? { ...item, scoreGain: points(finding), sameIssueCount: count } : item;
  });
}

/** @description The score after the top distinct fixes in the plan, when that beats the current score; otherwise null.
 * @param {any[]} [plan]
 * @param {any[]} [findings]
 * @param {number} [score]
 * @param {number} [limit]
 */
export function projectedScore(plan = [], findings = [], score = scoreFindings(findings), limit = 3) {
  const top = distinctFixes(plan, limit);
  const keys = new Set(top.map((item) => scoreKey(item)));
  const after = scoreFindings(findings.filter((finding) => !keys.has(scoreKey(finding))));
  return after > score ? { fixes: top.length, from: score, to: after } : null;
}
