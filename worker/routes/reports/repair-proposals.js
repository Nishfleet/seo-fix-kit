import { normalizeFixRequestStatus } from "../../../shared/fulfillment.js";
import { buildRepairProposalsFromReport } from "../../../shared/repair-execution.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { ownerReportRow } from "../../lib/report-data.js";
import { repairProposalResponse } from "../../lib/serializers.js";
import { cleanText, isSafeReportId, isSafeUuid } from "../../lib/text.js";
import { body, parseJsonBody, text } from "../../lib/validation.js";
import { fixRequestOpenSql } from "../../lib/paid-features.js";

const RepairProposalApprovalBody = body({ action: text(40), ownerNote: text(1000), owner_note: text(1000) });

const REPAIR_PROPOSAL_ACTIVE_FIX_REQUEST_STATUSES = new Set(["paid", "in_progress"]);

/** @param {Request} request @param {Env} env */
export async function updateRepairProposalApproval(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const url = new URL(request.url);
  const match = url.pathname.match(/^\/api\/reports\/([^/]+)\/repair-proposals\/([^/]+)$/);
  const reportId = match ? decodeURIComponent(match[1]) : "";
  const proposalId = match ? decodeURIComponent(match[2]) : "";
  if (!isSafeReportId(reportId) || !isSafeUuid(proposalId)) return json({ error: "Repair proposal not found." }, 404);
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);

  /** @type {{ id: string, delivery_status: string | null, execution_mode: string | null, owner_note: string | null, approved_at: string | null, approved_by_email: string | null, fix_request_id: string | null, approval_status: string | null } | null} */
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT * FROM repair_proposals WHERE id = ? AND report_id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(proposalId, reportId, access.ownerEmail)
    .first();
  if (!existing?.id) return json({ error: "Repair proposal not found." }, 404);

  const parsed = await parseJsonBody(request, RepairProposalApprovalBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const action = body.action.toLowerCase();
  if (!["approve", "dismiss"].includes(action)) return jsonNoStore({ error: "Choose approve or dismiss." }, 400);
  if ((existing.delivery_status || "draft") !== "draft") {
    return jsonNoStore({ error: "Delivery has started, so this approval can no longer change." }, 409);
  }
  if (action === "approve" && existing.execution_mode === "unsupported") {
    return jsonNoStore({ error: "This repair is not ready to apply yet, so it cannot be approved." }, 400);
  }
  const now = new Date().toISOString();
  const ownerNote = body.ownerNote || body.owner_note;
  const nextApprovalStatus = action === "approve" ? "approved" : "dismissed";
  const updateResult = await env.WAITLIST_DB.prepare(
    `UPDATE repair_proposals SET approval_status = ?, owner_note = ?, approved_at = ?, approved_by_email = ?,
      dismissed_at = ?, updated_at = ? WHERE id = ? AND report_id = ? AND owner_email = ? AND delivery_status =
      'draft' AND (COALESCE(fix_request_id, '') = '' OR ${fixRequestOpenSql("repair_proposals.fix_request_id")})`
  )
    .bind(
      nextApprovalStatus,
      ownerNote || existing.owner_note || "",
      action === "approve" ? now : existing.approved_at || null,
      action === "approve" ? access.ownerEmail : existing.approved_by_email || null,
      action === "dismiss" ? now : null,
      now,
      proposalId,
      reportId,
      access.ownerEmail
    )
    .run();
  if (Number(updateResult?.meta?.changes || 0) !== 1) {
    return jsonNoStore(
      { error: "You can change approvals before delivery starts or while the paid Fix Pack is open." },
      409
    );
  }
  await logRepairProposalEvent(env, {
    proposalId,
    fixRequestId: existing.fix_request_id || "",
    event: action === "approve" ? "owner_approved" : "owner_dismissed",
    actorEmail: access.ownerEmail,
    fromStatus: existing.approval_status || "pending",
    toStatus: nextApprovalStatus,
    detail: { reportId, hadOwnerNote: Boolean(ownerNote) }
  });
  const updated = /** @type {import("../../lib/serializers.js").RepairProposalRow | null} */ (
    await env.WAITLIST_DB.prepare("SELECT * FROM repair_proposals WHERE id = ? LIMIT 1").bind(proposalId).first()
  );
  if (!updated) return json({ error: "Repair proposal not found." }, 404);
  return jsonNoStore({ ok: true, proposal: repairProposalResponse(updated) });
}

