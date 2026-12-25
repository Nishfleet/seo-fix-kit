import { stringifySetCookie } from "cookie";
import {
  AUDIT_TEMPLATES,
  accessChecklist,
  intakeAuditBody,
  PROPOSAL_BILLING,
  PROPOSAL_CURRENCIES,
  SUMMARY_SCHEMA,
  WIDGET_AREAS,
  cleanSummary,
  formatMoney,
  mergeWorkLog,
  parseProspectList,
  portalFixesHtml,
  portalHomeHtml,
  portalLoginHtml,
  portalMessageHtml,
  proposalHtml,
  proposalItems,
  prospectNeed,
  rankProspects,
  sentProposalScope,
  summaryFacts,
  summaryPrompt
} from "../../shared/agency-kit.js";
import { cleanCommentBody, portalDiscussionHtml, withPortalDiscussion } from "../../shared/comments.js";
import { distinctFixes } from "../../shared/fix-patterns.js";
import { proposalScore } from "../../shared/proposal-scope.js";
import { PROPOSAL_ANSWERS, cleanNextStepOn, followUpDue } from "../../shared/proposal-follow-up.js";
import { emailButton, emailFootnote, emailHeading, emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { REPORT_LANGUAGES } from "../../shared/report-language.js";
import { buildWhiteLabelReportHtml } from "../../shared/white-label-report.js";
import { shortClientDate } from "../../shared/client-look-blocks.js";
import { resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { implementationByHost, reportInsights } from "../lib/agency-insights.js";
import { aiTrafficForReport } from "../lib/ai-traffic.js";
import { clientEmailBrand, clientEmailSender } from "../lib/agency-sender.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { sendWorkerEmail, sendWorkerEmailWithRetry } from "../lib/email.js";
import { deliverApiWebhooks } from "../lib/webhooks.js";
import { scheduleRepairActionWebhook, updateRepairActionRecord } from "../lib/repair-agent-actions.js";
import { cookieValue, json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { agencyWorkspaceLockedResponse, hasAgencyWorkspace } from "../lib/paid-features.js";
import { hasFullReportAccess } from "../lib/plan-access.js";
import { filterVisible } from "../lib/team-sites.js";
import { resumeHostWork, stopHostWork } from "../lib/site-lifecycle.js";
import { publishedClientSummary, SUMMARY_ITEMS } from "../lib/client-summary.js";
import { clientEmailState, clientScheduleFor, sendReportToClients } from "../lib/client-send.js";
import { suppressedClientEmails } from "../lib/client-reports.js";
import { RECIPIENT_SUPPRESSED, emailErrorCode } from "../lib/email-guard.js";
import { logServerError } from "../lib/server-errors.js";
import { workspaceClientEmailFailures } from "../lib/client-email-health.js";
import { ownerReportRow, reportJsonForRow, saveAuditReportWithContext } from "../lib/report-data.js";
import { applyIgnoredIssues } from "../../shared/ignored-issues.js";
import { ignoreRulesFor } from "../lib/ignored-issues.js";
import {
  checkQuotaSet,
  constantTimeEqual,
  hmacSha256Hex,
  randomToken,
  sha256Hex,
  requestNetworkHash
} from "../lib/security.js";
import { cleanText, dayWindow, hourWindow, normalizeEmail, parseJson, randomHex, workerAppHost } from "../lib/text.js";
import { body, email, number, parseJsonBody, text, z } from "../lib/validation.js";
import { auditUrl } from "./audits.js";
import { commentResponse, reportComments } from "./comments.js";
import { clientCommentMessage, sendTeamEmail } from "../lib/team-emails.js";
import { auditWhenBrowserFrees, friendlyCheckError } from "./public-check.js";
import {
  cleanTimeZone,
  clientLayoutText,
  clientText,
  clientTranslator,
  requestLanguage
} from "../../shared/client-locale.js";
import { isUiLanguage } from "../../shared/ui-language.js";
import { clientLocaleFor, realignSchedules, workspaceSettings } from "../lib/workspace-settings.js";
import { translatorConfigured } from "./report-translation.js";
import { meteredAiFetch } from "../lib/spend-budget.js";
import { clientReportHostAccess, reportBrandingForOwner, reportDomainForHost } from "./shares.js";
import { aiPausedResponse, isAiBudgetError } from "../lib/ai-spend-guard.js";
import { isRealView } from "../lib/real-view.js";

const HOST = /^[a-z0-9.-]{1,253}$/;
const PORTAL_ID = /^[a-f0-9]{16}$/;
const PROPOSAL_ID = /^[a-f0-9]{24}$/;
const PORTAL_COOKIE = "sfk_portal";
const LOGIN_MINUTES = 15;
const SESSION_DAYS = 30;
const SUMMARIES_PER_DAY = 40;
const PROSPECTS_PER_DAY = 300;
const PROSPECT_STALE_MINUTES = 10;
const PROSPECT_GIVE_UP_MINUTES = 60;
const PROSPECT_TIMEOUT_ERROR = "This check timed out. Add the site again to retry it.";
const SUMMARY_TIMEOUT_MS = 90_000;

const ClientBody = body({
  name: text(120),
  archived: z.boolean().nullish(),
  language: z.string().max(8).nullish(),
  timeZone: z.string().max(64).nullish()
});
const NoteBody = body({ note: text(500) });
const PortalUserBody = body({ email: email() });
const ProspectBody = body({ list: z.string().max(200_000).nullish() });
const SummaryBody = body({ language: text(4) });
const ProposalBody = body({
  title: text(120),
  clientName: text(120),
  items: z.array(z.string().max(300)).max(60).nullish(),
  price: number(),
  currency: text(3),
  billing: text(8),
  bookingUrl: text(500),
  note: text(800),
  nextStep: text(160),
  nextStepOn: text(10)
});
const ProposalAnswerBody = body({ answer: text(3) });
const WidgetSettingsBody = body({ areas: z.array(z.string().max(40)).max(20).nullish() });

const nowIso = () => new Date().toISOString();
const hostVariants = (host) => [host, host.startsWith("www.") ? host.slice(4) : `www.${host}`];
const summaryLanguages = () => ({ en: "English", ...REPORT_LANGUAGES });

export async function agencyAccess(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!(await hasAgencyWorkspace(env, access.ownerEmail, access))) return { response: agencyWorkspaceLockedResponse() };
  return { access, owner: access.ownerEmail };
}

export function hostParam(value) {
  const host = String(decodeURIComponent(value || ""))
    .trim()
    .toLowerCase();
  return HOST.test(host) && host.includes(".") ? host : "";
}

export async function logWork(env, owner, host, kind, note) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_work_log (owner_email, host, kind, note, created_at) VALUES (?, ?, ?, ?, ?)`
  )
    .bind(owner, host, kind, cleanText(note, 500), nowIso())
    .run();
}

async function portalIdFor(env, owner) {
  const row = await env.WAITLIST_DB.prepare(`SELECT id FROM agency_portals WHERE owner_email = ?`).bind(owner).first();
  if (row?.id) return row.id;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_portals (owner_email, id, created_at) VALUES (?, ?, ?) ON CONFLICT(owner_email) DO NOTHING`
  )
    .bind(owner, randomHex(8), nowIso())
    .run();
  return (await env.WAITLIST_DB.prepare(`SELECT id FROM agency_portals WHERE owner_email = ?`).bind(owner).first())?.id;
}

async function portalUrlFor(env, owner, origin) {
  const domain = await env.WAITLIST_DB.prepare(
    `SELECT domain FROM report_domains WHERE owner_email = ? AND status = 'verified' AND revoked_at IS NULL ORDER BY
      verified_at DESC LIMIT 1`
  )
    .bind(owner)
    .first();
  if (domain?.domain) return `https://${domain.domain}/portal`;
  return `${origin}/portal/${await portalIdFor(env, owner)}`;
}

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

function addWeeklyScore(client, row, nowMs) {
  if (row.served_error || row.score == null) return;
  const age = nowMs - Date.parse(row.created_at);
  if (!(age >= 0 && age < HISTORY_WEEKS * WEEK_MS) || client.weeks.length >= HISTORY_POINTS) return;
  client.weeks.push({ at: row.created_at, score: Number(row.score) });
}

