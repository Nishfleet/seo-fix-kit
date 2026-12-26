/** @description The agency's client list and each client's settings, score history and work log. */
import {
  AUDIT_TEMPLATES,
  accessChecklist,
  intakeAuditBody,
  WIDGET_AREAS,
  formatMoney,
  mergeWorkLog
} from "../../../shared/agency-kit.js";
import { implementationByHost } from "../../lib/agency-insights.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { hasAgencyWorkspace } from "../../lib/paid-features.js";
import { filterVisible } from "../../lib/team-sites.js";
import { resumeHostWork, stopHostWork } from "../../lib/site-lifecycle.js";
import { workspaceClientEmailFailures } from "../../lib/client-email-health.js";
import { cleanText, parseJson } from "../../lib/text.js";
import { body, parseJsonBody, text, z } from "../../lib/validation.js";
import { cleanTimeZone } from "../../../shared/client-locale.js";
import { isUiLanguage } from "../../../shared/ui-language.js";
import { realignSchedules, workspaceSettings } from "../../lib/workspace-settings.js";
import { nowIso, hostVariants, agencyAccess, hostParam, logWork, portalUrlFor, knownClientHost } from "./common.js";
import { endOrphanPortalSessions } from "./portal-users.js";
import { proposalOrigin } from "./proposals.js";

const ClientBody = body({
  name: text(120),
  archived: z.boolean().nullish(),
  language: z.string().max(8).nullish(),
  timeZone: z.string().max(64).nullish()
});
const NoteBody = body({ note: text(500) });

