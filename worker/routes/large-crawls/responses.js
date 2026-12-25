/** @description Turns large crawl job, batch, frontier and proof rows into the app and API response shapes, including the issue summary of a crawl. */
import { largeCrawlSummaryFromRow, largeCrawlSummarySql } from "../../../shared/large-crawl-issues.js";
import {
  LARGE_RENDERED_CRAWL_MAX_RETRIES,
  largeRenderedCrawlMergeReadiness,
  largeRenderedCrawlResponse
} from "../../../shared/large-rendered-crawl.js";
import { parseJson } from "../../lib/text.js";

/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */
/** @typedef {import("./types").LargeCrawlBatchRow} LargeCrawlBatchRow */
/** @typedef {import("./types").LargeCrawlFrontierDbRow} LargeCrawlFrontierDbRow */
/** @typedef {import("./types").LargeCrawlProofDbRow} LargeCrawlProofDbRow */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlBatch} LargeCrawlBatch */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlBatchInput} LargeCrawlBatchInput */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlFrontierInput} LargeCrawlFrontierInput */
/** @typedef {Awaited<ReturnType<typeof largeRenderedCrawlResponseForRow>>} LargeCrawlAppResponse */

/** @param {Env} env @param {string} jobId */
export async function largeCrawlSiteSummary(env, jobId) {
  const row = await env.WAITLIST_DB.prepare(largeCrawlSummarySql()).bind(jobId).first();
  return largeCrawlSummaryFromRow(row);
}

/** @param {ReturnType<typeof largeCrawlSummaryFromRow>} summary @param {string} jobId */
export function apiLargeCrawlSiteSummary(summary, jobId) {
  return {
    pages_checked: summary.pagesChecked,
    critical: summary.critical,
    warning: summary.warning,
    notice: summary.notice,
    issues: summary.issues.map((issue) => ({
      ...issue,
      csv_url: `/v1/large-crawls/${encodeURIComponent(jobId)}/issues/${issue.id}.csv`
    }))
  };
}

/** @param {Env} env @param {Partial<LargeCrawlJobRow>} [row] @param {{ samples?: boolean }} [options] */
export async function largeRenderedCrawlResponseForRow(env, row = {}, options = {}) {
  /** @type {{ results: Record<string, unknown>[] }} */
  const none = { results: [] };
  const [batchRows, frontier, proofs, deadLetters] = await Promise.all([
    env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_batches WHERE crawl_job_id = ? ORDER BY batch_index ASC`)
      .bind(row.id)
      .all(),
    options.samples === false
      ? none
      : env.WAITLIST_DB.prepare(
          `SELECT * FROM large_crawl_frontier WHERE crawl_job_id = ? ORDER BY priority ASC LIMIT 20`
        )
          .bind(row.id)
          .all(),
    options.samples === false
      ? none
      : env.WAITLIST_DB.prepare(
          `SELECT * FROM large_crawl_url_proofs WHERE crawl_job_id = ? ORDER BY rendered_at DESC LIMIT 20`
        )
          .bind(row.id)
          .all(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM large_crawl_dead_letters WHERE crawl_job_id = ? AND status = 'open'`
    )
      .bind(row.id)
      .first()
  ]);
  const loaded = { batches: /** @type {LargeCrawlBatchRow[]} */ (batchRows.results || []) };
  const job = largeCrawlJobFromRow(row);
  const batches = (loaded.batches || []).map(largeCrawlBatchFromRow);
  const sampleFrontier = /** @type {LargeCrawlFrontierDbRow[]} */ (frontier.results).map(largeCrawlFrontierFromRow);
  const sampleProof = /** @type {LargeCrawlProofDbRow[]} */ (proofs.results).map(largeCrawlProofFromRow);
  const response = largeRenderedCrawlResponse(job, batches, sampleFrontier, sampleProof);
  return {
    ...response,
    inventory: {
      status: row.inventory_status || "",
      summary: parseJson(row.inventory_summary_json, {})
    },
    incrementalMode: Boolean(row.incremental_mode),
    previousCrawlJobId: row.previous_crawl_job_id || "",
    crawlFingerprint: row.crawl_fingerprint || "",
    frontierIngestionStatus: row.frontier_ingestion_status || "pending",
    frontierStoredCount: Number(row.frontier_stored_count || row.frontier_url_count || 0),
    mergeStatus: row.merge_status || "blocked",
    mergeReadiness: largeRenderedCrawlMergeReadiness(job, batches, [], []),
    deadLetterCount: Number(deadLetters?.count || 0)
  };
}

