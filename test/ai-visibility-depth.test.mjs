import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DAILY_ANSWER_CAP,
  EXPLORE_DAILY_ANSWERS,
  buildRunItems,
  dailyRunItems,
  dailyView,
  citationFormat,
  findObjections,
  inclusionConsistency,
  listPageMentions,
  lossWithinNoise,
  lostCitations,
  marginOfError,
  trendMove,
  lostOverviewCitations,
  modelShifts,
  parseJudgeReply,
  planItem,
  promptIdeas,
  brandCategory,
  brandedPromptIdeas,
  promptVariants,
  askedPrompt,
  scoreSentiment
} from "../shared/ai-visibility-depth.js";
import { aiVisibilityRecommendations, summarizeRun } from "../shared/ai-visibility.js";
import { matchTopic, topicComparison } from "../shared/ai-visibility-topics.js";
import { askEngine } from "../worker/lib/ai-answer-engines.js";
import { typicalAnswerCostUsd } from "../shared/ai-pricing.js";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { createTestD1 } from "./support/d1.mjs";

const engines = (...keys) => keys.map((key) => ({ key, model: `${key}-m` }));

test("run items: every question reaches every engine once, repeats stay inside the cap and skip ranking engines", () => {
  for (let prompts = 1; prompts <= 25; prompts += 3) {
    for (const list of [engines("openai"), engines("openai", "brave", "gemini"), engines("brave")]) {
      for (const repeats of [1, 2, 3]) {
        for (const cap of [0, 10, 120, 300]) {
          const items = buildRunItems({ prompts, engines: list, repeats, cap });
          const base = items.filter((item) => item.r === 0);
          assert.equal(base.length, prompts * list.length, "the base pass is never cut");
          assert.ok(items.length <= Math.max(cap, prompts * list.length), "repeats never pass the cap");
          const keys = items.map((item) => `${item.p}:${item.e}:${item.r}`);
          assert.equal(new Set(keys).size, keys.length, "no answer is asked twice");
          assert.ok(items.every((item) => item.r < repeats));
          assert.ok(items.filter((item) => item.r > 0).every((item) => list[item.e].key !== "brave"));
        }
      }
    }
  }
  const plan = { prompts: ["a", "b"], engines: engines("openai", "gemini") };
  assert.deepEqual(
    [0, 1, 2, 3].map((index) => [planItem(plan, index).prompt, planItem(plan, index).engine.key]),
    [
      ["a", "openai"],
      ["a", "gemini"],
      ["b", "openai"],
      ["b", "gemini"]
    ],
    "runs started before items existed map indexes the old way"
  );
});

test("personas and places rotate across questions without adding answers", () => {
  const variants = promptVariants(5, ["agency owner", "an in-house marketer"], ["Austin"]);
  assert.equal(variants.length, 5);
  assert.deepEqual(variants[1], { persona: "an in-house marketer", place: "Austin" });
  assert.equal(askedPrompt("Best SEO tool?", variants[0]), "I'm an agency owner based in Austin. Best SEO tool?");
  assert.equal(askedPrompt("Best SEO tool?", variants[1]), "I'm an in-house marketer based in Austin. Best SEO tool?");
  assert.equal(askedPrompt("Best SEO tool?", { persona: "", place: "" }), "Best SEO tool?");
});

test("tone, objections and judge replies are read from the brand's own sentences", () => {
  const text =
    "Acme is the best pick for small teams and easy to set up. Rival is cheaper. However, Acme is expensive for agencies.";
  assert.equal(scoreSentiment(text, ["Acme"]), "mixed");
  assert.equal(scoreSentiment("Rival is great.", ["Acme"]), null);
  assert.equal(scoreSentiment("Acme is a trusted, reliable choice.", ["Acme"]), "positive");
  assert.deepEqual(findObjections(text, ["Acme"]), ["However, Acme is expensive for agencies."]);
  assert.deepEqual(
    parseJudgeReply(
      'Sure: {"sentiment":"negative","objections":["Pricey"],"wrongFacts":[{"claim":"No free trial","fact":"14-day free trial"},{"claim":"x"}]}'
    ),
    {
      sentiment: "negative",
      objections: ["Pricey"],
      wrongFacts: [{ claim: "No free trial", fact: "14-day free trial" }],
      aspects: []
    }
  );
  assert.equal(parseJudgeReply("no json here"), null);
  assert.equal(parseJudgeReply('{"sentiment":"ecstatic"}').sentiment, null);
});

test("lost citations: engine pairs that stopped citing, and AI Overview sources dropped since the last run", () => {
  const before = [
    { provider: "openai", prompt: "q1", cited: true },
    { provider: "gemini", prompt: "q1", cited: true },
    { provider: "openai", prompt: "q2", cited: false }
  ];
  const now = [
    { provider: "openai", prompt: "q1", cited: false, citedHosts: ["rival.com"] },
    { provider: "openai", prompt: "q1", cited: true, citedHosts: [] },
    { provider: "gemini", prompt: "q1", cited: false, citedHosts: ["g2.com", "rival.com"] },
    { provider: "openai", prompt: "q2", cited: false }
  ];
  assert.deepEqual(lostCitations(before, now), [
    { source: "gemini", prompt: "q1", replacedBy: ["g2.com", "rival.com"] }
  ]);
  assert.deepEqual(
    lostCitations(before, [{ provider: "gemini", prompt: "q1", error: "timeout" }]),
    [],
    "a failed answer is not a loss"
  );
  const snapshots = [
    { keyword: "saw", market: "us", checkedAt: "2026-12-01", aiSources: ["acme.com", "wiki.org"] },
    { keyword: "saw", market: "us", checkedAt: "2026-12-08", aiSources: ["wiki.org", "rival.com"] },
    { keyword: "drill", market: "us", checkedAt: "2026-12-01", aiSources: ["acme.com"] },
    { keyword: "drill", market: "us", checkedAt: "2026-12-02", aiSources: [] }
  ];
  assert.deepEqual(lostOverviewCitations(snapshots, "acme.com", "2026-12-05"), [
    { source: "google_aio", prompt: "saw", replacedBy: ["rival.com"] }
  ]);
});

test("summaries add tone, consistency, platforms, best-of lists and model shifts; recommendations act on them", () => {
  const site = { brand: { name: "Acme", host: "acme.com" }, competitors: [{ name: "Rival", host: "rival.com" }] };
  const sample = (provider, prompt, mentioned, extra = {}) => ({
    provider,
    prompt,
    mentioned,
    cited: false,
    position: mentioned ? 1 : null,
    competitors: [{ name: "Rival", mentioned: !mentioned }],
    citedHosts: [],
    citations: [],
    model: `${provider}-1`,
    ...extra
  });
  const samples = [
    sample("openai", "best saw", true, {
      depth: {
        sentiment: "negative",
        objections: ["Too pricey"],
        wrongFacts: [{ claim: "No trial", fact: "Free trial" }]
      }
    }),
    sample("openai", "best saw", false, {
      citations: [
        { url: "https://www.reddit.com/r/tools/comments/1/best_saw", title: "Best saw?" },
        { url: "https://blog.example/best-saws-2026", title: "The 10 best saws of 2026" }
      ],
      citedHosts: ["reddit.com", "blog.example"]
    }),
    sample("gemini", "best saw", true, { depth: { sentiment: "positive", objections: [], wrongFacts: [] } })
  ];
  const summary = summarizeRun(samples, site);
  assert.deepEqual(summary.prompts[0].providers.openai.answers, 2);
  assert.equal(summary.prompts[0].providers.openai.named, 1);
  assert.equal(summary.sentiment.negative, 1);
  assert.equal(summary.wrongFacts[0].claim, "No trial");
  assert.deepEqual(summary.consistency, { pairs: 1, answers: 2, inclusionRate: 50, always: 0, sometimes: 1, never: 0 });
  assert.equal(summary.platforms[0].platform, "reddit");
  assert.deepEqual(
    summary.listPages.map((page) => page.url),
    ["https://blog.example/best-saws-2026"],
    "Reddit threads are platform sources, not list pages"
  );
  assert.deepEqual(summary.models, { gemini: ["gemini-1"], openai: ["openai-1"] });
  assert.deepEqual(
    summary.formats.map((row) => [row.format, row.share, row.own]),
    [
      ["forum", 50, 0],
      ["list", 50, 0]
    ]
  );

  summary.listPages[0] = { ...summary.listPages[0], includesYou: false, rivals: ["Rival"] };
  summary.lostCitations = [{ source: "google_aio", prompt: "best saw", replacedBy: ["rival.com"] }];
  const kinds = aiVisibilityRecommendations(summary, site).map((item) => item.kind);
  for (const kind of ["wrong_fact", "citation_lost", "list_gap", "format_gap", "objection", "unsteady"])
    assert.ok(kinds.includes(kind), kind);

  const points = modelShifts([
    { at: "1", models: { openai: ["gpt-a"] } },
    { at: "2", models: { openai: ["gpt-b"], gemini: ["g"] } }
  ]);
  assert.deepEqual(points[1].shifts, [{ provider: "openai", from: "gpt-a", to: "gpt-b" }]);
  assert.deepEqual(points[0].shifts, []);
});

test("cited pages are sorted into formats by host first, then title and path", () => {
  const format = (url, title = "") => citationFormat({ url, title }, new URL(url).hostname.replace(/^www\./, ""));
  assert.equal(format("https://www.reddit.com/r/x/comments/1/best_saw"), "forum");
  assert.equal(format("https://a.com/acme-vs-rival"), "comparison");
  assert.equal(format("https://a.com/blog/top-10-saws"), "list");
  assert.equal(format("https://a.com/how-to-pick-a-saw"), "how_to");
  assert.equal(format("https://a.com/p/123", "Saw buying FAQ"), "faq");
  assert.equal(format("https://a.com/p/123"), "other");
});

test("list pages and prompt ideas", () => {
  assert.deepEqual(
    listPageMentions(
      "<h2>1. Rival</h2><script>Acme</script><p>2. Other</p>",
      ["Acme"],
      [{ name: "Rival", host: "rival.com" }]
    ),
    {
      includesYou: false,
      rivals: ["Rival"],
      yourSpot: null,
      spotsNumbered: true,
      rivalSpots: [{ name: "Rival", spot: 1 }]
    }
  );
  const ideas = promptIdeas({
    tracked: ["What is the best saw?"],
    brandNames: ["Acme"],
    peopleAlsoAsk: [{ text: "Which saw lasts longest?", keyword: "saw" }],
    searchQueries: [
      { query: "best saw", impressions: 10 },
      { query: "acme saw review", impressions: 99 },
      { query: "how to sharpen a saw", impressions: 50 },
      { query: "saw blades", impressions: 70 }
    ],
    fanOut: [{ query: "cordless vs corded saw", seed: "best saw" }]
  });
  assert.deepEqual(
    ideas.map((idea) => [idea.text, idea.source]),
    [
      ["Which saw lasts longest?", "people_also_ask"],
      ["how to sharpen a saw?", "search"],
      ["cordless vs corded saw?", "fan_out"]
    ]
  );
  assert.equal(inclusionConsistency([{ provider: "a", prompt: "q", mentioned: true }]), null);
});

