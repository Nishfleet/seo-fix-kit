/** @description Writes a new large crawl to D1: the job, its batches and frontier rows, and the rest of a big frontier through the queue in chunks. */
import { buildCrawlInventory } from "../../../shared/crawl-inventory.js";
import { resolvesToPrivateAddress } from "../../../shared/url-safety.js";
import { createLargeRenderedCrawlJob } from "../../../shared/large-rendered-crawl.js";
import { runD1BatchChunks } from "../../lib/db.js";
import { sha256Hex, workerLargeCrawlId } from "../../lib/security.js";
import { cleanText } from "../../lib/text.js";

/** @typedef {import("./types").LargeCrawlAccess} LargeCrawlAccess */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlBatch} LargeCrawlBatch */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlFrontierRow} LargeCrawlFrontierRow */
/** @typedef {ReturnType<typeof createLargeRenderedCrawlJob>} CreatedLargeCrawl */
/** @typedef {ReturnType<typeof import("../../../shared/large-rendered-crawl.js").normalizeLargeRenderedCrawlRequest>} NormalizedLargeCrawlRequest */

/** @typedef {{ kind?: string, jobId?: string, rows?: LargeCrawlFrontierRow[], finalStatus?: string }} LargeCrawlFrontierMessage one queued chunk of frontier rows to store */

/** @param {Env} env @param {CreatedLargeCrawl} [created] always passed: the empty default would fail on created.job */
export async function insertLargeRenderedCrawl(env, created = /** @type {CreatedLargeCrawl} */ ({})) {
  const job = created.job;
  const jobStatement = env.WAITLIST_DB.prepare(
    `INSERT INTO large_crawl_jobs
      (id, owner_email, owner_session_hash, owner_invite_id, access_mode, target_url, target_host, incremental_mode, previous_crawl_job_id, crawl_fingerprint, target_pages, batch_size, max_concurrency, crawl_delay_ms, max_retries, status, frontier_url_count, frontier_stored_count, frontier_ingestion_status, rendered_url_count, failed_url_count, completed_batch_count, total_batch_count, inventory_status, inventory_summary_json, merge_status, report_id, error, created_at, updated_at, started_at, completed_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    job.id,
    job.ownerEmail,
    job.ownerSessionHash || null,
    job.ownerInviteId || null,
    job.accessMode || "self-serve",
    job.targetUrl,
    job.targetHost,
    job.incrementalMode ? 1 : 0,
    job.previousCrawlJobId || null,
    job.crawlFingerprint || null,
    job.targetPages,
    job.batchSize,
    job.maxConcurrency,
    job.crawlDelayMs,
    job.maxRetries,
    job.status,
    job.frontierUrlCount,
    job.frontierStoredCount || job.frontierUrlCount,
    job.frontierIngestionStatus || "complete",
    job.renderedUrlCount,
    job.failedUrlCount,
    job.completedBatchCount,
    job.totalBatchCount,
    job.inventoryStatus || null,
    JSON.stringify(job.inventorySummary || {}),
    job.mergeStatus || "blocked",
    job.reportId || null,
    job.error || null,
    job.createdAt,
    job.updatedAt,
    job.startedAt || null,
    job.completedAt || null,
    job.expiresAt
  );
  const batchStatements = (created.batches || []).map((batch) =>
    env.WAITLIST_DB.prepare(
      `INSERT INTO large_crawl_batches
        (id, crawl_job_id, batch_index, start_index, end_index, planned_url_count, rendered_url_count, failed_url_count, status, retry_count, error, leased_at, started_at, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      batch.id,
      batch.crawlJobId,
      batch.batchIndex,
      batch.startIndex,
      batch.endIndex,
      batch.plannedUrlCount,
      batch.renderedUrlCount,
      batch.failedUrlCount,
      batch.status,
      batch.retryCount,
      batch.error || null,
      batch.leasedAt || null,
      batch.startedAt || null,
      batch.completedAt || null,
      batch.createdAt,
      batch.updatedAt
    )
  );
  await env.WAITLIST_DB.batch([jobStatement, ...batchStatements]);
  await runD1BatchChunks(
    env,
    (created.frontierRows || []).map((row) => largeCrawlFrontierInsertStatement(env, row)),
    100
  );
}