/** @param {Partial<LargeCrawlJobRow>} [row] */
export function largeCrawlJobFromRow(row = {}) {
  return {
    id: row.id || "",
    ownerEmail: row.owner_email || "",
    accessMode: row.access_mode || "self-serve",
    targetUrl: row.target_url || "",
    targetHost: row.target_host || "",
    incrementalMode: Boolean(row.incremental_mode),
    previousCrawlJobId: row.previous_crawl_job_id || "",
    crawlFingerprint: row.crawl_fingerprint || "",
    targetPages: Number(row.target_pages || 0),
    batchSize: Number(row.batch_size || 1000),
    maxConcurrency: Number(row.max_concurrency || 4),
    crawlDelayMs: Number(row.crawl_delay_ms || 250),
    maxRetries: Number(row.max_retries || LARGE_RENDERED_CRAWL_MAX_RETRIES),
    status: row.status || "queued",
    frontierUrlCount: Number(row.frontier_url_count || 0),
    frontierIngestionStatus: row.frontier_ingestion_status || "pending",
    renderedUrlCount: Number(row.rendered_url_count || 0),
    failedUrlCount: Number(row.failed_url_count || 0),
    completedBatchCount: Number(row.completed_batch_count || 0),
    totalBatchCount: Number(row.total_batch_count || 0),
    error: row.error || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    startedAt: row.started_at || "",
    completedAt: row.completed_at || "",
    expiresAt: row.expires_at || ""
  };
}

/** @param {Partial<LargeCrawlBatchRow>} [row]
 * @returns {LargeCrawlBatch} */
