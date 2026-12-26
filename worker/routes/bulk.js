import { BULK_LIMIT } from "../../shared/bulk-limits.js";
import { ignoreRuleFor } from "../../shared/ignored-issues.js";
import { normalizeRepairQueuePatchItems, reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { cleanDueOn } from "../../shared/team-access.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { deleteIgnoreRule, hasIgnoreRule, savedRuleKey, saveIgnoreRule } from "../lib/ignored-issues.js";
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

export { BULK_LIMIT };
const MANUAL_STATUSES = ["open", "in_progress", "ignored"];

const BulkBody = body({
  issueIds: z.array(z.string().min(1).max(160)).min(1).max(BULK_LIMIT),
  action: z.enum(["assign", "status", "due", "ignore", "unignore", "draft"]),
  assigneeEmail: z.string().max(254).optional(),
  status: z.enum(["open", "in_progress", "ignored"]).optional(),
  dueOn: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .nullable()
    .optional()
});

/** @param {Request} request */
const reportIdOf = (request) => decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} reportId */
async function savedCollaboration(env, ownerEmail, reportId) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM issue_collaboration WHERE report_id = ? AND owner_email = ?`
  )
    .bind(reportId, ownerEmail)
    .all();
  return new Map((rows.results || []).map((row) => [row.issue_id, row]));
}

/** @param {string} issueId
 * @param {{ status?: string, assignee_email?: string, note?: string } | undefined} saved
 * @param {Record<string, unknown>} patch */
function collaborationItem(issueId, saved, patch) {
  return {
    issueId,
    status: saved?.status || "open",
    assigneeEmail: saved?.assignee_email || "",
    note: saved?.note || "",
    ...patch
  };
}

/** @param {Env} env
 * @param {Parameters<typeof ensureRepairQueueRows>[1]} access
 * @param {string} reportId
 * @param {Parameters<typeof ensureRepairQueueRows>[3]} report
 * @param {string[]} issueIds
 * @param {string} status */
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

/** @description Sets the board status of the picked problems, both on the problems the report lists and in the repair
 * queue. Status and Ignore both write through here, so an ignored problem leaves the Active view either way.
 * @param {any} env @param {any} access @param {string} reportId @param {any} report
 * @param {{ findingIds: string[], queueIds: string[], status: string }} change the problems the report lists, the
 *   repair queue rows to move, and the status to give them
 * @returns {Promise<{ ok: true, changed: number, notified: string[] } | { ok: false, error: string }>} */
async function setBoardStatus(env, access, reportId, report, { findingIds, queueIds, status }) {
  /** @type {string[]} */
  let notified = [];
  if (findingIds.length) {
    const saved = await savedCollaboration(env, access.ownerEmail, reportId);
    const result = await saveIssueCollaborations(
      env,
      access,
      reportId,
      report,
      findingIds.map((issueId) => collaborationItem(issueId, saved.get(issueId), { status: cleanIssueStatus(status) }))
    );
    if (!result.ok) return { ok: false, error: result.error || "The problems weren’t updated. Try again." };
    notified = result.notified || [];
  }
  const changed = await setQueueStatus(env, access, reportId, report, queueIds, status);
  return { ok: true, changed, notified };
}

/** @param {Request} request
 * @param {Env} env */
export async function bulkUpdate(request, env, ctx = null) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, BulkBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const input = parsed.data;
  if (input.action === "due") {
    if (input.dueOn === undefined) return jsonNoStore({ error: "Pick a due date, or clear it." }, 400);
    const due = cleanDueOn(input.dueOn);
    if (!due.ok) return jsonNoStore({ error: due.error }, 400);
  }
  const reportId = reportIdOf(request);
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const report = reportWithAuditRow(parseJson(await reportJsonForRow(env, row), {}), row, reportId);
  const wanted = [...new Set(input.issueIds)];
  const findings = new Map(reportIssuesForCollaboration(report).map((finding) => [finding.id, finding]));
  const findingIds = wanted.filter((id) => findings.has(id));
  let changed = 0;
  let skipped = 0;
  /** @type {string[]} */
  let notified = [];
  const ignored = [];

  if (input.action === "status") {
    if (!MANUAL_STATUSES.includes(input.status || ""))
      return jsonNoStore({ error: "Pick open, in progress or ignored." }, 400);
    const result = await setBoardStatus(env, access, reportId, report, {
      findingIds,
      queueIds: wanted,
      status: String(input.status)
    });
    if (!result.ok) return jsonNoStore({ error: result.error }, 400);
    ({ changed, notified } = result);
    skipped = wanted.length - Math.max(changed, findingIds.length);
  } else if (input.action === "assign" || input.action === "due") {
    const saved = await savedCollaboration(env, access.ownerEmail, reportId);
    const patch =
      input.action === "assign"
        ? { assigneeEmail: String(input.assigneeEmail || "").toLowerCase() }
        : { dueOn: input.dueOn || "" };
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
    changed = findingIds.length;
    skipped = wanted.length - changed;
  } else if (input.action === "ignore") {
    if (!row.target_host) return json({ error: "Report not found." }, 404);
    const ownerEmail = row.owner_email || access.ownerEmail;
    for (const issueId of findingIds) {
      const rule = ignoreRuleFor(findings.get(issueId), { everyPage: false, note: "" });
      if (!(await hasIgnoreRule(env, { ownerEmail, targetHost: row.target_host, rule }))) ignored.push(issueId);
      await saveIgnoreRule(env, { ownerEmail, targetHost: row.target_host, rule, byEmail: access.ownerEmail });
    }
    const result = await setBoardStatus(env, access, reportId, report, {
      findingIds,
      queueIds: findingIds,
      status: "ignored"
    });
    if (!result.ok) return jsonNoStore({ error: result.error }, 400);
    changed = findingIds.length;
    skipped = wanted.length - changed;
  } else if (input.action === "unignore") {
    if (!row.target_host) return json({ error: "Report not found." }, 404);
    const ownerEmail = row.owner_email || access.ownerEmail;
    for (const issueId of findingIds) {
      const rule = ignoreRuleFor(findings.get(issueId), { everyPage: false, note: "" });
      changed += await deleteIgnoreRule(env, { ownerEmail, targetHost: row.target_host, ...savedRuleKey(rule) });
    }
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
    ...(input.action === "ignore" ? { ignored } : {}),
    issues: collaboration.issues,
    queue: await ensureRepairQueueRows(env, access, reportId, report)
  });
}
