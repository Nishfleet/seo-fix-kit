import { siteKey } from "../../shared/chart-notes.js";
import { paidDataCovers } from "../lib/spend-budget.js";
import {
  AI_SEARCH_SOURCES,
  MAX_AI_EXPORT_BYTES,
  aiSearchShare,
  analyzeGscAiPerformance,
  isoDay,
  monthlyTotals,
  pacificDayHours
} from "../../shared/ai-search-performance.js";
import { analyzeBingAiPerformance } from "../../shared/bing-ai-performance.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { DATA_CONNECTION_MESSAGE } from "../lib/paid-features.js";
import { parseJson } from "../lib/text.js";

/** @typedef {{ day?: string, partial?: boolean, estimated?: boolean, hours?: [number, unknown, unknown][], impressions?: unknown, clicks?: unknown, citations?: unknown }} ExportDay */
/** @typedef {{ daily?: ExportDay[], periods?: { from?: string, to?: string, impressions?: unknown, clicks?: unknown }[], looksWeekly?: boolean, [key: string]: unknown }} ExportAnalysis */
/** @typedef {{ from: string, to: string, impressions: number, clicks: number, imported?: string }} Period */
/** @typedef {{ period_from: string, period_to: string, impressions: number, clicks: number, imported_at: string | null }} PeriodRow */
/** @typedef {{ day: string, impressions: number, clicks: number, citations: number, estimated: number, hours: number | null, hour_values: string | null, origin: string | null }} DayRow */
/** @typedef {{ kind: string, impressions: number, clicks: number, citations: number, hours: number, hourValues?: Record<string, number[]> | null }} DayState */
/** @typedef {{ source: string, day: string, impressions: number, clicks: number, citations: number, estimated: number, hours: number | null, origin: string | null, imported_at: string }} HistoryRow */

const PATH = /^\/(api|v1)\/sites\/([^/]+)\/ai-search-performance$/;
const HISTORY_DAYS_LIMIT = 2000;
const TOO_BIG = "That export is over 5 MB. Export a shorter date range.";

async function access(/** @type {Request} */ request, /** @type {Env} */ env, /** @type {boolean} */ api) {
  const status = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!status.ok) return { error: api ? apiAccessResponse(status) : betaAccessResponse(status) };
  const match = new URL(request.url).pathname.match(PATH);
  const host = siteKey(decodeURIComponent(match?.[2] || ""));
  if (!host) return { error: jsonNoStore({ error: "Use a site domain, like example.com." }, 400) };
  if (!(await paidDataCovers(env, status.ownerEmail, status, { host }))) {
    return { error: jsonNoStore({ error: DATA_CONNECTION_MESSAGE, code: "PLAN_REQUIRED" }, 402) };
  }
  return { ownerEmail: status.ownerEmail, host };
}

const DAY_MS = 86_400_000;
const nextDay = (/** @type {string} */ day) => new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10);
const daysFrom = (/** @type {string} */ from, /** @type {string} */ to) => {
  const days = [];
  for (let day = from; day <= to && days.length < 800; day = nextDay(day)) days.push(day);
  return days;
};
const whole = (/** @type {unknown} */ value) => Math.max(0, Math.round(Number(value) || 0));
const evenly = (/** @type {number} */ value, /** @type {number} */ parts) => {
  const base = Math.floor(value / parts);
  return Array.from({ length: parts }, (_, index) => base + (index < value - base * parts ? 1 : 0));
};

const dayBefore = (/** @type {string} */ day) => new Date(Date.parse(day) - DAY_MS).toISOString().slice(0, 10);
const calendarMonth = (/** @type {string} */ from, /** @type {string} */ to) =>
  from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7) && nextDay(to).endsWith("-01");
const monthKind = (/** @type {string} */ from, /** @type {string} */ to, /** @type {string} */ imported) =>
  calendarMonth(from, to) ||
  (from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7) && Boolean(imported) && to >= dayBefore(imported));

