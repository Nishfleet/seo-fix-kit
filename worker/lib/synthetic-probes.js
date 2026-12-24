import { inProcessChecks } from "../../shared/synthetic-checks.js";
import { safeFetch } from "../../shared/url-safety.js";
import { maintenanceOn } from "./error-pages.js";
import { markInProcessProbe } from "./in-process-probe.js";
import { recordSyntheticChecks } from "./reliability.js";
import { selfFetchHandler, selfHosts } from "./self-fetch.js";

/** @description Longest one probe may run before it is recorded as failed. The free page check waits for a browser
 * session, so it gets the most room. */
export const PROBE_TIMEOUT_MS = 45_000;

/** @description The whole probe run stops starting new probes after this, well inside the monitoring lane's 12-minute
 * budget, so the lane's other jobs always get their turn. */
export const PROBES_BUDGET_MS = 150_000;

/** @description How long a probe's waitUntil work (log and quota writes the route queued) may finish after it answers. */
const DRAIN_MS = 5_000;

/** @description Resolves with the promise's value, or rejects with a timeout message after ms, clearing the timer.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} label
 * @returns {Promise<T>}
 */
function within(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** @description A fetcher for the shared checks: a request to the Worker's own host goes straight to its fetch handler
 * in this isolate, marked as a probe (no network, no token); any other host (the Dodo test API) goes through
 * safeFetch. Work a route hands to waitUntil is collected so the run can let it finish.
 * @param {any} env
 * @param {(request: Request, env: any, ctx: any) => Promise<Response> | Response} handler
 * @param {Promise<unknown>[]} pending
 */
export function inProcessFetcher(env, handler, pending) {
  const hosts = selfHosts(env);
  const ctx = {
    waitUntil(promise) {
      pending.push(Promise.resolve(promise).catch((error) => console.error("Probe waitUntil failed", error)));
    },
    passThroughOnException() {}
  };
  return async (input, init) => {
    const request = new Request(input, init);
    if (!hosts.has(new URL(request.url).hostname)) return safeFetch(request);
    return handler(markInProcessProbe(request), env, ctx);
  };
}

/** @description The monitoring lane's synthetic probes: the user journeys of shared/synthetic-checks.js inProcessChecks,
 * run one at a time against the Worker's own fetch handler and stored in synthetic_checks with the same writer as
 * POST /api/ops/report, so two failures in a row alert through sendUrgentOpsAlerts with no ops token. A probe that
 * fails or times out is recorded as failed and never throws; a probe the run's budget cut is not recorded at all
 * (missing is not a failure). Only a failed write throws, so the job's heartbeat shows it.
 * @param {any} env scheduled env
 * @param {{ handler?: ((request: Request, env: any, ctx: any) => Promise<Response> | Response) | null, now?: Date,
 *   clock?: () => number, timeoutMs?: number, budgetMs?: number }} [options]
 * @returns {Promise<{ skipped?: string, recorded?: number, failed?: string[], cut?: string[] }>}
 */
export async function runSyntheticProbes(
  env,
  {
    handler = selfFetchHandler(),
    now = new Date(),
    clock = Date.now,
    timeoutMs = PROBE_TIMEOUT_MS,
    budgetMs = PROBES_BUDGET_MS
  } = {}
) {
  if (String(env?.SEOFIXKIT_SYNTHETIC_PROBES || "").toLowerCase() === "off") return { skipped: "off" };
  if (maintenanceOn(env)) return { skipped: "maintenance" };
  if (!env?.WAITLIST_DB || !handler) return { skipped: "bindings" };
  const base = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  const settings = {
    CANARY_EMAIL: String(env.SYNTHETIC_CANARY_EMAIL || "").trim(),
    DODO_TEST_API_KEY: String(env.DODO_SYNTHETIC_TEST_API_KEY || "").trim(),
    DODO_TEST_PRODUCT_ID: String(env.DODO_SYNTHETIC_TEST_PRODUCT_ID || "").trim()
  };
  const stopAt = clock() + budgetMs;
  const results = [];
  const cut = [];
  for (const [name, check] of inProcessChecks(settings, now)) {
    if (clock() >= stopAt) {
      cut.push(name);
      continue;
    }
    const pending = [];
    const fetcher = inProcessFetcher(env, handler, pending);
    const started = clock();
    let outcome;
    try {
      const detail = await within(Promise.resolve(check({ base, fetcher, env: settings, now })), timeoutMs, name);
      outcome = { name, ok: true, detail: String(detail).slice(0, 300) };
    } catch (error) {
      outcome = { name, ok: false, detail: String(error?.message || error).slice(0, 300) };
    }
    results.push({ ...outcome, durationMs: Math.max(0, clock() - started) });
    await within(Promise.allSettled(pending), DRAIN_MS, `${name} background work`).catch(() => null);
  }
  if (cut.length) console.warn(`Synthetic probes ${cut.join(", ")} skipped: the probe budget is used up`);
  await recordSyntheticChecks(env, results);
  return { recorded: results.length, failed: results.filter((result) => !result.ok).map(({ name }) => name), cut };
}
