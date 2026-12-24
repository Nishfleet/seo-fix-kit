import { publicAuditUrlStatus } from "../../shared/audit-engine.js";
import { largeCrawlPlanFor } from "../../shared/crawl-depth.js";
import { buildCrawlInventory } from "../../shared/crawl-inventory.js";
import {
  largeCrawlIssue,
  largeCrawlIssueRowsSql,
  largeCrawlSummaryFromRow,
  largeCrawlSummarySql
} from "../../shared/large-crawl-issues.js";
import { largeCrawlProofWriteStatus } from "../../shared/large-crawl-proof-writer.js";
import { resolvesToPrivateAddress } from "../../shared/url-safety.js";
import {
  LARGE_RENDERED_CRAWL_MAX_RETRIES,
  LARGE_RENDERED_CRAWL_TARGET_PAGES,
  claimNextLargeRenderedCrawlBatch,
  createLargeRenderedCrawlJob,
  discoveredLargeCrawlRows,
  largeRenderedCrawlMergeReadiness,
  largeRenderedCrawlProofFromPage,
  largeRenderedCrawlResponse,
  normalizeLargeRenderedCrawlRequest,
  retryLargeRenderedCrawlFailures
} from "../../shared/large-rendered-crawl.js";
import {
  apiAccessResponse,
  apiAccessStatus,
  auditAuthorizationStatus,
  betaAccessResponse,
  betaAccessStatus
} from "../lib/auth.js";
import { runBounded } from "../lib/bounded.js";
import { runD1BatchChunks } from "../lib/db.js";
import { jsonNoStore } from "../lib/http.js";
import { checkQuotaSet, constantTimeEqual, sha256Hex, workerLargeCrawlId } from "../lib/security.js";
import { cleanText, dayWindow, parseJson, safeHostname } from "../lib/text.js";
import { offerEntitlementsForOwner } from "../lib/offers.js";
import { deliverApiWebhooks } from "../lib/webhooks.js";
import { body, flag, number, parseJsonBody, text, z } from "../lib/validation.js";
import { workerAuditEngine } from "./audits.js";
import { filterVisible } from "../lib/team-sites.js";
import { trustedAccessMode } from "../lib/founder-access.js";

const LargeCrawlCreateBody = body(
  {
    url: z.string().nullish(),
    targetPages: number(),
    maxConcurrency: number(),
    crawlDelayMs: number(),
    seedUrls: z.union([z.string(), z.array(z.unknown())]).nullish(),
    incrementalMode: flag()
  },
  {
    targetUrl: "url",
    target_url: "url",
    target_pages: "targetPages",
    maxPages: "targetPages",
    max_pages: "targetPages",
    max_concurrency: "maxConcurrency",
    crawl_delay_ms: "crawlDelayMs",
    seed_urls: "seedUrls",
    incremental_mode: "incrementalMode"
  }
);

const LargeCrawlProcessBody = body({ limit: number() });

const LargeCrawlProofBody = body(
  {
    pages: z
      .array(z.unknown())
      .nullish()
      .transform((rows) => rows || []),
    failures: z
      .array(z.unknown())
      .nullish()
      .transform((rows) => rows || []),
    proofToken: text(256)
  },
  { proof_token: "proofToken" }
);

const LARGE_RENDERED_CRAWL_LEASE_MS = 15 * 60 * 1000;
const LARGE_RENDERED_CRAWL_LEASE_REFRESH_MS = 60 * 1000;
const LARGE_RENDERED_CRAWL_CHUNK_MAX = 50;

const LARGE_RENDERED_CRAWL_SYNC_FRONTIER_LIMIT = 1000;

async function createLargeRenderedCrawl(request, env, ctx) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, LargeCrawlCreateBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  return createLargeRenderedCrawlForAccess(request, env, access, parsed.data, { api: false, ctx });
}

async function apiCreateLargeRenderedCrawl(request, env, ctx) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, LargeCrawlCreateBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  return createLargeRenderedCrawlForAccess(request, env, access, parsed.data, { api: true, ctx });
}