function weeklyHistory(points) {
  if (points.length < 2) return [];
  return [...points].reverse();
}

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
  const intakeUrl = (id) => (id ? `${origin}/intake/${id}` : "");
  const linkByHost = new Map(intakeLinks.results.map((row) => [row.host, row.id]));
  const submissions = intake.results.map((row) => ({
    id: row.id,
    host: row.host,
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
  const held = await env.WAITLIST_DB.prepare(
    `SELECT target_host, pending_client_report_id, pending_client_since FROM audit_schedules WHERE owner_email = ?
      AND status = 'active' AND pending_client_report_id IS NOT NULL`
  )
    .bind(owner)
    .all()
    .catch(() => ({ results: [] }));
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

export async function knownClientHost(env, owner, host) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS found FROM audit_reports WHERE owner_email = ? AND target_host = ? LIMIT 1`
  )
    .bind(owner, host)
    .first();
  return Boolean(row);
}

export async function updateAgencyClient(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const host = hostParam(params.host);
  if (!host || !(await knownClientHost(env, gate.owner, host))) return json({ error: "Client not found." }, 404);
  const parsed = await parseJsonBody(request, ClientBody);
  if (parsed.error) return json(parsed.error, 400);
  const now = nowIso();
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
    const stopped = await stopHostWork(env, gate.owner, host, { now: archivedAt, reason: "client archived" });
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
      text: `Sent proposal: ${row.title} (${formatMoney(row.price_cents, row.currency)})`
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

export async function addPortalUser(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const host = hostParam(params.host);
  if (!host || !(await knownClientHost(env, gate.owner, host))) return json({ error: "Client not found." }, 404);
  const parsed = await parseJsonBody(request, PortalUserBody);
  if (parsed.error) return json(parsed.error, 400);
  const userEmail = normalizeEmail(parsed.data.email);
  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS n FROM client_portal_users WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(gate.owner)
    .first();
  if (Number(count?.n || 0) >= 500) return json({ error: "You have reached 500 portal logins." }, 429);
  const id = crypto.randomUUID();
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO client_portal_users (id, owner_email, host, email, created_at) VALUES (?, ?, ?, ?, ?)`
  )
    .bind(id, gate.owner, host, userEmail, nowIso())
    .run();
  const portalUrl = await portalUrlFor(env, gate.owner, new URL(request.url).origin);
  let invited = null;
  let restored = false;
  if (Number(inserted?.meta?.changes || 0) > 0) {
    await logWork(env, gate.owner, host, "portal", `Gave ${userEmail} a portal login`);
    restored = await removedRecently(env, gate.owner, host, userEmail, id);
    if (!restored) invited = await sendPortalInvite(env, { owner: gate.owner, host, userEmail, portalUrl });
  }
  return jsonNoStore({
    ok: true,
    portalUrl,
    ...(invited === null ? {} : { invited }),
    ...(restored ? { restored } : {})
  });
}

export const PORTAL_INVITES_PER_DAY = 50;
export const PORTAL_INVITES_PER_ADDRESS_PER_DAY = 3;

/** @description Whether this login was removed less than a day ago, so adding it back gives the access back without
 * a second invite email.
 */
async function removedRecently(env, owner, host, userEmail, newId) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS found FROM client_portal_users WHERE owner_email = ? AND host = ? AND email = ? AND id != ?
      AND revoked_at IS NOT NULL AND revoked_at > ? LIMIT 1`
  )
    .bind(owner, host, userEmail, newId, new Date(Date.now() - 86_400_000).toISOString())
    .first();
  return Boolean(row?.found);
}

/** @description Daily caps on portal invite emails, so one workspace can't spend the sending quota that sign-in links
 * and receipts share, or mail one person over and over.
 */
async function portalInviteQuota(env, owner, userEmail) {
  const day = dayWindow(new Date());
  const ownerHash = await sha256Hex(owner);
  return checkQuotaSet(env, [
    {
      bucket: `portal-invite:${day.key}:${ownerHash}`,
      limit: PORTAL_INVITES_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Too many portal invites today."
    },
    {
      bucket: `portal-invite:${day.key}:${ownerHash}:${await sha256Hex(userEmail)}`,
      limit: PORTAL_INVITES_PER_ADDRESS_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Too many portal invites to this address today."
    }
  ]);
}

/** @description Emails a new portal login its invite. Returns false, with nothing sent, when email is off, the client
 * asked to stop getting this agency's email, or a daily cap is reached; the agency then shares the portal link itself.
 */
async function sendPortalInvite(env, { owner, host, userEmail, portalUrl }) {
  if (!env.EMAIL) return false;
  if ((await suppressedClientEmails(env, owner, [userEmail])).size) return false;
  if (!(await portalInviteQuota(env, owner, userEmail)).ok) return false;
  const [branding, locale] = await Promise.all([reportBrandingForOwner(env, owner), clientLocaleFor(env, owner, host)]);
  const t = (key, vars) => clientText(locale.language, key, vars);
  const sender = await clientEmailSender(env, owner, branding.agencyName);
  const agency = sender.brandName || branding.agencyName;
  const bodyLine = t("inviteBody", { agency, host });
  const bodyHtml = escapeHtml(t("inviteBody", { agency: "{agency}", host: "{host}" }))
    .replace("{agency}", escapeHtml(agency))
    .replace("{host}", `<strong>${escapeHtml(host)}</strong>`);
  const signInHtml = escapeHtml(t("inviteSignIn", { email: "{email}" })).replace(
    "{email}",
    () => `<strong>${escapeHtml(userEmail)}</strong>`
  );
  return sendWorkerEmailWithRetry(env, {
    sender,
    brand: clientEmailBrand(branding, sender),
    to: userEmail,
    language: locale.language,
    subject: t("inviteSubject", { agency }),
    preheader: t("invitePreheader", { host }),
    tag: "client-portal-invite",
    owner,
    text: `${bodyLine}\n\n${t("inviteSignIn", { email: userEmail })}\n${portalUrl}`,
    html: `${emailHeading(t("inviteSubject", { agency }))}${emailText(bodyHtml, { html: true })}${emailButton(portalUrl, t("inviteCta"), clientLayoutText(t), { accent: branding.brandColor || "" })}${emailText(signInHtml, { html: true, size: 14, tone: "muted" })}`
  }).then(
    () => true,
    async (error) => {
      await clientEmailFailed(env, "client-portal-invite", error);
      return false;
    }
  );
}

/** @description Keeps a lasting record of a client email that didn't go out, beyond the send log, so it shows in the
 * server errors and their alert. An address that bounced or complained before is expected, so it isn't one.
 */
async function clientEmailFailed(env, tag, error) {
  if (emailErrorCode(error) === RECIPIENT_SUPPRESSED) return;
  await logServerError(env, `client-email:${tag}`, error);
}

/** @description Sign a client out of the portal once they have no active, unarchived client left with this agency, so an old 30-day session does not come back to life when the address is added again or the client is restored. Pass `email` for one login, or `host` for every login on that client. */
export async function endOrphanPortalSessions(env, owner, { email = "", host = "" } = {}) {
  const scope = email
    ? { sql: `email = ?`, values: [email] }
    : {
        sql: `email IN (SELECT email FROM client_portal_users WHERE owner_email = ? AND host = ?)`,
        values: [owner, host]
      };
  await env.WAITLIST_DB.prepare(
    `DELETE FROM client_portal_tokens WHERE owner_email = ? AND kind = 'session' AND ${scope.sql} AND NOT EXISTS (SELECT
      1 FROM client_portal_users u LEFT JOIN agency_clients c ON c.owner_email = u.owner_email AND c.host = u.host WHERE
      u.owner_email = client_portal_tokens.owner_email AND u.email = client_portal_tokens.email AND u.revoked_at IS NULL
      AND c.archived_at IS NULL)`
  )
    .bind(owner, ...scope.values)
    .run();
}

export async function removePortalUser(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const id = String(params.id || "");
  const user = await env.WAITLIST_DB.prepare(`SELECT email FROM client_portal_users WHERE id = ? AND owner_email = ?`)
    .bind(id, gate.owner)
    .first();
  await env.WAITLIST_DB.prepare(
    `UPDATE client_portal_users SET revoked_at = ? WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(nowIso(), id, gate.owner)
    .run();
  if (user?.email) await endOrphanPortalSessions(env, gate.owner, { email: user.email });
  return jsonNoStore({ ok: true });
}

