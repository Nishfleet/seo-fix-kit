import { CLIENT_REPORT_SEND_STORE, activeRecipients, claimClientSend, sendClientReports } from "./client-reports.js";
import { deliveryReport, recordEmailFailure, releaseExpiredEmailClaims, settleEmail } from "./email-claims.js";
import { publishedClientSummary } from "./client-summary.js";
import { reportJsonForRow } from "./report-data.js";
import { parseJson } from "./text.js";
import { primaryVerifiedReportDomain, reportBrandingForOwner } from "./report-branding.js";

export const HOLD_HOURS = 72;
export const SUMMARY_FALLBACKS = ["send", "skip"];

/** @typedef {import("./client-reports.js").ClientSchedule} ClientSchedule */
/** @typedef {import("./client-reports.js").ClientReport} ClientReport */
/** @typedef {import("./client-reports.js").ClientSummary} ClientSummary */
/** @typedef {import("./client-reports.js").ClientDelivery} ClientDelivery */
/** @typedef {import("./client-reports.js").ClientSendOutcome & { summaryIncluded?: boolean }} ClientSendResult */
/** @typedef {{ id: string, report_json: string | null, target_host: string | null, url: string | null }} ClientReportRow The audit_reports columns a client report send reads */

/** @param {unknown} host */
const hostVariants = (host) => {
  const bare = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return [bare, `www.${bare}`];
};

/** @param {Env} env
 * @param {{ schedule: ClientSchedule, report: ClientReport, appOrigin: string, summary?: ClientSummary | null, resend?: boolean, retryEmails?: string[] | null, now?: string }} input */
export async function deliverClientReport(
  env,
  { schedule, report, appOrigin, summary = null, resend = false, retryEmails = null, now = undefined }
) {
  const domain = await primaryVerifiedReportDomain(env, schedule.owner_email);
  return sendClientReports(env, {
    schedule,
    report,
    appOrigin,
    branding: await reportBrandingForOwner(env, schedule.owner_email),
    shareOrigin: domain?.domain ? `https://${domain.domain}` : "",
    summary,
    resend,
    retryEmails,
    ...(now ? { now } : {})
  });
}

/** @param {Env} env
 * @param {{ schedule: ClientSchedule, row: ClientReportRow, appOrigin: string, resend?: boolean, retryEmails?: string[] | null, now?: string }} input */
async function deliverReportRow(
  env,
  { schedule, row, appOrigin, resend = false, retryEmails = null, now = undefined }
) {
  const report = { ...parseJson(await reportJsonForRow(env, row), {}), id: row.id };
  const summary = await publishedClientSummary(env, row.id);
  const result = await deliverClientReport(env, { schedule, report, appOrigin, summary, resend, retryEmails, now });
  return { ...result, summaryIncluded: Boolean(summary) };
}

/** @param {Env} env @param {{ id: string }} schedule @param {string} reportId @param {string} [now] */
export async function holdClientReport(env, schedule, reportId, now = new Date().toISOString()) {
  await env.WAITLIST_DB.prepare(
    `UPDATE audit_schedules SET pending_client_report_id = ?, pending_client_since = ? WHERE id = ?`
  )
    .bind(reportId, now, schedule.id)
    .run();
}

/** @param {Env} env @param {string} scheduleId @param {string} reportId */
async function clearHold(env, scheduleId, reportId) {
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE audit_schedules SET pending_client_report_id = NULL, pending_client_since = NULL WHERE id = ?
      AND pending_client_report_id = ?`
  )
    .bind(scheduleId, reportId)
    .run();
  return Number(result.meta?.changes || 0) === 1;
}

/** @param {Env} env @param {string} owner @param {unknown} host @returns {Promise<ClientSchedule | null>} */
export async function clientScheduleFor(env, owner, host) {
  if (!host) return null;
  const [first, second] = hostVariants(host);
  return env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE owner_email = ? AND target_host IN (?, ?) AND status = 'active'
      ORDER BY pending_client_report_id IS NOT NULL DESC, updated_at DESC LIMIT 1`
  )
    .bind(owner, first, second)
    .first();
}

/** @param {ClientSchedule | null} schedule @param {string} [reportId] */
export function clientEmailState(schedule, reportId = "") {
  const recipients = schedule ? activeRecipients(schedule).map((item) => item.email) : [];
  return {
    recipients,
    held: Boolean(schedule?.pending_client_report_id && schedule.pending_client_report_id === reportId),
    heldSince: schedule?.pending_client_report_id === reportId && reportId ? schedule.pending_client_since || "" : "",
    fallback: SUMMARY_FALLBACKS.includes(/** @type {string} */ (schedule?.client_summary_fallback))
      ? /** @type {ClientSchedule} includes() found its fallback, so schedule is set */ (schedule)
          .client_summary_fallback
      : "send"
  };
}

/** @param {Env} env @param {{ owner: string, row: ClientReportRow, appOrigin: string, schedule?: ClientSchedule | null, resend?: boolean }} input
 * @returns {Promise<ClientSendResult>} */
export async function sendReportToClients(env, { owner, row, appOrigin, schedule = null, resend = false }) {
  const target = schedule || (await clientScheduleFor(env, owner, row.target_host));
  if (!target || !activeRecipients(target).length) return { sent: 0, reason: "no-recipients" };
  const result = await deliverReportRow(env, { schedule: target, row, appOrigin, resend });
  if (target.pending_client_report_id) await clearHold(env, target.id, target.pending_client_report_id);
  return result;
}

