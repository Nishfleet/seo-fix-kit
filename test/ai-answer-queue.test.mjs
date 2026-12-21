import assert from "node:assert/strict";
import test from "node:test";
import {
  askEngine,
  configuredEngines,
  engineStatus,
  judgeEngine,
  parseLlmScraper
} from "../worker/lib/ai-answer-engines.js";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { createTestD1 } from "./support/d1.mjs";

const owner = "pro@trailco.dev";
const at = "2026-12-01T00:00:00.000Z";
const dfs = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" };

const scraped = (markdown, sources = []) => ({
  tasks: [{ status_code: 20000, result: [{ model: "gpt-5", markdown, sources, items: [] }] }]
});

function trackedSite(db, engines) {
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
    target_host: "trailco.com",
    brand_json: JSON.stringify({ name: "Trailco", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify([{ text: "Best trail shoes" }]),
    engines_json: JSON.stringify(engines),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
}

function scraperFetcher(answer) {
  const calls = [];
  const fetcher = async (url, init) => {
    const href = String(url);
    calls.push({ href, body: init?.body ? JSON.parse(init.body) : null });
    if (href.endsWith("/llm_scraper/task_post")) {
      const engine = href.includes("/gemini/") ? "gemini" : "chat_gpt";
      return Response.json({ tasks: [{ status_code: 20100, id: `${engine}-task` }] });
    }
    if (href.includes("/llm_scraper/task_get/advanced/")) return Response.json(answer());
    return new Response("not found", { status: 404 });
  };
  return { calls, fetcher };
}

const ageTasks = (db, minutes) =>
  db.rows(`UPDATE ai_answer_tasks SET posted_at = ?`, new Date(Date.now() - minutes * 60_000).toISOString());

test("ChatGPT and Gemini work from the answer scraper alone, Perplexity through DataForSEO, and the judge still needs a real key", () => {
  assert.deepEqual(
    configuredEngines(dfs).map((engine) => engine.key),
    ["openai", "perplexity", "gemini"]
  );
  assert.equal(engineStatus(dfs).find((engine) => engine.key === "openai").scraped, true);
  assert.equal(judgeEngine(dfs), null);
  assert.deepEqual(configuredEngines({ ...dfs, AI_ANSWER_SCRAPER: "false" }), []);
  assert.equal(judgeEngine({ ...dfs, AI_VISIBILITY_GEMINI_API_KEY: "k" }).key, "gemini");
});

test("an answer is read from the scraper's markdown, or from its text blocks when markdown is missing", () => {
  assert.deepEqual(
    parseLlmScraper(
      scraped("Trailco leads.", [
        { url: "https://trailco.com/shoes", title: "Trailco shoes" },
        { url: "https://trailco.com/shoes", title: "Again" },
        { url: "not a link" }
      ])
    ),
    {
      text: "Trailco leads.",
      citations: [{ url: "https://trailco.com/shoes", title: "Trailco shoes" }],
      model: "gpt-5",
      via: "app"
    }
  );
  const blocks = {
    tasks: [
      {
        result: [
          {
            items: [
              { type: "gemini_text", markdown: "First." },
              { type: "gemini_images" },
              { type: "gemini_text", text: "Second." }
            ]
          }
        ]
      }
    ]
  };
  assert.equal(parseLlmScraper(blocks).text, "First.\nSecond.");
});

test("an on-demand question without an API key asks the live scraper in the site's country", async () => {
  const calls = [];
  const live = async (url, init) => {
    calls.push({ href: String(url), body: JSON.parse(init.body) });
    return Response.json(scraped("Trailco is a good pick."));
  };
  const answer = await askEngine(dfs, { key: "gemini", model: "x" }, "Best trail shoes", live, {
    market: { country: "GB", languageCode: "en", locationCode: 2826 }
  });
  assert.equal(answer.text, "Trailco is a good pick.");
  assert.match(calls[0].href, /\/ai_optimization\/gemini\/llm_scraper\/live\/advanced$/);
  assert.deepEqual(calls[0].body, [{ keyword: "Best trail shoes", language_code: "en", location_code: 2826 }]);
  await askEngine(dfs, { key: "openai", model: "x" }, "Best trail shoes", live);
  assert.match(calls[1].href, /\/chat_gpt\/llm_scraper\/live\/advanced$/);
  assert.equal(calls[1].body[0].force_web_search, true, "ChatGPT is made to search the web like the API path");
});

test("scheduled answers go to the standard queue, and the run finishes once they are collected", async () => {
  const db = createTestD1();
  trackedSite(db, ["openai", "gemini"]);
  const { calls, fetcher } = scraperFetcher(() =>
    scraped("Trailco is a good pick.", [{ url: "https://trailco.com/", title: "Trailco" }])
  );
  const env = { WAITLIST_DB: db, ...dfs };
  const options = { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } };

  const first = await runAiVisibility(env, options);
  assert.equal(first.finished, 0);
  assert.deepEqual(
    calls.filter((call) => call.href.endsWith("/task_post")).map((call) => call.href.split("/")[5]),
    ["chat_gpt", "gemini"]
  );
  const posted = calls.filter((call) => call.href.endsWith("/task_post")).map((call) => call.body[0]);
  assert.equal(posted[0].keyword, "Best trail shoes");
  assert.deepEqual(
    posted.map((body) => body.force_web_search),
    [true, undefined],
    "Gemini has no such field"
  );
  assert.equal(db.rows(`SELECT * FROM ai_visibility_samples`).length, 0);
  assert.deepEqual(
    db.rows(`SELECT provider, status FROM ai_answer_tasks ORDER BY provider`).map((row) => [row.provider, row.status]),
    [
      ["gemini", "posted"],
      ["openai", "posted"]
    ]
  );

  ageTasks(db, 2);
  const second = await runAiVisibility(env, options);
  assert.equal(second.collected, 2);
  assert.equal(second.finished, 1);
  const samples = db.rows(
    `SELECT provider, mentioned, model, citations_json FROM ai_visibility_samples ORDER BY provider`
  );
  assert.deepEqual(
    samples.map((row) => [row.provider, row.mentioned, row.model]),
    [
      ["gemini", 1, "gpt-5"],
      ["openai", 1, "gpt-5"]
    ]
  );
  assert.equal(JSON.parse(samples[0].citations_json)[0].url, "https://trailco.com/");
  assert.equal(db.rows(`SELECT status FROM ai_visibility_runs`)[0].status, "done");
});

test("an answer still queued after two hours counts as an error so the run can finish", async () => {
  const db = createTestD1();
  trackedSite(db, ["openai"]);
  const { fetcher } = scraperFetcher(() => ({ tasks: [{ status_code: 40602 }] }));
  const env = { WAITLIST_DB: db, ...dfs };
  const options = { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } };

  await runAiVisibility(env, options);
  ageTasks(db, 30);
  assert.equal((await runAiVisibility(env, options)).finished, 0);
  ageTasks(db, 121);
  assert.equal((await runAiVisibility(env, options)).finished, 1);
  assert.equal(
    db.rows(`SELECT error FROM ai_visibility_samples`)[0].error,
    "The answer did not arrive within 2 hours."
  );
});

