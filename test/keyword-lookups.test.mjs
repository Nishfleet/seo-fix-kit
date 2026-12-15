import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  DOMAIN_OVERVIEW_COST_USD,
  QUESTION_REGEX,
  isQuestion,
  parseDomainOverview,
  parseKeywordList,
  parseTopPages
} from "../shared/research-data.js";
import { keywordResearch } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const flat = (keyword, volume) => ({
  keyword,
  keyword_info: { search_volume: volume, competition_level: "HIGH", cpc: 2 },
  keyword_properties: { keyword_difficulty: 40 },
  search_intent_info: { main_intent: "informational" }
});
const payload = (items, extra = {}) => ({ tasks: [{ status_code: 20000, result: [{ items, ...extra }] }] });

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

test("suggestions and ideas rows parse without keyword_data, and questions keep only questions", () => {
  const rows = parseKeywordList(
    payload([flat("crm pricing", 10), flat("how to pick a crm", 50), flat("CRM Pricing", 99), null, {}])
  );
  assert.deepEqual(
    rows.map((row) => [row.keyword, row.monthly, row.intent]),
    [
      ["how to pick a crm", 50, "informational"],
      ["crm pricing", 10, "informational"]
    ]
  );
  const questions = parseKeywordList(payload([flat("crm pricing", 10), flat("what is a crm", 5)]), {
    questionsOnly: true
  });
  assert.deepEqual(
    questions.map((row) => row.keyword),
    ["what is a crm"]
  );
  assert.equal(isQuestion("whatever crm"), false);
  assert.equal(isQuestion("Is a CRM worth it"), true);
  assert.ok(new RegExp(QUESTION_REGEX).test("how to pick a crm"));
});

test("question filter: every kept row starts with a question word and none is dropped twice", () => {
  const words = ["how", "what", "crm", "best", "is", "why", "whatever"];
  fc.assert(
    fc.property(
      fc.array(fc.tuple(fc.constantFrom(...words), fc.string({ maxLength: 8 }), fc.nat(1000)), { maxLength: 40 }),
      (rows) => {
        const items = rows.map(([first, rest, volume]) => flat(`${first} ${rest}`, volume));
        const kept = parseKeywordList(payload(items), { questionsOnly: true });
        assert.ok(kept.every((row) => isQuestion(row.keyword)));
        const keys = kept.map((row) => row.keyword.toLowerCase());
        assert.equal(new Set(keys).size, keys.length);
        for (let i = 1; i < kept.length; i += 1) assert.ok((kept[i - 1].monthly ?? -1) >= (kept[i].monthly ?? -1));
      }
    )
  );
});

test("top pages sort by traffic, count top-3 and top-10, and drop bad URLs", () => {
  const pages = parseTopPages(
    payload([
      {
        page_address: "https://a.com/x",
        metrics: { organic: { etv: 10, count: 4, pos_1: 1, pos_2_3: 1, pos_4_10: 2 } }
      },
      { page_address: "https://a.com/y", metrics: { organic: { etv: 90, count: 9, pos_1: 0, pos_2_3: 2 } } },
      { page_address: "javascript:alert(1)", metrics: { organic: { etv: 999 } } },
      { page_address: "https://a.com/x", metrics: { organic: { etv: 1 } } }
    ])
  );
  assert.deepEqual(
    pages.map((row) => [row.url, row.traffic, row.top3, row.top10]),
    [
      ["https://a.com/y", 90, 2, 2],
      ["https://a.com/x", 10, 2, 4]
    ]
  );
});

test("domain overview joins the current snapshot with monthly history in order", () => {
  const overview = parseDomainOverview(
    payload([
      {
        metrics: {
          organic: { etv: 500, count: 80, pos_1: 3, pos_2_3: 4, pos_4_10: 10, is_new: 6, is_lost: 2 },
          paid: { etv: 5, count: 1 }
        }
      }
    ]),
    payload([
      { year: 2026, month: 11, metrics: { organic: { etv: 480, count: 78 } } },
      { year: 2026, month: 1, metrics: { organic: { etv: 300, count: 50 } } },
      { year: "x" }
    ])
  );
  assert.deepEqual(overview.organic, {
    traffic: 500,
    keywords: 80,
    top3: 7,
    top10: 17,
    trafficValue: null,
    newKeywords: 6,
    lostKeywords: 2
  });
  assert.deepEqual(
    overview.history.map((row) => row.month),
    ["2026-01", "2026-11"]
  );
  assert.deepEqual(parseDomainOverview(null, null), {
    organic: {
      traffic: null,
      keywords: null,
      top3: 0,
      top10: 0,
      trafficValue: null,
      newKeywords: null,
      lostKeywords: null
    },
    paid: { traffic: null, keywords: null },
    history: []
  });
});

test("each new lookup calls its endpoint once, charges the allowance, and is cached per seed or domain", async () => {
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
    const path = String(url).replace("https://api.dataforseo.com/v3", "");
    calls.push([path, task]);
    if (path.includes("relevant_pages"))
      return Response.json(payload([{ page_address: "https://rival.com/p", metrics: { organic: { etv: 7 } } }]));
    if (path.includes("domain_rank_overview")) return Response.json(payload([{ metrics: { organic: { etv: 70 } } }]));
    if (path.includes("historical_rank_overview")) return Response.json(payload([]));
    return Response.json(payload([flat("how does crm work", 30), flat("crm tools", 90)]));
  };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  const now = Date.parse("2026-12-06T10:00:00Z");
  const run = (input) => keywordResearch(env, who, { market: "US", ...input }, { fetcher, now });

  const questions = await run({ mode: "questions", seed: "crm" });
  assert.deepEqual(
    questions.keywords.map((row) => row.keyword),
    ["how does crm work"]
  );
  const suggestions = await run({ mode: "suggestions", seed: "crm" });
  assert.equal(suggestions.keywords.length, 2, "questions and suggestions are cached apart");
  await run({ mode: "ideas", seed: "crm" });
  assert.equal((await run({ mode: "ideas", seed: "CRM" })).cached, true);
  const pages = await run({ mode: "top_pages", target: "rival.com" });
  assert.equal(pages.pages[0].url, "https://rival.com/p");
  const overview = await run({ mode: "overview", target: "rival.com" });
  assert.equal(overview.overview.organic.traffic, 70);

  assert.deepEqual(
    calls.map(([path]) => path),
    [
      "/dataforseo_labs/google/keyword_suggestions/live",
      "/dataforseo_labs/google/keyword_suggestions/live",
      "/dataforseo_labs/google/keyword_ideas/live",
      "/dataforseo_labs/google/relevant_pages/live",
      "/dataforseo_labs/google/domain_rank_overview/live",
      "/dataforseo_labs/google/historical_rank_overview/live"
    ]
  );
  assert.deepEqual(calls[0][1].filters, ["keyword", "regex", QUESTION_REGEX]);
  assert.deepEqual(calls[2][1].keywords, ["crm"]);
  const spent = await db
    .prepare("SELECT SUM(usd) AS usd FROM vendor_spend WHERE owner_email = ? AND length(month) = 7")
    .bind("pro@x.co")
    .first();
  assert.ok(Math.abs(spent.usd - (0.024 * 4 + DOMAIN_OVERVIEW_COST_USD)) < 1e-9, String(spent.usd));
});
