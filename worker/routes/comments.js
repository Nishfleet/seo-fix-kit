import { cleanCommentBody, mentionedEmails } from "../../shared/comments.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { deriveRepairQueueItems } from "../../shared/repair-queue.js";
import { ownerReportRow } from "../lib/report-data.js";
import { teamMentionMessage, sendTeamAlertEmail } from "../lib/team-emails.js";
import { parseJson } from "../lib/text.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { deliverApiWebhooks } from "../lib/webhooks.js";
import { deliverPushToUser } from "../lib/web-push.js";
import { memberHostsByEmail } from "../lib/team-sites.js";
import { canReachMember } from "../../shared/team-access.js";
import { workspaceSeats } from "../lib/team-seats.js";

/** @typedef {{ id: string, issue_id: string, author_email: string, author_kind: string, visibility: string, body: string, mentions_json: string, created_at: string }} CommentRow An issue_comments row */

const CommentBody = body({
  issueId: z.string().min(1).max(200),
  body: z.string().max(4000),
  visibility: z.enum(["team", "client"]).optional()
});

const MAX_COMMENTS_PER_REPORT = 1000;

/** @param {Request} request */
const reportIdOf = (request) => decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
/** @param {import("../lib/report-data.js").ReportAccess & { userEmail?: string }} access */
const actorOf = (access) => String(access.memberEmail || access.userEmail || access.ownerEmail).toLowerCase();

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host */
export async function workspacePeople(env, ownerEmail, host) {
  const [rows, hosts, seats] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT id, member_email, member_name AS name FROM team_members WHERE owner_email = ? AND status = 'active' AND
        (revoked_at IS NULL OR revoked_at = '') LIMIT 50`
    )
      .bind(ownerEmail)
      .all(),
    memberHostsByEmail(env, ownerEmail),
    workspaceSeats(env, ownerEmail)
  ]);
  return [
    { email: String(ownerEmail).toLowerCase(), name: "" },
    ...(rows.results || [])
      .filter((row) => seats.seated.has(String(row.id)) && canReachMember(hosts.get(row.member_email), host))
      .map((row) => ({ email: String(row.member_email).toLowerCase(), name: row.name || "" }))
  ];
}

/** @param {CommentRow} row */
export function commentResponse(row, actor = "") {
  return {
    id: row.id,
    issueId: row.issue_id,
    authorEmail: row.author_email,
    authorKind: row.author_kind,
    visibility: row.visibility,
    body: row.body,
    mentions: parseJson(row.mentions_json, []),
    createdAt: row.created_at,
    mine: Boolean(actor) && row.author_email === actor
  };
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} reportId */
export async function reportComments(env, ownerEmail, reportId, { clientOnly = false } = {}) {
  /** @type {D1Result<CommentRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM issue_comments WHERE owner_email = ? AND report_id = ? AND deleted_at IS NULL ${
      clientOnly ? "AND visibility = 'client'" : ""
    } ORDER BY created_at ASC LIMIT ?`
  )
    .bind(ownerEmail, reportId, MAX_COMMENTS_PER_REPORT)
    .all();
  return rows.results || [];
}

/** @param {string} issueId
 * @param {Parameters<typeof deriveRepairQueueItems>[0] & { findings?: { id?: string, title?: string }[] }} report */
export function issueTitle(report, issueId) {
  const finding = (report.findings || []).find(
    (/** @type {{ id?: string, title?: string }} */ item) => item?.id === issueId
  );
  if (finding?.title) return finding.title;
  return deriveRepairQueueItems(report, [], []).find((item) => item.issueId === issueId)?.title || "";
}

/** @param {Request} request
 * @param {Env} env */
