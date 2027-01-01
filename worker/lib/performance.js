import { forCount } from "../../shared/for-count.js";
import { CORE_METRICS, OWN_SITE_RUM, RUM_WINDOW_DAYS, summarizeRum } from "../../shared/real-visitors.js";

export const LATENCY_EDGES_MS = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 8000, 12000, 20000, 30000];
const BUCKET_COLUMNS = [...LATENCY_EDGES_MS, Infinity].map((_, index) => `b${index}`);
const OTHER_SAMPLE_RATE = 0.2;
const ALERT_MIN_REQUESTS = 20;

/** @type {ReadonlyArray<{ label: string, p95Ms: number, matches: (route: string) => boolean }>} */
export const LATENCY_BUDGETS = Object.freeze([
  { label: "/api/public-check", p95Ms: 12000, matches: (route) => route === "POST /api/public-check" },
  { label: "/api/reports/:id", p95Ms: 1500, matches: (route) => route === "GET /api/reports/:id" },
  { label: "/v1/*", p95Ms: 3000, matches: (route) => / \/v1\//.test(route) },
  { label: "/mcp", p95Ms: 8000, matches: (route) => / \/mcp$/.test(route) }
]);

const dbTimers = new WeakMap();

/** @param {Request} request @returns {(ms: number) => void} */
export function trackDbTime(request) {
  const timer = { ms: 0 };
  dbTimers.set(request, timer);
  return (ms) => {
    timer.ms += ms;
  };
}

/** @param {Request} request */
export const dbTimeOf = (request) => dbTimers.get(request)?.ms ?? null;

/** @param {number} ms */
export function bucketIndex(ms) {
  const index = LATENCY_EDGES_MS.findIndex((edge) => ms < edge);
  return index === -1 ? LATENCY_EDGES_MS.length : index;
}

/** @param {number[]} counts @returns {number | null} */
export function p95FromBuckets(counts) {
  const total = counts.reduce((sum, count) => sum + Number(count || 0), 0);
  if (!total) return null;
  let seen = 0;
  for (let index = 0; index < counts.length; index += 1) {
    seen += Number(counts[index] || 0);
    if (seen >= total * 0.95) return LATENCY_EDGES_MS[index] ?? /** @type {number} */ (LATENCY_EDGES_MS.at(-1));
  }
  return /** @type {number} */ (LATENCY_EDGES_MS.at(-1));
}

/** @param {number} totalMs @param {number | null | undefined} dbMs */
export function serverTimingHeader(totalMs, dbMs) {
  const parts = [`total;dur=${totalMs.toFixed(1)}`];
  if (dbMs !== null && dbMs !== undefined) parts.push(`db;dur=${dbMs.toFixed(1)};desc="D1"`);
  return parts.join(", ");
}

/** @param {string} method @param {string | null | undefined} pattern */
export const routeKey = (method, pattern) =>
  `${method} ${pattern && pattern !== "*" ? pattern : "other"}`.slice(0, 160);

/** @param {string} route */
export const isBudgeted = (route) => LATENCY_BUDGETS.some((budget) => budget.matches(route));

/** @param {string} route @param {number} [random] */
export function shouldSample(route, random = Math.random()) {
  return isBudgeted(route) || random < OTHER_SAMPLE_RATE;
}

/** @param {Date} date */
const hourOf = (date) => date.toISOString().slice(0, 13);

/** @param {D1Database} db @param {string} route @param {number} ms @param {Date} [now] */
export async function recordLatency(db, route, ms, now = new Date()) {
  try {
    const column = BUCKET_COLUMNS[bucketIndex(ms)];
    await db
      .prepare(
        `INSERT INTO api_latency (hour, route, count, total_ms, ${column}) VALUES (?, ?, 1, ?, 1) ON CONFLICT(hour, route)
          DO UPDATE SET count = count + 1, total_ms = total_ms + excluded.total_ms, ${column} = ${column} + 1`
      )
      .bind(hourOf(now), route, Math.round(ms))
      .run();
  } catch {
    return;
  }
}

/** @param {Env} env @param {string} sinceHour */
async function latencyRows(env, sinceHour) {
  const { results } = await env.WAITLIST_DB.prepare(
    `SELECT route, SUM(count) AS count, ${BUCKET_COLUMNS.map((column) => `SUM(${column}) AS ${column}`).join(", ")}
      FROM api_latency WHERE hour >= ? GROUP BY route LIMIT 2000`
  )
    .bind(sinceHour)
    .all();
  return results || [];
}

/** @param {Record<string, unknown>[]} rows */
export function budgetReport(rows) {
  return LATENCY_BUDGETS.map((budget) => {
    const counts = BUCKET_COLUMNS.map(() => 0);
    let requests = 0;
    for (const row of rows) {
      if (!budget.matches(String(row.route))) continue;
      requests += Number(row.count || 0);
      BUCKET_COLUMNS.forEach((column, index) => {
        counts[index] += Number(row[column] || 0);
      });
    }
    const p95 = p95FromBuckets(counts);
    return {
      label: budget.label,
      budgetMs: budget.p95Ms,
      requests,
      p95Ms: p95,
      over: p95 !== null && p95 > budget.p95Ms
    };
  });
}

/** @param {number} hours */
const sinceHours = (hours) => hourOf(new Date(Date.now() - hours * 3_600_000));

/** @param {Env} env */
export async function latencyOverBudget(env) {
  try {
    const report = budgetReport(await latencyRows(env, sinceHours(1)));
    const over = report.filter((entry) => entry.over && entry.requests >= ALERT_MIN_REQUESTS);
    if (!over.length) return "";
    return `API p95 over budget in the last hour: ${over
      .map((entry) => `${entry.label} ${entry.p95Ms} ms (budget ${entry.budgetMs} ms, ${entry.requests} requests)`)
      .join("; ")}.`;
  } catch {
    return "";
  }
}

/** @typedef {{ p75: number | null, rating: string }} SpeedReading */
/** @typedef {{ ready: boolean, views: number, [metric: string]: unknown }} OwnSiteSpeed */

/** @param {Env} env @returns {Promise<OwnSiteSpeed>} */
export async function ownSiteSpeed(env) {
  try {
    const since = new Date(Date.now() - (RUM_WINDOW_DAYS + 1) * 86_400_000).toISOString().slice(0, 10);
    const { results } = await env.WAITLIST_DB.prepare(
      `SELECT day, 'desktop' AS device, metric, bucket, SUM(views) AS views FROM rum_buckets WHERE owner_email = ? AND
        target_host = ? AND day >= ? GROUP BY day, metric, bucket LIMIT 40000`
    )
      .bind(OWN_SITE_RUM.owner, OWN_SITE_RUM.host, since)
      .all();
    const summary = summarizeRum({
      buckets: /** @type {import("../../shared/real-visitors.js").RumBucketRow[]} */ (results || [])
    });
    if (summary.status !== "ready") return { ready: false, views: summary.views };
    const metrics = summary.devices.desktop?.metrics || {};
    return {
      ready: true,
      views: summary.views,
      ...Object.fromEntries(
        CORE_METRICS.map((metric) => [
          metric,
          { p75: metrics[metric]?.p75 ?? null, rating: metrics[metric]?.rating || "" }
        ])
      )
    };
  } catch {
    return { ready: false, views: 0 };
  }
}

/** @param {string} metric @param {number | null | undefined} value */
export const formatSpeedValue = (metric, value) =>
  value === null || value === undefined
    ? "n/a"
    : metric === "cls"
      ? value.toFixed(2)
      : value >= 1000
        ? `${(value / 1000).toFixed(1)} s`
        : `${Math.round(value)} ms`;

/** @param {Env} env */
export async function speedDigestLines(env) {
  const [own, latency] = await Promise.all([
    ownSiteSpeed(env),
    latencyRows(env, sinceHours(24)).then(budgetReport, () => [])
  ]);
  const ownLine = own.ready
    ? `seofixkit.com real visitors, p75 over ${RUM_WINDOW_DAYS} days: ${CORE_METRICS.map(
        (metric) => `${metric.toUpperCase()} ${formatSpeedValue(metric, /** @type {SpeedReading} */ (own[metric]).p75)}`
      ).join(", ")} (${own.views} views)`
    : `seofixkit.com real visitors: ${own.views} ${forCount(own.views, "view", "views")} so far, p75 shows at 20`;
  const apiLine = `API p95, last 24 hours: ${latency
    .map((entry) =>
      entry.p95Ms === null
        ? `${entry.label} no traffic`
        : `${entry.label} ${entry.p95Ms} ms${entry.over ? " OVER" : ""} (budget ${entry.budgetMs} ms)`
    )
    .join("; ")}`;
  return [ownLine, apiLine];
}