/** @param {Env} env @param {string} owner @returns {Promise<Set<unknown>>} */
async function prospectReportIds(env, owner) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT report_id FROM agency_prospects WHERE owner_email = ? AND report_id IS NOT NULL`
  )
    .bind(owner)
    .all();
  return new Set(rows.results.map((row) => row.report_id));
}

const HISTORY_WEEKS = 12;
const WEEK_MS = 7 * 86_400_000;

const HISTORY_POINTS = 24;

/** @param {{ weeks: { at: unknown, score: number }[] }} client @param {Record<string, unknown>} row an audit_reports row @param {number} nowMs */
function addWeeklyScore(client, row, nowMs) {
  if (row.served_error || row.score == null) return;
  const age = nowMs - Date.parse(/** @type {string} audit_reports.created_at is TEXT */ (row.created_at));
  if (!(age >= 0 && age < HISTORY_WEEKS * WEEK_MS) || client.weeks.length >= HISTORY_POINTS) return;
  client.weeks.push({ at: row.created_at, score: Number(row.score) });
}

/** @template T @param {T[]} points */
function weeklyHistory(points) {
  if (points.length < 2) return [];
  return [...points].reverse();
}

/** @param {Request} request @param {Env} env */
export async function listAgencyClients(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const owner = access.ownerEmail;
  if (!(await hasAgencyWorkspace(env, owner, access))) {
    return jsonNoStore({ ok: true, unlocked: false, clients: [], templates: AUDIT_TEMPLATES, areas: WIDGET_AREAS });
  }
  const [reports, saved, users, prospects, accessRows, intakeLinks, intake, implementation, workspace] =
    await Promise.all([
      env.WAITLIST_DB.prepare(
        `SELECT id, target_host, score, created_at, served_error, json_extract(summary_json, '$.home.toFix') AS to_fix,
        json_extract(summary_json, '$.home.changes.fixedCount') AS fixed_count FROM audit_reports WHERE owner_email = ?
        AND target_host IS NOT NULL ORDER BY created_at DESC LIMIT 2000`
      )
        .bind(owner)
        .all(),
      env.WAITLIST_DB.prepare(
        `SELECT host, name, archived_at, language, time_zone FROM agency_clients WHERE owner_email = ?`
      )
        .bind(owner)
        .all(),
      env.WAITLIST_DB.prepare(
        `SELECT id, host, email, last_login_at FROM client_portal_users WHERE owner_email = ? AND revoked_at IS NULL`
      )
        .bind(owner)
        .all(),
      prospectReportIds(env, owner),
      env.WAITLIST_DB.prepare(`SELECT host, item, status, updated_at FROM agency_client_access WHERE owner_email = ?`)
        .bind(owner)
        .all(),
      env.WAITLIST_DB.prepare(`SELECT id, host FROM agency_intake_links WHERE owner_email = ? AND revoked_at IS NULL`)
        .bind(owner)
        .all(),
      env.WAITLIST_DB.prepare(
        `SELECT id, host, answers_json, created_at FROM agency_intake_submissions WHERE owner_email = ? AND dismissed_at IS
        NULL ORDER BY created_at DESC LIMIT 100`
      )
        .bind(owner)
        .all(),
      implementationByHost(env, owner).catch(() => new Map()),
      workspaceSettings(env, owner)
    ]);
  const origin = await proposalOrigin(env, owner, new URL(request.url).origin);
  /** @param {unknown} id */
  const intakeUrl = (id) => (id ? `${origin}/intake/${id}` : "");
  const linkByHost = new Map(intakeLinks.results.map((row) => [row.host, row.id]));
  const submissions = intake.results.map((row) => ({
    id: row.id,
    host: /** @type {string} agency_intake_submissions.host is TEXT */ (row.host),
    createdAt: row.created_at,
    answers: parseJson(row.answers_json, {}),
    auditBody: intakeAuditBody(parseJson(row.answers_json, {}))
  }));
  const clients = new Map();
  const nowMs = Date.now();
  for (const row of reports.results) {
    const client = clients.get(row.target_host) || {
      host: row.target_host,
      name: "",
      archived: false,
      archivedAt: "",
      lastScore: row.served_error ? null : row.score,
      lastNotScored: Boolean(row.served_error),
      previousScore: null,
      weeks: [],
      lastReportId: row.id,
      lastAuditAt: row.created_at,
      toFix: row.served_error || row.to_fix == null ? null : Number(row.to_fix),
      fixedSinceLast: row.served_error || row.fixed_count == null ? null : Number(row.fixed_count),
      reports: 0,
      clientReports: 0,
      portalUsers: [],
      implementation: implementation.get(row.target_host) || null,
      access: [],
      intakeUrl: intakeUrl(linkByHost.get(row.target_host)),
      intake: [],
      language: "",
      timeZone: ""
    };
    if (client.reports > 0 && client.previousScore === null && !row.served_error) client.previousScore = row.score;
    addWeeklyScore(client, row, nowMs);
    client.reports += 1;
    if (!prospects.has(row.id)) client.clientReports += 1;
    clients.set(row.target_host, client);
  }
  for (const row of saved.results) {
    const client = clients.get(row.host);
    if (!client) continue;
    client.name = row.name || "";
    client.archived = Boolean(row.archived_at);
    client.archivedAt = row.archived_at || "";
    client.language = isUiLanguage(row.language) ? row.language : "";
    client.timeZone = cleanTimeZone(row.time_zone);
    client.clientReports = Math.max(client.clientReports, 1);
  }
  for (const row of users.results) {
    clients.get(row.host)?.portalUsers.push({ id: row.id, email: row.email, lastLoginAt: row.last_login_at || "" });
  }
  const list = filterVisible(
    access,
    [...clients.values()].filter((client) => client.clientReports > 0),
    (client) => client.host
  );
  const listed = new Map(list.flatMap((client) => hostVariants(client.host).map((host) => [host, client])));
  const held =
    /** @type {{ results: { target_host: string, pending_client_report_id: string, pending_client_since: string | null }[] }} rows of the SELECT below */ (
      await env.WAITLIST_DB.prepare(
        `SELECT target_host, pending_client_report_id, pending_client_since FROM audit_schedules WHERE owner_email = ?
      AND status = 'active' AND pending_client_report_id IS NOT NULL`
      )
        .bind(owner)
        .all()
        .catch(() => ({ results: [] }))
    );
  for (const client of list) {
    client.access = accessChecklist(accessRows.results.filter((row) => row.host === client.host));
    const hold = held.results.find((row) => hostVariants(client.host).includes(row.target_host));
    client.awaitingApproval = hold
      ? { reportId: hold.pending_client_report_id, since: hold.pending_client_since || "" }
      : null;
  }
  const newIntake = [];
  for (const submission of submissions) {
    const client = listed.get(submission.host);
    if (client) client.intake.push(submission);
    else newIntake.push(submission);
  }
  return jsonNoStore({
    ok: true,
    unlocked: true,
    portalUrl: await portalUrlFor(env, owner, new URL(request.url).origin),
    templates: AUDIT_TEMPLATES,
    areas: WIDGET_AREAS,
    intakeUrl: intakeUrl(linkByHost.get("")),
    newIntake: access.allowedHosts?.length ? [] : newIntake,
    workspace: { language: workspace.clientLanguage || "en", timeZone: workspace.timeZone || "UTC" },
    clientEmailFailures: await workspaceClientEmailFailures(env, owner),
    clients: list.map((client) => ({
      ...Object.fromEntries(
        Object.entries(client).filter(([key]) => !["clientReports", "previousScore", "weeks"].includes(key))
      ),
      scoreHistory: weeklyHistory(client.weeks),
      scoreChange:
        client.previousScore == null || client.lastScore == null ? null : client.lastScore - client.previousScore
    }))
  });
}

/** @param {Request} request @param {Env} env @param {{ host?: string }} params */
export async function updateAgencyClient(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const host = hostParam(params.host);
  if (!host || !(await knownClientHost(env, gate.owner, host))) return json({ error: "Client not found." }, 404);
  const parsed = await parseJsonBody(request, ClientBody);
  if (parsed.error) return json(parsed.error, 400);
  const now = nowIso();
  /** @type {{ name: string | null, archived_at: string | null, language: string | null, time_zone: string | null, stopped_json: string | null } | null} */
  const current = await env.WAITLIST_DB.prepare(
    `SELECT name, archived_at, language, time_zone, stopped_json FROM agency_clients WHERE owner_email = ? AND host = ?`
  )
    .bind(gate.owner, host)
    .first();
  const { language: languageInput, timeZone: zoneInput } = parsed.data;
  if (languageInput && !isUiLanguage(languageInput)) return json({ error: "Pick a supported language." }, 400);
  if (zoneInput && !cleanTimeZone(zoneInput)) return json({ error: "Pick a valid time zone." }, 400);
  const archive = parsed.data.archived;
  const archivedAt = archive === true ? current?.archived_at || now : archive === false ? null : current?.archived_at;
  const name = parsed.data.name || current?.name || "";
  const language = languageInput === undefined || languageInput === null ? current?.language : languageInput;
  const timeZone = zoneInput === undefined || zoneInput === null ? current?.time_zone : zoneInput;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_clients (owner_email, host, name, archived_at, language, time_zone, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, host) DO UPDATE SET name = excluded.name,
      archived_at = excluded.archived_at, language = excluded.language, time_zone = excluded.time_zone,
      updated_at = excluded.updated_at`
  )
    .bind(gate.owner, host, name || null, archivedAt || null, language || null, timeZone || null, now, now)
    .run();
  if ((timeZone || null) !== (current?.time_zone || null)) await realignSchedules(env, gate.owner, host);
  if (archive === true && !current?.archived_at) {
    const stopped = await stopHostWork(env, gate.owner, host, {
      now: /** @type {string} archive === true sets it to the old date or now */ (archivedAt),
      reason: "client archived"
    });
    await endOrphanPortalSessions(env, gate.owner, { host });
    await env.WAITLIST_DB.prepare(`UPDATE agency_clients SET stopped_json = ? WHERE owner_email = ? AND host = ?`)
      .bind(JSON.stringify(stopped), gate.owner, host)
      .run();
    await logWork(
      env,
      gate.owner,
      host,
      "archive",
      "Client archived. Scheduled audits, AI visibility, rank checks, autopilot and the agent desk paused, and portal access off."
    );
  }
  if (archive === false && current?.archived_at) {
    if (current.stopped_json) await resumeHostWork(env, gate.owner, current.stopped_json, { now });
    else {
      const [first, second] = hostVariants(host);
      await env.WAITLIST_DB.prepare(
        `UPDATE OR IGNORE audit_schedules SET status = 'active', paused_at = NULL, next_run_at = ?, updated_at = ? WHERE
          owner_email = ? AND target_host IN (?, ?) AND status = 'paused' AND paused_at = ?`
      )
        .bind(now, now, gate.owner, first, second, current.archived_at)
        .run();
    }
    await env.WAITLIST_DB.prepare(`UPDATE agency_clients SET stopped_json = NULL WHERE owner_email = ? AND host = ?`)
      .bind(gate.owner, host)
      .run();
    await logWork(env, gate.owner, host, "restore", "Client restored. Everything paused at archive is running again.");
  }
  return jsonNoStore({
    ok: true,
    host,
    name,
    archived: Boolean(archivedAt),
    archivedAt: archivedAt || "",
    language: language || "",
    timeZone: timeZone || ""
  });
}

