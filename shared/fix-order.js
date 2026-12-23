import { distinctFixes, issuePatternKey } from "./fix-patterns.js";
import { ownerCanFix } from "./platform-limits.js";

const SEVERITY_RANK = { critical: 0, warning: 1, notice: 2 };
const severityRank = (severity) => SEVERITY_RANK[severity] ?? 3;

/** @param {any} report
 * @returns {any[]} the open findings in the order the report's To fix list shows them.
 */
export function openFindings(report) {
  const open = (report?.findings || []).filter((finding) => finding && finding.severity !== "good");
  if ((report?.searchPerformance || report?.search_performance)?.status !== "ready") return open;
  const plan = report.repairPlan || [];
  const rank = (finding) => {
    const index = plan.findIndex((item) => item.title === finding.title);
    return index === -1 ? plan.length : index;
  };
  return [...open].sort((a, b) => rank(a) - rank(b));
}

/** @param {any[]} findings
 * @returns {{ key: string, finding: any }[]} one entry per problem, holding its most severe finding, in the order the
 * problems first appear.
 */
export function problemGroups(findings) {
  const groups = new Map();
  for (const finding of findings) {
    const key = issuePatternKey(finding.title);
    const group = groups.get(key);
    if (!group) groups.set(key, { key, finding });
    else if (severityRank(finding.severity) < severityRank(group.finding.severity)) group.finding = finding;
  }
  return [...groups.values()];
}

/** @param {any} report
 * @param {any[]} [issues]
 * @returns {any[]} the fixes the report's "Fix these first" list starts from.
 */
export function fixFirst(report, issues = openFindings(report)) {
  const fixable = (report?.repairPlan || []).filter(ownerCanFix);
  if (fixable.length) return distinctFixes(fixable, 3);
  return [...issues.filter(ownerCanFix)]
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .slice(0, 3)
    .map((finding) => ({ title: finding.title, workType: finding.severity, estimatedEffort: finding.pageLabel }));
}

/** @param {any[]} plan @param {any} finding */
export function planFor(plan, finding) {
  return (
    plan.find((fix) => fix.title === finding.title) ||
    plan.find((fix) => issuePatternKey(fix.title) === issuePatternKey(finding.title))
  );
}

/** @param {any} report
 * @param {number} [limit]
 * @returns {Array<{ title: string, severity: string, issueId: string, points: number | null, first: boolean }>} the
 * report's To fix list as it shows it: "Fix these first", then the rest, one entry per problem.
 */
export function fixNextList(report, limit = 5) {
  const issues = openFindings(report);
  const groups = problemGroups(issues);
  const plan = report?.repairPlan || [];
  const first = fixFirst(report, issues)
    .map((fix) => groups.find((group) => group.key === issuePatternKey(fix.title)))
    .filter(Boolean);
  return [...first, ...groups.filter((group) => !first.includes(group))].slice(0, limit).map((group, index) => {
    const points = Number(planFor(plan, group.finding)?.scoreGain);
    return {
      title: group.key,
      severity: String(group.finding.severity || "notice"),
      issueId: String(group.finding.id || ""),
      points: points > 0 ? points : null,
      first: index < first.length
    };
  });
}
