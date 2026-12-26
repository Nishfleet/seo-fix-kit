import {
  ADMIN_EDITABLE_FIX_REQUEST_STATUSES,
  fixRequestStatusLabel,
  normalizeFixRequestStatus
} from "../../../shared/fulfillment.js";
import { ADMIN_FIX_REQUEST_MOVES } from "../../../shared/billing-states.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { REPAIR_SPRINT_OFFER } from "./catalog.js";
import { buildRepairProposalsFromReport } from "../../../shared/repair-execution.js";
import { cleanQueueStatus } from "../../../shared/repair-queue.js";
import { cleanText, isSafeReportId, parseJson, safeHostname } from "../../lib/text.js";
import { ensureRepairQueueRows } from "../../lib/repair-agent-actions.js";
import { fixRequestResponse } from "../../lib/serializers.js";
import { formatMinorCurrency } from "../../lib/plan-pricing.js";
import { jsonNoStore } from "../../lib/http.js";
import { logFixRequestEvent } from "./fix-request-notifications.js";
import { normalizeCurrencyCode, numberOrNull } from "./dodo-client.js";
import { reportJsonForRow } from "../../lib/report-data.js";
import { selectFixPackRepair } from "../../../shared/fix-pack-repair-selection.js";

/** @typedef {import("./catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {Pick<FixRequestRecord, "id" | "report_id" | "owner_email" | "target_url" | "target_host" | "score" | "issue_count" | "status" | "note" | "is_test" | "created_at" | "updated_at"> & Partial<FixRequestRecord>} NewFixRequest A fix request just inserted: it has only the columns it starts with */
/** @typedef {{ id: string, url: string, target_host?: string | null, score?: number | null }} FixReportRow The audit_reports columns a fix request copies */
/** @typedef {{ queueItemId?: unknown, queue_item_id?: unknown, issueId?: unknown, issue_id?: unknown, status?: unknown }} RepairSelection A Repair queue item, as the checkout body or a stored target names it */
/** @typedef {{ id?: string, issue_id?: string | null, approval_status?: string | null, execution_mode?: string | null, delivery_status?: string | null }} ProposalLike A repair_proposals row, or the columns of one a check reads */
/** @typedef {{ approved?: number, executable?: number, proposalIds?: string[], issueIds?: string[] }} SprintTargetLike */
/** @typedef {{ status: string, total: number, created: number, executable: number, adopted?: number }} ProposalSeed */

/** @param {Env} env @param {FixReportRow & { score: number | null }} reportRow @param {{ ownerEmail: string }} access @param {{ totalFindings?: unknown }} summary @param {string} note @param {string} now
 * @param {{ isTest?: boolean, selectedRepair?: unknown }} [options]
 * @returns {Promise<FixRequestRecord | NewFixRequest>} */
