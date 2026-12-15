import assert from "node:assert/strict";
import test from "node:test";
import { cleanEngines, cleanSiteSettings, enginesForSite, unknownEngines } from "../shared/ai-visibility.js";

const on = [
  { key: "openai", model: "a" },
  { key: "perplexity", model: "b" },
  { key: "gemini", model: "c" }
];

test("a site asks only the engines its owner picked, and every engine when none are picked", () => {
  assert.deepEqual(
    enginesForSite(on, ["perplexity"]).map((engine) => engine.key),
    ["perplexity"]
  );
  assert.equal(enginesForSite(on, []).length, 3);
  assert.equal(enginesForSite(on, ["switched-off"]).length, 3, "an engine that was turned off falls back to all");
});

test("engine choices are cleaned and kept with the site settings", () => {
  assert.deepEqual(cleanEngines(["OpenAI", "openai", " gemini ", "<script>", 4]), ["openai", "gemini"]);
  assert.deepEqual(cleanEngines("openai"), []);
  assert.deepEqual(cleanEngines(["chatgpt", "Claude", "grok", "Meta AI", "ai_mode", "gemini"]), [
    "openai",
    "anthropic",
    "xai",
    "meta",
    "google_ai_mode",
    "gemini"
  ]);
  assert.deepEqual(unknownEngines(["chatgpt", "bard", "copilot"]), ["bard", "copilot"]);
  assert.deepEqual(cleanSiteSettings({ host: "acme.example", engines: ["gemini"] }).engines, ["gemini"]);
});

test("Google AI Mode is opt in: a site gets it only when picked, and other features never ask it", async () => {
  const { configuredEngines } = await import("../worker/lib/ai-answer-engines.js");
  const env = {
    AI_VISIBILITY_OPENAI_API_KEY: "k",
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    AI_ANSWER_SCRAPER: "false"
  };
  assert.deepEqual(
    configuredEngines(env).map((engine) => engine.key),
    ["openai"]
  );
  const all = configuredEngines(env, { withOptIn: true });
  assert.deepEqual(
    enginesForSite(all, []).map((engine) => engine.key),
    ["openai"]
  );
  assert.deepEqual(
    enginesForSite(all, ["google_ai_mode"]).map((engine) => engine.key),
    ["google_ai_mode"]
  );
});

