import { siteKey } from "../../shared/chart-notes.js";
import { clampPageLimit } from "../../shared/audit-engine.js";
import { DEFAULT_CRAWL_PAGES } from "../../shared/crawl-depth.js";
import { apiAccessResponse, apiAccessStatus, auditAuthorizationStatus } from "../lib/auth.js";
import { insertAuditSchedule } from "../lib/audit-schedules.js";
import { jsonNoStore } from "../lib/http.js";
import { monitoringAccessForOwner } from "../lib/offers.js";
import { apiProjectResponse } from "../lib/serializers.js";
import { claimHostFromInput, clampScheduleInterval, scheduleCadenceLabel } from "../lib/text.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { saveSegments, savedSegments } from "./site-segments.js";

const PATH = /^\/v1\/sites\/([^/]+)\/settings$/;

const SettingsBody = body({
  weekly_check: z
    .object({
      enabled: z.boolean().optional(),
      interval_days: z.union([z.literal(7), z.literal(14), z.literal(30)]).optional(),
      max_pages: z.number().int().min(1).optional()
    })
    .strict()
    .optional(),
  segments: z.array(z.object({ name: z.string(), pattern: z.string() })).optional()
});

/** @typedef {import("../lib/serializers.js").AuditScheduleRow} AuditScheduleRow */
/** @typedef {Extract<Awaited<ReturnType<typeof ownedSite>>, { host: string }>} OwnedSite */

/** @param {string} host */
const siblingOf = (host) => (host.startsWith("www.") ? host.slice(4) : `www.${host}`);

/** @param {Request} request @param {Env} env */
async function ownedSite(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { error: apiAccessResponse(access) };
  const match = new URL(request.url).pathname.match(PATH);
  const host = match ? claimHostFromInput(decodeURIComponent(match[1])) : "";
  if (!host) return { error: jsonNoStore({ error: "Use a site domain, like example.com." }, 400) };
  const claim = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND host IN (?, ?) AND revoked_at IS NULL
      ORDER BY status = 'verified' DESC, updated_at DESC LIMIT 1`
  )
    .bind(access.ownerEmail, host, siblingOf(host))
    .first();
  if (!claim)
    return {
      error: jsonNoStore(
        { error: `${host} isn't one of your sites. Add it with POST /v1/projects first.`, code: "SITE_NOT_FOUND" },
        404
      )
    };
  return { access, claim, host: String(claim.host) };
}

/** @param {Env} env @param {string} ownerEmail @param {string} host */
async function schedulesFor(env, ownerEmail, host) {
  /** @type {D1Result<AuditScheduleRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE owner_email = ? AND target_host IN (?, ?)
      ORDER BY status = 'active' DESC, updated_at DESC`
  )
    .bind(ownerEmail, host, siblingOf(host))
    .all();
  return rows.results || [];
}

/** @param {Env} env @param {string} ownerEmail */
async function activeScheduleCount(env, ownerEmail) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM audit_schedules WHERE owner_email = ? AND status = 'active'`
  )
    .bind(ownerEmail)
    .first();
  return Number(row?.count || 0);
}

/** @param {Env} env @param {OwnedSite} site @param {number} [status] */
async function settingsResponse(env, site, status = 200) {
  const { access, claim, host } = site;
  const [schedule] = await schedulesFor(env, access.ownerEmail, host);
  const active = schedule?.status === "active";
  const activeCount = await activeScheduleCount(env, access.ownerEmail);
  const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, activeCount);
  const segments = await savedSegments(env, access.ownerEmail, siteKey(host));
  return jsonNoStore(
    {
      ok: true,
      site: host,
      verification: apiProjectResponse(claim),
      weekly_check: {
        enabled: active,
        interval_days: Number(schedule?.interval_days || 7),
        cadence: scheduleCadenceLabel(schedule?.interval_days || 7),
        max_pages: Number(schedule?.max_pages || DEFAULT_CRAWL_PAGES),
        url: schedule?.target_url || `https://${host}/`,
        next_run_at: active ? schedule.next_run_at || "" : "",
        last_run_at: schedule?.last_run_at || "",
        last_report_id: schedule?.last_report_id || "",
        last_error: schedule?.last_error || "",
        paused_at: active ? "" : schedule?.paused_at || ""
      },
      uptime: {
        monitored: active,
        status: active ? schedule.uptime_status || "" : "",
        checked_at: active ? schedule.uptime_checked_at || "" : "",
        down_since: active ? schedule.uptime_down_since || "" : "",
        last_error: active && schedule.uptime_status === "down" ? schedule.uptime_last_error || "" : ""
      },
      expiry: {
        domain_expires_at: schedule?.domain_expires_at || "",
        certificate_expires_at: schedule?.cert_expires_at || "",
        checked_at: schedule?.expiry_checked_at || ""
      },
      segments: { custom: Boolean(segments), segments: segments || [] },
      monitoring: {
        limit: Number(monitoring.limit || 0),
        active: activeCount,
        remaining: Math.max(0, Number(monitoring.limit || 0) - activeCount),
        fastest_interval_days: Number(monitoring.cadenceDays || 7)
      }
    },
    status
  );
}

