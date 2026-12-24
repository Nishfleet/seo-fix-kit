import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRankHistoryCsv } from "../shared/rank-import.js";
import {
  cleanTagRule,
  parseKeywordLines,
  safeRegex,
  splitTagCell,
  tagRuleRows,
  tagRuleTest
} from "../shared/rank-tag-rules.js";
import { keywordGroups, tagHistory } from "../shared/serp-insights.js";
import { readTagRules, saveTagRule, saveTags, serpInsightsFor } from "../worker/lib/serp-snapshots.js";
import { importRankHistory } from "../worker/routes/rank-import.js";
import { taggedKeywords } from "../worker/routes/rank-keywords.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-05T10:00:00Z");
const OWNER = "pro@x.co";
const SITE = "example.com";

const latest = [
  { keyword: "crm pricing", position: 2, url: "https://example.com/pricing", results: [] },
  { keyword: "best crm blog", position: 8, url: "https://example.com/blog/best-crm", results: [] },
  { keyword: "buy crm", position: 0, url: "", results: [] },
  { keyword: "crm for dentists", position: 14, url: "https://example.com/blog/dentists", results: [] }
];
const volumes = [
  { keyword: "crm pricing", monthly: 2400 },
  { keyword: "best crm blog", monthly: 90 }
];

test("each rule type matches the keywords it should", () => {
  const hits = (match, value) =>
    tagRuleRows(latest, [{ tag: "g", match, value }], volumes)
      .map((row) => row.keyword)
      .sort();
  assert.deepEqual(hits("contains", "CRM P"), ["crm pricing"]);
  assert.deepEqual(hits("regex", "^(buy|best) "), ["best crm blog", "buy crm"]);
  assert.deepEqual(hits("url", "/blog/"), ["best crm blog", "crm for dentists"]);
  assert.deepEqual(hits("url", "pricing"), ["crm pricing"]);
  assert.deepEqual(hits("position", "1-3"), ["crm pricing"]);
  assert.deepEqual(hits("position", "4-10"), ["best crm blog"]);
  assert.deepEqual(hits("position", "11+"), ["crm for dentists"]);
  assert.deepEqual(hits("volume", "1000"), ["crm pricing"]);
  assert.deepEqual(hits("volume", "0"), ["best crm blog", "crm pricing"], "unknown volumes never match");
  assert.ok(tagRuleRows(latest, [{ tag: "g", match: "contains", value: "crm" }]).every((row) => row.automatic));
});

const slow = (...parts) => parts.join("");

test("unsafe or broken patterns are refused, and a stored bad rule is ignored", () => {
  for (const pattern of [
    slow("(a+)", "+$"),
    slow("(.*)", "*x"),
    slow("(a|ab)", "+"),
    slow("(\\w+\\s?)", "*$"),
    "(a)\\1",
    "x".repeat(201),
    "([a-z]",
    ""
  ]) {
    assert.equal(safeRegex(pattern).ok, false, pattern);
  }
  for (const pattern of ["^crm", "(buy|order) crm", "price[sd]?$", "\\bcrm\\b", "(crm)?s+"]) {
    assert.equal(safeRegex(pattern).ok, true, pattern);
  }
  assert.equal(tagRuleTest({ match: "regex", value: slow("(a+)", "+") }), null);
  assert.equal(tagRuleTest({ match: "nope", value: "x" }), null);
  assert.deepEqual(tagRuleRows(latest, [{ tag: "g", match: "regex", value: slow("(a+)", "+") }]), []);
});

test("rules are checked and tidied before they are saved", () => {
  assert.deepEqual(cleanTagRule({ tag: " Blog ", match: "url", value: "/Blog/" }), {
    ok: true,
    rule: { tag: "Blog", match: "url", value: "/blog/" }
  });
  assert.equal(cleanTagRule({ tag: "top", match: "position", value: "1 to 3" }).rule.value, "1-3");
  assert.equal(cleanTagRule({ tag: "deep", match: "position", value: "11+" }).rule.value, "11+");
  assert.equal(cleanTagRule({ tag: "x", match: "position", value: "5-2" }).ok, false);
  assert.equal(cleanTagRule({ tag: "x", match: "volume", value: "lots" }).ok, false);
  assert.equal(cleanTagRule({ tag: "", match: "contains", value: "a" }).ok, false);
  assert.equal(cleanTagRule({ tag: "x", match: "title", value: "a" }).ok, false);
  assert.equal(cleanTagRule({ tag: "x", match: "regex", value: "(a+)+" }).ok, false);
});

