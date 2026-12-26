import { SCORE_HISTORY_DAYS, deleteReportRowsWithBlobs, reconcileReportRetention } from "./report-data.js";
import { AUDIT_KEEP_DAYS } from "./audit-log.js";
import { isoSecondsFromNow } from "./text.js";
import { CRAWLER_HITS_KEEP_DAYS, RUM_KEEP_DAYS } from "../../shared/real-visitors.js";
import { CLARITY_KEEP_DAYS } from "../../shared/clarity.js";
import { OUTCOME_KEEP_DAYS } from "./tool-outcomes.js";
import { SEND_LOG_KEEP_DAYS } from "./email-guard.js";

/** @param {Env} env
 * @param {D1PreparedStatement[]} [statements] */
async function runD1BatchChunks(env, statements = [], chunkSize = 100) {
  for (let index = 0; index < statements.length; index += chunkSize) {
    const chunk = statements.slice(index, index + chunkSize);
    if (chunk.length) await env.WAITLIST_DB.batch(chunk);
  }
}

/** @param {Env} env
 * @param {string} table
 * @param {unknown[]} [bindings] */
async function countRows(env, table, where = "", bindings = []) {
  const sql = `SELECT COUNT(*) AS count FROM ${table}${where ? ` WHERE ${where}` : ""}`;
  const statement = env.WAITLIST_DB.prepare(sql);
  const row = bindings.length ? await statement.bind(...bindings).first() : await statement.first();
  return Number(row?.count || 0);
}

