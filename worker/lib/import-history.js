import { compareBacklinkImports, compareKeywordImports } from "../../shared/import-history.js";
import { hostname } from "../../shared/url.js";

const SLACK_MS = 5 * 60_000;
const ROW_LIMIT = 5000;

async function lastTwoBatches(env, table, ownerEmail, host, before) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, imported_at FROM ${table} WHERE owner_email = ? AND target_host = ? AND imported_at <= ?
      ORDER BY imported_at DESC LIMIT 2`
  )
    .bind(ownerEmail, host, before)
    .all();
  return results.length === 2 ? results : null;
}

async function rows(env, sql, batchId) {
  const { results = [] } = await env.WAITLIST_DB.prepare(sql).bind(batchId, ROW_LIMIT).all();
  return results;
}

export async function importHistoryForAudit(env, job, { backlinks = false, keywords = false } = {}) {
  const ownerEmail = String(job?.owner_email || "");
  const host = hostname(job?.target_url);
  if (!env?.WAITLIST_DB || !ownerEmail || !host || (!backlinks && !keywords)) return null;
  const before = new Date((Date.parse(job.created_at) || Date.now()) + SLACK_MS).toISOString();
  try {
    const history = { status: "ready" };
    if (backlinks) {
      const batches = await lastTwoBatches(env, "backlink_import_batches", ownerEmail, host, before);
      if (batches) {
        const sql = `SELECT source_url, source_host FROM backlink_edges WHERE import_batch_id = ? LIMIT ?`;
        const [current, previous] = await Promise.all(batches.map((batch) => rows(env, sql, batch.id)));
        const compared = compareBacklinkImports(previous, current, batches[1].imported_at);
        if (compared) history.backlinks = compared;
      }
    }
    if (keywords) {
      const batches = await lastTwoBatches(env, "keyword_import_batches", ownerEmail, host, before);
      if (batches) {
        const sql = `SELECT query, normalized_query, clicks, position FROM keyword_rank_observations WHERE import_batch_id = ? LIMIT ?`;
        const [current, previous] = await Promise.all(batches.map((batch) => rows(env, sql, batch.id)));
        const compared = compareKeywordImports(previous, current, batches[1].imported_at);
        if (compared) history.keywords = compared;
      }
    }
    return history.backlinks || history.keywords ? history : null;
  } catch (error) {
    console.error("Import history could not be read", error);
    return null;
  }
}
