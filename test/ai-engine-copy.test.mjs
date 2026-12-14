import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { buildProUpsell, buildWelcome } from "../worker/lib/lifecycle-emails.js";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const read = async (path, env) => (await app.fetch(new Request(`https://seofixkit.com${path}`), env, ctx)).text();
const TWO_ENGINES = { AI_VISIBILITY_OPENAI_API_KEY: "k", AI_VISIBILITY_ANTHROPIC_API_KEY: "k" };
const ALL_FOUR = /ChatGPT, Claude, Perplexity and Gemini/;

test("public pages name only the AI engines whose keys are set, and none while tracking is off", async () => {
  const off = await read("/ai-answer-readiness", {});
  assert.doesNotMatch(off, ALL_FOUR);
  assert.match(off, /switching on soon for Pro and Agency Workspace/);
  const on = await read("/ai-answer-readiness", TWO_ENGINES);
  assert.match(on, /Pro and Agency Workspace also track what ChatGPT and Claude say about you/);
  assert.match(on, /Tracking citations across ChatGPT and Claude is a separate feature/);
  assert.doesNotMatch(on, ALL_FOUR);

  assert.match(await read("/llms.txt", {}), /AI visibility tracking .* is switching on soon/);
  assert.match(await read("/llms.txt", TWO_ENGINES), /citations and gaps across ChatGPT and Claude\./);
});

test("welcome and Pro emails promise AI answer tracking only while an engine is on", () => {
  const text = (email) => `${email.text}\n${email.html}`;
  const welcomeOff = text(buildWelcome({ appOrigin: "https://seofixkit.com", offerKey: "proof_monitoring" }));
  assert.doesNotMatch(welcomeOff, /Track AI answers|ChatGPT/);
  assert.match(welcomeOff, /Check AI readiness/);
  assert.match(
    text(buildWelcome({ appOrigin: "https://seofixkit.com", offerKey: "proof_monitoring", aiTracking: true })),
    /Track AI answers/
  );
  const upsell = (aiTracking) =>
    text(buildProUpsell({ appOrigin: "https://seofixkit.com", unsubscribeUrl: "u", aiTracking }));
  assert.doesNotMatch(upsell(false), /AI answers tracked|ChatGPT/);
  assert.match(upsell(true), /AI answers tracked/);
});
