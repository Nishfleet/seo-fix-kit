import { distinctFixes, scoreFindings, scoreFromPenalty, severityPenalty } from "./fix-patterns.js";
import { scoreKey } from "./rule-ids.js";

export function withScoreGains(plan = [], findings = [], score = scoreFindings(findings)) {
  const groups = new Map();
  for (const finding of findings) {
    if (!finding || finding.severity === "good" || finding.advisory) continue;
    const key = scoreKey(finding);
    const group = groups.get(key) || { count: 0, penalty: 0, critical: 0, warning: 0, notice: 0 };
    group.count += 1;
    if (["critical", "warning", "notice"].includes(finding.severity)) group[finding.severity] += 1;
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.penalty =
      severityPenalty(group.critical, "critical") +
      severityPenalty(group.warning, "warning") +
      severityPenalty(group.notice, "notice");
  }
  const gains = new Map();
  return plan.map((item) => {
    const key = scoreKey(item);
    if (!gains.has(key)) {
      let penalty = 0;
      for (const [otherKey, group] of groups) if (otherKey !== key) penalty += group.penalty;
      const count = groups.get(key)?.count || 0;
      gains.set(key, { count, gain: count ? scoreFromPenalty(penalty) - score : 0 });
    }
    const { count, gain } = gains.get(key);
    return count ? { ...item, scoreGain: gain, sameIssueCount: count } : item;
  });
}

export function projectedScore(plan = [], findings = [], score = scoreFindings(findings), limit = 3) {
  const top = distinctFixes(plan, limit);
  const keys = new Set(top.map((item) => scoreKey(item)));
  const after = scoreFindings(findings.filter((finding) => !keys.has(scoreKey(finding))));
  return after > score ? { fixes: top.length, from: score, to: after } : null;
}