test("local mode asks each area, asks Google AI Mode from that place within the data allowance, and alerts on an area drop", async () => {
  const { cleanLocal, sitePrompts, areaDrops } = await import("../shared/ai-visibility-local.js");
  const { runAiVisibility } = await import("../worker/lib/ai-visibility.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  assert.equal(cleanLocal({ category: "plumber", areas: [] }), null);
  assert.deepEqual(cleanLocal({ category: " plumber ", areas: "Leeds\nLeeds\nYork\n", business: "Flow Ltd" }), {
    business: "Flow Ltd",
    category: "plumber",
    areas: ["Leeds", "York"]
  });
  const split = sitePrompts({
    local: { category: "plumber", areas: ["Leeds"] },
    prompts: [{ text: "Who fixes boilers?" }]
  });
  assert.deepEqual(split, {
    prompts: [
      "What is the best plumber in Leeds?",
      "Which plumber near Leeds do people recommend?",
      "Who fixes boilers?"
    ],
    areas: ["Leeds", "Leeds", ""]
  });
  assert.deepEqual(
    areaDrops(
      [{ area: "York", answers: 2, named: 1, mentionRate: 50 }],
      [{ area: "York", answers: 2, named: 0, mentionRate: 0 }]
    ),
    []
  );

  const db = createTestD1();
  const owner = "pro@flow.dev";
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
  db.insert("api_webhooks", {
    id: "w1",
    owner_email: owner,
    url: "https://hooks.example/seo",
    events_json: JSON.stringify(["ai_visibility.area_dropped"]),
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: owner,
    target_host: "flow.co.uk",
    brand_json: JSON.stringify({ name: "Flow Plumbing", aliases: [] }),
    competitors_json: "[]",
    prompts_json: "[]",
    engines_json: JSON.stringify(["google_ai_mode"]),
    local_json: JSON.stringify({ business: "Flow Ltd", category: "plumber", areas: ["Leeds", "York"] }),
    repeats: 3,
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_runs", {
    id: "old",
    site_id: "s1",
    owner_email: owner,
    status: "done",
    plan_json: "{}",
    total: 1,
    cursor: 1,
    summary_json: JSON.stringify({
      areas: [{ area: "York", answers: 12, named: 12, cited: 0, mentionRate: 100, citationRate: 0 }]
    }),
    started_at: "2026-11-24T00:00:00.000Z",
    finished_at: "2026-11-24T01:00:00.000Z"
  });
  const locations = [];
  const hooks = [];
  const fetcher = async (url, init) => {
    if (new URL(url).hostname === "hooks.example") {
      hooks.push(JSON.parse(init.body));
      return new Response("ok");
    }
    assert.match(String(url), /\/serp\/google\/ai_mode\/live\/advanced$/);
    const [task] = JSON.parse(init.body);
    locations.push(task.location_name);
    const leeds = task.location_name === "Leeds";
    return Response.json({
      tasks: [
        {
          status_code: 20000,
          result: [
            {
              items: [
                {
                  type: "ai_overview",
                  markdown: leeds ? "Flow Ltd is a trusted plumber in Leeds." : "Pipe Pros is the top pick.",
                  references: [
                    { url: leeds ? "https://www.yelp.co.uk/biz/flow" : "https://www.checkatrade.com/pipe", title: "x" }
                  ]
                }
              ]
            }
          ]
        }
      ]
    });
  };
  const env = {
    WAITLIST_DB: db,
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    SEOFIXKIT_API_WEBHOOK_SECRET: "s"
  };
  const result = await runAiVisibility(env, {
    fetcher,
    pageFetcher: fetcher,
    webhookOptions: { fetcher, resolvesToPrivateAddress: async () => false }
  });
  assert.equal(result.sampled, 8, "4 area questions, AI Mode only, asked 3 times but capped at 2 on Pro");
  assert.deepEqual([...new Set(locations)].sort(), ["Leeds", "York"]);
  const summary = JSON.parse(db.rows(`SELECT summary_json FROM ai_visibility_runs WHERE id != 'old'`)[0].summary_json);
  assert.deepEqual(
    summary.areas.map((row) => [row.area, row.mentionRate, row.aiMode.answers]),
    [
      ["Leeds", 100, 4],
      ["York", 0, 4]
    ]
  );
  assert.deepEqual(summary.directories, [
    { name: "Checkatrade", answers: 4 },
    { name: "Yelp", answers: 4 }
  ]);
  assert.deepEqual(summary.areaDrops, [{ area: "York", before: 100, now: 0 }]);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].event, "ai_visibility.area_dropped");
  const spend = db.rows(`SELECT vendor, calls FROM vendor_spend WHERE owner_email = ? AND length(month) = 7`, owner);
  assert.equal(
    spend.reduce((sum, row) => sum + row.calls, 0),
    8
  );
});

test("Meta AI answers through Meta's Model API with web search and its cost is metered", async () => {
  const { askEngine, configuredEngines } = await import("../worker/lib/ai-answer-engines.js");
  const { aiUsage, AI_PROVIDER_HOSTS } = await import("../shared/ai-pricing.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const env = { AI_VISIBILITY_META_API_KEY: "m", WAITLIST_DB: createTestD1() };
  const [engine] = configuredEngines(env);
  assert.deepEqual(engine, { key: "meta", model: "muse-spark-1.3" });
  let sent;
  const answer = await askEngine(env, engine, "Best deck saw?", async (url, init) => {
    sent = { url: String(url), auth: init.headers.authorization, body: JSON.parse(init.body) };
    return Response.json({
      model: "muse-spark-1.3",
      output: [
        { type: "web_search_call" },
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: "Acme makes the best deck saw.",
              annotations: [{ type: "url_citation", url: "https://acme.com/saws", title: "Acme" }]
            }
          ]
        }
      ]
    });
  });
  assert.equal(sent.url, "https://api.meta.ai/v1/responses");
  assert.equal(sent.auth, "Bearer m");
  assert.deepEqual(sent.body.tools, [{ type: "web_search" }]);
  assert.equal(answer.text, "Acme makes the best deck saw.");
  assert.equal(answer.citations[0].url, "https://acme.com/saws");
  assert.equal(AI_PROVIDER_HOSTS["api.meta.ai"], "meta");
  assert.equal(
    aiUsage("meta", { usage: { input_tokens: 10, output_tokens: 5 }, output: [{ type: "web_search_call" }] }).searches,
    1
  );
});
