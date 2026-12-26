import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { teamAssignedMessage, sendTeamAlertEmail } from "../../lib/team-emails.js";
import { workspaceToday } from "../../lib/workspace-settings.js";
import { deliverPushToUser } from "../../lib/web-push.js";
import { cleanDueOn } from "../../../shared/team-access.js";
import { repairQueueFindings } from "../../../shared/repair-queue.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { workspaceSeats } from "../../lib/team-seats.js";
import { ownerReportRow, reportJsonForRow } from "../../lib/report-data.js";
import { cleanText, normalizeEmail, parseJson } from "../../lib/text.js";
import { body, flag, parseJsonBody, text, z } from "../../lib/validation.js";
import { ignoreRuleFor } from "../../../shared/ignored-issues.js";
import { deleteIgnoreRule, saveIgnoreRule } from "../../lib/ignored-issues.js";
import { contentPolicyFor, saveContentPolicy } from "../../lib/content-policy.js";
import { contentPolicyText, parseContentPolicy } from "../../../shared/content-policy.js";
import { teamMembersForOwner, membersForHost } from "./team.js";
import { reportIdFromSuffixPath } from "./saved-report.js";

/** @typedef {Awaited<ReturnType<typeof betaAccessStatus>>} BetaAccess The signed-in access betaAccessStatus returns, once ok */
/** @typedef {{ id: string, report_id: string, owner_email: string, issue_id: string, assignee_email: string | null, status: string, note: string | null, due_on: string | null, created_at: string, updated_at: string, updated_by_email: string }} CollaborationRow An issue_collaboration row */
/** @typedef {{ id?: string, title?: string, severity?: string, pageLabel?: string, pageUrl?: string, evidence?: string, fix?: string }} CollaborationIssue A finding the Repair board lists */
/** @typedef {{ url?: string, findings?: { id?: string, title?: string, severity?: string }[] }} SavedReport The parts of a saved report_json this file reads */

const CollaborationItemBody = body({
  issueId: text(160),
  issue_id: text(160),
  assigneeEmail: z.string().nullish(),
  assignee_email: z.string().nullish(),
  status: text(40),
  note: text(1200),
  dueOn: z.string().max(40).nullish(),
  due_on: z.string().max(40).nullish()
});

const CollaborationBody = body({
  items: z
    .array(CollaborationItemBody, { error: "Send collaboration items as a JSON array." })
    .nullish()
    .transform((items) => items || [])
});

const IgnoreIssueBody = body({
  findingId: text(160),
  everyPage: flag(),
  note: text(300),
  pattern: text(300),
  pageUrl: text(2000)
});

const ContentPolicyBody = body({
  rules: z
    .string()
    .max(12000)
    .nullish()
    .transform((value) => value || "")
});

/** @param {Request} request @param {Env} env */
export async function getReportCollaboration(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const url = new URL(request.url);
  const reportId = reportIdFromSuffixPath(url.pathname, "/collaboration");
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const report = parseJson(row.report_json, {});
  return jsonNoStore(await reportCollaborationResponse(env, access, reportId, report));
}

/** @param {Request} request @param {Env} env */
export async function saveReportCollaboration(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, CollaborationBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const url = new URL(request.url);
  const reportId = reportIdFromSuffixPath(url.pathname, "/collaboration");
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const report = parseJson(row.report_json, {});
  const result = await saveIssueCollaborations(env, access, reportId, report, body.items);
  if (!result.ok) return jsonNoStore({ error: result.error }, 400);
  return jsonNoStore(await reportCollaborationResponse(env, access, reportId, report));
}

/** @param {Request} request @param {Env} env */
export async function changeIgnoredIssue(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, IgnoreIssueBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const input = parsed.data;
  const reportId = reportIdFromSuffixPath(new URL(request.url).pathname, "/ignored-issues");
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return json({ error: "Report not found." }, 404);
  const ownerEmail = row.owner_email || access.ownerEmail;
  if (request.method === "DELETE") {
    const removed = await deleteIgnoreRule(env, {
      ownerEmail,
      targetHost: row.target_host,
      pattern: input.pattern,
      pageUrl: input.pageUrl
    });
    return jsonNoStore({ ok: true, removed });
  }
  const report = parseJson(await reportJsonForRow(env, row), {});
  const finding = (report.findings || []).find(
    (/** @type {{ id?: string, severity?: string }} */ item) => item?.id === input.findingId && item.severity !== "good"
  );
  if (!finding) return jsonNoStore({ error: "That problem is no longer in this report. Refresh the report." }, 400);
  const rule = ignoreRuleFor(finding, { everyPage: input.everyPage, note: input.note });
  await saveIgnoreRule(env, { ownerEmail, targetHost: row.target_host, rule, byEmail: access.ownerEmail });
  return jsonNoStore({ ok: true, rule });
}