test("a scraper that refuses the task falls back to the engine's API", async () => {
  const db = createTestD1();
  trackedSite(db, ["openai"]);
  const fetcher = async (url) => {
    if (String(url).includes("dataforseo")) return Response.json({ tasks: [{ status_code: 40200 }] });
    return Response.json({
      output: [{ type: "message", content: [{ type: "output_text", text: "Trailco is a good pick." }] }]
    });
  };
  const env = { WAITLIST_DB: db, ...dfs, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const result = await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });
  assert.equal(result.finished, 1);
  assert.equal(db.rows(`SELECT mentioned FROM ai_visibility_samples`)[0].mentioned, 1);
  assert.equal(db.rows(`SELECT COUNT(*) AS n FROM ai_answer_tasks`)[0].n, 0);
});

const spend = (db, who) =>
  db.rows(
    `SELECT ROUND(SUM(usd), 4) AS usd, SUM(calls) AS calls FROM vendor_spend WHERE owner_email = ?1 AND (?1 LIKE '*%' OR length(month) = 7)`,
    who
  )[0];

test("with the data allowance used up and no API key, an answer is an error and nothing is asked", async () => {
  const db = createTestD1();
  trackedSite(db, ["openai"]);
  const month = new Date().toISOString().slice(0, 7);
  db.insert("vendor_spend", { owner_email: owner, month, vendor: "dataforseo", calls: 1, usd: 999, updated_at: at });
  const { calls, fetcher } = scraperFetcher(() => scraped("Trailco is a good pick."));
  const env = { WAITLIST_DB: db, ...dfs };
  const result = await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });
  assert.equal(result.finished, 1);
  assert.deepEqual(
    calls.filter((call) => call.href.includes("dataforseo")),
    []
  );
  assert.match(db.rows(`SELECT error FROM ai_visibility_samples`)[0].error, /data allowance is used up/);
  assert.deepEqual(spend(db, owner), { usd: 999, calls: 1 });
});

