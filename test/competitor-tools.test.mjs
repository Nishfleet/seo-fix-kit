import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  brandTokens,
  isBranded,
  multiKeywordGap,
  parseCompetitorDomains,
  parseKeywordOverview,
  rankedSize
} from "../shared/research-data.js";
import { keywordGapResearch, keywordMetrics, serpResults } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const payload = (items, extra = {}) => ({ tasks: [{ status_code: 20000, result: [{ items, ...extra }] }] });
const ranked = (keyword, position, monthly = 100, intent = "commercial") => ({
  keyword_data: {
    keyword,
    keyword_info: { search_volume: monthly, cpc: 2 },
    search_intent_info: { main_intent: intent }
  },
  ranked_serp_element: { serp_item: { rank_group: position, url: `https://x.com/${keyword}`, etv: 10 } }
});
const row = (keyword, position, monthly = 100, intent = "commercial") => ({
  keyword,
  position,
  monthly,
  intent,
  cpc: 2,
  difficulty: 20,
  url: `https://x.com/${keyword.replace(/ /g, "-")}`
});

test("the gap merges competitors, drops every domain's brand terms and groups by intent", () => {
  const result = multiKeywordGap(
    [row("crm software", 4), row("crm pricing", 30)],
    [
      {
        domain: "pipedrive.com",
        keywords: [row("crm pricing", 3), row("pipedrive login", 1), row("crm tips", 8, 50, "informational")]
      },
      {
        domain: "hub-spot.com",
        keywords: [row("crm pricing", 5), row("crm software", 2), row("hubspot vs salesforce", 4)]
      }
    ],
    { ownDomain: "acme.com" }
  );
  assert.deepEqual(
    result.keywords.map((entry) => [entry.keyword, entry.competitors.map((c) => c.domain), entry.yourPosition]),
    [
      ["crm pricing", ["pipedrive.com", "hub-spot.com"], 30],
      ["crm software", ["hub-spot.com"], 4],
      ["crm tips", ["pipedrive.com"], null]
    ]
  );
  assert.equal(result.brandedRemoved, 2);
  assert.deepEqual(
    result.groups.map((group) => [group.intent, group.count, group.monthly]),
    [
      ["commercial", 2, 200],
      ["informational", 1, 50]
    ]
  );
  assert.deepEqual(brandTokens("hub-spot.com"), ["hubspot", "hub", "spot"]);
  assert.equal(isBranded("Hub Spot pricing", ["hubspot"]), true);
});

test("property: every gap keyword beats your position in some rival's top 20 and carries no brand", () => {
  const word = fc.constantFrom("crm", "pricing", "rival", "acme", "tips", "free", "best");
  const entry = fc.record({
    keyword: fc.array(word, { minLength: 1, maxLength: 3 }).map((words) => words.join(" ")),
    position: fc.option(fc.integer({ min: 1, max: 60 }), { nil: null }),
    monthly: fc.option(fc.nat(5000), { nil: null })
  });
  fc.assert(
    fc.property(fc.array(entry, { maxLength: 10 }), fc.array(entry, { maxLength: 10 }), (own, rival) => {
      const yours = new Map(own.map((item) => [item.keyword.toLowerCase(), item.position]));
      const result = multiKeywordGap(own, [{ domain: "rival.com", keywords: rival }], { ownDomain: "acme.com" });
      for (const gap of result.keywords) {
        assert.ok(!/rival|acme/.test(gap.keyword));
        const best = Math.min(...gap.competitors.map((c) => c.position));
        assert.ok(best >= 1 && best <= 20);
        const mine = yours.get(gap.keyword.toLowerCase()) ?? null;
        assert.ok(!mine || mine > best);
      }
      assert.equal(
        result.groups.reduce((sum, group) => sum + group.count, 0),
        result.keywords.length
      );
    })
  );
});

