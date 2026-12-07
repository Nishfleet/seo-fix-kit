import assert from "node:assert/strict";
import { test } from "node:test";
import { appIdFrom, parseAppKeywords, parseYoutubeSuggestions } from "../shared/engine-keywords.js";
import { engineKeywords } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const payload = (items) => ({ tasks: [{ status_code: 20000, result: [{ items }] }] });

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

function proEnv() {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  return { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db };
}

const who = { ownerEmail: "pro@x.co", accessMode: "" };
const now = Date.parse("2026-12-07T10:00:00Z");

test("app ids come from store links or bare ids, and anything else is refused", () => {
  assert.equal(appIdFrom("app_store", "https://apps.apple.com/us/app/slack/id618783545?mt=8"), "618783545");
  assert.equal(appIdFrom("app_store", "618783545"), "618783545");
  assert.equal(appIdFrom("app_store", "slack"), "");
  assert.equal(appIdFrom("google_play", "https://play.google.com/store/apps/details?id=com.Slack&hl=en"), "com.Slack");
  assert.equal(appIdFrom("google_play", "com.example.app"), "com.example.app");
  assert.equal(appIdFrom("google_play", "https://evil.example/"), "");
});

test("YouTube suggestions keep their order without the seed or repeats; app rows sort by volume", () => {
  const rows = parseYoutubeSuggestions(
    payload([
      { suggestion: "lofi" },
      { suggestion: "lofi hip hop" },
      { suggestion: "Lofi Hip Hop" },
      { suggestion: "lofi girl" }
    ]),
    "lofi"
  );
  assert.deepEqual(
    rows.map((row) => [row.keyword, row.order, row.monthly]),
    [
      ["lofi hip hop", 1, null],
      ["lofi girl", 2, null]
    ]
  );
  const apps = parseAppKeywords(
    payload([
      {
        keyword_data: { keyword: "chat", keyword_info: { search_volume: 50 } },
        ranked_serp_element: { serp_item: { rank_group: 3 } }
      },
      {
        keyword_data: { keyword: "team chat", keyword_info: { search_volume: 900 } },
        ranked_serp_element: { serp_item: { rank_group: 1 } }
      },
      { keyword_data: {} }
    ])
  );
  assert.deepEqual(
    apps.map((row) => [row.keyword, row.monthly, row.position]),
    [
      ["team chat", 900, 1],
      ["chat", 50, 3]
    ]
  );
});

test("each engine calls its own endpoint once per market and seed, and is cached", async () => {
  const env = proEnv();
  const calls = [];
  const fetcher = async (url, init) => {
    const [task] = JSON.parse(String(init.body));
    const path = String(url).replace("https://api.dataforseo.com/v3", "");
    calls.push([path, task]);
    if (path.includes("autocomplete")) return Response.json(payload([{ suggestion: "desk setup ideas" }]));
    if (path.includes("amazon"))
      return Response.json(
        payload([{ keyword_data: { keyword: "standing desk", keyword_info: { search_volume: 7000 } } }])
      );
    return Response.json(payload([{ keyword_data: { keyword: "notes", keyword_info: { search_volume: 10 } } }]));
  };
  const run = (mode, query) => engineKeywords(env, who, { mode, query, market: "US" }, { fetcher, now });
  assert.equal((await run("amazon", "Standing Desk")).keywords[0].monthly, 7000);
  assert.equal((await run("youtube", "desk setup")).keywords[0].keyword, "desk setup ideas");
  assert.equal((await run("app_store", "618783545")).keywords[0].keyword, "notes");
  assert.equal((await run("google_play", "com.example.app")).app, "com.example.app");
  assert.equal((await run("amazon", "standing desk")).cached, true);
  assert.deepEqual(
    calls.map(([path]) => path),
    [
      "/dataforseo_labs/amazon/related_keywords/live",
      "/serp/google/autocomplete/live/advanced",
      "/dataforseo_labs/apple/keywords_for_app/live",
      "/dataforseo_labs/google/keywords_for_app/live"
    ]
  );
  assert.equal(calls[0][1].keyword, "standing desk");
  assert.equal(calls[1][1].client, "youtube");
  assert.equal(calls[2][1].app_id, "618783545");
  assert.equal(calls[2][1].location_code, 2840);
});
