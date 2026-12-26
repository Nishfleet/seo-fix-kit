/** @description The steps after an audit report is saved: client summaries and emails, alerts, webhooks, schedules and other follow-up work. */
import { activeRecipients, summaryReviewMessage } from "../../lib/client-reports.js";
import { publishedClientSummary } from "../../lib/client-summary.js";
import { deliverClientReport, holdClientReport } from "../../lib/client-send.js";
import { hasAgencyWorkspace } from "../../lib/paid-features.js";
import { sendWorkerEmail } from "../../lib/email.js";
import { hasFullReportAccess } from "../../lib/plan-access.js";
import { teaseReport } from "../../../shared/report-teaser.js";
import { apiAuditResponse, apiReportResponse } from "../../lib/serializers.js";
import { isoDaysFromDate, safeHostname } from "../../lib/text.js";
import { deliverApiWebhooks } from "../../lib/webhooks.js";
import { deliverRankAlerts } from "../../lib/rank-alerts.js";
import { hasRankMoves } from "../../../shared/serp-insights.js";
import { deployAuditFinished } from "../../lib/deploy-hooks.js";
import { autoEnableWeeklyCheck } from "../../lib/audit-schedules.js";
import { nextScheduledRun } from "../../lib/workspace-settings.js";
import { deliverFixPacksForReport } from "../../lib/fix-pack-delivery.js";
import { sendAuditCompletedEmail } from "../../lib/audit-emails.js";
import { isServedErrorReport } from "../../../shared/served-error.js";
import { submitFixedPagesToBing } from "../../lib/bing-webmaster.js";
import { alertProfileLostLinks, alertProfileNewLinks, linkStateFor } from "../../lib/profile-lost-links.js";
import { pushGhlSummaryForHost } from "../../lib/gohighlevel.js";
import { logServerError, runIsolatedSteps } from "../../lib/server-errors.js";

/** @typedef {{ domain?: string, device?: string, drops?: { rows?: Parameters<typeof deliverRankAlerts>[2]["drops"], moves?: Parameters<typeof deliverRankAlerts>[2]["moves"], threshold?: number } }} RankTracking What rank tracking found for this audit */
/** @typedef {import("../../lib/client-reports.js").ClientSchedule} ScheduleRow An audit_schedules row */
/** @typedef {import("../../lib/client-reports.js").ClientReport & import("../../lib/audit-emails.js").AuditEmailReport & { id: string, linkProfile?: Parameters<typeof linkStateFor>[1] & { status?: string } }} SavedReport The report this job saved */
/** @typedef {NonNullable<Parameters<typeof apiAuditResponse>[0]> & import("../../lib/audit-emails.js").AuditEmailJob & { owner_email: string, target_host: string, schedule_id?: string | null, access_mode?: string }} JobRow An audit_jobs row */

/** @description Drafts the client summary for a scheduled report and tells the agency when there is one to review. In
 * review mode with clients to email (`hold`), the agency is told even when there is no summary, because the site was
 * unreachable or the draft failed, since the report email waits for them either way.
 * @param {Env} env
 * @param {{ schedule: ScheduleRow, report: SavedReport, appOrigin: string, hold?: boolean }} input1 */
async function draftClientSummaryStep(env, { schedule, report, appOrigin, hold = false }) {
  if (!["review", "publish"].includes(/** @type {string} */ (schedule.client_summary_mode))) return null;
  const unreachable = isServedErrorReport(report);
  const { draftScheduledSummary } = await import("../agency/client-summaries.js");
  const drafted = unreachable
    ? null
    : await draftScheduledSummary(env, {
        schedule,
        report: /** @type {Parameters<typeof draftScheduledSummary>[1]["report"]} the saved report_json */ (report)
      }).catch(async (error) => {
        await logServerError(env, "post-audit:clientSummary", error);
        return null;
      });
  const toReview = drafted && !drafted.published;
  if (toReview || (hold && !drafted && (await hasAgencyWorkspace(env, schedule.owner_email)))) {
    const message = summaryReviewMessage({
      clientName: schedule.client_name || "",
      host: schedule.target_host || safeHostname(report.url || ""),
      headline: drafted?.summary.headline || "",
      reviewUrl: `${appOrigin}/beta/reports/${encodeURIComponent(report.id)}#client-summary`,
      held: hold,
      fallback: schedule.client_summary_fallback === "skip" ? "skip" : "send",
      missing: drafted ? "" : unreachable ? "unreachable" : "unfinished"
    });
    await sendWorkerEmail(env, { to: schedule.owner_email, ...message }).catch((error) =>
      logServerError(env, "post-audit:clientSummaryEmail", error)
    );
  }
  return drafted;
}

/** @param {Env} env
 * @param {{ jobId: string, row: JobRow, saved: SavedReport, completedAt: string, rankTracking: RankTracking | null | undefined, context: { appOrigin?: string } }} input1 */