test("a live scraper answer is charged to the daily data ceiling and stops once it is reached", async () => {
  const db = createTestD1();
  const live = async () => Response.json(scraped("Trailco is a good pick."));
  const env = { WAITLIST_DB: db, ...dfs, DATA_SPEND_DAILY_USD: "0.005" };
  await askEngine(env, { key: "openai", model: "x" }, "Best trail shoes", live);
  assert.deepEqual(spend(db, "*"), { usd: 0.004, calls: 1 });
  await assert.rejects(
    askEngine(env, { key: "openai", model: "x" }, "Best trail shoes", live),
    /paid data ceiling is reached/
  );
  const refused = async () => Response.json({ tasks: [{ status_code: 40501, status_message: "Invalid field" }] });
  await assert.rejects(askEngine({ ...env, DATA_SPEND_DAILY_USD: "1" }, { key: "openai", model: "x" }, "Q", refused));
  assert.deepEqual(spend(db, "*"), { usd: 0.004, calls: 1 }, "a refused task isn't billed, so it isn't charged");
});

test("a queued answer the scraper rejects gives its charge back", async () => {
  const db = createTestD1();
  trackedSite(db, ["openai"]);
  const { fetcher } = scraperFetcher(() => ({ tasks: [{ status_code: 40501, status_message: "Invalid field" }] }));
  const env = { WAITLIST_DB: db, ...dfs };
  const options = { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } };
  await runAiVisibility(env, options);
  assert.deepEqual(spend(db, owner), { usd: 0.0012, calls: 1 });
  ageTasks(db, 2);
  assert.equal((await runAiVisibility(env, options)).finished, 1);
  assert.deepEqual(spend(db, owner), { usd: 0, calls: 0 });
  assert.deepEqual(spend(db, "*"), { usd: 0, calls: 0 });
});

test("a lost citation across a switch between the API and the app is a method change, not an alert", async () => {
  const { lostCitations } = await import("../shared/ai-visibility-depth.js");
  const before = { provider: "openai", prompt: "Best trail shoes", cited: true, citations: [] };
  const now = { provider: "openai", prompt: "Best trail shoes", cited: false, citations: [], via: "app" };
  const [switched] = lostCitations([before, before, before], [now]);
  assert.deepEqual(switched.methodChange, { from: "api", to: "app" });
  assert.equal(switched.withinNoise, true);
  const [same] = lostCitations([before, before, before], [{ ...now, via: "api" }]);
  assert.equal(same.methodChange, undefined);
  assert.equal(same.withinNoise, undefined);
});

test("costs quote app answers at the scraper's price, and API-key engines at API prices", async () => {
  const { answerUnitCosts } = await import("../worker/lib/ai-answer-engines.js");
  assert.equal(answerUnitCosts(dfs).openai, 0.004);
  assert.equal(answerUnitCosts(dfs, { queued: true }).gemini, 0.0012);
  assert.equal(answerUnitCosts({ ...dfs, AI_VISIBILITY_OPENAI_API_KEY: "k" }).openai, 0.02);
  assert.equal(answerUnitCosts({ ...dfs, AI_VISIBILITY_OPENAI_API_KEY: "k" }, { queued: true }).openai, 0.0012);
  assert.equal(answerUnitCosts({}).openai, 0.02);
  assert.equal(answerUnitCosts(dfs).anthropic, 0.05);
});

