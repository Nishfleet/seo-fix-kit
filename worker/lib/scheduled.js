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
import { recordedApply } from "../routes/cms-fixes.js";
import { reportFixesUnlocked } from "../routes/fix-kit.js";
import { sweepStuckProspects } from "../routes/agency.js";

const appOriginFor = (env) => String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");

function scheduledTasks(env) {
  const tasks = [
    ["cleanupExpiredRows", cleanupExpiredRows],
    [
      "auditJobs",
      async (scheduledEnv) => {
        await failStaleRunningAuditJobs(scheduledEnv);
        await resumeStaleQueuedAuditJobs(scheduledEnv, { appOrigin: appOriginFor(scheduledEnv) });
      }
    ],
    ["sweepStuckProspects", (scheduledEnv) => sweepStuckProspects(scheduledEnv)],
    ["recheckPendingSiteClaims", recheckPendingSiteClaims],
    ["runDueAuditSchedules", runDueAuditSchedules],
    ["rerunFixPackAudits", rerunFixPackAudits],
    ["runUptimeChecks", runUptimeChecks],
    ["runKeyPageWatch", (scheduledEnv) => runKeyPageWatch(scheduledEnv)],
    ["runExpiryChecks", (scheduledEnv) => runExpiryChecks(scheduledEnv)],
    ["recordStatusCheck", (scheduledEnv) => recordStatusCheck(scheduledEnv)],
    ["pollUpstreamStatus", (scheduledEnv) => pollUpstreamStatus(scheduledEnv)]
  ];
  tasks.push(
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
    ["sendUrgentOpsAlerts", sendUrgentOpsAlerts]
  );
  if (String(env.SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED || "").toLowerCase() !== "false") {
    tasks.push(["runDueLargeRenderedCrawlWorkers", runDueLargeRenderedCrawlWorkers]);
  }
  tasks.push(["ensureOwnBrandTracking", (scheduledEnv) => ensureOwnBrandTracking(scheduledEnv)]);
  tasks.push(["runAiVisibility", runAiVisibility]);
  tasks.push(["recordSerpTurbulence", (scheduledEnv) => recordSerpTurbulence(scheduledEnv)]);
  tasks.push(["queueDailyRankChecks", (scheduledEnv) => queueDailyRankChecks(scheduledEnv)]);
  tasks.push(["collectRankTasks", (scheduledEnv) => collectRankTasks(scheduledEnv)]);
  tasks.push(["runTrafficAlerts", (scheduledEnv) => runTrafficAlerts(scheduledEnv)]);
  tasks.push(["runSilentCrawlerAlerts", (scheduledEnv) => runSilentCrawlerAlerts(scheduledEnv)]);
  tasks.push(["runConnectionAlerts", (scheduledEnv) => runConnectionAlerts(scheduledEnv)]);
  tasks.push([
    "runMetaTemplates",
    (scheduledEnv) => runMetaTemplates(scheduledEnv, { unlocked: reportFixesUnlocked, apply: recordedApply })
  ]);
  tasks.push(["runOutreachMail", (scheduledEnv) => runOutreachMail(scheduledEnv)]);
  tasks.push(["syncDueCallRail", (scheduledEnv) => syncDueCallRail(scheduledEnv)]);
  tasks.push(["runBigQueryExports", runBigQueryExports]);
  tasks.push(["translateMissingUiStrings", translateMissingUiStrings]);
  tasks.push(["refreshGoogleUpdates", (scheduledEnv) => refreshGoogleUpdates(scheduledEnv)]);
  return tasks;
}

async function runScheduledTasks(env, tasks) {
  const scheduledEnv = { ...env, WAITLIST_DB: withD1Retry(env.WAITLIST_DB) };
  const failures = [];
  const beats = [];
  for (const [name, task] of tasks) {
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

export { runScheduledTasks, scheduledTasks };
