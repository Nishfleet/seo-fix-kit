import assert from "node:assert/strict";
import test from "node:test";
import { translateMissingUiStrings } from "../worker/routes/ui-translation.js";
import { createTestD1 } from "./support/d1.mjs";

function translatorEnv(extra = {}) {
  const objects = new Map();
  const env = {
    AI_VISIBILITY_ANTHROPIC_API_KEY: "key",
    AI_SPEND_DAILY_USD: "1000",
    AI_TRANSLATION_DAILY_USD: "1000",
    WAITLIST_DB: createTestD1(),
    REPORTS: {
      get: async (key) => (objects.has(key) ? { text: async () => objects.get(key) } : null),
      put: async (key, value) => objects.set(key, value)
    },
    ...extra
  };
  return { env, objects };
}

function translator(asked) {
  return async (_url, init) => {
    const body = JSON.parse(String(init.body));
    const prompt = body.messages[0].content;
    const strings = JSON.parse(prompt.slice(prompt.lastIndexOf("\n[") + 1));
    asked.push({ language: prompt.match(/into (\w+)/)[1], model: body.model, strings });
    return Response.json({
      stop_reason: "end_turn",
      usage: { input_tokens: 100, output_tokens: 100 },
      content: [{ type: "text", text: JSON.stringify({ translations: strings.map((s) => `~${s}`) }) }]
    });
  };
}

const MORNING = Date.parse("2026-12-24T00:05:00Z");
const at = (minutes) => MORNING + minutes * 60_000;

test("app strings are translated on Sonnet unless another model is set for app translation", async () => {
  const asked = [];
  await translateMissingUiStrings(translatorEnv().env, { fetcher: translator(asked), strings: ["Save"], now: at(0) });
  assert.equal(asked.length, 18);
  assert.ok(asked.every(({ model }) => model === "claude-sonnet-5-6"));

  const chosen = [];
  const { env } = translatorEnv({ AI_TRANSLATION_MODEL: "claude-opus-5-5", AI_VISIBILITY_ANTHROPIC_MODEL: "x" });
  await translateMissingUiStrings(env, { fetcher: translator(chosen), strings: ["Save"], now: at(0) });
  assert.ok(chosen.every(({ model }) => model === "claude-opus-5-5"));
});

test("strings that change during the day wait for the next day's batch, then are translated once", async () => {
  const { env } = translatorEnv();
  const asked = [];
  const first = await translateMissingUiStrings(env, { fetcher: translator(asked), strings: ["Save"], now: at(0) });
  assert.equal(first.complete, true);

  for (const minutes of [15, 60, 600]) {
    const later = await translateMissingUiStrings(env, {
      fetcher: translator(asked),
      strings: ["Save", `Deploy ${minutes}`],
      now: at(minutes)
    });
    assert.equal(later.doneToday, true);
  }
  assert.equal(asked.length, 18, "no calls after today's set was done");

  await translateMissingUiStrings(env, {
    fetcher: translator(asked),
    strings: ["Save", "Deploy 600"],
    now: at(24 * 60)
  });
  const nextDay = asked.slice(18);
  assert.equal(nextDay.length, 18);
  assert.ok(nextDay.every(({ strings }) => strings.length === 1 && strings[0] === "Deploy 600"));
});

test("a day's set that runs past one run's limit carries on in the next runs that day", async () => {
  const { env } = translatorEnv();
  const strings = Array.from({ length: 100 }, (_, index) => `Line ${index}`);
  const asked = [];
  const runs = [];
  for (let run = 0; run < 5; run += 1) {
    runs.push(await translateMissingUiStrings(env, { fetcher: translator(asked), strings, now: at(run * 15) }));
  }
  assert.deepEqual(
    runs.map((run) => run.translated),
    [600, 600, 600, 0, 0]
  );
  assert.deepEqual(
    runs.map((run) => Boolean(run.complete)),
    [false, false, true, false, false]
  );
  assert.equal(runs[4].doneToday, true);
});

test("a string that leaves the app and comes back keeps its translation without a new call", async () => {
  const { env, objects } = translatorEnv();
  const asked = [];
  await translateMissingUiStrings(env, { fetcher: translator(asked), strings: ["Save", "Old"], now: at(0) });
  await translateMissingUiStrings(env, { fetcher: translator(asked), strings: ["Save"], now: at(24 * 60) });
  assert.equal(JSON.parse(objects.get("ui-translations/de.json")).Old, undefined, "not served while it is gone");
  assert.equal(JSON.parse(objects.get("ui-translations/retired/de.json")).Old.t, "~Old");

  const calls = asked.length;
  await translateMissingUiStrings(env, { fetcher: translator(asked), strings: ["Save", "Old"], now: at(2 * 24 * 60) });
  assert.equal(asked.length, calls, "no call for a returning string");
  assert.equal(JSON.parse(objects.get("ui-translations/de.json")).Old, "~Old");
  assert.equal(JSON.parse(objects.get("ui-translations/retired/de.json")).Old, undefined);
});

test("a translation set aside for more than 180 days is dropped", async () => {
  const { env, objects } = translatorEnv();
  const asked = [];
  await translateMissingUiStrings(env, { fetcher: translator(asked), strings: ["Save", "Old"], now: at(0) });
  await translateMissingUiStrings(env, { fetcher: translator(asked), strings: ["Save"], now: at(24 * 60) });
  await translateMissingUiStrings(env, { fetcher: translator(asked), strings: ["Save"], now: at(182 * 24 * 60) });
  assert.equal(JSON.parse(objects.get("ui-translations/retired/de.json")).Old, undefined);
});