/** @param {Env} env @param {{ now?: number, appOrigin?: string }} [options] */
export async function releaseHeldClientReports(env, { now = Date.now(), appOrigin = "https://seofixkit.com" } = {}) {
  const cutoff = new Date(now - HOLD_HOURS * 3_600_000).toISOString();
  /** @type {D1Result<ClientSchedule & { pending_client_report_id: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE pending_client_report_id IS NOT NULL AND pending_client_since < ? LIMIT 50`
  )
    .bind(cutoff)
    .all();
  let sent = 0;
  for (const schedule of results) {
    const reportId = schedule.pending_client_report_id;
    if (!(await clearHold(env, schedule.id, reportId))) continue;
    if (schedule.client_summary_fallback === "skip" || schedule.status !== "active") continue;
    /** @type {ClientReportRow | null} */
    const row = await env.WAITLIST_DB.prepare(
      `SELECT id, report_json, target_host, url FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
    )
      .bind(reportId, schedule.owner_email)
      .first();
    if (!row) continue;
    const result = await sendReportToClients(env, { owner: schedule.owner_email, row, appOrigin, schedule }).catch(
      (error) => {
        console.error("Held client report failed", schedule.id, error);
        return { sent: 0 };
      }
    );
    sent += Number(result.sent || 0);
  }
  return { checked: results.length, sent };
}

const RETRY_BATCH = 50;
const GONE_REASONS = new Set(["no-recipients", "not-agency", "gone"]);

/** @description Drops, or fails, the due retries a run couldn't send. Each is claimed first, so a send in flight is left alone.
 * @param {any} env
 * @param {{ schedule_id: string, report_id: string, owner_email: string, email: string }[]} rows
 * @param {string} reason
 * @param {Date} now
 */
async function settleUnsent(env, rows, reason, now) {
  /** @type {ClientDelivery[]} */
  const results = [];
  for (const row of rows) {
    const claim = await claimClientSend(env, {
      schedule: { id: row.schedule_id, owner_email: row.owner_email },
      reportId: row.report_id,
      email: row.email,
      now: now.toISOString()
    });
    if (!claim) continue;
    if (GONE_REASONS.has(reason)) {
      await settleEmail(env.WAITLIST_DB, claim, "skipped", reason, CLIENT_REPORT_SEND_STORE);
      continue;
    }
    const error = new Error(`Client report not sent: ${reason}`);
    const status = await recordEmailFailure(env.WAITLIST_DB, claim, error, CLIENT_REPORT_SEND_STORE);
    results.push({ email: row.email, status, error: error.message });
  }
  return results;
}

/** @description Sends again the client report emails whose last try failed with a retryable error once their backoff is over, and turns claims whose lease ran out back into retries first, the way the lifecycle emails do. A client who got the report is never emailed again; a client no longer on the schedule, or a report or schedule that is gone, drops the retry.
 * @param {any} env
 * @param {{ now?: Date, appOrigin?: string }} [options]
 */
export async function retryClientReportSends(env, { now = new Date(), appOrigin = "https://seofixkit.com" } = {}) {
  const report = deliveryReport("Client report retries");
  await releaseExpiredEmailClaims(env.WAITLIST_DB, now, CLIENT_REPORT_SEND_STORE);
  /** @type {D1Result<{ schedule_id: string, report_id: string, owner_email: string, email: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT schedule_id, report_id, owner_email, email FROM client_report_sends WHERE status = 'retry'
      AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?`
  )
    .bind(now.toISOString(), RETRY_BATCH)
    .all();
  /** @type {Map<string, (typeof results)[number][]>} */
  const groups = new Map();
  for (const row of results) {
    const key = `${row.schedule_id}\n${row.report_id}`;
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  for (const rows of groups.values()) {
    const [{ schedule_id: scheduleId, report_id: reportId, owner_email: owner }] = rows;
    const label = `report ${reportId}`;
    try {
      /** @type {ClientSchedule | null} */
      const schedule = await env.WAITLIST_DB.prepare(
        `SELECT * FROM audit_schedules WHERE id = ? AND owner_email = ? AND status = 'active' LIMIT 1`
      )
        .bind(scheduleId, owner)
        .first();
      /** @type {ClientReportRow | null} */
      const row = schedule
        ? await env.WAITLIST_DB.prepare(
            `SELECT id, report_json, target_host, url FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
          )
            .bind(reportId, owner)
            .first()
        : null;
      /** @type {ClientSendResult} */
      const result = row
        ? await deliverReportRow(env, {
            schedule: /** @type {ClientSchedule} row is only read for a schedule */ (schedule),
            row,
            appOrigin,
            retryEmails: rows.map((item) => item.email),
            now: now.toISOString()
          })
        : { sent: 0, reason: "gone", deliveries: [] };
      const tried = new Set((result.deliveries || []).map((item) => item.email));
      const unsent = await settleUnsent(
        env,
        rows.filter((item) => !tried.has(item.email)),
        result.reason || "gone",
        now
      );
      for (const delivery of [...(result.deliveries || []), ...unsent]) report.record(label, delivery);
    } catch (error) {
      report.jobFailed(label, error);
    }
  }
  report.throwIfFailed();
  return { checked: groups.size, sent: report.sent.length };
}
