import { siteKey } from "../../shared/chart-notes.js";
import {
  AI_SEARCH_SOURCES,
  MAX_AI_EXPORT_BYTES,
  aiSearchShare,
  analyzeGscAiPerformance,
  isoDay,
  monthlyTotals
} from "../../shared/ai-search-performance.js";
import { analyzeBingAiPerformance } from "../../shared/bing-ai-performance.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { DATA_CONNECTION_MESSAGE, hasAnyPaidPlan } from "../lib/paid-features.js";
import { parseJson } from "../lib/text.js";

const PATH = /^\/(api|v1)\/sites\/([^/]+)\/ai-search-performance$/;
const HISTORY_DAYS_LIMIT = 2000;
const TOO_BIG = "That export is over 5 MB. Export a shorter date range.";

async function access(request, env, api) {
  const status = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!status.ok) return { error: api ? apiAccessResponse(status) : betaAccessResponse(status) };
  const match = new URL(request.url).pathname.match(PATH);
  const host = siteKey(decodeURIComponent(match?.[2] || ""));
  if (!host) return { error: jsonNoStore({ error: "Use a site domain, like example.com." }, 400) };
  if (!(await hasAnyPaidPlan(env, status.ownerEmail, status))) {
    return { error: jsonNoStore({ error: DATA_CONNECTION_MESSAGE, code: "PLAN_REQUIRED" }, 402) };
  }
  return { ownerEmail: status.ownerEmail, host };
}

const FULL_DAY = 2 ** 24 - 1;
const DAY_MS = 86_400_000;
const nextDay = (day) => new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10);
const daysFrom = (from, to) => {
  const days = [];
  for (let day = from; day <= to && days.length < 800; day = nextDay(day)) days.push(day);
  return days;
};
const whole = (value) => Math.max(0, Math.round(Number(value) || 0));
const evenly = (value, parts) => {
  const base = Math.floor(value / parts);
  return Array.from({ length: parts }, (_, index) => base + (index < value - base * parts ? 1 : 0));
};

/** @param {object} env the Worker env
 * @param {string} ownerEmail the owner
 * @param {string} host the site
 * @param {string} source google or bing
 * @param {object} analysis the read export
 * @param {string} [now] the import time
 * @returns {Promise<{ days: number, kept: number }>} days written, and days of the export left as they were because
 *   they already held exact numbers. Exact days replace anything; days an exact Search Console export skips between its
 *   first and last day are stored as 0. A part-day from a 24-hour export adds only hours it doesn't hold yet, and
 *   becomes exact once all 24 are in. Weekly, monthly and ranged totals are kept in gsc_ai_periods, and their spread
 *   days are worked out again: the total less the exact days, part-days and finer periods inside it, spread evenly
 *   over the remaining days.
 */