test("overview, competitor and size parsers read DataForSEO answers and tolerate gaps", () => {
  const metrics = parseKeywordOverview(
    payload([
      {
        keyword: "crm for startups",
        keyword_info: { search_volume: 400, cpc: 12.5 },
        keyword_properties: { keyword_difficulty: 41 }
      },
      { keyword: "crm vs erp", keyword_info: { search_volume: 90 } },
      {}
    ])
  );
  assert.deepEqual(
    metrics.map((item) => [item.keyword, item.difficulty, item.clickValue]),
    [
      ["crm for startups", 41, 5000],
      ["crm vs erp", null, null]
    ]
  );
  const rivals = parseCompetitorDomains(
    payload([
      { domain: "acme.com", intersections: 99 },
      {
        domain: "www.rival.com",
        intersections: 40,
        avg_position: 7.5,
        full_domain_metrics: { organic: { etv: 900, count: 3000 } }
      }
    ]),
    "acme.com"
  );
  assert.deepEqual(rivals, [
    { domain: "rival.com", sharedKeywords: 40, avgPosition: 7.5, keywords: 3000, traffic: 900 }
  ]);
  assert.deepEqual(rankedSize(payload([], { total_count: 1200, metrics: { organic: { etv: 5400.5 } } })), {
    keywords: 1200,
    traffic: 5400.5
  });
  assert.equal(rankedSize(null), null);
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

function paidEnv() {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  return { db, env: { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db } };
}

test("a gap for two competitors makes one ranked call per domain, then answers from cache", async () => {
  const { db, env } = paidEnv();
  const calls = [];
  const fetcher = async (url, init) => {
    const [task] = JSON.parse(String(init.body));
    calls.push(task.target || task.keywords?.join("|"));
    if (String(url).includes("keyword_overview"))
      return Response.json(payload([{ keyword: "crm vs erp", keyword_info: { search_volume: 90, cpc: 3 } }]));
    const items =
      task.target === "acme.com"
        ? [ranked("crm pricing", 25)]
        : [ranked("crm pricing", 2), ranked(`${task.target.split(".")[0]} app`, 1)];
    return Response.json(payload(items, { total_count: 50 }));
  };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  const now = Date.parse("2026-12-06T10:00:00Z");
  const input = { own: "acme.com", competitors: ["rival.com", "other.com"], market: "US" };
  const gap = await keywordGapResearch(env, who, input, { fetcher, now });
  assert.deepEqual(
    gap.keywords.map((entry) => [entry.keyword, entry.competitors.length, entry.yourPosition]),
    [["crm pricing", 2, 25]]
  );
  assert.deepEqual(
    gap.competitors.map((c) => [c.domain, c.size.keywords]),
    [
      ["rival.com", 50],
      ["other.com", 50]
    ]
  );
  assert.equal((await keywordGapResearch(env, who, input, { fetcher, now })).cached, true);
  const metrics = await keywordMetrics(env, who, { keywords: ["CRM vs ERP"], market: "US" }, { fetcher, now });
  assert.equal(metrics.keywords[0].clickValue, 270);
  assert.deepEqual(calls.sort(), ["acme.com", "crm vs erp", "other.com", "rival.com"]);
  const spent = await db
    .prepare("SELECT SUM(usd) AS usd FROM vendor_spend WHERE owner_email = ? AND length(month) = 7")
    .bind("pro@x.co")
    .first();
  assert.ok(Math.abs(spent.usd - (3 * 0.024 + 0.0101)) < 1e-9, String(spent.usd));
  await assert.rejects(
    keywordGapResearch(env, { ownerEmail: "free@x.co", accessMode: "" }, input, { fetcher, now }),
    (error) => error.status === 402
  );
});

test("a page-one check returns the top 10 with your position and refuses when nothing is set up", async () => {
  const { env } = paidEnv();
  const fetcher = async () =>
    Response.json({
      tasks: [
        {
          status_code: 20000,
          result: [
            {
              items: [
                { type: "organic", rank_group: 1, url: "https://rival.com/a", domain: "rival.com", title: "Rival" },
                { type: "organic", rank_group: 2, url: "https://acme.com/b", domain: "acme.com", title: "Acme" }
              ]
            }
          ]
        }
      ]
    });
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  const serp = await serpResults(
    env,
    who,
    { keyword: "crm", market: "US", domain: "acme.com" },
    { fetcher, now: Date.now() }
  );
  assert.deepEqual([serp.yourPosition, serp.organic.map((item) => item.domain)], [2, ["rival.com", "acme.com"]]);
  await assert.rejects(
    serpResults({ REPORTS: memoryBucket() }, who, { keyword: "crm", market: "US", domain: "acme.com" }),
    (error) => error.status === 503
  );
});