async function createLargeRenderedCrawlForAccess(request, env, access, body = {}, options = {}) {
  const normalized = normalizeLargeRenderedCrawlRequest(body);
  if (!normalized.ok) return jsonNoStore({ error: normalized.error || "Enter a valid public website URL." }, 400);
  const publicUrlCheck = publicAuditUrlStatus(normalized.targetUrl);
  if (!publicUrlCheck.ok) return jsonNoStore({ error: publicUrlCheck.error }, 400);
  const authorization = await auditAuthorizationStatus(env, access, normalized.targetUrl);
  if (!authorization.ok) {
    return jsonNoStore(
      {
        error: authorization.error,
        code: authorization.code,
        site: authorization.site
      },
      authorization.status || 403
    );
  }
  const existing = await activeLargeRenderedCrawlForTarget(env, access, normalized.targetUrl);
  if (existing?.id) {
    const response = await largeRenderedCrawlResponseForRow(env, existing);
    return jsonNoStore(
      options.api
        ? {
            ok: true,
            deduped: true,
            large_crawl: apiLargeRenderedCrawlResponse(response),
            large_crawl_id: existing.id,
            status_url: `/v1/large-crawls/${existing.id}`
          }
        : {
            ok: true,
            mode: "queued",
            deduped: true,
            largeCrawl: response,
            largeCrawlId: existing.id,
            statusUrl: `/api/large-crawls/${existing.id}`
          },
      202
    );
  }
  const activeCount = await activeLargeRenderedCrawlCount(env, access);
  if (activeCount >= 1) {
    return jsonNoStore(
      {
        error: "You already have a large crawl running. Wait for it to finish, or cancel it, before you start another.",
        code: "LARGE_CRAWL_ACTIVE_LIMIT"
      },
      429
    );
  }
  const billing = await largeCrawlBillingStatus(env, access);
  if (!billing.ok) return jsonNoStore({ error: billing.error, code: billing.code }, billing.status);
  normalized.targetPages = Math.min(normalized.targetPages, billing.pagesPerCrawl);
  const quota = await largeCrawlQuotaStatus(request, env, access, normalized.targetUrl, billing);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  const inventory = await buildCrawlInventory(normalized.targetUrl, {
    includeUrls: true,
    maxUrls: Math.min(normalized.targetPages, LARGE_RENDERED_CRAWL_SYNC_FRONTIER_LIMIT),
    maxSitemaps: 25,
    privateAddressResolver: resolvesToPrivateAddress
  });
  const created = createLargeRenderedCrawlJob({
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
  created.job.ownerSessionHash = access.sessionHash || "";
  created.job.ownerInviteId = access.inviteId || "";
  created.job.inventoryStatus = inventory.status || "empty";
  created.job.inventorySummary = inventory.summary || {};
  created.job.frontierIngestionStatus = largeCrawlFrontierIngestionStatus(
    created.frontierRows.length,
    normalized.targetPages,
    inventory
  );
  created.job.frontierStoredCount = created.frontierRows.length;
  created.job.incrementalMode = body.incrementalMode;
  created.job.previousCrawlJobId = created.job.incrementalMode
    ? (await latestLargeRenderedCrawlForTarget(env, access, normalized.targetUrl))?.id || ""
    : "";
  created.job.crawlFingerprint = await largeCrawlFingerprint(normalized.targetUrl, created.frontierRows);
  created.job.mergeStatus = "blocked";
  await insertLargeRenderedCrawl(env, created);
  if (created.job.frontierIngestionStatus === "partial") {
    options.ctx?.waitUntil?.(ingestRemainingLargeRenderedCrawlFrontier(env, created.job.id, normalized, access));
  }
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`)
    .bind(created.job.id)
    .first();
  const response = await largeRenderedCrawlResponseForRow(env, row);
  await deliverApiWebhooks(env, access.ownerEmail, "large_crawl.created", {
    large_crawl: apiLargeRenderedCrawlResponse(response)
  }).catch(() => {});
  return jsonNoStore(
    options.api
      ? {
          ok: true,
          large_crawl: apiLargeRenderedCrawlResponse(response),
          large_crawl_id: created.job.id,
          status_url: `/v1/large-crawls/${created.job.id}`
        }
      : {
          ok: true,
          mode: "queued",
          largeCrawl: response,
          largeCrawlId: created.job.id,
          statusUrl: `/api/large-crawls/${created.job.id}`
        },
    202
  );
}

async function listLargeRenderedCrawls(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const rows = filterVisible(access, await listLargeRenderedCrawlRows(env, access), (row) => row.target_host);
  const [crawls, allowance] = await Promise.all([
    Promise.all(rows.map((row) => largeRenderedCrawlResponseForRow(env, row, { samples: false }))),
    largeCrawlAllowance(env, access)
  ]);
  return jsonNoStore({ ok: true, largeCrawls: crawls, allowance });
}

async function apiListLargeRenderedCrawls(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const rows = await listLargeRenderedCrawlRows(env, access);
  const crawls = await Promise.all(
    rows.map(async (row) =>
      apiLargeRenderedCrawlResponse(await largeRenderedCrawlResponseForRow(env, row, { samples: false }))
    )
  );
  return jsonNoStore({ ok: true, large_crawls: crawls });
}

async function getLargeRenderedCrawl(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const loaded = await loadLargeRenderedCrawlFromRequest(request, env, access, "/api/large-crawls/");
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  return jsonNoStore({
    ok: true,
    largeCrawl: {
      ...(await largeRenderedCrawlResponseForRow(env, loaded.row)),
      siteSummary: await largeCrawlSiteSummary(env, loaded.row.id)
    }
  });
}

async function largeCrawlAllowance(env, access) {
  const billing = await largeCrawlBillingStatus(env, access);
  if (!billing.ok) return { included: false, message: billing.error };
  const month = monthWindow(new Date());
  const used = billing.crawlsPerMonth
    ? await env.WAITLIST_DB.prepare(`SELECT count FROM audit_usage WHERE bucket = ? LIMIT 1`)
        .bind(`large-crawl:owner-month:${month.key}:${String(access.ownerEmail || "").toLowerCase()}`)
        .first()
    : null;
  return {
    included: true,
    plan: billing.plan || "",
    planLabel: billing.planLabel || "",
    pagesPerCrawl: billing.pagesPerCrawl,
    crawlsPerMonth: billing.crawlsPerMonth,
    usedThisMonth: Number(used?.count || 0),
    resetsAt: month.resetAt.toISOString()
  };
}

async function largeCrawlSiteSummary(env, jobId) {
  const row = await env.WAITLIST_DB.prepare(largeCrawlSummarySql()).bind(jobId).first();
  return largeCrawlSummaryFromRow(row);
}

async function largeCrawlIssueCsv(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return largeCrawlIssueCsvForAccess(request, env, access);
}

async function apiLargeCrawlIssueCsv(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return largeCrawlIssueCsvForAccess(request, env, access);
}

async function largeCrawlIssueCsvForAccess(request, env, access) {
  const match = /\/(?:api|v1)\/large-crawls\/([^/]+)\/issues\/([a-z0-9-]+)\.csv$/.exec(new URL(request.url).pathname);
  const issue = largeCrawlIssue(match?.[2] || "");
  if (!match || !issue) return jsonNoStore({ error: "Unknown issue." }, 404);
  const loaded = await loadLargeRenderedCrawl(env, access, decodeURIComponent(match[1]));
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  const rows = await env.WAITLIST_DB.prepare(largeCrawlIssueRowsSql(issue)).bind(loaded.row.id).all();
  const cell = (value) => {
    const text = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [["URL", "Final URL", "Status", "Title", "Canonical", "Robots"].join(",")];
  for (const row of rows.results)
    lines.push([row.url, row.final_url, row.status_code, row.title, row.canonical, row.robots].map(cell).join(","));
  return new Response(`${lines.join("\r\n")}\r\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${loaded.row.target_host || "site"}-${issue.id}.csv"`,
      "cache-control": "no-store"
    }
  });
}

