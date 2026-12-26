import { parseJson } from "./text.js";

/** @typedef {{ schedules: string[], aiVisibility: string[], rankSites: string[], autopilot: string[], agentDesks: string[] }} StoppedWork What stopHostWork paused, so resumeHostWork can turn it back on */

/** @param {unknown} host @returns {string[]} */
const variants = (host) => {
  const bare = String(host || "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  return bare ? [bare, `www.${bare}`] : [];
};

/** @param {D1Result<Record<string, unknown>> | undefined} rows @param {string} key @returns {string[]} */
const ids = (rows, key) => (rows?.results || []).map((row) => String(row[key]));

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {unknown} host @param {{ now?: string, reason?: string }} [options]
 * @returns {Promise<StoppedWork>} */
export async function stopHostWork(
  env,
  ownerEmail,
  host,
  { now = new Date().toISOString(), reason = "site removed" } = {}
) {
  const [bare, www] = variants(host);
  if (!ownerEmail || !bare) return { schedules: [], aiVisibility: [], rankSites: [], autopilot: [], agentDesks: [] };
  const db = env.WAITLIST_DB;
  const [schedules, aiVisibility, rankSites, autopilot, agentDesks] = await Promise.all([
    db
      .prepare(`SELECT id FROM audit_schedules WHERE owner_email = ? AND target_host IN (?, ?) AND status = 'active'`)
      .bind(ownerEmail, bare, www)
      .all(),
    db
      .prepare(
        `SELECT id FROM ai_visibility_sites WHERE owner_email = ? AND target_host IN (?, ?) AND status = 'active'`
      )
      .bind(ownerEmail, bare, www)
      .all(),
    db
      .prepare(
        `SELECT site_domain FROM rank_daily_sites WHERE owner_email = ? AND site_domain IN (?, ?) AND enabled = 1`
      )
      .bind(ownerEmail, bare, www)
      .all(),
    db
      .prepare(`SELECT site_host FROM autopilot_sites WHERE owner_email = ? AND site_host IN (?, ?) AND enabled = 1`)
      .bind(ownerEmail, bare, www)
      .all(),
    db
      .prepare(`SELECT target_host FROM agent_desks WHERE owner_email = ? AND target_host IN (?, ?) AND enabled = 1`)
      .bind(ownerEmail, bare, www)
      .all()
  ]);
  const stopped = {
    schedules: ids(schedules, "id"),
    aiVisibility: ids(aiVisibility, "id"),
    rankSites: ids(rankSites, "site_domain"),
    autopilot: ids(autopilot, "site_host"),
    agentDesks: ids(agentDesks, "target_host")
  };
  const statements = [
    ...stopped.schedules.map((id) =>
      db
        .prepare(`UPDATE audit_schedules SET status = 'paused', paused_at = ?, updated_at = ? WHERE id = ?`)
        .bind(now, now, id)
    ),
    ...stopped.aiVisibility.map((id) =>
      db.prepare(`UPDATE ai_visibility_sites SET status = 'paused', updated_at = ? WHERE id = ?`).bind(now, id)
    ),
    ...stopped.rankSites.map((site) =>
      db
        .prepare(`UPDATE rank_daily_sites SET enabled = 0, updated_at = ? WHERE owner_email = ? AND site_domain = ?`)
        .bind(now, ownerEmail, site)
    ),
    ...stopped.autopilot.map((site) =>
      db
        .prepare(
          `UPDATE autopilot_sites SET enabled = 0, paused_reason = ?, updated_at = ? WHERE owner_email = ? AND site_host = ?`
        )
        .bind(reason, now, ownerEmail, site)
    ),
    ...stopped.agentDesks.map((site) =>
      db
        .prepare(`UPDATE agent_desks SET enabled = 0, updated_at = ? WHERE owner_email = ? AND target_host = ?`)
        .bind(now, ownerEmail, site)
    )
  ];
  if (statements.length) await db.batch(statements);
  return stopped;
}

/** @param {Env} env @param {string} ownerEmail @param {string | Record<string, unknown> | null | undefined} stopped saved as JSON, or as stopHostWork returned it
 * @param {{ now?: string }} [options] */
export async function resumeHostWork(env, ownerEmail, stopped, { now = new Date().toISOString() } = {}) {
  /** @type {Record<string, unknown>} */
  const list = typeof stopped === "string" ? parseJson(stopped, {}) : stopped || {};
  /** @param {string} key @returns {string[]} */
  const pick = (key) => (Array.isArray(list[key]) ? list[key].map(String) : []);
  const db = env.WAITLIST_DB;
  const statements = [
    ...pick("schedules").map((id) =>
      db
        .prepare(
          `UPDATE OR IGNORE audit_schedules SET status = 'active', paused_at = NULL, next_run_at = ?, updated_at = ?
            WHERE id = ? AND owner_email = ? AND status = 'paused'`
        )
        .bind(now, now, id, ownerEmail)
    ),
    ...pick("aiVisibility").map((id) =>
      db
        .prepare(
          `UPDATE ai_visibility_sites SET status = 'active', next_run_at = ?, updated_at = ? WHERE id = ? AND owner_email = ?
            AND status = 'paused'`
        )
        .bind(now, now, id, ownerEmail)
    ),
    ...pick("rankSites").map((site) =>
      db
        .prepare(`UPDATE rank_daily_sites SET enabled = 1, updated_at = ? WHERE owner_email = ? AND site_domain = ?`)
        .bind(now, ownerEmail, site)
    ),
    ...pick("autopilot").map((site) =>
      db
        .prepare(
          `UPDATE autopilot_sites SET enabled = 1, paused_reason = NULL, updated_at = ? WHERE owner_email = ? AND site_host = ?`
        )
        .bind(now, ownerEmail, site)
    ),
    ...pick("agentDesks").map((site) =>
      db
        .prepare(`UPDATE agent_desks SET enabled = 1, updated_at = ? WHERE owner_email = ? AND target_host = ?`)
        .bind(now, ownerEmail, site)
    )
  ];
  if (statements.length) await db.batch(statements);
}

/** @param {Env} env @param {string} ownerEmail */
export async function stoppedHosts(env, ownerEmail) {
  const { results = [] } = /** @type {{ results?: { host: string }[] }} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT host FROM agency_clients WHERE owner_email = ? AND archived_at IS NOT NULL
      UNION SELECT r.host FROM site_claims r WHERE r.owner_email = ? AND r.revoked_at IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM site_claims a WHERE a.owner_email = r.owner_email AND a.host = r.host AND a.revoked_at IS NULL)`
    )
      .bind(ownerEmail, ownerEmail)
      .all()
      .catch(() => ({ results: [] }))
  );
  return new Set(results.flatMap((row) => variants(row.host)));
}
