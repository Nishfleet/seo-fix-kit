/** @description Running due audit schedules on the cron tick within the plan limit, and rerunning the audits behind paid fix packs. */
import { clampPageLimit } from "../../../shared/audit-engine.js";
import { DEFAULT_CRAWL_PAGES } from "../../../shared/crawl-depth.js";
import { monitoringAccessForOwner } from "../../lib/offers.js";
import { cleanText, isoDaysFromDate, parseJson } from "../../lib/text.js";
import { rerunPaidFixPacks } from "../../lib/fix-pack-delivery.js";
import { hasFounderAccess, trustedAccessMode } from "../../lib/founder-access.js";
import { lastCrawlSettingsRow } from "./common.js";
import { activeAuditJobForTarget, createAuditJob } from "./jobs.js";
import { enqueueAuditJob } from "./process.js";

/** @param {Env} env */
export async function runDueAuditSchedules(env) {
  const now = new Date().toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM audit_schedules
     WHERE status = 'active'
       AND next_run_at <= ?
     ORDER BY next_run_at ASC
     LIMIT ?`
  )
    .bind(now, SCHEDULES_PER_TICK)
    .all();

  const queue = [...rows.results];
  const tick = { queueDown: false };
  const lane = async () => {
    while (queue.length)
      await runAuditSchedule(env, /** @type {ScheduleRow | undefined} */ (/** @type {unknown} */ (queue.shift())), {
        tick
      });
  };
  await Promise.all(Array.from({ length: Math.min(SCHEDULE_LANES, queue.length) }, lane));
}

const SCHEDULES_PER_TICK = 60;

const SCHEDULE_LANES = 6;

export const SCHEDULE_PLAN_PAUSED =
  "Paused: this site is over your plan's weekly check limit. Upgrade or turn off weekly checks on another site.";

/** @typedef {import("../../lib/client-reports.js").ClientSchedule & { owner_email: string, target_url: string, access_mode?: string, max_pages?: number | null, owner_session_hash?: string, owner_invite_id?: string, created_at?: string }} ScheduleRow An audit_schedules row */

/** @param {Env} env
 * @param {ScheduleRow} schedule */
async function scheduleWithinPlan(env, schedule) {
  if (await hasFounderAccess(env, schedule.owner_email, schedule.access_mode)) return true;
  const monitoring = await monitoringAccessForOwner(env, schedule.owner_email);
  const ahead = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM audit_schedules WHERE owner_email = ? AND status = 'active' AND
      (created_at < ? OR (created_at = ? AND id < ?))`
  )
    .bind(schedule.owner_email, schedule.created_at, schedule.created_at, schedule.id)
    .first();
  return Number(ahead?.count || 0) < Number(monitoring.limit || 0);
}

/** @param {Env} env
 * @param {ScheduleRow | undefined} schedule
 * @param {{ tick?: { queueDown: boolean } | null }} [options] */
export async function runAuditSchedule(env, schedule, { tick = null } = {}) {
  if (!schedule?.id) return null;
  const now = new Date().toISOString();
  if (!(await scheduleWithinPlan(env, schedule))) {
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules SET last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?`
    )
      .bind(SCHEDULE_PLAN_PAUSED, isoDaysFromDate(now, 1), now, schedule.id)
      .run();
    return { skipped: "plan" };
  }
  const access = {
    ownerEmail: schedule.owner_email,
    sessionHash: schedule.owner_session_hash || "",
    inviteId: schedule.owner_invite_id || "",
    accessMode: await trustedAccessMode(env, schedule.owner_email, schedule.access_mode || "schedule")
  };

  const lastRules = await env.WAITLIST_DB.prepare(
    `SELECT extraction_rules_json FROM audit_jobs
     WHERE owner_email = ? AND target_url = ? AND extraction_rules_json != '[]'
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(access.ownerEmail, schedule.target_url)
    .first();
  const extractionRules = parseJson(lastRules?.extraction_rules_json, []);
  const lastCrawl = await lastCrawlSettingsRow(env, access.ownerEmail, schedule.target_url);
  const crawlSettings = parseJson(lastCrawl?.crawl_settings_json, null);
  const existing = await activeAuditJobForTarget(
    env,
    access,
    schedule.target_url,
    [],
    [],
    {},
    [],
    0,
    schedule.max_pages || 10,
    extractionRules,
    crawlSettings
  );
  if (existing?.id) {
    const retryAt = isoDaysFromDate(now, 1);
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules
       SET last_error = ?, next_run_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind("Skipped because an audit is already queued or running for this URL.", retryAt, now, schedule.id)
      .run();
    return null;
  }

  try {
    const job = await createAuditJob(env, access, schedule.target_url, clampPageLimit(schedule.max_pages || 10), {
      scheduleId: schedule.id,
      extractionRules,
      crawlSettings,
      crawlAuthSealed: lastCrawl?.crawl_auth_sealed || ""
    });
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules
       SET last_run_at = ?, last_job_id = ?, last_error = NULL, next_run_at = max(next_run_at, ?), updated_at = ?
       WHERE id = ?`
    )
      .bind(now, job.id, isoDaysFromDate(now, 1), now, schedule.id)
      .run();
    await enqueueAuditJob(
      env,
      null,
      job.id,
      String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"),
      /** @type {Parameters<typeof enqueueAuditJob>[4]} */ (/** @type {unknown} */ ({ tick }))
    );
    return job.id;
  } catch (error) {
    const retryAt = isoDaysFromDate(now, 1);
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules
       SET last_error = ?, next_run_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        cleanText(/** @type {Error} */ (error)?.message || "Scheduled audit failed.", 260),
        retryAt,
        new Date().toISOString(),
        schedule.id
      )
      .run();
    return null;
  }
}

/** @param {Env} env */
export async function rerunFixPackAudits(env, options = {}) {
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com");
  return rerunPaidFixPacks(env, {
    ...options,
    startAudit: async (fixRequest) => {
      const original = await env.WAITLIST_DB.prepare(`SELECT max_pages FROM audit_jobs WHERE report_id = ? LIMIT 1`)
        .bind(fixRequest.report_id)
        .first();
      const job = await createAuditJob(
        env,
        { ownerEmail: fixRequest.owner_email, accessMode: "schedule" },
        fixRequest.target_url,
        clampPageLimit(original?.max_pages || DEFAULT_CRAWL_PAGES)
      );
      await enqueueAuditJob(env, null, job.id, appOrigin);
      return job;
    }
  });
}
