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

/** @template T
 * @param {T[]} items
 * @param {(item: T) => unknown} [titleOf]
 * @returns {{ key: string, items: T[] }[]} the report's grouping, for every screen that counts or lists problems: one
 * problem found on several pages ("Slow rendered load on /a", "... on /b") is one group, as on the report's To fix
 * list. Groups keep the order their first item appears in.
 */
export function groupByProblem(items = [], titleOf = (item) => /** @type {any} */ (item)?.title) {
  /** @type {Map<string, { key: string, items: T[] }>} */
  const groups = new Map();
  for (const item of items) {
    const key = issuePatternKey(titleOf(item));
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, items: [item] });
  }
  return [...groups.values()];
}

/** @param {any} report @returns {number} problems on the report's To fix list: open findings grouped by problem. */
export function countToFix(report) {
  const open = (report?.findings || []).filter((/** @type {any} */ finding) => finding && finding.severity !== "good");
  return groupByProblem(open).length;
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

/** @typedef {{ title?: unknown, severity?: unknown, ruleId?: unknown, advisory?: unknown }} ScoredFinding
 */

/** @description The score group a finding counts in: the rule id the engine stamps on it (shared/rule-ids.js), so one
 * problem on many pages is one group and rewording a check doesn't move it. A finding or plan item from before rule
 * ids has none and groups by its title without the page, as it always did, so old reports keep their scores. This
 * module stays free of the rule registry because the signed-in app imports it.
 * @param {ScoredFinding} finding
 * @returns {string}
 */
export function scoreFindingKey(finding) {
  return typeof finding.ruleId === "string" && finding.ruleId
    ? `rule:${finding.ruleId}`
    : issuePatternKey(finding.title || "Unknown issue");
}

/** @description The name of the scoring method, stamped on every report as `scoringMethod`. */
export const SCORING_METHOD = "deduped-template-penalty-v1";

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

/** @param {(ScoredFinding | null | undefined)[]} findings
 * @returns {Map<string, { key: string, count: number, penalty: number }>} each score group's findings and penalty */
function groupPenalties(findings) {
  const groups = new Map();
  for (const finding of findings) {
    if (!finding || finding.severity === "good" || finding.advisory) continue;
    const key = scoreFindingKey(finding);
    const group = groups.get(key) || { key, critical: 0, warning: 0, notice: 0 };
    if (finding.severity === "critical") group.critical += 1;
    if (finding.severity === "warning") group.warning += 1;
    if (finding.severity === "notice") group.notice += 1;
    groups.set(key, group);
  }
  return new Map(
    [...groups.values()].map((group) => [
      group.key,
      {
        key: group.key,
        count: group.critical + group.warning + group.notice,
        penalty:
          severityPenalty(group.critical, "critical") +
          severityPenalty(group.warning, "warning") +
          severityPenalty(group.notice, "notice")
      }
    ])
  );
}

/** @param {(ScoredFinding | null | undefined)[]} [findings]
 * @returns {{ method: string, penalty: number, repeated: { key: string, count: number, penalty: number }[] }}
 */
export function scoreBreakdown(findings = []) {
  let penalty = 0;
  const repeated = [];
  for (const group of groupPenalties(findings).values()) {
    penalty += group.penalty;
    if (group.count > 1)
      repeated.push({ key: group.key, count: group.count, penalty: Number(group.penalty.toFixed(2)) });
  }

  return { method: SCORING_METHOD, penalty: Number(penalty.toFixed(2)), repeated };
}

/** @param {(ScoredFinding | null | undefined)[]} [findings]
 * @returns {Map<string, number>} for each score group (scoreFindingKey), the points the score rises by once every
 * finding in it is fixed: the same sum scoreFindings makes, without that group.
 */
export function scoreGains(findings = []) {
  const groups = groupPenalties(findings);
  const total = [...groups.values()].reduce((sum, group) => sum + group.penalty, 0);
  const score = scoreFromPenalty(total);
  return new Map([...groups.values()].map((group) => [group.key, scoreFromPenalty(total - group.penalty) - score]));
}

/** @param {{ findings?: any[], servedError?: unknown } | null | undefined} report
 * @returns {(item: { title?: unknown, ruleId?: unknown } | null | undefined) => number} a problem's points: how much
 * the report's score rises once every finding in its score group is fixed (scoreGains over the report's findings).
 * The one source of points for every screen and for the repair plan's stored scoreGain (withScoreGains), so a
 * problem the plan leaves out shows the same points as one it lists. The lookup takes a finding, or a plan item that
 * names one by title. A report whose site served an error has no score to raise, so nothing on it has points.
 */
export function problemPoints(report) {
  const findings = Array.isArray(report?.findings) ? report.findings : [];
  const gains = report?.servedError ? new Map() : scoreGains(findings);
  /** @param {any} item @returns {number | undefined} */
  const named = (item) => {
    const title = String(item.title || "");
    const key = issuePatternKey(title);
    const finding =
      findings.find((entry) => entry && entry.title === title) ||
      findings.find((entry) => entry && issuePatternKey(entry.title) === key);
    return finding ? gains.get(scoreFindingKey(finding)) : undefined;
  };
  return (item) => {
    if (!item || !gains.size) return 0;
    const gain = gains.get(scoreFindingKey(item)) ?? named(item) ?? 0;
    return gain > 0 ? gain : 0;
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
