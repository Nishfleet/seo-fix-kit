import { tagRuleRows } from "../../shared/rank-tag-rules.js";
import { readTagRules, readTags } from "./serp-snapshots.js";

const SITES_PER_INDEX = 20;
const bare = (site) => String(site || "").replace(/^www\./, "");

export async function rankTagIndex(env, ownerEmail, sites) {
  const index = new Map();
  if (!env?.WAITLIST_DB || !ownerEmail) return index;
  for (const site of [...new Set(sites.map(bare).filter(Boolean))].slice(0, SITES_PER_INDEX)) {
    const [rows, rules] = await Promise.all([
      readTags(env, ownerEmail, site).catch(() => []),
      readTagRules(env, ownerEmail, site)
    ]);
    const manual = new Map();
    for (const row of rows) {
      const key = String(row.keyword || "").toLowerCase();
      if (!manual.has(key)) manual.set(key, new Set());
      manual.get(key).add(row.tag);
    }
    if (manual.size || rules.length) index.set(site, { manual, rules });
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
