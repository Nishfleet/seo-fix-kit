import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import {
  AMAZON_SEARCH_KEYWORD_LIMITS,
  AMAZON_SEARCH_MARKETS,
  DATAFORSEO_AMAZON_LANGUAGES,
  amazonSearchTask,
  matchAmazonSearch,
  parseAmazonSearch
} from "../shared/amazon-search.js";
import { KEYWORD_MARKETS } from "../shared/keyword-volume.js";
import { runAmazonSearchTracking } from "../worker/lib/amazon-search.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const OWNER = "owner@mats.example";
const REPORT_ID = "store-report-0001";
const stamp = new Date().toISOString();

const rating = (value, votes) => ({
  type: "rating_element",
  position: "right",
  rating_type: "Max5",
  value: String(value),
  votes_count: votes,
  rating_max: "5"
});

const product = (type, group, absolute, asin, title, extra = {}) => ({
  type,
  rank_group: group,
  rank_absolute: absolute,
  xpath: "/html[1]/body[1]/div[1]",
  domain: "www.amazon.com",
  title,
  url: `https://www.amazon.com/dp/${asin}`,
  image_url: "https://m.media-amazon.com/images/I/x.jpg",
  bought_past_month: 1000,
  price_from: 29.99,
  price_to: null,
  currency: "USD",
  special_offers: null,
  data_asin: asin,
  rating: rating(4.6, 1200),
  is_amazon_choice: false,
  is_best_seller: false,
  delivery_info: null,
  ...extra
});

function serpPayload(keyword) {
  return {
    version: "0.1.20250101",
    status_code: 20000,
    status_message: "Ok.",
    cost: 0.0033,
    tasks_count: 1,
    tasks_error: 0,
    tasks: [
      {
        id: "12345678-0000-0000-0000-000000000000",
        status_code: 20000,
        status_message: "Ok.",
        cost: 0.0033,
        result_count: 1,
        path: ["v3", "merchant", "amazon", "products", "live", "advanced"],
        data: { api: "merchant", function: "products", se: "amazon", keyword, location_code: 2840 },
        result: [
          {
            keyword,
            type: "shopping",
            se_domain: "amazon.com",
            location_code: 2840,
            language_code: "en_US",
            check_url: `https://www.amazon.com/s/?field-keywords=${encodeURIComponent(keyword)}&language=en_US`,
            datetime: "2026-12-21 10:00:00 +00:00",
            spell: null,
            item_types: ["amazon_paid", "amazon_serp", "editorial_recommendations", "related_searches"],
            se_results_count: 3000,
            categories: ["Sports & Outdoors"],
            items_count: 6,
            items: [
              product("amazon_paid", 1, 1, "B0RIVAL001", "Gaiam Premium Yoga Mat 6mm"),
              product("amazon_serp", 1, 2, "B0RIVAL002", "Manduka PRO Yoga Mat", { is_best_seller: true }),
              product("amazon_paid", 2, 3, "B0OWNAD001", "Acme Cork Yoga Mat, Non Slip"),
              {
                type: "editorial_recommendations",
                rank_group: 1,
                rank_absolute: 4,
                items: [{ type: "amazon_serp_element", data_asin: "B0EDITOR01", title: "Editor pick" }]
              },
              product("amazon_serp", 2, 5, "B0RIVAL003", "Gaiam Essentials Thick Yoga Mat"),
              product("amazon_serp", 3, 6, "B0OWNMAT01", "Cork and natural rubber mat for hot yoga, 4mm", {
                is_amazon_choice: true
              }),
              { type: "related_searches", rank_group: 1, rank_absolute: 7, items: ["cork yoga mat"] }
            ]
          }
        ]
      }
    ]
  };
}

