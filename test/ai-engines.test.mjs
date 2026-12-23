import assert from "node:assert/strict";
import { test } from "node:test";
import { askEngine, perplexityModel } from "../worker/lib/ai-answer-engines.js";
import { priceAiUsageUsd } from "../shared/ai-pricing.js";
import { createTestD1 } from "./support/d1.mjs";

test("Perplexity is asked through the Agent API with web search forced", async () => {
  let sent;
  const fetcher = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return Response.json({
      status: "completed",
      output: [
        { type: "search_results", queries: ["q"], results: [{ id: 1, url: "https://site.com/a", title: "A" }] },
        { type: "message", content: [{ type: "output_text", text: "Try Site [1]", annotations: [] }] }
      ]
    });
  };
  const answer = await askEngine(
    { AI_VISIBILITY_PERPLEXITY_API_KEY: "k", WAITLIST_DB: createTestD1() },
    { key: "perplexity", model: "sonar" },
    "best tool?",
    fetcher
  );
  assert.equal(sent.url, "https://api.perplexity.ai/v1/agent");
  assert.deepEqual(Object.keys(sent.body).sort(), ["input", "instructions", "model", "tool_choice", "tools"]);
  assert.equal(sent.body.model, "perplexity/sonar");
  assert.deepEqual(answer, {
    text: "Try Site [1]",
    citations: [{ url: "https://site.com/a", title: "A" }],
    model: ""
  });
  assert.equal(perplexityModel("openai/gpt-6-luna"), "openai/gpt-6-luna");
  await assert.rejects(
    askEngine(
      { AI_VISIBILITY_PERPLEXITY_API_KEY: "k", WAITLIST_DB: createTestD1() },
      { key: "perplexity", model: "sonar" },
      "q",
      async () => Response.json({ status: "failed", error: { message: "boom" }, output: [] })
    ),
    /boom/,
    "a failed run arrives as HTTP 200 and still counts as a failure"
  );
});

test("Gemini sources are followed from Google's redirect links to the cited page", async () => {
  const redirect = (id) => `https://vertexaisearch.cloud.google.com/grounding-api-redirect/${id}`;
  const asked = [];
  const fetcher = async (url, init) => {
    asked.push({ url: String(url), redirect: init?.redirect });
    if (String(url).includes("generateContent")) {
      return new Response(
        JSON.stringify({
          modelVersion: "gemini-3.5-flash-lite",
          candidates: [
            {
              content: { parts: [{ text: "Try a pull saw." }] },
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: redirect("a"), title: "reddit.com" } },
                  { web: { uri: redirect("b"), title: "example.com" } },
                  { web: { uri: redirect("c"), title: "broken.com" } }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.endsWith("/a")) {
      return new Response(null, {
        status: 302,
        headers: { location: "https://www.reddit.com/r/woodworking/comments/abc123/best_pull_saw/" }
      });
    }
    if (url.endsWith("/b"))
      return new Response(null, { status: 302, headers: { location: "https://example.com/saws" } });
    throw new Error("network down");
  };
  const answer = await askEngine(
    { AI_VISIBILITY_GEMINI_API_KEY: "k", WAITLIST_DB: createTestD1() },
    { key: "gemini", model: "gemini-3.5-flash-lite" },
    "best pull saw",
    fetcher
  );
  assert.deepEqual(
    answer.citations.map((item) => item.url),
    ["https://www.reddit.com/r/woodworking/comments/abc123/best_pull_saw/", "https://example.com/saws", redirect("c")]
  );
  assert.equal(answer.citations[0].title, "");
  assert.equal(answer.citations[2].title, "broken.com");
  assert.ok(asked.filter((call) => call.url.startsWith(redirect(""))).every((call) => call.redirect === "manual"));
});

test("Claude answers send effort and the dynamic web search tool on Haiku 5.5 and Sonnet 5.6, and the basic tool without effort on Haiku 4.5", async () => {
  const sent = [];
  const fetcher = async (url, init) => {
    sent.push({ headers: init.headers, body: JSON.parse(init.body) });
    return Response.json({ model: "m", content: [{ type: "text", text: "ok" }], usage: {}, stop_reason: "end_turn" });
  };
  const env = { AI_VISIBILITY_ANTHROPIC_API_KEY: "k", WAITLIST_DB: createTestD1() };
  for (const model of ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-5", "claude-haiku-4-5"]) {
    await askEngine(env, { key: "anthropic", model }, "best tool?", fetcher);
  }
  const [haiku, sonnet, opus, oldHaiku] = sent;
  assert.deepEqual(haiku.body.output_config, { effort: "low" });
  assert.equal(haiku.body.tools[0].type, "web_search_20260209");
  assert.equal(haiku.body.fallbacks, undefined, "Haiku 5.5 has no server-side fallback");
  assert.equal(haiku.headers["anthropic-beta"], undefined);
  assert.deepEqual(sonnet.body.output_config, { effort: "low" });
  assert.equal(sonnet.body.tools[0].type, "web_search_20260209");
  assert.equal(sonnet.body.fallbacks, "default");
  assert.equal(sonnet.headers["anthropic-beta"], "server-side-fallback-2026-07-01");
  assert.equal(opus.body.fallbacks, "default");
  assert.equal(oldHaiku.body.output_config, undefined);
  assert.equal(oldHaiku.body.tools[0].type, "web_search_20250305");
});

test("Claude answer spend is priced per model: Opus 5.5 $4 / $20, Sonnet 5.6 $2 / $10, Haiku 5.5 $0.10 / $0.50, $10 per 1,000 searches", () => {
  const million = { input: 1_000_000, output: 1_000_000, searches: 0 };
  assert.equal(priceAiUsageUsd("anthropic", "claude-opus-5-5", million), 24);
  assert.equal(priceAiUsageUsd("anthropic", "claude-sonnet-5-6", million), 12);
  assert.ok(Math.abs(priceAiUsageUsd("anthropic", "claude-haiku-5-5", million) - 0.6) < 1e-9);
  assert.equal(priceAiUsageUsd("anthropic", "claude-haiku-4-5", million), 6);
  assert.ok(
    Math.abs(priceAiUsageUsd("anthropic", "claude-haiku-5-5", { input: 0, output: 0, searches: 1000 }) - 10) < 1e-9
  );
});