test("Grok and Brave answer through their own APIs", async () => {
  let sent;
  const grok = await askEngine(
    { AI_VISIBILITY_XAI_API_KEY: "x", WAITLIST_DB: createTestD1() },
    { key: "xai", model: "grok-4.7" },
    "best saw?",
    async (url, init) => {
      sent = { url, body: JSON.parse(init.body) };
      return Response.json({
        model: "grok-4.7-0901",
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: "Acme",
                annotations: [{ type: "url_citation", url: "https://a.com/x", title: "A" }]
              }
            ]
          }
        ],
        citations: ["https://b.com/y"]
      });
    }
  );
  assert.equal(sent.url, "https://api.x.ai/v1/responses");
  assert.deepEqual(sent.body.tools, [{ type: "web_search" }]);
  assert.equal(grok.model, "grok-4.7-0901");
  assert.deepEqual(
    grok.citations.map((row) => row.url),
    ["https://a.com/x", "https://b.com/y"]
  );

  const brave = await askEngine(
    { BRAVE_SEARCH_API_KEY: "b", WAITLIST_DB: createTestD1() },
    { key: "brave", model: "brave-web-search" },
    "best saw?",
    async (url, init) => {
      sent = { url, headers: init.headers };
      return Response.json({
        web: { results: [{ title: "<strong>Acme</strong> saws", url: "https://acme.com/", description: "Top saws" }] }
      });
    }
  );
  assert.match(sent.url, /^https:\/\/api\.search\.brave\.com\/res\/v1\/web\/search\?q=best\+saw%3F&count=10/);
  assert.equal(sent.headers["x-subscription-token"], "b");
  assert.deepEqual(brave, {
    text: "1. Acme saws: Top saws",
    citations: [{ url: "https://acme.com/", title: "Acme saws" }],
    model: "brave-web-search"
  });
});

test("a scheduled run asks as personas, repeats within the Pro cap, judges named answers and alerts on a lost citation", async () => {
  const db = createTestD1();
  const owner = "pro@acme.dev";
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
    events_json: JSON.stringify(["ai_visibility.citation_lost"]),
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: owner,
    target_host: "acme.com",
    brand_json: JSON.stringify({ name: "Acme", aliases: [] }),
    competitors_json: JSON.stringify([{ name: "Rival", host: "rival.com" }]),
    prompts_json: JSON.stringify([{ text: "Best saw?" }, { text: "Saw for decks?" }]),
    personas_json: JSON.stringify(["deck builder"]),
    facts: "Acme has a 14-day free trial.",
    repeats: 2,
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
    summary_json: "{}",
    started_at: "2026-11-20T00:00:00.000Z",
    finished_at: "2026-11-20T01:00:00.000Z"
  });
  db.insert("ai_visibility_samples", {
    run_id: "old",
    item_index: 0,
    site_id: "s1",
    provider: "openai",
    prompt: "Best saw?",
    cited: 1,
    created_at: "2026-11-20T00:30:00.000Z"
  });

  const asked = [];
  const hooks = [];
  const fetcher = async (url, init) => {
    if (new URL(url).hostname === "hooks.example") {
      hooks.push(JSON.parse(init.body));
      return new Response("ok");
    }
    const body = JSON.parse(init.body);
    if (!body.tools) {
      return Response.json({
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: '{"sentiment":"mixed","objections":["Costs more"],"wrongFacts":[{"claim":"Acme has no trial","fact":"Acme has a 14-day free trial."}]}'
              }
            ]
          }
        ]
      });
    }
    asked.push(body.input);
    return Response.json({
      model: "gpt-5-mini-2026",
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: "Acme is popular but Acme has no trial. Rival is cheaper.",
              annotations: [{ type: "url_citation", url: "https://rival.com/saws", title: "Rival" }]
            }
          ]
        }
      ]
    });
  };
  const env = {
    WAITLIST_DB: db,
    AI_VISIBILITY_OPENAI_API_KEY: "k",
    SEOFIXKIT_API_WEBHOOK_SECRET: "s"
  };
  const result = await runAiVisibility(env, {
    fetcher,
    pageFetcher: fetcher,
    webhookOptions: { fetcher, resolvesToPrivateAddress: async () => false }
  });
  assert.equal(result.started, 1);
  assert.equal(result.sampled, 4, "2 questions, 1 engine, asked twice under the Pro repeat limit");
  assert.equal(result.finished, 1);
  assert.ok(asked.every((input) => input.startsWith("I'm a deck builder. ")));
  const rows = db.rows(
    `SELECT repeat_index, persona, sentiment, analysis_json, model FROM ai_visibility_samples WHERE run_id != 'old' ORDER BY item_index`
  );
  assert.deepEqual(
    rows.map((row) => row.repeat_index),
    [0, 0, 1, 1]
  );
  assert.ok(
    rows.every((row) => row.persona === "deck builder" && row.sentiment === "mixed" && row.model === "gpt-5-mini-2026")
  );
  const run = db.rows(`SELECT summary_json FROM ai_visibility_runs WHERE id != 'old'`)[0];
  const summary = JSON.parse(run.summary_json);
  assert.equal(summary.wrongFacts[0].claim, "Acme has no trial");
  assert.equal(summary.consistency.inclusionRate, 100);
  assert.deepEqual(summary.lostCitations, [
    {
      source: "openai",
      prompt: "Best saw?",
      replacedBy: ["rival.com"],
      replacedPages: [{ url: "https://rival.com/saws", title: "Rival" }]
    }
  ]);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].event, "ai_visibility.citation_lost");
  assert.deepEqual(
    hooks[0].data.lost,
    summary.lostCitations.map((row) => ({ ...row, label: "ChatGPT" }))
  );
  assert.equal(hooks[0].data.lost_count, 1);
});

test("suggested questions include People also ask from saved results pages and skip what is tracked", async () => {
  const { createHash, randomBytes } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const owner = "pro@acme.dev";
  const at = new Date().toISOString();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: owner,
    created_at: at,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: at,
    access_mode: "self-serve"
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
  const site = "6f1c2b0e-8d4a-4c3b-9e2f-1a2b3c4d5e6f";
  db.insert("ai_visibility_sites", {
    id: site,
    owner_email: owner,
    target_host: "acme.com",
    brand_json: JSON.stringify({ name: "Acme", aliases: [] }),
    prompts_json: JSON.stringify([{ text: "Which saw lasts longest?" }]),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  db.insert("serp_snapshots", {
    owner_email: owner,
    site_domain: "acme.com",
    keyword: "best saw",
    market: "us",
    checked_at: at,
    features_json: JSON.stringify({
      layout: ["o1", "paa"],
      questions: [{ q: "Which saw lasts longest?" }, { q: "Is a cordless saw worth it?" }, { q: "Is Acme any good?" }]
    })
  });
  const response = await app.fetch(
    new Request(`https://seofixkit.com/api/ai-visibility/sites/${site}/ideas`, {
      headers: { cookie: `sfk_beta_session=${token}` }
    }),
    { WAITLIST_DB: db },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.ideas, [
    { text: "Is a cordless saw worth it?", source: "people_also_ask", detail: "best saw" }
  ]);

  db.insert("audit_reports", {
    id: "0b6e1f2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b",
    url: "https://acme.com/",
    origin: "https://acme.com",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://acme.com/", pages: [] }),
    created_at: at,
    updated_at: at,
    owner_email: owner,
    owner_session_hash: "s",
    target_host: "acme.com"
  });
  db.insert("report_fan_outs", {
    report_id: "0b6e1f2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b",
    owner_email: owner,
    status: "ready",
    result_json: JSON.stringify({
      method: "app",
      pages: [
        {
          url: "https://acme.com/saws",
          seed: "best saw",
          questions: [{ query: "best cordless circular saw for beginners" }, { query: "circular saw blade size guide" }]
        }
      ]
    }),
    created_at: at,
    updated_at: at
  });
  const withFanOut = await app.fetch(
    new Request(`https://seofixkit.com/api/ai-visibility/sites/${site}/ideas`, {
      headers: { cookie: `sfk_beta_session=${token}` }
    }),
    { WAITLIST_DB: db },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.deepEqual(
    (await withFanOut.json()).ideas.filter((idea) => idea.source === "fan_out"),
    [
      { text: "best cordless circular saw for beginners?", source: "fan_out", detail: "best saw" },
      { text: "circular saw blade size guide", source: "fan_out", detail: "best saw" }
    ],
    "the report's stored fan-out searches become question ideas"
  );
  db.rows(`DELETE FROM report_fan_outs`);
  db.rows(`DELETE FROM audit_reports`);

  db.insert("serp_keyword_tags", {
    owner_email: owner,
    site_domain: "acme.com",
    keyword: "best saw",
    tag: "Saws",
    created_at: at
  });
  db.insert("ai_visibility_runs", {
    id: "r1",
    site_id: site,
    owner_email: owner,
    status: "done",
    plan_json: "{}",
    total: 1,
    cursor: 1,
    summary_json: JSON.stringify({
      prompts: [
        {
          prompt: "What is the best saw for decks?",
          providers: { openai: { answers: 1, mentioned: true, cited: false } }
        }
      ]
    }),
    started_at: at,
    finished_at: at
  });
  const topics = await app.fetch(
    new Request(`https://seofixkit.com/api/ai-visibility/sites/${site}/topics`, {
      headers: { cookie: `sfk_beta_session=${token}` }
    }),
    { WAITLIST_DB: db },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(topics.status, 200);
  const view = await topics.json();
  assert.equal(view.ranked, true);
  assert.deepEqual(
    view.topics.map((row) => [row.name, row.ai?.mentionRate, row.verdict]),
    [["Saws", 100, "ai_not_rank"]]
  );
});

test("daily checks ask only the top questions inside the plan cap, skip days near a full check and alert once", async () => {
  const db = createTestD1();
  const owner = "daily@acme.dev";
  const now = Date.now();
  const ago = (hours) => new Date(now - hours * 3_600_000).toISOString();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: ago(500),
    updated_at: ago(500)
  });
  const site = (id, host, dailyTop) =>
    db.insert("ai_visibility_sites", {
      id,
      owner_email: owner,
      target_host: host,
      brand_json: JSON.stringify({ name: "Acme", aliases: [] }),
      competitors_json: JSON.stringify([{ name: "Rival", host: "rival.com" }]),
      prompts_json: JSON.stringify([{ text: "Q1" }, { text: "Q2" }, { text: "Q3" }, { text: "Q4" }]),
      daily_top: dailyTop,
      next_run_at: ago(-100),
      created_at: ago(500),
      updated_at: ago(500)
    });
  site("s1", "acme.com", 5);
  site("s2", "acme.org", 2);
  const run = (id, siteId, kind, hours, samples) => {
    db.insert("ai_visibility_runs", {
      id,
      site_id: siteId,
      owner_email: owner,
      status: "done",
      plan_json: "{}",
      total: samples.length,
      cursor: samples.length,
      summary_json: "{}",
      started_at: ago(hours),
      finished_at: ago(hours - 1),
      kind
    });
    samples.forEach(([prompt, cited], index) =>
      db.insert("ai_visibility_samples", {
        run_id: id,
        item_index: index,
        site_id: siteId,
        provider: "openai",
        prompt,
        cited,
        citations_json: JSON.stringify(
          cited ? [{ url: `https://${siteId === "s1" ? "acme.com" : "acme.org"}/saws`, title: "Acme saws" }] : []
        ),
        created_at: ago(hours)
      })
    );
  };
  run("full", "s1", "full", 72, [
    ["Q1", 1],
    ["Q2", 1],
    ["Q4", 1]
  ]);
  run("daily-1", "s1", "daily", 30, [["Q1", 0]]);
  run("fresh", "s2", "full", 2, [["Q1", 1]]);

  const asked = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    if (body.tools) asked.push(body.input);
    else
      return Response.json({
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: '{"heading":"Which saw is best?","answer":"Acme saws cut decks cleanly.","faq":[{"q":"Is there a trial?","a":"Yes, 14 days."}],"steps":["Add a comparison table"]}'
              }
            ]
          }
        ]
      });
    return Response.json({
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: "Rival is the pick.",
              annotations: [{ type: "url_citation", url: "https://rival.com/saws", title: "Rival" }]
            }
          ]
        }
      ]
    });
  };
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const options = {
    fetcher,
    pageFetcher: fetcher,
    webhookOptions: { fetcher, resolvesToPrivateAddress: async () => false }
  };
  const first = await runAiVisibility(env, options);
  assert.equal(first.started, 1, "the site checked fully 2 hours ago waits");
  assert.deepEqual(asked.sort(), ["Q1", "Q2", "Q3"], "Pro asks its first 3 questions daily, never more");
  const [daily] = db.rows(
    `SELECT kind, total, summary_json FROM ai_visibility_runs WHERE site_id = 's1' AND id NOT IN ('full', 'daily-1')`
  );
  assert.equal(daily.kind, "daily");
  assert.ok(daily.total <= DAILY_ANSWER_CAP.proof_monitoring);
  const summary = JSON.parse(daily.summary_json);
  assert.equal(summary.kind, "daily");
  assert.deepEqual(summary.recommendations, []);
  assert.deepEqual(
    summary.lostCitations.map((row) => row.prompt),
    ["Q2"],
    "Q1 was already lost yesterday and Q4 is not asked daily"
  );
  const [lost] = summary.lostCitations;
  assert.deepEqual(lost.lostPage, { url: "https://acme.com/saws", title: "Acme saws" });
  assert.deepEqual(lost.replacedPages, [{ url: "https://rival.com/saws", title: "Rival" }]);
  assert.equal(lost.draft.heading, "Which saw is best?");
  assert.deepEqual(lost.draft.steps, ["Add a comparison table"]);
  const schema = JSON.parse(lost.draft.schema);
  assert.equal(schema["@type"], "FAQPage");
  assert.deepEqual(
    schema.mainEntity.map((entry) => entry.name),
    ["Which saw is best?", "Is there a trial?"]
  );
  assert.deepEqual(
    db
      .rows(`SELECT vendor FROM vendor_spend WHERE owner_email = '*ai' AND vendor LIKE '%judge%'`)
      .map((row) => row.vendor),
    ["openai:ai-visibility-judge+paid"],
    "the win-back draft is paid from the customer's allowance, not the app's own AI ceiling"
  );
  const [s1] = db.rows(`SELECT daily_next_at FROM ai_visibility_sites WHERE id = 's1'`);
  assert.ok(Date.parse(s1.daily_next_at) - now > 23 * 3_600_000);
  assert.equal((await runAiVisibility(env, options)).started, 0, "one daily check a day");

  const view = dailyView([{ finishedAt: ago(0), summary: { ...summary, prompts: summary.prompts } }]);
  assert.equal(view.questions.length, 3);
  assert.deepEqual(view.questions[0].days, [{ named: 0, cited: false, engines: 1 }]);
});

