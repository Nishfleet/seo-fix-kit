import { sendFirstAuditNudges } from "./activation-emails.js";
import { sendLifecycleEmails } from "./lifecycle-emails.js";
import { resumeDuePauses } from "./retention.js";
import { expireShopifyTestPlans } from "./shopify-billing.js";
import { sendFeedbackAsks } from "../routes/feedback.js";
import { withD1Retry } from "./d1-retry.js";
import { cleanupExpiredRows } from "./db.js";
import {
  failStaleRunningAuditJobs,
  rerunFixPackAudits,
  resumeStaleQueuedAuditJobs,
  runDueAuditSchedules
} from "../routes/audits.js";
import { sendDailyOpsDigest, sendUrgentOpsAlerts } from "../routes/admin.js";
import { recheckPendingSiteClaims } from "../routes/access.js";
import { runDueLargeRenderedCrawlWorkers } from "../routes/large-crawls.js";
import { runKeyPageWatch } from "./key-page-watch.js";
import { runUptimeChecks } from "./uptime.js";
import { runExpiryChecks } from "./expiry.js";
import { runAiVisibility } from "./ai-visibility.js";
import { ensureOwnBrandTracking } from "./own-brand-visibility.js";
import { recordSerpTurbulence } from "./serp-snapshots.js";
import { collectRankTasks, queueDailyRankChecks } from "./rank-queue.js";
import { runSilentCrawlerAlerts } from "./silent-crawlers.js";
import { runConnectionAlerts } from "./connection-alerts.js";
import { runTrafficAlerts } from "./traffic-alerts.js";
import { syncDueCallRail } from "./callrail.js";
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
      ["runConnectionAlerts", (scheduledEnv) => runConnectionAlerts(scheduledEnv)]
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
      ["resumeDuePauses", (scheduledEnv) => resumeDuePauses(scheduledEnv)],
      ["expireShopifyTestPlans", (scheduledEnv) => expireShopifyTestPlans(scheduledEnv)],
      [
        "sendLifecycleEmails",
        (scheduledEnv) => sendLifecycleEmails(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })
      ],
      ["sendFeedbackAsks", (scheduledEnv) => sendFeedbackAsks(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) })],
      ["sendDailyOpsDigest", sendDailyOpsDigest],
      ["runOutreachMail", (scheduledEnv) => runOutreachMail(scheduledEnv)]
    ],
    data: [
      ["cleanupExpiredRows", cleanupExpiredRows],
      ["ensureOwnBrandTracking", (scheduledEnv) => ensureOwnBrandTracking(scheduledEnv)],
      ["runAiVisibility", runAiVisibility],
      ["recordSerpTurbulence", (scheduledEnv) => recordSerpTurbulence(scheduledEnv)],
      ["queueDailyRankChecks", (scheduledEnv) => queueDailyRankChecks(scheduledEnv)],
      ["collectRankTasks", (scheduledEnv) => collectRankTasks(scheduledEnv)],
      ["syncDueCallRail", (scheduledEnv) => syncDueCallRail(scheduledEnv)],
      ["runBigQueryExports", runBigQueryExports],
      ["translateMissingUiStrings", translateMissingUiStrings],
      ["refreshGoogleUpdates", (scheduledEnv) => refreshGoogleUpdates(scheduledEnv)],
      ...(extra.data || [])
    ]
  };
}

function scheduledTasks(env, cron = "", extra = {}) {
  const lanes = scheduledLanes(env, extra);
  const lane = CRON_LANES[cron];
  return lane ? lanes[lane] : Object.values(lanes).flat();
}

async function runScheduledTasks(env, tasks, { budgetMs = LANE_BUDGET_MS, clock = Date.now } = {}) {
  const scheduledEnv = { ...env, WAITLIST_DB: withD1Retry(env.WAITLIST_DB) };
  const failures = [];
  const beats = [];
  const stopAt = clock() + budgetMs;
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

export { CRON_LANES, runScheduledTasks, scheduledLanes, scheduledTasks };
