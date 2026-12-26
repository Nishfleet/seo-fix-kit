import {
  defaultProposedChangeForItem,
  deriveRepairQueueItems,
  REPAIR_QUEUE_ITEM_LIMIT
} from "../../shared/repair-queue.js";
import {
  cleanRerunReportId,
  comparableReportHost,
  normalizeRepairActionCreateInput,
  normalizeRepairActionPatch,
  normalizeRepairQueuePatchItems,
  proofBackedRerunState,
  queueStatusFromActionState,
  repairActionTransitionEvents,
  repairProofIssueForAction,
  reportTimestampMs,
  reportWithAuditRow,
  rerunProofBlockedByNewApply,
  rerunProofFreshAfterMs,
  repairActionWebhookPayload,
  rerunReportProvesIssue,
  validRerunProofReport
} from "../../shared/repair-action-rules.js";
import { deliverApiWebhooks } from "./webhooks.js";
import { secureHeaders } from "./http.js";
import { reportJsonForRow } from "./report-data.js";
import { cleanText, parseJson } from "./text.js";
import { body, multilineText, text, z } from "./validation.js";
import { cleanBlock } from "../../shared/text.js";

/** @typedef {{ ownerEmail: string }} RepairAccess */
/** @typedef {import("../../shared/repair-queue.js").RepairReport & { id?: unknown, reportId?: unknown, report_id?: unknown }} RepairReport The saved audit report, as the repair queue and the shared repair rules read it */
/** @typedef {{ id: string, report_id: string, queue_item_id: string, approval_state: string, execution_state: string, rerun_report_id: string | null, approved_at: string | null, applied_at: string | null, [column: string]: unknown }} RepairActionRow A repair_agent_actions row (SELECT *) */
/** @typedef {{ ok: false, error: string, status: number }} RepairActionError */
/** @typedef {{ decision: string, decidedBy: string, note?: string }} ClientDecision A client's decision from the agency portal */

const repairQueueItemFields = {
  issueId: text(160),
  issue_id: text(160),
  status: z.unknown().optional(),
  actionMode: z.unknown().optional(),
  action_mode: z.unknown().optional(),
  rerunStatus: z.unknown().optional(),
  rerun_status: z.unknown().optional()
};

const RepairQueuePatchBody = body({ ...repairQueueItemFields, items: z.array(body(repairQueueItemFields)).nullish() });

const RepairActionCreateBody = body({
  issueId: text(160),
  issue_id: text(160),
  proposedChange: multilineText(4000),
  proposed_change: multilineText(4000),
  acceptance: text(1000),
  actionMode: z.unknown().optional(),
  action_mode: z.unknown().optional(),
  actionType: z.unknown().optional(),
  action_type: z.unknown().optional()
});

const RepairActionPatchBody = body({
  approvalState: z.unknown().optional(),
  approval_state: z.unknown().optional(),
  executionState: z.unknown().optional(),
  execution_state: z.unknown().optional(),
  rerunState: z.unknown().optional(),
  rerun_state: z.unknown().optional(),
  rerunReportId: z.string().nullish(),
  rerun_report_id: z.string().nullish(),
  lastRerunReportId: z.string().nullish(),
  last_rerun_report_id: z.string().nullish()
});

/** @param {Env} env @param {RepairAccess} access @param {string} reportId @param {RepairReport | undefined} report @param {unknown} [body]
 * @returns {Promise<{ ok: true } | RepairActionError>} */
async function saveRepairQueueItems(env, access, reportId, report, body = {}) {
  const items = await ensureRepairQueueRows(env, access, reportId, report);
  const normalized = normalizeRepairQueuePatchItems(body, items);
  if (!normalized.ok) {
    const failed = /** @type {RepairActionError} only the error result has ok false */ (normalized);
    return repairActionError(failed.error, failed.status || 400);
  }
  const now = new Date().toISOString();
  const update = normalized.update;
  const statement = env.WAITLIST_DB.prepare(
    `UPDATE repair_queue_items SET status = ?, action_mode = ?, rerun_status = ?, last_rerun_report_id = ?, updated_at
      = ?, updated_by_email = ? WHERE id = ? AND report_id = ? AND owner_email = ?`
  ).bind(
    update.status,
    update.actionMode,
    update.rerunStatus,
    update.rerunReportId || null,
    now,
    access.ownerEmail,
    update.existing.id,
    reportId,
    access.ownerEmail
  );
  const mutation = await env.WAITLIST_DB.batch([statement]);
  if (mutationChangeCount(mutation, 0) !== 1) {
    return repairActionError("That repair item is no longer in this report. Refresh the report.", 409);
  }

  return { ok: true };
}

