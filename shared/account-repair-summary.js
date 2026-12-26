import { hostname } from "./url.js";

/** @typedef {import("./repair-queue.js").RepairQueueItem} RepairQueueItem */
/** @typedef {{ severity?: string, title?: string, evidence?: string, fix?: string }} DeltaIssue */
/** @typedef {{ summary?: { newIssuesCount?: number, criticalDelta?: number, warningDelta?: number } | null, newIssues?: DeltaIssue[] | null, persistentIssues?: DeltaIssue[] | null, note?: string }} AccountReportDelta */
/** @typedef {{ id?: string, url?: string, reportDelta?: AccountReportDelta | null, report_delta?: AccountReportDelta | null }} AccountReport */
/** @typedef {{ id?: string, url?: string, targetHost?: string, reportPath?: string }} AccountReportResponse */
/** @typedef {{ report: AccountReport, response: AccountReportResponse, items: (RepairQueueItem | null | undefined)[] }} AccountReportContext */
/** @typedef {ReturnType<typeof accountRepairItemResponse>} AccountRepairItem */
/** @typedef {Record<string, number> & { total: number, active: number, awaitingApproval: number, approvedActions: number, appliedAwaitingRerun: number }} AccountRepairCounts */

/** @param {AccountReportContext[]} contexts @param {{ lastReportId?: string | null }[]} schedules */
function repairAccountSummaryFromItems(contexts, schedules) {
  /** @param {string | null | undefined} id @returns {id is string} */
  const present = (id) => Boolean(id);
  const monitoredReportIds = new Set(schedules.map((schedule) => schedule.lastReportId).filter(present));
  /** @type {AccountRepairItem[]} */
  const queueItems = [];
  /** @type {NonNullable<ReturnType<typeof monitorRegressionItem>>[]} */
  const regressionItems = [];

  for (const context of latestContextPerUrl(contexts)) {
    for (const item of context.items) {
      if (!item?.title || ["fixed", "ignored"].includes(item.status)) continue;
      queueItems.push(accountRepairItemResponse(item, context.response));
    }
  }
  for (const context of contexts) {
    const regression = monitorRegressionItem(context.report, context.response, monitoredReportIds);
    if (regression) regressionItems.push(regression);
  }

  const nextItems = [...regressionItems, ...queueItems]
    .sort((a, b) => a.rank - b.rank || severityRank(a.severity) - severityRank(b.severity) || a.priority - b.priority)
    .slice(0, 12);
  const counts = queueItems.reduce(
    /** @param {AccountRepairCounts} totals @param {AccountRepairItem} item */
    (totals, item) => {
      totals.total += 1;
      totals[item.status] = (totals[item.status] || 0) + 1;
      if (!["fixed", "ignored"].includes(item.status)) totals.active += 1;
      if (item.latestAction?.approvalState === "drafted" || item.status === "drafted") totals.awaitingApproval += 1;
      if (accountRepairAwaitingApply(item)) totals.approvedActions += 1;
      if (accountRepairNeedsRerun(item)) totals.appliedAwaitingRerun += 1;
      return totals;
    },
    {
      total: 0,
      active: 0,
      open: 0,
      in_progress: 0,
      drafted: 0,
      approved: 0,
      applied: 0,
      fixed: 0,
      ignored: 0,
      regressed: 0,
      awaitingApproval: 0,
      approvedActions: 0,
      appliedAwaitingRerun: 0,
      monitorRegressions: regressionItems.length
    }
  );

  return { counts, nextItems, updatedAt: new Date().toISOString() };
}

/** @param {AccountRepairItem} item */
function accountRepairAwaitingApply(item) {
  if (item.rerunStatus !== "not_run") return false;
  if (["applied", "fixed", "ignored", "regressed"].includes(item.status)) return false;
  if (item.latestAction?.executionState === "applied") return false;
  return item.latestAction?.approvalState === "approved" || item.status === "approved";
}

/** @param {AccountRepairItem} item */
function accountRepairNeedsRerun(item) {
  if (["fixed", "regressed"].includes(item.status) || item.rerunStatus !== "not_run") return false;
  return item.status === "applied" || item.latestAction?.executionState === "applied";
}

/** @param {RepairQueueItem} item @param {AccountReportResponse & { targetHost?: string }} report */
const accountRepairItemResponse = (item, report) => ({
  id: `${report.id}:${item.issueId}`,
  kind: "repair_queue",
  reportId: report.id,
  reportPath: report.reportPath,
  targetHost: report.targetHost || hostname(report.url),
  issueId: item.issueId,
  title: item.title,
  severity: item.severity,
  status: item.status,
  actionMode: item.actionMode,
  rerunStatus: item.rerunStatus,
  proof: item.proof,
  acceptance: item.acceptance,
  priority: Number(item.priority || 999),
  latestAction: item.latestAction,
  ...repairNextAction(item)
});

