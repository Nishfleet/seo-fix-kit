import assert from "node:assert/strict";
import { test } from "node:test";
import { askEngine, perplexityModel } from "../worker/lib/ai-answer-engines.js";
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