/** @param {Request} request @param {Env} env */
export async function contentPolicy(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromSuffixPath(new URL(request.url).pathname, "/content-policy");
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return json({ error: "Report not found." }, 404);
  const ownerEmail = row.owner_email || access.ownerEmail;
  if (request.method === "GET") {
    const rules = await contentPolicyFor(env, ownerEmail, row.target_host);
    return jsonNoStore({ ok: true, host: row.target_host, rules });
  }
  const parsed = await parseJsonBody(request, ContentPolicyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const policy = parseContentPolicy(parsed.data.rules || "");
  if (!policy.ok) return jsonNoStore({ error: policy.error }, 400);
  const rules = contentPolicyText(policy.rules);
  await saveContentPolicy(env, {
    ownerEmail,
    targetHost: row.target_host,
    rulesText: rules,
    byEmail: access.ownerEmail
  });
  return jsonNoStore({ ok: true, host: row.target_host, rules, count: policy.rules.length });
}

/** @param {Env} env @param {BetaAccess} access @param {string} reportId @param {SavedReport} report */
export async function reportCollaborationResponse(env, access, reportId, report) {
  const [members, saved, today, seats] = await Promise.all([
    teamMembersForOwner(env, access.ownerEmail),
    /** @type {Promise<D1Result<CollaborationRow>>} */ (
      env.WAITLIST_DB.prepare(`SELECT * FROM issue_collaboration WHERE report_id = ? AND owner_email = ?`)
        .bind(reportId, access.ownerEmail)
        .all()
    ),
    workspaceToday(env, access.ownerEmail),
    workspaceSeats(env, access.ownerEmail, access)
  ]);
  /** @type {Map<string | undefined, CollaborationRow>} */
  const savedByIssue = new Map(saved.results.map((item) => [item.issue_id, item]));
  return {
    ok: true,
    members: membersForHost(members, report.url, seats.seated),
    viewerEmail: access.userEmail || access.ownerEmail,
    today,
    issues: reportIssuesForCollaboration(report).map((/** @type {CollaborationIssue} */ finding) =>
      issueCollaborationResponse(finding, savedByIssue.get(finding.id))
    ),
    updatedAt: new Date().toISOString()
  };
}

/** @param {CollaborationIssue} [finding] @param {Partial<CollaborationRow> | null} [row] */
export const issueCollaborationResponse = (finding = {}, row = {}) => ({
  issueId: finding.id || "",
  title: finding.title || "",
  severity: finding.severity || "notice",
  pageLabel: finding.pageLabel || "",
  pageUrl: finding.pageUrl || "",
  proof: finding.evidence || "",
  fix: finding.fix || "",
  status: row?.status || "open",
  assigneeEmail: row?.assignee_email || "",
  dueOn: row?.due_on || "",
  note: row?.note || "",
  updatedAt: row?.updated_at || "",
  updatedByEmail: row?.updated_by_email || ""
});

/** @param {Env} env @param {BetaAccess} access @param {string} reportId @param {SavedReport} report
 * @param {{ issueId?: string | null, issue_id?: string | null, assigneeEmail?: string | null, assignee_email?: string | null, status?: string | null, note?: string | null, dueOn?: string | null, due_on?: string | null }[]} [items]
 * @returns {Promise<{ ok: false, error: string, notified?: undefined } | { ok: true, notified: string[], error?: undefined }>} */

export async function saveIssueCollaborations(env, access, reportId, report, items = []) {
  if (!Array.isArray(items)) return { ok: false, error: "Send collaboration items as a JSON array." };
  const issues = reportIssuesForCollaboration(report);
  const issueIds = new Set(issues.map((/** @type {CollaborationIssue} */ issue) => issue.id));
  const [allMembers, seats] = await Promise.all([
    teamMembersForOwner(env, access.ownerEmail),
    workspaceSeats(env, access.ownerEmail, access)
  ]);
  const members = membersForHost(allMembers, report.url, seats.seated);
  const assignees = new Set(members.map((member) => member.email));
  const now = new Date().toISOString();
  const actor = access.userEmail || access.ownerEmail;
  /** @type {Map<string, (CollaborationIssue & { dueOn?: string })[]>} */
  const newlyAssigned = new Map();

  for (const item of items.slice(0, 50)) {
    const issueId = cleanText(item?.issueId || item?.issue_id || "", 160);
    if (!issueIds.has(issueId))
      return { ok: false, error: "That problem is no longer in this report. Refresh the report." };
    const assigneeEmail = normalizeEmail(item?.assigneeEmail || item?.assignee_email || "");
    if (assigneeEmail && !assignees.has(assigneeEmail)) {
      return { ok: false, error: "Pick a teammate who has joined and can see this site." };
    }
    /** @type {{ id: string, created_at: string, assignee_email: string | null, due_on: string | null } | null} */
    const existing = await env.WAITLIST_DB.prepare(
      `SELECT id, created_at, assignee_email, due_on FROM issue_collaboration WHERE report_id = ? AND issue_id = ?
        LIMIT 1`
    )
      .bind(reportId, issueId)
      .first();
    const dueInput = item?.dueOn ?? item?.due_on;
    const due = cleanDueOn(dueInput, { keep: existing?.due_on || "" });
    if (!due.ok) return { ok: false, error: /** @type {string} cleanDueOn's refusals carry an error */ (due.error) };
    /** @type {CollaborationIssue | undefined} */
    const issue = issues.find((/** @type {CollaborationIssue} */ candidate) => candidate.id === issueId);
    const row = {
      id: existing?.id || crypto.randomUUID(),
      report_id: reportId,
      owner_email: access.ownerEmail,
      issue_id: issueId,
      assignee_email: assigneeEmail,
      status: cleanIssueStatus(item?.status),
      note: cleanText(item?.note || "", 1200),
      due_on: dueInput === undefined || dueInput === null ? existing?.due_on || "" : due.dueOn,
      created_at: existing?.created_at || now,
      updated_at: now,
      updated_by_email: actor
    };
    if (assigneeEmail && assigneeEmail !== actor && assigneeEmail !== (existing?.assignee_email || "")) {
      newlyAssigned.set(assigneeEmail, [...(newlyAssigned.get(assigneeEmail) || []), { ...issue, dueOn: row.due_on }]);
    }
    await env.WAITLIST_DB.prepare(
      `INSERT INTO issue_collaboration (id, report_id, owner_email, issue_id, assignee_email, status, note, created_at,
        updated_at, updated_by_email, due_on, issue_title, page_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON
        CONFLICT(report_id, issue_id) DO UPDATE SET assignee_email = excluded.assignee_email, status = excluded.status,
        note = excluded.note, updated_at = excluded.updated_at, updated_by_email = excluded.updated_by_email, due_on =
        excluded.due_on, issue_title = excluded.issue_title, page_label = excluded.page_label`
    )
      .bind(
        row.id,
        row.report_id,
        row.owner_email,
        row.issue_id,
        row.assignee_email || null,
        row.status,
        row.note || null,
        row.created_at,
        row.updated_at,
        row.updated_by_email,
        row.due_on || null,
        cleanText(issue?.title || "", 300) || null,
        cleanText(issue?.pageLabel || "", 300) || null
      )
      .run();
  }
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  for (const [assignee, assigned] of newlyAssigned) {
    await sendTeamAlertEmail(
      env,
      assignee,
      (/** @type {(text: string) => string} */ t) =>
        teamAssignedMessage(
          /** @type {Parameters<typeof teamAssignedMessage>[0]} team-emails.js infers never[] from its [] default */ ({
            assignerEmail: actor,
            items: assigned,
            reportId,
            appOrigin,
            t
          })
        ),
      access.ownerEmail
    );
    await deliverPushToUser(env, assignee, "issue.assigned", {
      title:
        assigned.length === 1 ? `Assigned to you: ${assigned[0].title}` : `${assigned.length} problems assigned to you`,
      body: `${actor} assigned ${assigned.length === 1 ? "this problem" : "these problems"} to you.`,
      url: `${appOrigin}/beta/reports/${encodeURIComponent(reportId)}#repair`,
      tag: `assigned-${reportId}`.slice(0, 64)
    });
  }
  return { ok: true, notified: [...newlyAssigned.keys()] };
}

/** @param {SavedReport} [report] @returns {CollaborationIssue[]} */
export const reportIssuesForCollaboration = (report = {}) => repairQueueFindings(report);

/** @param {unknown} value */
export function cleanIssueStatus(value) {
  const status = String(value || "")
    .trim()
    .toLowerCase();
  return ["open", "in_progress", "fixed", "ignored"].includes(status) ? status : "open";
}
