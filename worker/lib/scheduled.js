import { releaseHeldClientReports, retryClientReportSends } from "./client-send.js";
import { sendFirstAuditNudges } from "./activation-emails.js";
import { sendLifecycleEmails } from "./lifecycle-emails.js";
import { sendRecoveryOwnerReminders, sendRecoveryReadyEmails } from "./account-recovery.js";
import { runPaymentReconcile } from "./payment-reconcile.js";
import { resumeDuePauses } from "./retention.js";
import { expireShopifyTestPlans } from "./shopify-billing.js";
import { sendFeedbackAsks } from "../routes/feedback.js";
import { withD1Retry } from "./d1-retry.js";
import { ensureDodoProducts, withDodoProducts } from "./dodo-products.js";
import { cleanupExpiredRows } from "./db.js";
import { retryPendingGoogleRevokes } from "./google.js";
import { pruneBingOrganicCache } from "./bing-webmaster.js";
import {
  failStaleRunningAuditJobs,
  rerunFixPackAudits,
  resumeStaleQueuedAuditJobs,
  runDueAuditSchedules
} from "../routes/audits.js";
import { sendDailyOpsDigest, sendUrgentOpsAlerts } from "../routes/admin.js";
import { settleUnpaidShopifyCharges } from "../routes/billing/shopify-charges.js";
import { recheckPendingSiteClaims } from "../routes/access.js";
import { runDueLargeRenderedCrawlWorkers } from "../routes/large-crawls.js";
import { runKeyPageWatch } from "./key-page-watch.js";
import { runUptimeChecks } from "./uptime.js";
import { runExpiryChecks } from "./expiry.js";
import { runAiVisibility } from "./ai-visibility.js";
import { ensureOwnBrandTracking } from "./own-brand-visibility.js";
import { recordSerpTurbulence } from "./serp-snapshots.js";
import { collectRankTasks, queueDailyRankChecks } from "./rank-queue.js";
import { runContentInventory } from "./content-inventory.js";
import { runSilentCrawlerAlerts } from "./silent-crawlers.js";
import { runConnectionAlerts } from "./connection-alerts.js";
import { runReviewWatch } from "./review-watch.js";
import { runAmazonSearchTracking } from "./amazon-search.js";
import { watchWonLinks } from "./won-link-watch.js";
import { runTrafficAlerts } from "./traffic-alerts.js";
import { syncDueCallRail } from "./callrail.js";
import { syncDueClarity } from "./clarity.js";
import { runBigQueryExports } from "./bigquery.js";
import { recordStatusCheck } from "../routes/status.js";
import { translateMissingUiStrings } from "../routes/ui-translation.js";
import { refreshGoogleUpdates } from "./site-notes.js";
import { backfillReportCounts } from "./report-counts.js";
import { recordHeartbeats } from "./reliability.js";
import { pollUpstreamStatus } from "./upstream-status.js";
import { runOutreachMail } from "./outreach-mail.js";
import { runMetaTemplates } from "./meta-templates.js";
import { recordedApply, sweepInterruptedFixApplications } from "../routes/cms-fixes.js";
import { runAutopilot } from "../routes/autopilot.js";
import { retryDueWebhookDeliveries } from "./webhooks.js";
import { reportFixesUnlocked } from "../routes/fix-kit.js";
import { sweepStuckProspects } from "../routes/agency.js";
import { publishDueGbpPosts } from "./gbp-posts.js";
import { runReviewRequests } from "./review-request-send.js";
import { recheckDuePostStacks } from "./post-stack.js";
import { runSocialLeadScans } from "./social-leads.js";
import { SOCIAL_LEADS_ENABLED } from "../../shared/feature-switches.js";
import { runSelfAudit } from "./self-audit.js";
import { runSyntheticProbes } from "./synthetic-probes.js";
import { CRON_LANES, LANE_BUDGET_MS } from "../../shared/cron-lanes.js";
import { retryQueuedAlerts } from "./alert-delivery.js";
import { retryOnceEmails } from "./once-email.js";

const appOriginFor = (env) => String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");

/** @description Share of a job's items that may fail before its heartbeat reads degraded instead of ok. */
const ITEM_FAILURE_LIMIT = 0.2;

/** @description Turns a job's per-item outcomes into the counts a heartbeat records: every outcome is an item, and
 * "error" outcomes are the failed ones.
 * @param {unknown[]} outcomes
 * @returns {{ processed: number, failed: number }}
 */
