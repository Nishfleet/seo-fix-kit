import { fieldLabel } from "../../../shared/fix-apply/ops.js";
import { newerChangeCovering, stillToUndo } from "../../../shared/fix-apply/undo-order.js";
import { parseJson } from "../../lib/text.js";

/** @typedef {import("../../../shared/fix-apply/types").FixChange} FixChange */

/** @param {Pick<import("./apply.js").ApplicationRow, "status" | "changes_json" | "result_json">} row */
const asRecord = (row) => ({
  status: row.status,
  changes: /** @type {FixChange[]} */ (parseJson(row.changes_json, [])),
  result: parseJson(row.result_json, null)
});

/** @param {Parameters<typeof asRecord>[0]} row
 * @returns {FixChange[]} what undoing this stored change still has to put back */
export const changesToUndo = (row) => stillToUndo(asRecord(row));

/** @description Every path that undoes asks this first, and writes nothing when it answers.
 * @param {Env} env
 * @param {string} applicationId the change about to be undone
 * @param {FixChange[]} changes
 * @returns {Promise<string>} why it can't be undone yet, or "" */
export async function undoBlockedByNewer(env, applicationId, changes) {
  /** @type {D1Result<import("./apply.js").ApplicationRow & { same_report: number }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT newer.*, newer.report_id = mine.report_id AS same_report FROM fix_applications newer
      JOIN fix_applications mine ON mine.id = ? AND newer.owner_email = mine.owner_email
      AND newer.connection_id = mine.connection_id AND (newer.created_at, newer.rowid) > (mine.created_at, mine.rowid)
      WHERE newer.status IN ('applying', 'applied', 'partially_applied', 'partially_rolled_back')
      ORDER BY newer.created_at DESC, newer.rowid DESC`
  )
    .bind(applicationId)
    .all();
  const found = newerChangeCovering(
    changes,
    rows.results.map((row) => ({ row, ...asRecord(row) }))
  );
  if (!found) return "";
  const { row } = found.record;
  const date = new Date(row.applied_at || row.created_at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  });
  const elsewhere = row.same_report ? "" : " It is listed on another report for this site.";
  return `A newer change from ${date} also set the ${fieldLabel(found.change.key)} on ${new URL(found.change.pageUrl).pathname}. Undo that one first, then undo this one.${elsewhere}`;
}

/** @description What an undo stores on its change. The fields it failed to put back are what newerChangeCovering
 * reads as still in place.
 * @param {import("../../../shared/fix-apply/types").RollbackResult} result */
export const undoRecord = (result) => ({
  restored: result.restored.length,
  alreadyRestored: result.alreadyRestored.length,
  changedSince: result.changedSince.map(({ pageUrl, key, current }) => ({ pageUrl, key, current })),
  failed: result.failed.map(({ pageUrl, key, error }) => ({ pageUrl, key, error })),
  ...(result.stillLive && {
    stillLive: result.stillLive.map(({ pageUrl, key, reason }) => ({ pageUrl, key, reason }))
  }),
  ...(result.publishHeld && { publishHeld: result.publishHeld })
});