export async function runPostAuditSteps(env, { jobId, row, saved, completedAt, rankTracking, context }) {
  const appOrigin = context.appOrigin || "https://seofixkit.com";
  /** @type {ScheduleRow | null} */
  let schedule = null;
  /** @type {Awaited<ReturnType<typeof autoEnableWeeklyCheck>> | null} */
  let autoSchedule = null;
  let fullAccess = false;
  /** @type {Awaited<ReturnType<typeof deployAuditFinished>> | null} */
  let deploy = null;
  const completedAudit = apiAuditResponse({
    ...row,
    status: "completed",
    report_id: saved.id,
    completed_at: completedAt,
    updated_at: completedAt
  });
  /** @type {Array<[string, () => unknown]>} */
  const steps = [];
  if (row.schedule_id) {
    steps.push(
      [
        "loadSchedule",
        async () => {
          schedule = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_schedules WHERE id = ? LIMIT 1`)
            .bind(row.schedule_id)
            .first();
        }
      ],
      [
        "clientReports",
        async () => {
          if (!schedule) return;
          const recipients = activeRecipients(schedule).length;
          const hold = schedule.client_summary_mode === "review" && recipients > 0;
          const drafted = await draftClientSummaryStep(env, { schedule, report: saved, appOrigin, hold });
          if (!recipients) return;
          if (hold && !drafted?.published) {
            await holdClientReport(env, schedule, saved.id, completedAt);
            return;
          }
          await deliverClientReport(env, {
            schedule,
            report: saved,
            appOrigin,
            summary: drafted?.published
              ? /** @type {import("../../lib/client-reports.js").ClientSummary | null} */ (
                  await publishedClientSummary(env, saved.id, drafted.language)
                )
              : null
          });
        }
      ],
      [
        "scheduleUpdate",
        async () => {
          const fallbackNext = isoDaysFromDate(completedAt, Number(schedule?.interval_days || 7));
          const nextRun = schedule
            ? await nextScheduledRun(env, schedule, fallbackNext).catch(async (error) => {
                await logServerError(env, `post-audit:nextScheduledRun`, error);
                return fallbackNext;
              })
            : fallbackNext;
          await env.WAITLIST_DB.prepare(
            `UPDATE audit_schedules
             SET last_report_id = ?, last_error = NULL, next_run_at = ?, updated_at = ?
             WHERE id = ?`
          )
            .bind(saved.id, nextRun, completedAt, row.schedule_id)
            .run();
        }
      ]
    );
  }
  steps.push(
    [
      "autoWeeklyCheck",
      async () => {
        autoSchedule = await autoEnableWeeklyCheck(
          env,
          /** @type {Parameters<typeof autoEnableWeeklyCheck>[1]} the same audit_jobs row */ (row),
          completedAt
        );
      }
    ],
    [
      "fixPackDelivery",
      () =>
        deliverFixPacksForReport(
          env,
          { id: saved.id, owner_email: row.owner_email, target_host: row.target_host },
          appOrigin
        )
    ],
    ["completionEmail", () => sendAuditCompletedEmail(env, { job: row, autoSchedule, report: saved, appOrigin })],
    [
      "bingSubmit",
      () => submitFixedPagesToBing(env, row, /** @type {Parameters<typeof submitFixedPagesToBing>[2]} */ (saved))
    ],
    [
      "reportAccess",
      async () => {
        fullAccess = Boolean(await hasFullReportAccess(env, { ownerEmail: row.owner_email }, saved.id));
      }
    ],
    [
      "deploySummary",
      async () => {
        deploy = await deployAuditFinished(
          env,
          jobId,
          /** @type {Parameters<typeof deployAuditFinished>[2]} */ (saved)
        );
      }
    ],
    [
      "auditCompletedWebhook",
      () =>
        deliverApiWebhooks(env, row.owner_email, "audit.completed", {
          audit: completedAudit,
          report: fullAccess
            ? apiReportResponse(/** @type {Parameters<typeof apiReportResponse>[0]} */ (saved))
            : teaseReport(saved),
          ...(deploy ? { deploy } : {})
        })
    ],
    [
      "criticalChangeWebhook",
      async () => {
        const pageChanges = saved.reportDelta?.pageChanges;
        if (!fullAccess || !pageChanges || !(Number(pageChanges.criticalCount || 0) > 0)) return;
        await deliverApiWebhooks(env, row.owner_email, "page.critical_change", {
          audit: completedAudit,
          report_id: saved.id,
          url: saved.url,
          critical: pageChanges.critical,
          critical_count: pageChanges.criticalCount
        });
      }
    ],
    [
      "rankAlerts",
      async () => {
        const drops = rankTracking?.drops?.rows || [];
        const moves = rankTracking?.drops?.moves || null;
        if (!fullAccess || (!drops.length && !hasRankMoves(moves))) return;
        const tracked =
          /** @type {RankTracking & { drops: NonNullable<RankTracking["drops"]> }} drops or moves exist */ (
            rankTracking
          );
        await deliverRankAlerts(env, row.owner_email, {
          drops,
          moves,
          threshold: tracked.drops.threshold,
          email: {
            site: tracked.domain || saved.url,
            reportUrl: `${context.appOrigin || env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"}/beta/reports/${encodeURIComponent(saved.id)}`
          },
          payload: {
            audit: completedAudit,
            report_id: saved.id,
            url: saved.url,
            device: tracked.device === "mobile" ? "mobile" : "desktop"
          }
        });
      }
    ],
    [
      "lostLinkAlert",
      async () => {
        if (!fullAccess || !row.schedule_id || saved.linkProfile?.status !== "ready") return;
        const site = /** @type {string} a saved report has a url */ (row.target_host || saved.url);
        const { sources: checked } = await linkStateFor(env, saved.linkProfile, site);
        await alertProfileLostLinks(env, row.owner_email, site, saved.linkProfile, { checked });
        await alertProfileNewLinks(env, row.owner_email, site, saved.linkProfile, { checked });
      }
    ],
    [
      "highLevelPush",
      async () => {
        if (fullAccess) await pushGhlSummaryForHost(env, row.owner_email, row.target_host, appOrigin);
      }
    ]
  );
  return runIsolatedSteps(env, `post-audit:${jobId}`, steps);
}
