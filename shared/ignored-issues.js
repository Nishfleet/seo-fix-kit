import { issuePatternKey, scoreBreakdown, scoreFindings } from "./fix-patterns.js";
import { cleanText } from "./text.js";

const comparableUrl = (value = "") => {
  try {
    const url = new URL(String(value));
    url.hash = "";
    return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "") || "/"}${url.search}`.toLowerCase();
  } catch {
    return String(value || "").toLowerCase();
  }
};

export function ignoreRuleFor(finding = {}, { everyPage = false, note = "" } = {}) {
  return {
    pattern: issuePatternKey(finding.title),
    pageUrl: everyPage ? "" : String(finding.pageUrl || ""),
    note: cleanText(note, 300)
  };
}

const matches = (rule, finding) =>
  finding?.severity &&
  finding.severity !== "good" &&
  issuePatternKey(finding.title) === rule.pattern &&
  (!rule.pageUrl || comparableUrl(rule.pageUrl) === comparableUrl(finding.pageUrl || ""));

export function applyIgnoredIssues(report, rules = []) {
  if (!report || !Array.isArray(report.findings) || !rules.length) return report;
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
  const count = (severity) => kept.filter((finding) => finding.severity === severity).length;
  return {
    ...report,
    findings: kept,
    ignoredFindings: ignored,
    score: scoreFindings(kept),
    summary: {
      ...(report.summary || {}),
      critical: count("critical"),
      warnings: count("warning"),
      notices: count("notice"),
      totalFindings: kept.length,
      ignored: ignored.length,
      scoring: scoreBreakdown(kept)
    },
    repairPlan: Array.isArray(report.repairPlan)
      ? report.repairPlan.filter((item) => !rules.some((rule) => matches(rule, item)))
      : report.repairPlan
  };
}