/** @param {{ from: string, to: string }} period a period in this import
 * @param {{ period_from: string, period_to: string, imported_at?: string }} row a stored period
 * @param {string} now the import time
 * @returns {boolean} true when the import replaces the stored period: they are the same kind of period (two weeks,
 *   two calendar months, or two ranges of one length) and cross with neither inside the other, so they disagree on
 *   the period edges and the newer export wins; or the stored one starts on the same day and stopped at its own import
 *   day, which marks a week or month that was still running when it was exported. A week that crosses a month end
 *   is a different kind of period from the month, so both stay and the finer one is applied first. A month so far
 *   (from the 1st up to its import day) counts as a month even when it happens to be 7 days long.
 */
function retires(period, row, now) {
  const { period_from: from, period_to: to } = row;
  if (to < period.from || from > period.to) return false;
  const inside = period.from <= from && to <= period.to;
  const day = String(row.imported_at || "").slice(0, 10);
  if (!inside && !(from <= period.from && period.to <= to)) {
    const months = [monthKind(from, to, day), monthKind(period.from, period.to, String(now || "").slice(0, 10))];
    if (months[0] || months[1]) return months[0] && months[1];
    return daysFrom(from, to).length === daysFrom(period.from, period.to).length;
  }
  if (!inside || from !== period.from || to === period.to) return false;
  return Boolean(day) && to >= dayBefore(day);
}

/** @param {Env} env the Worker env
 * @param {string} ownerEmail the owner
 * @param {string} host the site
 * @param {string} source google or bing
 * @param {ExportAnalysis} analysis the read export
 * @param {string} [now] the import time
 * @param {string[] | null} [respread] a day range to work out again after a clear, with no import summary written
 * @returns {Promise<{ days: number, kept: number }>} days written, and days of the export left as they were because
 *   they already held exact numbers. Exact days replace anything; days an exact Search Console export skips between its
 *   first and last day are stored as 0. A part-day from a 24-hour export adds only hours it doesn't hold yet, and
 *   becomes exact once all 24 are in. Weekly, monthly and ranged totals are kept in gsc_ai_periods, and their spread
 *   days are worked out again: the total less the exact days, part-days and finer periods inside it, spread evenly
 *   over the remaining days.
 */
