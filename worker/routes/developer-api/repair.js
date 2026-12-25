/** @description The repair queue and repair actions through the API, including the implementation pack and proof receipt downloads. */
import { apiRepairQueueSummary } from "../../../shared/repair-queue.js";
import {
  buildRepairImplementationPack,
  repairImplementationItemForAction
} from "../../../shared/repair-implementation-pack.js";
import { buildRepairProofReceipt } from "../../../shared/repair-proof-receipt.js";
import { repairActionDetailResponse, repairQueueItemDetailResponse } from "../../../shared/repair-api-serializers.js";
import { apiAccessResponse, apiAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { isSafeUuid } from "../../lib/text.js";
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
} from "../../lib/repair-agent-actions.js";
import { parseJsonBody } from "../../lib/validation.js";
import { apiAuditIdFromPath, resolveApiAuditReport, apiRepairQueueOverlay, teaserLock } from "./common.js";

export async function apiGetRepairQueue(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/repair-queue");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) return resolvedError(request, resolved);
  const items = await ensureRepairQueueRows(env, access, resolved.report.id, resolved.report);
  return jsonNoStore(apiRepairQueueResponseBody(resolved, { items }));
}

export async function apiSaveRepairQueue(request, env) {
  const parsed = await parseJsonBody(request, RepairQueuePatchBody);
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/repair-queue");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) return resolvedError(request, resolved);

  const reportId = resolved.report.id;
  const saved = await saveRepairQueueItems(env, access, reportId, resolved.report, body);
  if (!saved.ok) return jsonNoStore({ error: saved.error }, saved.status || 400);

  const queue = await apiRepairQueueOverlay(env, access, reportId, resolved.report);
  return jsonNoStore(apiRepairQueueResponseBody(resolved, queue));
}

export async function apiCreateRepairAction(request, env, ctx = null) {
  const parsed = await parseJsonBody(request, RepairActionCreateBody);
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/repair-actions");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) return resolvedError(request, resolved);

  const reportId = resolved.report.id;
  const created = await createRepairActionRecord(env, access, reportId, resolved.report, body);
  if (!created.ok) return jsonNoStore({ error: created.error }, created.status || 400);
  for (const eventType of created.events || []) scheduleWebhook(env, access, ctx, resolved, eventType, created.action);

  const queue = await apiRepairQueueOverlay(env, access, reportId, resolved.report);
  return jsonNoStore(
    {
      ok: true,
      action: repairActionDetailResponse(created.action),
      queue: { items: queue.items.map(repairQueueItemDetailResponse), summary: apiRepairQueueSummary(queue.items) }
    },
    created.status || 201
  );
}

export async function apiUpdateRepairAction(request, env, ctx = null) {
  const parsed = await parseJsonBody(request, RepairActionPatchBody);
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const [auditId, actionId] = apiRepairActionPathParts(request.url);
  if (!isSafeUuid(actionId)) return json({ error: "Action not found." }, 404);
  const resolved = await resolveApiAuditReport(env, access, auditId);
  if (!resolved.ok) return resolvedError(request, resolved);
  const reportId = resolved.report.id;

  const updated = await updateRepairActionRecord(env, access, reportId, resolved.report, actionId, body);
  if (!updated.ok) {
    const respond = updated.status === 404 ? json : jsonNoStore;
    return respond({ error: updated.error }, updated.status || 400);
  }
  for (const eventType of updated.events || []) scheduleWebhook(env, access, ctx, resolved, eventType, updated.action);
  const queue = await apiRepairQueueOverlay(env, access, reportId, resolved.report);
  return jsonNoStore({
    ok: true,
    action: repairActionDetailResponse(updated.action),
    queue: { items: queue.items.map(repairQueueItemDetailResponse), summary: apiRepairQueueSummary(queue.items) }
  });
}

async function apiRepairActionDocument(request, env, suffix, build) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const [auditId, actionId] = repairActionPathParts(request.url, "/v1/audits/", suffix);
  if (!isSafeUuid(actionId)) return json({ error: "Action not found." }, 404);
  const resolved = await resolveApiAuditReport(env, access, auditId);
  if (!resolved.ok) return resolvedError(request, resolved);
  const reportId = resolved.report.id;

  const action = await env.WAITLIST_DB.prepare(
    `SELECT * FROM repair_agent_actions WHERE id = ? AND report_id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(actionId, reportId, access.ownerEmail)
    .first();
  if (!action?.id) return json({ error: "Action not found." }, 404);

  const items = await ensureRepairQueueRows(env, access, reportId, resolved.report);
  const item = repairImplementationItemForAction(items, action);
  if (!item) return jsonNoStore({ error: "Repair item not found." }, 409);

  const doc = await build({ env, access, item, action, report: resolved.report });
  if (doc instanceof Response) return doc;
  if (!doc.ok) return jsonNoStore({ error: doc.error }, doc.status || 400);
  return markdownDownload(doc);
}

export const apiGetRepairActionImplementationPack = (request, env) =>
  apiRepairActionDocument(request, env, "/implementation.md", buildRepairImplementationPack);

export const apiGetRepairActionProofReceipt = (request, env) =>
  apiRepairActionDocument(request, env, "/proof.md", async ({ env, access, item, action, report }) => {
    if (!action.rerun_report_id) {
      return jsonNoStore({ error: "Attach the fixed rerun report before creating a proof receipt." }, 409);
    }
    const rerun = await resolveApiAuditReport(env, access, action.rerun_report_id || "");
    if (!rerun.ok) return jsonNoStore({ error: rerun.error || "Rerun proof report not found." }, rerun.status || 404);
    return buildRepairProofReceipt({ report, item, action, rerunReport: rerun.report });
  });

const apiRepairQueueResponseBody = (resolved = {}, queue = {}) => ({
  ok: true,
  audit_id: resolved.job?.id || "",
  report_id: resolved.report?.id || "",
  items: (queue.items || []).map(repairQueueItemDetailResponse),
  summary: apiRepairQueueSummary(queue.items || []),
  unavailable: false
});

function apiRepairActionPathParts(rawUrl) {
  const pathname = new URL(rawUrl).pathname;
  const prefix = "/v1/audits/";
  const marker = "/repair-actions/";
  if (!pathname.startsWith(prefix) || !pathname.includes(marker)) return ["", ""];
  const rest = pathname.slice(prefix.length);
  const markerIndex = rest.indexOf(marker.slice(1));
  return [rest.slice(0, markerIndex), rest.slice(markerIndex + marker.length - 1)].map((part) =>
    decodeURIComponent(part.replace(/^\/|\/$/g, ""))
  );
}

const resolvedError = (request, resolved) =>
  jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);

const scheduleWebhook = (env, access, ctx, resolved, eventType, action) =>
  scheduleRepairActionWebhook(
    {
      env,
      ownerEmail: access.ownerEmail,
      ctx,
      report: resolved.report,
      label: "API repair action webhook delivery failed"
    },
    eventType,
    action
  );