export async function getOrCreateFixRequest(env, reportRow, access, summary, note, now, options = {}) {
  const existing = await latestFixRequestForReport(env, reportRow.id, access.ownerEmail);
  if (existing?.id) return existing;

  const id = crypto.randomUUID();
  const isTest = options.isTest ? 1 : 0;
  const insert = await env.WAITLIST_DB.prepare(
    `INSERT INTO fix_requests
      (id, report_id, owner_email, target_url, target_host, score, issue_count, status, note, is_test, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?)
     ON CONFLICT(report_id, owner_email) DO NOTHING`
  )
    .bind(
      id,
      reportRow.id,
      access.ownerEmail,
      reportRow.url,
      reportRow.target_host || new URL(reportRow.url).hostname.toLowerCase(),
      reportRow.score,
      Number(summary.totalFindings || 0),
      note,
      isTest,
      now,
      now
    )
    .run();
  if (insert?.meta?.changes === 0) {
    /** @type {FixRequestRecord | null} */
    const raced = await env.WAITLIST_DB.prepare(
      `SELECT *
       FROM fix_requests
       WHERE report_id = ? AND owner_email = ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
      .bind(reportRow.id, access.ownerEmail)
      .first();
    if (raced?.id) return raced;
  }
  await logFixRequestEvent(env, {
    fixRequestId: id,
    event: "created",
    actorType: "owner",
    actorEmail: access.ownerEmail,
    fromStatus: "",
    toStatus: "new",
    reason: note,
    detail: {
      reportId: reportRow.id,
      isTest: Boolean(isTest),
      selectedRepair: options.selectedRepair || null
    }
  });

  return {
    id,
    report_id: reportRow.id,
    owner_email: access.ownerEmail,
    target_url: reportRow.url,
    target_host: reportRow.target_host || new URL(reportRow.url).hostname.toLowerCase(),
    score: reportRow.score,
    issue_count: Number(summary.totalFindings || 0),
    status: "new",
    note,
    is_test: isTest,
    created_at: now,
    updated_at: now
  };
}

/** @param {Env} env @param {string} reportId @param {string} ownerEmail @returns {Promise<FixRequestRecord | null>} */
export async function latestFixRequestForReport(env, reportId, ownerEmail) {
  return env.WAITLIST_DB.prepare(
    `SELECT *
     FROM fix_requests
     WHERE report_id = ? AND owner_email = ?
     ORDER BY created_at DESC
     LIMIT 1`
  )
    .bind(reportId, ownerEmail)
    .first();
}

/** @param {Env} env @param {Parameters<typeof ensureRepairQueueRows>[1]} access @param {string} reportId @param {Parameters<typeof ensureRepairQueueRows>[3]} [report] @param {unknown} [body] */
export async function fixPackRepairContext(env, access, reportId, report = {}, body = {}) {
  const items = await ensureRepairQueueRows(env, access, reportId, report);
  const selection = selectFixPackRepair(items, body);
  return {
    items,
    selectedRepair: selection.selectedRepair,
    selectionConflict: selection.conflict
  };
}

/** @param {Env} env */
export async function fixPackCheckoutSchemaStatus(env) {
  try {
    await env.WAITLIST_DB.prepare(
      "SELECT checkout_repair_json, checkout_lock_until, expected_amount, pre_dispute_status FROM fix_requests LIMIT 1"
    ).first();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: /** @type {Error | undefined} */ (error)?.message || "Fix Pack checkout metadata column is missing."
    };
  }
}

/** @param {RepairSelection | null} [selectedRepair] */
export function checkoutRepairTarget(selectedRepair = null) {
  if (!selectedRepair) return { queueItemId: "", issueId: "", status: "" };
  return {
    queueItemId: cleanText(selectedRepair.queueItemId || selectedRepair.queue_item_id || "", 160),
    issueId: cleanText(selectedRepair.issueId || selectedRepair.issue_id || "", 160),
    status: selectedRepair.status ? cleanQueueStatus(selectedRepair.status) : ""
  };
}

/** @param {string} [value] */
export function checkoutRepairTargetFromJson(value = "") {
  if (!value) return null;
  const parsed = parseJson(value, null);
  if (!parsed || typeof parsed !== "object") return null;
  if (parsed.offerKey === OFFER_KEYS.REPAIR_SPRINT) return null;
  return checkoutRepairTarget(parsed);
}

/** @param {{ checkout_repair_json?: string | null }} [fixRequest] @param {RepairSelection | null} [selectedRepair] */
export function checkoutRepairTargetMatches(fixRequest = {}, selectedRepair = null) {
  const stored = checkoutRepairTargetFromJson(fixRequest.checkout_repair_json || "");
  if (!stored) return false;
  const current = checkoutRepairTarget(selectedRepair);
  return (
    stored.queueItemId === current.queueItemId && stored.issueId === current.issueId && stored.status === current.status
  );
}

/** @param {ProposalLike[]} [proposals] */
export function checkoutRepairSprintTarget(proposals = []) {
  const approved = (proposals || [])
    .filter((proposal) => proposal.approval_status === "approved" && proposal.execution_mode !== "unsupported")
    .slice(0, 25);
  return {
    offerKey: OFFER_KEYS.REPAIR_SPRINT,
    proposalIds: approved
      .map((proposal) => cleanText(proposal.id || "", 160))
      .filter(Boolean)
      .sort(),
    issueIds: approved
      .map((proposal) => cleanText(proposal.issue_id || "", 160))
      .filter(Boolean)
      .sort(),
    approved: approved.length,
    executable: (proposals || []).filter((proposal) => proposal.execution_mode !== "unsupported").length
  };
}

/** @param {string} [value] */
export function checkoutRepairSprintTargetFromJson(value = "") {
  if (!value) return null;
  const parsed = parseJson(value, null);
  if (!parsed || typeof parsed !== "object" || parsed.offerKey !== OFFER_KEYS.REPAIR_SPRINT) return null;
  return {
    offerKey: OFFER_KEYS.REPAIR_SPRINT,
    proposalIds: Array.isArray(parsed.proposalIds)
      ? parsed.proposalIds
          .map((/** @type {unknown} */ id) => cleanText(id, 160))
          .filter(Boolean)
          .sort()
      : [],
    issueIds: Array.isArray(parsed.issueIds)
      ? parsed.issueIds
          .map((/** @type {unknown} */ id) => cleanText(id, 160))
          .filter(Boolean)
          .sort()
      : [],
    approved: Number(parsed.approved || 0),
    executable: Number(parsed.executable || 0)
  };
}

/** @param {{ checkout_repair_json?: string | null }} [fixRequest] @param {SprintTargetLike} [current] */
export function checkoutRepairSprintTargetMatches(fixRequest = {}, current = {}) {
  const stored = checkoutRepairSprintTargetFromJson(fixRequest.checkout_repair_json || "");
  if (!stored) return false;
  return (
    stored.approved === current.approved &&
    stored.executable === current.executable &&
    stored.proposalIds.join(",") === (current.proposalIds || []).join(",") &&
    stored.issueIds.join(",") === (current.issueIds || []).join(",")
  );
}

/** @param {Env} env @param {string} reportId @param {string} ownerEmail */
export async function repairSprintProposalsForCheckout(env, reportId, ownerEmail) {
  /** @type {D1Result<{ id: string, issue_id: string, approval_status: string, execution_mode: string, delivery_status: string | null, report_id: string, owner_email: string, fix_request_id: string | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, issue_id, approval_status, execution_mode, delivery_status, report_id, owner_email, fix_request_id
     FROM repair_proposals
     WHERE report_id = ?
       AND owner_email = ?
     ORDER BY priority ASC, updated_at DESC
     LIMIT 50`
  )
    .bind(reportId, ownerEmail)
    .all();
  return rows.results;
}

/** @param {ProposalLike[]} [proposals] */
export function repairSprintProposalSummary(proposals = []) {
  const executable = (proposals || []).filter((proposal) => proposal.execution_mode !== "unsupported");
  const approved = executable.filter((proposal) => proposal.approval_status === "approved");
  const delivered = executable.filter((proposal) => proposal.delivery_status === "delivered");
  return {
    status: "ready",
    total: proposals.length,
    executable: executable.length,
    approved: approved.length,
    approvedExecutable: approved.length,
    delivered: delivered.length
  };
}

/** @param {Env} env @param {{ id?: string, report_id?: string, owner_email?: string }} [fixRequest] @param {ProposalLike[]} [proposals] @param {string} [now] */
export async function attachRepairSprintProposalsToFixRequest(
  env,
  fixRequest = {},
  proposals = [],
  now = new Date().toISOString()
) {
  const ids = (proposals || [])
    .filter((proposal) => proposal.approval_status === "approved" && proposal.execution_mode !== "unsupported")
    .map((proposal) => proposal.id)
    .filter(Boolean);
  for (const id of ids) {
    await env.WAITLIST_DB.prepare(
      `UPDATE repair_proposals
       SET fix_request_id = COALESCE(NULLIF(fix_request_id, ''), ?),
           updated_at = ?
       WHERE id = ?
         AND report_id = ?
         AND owner_email = ?
         AND approval_status = 'approved'
         AND execution_mode != 'unsupported'`
    )
      .bind(fixRequest.id, now, id, fixRequest.report_id, fixRequest.owner_email)
      .run();
  }
}

/** @param {{ status?: number, code?: string, error?: string, message?: string, repairSprint?: unknown, proposalSummary?: unknown, request?: unknown, missing?: unknown }} [input] */
export function repairSprintCheckoutErrorResponse({
  status = 400,
  code,
  error,
  message = "",
  repairSprint = null,
  proposalSummary = null,
  request = null,
  missing = undefined
} = {}) {
  return jsonNoStore(
    {
      ok: false,
      code,
      error,
      message: message || error,
      checkoutAvailable: false,
      offer: REPAIR_SPRINT_OFFER,
      repairSprint,
      proposalSummary,
      request,
      ...(missing ? { missing } : {})
    },
    status
  );
}

/** @param {Env} env @param {any} report the saved report JSON (loose: buildRepairProposalsFromReport reads its own parts) @param {{ id?: string } | null} fixRequest @param {FixReportRow} reportRow @param {{ ownerEmail: string }} access @param {string} now
 * @returns {Promise<ProposalSeed>} */
export async function seedRepairProposalsForFixRequest(env, report, fixRequest, reportRow, access, now) {
  if (!fixRequest?.id || !report?.url) {
    return { status: "skipped", total: 0, created: 0, executable: 0 };
  }
  const proposals = buildRepairProposalsFromReport(report, {
    fixRequestId: fixRequest.id,
    ownerEmail: access.ownerEmail,
    reportId: reportRow.id,
    targetUrl: reportRow.url,
    targetHost: reportRow.target_host || safeHostname(reportRow.url),
    limit: 25
  });
  if (!proposals.length) return { status: "ready", total: 0, created: 0, executable: 0 };

  try {
    /** @type {D1Result<{ id: string, issue_id: string | null, fix_request_id: string | null }>} */
    const existing = await env.WAITLIST_DB.prepare(
      `SELECT id, issue_id, fix_request_id
       FROM repair_proposals
       WHERE report_id = ?
         AND owner_email = ?`
    )
      .bind(reportRow.id, access.ownerEmail)
      .all();
    /** @type {Set<string>} */
    const existingIssueIds = new Set();
    /** @type {Map<string, string>} */
    const adoptableProposalIds = new Map();
    for (const row of existing.results) {
      if (!row.issue_id) continue;
      if (row.fix_request_id === fixRequest.id) existingIssueIds.add(row.issue_id);
      else if (!row.fix_request_id && !adoptableProposalIds.has(row.issue_id)) {
        adoptableProposalIds.set(row.issue_id, row.id);
      }
    }
    let created = 0;
    let adopted = 0;
    for (const proposal of proposals) {
      if (existingIssueIds.has(proposal.issueId)) continue;
      const adoptableId = adoptableProposalIds.get(proposal.issueId);
      if (adoptableId) {
        const adoptResult = await env.WAITLIST_DB.prepare(
          `UPDATE repair_proposals
           SET fix_request_id = ?,
               updated_at = ?
           WHERE id = ?
             AND report_id = ?
             AND owner_email = ?
             AND COALESCE(fix_request_id, '') = ''`
        )
          .bind(fixRequest.id, now, adoptableId, reportRow.id, access.ownerEmail)
          .run();
        adopted += Number(adoptResult?.meta?.changes || 0);
        continue;
      }
      const result = await env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO repair_proposals
          (id, fix_request_id, report_id, owner_email, issue_id, issue_title, target_url, target_host,
           severity, source, priority, execution_mode, approval_status, delivery_status, generated_title,
           generated_summary, proof_json, proposal_json, acceptance_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          crypto.randomUUID(),
          fixRequest.id,
          reportRow.id,
          access.ownerEmail,
          proposal.issueId,
          proposal.issueTitle,
          proposal.targetUrl || reportRow.url,
          proposal.targetHost || reportRow.target_host || safeHostname(reportRow.url),
          proposal.severity,
          proposal.source,
          proposal.priority,
          proposal.executionMode,
          proposal.approvalStatus,
          proposal.deliveryStatus,
          proposal.generatedTitle,
          proposal.generatedSummary,
          jsonForStorage(proposal.proof || {}, 4000, {}),
          jsonForStorage(proposal.proposal || {}, 4000, { truncated: true }),
          jsonForStorage(proposal.acceptance || [], 2000, []),
          now,
          now
        )
        .run();
      created += Number(result?.meta?.changes || 0);
    }
    return {
      status: "ready",
      total: proposals.length,
      created,
      adopted,
      executable: proposals.filter((proposal) => proposal.executionMode !== "unsupported").length
    };
  } catch {
    return { status: "unavailable", total: 0, created: 0, executable: 0 };
  }
}

/** @param {Env} env @param {Partial<FixRequestRecord> | null} fixRequest @param {string} now @returns {Promise<ProposalSeed>} */
export async function seedRepairProposalsForPaidFixRequest(env, fixRequest, now) {
  if (!fixRequest?.id || !fixRequest?.report_id || !fixRequest?.owner_email) {
    return { status: "skipped", total: 0, created: 0, executable: 0 };
  }
  if (!["paid", "in_progress"].includes(fixRequest.status || "")) {
    return { status: "skipped", total: 0, created: 0, executable: 0 };
  }
  try {
    /** @type {(FixReportRow & { report_json: string | null }) | null} */
    const reportRow = await env.WAITLIST_DB.prepare(
      `SELECT id, url, target_host, report_json
       FROM audit_reports
       WHERE id = ?
       LIMIT 1`
    )
      .bind(fixRequest.report_id)
      .first();
    const report = parseJson(await reportJsonForRow(env, reportRow || {}), {});
    return seedRepairProposalsForFixRequest(
      env,
      report,
      fixRequest,
      reportRow || {
        id: fixRequest.report_id,
        url: fixRequest.target_url || "",
        target_host: fixRequest.target_host || ""
      },
      { ownerEmail: fixRequest.owner_email },
      now
    );
  } catch {
    return { status: "unavailable", total: 0, created: 0, executable: 0 };
  }
}

/** @param {Parameters<typeof fixRequestResponse>[0]} fixRequest @param {unknown} proposalSeed @param {string} [now] */
export function fixRequestWithProposalSummary(fixRequest, proposalSeed, now) {
  return {
    ...fixRequestResponse(fixRequest, now),
    repairProposalSummary: proposalSeed
  };
}

/** @param {unknown} value @param {number} maxLength @param {unknown} fallback @returns {string} */
export function jsonForStorage(value, maxLength, fallback) {
  const initial = JSON.stringify(value ?? fallback);
  if (initial.length <= maxLength) return initial;
  for (const maxStringLength of [3000, 2000, 1000, 500, 200, 80]) {
    const compacted = JSON.stringify(compactJsonStrings(value ?? fallback, maxStringLength));
    if (compacted.length <= maxLength) return compacted;
  }
  return JSON.stringify(fallback);
}

/** @param {unknown} value @param {number} maxStringLength @returns {unknown} */
function compactJsonStrings(value, maxStringLength) {
  if (typeof value === "string") return value.slice(0, maxStringLength);
  if (Array.isArray(value)) return value.map((item) => compactJsonStrings(item, maxStringLength));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, compactJsonStrings(item, maxStringLength)])
  );
}