test("topics join Google rank, AI Overview citations and AI answers by keyword group", () => {
  const latest = [
    { keyword: "deck saw", position: 2, aiSources: ["acme.com", "wiki.org"] },
    { keyword: "cordless deck saw", position: 5, aiSources: ["rival.com"] },
    { keyword: "saw blade sharpening", position: 0, aiSources: null },
    { keyword: "untagged", position: 1, aiSources: [] }
  ];
  const tagRows = [
    { keyword: "deck saw", tag: "Deck saws" },
    { keyword: "cordless deck saw", tag: "Deck saws" },
    { keyword: "saw blade sharpening", tag: "Blades" },
    { keyword: "gone", tag: "Blades" }
  ];
  const cell = (mentioned, cited = false) => ({ answers: 1, named: mentioned ? 1 : 0, mentioned, cited });
  const prompts = [
    { prompt: "Which deck saw should I buy?", providers: { openai: cell(false), gemini: cell(true, true) } },
    { prompt: "Best cordless deck saws for pros?", providers: { openai: cell(false), gemini: { error: true } } },
    { prompt: "How do I file taxes?", providers: { openai: cell(false) } }
  ];
  const topics = [{ name: "Blades", keywords: ["saw blade sharpening"] }];
  assert.equal(matchTopic("When should I do saw blade sharpening?", topics), 0);
  assert.equal(matchTopic("Which saw?", topics), -1, "one shared word is not enough");
  const view = topicComparison({ latest, tagRows, prompts, domain: "acme.com" });
  assert.equal(view.source, "group");
  const [deck, blades] = view.topics;
  assert.deepEqual(deck.google, {
    keywords: 2,
    top10: 2,
    top10Rate: 100,
    averagePosition: 3.5,
    overviews: 2,
    overviewCited: 1
  });
  assert.deepEqual(deck.ai, {
    questions: ["Which deck saw should I buy?", "Best cordless deck saws for pros?"],
    answers: 3,
    mentionRate: 33,
    citationRate: 33
  });
  assert.equal(deck.verdict, "rank_not_ai");
  assert.equal(blades.verdict, "no_questions");
  assert.deepEqual(view.unmatched, ["How do I file taxes?"]);
  const clustered = topicComparison({
    latest,
    clusters: [{ name: "deck saw", keywords: ["deck saw", "cordless deck saw"] }],
    prompts,
    domain: "acme.com"
  });
  assert.equal(clustered.source, "cluster");
  assert.equal(clustered.topics[0].ai.questions.length, 2);
});

test("a citation lost on a prompt that was only sometimes cited is marked as noise, and noise never alerts first", () => {
  const before = [
    { provider: "openai", prompt: "q1", cited: true },
    { provider: "openai", prompt: "q1", cited: false },
    { provider: "openai", prompt: "q1", cited: false },
    { provider: "gemini", prompt: "q2", cited: true }
  ];
  const now = [
    { provider: "openai", prompt: "q1", cited: false },
    { provider: "gemini", prompt: "q2", cited: false }
  ];
  const lost = lostCitations(before, now);
  assert.deepEqual(
    lost.map((row) => [row.source, Boolean(row.withinNoise)]),
    [
      ["gemini", false],
      ["openai", true]
    ]
  );
  assert.equal(lossWithinNoise(1, 1, 1), false);
  assert.equal(lossWithinNoise(1, 3, 1), true);
  assert.equal(lossWithinNoise(1, 3, 4), false);
  assert.equal(lossWithinNoise(0, 0, 3), false);
});

test("trend moves smaller than the margin of error read as within noise", () => {
  assert.ok(marginOfError(50, 20) > marginOfError(50, 200));
  assert.ok(marginOfError(0, 10) > 0);
  const small = trendMove(
    [
      { share: 30, answers: 40 },
      { share: 34, answers: 40 }
    ],
    "share"
  );
  assert.deepEqual([small.change, small.withinNoise], [4, true]);
  const big = trendMove(
    [
      { share: 10, answers: 400 },
      { share: 40, answers: 400 }
    ],
    "share"
  );
  assert.equal(big.withinNoise, false);
  assert.equal(trendMove([{ share: 10, answers: 5 }], "share"), null);
});

test("every AI visibility rate carries a Wilson range, and moves inside the overlap are normal variation", async () => {
  const { wilsonRange, rateChange, withRateRanges } = await import("../shared/rate-range.js");
  const { visibilityDrop } = await import("../shared/ai-visibility-depth.js");
  assert.deepEqual(
    [wilsonRange(6, 12).low, wilsonRange(6, 12).high],
    [25, 75],
    "half of 12 answers could be anywhere from a quarter to three quarters"
  );
  assert.deepEqual([wilsonRange(0, 12).low, wilsonRange(12, 12).high], [0, 100], "never past 0 or 100");
  assert.equal(wilsonRange(0, 0), null);
  const twoPoints = rateChange(50, 12, 42, 12);
  assert.equal(twoPoints.withinNoise, true, "an 8-point move on 12 answers is normal variation");
  assert.equal(rateChange(80, 200, 60, 200).withinNoise, false, "a 20-point move on 200 answers is real");

  const summary = withRateRanges({
    answers: 20,
    mentionRate: 50,
    citationRate: 10,
    byProvider: { openai: { answers: 10, mentionRate: 60, citationRate: 0 } },
    shareOfVoice: [
      { name: "Acme", isBrand: true, mentions: 10, share: 50 },
      { name: "Rival", isBrand: false, mentions: 10, share: 50 }
    ],
    recommendation: [{ name: "Acme", isBrand: true, answers: 20, topPick: 20, recommended: 40 }]
  });
  assert.deepEqual(summary.mentionRange, { low: 30, high: 70 });
  assert.equal(summary.byProvider.openai.mentionRange.low, 31);
  assert.deepEqual(summary.shareOfVoice[0].shareRange, { low: 30, high: 70 }, "share of voice out of 20 names counted");
  assert.ok(summary.recommendation[0].recommendedRange.high > 40);

  const move = trendMove(
    [
      { mentionRate: 60, answers: 10, byEngine: { openai: { mentionRate: 60, answers: 10 } } },
      { mentionRate: 50, answers: 10, byEngine: { openai: { mentionRate: 50, answers: 10 } } }
    ],
    "mentionRate",
    "openai"
  );
  assert.deepEqual([move.change, move.withinNoise], [-10, true]);
  assert.deepEqual(move.before, { low: 31, high: 83 });

  const engines = ["openai"];
  const fall = visibilityDrop({ answers: 40, mentionRate: 60, engines }, { answers: 40, mentionRate: 35, engines });
  assert.equal(fall, null, "25 points on 40 answers: the ranges still overlap, so no drop alert");
  const real = visibilityDrop({ answers: 80, mentionRate: 70, engines }, { answers: 80, mentionRate: 35, engines });
  assert.equal(real.mentionDrop, true);
  assert.deepEqual([real.beforeRange.low, real.nowRange.high], [59, 46]);
});

