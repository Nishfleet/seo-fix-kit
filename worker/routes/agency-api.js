import { apiAccessResponse, apiAccessStatus, grantAccess } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { agencyWorkspaceLockedResponse, hasAgencyWorkspace } from "../lib/paid-features.js";
import { scheduleClientResponse } from "../lib/client-reports.js";
import * as agency from "./agency.js";
import { findLeads } from "./agency-leads.js";
import { createIntakeLink, revokeIntakeLink } from "./agency-onboarding.js";
import { updateScheduleClients } from "./audits.js";
import { resolveApiAuditReport, teaserLock } from "./developer-api.js";
import { createReportShare, listReportShares } from "./shares.js";

/** @typedef {import("../lib/auth.js").ApiAccess} ApiAccess */
/** @template P @typedef {(request: Request, env: Env, params: P, origin: string, ctx: ExecutionContext) => Promise<Response> | Response} RouteHandler */
/** @typedef {(request: Request, env: Env, params: Record<string, string>, origin: string, ctx: ExecutionContext) => Promise<Response>} ApiRoute */
/** @typedef {{ host: string, name: string, archived: boolean, lastScore: number | null, lastNotScored?: boolean, lastReportId: string, lastAuditAt: string, reports: number, portalUsers: unknown[], implementation: unknown, language: string, timeZone: string }} AgencyClientJson A client as /api/agency/clients lists it */

const COMPARE_LIMIT = 10;
const enc = encodeURIComponent;
/** @param {string} key */
const camel = (key) => key.replace(/_([a-z])/g, (_, /** @type {string} */ letter) => letter.toUpperCase());

/** @param {Request} request @param {Env} env */
async function gate(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { response: apiAccessResponse(access) };
  if (!(await hasAgencyWorkspace(env, access.ownerEmail, access))) return { response: agencyWorkspaceLockedResponse() };
  return { access };
}

/** @param {Request} request @returns {Promise<Record<string, unknown> | undefined>} the JSON body with camelCase keys; undefined for a GET or DELETE */
async function readBody(request) {
  if (!["POST", "PUT", "PATCH"].includes(request.method)) return undefined;
  /** @type {unknown} */
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [camel(key), value]));
}

/** @param {Request} request @param {ApiAccess} access @param {string} path @param {string} [method] @param {unknown} [body] */
function inner(request, access, path, method = request.method, body = undefined) {
  return grantAccess(
    new Request(new URL(path, request.url), {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    }),
    access
  );
}

/** @param {Request} request @param {Env} env @param {ApiAccess} access @param {unknown} id */
async function auditReport(request, env, access, id) {
  const resolved = await resolveApiAuditReport(env, access, String(id || ""));
  if (resolved.ok) return { reportId: resolved.report.id };
  return {
    response: jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    )
  };
}

/** @param {AgencyClientJson} client @param {number | null | undefined} previous */
const clientView = (client, previous) => ({
  host: client.host,
  name: client.name,
  archived: client.archived,
  lastScore: client.lastScore,
  lastAuditNotScored: Boolean(client.lastNotScored),
  previousScore: client.lastScore == null ? null : (previous ?? null),
  scoreChange: previous == null || client.lastScore == null ? null : Number(client.lastScore) - Number(previous),
  lastAuditId: client.lastReportId,
  lastAuditAt: client.lastAuditAt,
  audits: client.reports,
  portalUsers: client.portalUsers.length,
  implementation: client.implementation,
  language: client.language,
  timeZone: client.timeZone
});

