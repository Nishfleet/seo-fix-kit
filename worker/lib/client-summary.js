import { cleanSummary } from "../../shared/agency-kit.js";
import { parseJson } from "./text.js";

export const SUMMARY_ITEMS = 6;

/** @param {Env} env
 * @param {string} reportId */
export async function publishedClientSummary(env, reportId, language = "") {
  if (!reportId) return null;
  const found = await env.WAITLIST_DB.prepare(
    `SELECT result_json, note FROM report_client_summaries WHERE report_id = ? AND status = 'ready'
      AND published_at IS NOT NULL ORDER BY language = ? DESC, updated_at DESC LIMIT 1`
  )
    .bind(reportId, language)
    .first()
    .catch(() => null);
  const row = /** @type {{ result_json: string, note: string | null } | null} the columns selected above */ (
    /** @type {unknown} */ (found)
  );
  const summary = row ? cleanSummary(parseJson(row.result_json, null), { maxItems: SUMMARY_ITEMS }) : null;
  return summary ? { ...summary, note: row?.note || "" } : null;
}
