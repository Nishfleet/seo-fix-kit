import { parseJson } from "./text.js";

export const CITED_WINDOW_DAYS = 90;

/** @description The site's own page URLs that AI answers cited in its AI visibility checks over the last 90 days,
 *   one entry per citation. Null when the site has no AI visibility tracking.
 * @param {{ WAITLIST_DB: D1Database }} env
 * @param {string} ownerEmail
 * @param {string} host
 * @param {number} [now]
 * @returns {Promise<string[] | null>}
 */
export async function citedSiteUrls(env, ownerEmail, host, now = Date.now()) {
  const bare = host.replace(/^www\./, "");
  const site = await env.WAITLIST_DB.prepare(
    `SELECT id FROM ai_visibility_sites WHERE owner_email = ? AND target_host IN (?, ?) LIMIT 1`
  )
    .bind(ownerEmail, bare, `www.${bare}`)
    .first()
    .catch(() => null);
  if (!site) return null;
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT citations_json FROM ai_visibility_samples WHERE site_id = ? AND cited = 1 AND created_at >= ? LIMIT 5000`
  )
    .bind(site.id, new Date(now - CITED_WINDOW_DAYS * 86_400_000).toISOString())
    .all();
  const urls = [];
  for (const row of rows.results || []) {
    for (const citation of parseJson(row.citations_json, [])) {
      try {
        const hostname = new URL(citation.url).hostname.replace(/^www\./, "");
        if (hostname === bare || hostname.endsWith(`.${bare}`)) urls.push(citation.url);
      } catch {
        continue;
      }
    }
  }
  return urls;
}

/** @description The top cited pages from the site's latest Bing AI Performance import, as { key: url, citations }.
 *   Empty when nothing was imported.
 * @param {{ WAITLIST_DB: D1Database }} env
 * @param {string} ownerEmail
 * @param {string} host
 * @returns {Promise<Array<{ key: string, citations: number }>>}
 */
export async function bingAiCitedPages(env, ownerEmail, host) {
  const bare = host.replace(/^www\./, "");
  const row = await env.WAITLIST_DB.prepare(
    `SELECT summary_json FROM gsc_ai_imports WHERE owner_email = ? AND target_host IN (?, ?) AND source = 'bing'
      ORDER BY imported_at DESC LIMIT 1`
  )
    .bind(ownerEmail, bare, `www.${bare}`)
    .first()
    .catch(() => null);
  const pages = parseJson(row?.summary_json, {})?.pages;
  return Array.isArray(pages) ? pages : [];
}