function itemCounts(outcomes = []) {
  const list = Array.isArray(outcomes) ? outcomes : [];
  return { processed: list.length, failed: list.filter((outcome) => outcome === "error").length };
}

function scheduledLanes(env, extra = {}) {
  return {
    audits: [
      [
        "auditJobs",
        async (scheduledEnv) => {
          await failStaleRunningAuditJobs(scheduledEnv);
          await resumeStaleQueuedAuditJobs(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) });
        }
      ],
      ["retryWebhookDeliveries", (scheduledEnv) => retryDueWebhookDeliveries(scheduledEnv)],
      ["retryQueuedAlerts", (scheduledEnv) => retryQueuedAlerts(scheduledEnv)],
      ["retryOnceEmails", (scheduledEnv) => retryOnceEmails(scheduledEnv)],
      ["sweepInterruptedFixApplications", (scheduledEnv) => sweepInterruptedFixApplications(scheduledEnv)],
      ["sweepStuckProspects", (scheduledEnv) => sweepStuckProspects(scheduledEnv)],
      ["recheckPendingSiteClaims", (scheduledEnv) => recheckPendingSiteClaims(scheduledEnv)],
      [
        "recheckSenderDomains",
        async (scheduledEnv) => (await import("../routes/agency-onboarding.js")).recheckSenderDomains(scheduledEnv)
      ],
      ["runDueAuditSchedules", runDueAuditSchedules],
      ["rerunFixPackAudits", (scheduledEnv) => rerunFixPackAudits(scheduledEnv)],
      ["runSelfAudit", (scheduledEnv) => runSelfAudit(scheduledEnv)],
      ["runAutopilot", (scheduledEnv) => runAutopilot(scheduledEnv)],
      ["recordStatusCheck", (scheduledEnv) => recordStatusCheck(scheduledEnv)],
      ["pollUpstreamStatus", (scheduledEnv) => pollUpstreamStatus(scheduledEnv)],
      ["sendUrgentOpsAlerts", sendUrgentOpsAlerts]
    ],
    monitoring: [
      [
        "runSyntheticProbes",
        async (scheduledEnv) => ({
          processed: Number((await runSyntheticProbes(scheduledEnv))?.recorded) || 0,
          failed: 0
        })
      ],
      ["runUptimeChecks", async (scheduledEnv) => itemCounts(await runUptimeChecks(scheduledEnv))],
      ["runExpiryChecks", (scheduledEnv) => runExpiryChecks(scheduledEnv)],
      ["runTrafficAlerts", async (scheduledEnv) => itemCounts(await runTrafficAlerts(scheduledEnv))],
      ["runSilentCrawlerAlerts", (scheduledEnv) => runSilentCrawlerAlerts(scheduledEnv)],
      ["runConnectionAlerts", (scheduledEnv) => runConnectionAlerts(scheduledEnv)],
      ["runReviewWatch", (scheduledEnv) => runReviewWatch(scheduledEnv)],
      ["watchWonLinks", (scheduledEnv) => watchWonLinks(scheduledEnv)],
      ["recheckDuePostStacks", (scheduledEnv) => recheckDuePostStacks(scheduledEnv)],
      ...(SOCIAL_LEADS_ENABLED ? [["runSocialLeadScans", (scheduledEnv) => runSocialLeadScans(scheduledEnv)]] : [])
    ],
    crawls: [
      ["runKeyPageWatch", (scheduledEnv) => runKeyPageWatch(scheduledEnv)],
      ...(String(env.SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED || "").toLowerCase() !== "false"
        ? [["runDueLargeRenderedCrawlWorkers", (scheduledEnv) => runDueLargeRenderedCrawlWorkers(scheduledEnv)]]
        : []),
      [
        "runMetaTemplates",
        (scheduledEnv) => runMetaTemplates(scheduledEnv, { unlocked: reportFixesUnlocked, apply: recordedApply })
      ]
    ],
    messaging: [
      [
        "sendFirstAuditNudges",
        (scheduledEnv) => sendFirstAuditNudges(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ],
      ["ensureDodoProducts", (scheduledEnv) => ensureDodoProducts(scheduledEnv)],
      ["resumeDuePauses", (scheduledEnv) => resumeDuePauses(scheduledEnv)],
      ["expireShopifyTestPlans", (scheduledEnv) => expireShopifyTestPlans(scheduledEnv)],
      ["settleUnpaidShopifyCharges", (scheduledEnv) => settleUnpaidShopifyCharges(scheduledEnv)],
      ["runPaymentReconcile", (scheduledEnv) => runPaymentReconcile(scheduledEnv)],
      [
        "sendLifecycleEmails",
        (scheduledEnv) => sendLifecycleEmails(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ],
      ["sendFeedbackAsks", (scheduledEnv) => sendFeedbackAsks(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })],
      [
        "sendRecoveryReadyEmails",
        (scheduledEnv) => sendRecoveryReadyEmails(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ],
      [
        "sendRecoveryOwnerReminders",
        (scheduledEnv) => sendRecoveryOwnerReminders(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ],
      ["sendDailyOpsDigest", sendDailyOpsDigest],
      ["runOutreachMail", (scheduledEnv) => runOutreachMail(scheduledEnv)],
      ["publishDueGbpPosts", (scheduledEnv) => publishDueGbpPosts(scheduledEnv)],
      ["runReviewRequests", (scheduledEnv) => runReviewRequests(scheduledEnv)],
      [
        "releaseHeldClientReports",
        (scheduledEnv) => releaseHeldClientReports(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ],
      [
        "retryClientReportSends",
        (scheduledEnv) => retryClientReportSends(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ]
    ],
    data: [
      ["cleanupExpiredRows", cleanupExpiredRows],
      ["retryPendingGoogleRevokes", (scheduledEnv) => retryPendingGoogleRevokes(scheduledEnv)],
      ["pruneBingOrganicCache", (scheduledEnv) => pruneBingOrganicCache(scheduledEnv)],
      ["ensureOwnBrandTracking", (scheduledEnv) => ensureOwnBrandTracking(scheduledEnv)],
      ["recordSerpTurbulence", (scheduledEnv) => recordSerpTurbulence(scheduledEnv)],
      ["queueDailyRankChecks", (scheduledEnv) => queueDailyRankChecks(scheduledEnv)],
      ["collectRankTasks", (scheduledEnv) => collectRankTasks(scheduledEnv)],
      ["runContentInventory", (scheduledEnv) => runContentInventory(scheduledEnv)],
      ["runAmazonSearchTracking", (scheduledEnv) => runAmazonSearchTracking(scheduledEnv)],
      ["syncDueCallRail", (scheduledEnv) => syncDueCallRail(scheduledEnv)],
      ["syncDueClarity", (scheduledEnv) => syncDueClarity(scheduledEnv)],
      ["runBigQueryExports", (scheduledEnv) => runBigQueryExports(scheduledEnv)],
      ["translateMissingUiStrings", (scheduledEnv) => translateMissingUiStrings(scheduledEnv)],
      ["refreshGoogleUpdates", (scheduledEnv) => refreshGoogleUpdates(scheduledEnv)],
      ["backfillReportCounts", (scheduledEnv, lane) => backfillReportCounts(scheduledEnv, { stopAt: lane?.stopAt })],
      ...(extra.data || []),
      ["runAiVisibility", (scheduledEnv, lane) => runAiVisibility(scheduledEnv, { stopAt: lane?.stopAt })]
    ]
  };
}

function scheduledLane(cron = "") {
  return CRON_LANES[cron] || "all";
}

function scheduledTasks(env, cron = "", extra = {}) {
  const lanes = scheduledLanes(env, extra);
  const lane = CRON_LANES[cron];
  return lane ? lanes[lane] : Object.values(lanes).flat();
}

const LEASE_SLACK_MS = 3 * 60_000;

async function takeLease(db, lane, holder, now, until) {
  try {
    const result = await db
      .prepare(
        `INSERT INTO cron_leases (lane, holder, until) VALUES (?, ?, ?) ON CONFLICT(lane) DO UPDATE SET holder =
          excluded.holder, until = excluded.until WHERE cron_leases.until < ?`
      )
      .bind(lane, holder, until, now)
      .run();
    return Number(result?.meta?.changes || 0) === 1;
  } catch (error) {
    console.error(`Cron lease for ${lane} failed; running without it`, error);
    return true;
  }
}

/** @description Runs one lane's jobs under the lane lease. The lane's heartbeat (`lane:<lane>`) is stamped when the run
 * starts and again when it finishes, and each job's heartbeat is written as that job ends, so a run killed part-way
 * still leaves the beats of the jobs it finished and an unfinished lane on record.
 * @param {Record<string, any>} env
 * @param {Array<[string, (env: Record<string, any>) => unknown]>} tasks
 * @param {{ budgetMs?: number, clock?: () => number, lane?: string }} [options]
 */
async function runScheduledTasks(env, tasks, { budgetMs = LANE_BUDGET_MS, clock = Date.now, lane = "" } = {}) {
  const scheduledEnv = await withDodoProducts({ ...env, WAITLIST_DB: withD1Retry(env.WAITLIST_DB) });
  const holder = crypto.randomUUID();
  const started = clock();
  if (
    lane &&
    !(await takeLease(
      scheduledEnv.WAITLIST_DB,
      lane,
      holder,
      new Date(started).toISOString(),
      new Date(started + budgetMs + LEASE_SLACK_MS).toISOString()
    ))
  ) {
    console.warn(`Scheduled lane ${lane} skipped: the previous run of this lane is still going`);
    return;
  }
  const laneBeat = (beat) =>
    lane ? writeBeat(scheduledEnv, { name: `lane:${lane}`, ...beat }, clock) : Promise.resolve();
  await laneBeat({ ok: false, state: "running" });
  let outcome = null;
  try {
    outcome = await runLaneTasks(scheduledEnv, tasks, started + budgetMs, clock);
  } finally {
    if (outcome) {
      const failed = outcome.failures.length + outcome.degraded.length;
      await laneBeat({
        ok: true,
        state: outcome.cut.length ? "cut_short" : failed ? "failed" : "ok",
        processed: tasks.length - outcome.cut.length,
        failed
      });
    }
    if (lane)
      await scheduledEnv.WAITLIST_DB.prepare(`UPDATE cron_leases SET until = ? WHERE lane = ? AND holder = ?`)
        .bind(new Date(0).toISOString(), lane, holder)
        .run()
        .catch((error) => console.error(`Cron lease release for ${lane} failed`, error));
  }
  if (outcome.failures.length) throw new Error(`Scheduled tasks failed: ${outcome.failures.join(", ")}`);
}

/** @description Writes one heartbeat and never throws: a heartbeat that can't be stored must not stop the lane.
 * @param {Record<string, any>} scheduledEnv
 * @param {{ name: string, ok: boolean, state?: string, error?: string, processed?: number, failed?: number }} beat
 * @param {() => number} clock
 */
async function writeBeat(scheduledEnv, beat, clock) {
  await recordHeartbeats(scheduledEnv, [beat], clock()).catch((error) =>
    console.error(`Heartbeat write for ${beat.name} failed`, error)
  );
}

/** @description The heartbeat for a job that returned normally: degraded when more than ITEM_FAILURE_LIMIT of the
 * items it reported failed, ok otherwise.
 * @param {string} name
 * @param {unknown} result
 */
function finishedBeat(name, result) {
  const processed = Math.max(0, Math.floor(Number(/** @type {any} */ (result)?.processed) || 0));
  const failed = Math.max(0, Math.floor(Number(/** @type {any} */ (result)?.failed) || 0));
  const counts = { processed, failed };
  if (failed > 0 && failed > ITEM_FAILURE_LIMIT * Math.max(processed, failed)) {
    return {
      name,
      ok: false,
      state: "degraded",
      error: `${failed} of ${Math.max(processed, failed)} items failed`,
      ...counts
    };
  }
  return { name, ok: true, state: "ok", ...counts };
}

async function runLaneTasks(scheduledEnv, tasks, stopAt, clock) {
  const failures = [];
  const degraded = [];
  const cut = [];
  for (const [name, task] of tasks) {
    if (clock() >= stopAt) {
      console.warn(`Scheduled task ${name} cut short: this tick's time budget is used up`);
      cut.push(name);
      await writeBeat(scheduledEnv, { name: `cron:${name}`, ok: false, state: "cut_short" }, clock);
      continue;
    }
    let beat;
    try {
      beat = finishedBeat(`cron:${name}`, await task(scheduledEnv, { stopAt }));
      if (beat.state === "degraded") degraded.push(name);
    } catch (error) {
      console.error(`Scheduled task ${name} failed`, error);
      failures.push(name);
      beat = { name: `cron:${name}`, ok: false, state: "failed", error: String(error?.message || error) };
    }
    await writeBeat(scheduledEnv, beat, clock);
  }
  return { failures, degraded, cut };
}

export { CRON_LANES, ITEM_FAILURE_LIMIT, itemCounts, runScheduledTasks, scheduledLanes, scheduledTasks, scheduledLane };
