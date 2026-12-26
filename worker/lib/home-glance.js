const CLICK_WINDOW_DAYS = 28;

/** @param {unknown} property */
function hostOfProperty(property) {
  const value = String(property || "");
  if (value.startsWith("sc-domain:")) return value.slice("sc-domain:".length).toLowerCase();
  try {
    return new URL(value).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/** @param {any} env @param {string} ownerEmail */
async function aiGlance(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `WITH ranked AS ( SELECT r.id, r.site_id, ROW_NUMBER() OVER (PARTITION BY r.site_id ORDER BY r.started_at DESC) AS
      rank FROM ai_visibility_runs r JOIN ai_visibility_sites s ON s.id = r.site_id WHERE r.owner_email = ? AND
      s.status = 'active' AND r.status = 'done' AND COALESCE(r.kind, 'full') = 'full' ) SELECT ranked.rank AS rank,
      COUNT(x.run_id) AS answers, COALESCE(SUM(x.mentioned), 0) AS named FROM ranked JOIN ai_visibility_samples x ON
      x.run_id = ranked.id WHERE ranked.rank <= 2 AND (x.error IS NULL OR x.error = '') AND
      COALESCE(json_extract(x.analysis_json, '$.coding'), 0) = 0 GROUP BY ranked.rank`
  )
    .bind(ownerEmail)
    .all();
  const latest = rows.results.find((/** @type {Record<string, unknown>} */ row) => Number(row.rank) === 1);
  if (!latest || !Number(latest.answers)) return null;
  const before = rows.results.find((/** @type {Record<string, unknown>} */ row) => Number(row.rank) === 2);
  return {
    named: Number(latest.named) || 0,
    answers: Number(latest.answers) || 0,
    namedBefore: before && Number(before.answers) ? Number(before.named) || 0 : null,
    answersBefore: before && Number(before.answers) ? Number(before.answers) : null
  };
}

/** @param {any} env @param {string} ownerEmail */
async function clicksGlance(env, ownerEmail) {
  const row = await env.WAITLIST_DB.prepare(
    `WITH last AS ( SELECT MAX(day) AS day FROM search_history WHERE owner_email = ? ) SELECT last.day AS lastDay,
      COALESCE(SUM(CASE WHEN h.day > date(last.day, '-${CLICK_WINDOW_DAYS} days') THEN h.clicks END), 0) AS clicks,
      COALESCE(SUM(CASE WHEN h.day <= date(last.day, '-${CLICK_WINDOW_DAYS} days') THEN h.clicks END), 0) AS
      clicksBefore, COUNT(CASE WHEN h.day <= date(last.day, '-${CLICK_WINDOW_DAYS} days') THEN 1 END) AS daysBefore,
      COUNT(DISTINCT h.site) AS sites, MAX(h.site) AS site FROM
      last JOIN search_history h ON h.owner_email = ? AND h.day > date(last.day, '-${CLICK_WINDOW_DAYS * 2} days')`
  )
    .bind(ownerEmail, ownerEmail)
    .first();
  if (!row?.lastDay) return null;
  return {
    clicks: Number(row.clicks) || 0,
    clicksBefore: Number(row.daysBefore) ? Number(row.clicksBefore) || 0 : null,
    days: CLICK_WINDOW_DAYS,
    through: String(row.lastDay),
    host: Number(row.sites) === 1 ? hostOfProperty(row.site) : ""
  };
}

/** @param {any} env
 * @param {string} ownerEmail
 * @returns {Promise<{ ai: { named: number, answers: number, namedBefore: number | null, answersBefore: number | null } | null, clicks: { clicks: number, clicksBefore: number | null, days: number, through: string, host: string } | null }>}
 */
export async function homeGlance(env, ownerEmail) {
  const [ai, clicks] = await Promise.all([
    aiGlance(env, ownerEmail).catch(() => null),
    clicksGlance(env, ownerEmail).catch(() => null)
  ]);
  return { ai, clicks };
}
