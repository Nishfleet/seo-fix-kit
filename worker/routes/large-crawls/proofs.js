/** @description Saving a rendered batch proof: lease token checks, proof rows, queueing newly discovered links and refreshing the crawl counters. */
import { largeCrawlProofWriteStatus } from "../../../shared/large-crawl-proof-writer.js";
import {
  LARGE_RENDERED_CRAWL_MAX_RETRIES,
  discoveredLargeCrawlRows,
  largeRenderedCrawlProofFromPage
} from "../../../shared/large-rendered-crawl.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { runD1BatchChunks } from "../../lib/db.js";
import { jsonNoStore } from "../../lib/http.js";
import { constantTimeEqual, sha256Hex, workerLargeCrawlId } from "../../lib/security.js";
import { cleanText } from "../../lib/text.js";
import { deliverApiWebhooks } from "../../lib/webhooks.js";
import { body, parseJsonBody, text, z } from "../../lib/validation.js";
import { LARGE_RENDERED_CRAWL_LEASE_MS, loadLargeRenderedCrawl } from "./common.js";
import {
  largeRenderedCrawlResponseForRow,
  largeCrawlJobFromRow,
  largeCrawlBatchFromRow,
  largeCrawlFrontierFromRow,
  apiLargeRenderedCrawlResponse,
  largeCrawlBatchResponse,
  apiLargeCrawlBatchResponse
} from "./responses.js";
import { largeCrawlBatchInsertStatement, largeCrawlFrontierInsertStatement } from "./frontier.js";

/** @typedef {import("./types").LargeCrawlAccess} LargeCrawlAccess */
/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */
/** @typedef {import("./types").LargeCrawlBatchRow} LargeCrawlBatchRow */
/** @typedef {import("./types").LargeCrawlFrontierDbRow} LargeCrawlFrontierDbRow */
/** @typedef {import("./types").LoadedLargeCrawl} LoadedLargeCrawl */
/** @typedef {import("./types").LargeCrawlRouteOptions} LargeCrawlRouteOptions */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlBatch} LargeCrawlBatch */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlFrontierRow} LargeCrawlFrontierRow */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlProof} LargeCrawlProof */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlRenderedPage} LargeCrawlRenderedPage */
/** @typedef {import("../../../shared/large-crawl-types").LargeCrawlRenderFailure} LargeCrawlRenderFailure */

const LargeCrawlProofBody = body(
  {
    pages: z
      .array(z.unknown())
      .nullish()
      .transform((rows) => (rows || []).filter((row) => row && typeof row === "object" && !Array.isArray(row))),
    failures: z
      .array(z.unknown())
      .nullish()
      .transform((rows) => (rows || []).filter((row) => row && typeof row === "object" && !Array.isArray(row))),
    proofToken: text(256)
  },
  { proof_token: "proofToken" }
);

