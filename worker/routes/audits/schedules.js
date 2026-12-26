/** @description Listing, creating and deleting weekly audit schedules, and setting the client emails and summary mode of a schedule. */
import {
  clientRecipients,
  clientTokenStatements,
  mergeRecipients,
  parseClientEmails,
  scheduleClientResponse,
  SUMMARY_MODES,
  suppressedClientEmails
} from "../../lib/client-reports.js";
import { SUMMARY_FALLBACKS } from "../../lib/client-send.js";
import { hasAgencyExtras, hasAgencyWorkspace } from "../../lib/paid-features.js";
import { clampPageLimit, normalizeUrl, publicAuditUrlStatus } from "../../../shared/audit-engine.js";
import { auditAuthorizationStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { monitoringAccessForOwner } from "../../lib/offers.js";
import { auditScheduleResponse } from "../../lib/serializers.js";
import { clampScheduleInterval, isSafeUuid, safeHostname } from "../../lib/text.js";
import { body, number, parseJsonBody, text, z } from "../../lib/validation.js";
import { insertAuditSchedule } from "../../lib/audit-schedules.js";
import { filterVisible } from "../../lib/team-sites.js";

const AuditScheduleBody = body({
  url: z.string().nullish(),
  targetUrl: z.string().nullish(),
  maxPages: number(),
  intervalDays: number()
});

export async function listAuditSchedules(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM audit_schedules
     WHERE owner_email = ?
       AND status = 'active'
     ORDER BY updated_at DESC
     LIMIT 1000`
  )
    .bind(access.ownerEmail)
    .all();

  return jsonNoStore({
    ok: true,
    schedules: filterVisible(access, rows.results, (row) => row.target_host).map(auditScheduleResponse),
    monitoring: await monitoringAccessForOwner(env, access.ownerEmail, rows.results.length)
  });
}

export async function createAuditSchedule(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, AuditScheduleBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;

  let targetUrl;
  try {
    targetUrl = normalizeUrl(body.url || body.targetUrl || "");
  } catch {
    return json({ error: "Enter a valid public website URL." }, 400);
  }
  const publicUrlCheck = publicAuditUrlStatus(targetUrl);
  if (!publicUrlCheck.ok) {
    return json({ error: publicUrlCheck.error }, 400);
  }

  const authorization = await auditAuthorizationStatus(env, access, targetUrl);
  if (!authorization.ok) {
    return jsonNoStore(
      {
        error: authorization.error,
        code: authorization.code,
        site: authorization.site
      },
      authorization.status || 403
    );
  }

  const existing = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM audit_schedules
     WHERE owner_email = ?
       AND target_url = ?
       AND status = 'active'
     LIMIT 1`
  )
    .bind(access.ownerEmail, targetUrl)
    .first();
  if (existing?.id) {
    return jsonNoStore({ ok: true, schedule: auditScheduleResponse(existing), deduped: true });
  }

  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count
     FROM audit_schedules
     WHERE owner_email = ?
       AND status = 'active'`
  )
    .bind(access.ownerEmail)
    .first();
  const activeSchedules = Number(count?.count || 0);
  const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, activeSchedules);
  if (!monitoring.limit) {
    return jsonNoStore(
      {
        error: "Weekly checks come with Pro and Agency Workspace. Choose one under Billing to turn them on.",
        code: "PLAN_REQUIRED",
        monitoring
      },
      402
    );
  }
  if (activeSchedules >= monitoring.limit) {
    return jsonNoStore(
      {
        error: `You already have ${monitoring.limit} active monitors. Pause one before adding another.`,
        code: "MONITORING_ENTITLEMENT_LIMIT",
        monitoring
      },
      429
    );
  }

  const now = new Date().toISOString();
  const intervalDays = clampScheduleInterval(body.intervalDays || 7);
  if (intervalDays < Number(monitoring.cadenceDays || 7)) {
    return jsonNoStore(
      {
        error: `This monitoring entitlement allows audits every ${monitoring.cadenceDays} days or slower.`,
        code: "MONITORING_CADENCE_LIMIT",
        monitoring
      },
      429
    );
  }
  const schedule = {
    id: crypto.randomUUID(),
    owner_email: access.ownerEmail,
    owner_session_hash: access.sessionHash || "",
    owner_invite_id: access.inviteId || "",
    access_mode: access.accessMode || "invite",
    target_url: targetUrl,
    target_host: safeHostname(targetUrl),
    max_pages: clampPageLimit(body.maxPages || 10),
    interval_days: intervalDays,
    status: "active",
    next_run_at: now,
    last_run_at: "",
    last_job_id: "",
    last_report_id: "",
    last_error: "",
    created_at: now,
    updated_at: now,
    paused_at: ""
  };

  await insertAuditSchedule(env, schedule);

  return jsonNoStore({
    ok: true,
    schedule: auditScheduleResponse(schedule),
    monitoring: {
      ...monitoring,
      activeCount: activeSchedules + 1,
      remaining: Math.max(0, monitoring.limit - activeSchedules - 1)
    }
  });
}

export async function deleteAuditSchedule(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const url = new URL(request.url);
  const id = decodeURIComponent(url.pathname.slice("/api/audit/schedules/".length));
  if (!isSafeUuid(id))
    return json({ error: "That monitor was not found. Refresh the page to see your current monitors." }, 404);
  const now = new Date().toISOString();
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE audit_schedules
     SET status = 'paused', paused_at = ?, updated_at = ?
     WHERE id = ?
       AND owner_email = ?
       AND status = 'active'`
  )
    .bind(now, now, id, access.ownerEmail)
    .run();
  if (Number(updated?.meta?.changes || 0) !== 1) {
    return json({ error: "That monitor was not found. Refresh the page to see your current monitors." }, 404);
  }
  return jsonNoStore({ ok: true, status: "paused", id });
}