function prospectView(row) {
  return {
    id: row.id,
    url: row.url,
    host: row.host,
    status: row.status,
    score: row.score,
    critical: row.critical,
    warnings: row.warnings,
    notices: row.notices,
    need: row.need,
    top: parseJson(row.top_json, []),
    reportId: row.report_id || "",
    error: row.error || ""
  };
}

async function latestBatch(env, owner) {
  const latest = await env.WAITLIST_DB.prepare(
    `SELECT batch_id FROM agency_prospects WHERE owner_email = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(owner)
    .first();
  if (!latest?.batch_id) return { batchId: "", prospects: [] };
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_prospects WHERE owner_email = ? AND batch_id = ? LIMIT 200`
  )
    .bind(owner, latest.batch_id)
    .all();
  return { batchId: latest.batch_id, prospects: rankProspects(rows.results.map(prospectView)) };
}

export async function listProspects(request, env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  return jsonNoStore({ ok: true, ...(await latestBatch(env, gate.owner)) });
}

export function startProspectsHandler({ process = processProspect } = {}) {
  return async (request, env, _params, origin, ctx) => {
    const gate = await agencyAccess(request, env);
    if (gate.response) return gate.response;
    const parsed = await parseJsonBody(request, ProspectBody);
    if (parsed.error) return json(parsed.error, 400);
    const { urls, skipped, extra } = parseProspectList(parsed.data.list || "");
    if (!urls.length) return json({ error: "Paste or upload a list of websites, one per line." }, 400);
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const used = await env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS n FROM agency_prospects WHERE owner_email = ? AND created_at > ? AND NOT (status = 'failed'
        AND error = ?)`
    )
      .bind(gate.owner, since, PROSPECT_TIMEOUT_ERROR)
      .first();
    const room = PROSPECTS_PER_DAY - Number(used?.n || 0);
    if (room <= 0)
      return json({ error: `You can check ${PROSPECTS_PER_DAY} prospects a day. Try again tomorrow.` }, 429);
    const batchId = crypto.randomUUID();
    const now = nowIso();
    const picked = urls.slice(0, room);
    const ids = picked.map(() => crypto.randomUUID());
    await env.WAITLIST_DB.batch(
      picked.map((item, index) =>
        env.WAITLIST_DB.prepare(
          `INSERT INTO agency_prospects (id, owner_email, batch_id, url, host, status, created_at, updated_at) VALUES (?,
            ?, ?, ?, ?, 'queued', ?, ?)`
        ).bind(ids[index], gate.owner, batchId, item.url, item.host, now, now)
      )
    );
    if (env.AUDIT_QUEUE?.sendBatch) {
      await env.AUDIT_QUEUE.sendBatch(ids.map((id) => ({ body: { kind: "prospect", id, appOrigin: origin } })));
    } else {
      const running = (async () => {
        for (const id of ids) await process(env, id, { appOrigin: origin }).catch(() => {});
      })();
      if (ctx?.waitUntil) ctx.waitUntil(running);
      else await running;
    }
    return jsonNoStore(
      {
        ok: true,
        queued: picked.length,
        skipped,
        overLimit: extra + (urls.length - picked.length),
        ...(await latestBatch(env, gate.owner))
      },
      202
    );
  };
}

export const startProspects = startProspectsHandler();

export async function sweepStuckProspects(env, { now = Date.now(), appOrigin = "https://seofixkit.com" } = {}) {
  const at = new Date(now).toISOString();
  const giveUp = new Date(now - PROSPECT_GIVE_UP_MINUTES * 60_000).toISOString();
  const stale = new Date(now - PROSPECT_STALE_MINUTES * 60_000).toISOString();
  const failed = await env.WAITLIST_DB.prepare(
    `UPDATE agency_prospects SET status = 'failed', error = ?, updated_at = ? WHERE status IN ('queued', 'running') AND
      created_at < ?`
  )
    .bind(PROSPECT_TIMEOUT_ERROR, at, giveUp)
    .run();
  let requeued = 0;
  if (env.AUDIT_QUEUE?.sendBatch) {
    const { results = [] } = await env.WAITLIST_DB.prepare(
      `SELECT id FROM agency_prospects WHERE status IN ('queued', 'running') AND updated_at < ? ORDER BY updated_at
        LIMIT 50`
    )
      .bind(stale)
      .all();
    const claims = results.length
      ? await env.WAITLIST_DB.batch(
          results.map((row) =>
            env.WAITLIST_DB.prepare(
              `UPDATE agency_prospects SET status = 'queued', updated_at = ? WHERE id = ? AND status IN ('queued',
                'running') AND updated_at < ?`
            ).bind(at, row.id, stale)
          )
        )
      : [];
    const ids = results.map((row) => row.id).filter((_id, index) => Number(claims[index]?.meta?.changes || 0) === 1);
    if (ids.length) {
      await env.AUDIT_QUEUE.sendBatch(ids.map((id) => ({ body: { kind: "prospect", id, appOrigin } })));
      requeued = ids.length;
    }
  }
  return { failed: Number(failed?.meta?.changes || 0), requeued };
}

export async function processProspect(
  env,
  id,
  { appOrigin = "https://seofixkit.com", audit = auditUrl, isPrivate = resolvesToPrivateAddress } = {}
) {
  const stale = new Date(Date.now() - PROSPECT_STALE_MINUTES * 60_000).toISOString();
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE agency_prospects SET status = 'running', updated_at = ? WHERE id = ? AND (status = 'queued' OR (status =
      'running' AND updated_at < ?))`
  )
    .bind(nowIso(), id, stale)
    .run();
  if (Number(claimed?.meta?.changes || 0) === 0) return;
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM agency_prospects WHERE id = ?`).bind(id).first();
  const fail = (error) =>
    env.WAITLIST_DB.prepare(`UPDATE agency_prospects SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`)
      .bind(cleanText(error, 200), nowIso(), id)
      .run();
  if (!row) return;
  if (!(await hasAgencyWorkspace(env, row.owner_email))) return fail("Agency Workspace is no longer active.");
  if (await isPrivate(new URL(row.url).hostname)) return fail("This site points at a private address.");
  let report;
  try {
    report = await auditWhenBrowserFrees(() => audit(row.url, env, { maxPages: 1, appOrigin }));
  } catch (error) {
    if (error?.code === "BROWSER_BUSY") {
      await env.WAITLIST_DB.prepare(`UPDATE agency_prospects SET status = 'queued', updated_at = ? WHERE id = ?`)
        .bind(nowIso(), id)
        .run();
      throw error;
    }
    return fail(await friendlyCheckError(error, { env, where: `agency-prospect:${id}` }));
  }
  const counts = {
    score: Number(report?.score) || 0,
    critical: Number(report?.summary?.critical) || 0,
    warnings: Number(report?.summary?.warnings) || 0,
    notices: Number(report?.summary?.notices) || 0
  };
  const top = distinctFixes(report?.repairPlan || [], 3).map((item) => ({
    severity: item.severity,
    title: item.title,
    scoreGain: item.scoreGain || 0
  }));
  const saved = await saveAuditReportWithContext(
    report,
    env,
    { ownerEmail: row.owner_email, sessionHash: "", inviteId: null, accessMode: "agency-prospect" },
    appOrigin
  ).catch((error) => {
    console.error("prospect save", error);
    return null;
  });
  await env.WAITLIST_DB.prepare(
    `UPDATE agency_prospects SET status = 'done', score = ?, critical = ?, warnings = ?, notices = ?, need = ?, top_json
      = ?, report_id = ?, error = NULL, updated_at = ? WHERE id = ?`
  )
    .bind(
      counts.score,
      counts.critical,
      counts.warnings,
      counts.notices,
      prospectNeed(counts),
      JSON.stringify(top),
      saved?.id || null,
      nowIso(),
      id
    )
    .run();
}

function proposalView(row, origin) {
  return {
    id: row.id,
    reportId: row.report_id,
    host: row.host,
    clientName: row.client_name || "",
    title: row.title,
    price: formatMoney(row.price_cents, row.currency),
    billing: PROPOSAL_BILLING[row.billing] || PROPOSAL_BILLING.once,
    items: sentProposalScope(parseJson(row.items_json, []), null, null, row.host).items.length,
    url: `${origin}/p/${row.id}`,
    firstViewedAt: row.first_viewed_at || "",
    viewCount: row.view_count || 0,
    nextStep: row.next_step || "",
    nextStepOn: row.next_step_on || "",
    answer: row.answer || "",
    answeredAt: row.answered_at || "",
    followUpDue: followUpDue(row),
    createdAt: row.created_at
  };
}

export async function listProposals(request, env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_proposals WHERE owner_email = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 100`
  )
    .bind(gate.owner)
    .all();
  const origin = await proposalOrigin(env, gate.owner, new URL(request.url).origin);
  const visible = filterVisible(gate.access, rows.results, (row) => row.host);
  const proposals = visible.map((row) => proposalView(row, origin));
  return jsonNoStore({ ok: true, proposals, followUps: proposals.filter((row) => row.followUpDue).length });
}

