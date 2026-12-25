import {
  canPatchRepairQueueStatus,
  cleanActionMode,
  cleanActionType,
  cleanApprovalState,
  cleanQueueStatus,
  cleanExecutionState,
  cleanRerunState,
  fallbackIssueId,
  isActionMode,
  isActionType,
  isApprovalState,
  isExecutionState,
  isRerunState
} from "./repair-queue.js";
import { cleanText } from "./text.js";
import { isServedErrorReport } from "./served-error.js";
import { hostname } from "./url.js";

/** @param {any} [report] @param {any} [row] @param {string} [fallbackId] */
function reportWithAuditRow(report = {}, row = {}, fallbackId = "") {
  if (!report || typeof report !== "object" || Array.isArray(report)) return null;
  return {
    ...report,
    id: report.id || report.reportId || row.id || fallbackId,
    url: report.url || row.url || "",
    targetHost: report.targetHost || report.target_host || row.target_host || "",
    createdAt: report.createdAt || report.created_at || row.created_at || "",
    scannedAt: report.scannedAt || report.scanned_at || "",
    updatedAt: report.updatedAt || report.updated_at || row.updated_at || ""
  };
}

/** @param {any} [report] @returns {number} */
function reportTimestampMs(report = {}) {
  const candidates = [
    report.createdAt,
    report.created_at,
    report.scannedAt,
    report.scanned_at,
    report.updatedAt,
    report.updated_at
  ];
  for (const candidate of candidates) {
    const timestamp = Date.parse(candidate || "");
    if (Number.isFinite(timestamp)) return timestamp;
  }
  return 0;
}

/** @param {any} [action] @param {any} [referenceReport] @returns {number} */
function rerunProofFreshAfterMs(action = {}, referenceReport = {}) {
  const appliedAtMs = Date.parse(action.applied_at || action.appliedAt || "");
  return Math.max(reportTimestampMs(referenceReport), Number.isFinite(appliedAtMs) ? appliedAtMs : 0);
}

/** @param {any} [action] @param {unknown} [executionState] @param {unknown} [rerunState] @returns {boolean} */
const rerunProofBlockedByNewApply = (action = {}, executionState = "", rerunState = "") =>
  proofBackedRerunState(rerunState) &&
  cleanExecutionState(executionState) === "applied" &&
  cleanExecutionState(action.execution_state || action.executionState) !== "applied";

/** @param {any} [state] @param {Record<string, string>} [messages] @returns {string} */
function repairActionTransitionError(state = {}, messages = {}) {
  const approvalState = cleanApprovalState(state.approvalState || state.approval_state);
  const executionState = cleanExecutionState(state.executionState || state.execution_state);
  const rerunState = cleanRerunState(state.rerunState || state.rerun_state);
  const rerunReportId = cleanRerunReportId(state.rerunReportId || state.rerun_report_id);
  if (executionState === "applied" && approvalState !== "approved") {
    return messages.appliedBeforeApproved || "Applied repair actions must be approved first.";
  }
  if (proofBackedRerunState(rerunState) && executionState !== "applied") {
    return messages.rerunBeforeApplied || "Rerun repair states require an applied action.";
  }
  if (proofBackedRerunState(rerunState) && !rerunReportId) {
    return messages.missingRerunReport || "Rerun repair states need a rerun report.";
  }
  return "";
}

/** @param {any} itemInput @param {any[]} [existingItems] */
function normalizeRepairQueuePatchItems(itemInput, existingItems = []) {
  const items = Array.isArray(itemInput?.items) ? itemInput.items : Array.isArray(itemInput) ? itemInput : [itemInput];
  if (!items.length) return repairActionInputError("Repair queue update needs a mutable field.", 400);
  if (items.length > 1) return repairActionInputError("Save one repair item at a time.", 400);

  const byIssue = new Map(existingItems.map((item) => [item.issueId, item]));
  const item = items[0];
  const issueId = cleanText(item?.issueId || item?.issue_id || "", 160);
  const existing = byIssue.get(issueId);
  if (!existing?.id) return repairActionInputError("Repair item no longer exists in this report.", 400);

  const hasExplicitStatus = hasField(item, "status");
  const hasExplicitActionMode = hasField(item, "actionMode", "action_mode");
  const hasExplicitRerunStatus = hasField(item, "rerunStatus", "rerun_status");
  if (!hasExplicitStatus && !hasExplicitActionMode && !hasExplicitRerunStatus) {
    return repairActionInputError("Repair queue update needs a mutable field.", 400);
  }
  if (!fieldsValid(item, ["actionMode", "action_mode"], isActionMode)) {
    return repairActionInputError("Repair action mode is not valid.", 400);
  }
  if (hasExplicitStatus && !canPatchRepairQueueStatus(item?.status)) {
    return repairActionInputError(
      "Use repair actions to move drafted, approved, applied, fixed, or regressed repair states.",
      400
    );
  }
  const status = hasExplicitStatus ? cleanQueueStatus(item?.status) : cleanQueueStatus(existing.status);

  if (hasExplicitRerunStatus && !isRerunState(item?.rerunStatus ?? item?.rerun_status)) {
    return repairActionInputError("Repair rerun status is not valid.", 400);
  }
  const rerunStatus = cleanRerunState(
    hasExplicitRerunStatus ? (item?.rerunStatus ?? item?.rerun_status) : existing.rerunStatus
  );
  if (hasExplicitRerunStatus && proofBackedRerunState(rerunStatus)) {
    return repairActionInputError("Use repair actions to attach rerun proof states.", 400);
  }

  const shouldResetRerunProof = hasExplicitStatus || hasExplicitRerunStatus;
  const update = {
    existing,
    status,
    actionMode: cleanActionMode(item?.actionMode || item?.action_mode || existing.actionMode),
    rerunStatus: shouldResetRerunProof ? "not_run" : existing.rerunStatus,
    rerunReportId: shouldResetRerunProof ? "" : existing.lastRerunReportId || ""
  };

  return { ok: true, update };
}