test("ChatGPT's real searches, pages it read but didn't cite and brands it named are kept and summarised", async () => {
  const payload = {
    tasks: [
      {
        status_code: 20000,
        result: [
          {
            model: "gpt-5",
            markdown: "Rival Run and Trailco are good picks.",
            sources: [{ url: "https://rivalrun.com/best", title: "Best" }],
            fan_out_queries: ["best trail running shoes 2026", "best trail running shoes 2026", "trail shoes reviews"],
            search_results: [
              { url: "https://rivalrun.com/best", title: "Best" },
              { url: "https://trailco.com/shoes", title: "Trailco shoes" },
              { url: "https://rivalrun.com/guide", title: "Rival guide" },
              { url: "https://other.example/x", title: "Other" }
            ],
            brand_entities: [{ title: "Rival Run" }, { title: "Hoka" }, { title: "Trailco" }]
          }
        ]
      }
    ]
  };
  const answer = parseLlmScraper(payload);
  assert.deepEqual(answer.fanOut, ["best trail running shoes 2026", "trail shoes reviews"]);
  assert.deepEqual(
    answer.retrieved.map((page) => page.url),
    ["https://trailco.com/shoes", "https://rivalrun.com/guide", "https://other.example/x"]
  );
  assert.deepEqual(answer.brands, ["Rival Run", "Hoka", "Trailco"]);
  assert.equal(parseLlmScraper(scraped("Plain.")).fanOut, undefined);

  const db = createTestD1();
  trackedSite(db, ["openai"]);
  db.rows(
    `UPDATE ai_visibility_sites SET competitors_json = ?`,
    JSON.stringify([{ name: "Rival Run", host: "rivalrun.com" }])
  );
  const { fetcher } = scraperFetcher(() => payload);
  const env = { WAITLIST_DB: db, ...dfs };
  const options = { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } };
  await runAiVisibility(env, options);
  ageTasks(db, 2);
  await runAiVisibility(env, options);
  const summary = JSON.parse(db.rows(`SELECT summary_json FROM ai_visibility_runs`)[0].summary_json);
  assert.deepEqual(summary.appSearches, [
    {
      prompt: "Best trail shoes",
      engines: ["openai"],
      searches: ["best trail running shoes 2026", "trail shoes reviews"]
    }
  ]);
  assert.deepEqual(
    summary.retrievedNotCited.own.map((page) => page.url),
    ["https://trailco.com/shoes"]
  );
  assert.deepEqual(
    summary.retrievedNotCited.rivals.map((page) => [page.name, page.url]),
    [["Rival Run", "https://rivalrun.com/guide"]]
  );
  assert.deepEqual(
    summary.chatgptVerdicts.rows.map((row) => [row.prompt, row.verdict, row.pages.map((page) => page.url)]),
    [["Best trail shoes", "found_not_cited", ["https://trailco.com/shoes"]]]
  );
  assert.deepEqual(
    summary.appBrands.map((row) => [row.name, row.tracked]),
    [
      ["Hoka", false],
      ["Rival Run", true],
      ["Trailco", true]
    ]
  );

  assert.equal(
    db.rows(`SELECT COUNT(*) AS n FROM ai_visibility_samples WHERE analysis_json LIKE '%"fanOut"%'`)[0].n,
    1,
    "question ideas find the stored searches"
  );
  const { promptIdeas } = await import("../shared/ai-visibility-depth.js");
  const ideas = promptIdeas({
    tracked: ["Best trail shoes"],
    fanOut: [{ query: "best trail running shoes 2026", seed: "Best trail shoes" }]
  });
  assert.deepEqual(ideas[0], {
    text: "best trail running shoes 2026?",
    source: "fan_out",
    detail: "Best trail shoes"
  });
});

test("the report fan-out uses the searches ChatGPT ran and says whether it cited or only read the page", async () => {
  const { seedOnPage } = await import("../worker/routes/fan-out.js");
  const { fanOutResult } = await import("../shared/ai-answer-readiness.js");
  const answer = {
    citations: [{ url: "https://www.trailco.com/shoes/" }],
    retrieved: [{ url: "https://trailco.com/guide" }]
  };
  assert.equal(seedOnPage("https://trailco.com/shoes", answer), "cited");
  assert.equal(seedOnPage("https://trailco.com/guide/", answer), "read");
  assert.equal(seedOnPage("https://trailco.com/about", answer), "not_found");
  const result = fanOutResult(
    { url: "https://trailco.com/", pages: [] },
    [
      {
        url: "https://trailco.com/guide",
        label: "Guide",
        seed: "trail shoes",
        questions: ["best trail running shoes 2026"],
        onPage: "read"
      }
    ],
    { engine: "openai", method: "app" }
  );
  assert.equal(result.method, "app");
  assert.equal(result.pages[0].onPage, "read");
  assert.equal(fanOutResult({}, [], { engine: "perplexity" }).method, "suggested");
});

