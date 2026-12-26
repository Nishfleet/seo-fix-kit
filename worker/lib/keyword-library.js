import { POOL_MIN_SITES, poolableTerm, withClickValue } from "../../shared/keyword-library.js";
import { brandTokens, isBranded } from "../../shared/research-data.js";
import { sha256Hex } from "./security.js";

const DAY_MS = 86_400_000;
export const FACT_FRESH_DAYS = 30;
const LIBRARY_DAYS = 180;
const POOL_DAYS = 90;
const POOL_MAX_TERMS = 200;
const LIBRARY_ROWS = 100;

/** @typedef {{ keyword: string, monthly?: number | null, cpc?: number | null, competition?: number | string | null,
 *   difficulty?: number | null, intent?: string | null }} KeywordFactRow */

/** @param {number} now
 * @param {number} days */
const isoDaysAgo = (now, days) => new Date(now - days * DAY_MS).toISOString();
/** @param {string} phrase */
const likePattern = (phrase) =>
  `%${String(phrase)
    .toLowerCase()
    .replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** @param {Env} env
 * @param {string} market
 * @param {KeywordFactRow[]} rows */
export async function saveKeywordFacts(env, market, rows, now = Date.now()) {
  const db = env.WAITLIST_DB;
  const list = (rows || []).filter((/** @type {KeywordFactRow} */ row) => row?.keyword);
  if (!db || !market || !list.length) return 0;
  const updated = new Date(now).toISOString();
  const statements = list.map((/** @type {KeywordFactRow} */ row) =>
    db
      .prepare(
        `INSERT INTO keyword_facts (market, keyword, monthly, cpc, competition, difficulty, intent, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(market, keyword) DO UPDATE SET monthly = excluded.monthly,
          cpc = excluded.cpc, competition = excluded.competition, difficulty = excluded.difficulty,
          intent = excluded.intent, updated_at = excluded.updated_at`
      )
      .bind(
        market,
        row.keyword.toLowerCase(),
        row.monthly ?? null,
        row.cpc ?? null,
        row.competition ?? null,
        row.difficulty ?? null,
        row.intent ?? null,
        updated
      )
  );
  await db.batch(statements).catch((error) => console.error("Keyword library save failed", error));
  return list.length;
}

/** @param {KeywordFactRow} row */
const factRow = (row) => ({
  keyword: row.keyword,
  monthly: row.monthly,
  competition: row.competition,
  cpc: row.cpc,
  difficulty: row.difficulty,
  intent: row.intent
});

/** @param {Env} env
 * @param {string} market
 * @param {string[]} keywords */
export async function freshKeywordFacts(env, market, keywords, now = Date.now()) {
  const found = new Map();
  if (!env.WAITLIST_DB || !keywords.length) return found;
  const { results = [] } = await /** @type {Promise<{ results?: KeywordFactRow[] }>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT keyword, monthly, cpc, competition, difficulty, intent FROM keyword_facts WHERE market = ? AND
      updated_at >= ? AND keyword IN (SELECT value FROM json_each(?))`
    )
      .bind(
        market,
        isoDaysAgo(now, FACT_FRESH_DAYS),
        JSON.stringify(keywords.map((/** @type {string} */ k) => k.toLowerCase()))
      )
      .all()
      .catch(() => ({ results: [] }))
  );
  for (const row of results) found.set(row.keyword, withClickValue(factRow(row)));
  return found;
}

/** @param {Env} env
 * @param {string} market
 * @param {string} phrase */
