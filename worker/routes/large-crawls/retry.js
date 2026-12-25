/** @description Retrying the failed URLs of a large crawl, from the app and the API. */
import { retryLargeRenderedCrawlFailures } from "../../../shared/large-rendered-crawl.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { runD1BatchChunks } from "../../lib/db.js";
import { jsonNoStore } from "../../lib/http.js";
import { loadLargeRenderedCrawl, pathId } from "./common.js";
import {
  largeRenderedCrawlResponseForRow,
  largeCrawlJobFromRow,
  largeCrawlBatchFromRow,
  largeCrawlFrontierFromRow,
  apiLargeRenderedCrawlResponse
} from "./responses.js";

/** @typedef {import("./types").LargeCrawlAccess} LargeCrawlAccess */
/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */
/** @typedef {import("./types").LargeCrawlFrontierDbRow} LargeCrawlFrontierDbRow */
/** @typedef {import("./types").LargeCrawlRouteOptions} LargeCrawlRouteOptions */

/** @param {Request} request @param {Env} env */
export async function retryLargeRenderedCrawl(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return retryLargeRenderedCrawlForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

/** @param {Request} request @param {Env} env */
export async function apiRetryLargeRenderedCrawl(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return retryLargeRenderedCrawlForAccess(request, env, /** @type {LargeCrawlAccess} */ (access), "/v1/large-crawls/", {
    api: true
  });
}

/** @param {Request} request @param {Env} env @param {LargeCrawlAccess} access @param {string} prefix @param {LargeCrawlRouteOptions} [options] */
export async function retryLargeRenderedCrawlForAccess(request, env, access, prefix, options = {}) {
  const id = pathId(request.url, prefix, "/retry");
  const loaded = await loadLargeRenderedCrawl(env, access, id);
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM large_crawl_frontier WHERE crawl_job_id = ? AND status = 'failed'`
  )
    .bind(id)
    .all();
  const retryResult = retryLargeRenderedCrawlFailures(
    largeCrawlJobFromRow(loaded.row),
    loaded.batches.map(largeCrawlBatchFromRow),
    /** @type {LargeCrawlFrontierDbRow[]} */ (rows.results).map(largeCrawlFrontierFromRow)
  );
  const now = new Date().toISOString();
  const retryableBatchIds = retryResult.batches.filter((batch) => batch.status === "queued").map((batch) => batch.id);
  if (retryableBatchIds.length) {
    await runD1BatchChunks(env, [
      ...retryableBatchIds.map((batchId) =>
        env.WAITLIST_DB.prepare(
          `UPDATE large_crawl_batches SET status = 'queued', error = NULL, updated_at = ? WHERE id = ? AND crawl_job_id = ?`
        ).bind(now, batchId, id)
      ),
      ...retryResult.frontierRows.map((row) =>
        env.WAITLIST_DB.prepare(
          `UPDATE large_crawl_frontier SET status = ?, last_error = ?, updated_at = ? WHERE id = ? AND crawl_job_id = ?`
        ).bind(row.status, row.lastError || null, now, row.id, id)
      ),
      env.WAITLIST_DB.prepare(
        `UPDATE large_crawl_jobs SET status = 'queued', error = NULL, updated_at = ? WHERE id = ?`
      ).bind(now, id)
    ]);
  }
  const row = /** @type {LargeCrawlJobRow} */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(id).first()
  );
  const response = await largeRenderedCrawlResponseForRow(env, row);
  return jsonNoStore(
    options.api
      ? {
          ok: true,
          retryable_batch_count: retryableBatchIds.length,
          large_crawl: apiLargeRenderedCrawlResponse(response)
        }
      : { ok: true, retryableBatchCount: retryableBatchIds.length, largeCrawl: response }
  );
}
