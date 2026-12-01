/** @param {unknown} title
 * @returns {string}
 */
export function issuePatternKey(title) {
  const key = String(title || "")
    .replace(/\s+on\s+(?:home|\/\S*?)(?=:?(?:\s|$))/gi, "")
    .replace(/\sneeds cleanup.*/i, " needs cleanup")
    .trim();
  return key || "Unknown issue";
}

/** @typedef {{ title?: unknown, [key: string]: unknown }} FixPatternItem
 */

/** @param {FixPatternItem[]} [plan]
 * @param {number} [limit]
 * @returns {FixPatternItem[]}
 */
export function distinctFixes(plan = [], limit = 3) {
  if (!(limit > 0)) return [];
  const seen = new Set();
  const picked = [];
  for (const item of plan) {
    const key = issuePatternKey(item?.title);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(item);
    if (picked.length === limit) break;
  }
  return picked;
}

/** @typedef {{ title?: unknown, severity?: unknown }} ScoredFinding
 */

/** @param {ScoredFinding} finding
 * @returns {string}
 */
export function scoreFindingKey(finding) {
  return issuePatternKey(finding.title || "Unknown issue");
}

/** @param {(ScoredFinding | null | undefined)[]} findings
 * @returns {number}
 */
export function scoreFindings(findings) {
  return scoreFromPenalty(scoreBreakdown(findings).penalty);
}

/** @param {number} penalty
 * @returns {number}
 */
export function scoreFromPenalty(penalty) {
  return Math.max(0, Math.min(100, Math.round(100 - Number(penalty.toFixed(2)))));
}

/** @param {(ScoredFinding | null | undefined)[]} [findings]
 * @returns {{ method: string, penalty: number, repeated: { key: string, count: number, penalty: number }[] }}
 */
export function scoreBreakdown(findings = []) {
  const groups = new Map();
  for (const finding of findings) {
    if (!finding || finding.severity === "good") continue;
    const key = scoreFindingKey(finding);
    const group = groups.get(key) || { key, critical: 0, warning: 0, notice: 0 };
    if (finding.severity === "critical") group.critical += 1;
    if (finding.severity === "warning") group.warning += 1;
    if (finding.severity === "notice") group.notice += 1;
    groups.set(key, group);
  }

  let penalty = 0;
  const repeated = [];
  for (const group of groups.values()) {
    const groupPenalty =
      severityPenalty(group.critical, "critical") +
      severityPenalty(group.warning, "warning") +
      severityPenalty(group.notice, "notice");
    penalty += groupPenalty;
    const count = group.critical + group.warning + group.notice;
    if (count > 1) {
      repeated.push({
        key: group.key,
        count,
        penalty: Number(groupPenalty.toFixed(2))
      });
    }
  }

  return {
    method: "deduped-template-penalty-v1",
    penalty: Number(penalty.toFixed(2)),
    repeated
  };
}

const SEVERITY_PENALTIES = {
  critical: { first: 12, repeat: 4, cap: 28 },
  warning: { first: 5, repeat: 1.5, cap: 10 },
  notice: { first: 1, repeat: 0.25, cap: 3 }
};

/** @param {number} count
 * @param {keyof typeof SEVERITY_PENALTIES} severity
 * @returns {number}
 */
export function severityPenalty(count, severity) {
  if (!count) return 0;
  const { first, repeat, cap } = SEVERITY_PENALTIES[severity];
  return Math.min(cap, first + (count - 1) * repeat);
}