export async function answerProposal(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, ProposalAnswerBody);
  if (parsed.error) return json(parsed.error, 400);
  const answer = String(parsed.data.answer || "");
  if (answer && !PROPOSAL_ANSWERS.includes(answer)) return json({ error: "Answer yes, no, or leave it empty." }, 400);
  const now = nowIso();
  const id = String(params.id || "");
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_proposals WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(id, gate.owner)
    .first();
  if (!row || !filterVisible(gate.access, [row], (item) => item.host).length) {
    return json({ error: "That proposal was not found." }, 404);
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE agency_proposals SET answer = ?, answered_at = ?, updated_at = ? WHERE id = ? AND owner_email = ?`
  )
    .bind(answer, answer ? now : null, now, id, gate.owner)
    .run();
  const saved = await env.WAITLIST_DB.prepare(`SELECT * FROM agency_proposals WHERE id = ?`).bind(id).first();
  const origin = await proposalOrigin(env, gate.owner, new URL(request.url).origin);
  return jsonNoStore({ ok: true, proposal: proposalView(saved, origin) });
}

export async function proposalOrigin(env, owner, origin) {
  const portal = await portalUrlFor(env, owner, origin);
  return portal.endsWith("/portal") ? portal.slice(0, -"/portal".length) : origin;
}

export async function createProposal(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, ProposalBody);
  if (parsed.error) return json(parsed.error, 400);
  const row = await ownerReportRow(env, String(params.id || ""), gate.access);
  const stored = row ? parseJson(await reportJsonForRow(env, row), null) : null;
  if (!stored) return json({ error: "Report not found." }, 404);
  const report = applyIgnoredIssues(stored, await ignoreRulesFor(env, row.owner_email || gate.owner, row.target_host));
  const input = parsed.data;
  const items = proposalItems(report, input.items || []);
  if (!items.length) return json({ error: "Pick at least one fix for the scope." }, 400);
  const currency = PROPOSAL_CURRENCIES.includes(String(input.currency).toUpperCase())
    ? String(input.currency).toUpperCase()
    : "USD";
  const price = Number(input.price) || 0;
  if (price <= 0 || price > 10_000_000) return json({ error: "Enter a price." }, 400);
  const bookingUrl = input.bookingUrl;
  if (bookingUrl && !/^https:\/\/[^\s]+$/i.test(bookingUrl)) {
    return json({ error: "The booking link must start with https://." }, 400);
  }
  const nextStepOn = cleanNextStepOn(input.nextStepOn);
  if (!nextStepOn) return json({ error: "Pick a next-step date from today to a year ahead." }, 400);
  const host = new URL(report.url).hostname.toLowerCase();
  const now = nowIso();
  const id = randomHex(12);
  const score = Number(report.score) || 0;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_proposals (id, owner_email, report_id, host, client_name, title, items_json, price_cents,
      currency, billing, booking_url, note, score, projected_score, next_step, next_step_on, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      gate.owner,
      row.id,
      host,
      input.clientName || null,
      input.title || "SEO repair plan",
      JSON.stringify(items),
      Math.round(price * 100),
      currency,
      Object.hasOwn(PROPOSAL_BILLING, input.billing) ? input.billing : "once",
      bookingUrl || null,
      input.note || null,
      score,
      proposalScore(report, items),
      cleanText(input.nextStep || "", 160),
      nextStepOn,
      now,
      now
    )
    .run();
  const saved = await env.WAITLIST_DB.prepare(`SELECT * FROM agency_proposals WHERE id = ?`).bind(id).first();
  const origin = await proposalOrigin(env, gate.owner, new URL(request.url).origin);
  return jsonNoStore({ ok: true, proposal: proposalView(saved, origin) }, 201);
}

export async function revokeProposal(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  await env.WAITLIST_DB.prepare(
    `UPDATE agency_proposals SET revoked_at = ?, updated_at = ? WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(nowIso(), nowIso(), String(params.id || ""), gate.owner)
    .run();
  return jsonNoStore({ ok: true });
}

export function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: secureHeaders({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow"
    })
  });
}

async function workspaceViewer(request, env, owner) {
  if (new URL(request.url).searchParams.get("preview") === "1") return true;
  const viewer = await betaAccessStatus(request, env).catch(() => null);
  return Boolean(viewer?.ok && viewer.ownerEmail === owner);
}

async function countProposalOpen(env, row, ctx) {
  const now = nowIso();
  await env.WAITLIST_DB.prepare(`UPDATE agency_proposals SET view_count = view_count + 1 WHERE id = ?`)
    .bind(row.id)
    .run();
  const first = await env.WAITLIST_DB.prepare(
    `UPDATE agency_proposals SET first_viewed_at = ? WHERE id = ? AND first_viewed_at IS NULL`
  )
    .bind(now, row.id)
    .run();
  if (!Number(first?.meta?.changes || 0)) return;
  const hook = deliverApiWebhooks(env, row.owner_email, "proposal.viewed", {
    site: { host: row.host },
    proposal_id: row.id,
    title: row.title,
    client_name: row.client_name || "",
    price: Number(row.price_cents || 0) / 100,
    currency: row.currency,
    viewed_at: now
  }).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(hook);
  else await hook;
  if (!env.EMAIL) return;
  const sending = sendWorkerEmail(env, {
    to: row.owner_email,
    subject: `${row.client_name || row.host} opened your proposal`,
    preheader: `${row.title} was just opened.`,
    tag: "proposal-viewed",
    text: `${row.client_name || row.host} just opened "${row.title}". A good moment to follow up.`,
    html: emailText(
      `<strong>${escapeHtml(row.client_name || row.host)}</strong> just opened “${escapeHtml(row.title)}”. A good moment to follow up.`,
      { html: true }
    )
  }).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(sending);
}

export async function showProposal(request, env, params, origin, ctx) {
  const id = String(params.id || "");
  const gone = (locale = null) => {
    const language = locale?.language || requestLanguage(request.headers.get("accept-language"));
    return htmlResponse(
      portalMessageHtml({
        branding: {},
        origin,
        locale: locale || { language },
        label: clientText(language, "proposalEyebrow"),
        title: clientText(language, "proposalNotFound"),
        message: clientText(language, "proposalGone"),
        social: {
          title: clientText(language, "proposalEyebrow"),
          description: clientText(language, "proposalNotFound")
        }
      }),
      404
    );
  };
  if (!PROPOSAL_ID.test(id)) return gone();
  const found = await env.WAITLIST_DB.prepare(`SELECT * FROM agency_proposals WHERE id = ?`).bind(id).first();
  const row = found && !found.revoked_at ? found : null;
  const hostCheck = await clientReportHostAccess(env, request, found ? { owner_email: found.owner_email } : null);
  if (!row || !hostCheck.ok || !(await hasAgencyWorkspace(env, row.owner_email)))
    return gone(found && hostCheck.ok ? await clientLocaleFor(env, found.owner_email, found.host) : null);
  const [branding, locale] = await Promise.all([
    reportBrandingForOwner(env, row.owner_email),
    clientLocaleFor(env, row.owner_email, row.host)
  ]);
  if (isRealView(request) && !(await workspaceViewer(request, env, row.owner_email)))
    await countProposalOpen(env, row, ctx);
  const scope = sentProposalScope(parseJson(row.items_json, []), row.score, row.projected_score, row.host);
  return htmlResponse(
    proposalHtml({
      branding,
      origin,
      locale,
      proposal: {
        title: row.title,
        clientName: row.client_name,
        host: row.host,
        note: row.note,
        items: scope.items,
        priceCents: row.price_cents,
        currency: row.currency,
        billing: row.billing,
        bookingUrl: row.booking_url,
        score: row.score,
        projectedScore: scope.projectedScore,
        nextStep: row.next_step || "",
        nextStepOn: row.next_step_on || "",
        answer: row.answer || ""
      }
    })
  );
}

