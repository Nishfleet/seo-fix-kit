import { clientEmailAlerts } from "../../lib/client-email-health.js";
import { stuckEmailAlerts } from "../../lib/once-email.js";
import { aiEngineErrorAlerts, aiEngineUnpaidAlerts } from "../../lib/ai-answer-engines.js";
import { supportStats } from "../support.js";
import { CLIENT_ERROR_METHOD } from "../client-errors.js";
import { SUPPORT_REPLY_PROMISE } from "../../../shared/support-promise.js";
import { adminNotificationEmail, buildOpsAlertEmail, isEmailConfigured } from "../../../shared/fulfillment.js";
import { sendWorkerEmail } from "../../lib/email.js";
import { jsonNoStore } from "../../lib/http.js";
import { isoSecondsFromNow } from "../../lib/text.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../../lib/auth.js";
import { fixPackPriceCheck } from "../../lib/plan-pricing.js";
import { searchSyncBehind } from "../../lib/traffic-alerts.js";
import { googleTokenOutcomes, sealingKeyMatches } from "../../lib/google.js";
import { googleConfigured } from "../../lib/google-config.js";
import { countRows } from "../../lib/db.js";
import { latencyOverBudget } from "../../lib/performance.js";
import { toolOutcomeAlerts } from "../../lib/tool-outcomes.js";
import { pushAlertTargets, sendPushAlert } from "../../lib/push-alerts.js";
import { opsTokenValid, reliabilityAlerts } from "../../lib/reliability.js";
import { paymentReconcileAlerts } from "../../lib/payment-reconcile.js";
import { syncAlertEpisodes } from "../../lib/ops-alerts.js";

const SERVER_ERROR_ALERT_PER_HOUR = 5;
const BROWSER_ERROR_ALERT_PER_HOUR = 10;

/** @description Sends one ops alert line the one way every alert goes: push (ntfy, Slack) and an email to the admin address. Ops email always goes out when email is set up, our own inboxes included, because an alert nobody receives is worse than a duplicate. A failed email send is reported, not thrown, so the caller can record it. @returns {Promise<{ pushed: number, pushTargets: string[], emailed: boolean, emailSkipped: string, emailError: string, delivered: boolean }>} */
/** @param {Env} env @param {string} line */
async function deliverOpsAlert(env, line) {
  const adminEmail = adminNotificationEmail(env);
  const pushTargets = pushAlertTargets(env).map((target) => target.kind);
  const pushed = await sendPushAlert(env, line);
  const result = { pushed, pushTargets, emailed: false, emailSkipped: "", emailError: "", delivered: pushed > 0 };
  if (!adminEmail) return { ...result, emailSkipped: "no_admin_email" };
  if (!isEmailConfigured(env)) return { ...result, emailSkipped: "email_not_configured" };
  try {
    await sendWorkerEmail(env, {
      to: adminEmail,
      ...buildOpsAlertEmail({ appOrigin: "https://seofixkit.com", line }),
      tag: "ops-alert"
    });
    return { ...result, emailed: true, delivered: true };
  } catch (error) {
    return {
      ...result,
      emailError: String(/** @type {Error | undefined} */ (error)?.message || "Email send failed.").slice(0, 300)
    };
  }
}

/** @description Why an alert reached nobody, in a line for the admin page and the alert row.
 * @param {{ pushTargets: string[], emailSkipped: string, emailError: string }} result */
function undeliveredReason({ pushTargets, emailSkipped, emailError }) {
  const push = pushTargets.length ? `no push target answered (${pushTargets.join(", ")})` : "no push target is set";
  const email = emailError ? `the email failed: ${emailError}` : `the email was not sent (${emailSkipped})`;
  return `Not delivered: ${push}, and ${email}.`;
}

/** @description Sends a test line through the real alert path and records it with the other alerts. Answers 503 when nothing carried it.
 * @param {Env} env @param {string} actor */
