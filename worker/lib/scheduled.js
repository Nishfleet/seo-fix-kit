import { releaseHeldClientReports } from "./client-send.js";
import { sendFirstAuditNudges } from "./activation-emails.js";
import { sendLifecycleEmails } from "./lifecycle-emails.js";
import { resumeDuePauses } from "./retention.js";
import { expireShopifyTestPlans } from "./shopify-billing.js";
import { sendFeedbackAsks } from "../routes/feedback.js";
import { withD1Retry } from "./d1-retry.js";
import { ensureDodoProducts, withDodoProducts } from "./dodo-products.js";
import { cleanupExpiredRows } from "./db.js";
import {
  failStaleRunningAuditJobs,
  rerunFixPackAudits,
  resumeStaleQueuedAuditJobs,
  runDueAuditSchedules
} from "../routes/audits.js";
import { sendDailyOpsDigest, sendUrgentOpsAlerts } from "../routes/admin.js";
import { settleUnpaidShopifyCharges } from "../routes/billing.js";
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

const appOriginFor = (env) => String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");

const CRON_LANES = {
  "*/15 * * * *": "audits",
  "1,16,31,46 * * * *": "monitoring",
  "2,17,32,47 * * * *": "crawls",
  "3,18,33,48 * * * *": "messaging",
  "4,19,34,49 * * * *": "data"
};

const LANE_BUDGET_MS = 12 * 60_000;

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
      ["sweepInterruptedFixApplications", (scheduledEnv) => sweepInterruptedFixApplications(scheduledEnv)],
      ["sweepStuckProspects", (scheduledEnv) => sweepStuckProspects(scheduledEnv)],
      ["recheckPendingSiteClaims", recheckPendingSiteClaims],
      ["runDueAuditSchedules", runDueAuditSchedules],
      ["rerunFixPackAudits", rerunFixPackAudits],
      ["runSelfAudit", (scheduledEnv) => runSelfAudit(scheduledEnv)],
      ["runAutopilot", (scheduledEnv) => runAutopilot(scheduledEnv)],
      ["recordStatusCheck", (scheduledEnv) => recordStatusCheck(scheduledEnv)],
      ["pollUpstreamStatus", (scheduledEnv) => pollUpstreamStatus(scheduledEnv)],
      ["sendUrgentOpsAlerts", sendUrgentOpsAlerts]
    ],
    monitoring: [
      ["runUptimeChecks", (scheduledEnv) => runUptimeChecks(scheduledEnv)],
      ["runExpiryChecks", (scheduledEnv) => runExpiryChecks(scheduledEnv)],
      ["runTrafficAlerts", (scheduledEnv) => runTrafficAlerts(scheduledEnv)],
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
        ? [["runDueLargeRenderedCrawlWorkers", runDueLargeRenderedCrawlWorkers]]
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
      [
        "sendLifecycleEmails",
        (scheduledEnv) => sendLifecycleEmails(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ],
      ["sendFeedbackAsks", (scheduledEnv) => sendFeedbackAsks(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })],
      ["sendDailyOpsDigest", sendDailyOpsDigest],
      ["runOutreachMail", (scheduledEnv) => runOutreachMail(scheduledEnv)],
      ["publishDueGbpPosts", (scheduledEnv) => publishDueGbpPosts(scheduledEnv)],
      ["runReviewRequests", (scheduledEnv) => runReviewRequests(scheduledEnv)],
      [
        "releaseHeldClientReports",
        (scheduledEnv) => releaseHeldClientReports(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ]
    ],
    data: [
      ["cleanupExpiredRows", cleanupExpiredRows],
      ["ensureOwnBrandTracking", (scheduledEnv) => ensureOwnBrandTracking(scheduledEnv)],
      ["runAiVisibility", runAiVisibility],
      ["recordSerpTurbulence", (scheduledEnv) => recordSerpTurbulence(scheduledEnv)],
      ["queueDailyRankChecks", (scheduledEnv) => queueDailyRankChecks(scheduledEnv)],
      ["collectRankTasks", (scheduledEnv) => collectRankTasks(scheduledEnv)],
      ["runContentInventory", (scheduledEnv) => runContentInventory(scheduledEnv)],
      ["runAmazonSearchTracking", (scheduledEnv) => runAmazonSearchTracking(scheduledEnv)],
      ["syncDueCallRail", (scheduledEnv) => syncDueCallRail(scheduledEnv)],
      ["syncDueClarity", (scheduledEnv) => syncDueClarity(scheduledEnv)],
      ["runBigQueryExports", runBigQueryExports],
      ["translateMissingUiStrings", translateMissingUiStrings],
      ["refreshGoogleUpdates", (scheduledEnv) => refreshGoogleUpdates(scheduledEnv)],
      ...(extra.data || [])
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
  try {
    await runLaneTasks(scheduledEnv, tasks, started + budgetMs, clock);
  } finally {
    if (lane)
      await scheduledEnv.WAITLIST_DB.prepare(`UPDATE cron_leases SET until = ? WHERE lane = ? AND holder = ?`)
        .bind(new Date(0).toISOString(), lane, holder)
        .run()
        .catch((error) => console.error(`Cron lease release for ${lane} failed`, error));
  }
}

async function runLaneTasks(scheduledEnv, tasks, stopAt, clock) {
  const failures = [];
  const beats = [];
  for (const [name, task] of tasks) {
    if (clock() >= stopAt) {
      console.warn(`Scheduled task ${name} skipped: this tick's time budget is used up`);
      continue;
    }
    try {
      await task(scheduledEnv);
      beats.push({ name: `cron:${name}`, ok: true });
    } catch (error) {
      console.error(`Scheduled task ${name} failed`, error);
      failures.push(name);
      beats.push({ name: `cron:${name}`, ok: false, error: String(error?.message || error) });
    }
  }
  await recordHeartbeats(scheduledEnv, beats).catch((error) => console.error("Heartbeat write failed", error));
  if (failures.length) throw new Error(`Scheduled tasks failed: ${failures.join(", ")}`);
}

export { CRON_LANES, runScheduledTasks, scheduledLanes, scheduledTasks, scheduledLane };
