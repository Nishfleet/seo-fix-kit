import { distinctFixes, issuePatternKey, problemPoints } from "./fix-patterns.js";
import { ISSUE_CATEGORIES, affectedUrls, issueCategory } from "./issue-list.js";
import { ownerCanFix } from "./platform-limits.js";

const SEVERITY_RANK = { critical: 0, warning: 1, notice: 2 };
/** @param {string} severity @returns {number} */
const severityRank = (severity) => SEVERITY_RANK[/** @type {keyof typeof SEVERITY_RANK} */ (severity)] ?? 3;

/** @param {any} report
 * @returns {any[]} the open findings in the order the report's To fix list shows them.
 */
export function openFindings(report) {
  const open = (report?.findings || []).filter((/** @type {any} */ finding) => finding && finding.severity !== "good");
  if ((report?.searchPerformance || report?.search_performance)?.status !== "ready") return open;
  const plan = report.repairPlan || [];
  /** @param {any} finding */
  const rank = (finding) => {
    const index = plan.findIndex((/** @type {any} */ item) => item.title === finding.title);
    return index === -1 ? plan.length : index;
  };
  return [...open].sort((a, b) => rank(a) - rank(b));
}

/** @param {any[]} findings
 * @returns {{ key: string, finding: any }[]} one entry per problem, holding its most severe finding, in the order the
 * problems first appear.
 */
export function problemGroups(findings) {
  /** @type {Map<string, { key: string, finding: any }>} */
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

/** @param {any} finding @returns {string} */
export function issueArea(finding) {
  const key = issueCategory(finding);
  return ISSUE_CATEGORIES.find((item) => item.key === key)?.label || "Other";
}

/** @param {any} report
 * @returns {Array<{ key: string, title: string, titles: string[], severity: string, finding: any, fix: string,
 *   area: string, scoreGain: number, pages: number, first: boolean }>} one entry per open problem in fix order. Each
 * scoreGain is the repair plan's, or, for a problem the plan leaves out, the points the report's own findings give it
 * by the same scoring (scoreGains), so every screen that lists fixes knows the same gain.
 */
export function toFixList(report) {
  const issues = openFindings(report);
  const groups = problemGroups(issues);
  const plan = report?.repairPlan || [];
  const points = problemPoints(report);
  const first = /** @type {{ key: string, finding: any }[]} */ (
    fixFirst(report, issues)
      .map((fix) => groups.find((group) => group.key === issuePatternKey(fix.title)))
      .filter(Boolean)
  );
  return [...first, ...groups.filter((group) => !first.includes(group))].map((group, index) => {
    const planned = planFor(plan, group.finding);
    const pages = affectedUrls(group.finding, issues).length;
    return {
      key: group.key,
      title: pages > 1 ? group.key : String(group.finding.title),
      titles: [
        ...new Set(
          issues.filter((issue) => issuePatternKey(issue.title) === group.key).map((issue) => String(issue.title))
        )
      ],
      severity: String(group.finding.severity || "notice"),
      finding: group.finding,
      fix: String(planned?.fix || group.finding.fix || ""),
      area: issueArea(group.finding),
      scoreGain: points(group.finding),
      pages: Math.max(1, pages),
      first: index < first.length
    };
  });
}

/** @param {any} report
 * @param {number} [limit]
 * @returns {Array<{ title: string, severity: string, issueId: string, points: number | null, first: boolean }>} the
 * report's To fix list as it shows it: "Fix these first", then the rest, one entry per problem.
 */
export function fixNextList(report, limit = 5) {
  return toFixList(report)
    .slice(0, limit)
    .map((item) => ({
      title: item.key,
      severity: item.severity,
      issueId: String(item.finding.id || ""),
      points: item.scoreGain > 0 ? item.scoreGain : null,
      first: item.first
    }));
}
