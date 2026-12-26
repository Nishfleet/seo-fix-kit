import { compareBacklinkImports, compareKeywordImports } from "../../shared/import-history.js";
import { hostname } from "../../shared/url.js";

/** @typedef {{ owner_email?: string, target_url?: string, created_at?: string }} ImportJob */

const SLACK_MS = 5 * 60_000;
const ROW_LIMIT = 5000;

/** @typedef {{ id: string, imported_at: string, edges_json?: string | null }} ImportBatch A backlink_import_batches or keyword_import_batches row */
/** @typedef {{ backlinks?: ReturnType<typeof compareBacklinkImports>, keywords?: ReturnType<typeof compareKeywordImports> }} ImportComparisons */

/** @param {Env} env @param {string} table @param {string} ownerEmail @param {string} host @param {string} before @param {string} [columns] @returns {Promise<ImportBatch[] | null>} */
async function lastTwoBatches(env, table, ownerEmail, host, before, columns = "id, imported_at") {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT ${columns} FROM ${table} WHERE owner_email = ? AND target_host = ? AND imported_at <= ?
      ORDER BY imported_at DESC LIMIT 2`
  )
    .bind(ownerEmail, host, before)
    .all();
  return results.length === 2 ? /** @type {ImportBatch[]} */ (results) : null;
}

/** @param {Env} env @param {string} sql @param {string} batchId @returns {Promise<Record<string, unknown>[]>} */
async function rows(env, sql, batchId) {
  const { results = [] } = await env.WAITLIST_DB.prepare(sql).bind(batchId, ROW_LIMIT).all();
  return results;
}

/** @description The source links one import held. A newer import re-points a repeated link (same source, target and
 * anchor text) at its own batch, so the edge table loses what an earlier import contained. Batches saved since
 * migration 0287 keep the list in edges_json; older batches read the edge table.
 * @param {Env} env @param {ImportBatch} batch */
async function batchEdges(env, batch) {
  const saved = savedEdges(batch.edges_json);
  if (saved) return saved;
  return rows(env, `SELECT source_url, source_host FROM backlink_edges WHERE import_batch_id = ? LIMIT ?`, batch.id);
}

/** @param {string | null | undefined} text @returns {Record<string, unknown>[] | null} */
function savedEdges(text) {
  try {
    const list = JSON.parse(text || "null");
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

/** @param {Env} env @param {{ owner_email?: string | null, target_url?: string | null, created_at?: string | null } | null | undefined} job @param {{ backlinks?: boolean, keywords?: boolean }} [wanted] */
export async function importHistoryForAudit(env, job, { backlinks = false, keywords = false } = {}) {
  const ownerEmail = String(job?.owner_email || "");
  const host = hostname(job?.target_url || undefined);
  if (!env?.WAITLIST_DB || !ownerEmail || !host || (!backlinks && !keywords)) return null;
  const before = new Date((Date.parse(job?.created_at || "") || Date.now()) + SLACK_MS).toISOString();
  try {
    /** @type {{ status: string } & ImportComparisons} */
    const history = { status: "ready" };
    if (backlinks) {
      const batches = await lastTwoBatches(
        env,
        "backlink_import_batches",
        ownerEmail,
        host,
        before,
        "id, imported_at, edges_json"
      );
      if (batches) {
        const [current, previous] = await Promise.all(batches.map((batch) => batchEdges(env, batch)));
        const compared = compareBacklinkImports(previous, current, batches[1].imported_at);
        if (compared) history.backlinks = compared;
      }
    }
    if (keywords) {
      const batches = await lastTwoBatches(env, "keyword_import_batches", ownerEmail, host, before);
      if (batches) {
        const sql = `SELECT query, normalized_query, clicks, position FROM keyword_rank_observations WHERE import_batch_id = ? LIMIT ?`;
        const [current, previous] = await Promise.all(
          batches.map((batch) => rows(env, sql, /** @type {string} */ (batch.id)))
        );
        const compared = compareKeywordImports(previous, current, /** @type {string} */ (batches[1].imported_at));
        if (compared) history.keywords = compared;
      }
    }
    return history.backlinks || history.keywords ? history : null;
  } catch (error) {
    console.error("Import history could not be read", error);
    return null;
  }
}