/** @param {any} [body] @param {any} [item] */
function normalizeRepairActionCreateInput(body = {}, item = {}) {
  if (!fieldsValid(body, ["actionMode", "action_mode"], isActionMode)) {
    return repairActionInputError("Repair action mode is not valid.", 400);
  }
  if (!fieldsValid(body, ["actionType", "action_type"], isActionType)) {
    return repairActionInputError("Repair action type is not valid.", 400);
  }
  return {
    ok: true,
    actionMode: cleanActionMode(body.actionMode ?? body.action_mode ?? item.actionMode),
    actionType: cleanActionType(body.actionType ?? body.action_type)
  };
}

/** @param {any} [body] @param {any} [action] @param {{ messages?: Record<string, string> }} [options] */
function normalizeRepairActionPatch(body = {}, action = {}, options = {}) {
  if (
    !hasField(body, "approvalState", "approval_state", "executionState", "execution_state", "rerunState", "rerun_state")
  ) {
    return repairActionInputError("Repair action update needs a state field.", 400);
  }
  if (
    hasField(body, "approvalState", "approval_state") &&
    !isApprovalState(body.approvalState ?? body.approval_state)
  ) {
    return repairActionInputError("Repair approval state is not valid.", 400);
  }
  if (
    hasField(body, "executionState", "execution_state") &&
    !isExecutionState(body.executionState ?? body.execution_state)
  ) {
    return repairActionInputError("Repair execution state is not valid.", 400);
  }
  if (hasField(body, "rerunState", "rerun_state") && !isRerunState(body.rerunState ?? body.rerun_state)) {
    return repairActionInputError("Repair rerun state is not valid.", 400);
  }

  const approvalState = cleanApprovalState(body.approvalState || body.approval_state || action.approval_state);
  const executionState = cleanExecutionState(body.executionState || body.execution_state || action.execution_state);
  const rerunState = cleanRerunState(body.rerunState || body.rerun_state || action.rerun_state);
  const requestedRerunReportId = rerunReportIdFromInput(body, action.rerun_report_id);
  const rerunReportId = proofBackedRerunState(cleanRerunState(rerunState)) ? requestedRerunReportId : "";
  const transitionError = repairActionTransitionError(
    { approvalState, executionState, rerunState, rerunReportId },
    options.messages || {}
  );
  if (transitionError) return repairActionInputError(transitionError, 400);

  return { ok: true, approvalState, executionState, rerunState, rerunReportId };
}

/** @param {any} [before] @param {any} [after] @returns {string[]} */
function repairActionTransitionEvents(before = {}, after = {}) {
  /** @type {string[]} */
  const events = [];
  if (before.approval_state !== "approved" && after.approval_state === "approved") {
    events.push("repair_action.approved");
  }
  if (before.execution_state !== "applied" && after.execution_state === "applied") events.push("repair_action.applied");
  if (before.rerun_state !== "fixed" && after.rerun_state === "fixed") events.push("repair_action.fixed");
  if (before.rerun_state !== "regressed" && after.rerun_state === "regressed") events.push("repair_action.regressed");
  return events;
}