export async function saveAiSearchImport(env, ownerEmail, host, source, analysis, now = new Date().toISOString()) {
  const db = env.WAITLIST_DB;
  const scope = [ownerEmail, host, source];
  const exact = new Map();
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
      for (const field of ["impressions", "clicks", "citations"]) entry[field] += whole(row[field]);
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
  const touched = [...exact.keys(), ...parts.keys(), ...incoming.flatMap((period) => [period.from, period.to])].sort();
  const statements = [];
  let written = 0;
  let kept = 0;
  if (touched.length) {
    const periods = new Map(incoming.map((period) => [`${period.from}|${period.to}`, period]));
    let first = touched[0];
    let last = touched.at(-1);
    for (let pass = 0; pass < 4; pass += 1) {
      const stored = await db
        .prepare(
          `SELECT period_from, period_to, impressions, clicks FROM gsc_ai_periods WHERE owner_email = ? AND target_host =
            ? AND source = ? AND period_to >= ? AND period_from <= ?`
        )
        .bind(...scope, first, last)
        .all();
      for (const row of stored.results || []) {
        const key = `${row.period_from}|${row.period_to}`;
        if (!periods.has(key))
          periods.set(key, {
            from: row.period_from,
            to: row.period_to,
            impressions: row.impressions,
            clicks: row.clicks
          });
      }
      const from = [first, ...[...periods.values()].map((period) => period.from)].sort()[0];
      const to = [last, ...[...periods.values()].map((period) => period.to)].sort().at(-1);
      if (from === first && to === last) break;
      [first, last] = [from, to];
    }
    const all = [...periods.values()];
    const rows = await db
      .prepare(
        `SELECT day, impressions, clicks, citations, estimated, hours FROM gsc_ai_history WHERE owner_email = ? AND
          target_host = ? AND source = ? AND day >= ? AND day <= ?`
      )
      .bind(...scope, first, last)
      .all();
    const state = new Map(
      (rows.results || []).map((row) => [
        row.day,
        {
          kind:
            Number(row.estimated) !== 1 ? "exact" : row.hours === null || row.hours === undefined ? "spread" : "part",
          impressions: whole(row.impressions),
          clicks: whole(row.clicks),
          citations: whole(row.citations),
          hours: Number(row.hours) || 0
        }
      ])
    );
    const changed = new Set();
    for (const [day, values] of exact) {
      state.set(day, { kind: "exact", ...values, hours: 0 });
      changed.add(day);
    }
    if (source === "google" && exact.size && !analysis.looksWeekly) {
      const listed = [...exact.keys()].sort();
      for (const day of daysFrom(listed[0], listed.at(-1)))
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
      const base =
        current?.kind === "part" ? current : { kind: "part", impressions: 0, clicks: 0, citations: 0, hours: 0 };
      const fresh = [...hours].filter(([hour]) => hour >= 0 && hour < 24 && !(base.hours & (1 << hour)));
      if (!fresh.length && current?.kind === "part") continue;
      const mask = fresh.reduce((bits, [hour]) => bits | (1 << hour), base.hours);
      state.set(day, {
        kind: mask === FULL_DAY ? "exact" : "part",
        impressions: base.impressions + fresh.reduce((total, [, [value]]) => total + value, 0),
        clicks: base.clicks + fresh.reduce((total, [, [, value]]) => total + value, 0),
        citations: base.citations,
        hours: mask === FULL_DAY ? 0 : mask
      });
      changed.add(day);
    }
    const spreads = new Map();
    const length = (period) => Date.parse(period.to) - Date.parse(period.from);
    for (const period of all.sort((a, b) => length(a) - length(b) || a.from.localeCompare(b.from))) {
      const days = daysFrom(period.from, period.to);
      const fixed = (day) => ["exact", "part"].includes(state.get(day)?.kind);
      const used = days.reduce(
        (total, day) => {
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
      if (row.kind === "spread" && !spreads.has(day) && all.some((period) => period.from <= day && day <= period.to)) {
        statements.push(
          db
            .prepare(
              `DELETE FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = ? AND day = ? AND
                estimated = 1 AND hours IS NULL`
            )
            .bind(...scope, day)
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
    const insert = (day, row) =>
      db
        .prepare(
          `INSERT INTO gsc_ai_history (owner_email, target_host, source, day, impressions, clicks, citations, estimated,
            hours, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host, source, day)
            DO UPDATE SET impressions = excluded.impressions, clicks = excluded.clicks, citations = excluded.citations,
            estimated = excluded.estimated, hours = excluded.hours, imported_at = excluded.imported_at${
              row.kind === "exact"
                ? ""
                : row.kind === "part"
                  ? " WHERE gsc_ai_history.estimated = 1"
                  : " WHERE gsc_ai_history.estimated = 1 AND gsc_ai_history.hours IS NULL"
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
          now
        );
    for (const day of changed) statements.push(insert(day, state.get(day)));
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
      (total, period) =>
        total +
        daysFrom(period.from, period.to).filter((day) => state.get(day)?.kind === "exact" && !exact.has(day)).length,
      0
    );
    written = changed.size;
  }
  const summary = { ...analysis };
  delete summary.daily;
  delete summary.periods;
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

async function searchConsoleDays(env, ownerEmail, host) {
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

export async function aiSearchHistory(env, ownerEmail, host) {
  const [days, imports] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT source, day, impressions, clicks, citations, estimated, hours FROM gsc_ai_history WHERE owner_email = ?
        AND target_host = ? ORDER BY day DESC LIMIT ?`
    )
      .bind(ownerEmail, host, HISTORY_DAYS_LIMIT)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT source, imported_at, summary_json FROM gsc_ai_imports WHERE owner_email = ? AND target_host = ?`
    )
      .bind(ownerEmail, host)
      .all()
  ]);
  const rows = (days.results || [])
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
          share: source === "google" ? aiSearchShare(own, searchDays) : null
        }
      ];
    })
  );
}

async function readBody(request) {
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

const getHistory = (api) => async (request, env) => {
  const owned = await access(request, env, api);
  if (owned.error?.status === 402 && !api) return jsonNoStore({ ok: true, locked: true, code: "PLAN_REQUIRED" });
  if (owned.error) return owned.error;
  return jsonNoStore({ ok: true, site: owned.host, ...(await aiSearchHistory(env, owned.ownerEmail, owned.host)) });
};

const importExport = (api) => async (request, env) => {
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

export const getAiSearchPerformance = getHistory(false);
export const postAiSearchPerformance = importExport(false);
export const apiGetAiSearchPerformance = getHistory(true);
export const apiPostAiSearchPerformance = importExport(true);
