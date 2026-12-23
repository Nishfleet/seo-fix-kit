import { buildPageChanges } from "./page-changes.js";
import { issuePatternKey } from "./fix-patterns.js";
import { reportServedError } from "./served-error.js";
import { cleanText, markdownLineBreaks, numberOrZero, signed } from "./text.js";

/** @typedef {"first_run" | "ready" | "skipped_served_error"} ReportDeltaStatus */

/** @param {any} [currentReport] @param {any} [previousReport] */
export function buildReportDelta(currentReport = {}, previousReport = null) {
  const servedNow = reportServedError(currentReport);
  const servedBefore = previousReport?.id ? reportServedError(previousReport) : null;
  if (servedNow || servedBefore) {
    const served = /** @type {import("./served-error.js").ServedError} */ (servedNow || servedBefore);
    return {
      status: /** @type {ReportDeltaStatus} */ ("skipped_served_error"),
      source: "saved-report-history",
      note: servedNow
        ? "Not compared with your last report: this audit got an error page instead of your site, so it has no score to compare."
        : "Not compared: the earlier report got an error page instead of your site, so it can't be a baseline.",
      servedError: {
        report: servedNow ? "current" : "previous",
        code: served.code,
        title: served.title,
        nextStep: served.nextStep
      },
      previous: null,
      summary: {
        pagesScannedNow: numberOrZero(currentReport.summary?.pagesScanned || currentReport.pages?.length)
      },
      fixedIssues: [],
      newIssues: [],
      persistentIssues: []
    };
  }
  if (!previousReport?.id) {
    return {
      status: /** @type {ReportDeltaStatus} */ ("first_run"),
      source: "saved-report-history",
      note: "No earlier report of this site to compare with.",
      previous: null,
      summary: {
        scoreNow: numberOrZero(currentReport.score),
        issuesNow: issueRows(currentReport).length,
        pagesScannedNow: numberOrZero(currentReport.summary?.pagesScanned || currentReport.pages?.length)
      },
      fixedIssues: [],
      newIssues: [],
      persistentIssues: []
    };
  }

  const currentIssues = issueRows(currentReport);
  const previousIssues = issueRows(previousReport);
  const currentByKey = mapByIssueKey(currentIssues);
  const previousByKey = mapByIssueKey(previousIssues);
  const fixedIssues = previousIssues.filter((issue) => !currentByKey.has(issue.key)).map(deltaIssue);
  const newIssues = currentIssues.filter((issue) => !previousByKey.has(issue.key)).map(deltaIssue);
  const persistentIssues = currentIssues
    .filter((issue) => previousByKey.has(issue.key))
    .map((issue) => {
      const before = previousByKey.get(issue.key);
      return deltaIssue({ ...issue, previousSeverity: before.severity, previousEvidence: before.evidence });
    });

  const scoreBefore = numberOrZero(previousReport.score);
  const scoreNow = numberOrZero(currentReport.score);
  const issuesBefore = previousIssues.length;
  const issuesNow = currentIssues.length;
  const pagesBefore = numberOrZero(previousReport.summary?.pagesScanned || previousReport.pages?.length);
  const pagesNow = numberOrZero(currentReport.summary?.pagesScanned || currentReport.pages?.length);

  return {
    status: /** @type {ReportDeltaStatus} */ ("ready"),
    source: "saved-report-history",
    note: "Compared with your last saved report of this site.",
    previous: {
      id: previousReport.id,
      url: previousReport.url || "",
      reportPath: previousReport.reportPath || `/beta/reports/${previousReport.id}`,
      scannedAt: previousReport.scannedAt || previousReport.createdAt || "",
      score: scoreBefore,
      issues: issuesBefore,
      pagesScanned: pagesBefore
    },
    summary: {
      scoreBefore,
      scoreNow,
      scoreDelta: scoreNow - scoreBefore,
      issuesBefore,
      issuesNow,
      issuesDelta: issuesNow - issuesBefore,
      pagesScannedBefore: pagesBefore,
      pagesScannedNow: pagesNow,
      pagesScannedDelta: pagesNow - pagesBefore,
      fixedIssuesCount: fixedIssues.length,
      newIssuesCount: newIssues.length,
      persistentIssuesCount: persistentIssues.length,
      criticalDelta: severityCount(currentIssues, "critical") - severityCount(previousIssues, "critical"),
      warningDelta: severityCount(currentIssues, "warning") - severityCount(previousIssues, "warning"),
      noticeDelta: severityCount(currentIssues, "notice") - severityCount(previousIssues, "notice")
    },
    fixedIssues: fixedIssues.slice(0, 20),
    newIssues: newIssues.slice(0, 20),
    fixedProblems: groupByProblem(fixedIssues),
    newProblems: groupByProblem(newIssues),
    persistentIssues: persistentIssues.slice(0, 20),
    pageChanges: buildPageChanges(currentReport, previousReport)
  };
}