/** @param {FixRequestRecord} row */
export function billingPaymentResponse(row) {
  const currency = normalizeCurrencyCode(row.payment_currency || row.refund_currency || "");
  const amountMinor = numberOrNull(row.payment_amount);
  const refundCurrency = normalizeCurrencyCode(row.refund_currency || "");
  const refundAmountMinor = numberOrNull(row.refund_amount);
  const type = row.refunded_at
    ? "refund"
    : row.dispute_event
      ? "dispute"
      : row.status === "payment_failed"
        ? "failed_payment"
        : "payment";

  return {
    id: row.id,
    type,
    status: row.status || "",
    statusLabel: fixRequestStatusLabel(row.status || "new"),
    displayReference: billingPaymentDisplayReference(type),
    amountMinor,
    currency,
    displayAmount: currency && amountMinor !== null ? formatMinorCurrency(amountMinor, currency) : "",
    refundAmountMinor,
    refundCurrency,
    displayRefundAmount:
      refundCurrency && refundAmountMinor !== null ? formatMinorCurrency(refundAmountMinor, refundCurrency) : "",
    targetHost: row.target_host,
    targetUrl: row.target_url,
    reportPath: `/beta/reports/${row.report_id}`,
    paidAt: row.paid_at || "",
    refundedAt: row.refunded_at || "",
    disputedAt: row.disputed_at || "",
    createdAt: row.paid_at || row.refunded_at || row.disputed_at || row.updated_at || row.created_at || ""
  };
}

