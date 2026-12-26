import { agentActionResponse } from "../../shared/repair-queue.js";
import {
  buildRepairImplementationPack,
  repairImplementationItemForAction
} from "../../shared/repair-implementation-pack.js";
import { buildRepairProofReceipt } from "../../shared/repair-proof-receipt.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { isSafeUuid, parseJson } from "../lib/text.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import {
  RepairActionCreateBody,
  RepairActionPatchBody,
  RepairQueuePatchBody,
  createRepairActionRecord,
  ensureRepairQueueRows,
  markdownDownload,
  repairActionPathParts,
  saveRepairQueueItems,
  scheduleRepairActionWebhook,
  updateRepairActionRecord
} from "../lib/repair-agent-actions.js";
import { parseJsonBody } from "../lib/validation.js";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} BetaAccess */
/** @typedef {import("../lib/repair-agent-actions.js").RepairReport} RepairReport */
/** @typedef {import("../../shared/repair-types").RepairActionInput} RepairActionInput */
/** @typedef {{ ok: true, env: Env, access: BetaAccess, reportId: string, report: ReturnType<typeof reportWithAuditRow>, ctx: ExecutionContext | null }} RepairContext */
/** @typedef {NonNullable<ReturnType<typeof repairImplementationItemForAction>>} RepairItem */
/** @typedef {{ ok: boolean, error?: string, status?: number, markdown?: unknown, filename?: unknown, contentType?: unknown }} RepairDocument */

/** @param {Request} request @param {Env} env */
async function getRepairQueue(request, env) {
  const context = await repairContext(request, env, "/repair-queue");
  if (!context.ok) return context.response;
  return jsonNoStore(await repairQueueResponse(context.env, context.access, context.reportId, context.report));
}

