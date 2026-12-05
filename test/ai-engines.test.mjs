import assert from "node:assert/strict";
import { test } from "node:test";
import { askEngine, perplexityModel } from "../worker/lib/ai-answer-engines.js";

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
    { AI_VISIBILITY_PERPLEXITY_API_KEY: "k" },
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
    askEngine({ AI_VISIBILITY_PERPLEXITY_API_KEY: "k" }, { key: "perplexity", model: "sonar" }, "q", async () =>
      Response.json({ status: "failed", error: { message: "boom" }, output: [] })
    ),
    /boom/,
    "a failed run arrives as HTTP 200 and still counts as a failure"
  );
});
