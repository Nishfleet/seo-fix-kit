import { AI_VISIBILITY_LIMITS, engineKey, promptCount, unknownEngines } from "../../../shared/ai-visibility.js";
import { configuredEngines } from "../../lib/ai-answer-engines.js";
import { aiVisibilityPlan } from "../../lib/ai-visibility.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json } from "../../lib/http.js";
import { ownerReportRow } from "../../lib/report-data.js";
import { isSafeUuid, parseJson } from "../../lib/text.js";

const PLAN_MESSAGE = "AI visibility tracking comes with the Pro and Agency Workspace plans.";

const RUN_NOW_COOLDOWN_HOURS = 24;

export const TREND_RUNS = 12;

export const DAILY_DAYS = 7;

export const DAY_MS = 86_400_000;

export const TOPIC_DAYS = 90;

/** @typedef {import("../../lib/report-data.js").ReportAccess & import("../../lib/team-sites.js").SiteScopedAccess} ReportAccess */
/** @typedef {import("../../lib/ai-visibility.js").VisibilitySiteRow} VisibilitySiteRow */
/** @typedef {{ id: string, status: string, total: number, cursor: number, summary_json: string | null, started_at: string, finished_at: string | null }} RunRow The ai_visibility_runs columns the run lists select */
/** @typedef {ReturnType<typeof runFromRow>} VisibilityRun */
/** @typedef {{ full: VisibilityRun[], daily: VisibilityRun[] }} SiteRuns */

const viaApi = (/** @type {Request} */ request) => new URL(request.url).pathname.startsWith("/v1/");

/** @param {Request} request
 * @param {Env} env
 * @returns {Promise<{ access: ReportAccess, response?: undefined } | { response: Response, access?: undefined }>} */
export async function signedIn(request, env) {
  if (viaApi(request)) {
    const access = await apiAccessStatus(request, env);
    if (!access.ok) return { response: apiAccessResponse(access) };
    return { access };
  }
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  return { access };
}

export const planLocked = () => json({ error: PLAN_MESSAGE, code: "PLAN_REQUIRED" }, 402);

/** @param {unknown} list */
export function promptLimitProblem(list, tracked = 0) {
  if (list === undefined) return null;
  const limit = AI_VISIBILITY_LIMITS.prompts;
  const requested = promptCount(list);
  if (requested <= limit) return null;
  const room = Math.max(0, limit - tracked);
  return json(
    {
      error: `A site can track up to ${limit} questions. This request has ${requested}, so ${requested - limit} would be left out. ${
        room ? `There is room for ${room} more.` : "Remove a question before adding another."
      }`,
      code: "PROMPT_LIMIT",
      field: "prompts",
      limit,
      requested,
      room
    },
    400
  );
}

/** @param {Request} request */
export function siteIdFrom(request) {
  const match = new URL(request.url).pathname.match(/^\/(?:api|v1)\/ai-visibility\/sites\/([^/]+)/);
  const id = match ? decodeURIComponent(match[1]) : "";
  return isSafeUuid(id) ? id : "";
}

export const NOT_TRACKED = "That site isn't tracked on this account.";

/** @param {Request} request @param {Env} env @param {{ needsPlan?: boolean }} [options] needsPlan false lets a
 * signed-in owner without a plan still reach the route, which delete uses so a lapsed customer can tidy up
 * @returns {Promise<{ access: ReportAccess, row: VisibilitySiteRow, response?: undefined } | { response: Response, access?: undefined, row?: undefined }>} the caller and the site named in the path, or
 * the response that refuses them: 401 signed out, 402 no plan, 404 not this account's site */
export async function siteAccess(request, env, { needsPlan = true } = {}) {
  const { access, response } = await signedIn(request, env);
  if (response) return { response };
  if (needsPlan && !(await aiVisibilityPlan(env, access)).included) return { response: planLocked() };
  const row = await ownedSite(env, access, siteIdFrom(request));
  if (!row) return { response: json({ error: NOT_TRACKED }, 404) };
  return { access, row };
}

/** @param {Env} env
 * @param {ReportAccess} access
 * @param {string} id
 * @returns {Promise<VisibilitySiteRow | null>} */