test("the report fan-out asks ChatGPT from the site's search country", async () => {
  const { fanOutMarket } = await import("../worker/routes/fan-out.js");
  const { scrapeAnswerLive } = await import("../worker/lib/ai-answer-engines.js");
  const { fanOutResult } = await import("../shared/ai-answer-readiness.js");
  const db = createTestD1();
  const env = { ...dfs, WAITLIST_DB: db };
  const market = await fanOutMarket(env, owner, { url: "https://laufschuhe.de/" });
  assert.equal(market.country, "DE");
  assert.equal(market.locationCode, 2276);
  const bodies = [];
  const fetcher = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return Response.json(scraped("Antwort"));
  };
  await scrapeAnswerLive(env, "openai", "trail laufschuhe test damen", fetcher, { market });
  assert.equal(bodies[0][0].location_code, 2276);
  assert.equal(bodies[0][0].language_code, "de");
  assert.equal(fanOutResult({}, [], { askedFrom: market.country }).askedFrom, "DE");
});

test("a failing Gemini key falls back to the answer scraper, and /api/status quotes the key's error", async () => {
  const { integrationStatus } = await import("../worker/routes/status.js");
  const db = createTestD1();
  const calls = [];
  const fetcher = async (url) => {
    calls.push(String(url));
    if (String(url).includes("generateContent")) {
      return Response.json({ error: { message: "Resource has been exhausted" } }, { status: 429 });
    }
    return Response.json(scraped("Trailco is a good pick."));
  };
  const env = { ...dfs, AI_VISIBILITY_GEMINI_API_KEY: "k", WAITLIST_DB: db };
  const answer = await askEngine(env, { key: "gemini", model: "x" }, "Best trail shoes", fetcher);
  assert.equal(answer.text, "Trailco is a good pick.");
  assert.match(calls[1], /\/gemini\/llm_scraper\/live\/advanced$/);
  const ai = (await integrationStatus(env)).find((item) => item.key === "ai-engines");
  assert.match(
    ai.detail,
    /Gemini API key is failing \(HTTP 429: Resource has been exhausted\), so Gemini answers come/
  );

  await assert.rejects(
    askEngine({ AI_VISIBILITY_GEMINI_API_KEY: "k", WAITLIST_DB: db }, { key: "gemini", model: "x" }, "q", fetcher),
    /HTTP 429/,
    "without the scraper the key's error still surfaces"
  );
});

test("Perplexity is asked through DataForSEO's LLM responses when there is no Perplexity key", async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ href: String(url), body: JSON.parse(init.body) });
    return Response.json({
      tasks: [
        {
          status_code: 20000,
          result: [
            {
              model_name: "sonar",
              items: [
                {
                  type: "message",
                  sections: [
                    {
                      type: "text",
                      text: "Trailco is a good pick.",
                      annotations: [
                        { title: "Trailco", url: "https://trailco.com/" },
                        { title: "Again", url: "https://trailco.com/" }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    });
  };
  const env = { ...dfs, WAITLIST_DB: createTestD1() };
  assert.ok(configuredEngines(env).some((engine) => engine.key === "perplexity"));
  assert.equal(engineStatus(env).find((engine) => engine.key === "perplexity").relayed, true);
  const answer = await askEngine(env, { key: "perplexity", model: "perplexity/sonar" }, "Best trail shoes", fetcher);
  assert.match(calls[0].href, /\/ai_optimization\/perplexity\/llm_responses\/live$/);
  assert.deepEqual(calls[0].body, [{ user_prompt: "Best trail shoes", model_name: "sonar", web_search: true }]);
  assert.deepEqual(answer, {
    text: "Trailco is a good pick.",
    citations: [{ url: "https://trailco.com/", title: "Trailco" }],
    model: "sonar",
    via: "api"
  });
  assert.equal(
    engineStatus({ ...env, AI_VISIBILITY_PERPLEXITY_API_KEY: "k" }).find((engine) => engine.key === "perplexity")
      .relayed,
    undefined,
    "a real key is used first"
  );
});
