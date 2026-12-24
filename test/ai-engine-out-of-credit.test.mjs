import assert from "node:assert/strict";
import test from "node:test";
import {
  aiEngineUnpaidAlerts,
  judgeEngine,
  refreshEngineHealth,
  resetEngineHealth
} from "../worker/lib/ai-answer-engines.js";

const ENV_KEYS = { AI_VISIBILITY_ANTHROPIC_API_KEY: "a", AI_VISIBILITY_GEMINI_API_KEY: "g" };
const dbWith = (latest) => ({
  prepare: () => ({
    bind: () => ({ all: async () => ({ results: latest.map((row) => ({ at: "2026-12-20T17:49:32Z", ...row })) }) })
  })
});
const NOW = Date.parse("2026-12-24T18:00:00Z");

test("an engine out of credit raises an alert that stays open until a call succeeds", async () => {
  const alerts = await aiEngineUnpaidAlerts(
    {
      ...ENV_KEYS,
      WAITLIST_DB: dbWith([
        { provider: "gemini", status: 402 },
        { provider: "anthropic", status: 200 }
      ])
    },
    NOW
  );
  assert.deepEqual(
    alerts.map((alert) => alert.key),
    ["ai-engine-unpaid:gemini"]
  );
  assert.match(
    alerts[0].line,
    /Gemini can't answer: its last call \(2026-12-20\) got HTTP 402, the account is out of credit/
  );
  const later = await aiEngineUnpaidAlerts(
    { ...ENV_KEYS, WAITLIST_DB: dbWith([{ provider: "gemini", status: 200 }]) },
    NOW + 7 * 86_400_000
  );
  assert.deepEqual(later, []);
  resetEngineHealth();
});

test("an engine whose key was removed raises no alert", async () => {
  const alerts = await aiEngineUnpaidAlerts(
    { AI_VISIBILITY_ANTHROPIC_API_KEY: "a", WAITLIST_DB: dbWith([{ provider: "gemini", status: 402 }]) },
    NOW
  );
  assert.deepEqual(alerts, []);
  resetEngineHealth();
});

test("judging moves to the low-cost Claude model when Gemini is out of credit", async () => {
  resetEngineHealth();
  assert.equal(judgeEngine(ENV_KEYS)?.key, "gemini");
  await refreshEngineHealth({ ...ENV_KEYS, WAITLIST_DB: dbWith([{ provider: "gemini", status: 402 }]) }, NOW);
  assert.deepEqual(judgeEngine(ENV_KEYS), { key: "anthropic", model: "claude-haiku-5-5" });
  resetEngineHealth();
});
