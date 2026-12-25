/** @description The scheduled large crawl worker that processes due crawls within a page budget and stops crawls whose plan has ended. */
import { workerLargeCrawlId } from "../../lib/security.js";
import { cleanText } from "../../lib/text.js";
import { workerAuditEngine } from "../audits.js";
import { trustedAccessMode } from "../../lib/founder-access.js";
import { LARGE_RENDERED_CRAWL_LEASE_MS, LARGE_RENDERED_CRAWL_CHUNK_MAX } from "./common.js";
import { largeCrawlBillingStatus } from "./quota.js";
import { processLargeRenderedCrawlBatchForAccess } from "./batches.js";

/** @typedef {import("./types").LargeCrawlJobRow} LargeCrawlJobRow */
/** @typedef {import("./types").LargeCrawlRouteOptions} LargeCrawlRouteOptions */
/** @typedef {import("./types").RenderSession} RenderSession */

/** @typedef {{ now?: () => number, openRenderSession?: LargeCrawlRouteOptions["openRenderSession"], sleep?: LargeCrawlRouteOptions["sleep"] }} LargeCrawlWorkerDeps */

/** @param {Env} env @param {LargeCrawlWorkerDeps} [deps] */
export async function runDueLargeRenderedCrawlWorkers(env, deps = {}) {
  if (!env.BROWSER) return;
  /** @param {"SEOFIXKIT_LARGE_CRAWL_WORKER_BATCHES" | "SEOFIXKIT_LARGE_CRAWL_WORKER_URLS" | "SEOFIXKIT_LARGE_CRAWL_WORKER_PAGES" | "SEOFIXKIT_LARGE_CRAWL_WORKER_BUDGET_MS"} name @param {number} fallback @param {number} min @param {number} max */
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
    /** @type {LargeCrawlJobRow[]} */ (rows.results).map((row) =>
      runLargeCrawlJobWorker(env, row, { ...deps, chunkSize, pageBudget, deadline, now })
    )
  );
}

export const LARGE_CRAWL_PLAN_ENDED = "Stopped: large crawls need Pro or Agency Workspace, and this plan has ended.";

/** @param {Env} env @param {LargeCrawlJobRow} row
 * @param {LargeCrawlWorkerDeps & { chunkSize: number, pageBudget: { remaining: number }, deadline: number, now: () => number }} options */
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
  const open =
    openRenderSession ||
    ((settings) => /** @type {Promise<RenderSession>} */ (workerAuditEngine(env).openRenderSession(settings)));
  /** @type {RenderSession | null} */
  let session = null;
  /** @type {string | null} */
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
      const result = /** @type {{ processedUrlCount?: number, error?: string }} */ (
        await response.json().catch(() => ({}))
      );
      pageBudget.remaining += Math.max(limit - Number(result.processedUrlCount || 0), 0);
      if (!response.ok) {
        if (response.status !== 409) lastError = result.error || `Large crawl chunk failed (${response.status}).`;
        break;
      }
      if (!result.processedUrlCount) break;
    }
  } catch (error) {
    lastError = /** @type {Error | undefined} */ (error)?.message || "Large crawl worker failed.";
  } finally {
    await /** @type {RenderSession | null} */ (session)?.close();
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
