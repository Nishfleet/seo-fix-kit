/** @description Claiming and processing large crawl batches: batch leases, rendering the batch URLs and releasing or deferring what was not processed. */
import { largeCrawlProofWriteStatus } from "../../../shared/large-crawl-proof-writer.js";
import {
  LARGE_RENDERED_CRAWL_MAX_RETRIES,
  claimNextLargeRenderedCrawlBatch
} from "../../../shared/large-rendered-crawl.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { runBounded } from "../../lib/bounded.js";
import { runD1BatchChunks } from "../../lib/db.js";
import { jsonNoStore } from "../../lib/http.js";
import { cleanText } from "../../lib/text.js";
import { body, number, parseJsonBody } from "../../lib/validation.js";
import { workerAuditEngine } from "../audits.js";
import {
  LARGE_RENDERED_CRAWL_LEASE_MS,
  LARGE_RENDERED_CRAWL_CHUNK_MAX,
  loadLargeRenderedCrawl,
  pathId
} from "./common.js";
import {
  largeRenderedCrawlResponseForRow,
  largeCrawlJobFromRow,
  largeCrawlBatchFromRow,
  largeCrawlFrontierFromRow,
  apiLargeRenderedCrawlResponse,
  largeCrawlBatchResponse,
  apiLargeCrawlBatchResponse,
  apiLargeCrawlFrontierResponse
} from "./responses.js";
import { saveLargeRenderedCrawlBatchProofForAccess, largeCrawlProofLeaseToken } from "./proofs.js";

/** @typedef {import("./types").LargeCrawlAccess} LargeCrawlAccess */
/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */
/** @typedef {import("./types").LargeCrawlFrontierDbRow} LargeCrawlFrontierDbRow */
/** @typedef {import("./types").LargeCrawlRouteOptions} LargeCrawlRouteOptions */
/** @typedef {import("./types").ClaimedLargeCrawlUrl} ClaimedLargeCrawlUrl */
/** @typedef {import("./types").LargeCrawlRenderOutcome} LargeCrawlRenderOutcome */
/** @typedef {import("./types").RenderSession} RenderSession */

const LargeCrawlProcessBody = body({ limit: number() });

const LARGE_RENDERED_CRAWL_LEASE_REFRESH_MS = 60 * 1000;