async function storedSummary(env, reportId, language) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT status, result_json, note, published_at FROM report_client_summaries WHERE report_id = ? AND language = ?`
  )
    .bind(reportId, language)
    .first();
  const summary =
    row?.status === "ready" ? cleanSummary(parseJson(row.result_json, null), { maxItems: SUMMARY_ITEMS }) : null;
  return summary
    ? { summary, note: row.note || "", published: Boolean(row.published_at), publishedAt: row.published_at || "" }
    : { summary: null, note: "", published: false, publishedAt: "" };
}

async function recentWork(env, owner, host) {
  if (!host) return [];
  const since = new Date(Date.now() - 35 * 86_400_000).toISOString();
  const [first, second] = hostVariants(host);
  const empty = { results: [] };
  const [notes, fixes] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT note, created_at FROM agency_work_log WHERE owner_email = ? AND host IN (?, ?) AND created_at > ?
        AND kind = 'note' ORDER BY created_at DESC LIMIT 10`
    )
      .bind(owner, first, second, since)
      .all()
      .catch(() => empty),
    env.WAITLIST_DB.prepare(
      `SELECT provider, changes_json, applied_at FROM fix_applications WHERE owner_email = ? AND site_host IN (?, ?)
        AND applied_at > ? AND rolled_back_at IS NULL ORDER BY applied_at DESC LIMIT 10`
    )
      .bind(owner, first, second, since)
      .all()
      .catch(() => empty)
  ]);
  return [
    ...notes.results.map((row) => ({ kind: "note", text: row.note, createdAt: row.created_at })),
    ...fixes.results.map((row) => {
      const count = parseJson(row.changes_json, []).length || 1;
      return {
        kind: "fix",
        text: `Applied ${count} fix${count === 1 ? "" : "es"} on ${cleanText(row.provider, 40)}`,
        createdAt: row.applied_at
      };
    })
  ]
    .sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
    .slice(0, 10);
}

export async function getClientSummary(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const unlocked = await hasAgencyWorkspace(env, access.ownerEmail, access);
  const language = new URL(request.url).searchParams.get("language") || "en";
  const row = await ownerReportRow(env, String(params.id || ""), access);
  if (!row) return json({ error: "Report not found." }, 404);
  const stored = unlocked ? await storedSummary(env, row.id, language) : null;
  return jsonNoStore({
    ok: true,
    unlocked,
    enabled: translatorConfigured(env),
    languages: summaryLanguages(),
    language,
    summary: stored?.summary || null,
    note: stored?.note || "",
    published: Boolean(stored?.published),
    publishedAt: stored?.publishedAt || "",
    recentWork: unlocked ? await recentWork(env, access.ownerEmail, row.target_host) : [],
    clientEmail: unlocked
      ? clientEmailState(await clientScheduleFor(env, access.ownerEmail, row.target_host), row.id)
      : clientEmailState(null)
  });
}

const SummaryEditBody = body({
  language: text(4),
  headline: z.string().max(300).nullish(),
  wins: z.array(z.string().max(300)).max(SUMMARY_ITEMS).nullish(),
  problems: z.array(z.string().max(300)).max(SUMMARY_ITEMS).nullish(),
  nextSteps: z.array(z.string().max(300)).max(SUMMARY_ITEMS).nullish(),
  note: z.string().max(4000).nullish(),
  published: z.boolean().nullish(),
  send: z.boolean().nullish()
});

const CLIENT_SENDS_PER_DAY = 20;

async function clientSendQuota(env, owner) {
  const day = dayWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `client-send:${day.key}:${await sha256Hex(owner)}`,
      limit: CLIENT_SENDS_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: `You can email ${CLIENT_SENDS_PER_DAY} client reports by hand a day. Try again tomorrow.`
    }
  ]);
}

async function sendNow(env, { owner, row, origin }) {
  const quota = await clientSendQuota(env, owner);
  if (!quota.ok) return { error: jsonNoStore({ error: quota.error }, 429) };
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || origin || "https://seofixkit.com").replace(/\/+$/, "");
  const result = await sendReportToClients(env, { owner, row, appOrigin, resend: true });
  if (result.reason === "no-recipients")
    return {
      error: jsonNoStore(
        { error: "Add client emails to this site’s scheduled check first.", code: "NO_CLIENT_EMAILS" },
        409
      )
    };
  if (result.reason === "already-sent")
    return {
      error: jsonNoStore(
        {
          error: "This report just went to your clients. You can send it again in a few minutes.",
          code: "CLIENT_REPORT_JUST_SENT"
        },
        409
      )
    };
  if (!result.sent && result.reason)
    return { error: jsonNoStore({ error: "The report email couldn’t be sent. Try again later." }, 503) };
  if (result.sent && row.target_host)
    await logWork(env, owner, row.target_host, "summary", `Report emailed to ${result.sent} client address(es)`);
  return { sent: { count: result.sent, failed: result.failed || [], summaryIncluded: result.summaryIncluded } };
}

export async function sendReportToClientsNow(request, env, params, origin) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const row = await ownerReportRow(env, String(params.id || ""), gate.access);
  if (!row) return json({ error: "Report not found." }, 404);
  const done = await sendNow(env, { owner: gate.owner, row, origin });
  if (done.error) return done.error;
  return jsonNoStore({ ok: true, sent: done.sent, clientEmail: clientEmailState(null) });
}

export async function updateClientSummary(request, env, params, origin) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, SummaryEditBody);
  if (parsed.error) return json(parsed.error, 400);
  const languages = summaryLanguages();
  const language = parsed.data.language || "en";
  if (!Object.hasOwn(languages, language)) return json({ error: "Pick a supported language." }, 400);
  const row = await ownerReportRow(env, String(params.id || ""), gate.access);
  if (!row) return json({ error: "Report not found." }, 404);
  const current = await storedSummary(env, row.id, language);
  const t = clientTranslator(language);
  const labels = current.summary?.labels || {
    eyebrow: t("summary"),
    wins: t("wins"),
    problems: t("problems"),
    nextSteps: t("nextSteps")
  };
  const summary = cleanSummary(
    {
      headline: parsed.data.headline ?? current.summary?.headline,
      wins: parsed.data.wins ?? current.summary?.wins,
      problems: parsed.data.problems ?? current.summary?.problems,
      nextSteps: parsed.data.nextSteps ?? current.summary?.nextSteps,
      labels
    },
    { maxItems: SUMMARY_ITEMS }
  );
  if (!summary) return json({ error: "Write a headline first." }, 400);
  const note = String(parsed.data.note ?? current.note ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 2000);
  const published = parsed.data.published ?? current.published;
  const now = nowIso();
  const publishedAt = published ? current.publishedAt || now : null;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_client_summaries (report_id, language, owner_email, status, result_json, note, published_at,
      created_at, updated_at) VALUES (?, ?, ?, 'ready', ?, ?, ?, ?, ?) ON CONFLICT(report_id, language) DO UPDATE SET
      status = 'ready', result_json = excluded.result_json, note = excluded.note, published_at = excluded.published_at,
      updated_at = excluded.updated_at`
  )
    .bind(row.id, language, gate.owner, JSON.stringify(summary), note || null, publishedAt, now, now)
    .run();
  if (published && !current.published && row.target_host)
    await logWork(env, gate.owner, row.target_host, "summary", `Client summary published: ${summary.headline}`);
  let sent = null;
  if (parsed.data.send && publishedAt) {
    const done = await sendNow(env, { owner: gate.owner, row, origin });
    if (done.error) return done.error;
    sent = done.sent;
  }
  return jsonNoStore({
    sent,
    clientEmail: clientEmailState(await clientScheduleFor(env, gate.owner, row.target_host), row.id),
    ok: true,
    unlocked: true,
    enabled: translatorConfigured(env),
    languages,
    language,
    summary,
    note,
    published: Boolean(publishedAt),
    publishedAt: publishedAt || "",
    recentWork: await recentWork(env, gate.owner, row.target_host)
  });
}

export async function draftScheduledSummary(env, { schedule, report, fetcher = safeFetch }) {
  const mode = schedule?.client_summary_mode;
  if (!["review", "publish"].includes(mode) || !report?.id || !translatorConfigured(env)) return null;
  if (!(await hasAgencyWorkspace(env, schedule.owner_email))) return null;
  const locale = await clientLocaleFor(env, schedule.owner_email, schedule.target_host || "");
  const languages = summaryLanguages();
  const language = Object.hasOwn(languages, locale.language) ? locale.language : "en";
  const summary = await writeSummary(env, languages[language], summaryFacts(report), fetcher);
  const now = nowIso();
  const publishedAt = mode === "publish" ? now : null;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_client_summaries (report_id, language, owner_email, status, result_json, published_at,
      created_at, updated_at) VALUES (?, ?, ?, 'ready', ?, ?, ?, ?) ON CONFLICT(report_id, language) DO UPDATE SET
      status = 'ready', result_json = excluded.result_json, published_at = excluded.published_at,
      updated_at = excluded.updated_at`
  )
    .bind(report.id, language, schedule.owner_email, JSON.stringify(summary), publishedAt, now, now)
    .run();
  return { summary, language, published: Boolean(publishedAt) };
}