/** @param {string} [type] */
function billingPaymentDisplayReference(type = "payment") {
  if (type === "refund") return "Dodo refund record";
  if (type === "dispute") return "Dodo dispute record";
  if (type === "failed_payment") return "Dodo payment attempt";
  return "Dodo payment record";
}

/** @param {unknown} currentStatus @param {unknown} requestedStatus */
export function isAllowedAdminStatusTransition(currentStatus, requestedStatus) {
  const current = normalizeFixRequestStatus(currentStatus, "new");
  const requested = normalizeFixRequestStatus(requestedStatus, current);
  if (current === requested) return ADMIN_EDITABLE_FIX_REQUEST_STATUSES.has(requested) || requested === "paid";
  return Boolean(ADMIN_FIX_REQUEST_MOVES.get(current)?.has(requested));
}

/** @param {Env} env @param {FixRequestRecord} fixRequest @param {string} finalReportId */
export async function validateFinalReportForFixRequest(env, fixRequest, finalReportId) {
  if (!isSafeReportId(finalReportId)) return { ok: false, error: "Final rerun report was not found." };
  /** @type {{ id: string, url: string, target_host: string | null, owner_email: string, score: number | null, summary_json: string | null, created_at: string, expires_at: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, target_host, owner_email, score, summary_json, created_at, expires_at
     FROM audit_reports
     WHERE id = ?
     LIMIT 1`
  )
    .bind(finalReportId)
    .first();
  if (!row?.id) return { ok: false, error: "Final rerun report was not found." };
  if (row.expires_at && row.expires_at <= new Date().toISOString()) {
    return { ok: false, error: "The final rerun report expired. Run the audit again first." };
  }
  if (row.owner_email !== fixRequest.owner_email) {
    return { ok: false, error: "Final rerun report belongs to another customer." };
  }
  const finalHost = row.target_host || safeHostname(row.url);
  const originalHost = fixRequest.target_host || safeHostname(fixRequest.target_url);
  if (finalHost !== originalHost) {
    return { ok: false, error: "Final rerun report must be for the same website." };
  }
  if (fixRequest.paid_at && row.created_at && row.created_at < fixRequest.paid_at) {
    return { ok: false, error: "Final rerun report must be created after payment." };
  }
  const summary = parseJson(row.summary_json, {});
  return {
    ok: true,
    beforeAfterSummary: {
      beforeReportId: fixRequest.report_id,
      finalReportId: row.id,
      beforeScore: Number(fixRequest.score || 0),
      afterScore: Number(row.score || 0),
      beforeFindings: Number(fixRequest.issue_count || 0),
      afterFindings: Number(summary.totalFindings || 0),
      generatedAt: new Date().toISOString()
    }
  };
}