/** @param {unknown} status */
export function repairProposalApprovalWindowStatus(status) {
  const normalized = normalizeFixRequestStatus(status, "missing");
  return { ok: REPAIR_PROPOSAL_ACTIVE_FIX_REQUEST_STATUSES.has(normalized), status: normalized };
}

/** @param {Env} env
 * @param {{ proposalId: string, fixRequestId?: string, event: string, actorEmail: string, fromStatus?: string, toStatus?: string, detail?: Record<string, unknown> }} entry */
async function logRepairProposalEvent(
  env,
  { proposalId, fixRequestId = "", event, actorEmail, fromStatus, toStatus, detail = {} }
) {
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO repair_proposal_events (id, proposal_id, fix_request_id, event, actor_type, actor_email,
        from_status, to_status, detail_json, created_at) VALUES (?, ?, ?, ?, 'owner', ?, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        proposalId,
        fixRequestId || null,
        event,
        actorEmail,
        fromStatus || "",
        toStatus || "",
        JSON.stringify(detail || {}).slice(0, 2000),
        new Date().toISOString()
      )
      .run();
  } catch (error) {
    console.error("Repair proposal event write failed", error);
  }
}

/** @param {Env} env @param {string} reportId @param {string} ownerEmail */
export async function repairProposalsForReport(env, reportId, ownerEmail) {
  try {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT * FROM repair_proposals WHERE report_id = ? AND owner_email = ? ORDER BY priority ASC, updated_at DESC
        LIMIT 50`
    )
      .bind(reportId, ownerEmail)
      .all();
    return rows.results.map((row) => repairProposalResponse(row));
  } catch {
    return [];
  }
}

/** @param {Env} env @param {{ url?: string } | null | undefined} report the saved report
 * @param {{ id?: string, url?: string | null, target_host?: string | null } | null | undefined} reportRow @param {string} ownerEmail */
export async function seedRepairProposalsForReport(env, report, reportRow, ownerEmail) {
  if (!report?.url || !reportRow?.id || !ownerEmail) return;
  const proposals = buildRepairProposalsFromReport(report, {
    ownerEmail,
    reportId: reportRow.id,
    targetUrl: reportRow.url || report.url,
    targetHost: reportRow.target_host || "",
    limit: 25
  });
  if (!proposals.length) return;
  /** @type {D1Result<{ issue_id: string | null }>} */
  const saved = await env.WAITLIST_DB.prepare(
    `SELECT issue_id FROM repair_proposals WHERE report_id = ? AND owner_email = ?`
  )
    .bind(reportRow.id, ownerEmail)
    .all();
  const existingIssueIds = new Set(saved.results.map((row) => row.issue_id).filter(Boolean));
  const now = new Date().toISOString();
  for (const proposal of proposals) {
    if (existingIssueIds.has(proposal.issueId)) continue;
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO repair_proposals (id, fix_request_id, report_id, owner_email, issue_id, issue_title,
        target_url, target_host, severity, source, priority, execution_mode, approval_status, delivery_status,
        generated_title, generated_summary, proof_json, proposal_json, acceptance_json, created_at, updated_at) VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        "",
        reportRow.id,
        ownerEmail,
        proposal.issueId,
        proposal.issueTitle,
        proposal.targetUrl || reportRow.url,
        proposal.targetHost || reportRow.target_host || "",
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
    existingIssueIds.add(proposal.issueId);
  }
}

/** @param {unknown} value @param {number} [max] @param {unknown} [fallback] */
function jsonForStorage(value, max = 4000, fallback = {}) {
  const json = JSON.stringify(value ?? fallback);
  if (json.length <= max) return json;
  const compactJson = JSON.stringify(compactJsonValue(value, Math.max(120, Math.floor(max / 4))));
  if (compactJson.length <= max) return compactJson;
  return JSON.stringify(fallback);
}

/** @param {unknown} value @param {number} stringMax @returns {unknown} */
function compactJsonValue(value, stringMax) {
  if (typeof value === "string") return cleanText(value, stringMax);
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => compactJsonValue(item, stringMax));
  if (!value || typeof value !== "object") return value;
  /** @type {Record<string, unknown>} */
  const compact = {};
  for (const [key, child] of Object.entries(value).slice(0, 20)) {
    compact[key] = compactJsonValue(child, stringMax);
  }
  compact.truncated = true;
  return compact;
}
