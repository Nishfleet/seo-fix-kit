import { BURN_WINDOWS, SLOS, SLO_PERIOD_DAYS, burnAlertLine, burningWindow, sloSummaryLine } from "../../shared/slo.js";
import { BROWSER_USD_PER_HOUR } from "../../shared/ai-pricing.js";
import { jsonNoStore } from "./http.js";
import { constantTimeEqual } from "./security.js";
import { AI_SPEND_OWNER, BROWSER_SPEND_OWNER, aiCallBreakdown, aiDailyCeiling } from "./spend-budget.js";
import { body, parseJsonBody, z } from "./validation.js";
import { readUpstreamStatus, upstreamDigestLines } from "./upstream-status.js";
import { IN_PROCESS_CHECK_NAMES } from "../../shared/synthetic-checks.js";
import { laneAges, laneStaleReason } from "../../shared/cron-lanes.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const SYNTHETIC_KEEP_DAYS = 35;
/** @param {number} ms @returns {string} */
const iso = (ms) => new Date(ms).toISOString();

/** @type {Record<string, { table: string, ts: string, where: string, good: string, lagMs: number }>} */
const SLI_SOURCES = {
  check: {
    table: "synthetic_checks",
    ts: "created_at",
    where: "check_name = 'public-check'",
    good: "ok = 1",
    lagMs: 0
  },
  audits: {
    table: "audit_jobs",
    ts: "created_at",
    where: "1 = 1",
    good: `status IN ('completed', 'failed') AND COALESCE(completed_at, '') != ''
      AND (julianday(completed_at) - julianday(created_at)) * 1440 <= 30`,
    lagMs: 30 * MINUTE_MS
  },
  unlock: {
    table: "dodo_webhook_events",
    ts: "first_received_at",
    where: "1 = 1",
    good: `status = 'ignored' OR (status = 'processed' AND COALESCE(processed_at, '') != ''
      AND (julianday(processed_at) - julianday(first_received_at)) * 1440 <= 5)`,
    lagMs: 5 * MINUTE_MS
  }
};

/** @type {Array<[string, number]>} */
const SPANS = [
  ["period", SLO_PERIOD_DAYS * DAY_MS],
  ...BURN_WINDOWS.flatMap(
    (window) =>
      /** @type {Array<[string, number]>} */ ([
        [`${window.key}.long`, window.longMs],
        [`${window.key}.short`, window.shortMs]
      ])
  )
];

/** @param {Env} env @param {string} key @param {number} [now] @returns {Promise<Record<string, any>>} */
export async function sliCounts(env, key, now = Date.now()) {
  const source = SLI_SOURCES[key];
  const end = now - source.lagMs;
  const starts = SPANS.map(([, span]) => iso(end - span));
  const columns = SPANS.map(
    (_, index) =>
      `SUM(CASE WHEN ${source.ts} >= ? THEN 1 ELSE 0 END) AS t${index},
       SUM(CASE WHEN ${source.ts} >= ? AND (${source.good}) THEN 1 ELSE 0 END) AS g${index}`
  ).join(", ");
  const row = await env.WAITLIST_DB.prepare(
    `SELECT ${columns} FROM ${source.table} WHERE ${source.where} AND ${source.ts} >= ? AND ${source.ts} < ?`
  )
    .bind(...starts.flatMap((start) => [start, start]), starts[0], iso(end))
    .first();
  /** @type {Record<string, any>} */
  const counts = {};
  SPANS.forEach(([name], index) => {
    const value = { good: Number(row?.[`g${index}`]) || 0, total: Number(row?.[`t${index}`]) || 0 };
    const [group, part] = name.split(".");
    if (part) counts[group] = { ...counts[group], [part]: value };
    else counts[group] = value;
  });
  return counts;
}

/** @param {Env} env @param {number} [now] */
export async function sloReport(env, now = Date.now()) {
  return Promise.all(
    SLOS.map(async (slo) => {
      try {
        const counts = await sliCounts(env, slo.key, now);
        return { slo, counts, burn: burningWindow(slo, counts) };
      } catch {
        return { slo, counts: null, burn: null };
      }
    })
  );
}

