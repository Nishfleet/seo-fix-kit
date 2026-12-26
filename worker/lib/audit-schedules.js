import { clampPageLimit } from "../../shared/audit-engine.js";
import { DEFAULT_CRAWL_PAGES } from "../../shared/crawl-depth.js";
import { auditAuthorizationStatus } from "./auth.js";
import { monitoringAccessForOwner } from "./offers.js";
import { isoDaysFromDate, safeHostname } from "./text.js";
import { nextScheduledRun } from "./workspace-settings.js";
import { trustedAccessMode } from "./founder-access.js";

/** @typedef {{ id: string, owner_email: string, owner_session_hash: string | null, owner_invite_id?: string | null, access_mode: string, target_url: string, target_host: string, max_pages: number, interval_days: number, status: string, next_run_at: string, created_at: string, updated_at: string }} AuditScheduleDraft */
/** @typedef {{ schedule_id?: string | null, access_mode?: string, owner_email?: string, target_host?: string, target_url?: string, owner_session_hash?: string, owner_invite_id?: string | null, max_pages?: number }} AutoEnableJob */

async function insertAuditSchedule(/** @type {Env} */ env, /** @type {AuditScheduleDraft} */ schedule) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO audit_schedules (id, owner_email, owner_session_hash, owner_invite_id, access_mode, target_url,
      target_host, max_pages, interval_days, status, next_run_at, last_run_at, last_job_id, last_report_id,
      last_error, created_at, updated_at, paused_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      schedule.id,
      schedule.owner_email,
      schedule.owner_session_hash,
      schedule.owner_invite_id || null,
      schedule.access_mode,
      schedule.target_url,
      schedule.target_host,
      schedule.max_pages,
      schedule.interval_days,
      schedule.status,
      schedule.next_run_at,
      null,
      null,
      null,
      null,
      schedule.created_at,
      schedule.updated_at,
      null
    )
    .run();
}

async function autoEnableWeeklyCheck(
  /** @type {Env} */ env,
  /** @type {AutoEnableJob} */ job,
  /** @type {string} */ completedAt
) {
  if (job.schedule_id || job.access_mode === "api" || !job.owner_email) return null;
  try {
    const host = job.target_host || safeHostname(job.target_url);
    if (!host) return null;
    const existing = await env.WAITLIST_DB.prepare(
      `SELECT id FROM audit_schedules WHERE owner_email = ? AND lower(target_host) = lower(?) LIMIT 1`
    )
      .bind(job.owner_email, host)
      .first();
    if (existing?.id) return null;
    const active = await env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM audit_schedules WHERE owner_email = ? AND status = 'active'`
    )
      .bind(job.owner_email)
      .first();
    const activeCount = Number(active?.count || 0);
    const anySchedule = await env.WAITLIST_DB.prepare(`SELECT id FROM audit_schedules WHERE owner_email = ? LIMIT 1`)
      .bind(job.owner_email)
      .first();
    const access = {
      ownerEmail: job.owner_email,
      sessionHash: job.owner_session_hash || "",
      inviteId: job.owner_invite_id || "",
      accessMode: await trustedAccessMode(env, job.owner_email, job.access_mode || "invite")
    };
    const authorization = await auditAuthorizationStatus(env, access, /** @type {string} */ (job.target_url), {
      allowLite: true
    });
    if (!authorization.ok || (anySchedule?.id && authorization.lite)) return null;
    const monitoring = await monitoringAccessForOwner(env, job.owner_email, activeCount);
    if (Number(monitoring.limit || 0) <= activeCount) return null;
    const scheduleId = crypto.randomUUID();
    const schedule = {
      id: scheduleId,
      owner_email: job.owner_email,
      owner_session_hash: access.sessionHash,
      owner_invite_id: access.inviteId,
      access_mode: access.accessMode,
      target_url: /** @type {string} */ (job.target_url),
      target_host: host,
      max_pages: authorization.lite
        ? Math.min(DEFAULT_CRAWL_PAGES, clampPageLimit(job.max_pages || 10))
        : clampPageLimit(job.max_pages || 10),
      interval_days: 7,
      status: "active",
      next_run_at: await nextScheduledRun(
        env,
        { id: scheduleId, owner_email: job.owner_email, target_host: job.target_host },
        isoDaysFromDate(completedAt, 7)
      ),
      created_at: completedAt,
      updated_at: completedAt
    };
    await insertAuditSchedule(env, schedule);
    return schedule;
  } catch (error) {
    console.error("Automatic weekly check was not turned on", error);
    return null;
  }
}

export { autoEnableWeeklyCheck, insertAuditSchedule };