export function largeCrawlBatchFromRow(row = {}) {
  return {
    id: row.id || "",
    crawlJobId: row.crawl_job_id || "",
    batchIndex: Number(row.batch_index || 0),
    startIndex: Number(row.start_index || 0),
    endIndex: Number(row.end_index || 0),
    plannedUrlCount: Number(row.planned_url_count || 0),
    renderedUrlCount: Number(row.rendered_url_count || 0),
    failedUrlCount: Number(row.failed_url_count || 0),
    status: row.status || "queued",
    retryCount: Number(row.retry_count || 0),
    error: row.error || "",
    leasedAt: row.leased_at || "",
    startedAt: row.started_at || "",
    completedAt: row.completed_at || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

/** @param {Partial<LargeCrawlFrontierDbRow>} [row] */
export function largeCrawlFrontierFromRow(row = {}) {
  return {
    id: row.id || "",
    crawlJobId: row.crawl_job_id || "",
    batchId: row.batch_id || "",
    batchIndex: Number(row.batch_index || 0),
    url: row.url || "",
    normalizedUrl: row.normalized_url || row.url || "",
    status: row.status || "queued",
    retryCount: Number(row.retry_count || 0),
    lastError: row.last_error || "",
    discoveredFrom: row.discovered_from || "",
    depth: Number(row.depth || 0),
    priority: Number(row.priority || 0),
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

/** @param {Partial<LargeCrawlProofDbRow>} [row] */
export function largeCrawlProofFromRow(row = {}) {
  return {
    id: row.id || "",
    crawlJobId: row.crawl_job_id || "",
    batchId: row.batch_id || "",
    frontierId: row.frontier_id || "",
    url: row.url || "",
    finalUrl: row.final_url || "",
    statusCode: Number(row.status_code || 0),
    title: row.title || "",
    canonical: row.canonical || "",
    renderedAt: row.rendered_at || ""
  };
}

/** @param {Partial<LargeCrawlAppResponse>} [response] */
export function apiLargeRenderedCrawlResponse(response = {}) {
  return {
    large_crawl_id: response.id || "",
    status: response.status || "queued",
    url: response.targetUrl || "",
    target_host: response.targetHost || "",
    target_pages: response.targetPages || 0,
    batch_size: response.batchSize || 1000,
    max_concurrency: response.maxConcurrency || 4,
    crawl_delay_ms: response.crawlDelayMs || 250,
    max_retries: response.maxRetries || LARGE_RENDERED_CRAWL_MAX_RETRIES,
    progress: response.progress || {},
    batches: (response.batches || []).map(apiLargeCrawlBatchResponse),
    sample_frontier: (response.sampleFrontier || []).map(apiLargeCrawlFrontierResponse),
    sample_proof: response.sampleProof || [],
    inventory: response.inventory || {},
    incremental_mode: Boolean(response.incrementalMode),
    previous_crawl_job_id: response.previousCrawlJobId || "",
    crawl_fingerprint: response.crawlFingerprint || "",
    frontier_ingestion_status: response.frontierIngestionStatus || "pending",
    frontier_stored_count: response.frontierStoredCount || 0,
    merge_status: response.mergeStatus || "blocked",
    merge_readiness: response.mergeReadiness || {},
    dead_letter_count: response.deadLetterCount || 0,
    error: response.error || "",
    created_at: response.createdAt || "",
    updated_at: response.updatedAt || "",
    started_at: response.startedAt || "",
    completed_at: response.completedAt || "",
    expires_at: response.expiresAt || ""
  };
}

/** @param {Partial<LargeCrawlBatch>} [batch] */
export function largeCrawlBatchResponse(batch = {}) {
  return {
    id: batch.id || "",
    batchIndex: Number(batch.batchIndex || 0),
    startIndex: Number(batch.startIndex || 0),
    endIndex: Number(batch.endIndex || 0),
    plannedUrlCount: Number(batch.plannedUrlCount || 0),
    renderedUrlCount: Number(batch.renderedUrlCount || 0),
    failedUrlCount: Number(batch.failedUrlCount || 0),
    status: batch.status || "queued",
    retryCount: Number(batch.retryCount || 0),
    error: batch.error || "",
    updatedAt: batch.updatedAt || ""
  };
}

/** @param {LargeCrawlBatchInput} [batch] */
export function apiLargeCrawlBatchResponse(batch = {}) {
  return {
    batch_id: batch.id || "",
    batch_index: Number(batch.batchIndex || batch.batch_index || 0),
    start_index: Number(batch.startIndex || batch.start_index || 0),
    end_index: Number(batch.endIndex || batch.end_index || 0),
    planned_url_count: Number(batch.plannedUrlCount || batch.planned_url_count || 0),
    rendered_url_count: Number(batch.renderedUrlCount || batch.rendered_url_count || 0),
    failed_url_count: Number(batch.failedUrlCount || batch.failed_url_count || 0),
    status: batch.status || "queued",
    retry_count: Number(batch.retryCount || batch.retry_count || 0),
    error: batch.error || "",
    updated_at: batch.updatedAt || batch.updated_at || ""
  };
}

/** @param {LargeCrawlFrontierInput} [row] */
export function apiLargeCrawlFrontierResponse(row = {}) {
  return {
    frontier_id: row.id || "",
    batch_id: row.batchId || row.batch_id || "",
    url: row.url || "",
    status: row.status || "queued",
    retry_count: Number(row.retryCount || row.retry_count || 0),
    last_error: row.lastError || row.last_error || ""
  };
}
