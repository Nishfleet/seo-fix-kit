import { quotaTargetKey } from "./security.js";

export const TOOL_OUTCOMES = Object.freeze([
  "ok",
  "invalid",
  "quota",
  "paused",
  "site",
  "private",
  "timeout",
  "unreachable",
  "busy",
  "failed"
]);

export const FAILED_OUTCOMES = Object.freeze(new Set(["private", "timeout", "unreachable", "busy", "failed"]));

export const OUTCOME_KEEP_DAYS = 35;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const ALERT_MIN_FAILED = 5;
const TOOL_NAME = /^[a-z0-9-]{1,40}$/;

/** @param {number} ms */
export const outcomeBucket = (ms) => `${new Date(ms).toISOString().slice(0, 15)}0`;

/** @param {{ ok: number, failed: number }} counts
 * @param {number} min */
export const mostlyFailing = (counts, min) => counts.failed >= min && counts.failed > counts.ok;

/** @description Logs one structured line per free check or live tool run and adds it to the 10-minute
 * tool_outcomes counter that /status, the admin summary and the ops alert read. The checked host is logged
 * only as the same hash the rate limits use. Never throws.
 * @param {{ WAITLIST_DB?: any }} env
 * @param {{ tool: string, outcome: string, ms?: number, host?: string, detail?: string, now?: number }} run */
export async function recordToolOutcome(env, { tool, outcome, ms = 0, host = "", detail = "", now = Date.now() }) {
  if (!TOOL_NAME.test(tool) || !TOOL_OUTCOMES.includes(outcome)) return;
  const durationMs = Math.max(0, Math.round(ms));
  const line = JSON.stringify({
    event: "tool_outcome",
    tool,
    outcome,
    durationMs,
    hostHash: host ? (await quotaTargetKey(host).catch(() => "")).slice(0, 16) : "",
    ...(detail ? { detail: String(detail).slice(0, 200) } : {})
  });
  if (FAILED_OUTCOMES.has(outcome)) console.error(line);
  else console.log(line);
  if (!env?.WAITLIST_DB) return;
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO tool_outcomes (bucket, tool, outcome, count, total_ms) VALUES (?, ?, ?, 1, ?)
        ON CONFLICT (bucket, tool, outcome) DO UPDATE SET count = count + 1, total_ms = total_ms + excluded.total_ms`
    )
      .bind(outcomeBucket(now), tool, outcome, durationMs)
      .run();
  } catch (error) {
    console.error("tool outcome not recorded", error);
  }
}

/** @description Per tool, the runs since `sinceMs` that worked, failed on our side or the network's
 * (FAILED_OUTCOMES), and the rest (bad input, rate limits, a fault of the checked site), plus each outcome.
 * @param {{ WAITLIST_DB: any }} env
 * @param {number} sinceMs
 * @returns {Promise<Record<string, { ok: number, failed: number, other: number, outcomes: Record<string, number> }>>} */
export async function toolOutcomeTotals(env, sinceMs) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT tool, outcome, SUM(count) AS count FROM tool_outcomes WHERE bucket >= ? GROUP BY tool, outcome`
  )
    .bind(outcomeBucket(sinceMs))
    .all();
  /** @type {Record<string, { ok: number, failed: number, other: number, outcomes: Record<string, number> }>} */
  const totals = {};
  for (const row of results) {
    const count = Number(row.count) || 0;
    const tool = (totals[row.tool] ||= { ok: 0, failed: 0, other: 0, outcomes: {} });
    tool.outcomes[row.outcome] = (tool.outcomes[row.outcome] || 0) + count;
    if (row.outcome === "ok") tool.ok += count;
    else if (FAILED_OUTCOMES.has(row.outcome)) tool.failed += count;
    else tool.other += count;
  }
  return totals;
}

/** @param {Record<string, number>} outcomes */
const failureParts = (outcomes) =>
  Object.entries(outcomes)
    .filter(([outcome, count]) => FAILED_OUTCOMES.has(outcome) && count > 0)
    .map(([outcome, count]) => `${outcome} ${count}`)
    .join(", ");

/** @description One ops alert per free tool where more checks failed than worked in the last hour, with at
 * least ALERT_MIN_FAILED failures, so one person mistyping an address never pages anyone.
 * @param {{ WAITLIST_DB: any }} env */
export async function toolOutcomeAlerts(env, now = Date.now()) {
  const totals = await toolOutcomeTotals(env, now - HOUR_MS).catch(() => ({}));
  return Object.entries(totals)
    .filter(([, counts]) => mostlyFailing(counts, ALERT_MIN_FAILED))
    .map(([tool, counts]) => ({
      key: `tool-failures-${tool}`,
      line: `Free tool ${tool}: ${counts.failed} of ${counts.ok + counts.failed} checks failed in the last hour (${failureParts(counts.outcomes)}).`
    }));
}

/** @description The last 24 hours of each free tool for the admin summary, busiest first.
 * @param {{ WAITLIST_DB: any }} env */
export async function toolOutcomeSummary(env, now = Date.now()) {
  const totals = await toolOutcomeTotals(env, now - DAY_MS).catch(() => ({}));
  return Object.entries(totals)
    .map(([tool, { ok, failed, other, outcomes }]) => ({ tool, ok, failed, other, failures: failureParts(outcomes) }))
    .sort((a, b) => b.ok + b.failed + b.other - (a.ok + a.failed + a.other) || a.tool.localeCompare(b.tool));
}
