/** @description Processing one audit job: claiming it, running the crawl in chunks with checkpoints and progress writes, and queueing or running jobs. */
import { checkpointJson } from "../../../shared/crawl-checkpoint.js";
import { friendlyCheckError } from "../public-check.js";
import { clampPageLimit } from "../../../shared/audit-engine.js";
import { contentPolicyFor } from "../../lib/content-policy.js";
import { openJson } from "../../lib/secret-box.js";
import { resolvesToPrivateAddress } from "../../../shared/url-safety.js";
import { templateSummary } from "../../../shared/agency-kit.js";
import { saveAuditReportWithContext } from "../../lib/report-data.js";
import { apiAuditResponse } from "../../lib/serializers.js";
import { cleanText, isSafeUuid, isoDaysFromDate, isoSecondsFromNow, parseJson } from "../../lib/text.js";
import { deliverApiWebhooks } from "../../lib/webhooks.js";
import { crawlAuthAad, auditCheckpointKey } from "./common.js";
import { sendAuditQueueMessage } from "./queue.js";
import { gatherAuditInputs, auditOptionsFromInputs } from "./inputs.js";
import { runPostAuditSteps } from "./post-audit.js";
import { auditUrl } from "./engine.js";

/** @typedef {{ id: string, owner_email: string, target_host: string, owner_session_hash: string | null, owner_invite_id: string | null, access_mode: string | null, target_url: string, max_pages: number | null, schedule_id: string | null, crawl_auth_sealed: string | null, keyword_rows_json: string | null, backlink_rows_json: string | null, competitor_urls_json: string | null, extraction_rules_json: string | null, crawl_settings_json: string | null, rendered_crawl_target: number | null, audit_template: string | null, local_seo_input_json: string }} JobRow An audit_jobs row */
/** @typedef {Awaited<ReturnType<typeof auditUrl>> & { checkpoint?: unknown, warnings?: string[], auditTemplate?: unknown }} ChunkReport A finished report, or one chunk with its checkpoint */
/** @typedef {{ enqueuedAt?: string, appOrigin?: string, busySince?: string, privateAddressResolver?: typeof resolvesToPrivateAddress, runAudit?: typeof auditUrl, chunkMs?: number }} JobContext */

async function crawlAuthFor(/** @type {Env} */ env, /** @type {JobRow} */ row) {
  if (!row.crawl_auth_sealed) return null;
  try {
    return await openJson(env, row.crawl_auth_sealed, crawlAuthAad(row));
  } catch (error) {
    throw new Error("The saved staging password can't be read any more. Run the audit again with the password.", {
      cause: error
    });
  }
}

const BROWSER_BUSY_RETRY_SECONDS = 60;

const BROWSER_BUSY_RAW_AFTER_SECONDS = 10 * 60;

const AUDIT_CHUNK_MS = 8 * 60 * 1000;

async function readAuditCheckpoint(/** @type {Env} */ env, /** @type {string} */ jobId) {
  if (!env.REPORTS) return null;
  const object = await env.REPORTS.get(auditCheckpointKey(jobId));
  return object ? parseJson(await object.text(), null) : null;
}

const AUDITS_RUNNING_PER_OWNER = 2;

const OWNER_BUSY_RETRY_SECONDS = 20;

export async function enqueueAuditJob(
  /** @type {Env} */ env,
  /** @type {ExecutionContext | null} */ ctx,
  /** @type {string} */ jobId,
  /** @type {string} */ appOrigin,
  /** @type {{ tick?: { queueDown?: boolean } | null, sleep?: NonNullable<Parameters<typeof sendAuditQueueMessage>[3]>["sleep"] }} */ {
    tick = null,
    sleep
  } = {}
) {
  if (!env.AUDIT_QUEUE) {
    const processing = processAuditJob(env, jobId, { appOrigin });
    if (ctx?.waitUntil) ctx.waitUntil(processing);
    else await processing;
    return true;
  }
  if (tick?.queueDown) return false;
  const sent = await sendAuditQueueMessage(env, { kind: "audit-job", jobId, appOrigin }, undefined, { sleep });
  if (!sent && tick) tick.queueDown = true;
  return sent;
}

const PROGRESS_WRITE_MS = 4000;

function auditProgressRecorder(/** @type {Env} */ env, /** @type {string} */ jobId) {
  let lastWrite = 0;
  return (/** @type {number} */ pagesDone) => {
    const now = Date.now();
    if (now - lastWrite < PROGRESS_WRITE_MS) return;
    lastWrite = now;
    env.WAITLIST_DB.prepare(`UPDATE audit_jobs SET progress_pages = ? WHERE id = ? AND status = 'running'`)
      .bind(pagesDone, jobId)
      .run()
      .catch((/** @type {unknown} */ error) => console.error("Audit progress write failed", jobId, error));
  };
}

