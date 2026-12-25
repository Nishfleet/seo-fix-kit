/** @description Starting a large crawl from the app or the API: body validation, the plan and quota checks, then the job and frontier writes. */
import { publicAuditUrlStatus } from "../../../shared/audit-basics.js";
import { buildCrawlInventory } from "../../../shared/crawl-inventory.js";
import { resolvesToPrivateAddress } from "../../../shared/url-safety.js";
import {
  createLargeRenderedCrawlJob,
  normalizeLargeRenderedCrawlRequest
} from "../../../shared/large-rendered-crawl.js";
import {
  apiAccessResponse,
  apiAccessStatus,
  auditAuthorizationStatus,
  betaAccessResponse,
  betaAccessStatus
} from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { workerLargeCrawlId } from "../../lib/security.js";
import { deliverApiWebhooks } from "../../lib/webhooks.js";
import { body, flag, number, parseJsonBody, z } from "../../lib/validation.js";
import { largeRenderedCrawlResponseForRow, apiLargeRenderedCrawlResponse } from "./responses.js";
import {
  activeLargeRenderedCrawlForTarget,
  activeLargeRenderedCrawlCount,
  latestLargeRenderedCrawlForTarget,
  largeCrawlQuotaStatus,
  largeCrawlBillingStatus
} from "./quota.js";
import {
  insertLargeRenderedCrawl,
  ingestRemainingLargeRenderedCrawlFrontier,
  largeCrawlFrontierIngestionStatus,
  largeCrawlFingerprint
} from "./frontier.js";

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

/** @typedef {import("./types").LargeCrawlAccess} LargeCrawlAccess */
/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */
/** @typedef {import("./types").LargeCrawlRouteOptions} LargeCrawlRouteOptions */
/** @typedef {import("zod").output<typeof LargeCrawlCreateBody>} LargeCrawlCreateInput */

export const LARGE_RENDERED_CRAWL_SYNC_FRONTIER_LIMIT = 1000;

/** @param {Request} request @param {Env} env @param {ExecutionContext} [ctx] */
export async function createLargeRenderedCrawl(request, env, ctx) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, LargeCrawlCreateBody);
  if ("error" in parsed) return jsonNoStore(parsed.error, 400);
  return createLargeRenderedCrawlForAccess(request, env, access, parsed.data, { api: false, ctx });
}

/** @param {Request} request @param {Env} env @param {ExecutionContext} [ctx] */
export async function apiCreateLargeRenderedCrawl(request, env, ctx) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, LargeCrawlCreateBody);
  if ("error" in parsed) return jsonNoStore(parsed.error, 400);
  return createLargeRenderedCrawlForAccess(request, env, /** @type {LargeCrawlAccess} */ (access), parsed.data, {
    api: true,
    ctx
  });
}

/** @param {Request} request @param {Env} env @param {LargeCrawlAccess} access @param {Partial<LargeCrawlCreateInput>} [body] @param {LargeCrawlRouteOptions} [options] */
export async function createLargeRenderedCrawlForAccess(request, env, access, body = {}, options = {}) {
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
  const row = /** @type {LargeCrawlJobRow} */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM large_crawl_jobs WHERE id = ? LIMIT 1`).bind(created.job.id).first()
  );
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
