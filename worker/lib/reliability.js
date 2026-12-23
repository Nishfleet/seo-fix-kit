import { BURN_WINDOWS, SLOS, SLO_PERIOD_DAYS, burnAlertLine, burningWindow, sloSummaryLine } from "../../shared/slo.js";
import { BROWSER_USD_PER_HOUR } from "../../shared/ai-pricing.js";
import { jsonNoStore } from "./http.js";
import { constantTimeEqual } from "./security.js";
import { AI_SPEND_OWNER, BROWSER_SPEND_OWNER, aiCallBreakdown, aiDailyCeiling } from "./spend-budget.js";
import { body, parseJsonBody, z } from "./validation.js";
import { readUpstreamStatus, upstreamDigestLines } from "./upstream-status.js";
import { IN_PROCESS_CHECK_NAMES } from "../../shared/synthetic-checks.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const SYNTHETIC_KEEP_DAYS = 35;
const iso = (ms) => new Date(ms).toISOString();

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

const SPANS = [
  ["period", SLO_PERIOD_DAYS * DAY_MS],
  ...BURN_WINDOWS.flatMap((window) => [
    [`${window.key}.long`, window.longMs],
    [`${window.key}.short`, window.shortMs]
  ])
];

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
  const counts = {};
  SPANS.forEach(([name], index) => {
    const value = { good: Number(row?.[`g${index}`]) || 0, total: Number(row?.[`t${index}`]) || 0 };
    const [group, part] = name.split(".");
    if (part) counts[group] = { ...counts[group], [part]: value };
    else counts[group] = value;
  });
  return counts;
}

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

export async function recordHeartbeats(env, beats, now = Date.now()) {
  if (!env?.WAITLIST_DB || !beats.length) return;
  const at = iso(now);
  await env.WAITLIST_DB.batch(
    beats.map((beat) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO ops_heartbeats (name, last_ok_at, last_error_at, error, updated_at) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (name) DO UPDATE SET
          last_ok_at = CASE WHEN excluded.last_ok_at != '' THEN excluded.last_ok_at ELSE ops_heartbeats.last_ok_at END,
          last_error_at = CASE WHEN excluded.last_error_at != '' THEN excluded.last_error_at
            ELSE ops_heartbeats.last_error_at END,
          error = CASE WHEN excluded.last_error_at != '' THEN excluded.error ELSE ops_heartbeats.error END,
          updated_at = excluded.updated_at`
      ).bind(beat.name, beat.ok ? at : "", beat.ok ? "" : at, String(beat.error || "").slice(0, 300), at)
    )
  );
}

export function syntheticFailureStreaks(rows = []) {
  const byName = new Map();
  for (const row of rows) {
    if (!byName.has(row.check_name)) byName.set(row.check_name, []);
    byName.get(row.check_name).push(row);
  }
  const failing = [];
  for (const [name, list] of byName) {
    const latest = [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 2);
    if (latest.length === 2 && latest.every((row) => !Number(row.ok))) {
      failing.push({ name, detail: latest[0].detail || "" });
    }
  }
  return failing;
}

export function heartbeatProblems(rows = [], now = Date.now()) {
  const problems = [];
  const cron = rows.filter((row) => String(row.name).startsWith("cron:"));
  const newestCron = cron.reduce((top, row) => (row.updated_at > top ? row.updated_at : top), "");
  if (newestCron && Date.parse(newestCron) < now - HOUR_MS) {
    problems.push({ key: "cron-stopped", line: `The 15-minute cron has not run since ${newestCron}.` });
  }
  for (const row of cron) {
    const failingNow = row.last_error_at && row.last_error_at > (row.last_ok_at || "");
    const lastOk = Date.parse(row.last_ok_at || "") || 0;
    if (failingNow && lastOk < now - 2 * HOUR_MS) {
      const job = String(row.name).slice(5);
      problems.push({
        key: `job-stalled-${job}`,
        line: `Scheduled job ${job} has failed for over 2 hours${row.error ? `: ${row.error}` : ""}.`.slice(0, 300)
      });
    }
  }
  const backup = rows.find((row) => row.name === "gh:d1-export");
  if (backup) {
    const lastOk = Date.parse(backup.last_ok_at || "") || 0;
    if (backup.last_error_at && backup.last_error_at > (backup.last_ok_at || "")) {
      problems.push({
        key: "backup-failing",
        line: `The weekly D1 backup workflow failed${backup.error ? `: ${backup.error}` : ""}.`.slice(0, 300)
      });
    } else if (lastOk && lastOk < now - 8 * DAY_MS) {
      problems.push({ key: "backup-stale", line: `The weekly D1 backup last succeeded ${backup.last_ok_at}.` });
    }
  }
  return problems;
}

export async function latestR2Backup(env) {
  if (!env?.BACKUP_BUCKET?.list) return null;
  try {
    const listed = await env.BACKUP_BUCKET.list({ prefix: "d1/", limit: 1000 });
    const times = (listed?.objects || []).map((object) => new Date(object.uploaded).getTime()).filter(Number.isFinite);
    return times.length ? iso(Math.max(...times)) : "";
  } catch {
    return null;
  }
}

const count = async (env, sql, bindings = []) =>
  Number(
    (
      await env.WAITLIST_DB.prepare(sql)
        .bind(...bindings)
        .first()
        .catch(() => null)
    )?.count || 0
  );

export async function reliabilityAlerts(env, now = Date.now()) {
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
  const [stalledCrawls, stuckTranslations, failedTranslations] = await Promise.all([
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
    ])
  ]);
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
  const { results: beats = [] } = await env.WAITLIST_DB.prepare(
    `SELECT name, last_ok_at, last_error_at, error, updated_at FROM ops_heartbeats`
  )
    .all()
    .catch(() => ({ results: [] }));
  conditions.push(...heartbeatProblems(beats, now));
  const r2Backup = await latestR2Backup(env);
  if (r2Backup && Date.parse(r2Backup) < now - 36 * HOUR_MS) {
    conditions.push({ key: "backup-r2-stale", line: `The daily D1 backup to R2 last ran ${r2Backup}.` });
  }
  return conditions;
}

async function spendForDay(env, owner, day) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COALESCE(SUM(calls), 0) AS calls, COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ?`
  )
    .bind(owner, day)
    .first()
    .catch(() => null);
  return { calls: Number(row?.calls) || 0, usd: Number(row?.usd) || 0 };
}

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
      r2Backup === null ? "" : `Latest D1 backup in R2: ${r2Backup || "none yet"}.`
    ].filter(Boolean)
  };
}