/** @param {Env} env @param {RepairAccess} access @param {string} reportId @param {RepairReport | undefined} report
 * @param {{ issueId?: unknown, issue_id?: unknown, proposedChange?: unknown, proposed_change?: unknown, acceptance?: unknown, [key: string]: unknown }} [body]
 * @returns {Promise<{ ok: true, status: number, action: Record<string, unknown>, events: string[] } | RepairActionError>} */
async function createRepairActionRecord(env, access, reportId, report, body = {}) {
  const items = await ensureRepairQueueRows(env, access, reportId, report);
  const issueId = cleanText(body.issueId || body.issue_id || "", 160);
  const item = items.find((candidate) => candidate.issueId === issueId);
  if (!item?.id) return repairActionError("That repair item is no longer in this report. Refresh the report.", 400);

  const proposedChange = cleanBlock(
    body.proposedChange || body.proposed_change || defaultProposedChangeForItem(item),
    4000
  );
  if (!proposedChange) return repairActionError("Add the proposed change before saving this draft.", 400);
  const normalized = normalizeRepairActionCreateInput(body, item);
  if (!normalized.ok) {
    const failed = /** @type {RepairActionError} only the error result has ok false */ (normalized);
    return repairActionError(failed.error, failed.status || 400);
  }

  const now = new Date().toISOString();
  const action = {
    id: crypto.randomUUID(),
    report_id: reportId,
    owner_email: access.ownerEmail,
    queue_item_id: item.id,
    issue_id: item.issueId,
    action_mode: normalized.actionMode,
    action_type: normalized.actionType,
    approval_state: "drafted",
    execution_state: "not_started",
    rerun_state: "not_run",
    source_proof: cleanText(item.proof, 1200),
    proposed_change: proposedChange,
    acceptance: cleanText(body.acceptance || item.acceptance, 1000),
    rerun_report_id: "",
    created_at: now,
    updated_at: now,
    approved_at: "",
    applied_at: "",
    updated_by_email: access.ownerEmail
  };

  const insertAction = env.WAITLIST_DB.prepare(
    `INSERT INTO repair_agent_actions (id, report_id, owner_email, queue_item_id, issue_id, action_mode, action_type,
      approval_state, execution_state, rerun_state, source_proof, proposed_change, acceptance, rerun_report_id,
      created_at, updated_at, approved_at, applied_at, updated_by_email) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ? WHERE EXISTS ( SELECT 1 FROM repair_queue_items WHERE id = ? AND report_id = ? AND owner_email
      = ? )`
  ).bind(
    action.id,
    action.report_id,
    action.owner_email,
    action.queue_item_id,
    action.issue_id,
    action.action_mode,
    action.action_type,
    action.approval_state,
    action.execution_state,
    action.rerun_state,
    action.source_proof || null,
    action.proposed_change,
    action.acceptance || null,
    null,
    action.created_at,
    action.updated_at,
    null,
    null,
    action.updated_by_email,
    item.id,
    reportId,
    access.ownerEmail
  );
  const updateQueue = env.WAITLIST_DB.prepare(
    `UPDATE repair_queue_items SET status = 'drafted', action_mode = ?, rerun_status = 'not_run', last_rerun_report_id
      = NULL, updated_at = ?, updated_by_email = ? WHERE id = ? AND report_id = ? AND owner_email = ?`
  ).bind(action.action_mode, now, access.ownerEmail, item.id, reportId, access.ownerEmail);
  const mutation = await env.WAITLIST_DB.batch([insertAction, updateQueue]);
  if (mutationChangeCount(mutation, 0) !== 1 || mutationChangeCount(mutation, 1) !== 1) {
    return repairActionError("That repair item is no longer in this report. Refresh the report.", 409);
  }

  return { ok: true, status: 201, action, events: ["repair_action.drafted"] };
}