/** @param {RepairQueueItem} item */
function repairNextAction(item) {
  if (item.status === "regressed" || item.rerunStatus === "regressed") {
    return {
      rank: 0,
      nextActionId: "review-regressed-repair",
      nextActionLabel: "Review reopened repair",
      nextActionDetail: `${item.title || "A repair"} came back on the last rerun.`
    };
  }
  if (["still_open", "new"].includes(item.rerunStatus)) {
    return {
      rank: 0,
      nextActionId: "review-rerun-repair",
      nextActionLabel: "Review rerun result",
      nextActionDetail: `${item.title || "A repair"} still shows on the last rerun.`
    };
  }
  if (item.latestAction?.approvalState === "drafted" || item.status === "drafted") {
    return {
      rank: 1,
      nextActionId: "approve-drafted-repair",
      nextActionLabel: "Approve drafted repair",
      nextActionDetail: `${item.title || "A repair"} has a draft fix to review.`
    };
  }
  if (item.latestAction?.executionState === "applied" || item.status === "applied") {
    return {
      rank: 3,
      nextActionId: "rerun-applied-repair",
      nextActionLabel: "Rerun audit",
      nextActionDetail: `${item.title || "A repair"} is marked applied. Rerun the audit to confirm it's fixed.`
    };
  }
  if (item.latestAction?.approvalState === "approved" || item.status === "approved") {
    return {
      rank: 2,
      nextActionId: "apply-approved-repair",
      nextActionLabel: "Apply approved repair",
      nextActionDetail: `${item.title || "A repair"} is approved. Make the change, then rerun the audit.`
    };
  }
  return {
    rank: item.status === "in_progress" ? 4 : 5,
    nextActionId: "start-proof-repair",
    nextActionLabel: "Start repair",
    nextActionDetail: `${item.title || "A repair"} is the next problem to fix.`
  };
}

/** @param {AccountReport} report @param {AccountReportResponse} response @param {Set<string>} monitoredReportIds */
function monitorRegressionItem(report, response, monitoredReportIds) {
  const reportId = response.id || report.id || "";
  const delta = report.reportDelta || report.report_delta || null;
  if (!delta || !monitoredReportIds.has(reportId)) return null;
  const summary = delta.summary || {};
  const newIssues = Number(summary.newIssuesCount || 0);
  const criticalDelta = Number(summary.criticalDelta || 0);
  const warningDelta = Number(summary.warningDelta || 0);
  if (newIssues <= 0 && criticalDelta <= 0 && warningDelta <= 0) return null;
  /** @type {DeltaIssue} */
  const issue = (delta.newIssues || [])[0] || (delta.persistentIssues || [])[0] || {};
  const severity = issue.severity || (criticalDelta > 0 ? "critical" : "warning");
  const targetHost = response.targetHost || hostname(response.url);
  const worse = [newIssues, criticalDelta, warningDelta].find((count) => count > 0) || 0;
  return {
    id: `monitor-regression:${reportId}`,
    kind: "monitor_regression",
    reportId,
    reportPath: response.reportPath,
    targetHost,
    issueId: "",
    title: issue.title || `${worse} problem${worse === 1 ? "" : "s"} new or worse since the last run`,
    severity,
    status: "regressed",
    actionMode: "self_serve",
    rerunStatus: "regressed",
    proof:
      issue.evidence ||
      delta.note ||
      "The latest scheduled rerun found problems that are new or worse than in the last report.",
    acceptance: issue.fix || "Open the latest report and check the new or worse problem.",
    priority: 0,
    latestAction: null,
    rank: 0,
    nextActionId: "review-monitor-regression",
    nextActionLabel: "Review new problems",
    nextActionDetail: `${targetHost} has new or worse problems since the last rerun.`
  };
}

/** @param {AccountReportContext[]} contexts */
function latestContextPerUrl(contexts) {
  const seen = new Set();
  return contexts.filter((context) => {
    const key = urlKey(context.response?.url || context.report?.url) || context.response?.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** @param {string | undefined} value */
function urlKey(value) {
  try {
    const url = new URL(String(value));
    return `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch {
    return "";
  }
}

/** @type {Record<string, number | undefined>} */
const SEVERITY_RANK = { critical: 0, warning: 1, notice: 2 };

/** @param {string} severity */
const severityRank = (severity) => SEVERITY_RANK[severity] ?? 3;

export { repairAccountSummaryFromItems };