async function testOpsAlertResponse(env, actor) {
  const sentAt = new Date().toISOString();
  const result = await deliverOpsAlert(
    env,
    `Test alert sent ${sentAt}${actor ? ` by ${actor}` : ""}. If you can read this, SEO Fix Kit ops alerts reach you.`
  );
  const status = result.delivered ? "sent" : "error";
  const error = result.delivered ? "" : undeliveredReason(result);
  await env.WAITLIST_DB.prepare(
    `INSERT OR REPLACE INTO ops_digest_runs (digest_key, status, summary_json, sent_at, error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(`alert:test:${sentAt}`, status, JSON.stringify(result), result.delivered ? sentAt : "", error, sentAt, sentAt)
    .run();
  return jsonNoStore({ ok: result.delivered, ...result, error }, result.delivered ? 200 : 503);
}

/** @description POST /api/ops/test-alert with the ops token: sends a test line through the real alert path, so a person can see an alert arrive. Answers 503 when nothing could carry it.
 * @param {Request} request @param {Env} env */
export async function sendTestOpsAlert(request, env) {
  if (!opsTokenValid(request, env)) return jsonNoStore({ error: "Not found." }, 404);
  return testOpsAlertResponse(env, "");
}

/** @description POST /admin/ops/test-alert, for a signed-in admin: the same test alert as the ops route, from the admin page's button.
 * @param {Request} request @param {Env} env */
export async function sendAdminTestAlert(request, env) {
  const admin = await adminAccessStatus(request, env, "ops-test-alert");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "ops-test-alert", true, admin.actorEmail);
  return testOpsAlertResponse(env, "the admin page");
}

/** @description What the admin page shows about alerts: where they go, without the secret URLs, and the last 10 sent, failed or test alerts.
 * @param {Env} env */
export async function alertDeliveryStatus(env) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT digest_key, status, error, sent_at, updated_at FROM ops_digest_runs WHERE digest_key LIKE 'alert:%' ORDER
      BY updated_at DESC LIMIT 10`
  )
    .all()
    .catch(() => ({ results: [] }));
  const adminEmail = adminNotificationEmail(env);
  return {
    pushTargets: pushAlertTargets(env).map((target) => target.kind),
    emailReady: Boolean(adminEmail && isEmailConfigured(env)),
    emailDomain: adminEmail.split("@")[1] || "",
    recent: (rows?.results || []).map((row) => ({
      key: String(row.digest_key || "").replace(/^alert:/, ""),
      status: row.status,
      error: row.error || "",
      at: row.sent_at || row.updated_at || ""
    }))
  };
}

/** @param {Partial<Env>} env @param {import("../../lib/plan-pricing.js").ProductLookup & { now?: Date }} [options] */
export async function fixPackPriceAlerts(env, { now = new Date(), fetchImpl, cache } = {}) {
  const check = await fixPackPriceCheck(env, { now, fetchImpl, ...(cache === undefined ? {} : { cache }) });
  const alerts = [];
  if (check.status === "mismatch" && check.listed && check.scheduled) {
    alerts.push({
      key: "fix-pack-price",
      line: `Dodo charges ${check.listed.price} for a Fix Pack, but the site advertises ${check.scheduled.price} today. Change the Dodo price or SEOFIXKIT_LAUNCH_DATE so they agree.`
    });
  }
  if (check.offer && check.endsInDays !== null && check.endsInDays <= EARLY_BIRD_REMINDER_DAYS) {
    alerts.push({
      key: "early-bird-ending",
      line: `The ${check.offer.price} early-bird Fix Pack price ends after ${check.offer.endsLabel}. On ${check.offer.endsAt.slice(0, 10)} (UTC), change the Fix Pack price in Dodo to ${check.offer.regularPrice}.`
    });
  }
  return alerts;
}

const EARLY_BIRD_REMINDER_DAYS = 3;

/** @param {Env} env */
async function googleTokenAlerts(env) {
  if (!googleConfigured(env)) return [];
  const alerts = [];
  const outcomes = await googleTokenOutcomes(env);
  if (outcomes.invalid_client) {
    alerts.push({
      key: "google-invalid-client",
      line: `Google refused our OAuth client ${outcomes.invalid_client} time(s) today (invalid_client), so customers' Google data isn't loading. Check GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.`
    });
  }
  if (outcomes.unreadable && !(await sealingKeyMatches(env))) {
    alerts.push({
      key: "google-token-key",
      line: "Saved Google, Bing and other connection keys can't be opened with the current GOOGLE_TOKEN_KEY. Connections are not being marked broken; put back the previous key."
    });
  }
  return alerts;
}