test("groups mix your own tags with rule tags, counting each keyword once", () => {
  const groups = keywordGroups(latest, [{ keyword: "crm pricing", tag: "money" }], {
    domain: SITE,
    volumes,
    rules: [
      { tag: "money", match: "contains", value: "pricing" },
      { tag: "blog", match: "url", value: "/blog/" }
    ]
  });
  assert.deepEqual(
    groups.map((row) => [row.tag, row.keywords, row.automatic]),
    [
      ["blog", 2, true],
      ["money", 1, true]
    ]
  );
  assert.equal(keywordGroups(latest, [{ keyword: "buy crm", tag: "own" }], { domain: SITE })[0].automatic, false);
});

test("the add box reads keyword, groups lines and old comma lists", () => {
  assert.deepEqual(parseKeywordLines("crm, seo tool"), [
    { keyword: "crm", tags: [] },
    { keyword: "seo tool", tags: [] }
  ]);
  assert.deepEqual(parseKeywordLines("plumber leeds, local; emergency"), [
    { keyword: "plumber leeds", tags: ["local", "emergency"] }
  ]);
  assert.deepEqual(parseKeywordLines("plumber leeds, local\nboiler repair\n\n gas safe , urgent; "), [
    { keyword: "plumber leeds", tags: ["local"] },
    { keyword: "boiler repair", tags: [] },
    { keyword: "gas safe", tags: ["urgent"] }
  ]);
  assert.deepEqual(splitTagCell("Local; Emergency | local , "), ["Local", "Emergency", "local"]);
  assert.deepEqual(taggedKeywords(["plain", { keyword: " Plumber Leeds ", tags: ["local"] }, { keyword: "x" }]), [
    { keyword: "plumber leeds", tags: ["local"] }
  ]);
});

test("imports read a Tags, Group or Labels column", () => {
  const semrush = parseRankHistoryCsv(
    'Keyword,Tags,Date,Position\ncrm,"pricing, money",2026-11-01,4\ncrm,pricing,2026-11-02,3\nseo tool,,2026-11-01,9',
    { now: NOW }
  );
  assert.deepEqual(semrush.tags, [{ keyword: "crm", tags: ["pricing", "money"] }]);
  const seRanking = parseRankHistoryCsv("Keyword,Group,2026-11-01,2026-11-08\ncrm,Core,5,4\nseo,,7,6", { now: NOW });
  assert.equal(seRanking.format, "wide");
  assert.deepEqual(seRanking.tags, [{ keyword: "crm", tags: ["Core"] }]);
  const labels = parseRankHistoryCsv("Keyword,Labels,Date,Rank\ncrm,a; b,2026-11-01,4", { now: NOW });
  assert.deepEqual(labels.tags, [{ keyword: "crm", tags: ["a", "b"] }]);
  assert.deepEqual(parseRankHistoryCsv("Keyword,Date,Position\ncrm,2026-11-01,4", { now: NOW }).tags, []);
});

async function seeded() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  for (const [keyword, position, url] of [
    ["crm pricing", 2, "https://example.com/pricing"],
    ["best crm blog", 8, "https://example.com/blog/best-crm"],
    ["buy crm", 0, ""]
  ]) {
    db.insert("serp_snapshots", {
      owner_email: OWNER,
      site_domain: SITE,
      keyword,
      market: "US",
      checked_at: "2026-12-04T12:00:00.000Z",
      position,
      url,
      results_json: "[]"
    });
  }
  db.insert("rank_keywords", {
    owner_email: OWNER,
    site_domain: SITE,
    keyword: "not checked yet",
    source: "manual",
    added_at: "2026-12-04T12:00:00.000Z"
  });
  return { db, env };
}

const tagsOf = (db) =>
  db.rows("SELECT keyword, tag FROM serp_keyword_tags ORDER BY keyword, tag").map((row) => `${row.keyword}:${row.tag}`);