/** @param {Env} env @param {string} owner @param {string[]} hosts @returns {Promise<Map<string, number | null>>} */
async function previousScores(env, owner, hosts) {
  if (!hosts.length) return new Map();
  /** @type {D1Result<{ target_host: string, score: number | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT target_host, score FROM (SELECT target_host, score, ROW_NUMBER() OVER (PARTITION BY target_host ORDER BY
      created_at DESC) AS position FROM audit_reports WHERE owner_email = ? AND served_error IS NULL AND target_host IN
      (${hosts.map(() => "?").join(", ")})) WHERE position = 2`
  )
    .bind(owner, ...hosts)
    .all();
  return new Map(rows.results.map((row) => [row.target_host, row.score]));
}

/** @param {Request} request @param {Env} env */
export async function apiListClients(request, env) {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const response = await agency.listAgencyClients(inner(request, allowed.access, "/api/agency/clients"), env);
  /** @type {{ clients: AgencyClientJson[], portalUrl: string }} the /api/agency/clients answer, or its error body when not ok */
  const data = await response.json();
  if (!response.ok) return jsonNoStore(data, response.status);
  const wanted = (new URL(request.url).searchParams.get("hosts") || "")
    .split(",")
    .map((host) => agency.hostParam(host))
    .filter(Boolean);
  if (wanted.length > COMPARE_LIMIT) return jsonNoStore({ error: `Compare at most ${COMPARE_LIMIT} clients.` }, 400);
  const includeArchived = new URL(request.url).searchParams.get("archived") === "true";
  const clients = data.clients.filter((client) =>
    wanted.length ? wanted.includes(client.host) : includeArchived || !client.archived
  );
  const previous = await previousScores(
    env,
    allowed.access.ownerEmail,
    clients.map((client) => client.host)
  );
  return jsonNoStore({
    ok: true,
    portalUrl: data.portalUrl,
    clients: clients.map((client) => clientView(client, previous.get(client.host))),
    ...(wanted.length ? { missing: wanted.filter((host) => !clients.some((client) => client.host === host)) } : {})
  });
}

/** @param {RouteHandler<{ host: string }>} handler @param {(host: string) => string} path @returns {ApiRoute} */
const hostRoute = (handler, path) => async (request, env, params, origin, ctx) => {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const host = agency.hostParam(params.host);
  if (!host) return jsonNoStore({ error: "Use a client domain, like example.com." }, 400);
  const body = await readBody(request);
  return handler(inner(request, allowed.access, path(host), request.method, body), env, { host }, origin, ctx);
};

export const apiUpdateClient = hostRoute(agency.updateAgencyClient, (host) => `/api/agency/clients/${enc(host)}`);
export const apiGetClientLog = hostRoute(agency.getAgencyWorkLog, (host) => `/api/agency/clients/${enc(host)}/log`);
export const apiAddClientLog = hostRoute(agency.addAgencyWorkNote, (host) => `/api/agency/clients/${enc(host)}/log`);

/** @param {Request} request @param {Env} env @param {{ host?: string }} params */
export async function apiSetClientReport(request, env, params) {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const host = agency.hostParam(params.host);
  if (!host) return jsonNoStore({ error: "Use a client domain, like example.com." }, 400);
  const bare = host.replace(/^www\./, "");
  /** @type {({ id: string } & Record<string, unknown>) | null} */
  const schedule = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE owner_email = ? AND target_host IN (?, ?) AND status = 'active'
      ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(allowed.access.ownerEmail, bare, `www.${bare}`)
    .first();
  if (!schedule)
    return jsonNoStore(
      { error: "This client has no scheduled check yet. Turn on monitoring for the site first.", code: "NO_SCHEDULE" },
      404
    );
  const body = (await readBody(request)) || {};
  const current = scheduleClientResponse(schedule);
  const forwarded = {
    clientEmails: body.emails ?? body.clientEmails ?? current.clientEmails,
    clientName: body.clientName ?? current.clientName,
    clientSummaryMode: body.summaryMode ?? body.clientSummaryMode ?? current.clientSummaryMode,
    clientSummaryFallback: body.summaryFallback ?? body.clientSummaryFallback ?? current.clientSummaryFallback
  };
  const response = await updateScheduleClients(
    inner(request, allowed.access, `/api/audit/schedules/${enc(schedule.id)}/clients`, "PUT", forwarded),
    env
  );
  /** @type {{ schedule?: Record<string, unknown> }} the /api/audit/schedules/:id/clients answer, or its error body when not ok */
  const data = await response.json();
  if (!response.ok) return jsonNoStore(data, response.status);
  const saved = data.schedule || {};
  return jsonNoStore({
    ok: true,
    host: bare,
    scheduleId: schedule.id,
    clientEmails: saved.clientEmails || [],
    unsubscribedEmails: saved.unsubscribedEmails || [],
    clientName: saved.clientName || "",
    summaryMode: saved.clientSummaryMode || "off",
    summaryFallback: saved.clientSummaryFallback || "send",
    awaitingApprovalAuditId: saved.awaitingApprovalReportId || "",
    cadenceLabel: saved.cadenceLabel || "",
    nextRunAt: saved.nextRunAt || ""
  });
}

/** @param {RouteHandler<{}>} handler @param {string} path @returns {ApiRoute} */
const plainRoute = (handler, path) => async (request, env, _params, origin, ctx) => {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const body = await readBody(request);
  const forwarded = body && Array.isArray(body.urls) ? { ...body, list: body.urls.join("\n") } : body;
  return handler(inner(request, allowed.access, path, request.method, forwarded), env, {}, origin, ctx);
};

export const apiListProspects = plainRoute(agency.listProspects, "/api/agency/prospects");
export const apiStartProspects = plainRoute(agency.startProspects, "/api/agency/prospects");
export const apiFindLeads = plainRoute(findLeads, "/api/agency/leads");
export const apiListProposals = plainRoute(agency.listProposals, "/api/agency/proposals");

/** @param {RouteHandler<{ id: string }>} handler @param {string} suffix @returns {ApiRoute} */
const auditRoute = (handler, suffix) => async (request, env, params, origin, ctx) => {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const body = await readBody(request);
  const report = await auditReport(request, env, allowed.access, params.id);
  if (report.response) return report.response;
  const query = new URL(request.url).search;
  return handler(
    inner(request, allowed.access, `/api/reports/${enc(report.reportId)}/${suffix}${query}`, request.method, body),
    env,
    { id: report.reportId },
    origin,
    ctx
  );
};

export const apiCreateProposal = auditRoute(agency.createProposal, "proposals");
export const apiListShares = auditRoute(listReportShares, "shares");
export const apiCreateShare = auditRoute(createReportShare, "share");
export const apiGetClientSummary = auditRoute(agency.getClientSummary, "client-summary");
export const apiDraftClientSummary = auditRoute(agency.runClientSummary, "client-summary");
export const apiEditClientSummary = auditRoute(agency.updateClientSummary, "client-summary");
export const apiSendToClients = auditRoute(agency.sendReportToClientsNow, "send-to-clients");

/** @param {string} error */
const notFound = (error) => jsonNoStore({ error }, 404);

export const apiAddPortalUser = hostRoute(
  agency.addPortalUser,
  (host) => `/api/agency/clients/${enc(host)}/portal-users`
);

/** @param {Request} request @param {Env} env @param {{ host?: string }} params */
export async function apiListPortalUsers(request, env, params) {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const host = agency.hostParam(params.host);
  if (!host) return jsonNoStore({ error: "Use a client domain, like example.com." }, 400);
  /** @type {D1Result<{ email: string, created_at: string, last_login_at: string | null }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT email, created_at, last_login_at FROM client_portal_users WHERE owner_email = ? AND host = ?
      AND revoked_at IS NULL ORDER BY created_at`
  )
    .bind(allowed.access.ownerEmail, host)
    .all();
  return jsonNoStore({
    ok: true,
    host,
    users: results.map((row) => ({ email: row.email, addedAt: row.created_at, lastLoginAt: row.last_login_at || "" }))
  });
}

/** @param {Request} request @param {Env} env @param {{ host?: string }} params */
export async function apiRemovePortalUser(request, env, params) {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const host = agency.hostParam(params.host);
  const email = String(new URL(request.url).searchParams.get("email") || "")
    .trim()
    .toLowerCase();
  if (!host || !email) return jsonNoStore({ error: "Send the client domain and the login's email." }, 400);
  const now = new Date().toISOString();
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE client_portal_users SET revoked_at = ? WHERE owner_email = ? AND host = ? AND email = ? AND revoked_at IS NULL`
  )
    .bind(now, allowed.access.ownerEmail, host, email)
    .run();
  if (!Number(updated?.meta?.changes || 0)) return notFound("That portal login was not found.");
  await agency.endOrphanPortalSessions(env, allowed.access.ownerEmail, { email });
  await agency.logWork(env, allowed.access.ownerEmail, host, "portal", `Removed ${email}'s portal login`);
  return jsonNoStore({ ok: true, host, email, removed: true });
}

export const apiCreateIntakeLink = plainRoute(createIntakeLink, "/api/agency/intake-links");

/** @param {Request} request @param {Env} env @param {{ id?: string }} params */
export async function apiRevokeIntakeLink(request, env, params) {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const id = String(params.id || "");
  return revokeIntakeLink(inner(request, allowed.access, `/api/agency/intake-links/${enc(id)}`, "DELETE"), env, { id });
}

/** @param {Request} request @param {Env} env @param {{ id?: string, share_id?: string }} params */
export async function apiRevokeShare(request, env, params) {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const report = await auditReport(request, env, allowed.access, params.id);
  if (report.response) return report.response;
  const now = new Date().toISOString();
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE report_share_links SET status = 'revoked', updated_at = ? WHERE id = ? AND report_id = ? AND owner_email = ?
      AND status = 'active'`
  )
    .bind(now, String(params.share_id || ""), report.reportId, allowed.access.ownerEmail)
    .run();
  if (!Number(updated?.meta?.changes || 0)) return notFound("That client link was not found.");
  return jsonNoStore({ ok: true, id: params.share_id, status: "revoked" });
}

/** @param {Request} request @param {Env} env @param {{ id?: string }} params */
export async function apiRevokeProposal(request, env, params) {
  const allowed = await gate(request, env);
  if (allowed.response) return allowed.response;
  const now = new Date().toISOString();
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE agency_proposals SET revoked_at = ?, updated_at = ? WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(now, now, String(params.id || ""), allowed.access.ownerEmail)
    .run();
  if (!Number(updated?.meta?.changes || 0)) return notFound("That proposal was not found.");
  return jsonNoStore({ ok: true, id: params.id, status: "revoked" });
}
