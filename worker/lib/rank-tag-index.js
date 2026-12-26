import { TAG_RULES_MAX, tagRuleRows } from "../../shared/rank-tag-rules.js";

const SITES_PER_QUERY = 40;
const TAG_PAGE = 2000;
const TAG_PAGES_MAX = 25;
/** @typedef {{ id: number, tag: string, match: string, value: string, createdAt: string }} IndexedTagRule */
/** @typedef {{ manual: Map<string, Set<string>>, rules: IndexedTagRule[] }} SiteTags */
/** @typedef {Map<string, SiteTags>} RankTagIndex */
/** @typedef {{ site_domain: string, keyword: string, tag: string }} TagDbRow */

/** @param {unknown} site */
const bare = (site) => String(site || "").replace(/^www\./, "");

/** @param {Env} env @param {string} sql @param {string} ownerEmail @param {string[]} sites @param {number} limit */
async function rowsFor(env, sql, ownerEmail, sites, limit) {
  const marks = sites.map(() => "?").join(", ");
  const rows = await env.WAITLIST_DB.prepare(sql.replace("%SITES%", marks).replace("%LIMIT%", String(limit)))
    .bind(ownerEmail, ...sites)
    .all()
    .catch((/** @type {unknown} */ error) => {
      console.error("Keyword groups could not be read", error);
      return { results: [] };
    });
  return rows.results || [];
}

/** @param {Env} env @param {string} ownerEmail @param {string[]} sites @returns {Promise<TagDbRow[]>} */
async function tagRowsFor(env, ownerEmail, sites) {
  const marks = sites.map(() => "?").join(", ");
  /** @type {TagDbRow[]} */
  const out = [];
  let after = { site_domain: "", tag: "", keyword: "" };
  for (let page = 0; page < TAG_PAGES_MAX * sites.length; page += 1) {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT site_domain, keyword, tag FROM serp_keyword_tags WHERE owner_email = ? AND site_domain IN (${marks})
        AND (site_domain > ? OR (site_domain = ? AND (tag > ? OR (tag = ? AND keyword > ?))))
        ORDER BY site_domain, tag, keyword LIMIT ${TAG_PAGE}`
    )
      .bind(ownerEmail, ...sites, after.site_domain, after.site_domain, after.tag, after.tag, after.keyword)
      .all()
      .catch((/** @type {unknown} */ error) => {
        console.error("Keyword groups could not be read", error);
        return { results: [] };
      });
    const found = /** @type {TagDbRow[]} */ (rows.results || []);
    out.push(...found);
    if (found.length < TAG_PAGE) break;
    after = /** @type {TagDbRow} */ (found.at(-1));
  }
  return out;
}

/** @param {RankTagIndex} index @param {string} site @returns {SiteTags} */
function entryFor(index, site) {
  if (!index.has(site)) index.set(site, { manual: new Map(), rules: [] });
  return /** @type {SiteTags} */ (index.get(site));
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {unknown[]} sites @returns {Promise<RankTagIndex>} */
export async function rankTagIndex(env, ownerEmail, sites) {
  /** @type {RankTagIndex} */
  const index = new Map();
  if (!env?.WAITLIST_DB || !ownerEmail) return index;
  const db = /** @type {Env} */ (env);
  const unique = [...new Set(sites.map(bare).filter(Boolean))];
  for (let start = 0; start < unique.length; start += SITES_PER_QUERY) {
    const chunk = unique.slice(start, start + SITES_PER_QUERY);
    const [tags, rules] = await Promise.all([
      tagRowsFor(db, ownerEmail, chunk),
      rowsFor(
        db,
        `SELECT id, site_domain, tag, match_type, value, created_at FROM rank_tag_rules
          WHERE owner_email = ? AND site_domain IN (%SITES%) ORDER BY site_domain, tag, id LIMIT %LIMIT%`,
        ownerEmail,
        chunk,
        TAG_RULES_MAX * chunk.length
      )
    ]);
    for (const row of tags) {
      const { manual } = entryFor(index, row.site_domain);
      const key = String(row.keyword || "").toLowerCase();
      if (!manual.has(key)) manual.set(key, new Set());
      manual.get(key)?.add(row.tag);
    }
    for (const row of /** @type {{ id: unknown, site_domain: string, tag: string, match_type: string, value: string, created_at: string }[]} */ (
      rules
    )) {
      const entry = entryFor(index, row.site_domain);
      if (entry.rules.length < TAG_RULES_MAX)
        entry.rules.push({
          id: Number(row.id),
          tag: row.tag,
          match: row.match_type,
          value: row.value,
          createdAt: row.created_at
        });
    }
  }
  return index;
}

/** @param {RankTagIndex} index @param {unknown} site @param {{ keyword: string, url?: string | null, position?: unknown, monthly?: unknown }} row @returns {string[]} */
export function rankTagsFor(index, site, row) {
  const entry = index.get(bare(site));
  if (!entry) return [];
  const tags = new Set(entry.manual.get(String(row.keyword || "").toLowerCase()) || []);
  const probe = { keyword: row.keyword, url: row.url || "", position: Number(row.position) || 0 };
  for (const hit of tagRuleRows(
    [probe],
    entry.rules,
    row.monthly ? [{ keyword: row.keyword, monthly: row.monthly }] : []
  ))
    tags.add(hit.tag);
  return [...tags].sort((a, b) => a.localeCompare(b));
}