/** @param {Request} request @param {Env} env */
async function saveRepairQueue(request, env) {
  const context = await repairContext(request, env, "/repair-queue");
  if (!context.ok) return context.response;
  const parsed = await parseJsonBody(request, RepairQueuePatchBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;

  const saved = await saveRepairQueueItems(context.env, context.access, context.reportId, context.report, body);
  if (!saved.ok) return jsonNoStore({ error: saved.error }, saved.status || 400);

  return jsonNoStore(await repairQueueResponse(context.env, context.access, context.reportId, context.report));
}

/** @param {Request} request @param {Env} env @param {ExecutionContext | null} [ctx] */
async function createRepairAction(request, env, ctx = null) {
  const context = await repairContext(request, env, "/repair-actions", ctx);
  if (!context.ok) return context.response;
  const parsed = await parseJsonBody(request, RepairActionCreateBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;

  const created = await createRepairActionRecord(context.env, context.access, context.reportId, context.report, body);
  if (!created.ok) return jsonNoStore({ error: created.error }, created.status || 400);
  for (const eventType of created.events || []) scheduleWebhook(context, eventType, created.action);

  const queue = await repairQueueResponse(context.env, context.access, context.reportId, context.report);

  return jsonNoStore({ ok: true, action: agentActionResponse(created.action), queue }, created.status || 201);
}

/** @param {Request} request @param {Env} env @param {ExecutionContext | null} [ctx] */
async function updateRepairAction(request, env, ctx = null) {
  const actionId = repairActionIdFromPath(request.url);
  if (!isSafeUuid(actionId)) return json({ error: "Action not found." }, 404);
  const context = await repairContext(request, env, `/repair-actions/${actionId}`, ctx);
  if (!context.ok) return context.response;
  const parsed = await parseJsonBody(request, RepairActionPatchBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;

  const updated = await updateRepairActionRecord(
    context.env,
    context.access,
    context.reportId,
    context.report,
    actionId,
    body
  );
  if (!updated.ok) {
    const respond = updated.status === 404 ? json : jsonNoStore;
    return respond({ error: updated.error }, updated.status || 400);
  }
  for (const eventType of updated.events || []) scheduleWebhook(context, eventType, updated.action);

  const queue = await repairQueueResponse(context.env, context.access, context.reportId, context.report);

  return jsonNoStore({ ok: true, action: agentActionResponse(updated.action), queue });
}

/** @param {Request} request @param {Env} env @param {ExecutionContext | null} ctx @param {string} suffix
 * @param {(context: RepairContext, item: RepairItem, action: RepairActionInput) => RepairDocument | Promise<RepairDocument>} build */
async function repairActionDocument(request, env, ctx, suffix, build) {
  const [reportId, actionId] = repairActionPathParts(request.url, "/api/reports/", suffix);
  if (!reportId || !isSafeUuid(actionId)) return json({ error: "Action not found." }, 404);
  const context = await repairContextForReportId(request, env, reportId, ctx);
  if (!context.ok) return context.response;

  /** @type {RepairActionInput | null} */
  const action = await context.env.WAITLIST_DB.prepare(
    `SELECT * FROM repair_agent_actions WHERE id = ? AND report_id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(actionId, context.reportId, context.access.ownerEmail)
    .first();
  if (!action?.id) return json({ error: "Action not found." }, 404);

  const queue = await repairQueueResponse(context.env, context.access, context.reportId, context.report);
  const item = repairImplementationItemForAction(queue.items || [], action);
  if (!item) return jsonNoStore({ error: "Repair item not found." }, 409);

  const doc = await build(context, item, action);
  if (!doc.ok) return jsonNoStore({ error: doc.error }, doc.status || 400);
  return markdownDownload(doc);
}

/** @param {Request} request @param {Env} env @param {ExecutionContext | null} [ctx] */
const getRepairActionImplementationPack = (request, env, ctx = null) =>
  repairActionDocument(request, env, ctx, "/implementation.md", (context, item, action) =>
    buildRepairImplementationPack({ report: context.report, item, action })
  );

/** @param {Request} request @param {Env} env @param {ExecutionContext | null} [ctx] */
const getRepairActionProofReceipt = (request, env, ctx = null) =>
  repairActionDocument(request, env, ctx, "/proof.md", async (context, item, action) => {
    const rerun = await ownerProofReport(context, action.rerun_report_id || "");
    if (!rerun.ok) return rerun;
    return buildRepairProofReceipt({ report: context.report, item, action, rerunReport: rerun.report });
  });

/** @param {RepairContext} context @param {string} [reportId] */
async function ownerProofReport(context, reportId = "") {
  if (!reportId)
    return { ok: false, status: 409, error: "Attach the fixed rerun report before creating a proof receipt." };
  const row = await ownerReportRow(context.env, reportId, context.access);
  if (!row) return { ok: false, status: 404, error: "Rerun proof report not found." };
  const parsedReport = parseJson(row.report_json, null);
  if (!parsedReport) return { ok: false, status: 404, error: "Rerun proof report not found." };
  return { ok: true, report: reportWithAuditRow(parsedReport, row, reportId) };
}

/** @param {Request} request @param {Env} env @param {string} suffix @param {ExecutionContext | null} [ctx] */
async function repairContext(request, env, suffix, ctx = null) {
  const reportId = reportIdFromActionPath(request.url, suffix);
  return repairContextForReportId(request, env, reportId, ctx);
}

/** @param {Request} request @param {Env} env @param {string} reportId @param {ExecutionContext | null} [ctx]
 * @returns {Promise<{ ok: false, response: Response } | RepairContext>} */
async function repairContextForReportId(request, env, reportId, ctx = null) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { ok: false, response: betaAccessResponse(access) };
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return { ok: false, response: json({ error: "Report not found." }, 404) };
  const parsedReport = parseJson(row.report_json, null);
  if (!parsedReport) return { ok: false, response: json({ error: "Report not found." }, 404) };
  const report = reportWithAuditRow(parsedReport, row, reportId);
  return { ok: true, env, access, reportId, report, ctx };
}

/** @param {Env} env @param {BetaAccess} access @param {string} reportId @param {RepairReport} report */
async function repairQueueResponse(env, access, reportId, report) {
  const items = await ensureRepairQueueRows(env, access, reportId, report);
  return { ok: true, reportId, items, counts: queueCounts(items), updatedAt: new Date().toISOString() };
}

/** @param {string} rawUrl @param {string} suffix */
function reportIdFromActionPath(rawUrl, suffix) {
  const pathname = new URL(rawUrl).pathname;
  const prefix = "/api/reports/";
  if (!pathname.startsWith(prefix) || !pathname.endsWith(suffix)) return "";
  return decodeURIComponent(pathname.slice(prefix.length, -suffix.length));
}

/** @param {string} rawUrl */
function repairActionIdFromPath(rawUrl) {
  const pathname = new URL(rawUrl).pathname;
  const marker = "/repair-actions/";
  const index = pathname.indexOf(marker);
  if (index === -1) return "";
  return decodeURIComponent(pathname.slice(index + marker.length));
}

/** @param {{ status: string, latestAction?: unknown }[]} [items] */
const queueCounts = (items = []) =>
  items.reduce(
    (/** @type {Record<string, number> & { total: number, withActions: number }} */ counts, item) => {
      counts.total += 1;
      counts[item.status] = (counts[item.status] || 0) + 1;
      if (item.latestAction) counts.withActions += 1;
      return counts;
    },
    {
      total: 0,
      open: 0,
      in_progress: 0,
      drafted: 0,
      approved: 0,
      applied: 0,
      fixed: 0,
      ignored: 0,
      regressed: 0,
      withActions: 0
    }
  );

/** @param {RepairContext} context @param {string} eventType @param {object} action */
const scheduleWebhook = (context, eventType, action) =>
  scheduleRepairActionWebhook(
    { ...context, ownerEmail: context.access.ownerEmail, label: "Repair action webhook delivery failed" },
    eventType,
    action
  );

export {
  createRepairAction,
  getRepairActionImplementationPack,
  getRepairActionProofReceipt,
  getRepairQueue,
  saveRepairQueue,
  updateRepairAction
};