test("the documented Amazon Products shape becomes ranks, our listings and page-1 rival brands", () => {
  assert.deepEqual(amazonSearchTask("yoga mat", "UK"), {
    keyword: "yoga mat",
    location_code: 2826,
    language_code: "en_GB",
    depth: 100
  });
  const parsed = parseAmazonSearch(serpPayload("yoga mat"));
  assert.equal(parsed.items.length, 5, "only amazon_serp and amazon_paid items are listings");
  assert.equal(parsed.domain, "amazon.com");
  assert.equal(parsed.items[0].sponsored, true);
  assert.equal(parsed.items[0].rating, 4.6);
  const match = matchAmazonSearch(parsed, {
    asins: ["b0ownmat01"],
    brands: ["Acme"],
    titles: []
  });
  assert.equal(match.organicRank, 3, "organic rank counts organic listings only");
  assert.equal(match.sponsoredRank, 2);
  assert.equal(match.bestPosition, 3);
  assert.deepEqual(
    match.ours.map((row) => [row.asin, row.sponsored, row.matchedBy]),
    [
      ["B0OWNAD001", true, "brand"],
      ["B0OWNMAT01", false, "asin"]
    ]
  );
  assert.deepEqual(match.pageOne, { organic: 1, sponsored: 1 });
  assert.deepEqual(
    match.rivals.map((row) => [row.brand, row.organic, row.sponsored, row.best]),
    [
      ["Gaiam", 1, 1, 1],
      ["Manduka", 1, 0, 2]
    ]
  );
  const byTitle = matchAmazonSearch(parsed, { titles: ["Cork and Natural Rubber Mat for Hot Yoga"] });
  assert.equal(byTitle.organicRank, 3);
  assert.equal(byTitle.ours[0].matchedBy, "title");
  const absent = matchAmazonSearch(parsed, { brands: ["Nobody"] });
  assert.equal(absent.organicRank, null);
  assert.equal(absent.sponsoredRank, null);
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

function seedKey(db, email) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: email,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  return secret;
}

function world({ paid = true } = {}) {
  const db = createTestD1();
  db.insert("audit_reports", {
    id: REPORT_ID,
    url: "https://mats.example/",
    origin: "https://mats.example",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ id: REPORT_ID, url: "https://mats.example/" }),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "s"
  });
  if (paid)
    db.insert("offer_entitlements", {
      id: "ent-1",
      owner_email: OWNER,
      offer_key: "proof_monitoring",
      status: "active",
      created_at: stamp,
      updated_at: stamp
    });
  const env = { WAITLIST_DB: db, REPORTS: memoryBucket(), DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" };
  const key = seedKey(db, OWNER);
  const api = (path, { method = "GET", body } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: {
          authorization: `Bearer ${key}`,
          accept: "application/json, text/event-stream",
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, env, api };
}

function mockProvider() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url || input);
    if (!url.startsWith("https://api.dataforseo.com/")) return original(input, init);
    const [task] = JSON.parse(init.body);
    calls.push({ url, task });
    return new Response(JSON.stringify(serpPayload(task.keyword)), {
      headers: { "content-type": "application/json" }
    });
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

