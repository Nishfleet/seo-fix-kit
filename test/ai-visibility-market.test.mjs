import assert from "node:assert/strict";
import test from "node:test";
import { askMarket, currentMarketRuns } from "../shared/ai-visibility-market.js";
import { askEngine } from "../worker/lib/ai-answer-engines.js";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { createTestD1 } from "./support/d1.mjs";

const openAiReply = {
  output: [{ type: "message", content: [{ type: "output_text", text: "Trailco is a good pick." }] }]
};

function capture(reply) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return Response.json(reply);
  };
  return { calls, fetcher };
}

test("a search country maps to each engine's location setting, and a persona place wins", async () => {
  assert.deepEqual(askMarket("gb"), { country: "GB", languageCode: "en", locationCode: 2826 });
  assert.deepEqual(askMarket("DE"), { country: "DE", languageCode: "de", locationCode: 2276 });
  assert.equal(askMarket("ZZ"), null);
  const env = {
    AI_VISIBILITY_OPENAI_API_KEY: "k",
    AI_VISIBILITY_ANTHROPIC_API_KEY: "k",
    AI_VISIBILITY_PERPLEXITY_API_KEY: "k",
    BRAVE_SEARCH_API_KEY: "k",
    WAITLIST_DB: createTestD1()
  };
  const gb = { market: askMarket("GB"), location: "" };

  const openai = capture(openAiReply);
  await askEngine(env, { key: "openai", model: "gpt-5-mini" }, "Best trail shoes", openai.fetcher, gb);
  assert.deepEqual(openai.calls[0].body.tools, [
    { type: "web_search", user_location: { type: "approximate", country: "GB" } }
  ]);
  await askEngine(env, { key: "openai", model: "gpt-5-mini" }, "Best trail shoes", openai.fetcher, {
    ...gb,
    location: "Leeds"
  });
  assert.deepEqual(openai.calls[1].body.tools, [{ type: "web_search" }], "a persona place overrides the country");

  const claude = capture({ content: [{ type: "text", text: "Trailco." }] });
  await askEngine(env, { key: "anthropic", model: "claude-opus-5-5" }, "Best trail shoes", claude.fetcher, gb);
  assert.deepEqual(claude.calls[0].body.tools[0].user_location, { type: "approximate", country: "GB" });

  const perplexity = capture(openAiReply);
  await askEngine(env, { key: "perplexity", model: "perplexity/sonar" }, "Best trail shoes", perplexity.fetcher, gb);
  assert.deepEqual(perplexity.calls[0].body.tools, [{ type: "web_search", user_location: { country: "GB" } }]);

  const brave = capture({ web: { results: [] } });
  await askEngine(env, { key: "brave", model: "brave-web-search" }, "Best trail shoes", brave.fetcher, gb);
  assert.equal(new URL(brave.calls[0].url).searchParams.get("country"), "GB");
});

test("currentMarketRuns keeps only checks asked from the latest country", () => {
  const runs = [
    { status: "running", summary: null },
    { status: "done", summary: { market: "DE" } },
    { status: "done", summary: { market: "GB" } },
    { status: "done", summary: {} }
  ];
  assert.deepEqual(
    currentMarketRuns(runs).map((run) => (run.summary ? run.summary.market || "none" : "running")),
    ["running", "DE", "none"]
  );
});

const byEngine = (rows) => [...rows].sort((a, b) => String(b.engine).localeCompare(String(a.engine)));

test("a .co.uk site asks from the United Kingdom, then from Germany once the owner picks it", async () => {
  const db = createTestD1();
  const owner = "pro@trailco.dev";
  const at = "2026-12-01T00:00:00.000Z";
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: owner,
    target_host: "trailco.co.uk",
    brand_json: JSON.stringify({ name: "Trailco", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify([{ text: "Best trail shoes" }]),
    engines_json: JSON.stringify(["openai", "google_ai_mode"]),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  const asked = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    if (String(url).includes("dataforseo")) {
      asked.push({ engine: "ai_mode", location: body[0].location_code, language: body[0].language_code });
      return Response.json({
        tasks: [
          {
            status_code: 20000,
            result: [{ items: [{ type: "ai_overview", markdown: "Trailco is a pick.", references: [] }] }]
          }
        ]
      });
    }
    if (body.tools) asked.push({ engine: "openai", country: body.tools[0].user_location?.country });
    return Response.json(openAiReply);
  };
  const env = {
    WAITLIST_DB: db,
    AI_VISIBILITY_OPENAI_API_KEY: "k",
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    AI_ANSWER_SCRAPER: "false"
  };
  const options = { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } };

  await runAiVisibility(env, options);
  assert.deepEqual(byEngine(asked), [
    { engine: "openai", country: "GB" },
    { engine: "ai_mode", location: 2826, language: "en" }
  ]);
  const first = db.rows(`SELECT summary_json FROM ai_visibility_runs WHERE status = 'done'`);
  assert.equal(JSON.parse(first[0].summary_json).market, "GB");
  assert.deepEqual(
    db.rows(`SELECT DISTINCT market FROM ai_visibility_samples`).map((row) => row.market),
    ["GB"]
  );

  db.insert("rank_device_sites", {
    owner_email: owner,
    site_domain: "trailco.co.uk",
    devices: "desktop",
    market: "DE",
    updated_at: at
  });
  db.rows(`UPDATE ai_visibility_sites SET next_run_at = ? WHERE id = 's1'`, at);
  asked.length = 0;
  await runAiVisibility(env, options);
  assert.deepEqual(byEngine(asked), [
    { engine: "openai", country: "DE" },
    { engine: "ai_mode", location: 2276, language: "de" }
  ]);
  const runs = db
    .rows(`SELECT status, summary_json FROM ai_visibility_runs ORDER BY started_at DESC, rowid DESC`)
    .map((row) => ({ status: row.status, summary: JSON.parse(row.summary_json) }));
  assert.deepEqual(
    currentMarketRuns(runs).map((run) => run.summary.market),
    ["DE"],
    "the trend never mixes the UK and German checks"
  );
});

test("explore asks from the host's search country, or the country sent, and says which", async () => {
  const { createHash } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const owner = "agent@trailco.dev";
  const at = new Date().toISOString();
  const secret = "sfk_test_agent_key_market01234";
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
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const ask = async (body) =>
    (
      await app.fetch(
        new Request("https://seofixkit.com/v1/ai-visibility/explore", {
          method: "POST",
          headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
          body: JSON.stringify({ prompt: "Best trail shoes?", engines: ["openai"], ...body })
        }),
        env,
        { waitUntil() {}, passThroughOnException() {} }
      )
    ).json();
  assert.equal((await ask({ host: "trailco.co.uk" })).estimate.askedFrom, "GB");
  assert.equal((await ask({ host: "trailco.co.uk", country: "de" })).estimate.askedFrom, "DE");
  assert.equal((await ask({})).estimate.askedFrom, null, "no host and no country asks without a location");
  assert.equal((await ask({ country: "ZZ" })).field, "country");
  const realFetch = globalThis.fetch;
  const tools = [];
  globalThis.fetch = async (_url, init) => {
    tools.push(JSON.parse(init.body).tools);
    return Response.json(openAiReply);
  };
  try {
    const asked = await ask({ host: "trailco.co.uk", confirm: true });
    assert.equal(asked.answers[0].engine, "openai");
    assert.deepEqual(tools[0], [{ type: "web_search", user_location: { type: "approximate", country: "GB" } }]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
