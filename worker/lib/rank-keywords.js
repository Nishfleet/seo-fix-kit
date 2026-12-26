import { normalizeKeyword } from "../../shared/keyword-volume.js";

export const SAVED_KEYWORDS_MAX = 1000;

/** @typedef {{ keyword: string, source: string, addedAt: string }} SavedRankKeyword */

/** @param {unknown} values a list of keywords or query rows, or text with one keyword per line or comma @returns {string[]} */
export function cleanKeywordList(values) {
  const list = Array.isArray(values) ? values : String(values || "").split(/[\n,]+/);
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const out = [];
  for (const value of list) {
    const keyword = normalizeKeyword(typeof value === "object" && value ? (value.query ?? value.keyword) : value);
    if (!keyword || seen.has(keyword)) continue;
    seen.add(keyword);
    out.push(keyword);
  }
  return out;
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} domain @returns {Promise<SavedRankKeyword[]>} */
export async function savedRankKeywords(env, ownerEmail, domain) {
  if (!env?.WAITLIST_DB || !ownerEmail || !domain) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT keyword, source, added_at FROM rank_keywords WHERE owner_email = ? AND site_domain = ?
      ORDER BY added_at, rowid LIMIT ${SAVED_KEYWORDS_MAX}`
  )
    .bind(ownerEmail, domain)
    .all()
    .catch((/** @type {unknown} */ error) => {
      console.error("Saved keywords could not be read", error);
      return { results: [] };
    });
  return /** @type {{ keyword: string, source: string, added_at: string }[]} */ (rows.results || []).map((row) => ({
    keyword: row.keyword,
    source: row.source,
    addedAt: row.added_at
  }));
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} domain @param {unknown} values @param {string} [source] @param {number} [now] */
export async function addRankKeywords(env, ownerEmail, domain, values, source = "manual", now = Date.now()) {
  const keywords = cleanKeywordList(values);
  const db = env?.WAITLIST_DB;
  if (!db || !ownerEmail || !domain || !keywords.length) return 0;
  const existing = await savedRankKeywords(env, ownerEmail, domain);
  const known = new Set(existing.map((row) => row.keyword));
  const fresh = keywords.filter((keyword) => !known.has(keyword)).slice(0, SAVED_KEYWORDS_MAX - existing.length);
  if (!fresh.length) return 0;
  const stamp = new Date(now).toISOString();
  await db.batch(
    fresh.map((keyword) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO rank_keywords (owner_email, site_domain, keyword, source, added_at) VALUES (?, ?, ?, ?, ?)`
        )
        .bind(ownerEmail, domain, keyword, source, stamp)
    )
  );
  return fresh.length;
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} domain @param {unknown} values */
export async function removeRankKeywords(env, ownerEmail, domain, values) {
  const keywords = cleanKeywordList(values);
  const db = env?.WAITLIST_DB;
  if (!db || !ownerEmail || !domain || !keywords.length) return 0;
  await db.batch(
    keywords.map((keyword) =>
      db
        .prepare(`DELETE FROM rank_keywords WHERE owner_email = ? AND site_domain = ? AND keyword = ?`)
        .bind(ownerEmail, domain, keyword)
    )
  );
  return keywords.length;
}

/** @param {unknown[]} [saved] @param {unknown[]} [picked] @param {number} [cap] @returns {string[]} */
export function trackedKeywordOrder(saved = [], picked = [], cap = 0) {
  const limit = Math.max(0, Math.floor(Number(cap) || 0));
  /** @type {string[]} */
  const out = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const keyword of [...saved, ...picked]) {
    if (out.length >= limit) break;
    const key = normalizeKeyword(keyword);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}
