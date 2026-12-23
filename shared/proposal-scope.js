import { issuePatternKey } from "./fix-patterns.js";
import { toFixList } from "./fix-order.js";

export function proposalPlan(report = {}, limit = 30) {
  return toFixList(report)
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
      first: item.first
    }));
}

export function proposalDefaultPicks(plan = []) {
  const first = plan.filter((item) => item.first && item.scoreGain > 0);
  return (first.length ? first : plan.slice(0, 5)).map((item) => item.title);
}

export function proposalScore(report = {}, items = []) {
  const score = Math.max(0, Math.min(100, Number(report.score) || 0));
  const keys = new Set(items.map((item) => issuePatternKey(item.title)));
  const gain = toFixList(report).reduce((sum, item) => sum + (keys.has(item.key) ? item.scoreGain : 0), 0);
  return Math.min(100, Math.round(score + gain));
}