export async function listComments(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdOf(request);
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const actor = actorOf(access);
  const [rows, people] = await Promise.all([
    reportComments(env, access.ownerEmail, reportId),
    workspacePeople(env, access.ownerEmail, row.target_host || row.url)
  ]);
  return jsonNoStore({
    ok: true,
    comments: rows.map((row) => commentResponse(row, actor)),
    people,
    canComment: access.teamRole !== "viewer",
    canManage: !access.teamRole || access.teamRole === "admin"
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function addComment(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, CommentBody);
  if (parsed.error) return json(parsed.error, 400);
  const reportId = reportIdOf(request);
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const report = parseJson(row.report_json, {});
  const issueId = parsed.data.issueId;
  const title = issueTitle(report, issueId);
  if (!title) return json({ error: "That problem isn't in this report." }, 400);
  const text = cleanCommentBody(parsed.data.body);
  if (!text) return json({ error: "Write a comment first." }, 400);
  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS total FROM issue_comments WHERE report_id = ? AND deleted_at IS NULL`
  )
    .bind(reportId)
    .first();
  if (Number(count?.total || 0) >= MAX_COMMENTS_PER_REPORT)
    return json({ error: "This report has reached its comment limit." }, 409);
  const actor = actorOf(access);
  const people = await workspacePeople(env, access.ownerEmail, row.target_host || row.url);
  const mentions = mentionedEmails(
    text,
    people.map((person) => person.email)
  ).filter((email) => email !== actor);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO issue_comments (id, owner_email, report_id, issue_id, author_email, author_kind, visibility, body,
      mentions_json, created_at) VALUES (?, ?, ?, ?, ?, 'team', ?, ?, ?, ?)`
  )
    .bind(
      id,
      access.ownerEmail,
      reportId,
      issueId,
      actor,
      parsed.data.visibility || "team",
      text,
      JSON.stringify(mentions),
      now
    )
    .run();
  const origin = String(env.SEOFIXKIT_APP_ORIGIN || new URL(request.url).origin).replace(/\/+$/, "");
  const link = `${origin}/beta/reports/${encodeURIComponent(reportId)}#repair`;
  for (const email of mentions) {
    await sendTeamAlertEmail(
      env,
      email,
      (t) => teamMentionMessage({ authorEmail: actor, issueTitle: title, body: text, link, t }),
      access.ownerEmail
    );
    await deliverPushToUser(env, email, "comment.mentioned", {
      title: `${actor} mentioned you`,
      body: `${title}: ${text}`,
      url: link,
      tag: `mention-${reportId}`.slice(0, 64)
    });
  }
  if (mentions.length) {
    await deliverApiWebhooks(env, access.ownerEmail, "comment.mentioned", {
      comment: { author: actor, mentioned: mentions, issue_title: title, body: text.slice(0, 280), url: link },
      report_id: reportId,
      url: report.url
    }).catch((error) => console.error("Mention alert failed", error?.message || error));
  }
  const rows = await reportComments(env, access.ownerEmail, reportId);
  return jsonNoStore({
    ok: true,
    comment: commentResponse(
      {
        id,
        issue_id: issueId,
        author_email: actor,
        author_kind: "team",
        visibility: parsed.data.visibility || "team",
        body: text,
        mentions_json: JSON.stringify(mentions),
        created_at: now
      },
      actor
    ),
    comments: rows.map((item) => commentResponse(item, actor)),
    mentioned: mentions
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function deleteComment(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdOf(request);
  const commentId = decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");
  if (!(await ownerReportRow(env, reportId, access))) return json({ error: "Report not found." }, 404);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM issue_comments WHERE id = ? AND report_id = ? AND owner_email = ? AND deleted_at IS NULL`
  )
    .bind(commentId, reportId, access.ownerEmail)
    .first();
  if (!row) return json({ error: "That comment is already gone." }, 404);
  const actor = actorOf(access);
  const manager = !access.teamRole || access.teamRole === "admin";
  if (row.author_email !== actor && !manager)
    return json({ error: "Only the author, the owner or an admin can delete a comment." }, 403);
  await env.WAITLIST_DB.prepare(`UPDATE issue_comments SET deleted_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), commentId)
    .run();
  const rows = await reportComments(env, access.ownerEmail, reportId);
  return jsonNoStore({ ok: true, comments: rows.map((item) => commentResponse(item, actor)) });
}
