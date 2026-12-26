import { clientEmailDigestLines, clientEmailHealth } from "../../lib/client-email-health.js";
import { cancelReasonCounts } from "../feedback.js";
import { supportStats } from "../support.js";
import { revenueDigest } from "../admin-metrics.js";
import { accountHealth, aiEngineHealth, salesBySource, subscriptionSummary } from "../../lib/attribution.js";
import { adminNotificationEmail, buildOpsDigestEmail, isEmailConfigured } from "../../../shared/fulfillment.js";
import { D1_MAX_CONCURRENCY, runBounded } from "../../lib/bounded.js";
import { sendOnce } from "../../lib/once-email.js";
import { isoSecondsFromNow } from "../../lib/text.js";
import { keptFixPackSql } from "../../lib/paid-features.js";
import { countRows } from "../../lib/db.js";
import { speedDigestLines } from "../../lib/performance.js";
import { toolOutcomeSummary } from "../../lib/tool-outcomes.js";
import { reliabilityDigest } from "../../lib/reliability.js";
import { paymentReconcileSnapshot } from "../../lib/payment-reconcile.js";

const DIGEST_QUERY_CONCURRENCY = D1_MAX_CONCURRENCY;

/** @param {Env} env @param {{ includeTest?: boolean }} [options] */
export async function buildOpsSnapshot(env, options = {}) {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const fixWhere = options.includeTest ? "" : "is_test = 0";
  const openWhere = `${fixWhere ? `${fixWhere} AND ` : ""}status IN ('paid', 'in_progress')`;
  const dayAgo = isoSecondsFromNow(-24 * 60 * 60);
  const hourAgo = isoSecondsFromNow(-60 * 60);
  const [
    openPaid,
    inProgress,
    overdue,
    deliveredToday,
    webhookErrors,
    emailErrors,
    oldestOpen,
    lastDigest,
    runningJobs,
    queuedJobs,
    failedJobs24h,
    overdueSchedules,
    customerEmailsFailed24h,
    customerEmailsRetrying
  ] =
    /** @type {[number, number, number, number, number, number, { created_at?: string } | null, Record<string, unknown> | null, number, number, number, number, number, number]} */ (
      await runBounded(
        /** @type {(() => Promise<unknown>)[]} */ ([
          () => countRows(env, "fix_requests", openWhere),
          () => countRows(env, "fix_requests", `${fixWhere ? `${fixWhere} AND ` : ""}status = 'in_progress'`),
          () => countRows(env, "fix_requests", `${openWhere} AND due_at IS NOT NULL AND due_at < ?`, [now]),
          () =>
            countRows(env, "fix_requests", `${fixWhere ? `${fixWhere} AND ` : ""}delivered_at >= ?`, [
              `${today}T00:00:00.000Z`
            ]),
          () => countRows(env, "dodo_webhook_events", "status = 'error'"),
          () => countRows(env, "fix_request_notifications", "status = 'error'"),
          () =>
            env.WAITLIST_DB.prepare(
              `SELECT created_at FROM fix_requests WHERE ${openWhere} ORDER BY created_at ASC LIMIT 1`
            ).first(),
          () =>
            env.WAITLIST_DB.prepare(
              `SELECT digest_key, status, sent_at, error FROM ops_digest_runs ORDER BY created_at DESC LIMIT 1`
            ).first(),
          () => countRows(env, "audit_jobs", "status = 'running'"),
          () => countRows(env, "audit_jobs", "status = 'queued'"),
          () => countRows(env, "audit_jobs", "status = 'failed' AND completed_at >= ?", [dayAgo]),
          () => countRows(env, "audit_schedules", "status = 'active' AND next_run_at < ?", [hourAgo]),
          () => countRows(env, "lifecycle_emails", "status = 'failed' AND updated_at >= ?", [dayAgo]),
          () => countRows(env, "lifecycle_emails", "status = 'retry'")
        ]),
        DIGEST_QUERY_CONCURRENCY,
        (query) => query()
      )
    );
  const weekAgo = isoSecondsFromNow(-7 * 24 * 60 * 60);
  const testAnd = fixWhere ? `${fixWhere} AND ` : "";
  const keptWhere = keptFixPackSql({ includeTest: Boolean(options.includeTest) });
  const [
    signIns,
    auditsCompleted,
    fixPackCheckouts,
    fixPacksPaid,
    planCheckouts,
    plansStarted,
    fixPacksKept7d,
    fixPacksKeptAllTime
  ] = await runBounded(
    [
      () => countRows(env, "access_events", "step = 'session_created' AND created_at >= ?", [weekAgo]),
      () => countRows(env, "audit_jobs", "status = 'completed' AND completed_at >= ?", [weekAgo]),
      () => countRows(env, "fix_requests", `${testAnd}checkout_created_at >= ?`, [weekAgo]),
      () => countRows(env, "fix_requests", `${testAnd}payment_amount > 0 AND paid_at >= ?`, [weekAgo]),
      () => countRows(env, "plan_checkout_sessions", "checkout_created_at >= ?", [weekAgo]),
      () => countRows(env, "offer_entitlements", "source LIKE 'dodo%' AND created_at >= ?", [weekAgo]),
      () => countRows(env, "fix_requests", `${keptWhere} AND delivered_at >= ?`, [weekAgo]),
      () => countRows(env, "fix_requests", keptWhere)
    ],
    DIGEST_QUERY_CONCURRENCY,
    (query) => query()
  );
  return {
    openPaid,
    inProgress,
    overdue,
    deliveredToday,
    webhookErrors,
    emailErrors,
    oldestOpenCreatedAt: oldestOpen?.created_at || "",
    lastDigest: lastDigest || null,
    runningJobs,
    queuedJobs,
    failedJobs24h,
    overdueSchedules,
    customerEmails: { failed24h: customerEmailsFailed24h, retrying: customerEmailsRetrying },
    sales: {
      signIns,
      auditsCompleted,
      fixPackCheckouts,
      fixPacksPaid,
      planCheckouts,
      plansStarted,
      fixPacksKept7d,
      fixPacksKeptAllTime
    },
    sources: await salesBySource(env, weekAgo),
    subscriptions: await subscriptionSummary(env, weekAgo),
    health: await accountHealth(env),
    cancelReasons: await cancelReasonCounts(env, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()),
    aiEngines: await aiEngineHealth(env, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()),
    support: await supportStats(env),
    freeTools: await toolOutcomeSummary(env),
    paymentReconcile: await paymentReconcileSnapshot(env).catch((error) => {
      console.error("Payment reconcile snapshot failed", error);
      return null;
    })
  };
}