export async function writeSummary(env, languageName, facts, unmetered = safeFetch) {
  const fetcher = meteredAiFetch(env, "client-summary", unmetered);
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  const fallbacks = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model);
  const response = await fetcher("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      ...(fallbacks ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {})
    },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SUMMARY_SCHEMA } },
      ...(fallbacks ? { fallbacks: "default" } : {}),
      messages: [{ role: "user", content: summaryPrompt(languageName, facts) }]
    }),
    signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) throw new Error(`The writer answered ${response.status}.`);
  const textBlock = (payload.content || []).find((block) => block.type === "text")?.text || "";
  const summary = cleanSummary(parseJson(textBlock, null));
  if (!summary) throw new Error("The summary came back empty.");
  return summary;
}

export function clientSummaryHandler({ fetcher = safeFetch } = {}) {
  return async (request, env, params) => {
    const gate = await agencyAccess(request, env);
    if (gate.response) return gate.response;
    const parsed = await parseJsonBody(request, SummaryBody);
    if (parsed.error) return json(parsed.error, 400);
    const languages = summaryLanguages();
    const language = parsed.data.language || "en";
    if (!Object.hasOwn(languages, language)) return json({ error: "Pick a supported language." }, 400);
    if (!translatorConfigured(env))
      return json({ error: "Summaries aren't switched on yet.", code: "SUMMARY_OFF" }, 503);
    const row = await ownerReportRow(env, String(params.id || ""), gate.access);
    const report = row ? parseJson(await reportJsonForRow(env, row), null) : null;
    if (!report) return json({ error: "Report not found." }, 404);
    const day = dayWindow(new Date());
    const quota = await checkQuotaSet(env, [
      {
        bucket: `client-summary:${day.key}:${await sha256Hex(gate.owner)}`,
        limit: SUMMARIES_PER_DAY,
        windowStart: day.key,
        resetAt: day.resetAt,
        error: `You can write ${SUMMARIES_PER_DAY} summaries a day. Try again tomorrow.`
      }
    ]);
    if (!quota.ok) return json({ error: quota.error, resetAt: quota.resetAt }, 429);
    let summary;
    try {
      summary = await writeSummary(env, languages[language], summaryFacts(report), fetcher);
    } catch (error) {
      if (isAiBudgetError(error)) return aiPausedResponse();
      return json({ error: `${cleanText(error?.message || "The summary didn't finish.", 160)} Try again.` }, 502);
    }
    const now = nowIso();
    await env.WAITLIST_DB.prepare(
      `INSERT INTO report_client_summaries (report_id, language, owner_email, status, result_json, created_at,
        updated_at) VALUES (?, ?, ?, 'ready', ?, ?, ?) ON CONFLICT(report_id, language) DO UPDATE SET status = 'ready',
        result_json = excluded.result_json, published_at = NULL, updated_at = excluded.updated_at`
    )
      .bind(row.id, language, gate.owner, JSON.stringify(summary), now, now)
      .run();
    const saved = await storedSummary(env, row.id, language);
    return jsonNoStore({
      ok: true,
      unlocked: true,
      enabled: true,
      languages,
      language,
      ...saved,
      recentWork: await recentWork(env, gate.owner, row.target_host)
    });
  };
}

export const runClientSummary = clientSummaryHandler();

export async function saveWidgetSettings(request, env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, WidgetSettingsBody);
  if (parsed.error) return json(parsed.error, 400);
  const areas = WIDGET_AREAS.filter((area) => (parsed.data.areas || []).includes(area));
  await env.WAITLIST_DB.prepare(`UPDATE audit_widgets SET areas_json = ? WHERE owner_email = ?`)
    .bind(JSON.stringify(areas), gate.owner)
    .run();
  return jsonNoStore({ ok: true, areas });
}

export async function getWidgetSettings(request, env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT areas_json FROM audit_widgets WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(gate.owner)
    .first();
  return jsonNoStore({ ok: true, active: Boolean(row), areas: parseJson(row?.areas_json, []), allAreas: WIDGET_AREAS });
}

async function portalContext(request, env) {
  const url = new URL(request.url);
  const segments = url.pathname.split("/").filter(Boolean).slice(1);
  if (workerAppHost(url.host, env) || !url.host) {
    const pid = segments.shift() || "";
    if (!PORTAL_ID.test(pid)) return null;
    const row = await env.WAITLIST_DB.prepare(`SELECT owner_email FROM agency_portals WHERE id = ?`).bind(pid).first();
    return row ? { owner: row.owner_email, base: `/portal/${pid}`, rest: segments } : null;
  }
  const domain = await reportDomainForHost(env, url.host, { verifiedOnly: true });
  return domain ? { owner: domain.owner_email, base: "/portal", rest: segments } : null;
}

const portalCookie = (request, value, maxAge) =>
  stringifySetCookie({
    name: PORTAL_COOKIE,
    value,
    path: "/portal",
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });

async function portalSession(request, env, owner) {
  const token = cookieValue(request, PORTAL_COOKIE);
  if (!token) return null;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT t.email FROM client_portal_tokens t WHERE t.token_hash = ? AND t.kind = 'session' AND t.owner_email = ? AND
      t.expires_at > ? AND EXISTS (SELECT 1 FROM client_portal_users u WHERE u.owner_email = t.owner_email AND u.email =
      t.email AND u.revoked_at IS NULL AND u.created_at <= t.created_at)`
  )
    .bind(await sha256Hex(token), owner, nowIso())
    .first();
  return row?.email || null;
}

async function portalHosts(env, owner, userEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT u.host, c.name FROM client_portal_users u LEFT JOIN agency_clients c ON c.owner_email = u.owner_email AND
      c.host = u.host WHERE u.owner_email = ? AND u.email = ? AND u.revoked_at IS NULL AND c.archived_at IS NULL`
  )
    .bind(owner, userEmail)
    .all();
  return rows.results;
}