/** @param {Request} request @param {Partial<Env> | null | undefined} env @returns {boolean} */
export function opsTokenValid(request, env) {
  const expected = String(env?.SYNTHETIC_CHECK_TOKEN || "").trim();
  return Boolean(expected) && constantTimeEqual(request.headers.get("x-ops-token") || "", expected);
}

const NAME = z.string().regex(/^[a-z0-9-]{1,40}$/);
const OpsReportBody = body({
  checks: z
    .array(
      z.object({
        name: NAME,
        ok: z.boolean(),
        durationMs: z.number().int().min(0).max(600_000).optional(),
        detail: z.string().max(300).optional()
      })
    )
    .max(10)
    .optional(),
  heartbeat: z.object({ name: NAME, ok: z.boolean(), error: z.string().max(300).optional() }).optional()
});

/** @description Stores one synthetic run, one row per check, in synthetic_checks (where syntheticFailureStreaks and the
 * check SLO read them) and drops rows older than SYNTHETIC_KEEP_DAYS. Used by POST /api/ops/report and by the cron's
 * in-process probes, so both land in the same place.
 * @param {{ WAITLIST_DB: any }} env
 * @param {Array<{ name: string, ok: boolean, durationMs?: number, detail?: string }>} checks
 * @param {number} [now]
 */