/** @param {Request} request @param {Env} env */
export async function saveLargeRenderedCrawlBatchProof(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return saveLargeRenderedCrawlBatchProofForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

/** @param {Request} request @param {Env} env */
export async function apiSaveLargeRenderedCrawlBatchProof(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return saveLargeRenderedCrawlBatchProofForAccess(
    request,
    env,
    /** @type {LargeCrawlAccess} */ (access),
    "/v1/large-crawls/",
    { api: true }
  );
}

/** @param {Request} request @param {Env} env @param {LargeCrawlAccess} access @param {string} prefix @param {LargeCrawlRouteOptions} [options] */
export async function saveLargeRenderedCrawlBatchProofForAccess(request, env, access, prefix, options = {}) {
  const { jobId, batchId } = largeCrawlBatchProofPath(request.url, prefix);
  const proofWriter = largeCrawlProofWriteStatus({
    headers: request.headers,
    env,
    trustedRenderer: options.trustedRenderer
  });
  if (!proofWriter.ok) {
    return jsonNoStore({ error: proofWriter.error, code: proofWriter.code }, proofWriter.status);
  }
  const loaded = await loadLargeRenderedCrawl(env, access, jobId);
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  const batchRow = loaded.batches.find((batch) => batch.id === batchId);
  if (!batchRow?.id) return jsonNoStore({ error: "Large crawl batch not found." }, 404);
  const batch = largeCrawlBatchFromRow(batchRow);
  const parsed = await parseJsonBody(request, LargeCrawlProofBody);
  if ("error" in parsed) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  if (
    !largeCrawlBatchLeaseIsActive(batch) &&
    !(await largeCrawlProofLeaseTokenIsValid(request, body, env, jobId, batch))
  ) {
    return jsonNoStore(
      { error: "Large crawl batch does not have an active renderer lease.", code: "ACTIVE_RENDERER_LEASE_REQUIRED" },
      409
    );
  }
  const { pages, failures } = /** @type {{ pages: LargeCrawlRenderedPage[], failures: LargeCrawlRenderFailure[] }} */ (
    body
  );
  const now = new Date().toISOString();
  const frontier = await env.WAITLIST_DB.prepare(
    `SELECT * FROM large_crawl_frontier WHERE batch_id = ? ORDER BY priority ASC`
  )
    .bind(batchId)
    .all();
  const frontierRows = /** @type {LargeCrawlFrontierDbRow[]} */ (frontier.results).map(largeCrawlFrontierFromRow);
  /** @type {D1PreparedStatement[]} */
  const statements = [];
  for (const page of pages) {
    const frontierRow = findLargeCrawlFrontierRow(frontierRows, batchId, page);
    if (!frontierRow || frontierRow.status !== "rendering") continue;
    const proof = largeRenderedCrawlProofFromPage(largeCrawlJobFromRow(loaded.row), batch, frontierRow, page, now);
    statements.push(largeCrawlProofInsertStatement(env, proof));
    statements.push(
      env.WAITLIST_DB.prepare(
        `UPDATE large_crawl_frontier SET status = 'rendered', last_error = NULL, updated_at = ? WHERE id = ?`
      ).bind(now, frontierRow.id)
    );
  }
  for (const failure of failures) {
    const frontierRow = findLargeCrawlFrontierRow(frontierRows, batchId, failure);
    if (!frontierRow || frontierRow.status !== "rendering") continue;
    const retryCount = Number(frontierRow.retryCount || 0) + 1;
    const lastError = cleanText(failure.error || failure.message || "Rendered proof failed.", 500);
    statements.push(
      env.WAITLIST_DB.prepare(
        `UPDATE large_crawl_frontier SET status = 'failed', retry_count = ?, last_error = ?, updated_at = ? WHERE id = ?`
      ).bind(retryCount, lastError, now, frontierRow.id)
    );
    if (retryCount >= LARGE_RENDERED_CRAWL_MAX_RETRIES) {
      statements.push(
        env.WAITLIST_DB.prepare(
          `INSERT INTO large_crawl_dead_letters
            (id, crawl_job_id, batch_id, frontier_id, url, error, retry_count, status, created_at, resolved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, NULL)`
        ).bind(workerLargeCrawlId("lcd"), jobId, batchId, frontierRow.id, frontierRow.url, lastError, retryCount, now)
      );
    }
  }
  await runD1BatchChunks(env, statements);
  await queueDiscoveredLargeCrawlLinks(env, loaded, frontierRows, pages, now);
  await refreshLargeCrawlCounters(env, jobId, batchId);
  const row = /** @type {LargeCrawlJobRow} */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(jobId).first()
  );
  const response = await largeRenderedCrawlResponseForRow(env, row);
  if (response.status === "completed" && loaded.row.status !== "completed") {
    await deliverApiWebhooks(env, access.ownerEmail, "large_crawl.ready_to_merge", {
      large_crawl: apiLargeRenderedCrawlResponse(response)
    }).catch(() => {});
  }
  const updatedBatchRow = /** @type {LargeCrawlBatchRow} */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_batches WHERE id = ? LIMIT 1`).bind(batchId).first()
  );
  return jsonNoStore(
    options.api
      ? {
          ok: true,
          large_crawl: apiLargeRenderedCrawlResponse(response),
          batch: apiLargeCrawlBatchResponse(largeCrawlBatchFromRow(updatedBatchRow))
        }
      : { ok: true, largeCrawl: response, batch: largeCrawlBatchResponse(largeCrawlBatchFromRow(updatedBatchRow)) }
  );
}

const DISCOVERY_CANDIDATE_MAX = 2000;

/** @param {Env} env @param {LoadedLargeCrawl} loaded @param {LargeCrawlFrontierRow[]} frontierRows @param {LargeCrawlRenderedPage[]} pages @param {string} now */
async function queueDiscoveredLargeCrawlLinks(env, loaded, frontierRows, pages, now) {
  const job = loaded.row || {};
  if (!["", "complete"].includes(job.frontier_ingestion_status || "complete")) return;
  const frontierCount = Number(job.frontier_url_count || 0);
  const remaining = Number(job.target_pages || 0) - frontierCount;
  if (remaining <= 0) return;
  const byId = new Map(frontierRows.map((row) => [row.id, row]));
  const parents = pages
    .map((page) => {
      const frontierRow =
        byId.get(/** @type {string} */ (page.frontierId)) || frontierRows.find((row) => row.url === page.url);
      return {
        depth: Number(frontierRow?.depth || 0),
        links: page.rendered?.internalLinks || page.static?.internalLinks || []
      };
    })
    .filter((parent) => parent.links.length);
  if (!parents.length) return;
  const candidates = discoveredLargeCrawlRows({
    jobId: job.id,
    targetUrl: job.target_url,
    pages: parents,
    remaining: DISCOVERY_CANDIDATE_MAX,
    batchSize: DISCOVERY_CANDIDATE_MAX,
    batchIndex: 0
  }).rows.map((row) => row.normalizedUrl);
  if (!candidates.length) return;
  /** @type {Set<string>} */
  const known = new Set();
  for (let index = 0; index < candidates.length; index += 90) {
    const chunk = candidates.slice(index, index + 90);
    const found = await env.WAITLIST_DB.prepare(
      `SELECT normalized_url FROM large_crawl_frontier WHERE crawl_job_id = ? AND normalized_url IN (${chunk.map(() => "?").join(", ")})`
    )
      .bind(job.id, ...chunk)
      .all();
    for (const row of found.results) known.add(/** @type {string} */ (row.normalized_url));
  }
  const lastBatchIndex = Math.max(0, ...(loaded.batches || []).map((batch) => Number(batch.batch_index || 0)));
  const { rows, batch } = discoveredLargeCrawlRows({
    jobId: job.id,
    targetUrl: job.target_url,
    pages: parents,
    known,
    remaining,
    batchIndex: lastBatchIndex + 1,
    priorityStart: frontierCount,
    now,
    idFactory: workerLargeCrawlId
  });
  if (!batch) return;
  await runD1BatchChunks(env, [
    largeCrawlBatchInsertStatement(env, batch),
    ...rows.map((row) => largeCrawlFrontierInsertStatement(env, row, { orIgnore: true })),
    env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_jobs
       SET frontier_url_count = (SELECT COUNT(*) FROM large_crawl_frontier WHERE crawl_job_id = ?1),
           frontier_stored_count = (SELECT COUNT(*) FROM large_crawl_frontier WHERE crawl_job_id = ?1),
           total_batch_count = (SELECT COUNT(*) FROM large_crawl_batches WHERE crawl_job_id = ?1),
           updated_at = ?2
       WHERE id = ?1`
    ).bind(job.id, now)
  ]);
}