export async function saveAiSearchImport(
  env,
  ownerEmail,
  host,
  source,
  analysis,
  now = new Date().toISOString(),
  respread = null
) {
  const db = env.WAITLIST_DB;
  const scope = [ownerEmail, host, source];
  /** @type {Map<string, { impressions: number, clicks: number, citations: number }>} */
  const exact = new Map();
  /** @type {Map<string, Map<number, number[]>>} */
  const parts = new Map();
  for (const row of analysis.daily || []) {
    const day = isoDay(row.day);
    if (!day) continue;
    if (row.partial) {
      const hours = parts.get(day) || new Map();
      for (const [hour, impressions, clicks] of row.hours || []) {
        const seen = hours.get(hour) || [0, 0];
        hours.set(hour, [seen[0] + whole(impressions), seen[1] + whole(clicks)]);
      }
      parts.set(day, hours);
    } else if (!row.estimated) {
      const entry = exact.get(day) || { impressions: 0, clicks: 0, citations: 0 };
      for (const field of /** @type {const} */ (["impressions", "clicks", "citations"]))
        entry[field] += whole(row[field]);
      exact.set(day, entry);
    }
  }
  const incoming = (analysis.periods || [])
    .map((period) => ({
      from: isoDay(period.from),
      to: isoDay(period.to),
      impressions: whole(period.impressions),
      clicks: whole(period.clicks)
    }))
    .filter((period) => period.from && period.to && period.from <= period.to);
  const touched = [
    ...exact.keys(),
    ...parts.keys(),
    ...incoming.flatMap((period) => [period.from, period.to]),
    ...(respread || [])
  ].sort();
  /** @type {D1PreparedStatement[]} */
  const statements = [];
  let written = 0;
  let kept = 0;
  if (touched.length) {
    /** @type {Map<string, Period>} */
    const periods = new Map(incoming.map((period) => [`${period.from}|${period.to}`, period]));
    /** @type {Map<string, { from: string, to: string }>} */
    const retired = new Map();
    let first = touched[0];
    let last = /** @type {string} */ (touched.at(-1));
    for (let pass = 0; pass < 4; pass += 1) {
      const stored = await db
        .prepare(
          `SELECT period_from, period_to, impressions, clicks, imported_at FROM gsc_ai_periods WHERE owner_email = ? AND
            target_host = ? AND source = ? AND period_to >= ? AND period_from <= ?`
        )
        .bind(...scope, first, last)
        .all();
      for (const row of /** @type {PeriodRow[]} */ (stored.results || [])) {
        const key = `${row.period_from}|${row.period_to}`;
        if (periods.has(key) || retired.has(key)) continue;
        if (incoming.some((period) => retires(period, /** @type {Parameters<typeof retires>[1]} */ (row), now))) {
          retired.set(key, { from: row.period_from, to: row.period_to });
          statements.push(
            db
              .prepare(
                "DELETE FROM gsc_ai_periods WHERE owner_email = ? AND target_host = ? AND source = ? AND period_from = ? AND period_to = ?"
              )
              .bind(...scope, row.period_from, row.period_to)
          );
          continue;
        }
        if (!periods.has(key))
          periods.set(key, {
            from: row.period_from,
            to: row.period_to,
            impressions: row.impressions,
            clicks: row.clicks,
            imported: String(row.imported_at || "").slice(0, 10)
          });
      }
      const spans = [...periods.values(), ...retired.values()];
      const from = [first, ...spans.map((period) => period.from)].sort()[0];
      const to = /** @type {string} */ ([last, ...spans.map((period) => period.to)].sort().at(-1));
      if (from === first && to === last) break;
      [first, last] = [from, to];
    }
    const all = [...periods.values()];
    const rows = await db
      .prepare(
        `SELECT day, impressions, clicks, citations, estimated, hours, hour_values, origin FROM gsc_ai_history WHERE
          owner_email = ? AND target_host = ? AND source = ? AND day >= ? AND day <= ?`
      )
      .bind(...scope, first, last)
      .all();
    const dayRows = /** @type {DayRow[]} */ (rows.results || []);
    const fromApi = new Set(dayRows.filter((row) => row.origin === "api").map((row) => row.day));
    /** @type {Map<string, DayState>} */
    const state = new Map(
      dayRows.map((row) => [
        row.day,
        {
          kind:
            Number(row.estimated) !== 1 ? "exact" : row.hours === null || row.hours === undefined ? "spread" : "part",
          impressions: whole(row.impressions),
          clicks: whole(row.clicks),
          citations: whole(row.citations),
          hours: Number(row.hours) || 0,
          hourValues: row.hour_values ? parseJson(row.hour_values, null) : null
        }
      ])
    );
    const changed = new Set();
    for (const [day, values] of exact) {
      if (fromApi.has(day)) {
        kept += 1;
        continue;
      }
      state.set(day, { kind: "exact", ...values, hours: 0 });
      changed.add(day);
    }
    if (source === "google" && exact.size && !analysis.looksWeekly) {
      const listed = [...exact.keys()].sort();
      for (const day of daysFrom(listed[0], /** @type {string} */ (listed.at(-1))))
        if (
          !exact.has(day) &&
          state.get(day)?.kind !== "exact" &&
          (state.has(day) || all.some((period) => period.from <= day && day <= period.to))
        ) {
          state.set(day, { kind: "exact", impressions: 0, clicks: 0, citations: 0, hours: 0 });
          changed.add(day);
        }
    }
    for (const [day, hours] of parts) {
      const current = state.get(day);
      if (current?.kind === "exact") {
        kept += 1;
        continue;
      }
      const held = current?.kind === "part" ? current : null;
      const values = new Map(Object.entries(held?.hourValues || {}).map(([hour, pair]) => [Number(hour), pair]));
      const legacy = held && !held.hourValues ? held : null;
      let updated = !held;
      for (const [hour, pair] of hours) {
        if (hour < 0 || hour > 23 || (legacy && legacy.hours & (1 << hour))) continue;
        const before = values.get(hour);
        if (before?.[0] === pair[0] && before?.[1] === pair[1]) continue;
        values.set(hour, pair);
        updated = true;
      }
      if (!updated) continue;
      const mask = [...values.keys()].reduce((bits, hour) => bits | (1 << hour), legacy?.hours || 0);
      const total = (/** @type {number} */ at) =>
        (legacy ? [legacy.impressions, legacy.clicks][at] : 0) +
        [...values.values()].reduce((sum, pair) => sum + pair[at], 0);
      let count = 0;
      for (let hour = 0; hour < 24; hour += 1) if (mask & (1 << hour)) count += 1;
      const whole = count >= pacificDayHours(day);
      state.set(day, {
        kind: whole ? "exact" : "part",
        impressions: total(0),
        clicks: total(1),
        citations: current?.citations || 0,
        hours: whole ? 0 : mask,
        hourValues: whole || legacy ? null : Object.fromEntries(values)
      });
      changed.add(day);
    }
    /** @type {Map<string, { impressions: number, clicks: number }>} */
    const spreads = new Map();
    const length = (/** @type {Period} */ period) => Date.parse(period.to) - Date.parse(period.from);
    const monthly = (/** @type {Period} */ period) =>
      monthKind(period.from, period.to, period.imported ?? String(now).slice(0, 10));
    for (const period of all.sort(
      (a, b) => length(a) - length(b) || Number(monthly(b)) - Number(monthly(a)) || a.from.localeCompare(b.from)
    )) {
      const days = daysFrom(period.from, period.to);
      const fixed = (/** @type {string} */ day) =>
        ["exact", "part"].includes(/** @type {string} */ (state.get(day)?.kind));
      const used = days.reduce(
        (/** @type {number[]} */ total, day) => {
          const known = spreads.get(day) || (fixed(day) ? state.get(day) : null);
          return known ? [total[0] + known.impressions, total[1] + known.clicks] : total;
        },
        [0, 0]
      );
      const free = days.filter((day) => !fixed(day) && !spreads.has(day));
      if (!free.length) continue;
      const impressions = evenly(Math.max(0, period.impressions - used[0]), free.length);
      const clicks = evenly(Math.max(0, period.clicks - used[1]), free.length);
      free.forEach((day, index) => spreads.set(day, { impressions: impressions[index], clicks: clicks[index] }));
    }
    for (const [day, row] of state)
      if (
        row.kind === "spread" &&
        !spreads.has(day) &&
        [...all, ...retired.values()].some((period) => period.from <= day && day <= period.to)
      ) {
        statements.push(
          db
            .prepare(
              `DELETE FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = ? AND day = ? AND
                estimated = 1 AND hours IS NULL`
            )
            .bind(...scope, day),
          db
            .prepare(
              `INSERT INTO gsc_ai_cleared (owner_email, target_host, source, day, cleared_at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(owner_email, target_host, source, day) DO UPDATE SET cleared_at = excluded.cleared_at`
            )
            .bind(...scope, day, now)
        );
        state.delete(day);
      }
    for (const [day, values] of spreads) {
      const before = state.get(day);
      if (before?.kind === "spread" && before.impressions === values.impressions && before.clicks === values.clicks)
        continue;
      state.set(day, { kind: "spread", ...values, citations: 0, hours: 0 });
      changed.add(day);
    }
    const insert = (/** @type {string} */ day, /** @type {DayState} */ row) =>
      db
        .prepare(
          `INSERT INTO gsc_ai_history (owner_email, target_host, source, day, impressions, clicks, citations, estimated,
            hours, hour_values, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host,
            source, day) DO UPDATE SET impressions = excluded.impressions, clicks = excluded.clicks, citations =
            excluded.citations, estimated = excluded.estimated, hours = excluded.hours, hour_values = excluded.hour_values,
            imported_at = excluded.imported_at WHERE gsc_ai_history.origin IS NULL${
              row.kind === "exact"
                ? ""
                : row.kind === "part"
                  ? " AND gsc_ai_history.estimated = 1"
                  : " AND gsc_ai_history.estimated = 1 AND gsc_ai_history.hours IS NULL"
            }`
        )
        .bind(
          ...scope,
          day,
          row.impressions,
          row.clicks,
          row.citations,
          row.kind === "exact" ? 0 : 1,
          row.kind === "part" ? row.hours : null,
          row.kind === "part" && row.hourValues ? JSON.stringify(row.hourValues) : null,
          now
        );
    for (const day of changed) statements.push(insert(day, /** @type {DayState} */ (state.get(day))));
    for (const period of incoming)
      statements.push(
        db
          .prepare(
            `INSERT INTO gsc_ai_periods (owner_email, target_host, source, period_from, period_to, impressions, clicks,
              imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host, source, period_from,
              period_to) DO UPDATE SET impressions = excluded.impressions, clicks = excluded.clicks, imported_at =
              excluded.imported_at`
          )
          .bind(...scope, period.from, period.to, period.impressions, period.clicks, now)
      );
    kept += incoming.reduce(
      (/** @type {number} */ total, period) =>
        total +
        daysFrom(period.from, period.to).filter((day) => state.get(day)?.kind === "exact" && !exact.has(day)).length,
      0
    );
    written = changed.size;
  }
  /** @type {Record<string, unknown>} */
  const summary = { ...analysis };
  delete summary.daily;
  delete summary.periods;
  if (!respread)
    statements.push(
      db
        .prepare(
          `INSERT INTO gsc_ai_imports (owner_email, target_host, source, imported_at, summary_json) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(owner_email, target_host, source) DO UPDATE SET imported_at = excluded.imported_at, summary_json =
          excluded.summary_json`
        )
        .bind(...scope, now, JSON.stringify({ ...summary, days: written, ...(kept ? { kept } : {}) }))
    );
  for (let start = 0; start < statements.length; start += 50) await db.batch(statements.slice(start, start + 50));
  return { days: written, kept };
}

