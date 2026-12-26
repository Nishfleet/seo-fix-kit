/** @description Cleaning up stuck audit jobs: failing running jobs that went stale, expiring old queued jobs and resending queued jobs that were never picked up. */
import { isoDaysFromDate, isoSecondsFromNow } from "../../lib/text.js";
import { AUDIT_JOB_RUNNING_STALE_MINUTES, auditCheckpointKey } from "./common.js";
import { enqueueAuditJob } from "./process.js";

export const AUDIT_JOB_QUEUED_STALE_MINUTES = 10;

export const AUDIT_JOB_TIMEOUT_MESSAGE = "The audit timed out before finishing. Run it again.";

/** @param {Env} env */
export async function failStaleRunningAuditJobs(env, ownerEmail = "") {
  const cutoff = isoSecondsFromNow(-AUDIT_JOB_RUNNING_STALE_MINUTES * 60);
  let where = `status = 'running' AND started_at IS NOT NULL AND started_at < ?`;
  const params = [cutoff];
  if (ownerEmail) {
    where += " AND owner_email = ?";
    params.push(ownerEmail);
  }
  const rows = await env.WAITLIST_DB.prepare(`SELECT id, schedule_id FROM audit_jobs WHERE ${where} LIMIT 25`)
    .bind(...params)
    .all();
  let failedCount = 0;
  for (const job of rows.results) {
    const now = new Date().toISOString();
    const updated = await env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs
       SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND status = 'running' AND started_at < ?`
    )
      .bind(AUDIT_JOB_TIMEOUT_MESSAGE, now, now, job.id, cutoff)
      .run();
    if (Number(updated?.meta?.changes || 0) !== 1) continue;
    failedCount += 1;
    if (job.schedule_id) {
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_schedules SET last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?`
      )
        .bind(AUDIT_JOB_TIMEOUT_MESSAGE, isoDaysFromDate(now, 1), now, job.schedule_id)
        .run();
    }
  }
  return failedCount;
}

const AUDIT_JOB_QUEUED_MAX_AGE_HOURS = 12;

const QUEUED_RESENDS_PER_TICK = 20;

const AUDIT_QUEUE_EXPIRED_MESSAGE =
  "This audit never started because our audit queue was unavailable for too long. Run it again.";

/** @param {Env} env */
export async function failExpiredQueuedAuditJobs(env) {
  const cutoff = isoSecondsFromNow(-AUDIT_JOB_QUEUED_MAX_AGE_HOURS * 60 * 60);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, schedule_id FROM audit_jobs
     WHERE status = 'queued' AND COALESCE(updated_at, created_at) < ?
     ORDER BY created_at ASC
     LIMIT 25`
  )
    .bind(cutoff)
    .all();
  let failed = 0;
  for (const job of rows.results) {
    const now = new Date().toISOString();
    const updated = await env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND status = 'queued'`
    )
      .bind(AUDIT_QUEUE_EXPIRED_MESSAGE, now, now, job.id)
      .run();
    if (Number(updated?.meta?.changes || 0) !== 1) continue;
    failed += 1;
    await env.REPORTS?.delete(auditCheckpointKey(/** @type {string} */ (job.id))).catch(() => {});
    if (job.schedule_id) {
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_schedules SET last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?`
      )
        .bind(AUDIT_QUEUE_EXPIRED_MESSAGE, isoDaysFromDate(now, 1), now, job.schedule_id)
        .run();
    }
  }
  return failed;
}

/** @param {Env} env */
export async function resumeStaleQueuedAuditJobs(env, context = /** @type {{ appOrigin?: string }} */ ({})) {
  await failExpiredQueuedAuditJobs(env);
  if (!env.AUDIT_QUEUE) return 0;
  const cutoff = isoSecondsFromNow(-AUDIT_JOB_QUEUED_STALE_MINUTES * 60);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id FROM audit_jobs
     WHERE status = 'queued' AND COALESCE(enqueued_at, created_at) < ?
     ORDER BY COALESCE(enqueued_at, created_at) ASC
     LIMIT ?`
  )
    .bind(cutoff, QUEUED_RESENDS_PER_TICK)
    .all();
  const tick = { queueDown: false };
  let resumed = 0;
  for (const job of rows.results) {
    if (
      !(await enqueueAuditJob(
        env,
        null,
        /** @type {string} */ (job.id),
        context.appOrigin || "https://seofixkit.com",
        /** @type {Parameters<typeof enqueueAuditJob>[4]} */ (/** @type {unknown} */ ({ tick }))
      ))
    )
      break;
    resumed += 1;
  }
  return resumed;
}
