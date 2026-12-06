import { ignoreRuleFor } from "../../shared/ignored-issues.js";
import { normalizeRepairQueuePatchItems, reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { saveIgnoreRule } from "../lib/ignored-issues.js";
import {
  createRepairActionRecord,
  ensureRepairQueueRows,
  scheduleRepairActionWebhook
} from "../lib/repair-agent-actions.js";
import { ownerReportRow, reportJsonForRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import {
  cleanIssueStatus,
  reportCollaborationResponse,
  reportIssuesForCollaboration,
  saveIssueCollaborations
} from "./reports.js";

export const BULK_LIMIT = 50;
const MANUAL_STATUSES = ["open", "in_progress", "ignored"];

const BulkBody = body({
  issueIds: z.array(z.string().min(1).max(160)).min(1).max(BULK_LIMIT),
  action: z.enum(["assign", "status", "due", "ignore", "draft"]),
  assigneeEmail: z.string().max(254).optional(),
  status: z.enum(["open", "in_progress", "ignored"]).optional(),
  dueOn: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .optional()
});

const reportIdOf = (request) => decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");

async function savedCollaboration(env, ownerEmail, reportId) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM issue_collaboration WHERE report_id = ? AND owner_email = ?`
  )
    .bind(reportId, ownerEmail)
    .all();
  return new Map((rows.results || []).map((row) => [row.issue_id, row]));
}

function collaborationItem(issueId, saved, patch) {
  return {
    issueId,
    status: saved?.status || "open",
    assigneeEmail: saved?.assignee_email || "",
    note: saved?.note || "",
    ...patch
  };
}

async function setQueueStatus(env, access, reportId, report, issueIds, status) {
  const items = await ensureRepairQueueRows(env, access, reportId, report);
  const now = new Date().toISOString();
  const statements = [];
  for (const issueId of issueIds) {
    const normalized = normalizeRepairQueuePatchItems({ issueId, status, rerunStatus: "not_run" }, items);
    if (!normalized.ok) continue;
    const update = normalized.update;
    statements.push(
      env.WAITLIST_DB.prepare(
        `UPDATE repair_queue_items SET status = ?, rerun_status = ?, last_rerun_report_id = NULL, updated_at = ?,
          updated_by_email = ? WHERE id = ? AND report_id = ? AND owner_email = ?`
      ).bind(update.status, update.rerunStatus, now, access.ownerEmail, update.existing.id, reportId, access.ownerEmail)
    );
  }
  if (statements.length) await env.WAITLIST_DB.batch(statements);
  return statements.length;
}

export async function bulkUpdate(request, env, ctx = null) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, BulkBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const input = parsed.data;
  const reportId = reportIdOf(request);
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const report = reportWithAuditRow(parseJson(await reportJsonForRow(env, row), {}), row, reportId);
  const wanted = [...new Set(input.issueIds)];
  const findings = new Map(reportIssuesForCollaboration(report).map((finding) => [finding.id, finding]));
  const findingIds = wanted.filter((id) => findings.has(id));
  let changed = 0;
  let skipped = 0;
  let notified = [];

  if (input.action === "assign" || input.action === "status") {
    if (input.action === "status" && !MANUAL_STATUSES.includes(input.status || ""))
      return jsonNoStore({ error: "Pick open, in progress or ignored." }, 400);
    const saved = await savedCollaboration(env, access.ownerEmail, reportId);
    const patch =
      input.action === "assign"
        ? { assigneeEmail: String(input.assigneeEmail || "").toLowerCase() }
        : { status: cleanIssueStatus(input.status) };
    if (findingIds.length) {
      const result = await saveIssueCollaborations(
        env,
        access,
        reportId,
        report,
        findingIds.map((issueId) => collaborationItem(issueId, saved.get(issueId), patch))
      );
      if (!result.ok) return jsonNoStore({ error: result.error }, 400);
      notified = result.notified || [];
    }
    if (input.action === "status") {
      changed = await setQueueStatus(env, access, reportId, report, wanted, input.status);
    } else {
      changed = findingIds.length;
    }
    skipped = wanted.length - Math.max(changed, findingIds.length);
  } else if (input.action === "due") {
    const now = new Date().toISOString();
    const actor = access.userEmail || access.ownerEmail;
    const statements = findingIds.map((issueId) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO issue_collaboration (id, report_id, owner_email, issue_id, status, due_on, created_at, updated_at,
          updated_by_email) VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?) ON CONFLICT(report_id, issue_id) DO UPDATE SET due_on =
          excluded.due_on, updated_at = excluded.updated_at, updated_by_email = excluded.updated_by_email`
      ).bind(crypto.randomUUID(), reportId, access.ownerEmail, issueId, input.dueOn || null, now, now, actor)
    );
    if (statements.length) await env.WAITLIST_DB.batch(statements);
    changed = findingIds.length;
    skipped = wanted.length - changed;
  } else if (input.action === "ignore") {
    if (!row.target_host) return json({ error: "Report not found." }, 404);
    const ownerEmail = row.owner_email || access.ownerEmail;
    for (const issueId of findingIds) {
      const rule = ignoreRuleFor(findings.get(issueId), { everyPage: false, note: "" });
      await saveIgnoreRule(env, { ownerEmail, targetHost: row.target_host, rule, byEmail: access.ownerEmail });
    }
    changed = findingIds.length;
    skipped = wanted.length - changed;
  } else {
    const items = await ensureRepairQueueRows(env, access, reportId, report);
    const byIssue = new Map(items.map((item) => [item.issueId, item]));
    for (const issueId of wanted) {
      const item = byIssue.get(issueId);
      if (!item || item.latestAction) {
        skipped += 1;
        continue;
      }
      const created = await createRepairActionRecord(env, access, reportId, report, { issueId });
      if (!created.ok) {
        skipped += 1;
        continue;
      }
      changed += 1;
      for (const eventType of created.events || [])
        scheduleRepairActionWebhook(
          { env, ownerEmail: access.ownerEmail, ctx, report, label: "Bulk draft webhook failed" },
          eventType,
          created.action
        );
    }
  }

  const collaboration = await reportCollaborationResponse(env, access, reportId, report);
  return jsonNoStore({
    ok: true,
    action: input.action,
    changed,
    skipped: Math.max(skipped, 0),
    notified,
    issues: collaboration.issues,
    queue: await ensureRepairQueueRows(env, access, reportId, report)
  });
}
