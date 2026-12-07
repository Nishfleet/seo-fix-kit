import assert from "node:assert/strict";
import { test } from "node:test";
import { DOMAIN_MODES, parsePaidKeywords } from "../shared/research-data.js";
import { keywordResearch } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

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

const paidItem = (keyword, volume, cpc, extra = {}) => ({
  keyword_data: { keyword, keyword_info: { search_volume: volume, cpc, competition_level: "HIGH" } },
  ranked_serp_element: {
    serp_item: {
      type: "paid",
      rank_group: 1,
      url: "https://rival.com/demo",
      title: "  Rival CRM  Free Trial ",
      description: "Try it free for 14 days.",
      etv: 120,
      ...extra
    }
  }
});

const payload = (items) => ({
  tasks: [{ status_code: 20000, result: [{ total_count: 42, metrics: { paid: { count: 42, etv: 900 } }, items }] }]
});

test("rival paid keywords come from ranked_keywords with paid items, with ad text, CPC and estimated spend", async () => {
  assert.ok(DOMAIN_MODES.includes("paid"));
  const rows = parsePaidKeywords(
    payload([
      paidItem("crm software", 9000, 12.5, { estimated_paid_traffic_cost: 1400 }),
      paidItem("crm demo", 400, 8),
      paidItem("CRM software", 9000, 12.5)
    ])
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(
    { ...rows[0] },
    {
      keyword: "crm software",
      monthly: 9000,
      competition: "high",
      cpc: 12.5,
      difficulty: null,
      intent: null,
      position: 1,
      url: "https://rival.com/demo",
      title: "Rival CRM Free Trial",
      description: "Try it free for 14 days.",
      traffic: 120,
      spend: 1400
    }
  );
  assert.equal(rows[1].spend, 960, "spend falls back to clicks times CPC");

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
  const sent = [];
  const fetcher = async (url, init) => {
    sent.push({ url: String(url), task: JSON.parse(String(init.body))[0] });
    return Response.json(payload([paidItem("crm software", 9000, 12.5)]));
  };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  const now = Date.parse("2026-12-07T10:00:00Z");
  const research = await keywordResearch(
    env,
    who,
    { mode: "paid", target: "rival.com", market: "US" },
    { fetcher, now }
  );
  assert.equal(research.mode, "paid");
  assert.deepEqual(research.size, { keywords: 42, traffic: 900 });
  assert.equal(research.keywords[0].title, "Rival CRM Free Trial");
  assert.match(sent[0].url, /\/dataforseo_labs\/google\/ranked_keywords\/live$/);
  assert.deepEqual(sent[0].task.item_types, ["paid"]);
  assert.equal(sent[0].task.target, "rival.com");
  const again = await keywordResearch(env, who, { mode: "paid", target: "rival.com", market: "US" }, { fetcher, now });
  assert.equal(again.cached, true);
  assert.equal(sent.length, 1, "a second look within the cache window costs nothing");
  const organic = await keywordResearch(
    env,
    who,
    { mode: "ranked", target: "rival.com", market: "US" },
    { fetcher, now }
  );
  assert.equal(organic.mode, "ranked");
  assert.equal(sent.at(-1).task.item_types, undefined, "organic lookups keep their own cache and request");
});
