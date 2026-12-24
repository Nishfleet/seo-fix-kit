import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  answeringEngines,
  refreshEngineHealth,
  resetEngineHealth,
  trackedEnginesText
} from "../worker/lib/ai-answer-engines.js";
import { keyedPlanFeatures } from "../worker/lib/plan-pricing.js";

const ENV_KEYS = { AI_VISIBILITY_ANTHROPIC_API_KEY: "a", AI_VISIBILITY_GEMINI_API_KEY: "g" };

/** @param {Array<{ provider: string, status: number }>} latest each engine's last AI visibility call */
const dbWith = (latest) => ({
  prepare: () => ({
    bind: () => ({ all: async () => ({ results: latest.map((row) => ({ ...row, at: "2026-12-20T17:49:32Z" })) }) })
  })
});

test("an engine whose last call failed for no credit or a bad key drops out of public copy and new sites", async () => {
  resetEngineHealth();
  const env = {
    ...ENV_KEYS,
    WAITLIST_DB: dbWith([
      { provider: "gemini", status: 402 },
      { provider: "anthropic", status: 200 }
    ])
  };
  assert.equal(trackedEnginesText(env), "Claude and Gemini");
  await refreshEngineHealth(env, Date.parse("2026-12-24T18:00:00Z"));
  assert.equal(trackedEnginesText(env), "Claude");
  assert.deepEqual(
    answeringEngines(env).map((engine) => engine.key),
    ["anthropic"]
  );
  assert.equal(keyedPlanFeatures(env).find((feature) => feature.key === "aiVisibility")?.engines, "Claude");
  resetEngineHealth();
});

test("a rate limit or an outage doesn't take an engine off, and a later success brings it back", async () => {
  resetEngineHealth();
  const now = Date.parse("2026-12-24T18:00:00Z");
  await refreshEngineHealth({ ...ENV_KEYS, WAITLIST_DB: dbWith([{ provider: "gemini", status: 429 }]) }, now);
  assert.equal(trackedEnginesText(ENV_KEYS), "Claude and Gemini");
  resetEngineHealth();
  await refreshEngineHealth({ ...ENV_KEYS, WAITLIST_DB: dbWith([{ provider: "gemini", status: 402 }]) }, now);
  assert.equal(trackedEnginesText(ENV_KEYS), "Claude");
  await refreshEngineHealth(
    { ...ENV_KEYS, WAITLIST_DB: dbWith([{ provider: "gemini", status: 200 }]) },
    now + 11 * 60_000
  );
  assert.equal(trackedEnginesText(ENV_KEYS), "Claude and Gemini");
  resetEngineHealth();
});

test("with every engine off, the pricing table offers no AI answer tracking", async () => {
  resetEngineHealth();
  await refreshEngineHealth(
    {
      ...ENV_KEYS,
      WAITLIST_DB: dbWith([
        { provider: "gemini", status: 402 },
        { provider: "anthropic", status: 401 }
      ])
    },
    Date.parse("2026-12-24T18:00:00Z")
  );
  assert.equal(trackedEnginesText(ENV_KEYS), "");
  assert.equal(
    keyedPlanFeatures(ENV_KEYS).some((feature) => feature.key === "aiVisibility"),
    false
  );
  resetEngineHealth();
});

test("the home page's static FAQ markup names no AI engine as tracked, because the switched-on list changes", () => {
  const home = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const answer = home.match(/"name": "Do you check AI search\?"[\s\S]*?"text": "([^"]+)"/)?.[1] || "";
  assert.match(answer, /track whether AI assistants cite you/);
  assert.doesNotMatch(answer, /ChatGPT|Perplexity|Gemini|Claude/);
});
