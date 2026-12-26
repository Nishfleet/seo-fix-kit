import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  LLM_MENTIONS_COST_USD,
  aiVolumeCostUsd,
  mentionMarket,
  mentionTarget,
  parseAiVolumes,
  parseLlmMentions,
  withAiVolumes
} from "../shared/ai-prompt-demand.js";
import { aiSearchVolumes, llmMentions } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const payload = (result) => ({ tasks: [{ status_code: 20000, result: [result] }] });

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

function paidDb(owner) {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  return db;
}

const volumeReply = payload({
  items: [
    {
      keyword: "best trail shoes",
      ai_search_volume: 880,
      ai_monthly_searches: [
        { year: 2026, month: 11, ai_search_volume: 900 },
        { year: 2026, month: 10, ai_search_volume: 860 }
      ]
    },
    { keyword: "trail shoes for wide feet", ai_search_volume: null }
  ]
});

const metricsReply = payload({
  aggregated_metrics: {
    total: { mentions: 412, ai_search_volume: 23000 },
    platform: [{ key: "google", mentions: 412, ai_search_volume: 23000 }],
    sources_domain: [
      { key: "reddit.com", mentions: 40, ai_search_volume: 5000 },
      { key: "runnersworld.com", mentions: 90, ai_search_volume: 9000 }
    ],
    brand_entities_title: [{ key: "Rival", mentions: 120, ai_search_volume: 8000 }]
  }
});
const pagesReply = payload({
  items: [{ page: "https://trailco.co.uk/shoes", total: { mentions: 30, ai_search_volume: 2100 } }]
});
const newLostReply = payload({
  items: [
    { date: "2026-11-01 00:00:00 +00:00", new_mentions: 12, lost_mentions: 3 },
    { date: "2026-10-01 00:00:00 +00:00", new_mentions: 8, lost_mentions: 5 }
  ]
});

test("targets, platforms and replies are read the way the data provider sends them", () => {
  assert.deepEqual(mentionTarget("https://www.Rival.com/pricing"), {
    kind: "domain",
    value: "rival.com",
    element: { domain: "rival.com", include_subdomains: true }
  });
  assert.deepEqual(mentionTarget("  Trail   Co "), {
    kind: "brand",
    value: "Trail Co",
    element: { keyword: "Trail Co" }
  });
  assert.equal(mentionTarget(" "), null);
  assert.equal(mentionMarket("chat_gpt", "GB"), "US", "ChatGPT mention data is US only");
  assert.equal(mentionMarket("google", "GB"), "GB");
  assert.equal(aiVolumeCostUsd(25), 0.025);
  assert.deepEqual(parseAiVolumes(volumeReply)[0], {
    keyword: "best trail shoes",
    aiSearchVolume: 880,
    monthly: [
      { year: 2026, month: 10, aiSearchVolume: 860 },
      { year: 2026, month: 11, aiSearchVolume: 900 }
    ]
  });
  assert.deepEqual(
    withAiVolumes(["Best  trail shoes", "Trail shoes for wide feet", "Unknown"], parseAiVolumes(volumeReply)).map(
      (row) => [row.prompt, row.aiSearchVolume]
    ),
    [
      ["Best  trail shoes", 880],
      ["Trail shoes for wide feet", null],
      ["Unknown", null]
    ]
  );
  const parsed = parseLlmMentions({ metrics: metricsReply, pages: pagesReply, newLost: newLostReply });
  assert.deepEqual(parsed.total, { mentions: 412, aiSearchVolume: 23000 });
  assert.deepEqual(
    parsed.topSources.map((row) => row.key),
    ["runnersworld.com", "reddit.com"]
  );
  assert.equal(parsed.topPages[0].page, "https://trailco.co.uk/shoes");
  assert.deepEqual(
    parsed.newLost.map((row) => row.date),
    ["2026-10-01", "2026-11-01"]
  );
  assert.deepEqual(parseLlmMentions({ metrics: null, pages: null, newLost: null }).topPages, []);
});