async function searchConsoleDays(/** @type {Env} */ env, /** @type {string} */ ownerEmail, /** @type {string} */ host) {
  const sites = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT site FROM search_history WHERE owner_email = ? AND site LIKE ? LIMIT 20`
  )
    .bind(ownerEmail, `%${host}%`)
    .all()
    .catch(() => ({ results: [] }));
  const site = (sites.results || []).map((row) => row.site).find((value) => siteKey(value) === host);
  if (!site) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT day, clicks, impressions FROM search_history WHERE owner_email = ? AND site = ? ORDER BY day DESC LIMIT ?`
  )
    .bind(ownerEmail, site, HISTORY_DAYS_LIMIT)
    .all();
  return rows.results || [];
}

export async function aiSearchHistory(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ host
) {
  const [days, imports] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT source, day, impressions, clicks, citations, estimated, hours, origin, imported_at FROM gsc_ai_history WHERE
        owner_email = ? AND target_host = ? ORDER BY day DESC LIMIT ?`
    )
      .bind(ownerEmail, host, HISTORY_DAYS_LIMIT)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT source, imported_at, summary_json FROM gsc_ai_imports WHERE owner_email = ? AND target_host = ?`
    )
      .bind(ownerEmail, host)
      .all()
  ]);
  const rows = /** @type {HistoryRow[]} */ (days.results || [])
    .reverse()
    .map((row) => ({ ...row, partial: Number(row.estimated) === 1 && row.hours !== null && row.hours !== undefined }));
  const searchDays = await searchConsoleDays(env, ownerEmail, host);
  return Object.fromEntries(
    AI_SEARCH_SOURCES.map((source) => {
      const own = rows.filter((row) => row.source === source);
      const latest = (imports.results || []).find((row) => row.source === source);
      return [
        source,
        {
          days: own.length,
          first: own[0]?.day || "",
          last: own.at(-1)?.day || "",
          estimatedDays: own.filter((row) => Number(row.estimated) === 1).length,
          partDays: own.filter((row) => row.partial).length,
          daily: own.slice(-120).map(({ day, impressions, clicks, citations, estimated, partial }) => ({
            day,
            impressions,
            clicks,
            citations,
            ...(Number(estimated) === 1 ? { estimated: true } : {}),
            ...(partial ? { partial: true } : {})
          })),
          monthly: monthlyTotals(own),
          latest: latest ? { importedAt: latest.imported_at, ...parseJson(latest.summary_json, {}) } : null,
          api: apiSummary(own),
          share: source === "google" ? aiSearchShare(own, searchDays) : null
        }
      ];
    })
  );
}