export async function ownedSite(env, access, id) {
  if (!id) return null;
  return env.WAITLIST_DB.prepare(`SELECT * FROM ai_visibility_sites WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, access.ownerEmail)
    .first();
}

/** @param {Env} env
 * @param {ReportAccess} access
 * @param {string} host */
async function latestReportRow(env, access, host) {
  return env.WAITLIST_DB.prepare(
    `SELECT id FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?) ORDER BY created_at DESC LIMIT 1`
  )
    .bind(access.ownerEmail, host, `www.${host}`)
    .first();
}

/** @param {Env} env
 * @param {ReportAccess} access
 * @param {string} host */
export async function latestReport(env, access, host) {
  const row = await latestReportRow(env, access, host);
  const full = row ? await ownerReportRow(env, row.id, access) : null;
  return full && row ? { ...(parseJson(full.report_json, null) || {}), id: row.id } : null;
}

const runFromRow = (/** @type {RunRow} */ row) => ({
  id: row.id,
  status: row.status,
  progress: { done: Math.min(row.cursor, row.total), total: row.total },
  startedAt: row.started_at,
  finishedAt: row.finished_at || null,
  summary: parseJson(row.summary_json, null)
});

/** @param {Env} env
 * @param {string} siteId
 * @param {number} limit */
export async function recentRuns(env, siteId, limit, kind = "full") {
  /** @type {D1Result<RunRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, status, total, cursor, summary_json, started_at, finished_at FROM ai_visibility_runs WHERE site_id = ?
      AND kind = ? ORDER BY started_at DESC LIMIT ?`
  )
    .bind(siteId, kind, limit)
    .all();
  return rows.results.map(runFromRow);
}

/** @param {Env} env @param {string[]} siteIds @returns {Promise<Map<string, SiteRuns>>} each
 * site's latest full and daily runs, newest first, read in one query for the whole site list */
export async function recentRunsBySite(env, siteIds) {
  /** @type {Map<string, SiteRuns>} */
  const bySite = new Map(siteIds.map((id) => [id, { full: [], daily: [] }]));
  if (!siteIds.length) return bySite;
  /** @type {D1Result<RunRow & { site_id: string, kind: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, site_id, kind, status, total, cursor, summary_json, started_at, finished_at FROM (SELECT *,
      ROW_NUMBER() OVER (PARTITION BY site_id, kind ORDER BY started_at DESC) AS place FROM ai_visibility_runs WHERE
      site_id IN (SELECT value FROM json_each(?)) AND kind IN ('full', 'daily')) WHERE (kind = 'full' AND place <= ?) OR
      (kind = 'daily' AND place <= ?) ORDER BY site_id, kind, started_at DESC`
  )
    .bind(JSON.stringify(siteIds), TREND_RUNS, DAILY_DAYS + 1)
    .all();
  for (const row of rows.results || [])
    bySite.get(row.site_id)?.[row.kind === "daily" ? "daily" : "full"].push(runFromRow(row));
  return bySite;
}

/** @param {{ startedAt: string } | null | undefined} run */
export const recentlyStarted = (run, now = Date.now()) =>
  !!run && now - Date.parse(run.startedAt) < RUN_NOW_COOLDOWN_HOURS * 3_600_000;

export async function readBody(/** @type {Request} */ request) {
  const input = await request.json().catch(() => null);
  return input && typeof input === "object" && !Array.isArray(input) ? input : {};
}

/** @param {Env} env
 * @param {unknown} engines */
export function engineProblem(env, engines) {
  if (!Array.isArray(engines) || !engines.length) return null;
  const on = configuredEngines(env, { withOptIn: true }).map((engine) => engine.key);
  const unknown = unknownEngines(engines);
  const onNow = on.length ? on.join(", ") : "none yet";
  if (unknown.length)
    return json(
      {
        error: `Unknown engine${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}. Use engine keys; on now: ${onNow}.`,
        field: "engines",
        code: "UNKNOWN_ENGINE",
        engines: on
      },
      400
    );
  if (on.length && !engines.some((value) => on.includes(engineKey(value))))
    return json(
      { error: `None of those engines are on. On now: ${onNow}.`, field: "engines", code: "ENGINES_OFF", engines: on },
      400
    );
  return null;
}