async function portalLoginQuota(request, env, userEmail) {
  const hour = hourWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `portal-login:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: 10,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts. Try again in an hour."
    },
    {
      bucket: `portal-login:email:${hour.key}:${await sha256Hex(userEmail)}`,
      limit: 5,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in links for this email. Try again in an hour."
    }
  ]);
}

export async function clientPortal(request, env, _params, origin, ctx) {
  const context = await portalContext(request, env);
  if (!context || !(await hasAgencyWorkspace(env, context.owner))) {
    const language = requestLanguage(request.headers.get("accept-language"));
    return htmlResponse(
      portalMessageHtml({
        origin,
        locale: { language },
        title: clientText(language, "portalNotFound"),
        message: clientText(language, "askPortalLink")
      }),
      404
    );
  }
  const { owner, base, rest } = context;
  const [branding, workspaceLocale] = await Promise.all([
    reportBrandingForOwner(env, owner),
    clientLocaleFor(env, owner, "")
  ]);
  const login = (options, locale = workspaceLocale) =>
    portalLoginHtml({ branding, origin, action: `${base}/login`, minutes: LOGIN_MINUTES, locale, ...options });
  const [action, value] = rest;
  if (request.method === "POST" && action === "login") {
    const form = await request.formData().catch(() => null);
    const typed = String(form?.get("email") || "")
      .trim()
      .slice(0, 254);
    const userEmail = normalizeEmail(typed);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail)) {
      return htmlResponse(login({ error: clientText(workspaceLocale.language, "enterEmail"), email: typed }), 400);
    }
    const quota = await portalLoginQuota(request, env, userEmail);
    if (!quota.ok) return htmlResponse(login({ error: quota.error, email: typed }), 429);
    const userHosts = await portalHosts(env, owner, userEmail);
    if (userHosts.length && env.EMAIL) {
      const token = randomToken();
      await env.WAITLIST_DB.prepare(
        `INSERT INTO client_portal_tokens (token_hash, owner_email, email, kind, expires_at, created_at) VALUES (?, ?, ?,
          'login', ?, ?)`
      )
        .bind(
          await sha256Hex(token),
          owner,
          userEmail,
          new Date(Date.now() + LOGIN_MINUTES * 60_000).toISOString(),
          nowIso()
        )
        .run();
      const link = `${origin}${base}/verify/${token}`;
      const sender = await clientEmailSender(env, owner, branding.agencyName);
      const { language } = await clientLocaleFor(env, owner, userHosts[0].host);
      const t = (key, vars) => clientText(language, key, vars);
      const note = t("loginNote", { minutes: LOGIN_MINUTES });
      const subject = t("loginSubject", { agency: sender.brandName || branding.agencyName });
      await sendWorkerEmailWithRetry(env, {
        sender,
        brand: clientEmailBrand(branding, sender),
        to: userEmail,
        language,
        subject,
        preheader: t("loginPreheader", { minutes: LOGIN_MINUTES }),
        tag: "client-portal-login",
        owner,
        text: `${t("loginCta")}: ${link}\n\n${note}`,
        html: `${emailHeading(subject)}${emailButton(link, t("loginCta"), clientLayoutText(t), { accent: branding.brandColor || "" })}${emailFootnote(note)}`
      }).catch((error) => clientEmailFailed(env, "client-portal-login", error));
    }
    return htmlResponse(login({ sent: true, email: userEmail }));
  }
  if (action === "verify" && value && request.method !== "POST") {
    return htmlResponse(login({ confirm: `${base}/verify/${encodeURIComponent(value)}` }));
  }
  if (action === "verify" && value) {
    const hash = await sha256Hex(value);
    const used = await env.WAITLIST_DB.prepare(
      `UPDATE client_portal_tokens SET used_at = ? WHERE token_hash = ? AND kind = 'login' AND owner_email = ? AND
        used_at IS NULL AND expires_at > ?`
    )
      .bind(nowIso(), hash, owner, nowIso())
      .run();
    const row = Number(used?.meta?.changes || 0)
      ? await env.WAITLIST_DB.prepare(`SELECT email FROM client_portal_tokens WHERE token_hash = ?`).bind(hash).first()
      : null;
    if (!row) {
      return htmlResponse(login({ notice: clientText(workspaceLocale.language, "linkExpired") }), 401);
    }
    const session = randomToken();
    await env.WAITLIST_DB.batch([
      env.WAITLIST_DB.prepare(
        `INSERT INTO client_portal_tokens (token_hash, owner_email, email, kind, expires_at, created_at) VALUES (?, ?, ?,
          'session', ?, ?)`
      ).bind(
        await sha256Hex(session),
        owner,
        row.email,
        new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
        nowIso()
      ),
      env.WAITLIST_DB.prepare(
        `UPDATE client_portal_users SET last_login_at = ? WHERE owner_email = ? AND email = ? AND revoked_at IS NULL`
      ).bind(nowIso(), owner, row.email)
    ]);
    return new Response(null, {
      status: 303,
      headers: secureHeaders({ location: base, "set-cookie": portalCookie(request, session, SESSION_DAYS * 86_400) })
    });
  }
  if (request.method === "POST" && action === "logout") {
    const token = cookieValue(request, PORTAL_COOKIE);
    if (token) {
      await env.WAITLIST_DB.prepare(`DELETE FROM client_portal_tokens WHERE token_hash = ?`)
        .bind(await sha256Hex(token))
        .run();
    }
    return new Response(null, {
      status: 303,
      headers: secureHeaders({ location: base, "set-cookie": portalCookie(request, "", 0) })
    });
  }
  const userEmail = await portalSession(request, env, owner);
  const hosts = userEmail ? await portalHosts(env, owner, userEmail) : [];
  if (!userEmail || !hosts.length) return htmlResponse(login({}));
  if (request.method === "POST" && action === "reports" && value && rest[2] === "comments")
    return portalComment(request, env, { owner, hosts, reportId: value, base, origin, userEmail });
  if (action === "reports" && value) {
    const portal = { owner, hosts, reportId: value, branding, origin, base, userEmail };
    if (request.method === "POST" && rest[2] === "fixes") return portalDecision(request, env, ctx, portal);
    return portalReport(request, env, portal);
  }
  const locale = await clientLocaleFor(env, owner, hosts[0].host);
  const clients = [];
  const implementation = await implementationByHost(
    env,
    owner,
    hosts.map((item) => item.host)
  ).catch(() => new Map());
  for (const { host, name } of hosts) {
    const [reports, proposals] = await Promise.all([
      env.WAITLIST_DB.prepare(
        `SELECT id, score, created_at, served_error FROM audit_reports WHERE owner_email = ? AND target_host = ? AND
          (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT 12`
      )
        .bind(owner, host, nowIso())
        .all(),
      env.WAITLIST_DB.prepare(
        `SELECT id, title FROM agency_proposals WHERE owner_email = ? AND host = ? AND revoked_at IS NULL ORDER BY
          created_at DESC LIMIT 10`
      )
        .bind(owner, host)
        .all()
    ]);
    const latest = reports.results[0]
      ? await env.WAITLIST_DB.prepare(
          `SELECT id, report_json FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
        )
          .bind(reports.results[0].id, owner)
          .first()
          .then(async (row) => parseJson(row ? await reportJsonForRow(env, row) : "", {}))
          .catch(() => ({}))
      : {};
    clients.push({
      host,
      name,
      aiTraffic: await aiTrafficForReport(env, owner, host, latest),
      reports: reports.results.map((row) => ({
        id: row.id,
        score: row.score,
        notScored: Boolean(row.served_error),
        createdAt: row.created_at
      })),
      proposals: proposals.results,
      implementation: implementation.get(host) || null
    });
  }
  return htmlResponse(portalHomeHtml({ branding, origin, base, email: userEmail, clients, locale }));
}

const portalCsrf = async (request) => {
  const token = cookieValue(request, PORTAL_COOKIE);
  return token ? hmacSha256Hex(token, "portal-csrf") : "";
};

async function pendingClientFixes(env, owner, host) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT a.id, a.proposed_change, q.title, q.severity, q.page_label, q.page_url FROM repair_agent_actions a JOIN
      repair_queue_items q ON q.id = a.queue_item_id JOIN audit_reports r ON r.id = a.report_id WHERE a.owner_email = ?
      AND r.owner_email = ? AND r.target_host = ? AND a.approval_state = 'drafted' AND a.execution_state = 'not_started'
      AND NOT EXISTS ( SELECT 1 FROM repair_agent_actions b WHERE b.queue_item_id = a.queue_item_id AND b.created_at >
      a.created_at ) ORDER BY a.created_at DESC LIMIT 50`
  )
    .bind(owner, owner, host)
    .all();
  return rows.results.map((row) => ({
    id: row.id,
    title: cleanText(row.title, 220),
    severity: cleanText(row.severity, 20),
    page: cleanText(row.page_label || row.page_url, 200),
    change: cleanText(row.proposed_change, 1200)
  }));
}

async function portalDecisionQuota(request, env, owner, userEmail) {
  const hour = hourWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `portal-decision:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: 120,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "limit"
    },
    {
      bucket: `portal-decision:email:${hour.key}:${await sha256Hex(`${owner}|${userEmail}`)}`,
      limit: 60,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "limit"
    }
  ]);
}