export async function searchKeywordLibrary(env, market, phrase, now = Date.now()) {
  const db = env.WAITLIST_DB;
  const like = likePattern(phrase);
  const [facts, pooled] = await Promise.all([
    db
      .prepare(
        `SELECT keyword, monthly, cpc, competition, difficulty, intent FROM keyword_facts WHERE market = ? AND
          keyword LIKE ? ESCAPE '\\' AND updated_at >= ? ORDER BY monthly IS NULL, monthly DESC LIMIT ?`
      )
      .bind(market, like, isoDaysAgo(now, LIBRARY_DAYS), LIBRARY_ROWS)
      .all(),
    db
      .prepare(
        `SELECT keyword, COUNT(DISTINCT host_hash) AS sites, SUM(impressions) AS impressions, SUM(clicks) AS clicks
          FROM search_term_pool WHERE market = ? AND keyword LIKE ? ESCAPE '\\' AND updated_at >= ?
          GROUP BY keyword HAVING COUNT(DISTINCT host_hash) >= ? ORDER BY impressions DESC LIMIT ?`
      )
      .bind(market, like, isoDaysAgo(now, POOL_DAYS), POOL_MIN_SITES, LIBRARY_ROWS)
      .all()
  ]);
  const rows = new Map();
  for (const row of facts.results || [])
    rows.set(row.keyword, {
      ...withClickValue(factRow(/** @type {KeywordFactRow} */ (/** @type {unknown} */ (row)))),
      searchConsole: null
    });
  for (const row of pooled.results || []) {
    const searchConsole = { sites: row.sites, impressions: row.impressions, clicks: row.clicks };
    const known = rows.get(row.keyword);
    rows.set(
      row.keyword,
      known
        ? { ...known, searchConsole }
        : {
            keyword: row.keyword,
            monthly: null,
            competition: null,
            cpc: null,
            difficulty: null,
            intent: null,
            clickValue: null,
            searchConsole
          }
    );
  }
  return [...rows.values()]
    .sort(
      (a, b) =>
        (b.monthly ?? -1) - (a.monthly ?? -1) ||
        (b.searchConsole?.impressions ?? 0) - (a.searchConsole?.impressions ?? 0) ||
        a.keyword.localeCompare(b.keyword)
    )
    .slice(0, LIBRARY_ROWS);
}

/** @param {Env} env
 * @param {string} ownerEmail */
export async function shareSearchTermsOn(env, ownerEmail) {
  if (!ownerEmail || !env.WAITLIST_DB) return false;
  const row = await env.WAITLIST_DB.prepare(`SELECT share_search_terms FROM workspace_settings WHERE owner_email = ?`)
    .bind(ownerEmail)
    .first()
    .catch(() => null);
  return Number(row?.share_search_terms) === 1;
}

/** @param {Env} env
 * @param {{ ownerEmail: string, host: string, market: string, rows: Array<{ query?: unknown, impressions?: unknown, clicks?: unknown }>, now?: number }} input1 */
export async function poolSearchTerms(env, { ownerEmail, host, market, rows, now = Date.now() }) {
  const db = env.WAITLIST_DB;
  if (!db || !host || !market || !(await shareSearchTermsOn(env, ownerEmail))) return 0;
  const tokens = brandTokens(host);
  const totals = new Map();
  for (const row of rows || []) {
    const keyword = String(row?.query || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
    if (!poolableTerm(keyword, row) || isBranded(keyword, tokens)) continue;
    const entry = totals.get(keyword) || { impressions: 0, clicks: 0 };
    entry.impressions += Math.round(Number(row.impressions) || 0);
    entry.clicks += Math.round(Number(row.clicks) || 0);
    totals.set(keyword, entry);
  }
  const list = [...totals.entries()].sort((a, b) => b[1].impressions - a[1].impressions).slice(0, POOL_MAX_TERMS);
  if (!list.length) return 0;
  const [hostHash, ownerHash] = await Promise.all([sha256Hex(host.toLowerCase()), sha256Hex(ownerEmail)]);
  const updated = new Date(now).toISOString();
  await db
    .batch(
      list.map(([keyword, entry]) =>
        db
          .prepare(
            `INSERT INTO search_term_pool (market, keyword, host_hash, owner_hash, impressions, clicks, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(market, keyword, host_hash) DO UPDATE SET
              owner_hash = excluded.owner_hash, impressions = excluded.impressions, clicks = excluded.clicks,
              updated_at = excluded.updated_at`
          )
          .bind(market, keyword, hostHash, ownerHash, entry.impressions, entry.clicks, updated)
      )
    )
    .catch((error) => console.error("Search term pool save failed", error));
  return list.length;
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {boolean} on */
export async function setShareSearchTerms(env, ownerEmail, on) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO workspace_settings (owner_email, share_search_terms, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_email) DO UPDATE SET share_search_terms = excluded.share_search_terms,
      updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, on ? 1 : 0, now, now)
    .run();
  if (!on)
    await env.WAITLIST_DB.prepare(`DELETE FROM search_term_pool WHERE owner_hash = ?`)
      .bind(await sha256Hex(ownerEmail))
      .run();
  return on;
}