test("a store tracks Amazon keywords on the API, pays once per keyword and sees ranks and rivals", async () => {
  const { db, env, api } = world();
  const provider = mockProvider();
  try {
    const empty = await (await api(`/v1/audits/${REPORT_ID}/amazon-search`)).json();
    assert.equal(empty.ok, true);
    assert.equal(empty.limits.keywords, AMAZON_SEARCH_KEYWORD_LIMITS.proof_monitoring);
    assert.deepEqual(empty.keywords, []);

    const tooMany = Array.from({ length: 26 }, (_, index) => `mat ${index}`);
    const refused = await api(`/v1/audits/${REPORT_ID}/amazon-search`, { method: "PUT", body: { keywords: tooMany } });
    assert.equal(refused.status, 409);

    const saved = await api(`/v1/audits/${REPORT_ID}/amazon-search`, {
      method: "PUT",
      body: { keywords: ["yoga mat", "cork yoga mat", "Yoga Mat"], brands: ["Acme"], asins: ["B0OWNMAT01", "nope"] }
    });
    assert.equal(saved.status, 200);
    const savedBody = await saved.json();
    assert.deepEqual(savedBody.keywords, ["yoga mat", "cork yoga mat"]);
    assert.deepEqual(savedBody.asins, ["B0OWNMAT01"]);

    const checked = await (
      await api(`/v1/audits/${REPORT_ID}/amazon-search/check`, { method: "POST", body: {} })
    ).json();
    assert.equal(provider.calls.length, 2);
    assert.equal(provider.calls[0].url, "https://api.dataforseo.com/v3/merchant/amazon/products/live/advanced");
    assert.deepEqual(provider.calls[0].task, {
      keyword: "yoga mat",
      location_code: 2840,
      language_code: "en_US",
      depth: 100
    });
    const row = checked.results[0];
    assert.equal(row.latest.organicRank, 3);
    assert.equal(row.latest.sponsoredRank, 2);
    assert.equal(row.latest.rivals[0].brand, "Gaiam");
    assert.equal(checked.summary.organicTop10, 2);
    const spend = db.rows("SELECT vendor, calls, usd FROM vendor_spend WHERE owner_email = ?", OWNER);
    const amazon = spend.find((line) => line.vendor === "dataforseo-amazon-search");
    assert.ok(amazon && amazon.usd > 0, "the checks are charged to the owner's data allowance");

    await api(`/v1/audits/${REPORT_ID}/amazon-search/check`, { method: "POST", body: { keywords: ["yoga mat"] } });
    assert.equal(provider.calls.length, 2, "a keyword checked in the last 20 hours is not bought again");
    assert.equal(db.rows("SELECT id FROM amazon_search_checks").length, 2, "a repeat answer adds no history row");

    const mcp = await api("/mcp", {
      method: "POST",
      body: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "get_amazon_search", arguments: { audit_id: REPORT_ID } }
      }
    });
    const text = await mcp.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    const result = JSON.parse(data || text).result;
    assert.equal(result.isError, false);
    assert.equal(JSON.parse(result.content[0].text).results[1].latest.organicRank, 3);

    db.sqlite.prepare("UPDATE amazon_search_tracking SET due_at = ?").run("2000-01-01T00:00:00.000Z");
    const later = Date.now() + 2 * 86_400_000;
    assert.deepEqual(await runAmazonSearchTracking(env, { now: later }), { checked: 1 });
    assert.equal(provider.calls.length, 4, "the weekly check re-reads every tracked keyword");
    assert.equal(db.rows("SELECT id FROM amazon_search_checks").length, 4);
  } finally {
    provider.restore();
  }
});

test("Amazon search tracking is locked without a paid plan", async () => {
  const { api } = world({ paid: false });
  const read = await (await api(`/v1/audits/${REPORT_ID}/amazon-search`)).json();
  assert.equal(read.locked, true);
  const save = await api(`/v1/audits/${REPORT_ID}/amazon-search`, { method: "PUT", body: { keywords: ["mat"] } });
  assert.equal(save.status, 402);
  const check = await api(`/v1/audits/${REPORT_ID}/amazon-search/check`, { method: "POST", body: {} });
  assert.equal(check.status, 402);
});

test("every Amazon marketplace uses a language DataForSEO accepts and the country's Google criteria ID", () => {
  for (const [code, market] of Object.entries(AMAZON_SEARCH_MARKETS)) {
    assert.ok(DATAFORSEO_AMAZON_LANGUAGES.includes(market.language), `${code}: ${market.language}`);
    const keywordMarket = KEYWORD_MARKETS[code === "UK" ? "GB" : code];
    if (keywordMarket) assert.equal(market.location, keywordMarket.googleGeo, code);
    else assert.deepEqual([code, market.location], ["JP", 2392]);
  }
});