/** @param {Env} env */
async function cleanupExpiredRows(env) {
  await reconcileReportRetention(env);
  const now = new Date().toISOString();
  const expiredReports = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json FROM audit_reports WHERE expires_at IS NOT NULL AND expires_at < ? AND id NOT IN ( SELECT
      report_id FROM fix_requests WHERE report_id IS NOT NULL AND report_id != '' AND status IN ('paid',
      'in_progress', 'delivered', 'refunded', 'refund_failed', 'disputed') UNION SELECT final_report_id FROM
      fix_requests WHERE final_report_id IS NOT NULL AND final_report_id != '' AND status IN ('paid', 'in_progress',
      'delivered', 'refunded', 'refund_failed', 'disputed') ) LIMIT 200`
  )
    .bind(now)
    .all();
  await deleteReportRowsWithBlobs(env, expiredReports.results);
  const day = 24 * 60 * 60;
  /** @type {Array<[string, string, string[]]>} */
  const deletes = /** @type {Array<[string, string, string[]]>} */ ([
    [
      "audit_jobs",
      `expires_at IS NOT NULL AND expires_at < ? AND NOT EXISTS ( SELECT 1 FROM fix_requests WHERE status IN ('paid',
        'in_progress', 'delivered', 'refunded', 'refund_failed', 'disputed') AND (report_id = audit_jobs.report_id OR
        final_report_id = audit_jobs.report_id) )`,
      [now]
    ],
    ["access_tokens", "expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)", [now, isoSecondsFromNow(-day)]],
    ["beta_sessions", "expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)", [now, isoSecondsFromNow(-day)]],
    ["passkey_challenges", "expires_at < ?", [now]],
    ["admin_sessions", "expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)", [now, isoSecondsFromNow(-day)]],
    ["workspace_audit_log", "created_at < ?", [isoSecondsFromNow(-AUDIT_KEEP_DAYS * day)]],
    ["sso_states", "expires_at < ?", [now]],
    ["email_change_codes", "created_at < ?", [isoSecondsFromNow(-7 * day)]],
    ["audit_usage", "updated_at < ?", [isoSecondsFromNow(-7 * day)]],
    ["rank_tasks", "status != 'posted' AND posted_at < ?", [isoSecondsFromNow(-14 * day)]],
    ["support_answer_views", "created_at < ?", [isoSecondsFromNow(-180 * day)]],
    ["ai_call_log", "at < ?", [isoSecondsFromNow(-90 * day)]],
    ["agent_desk_questions", "created_at < ?", [isoSecondsFromNow(-120 * day)]],
    ["crawler_hits", "day < ?", [isoSecondsFromNow(-CRAWLER_HITS_KEEP_DAYS * day).slice(0, 10)]],
    ...["rum_days", "rum_buckets", "rum_pages", "rum_ai_visits", "rum_missing"].map((table) => [
      table,
      "day < ?",
      [isoSecondsFromNow(-RUM_KEEP_DAYS * day).slice(0, 10)]
    ]),
    ["score_history", "created_at < ?", [isoSecondsFromNow(-SCORE_HISTORY_DAYS * day)]],
    ["dodo_webhook_rejections", "last_at < ?", [isoSecondsFromNow(-90 * day)]],
    ["payment_reconcile_checks", "checked_at < ?", [isoSecondsFromNow(-180 * day)]],
    ["google_token_outcomes", "day < ?", [isoSecondsFromNow(-90 * day).slice(0, 10)]],
    ["widget_leads", "created_at < ?", [isoSecondsFromNow(-SCORE_HISTORY_DAYS * day)]],
    ["server_errors", "created_at < ?", [isoSecondsFromNow(-7 * day)]],
    ["email_sends", "created_at < ?", [isoSecondsFromNow(-SEND_LOG_KEEP_DAYS * day)]],
    [
      "api_webhook_events",
      "status IN ('delivered', 'failed') AND created_at < ?",
      [isoSecondsFromNow(-WEBHOOK_EVENT_KEEP_DAYS * day)]
    ],
    [
      "api_webhook_events",
      "created_at < ? AND webhook_id NOT IN (SELECT id FROM api_webhooks WHERE status = 'active' AND revoked_at IS NULL)",
      [isoSecondsFromNow(-day)]
    ],
    ["search_term_pool", "updated_at < ?", [isoSecondsFromNow(-90 * day)]],
    ["keyword_facts", "updated_at < ?", [isoSecondsFromNow(-365 * day)]],
    ["api_latency", "hour < ?", [isoSecondsFromNow(-35 * day).slice(0, 13)]],
    ["tool_outcomes", "bucket < ?", [isoSecondsFromNow(-OUTCOME_KEEP_DAYS * day).slice(0, 16)]],
    ["callrail_daily_calls", "day < ?", [isoSecondsFromNow(-CALLRAIL_KEEP_DAYS * day).slice(0, 10)]],
    ...["clarity_pages", "clarity_channels"].map((table) => [
      table,
      "day < ?",
      [isoSecondsFromNow(-CLARITY_KEEP_DAYS * day).slice(0, 10)]
    ])
  ]);
  const failures = [];
  try {
    await env.WAITLIST_DB.prepare(
      `UPDATE outreach_messages SET body = '', to_email = '' WHERE status != 'scheduled' AND body != '' AND
        COALESCE(sent_at, send_at) < ?`
    )
      .bind(isoSecondsFromNow(-OUTREACH_KEEP_DAYS * day))
      .run();
  } catch (error) {
    console.error("Cleanup of outreach_messages failed", error);
    failures.push("outreach_messages");
  }
  for (const [table, where, bindings] of deletes) {
    try {
      await deleteInBatches(env, table, where, bindings);
    } catch (error) {
      console.error(`Cleanup of ${table} failed`, error);
      failures.push(table);
    }
  }
  if (failures.length) throw new Error(`Cleanup failed for: ${failures.join(", ")}`);
}

const CLEANUP_BATCH_ROWS = 2000;
const CALLRAIL_KEEP_DAYS = 800;
const OUTREACH_KEEP_DAYS = 365;
const WEBHOOK_EVENT_KEEP_DAYS = 30;
const CLEANUP_BATCHES_PER_TABLE = 5;

/** @param {Env} env
 * @param {string} table
 * @param {string} where
 * @param {unknown[]} bindings */
async function deleteInBatches(
  env,
  table,
  where,
  bindings,
  { batchRows = CLEANUP_BATCH_ROWS, maxBatches = CLEANUP_BATCHES_PER_TABLE } = {}
) {
  let deleted = 0;
  for (let round = 0; round < maxBatches; round += 1) {
    const result = await env.WAITLIST_DB.prepare(
      `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${where} LIMIT ${Number(batchRows)})`
    )
      .bind(...bindings)
      .run();
    const changes = Number(result?.meta?.changes || 0);
    deleted += changes;
    if (changes < batchRows) break;
  }
  return deleted;
}

export { cleanupExpiredRows, countRows, deleteInBatches, runD1BatchChunks };