/** @param {Env} env */
export async function sendDailyOpsDigest(env) {
  const digestKey = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO ops_digest_runs (digest_key, status, summary_json, sent_at, error, created_at, updated_at)
      VALUES (?, 'running', '', '', '', ?, ?)`
  )
    .bind(digestKey, now, now)
    .run();
  if (inserted?.meta?.changes === 0) return;

  /** @type {Record<string, any> | null} */
  let snapshot = null;
  try {
    snapshot = { ...(await buildOpsSnapshot(env)), revenue: await revenueDigest(env) };
    snapshot.speed = await speedDigestLines(env).catch(() => []);
    snapshot.clientEmail = await clientEmailHealth(env)
      .then(clientEmailDigestLines)
      .catch(() => []);
    snapshot.reliability = await reliabilityDigest(env).catch((error) => {
      console.error("Reliability digest failed", error);
      return null;
    });
    const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
    const adminEmail = adminNotificationEmail(env);
    if (!adminEmail || !isEmailConfigured(env)) {
      await env.WAITLIST_DB.prepare(
        `UPDATE ops_digest_runs SET status = 'skipped', summary_json = ?, error = ?, updated_at = ? WHERE digest_key = ?`
      )
        .bind(JSON.stringify(snapshot), "missing_email_config", new Date().toISOString(), digestKey)
        .run();
      return;
    }

    const email = buildOpsDigestEmail({ appOrigin, snapshot });
    const outcome = await sendOnce(env, {
      key: `digest:${digestKey}`,
      message: {
        to: adminEmail,
        subject: email.subject,
        text: email.text,
        html: email.html,
        preheader: email.preheader,
        tag: "ops-digest"
      }
    });
    if (outcome.status !== "sent" && outcome.status !== "duplicate") throw new Error(outcome.error);
    await env.WAITLIST_DB.prepare(
      `UPDATE ops_digest_runs SET status = 'sent', summary_json = ?, sent_at = ?, error = '', updated_at = ? WHERE digest_key = ?`
    )
      .bind(JSON.stringify(snapshot), new Date().toISOString(), new Date().toISOString(), digestKey)
      .run();
  } catch (error) {
    await env.WAITLIST_DB.prepare(
      `UPDATE ops_digest_runs SET status = 'error', summary_json = ?, error = ?, updated_at = ? WHERE digest_key = ?`
    )
      .bind(
        JSON.stringify(snapshot || {}),
        String(/** @type {Error | undefined} */ (error)?.message || "Digest failed.").slice(0, 1000),
        new Date().toISOString(),
        digestKey
      )
      .run();
  }
}