/** @param {Request} request @param {Env} env @param {{ host?: string }} params */
export async function getAgencyWorkLog(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const host = hostParam(params.host);
  if (!host) return json({ error: "Client not found." }, 404);
  const [first, second] = hostVariants(host);
  const db = env.WAITLIST_DB;
  const [audits, fixes, shares, proposals, notes, decisions] = await Promise.all([
    db
      .prepare(
        `SELECT id, score, created_at, served_error FROM audit_reports WHERE owner_email = ? AND target_host = ? ORDER BY
          created_at DESC LIMIT 100`
      )
      .bind(gate.owner, host)
      .all(),
    db
      .prepare(
        `SELECT provider, changes_json, applied_at, rolled_back_at, verified_at FROM fix_applications WHERE owner_email =
          ? AND site_host IN (?, ?) ORDER BY created_at DESC LIMIT 100`
      )
      .bind(gate.owner, first, second)
      .all(),
    db
      .prepare(
        `SELECT s.client_name, s.created_at, s.last_viewed_at FROM report_share_links s JOIN audit_reports r ON r.id =
          s.report_id WHERE s.owner_email = ? AND r.target_host = ? ORDER BY s.created_at DESC LIMIT 50`
      )
      .bind(gate.owner, host)
      .all(),
    db
      .prepare(
        `SELECT title, price_cents, currency, created_at, first_viewed_at FROM agency_proposals WHERE owner_email = ? AND
          host = ? ORDER BY created_at DESC LIMIT 50`
      )
      .bind(gate.owner, host)
      .all(),
    db
      .prepare(
        `SELECT kind, note, created_at FROM agency_work_log WHERE owner_email = ? AND host = ? ORDER BY created_at DESC
          LIMIT 200`
      )
      .bind(gate.owner, host)
      .all(),
    db
      .prepare(
        `SELECT a.report_id, a.client_decision, a.client_decided_by, a.client_decided_at, a.client_note, q.title FROM
          repair_agent_actions a JOIN audit_reports r ON r.id = a.report_id JOIN repair_queue_items q ON q.id =
          a.queue_item_id WHERE a.owner_email = ? AND r.owner_email = ? AND r.target_host IN (?, ?) AND
          a.client_decided_at IS NOT NULL ORDER BY a.client_decided_at DESC LIMIT 100`
      )
      .bind(gate.owner, gate.owner, first, second)
      .all()
  ]);
  const entries = [];
  for (const row of audits.results) {
    entries.push({
      at: row.created_at,
      kind: "audit",
      text: row.served_error
        ? "Audit ran, not scored: the site showed an error page"
        : `Audit ran, score ${row.score ?? "–"}/100`,
      reportId: row.id
    });
  }
  for (const row of fixes.results) {
    const count = parseJson(row.changes_json, []).length || 1;
    const provider = cleanText(row.provider, 40);
    if (row.applied_at)
      entries.push({
        at: row.applied_at,
        kind: "fix",
        text: `Applied ${count} fix${count === 1 ? "" : "es"} on ${provider}`
      });
    if (row.verified_at) entries.push({ at: row.verified_at, kind: "fix", text: "A fresh audit confirmed the fixes" });
    if (row.rolled_back_at) entries.push({ at: row.rolled_back_at, kind: "fix", text: `Undid fixes on ${provider}` });
  }
  for (const row of shares.results) {
    entries.push({
      at: row.created_at,
      kind: "share",
      text: `Shared a report${row.client_name ? ` with ${row.client_name}` : ""}`
    });
    if (row.last_viewed_at)
      entries.push({ at: row.last_viewed_at, kind: "share", text: "Client opened the shared report" });
  }
  for (const row of proposals.results) {
    entries.push({
      at: row.created_at,
      kind: "proposal",
      text: `Sent proposal: ${row.title} (${formatMoney(row.price_cents, /** @type {string | undefined} agency_proposals.currency is TEXT */ (row.currency))})`
    });
    if (row.first_viewed_at)
      entries.push({ at: row.first_viewed_at, kind: "proposal", text: `Client opened ${row.title}` });
  }
  for (const row of notes.results) entries.push({ at: row.created_at, kind: row.kind, text: row.note });
  for (const row of decisions.results) {
    const note = row.client_note ? `: “${cleanText(row.client_note, 300)}”` : "";
    entries.push({
      at: row.client_decided_at,
      kind: "approval",
      text: `${row.client_decided_by} ${row.client_decision === "approved" ? "approved" : "rejected"} ${cleanText(row.title, 220)}${note}`,
      reportId: row.report_id
    });
  }
  return jsonNoStore({ ok: true, host, entries: mergeWorkLog(entries) });
}

/** @param {Request} request @param {Env} env @param {{ host?: string }} params */
export async function addAgencyWorkNote(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const host = hostParam(params.host);
  if (!host || !(await knownClientHost(env, gate.owner, host))) return json({ error: "Client not found." }, 404);
  const parsed = await parseJsonBody(request, NoteBody);
  if (parsed.error) return json(parsed.error, 400);
  if (!parsed.data.note) return json({ error: "Write a note first." }, 400);
  await logWork(env, gate.owner, host, "note", parsed.data.note);
  return getAgencyWorkLog(request, env, params);
}
