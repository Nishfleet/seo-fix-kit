import assert from "node:assert/strict";
import test from "node:test";
import { createTestD1 } from "./support/d1.mjs";

test("local AI answers ask the engine that is cheapest by measured cost, not by the list-price table", async () => {
  const { localDepthForAudit } = await import("../worker/lib/local-depth.js");
  const env = {
    WAITLIST_DB: createTestD1(),
    AI_VISIBILITY_ANTHROPIC_API_KEY: "a",
    AI_VISIBILITY_ANTHROPIC_MODEL: "claude-haiku-5-5",
    AI_VISIBILITY_PERPLEXITY_API_KEY: "p",
    AI_VISIBILITY_PERPLEXITY_MODEL: "sonar-pro"
  };
  const now = Date.parse("2026-12-07T09:00:00Z");
  const log = (provider, model, usd) =>
    env.WAITLIST_DB.prepare(
      "INSERT INTO ai_call_log (at, day, feature, provider, model, outcome, usd) VALUES (?, '2026-12-06', 'ai-visibility', ?, ?, 'ok', ?)"
    )
      .bind("2026-12-06T10:00:00Z", provider, model, usd)
      .run();
  for (let i = 0; i < 6; i++) {
    await log("anthropic", "claude-haiku-5-5", 0.001);
    await log("perplexity", "sonar-pro", 0.03);
  }
  const asked = [];
  const fetcher = async (url) => {
    asked.push(new URL(String(url)).hostname);
    return new Response(JSON.stringify({ error: "stop" }), { status: 500 });
  };
  await localDepthForAudit(
    env,
    { owner_email: "o@example.com", target_url: "https://pipes.example/", access_mode: "founder-override" },
    {
      localSeo: { enabled: true, businessName: "Pipes R Us", address: "1 Main St, Leeds", localKeywords: ["plumber"] },
      fetcher,
      now
    }
  );
  assert.ok(asked.length > 0, "an engine was asked");
  assert.ok(
    asked.every((host) => host === "api.anthropic.com"),
    `Claude is cheaper by measured cost, though the table lists Perplexity lower: ${asked.join(", ")}`
  );
});