async function apiGetLargeRenderedCrawl(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const loaded = await loadLargeRenderedCrawlFromRequest(request, env, access, "/v1/large-crawls/");
  if (!loaded.ok) return jsonNoStore({ error: loaded.error }, loaded.status || 404);
  return jsonNoStore({
    ok: true,
    large_crawl: {
      ...apiLargeRenderedCrawlResponse(await largeRenderedCrawlResponseForRow(env, loaded.row)),
      site_summary: apiLargeCrawlSiteSummary(await largeCrawlSiteSummary(env, loaded.row.id), loaded.row.id)
    }
  });
}

function apiLargeCrawlSiteSummary(summary, jobId) {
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

async function retryLargeRenderedCrawl(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return retryLargeRenderedCrawlForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

async function apiRetryLargeRenderedCrawl(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return retryLargeRenderedCrawlForAccess(request, env, access, "/v1/large-crawls/", { api: true });
}

async function retryLargeRenderedCrawlForAccess(request, env, access, prefix, options = {}) {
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
    rows.results.map(largeCrawlFrontierFromRow)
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
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(id).first();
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

async function claimLargeRenderedCrawlBatch(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return claimLargeRenderedCrawlBatchForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

async function apiClaimLargeRenderedCrawlBatch(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return claimLargeRenderedCrawlBatchForAccess(request, env, access, "/v1/large-crawls/", { api: true });
}

async function claimLargeRenderedCrawlBatchForAccess(request, env, access, prefix, options = {}) {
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
  const urls = await env.WAITLIST_DB.prepare(
    `SELECT * FROM large_crawl_frontier WHERE batch_id = ? AND status = 'rendering' ORDER BY priority ASC LIMIT 1000`
  )
    .bind(claimed.batch.id)
    .all();
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(id).first();
  const response = await largeRenderedCrawlResponseForRow(env, row);
  const apiClaimBody = {
    ok: true,
    large_crawl: apiLargeRenderedCrawlResponse(response),
    batch: apiLargeCrawlBatchResponse(responseBatch),
    urls: urls.results.map((item) => apiLargeCrawlFrontierResponse(largeCrawlFrontierFromRow(item)))
  };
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

async function expireStaleLargeCrawlLeases(env, jobId) {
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

async function processLargeRenderedCrawlBatch(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return processLargeRenderedCrawlBatchForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

async function apiProcessLargeRenderedCrawlBatch(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return processLargeRenderedCrawlBatchForAccess(request, env, access, "/v1/large-crawls/", { api: true });
}

async function processLargeRenderedCrawlBatchForAccess(request, env, access, prefix, options = {}) {
  const parsed = await parseJsonBody(request, LargeCrawlProcessBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const jobId = pathId(request.url, prefix, "/batches/process");
  const claimRequest = new Request(request.url.replace("/batches/process", "/batches/claim"), {
    method: "POST",
    headers: request.headers
  });
  const claimedResponse = await claimLargeRenderedCrawlBatchForAccess(claimRequest, env, access, prefix, options);
  const claimedBody = await claimedResponse
    .clone()
    .json()
    .catch(() => ({}));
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
      session = await (options.openRenderSession || ((settings) => workerAuditEngine(env).openRenderSession(settings)))(
        { tabs: politeness.concurrency }
      );
    } catch (error) {
      await releaseLargeCrawlBatch(env, jobId, batchId);
      return jsonNoStore(
        { error: cleanText(error?.message || "Rendering capacity is busy.", 500), code: error?.code || "BROWSER_BUSY" },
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
  const savedBody = await savedResponse
    .clone()
    .json()
    .catch(() => ({}));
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

async function renderLargeCrawlUrls(session, urls, options = {}) {
  const width = Math.min(Math.max(Math.trunc(options.concurrency) || 1, 1), session.concurrency || 1);
  const delayMs = Math.max(Number(options.delayMs) || 0, 0);
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let lastProgress = Date.now();
  const outcomes = await runBounded(urls, width, async (row, index) => {
    if (delayMs && index >= width) await sleep(delayMs);
    const frontierId = row.frontier_id || row.frontierId || row.id;
    let outcome;
    try {
      outcome = { page: { ...(await session.renderPage(row.url)), frontierId } };
    } catch (error) {
      outcome = {
        failure: { frontierId, url: row.url, error: cleanText(error?.message || "Rendered proof failed.", 500) }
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

async function runDueLargeRenderedCrawlWorkers(env, deps = {}) {
  if (!env.BROWSER) return;
  const setting = (name, fallback, min, max) => Math.min(Math.max(Number(env[name] || fallback) || fallback, min), max);
  const jobLimit = setting("SEOFIXKIT_LARGE_CRAWL_WORKER_BATCHES", 3, 1, 5);
  const chunkSize = setting(
    "SEOFIXKIT_LARGE_CRAWL_WORKER_URLS",
    LARGE_RENDERED_CRAWL_CHUNK_MAX,
    1,
    LARGE_RENDERED_CRAWL_CHUNK_MAX
  );
  const pageBudget = { remaining: setting("SEOFIXKIT_LARGE_CRAWL_WORKER_PAGES", 2000, 1, 3000) };
  const now = deps.now || Date.now;
  const deadline = now() + setting("SEOFIXKIT_LARGE_CRAWL_WORKER_BUDGET_MS", 10 * 60 * 1000, 1, 12 * 60 * 1000);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM large_crawl_jobs AS job
     WHERE status IN ('queued', 'retrying', 'running')
       AND (expires_at IS NULL OR expires_at > ?)
       AND EXISTS (
         SELECT 1 FROM large_crawl_batches AS batch
         WHERE batch.crawl_job_id = job.id
           AND (batch.status = 'queued' OR (batch.status = 'running' AND batch.leased_at < ?))
       )
     ORDER BY updated_at ASC
     LIMIT ?`
  )
    .bind(new Date().toISOString(), new Date(Date.now() - LARGE_RENDERED_CRAWL_LEASE_MS).toISOString(), jobLimit)
    .all();
  await Promise.all(
    rows.results.map((row) => runLargeCrawlJobWorker(env, row, { ...deps, chunkSize, pageBudget, deadline, now }))
  );
}

export const LARGE_CRAWL_PLAN_ENDED = "Stopped: large crawls need Pro or Agency Workspace, and this plan has ended.";

async function runLargeCrawlJobWorker(env, row, { chunkSize, pageBudget, deadline, now, openRenderSession, sleep }) {
  const storedMode = await trustedAccessMode(env, row.owner_email, row.access_mode || "worker");
  const billing = await largeCrawlBillingStatus(env, { ownerEmail: row.owner_email, accessMode: storedMode });
  if (!billing.ok && billing.code === "LARGE_CRAWL_PLAN_REQUIRED") {
    const stamp = new Date().toISOString();
    await env.WAITLIST_DB.prepare(
      `UPDATE large_crawl_jobs SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status IN ('queued',
        'retrying', 'running')`
    )
      .bind(LARGE_CRAWL_PLAN_ENDED, stamp, row.id)
      .run();
    return;
  }
  const heartbeatId = workerLargeCrawlId("lwh");
  const workerId = `scheduled-${heartbeatId.slice(-8)}`;
  const startedAt = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO large_crawl_worker_heartbeats
      (id, worker_id, crawl_job_id, batch_id, status, browser_runtime, concurrency, last_error, last_seen_at, created_at)
     VALUES (?, ?, ?, NULL, 'processing', 'cloudflare-browser-run', ?, NULL, ?, ?)`
  )
    .bind(heartbeatId, workerId, row.id, Number(row.max_concurrency || 4), startedAt, startedAt)
    .run();
  const access = {
    ok: true,
    ownerEmail: row.owner_email,
    accessMode: storedMode,
    sessionHash: row.owner_session_hash || "scheduled-large-crawl-worker",
    inviteId: row.owner_invite_id || ""
  };
  const open = openRenderSession || ((settings) => workerAuditEngine(env).openRenderSession(settings));
  let session = null;
  let lastError = null;
  try {
    while (now() < deadline && pageBudget.remaining > 0) {
      const limit = Math.min(chunkSize, pageBudget.remaining);
      pageBudget.remaining -= limit;
      const response = await processLargeRenderedCrawlBatchForAccess(
        new Request(`https://seofixkit.com/api/large-crawls/${encodeURIComponent(row.id)}/batches/process`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ limit })
        }),
        env,
        access,
        "/api/large-crawls/",
        {
          api: false,
          trustedRenderer: true,
          sleep,
          openRenderSession: async (settings) => {
            session = session || (await open(settings));
            return { ...session, close: () => {} };
          }
        }
      );
      const result = await response.json().catch(() => ({}));
      pageBudget.remaining += Math.max(limit - Number(result.processedUrlCount || 0), 0);
      if (!response.ok) {
        if (response.status !== 409) lastError = result.error || `Large crawl chunk failed (${response.status}).`;
        break;
      }
      if (!result.processedUrlCount) break;
    }
  } catch (error) {
    lastError = error?.message || "Large crawl worker failed.";
  } finally {
    await session?.close();
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE large_crawl_worker_heartbeats SET status = ?, last_error = ?, last_seen_at = ? WHERE id = ?`
  )
    .bind(
      lastError ? "failed" : "idle",
      lastError ? cleanText(lastError, 500) : null,
      new Date().toISOString(),
      heartbeatId
    )
    .run();
}

async function deferUnprocessedLargeCrawlUrls(env, batchId, processingRows = []) {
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

async function saveLargeRenderedCrawlBatchProof(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return saveLargeRenderedCrawlBatchProofForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

async function apiSaveLargeRenderedCrawlBatchProof(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return saveLargeRenderedCrawlBatchProofForAccess(request, env, access, "/v1/large-crawls/", { api: true });
}

async function saveLargeRenderedCrawlBatchProofForAccess(request, env, access, prefix, options = {}) {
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
  if (parsed.error) return jsonNoStore(parsed.error, 400);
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
  const { pages, failures } = body;
  const now = new Date().toISOString();
  const frontier = await env.WAITLIST_DB.prepare(
    `SELECT * FROM large_crawl_frontier WHERE batch_id = ? ORDER BY priority ASC`
  )
    .bind(batchId)
    .all();
  const frontierRows = frontier.results.map(largeCrawlFrontierFromRow);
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
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(jobId).first();
  const response = await largeRenderedCrawlResponseForRow(env, row);
  if (response.status === "completed" && loaded.row.status !== "completed") {
    await deliverApiWebhooks(env, access.ownerEmail, "large_crawl.ready_to_merge", {
      large_crawl: apiLargeRenderedCrawlResponse(response)
    }).catch(() => {});
  }
  const updatedBatchRow = await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_batches WHERE id = ? LIMIT 1`)
    .bind(batchId)
    .first();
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

async function queueDiscoveredLargeCrawlLinks(env, loaded, frontierRows, pages, now) {
  const job = loaded.row || {};
  if (!["", "complete"].includes(job.frontier_ingestion_status || "complete")) return;
  const frontierCount = Number(job.frontier_url_count || 0);
  const remaining = Number(job.target_pages || 0) - frontierCount;
  if (remaining <= 0) return;
  const byId = new Map(frontierRows.map((row) => [row.id, row]));
  const parents = pages
    .map((page) => {
      const frontierRow = byId.get(page.frontierId) || frontierRows.find((row) => row.url === page.url);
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
  const known = new Set();
  for (let index = 0; index < candidates.length; index += 90) {
    const chunk = candidates.slice(index, index + 90);
    const found = await env.WAITLIST_DB.prepare(
      `SELECT normalized_url FROM large_crawl_frontier WHERE crawl_job_id = ? AND normalized_url IN (${chunk.map(() => "?").join(", ")})`
    )
      .bind(job.id, ...chunk)
      .all();
    for (const row of found.results) known.add(row.normalized_url);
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

async function markLargeRenderedCrawlReadyToMerge(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return markLargeRenderedCrawlReadyToMergeForAccess(request, env, access, "/api/large-crawls/", { api: false });
}

async function apiMarkLargeRenderedCrawlReadyToMerge(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return markLargeRenderedCrawlReadyToMergeForAccess(request, env, access, "/v1/large-crawls/", { api: true });
}

async function markLargeRenderedCrawlReadyToMergeForAccess(request, env, access, prefix, options = {}) {
  const id = pathId(request.url, prefix, "/merge");
  const loaded = await loadLargeRenderedCrawl(env, access, id, { includeSample: true });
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
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(id).first();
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

async function insertLargeRenderedCrawl(env, created = {}) {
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

async function ingestRemainingLargeRenderedCrawlFrontier(env, jobId, normalized = {}, access = {}) {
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
      .bind(cleanText(error?.message || "Frontier ingestion failed.", 500), new Date().toISOString(), jobId)
      .run();
  }
}

const LARGE_CRAWL_FRONTIER_MESSAGE = "large-crawl-frontier";
const LARGE_CRAWL_FRONTIER_MESSAGE_BYTES = 90_000;

function largeCrawlFrontierChunks(rows = []) {
  const chunks = [];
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

async function storeLargeCrawlFrontierChunk(env, message = {}) {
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

function largeCrawlFrontierIngestionStatus(frontierCount = 0, targetPages = 0, inventory = {}) {
  const stored = Number(frontierCount || 0);
  if (!stored) return "empty";
  if (stored >= Number(targetPages || 0)) return "complete";
  return inventory.summary?.truncated ? "partial" : "complete";
}

function largeCrawlBatchInsertStatement(env, batch = {}, options = {}) {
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

function largeCrawlFrontierInsertStatement(env, row = {}, options = {}) {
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

function largeCrawlProofInsertStatement(env, row = {}) {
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

async function listLargeRenderedCrawlRows(env, access) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM large_crawl_jobs
     WHERE owner_email = ?
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY updated_at DESC
     LIMIT 50`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .all();
  return rows.results;
}

async function loadLargeRenderedCrawlFromRequest(request, env, access, prefix) {
  const id = pathId(request.url, prefix);
  return loadLargeRenderedCrawl(env, access, id);
}

async function loadLargeRenderedCrawl(env, access, id) {
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, access.ownerEmail)
    .first();
  if (!row?.id) return { ok: false, status: 404, error: "Large crawl not found." };
  const batches = await env.WAITLIST_DB.prepare(
    `SELECT * FROM large_crawl_batches WHERE crawl_job_id = ? ORDER BY batch_index ASC`
  )
    .bind(id)
    .all();
  return { ok: true, row, batches: batches.results };
}

async function largeRenderedCrawlResponseForRow(env, row = {}, options = {}) {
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
  const loaded = { batches: batchRows.results || [] };
  const job = largeCrawlJobFromRow(row);
  const batches = (loaded.batches || []).map(largeCrawlBatchFromRow);
  const sampleFrontier = frontier.results.map(largeCrawlFrontierFromRow);
  const sampleProof = proofs.results.map(largeCrawlProofFromRow);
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

async function refreshLargeCrawlCounters(env, jobId, batchId) {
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
  const frontierIngestionComplete = ["", "complete"].includes(job?.frontier_ingestion_status || "complete");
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

async function activeLargeRenderedCrawlForTarget(env, access, targetUrl) {
  return env.WAITLIST_DB.prepare(
    `SELECT *
     FROM large_crawl_jobs
     WHERE owner_email = ?
       AND target_url = ?
       AND status IN ('queued', 'running', 'retrying')
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY created_at DESC
     LIMIT 1`
  )
    .bind(access.ownerEmail, targetUrl, new Date().toISOString())
    .first();
}

async function activeLargeRenderedCrawlCount(env, access) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count
     FROM large_crawl_jobs
     WHERE owner_email = ?
       AND status IN ('queued', 'running', 'retrying')
       AND (expires_at IS NULL OR expires_at > ?)`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .first();
  return Number(row?.count || 0);
}

async function latestLargeRenderedCrawlForTarget(env, access, targetUrl) {
  return env.WAITLIST_DB.prepare(
    `SELECT id
     FROM large_crawl_jobs
     WHERE owner_email = ?
       AND target_url = ?
       AND status IN ('ready_to_merge', 'completed')
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY updated_at DESC
     LIMIT 1`
  )
    .bind(access.ownerEmail, targetUrl, new Date().toISOString())
    .first();
}

async function largeCrawlQuotaStatus(request, env, access, targetUrl, billing = {}) {
  const day = dayWindow(new Date());
  const month = monthWindow(new Date());
  const targetKey = safeHostname(targetUrl)
    .replace(/[^a-z0-9.-]/gi, "")
    .slice(0, 120);
  const sessionKey = String(access.sessionHash || access.apiTokenId || access.ownerEmail || "").slice(0, 32);
  return checkQuotaSet(env, [
    {
      bucket: `large-crawl:session-day:${day.key}:${sessionKey}`,
      limit: 2,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "You have reached today's large crawl limit. Try again tomorrow."
    },
    {
      bucket: `large-crawl:target-day:${day.key}:${targetKey}`,
      limit: 1,
      windowStart: day.key,
      resetAt: day.resetAt,
      error:
        "That site already had a large crawl started today, from this account or another one that checks it. To protect the site, there is one a day. Try again tomorrow, or open its status below if it was yours."
    },
    ...(billing.crawlsPerMonth
      ? [
          {
            bucket: `large-crawl:owner-month:${month.key}:${String(access.ownerEmail || sessionKey).toLowerCase()}`,
            limit: billing.crawlsPerMonth,
            windowStart: month.key,
            resetAt: month.resetAt,
            error: `Your ${billing.planLabel} plan includes ${billing.crawlsPerMonth} large crawls a month, and they are used up. More arrive on the 1st.`
          }
        ]
      : [])
  ]);
}

function monthWindow(now) {
  const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { key: now.toISOString().slice(0, 7), resetAt };
}

async function largeCrawlBillingStatus(env, access = {}) {
  const everyone = { ok: true, pagesPerCrawl: LARGE_RENDERED_CRAWL_TARGET_PAGES, crawlsPerMonth: 0, planLabel: "" };
  if (access.accessMode === "founder-override") return everyone;
  const flag = String(env.SEOFIXKIT_LARGE_CRAWL_ENABLED || "").toLowerCase();
  if (flag === "true") return everyone;
  const plan = flag === "false" ? null : await largeCrawlPlanForOwner(env, access.ownerEmail);
  if (plan)
    return {
      ok: true,
      pagesPerCrawl: plan.pagesPerCrawl,
      crawlsPerMonth: plan.crawlsPerMonth,
      planLabel: plan.label,
      plan: plan.id
    };
  return {
    ok: false,
    status: 402,
    code: "LARGE_CRAWL_PLAN_REQUIRED",
    error:
      flag === "false"
        ? "Large crawls are paused for maintenance. Try again later."
        : "Large crawls come with Pro (10,000 pages) and Agency (50,000 pages)."
  };
}

async function largeCrawlPlanForOwner(env, ownerEmail) {
  if (!ownerEmail) return null;
  try {
    return largeCrawlPlanFor(await offerEntitlementsForOwner(env, ownerEmail));
  } catch {
    return null;
  }
}

function largeCrawlJobFromRow(row = {}) {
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

function largeCrawlBatchFromRow(row = {}) {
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

function largeCrawlFrontierFromRow(row = {}) {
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

function largeCrawlProofFromRow(row = {}) {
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

function apiLargeRenderedCrawlResponse(response = {}) {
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

function largeCrawlBatchResponse(batch = {}) {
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

function apiLargeCrawlBatchResponse(batch = {}) {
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

function apiLargeCrawlFrontierResponse(row = {}) {
  return {
    frontier_id: row.id || "",
    batch_id: row.batchId || row.batch_id || "",
    url: row.url || "",
    status: row.status || "queued",
    retry_count: Number(row.retryCount || row.retry_count || 0),
    last_error: row.lastError || row.last_error || ""
  };
}

function findLargeCrawlFrontierRow(frontierRows = [], batchId = "", input = {}) {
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

function largeCrawlBatchLeaseIsActive(batch = {}, nowMs = Date.now()) {
  if (batch.status !== "running" || !batch.leasedAt) return false;
  const leasedAt = Date.parse(batch.leasedAt);
  return Number.isFinite(leasedAt) && leasedAt >= nowMs - LARGE_RENDERED_CRAWL_LEASE_MS;
}

async function largeCrawlProofLeaseToken(env, jobId, batchId, leasedAt) {
  const secret = String(env.SEOFIXKIT_LARGE_CRAWL_WORKER_TOKEN || "").trim();
  if (!secret || !jobId || !batchId || !leasedAt) return "";
  return sha256Hex(`${secret}:${jobId}:${batchId}:${leasedAt}`);
}

async function largeCrawlProofLeaseTokenIsValid(request, body, env, jobId, batch = {}) {
  if (batch.status !== "running") return false;
  const supplied = String(request.headers.get("x-seofixkit-proof-token") || body.proofToken || "").trim();
  if (!supplied) return false;
  const expected = await largeCrawlProofLeaseToken(env, jobId, batch.id, batch.leasedAt);
  return constantTimeEqual(supplied, expected);
}

function largeCrawlBatchProofPath(rawUrl, prefix) {
  const pathname = new URL(rawUrl).pathname;
  const value = pathname.slice(prefix.length);
  const match = value.match(/^([^/]+)\/batches\/([^/]+)\/proof$/);
  return {
    jobId: decodeURIComponent(match?.[1] || ""),
    batchId: decodeURIComponent(match?.[2] || "")
  };
}

function pathId(rawUrl, prefix, suffix = "") {
  const pathname = new URL(rawUrl).pathname;
  const withoutPrefix = pathname.slice(prefix.length);
  const value = suffix && withoutPrefix.endsWith(suffix) ? withoutPrefix.slice(0, -suffix.length) : withoutPrefix;
  return decodeURIComponent(value.replace(/^\/|\/$/g, ""));
}

function stripUrlHash(value = "") {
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

async function largeCrawlFingerprint(targetUrl = "", frontierRows = []) {
  return sha256Hex(
    [targetUrl, ...(frontierRows || []).slice(0, 50000).map((row) => row.normalizedUrl || row.url || "")].join("\n")
  );
}

export {
  LARGE_RENDERED_CRAWL_LEASE_MS,
  LARGE_RENDERED_CRAWL_SYNC_FRONTIER_LIMIT,
  activeLargeRenderedCrawlCount,
  activeLargeRenderedCrawlForTarget,
  apiClaimLargeRenderedCrawlBatch,
  apiCreateLargeRenderedCrawl,
  apiGetLargeRenderedCrawl,
  apiLargeCrawlIssueCsv,
  apiLargeCrawlBatchResponse,
  apiLargeCrawlFrontierResponse,
  apiLargeRenderedCrawlResponse,
  apiListLargeRenderedCrawls,
  apiMarkLargeRenderedCrawlReadyToMerge,
  apiProcessLargeRenderedCrawlBatch,
  apiRetryLargeRenderedCrawl,
  apiSaveLargeRenderedCrawlBatchProof,
  claimLargeRenderedCrawlBatch,
  claimLargeRenderedCrawlBatchForAccess,
  createLargeRenderedCrawl,
  createLargeRenderedCrawlForAccess,
  deferUnprocessedLargeCrawlUrls,
  expireStaleLargeCrawlLeases,
  findLargeCrawlFrontierRow,
  getLargeRenderedCrawl,
  ingestRemainingLargeRenderedCrawlFrontier,
  LARGE_CRAWL_FRONTIER_MESSAGE,
  largeCrawlFrontierChunks,
  storeLargeCrawlFrontierChunk,
  insertLargeRenderedCrawl,
  largeCrawlBatchFromRow,
  largeCrawlBatchInsertStatement,
  largeCrawlBatchProofPath,
  largeCrawlBatchResponse,
  largeCrawlBatchLeaseIsActive,
  largeCrawlBillingStatus,
  largeCrawlFingerprint,
  largeCrawlFrontierFromRow,
  largeCrawlFrontierIngestionStatus,
  largeCrawlFrontierInsertStatement,
  largeCrawlJobFromRow,
  largeCrawlProofFromRow,
  largeCrawlProofInsertStatement,
  largeCrawlQuotaStatus,
  largeRenderedCrawlResponseForRow,
  latestLargeRenderedCrawlForTarget,
  listLargeRenderedCrawlRows,
  listLargeRenderedCrawls,
  loadLargeRenderedCrawl,
  loadLargeRenderedCrawlFromRequest,
  markLargeRenderedCrawlReadyToMerge,
  markLargeRenderedCrawlReadyToMergeForAccess,
  pathId,
  processLargeRenderedCrawlBatch,
  processLargeRenderedCrawlBatchForAccess,
  refreshLargeCrawlCounters,
  retryLargeRenderedCrawl,
  retryLargeRenderedCrawlForAccess,
  runDueLargeRenderedCrawlWorkers,
  largeCrawlIssueCsv,
  saveLargeRenderedCrawlBatchProof,
  saveLargeRenderedCrawlBatchProofForAccess,
  stripUrlHash
};