/** @param {Env} env */
export async function sendUrgentOpsAlerts(env) {
  const adminEmail = adminNotificationEmail(env);
  const emailReady = Boolean(adminEmail && isEmailConfigured(env));
  if (!emailReady && !pushAlertTargets(env).length) return;
  const now = new Date().toISOString();
  const [
    webhookErrors24h,
    notificationErrors,
    failedJobsHour,
    overduePaid,
    stuckQueued,
    serverErrorsHour,
    browserErrorsHour,
    lifecycleEmailsFailed
  ] = await Promise.all([
    countRows(env, "dodo_webhook_events", "status = 'error' AND last_received_at >= ?", [
      isoSecondsFromNow(-24 * 60 * 60)
    ]),
    countRows(env, "fix_requests", "is_test = 0 AND notification_error != ''"),
    countRows(env, "audit_jobs", "status = 'failed' AND completed_at >= ?", [isoSecondsFromNow(-60 * 60)]),
    countRows(
      env,
      "fix_requests",
      "is_test = 0 AND status IN ('paid', 'in_progress') AND due_at IS NOT NULL AND due_at < ?",
      [now]
    ),
    countRows(env, "audit_jobs", "status = 'queued' AND created_at < ?", [isoSecondsFromNow(-30 * 60)]),
    countRows(env, "server_errors", "created_at >= ? AND method != ?", [
      isoSecondsFromNow(-60 * 60),
      CLIENT_ERROR_METHOD
    ]),
    countRows(env, "server_errors", "created_at >= ? AND method = ?", [
      isoSecondsFromNow(-60 * 60),
      CLIENT_ERROR_METHOD
    ]),
    countRows(
      env,
      "lifecycle_emails",
      "status = 'failed' AND updated_at >= ? AND COALESCE(last_error, '') NOT LIKE 'E_RECIPIENT_SUPPRESSED%'",
      [isoSecondsFromNow(-24 * 60 * 60)]
    )
  ]);

  const conditions = [];
  if (stuckQueued > 0) {
    conditions.push({
      key: "audit-queue-stuck",
      line: `${stuckQueued} audit(s) have waited more than 30 minutes to start. Check the audit queue and browser capacity.`
    });
  }
  if (webhookErrors24h > 0) {
    conditions.push({
      key: "webhook-errors",
      line: `${webhookErrors24h} Dodo webhook event(s) errored in the last 24 hours.`
    });
  }
  if (notificationErrors > 0) {
    conditions.push({
      key: "notification-errors",
      line: `${notificationErrors} paid request(s) have customer email notification errors.`
    });
  }
  if (lifecycleEmailsFailed > 0) {
    conditions.push({
      key: "lifecycle-email-failures",
      line: `${lifecycleEmailsFailed} customer email(s) (billing notices, lifecycle, activation or feedback) failed for good in the last 24 hours. See lifecycle_emails.last_error.`
    });
  }
  if (failedJobsHour >= 5) {
    conditions.push({ key: "audit-failures", line: `${failedJobsHour} audits failed in the last hour.` });
  }
  if (serverErrorsHour >= SERVER_ERROR_ALERT_PER_HOUR) {
    const latest = await env.WAITLIST_DB.prepare(
      `SELECT method, path, message FROM server_errors WHERE method != ? ORDER BY created_at DESC LIMIT 1`
    )
      .bind(CLIENT_ERROR_METHOD)
      .first();
    conditions.push({
      key: "server-errors",
      line: `${serverErrorsHour} server errors in the last hour. Latest: ${latest?.method || ""} ${latest?.path || ""}: ${latest?.message || ""}`.slice(
        0,
        300
      )
    });
  }
  if (browserErrorsHour >= BROWSER_ERROR_ALERT_PER_HOUR) {
    const latest = await env.WAITLIST_DB.prepare(
      `SELECT path, message FROM server_errors WHERE method = ? ORDER BY created_at DESC LIMIT 1`
    )
      .bind(CLIENT_ERROR_METHOD)
      .first();
    conditions.push({
      key: "browser-errors",
      line: `${browserErrorsHour} errors in visitors' browsers in the last hour. Latest: ${latest?.path || ""}: ${latest?.message || ""}`.slice(
        0,
        300
      )
    });
  }
  if (overduePaid > 0) {
    conditions.push({ key: "overdue-paid", line: `${overduePaid} paid Fix Pack request(s) are past their due date.` });
  }
  const support = await supportStats(env);
  if (support.paidWaiting > 0) {
    conditions.push({
      key: "support-paid-waiting",
      line: `${support.paidWaiting} message(s) from paying customers have waited more than ${SUPPORT_REPLY_PROMISE.paidFirstReplyHours} hours for a first reply. Paid plans are promised a reply the same business day. Reply, then mark it replied in the admin support inbox.`
    });
  }
  const supportWaiting = support.waitingOverDay;
  if (supportWaiting > 0) {
    conditions.push({
      key: "support-waiting",
      line: `${supportWaiting} support message(s) have waited more than 24 hours for a first reply. Open the support inbox in admin.`
    });
  }
  conditions.push(...(await fixPackPriceAlerts(env)));
  const searchBehind = await searchSyncBehind(env).catch(() => 0);
  if (searchBehind > 0) {
    conditions.push({
      key: "search-sync-behind",
      line: `${searchBehind} Search Console site(s) missed their daily traffic check. The sync is behind; raise SITES_PER_TICK or move it to the queue.`
    });
  }
  conditions.push(...(await googleTokenAlerts(env).catch(() => [])));
  conditions.push(
    ...(await clientEmailAlerts(env).catch((error) => {
      console.error("Client email alerts failed", error);
      return [];
    }))
  );
  const slowApi = await latencyOverBudget(env);
  if (slowApi) conditions.push({ key: "latency-budget", line: slowApi });
  conditions.push(...(await toolOutcomeAlerts(env)));
  conditions.push(
    ...(await aiEngineErrorAlerts(env).catch((error) => {
      console.error("AI engine error alerts failed", error);
      return [];
    })),
    ...(await aiEngineUnpaidAlerts(env).catch((error) => {
      console.error("AI engine credit alerts failed", error);
      return [];
    }))
  );
  conditions.push(
    ...(await reliabilityAlerts(env).catch((error) => {
      console.error("Reliability alerts failed", error);
      return [];
    })),
    ...(await paymentReconcileAlerts(env).catch((error) => {
      console.error("Payment reconcile alerts failed", error);
      return [];
    }))
  );

  conditions.push(
    ...(await stuckEmailAlerts(env).catch((error) => {
      console.error("Stuck email alerts failed", error);
      return [];
    }))
  );

  await syncAlertEpisodes(env, conditions, async (line) => {
    const result = await deliverOpsAlert(env, line);
    return { delivered: result.delivered, error: result.delivered ? "" : undeliveredReason(result) };
  });
}