/** @param {any} [action] @param {any} [report] @param {{ reportPath?: string }} [options] */
function repairActionWebhookPayload(action = {}, report = {}, options = {}) {
  const issue = repairProofIssueForAction(report, action);
  const reportId = action.report_id || report.id || "";
  const reportPath = options.reportPath || report.reportPath || (reportId ? `/beta/reports/${reportId}` : "");
  return {
    repair_action: {
      id: action.id || "",
      report_id: reportId,
      queue_item_id: action.queue_item_id || "",
      issue_id: action.issue_id || "",
      issue_title: issue.title || "",
      severity: issue.severity || "",
      page_url: issue.pageUrl || issue.page_url || "",
      page_label: issue.pageLabel || issue.page_label || "",
      action_mode: cleanActionMode(action.action_mode),
      action_type: cleanActionType(action.action_type),
      approval_state: cleanApprovalState(action.approval_state),
      execution_state: cleanExecutionState(action.execution_state),
      rerun_state: cleanRerunState(action.rerun_state),
      rerun_report_id: action.rerun_report_id || "",
      updated_at: action.updated_at || "",
      approved_at: action.approved_at || "",
      applied_at: action.applied_at || "",
      client_decision: action.client_decision || "",
      client_decided_by: action.client_decided_by || "",
      client_decided_at: action.client_decided_at || "",
      client_note: action.client_note || "",
      report_path: reportPath
    },
    report: { id: reportId, url: report.url || "", report_path: reportPath, report_url: report.reportUrl || "" }
  };
}

/** @param {unknown} [state] @returns {boolean} */
const proofBackedRerunState = (state = "") => cleanRerunState(state) !== "not_run";

/** @param {any} [state] @returns {string} */
function queueStatusFromActionState(state = {}) {
  const rerunState = cleanRerunState(state.rerunState || state.rerun_state);
  const executionState = cleanExecutionState(state.executionState || state.execution_state);
  const approvalState = cleanApprovalState(state.approvalState || state.approval_state);
  if (rerunState === "fixed") return "fixed";
  if (rerunState === "regressed") return "regressed";
  if (executionState === "applied") return "applied";
  if (approvalState === "approved") return "approved";
  if (approvalState === "ignored") return "ignored";
  return "drafted";
}

/** @param {any} [value] @param {unknown} [fallback] @returns {string} */
const rerunReportIdFromInput = (value = {}, fallback = "") =>
  cleanRerunReportId(
    value.rerunReportId ?? value.rerun_report_id ?? value.lastRerunReportId ?? value.last_rerun_report_id ?? fallback
  );

/** @param {object} value @param {...string} keys @returns {boolean} */
const hasField = (value, ...keys) => keys.some((key) => Object.hasOwn(value, key));

/** @param {Record<string, unknown>} value @param {string[]} keys @param {(value: unknown) => boolean} isValid @returns {boolean} */
const fieldsValid = (value, keys, isValid) => keys.every((key) => !Object.hasOwn(value, key) || isValid(value[key]));

/** @param {string} error @param {number} [status] @returns {{ ok: false, error: string, status: number }} */
const repairActionInputError = (error, status = 400) => ({ ok: false, error, status });

/** @param {unknown} value @returns {string} */
function cleanRerunReportId(value) {
  const reportId = cleanText(value || "", 140);
  return reportId && /^[a-z0-9][a-z0-9.-]{12,120}$/i.test(reportId) ? reportId : "";
}

/** @param {any} [report] @returns {boolean} */
function validRerunProofReport(report = null) {
  if (!report || typeof report !== "object" || Array.isArray(report)) return false;
  if (!comparableReportHost(report)) return false;
  if (isServedErrorReport(report)) return false;
  return (
    Number.isFinite(Number(report.score)) ||
    Boolean(report.summary && typeof report.summary === "object") ||
    Boolean(report.reportDelta && typeof report.reportDelta === "object") ||
    Boolean(report.report_delta && typeof report.report_delta === "object") ||
    Boolean(Array.isArray(report.pages) && report.pages.length) ||
    Boolean(Array.isArray(report.pageSummaries) && report.pageSummaries.length)
  );
}

/** @param {any} [proofReport] @param {any} [issue] @param {unknown} [rerunState] @returns {boolean} */
function rerunReportProvesIssue(proofReport = {}, issue = {}, rerunState = "") {
  if (!issue || typeof issue !== "object") return false;
  if (isServedErrorReport(proofReport)) return false;
  const cleanState = cleanRerunState(rerunState);
  const currentIssueMatch = reportProofIssues(proofReport).some((candidate) => issueMatches(candidate, issue));
  if (cleanState === "fixed") {
    return (
      fixedProofIssues(proofReport).some((candidate) => issueMatches(candidate, issue)) ||
      (!currentIssueMatch && proofReportCoversIssuePage(proofReport, issue))
    );
  }
  return currentIssueMatch;
}

/** @param {any} [report] @param {any} [action] @returns {Record<string, any>} */
const repairProofIssueForAction = (report = {}, action = {}) => ({
  id: action.issue_id || "",
  issue_id: action.issue_id || "",
  source_proof: action.source_proof || "",
  ...reportIssueForAction(report, action)
});