const ScheduleClientsBody = body({
  clientEmails: z.unknown(),
  clientName: text(120),
  clientSummaryMode: z.enum(SUMMARY_MODES).nullish(),
  clientSummaryFallback: z.enum(SUMMARY_FALLBACKS).nullish()
});

export async function updateScheduleClients(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, ScheduleClientsBody);
  if (parsed.error) return json(parsed.error, 400);
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").at(-2) || "");
  const notFound = () =>
    json({ error: "That monitor was not found. Refresh the page to see your current monitors." }, 404);
  if (!isSafeUuid(id)) return notFound();
  const schedule = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE id = ? AND owner_email = ? AND status = 'active' LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!schedule) return notFound();
  const emails = parseClientEmails(parsed.data.clientEmails ?? []);
  if (!emails.ok) return jsonNoStore({ error: emails.error }, 400);
  if (emails.emails.length && !(await hasAgencyExtras(env, access.ownerEmail, access))) {
    return jsonNoStore(
      { error: "Sending reports to clients comes with Agency Workspace.", code: "AGENCY_REQUIRED" },
      402
    );
  }
  const summaryMode = parsed.data.clientSummaryMode ?? scheduleClientResponse(schedule).clientSummaryMode;
  const summaryFallback = parsed.data.clientSummaryFallback ?? scheduleClientResponse(schedule).clientSummaryFallback;
  if (summaryMode !== "off" && !(await hasAgencyWorkspace(env, access.ownerEmail, access))) {
    return jsonNoStore({ error: "Client summaries come with Agency Workspace.", code: "AGENCY_REQUIRED" }, 402);
  }
  const suppressed = await suppressedClientEmails(env, access.ownerEmail, emails.emails);
  const existing = clientRecipients(schedule);
  const merged = mergeRecipients(existing, emails.emails, suppressed);
  const recipients = [
    ...merged,
    ...existing.filter((item) => item.unsubscribedAt && !emails.emails.includes(item.email))
  ];
  const now = new Date().toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules SET client_emails_json = ?, client_name = ?, client_summary_mode = ?,
        client_summary_fallback = ?, updated_at = ? WHERE id = ?`
    ).bind(JSON.stringify(recipients), parsed.data.clientName || "", summaryMode, summaryFallback, now, id),
    ...clientTokenStatements(env, schedule, recipients, now)
  ]);
  return jsonNoStore({
    ok: true,
    schedule: auditScheduleResponse({
      ...schedule,
      client_emails_json: JSON.stringify(recipients),
      client_name: parsed.data.clientName || "",
      client_summary_mode: summaryMode,
      client_summary_fallback: summaryFallback
    })
  });
}