/** @param {Request} request @param {Env} env */
export async function apiGetSiteSettings(request, env) {
  const site = await ownedSite(request, env);
  if (site.error) return site.error;
  return settingsResponse(env, site);
}

/** @param {Env} env @param {OwnedSite} site @param {{ enabled?: boolean, interval_days?: number, max_pages?: number }} input */
async function updateWeeklyCheck(env, site, input) {
  const { access, host } = site;
  const schedules = await schedulesFor(env, access.ownerEmail, host);
  const current = schedules.find((row) => row.status === "active") || schedules[0] || null;
  const enabled = input.enabled ?? current?.status === "active";
  const now = new Date().toISOString();
  if (!enabled) {
    if (current && current.status !== "active" && (input.interval_days || input.max_pages))
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_schedules SET interval_days = ?, max_pages = ?, updated_at = ? WHERE id = ?`
      )
        .bind(
          clampScheduleInterval(input.interval_days ?? current.interval_days),
          clampPageLimit(input.max_pages ?? current.max_pages),
          now,
          current.id
        )
        .run();
    if (schedules.some((row) => row.status === "active"))
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_schedules SET status = 'paused', paused_at = ?, updated_at = ?
          WHERE owner_email = ? AND target_host IN (?, ?) AND status = 'active'`
      )
        .bind(now, now, access.ownerEmail, host, siblingOf(host))
        .run();
    return null;
  }
  const targetUrl = current?.target_url || `https://${host}/`;
  const authorization = await auditAuthorizationStatus(env, access, targetUrl, { allowLite: true });
  if (!authorization.ok)
    return jsonNoStore({ error: authorization.error, code: authorization.code }, authorization.status || 403);
  const activeCount = await activeScheduleCount(env, access.ownerEmail);
  const wasActive = current?.status === "active";
  const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, activeCount);
  if (!wasActive && activeCount >= Number(monitoring.limit || 0))
    return jsonNoStore(
      {
        error: `Your plan allows ${monitoring.limit} weekly check${monitoring.limit === 1 ? "" : "s"}, and all are in use. Turn one off first.`,
        code: "MONITORING_ENTITLEMENT_LIMIT"
      },
      429
    );
  const intervalDays = clampScheduleInterval(input.interval_days ?? current?.interval_days ?? 7);
  if (intervalDays < Number(monitoring.cadenceDays || 7))
    return jsonNoStore(
      {
        error: `Your plan allows a check every ${monitoring.cadenceDays} days or less often.`,
        code: "MONITORING_CADENCE_LIMIT"
      },
      429
    );
  const requestedPages = clampPageLimit(input.max_pages ?? current?.max_pages ?? DEFAULT_CRAWL_PAGES);
  const maxPages = authorization.lite ? Math.min(DEFAULT_CRAWL_PAGES, requestedPages) : requestedPages;
  if (current) {
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules SET status = 'active', paused_at = NULL, interval_days = ?, max_pages = ?,
        next_run_at = CASE WHEN status = 'active' THEN next_run_at ELSE ? END, updated_at = ? WHERE id = ?`
    )
      .bind(intervalDays, maxPages, now, now, current.id)
      .run();
    return null;
  }
  await insertAuditSchedule(env, {
    id: crypto.randomUUID(),
    owner_email: access.ownerEmail,
    owner_session_hash: "",
    owner_invite_id: "",
    access_mode: "schedule",
    target_url: targetUrl,
    target_host: host,
    max_pages: maxPages,
    interval_days: intervalDays,
    status: "active",
    next_run_at: now,
    created_at: now,
    updated_at: now
  });
  return null;
}

/** @param {Request} request @param {Env} env */
export async function apiUpdateSiteSettings(request, env) {
  const site = await ownedSite(request, env);
  if (site.error) return site.error;
  const parsed = await parseJsonBody(request, SettingsBody);
  if ("error" in parsed) return jsonNoStore(parsed.error, 400);
  const { weekly_check: weeklyCheck, segments } = parsed.data;
  if (!weeklyCheck && !segments) return jsonNoStore({ error: "Send weekly_check, segments or both." }, 400);
  if (segments) {
    const saved = await saveSegments(env, site.access.ownerEmail, siteKey(site.host), segments);
    if ("error" in saved) return jsonNoStore({ error: saved.error, field: "segments" }, 400);
  }
  if (weeklyCheck) {
    const refused = await updateWeeklyCheck(env, site, weeklyCheck);
    if (refused) return refused;
  }
  return settingsResponse(env, site);
}