/** @param {Env} env @param {Partial<LargeCrawlProof>} [row] */
export function largeCrawlProofInsertStatement(env, row = {}) {
  return env.WAITLIST_DB.prepare(
    `INSERT OR REPLACE INTO large_crawl_url_proofs
      (id, crawl_job_id, batch_id, frontier_id, url, final_url, status_code, content_type, title, description, h1s_json, canonical, robots, internal_links_count, external_links_count, schema_types_json, resource_timing_json, issue_facts_json, rendered_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    row.id,
    row.crawlJobId,
    row.batchId,
    row.frontierId,
    row.url,
    row.finalUrl || null,
    row.statusCode || 0,
    row.contentType || null,
    row.title || null,
    row.description || null,
    JSON.stringify(row.h1s || []),
    row.canonical || null,
    row.robots || null,
    row.internalLinksCount || 0,
    row.externalLinksCount || 0,
    JSON.stringify(row.schemaTypes || []),
    JSON.stringify(row.resourceTiming || {}),
    JSON.stringify(row.issueFacts || {}),
    row.renderedAt,
    row.createdAt
  );
}

/** @param {Env} env @param {string} jobId @param {string} batchId */
export async function refreshLargeCrawlCounters(env, jobId, batchId) {
  const now = new Date().toISOString();
  const [batchProofs, batchFailures, batchQueued, batchRendering] = await Promise.all([
    env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS count FROM large_crawl_url_proofs WHERE batch_id = ?`)
      .bind(batchId)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM large_crawl_frontier WHERE batch_id = ? AND status = 'failed'`
    )
      .bind(batchId)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM large_crawl_frontier
       WHERE batch_id = ? AND (status = 'queued' OR (status = 'failed' AND retry_count < ?))`
    )
      .bind(batchId, LARGE_RENDERED_CRAWL_MAX_RETRIES)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM large_crawl_frontier WHERE batch_id = ? AND status = 'rendering'`
    )
      .bind(batchId)
      .first()
  ]);
  const failedRows = Number(batchFailures?.count || 0);
  const queuedRows = Number(batchQueued?.count || 0);
  const renderingRows = Number(batchRendering?.count || 0);
  const batchStatus = renderingRows ? "running" : queuedRows ? "queued" : failedRows ? "failed" : "completed";
  await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_batches
     SET status = ?, rendered_url_count = ?, failed_url_count = ?, completed_at = ?, error = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      batchStatus,
      Number(batchProofs?.count || 0),
      failedRows,
      batchStatus === "completed" ? now : null,
      failedRows ? `${failedRows} URL proofs failed in this batch.` : null,
      now,
      batchId
    )
    .run();

  const [renderedRows, failedUrls, completedBatches, failedBatches, totalBatches, job] = await Promise.all([
    env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS count FROM large_crawl_url_proofs WHERE crawl_job_id = ?`)
      .bind(jobId)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM large_crawl_frontier WHERE crawl_job_id = ? AND status = 'failed'`
    )
      .bind(jobId)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM large_crawl_batches WHERE crawl_job_id = ? AND status = 'completed'`
    )
      .bind(jobId)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM large_crawl_batches WHERE crawl_job_id = ? AND status = 'failed'`
    )
      .bind(jobId)
      .first(),
    env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS count FROM large_crawl_batches WHERE crawl_job_id = ?`)
      .bind(jobId)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT frontier_url_count, frontier_ingestion_status FROM large_crawl_jobs WHERE id = ? LIMIT 1`
    )
      .bind(jobId)
      .first()
  ]);
  const renderedCount = Number(renderedRows?.count || 0);
  const failedCount = Number(failedUrls?.count || 0);
  const completedCount = Number(completedBatches?.count || 0);
  const failedBatchCount = Number(failedBatches?.count || 0);
  const totalBatchCount = Number(totalBatches?.count || 0);
  const frontierCount = Number(job?.frontier_url_count || 0);
  const frontierIngestionComplete = ["", "complete"].includes(
    /** @type {string} */ (job?.frontier_ingestion_status || "complete")
  );
  const ready =
    frontierIngestionComplete &&
    frontierCount > 0 &&
    renderedCount >= frontierCount &&
    completedCount === totalBatchCount &&
    failedCount === 0 &&
    failedBatchCount === 0;
  const status = ready ? "completed" : failedBatchCount || failedCount ? "retrying" : "running";
  await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_jobs
     SET status = ?, rendered_url_count = ?, failed_url_count = ?, completed_batch_count = ?, total_batch_count = ?, merge_status = ?, updated_at = ?, completed_at = ?
     WHERE id = ?`
  )
    .bind(
      status,
      renderedCount,
      failedCount,
      completedCount,
      totalBatchCount,
      ready ? "merged" : "blocked",
      now,
      ready ? now : null,
      jobId
    )
    .run();
}

