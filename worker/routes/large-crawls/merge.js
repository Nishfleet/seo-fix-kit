/** @description Marking a large crawl ready to merge, from the app and the API. */
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { loadLargeRenderedCrawl, pathId } from "./common.js";
import {
  largeCrawlSiteSummary,
  apiLargeCrawlSiteSummary,
  largeRenderedCrawlResponseForRow,
  apiLargeRenderedCrawlResponse
} from "./responses.js";

/** @typedef {import("./types").LargeCrawlAccess} LargeCrawlAccess */
/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */
/** @typedef {import("./types").LargeCrawlRouteOptions} LargeCrawlRouteOptions */

/** @param {Request} request @param {Env} env */
export async function markLargeRenderedCrawlReadyToMerge(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return markLargeRenderedCrawlReadyToMergeForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

/** @param {Request} request @param {Env} env */
export async function apiMarkLargeRenderedCrawlReadyToMerge(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return markLargeRenderedCrawlReadyToMergeForAccess(
    request,
    env,
    /** @type {LargeCrawlAccess} */ (access),
    "/v1/large-crawls/",
    { api: true }
  );
}

/** @param {Request} request @param {Env} env @param {LargeCrawlAccess} access @param {string} prefix @param {LargeCrawlRouteOptions} [options] */
export async function markLargeRenderedCrawlReadyToMergeForAccess(request, env, access, prefix, options = {}) {
  const id = pathId(request.url, prefix, "/merge");
  const loaded = await loadLargeRenderedCrawl(env, access, id);
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  const response = await largeRenderedCrawlResponseForRow(env, loaded.row);
  const readiness = response.mergeReadiness;
  if (loaded.row.status !== "completed" && !readiness.ready) {
    return jsonNoStore(
      { error: "Large crawl cannot merge yet.", blockers: readiness.blockers, progress: readiness.progress },
      409
    );
  }
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_jobs SET status = 'completed', merge_status = 'merged', updated_at = ?, completed_at = COALESCE(completed_at, ?) WHERE id = ?`
  )
    .bind(now, now, id)
    .run();
  const row = /** @type {LargeCrawlJobRow} */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(id).first()
  );
  const updated = await largeRenderedCrawlResponseForRow(env, row);
  return jsonNoStore(
    options.api
      ? {
          ok: true,
          status: "completed",
          large_crawl: {
            ...apiLargeRenderedCrawlResponse(updated),
            site_summary: apiLargeCrawlSiteSummary(await largeCrawlSiteSummary(env, id), id)
          }
        }
      : { ok: true, status: "completed", largeCrawl: { ...updated, siteSummary: await largeCrawlSiteSummary(env, id) } }
  );
}