/** @param {Array<{ day: string, origin?: string | null, imported_at?: string }>} own one source's stored days
 * @returns {{ days: number, first: string, last: string, syncedAt: string } | null} the days pulled from the Search
 *   Console API's generative AI scope, or null when there are none
 */
function apiSummary(own) {
  const api = own.filter((row) => row.origin === "api");
  if (!api.length) return null;
  return {
    days: api.length,
    first: api[0].day,
    last: /** @type {(typeof api)[number]} */ (api.at(-1)).day,
    syncedAt: /** @type {string} */ (
      api
        .map((row) => String(row.imported_at || ""))
        .sort()
        .at(-1)
    )
  };
}

async function readBody(/** @type {Request} */ request) {
  if (Number(request.headers.get("content-length") || 0) > MAX_AI_EXPORT_BYTES * 1.4) return null;
  let bytes = new Uint8Array(await request.arrayBuffer());
  if (/application\/json/i.test(request.headers.get("content-type") || "")) {
    const body = parseJson(new TextDecoder().decode(bytes), {});
    if (typeof body.base64 === "string") {
      try {
        bytes = Uint8Array.from(atob(body.base64.replace(/\s+/g, "")), (char) => char.charCodeAt(0));
      } catch {
        return new Uint8Array();
      }
    } else bytes = new TextEncoder().encode(typeof body.csv === "string" ? body.csv : "");
  }
  return bytes.length > MAX_AI_EXPORT_BYTES ? null : bytes;
}