/** @param {any} [report] @returns {string} */
function comparableReportHost(report = {}) {
  const candidates = [report.targetHost, report.target_host, report.url, report.targetUrl, report.target_url];
  for (const candidate of candidates) {
    const value = String(candidate || "").trim();
    if (!value) continue;
    const host = hostname(value) || hostname(`https://${value}`);
    const normalized = host
      .toLowerCase()
      .replace(/^www\./, "")
      .replace(/\.$/, "");
    if (normalized) return normalized;
  }
  return "";
}

/** @param {any} [report] @param {any} [action] @returns {Record<string, any>} */
const reportIssueForAction = (report = {}, action = {}) =>
  (report.findings || []).find((/** @type {any} */ finding) => finding.id === action.issue_id) ||
  reportRepairPlanItems(report).find(
    (item, index) => (item.issueId || item.issue_id || fallbackIssueId(item, index, "repair")) === action.issue_id
  ) ||
  {};

/** @param {any} [report] @returns {any[]} */
function reportProofIssues(report = {}) {
  const findings = Array.isArray(report.findings) ? report.findings : [];
  const repairPlan = reportRepairPlanItems(report).map((item, index) => ({
    ...item,
    id: item.id || item.issueId || item.issue_id || fallbackIssueId(item, index, "repair")
  }));
  return [...findings.filter((/** @type {any} */ finding) => finding?.severity !== "good"), ...repairPlan];
}

/** @param {any} [report] @returns {any[]} */
const reportRepairPlanItems = (report = {}) => [
  ...(Array.isArray(report.repairPlan) ? report.repairPlan : []),
  ...(Array.isArray(report.repair_plan) ? report.repair_plan : [])
];

/** @param {any} [report] @returns {any[]} */
function fixedProofIssues(report = {}) {
  const delta = report.reportDelta || report.report_delta || {};
  const camel = Array.isArray(delta.fixedIssues) ? delta.fixedIssues : [];
  const snake = Array.isArray(delta.fixed_issues) ? delta.fixed_issues : [];
  return [...camel, ...snake];
}

/** @param {any} [candidate] @param {any} [issue] @returns {boolean} */
function issueMatches(candidate = {}, issue = {}) {
  const candidateKey = issueProofKey(candidate);
  const issueKey = issueProofKey(issue);
  if (candidateKey && issueKey) return candidateKey === issueKey;
  const candidateId = cleanIssueId(candidate);
  const issueId = cleanIssueId(issue);
  if (candidateId && issueId && candidateId === issueId) return true;
  return false;
}

/** @param {any} [issue] @returns {string} */
const cleanIssueId = (issue = {}) => cleanText(issue.id || issue.issueId || issue.issue_id || "", 180);

/** @param {any} [issue] @returns {string} */
function issueProofKey(issue = {}) {
  const title = normalizeProofText(issue.title || "");
  if (!title) return "";
  return [
    normalizeProofText(issue.type || ""),
    title,
    normalizeProofUrl(issue.pageUrl || issue.page_url || ""),
    normalizeProofText(issue.source || "")
  ].join("|");
}

/** @param {any} [report] @param {any} [issue] @returns {boolean} */
function proofReportCoversIssuePage(report = {}, issue = {}) {
  const pageKey = normalizeProofUrl(issue.pageUrl || issue.page_url || "");
  if (!pageKey) return true;
  if (normalizeProofUrl(report.url || report.targetUrl || report.target_url || "") === pageKey) return true;
  const pages = [
    ...(Array.isArray(report.pages) ? report.pages : []),
    ...(Array.isArray(report.pageSummaries) ? report.pageSummaries : []),
    ...(Array.isArray(report.page_summaries) ? report.page_summaries : [])
  ];
  return pages.some((page) => normalizeProofUrl(page?.url || page?.pageUrl || page?.page_url || "") === pageKey);
}

/** @param {unknown} [value] @returns {string} */
const normalizeProofText = (value = "") =>
  String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** @param {unknown} [value] @returns {string} */
function normalizeProofUrl(value = "") {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    url.hash = "";
    url.search = "";
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/$/, "") || "/"}`;
  } catch {
    return normalizeProofText(text);
  }
}

export {
  comparableReportHost,
  cleanRerunReportId,
  normalizeRepairActionCreateInput,
  normalizeRepairActionPatch,
  normalizeRepairQueuePatchItems,
  proofBackedRerunState,
  queueStatusFromActionState,
  repairActionTransitionEvents,
  repairActionWebhookPayload,
  repairProofIssueForAction,
  reportTimestampMs,
  reportWithAuditRow,
  rerunProofBlockedByNewApply,
  rerunProofFreshAfterMs,
  rerunReportProvesIssue,
  validRerunProofReport
};