/** @param {LargeCrawlFrontierRow[]} [frontierRows] @param {string} [batchId] @param {LargeCrawlRenderedPage | LargeCrawlRenderFailure} [input] */
export function findLargeCrawlFrontierRow(frontierRows = [], batchId = "", input = {}) {
  const wantedId = input.frontierId || input.frontier_id || "";
  const wantedUrl = canonicalLargeCrawlProofUrl(input.url || input.targetUrl || input.target_url || "");
  if (!wantedId && !wantedUrl) return null;
  return (
    frontierRows.find((row) => {
      if (row.batchId !== batchId) return false;
      if (wantedId && row.id !== wantedId) return false;
      if (wantedUrl && canonicalLargeCrawlProofUrl(row.url) !== wantedUrl) return false;
      return true;
    }) || null
  );
}

/** @param {Partial<LargeCrawlBatch>} [batch] @param {number} [nowMs] */
export function largeCrawlBatchLeaseIsActive(batch = {}, nowMs = Date.now()) {
  if (batch.status !== "running" || !batch.leasedAt) return false;
  const leasedAt = Date.parse(batch.leasedAt);
  return Number.isFinite(leasedAt) && leasedAt >= nowMs - LARGE_RENDERED_CRAWL_LEASE_MS;
}

/** @param {Env} env @param {string} jobId @param {string | undefined} batchId @param {string | undefined} leasedAt */
export async function largeCrawlProofLeaseToken(env, jobId, batchId, leasedAt) {
  const secret = String(env.SEOFIXKIT_LARGE_CRAWL_WORKER_TOKEN || "").trim();
  if (!secret || !jobId || !batchId || !leasedAt) return "";
  return sha256Hex(`${secret}:${jobId}:${batchId}:${leasedAt}`);
}

