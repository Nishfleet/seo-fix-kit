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

/** @param {object} env the Worker env
 * @param {string} ownerEmail the owner
 * @param {string} host the site
 * @param {string} source google or bing
 * @param {object} analysis the read export
 * @param {string} [now] the import time
 * @returns {Promise<{ days: number, kept: number }>} days written, and days left as they were because they already
 *   held exact numbers (an estimate never replaces them) or any numbers (part of a day never replaces a stored day)
 */
export async function saveAiSearchImport(env, ownerEmail, host, source, analysis, now = new Date().toISOString()) {
  const db = env.WAITLIST_DB;
  const byDay = new Map();
  for (const row of analysis.daily || []) {
    const day = isoDay(row.day);
    if (!day) continue;
    const entry = byDay.get(day) || { day, impressions: 0, clicks: 0, citations: 0, estimated: false, partial: false };
    for (const field of ["impressions", "clicks", "citations"]) entry[field] += Number(row[field]) || 0;
    entry.estimated ||= Boolean(row.estimated);
    entry.partial ||= Boolean(row.partial);
    byDay.set(day, entry);
  }
  const incoming = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  const stored = new Map();
  if (incoming.some((row) => row.estimated || row.partial)) {
    const found = await db
      .prepare(
        `SELECT day, estimated FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = ? AND day >= ?
          AND day <= ?`
      )
      .bind(ownerEmail, host, source, incoming[0].day, incoming.at(-1).day)
      .all();
    for (const row of found.results || []) stored.set(row.day, Number(row.estimated) === 1);
  }
  const days = incoming.filter((row) =>
    row.partial ? !stored.has(row.day) : row.estimated ? stored.get(row.day) !== false : true
  );
  const statements = days.map((row) =>
    db
      .prepare(
        `INSERT INTO gsc_ai_history (owner_email, target_host, source, day, impressions, clicks, citations, estimated,
          imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host, source, day) ${
            row.partial
              ? "DO NOTHING"
              : `DO UPDATE SET impressions = excluded.impressions, clicks = excluded.clicks, citations =
          excluded.citations, estimated = excluded.estimated, imported_at = excluded.imported_at WHERE excluded.estimated =
          0 OR gsc_ai_history.estimated = 1`
          }`
      )
      .bind(
        ownerEmail,
        host,
        source,
        row.day,
        Math.round(Number(row.impressions) || 0),
        Math.round(Number(row.clicks) || 0),
        Math.round(Number(row.citations) || 0),
        row.estimated || row.partial ? 1 : 0,
        now
      )
  );
  const summary = { ...analysis };
  delete summary.daily;
  const kept = incoming.length - days.length;
  statements.push(
    db
      .prepare(
        `INSERT INTO gsc_ai_imports (owner_email, target_host, source, imported_at, summary_json) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(owner_email, target_host, source) DO UPDATE SET imported_at = excluded.imported_at, summary_json =
          excluded.summary_json`
      )
      .bind(ownerEmail, host, source, now, JSON.stringify({ ...summary, days: days.length, ...(kept ? { kept } : {}) }))
  );
  for (let start = 0; start < statements.length; start += 50) await db.batch(statements.slice(start, start + 50));
  return { days: days.length, kept };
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
      `SELECT source, day, impressions, clicks, citations, estimated FROM gsc_ai_history WHERE owner_email = ? AND
        target_host = ? ORDER BY day DESC LIMIT ?`
    )
      .bind(ownerEmail, host, HISTORY_DAYS_LIMIT)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT source, imported_at, summary_json FROM gsc_ai_imports WHERE owner_email = ? AND target_host = ?`
    )
      .bind(ownerEmail, host)
      .all()
  ]);
  const rows = (days.results || []).reverse();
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
          daily: own.slice(-120).map(({ day, impressions, clicks, citations, estimated }) => ({
            day,
            impressions,
            clicks,
            citations,
            ...(Number(estimated) === 1 ? { estimated: true } : {})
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