/** @param {Env} env @param {string} jobId @param {Partial<NormalizedLargeCrawlRequest>} [normalized] @param {Partial<LargeCrawlAccess>} [access] */
export async function ingestRemainingLargeRenderedCrawlFrontier(env, jobId, normalized = {}, access = {}) {
  if (!jobId || !normalized.targetUrl) return;
  try {
    const inventory = await buildCrawlInventory(normalized.targetUrl, {
      includeUrls: true,
      maxUrls: normalized.targetPages,
      privateAddressResolver: resolvesToPrivateAddress
    });
    const full = createLargeRenderedCrawlJob({
      id: jobId,
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode || "self-serve",
      targetUrl: normalized.targetUrl,
      targetPages: normalized.targetPages,
      batchSize: normalized.batchSize,
      maxConcurrency: normalized.maxConcurrency,
      crawlDelayMs: normalized.crawlDelayMs,
      inventoryUrls: inventory.urls || [],
      seedUrls: normalized.seedUrls,
      idFactory: workerLargeCrawlId
    });
    const [existingUrls, existingBatches] = await Promise.all([
      env.WAITLIST_DB.prepare(`SELECT normalized_url FROM large_crawl_frontier WHERE crawl_job_id = ?`)
        .bind(jobId)
        .all(),
      env.WAITLIST_DB.prepare(`SELECT batch_index FROM large_crawl_batches WHERE crawl_job_id = ?`).bind(jobId).all()
    ]);
    const urlSet = new Set(existingUrls.results.map((row) => row.normalized_url).filter(Boolean));
    const batchIndexSet = new Set(existingBatches.results.map((row) => Number(row.batch_index || 0)).filter(Boolean));
    const missingBatches = full.batches.filter((batch) => !batchIndexSet.has(Number(batch.batchIndex || 0)));
    const missingFrontierRows = full.frontierRows.filter((row) => !urlSet.has(row.normalizedUrl || row.url || ""));
    const finalStatus = largeCrawlFrontierIngestionStatus(full.frontierRows.length, normalized.targetPages, inventory);
    const pending = missingFrontierRows.length > 0;
    const now = new Date().toISOString();
    const fingerprint = await largeCrawlFingerprint(normalized.targetUrl, full.frontierRows);
    await env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_jobs
       SET frontier_url_count = ?, frontier_stored_count = ?, frontier_ingestion_status = ?, total_batch_count = ?, inventory_status = ?, inventory_summary_json = ?, crawl_fingerprint = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        full.frontierRows.length,
        full.frontierRows.length - missingFrontierRows.length,
        pending ? "ingesting" : finalStatus,
        full.batches.length,
        inventory.status || "empty",
        JSON.stringify(inventory.summary || {}),
        fingerprint,
        now,
        jobId
      )
      .run();
    await runD1BatchChunks(
      env,
      missingBatches.map((batch) =>
        largeCrawlBatchInsertStatement(env, pending ? { ...batch, status: "waiting" } : batch, { orIgnore: true })
      )
    );
    if (!pending) return;
    for (const rows of largeCrawlFrontierChunks(missingFrontierRows)) {
      const message = { kind: LARGE_CRAWL_FRONTIER_MESSAGE, jobId, rows, finalStatus };
      if (env.AUDIT_QUEUE) await env.AUDIT_QUEUE.send(message);
      else await storeLargeCrawlFrontierChunk(env, message);
    }
  } catch (error) {
    await env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_jobs SET frontier_ingestion_status = 'failed', error = ?, updated_at = ? WHERE id = ?`
    )
      .bind(
        cleanText(/** @type {Error | undefined} */ (error)?.message || "Frontier ingestion failed.", 500),
        new Date().toISOString(),
        jobId
      )
      .run();
  }
}

export const LARGE_CRAWL_FRONTIER_MESSAGE = "large-crawl-frontier";

const LARGE_CRAWL_FRONTIER_MESSAGE_BYTES = 90_000;

/** @param {LargeCrawlFrontierRow[]} [rows] */
export function largeCrawlFrontierChunks(rows = []) {
  /** @type {LargeCrawlFrontierRow[][]} */
  const chunks = [];
  /** @type {LargeCrawlFrontierRow[]} */
  let chunk = [];
  let bytes = 0;
  for (const row of rows) {
    const size = JSON.stringify(row).length + 1;
    if (chunk.length && bytes + size > LARGE_CRAWL_FRONTIER_MESSAGE_BYTES) {
      chunks.push(chunk);
      chunk = [];
      bytes = 0;
    }
    chunk.push(row);
    bytes += size;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}

/** @param {Env} env @param {LargeCrawlFrontierMessage} [message] */
export async function storeLargeCrawlFrontierChunk(env, message = {}) {
  const jobId = String(message.jobId || "");
  if (!jobId || jobId.length > 80) return;
  const rows = (Array.isArray(message.rows) ? message.rows : []).filter((row) => row?.crawlJobId === jobId);
  await runD1BatchChunks(
    env,
    rows.map((row) => largeCrawlFrontierInsertStatement(env, row, { orIgnore: true }))
  );
  const job = await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_jobs
     SET frontier_stored_count = (SELECT COUNT(*) FROM large_crawl_frontier WHERE crawl_job_id = ?1), updated_at = ?2
     WHERE id = ?1 AND frontier_ingestion_status = 'ingesting'
     RETURNING frontier_stored_count, frontier_url_count`
  )
    .bind(jobId, new Date().toISOString())
    .first();
  if (!job || Number(job.frontier_stored_count || 0) < Number(job.frontier_url_count || 0)) return;
  const now = new Date().toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_batches SET status = 'queued', updated_at = ? WHERE crawl_job_id = ? AND status = 'waiting'`
    ).bind(now, jobId),
    env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_jobs SET frontier_ingestion_status = ?, updated_at = ? WHERE id = ? AND frontier_ingestion_status = 'ingesting'`
    ).bind(String(message.finalStatus || "complete").slice(0, 20), now, jobId)
  ]);
}

