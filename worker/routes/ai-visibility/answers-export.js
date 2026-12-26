import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";
import { tableCsv } from "../../../shared/table-csv.js";
import { siteFromRow } from "../../lib/ai-visibility.js";
import { parseJson } from "../../lib/text.js";
import { siteAccess } from "./common.js";

const ANSWER_EXPORT_DAYS = 90;

const ANSWER_EXPORT_ROWS = 5000;

const ANSWER_EXPORT_HEAD = [
  "Date",
  "Engine",
  "Model",
  "Question",
  "Ask",
  "Persona",
  "Place",
  "Result",
  "Your position",
  "Rivals named",
  "Links cited",
  "Answer excerpt"
];

/** @typedef {{ created_at?: string, provider: string, model?: string | null, prompt?: string | null, repeat_index?: number | null, persona?: string | null, place?: string | null, error?: string | null, mentioned?: number | boolean | null, cited?: number | boolean | null, position?: number | null, competitors_json?: string | null, citations_json?: string | null, answer_excerpt?: string | null }} AnswerRow An ai_visibility_samples row, as the export reads it */

/** @param {AnswerRow} row */
function answerResult(row) {
  if (row.error) return "Not checked";
  if (row.mentioned && row.cited) return "Named and linked";
  if (row.mentioned) return "Named";
  return "Not named";
}

/** @description One dated row per AI answer, so a client can check every claim in a report against the answer behind it.
 * @param {AnswerRow} row */
export function answerExportRow(row) {
  const rivals = parseJson(row.competitors_json, [])
    .filter((/** @type {{ name?: string, mentioned?: boolean } | null} */ rival) => rival?.mentioned)
    .map((/** @type {{ name?: string }} */ rival) => rival.name);
  const links = parseJson(row.citations_json, [])
    .map((/** @type {string | { url?: string } | null} */ citation) =>
      typeof citation === "string" ? citation : citation?.url
    )
    .filter(Boolean);
  return [
    String(row.created_at || "").slice(0, 10),
    PROVIDER_LABELS[/** @type {keyof typeof PROVIDER_LABELS} */ (row.provider)] || row.provider,
    row.model || "",
    row.prompt || "",
    Number(row.repeat_index || 0) + 1,
    row.persona || "",
    row.place || "",
    answerResult(row),
    row.error ? "" : (row.position ?? ""),
    rivals,
    links,
    row.answer_excerpt || ""
  ];
}

/** @param {Request} request @param {Env} env */
export async function getAiVisibilityAnswersCsv(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const since = new Date(Date.now() - ANSWER_EXPORT_DAYS * 86_400_000).toISOString();
  /** @type {D1Result<AnswerRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, model, prompt, answer_excerpt, citations_json, mentioned, cited, position, competitors_json, error,
      created_at, repeat_index, persona, place FROM ai_visibility_samples WHERE site_id = ? AND created_at >= ?
      ORDER BY created_at DESC, item_index LIMIT ?`
  )
    .bind(row.id, since, ANSWER_EXPORT_ROWS)
    .all();
  const site = siteFromRow(row);
  const body = tableCsv([ANSWER_EXPORT_HEAD, ...(rows.results || []).map(answerExportRow)]);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="ai-answers-${site.host.replace(/[^a-z0-9.-]/gi, "")}-${day}.csv"`,
      "cache-control": "no-store"
    }
  });
}