/** @param {Env} env @param {RepairAccess} access @param {string} reportId @param {RepairReport | undefined} report @param {string} actionId @param {unknown} [body]
 * @param {{ client?: ClientDecision | null }} [options]
 * @returns {Promise<{ ok: true, action: Record<string, unknown>, events: string[] } | RepairActionError>} */
async function updateRepairActionRecord(env, access, reportId, report, actionId, body = {}, options = {}) {
  /** @type {RepairActionRow | null} */
  const action = await env.WAITLIST_DB.prepare(
    `SELECT * FROM repair_agent_actions WHERE id = ? AND report_id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(actionId, reportId, access.ownerEmail)
    .first();
  if (!action?.id) return repairActionError("Action not found.", 404);

  const normalized = normalizeRepairActionPatch(body, action);
  if (!normalized.ok) {
    const failed = /** @type {RepairActionError} only the error result has ok false */ (normalized);
    return repairActionError(failed.error, failed.status || 400);
  }
  const { approvalState, executionState, rerunState, rerunReportId } = normalized;
  const now = new Date().toISOString();
  if (rerunProofBlockedByNewApply(action, executionState, rerunState)) {
    return repairActionError("Apply this change and run a new audit before you set the rerun result.", 400);
  }
  const proofFreshAfterMs = proofBackedRerunState(rerunState) ? rerunProofFreshAfterMs(action, report) : 0;
  if (
    rerunReportId &&
    !(await ownerHasReport(env, access, rerunReportId, report, reportId, {
      freshAfterMs: proofFreshAfterMs,
      issue: repairProofIssueForAction(report, action),
      rerunState
    }))
  ) {
    return repairActionError("Rerun report not found.", 404);
  }

  const client = options.client || null;
  if (client && (action.approval_state !== "drafted" || action.execution_state !== "not_started")) {
    return repairActionError("This fix was already decided.", 409);
  }
  const actorEmail = client?.decidedBy || access.ownerEmail;
  const approvedAt =
    approvalState === "approved" && action.approval_state !== "approved" ? now : action.approved_at || null;
  const appliedAt =
    executionState === "applied" && action.execution_state !== "applied" ? now : action.applied_at || null;
  const patchedAction = {
    ...action,
    approval_state: approvalState,
    execution_state: executionState,
    rerun_state: rerunState,
    rerun_report_id: rerunReportId,
    updated_at: now,
    approved_at: approvedAt || "",
    applied_at: appliedAt || "",
    updated_by_email: actorEmail,
    ...(client
      ? {
          client_decision: client.decision,
          client_decided_by: client.decidedBy,
          client_decided_at: now,
          client_note: client.note || ""
        }
      : {})
  };

  const clientSet = client
    ? ", client_decision = ?, client_decided_by = ?, client_decided_at = ?, client_note = ?"
    : "";
  const clientGuard = client ? " AND approval_state = 'drafted' AND execution_state = 'not_started'" : "";
  const clientValues = client ? [client.decision, client.decidedBy, now, client.note || null] : [];
  const updateAction = env.WAITLIST_DB.prepare(
    `UPDATE repair_agent_actions SET approval_state = ?, execution_state = ?, rerun_state = ?, rerun_report_id = ?,
      updated_at = ?, approved_at = ?, applied_at = ?, updated_by_email = ?${clientSet} WHERE id = ? AND report_id = ?
      AND owner_email = ?${clientGuard} AND EXISTS ( SELECT 1 FROM repair_queue_items WHERE id = ? AND report_id = ?
      AND owner_email = ? )`
  ).bind(
    approvalState,
    executionState,
    rerunState,
    rerunReportId || null,
    now,
    approvedAt,
    appliedAt,
    actorEmail,
    ...clientValues,
    actionId,
    reportId,
    access.ownerEmail,
    action.queue_item_id,
    reportId,
    access.ownerEmail
  );

  const updateQueue = queueUpdateFromActionStateStatement(env.WAITLIST_DB, access, reportId, action.queue_item_id, {
    approvalState,
    executionState,
    rerunState,
    rerunReportId,
    now,
    actorEmail,
    clientGuard: client ? { actionId, at: now, by: client.decidedBy } : null
  });
  const mutation = await env.WAITLIST_DB.batch([updateAction, updateQueue]);
  if (mutationChangeCount(mutation, 0) !== 1 || mutationChangeCount(mutation, 1) !== 1) {
    return repairActionError(
      client
        ? "This fix was already decided."
        : "This repair action changed while you were editing it. Refresh and try again.",
      409
    );
  }

  const events = repairActionTransitionEvents(action, patchedAction);
  if (client) events.unshift(`repair_action.client_${client.decision}`);
  return { ok: true, action: patchedAction, events };
}

/** @param {Env} env @param {RepairAccess} access @param {string} reportId @param {RepairReport | undefined} report */
async function ensureRepairQueueRows(env, access, reportId, report) {
  const [savedRows, actionRows] = await Promise.all([
    env.WAITLIST_DB.prepare(`SELECT * FROM repair_queue_items WHERE report_id = ? AND owner_email = ?`)
      .bind(reportId, access.ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT * FROM repair_agent_actions WHERE report_id = ? AND owner_email = ? ORDER BY updated_at DESC LIMIT 200`
    )
      .bind(reportId, access.ownerEmail)
      .all()
  ]);

  const initialItems = deriveRepairQueueItems(report, savedRows.results, actionRows.results);
  const existingIds = new Set(savedRows.results.map((row) => row.issue_id));
  const missing = initialItems.filter((item) => !existingIds.has(item.issueId));
  if (missing.length) {
    const now = new Date().toISOString();
    const statements = missing.slice(0, REPAIR_QUEUE_ITEM_LIMIT).map((item) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO repair_queue_items (id, report_id, owner_email, issue_id, title, severity, page_url, page_label,
          proof, fix, snippet, acceptance, confidence, source, source_kind, estimated_effort, work_type, action_mode,
          status, rerun_status, last_rerun_report_id, created_at, updated_at, updated_by_email) VALUES (?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(report_id, issue_id) DO NOTHING`
      ).bind(
        crypto.randomUUID(),
        reportId,
        access.ownerEmail,
        item.issueId,
        item.title,
        item.severity,
        item.pageUrl || null,
        item.pageLabel || null,
        item.proof || null,
        item.fix || null,
        item.snippet || null,
        item.acceptance || null,
        item.confidence || null,
        item.source || null,
        item.sourceKind || "finding",
        item.estimatedEffort || null,
        item.workType || null,
        item.actionMode,
        item.status,
        item.rerunStatus,
        item.lastRerunReportId || null,
        now,
        now,
        access.ownerEmail
      )
    );
    await env.WAITLIST_DB.batch(statements);
  }

  const [freshRows, freshActions] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT * FROM repair_queue_items WHERE report_id = ? AND owner_email = ? ORDER BY updated_at DESC`
    )
      .bind(reportId, access.ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT * FROM repair_agent_actions WHERE report_id = ? AND owner_email = ? ORDER BY updated_at DESC LIMIT 200`
    )
      .bind(reportId, access.ownerEmail)
      .all()
  ]);

  return deriveRepairQueueItems(report, freshRows.results, freshActions.results);
}

/** @param {D1Database} db @param {RepairAccess} access @param {string} reportId @param {string} queueItemId
 * @param {{ approvalState: string, executionState: string, rerunState: string, rerunReportId: string, now: string, actorEmail: string, clientGuard: { actionId: string, at: string, by: string } | null }} state */
function queueUpdateFromActionStateStatement(db, access, reportId, queueItemId, state) {
  const status = queueStatusFromActionState(state);
  const guard = state.clientGuard;
  return db
    .prepare(
      `UPDATE repair_queue_items SET status = ?, rerun_status = ?, last_rerun_report_id = ?, updated_at = ?,
        updated_by_email = ? WHERE id = ? AND report_id = ? AND owner_email = ?${
          guard
            ? " AND EXISTS ( SELECT 1 FROM repair_agent_actions WHERE id = ? AND client_decided_at = ? AND client_decided_by = ? )"
            : ""
        }`
    )
    .bind(
      status,
      state.rerunState,
      state.rerunReportId || null,
      state.now,
      state.actorEmail || access.ownerEmail,
      queueItemId,
      reportId,
      access.ownerEmail,
      ...(guard ? [guard.actionId, guard.at, guard.by] : [])
    );
}

/** @param {({ meta?: { changes?: number }, changes?: number } | undefined)[]} [results] @param {number} [index] */
const mutationChangeCount = (results = [], index = 0) =>
  Number(results?.[index]?.meta?.changes ?? results?.[index]?.changes ?? 0);

/** @param {Env} env @param {RepairAccess} access @param {string} reportId @param {RepairReport} [referenceReport] @param {string} [sourceReportId]
 * @param {{ freshAfterMs?: number, issue?: unknown, rerunState?: string }} [options] */
async function ownerHasReport(env, access, reportId, referenceReport = {}, sourceReportId = "", options = {}) {
  if (!cleanRerunReportId(reportId)) return false;
  const referenceReportId = cleanRerunReportId(
    referenceReport.id || referenceReport.reportId || referenceReport.report_id
  );
  if (reportId === sourceReportId || (referenceReportId && reportId === referenceReportId)) return false;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, target_host, created_at, updated_at, report_json FROM audit_reports WHERE id = ? AND owner_email =
      ? AND (expires_at IS NULL OR expires_at > ?) LIMIT 1`
  )
    .bind(reportId, access.ownerEmail, new Date().toISOString())
    .first();
  if (!row?.id) return false;
  const reportJson = await reportJsonForRow(env, row);
  const proofReport = reportWithAuditRow(parseJson(reportJson, null), row, reportId);
  if (!validRerunProofReport(proofReport)) return false;
  const freshAfterMs = Number(options.freshAfterMs || 0);
  if (freshAfterMs > 0) {
    const proofTimestampMs = reportTimestampMs(row);
    if (!proofTimestampMs || proofTimestampMs <= freshAfterMs) return false;
  }
  const referenceHost = comparableReportHost(referenceReport);
  const proofHost = comparableReportHost(row);
  if (!referenceHost || !proofHost || referenceHost !== proofHost) return false;
  if (
    proofBackedRerunState(options.rerunState || "") &&
    !rerunReportProvesIssue(proofReport, options.issue, options.rerunState)
  ) {
    return false;
  }
  return true;
}

/** @param {string} error @param {number} [status] @returns {RepairActionError} */
const repairActionError = (error, status = 400) => ({ ok: false, error, status });

/** @param {string} rawUrl @param {string} prefix @param {string} suffix */
function repairActionPathParts(rawUrl, prefix, suffix) {
  const pathname = new URL(rawUrl).pathname;
  const marker = "/repair-actions/";
  if (!pathname.startsWith(prefix) || !pathname.endsWith(suffix) || !pathname.includes(marker)) return ["", ""];
  const rest = pathname.slice(prefix.length, -suffix.length);
  const markerIndex = rest.indexOf(marker);
  if (markerIndex === -1) return ["", ""];
  return [rest.slice(0, markerIndex), rest.slice(markerIndex + marker.length)].map((part) =>
    decodeURIComponent(part.replace(/^\/|\/$/g, ""))
  );
}

/** @param {{ markdown?: unknown, filename?: unknown, contentType?: unknown, [field: string]: unknown }} doc an ok repair document */
const markdownDownload = (doc) =>
  new Response(/** @type {string} an ok repair document's markdown */ (doc.markdown), {
    status: 200,
    headers: secureHeaders({
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="${doc.filename}"`,
      "content-type": /** @type {string} */ (doc.contentType),
      "x-robots-tag": "noindex, nofollow"
    })
  });

/** @param {{ env: Env, ownerEmail: string, ctx?: { waitUntil?: (promise: Promise<unknown>) => void } | null, report: unknown, label: string }} context
 * @param {string} eventType @param {object} [action] */
function scheduleRepairActionWebhook({ env, ownerEmail, ctx, report, label }, eventType, action = {}) {
  const delivery = deliverApiWebhooks(env, ownerEmail, eventType, repairActionWebhookPayload(action, report)).catch(
    (error) => {
      console.error(label, {
        eventType,
        actionId: /** @type {{ id?: unknown }} */ (action)?.id || "",
        reportId: /** @type {{ report_id?: unknown }} */ (action)?.report_id || "",
        error: /** @type {Error | undefined} */ (error)?.message || String(error)
      });
    }
  );
  if (ctx?.waitUntil) ctx.waitUntil(delivery);
}

export {
  markdownDownload,
  repairActionPathParts,
  scheduleRepairActionWebhook,
  RepairActionCreateBody,
  RepairActionPatchBody,
  RepairQueuePatchBody,
  createRepairActionRecord,
  ensureRepairQueueRows,
  saveRepairQueueItems,
  updateRepairActionRecord
};
