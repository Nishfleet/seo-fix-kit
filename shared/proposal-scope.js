import { issuePatternKey, scoreFindingKey, scoreFindings } from "./fix-patterns.js";

export function proposalPlan(report = {}, limit = 30) {
  const plan = Array.isArray(report.repairPlan) ? report.repairPlan : [];
  const groups = new Map();
  for (const item of plan) {
    if (!item?.title) continue;
    const key = issuePatternKey(item.title);
    const group = groups.get(key);
    if (group) {
      if (!group.titles.includes(String(item.title))) group.titles.push(String(item.title));
      continue;
    }
    if (groups.size >= limit) continue;
    groups.set(key, { ...item, key, titles: [String(item.title)] });
  }
  return [...groups.values()].map((group) => ({
    ...group,
    title: group.titles.length > 1 ? group.key : group.titles[0],
    pages: group.titles.length
  }));
}

export function proposalScore(report = {}, items = []) {
  const score = Math.max(0, Math.min(100, Number(report.score) || 0));
  const keys = new Set(items.map((item) => issuePatternKey(item.title)));
  if (Array.isArray(report.findings) && report.findings.length) {
    const after = scoreFindings(report.findings.filter((finding) => !keys.has(scoreFindingKey(finding))));
    return Math.max(score, Math.min(100, after));
  }
  const gain = proposalPlan(report).reduce(
    (sum, item) => sum + (keys.has(item.key) ? Math.max(0, Number(item.scoreGain) || 0) : 0),
    0
  );
  return Math.min(100, Math.round(score + gain));
}