/** @param {number} [frontierCount] @param {number} [targetPages] @param {{ summary?: { truncated?: boolean, [field: string]: unknown } }} [inventory] */
export function largeCrawlFrontierIngestionStatus(frontierCount = 0, targetPages = 0, inventory = {}) {
  const stored = Number(frontierCount || 0);
  if (!stored) return "empty";
  if (stored >= Number(targetPages || 0)) return "complete";
  return inventory.summary?.truncated ? "partial" : "complete";
}

/** @param {Env} env @param {Partial<LargeCrawlBatch>} [batch] @param {{ orIgnore?: boolean }} [options] */
export function largeCrawlBatchInsertStatement(env, batch = {}, options = {}) {
  return env.WAITLIST_DB.prepare(
    `INSERT${options.orIgnore ? " OR IGNORE" : ""} INTO large_crawl_batches
      (id, crawl_job_id, batch_index, start_index, end_index, planned_url_count, rendered_url_count, failed_url_count, status, retry_count, error, leased_at, started_at, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    batch.id,
    batch.crawlJobId,
    batch.batchIndex,
    batch.startIndex,
    batch.endIndex,
    batch.plannedUrlCount,
    batch.renderedUrlCount,
    batch.failedUrlCount,
    batch.status,
    batch.retryCount,
    batch.error || null,
    batch.leasedAt || null,
    batch.startedAt || null,
    batch.completedAt || null,
    batch.createdAt,
    batch.updatedAt
  );
}

/** @param {Env} env @param {Partial<LargeCrawlFrontierRow>} [row] @param {{ orIgnore?: boolean }} [options] */
export function largeCrawlFrontierInsertStatement(env, row = {}, options = {}) {
  return env.WAITLIST_DB.prepare(
    `INSERT${options.orIgnore ? " OR IGNORE" : ""} INTO large_crawl_frontier
      (id, crawl_job_id, batch_id, batch_index, url, normalized_url, status, retry_count, last_error, discovered_from, depth, priority, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    row.id,
    row.crawlJobId,
    row.batchId,
    row.batchIndex,
    row.url,
    row.normalizedUrl,
    row.status,
    row.retryCount,
    row.lastError || null,
    row.discoveredFrom || null,
    row.depth || 0,
    row.priority || 0,
    row.createdAt,
    row.updatedAt
  );
}

/** @param {string} [targetUrl] @param {{ normalizedUrl?: string, url?: string }[] | null} [frontierRows] */
export async function largeCrawlFingerprint(targetUrl = "", frontierRows = []) {
  return sha256Hex(
    [targetUrl, ...(frontierRows || []).slice(0, 50000).map((row) => row.normalizedUrl || row.url || "")].join("\n")
  );
}