export async function recordSyntheticChecks(env, checks, now = Date.now()) {
  if (!checks.length) return;
  await env.WAITLIST_DB.batch([
    ...checks.map((check) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO synthetic_checks (check_name, ok, duration_ms, detail, created_at) VALUES (?, ?, ?, ?, ?)`
      ).bind(
        check.name,
        check.ok ? 1 : 0,
        Math.max(0, Math.floor(check.durationMs || 0)),
        String(check.detail || "").slice(0, 300),
        iso(now)
      )
    ),
    env.WAITLIST_DB.prepare(`DELETE FROM synthetic_checks WHERE created_at < ?`).bind(
      iso(now - SYNTHETIC_KEEP_DAYS * DAY_MS)
    )
  ]);
}

/** @description GET /api/health/synthetic: minutes since the cron's in-process probes last recorded a run, nothing
 * else (no check names, results or details), so the outside watchdog can fail when they stop. Public like
 * /api/health; 503 when the table can't be read, so the watchdog fails closed. The staleness limit lives in the
 * watchdog (shared/synthetic-checks.js), not here.
 * @param {Request} _request
 * @param {{ WAITLIST_DB?: any }} env
 */
export async function getSyntheticHealth(_request, env) {
  if (!env?.WAITLIST_DB) return jsonNoStore({ ok: false, lastRunMinutesAgo: null }, 503);
  const now = Date.now();
  try {
    const row = await env.WAITLIST_DB.prepare(
      `SELECT MAX(created_at) AS at FROM synthetic_checks WHERE check_name IN (${IN_PROCESS_CHECK_NAMES.map(() => "?").join(", ")})
        AND created_at >= ?`
    )
      .bind(...IN_PROCESS_CHECK_NAMES, iso(now - 2 * DAY_MS))
      .first();
    const at = Date.parse(row?.at || "");
    return jsonNoStore({
      ok: true,
      lastRunMinutesAgo: Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / MINUTE_MS)) : null
    });
  } catch {
    return jsonNoStore({ ok: false, lastRunMinutesAgo: null }, 503);
  }
}

/** @param {Request} request @param {Env} env @returns {Promise<Response>} */
export async function recordOpsReport(request, env) {
  if (!opsTokenValid(request, env)) return jsonNoStore({ error: "Not found." }, 404);
  const parsed = await parseJsonBody(request, OpsReportBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const now = Date.now();
  const checks = parsed.data.checks || [];
  await recordSyntheticChecks(env, checks, now);
  if (parsed.data.heartbeat) {
    const { name, ok, error } = parsed.data.heartbeat;
    await recordHeartbeats(env, [{ name: `gh:${name}`, ok, error: error || "" }], now);
  }
  return jsonNoStore({ ok: true, recorded: checks.length });
}

/** @description Upserts heartbeats. `ok` stamps last_ok_at; a non-ok beat with an error stamps last_error_at and keeps
 * that message; `state` (default ok or failed) and the item counts always describe the latest run.
 * @param {{ WAITLIST_DB?: any }} env
 * @param {Array<{ name: string, ok: boolean, error?: string, state?: string, processed?: number, failed?: number }>} beats
 * @param {number} [now]
 */
export async function recordHeartbeats(env, beats, now = Date.now()) {
  if (!env?.WAITLIST_DB || !beats.length) return;
  const at = iso(now);
  await env.WAITLIST_DB.batch(
    beats.map((beat) => {
      const error = String(beat.error || "").slice(0, 300);
      const errored = !beat.ok && Boolean(error || !beat.state);
      return env.WAITLIST_DB.prepare(
        `INSERT INTO ops_heartbeats (name, last_ok_at, last_error_at, error, updated_at, state, processed, failed)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (name) DO UPDATE SET
          last_ok_at = CASE WHEN excluded.last_ok_at != '' THEN excluded.last_ok_at ELSE ops_heartbeats.last_ok_at END,
          last_error_at = CASE WHEN excluded.last_error_at != '' THEN excluded.last_error_at
            ELSE ops_heartbeats.last_error_at END,
          error = CASE WHEN excluded.last_error_at != '' THEN excluded.error ELSE ops_heartbeats.error END,
          updated_at = excluded.updated_at, state = excluded.state, processed = excluded.processed,
          failed = excluded.failed`
      ).bind(
        beat.name,
        beat.ok ? at : "",
        errored ? at : "",
        errored ? error : "",
        at,
        beat.state || (beat.ok ? "ok" : "failed"),
        Math.max(0, Math.floor(Number(beat.processed) || 0)),
        Math.max(0, Math.floor(Number(beat.failed) || 0))
      );
    })
  );
}

/** @param {Array<Record<string, any>>} [rows] @returns {Array<{ name: string, detail: string }>} */
export function syntheticFailureStreaks(rows = []) {
  /** @type {Map<string, Array<Record<string, any>>>} */
  const byName = new Map();
  for (const row of rows) {
    if (!byName.has(row.check_name)) byName.set(row.check_name, []);
    /** @type {Array<Record<string, any>>} */ (byName.get(row.check_name)).push(row);
  }
  /** @type {Array<{ name: string, detail: string }>} */
  const failing = [];
  for (const [name, list] of byName) {
    const latest = [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 2);
    if (latest.length === 2 && latest.every((row) => !Number(row.ok))) {
      failing.push({ name, detail: latest[0].detail || "" });
    }
  }
  return failing;
}

const JOB_STALL_MS = 2 * HOUR_MS;

/** @description Why a job's latest run was not ok, or "" when it was. Rows written before job states existed fall
 * back to comparing the last error with the last success.
 * @param {{ name?: string, state?: string, last_ok_at?: string, last_error_at?: string, error?: string, processed?: number, failed?: number }} row
 */
function jobTrouble(row) {
  const reason = row.error ? `: ${row.error}` : "";
  if (row.state === "degraded") return `has had too many failed items for over 2 hours${reason}`;
  if (row.state === "cut_short") return "has been cut short by its lane's time budget for over 2 hours";
  if (row.state === "failed" || (!row.state && row.last_error_at && row.last_error_at > (row.last_ok_at || ""))) {
    return `has failed for over 2 hours${reason}`;
  }
  return "";
}

/** @description Ops conditions read from ops_heartbeats: every cron lane silent, one lane stale, a job not ok for
 * 2 hours (failed, degraded or cut short), and the backups.
 * @param {Array<{ name: string, [column: string]: any }>} rows
 * @param {number} [now]
 */
export function heartbeatProblems(rows = [], now = Date.now()) {
  const problems = [];
  const cron = rows.filter((row) => String(row.name).startsWith("cron:"));
  const newestCron = cron.reduce((top, row) => (row.updated_at > top ? row.updated_at : top), "");
  if (newestCron && Date.parse(newestCron) < now - HOUR_MS) {
    problems.push({ key: "cron-stopped", line: `The 15-minute cron has not run since ${newestCron}.` });
  }
  const knownLanes = new Set(rows.map((row) => String(row.name)).filter((name) => name.startsWith("lane:")));
  for (const age of laneAges(rows, now)) {
    const stale = knownLanes.has(`lane:${age.lane}`) && laneStaleReason(age);
    if (stale) problems.push({ key: `lane-stale-${age.lane}`, line: `Scheduled work is stale: ${stale}.` });
  }
  for (const row of cron) {
    const trouble = jobTrouble(row);
    const lastOk = Date.parse(row.last_ok_at || "") || 0;
    if (trouble && lastOk < now - JOB_STALL_MS) {
      const job = String(row.name).slice(5);
      problems.push({ key: `job-stalled-${job}`, line: `Scheduled job ${job} ${trouble}.`.slice(0, 300) });
    }
  }
  problems.push(...exportBackupProblems(rows, now));
  return problems;
}

/** @description Every heartbeat row, or none when the table can't be read.
 * @param {{ WAITLIST_DB: any }} env
 * @returns {Promise<Array<{ name: string, [column: string]: any }>>}
 */
export async function readHeartbeats(env) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT name, last_ok_at, last_error_at, error, updated_at, state, processed, failed FROM ops_heartbeats`
  )
    .all()
    .catch(() => ({ results: [] }));
  return results;
}

/** @description GET /api/health/cron: each cron lane's name and the minutes since it last started and last finished
 * a run, nothing else, so the external synthetic check can fail when the cron stops. Public like /api/health; 503
 * when the heartbeats can't be read, so the check fails closed.
 * @param {Request} _request
 * @param {{ WAITLIST_DB?: any }} env
 */
export async function getCronHealth(_request, env) {
  if (!env?.WAITLIST_DB) return jsonNoStore({ ok: false, lanes: [] }, 503);
  try {
    const { results = [] } = await env.WAITLIST_DB.prepare(
      `SELECT name, last_ok_at, updated_at FROM ops_heartbeats WHERE name LIKE 'lane:%'`
    ).all();
    return jsonNoStore({
      ok: true,
      lanes: laneAges(/** @type {Array<{ name: string, updated_at?: string, last_ok_at?: string }>} */ (results))
    });
  } catch {
    return jsonNoStore({ ok: false, lanes: [] }, 503);
  }
}

/** @description The admin "Scheduled jobs" view: each lane's ages and whether it is stale, every job whose latest run
 * was not ok, and the heartbeat alert lines that sendUrgentOpsAlerts would raise now.
 * @param {{ WAITLIST_DB: any }} env
 * @param {number} [now]
 */
export async function scheduledJobsSummary(env, now = Date.now()) {
  const rows = await readHeartbeats(env);
  return {
    lanes: laneAges(rows, now).map((age) => ({ ...age, staleReason: laneStaleReason(age) })),
    jobs: rows
      .filter((row) => String(row.name).startsWith("cron:") && row.state && row.state !== "ok")
      .map((row) => ({
        name: String(row.name).slice(5),
        state: row.state,
        processed: Number(row.processed) || 0,
        failed: Number(row.failed) || 0,
        error: row.state === "cut_short" ? "" : String(row.error || ""),
        lastOkAt: row.last_ok_at || "",
        updatedAt: row.updated_at || ""
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    problems: heartbeatProblems(rows, now).map((problem) => problem.line)
  };
}

/** @param {Partial<Env> | null | undefined} env @returns {Promise<{ state: string, at: string }>} */
export async function latestR2Backup(env) {
  if (!env?.BACKUP_BUCKET?.list) return { state: "unbound", at: "" };
  let newest = 0;
  try {
    /** @type {string | undefined} */
    let cursor;
    for (let page = 0; page < R2_LIST_MAX_PAGES; page += 1) {
      const listed = await env.BACKUP_BUCKET.list({ prefix: "d1/", limit: 1000, ...(cursor ? { cursor } : {}) });
      for (const object of listed?.objects || []) {
        const time = new Date(object.uploaded).getTime();
        if (Number.isFinite(time) && time > newest) newest = time;
      }
      if (!listed?.truncated || !listed.cursor) break;
      cursor = listed.cursor;
    }
  } catch {
    return { state: "unreadable", at: "" };
  }
  return newest ? { state: "ok", at: iso(newest) } : { state: "none", at: "" };
}

const R2_BACKUP_MAX_AGE_MS = 36 * HOUR_MS;
const EXPORT_BACKUP_MAX_AGE_MS = 8 * DAY_MS;
const R2_LIST_MAX_PAGES = 50;

/** @param {Array<Record<string, any>>} rows @param {number} now */
export function exportBackupProblems(rows, now) {
  const backup = rows.find((row) => row.name === "gh:d1-export");
  if (!backup) return [];
  const lastOk = Date.parse(backup.last_ok_at || "") || 0;
  if (backup.last_error_at && backup.last_error_at > (backup.last_ok_at || "")) {
    return [
      {
        key: "backup-failing",
        line: `The weekly D1 backup workflow failed${backup.error ? `: ${backup.error}` : ""}.`.slice(0, 300)
      }
    ];
  }
  if (!lastOk) {
    return [{ key: "backup-missing", line: "The weekly D1 backup workflow reports in but has never succeeded." }];
  }
  if (lastOk < now - EXPORT_BACKUP_MAX_AGE_MS) {
    return [{ key: "backup-stale", line: `The weekly D1 backup last succeeded ${backup.last_ok_at}.` }];
  }
  return [];
}

const BACKUP_TOKEN_CAUSE =
  " The export can't start: the D1_REST_API_TOKEN Worker secret isn't set (docs/restore-runbook.md, the stock Workflows D1 backup).";

/** @param {{ state: string, at: string }} backup @param {number} now @param {Partial<Env>} [env] */
export function r2BackupProblems(backup, now, env = {}) {
  const cause = env.D1_REST_API_TOKEN ? "" : BACKUP_TOKEN_CAUSE;
  if (backup.state === "unreadable") {
    return [
      { key: "backup-r2-unreadable", line: "The D1 backups in R2 could not be listed, so their age is unknown." }
    ];
  }
  if (backup.state === "none") {
    return [{ key: "backup-r2-missing", line: `No daily D1 backup has ever been written to R2.${cause}` }];
  }
  if (backup.state === "ok" && Date.parse(backup.at) < now - R2_BACKUP_MAX_AGE_MS) {
    return [{ key: "backup-r2-stale", line: `The daily D1 backup to R2 last ran ${backup.at}.${cause}` }];
  }
  return [];
}

/** @param {Env} env @param {string} sql @param {unknown[]} [bindings] @returns {Promise<number>} */
const count = async (env, sql, bindings = []) =>
  Number(
    (
      await env.WAITLIST_DB.prepare(sql)
        .bind(...bindings)
        .first()
        .catch(() => null)
    )?.count || 0
  );

/** @param {Env} env @param {number} [now] @returns {Promise<Array<{ key: string, line: string }>>} */
export async function reliabilityAlerts(env, now = Date.now()) {
  /** @type {Array<{ key: string, line: string }>} */
  const conditions = [];
  for (const { slo, burn } of await sloReport(env, now)) {
    if (burn) conditions.push({ key: `slo-${slo.key}`, line: burnAlertLine(slo, burn) });
  }
  const { results: synthetic = [] } = await env.WAITLIST_DB.prepare(
    `SELECT check_name, ok, detail, created_at FROM synthetic_checks WHERE created_at >= ?`
  )
    .bind(iso(now - 2 * HOUR_MS))
    .all()
    .catch(() => ({ results: [] }));
  for (const failing of syntheticFailureStreaks(synthetic)) {
    conditions.push({
      key: `synthetic-${failing.name}`,
      line: `Synthetic check ${failing.name} failed twice in a row${failing.detail ? `: ${failing.detail}` : ""}.`.slice(
        0,
        300
      )
    });
  }
  const [stalledCrawls, stuckTranslations, failedTranslations, stuckAiRuns] = await Promise.all([
    count(
      env,
      `SELECT COUNT(*) AS count FROM large_crawl_jobs WHERE status IN ('queued', 'running') AND updated_at < ?`,
      [iso(now - 2 * HOUR_MS)]
    ),
    count(env, `SELECT COUNT(*) AS count FROM report_translations WHERE status = 'pending' AND updated_at < ?`, [
      iso(now - 30 * MINUTE_MS)
    ]),
    count(env, `SELECT COUNT(*) AS count FROM report_translations WHERE status = 'failed' AND updated_at >= ?`, [
      iso(now - DAY_MS)
    ]),
    count(env, `SELECT COUNT(*) AS count FROM ai_visibility_runs WHERE status = 'running' AND started_at < ?`, [
      iso(now - DAY_MS)
    ])
  ]);
  if (stuckAiRuns > 0) {
    conditions.push({
      key: "ai-visibility-stuck",
      line: `${stuckAiRuns} AI visibility check(s) have been running for more than 24 hours. "Run now" refuses those sites and their daily checks don't start. Check the AI spend ceilings and the cron:runAiVisibility heartbeat.`
    });
  }
  if (stalledCrawls > 0) {
    conditions.push({
      key: "large-crawl-backlog",
      line: `${stalledCrawls} large crawl(s) have made no progress for 2 hours. Check the crawl workers and SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED.`
    });
  }
  if (stuckTranslations >= 3 || failedTranslations >= 5) {
    conditions.push({
      key: "translation-backlog",
      line: `Report translations are backing up: ${stuckTranslations} stuck over 30 minutes, ${failedTranslations} failed in 24 hours.`
    });
  }
  conditions.push(...heartbeatProblems(await readHeartbeats(env), now));
  const r2Backup = await latestR2Backup(env);
  conditions.push(...r2BackupProblems(r2Backup, now, env));
  return conditions;
}

/** @param {Env} env @param {string} owner @param {string} day @returns {Promise<{ calls: number, usd: number }>} */
async function spendForDay(env, owner, day) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COALESCE(SUM(calls), 0) AS calls, COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ?`
  )
    .bind(owner, day)
    .first()
    .catch(() => null);
  return { calls: Number(row?.calls) || 0, usd: Number(row?.usd) || 0 };
}

/** @param {Env} env @param {number} [now] */
export async function reliabilityDigest(env, now = Date.now()) {
  const yesterday = iso(now - DAY_MS).slice(0, 10);
  const [slos, upstream, ai, browser, r2Backup, aiParts] = await Promise.all([
    sloReport(env, now),
    readUpstreamStatus(env),
    spendForDay(env, AI_SPEND_OWNER, yesterday),
    spendForDay(env, BROWSER_SPEND_OWNER, yesterday),
    latestR2Backup(env),
    aiCallBreakdown(env, yesterday, 6).catch(() => [])
  ]);
  const minutes = Math.round((browser.usd / BROWSER_USD_PER_HOUR) * 60);
  return {
    slos: slos.map(({ slo, counts }) =>
      counts ? sloSummaryLine(slo, counts.period) : `${slo.name}: could not be measured.`
    ),
    upstream: upstreamDigestLines(upstream),
    spend: [
      `AI providers ${yesterday}: ${ai.calls} call(s), about $${ai.usd.toFixed(2)} (ceiling $${aiDailyCeiling(env)}).`,
      ...aiParts
        .filter((part) => part.usd > 0.0049)
        .map(
          (part) =>
            `AI spend by feature, ${part.vendor}: $${part.usd.toFixed(2)} in ${part.calls} call(s), ${String(part.firstAt).slice(11, 16)} to ${String(part.lastAt).slice(11, 16)} UTC.`
        ),
      `Browser Rendering ${yesterday}: ${browser.calls} session(s), about ${minutes} minute(s).`,
      ["ok", "none"].includes(r2Backup.state) ? `Latest D1 backup in R2: ${r2Backup.at || "none yet"}.` : ""
    ].filter(Boolean)
  };
}
