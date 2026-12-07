import assert from "node:assert/strict";
import { test } from "node:test";
import { rankRow } from "../worker/lib/bigquery.js";
import { rankTagIndex, rankTagsFor } from "../worker/lib/rank-tag-index.js";
import { addKeywordTags, readTags, saveTagRule } from "../worker/lib/serp-snapshots.js";
import { lookerRankRow } from "../worker/routes/developer-api.js";
import { rankGroupRows, rankingsSection } from "../shared/white-label-report.js";
import { createTestD1 } from "./support/d1.mjs";

test("rank exports carry each keyword's own tags and the group rules it matches", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  await addKeywordTags(env, "o@x.co", "site.com", [{ keyword: "crm pricing", tags: ["Money"] }]);
  assert.equal(
    (await saveTagRule(env, "o@x.co", "site.com", { addRule: { tag: "CRM", match: "contains", value: "crm" } })).ok,
    true
  );
  const index = await rankTagIndex(env, "o@x.co", ["www.site.com", "other.com"]);
  assert.deepEqual(rankTagsFor(index, "site.com", { keyword: "CRM Pricing", position: 4 }), ["CRM", "Money"]);
  assert.deepEqual(rankTagsFor(index, "other.com", { keyword: "crm pricing" }), [], "another site's tags stay its own");
  const row = {
    checked_at: "2026-12-07T10:00:00Z",
    site_domain: "www.site.com",
    keyword: "crm pricing",
    market: "US",
    position: 4
  };
  assert.equal(lookerRankRow(row, new Map(), index).tags, "CRM, Money");
  assert.equal(lookerRankRow(row).tags, "");
  assert.equal(rankRow(row, new Map(), index).tags, "CRM, Money");
  assert.equal(rankRow(row).tags, null);
});

test("tags reach every site in a large export batch, not just the first few", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const sites = Array.from({ length: 45 }, (_, i) => `site${i}.com`);
  for (const site of sites) await addKeywordTags(env, "o@x.co", site, [{ keyword: "crm", tags: [`T-${site}`] }]);
  await saveTagRule(env, "o@x.co", "site44.com", { addRule: { tag: "Rule", match: "contains", value: "crm" } });
  await addKeywordTags(env, "else@x.co", "site44.com", [{ keyword: "crm", tags: ["Theirs"] }]);
  const index = await rankTagIndex(env, "o@x.co", ["www.site0.com", ...sites]);
  for (const site of sites) assert.ok(rankTagsFor(index, site, { keyword: "CRM" }).includes(`T-${site}`), site);
  assert.deepEqual(rankTagsFor(index, "site44.com", { keyword: "crm" }), ["Rule", "T-site44.com"]);
});

test("a heavily tagged site keeps every group, and never blanks another site in the same batch", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const keywords = Array.from({ length: 1000 }, (_, i) => `kw ${i}`);
  await addKeywordTags(
    env,
    "o@x.co",
    "a.com",
    keywords.map((keyword) => ({ keyword, tags: ["Brand", "Money", "Zeta"] }))
  );
  await addKeywordTags(env, "o@x.co", "b.com", [{ keyword: "kw 1", tags: ["B-only"] }]);
  assert.equal((await readTags(env, "o@x.co", "a.com")).length, 3000);
  const index = await rankTagIndex(env, "o@x.co", ["a.com", "b.com"]);
  assert.deepEqual(rankTagsFor(index, "a.com", { keyword: "kw 999" }), ["Brand", "Money", "Zeta"]);
  assert.deepEqual(rankTagsFor(index, "b.com", { keyword: "kw 1" }), ["B-only"]);
  await addKeywordTags(env, "o@x.co", "a.com", [{ keyword: "kw 999", tags: ["One", "Two", "Three"] }]);
  assert.equal(
    (await readTags(env, "o@x.co", "a.com")).filter((row) => row.keyword === "kw 999").length,
    5,
    "the five-tag cap still holds past 2000 rows"
  );
});

test("the client report shows each keyword group's numbers under the trend", () => {
  const keywords = [
    { keyword: "crm", position: 2, previousPosition: 5, tags: ["CRM"] },
    { keyword: "crm pricing", position: 12, previousPosition: 10, tags: ["CRM", "Money"] },
    { keyword: "crm demo", position: 0, previousPosition: 8, tags: ["CRM"] },
    { keyword: "about", position: 1, tags: [] }
  ];
  assert.deepEqual(rankGroupRows(keywords), [
    { tag: "CRM", keywords: 3, average: 7, top10: 1, change: 0.5 },
    { tag: "Money", keywords: 1, average: 12, top10: 0, change: -2 }
  ]);
  const html = rankingsSection({ status: "ready", summary: { top10: 2, tracked: 4 }, keywords });
  assert.match(html, /<th>Keyword group<\/th>/);
  assert.match(html, /<td>CRM<\/td><td>3<\/td><td>#7<\/td><td>1<\/td><td>▲ 0.5<\/td>/);
  assert.doesNotMatch(rankingsSection({ status: "ready", keywords: [{ keyword: "x", position: 1 }] }), /Keyword group/);
});
