import { clientAiVisibility } from "../../shared/ai-visibility-report.js";
import { siteFromRow } from "./ai-visibility.js";
import { parseJson } from "./text.js";

const RUNS = 12;

/** @param {string} host */
const bare = (host) =>
  String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");

/** @param {Env} env
 * @param {string} owner
 * @param {string} host */
export async function aiVisibilityForReport(env, owner, host, { runs: limit = RUNS } = {}) {
  const name = bare(host);
  if (!env.WAITLIST_DB || !owner || !name) return null;
  try {
    /** @type {import("./ai-visibility.js").VisibilitySiteRow | null} */
    const row = await env.WAITLIST_DB.prepare(
      `SELECT * FROM ai_visibility_sites WHERE owner_email = ? AND target_host IN (?, ?)
        ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(String(owner).toLowerCase(), name, `www.${name}`)
      .first();
    if (!row) return null;
    /** @type {D1Result<{ status: string, summary_json: string | null, started_at: string, finished_at: string | null }>} */
    const runs = await env.WAITLIST_DB.prepare(
      `SELECT status, summary_json, started_at, finished_at FROM ai_visibility_runs
        WHERE site_id = ? AND kind = 'full' AND status = 'done' ORDER BY started_at DESC LIMIT ?`
    )
      .bind(row.id, limit)
      .all();
    return clientAiVisibility(
      siteFromRow(row),
      runs.results.map((run) => ({
        status: run.status,
        startedAt: run.started_at,
        finishedAt: run.finished_at,
        summary: parseJson(run.summary_json, null)
      }))
    );
  } catch (error) {
    console.error("ai visibility report", error);
    return null;
  }
}

/** @param {Env} env
 * @param {string} owner */
export async function ownerAiVisibilityHosts(env, owner) {
  /** @type {D1Result<{ target_host: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT target_host FROM ai_visibility_sites WHERE owner_email = ? ORDER BY created_at ASC LIMIT 50`
  )
    .bind(String(owner).toLowerCase())
    .all();
  return rows.results.map((row) => row.target_host);
}
