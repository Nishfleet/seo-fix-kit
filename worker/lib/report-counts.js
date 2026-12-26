import { countToFix } from "../../shared/fix-patterns.js";
import { fixNextList } from "../../shared/fix-order.js";
import { reportJsonForRow } from "./report-data.js";
import { parseJson } from "./text.js";

const BATCH = 100;

/** @typedef {{ id: string, summary_json: string | null, report_json: string, previous_id: string | null, previous_json: string | null }} DueRow */

/** @description The saved report, or null when its data is gone for good. A read that can be retried throws.
 * @param {Env} env @param {string} id @param {string} reportJson */
async function savedReport(env, id, reportJson) {
  try {
    return parseJson(await reportJsonForRow(env, { id, report_json: reportJson }), null);
  } catch (error) {
    if (/** @type {{ code?: string }} */ (error).code === "REPORT_DATA_UNAVAILABLE") return null;
    throw error;
  }
}

/** @param {Record<string, any> | null | undefined} home @param {any} report @param {any} previous
 * @returns the saved digest with its missing counts filled in; a count it already had is kept. */
function countedHome(home, report, previous) {
  const saved = Number(home?.toFix ?? NaN);
  return {
    ...home,
    toFix: Number.isFinite(saved) ? saved : countToFix(report),
    toFixBefore: home?.toFixBefore ?? (previous ? countToFix(previous) : null),
    fixNext: fixNextList(report, Infinity),
    fixNextComplete: true
  };
}

/** @description Stores the problem counts on reports the migration marked as saved without them, newest first, so a
 * page load never computes or changes them. A report whose data is gone or can't be counted is unmarked and
 * keeps no count, so it never holds up the rest; one that couldn't be read just now is tried again.
 * @param {Env} env @param {{ limit?: number, stopAt?: number }} [options]
 * @returns {Promise<{ processed: number, failed: number }>} */
export async function backfillReportCounts(env, { limit = BATCH, stopAt = Infinity } = {}) {
  /** @type {D1Result<DueRow>} */
  const due = await env.WAITLIST_DB.prepare(
    `SELECT r.id, r.summary_json, r.report_json, p.id AS previous_id, p.report_json AS previous_json FROM
      audit_reports r LEFT JOIN audit_reports p ON p.id = ( SELECT id FROM audit_reports WHERE owner_email =
      r.owner_email AND url = r.url AND served_error IS NULL AND created_at < r.created_at ORDER BY created_at DESC
      LIMIT 1 ) WHERE r.counts_due = 1 ORDER BY r.created_at DESC LIMIT ?`
  )
    .bind(limit)
    .all();
  let processed = 0;
  let failed = 0;
  for (const row of due.results) {
    if (Date.now() >= stopAt) break;
    processed += 1;
    try {
      const report = await savedReport(env, row.id, row.report_json);
      const previous =
        row.previous_id && row.previous_json ? await savedReport(env, row.previous_id, row.previous_json) : null;
      const summary = parseJson(row.summary_json, {});
      try {
        if (report) summary.home = countedHome(summary.home, report, previous);
      } catch (error) {
        console.error(`Report ${row.id} can't be counted`, error);
        failed += 1;
      }
      await env.WAITLIST_DB.prepare("UPDATE audit_reports SET summary_json = ?, counts_due = 0 WHERE id = ?")
        .bind(JSON.stringify(summary), row.id)
        .run();
    } catch (error) {
      console.error(`Problem counts not stored for report ${row.id}`, error);
      failed += 1;
    }
  }
  return { processed, failed };
}