const getHistory = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error?.status === 402 && !api) return jsonNoStore({ ok: true, locked: true, code: "PLAN_REQUIRED" });
  if (owned.error) return owned.error;
  return jsonNoStore({ ok: true, site: owned.host, ...(await aiSearchHistory(env, owned.ownerEmail, owned.host)) });
};

const importExport = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const source = new URL(request.url).searchParams.get("source") || "google";
  if (!AI_SEARCH_SOURCES.includes(source)) return jsonNoStore({ error: "source must be google or bing." }, 400);
  const bytes = await readBody(request);
  if (!bytes) return jsonNoStore({ error: TOO_BIG }, 413);
  const analysis =
    source === "google"
      ? await analyzeGscAiPerformance(bytes)
      : analyzeBingAiPerformance(new TextDecoder().decode(bytes), { host: owned.host });
  if (analysis.status !== "ready") {
    return jsonNoStore(
      {
        error:
          source === "bing"
            ? "That file has no citations column. In Bing Webmaster Tools, open AI Performance and export it as CSV."
            : analysis.status === "empty"
              ? "That export has no impressions in it."
              : analysis.status === "ambiguous_dates"
                ? "Dates like 01/12/2026 in this export can be read two ways. Export the daily view as CSV (its dates are written 2026-12-01) and import that."
                : analysis.status === "undated"
                  ? "That export's dates have no day or year, so they can't be placed. Switch the report to the daily view and export again."
                  : "That file isn't a Search Console generative AI export. Open Performance, choose Generative AI, pick a date range and use Export (CSV, Excel or the zip of CSVs)."
      },
      422
    );
  }
  const saved = await saveAiSearchImport(env, owned.ownerEmail, owned.host, source, analysis);
  return jsonNoStore({ ok: true, site: owned.host, source, saved, analysis });
};

/** @param {Env} env worker env
 * @param {string} ownerEmail the owner
 * @param {string} host the site
 * @param {{ source?: string, from?: string, to?: string }} [range] one source and a day range; both sources and every
 *   day when left out
 * @returns {Promise<{ days: number, periods: number }>} how many stored days and period totals were removed. Every
 *   period total that touches the range goes, along with the days it was spread over; exact days outside the range
 *   stay, and the totals left (such as weeks inside a cleared month) are spread over their days again. With no range the import summary goes too. Removed days are remembered in gsc_ai_cleared so BigQuery gets
 *   a zero row for each.
 * @param {string} [now] the time they were cleared
 */
