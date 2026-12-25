import { issuePatternKey, scoreBreakdown, scoreFindings } from "./fix-patterns.js";
import { projectedScore, withScoreGains } from "./score-gains.js";
import { ruleIdFor, ruleKey } from "./rule-ids.js";
import { cleanText } from "./text.js";

/** @param {unknown} [value] @returns {string} */
const comparableUrl = (value = "") => {
  try {
    const url = new URL(String(value));
    url.hash = "";
    return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "") || "/"}${url.search}`.toLowerCase();
  } catch {
    return String(value || "").toLowerCase();
  }
};

/** @param {any} [finding] @param {{ everyPage?: boolean, note?: unknown }} [options] */
export function ignoreRuleFor(finding = {}, { everyPage = false, note = "" } = {}) {
  return {
    ruleId: ruleIdFor(finding),
    pattern: issuePatternKey(finding.title),
    pageUrl: everyPage ? "" : String(finding.pageUrl || ""),
    note: cleanText(note, 300)
  };
}

/** @description The problem a rule ignores: its rule id, or for a rule saved before rule ids (or for a check with no
 * registered id) the rule id its title pattern resolves to now, which a reworded check keeps through its alias. */
/** @param {any} rule @returns {string} */
const ruleTarget = (rule) => (rule.ruleId ? rule.ruleId : ruleKey(rule.pattern || ""));

/** @param {any} rule @param {any} finding @returns {boolean} */
const matches = (rule, finding) =>
  finding?.severity &&
  finding.severity !== "good" &&
  ruleKey(finding) === ruleTarget(rule) &&
  (!rule.pageUrl || comparableUrl(rule.pageUrl) === comparableUrl(finding.pageUrl || ""));

/** @param {any} item @param {any} finding */
const movedTo = (item, finding) => ({
  ...item,
  title: finding.title,
  pageUrl: finding.pageUrl || null,
  ...("pageLabel" in item ? { pageLabel: finding.pageLabel || null } : {}),
  ...("finalUrl" in item ? { finalUrl: finding.finalUrl || finding.pageUrl || null } : {}),
  ...("proof" in item && finding.evidence ? { proof: finding.evidence } : {})
});

/** @param {any[]} plan @param {any[]} rules @param {any[]} kept @returns {any[]} */
function keptPlan(plan, rules, kept) {
  /** @param {any} item */
  const ignored = (item) => rules.some((rule) => matches(rule, item));
  const planned = new Set(plan.filter((item) => !ignored(item)).map((item) => ruleKey(item)));
  const rows = [];
  for (const item of plan) {
    if (!ignored(item)) {
      rows.push(item);
      continue;
    }
    const key = ruleKey(item);
    const left = planned.has(key) ? null : kept.find((finding) => ruleKey(finding) === key);
    if (!left) continue;
    planned.add(key);
    rows.push(movedTo(item, left));
  }
  return rows;
}

/** @param {any} report @param {any[]} [rules] @returns {any} */
export function applyIgnoredIssues(report, rules = []) {
  if (!report || !Array.isArray(report.findings) || !rules.length) return report;
  /** @type {any[]} */
  const kept = [];
  const ignored = [...(report.ignoredFindings || [])];
  for (const finding of report.findings) {
    const rule = rules.find((item) => matches(item, finding));
    if (rule)
      ignored.push({
        ...finding,
        ignorePattern: rule.pattern,
        ignorePageUrl: rule.pageUrl || "",
        ignoreNote: rule.note || "",
        ignoredEveryPage: !rule.pageUrl
      });
    else kept.push(finding);
  }
  if (kept.length === report.findings.length) return report;
  /** @param {string} severity */
  const count = (severity) => kept.filter((finding) => finding.severity === severity).length;
  const score = scoreFindings(kept);
  const repairPlan = Array.isArray(report.repairPlan)
    ? withScoreGains(keptPlan(report.repairPlan, rules, kept), kept)
    : report.repairPlan;
  return {
    ...report,
    findings: kept,
    ignoredFindings: ignored,
    score,
    summary: {
      ...(report.summary || {}),
      critical: count("critical"),
      warnings: count("warning"),
      notices: count("notice"),
      totalFindings: kept.length,
      ignored: ignored.length,
      scoring: scoreBreakdown(kept)
    },
    repairPlan,
    ...("projectedScore" in report && Array.isArray(repairPlan)
      ? { projectedScore: projectedScore(repairPlan, kept, score) }
      : {})
  };
}