async function portalDecision(request, env, ctx, { owner, hosts, reportId, branding, origin, base, userEmail }) {
  const back = (notice) =>
    new Response(null, {
      status: 303,
      headers: secureHeaders({
        location: `${base}/reports/${reportId}?done=${notice}#fixes`
      })
    });
  const form = await request.formData().catch(() => null);
  const expected = await portalCsrf(request);
  if (!expected || !constantTimeEqual(String(form?.get("csrf") || ""), expected)) {
    const locale = await clientLocaleFor(env, owner, hosts[0]?.host || "");
    return htmlResponse(
      portalMessageHtml({
        branding,
        origin,
        locale,
        title: clientText(locale.language, "pageExpired"),
        message: clientText(locale.language, "reloadReport"),
        action: { href: base, label: clientText(locale.language, "backToReports") }
      }),
      403
    );
  }
  const decision = { approve: "approved", reject: "rejected" }[String(form.get("decision") || "")];
  const actionId = String(form.get("action_id") || "").slice(0, 80);
  if (!decision || !actionId) return back("stale");
  const quota = await portalDecisionQuota(request, env, owner, userEmail);
  if (!quota.ok) return back("limit");
  const row = await env.WAITLIST_DB.prepare(
    `SELECT a.report_id, r.id, r.url, r.target_host, r.report_json, r.created_at, r.updated_at, q.title FROM
      repair_agent_actions a JOIN audit_reports r ON r.id = a.report_id JOIN repair_queue_items q ON q.id =
      a.queue_item_id WHERE a.id = ? AND a.owner_email = ? AND r.owner_email = ? LIMIT 1`
  )
    .bind(actionId, owner, owner)
    .first();
  if (!row || !hosts.some((item) => item.host === row.target_host)) {
    const locale = await clientLocaleFor(env, owner, hosts[0]?.host || "");
    return htmlResponse(
      portalMessageHtml({
        branding,
        origin,
        locale,
        title: clientText(locale.language, "fixUnavailable"),
        message: clientText(locale.language, "askUpdate"),
        action: { href: base, label: clientText(locale.language, "backToReports") }
      }),
      404
    );
  }
  const report = { ...parseJson(await reportJsonForRow(env, row), {}), id: row.id };
  const note = decision === "rejected" ? cleanText(String(form.get("note") || ""), 300) : "";
  const result = await updateRepairActionRecord(
    env,
    { ownerEmail: owner },
    row.id,
    report,
    actionId,
    { approvalState: decision === "approved" ? "approved" : "ignored" },
    { client: { decision, decidedBy: userEmail, note } }
  );
  if (!result.ok) return back("stale");
  for (const eventType of result.events) {
    scheduleRepairActionWebhook(
      { env, ownerEmail: owner, ctx, report, label: "portal decision webhook failed" },
      eventType,
      result.action
    );
  }
  const client = hosts.find((item) => item.host === row.target_host);
  const site = client?.name || row.target_host;
  const title = cleanText(row.title, 220);
  const verb = decision === "approved" ? "approved" : "rejected";
  const link = `${String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "")}/beta/reports/${encodeURIComponent(row.id)}`;
  await sendWorkerEmail(env, {
    to: owner,
    subject: `${site}: ${userEmail} ${verb} a fix`,
    preheader: title,
    tag: "client-portal-decision",
    text: `${userEmail} ${verb} "${title}" on ${row.target_host}.${note ? `\n\nTheir note: ${note}` : ""}\n\nOpen the repair queue: ${link}`,
    html: `${emailText(`${escapeHtml(userEmail)} ${verb} <strong>${escapeHtml(title)}</strong> on ${escapeHtml(row.target_host)}.`, { html: true })}${note ? emailText(`Their note: ${note}`) : ""}${emailButton(link, "Open the repair queue")}`
  }).catch(() => {});
  return back(decision);
}

async function portalReportRow(env, { owner, hosts, reportId }) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json, target_host, expires_at FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(decodeURIComponent(reportId), owner)
    .first();
  const allowed = row && hosts.some((item) => item.host === row.target_host);
  const fresh = row && (!row.expires_at || row.expires_at > nowIso());
  if (!allowed || !fresh || !(await hasFullReportAccess(env, { ownerEmail: owner }, row.id))) return null;
  return row;
}

const portalIssues = (report) =>
  (report.findings || [])
    .filter((finding) => finding?.id && finding.title && finding.severity !== "good")
    .map((finding) => ({ id: finding.id, title: finding.title }));

async function portalReport(request, env, { owner, hosts, reportId, branding, origin, base }) {
  const row = await portalReportRow(env, { owner, hosts, reportId });
  if (!row) {
    const locale = await clientLocaleFor(env, owner, hosts[0]?.host || "");
    return htmlResponse(
      portalMessageHtml({
        branding,
        origin,
        locale,
        title: clientText(locale.language, "reportUnavailable"),
        message: clientText(locale.language, "askUpdate"),
        action: { href: base, label: clientText(locale.language, "backToReports") }
      }),
      404
    );
  }
  const report = parseJson(await reportJsonForRow(env, row), {});
  const client = hosts.find((item) => item.host === row.target_host);
  const locale = await clientLocaleFor(env, owner, row.target_host);
  const t = clientTranslator(locale.language);
  const [fixes, csrf, clientSummary, rawComments] = await Promise.all([
    pendingClientFixes(env, owner, row.target_host),
    portalCsrf(request),
    publishedClientSummary(env, row.id, locale.language),
    reportComments(env, owner, row.id, { clientOnly: true })
  ]);
  const extraSection = portalFixesHtml({
    fixes,
    csrf,
    action: `${base}/reports/${encodeURIComponent(row.id)}/fixes`,
    notice: new URL(request.url).searchParams.get("done") || "",
    t
  });
  const html = buildWhiteLabelReportHtml({
    report,
    branding,
    origin,
    locale,
    share: { clientName: client?.name || "" },
    clientSummary,
    extraSection,
    ...(await reportInsights(env, owner, report))
  });
  return htmlResponse(
    withPortalDiscussion(
      html,
      portalDiscussionHtml({
        comments: rawComments.map((item) => commentResponse(item)),
        issues: portalIssues(report),
        action: `${base}/reports/${encodeURIComponent(row.id)}/comments`,
        csrf,
        agencyName: branding.agencyName || "your agency",
        escape: escapeHtml,
        t,
        formatDate: (value) =>
          shortClientDate(value, t.language, { year: true, timeZone: cleanTimeZone(locale.timeZone) || "UTC" })
      })
    )
  );
}

async function portalComment(request, env, { owner, hosts, reportId, base, origin, userEmail }) {
  const row = await portalReportRow(env, { owner, hosts, reportId });
  if (!row) return jsonNoStore({ error: "Report not available." }, 404);
  const form = await request.formData().catch(() => null);
  const expected = await portalCsrf(request);
  if (!expected || !constantTimeEqual(String(form?.get("csrf") || ""), expected)) {
    return jsonNoStore({ error: "Reload the report and try again." }, 403);
  }
  const report = parseJson(await reportJsonForRow(env, row), {});
  const issueId = String(form?.get("issueId") || "").slice(0, 200);
  const issue = portalIssues(report).find((item) => item.id === issueId);
  const text = cleanCommentBody(form?.get("body"));
  const back = `${base}/reports/${encodeURIComponent(row.id)}#discussion`;
  if (!issue || !text) return new Response(null, { status: 303, headers: secureHeaders({ location: back }) });
  const day = dayWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `portal-comment:${day.key}:${await sha256Hex(`${owner}:${userEmail}`)}`,
      limit: 30,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Too many comments today. Try again tomorrow."
    }
  ]);
  if (!quota.ok) return jsonNoStore({ error: quota.error }, 429);
  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS total FROM issue_comments WHERE report_id = ? AND deleted_at IS NULL`
  )
    .bind(row.id)
    .first();
  if (Number(count?.total || 0) >= 1000)
    return jsonNoStore({ error: "This report has reached its comment limit." }, 409);
  const commentId = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO issue_comments (id, owner_email, report_id, issue_id, author_email, author_kind, visibility, body,
      mentions_json, created_at) VALUES (?, ?, ?, ?, ?, 'client', 'client', ?, '[]', ?)`
  )
    .bind(commentId, owner, row.id, issue.id, userEmail, text, nowIso())
    .run();
  await deliverApiWebhooks(env, owner, "portal.comment", {
    site: { host: row.target_host || "" },
    comment_id: commentId,
    report_id: row.id,
    issue_id: issue.id,
    issue_title: issue.title,
    client_email: userEmail,
    body: text
  }).catch(() => {});
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || origin).replace(/\/+$/, "");
  await sendTeamEmail(
    env,
    owner,
    (t) =>
      clientCommentMessage({
        clientEmail: userEmail,
        issueTitle: issue.title,
        body: text,
        link: `${appOrigin}/beta/reports/${encodeURIComponent(row.id)}#repair`,
        t
      }),
    owner
  ).catch(() => {});
  return new Response(null, { status: 303, headers: secureHeaders({ location: back }) });
}