function auditFindingsRecorder(/** @type {Env} */ env, /** @type {string} */ jobId) {
  let lastWrite = -Infinity;
  return (/** @type {{ critical: number, warning: number }} */ found) => {
    const now = Date.now();
    if (now - lastWrite < PROGRESS_WRITE_MS) return;
    lastWrite = now;
    env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs SET progress_critical = ?, progress_warnings = ? WHERE id = ? AND status = 'running'`
    )
      .bind(found.critical, found.warning, jobId)
      .run()
      .catch((/** @type {unknown} */ error) => console.error("Audit findings progress write failed", jobId, error));
  };
}

export async function processAuditJob(
  /** @type {Env} */ env,
  /** @type {string} */ jobId,
  /** @type {JobContext} */ context = {}
) {
  if (!isSafeUuid(jobId)) return;

  const startedAt = new Date().toISOString();
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE audit_jobs
     SET status = 'running', started_at = ?, updated_at = ?
     WHERE id = ? AND status = 'queued'
       AND (SELECT count(*) FROM audit_jobs AS busy
            WHERE busy.owner_email = audit_jobs.owner_email AND busy.status = 'running') < ?`
  )
    .bind(startedAt, startedAt, jobId, AUDITS_RUNNING_PER_OWNER)
    .run();
  if (Number(claimed?.meta?.changes || 0) !== 1) {
    const waiting = await env.WAITLIST_DB.prepare(`SELECT status, enqueued_at FROM audit_jobs WHERE id = ? LIMIT 1`)
      .bind(jobId)
      .first();
    const duplicate = Boolean(context.enqueuedAt && waiting?.enqueued_at && context.enqueuedAt !== waiting.enqueued_at);
    if (waiting?.status === "queued" && !duplicate) {
      await sendAuditQueueMessage(
        env,
        {
          kind: "audit-job",
          jobId,
          appOrigin: context.appOrigin || "https://seofixkit.com",
          ...(context.busySince ? { busySince: context.busySince } : {})
        },
        { delaySeconds: OWNER_BUSY_RETRY_SECONDS }
      );
    }
    return;
  }

  const row = /** @type {JobRow | null} */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM audit_jobs WHERE id = ? LIMIT 1`).bind(jobId).first()
  );
  if (!row?.id) return;

  try {
    if (await (context.privateAddressResolver || resolvesToPrivateAddress)(new URL(row.target_url).hostname)) {
      throw new Error("This URL points at a private or internal address and cannot be audited.");
    }
    const importedKeywordRows = parseJson(row.keyword_rows_json, []);
    const importedBacklinkRows = parseJson(row.backlink_rows_json, []);
    const competitorUrls = parseJson(row.competitor_urls_json, []);
    const checkpoint = await readAuditCheckpoint(env, jobId);
    const inputsPending = checkpoint?.inputs
      ? Promise.resolve(checkpoint.inputs)
      : gatherAuditInputs(env, /** @type {Parameters<typeof gatherAuditInputs>[1]} the same audit_jobs row */ (row), {
          competitorUrls,
          importedBacklinkRows,
          importedKeywordRows
        });
    const rawHtmlOnly =
      checkpoint?.rawHtmlOnly === true ||
      Boolean(context.busySince && context.busySince <= isoSecondsFromNow(-BROWSER_BUSY_RAW_AFTER_SECONDS));
    const lateOptions = inputsPending.then((inputs) =>
      auditOptionsFromInputs(
        inputs,
        /** @type {Parameters<typeof auditOptionsFromInputs>[1]} the same audit_jobs row */ (row),
        { importedBacklinkRows, importedKeywordRows }
      )
    );
    lateOptions.catch(() => {});
    const report = /** @type {ChunkReport} */ (
      await (context.runAudit || auditUrl)(row.target_url, env, {
        crawlResume: checkpoint?.crawl || null,
        crawlStopAt: env.REPORTS ? Date.now() + (context.chunkMs ?? AUDIT_CHUNK_MS) : 0,
        maxPages: clampPageLimit(row.max_pages || 10),
        onProgress: auditProgressRecorder(env, jobId),
        onFindings: auditFindingsRecorder(env, jobId),
        appOrigin: context.appOrigin || "https://seofixkit.com",
        competitorUrls,
        extractionRules: parseJson(row.extraction_rules_json, []),
        contentPolicy: await contentPolicyFor(env, row.owner_email, row.target_host),
        crawlSettings: parseJson(row.crawl_settings_json, null),
        crawlAuth: await crawlAuthFor(env, row),
        renderedCrawlTarget: row.rendered_crawl_target || 0,
        ...(rawHtmlOnly ? { rawHtmlOnly: true } : {}),
        lateOptions
      })
    );
    const inputs = await inputsPending;
    const {
      searchData,
      bingBacklinks,
      links,
      keywordVolumes,
      keywordIdeas,
      rankTracking,
      localRankGrid,
      localCitations,
      adsAccount,
      microsoftAdsAccount
    } = inputs;
    if (report?.checkpoint) {
      await env.REPORTS.put(
        auditCheckpointKey(jobId),
        checkpointJson({ inputs, crawl: report.checkpoint, ...(rawHtmlOnly ? { rawHtmlOnly: true } : {}) })
      );
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_jobs SET status = 'queued', started_at = NULL, updated_at = ? WHERE id = ? AND status = 'running'`
      )
        .bind(new Date().toISOString(), jobId)
        .run();
      await sendAuditQueueMessage(
        env,
        {
          kind: "audit-job",
          jobId,
          appOrigin: context.appOrigin || "https://seofixkit.com"
        },
        undefined
      );
      return;
    }
    await env.REPORTS?.delete(auditCheckpointKey(jobId)).catch(() => {});
    const dataWarnings = [
      ...searchData.warnings,
      ...(bingBacklinks?.warnings || []),
      ...(keywordVolumes?.warnings || []),
      ...(keywordIdeas?.warnings || []),
      ...(links?.warnings || []),
      ...(rankTracking?.warnings || []),
      ...(localRankGrid?.warnings || []),
      ...(localCitations?.warnings || []),
      ...(adsAccount?.warnings || []),
      ...(microsoftAdsAccount?.warnings || []),
      ...(inputs.openaiAdsAccount?.warnings || []),
      ...(inputs.cruxHistory?.warnings || [])
    ];
    if (dataWarnings.length && Array.isArray(report?.warnings)) report.warnings.push(...dataWarnings);
    if (row.audit_template && report)
      report.auditTemplate = templateSummary(
        row.audit_template,
        /** @type {Parameters<typeof templateSummary>[1]} */ (report)
      );
    const stillWanted = await env.WAITLIST_DB.prepare(`SELECT id FROM audit_jobs WHERE id = ? LIMIT 1`)
      .bind(jobId)
      .first();
    if (!stillWanted?.id) return;
    const saved = await saveAuditReportWithContext(
      report,
      env,
      {
        ownerEmail: row.owner_email,
        sessionHash: row.owner_session_hash || "",
        inviteId: row.owner_invite_id || null,
        accessMode: row.access_mode || "invite"
      },
      context.appOrigin || "https://seofixkit.com",
      { jobId }
    );
    if (!saved) return;
    const completedAt = new Date().toISOString();
    const completed = await env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs
       SET status = 'completed', report_id = ?, error = NULL, completed_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(saved.id, completedAt, completedAt, jobId)
      .run();
    if (Number(completed?.meta?.changes || 0) !== 1) return;
    await runPostAuditSteps(env, {
      jobId,
      row: /** @type {Parameters<typeof runPostAuditSteps>[1]["row"]} the same audit_jobs row */ (
        /** @type {unknown} */ (row)
      ),
      saved,
      completedAt,
      rankTracking,
      context
    });
  } catch (error) {
    // upstream: https://developers.cloudflare.com/browser-run/limits/ — Cloudflare's browser concurrency limits are transient, so requeue instead of failing.
    const busySince = context.busySince || new Date().toISOString();
    if (
      /** @type {{ code?: string }} */ (error)?.code === "BROWSER_BUSY" &&
      busySince > isoSecondsFromNow(-2 * 60 * 60)
    ) {
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_jobs
         SET status = 'queued', started_at = NULL, error = NULL, updated_at = ?,
             busy_retries = busy_retries + 1, busy_since = COALESCE(busy_since, ?)
         WHERE id = ? AND status = 'running'`
      )
        .bind(new Date().toISOString(), busySince, jobId)
        .run();
      await sendAuditQueueMessage(
        env,
        { kind: "audit-job", jobId, appOrigin: context.appOrigin || "https://seofixkit.com", busySince },
        { delaySeconds: BROWSER_BUSY_RETRY_SECONDS }
      );
      return;
    }
    const completedAt = new Date().toISOString();
    const message =
      /** @type {{ code?: string }} */ (error)?.code === "BROWSER_BUSY"
        ? "Our audit browsers stayed busy for two hours, so this audit stopped. Run it again."
        : cleanText(
            await friendlyCheckError(error, {
              env,
              where: `audit-job:${jobId}`,
              fallback: "The audit failed. Try another URL."
            }),
            260
          );
    const failed = await env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs
       SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND status = 'running'`
    )
      .bind(message, completedAt, completedAt, jobId)
      .run();
    if (Number(failed?.meta?.changes || 0) !== 1) {
      console.error("Audit finished, but a step after saving the report failed", jobId, error);
      return;
    }
    await env.REPORTS?.delete(auditCheckpointKey(jobId)).catch(() => {});
    if (row.schedule_id) {
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_schedules
         SET last_error = ?, next_run_at = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(message, isoDaysFromDate(completedAt, 1), completedAt, row.schedule_id)
        .run();
    }
    await deliverApiWebhooks(env, row.owner_email, "audit.failed", {
      audit: apiAuditResponse({
        ...row,
        status: "failed",
        error: message,
        completed_at: completedAt,
        updated_at: completedAt
      }),
      error: message
    });
  }
}