export async function clearAiSearchImports(env, ownerEmail, host, range = {}, now = new Date().toISOString()) {
  const db = env.WAITLIST_DB;
  const sources = range.source ? [range.source] : AI_SEARCH_SOURCES;
  const from = range.from || "0000-01-01";
  const to = range.to || "9999-12-31";
  let days = 0;
  let periods = 0;
  for (const source of sources) {
    const scope = [ownerEmail, host, source];
    const touching = await db
      .prepare(
        `SELECT period_from, period_to FROM gsc_ai_periods WHERE owner_email = ? AND target_host = ? AND source = ? AND
          period_to >= ? AND period_from <= ?`
      )
      .bind(...scope, from, to)
      .all();
    const spans = /** @type {PeriodRow[]} */ (touching.results || []);
    const remember = (/** @type {string} */ where, /** @type {string[]} */ ...args) =>
      db
        .prepare(
          `INSERT INTO gsc_ai_cleared (owner_email, target_host, source, day, cleared_at) SELECT owner_email,
            target_host, source, day, ? FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = ? AND
            ${where} ON CONFLICT(owner_email, target_host, source, day) DO UPDATE SET cleared_at = excluded.cleared_at`
        )
        .bind(now, ...scope, ...args);
    const statements = spans.flatMap((span) => [
      remember(
        "day >= ? AND day <= ? AND estimated = 1 AND hours IS NULL AND origin IS NULL",
        span.period_from,
        span.period_to
      ),
      db
        .prepare(
          `DELETE FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = ? AND day >= ? AND day <= ?
            AND estimated = 1 AND hours IS NULL AND origin IS NULL`
        )
        .bind(...scope, span.period_from, span.period_to),
      db
        .prepare(
          "DELETE FROM gsc_ai_periods WHERE owner_email = ? AND target_host = ? AND source = ? AND period_from = ? AND period_to = ?"
        )
        .bind(...scope, span.period_from, span.period_to)
    ]);
    const affected = await db
      .prepare(
        `SELECT DISTINCT day FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = ? AND
          origin IS NULL AND ((day >= ? AND day <= ?)${spans.map(() => " OR (day >= ? AND day <= ? AND estimated = 1 AND hours IS NULL)").join("")})`
      )
      .bind(...scope, from, to, ...spans.flatMap((span) => [span.period_from, span.period_to]))
      .all();
    const gone = new Set((affected.results || []).map((row) => row.day));
    periods += spans.length;
    statements.push(
      remember("day >= ? AND day <= ? AND origin IS NULL", from, to),
      db
        .prepare(
          `DELETE FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = ? AND day >= ? AND day <= ?
            AND origin IS NULL`
        )
        .bind(...scope, from, to)
    );
    if (!range.from && !range.to)
      statements.push(
        db.prepare("DELETE FROM gsc_ai_imports WHERE owner_email = ? AND target_host = ? AND source = ?").bind(...scope)
      );
    for (let start = 0; start < statements.length; start += 50) await db.batch(statements.slice(start, start + 50));
    if (spans.length && (range.from || range.to)) {
      const edges = spans.flatMap((span) => [span.period_from, span.period_to]).sort();
      await saveAiSearchImport(env, ownerEmail, host, source, {}, now, [
        edges[0],
        /** @type {string} */ (edges.at(-1))
      ]);
      const back = await db
        .prepare(
          `SELECT day FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = ? AND day >= ? AND day <= ?
            AND origin IS NULL`
        )
        .bind(...scope, edges[0], edges.at(-1))
        .all();
      for (const row of back.results || []) gone.delete(row.day);
    }
    days += gone.size;
  }
  return { days, periods };
}

const clearImports = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const params = new URL(request.url).searchParams;
  const source = params.get("source") || "";
  if (source && !AI_SEARCH_SOURCES.includes(source))
    return jsonNoStore({ error: "source must be google or bing." }, 400);
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const bad = (/** @type {string} */ value) =>
    value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).getUTCDate() !== +value.slice(8));
  if (bad(from) || bad(to) || (from && to && from > to))
    return jsonNoStore({ error: "from and to must be dates written YYYY-MM-DD, with from on or before to." }, 400);
  const cleared = await clearAiSearchImports(env, owned.ownerEmail, owned.host, { source, from, to });
  return jsonNoStore({ ok: true, site: owned.host, source: source || "all", cleared });
};

export const getAiSearchPerformance = getHistory(false);
export const deleteAiSearchPerformance = clearImports(false);
export const apiDeleteAiSearchPerformance = clearImports(true);
export const postAiSearchPerformance = importExport(false);
export const apiGetAiSearchPerformance = getHistory(true);
export const apiPostAiSearchPerformance = importExport(true);