/** @param {Request} request @param {{ proofToken?: string }} body @param {Env} env @param {string} jobId @param {Partial<LargeCrawlBatch>} [batch] */
async function largeCrawlProofLeaseTokenIsValid(request, body, env, jobId, batch = {}) {
  if (batch.status !== "running") return false;
  const supplied = String(request.headers.get("x-seofixkit-proof-token") || body.proofToken || "").trim();
  if (!supplied) return false;
  const expected = await largeCrawlProofLeaseToken(env, jobId, batch.id, batch.leasedAt);
  return constantTimeEqual(supplied, expected);
}

/** @param {string} rawUrl @param {string} prefix */
export function largeCrawlBatchProofPath(rawUrl, prefix) {
  const pathname = new URL(rawUrl).pathname;
  const value = pathname.slice(prefix.length);
  const match = value.match(/^([^/]+)\/batches\/([^/]+)\/proof$/);
  return {
    jobId: decodeURIComponent(match?.[1] || ""),
    batchId: decodeURIComponent(match?.[2] || "")
  };
}

export function stripUrlHash(value = "") {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href;
  } catch {
    return String(value || "").split("#")[0];
  }
}

function canonicalLargeCrawlProofUrl(value = "") {
  const stripped = stripUrlHash(value);
  try {
    const url = new URL(stripped);
    url.protocol = url.protocol.toLowerCase();
    url.hostname = url.hostname.toLowerCase();
    if (url.pathname.length > 1) {
      url.pathname = url.pathname.replace(/\/+$/g, "") || "/";
    }
    return url.href;
  } catch {
    return String(stripped || "").replace(/\/+$/g, "");
  }
}