test("AI search volumes and mentions are paid calls from the data allowance, then cached", async () => {
  const owner = "pro@trailco.dev";
  const db = paidDb(owner);
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db };
  const who = { ownerEmail: owner, accessMode: "" };
  const now = Date.parse("2026-12-07T10:00:00Z");
  const calls = [];
  const fetcher = async (url, init) => {
    const path = new URL(url).pathname;
    const [task] = JSON.parse(init.body);
    calls.push({ path, task });
    if (path.endsWith("keywords_search_volume/live")) return Response.json(volumeReply);
    if (path.endsWith("target_metrics/live")) return Response.json(metricsReply);
    if (path.endsWith("top_mentioned_pages/live")) return Response.json(pagesReply);
    if (path.endsWith("timeseries_new_lost/live")) return Response.json(newLostReply);
    return new Response("no", { status: 404 });
  };
  const volumes = await aiSearchVolumes(
    env,
    who,
    { keywords: ["Best trail shoes", "Trail shoes for wide feet"], market: "GB" },
    { fetcher, now }
  );
  assert.equal(volumes.keywords.length, 2);
  assert.deepEqual(calls[0].task, {
    keywords: ["best trail shoes", "trail shoes for wide feet"],
    location_code: 2826,
    language_code: "en"
  });
  const again = await aiSearchVolumes(
    env,
    who,
    { keywords: ["trail shoes for wide feet", "best trail shoes"], market: "GB" },
    { fetcher, now }
  );
  assert.equal(again.cached, true);
  assert.equal(calls.length, 1, "the same list is answered from cache");

  const target = mentionTarget("trailco.co.uk");
  const mentions = await llmMentions(env, who, { target, platform: "google", market: "GB" }, { fetcher, now });
  assert.equal(mentions.total.mentions, 412);
  assert.equal(mentions.market, "GB");
  const metricsCall = calls.find((call) => call.path.endsWith("target_metrics/live"));
  assert.deepEqual(metricsCall.task.target, [{ domain: "trailco.co.uk", include_subdomains: true }]);
  assert.equal(metricsCall.task.platform, "google");
  assert.equal(metricsCall.task.location_code, 2826);
  const newLostCall = calls.find((call) => call.path.endsWith("timeseries_new_lost/live"));
  assert.equal(newLostCall.task.date_from, "2026-06-10");
  assert.equal(
    (await llmMentions(env, who, { target, platform: "google", market: "GB" }, { fetcher, now })).cached,
    true
  );
  assert.equal(calls.length, 4);
  const spent = await db
    .prepare("SELECT SUM(usd) AS usd FROM vendor_spend WHERE owner_email = ? AND length(month) = 7")
    .bind(owner)
    .first();
  assert.ok(Math.abs(spent.usd - (aiVolumeCostUsd(2) + LLM_MENTIONS_COST_USD)) < 1e-9, String(spent.usd));
});

test("the mentions lookup shows the cost first, is off without the data provider, and answers on confirm", async () => {
  const { app } = await import("../worker/index.js");
  const owner = "agent@trailco.dev";
  const db = paidDb(owner);
  const at = new Date().toISOString();
  const secret = "sfk_test_agent_key_demand0123";
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_sites", {
    id: "11111111-1111-4111-8111-111111111111",
    owner_email: owner,
    target_host: "trailco.co.uk",
    brand_json: JSON.stringify({ name: "Trailco", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify([{ text: "Best trail shoes" }]),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  const post = async (env, path, body) => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    return { status: response.status, body: await response.json() };
  };
  const off = await post({ WAITLIST_DB: db }, "/v1/ai-visibility/mentions", { target: "rival.com" });
  assert.deepEqual([off.status, off.body.code], [503, "DATA_OFF"]);

  const env = { WAITLIST_DB: db, DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket() };
  const realFetch = globalThis.fetch;
  const paths = [];
  globalThis.fetch = async (url) => {
    const path = new URL(String(url)).pathname;
    paths.push(path);
    if (path.endsWith("keywords_search_volume/live")) return Response.json(volumeReply);
    if (path.endsWith("target_metrics/live")) return Response.json(metricsReply);
    if (path.endsWith("top_mentioned_pages/live")) return Response.json(pagesReply);
    return Response.json(newLostReply);
  };
  try {
    const estimate = await post(env, "/v1/ai-visibility/mentions", { target: "trailco.co.uk" });
    assert.equal(estimate.body.confirmRequired, true);
    assert.equal(estimate.body.estimate.askedFrom, "GB");
    assert.equal(estimate.body.estimate.costUsd, LLM_MENTIONS_COST_USD);
    assert.equal(paths.length, 0, "no paid call before confirm");
    const chat = await post(env, "/v1/ai-visibility/mentions", {
      target: "Rival",
      platform: "chat_gpt",
      country: "DE"
    });
    assert.equal(chat.body.estimate.askedFrom, "US");
    assert.equal((await post(env, "/v1/ai-visibility/mentions", { target: " " })).body.field, "target");
    const looked = await post(env, "/v1/ai-visibility/mentions", { target: "trailco.co.uk", confirm: true });
    assert.equal(looked.body.mentions.total.mentions, 412);
    assert.equal(paths.length, 3);
    const volumes = await post(env, "/v1/ai-visibility/sites/11111111-1111-4111-8111-111111111111/prompt-volumes", {
      keywords: ["Trail shoes for wide feet"]
    });
    assert.equal(volumes.status, 200);
    assert.equal(volumes.body.market, "GB");
    assert.deepEqual(
      volumes.body.volumes.map((row) => [row.prompt, row.aiSearchVolume]),
      [
        ["Best trail shoes", 880],
        ["Trail shoes for wide feet", null]
      ]
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a platform named like an Object property falls back to google", async () => {
  const { mentionPlatform } = await import("../shared/ai-prompt-demand.js");
  for (const value of ["constructor", "toString", "__proto__"]) assert.equal(mentionPlatform(value), "google");
  assert.equal(mentionPlatform("chat_gpt"), "chat_gpt");
});