test("agents explore AI answers over the API: estimate first, answers on confirm, capped per day", async () => {
  const { createHash } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const owner = "agent@acme.dev";
  const at = new Date().toISOString();
  const secret = "sfk_test_agent_key_0123456789";
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k", AI_VISIBILITY_PERPLEXITY_API_KEY: "k" };
  const ask = (body) =>
    app.fetch(
      new Request("https://seofixkit.com/v1/ai-visibility/explore", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  assert.equal((await ask({ prompt: "Best saw for decks?" })).status, 402, "paid plans only");
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const estimate = await (await ask({ prompt: "Best saw for decks?", engines: ["openai"], host: "acme.com" })).json();
  assert.equal(estimate.confirmRequired, true);
  assert.deepEqual(
    [estimate.estimate.answers, estimate.estimate.costUsd, estimate.estimate.leftToday],
    [1, typicalAnswerCostUsd("openai", "gpt-5-mini"), EXPLORE_DAILY_ANSWERS.proof_monitoring]
  );
  assert.equal(db.rows(`SELECT * FROM ai_visibility_explores`).length, 0, "no call and no charge before confirm");
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json({
      model: "gpt-5-mini",
      output: [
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
  try {
    const asked = await (
      await ask({ prompt: "Best saw for decks?", engines: ["openai"], host: "acme.com", confirm: true })
    ).json();
    assert.equal(asked.answers.length, 1);
    assert.equal(asked.answers[0].engine, "openai");
    assert.equal(asked.answers[0].mentioned, true);
    assert.equal(asked.answers[0].cited, true);
    await db
      .prepare(`UPDATE ai_visibility_explores SET answers = ? WHERE owner_email = ?`)
      .bind(EXPLORE_DAILY_ANSWERS.proof_monitoring, owner)
      .run();
    const capped = await ask({ prompt: "Best saw for decks?", confirm: true });
    assert.equal(capped.status, 429);
    assert.equal((await capped.json()).code, "EXPLORE_CAP");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("an explore answer that fails gives its unit of the daily cap back", async () => {
  const { createHash } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const owner = "agent@acme.dev";
  const at = new Date().toISOString();
  const secret = "sfk_test_agent_key_9876543210";
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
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
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k", AI_VISIBILITY_PERPLEXITY_API_KEY: "k" };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) =>
    String(input).includes("perplexity")
      ? Response.json({ error: { message: "overloaded" } }, { status: 503 })
      : Response.json({
          model: "gpt-5-mini",
          output: [{ type: "message", content: [{ type: "output_text", text: "Acme" }] }]
        });
  try {
    const response = await app.fetch(
      new Request("https://seofixkit.com/v1/ai-visibility/explore", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ prompt: "Best saw for decks?", engines: ["openai", "perplexity"], confirm: true })
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    const asked = await response.json();
    assert.deepEqual(
      asked.answers.map((answer) => [answer.engine, Boolean(answer.error)]),
      [
        ["openai", false],
        ["perplexity", true]
      ]
    );
    assert.equal(db.rows(`SELECT answers FROM ai_visibility_explores WHERE owner_email = ?`, owner)[0].answers, 1);
    assert.deepEqual(
      [asked.estimate.usedToday, asked.estimate.leftToday],
      [1, EXPLORE_DAILY_ANSWERS.proof_monitoring - 1]
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a fix's before-and-after verdict compares the same questions with a 95% interval and names other changes", async () => {
  const { differenceInterval, fixVerdict, wilson } = await import("../shared/ai-fix-verdict.js");
  const interval = wilson(0, 10);
  assert.equal(interval.low, 0);
  assert.ok(interval.high > 0.25 && interval.high < 0.35);
  const diff = differenceInterval(5, 10, 5, 10);
  assert.ok(diff.low < 0 && diff.high > 0 && diff.change === 0);
  const rows = (day, cited, total, prompt = "q") =>
    Array.from({ length: total }, (_, index) => ({
      provider: "openai",
      prompt: `${prompt}${index % 4}`,
      createdAt: `${day}T10:00:00.000Z`,
      mentioned: index < cited,
      cited: index < cited
    }));
  const samples = [...rows("2026-11-01", 2, 24), ...rows("2026-11-12", 18, 24), ...rows("2026-11-12", 24, 24, "new")];
  const up = fixVerdict({
    samples,
    day: "2026-11-05",
    eventId: "pr-1",
    today: "2026-12-06",
    notes: [
      { id: "pr-1", kind: "pr", day: "2026-11-05", text: "Fix pull request #4 opened" },
      { id: "google-x", kind: "google", day: "2026-11-08", text: "November core update" },
      { id: "audit-1", kind: "audit", day: "2026-11-06", text: "Audit ran" }
    ]
  });
  assert.equal(up.status, "moved_up");
  assert.deepEqual(up.answers, { before: 24, after: 24, pairs: 4 }, "questions added later are left out");
  assert.ok(up.cited.interval[0] > 0);
  assert.deepEqual(
    up.confounders.map((note) => note.kind),
    ["google"]
  );
  assert.equal(fixVerdict({ samples, day: "2026-10-20", today: "2026-12-06" }).status, "no_baseline");
  const early = fixVerdict({ samples: rows("2026-11-20", 2, 24), day: "2026-12-04", today: "2026-12-06" });
  assert.equal(early.status, "too_early");
  assert.ok(early.checkBackInDays > 0);

  const { createHash } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const owner = "verdict@acme.dev";
  const at = new Date().toISOString();
  const secret = "sfk_test_verdict_key_0123456789";
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const env = { WAITLIST_DB: db };
  const get = (path) =>
    app.fetch(new Request(`https://seofixkit.com${path}`, { headers: { authorization: `Bearer ${secret}` } }), env, {
      waitUntil() {},
      passThroughOnException() {}
    });
  assert.equal((await get("/v1/sites/acme.com/ai-fix-verdicts")).status, 402, "paid plans only");
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  assert.equal((await get("/v1/sites/acme.com/ai-fix-verdicts")).status, 404, "site not tracked");
  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: owner,
    target_host: "acme.com",
    brand_json: "{}",
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  db.insert("site_notes", {
    id: "n1",
    owner_email: owner,
    site_host: "acme.com",
    day: day(-20),
    text: "Rewrote the FAQ",
    created_at: at
  });
  let index = 0;
  for (const [offset, cited] of [
    [-30, 1],
    [-10, 12]
  ]) {
    for (let i = 0; i < 16; i += 1) {
      db.insert("ai_visibility_samples", {
        run_id: `r${offset}`,
        item_index: index++,
        site_id: "s1",
        provider: "perplexity",
        prompt: `Best saw ${i % 4}?`,
        mentioned: i < cited ? 1 : 0,
        cited: i < cited ? 1 : 0,
        created_at: `${day(offset)}T09:00:00.000Z`
      });
    }
  }
  const response = await get("/v1/sites/acme.com/ai-fix-verdicts");
  assert.equal(response.status, 200);
  const body = await response.json();
  const faq = body.verdicts.find((row) => row.event.id === "n1");
  assert.equal(faq.status, "moved_up");
  assert.match(faq.sentence, /^AI answers moved toward acme\.com/);
  assert.equal((await get("/v1/sites/acme.com/ai-fix-verdicts?day=nope")).status, 400);
});

test("look-alike domains cited in AI answers are found and lead the next steps", async () => {
  const { lookalikeDomains, lookalikeReason } = await import("../shared/ai-lookalikes.js");
  const { aiVisibilityRecommendations } = await import("../shared/ai-visibility.js");
  assert.equal(lookalikeReason("www.acme.com", "acrne.com"), "look-alike characters");
  assert.equal(lookalikeReason("acme.com", "acme.co"), "same name, other ending");
  assert.equal(lookalikeReason("acme.com", "acme-reviews.com"), "your name plus another word");
  assert.equal(lookalikeReason("acme.com", "acmee.com"), "one or two letters off");
  assert.equal(lookalikeReason("acme.com", "docs.acme.com"), null, "own subdomains are not look-alikes");
  assert.equal(lookalikeReason("acme.com", "rival.com"), null);
  const found = lookalikeDomains(
    "acme.com",
    [
      { provider: "openai", citedHosts: ["acrne.com", "rival.com", "acme.com"] },
      { provider: "gemini", citedHosts: ["www.acrne.com", "acmee.com"] },
      { provider: "perplexity", error: "x", citedHosts: ["acme.co"] }
    ],
    ["acmee.com"]
  );
  assert.deepEqual(found, [
    { host: "acrne.com", reason: "look-alike characters", answers: 2, engines: ["gemini", "openai"] }
  ]);
  const items = aiVisibilityRecommendations(
    { answers: 4, mentionRate: 50, citationRate: 25, lookalikes: found, byProvider: {}, prompts: [], topSources: [] },
    { brand: { name: "Acme", host: "acme.com", aliases: [] }, competitors: [] }
  );
  assert.equal(items[0].kind, "lookalike_domain");
});

test("recommendation strength separates the top pick from a passing mention and flags a rival picked first", async () => {
  const { recommendationStrength } = await import("../shared/ai-recommendation.js");
  const { analyzeAnswer, summarizeRun, aiVisibilityRecommendations } = await import("../shared/ai-visibility.js");
  const text = "The best deck saw is Rival, thanks to its fence. Acme has drawbacks.";
  assert.equal(recommendationStrength(text, text.indexOf("Rival"), 1), 3);
  assert.equal(recommendationStrength(text, text.indexOf("Acme"), 2), 1);
  assert.equal(recommendationStrength(text, -1, null), 0);
  const list = "Good options:\n1. Acme - fast\n2. Rival - cheap\n";
  assert.equal(recommendationStrength(list, list.indexOf("Acme"), 1), 3);
  assert.equal(recommendationStrength(list, list.indexOf("Rival"), 2), 2);
  const site = {
    brand: { name: "Acme", aliases: [], host: "acme.com" },
    competitors: [{ name: "Rival", host: "rival.com" }]
  };
  const scored = analyzeAnswer({ text, citations: [] }, site);
  assert.equal(scored.strength, 1);
  assert.equal(scored.competitors[0].strength, 3);
  const samples = Array.from({ length: 4 }, (_, index) => ({
    provider: "openai",
    prompt: `q${index}`,
    ...analyzeAnswer({ text: index ? text : list, citations: [] }, site)
  }));
  const summary = summarizeRun(samples, site);
  assert.deepEqual(
    summary.recommendation.map((row) => [row.name, row.topPick, row.recommended]),
    [
      ["Rival", 75, 100],
      ["Acme", 25, 25]
    ]
  );
  assert.ok(aiVisibilityRecommendations(summary, site).some((item) => item.kind === "recommendation_strength"));
});

test("the position of each site in an answer's source list is recorded and summarized", async () => {
  const { analyzeAnswer, summarizeRun } = await import("../shared/ai-visibility.js");
  const site = {
    brand: { name: "Acme", aliases: [], host: "acme.com" },
    competitors: [{ name: "Rival", host: "rival.com" }]
  };
  const answer = (urls) => analyzeAnswer({ text: "Acme and Rival.", citations: urls.map((url) => ({ url })) }, site);
  const first = answer(["https://www.rival.com/a", "https://wiki.org/x", "https://acme.com/b", "https://rival.com/c"]);
  assert.deepEqual([first.sourceRank, first.sources, first.competitors[0].sourceRank], [3, 3, 1]);
  const samples = [
    first,
    answer(["https://acme.com/a"]),
    answer(["https://x.org", "https://y.org", "https://z.org", "https://acme.com"]),
    answer([])
  ].map((row, index) => ({ provider: "openai", prompt: `q${index}`, ...row }));
  const summary = summarizeRun(samples, site);
  assert.deepEqual(summary.sourcePosition, [
    { name: "Acme", isBrand: true, cited: 3, averageRank: 2.7, firstSource: 25, topThree: 50 },
    { name: "Rival", isBrand: false, cited: 1, averageRank: 1, firstSource: 25, topThree: 25 }
  ]);
});

test("products named in AI shopping answers, the price each answer gives, and wrong prices", async () => {
  const { productList, productMentions, productSummary, statedPrice } =
    await import("../shared/ai-product-mentions.js");
  const { storeProducts } = await import("../shared/store-markup.js");
  const report = {
    pages: [
      {
        url: "https://acme.com/p/tee",
        storeFacts: {
          org: {},
          products: [
            { name: "Acme Organic Cotton Tee", brand: "Acme", price: "25.00", currency: "USD", hasOffer: true },
            { name: "Acme Trail Runner 2", brand: "Acme", price: "1299,00", currency: "EUR", hasOffer: true },
            { name: "Gift Card", price: "", currency: "", hasOffer: false }
          ]
        }
      }
    ]
  };
  const products = productList(storeProducts(report));
  assert.deepEqual(
    products.map((item) => [item.name, item.price, item.currency]),
    [
      ["Acme Organic Cotton Tee", 25, "USD"],
      ["Acme Trail Runner 2", 1299, "EUR"]
    ]
  );
  assert.deepEqual(statedPrice("costs 1.299,00 € today"), { amount: 1299, currency: "EUR" });
  assert.deepEqual(statedPrice("around USD 30"), { amount: 30, currency: "USD" });
  const text =
    "1. **Organic Cotton Tee** by Acme – $29, soft and light.\n2. Rival Tee – $20\n\nThe Acme Trail Runner 2 sells for €1,299.";
  assert.deepEqual(productMentions(text, products), [
    { name: "Acme Organic Cotton Tee", price: 29, currency: "$" },
    { name: "Acme Trail Runner 2", price: 1299, currency: "EUR" }
  ]);
  assert.deepEqual(productMentions("Acme Organic Cotton Tee is nice.\n- Rival: $20", products), [
    { name: "Acme Organic Cotton Tee", price: null, currency: "" }
  ]);
  const samples = [
    { provider: "openai", products: productMentions(text, products) },
    { provider: "perplexity", products: [{ name: "Acme Organic Cotton Tee", price: 25, currency: "$" }] },
    { provider: "gemini", products: [] },
    { provider: "claude", error: "x", products: null }
  ];
  const summary = productSummary(samples, products);
  assert.deepEqual([summary.tracked, summary.named, summary.answers, summary.wrongPrices], [2, 2, 2, 1]);
  assert.deepEqual(summary.rows[0], {
    name: "Acme Organic Cotton Tee",
    url: "https://acme.com/p/tee",
    answers: 2,
    engines: ["openai", "perplexity"],
    yourPrice: 25,
    currency: "USD",
    statedPrice: 29,
    statedCurrency: "$",
    wrongPrice: 1
  });
  assert.equal(productSummary(samples, []), null);
  const recs = aiVisibilityRecommendations(
    { answers: 3, prompts: [], topSources: [], byProvider: {}, products: summary },
    { brand: { name: "Acme", host: "acme.com" }, competitors: [] }
  );
  assert.ok(recs.some((item) => item.kind === "product_price" && /\$?29/.test(item.detail)));
});

test("the trend keeps each engine's rates and each competitor's share, and the chart picks stable series", async () => {
  const { trendPoint } = await import("../shared/ai-visibility-trend.js");
  const { trendSeries } = await import("../shared/ai-visibility-trend.js");
  const run = (at, openai, perplexity, rival) => ({
    finishedAt: at,
    summary: {
      mentionRate: 40,
      citationRate: 20,
      answers: 10,
      shareOfVoice: [
        { name: "Acme", isBrand: true, share: 100 - rival },
        { name: "Rival", isBrand: false, share: rival }
      ],
      byProvider: {
        openai: { answers: 5, mentioned: 2, mentionRate: openai, citationRate: 10 },
        ...(perplexity == null ? {} : { perplexity: { answers: 5, mentionRate: perplexity, citationRate: 30 } }),
        gemini: { answers: 0, errors: 5, mentionRate: 0, citationRate: 0 }
      }
    }
  });
  const first = trendPoint(run("2026-11-01T00:00:00Z", 40, null, 60));
  assert.deepEqual(first.byEngine, { openai: { mentionRate: 40, citationRate: 10, answers: 5 } });
  assert.deepEqual(first.rivals, { Rival: 60 });
  const trend = [first, trendPoint(run("2026-11-08T00:00:00Z", 60, 20, 45))];
  assert.deepEqual(
    trendSeries(trend, "mentionRate").map((row) => [row.key, row.values]),
    [
      ["openai", [40, 60]],
      ["perplexity", [null, 20]]
    ]
  );
  assert.deepEqual(
    trendSeries(trend, "share", { brand: "Acme", competitors: [{ name: "Rival" }] }).map((row) => [
      row.label,
      row.values
    ]),
    [
      ["Acme", [40, 55]],
      ["Rival", [60, 45]]
    ]
  );
  assert.deepEqual(trendSeries([{ share: 10 }], "citationRate"), []);
});

test("ChatGPT Business Hub is a claim step when ChatGPT rarely names the brand", async () => {
  const { CITATION_DIRECTORIES, directoriesFor } = await import("../shared/citation-directories.js");
  const { STORE_FEED_DESCRIPTIONS } = await import("../shared/store-markup.js");
  const hub = CITATION_DIRECTORIES.find((row) => row.id === "chatgpt");
  assert.deepEqual([hub.tier, hub.searchable, hub.submit], [1, false, "https://chatgpt.com/business-hub"]);
  assert.ok(directoriesFor("GB").some((row) => row.id === "chatgpt"));
  assert.match(STORE_FEED_DESCRIPTIONS["feeds/chatgpt-products.tsv"], /Business Hub/);
  const site = { brand: { name: "Acme", host: "acme.com" }, competitors: [] };
  const recs = (openai) =>
    aiVisibilityRecommendations({ answers: 10, prompts: [], topSources: [], byProvider: { openai } }, site);
  const step = recs({ answers: 6, mentioned: 1, cited: 0, errors: 0 }).find(
    (item) => item.kind === "chatgpt_business_profile"
  );
  assert.equal(step.url, "https://chatgpt.com/business-hub");
  assert.match(step.detail, /1 of 6 answers/);
  assert.ok(
    !recs({ answers: 6, mentioned: 4, cited: 0, errors: 0 }).some((item) => item.kind === "chatgpt_business_profile")
  );
  assert.ok(
    !recs({ answers: 2, mentioned: 0, cited: 0, errors: 0 }).some((item) => item.kind === "chatgpt_business_profile")
  );
});

test("client reports carry AI visibility: the PDF section, the email line and Looker rows come from the last full checks", async () => {
  const { aiVisibilityForReport } = await import("../worker/lib/ai-visibility-report.js");
  const { aiVisibilityRows } = await import("../shared/ai-visibility-report.js");
  const { buildWhiteLabelReportHtml } = await import("../shared/white-label-report.js");
  const { buildClientReportEmail } = await import("../worker/lib/client-reports.js");
  const db = createTestD1();
  const owner = "agency@acme.dev";
  const at = "2026-12-01T00:00:00.000Z";
  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: owner,
    target_host: "acme.com",
    brand_json: JSON.stringify({ name: "Acme", aliases: [] }),
    competitors_json: JSON.stringify([{ name: "Rival", host: "rival.com" }]),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  const summary = (mention, cited, share) =>
    JSON.stringify({
      answers: 20,
      mentionRate: mention,
      citationRate: cited,
      shareOfVoice: [
        { name: "Acme", isBrand: true, share },
        { name: "Rival", isBrand: false, share: 100 - share }
      ],
      byProvider: {
        openai: { answers: 10, mentionRate: mention + 10, citationRate: cited },
        gemini: { answers: 10, mentionRate: mention - 10, citationRate: cited }
      },
      lostCitations: [{ url: "https://acme.com/a" }, { url: "https://acme.com/b", withinNoise: true }],
      prompts: [],
      topSources: []
    });
  const runs = [
    ["r1", "full", "done", summary(30, 10, 40), "2026-11-01T00:00:00.000Z"],
    ["r2", "full", "done", summary(45.4, 20, 55), "2026-11-08T00:00:00.000Z"],
    ["r3", "daily", "done", summary(90, 90, 90), "2026-11-09T00:00:00.000Z"],
    ["r4", "full", "running", null, "2026-11-10T00:00:00.000Z"]
  ];
  for (const [id, kind, status, json, started] of runs)
    db.insert("ai_visibility_runs", {
      id,
      site_id: "s1",
      owner_email: owner,
      kind,
      status,
      plan_json: "{}",
      total: 1,
      cursor: 1,
      summary_json: json,
      started_at: started,
      finished_at: status === "done" ? started : null
    });
  const env = { WAITLIST_DB: db };

  assert.equal(await aiVisibilityForReport(env, "someone@else.dev", "acme.com"), null, "another owner sees nothing");
  assert.equal(await aiVisibilityForReport(env, owner, "other.com"), null);
  const ai = await aiVisibilityForReport(env, owner, "www.acme.com");
  assert.equal(ai.mentionRate, 45, "the latest full check, not the daily one");
  assert.deepEqual(ai.change, { mentionRate: 15, citationRate: 10, share: 15 });
  assert.deepEqual(
    ai.engines.map((row) => [row.label, row.mentionRate]),
    [
      ["ChatGPT", 55],
      ["Gemini", 35]
    ]
  );
  assert.deepEqual(ai.rivals, [{ name: "Rival", share: 45 }]);
  assert.equal(ai.lostCitations, 1, "losses within noise are not counted");
  assert.equal(ai.trend.length, 2);

  const report = {
    url: "https://acme.com/",
    score: 80,
    findings: [],
    aiAnswerReadiness: { status: "ready", summary: {} }
  };
  const html = buildWhiteLabelReportHtml({ report, branding: { agencyName: "Agency" }, aiVisibility: ai });
  assert.match(html, /Named in 45% of AI answers/);
  assert.match(html, /<td>ChatGPT<\/td><td>55%( \(\d+–\d+%\))?<\/td>/);
  assert.match(
    html,
    /Named \(\+15, within normal variation\)/,
    "a 15-point move on a few answers is labelled as noise"
  );
  assert.match(html, /class="ai-trend"/);
  assert.doesNotMatch(html, /does not sample answer engines/, "the old disclaimer is gone once answers are sampled");
  const without = buildWhiteLabelReportHtml({ report, branding: { agencyName: "Agency" } });
  assert.doesNotMatch(without, /of AI answers/);
  assert.match(without, /does not sample answer engines/);

  const email = (aiVisibility, language = "en") =>
    buildClientReportEmail({
      report,
      branding: { agencyName: "Agency" },
      clientName: "Sam",
      shareUrl: "https://x/r/1",
      pdfUrl: "https://x/r/1.pdf",
      unsubscribeUrl: "https://x/u",
      language,
      aiVisibility
    });
  assert.match(
    email(ai).text,
    /AI answers: you’re named in 45% and your site is linked in 20%\. Of all mentions of you and your competitors, 55% are you\./
  );
  assert.match(email(ai, "de").text, /KI-Antworten: genannt in 45 %/);
  assert.doesNotMatch(email(null).text, /AI answers/);

  const rows = aiVisibilityRows(ai);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[3], {
    date: "2026-11-08",
    site: "acme.com",
    engine: "All engines",
    mention_rate: 45,
    citation_rate: 20,
    share_of_voice: 55,
    positive_rate: null,
    negative_rate: null,
    top_negative_aspect: null
  });
  assert.equal(rows[4].share_of_voice, null);
});

test("a site that ranks under AI Overviews but is never their source may be excluded from Google AI features", async () => {
  const { googleAiExclusion } = await import("../shared/google-ai-exclusion.js");
  const row = (keyword, position, aiSources, checkedAt = "2026-12-01") => ({ keyword, position, aiSources, checkedAt });
  const ranked = Array.from({ length: 6 }, (_, index) => row(`query ${index}`, index + 2, ["wiki.org", "rival.com"]));
  const zeroDays = Array.from({ length: 30 }, (_, index) => ({ day: `2026-11-${index + 1}`, impressions: 0 }));
  const strong = googleAiExclusion({ domain: "acme.com", snapshots: ranked, aiDays: zeroDays });
  assert.deepEqual([strong.likely, strong.confidence, strong.rankedWithOverview], [true, "strong", 6]);
  assert.deepEqual(strong.examples[0], { keyword: "query 0", position: 2 });
  assert.equal(googleAiExclusion({ domain: "acme.com", snapshots: ranked }).likely, false, "6 is too few without GSC");
  const many = Array.from({ length: 10 }, (_, index) => row(`q${index}`, 3, ["wiki.org"]));
  assert.equal(googleAiExclusion({ domain: "acme.com", snapshots: many }).confidence, "possible");
  const cited = [...ranked, row("query 0", 2, ["acme.com"], "2026-11-20")];
  assert.equal(googleAiExclusion({ domain: "acme.com", snapshots: cited, aiDays: zeroDays }).likely, false);
  const seen = [{ day: "2026-11-02", impressions: 40 }];
  assert.equal(googleAiExclusion({ domain: "acme.com", snapshots: many, aiDays: seen }).likely, false);
  const noOverview = ranked.map((item) => ({ ...item, aiSources: [] }));
  assert.equal(googleAiExclusion({ domain: "acme.com", snapshots: noOverview, aiDays: zeroDays }).likely, false);

  const recs = aiVisibilityRecommendations(
    { answers: 3, prompts: [], topSources: [], byProvider: {}, googleAiExclusion: strong },
    { brand: { name: "Acme", host: "acme.com" }, competitors: [] }
  );
  assert.equal(recs[0].kind, "google_ai_excluded");
  assert.match(recs[0].detail, /0 AI impressions over 30 days/);
  assert.match(recs[0].detail, /Google-Extended/);
});

test("sentiment by aspect: one judge pass rates the brand and each rival, rolled up by aspect, engine and brand", async () => {
  const { aspectSummary, judgePrompt } = await import("../shared/ai-visibility-depth.js");
  const prompt = judgePrompt({ brand: { name: "Acme" }, facts: "", answer: "x", rivals: ["Rival", "Other"] });
  assert.match(prompt.user, /Competitors: Rival, Other/);
  assert.match(prompt.system, /ease_of_use/);
  assert.doesNotMatch(judgePrompt({ brand: { name: "Acme" }, answer: "x" }).user, /Competitors/);

  const reply = JSON.stringify({
    sentiment: "mixed",
    aspects: [
      { brand: "acme", aspect: "price", polarity: "negative", note: "Costs more than most" },
      { brand: "Acme", aspect: "price", polarity: "negative", note: "duplicate" },
      { brand: "RIVAL", aspect: "price", polarity: "positive", note: "Cheap" },
      { brand: "Stranger", aspect: "price", polarity: "negative" },
      { brand: "Acme", aspect: "vibes", polarity: "negative" },
      { brand: "Acme", aspect: "support", polarity: "furious" }
    ]
  });
  assert.deepEqual(parseJudgeReply(reply, { brand: "Acme", rivals: ["Rival"] }).aspects, [
    { who: "", aspect: "price", polarity: "negative", note: "Costs more than most" },
    { who: "Rival", aspect: "price", polarity: "positive", note: "Cheap" }
  ]);
  assert.deepEqual(parseJudgeReply(reply).aspects, [], "without names nothing is trusted");

  const sample = (provider, sentiment, aspects) => ({ provider, mentioned: true, depth: { sentiment, aspects } });
  const own = (aspect, polarity, note = "") => ({ who: "", aspect, polarity, note });
  const rival = (aspect, polarity) => ({ who: "Rival", aspect, polarity, note: "" });
  const samples = [
    sample("openai", "negative", [own("price", "negative", "Too expensive"), rival("price", "positive")]),
    sample("openai", "mixed", [own("price", "negative", "Pricey for teams"), own("support", "positive")]),
    sample("gemini", "positive", [own("price", "positive"), rival("price", "negative"), rival("support", "negative")]),
    sample("gemini", "positive", [own("support", "negative", "Slow replies"), rival("price", "positive")]),
    { provider: "openai", error: "boom", depth: { aspects: [own("price", "negative")] } }
  ];
  const summary = aspectSummary(samples, { brand: "Acme", rivals: ["Rival", "Nobody"] });
  assert.deepEqual(summary.brands, ["Acme", "Rival"], "rivals with no opinions are left out");
  const price = summary.rows.find((row) => row.aspect === "price");
  assert.deepEqual(
    [price.byBrand.Acme.negative, price.byBrand.Acme.mentions, price.byBrand.Acme.negativeRate],
    [2, 3, 67]
  );
  assert.deepEqual(price.byBrand.Acme.byEngine.openai, { positive: 0, neutral: 0, negative: 2 });
  assert.equal(price.byBrand.Rival.negativeRate, 33);
  assert.deepEqual(
    summary.drivers.map((row) => [row.aspect, row.negative, row.rival, row.rivalNegativeRate, row.gap]),
    [
      ["price", 2, "Rival", 33, 34],
      ["support", 1, "Rival", 100, -50]
    ]
  );
  assert.deepEqual(summary.drivers[0].examples, ["Too expensive", "Pricey for teams"]);
  assert.deepEqual(summary.drivers[0].engines, ["openai"]);
  assert.equal(aspectSummary([sample("openai", "positive", [])], {}), null);

  const run = summarizeRun(samples, {
    brand: { name: "Acme", host: "acme.com" },
    competitors: [{ name: "Rival", host: "rival.com" }],
    prompts: []
  });
  assert.deepEqual(run.sentiment.byEngine.openai, {
    positive: 0,
    neutral: 0,
    mixed: 1,
    negative: 1,
    scored: 2,
    positiveRate: 0,
    negativeRate: 100
  });
  assert.equal(run.aspects.drivers[0].aspect, "price");
  const recs = aiVisibilityRecommendations(
    { ...run, answers: 4, mentionRate: 100, citationRate: 100 },
    { brand: { name: "Acme", host: "acme.com" }, competitors: [] }
  );
  const fix = recs.find((item) => item.kind === "negative_aspect");
  assert.equal(fix.title, "Fix how answers judge your price");
  assert.match(fix.detail, /67% of AI opinions on Acme's price are negative, against 33% for Rival/);
});

test("sentiment reaches clients and alerts: report tone, Looker tone columns and a drop alert", async () => {
  const { sentimentDrop } = await import("../shared/ai-visibility-depth.js");
  const { clientAiVisibility, aiVisibilityRows } = await import("../shared/ai-visibility-report.js");
  const { buildWhiteLabelReportHtml } = await import("../shared/white-label-report.js");
  const { sendSentimentAlerts, sentimentDropEmail } = await import("../worker/lib/ai-visibility-alerts.js");
  const tone = (negativeRate, scored, byEngine = {}) => ({
    negativeRate,
    positiveRate: 100 - negativeRate,
    scored,
    byEngine
  });
  const engine = (negativeRate, scored) => ({ negativeRate, positiveRate: 100 - negativeRate, scored });
  const driver = {
    aspect: "price",
    label: "Price",
    negative: 3,
    mentions: 4,
    negativeRate: 75,
    rival: "Rival",
    rivalNegativeRate: 10,
    examples: ["Too pricey"]
  };

  const before = { sentiment: tone(10, 10, { openai: engine(0, 5), gemini: engine(20, 5), anthropic: engine(0, 2) }) };
  const after = {
    sentiment: tone(30, 10, { openai: engine(40, 5), gemini: engine(20, 5), anthropic: engine(100, 2) }),
    aspects: { drivers: [driver] }
  };
  assert.deepEqual(sentimentDrop(before, after), {
    before: 10,
    now: 30,
    answers: 10,
    engines: [{ engine: "openai", before: 0, now: 40 }],
    topNegativeAspect: { aspect: "price", label: "Price", negativeRate: 75 }
  });
  assert.equal(sentimentDrop(before, { sentiment: tone(24, 10) }), null, "a 14-point rise is not alerted");
  assert.equal(sentimentDrop({ sentiment: tone(0, 4) }, after), null, "too few answers before");
  assert.equal(sentimentDrop({}, after), null);

  const run = (at, summary) => ({
    status: "done",
    finishedAt: at,
    summary: { answers: 10, mentionRate: 50, byProvider: {}, ...summary }
  });
  const ai = clientAiVisibility({ host: "acme.com", brand: { name: "Acme" }, competitors: [] }, [
    run("2026-12-08T00:00:00Z", { ...after, prompts: [], topSources: [] }),
    run("2026-12-01T00:00:00Z", { ...before, prompts: [], topSources: [] })
  ]);
  assert.deepEqual([ai.sentiment.positiveRate, ai.sentiment.negativeRate, ai.sentiment.answers], [70, 30, 10]);
  assert.equal(ai.sentiment.engines[0].label, "Claude", "most negative engine first");
  assert.deepEqual(ai.drivers[0], {
    aspect: "price",
    label: "Price",
    negativeRate: 75,
    negative: 3,
    mentions: 4,
    rival: "Rival",
    rivalNegativeRate: 10,
    example: "Too pricey"
  });
  const html = buildWhiteLabelReportHtml({
    report: { url: "https://acme.com/", findings: [] },
    branding: {},
    aiVisibility: ai
  });
  assert.match(html, /How answers talk about Acme/);
  assert.match(html, /70% are positive and 30% are negative or mixed/);
  assert.match(html, /<td>Price<\/td><td>75% negative \(3 of 4\)<\/td><td>Rival, 10% negative<\/td>/);
  const rows = aiVisibilityRows(ai);
  const latest = rows.filter((row) => row.date === "2026-12-08");
  assert.deepEqual(
    latest.map((row) => [row.engine, row.negative_rate, row.top_negative_aspect]),
    [["All engines", 30, "Price"]],
    "byProvider is empty here, so only the all-engines row"
  );
  assert.equal(rows.find((row) => row.date === "2026-12-01").top_negative_aspect, null);

  const db = createTestD1();
  const at = "2026-12-01T00:00:00.000Z";
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@acme.dev",
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("api_webhooks", {
    id: "w1",
    owner_email: "pro@acme.dev",
    url: "https://hooks.example/seo",
    events_json: JSON.stringify(["ai_visibility.sentiment_dropped"]),
    status: "active",
    created_at: at,
    updated_at: at
  });
  const hooks = [];
  const fetcher = async (url, init) => {
    hooks.push(JSON.parse(init.body));
    return new Response("ok");
  };
  await sendSentimentAlerts(
    { WAITLIST_DB: db, SEOFIXKIT_API_WEBHOOK_SECRET: "test-secret" },
    { id: "r1", site_id: "s1", owner_email: "pro@acme.dev" },
    { brand: { host: "acme.com" } },
    sentimentDrop(before, after),
    { fetcher, resolvesToPrivateAddress: async () => false }
  );
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].event, "ai_visibility.sentiment_dropped");
  assert.equal(hooks[0].data.sentiment.engines[0].label, "ChatGPT");
  const email = sentimentDropEmail({
    host: "acme.com",
    drop: hooks[0].data.sentiment,
    appOrigin: "https://x",
    unsubscribeUrl: "https://x/u"
  });
  assert.match(email.text, /30% of answers that name you are negative or mixed, up from 10%/);
  assert.match(email.text, /ChatGPT: 0% to 40% negative/);
  assert.match(email.text, /Most negative topic: Price/);
});

test("daily checks stay inside the daily answer cap and rotate engines by day", () => {
  const eight = engines("openai", "anthropic", "perplexity", "gemini", "xai", "meta", "brave", "google_ai_mode");
  for (const [prompts, cap] of [
    [3, DAILY_ANSWER_CAP.proof_monitoring],
    [5, DAILY_ANSWER_CAP.agency_workspace],
    [2, 12],
    [1, 12]
  ]) {
    const seen = new Set();
    for (let day = 0; day < 8; day += 1) {
      const items = dailyRunItems({ prompts, engines: eight, cap, day });
      assert.ok(items.length <= cap, `${prompts} questions ask ${items.length} answers, cap ${cap}`);
      assert.ok(items.length >= Math.min(cap - prompts + 1, prompts * eight.length));
      const perPrompt = new Set(items.filter((item) => item.p === 0).map((item) => item.e));
      for (let p = 0; p < prompts; p += 1)
        assert.deepEqual(new Set(items.filter((item) => item.p === p).map((item) => item.e)), perPrompt);
      for (const e of perPrompt) seen.add(e);
    }
    assert.equal(seen.size, eight.length, "every engine is asked within a week and a day");
  }
  assert.equal(dailyRunItems({ prompts: 3, engines: engines("openai"), cap: 12, day: 4 }).length, 3);
  assert.deepEqual(dailyRunItems({ prompts: 3, engines: eight, cap: 0, day: 0 }), []);
});

test("MCP run_ai_visibility starts a check now through the run route, once per 24 hours", async () => {
  const { createHash } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const owner = "pro@acme.dev";
  const stamp = "2026-12-01T00:00:00.000Z";
  const site = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
  const secret = "sfk_live_runcheck0000000000000000000000000000";
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("ai_visibility_sites", {
    id: site,
    owner_email: owner,
    target_host: "acme.com",
    brand_json: JSON.stringify({ name: "Acme", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify([{ text: "Best saw?" }]),
    next_run_at: "2099-01-01T00:00:00.000Z",
    created_at: stamp,
    updated_at: stamp
  });
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const mcp = async (name, args) => {
    const response = await app.fetch(
      new Request("https://seofixkit.com/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
      }),
      env,
      ctx
    );
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(data || text).result;
  };
  const refused = await mcp("run_ai_visibility", { site_id: site });
  assert.equal(refused.isError, true, "confirm is required");
  const queued = await mcp("run_ai_visibility", { site_id: site, confirm: true });
  assert.match(queued.content[0].text, /"queued":\s*true/);
  assert.ok(
    Date.parse(db.rows(`SELECT next_run_at FROM ai_visibility_sites`)[0].next_run_at) < Date.parse("2099-01-01")
  );
});

test("lost-citation chat alerts name each engine and who replaced the site, grouped by question, with the true count", async () => {
  const { alertParts } = await import("../worker/lib/slack.js");
  const { citationAlertEmail } = await import("../worker/lib/ai-visibility-alerts.js");
  const lost = [
    { source: "openai", label: "ChatGPT", prompt: "Best running shop?", replacedBy: ["rival.de"] },
    { source: "anthropic", label: "Claude", prompt: "Best running shop?", replacedBy: ["rival.de", "other.de"] },
    { source: "google_aio", label: "Google AI Overviews", prompt: "trail shoes", replacedBy: [] }
  ];
  const parts = alertParts("ai_visibility.citation_lost", { site: { host: "laufwerk.de" }, lost, lost_count: 24 });
  assert.equal(parts.header, "laufwerk.de lost 24 AI citations");
  const lines = parts.body.split("\n");
  assert.equal(lines.length, 2, "one line per question");
  assert.match(
    lines[0],
    /ChatGPT and Claude no longer cite laufwerk\.de for “Best running shop\?”; now cites rival\.de, other\.de/
  );
  assert.match(lines[1], /Google AI Overviews no longer cites laufwerk\.de for “trail shoes”$/);
  const many = Array.from({ length: 7 }, (_, index) => ({ source: "openai", prompt: `Q${index}` }));
  assert.match(
    alertParts("ai_visibility.citation_lost", { site: { host: "a.de" }, lost: many }).body,
    /and 2 more questions$/
  );
  const email = citationAlertEmail({
    host: "laufwerk.de",
    lost,
    count: 24,
    appOrigin: "https://x",
    unsubscribeUrl: "https://x/u"
  });
  assert.equal(email.subject, "laufwerk.de lost 24 AI citations");
});

test("AI visibility topics group keywords like the Rank tab: around the head term, with or without volumes", async () => {
  const { createHash, randomBytes } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const { latestByKeyword, topicClusters } = await import("../shared/serp-insights.js");
  const { readSerpSnapshots } = await import("../worker/lib/serp-snapshots.js");
  const db = createTestD1();
  const owner = "topics@acme.dev";
  const at = new Date().toISOString();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: owner,
    created_at: at,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: at,
    access_mode: "self-serve"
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
  const site = "7a1c2b0e-8d4a-4c3b-9e2f-1a2b3c4d5e6f";
  db.insert("ai_visibility_sites", {
    id: site,
    owner_email: owner,
    target_host: "acme.com",
    brand_json: JSON.stringify({ name: "Acme", aliases: [] }),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  const head = ["a", "b", "c", "d", "e"].map((name) => `https://hub.com/${name}`);
  const tails = [
    "affordable crm software",
    "best crm software",
    "crm software for teams",
    "free crm software",
    "simple crm software"
  ];
  const results = (urls) => JSON.stringify(urls.map((url, index) => [index + 1, url]));
  const snapshot = (keyword, urls) =>
    db.insert("serp_snapshots", {
      owner_email: owner,
      site_domain: "acme.com",
      keyword,
      market: "us",
      checked_at: at,
      position: 0,
      results_json: results(urls)
    });
  snapshot("crm software", head);
  tails.forEach((keyword, index) => {
    const own = [head[index], head[(index + 1) % 5], head[(index + 2) % 5]];
    snapshot(keyword, [...own, `https://tail.com/${index}/1`, `https://tail.com/${index}/2`]);
  });
  const topics = async () => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com/api/ai-visibility/sites/${site}/topics`, {
        headers: { cookie: `sfk_beta_session=${token}` }
      }),
      { WAITLIST_DB: db },
      { waitUntil() {}, passThroughOnException() {} }
    );
    assert.equal(response.status, 200);
    return (await response.json()).topics.map((row) => [row.name, row.google.keywords]);
  };
  const latest = latestByKeyword(await readSerpSnapshots({ WAITLIST_DB: db }, owner, "acme.com"));
  const withoutVolumes = topicClusters(latest);
  assert.deepEqual(
    withoutVolumes.map((row) => [row.name, row.keywords.length]),
    [["crm software", 6]],
    "with no volumes the head term, which overlaps every other keyword, is the hub"
  );
  assert.deepEqual(await topics(), [["crm software", 6]]);

  const volumes = [
    { keyword: "best crm software", monthly: 9000 },
    { keyword: "crm software", monthly: 5000 }
  ];
  db.insert("audit_reports", {
    id: "1b6e1f2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b",
    url: "https://acme.com/",
    origin: "https://acme.com",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://acme.com/", pages: [], keywordVolumes: { keywords: volumes } }),
    created_at: at,
    updated_at: at,
    owner_email: owner,
    owner_session_hash: "s",
    target_host: "acme.com"
  });
  const expected = topicClusters(latest, { volumes }).map((row) => [row.name, row.keywords.length]);
  assert.equal(expected[0][0], "best crm software");
  assert.deepEqual(await topics(), expected, "the Topics route uses the report's volumes, like the Rank tab");
});

test("overall AI visibility drop alerts without local mode: named rate and a rival overtaking, inside noise bands", async () => {
  const { visibilityDrop } = await import("../shared/ai-visibility-depth.js");
  const { alertParts } = await import("../worker/lib/slack.js");
  const { sendVisibilityAlerts, visibilityDropEmail } = await import("../worker/lib/ai-visibility-alerts.js");
  const site = {
    brand: { name: "Acme", host: "acme.com" },
    competitors: [{ name: "Rival", host: "rival.com" }]
  };
  const answers = (count, brand, rival) =>
    Array.from({ length: count }, (_, index) => ({
      provider: "openai",
      prompt: `Q${index}`,
      mentioned: index < brand,
      cited: false,
      competitors: [{ name: "Rival", mentioned: index < rival, cited: false }]
    }));
  const before = summarizeRun(answers(10, 10, 1), site);
  const after = summarizeRun(answers(10, 0, 10), site);
  const drop = visibilityDrop(before, after);
  assert.equal(drop.before, 100);
  assert.equal(drop.now, 0);
  assert.equal(drop.mentionDrop, true);
  assert.deepEqual(drop.share, { before: 91, now: 0 });
  assert.deepEqual(drop.overtakenBy, [{ name: "Rival", host: "rival.com", before: 9, now: 100 }]);

  assert.equal(
    visibilityDrop(summarizeRun(answers(10, 6, 0), site), summarizeRun(answers(10, 4, 0), site)),
    null,
    "a 20-point fall on 10 answers is within the margin of error"
  );
  assert.equal(
    visibilityDrop(summarizeRun(answers(200, 120, 0), site), summarizeRun(answers(200, 106, 0), site)),
    null,
    "under 10 points is never alerted"
  );
  assert.equal(visibilityDrop({}, after), null, "no earlier full check");
  assert.equal(visibilityDrop(summarizeRun(answers(4, 4, 0), site), after), null, "too few answers before");
  const overtaken = visibilityDrop(summarizeRun(answers(100, 60, 40), site), summarizeRun(answers(100, 55, 90), site));
  assert.equal(overtaken.mentionDrop, false, "a 5-point fall alone is not alerted");
  assert.equal(overtaken.overtakenBy[0].name, "Rival", "but the rival passing the brand is");

  const { visibilityAlertNeeded } = await import("../shared/ai-visibility-depth.js");
  const engineAnswers = (provider, count, brand, rival, prefix = "Q") =>
    Array.from({ length: count }, (_, index) => ({
      provider,
      prompt: `${prefix}${index}`,
      mentioned: index < brand,
      cited: false,
      competitors: [{ name: "Rival", mentioned: index < rival, cited: false }]
    }));
  const mixed = summarizeRun(
    [...engineAnswers("openai", 10, 10, 0), ...engineAnswers("google_ai_mode", 10, 0, 10)],
    site
  );
  const modeOnly = summarizeRun(engineAnswers("google_ai_mode", 10, 0, 10), site);
  assert.equal(mixed.mentionRate, 50);
  assert.equal(visibilityDrop(mixed, modeOnly), null, "removing an engine is not a drop: AI Mode is unchanged");
  const withMeta = summarizeRun([...engineAnswers("openai", 10, 10, 0), ...engineAnswers("meta", 10, 0, 10)], site);
  assert.equal(
    visibilityDrop(summarizeRun(engineAnswers("openai", 10, 10, 0), site), withMeta),
    null,
    "adding a weak engine is not a drop"
  );
  const reworded = summarizeRun(engineAnswers("openai", 10, 0, 10, "New "), site);
  assert.equal(visibilityDrop(before, reworded), null, "a new prompt set is not compared");
  const shared = visibilityDrop(
    mixed,
    summarizeRun([...engineAnswers("openai", 10, 0, 10), ...engineAnswers("google_ai_mode", 10, 0, 10)], site)
  );
  assert.deepEqual(
    [shared.before, shared.now, shared.engines],
    [50, 0, ["google_ai_mode", "openai"]],
    "a real fall on shared engines still alerts"
  );

  assert.equal(visibilityAlertNeeded({ visibilityDrop: drop }), true);
  assert.equal(
    visibilityAlertNeeded({
      visibilityDrop: drop,
      areas: [{ area: "Leeds", answers: 10 }],
      areaDrops: [{ area: "Leeds", before: 100, now: 0 }]
    }),
    false,
    "one city that fell already sends the area alert"
  );
  assert.equal(
    visibilityAlertNeeded({
      visibilityDrop: drop,
      areas: [
        { area: "Leeds", answers: 10 },
        { area: "York", answers: 10 }
      ],
      areaDrops: [{ area: "Leeds", before: 100, now: 0 }]
    }),
    true
  );

  const db = createTestD1();
  const at = "2026-12-01T00:00:00.000Z";
  db.insert("api_webhooks", {
    id: "w1",
    owner_email: "pro@acme.dev",
    url: "https://hooks.example/seo",
    events_json: JSON.stringify(["ai_visibility.dropped"]),
    status: "active",
    created_at: at,
    updated_at: at
  });
  const hooks = [];
  await sendVisibilityAlerts(
    { WAITLIST_DB: db, SEOFIXKIT_API_WEBHOOK_SECRET: "test-secret" },
    { id: "r1", site_id: "s1", owner_email: "pro@acme.dev" },
    { brand: { host: "acme.com" } },
    drop,
    {
      fetcher: async (url, init) => {
        hooks.push(JSON.parse(init.body));
        return new Response("ok");
      },
      resolvesToPrivateAddress: async () => false
    }
  );
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].event, "ai_visibility.dropped");
  assert.equal(hooks[0].data.visibility.overtakenBy[0].name, "Rival");

  const parts = alertParts("ai_visibility.dropped", hooks[0].data);
  assert.equal(parts.header, "AI answers name acme.com less often");
  assert.match(parts.body, /Named in 100% → 0% of answers/);
  assert.match(parts.body, /Rival: 9% → 100% share of voice \(you: 0%\)/);
  const rivalOnly = alertParts("ai_visibility.dropped", { site: { host: "acme.com" }, visibility: overtaken });
  assert.equal(rivalOnly.header, "Rival overtook acme.com in AI answers");
  const email = visibilityDropEmail({ host: "acme.com", drop, appOrigin: "https://x", unsubscribeUrl: "https://x/u" });
  assert.equal(email.subject, "AI answers name acme.com less often");
  assert.match(
    email.text,
    /Named in 0% of AI answers \(likely 0–28%\), down from 100% \(likely 72–100%\) at the last full check\. The ranges don't overlap/
  );
  assert.match(email.text, /Rival now has 100% share of voice \(was 9%\), ahead of your 0%/);
});

test("when every area dropped, webhooks that only take the overall drop still get it, with the rival who overtook", async () => {
  const { alertParts } = await import("../worker/lib/slack.js");
  const { sendAreaAlerts, sendVisibilityAlerts, areaDropEmail } = await import("../worker/lib/ai-visibility-alerts.js");
  const db = createTestD1();
  const at = "2026-12-01T00:00:00.000Z";
  const hook = (id, url, events) =>
    db.insert("api_webhooks", {
      id,
      owner_email: "pro@acme.dev",
      url,
      events_json: JSON.stringify(events),
      status: "active",
      created_at: at,
      updated_at: at
    });
  hook("only-dropped", "https://hooks.example/dropped", ["ai_visibility.dropped"]);
  hook("both", "https://hooks.example/both", ["ai_visibility.dropped", "ai_visibility.area_dropped"]);
  hook("slack", "https://hooks.slack.com/services/T0/B0/x", ["ai_visibility.dropped", "ai_visibility.area_dropped"]);
  hook("discord", "https://discord.com/api/webhooks/1/x", ["ai_visibility.dropped", "ai_visibility.citation_lost"]);
  const delivered = [];
  const options = {
    fetcher: async (url, init) => {
      delivered.push([String(url), JSON.parse(init.body).event || "chat"]);
      return new Response("ok");
    },
    resolvesToPrivateAddress: async () => false
  };
  const env = { WAITLIST_DB: db, SEOFIXKIT_API_WEBHOOK_SECRET: "test-secret" };
  const run = { id: "r1", site_id: "s1", owner_email: "pro@acme.dev" };
  const plan = { brand: { host: "acme.com" } };
  const drop = {
    before: 90,
    now: 10,
    answers: 20,
    margin: 20,
    mentionDrop: true,
    share: { before: 80, now: 10 },
    overtakenBy: [{ name: "Pipe Pros", host: "pipepros.com", before: 10, now: 100 }]
  };
  await sendVisibilityAlerts(env, run, plan, drop, { ...options, coveredByAreas: true });
  assert.deepEqual(delivered.map(([url]) => url).sort(), [
    "https://discord.com/api/webhooks/1/x",
    "https://hooks.example/dropped"
  ]);

  delivered.length = 0;
  await sendAreaAlerts(env, run, plan, [{ area: "Leeds", before: 90, now: 10 }], options, drop);
  assert.deepEqual(delivered.map(([url]) => url).sort(), [
    "https://hooks.example/both",
    "https://hooks.slack.com/services/T0/B0/x"
  ]);
  const areaPayload = {
    site: { host: "acme.com" },
    areas: [{ area: "Leeds", before: 90, now: 10 }],
    visibility: drop
  };
  assert.match(
    alertParts("ai_visibility.area_dropped", areaPayload).body,
    /Pipe Pros overtook you: 10% → 100% share of voice \(you: 10%\)/
  );
  const email = areaDropEmail({
    host: "acme.com",
    areas: areaPayload.areas,
    visibility: drop,
    appOrigin: "https://x",
    unsubscribeUrl: "https://x/u"
  });
  assert.match(email.text, /Pipe Pros now has 100% share of voice \(was 10%\), ahead of your 10%/);

  delivered.length = 0;
  await sendVisibilityAlerts(env, run, plan, drop, options);
  assert.equal(delivered.length, 4, "with no area cover, every subscriber gets the overall alert");
});

test("a partial area drop leaves the rival news to the overall alert", async () => {
  const { areaAlertVisibility } = await import("../shared/ai-visibility-depth.js");
  const drop = { before: 90, now: 10, overtakenBy: [{ name: "Pipe Pros", before: 10, now: 100 }] };
  const areas = [
    { area: "Leeds", answers: 10 },
    { area: "York", answers: 10 }
  ];
  assert.equal(areaAlertVisibility({ visibilityDrop: drop, areas, areaDrops: [{ area: "Leeds" }] }), null);
  assert.equal(
    areaAlertVisibility({ visibilityDrop: drop, areas, areaDrops: [{ area: "Leeds" }, { area: "York" }] }),
    drop
  );
  assert.equal(areaAlertVisibility({ areas, areaDrops: [{ area: "Leeds" }, { area: "York" }] }), null);
});

test("branded objection and use-case prompts", () => {
  const category = brandCategory({ tracked: ["What is the best phone for gaming?"] });
  assert.equal(category, "phone");
  assert.equal(brandCategory({ local: { category: "Plumber" }, tracked: [] }), "plumber");
  const ideas = brandedPromptIdeas({
    brandNames: ["Nova", "Nova S5"],
    tracked: ["Is this true about Nova: battery drains fast on long trips?"],
    objections: [
      { text: "Battery drains fast on long trips", count: 3 },
      { text: "Nova S5 runs hot when charging.", count: 1 },
      "Camera struggles in low light"
    ],
    aspects: {
      brands: ["Nova", "Rival"],
      rows: [
        { aspect: "speed", byBrand: { Nova: { positive: 4, negative: 1 }, Rival: { positive: 1, negative: 0 } } },
        { aspect: "price", byBrand: { Nova: { positive: 0, negative: 3 } } },
        { aspect: "other", byBrand: { Nova: { positive: 9, negative: 0 } } }
      ]
    },
    category,
    pages: [
      {
        url: "https://nova.test/help/charging-heat",
        title: "Why your phone gets warm while charging",
        path: "/help/charging-heat"
      }
    ]
  });
  assert.deepEqual(
    ideas.map((idea) => [idea.text, idea.source, idea.answered ?? null]),
    [
      ["Is it true that Nova S5 runs hot when charging?", "objection", true],
      ["Is this true about Nova: camera struggles in low light?", "objection", false],
      ["What is the best phone for speed?", "use_case", null]
    ]
  );
  assert.equal(ideas[0].page.url, "https://nova.test/help/charging-heat");
  assert.deepEqual(brandedPromptIdeas({ brandNames: [], objections: ["Slow"] }), []);
});

test("a model change is marked on the trend even across a check the engine missed, and the move since says so", () => {
  const point = (at, models, mentionRate) => ({
    at,
    models,
    mentionRate,
    answers: 10,
    byEngine: { anthropic: { mentionRate, citationRate: 0, answers: 10 } }
  });
  const trend = modelShifts([
    point("1", { anthropic: ["claude-opus-5-5"] }, 40),
    point("2", {}, 40),
    point("3", { anthropic: ["claude-sonnet-5-6"] }, 70)
  ]);
  assert.deepEqual(
    trend.map((row) => row.modelChanged),
    [false, false, true]
  );
  const shift = { provider: "anthropic", from: "claude-opus-5-5", to: "claude-sonnet-5-6" };
  assert.deepEqual(trend[2].shifts, [shift]);
  assert.deepEqual(trendMove(trend, "mentionRate", "anthropic").modelChanged, [shift]);
  assert.deepEqual(trendMove(trend, "mentionRate").modelChanged, [shift]);
  assert.equal(trendMove(trend, "mentionRate", "gemini"), null);
  assert.equal(trendMove(trend.slice(0, 2), "mentionRate").modelChanged, undefined);
});

test("an AI fix that moved answers in under three weeks says the read is early", async () => {
  const { fixVerdict, verdictSentence, VERDICT_EARLY_DAYS } = await import("../shared/ai-fix-verdict.js");
  const rows = (day, cited) =>
    Array.from({ length: 24 }, (_, index) => ({
      provider: "openai",
      prompt: `q${index % 4}`,
      createdAt: `${day}T10:00:00.000Z`,
      mentioned: index < cited,
      cited: index < cited
    }));
  const samples = [...rows("2026-11-01", 2), ...rows("2026-11-12", 18)];
  const young = fixVerdict({ samples, day: "2026-11-05", today: "2026-11-15" });
  assert.equal(young.status, "moved_up");
  assert.equal(young.earlyDays, 10);
  assert.match(verdictSentence(young, "acme.dev"), /Early read: 10 days since the change/);

  const settled = fixVerdict({ samples, day: "2026-11-05", today: "2026-12-06" });
  assert.equal(settled.status, "moved_up");
  assert.equal(settled.earlyDays, undefined, `${VERDICT_EARLY_DAYS} days or more is no longer early`);
  assert.doesNotMatch(verdictSentence(settled, "acme.dev"), /Early read/);
});