/** @param {Request} request @param {Env} env */
export async function claimLargeRenderedCrawlBatch(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return claimLargeRenderedCrawlBatchForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

/** @param {Request} request @param {Env} env */
export async function apiClaimLargeRenderedCrawlBatch(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return claimLargeRenderedCrawlBatchForAccess(
    request,
    env,
    /** @type {LargeCrawlAccess} */ (access),
    "/v1/large-crawls/",
    { api: true }
  );
}

/** @param {Request} request @param {Env} env @param {LargeCrawlAccess} access @param {string} prefix @param {LargeCrawlRouteOptions} [options] */
export async function claimLargeRenderedCrawlBatchForAccess(request, env, access, prefix, options = {}) {
  const id = pathId(request.url, prefix, "/batches/claim");
  const proofWriter = largeCrawlProofWriteStatus({
    headers: request.headers,
    env,
    trustedRenderer: options.trustedRenderer
  });
  if (!proofWriter.ok) {
    return jsonNoStore({ error: proofWriter.error, code: proofWriter.code }, proofWriter.status);
  }
  await expireStaleLargeCrawlLeases(env, id);
  const loaded = await loadLargeRenderedCrawl(env, access, id);
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  const claimed = claimNextLargeRenderedCrawlBatch(
    largeCrawlJobFromRow(loaded.row),
    loaded.batches.map(largeCrawlBatchFromRow)
  );
  if (!claimed.ok) return jsonNoStore({ error: claimed.error }, 409);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_jobs SET status = 'running', started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ?`
  )
    .bind(now, now, id)
    .run();
  const batchClaim = await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_batches
     SET status = 'running', retry_count = ?, leased_at = ?, started_at = COALESCE(started_at, ?), error = NULL, updated_at = ?
     WHERE id = ? AND crawl_job_id = ? AND status IN ('queued', 'failed')`
  )
    .bind(claimed.batch.retryCount, now, now, now, claimed.batch.id, id)
    .run();
  if (Number(batchClaim?.meta?.changes || 0) !== 1) {
    return jsonNoStore({ error: "Large crawl batch was claimed by another worker. Try again." }, 409);
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_frontier SET status = 'rendering', updated_at = ?
     WHERE batch_id = ? AND (status = 'queued' OR (status = 'failed' AND retry_count < ?))`
  )
    .bind(now, claimed.batch.id, LARGE_RENDERED_CRAWL_MAX_RETRIES)
    .run();
  const responseBatch = {
    ...claimed.batch,
    status: "running",
    leasedAt: now,
    startedAt: claimed.batch.startedAt || now,
    updatedAt: now
  };
  const proofToken = await largeCrawlProofLeaseToken(env, id, claimed.batch.id, now);
  const urls = /** @type {D1Result<LargeCrawlFrontierDbRow>} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT * FROM large_crawl_frontier WHERE batch_id = ? AND status = 'rendering' ORDER BY priority ASC LIMIT 1000`
    )
      .bind(claimed.batch.id)
      .all()
  );
  const row = /** @type {LargeCrawlJobRow} */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(id).first()
  );
  const response = await largeRenderedCrawlResponseForRow(env, row);
  /** @type {Record<string, unknown>} */
  const apiClaimBody = {
    ok: true,
    large_crawl: apiLargeRenderedCrawlResponse(response),
    batch: apiLargeCrawlBatchResponse(responseBatch),
    urls: urls.results.map((item) => apiLargeCrawlFrontierResponse(largeCrawlFrontierFromRow(item)))
  };
  /** @type {Record<string, unknown>} */
  const betaClaimBody = {
    ok: true,
    largeCrawl: response,
    batch: largeCrawlBatchResponse(responseBatch),
    urls: urls.results.map(largeCrawlFrontierFromRow)
  };
  apiClaimBody.proof_url = `/v1/large-crawls/${id}/batches/${claimed.batch.id}/proof`;
  betaClaimBody.proofUrl = `/api/large-crawls/${id}/batches/${claimed.batch.id}/proof`;
  if (proofToken) {
    apiClaimBody.proof_token = proofToken;
    betaClaimBody.proofToken = proofToken;
  }
  return jsonNoStore(options.api ? apiClaimBody : betaClaimBody);
}

