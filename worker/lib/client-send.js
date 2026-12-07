import { activeRecipients, sendClientReports } from "./client-reports.js";
import { publishedClientSummary } from "./client-summary.js";
import { reportJsonForRow } from "./report-data.js";
import { parseJson } from "./text.js";
import { primaryVerifiedReportDomain, reportBrandingForOwner } from "../routes/shares.js";

export const HOLD_HOURS = 72;
export const SUMMARY_FALLBACKS = ["send", "skip"];

const hostVariants = (host) => {
  const bare = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return [bare, `www.${bare}`];
};

export async function deliverClientReport(env, { schedule, report, appOrigin, summary = null }) {
  const domain = await primaryVerifiedReportDomain(env, schedule.owner_email);
  return sendClientReports(env, {
    schedule,
    report,
    appOrigin,
    branding: await reportBrandingForOwner(env, schedule.owner_email),
    shareOrigin: domain?.domain ? `https://${domain.domain}` : "",
    summary
  });
}

export async function holdClientReport(env, schedule, reportId, now = new Date().toISOString()) {
  await env.WAITLIST_DB.prepare(
    `UPDATE audit_schedules SET pending_client_report_id = ?, pending_client_since = ? WHERE id = ?`
  )
    .bind(reportId, now, schedule.id)
    .run();
}

async function clearHold(env, scheduleId, reportId) {
  await env.WAITLIST_DB.prepare(
    `UPDATE audit_schedules SET pending_client_report_id = NULL, pending_client_since = NULL WHERE id = ?
      AND pending_client_report_id = ?`
  )
    .bind(scheduleId, reportId)
    .run();
}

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

export function clientEmailState(schedule, reportId = "") {
  const recipients = schedule ? activeRecipients(schedule).map((item) => item.email) : [];
  return {
    recipients,
    held: Boolean(schedule?.pending_client_report_id && schedule.pending_client_report_id === reportId),
    heldSince: schedule?.pending_client_report_id === reportId && reportId ? schedule.pending_client_since || "" : "",
    fallback: SUMMARY_FALLBACKS.includes(schedule?.client_summary_fallback) ? schedule.client_summary_fallback : "send"
  };
}

export async function sendReportToClients(env, { owner, row, appOrigin, schedule = null }) {
  const target = schedule || (await clientScheduleFor(env, owner, row.target_host));
  if (!target || !activeRecipients(target).length) return { sent: 0, reason: "no-recipients" };
  const report = { ...parseJson(await reportJsonForRow(env, row), {}), id: row.id };
  const summary = await publishedClientSummary(env, row.id);
  const result = await deliverClientReport(env, { schedule: target, report, appOrigin, summary });
  if (target.pending_client_report_id) await clearHold(env, target.id, target.pending_client_report_id);
  return { ...result, summaryIncluded: Boolean(summary) };
}

export async function releaseHeldClientReports(env, { now = Date.now(), appOrigin = "https://seofixkit.com" } = {}) {
  const cutoff = new Date(now - HOLD_HOURS * 3_600_000).toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE pending_client_report_id IS NOT NULL AND pending_client_since < ? LIMIT 50`
  )
    .bind(cutoff)
    .all();
  let sent = 0;
  for (const schedule of results) {
    const reportId = schedule.pending_client_report_id;
    if (schedule.client_summary_fallback === "skip" || schedule.status !== "active") {
      await clearHold(env, schedule.id, reportId);
      continue;
    }
    const row = await env.WAITLIST_DB.prepare(
      `SELECT id, report_json, target_host, url FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
    )
      .bind(reportId, schedule.owner_email)
      .first();
    if (!row) {
      await clearHold(env, schedule.id, reportId);
      continue;
    }
    const result = await sendReportToClients(env, { owner: schedule.owner_email, row, appOrigin, schedule }).catch(
      (error) => {
        console.error("Held client report failed", schedule.id, error);
        return { sent: 0 };
      }
    );
    if (!result.sent) await clearHold(env, schedule.id, reportId);
    sent += Number(result.sent || 0);
  }
  return { checked: results.length, sent };
}
