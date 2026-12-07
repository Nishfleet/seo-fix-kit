import { TAG_RULES_MAX, tagRuleRows } from "../../shared/rank-tag-rules.js";

const SITES_PER_QUERY = 40;
const TAG_PAGE = 2000;
const TAG_PAGES_MAX = 25;
const bare = (site) => String(site || "").replace(/^www\./, "");

async function rowsFor(env, sql, ownerEmail, sites, limit) {
  const marks = sites.map(() => "?").join(", ");
  const rows = await env.WAITLIST_DB.prepare(sql.replace("%SITES%", marks).replace("%LIMIT%", String(limit)))
    .bind(ownerEmail, ...sites)
    .all()
    .catch((error) => {
      console.error("Keyword groups could not be read", error);
      return { results: [] };
    });
  return rows.results || [];
}

async function tagRowsFor(env, ownerEmail, sites) {
  const marks = sites.map(() => "?").join(", ");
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
      .catch((error) => {
        console.error("Keyword groups could not be read", error);
        return { results: [] };
      });
    const found = rows.results || [];
    out.push(...found);
    if (found.length < TAG_PAGE) break;
    after = found.at(-1);
  }
  return out;
}

function entryFor(index, site) {
  if (!index.has(site)) index.set(site, { manual: new Map(), rules: [] });
  return index.get(site);
}

export async function rankTagIndex(env, ownerEmail, sites) {
  const index = new Map();
  if (!env?.WAITLIST_DB || !ownerEmail) return index;
  const unique = [...new Set(sites.map(bare).filter(Boolean))];
  for (let start = 0; start < unique.length; start += SITES_PER_QUERY) {
    const chunk = unique.slice(start, start + SITES_PER_QUERY);
    const [tags, rules] = await Promise.all([
      tagRowsFor(env, ownerEmail, chunk),
      rowsFor(
        env,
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
      manual.get(key).add(row.tag);
    }
    for (const row of rules) {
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