function reportDeltaBriefLines(delta) {
  if (delta.status === "first_run") {
    return [
      "## Audit history delta",
      "",
      "This is the first saved report of this site. Rerun the audit later to see what changed.",
      ""
    ];
  }
  if (delta.status === "skipped_served_error") {
    return [
      "## Audit history delta",
      "",
      delta.servedError?.report === "previous"
        ? "Not compared: the earlier report got an error page instead of the site, so it is not a baseline."
        : `Not compared: this audit got an error page instead of the site (${delta.servedError?.title || "error page"}). Nothing was fixed or broken by this run; rerun once the site loads.`,
      ""
    ];
  }
  const { summary } = delta;
  const lines = [
    "## Audit history delta",
    "",
    `Previous report: ${delta.previous.reportPath}`,
    `Score change: ${signed(summary.scoreDelta)} (${summary.scoreBefore} -> ${summary.scoreNow})`,
    `Issue change: ${signed(summary.issuesDelta)} (${summary.issuesBefore} -> ${summary.issuesNow})`,
    `Fixed issues: ${summary.fixedIssuesCount}`,
    `New issues: ${summary.newIssuesCount}`,
    `Still open: ${summary.persistentIssuesCount}`,
    ""
  ];
  const critical = delta.pageChanges?.critical || [];
  if (critical.length) {
    lines.push("### Critical page changes since previous run", "");
    for (const change of critical.slice(0, 8))
      lines.push(`- ${change.title} (${change.before} -> ${change.after || "none"})`);
    lines.push("");
  }
  if (delta.fixedIssues.length) {
    lines.push("### Fixed since previous run", "");
    for (const issue of delta.fixedIssues.slice(0, 8)) {
      lines.push(`- ${issue.title}${issue.pageLabel ? ` (${issue.pageLabel})` : ""}`);
    }
    lines.push("");
  }
  if (delta.newIssues.length) {
    lines.push("### New since previous run", "");
    for (const issue of delta.newIssues.slice(0, 8)) {
      lines.push(
        `- [${String(issue.severity).replace(/^./, (first) => first.toUpperCase())}] ${issue.title}${issue.pageLabel ? ` (${issue.pageLabel})` : ""}`
      );
    }
    lines.push("");
  }
  return lines;
}

export function appendReportDeltaBrief(brief, delta) {
  if (brief.includes("## Audit history delta")) return brief;
  const section = markdownLineBreaks(reportDeltaBriefLines(delta)).join("\n");
  const closing = "Re-run SEO Fix Kit after shipping changes and keep only fixes that match visible page content.";
  if (!brief.includes(closing)) return `${brief.trim()}\n\n${section}`.trim();
  return brief.replace(closing, `${section}\n${closing}`);
}

const issueRows = (report = {}) =>
  (report.findings || [])
    .filter((finding) => finding?.severity && finding.severity !== "good")
    .map((finding) => ({
      key: issueKey(finding),
      severity: finding.severity,
      title: cleanText(finding.title || "Issue"),
      pageUrl: finding.pageUrl || "",
      pageLabel: finding.pageLabel || pageLabel(finding.pageUrl || report.url || ""),
      evidence: cleanText(finding.evidence || ""),
      fix: cleanText(finding.fix || ""),
      confidence: finding.confidence || "verified",
      source: finding.source || "",
      type: finding.type || ""
    }));

const SHOWN_PROBLEMS = 50;
const SHOWN_PAGES = 10;

/** @param {Array<{ title: string, severity: string, pageUrl: string, pageLabel: string }>} issues */
export function groupByProblem(issues = []) {
  const groups = new Map();
  for (const issue of issues) {
    const key = issuePatternKey(issue.title);
    let group = groups.get(key);
    if (!group) {
      group = {
        title: key,
        severity: issue.severity,
        pages: 0,
        shownPages: []
      };
      groups.set(key, group);
    }
    group.pages += 1;
    if (group.shownPages.length < SHOWN_PAGES) group.shownPages.push(issue.pageLabel || issue.pageUrl || "");
  }
  return [...groups.values()].sort((a, b) => b.pages - a.pages).slice(0, SHOWN_PROBLEMS);
}

/** @param {any} [report] */
export function openIssueKeys(report = {}) {
  return new Set(issueRows(report).map((issue) => issue.key));
}

function mapByIssueKey(issues = []) {
  const map = new Map();
  for (const issue of issues) {
    if (!map.has(issue.key)) map.set(issue.key, issue);
  }
  return map;
}

const deltaIssue = (issue = {}) => ({
  severity: issue.severity || "notice",
  previousSeverity: issue.previousSeverity || "",
  title: issue.title || "Issue",
  pageUrl: issue.pageUrl || "",
  pageLabel: issue.pageLabel || "",
  evidence: issue.evidence || "",
  previousEvidence: issue.previousEvidence || "",
  fix: issue.fix || "",
  confidence: issue.confidence || "verified",
  source: issue.source || "",
  type: issue.type || ""
});

const issueKey = (finding = {}) =>
  [
    finding.type || "",
    normalizeText(finding.title || ""),
    normalizeUrlKey(finding.pageUrl || ""),
    normalizeText(finding.source || "")
  ].join("|");

const severityCount = (issues = [], severity = "") => issues.filter((issue) => issue.severity === severity).length;

const normalizeText = (value = "") =>
  String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

function normalizeUrlKey(value = "") {
  try {
    const url = new URL(value);
    url.hash = "";
    url.search = "";
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/$/, "") || "/"}`;
  } catch {
    return normalizeText(value);
  }
}

function pageLabel(value = "") {
  try {
    const url = new URL(value);
    return url.pathname === "/" ? "home" : url.pathname.replace(/\/$/, "");
  } catch {
    return "";
  }
}

function fingerprint(value = "") {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function reportIssueFingerprints(report = {}, limit = 1500) {
  return [...new Set(issueRows(report).map((issue) => fingerprint(issue.key)))].slice(0, limit);
}
