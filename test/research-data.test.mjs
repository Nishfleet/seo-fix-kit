import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  historyTrend,
  keywordGap,
  parseBacklinkHistory,
  parseDomainOverview,
  parseRelatedKeywords
} from "../shared/research-data.js";
import { backlinkDepth, keywordResearch } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const kw = (keyword, volume, extra = {}) => ({
  keyword_data: {
    keyword,
    keyword_info: { search_volume: volume, competition_level: "LOW", cpc: 1.5 },
    keyword_properties: { keyword_difficulty: 30 },
    search_intent_info: { main_intent: "commercial" }
  },
  ...extra
});
const payload = (items, extra = {}) => ({ tasks: [{ status_code: 20000, result: [{ items, ...extra }] }] });

test("related keywords come back unique, busiest first, and tolerate missing fields", () => {
  const rows = parseRelatedKeywords(
    payload([kw("crm", 10), kw("best crm", 900), kw("CRM", 50), { keyword_data: { keyword: "free crm" } }, {}])
  );
  assert.deepEqual(
    rows.map((row) => [row.keyword, row.monthly]),
    [
      ["best crm", 900],
      ["crm", 10],
      ["free crm", null]
    ]
  );
  assert.deepEqual(rows[0], {
    keyword: "best crm",
    monthly: 900,
    competition: "low",
    cpc: 1.5,
    difficulty: 30,
    intent: "commercial"
  });
  assert.deepEqual(parseRelatedKeywords(null), []);
});

test("the keyword gap holds only rival top-20 keywords where you rank lower or not at all", () => {
  const row = fc.record({
    keyword: fc.constantFrom("a", "b", "c", "d", "e", "f"),
    position: fc.option(fc.integer({ min: 1, max: 100 }), { nil: null }),
    monthly: fc.option(fc.nat(10000), { nil: null })
  });
  fc.assert(
    fc.property(fc.array(row, { maxLength: 12 }), fc.array(row, { maxLength: 12 }), (own, rival) => {
      const mine = new Map(own.map((r) => [r.keyword, r.position]));
      for (const gap of keywordGap(own, rival)) {
        assert.ok(gap.position >= 1 && gap.position <= 20);
        const yours = mine.get(gap.keyword) ?? null;
        assert.equal(gap.yourPosition, yours);
        assert.ok(!yours || yours > gap.position);
      }
    })
  );
});

test("backlink history is sorted by month and the trend sums new and lost domains", () => {
  const rows = parseBacklinkHistory(
    payload([
      {
        date: "2026-03-01 00:00:00 +00:00",
        referring_domains: 140,
        backlinks: 900,
        new_referring_domains: 12,
        lost_referring_domains: 2
      },
      {
        date: "2026-01-01 00:00:00 +00:00",
        referring_domains: 120,
        backlinks: 800,
        new_referring_domains: 5,
        lost_referring_domains: 1
      },
      { date: "bad" }
    ])
  );
  assert.deepEqual(
    rows.map((row) => row.month),
    ["2026-01", "2026-03"]
  );
  assert.deepEqual(historyTrend(rows), {
    from: "2026-01",
    to: "2026-03",
    referringDomains: 20,
    backlinks: 100,
    newReferringDomains: 17,
    lostReferringDomains: 3
  });
  assert.equal(historyTrend(rows.slice(0, 1)), null);
});

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) {
      return objects.has(key) ? { json: async () => JSON.parse(objects.get(key)) } : null;
    },
    async put(key, value) {
      objects.set(key, String(value));
    }
  };
}

test("research charges the allowance once per new seed or domain, reuses the cache, and refuses unpaid owners", async () => {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db };
  const calls = [];
  const fetcher = async (url, init) => {
    const [task] = JSON.parse(String(init.body));
    calls.push(String(url).replace("https://api.dataforseo.com/v3", ""));
    if (String(url).includes("related_keywords")) return Response.json(payload([kw(`${task.keyword} pricing`, 300)]));
    if (String(url).includes("summary"))
      return Response.json({
        tasks: [
          { status_code: 20000, result: [{ target: task.target, rank: 41, backlinks: 900, referring_domains: 120 }] }
        ]
      });
    return Response.json(
      payload([
        { date: "2026-01-01", referring_domains: 100 },
        { date: "2026-11-01", referring_domains: 120 }
      ])
    );
  };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  const now = Date.parse("2026-12-05T10:00:00Z");
  const first = await keywordResearch(env, who, { mode: "related", seed: "crm", market: "US" }, { fetcher, now });
  assert.equal(first.keywords[0].keyword, "crm pricing");
  const again = await keywordResearch(env, who, { mode: "related", seed: "CRM", market: "US" }, { fetcher, now });
  assert.equal(again.cached, true);
  const links = await backlinkDepth(env, who, { target: "rival.com" }, { fetcher, now });
  assert.deepEqual([links.summary.referringDomains, links.trend.referringDomains], [120, 20]);
  assert.deepEqual(calls, [
    "/dataforseo_labs/google/related_keywords/live",
    "/backlinks/summary/live",
    "/backlinks/history/live"
  ]);
  const spent = await db
    .prepare("SELECT SUM(usd) AS usd FROM vendor_spend WHERE owner_email = ? AND length(month) = 7")
    .bind("pro@x.co")
    .first();
  assert.ok(Math.abs(spent.usd - (0.024 + 0.025 + 0.025)) < 1e-9, String(spent.usd));

  await assert.rejects(
    keywordResearch(
      env,
      { ownerEmail: "free@x.co", accessMode: "" },
      { mode: "related", seed: "x", market: "US" },
      { fetcher, now }
    ),
    (error) => error.status === 402
  );
  await assert.rejects(
    keywordResearch({ REPORTS: memoryBucket() }, who, { mode: "related", seed: "x", market: "US" }, { fetcher, now }),
    (error) => error.status === 503
  );
});

test("a domain overview with a null organic block reads as unknown", () => {
  const overview = parseDomainOverview({ tasks: [{ result: [{ items: [{ metrics: { organic: null } }] }] }] }, null);
  assert.equal(overview.organic.traffic, null);
  assert.equal(overview.organic.top3, 0);
});