/** @param {Env} env @param {string} jobId */
export async function expireStaleLargeCrawlLeases(env, jobId) {
  if (!jobId) return;
  const now = new Date().toISOString();
  const staleBefore = new Date(Date.now() - LARGE_RENDERED_CRAWL_LEASE_MS).toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id FROM large_crawl_batches
     WHERE crawl_job_id = ?
       AND status = 'running'
       AND leased_at IS NOT NULL
       AND leased_at < ?`
  )
    .bind(jobId, staleBefore)
    .all();
  const batchIds = rows.results.map((row) => row.id).filter(Boolean);
  if (!batchIds.length) return;
  await runD1BatchChunks(
    env,
    batchIds.flatMap((batchId) => [
      env.WAITLIST_DB.prepare(
        `UPDATE large_crawl_frontier SET status = 'queued', updated_at = ? WHERE batch_id = ? AND status = 'rendering'`
      ).bind(now, batchId),
      env.WAITLIST_DB.prepare(
        `UPDATE large_crawl_batches SET status = 'queued', leased_at = NULL, error = NULL, updated_at = ? WHERE id = ? AND crawl_job_id = ?`
      ).bind(now, batchId, jobId)
    ])
  );
}

/** @param {Request} request @param {Env} env */
export async function processLargeRenderedCrawlBatch(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return processLargeRenderedCrawlBatchForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

/** @param {Request} request @param {Env} env */
export async function apiProcessLargeRenderedCrawlBatch(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return processLargeRenderedCrawlBatchForAccess(
    request,
    env,
    /** @type {LargeCrawlAccess} */ (access),
    "/v1/large-crawls/",
    { api: true }
  );
}

/** @param {Request} request @param {Env} env @param {LargeCrawlAccess} access @param {string} prefix @param {LargeCrawlRouteOptions} [options] */
export async function processLargeRenderedCrawlBatchForAccess(request, env, access, prefix, options = {}) {
  const parsed = await parseJsonBody(request, LargeCrawlProcessBody);
  if ("error" in parsed) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const jobId = pathId(request.url, prefix, "/batches/process");
  const claimRequest = new Request(request.url.replace("/batches/process", "/batches/claim"), {
    method: "POST",
    headers: request.headers
  });
  const claimedResponse = await claimLargeRenderedCrawlBatchForAccess(claimRequest, env, access, prefix, options);
  const claimedBody =
    /** @type {{ batch?: { batch_id?: string, id?: string }, urls?: ClaimedLargeCrawlUrl[], largeCrawl?: { maxConcurrency?: number, crawlDelayMs?: number }, large_crawl?: { max_concurrency?: number, crawl_delay_ms?: number } }} */ (
      await claimedResponse
        .clone()
        .json()
        .catch(() => ({}))
    );
  if (!claimedResponse.ok) return claimedResponse;
  const batchId = claimedBody.batch?.batch_id || claimedBody.batch?.id || "";
  await refreshLargeRenderedCrawlBatchLease(env, jobId, batchId);
  const claimedUrls = Array.isArray(claimedBody.urls) ? claimedBody.urls : [];
  const urls = claimedUrls.slice(0, Math.min(Math.max(body.limit || 10, 1), LARGE_RENDERED_CRAWL_CHUNK_MAX));
  await deferUnprocessedLargeCrawlUrls(env, batchId, urls);
  const job = claimedBody.largeCrawl || {};
  const apiJob = claimedBody.large_crawl || {};
  const politeness = {
    concurrency: Number(job.maxConcurrency || apiJob.max_concurrency || 4),
    delayMs: Number(job.crawlDelayMs ?? apiJob.crawl_delay_ms ?? 250)
  };
  let session = options.renderSession;
  if (!session) {
    try {
      session = await (
        options.openRenderSession ||
        ((settings) => /** @type {Promise<RenderSession>} */ (workerAuditEngine(env).openRenderSession(settings)))
      )({ tabs: politeness.concurrency });
    } catch (error) {
      await releaseLargeCrawlBatch(env, jobId, batchId);
      const failure = /** @type {{ message?: string, code?: string } | undefined} */ (error);
      return jsonNoStore(
        {
          error: cleanText(failure?.message || "Rendering capacity is busy.", 500),
          code: failure?.code || "BROWSER_BUSY"
        },
        503
      );
    }
  }
  const { pages, failures } = await renderLargeCrawlUrls(session, urls, {
    ...politeness,
    sleep: options.sleep,
    onProgress: () => refreshLargeRenderedCrawlBatchLease(env, jobId, batchId)
  }).finally(() => (options.renderSession ? undefined : session.close()));
  await refreshLargeRenderedCrawlBatchLease(env, jobId, batchId);
  const proofUrl = new URL(request.url);
  proofUrl.pathname = `${prefix}${jobId}/batches/${batchId}/proof`;
  const proofRequest = new Request(proofUrl.href, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pages, failures })
  });
  const savedResponse = await saveLargeRenderedCrawlBatchProofForAccess(proofRequest, env, access, prefix, {
    ...options,
    trustedRenderer: true
  });
  const savedBody = /** @type {Record<string, unknown>} */ (
    await savedResponse
      .clone()
      .json()
      .catch(() => ({}))
  );
  return jsonNoStore(
    options.api
      ? {
          ...savedBody,
          processed_url_count: pages.length + failures.length,
          rendered_count: pages.length,
          failed_count: failures.length
        }
      : {
          ...savedBody,
          processedUrlCount: pages.length + failures.length,
          renderedCount: pages.length,
          failedCount: failures.length
        },
    savedResponse.status
  );
}

/** @param {RenderSession} session @param {ClaimedLargeCrawlUrl[]} urls
 * @param {{ concurrency?: number, delayMs?: number, sleep?: (ms: number) => Promise<unknown>, onProgress?: () => Promise<unknown> }} [options] */
async function renderLargeCrawlUrls(session, urls, options = {}) {
  const width = Math.min(
    Math.max(Math.trunc(/** @type {number} */ (options.concurrency)) || 1, 1),
    session.concurrency || 1
  );
  const delayMs = Math.max(Number(options.delayMs) || 0, 0);
  /** @type {(ms: number) => Promise<unknown>} */
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let lastProgress = Date.now();
  const outcomes = await runBounded(urls, width, async (row, index) => {
    if (delayMs && index >= width) await sleep(delayMs);
    const frontierId = row.frontier_id || row.frontierId || row.id;
    /** @type {LargeCrawlRenderOutcome} */
    let outcome;
    try {
      outcome = { page: { ...(await session.renderPage(row.url)), frontierId } };
    } catch (error) {
      outcome = {
        failure: {
          frontierId,
          url: row.url,
          error: cleanText(/** @type {Error | undefined} */ (error)?.message || "Rendered proof failed.", 500)
        }
      };
    }
    if (options.onProgress && Date.now() - lastProgress >= LARGE_RENDERED_CRAWL_LEASE_REFRESH_MS) {
      lastProgress = Date.now();
      await options.onProgress();
    }
    return outcome;
  });
  return {
    pages: outcomes.filter((item) => item.page).map((item) => item.page),
    failures: outcomes.filter((item) => item.failure).map((item) => item.failure)
  };
}

/** @param {Env} env @param {string} jobId @param {string} batchId */
async function releaseLargeCrawlBatch(env, jobId, batchId) {
  if (!batchId) return;
  const now = new Date().toISOString();
  await runD1BatchChunks(env, [
    env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_frontier SET status = 'queued', updated_at = ? WHERE batch_id = ? AND status = 'rendering'`
    ).bind(now, batchId),
    env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_batches SET status = 'queued', leased_at = NULL, updated_at = ? WHERE id = ? AND crawl_job_id = ? AND status = 'running'`
    ).bind(now, batchId, jobId)
  ]);
}

/** @param {Env} env @param {string} jobId @param {string} batchId */
async function refreshLargeRenderedCrawlBatchLease(env, jobId, batchId) {
  if (!jobId || !batchId) return;
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_batches
     SET leased_at = ?, updated_at = ?
     WHERE id = ?
       AND crawl_job_id = ?
       AND status = 'running'`
  )
    .bind(now, now, batchId, jobId)
    .run();
}

/** @param {Env} env @param {string} batchId @param {Partial<ClaimedLargeCrawlUrl>[]} [processingRows] */
export async function deferUnprocessedLargeCrawlUrls(env, batchId, processingRows = []) {
  if (!batchId) return;
  const processingIds = processingRows.map((row) => row.frontier_id || row.frontierId || row.id || "").filter(Boolean);
  const now = new Date().toISOString();
  if (!processingIds.length) {
    await env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_frontier SET status = 'queued', updated_at = ? WHERE batch_id = ? AND status = 'rendering'`
    )
      .bind(now, batchId)
      .run();
    return;
  }
  const placeholders = processingIds.map(() => "?").join(", ");
  await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_frontier
     SET status = 'queued', updated_at = ?
     WHERE batch_id = ? AND status = 'rendering' AND id NOT IN (${placeholders})`
  )
    .bind(now, batchId, ...processingIds)
    .run();
}
