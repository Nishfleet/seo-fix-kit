import { issuePatternKey } from "./fix-patterns.js";
import { toFixList } from "./fix-order.js";
import { onSite } from "./url.js";

/** @typedef {{ url?: string, origin?: string, score?: unknown }} ProposalReport */
/** @typedef {ReturnType<typeof proposalPlan>[number]} ProposalPlanItem */

/** @param {ProposalReport} [report] the audit report @param {number} [limit] */
export function proposalPlan(report = {}, limit = 30) {
  const site = report.url || report.origin;
  return toFixList(report)
    .filter((item) => onSite(item.finding?.pageUrl || item.finding?.finalUrl, site))
    .slice(0, limit)
    .map((item) => ({
      key: item.key,
      title: item.title,
      titles: item.titles,
      severity: item.severity,
      fix: item.fix,
      area: item.area,
      scoreGain: item.scoreGain,
      pages: item.pages,
      first: item.first,
      ...(item.pages === 1 && item.finding?.pageUrl ? { pageUrl: String(item.finding.pageUrl) } : {})
    }));
}

/** @param {Pick<ProposalPlanItem, "first" | "scoreGain" | "title">[]} [plan] @returns {string[]} */
export function proposalDefaultPicks(plan = []) {
  const first = plan.filter((item) => item.first && item.scoreGain > 0);
  return (first.length ? first : plan.slice(0, 5)).map((item) => item.title);
}

/** @param {ProposalReport} [report] the audit report @param {{ title: string }[]} [items] the picked scope
 * @returns {number} */
export function proposalScore(report = {}, items = []) {
  const score = Math.max(0, Math.min(100, Number(report.score) || 0));
  const keys = new Set(items.map((item) => issuePatternKey(item.title)));
  const gain = toFixList(report).reduce((sum, item) => sum + (keys.has(item.key) ? item.scoreGain : 0), 0);
  return Math.min(100, Math.round(score + gain));
}