test("bulk add and remove keep other groups, skip unknown keywords, and the single form still replaces", async () => {
  const { db, env } = await seeded();
  assert.deepEqual(await saveTags(env, OWNER, SITE, { keyword: "crm pricing", tags: ["old", "keep"] }), {
    ok: true,
    keyword: "crm pricing",
    tags: ["old", "keep"]
  });
  const added = await saveTags(env, OWNER, SITE, {
    keywords: ["crm pricing", "best crm blog", "not checked yet", "someone else's"],
    add: ["money"]
  });
  assert.deepEqual([added.ok, added.keywords, added.skipped, added.added], [true, 3, 1, 3]);
  const removed = await saveTags(env, OWNER, SITE, { keywords: ["crm pricing"], remove: ["old"] });
  assert.equal(removed.ok, true);
  assert.deepEqual(tagsOf(db), [
    "best crm blog:money",
    "crm pricing:keep",
    "crm pricing:money",
    "not checked yet:money"
  ]);
  assert.equal((await saveTags(env, OWNER, SITE, { keywords: ["nope"], add: ["x"] })).ok, false);
  assert.equal((await saveTags(env, OWNER, SITE, { keywords: ["crm pricing"] })).ok, false);
  await saveTags(env, OWNER, SITE, { keywords: ["crm pricing"], add: ["a", "b", "c", "d"] });
  assert.equal(tagsOf(db).filter((row) => row.startsWith("crm pricing:")).length, 5, "five groups at most");
  await saveTags(env, OWNER, SITE, { keyword: "crm pricing", tags: [] });
  assert.equal(tagsOf(db).filter((row) => row.startsWith("crm pricing:")).length, 0);
});

test("rules are saved per site, applied at read time, and deleted by id", async () => {
  const { db, env } = await seeded();
  assert.equal(
    (await saveTagRule(env, OWNER, SITE, { addRule: { tag: "x", match: "regex", value: "(a+)+" } })).ok,
    false
  );
  assert.equal(
    (await saveTagRule(env, OWNER, SITE, { addRule: { tag: "blog", match: "url", value: "/blog/" } })).ok,
    true
  );
  await saveTagRule(env, OWNER, SITE, { addRule: { tag: "blog", match: "url", value: "/blog/" } });
  await saveTagRule(env, "other@x.co", SITE, { addRule: { tag: "theirs", match: "contains", value: "crm" } });
  const rules = await readTagRules(env, OWNER, SITE);
  assert.deepEqual(
    rules.map((rule) => [rule.tag, rule.match, rule.value]),
    [["blog", "url", "/blog/"]]
  );
  const report = { url: "https://example.com/", rankTracking: { status: "ready", market: "US", domain: SITE } };
  const serp = await serpInsightsFor(env, OWNER, report, NOW);
  assert.deepEqual(
    serp.groups.map((row) => [row.tag, row.keywords, row.automatic]),
    [["blog", 1, true]]
  );
  assert.deepEqual(serp.tags.find((row) => row.keyword === "best crm blog").autoTags, ["blog"]);
  assert.deepEqual(
    serp.tagRules.map((rule) => [rule.tag, rule.keywords]),
    [["blog", 1]]
  );
  assert.equal(tagsOf(db).length, 0, "rules write no tag rows");
  await saveTagRule(env, "other@x.co", SITE, { deleteRule: rules[0].id });
  assert.equal((await readTagRules(env, OWNER, SITE)).length, 1, "another owner cannot delete it");
  await saveTagRule(env, OWNER, SITE, { deleteRule: rules[0].id });
  assert.equal((await readTagRules(env, OWNER, SITE)).length, 0);
});

test("importing a file with a Tags column saves the groups", async () => {
  const { db, env } = await seeded();
  const report = { url: "https://www.example.com/", rankTracking: { market: "US" } };
  const done = await importRankHistory(
    env,
    OWNER,
    report,
    "Keyword,Tags,Date,Position\nCRM Pricing,Money; Core,2026-11-01,4\nseo tool,,2026-11-01,9",
    { now: NOW }
  );
  assert.equal(done.import.tagged, 2);
  assert.deepEqual(tagsOf(db), ["crm pricing:Core", "crm pricing:Money"]);
});

test("tag history gives each group's weekly position, top 3, top 10 and share from stored checks", () => {
  const row = (keyword, checkedAt, position) => ({ keyword, checkedAt, position, results: [] });
  const history = [
    row("emergency plumber", "2026-11-30T09:00:00Z", 8),
    row("boiler repair", "2026-11-30T09:00:00Z", 0),
    row("emergency plumber", "2026-12-07T09:00:00Z", 3),
    row("boiler repair", "2026-12-07T09:00:00Z", 9)
  ];
  const tags = [
    { keyword: "emergency plumber", tag: "Emergency" },
    { keyword: "boiler repair", tag: "Emergency" }
  ];
  const [group] = tagHistory(history, tags, { domain: "plumb.example" });
  assert.equal(group.tag, "Emergency");
  assert.deepEqual(
    group.points.map((point) => [point.week, point.top3, point.top10, point.averagePosition]),
    [
      ["2026-11-30", 0, 1, 8],
      ["2026-12-07", 1, 2, 6]
    ]
  );
});
