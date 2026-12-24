import assert from "node:assert/strict";
import test from "node:test";
import { estimateAiCostUsd, maxAiCostUsd, priceAiUsageUsd } from "../shared/ai-pricing.js";
import { AI_PAUSED_MESSAGE, aiPausedResponse, installAiFetchGuard } from "../worker/lib/ai-spend-guard.js";
import { aiBudgetLeftUsd, isAiBudgetError, meteredAiFetch } from "../worker/lib/spend-budget.js";
import { translateMissingUiStrings } from "../worker/routes/ui-translation.js";
import { translateBatchWithRetry } from "../worker/routes/report-translation.js";
import { createTestD1 } from "./support/d1.mjs";

const URL_ANTHROPIC = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-opus-5-5";
const BODY = JSON.stringify({ model: MODEL, max_tokens: 2000 });
const RESERVE = maxAiCostUsd("anthropic", MODEL, BODY);
const usagePayload = (input, output) => ({ usage: { input_tokens: input, output_tokens: output }, content: [] });

function aiEnv(extra = {}) {
  const sent = [];
  return {
    sent,
    env: {
      WAITLIST_DB: createTestD1(),
      SEOFIXKIT_EMAIL_FROM: "hello@example.com",
      EMAIL: { send: async (message) => sent.push(message) },
      ...extra
    }
  };
}

const spent = (env) =>
  env.WAITLIST_DB.rows("SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = '*ai'")[0].usd;

const pausedError = (reason) => (error) => isAiBudgetError(error) && (!reason || error.reason === reason);

test("once the AI ceiling is reached, the next call never reaches the provider and the alert goes out once", async () => {
  const { env, sent } = aiEnv({ AI_SPEND_DAILY_USD: "0.20" });
  let calls = 0;
  const fetcher = meteredAiFetch(env, "post-stack", async () => {
    calls += 1;
    return Response.json(usagePayload(10_000, 2_000));
  });
  const init = { method: "POST", body: BODY };
  await fetcher(URL_ANTHROPIC, init);
  await fetcher(URL_ANTHROPIC, init);
  assert.equal(calls, 2);
  await assert.rejects(fetcher(URL_ANTHROPIC, init), pausedError("ceiling"));
  await assert.rejects(fetcher(URL_ANTHROPIC, init), pausedError("ceiling"));
  assert.equal(calls, 2, "refused calls are never sent");
  assert.ok(spent(env) <= 0.2 + 1e-9);
  const alerts = sent.filter((message) => /AI provider spend hit/.test(message.subject));
  assert.equal(alerts.length, 1, "one alert a day, however many calls are refused");
  assert.match(alerts[0].text, /No more AI provider calls the app pays for run until midnight UTC/);
  assert.match(alerts[0].text, /anthropic:post-stack/);
  assert.equal(await aiBudgetLeftUsd(env), 0.2 - spent(env));
});

test("many calls at once can't push spend past the ceiling", async () => {
  const { env } = aiEnv({ AI_SPEND_DAILY_USD: "0.5" });
  let calls = 0;
  const fetcher = meteredAiFetch(env, "client-summary", async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return Response.json(usagePayload(100, 2_000));
  });
  const results = await Promise.allSettled(
    Array.from({ length: 40 }, () => fetcher(URL_ANTHROPIC, { method: "POST", body: BODY }))
  );
  const refused = results.filter((result) => result.status === "rejected");
  assert.ok(refused.length > 0);
  assert.ok(refused.every((result) => isAiBudgetError(result.reason)));
  assert.equal(calls, results.length - refused.length);
  assert.ok(calls <= Math.floor(0.5 / RESERVE), `${calls} calls went out`);
  assert.ok(spent(env) <= 0.5 + 1e-9, `spent ${spent(env)}`);
});

test("when the spend counter can't be read, AI calls are refused rather than run unmetered", async () => {
  let calls = 0;
  const provider = async () => {
    calls += 1;
    return Response.json(usagePayload(1, 1));
  };
  const init = { method: "POST", body: BODY };
  await assert.rejects(meteredAiFetch({}, "post-stack", provider)(URL_ANTHROPIC, init), pausedError("no-counter"));
  const broken = {
    WAITLIST_DB: {
      prepare() {
        throw new Error("D1 is down");
      }
    }
  };
  await assert.rejects(meteredAiFetch(broken, "post-stack", provider)(URL_ANTHROPIC, init), pausedError("no-counter"));
  assert.equal(calls, 0);
  assert.equal(await aiBudgetLeftUsd({}), 0);
  assert.equal(await aiBudgetLeftUsd(broken).catch(() => 0), 0);
});

test("the app translation backfill gets only its share of the day, and other features keep working", async () => {
  const { env, sent } = aiEnv({ AI_SPEND_DAILY_USD: "1" });
  const cost = estimateAiCostUsd("anthropic", MODEL, usagePayload(0, 2_000));
  const provider = async () => Response.json(usagePayload(0, 2_000));
  const translate = meteredAiFetch(env, "ui-translation", provider);
  let done = 0;
  for (let index = 0; index < 20; index += 1) {
    const ok = await translate(URL_ANTHROPIC, { method: "POST", body: BODY }).then(
      () => true,
      (error) => {
        assert.ok(pausedError("feature-share")(error));
        return false;
      }
    );
    if (!ok) break;
    done += 1;
  }
  assert.equal(done, Math.floor((0.3 - RESERVE) / cost) + 1);
  assert.ok(spent(env) <= 0.3 + 1e-9);
  assert.equal((await aiBudgetLeftUsd(env, "ui-translation")) <= RESERVE, true);
  await meteredAiFetch(env, "post-stack", provider)(URL_ANTHROPIC, { method: "POST", body: BODY });
  assert.equal(sent.length, 0, "the whole day's ceiling wasn't reached, so no alert");

  const own = aiEnv({ AI_SPEND_DAILY_USD: "1", AI_TRANSLATION_DAILY_USD: "0.1" }).env;
  const small = meteredAiFetch(own, "ui-translation", provider);
  await small(URL_ANTHROPIC, { method: "POST", body: BODY });
  await small(URL_ANTHROPIC, { method: "POST", body: BODY });
  await assert.rejects(small(URL_ANTHROPIC, { method: "POST", body: BODY }), pausedError("feature-share"));
});

test("a failed provider answer costs nothing, and a call that dies mid-way keeps its full reservation", async () => {
  const { env } = aiEnv();
  await meteredAiFetch(
    env,
    "post-stack",
    async () => new Response("overloaded", { status: 529 })
  )(URL_ANTHROPIC, {
    method: "POST",
    body: BODY
  });
  const [row] = env.WAITLIST_DB.rows("SELECT calls, usd FROM vendor_spend WHERE owner_email = '*ai'");
  assert.deepEqual({ ...row }, { calls: 1, usd: 0 });
  const dying = meteredAiFetch(env, "page-fixes", async () => {
    throw new Error("connection reset");
  });
  await assert.rejects(dying(URL_ANTHROPIC, { method: "POST", body: BODY }), /connection reset/);
  const [held] = env.WAITLIST_DB.rows("SELECT usd FROM vendor_spend WHERE vendor = 'anthropic:page-fixes'");
  assert.ok(Math.abs(held.usd - RESERVE) < 1e-6);
});

test("the reservation covers the most a call can cost: long prompts, big replies and web searches", () => {
  const short = maxAiCostUsd("anthropic", MODEL, JSON.stringify({ model: MODEL, max_tokens: 100 }));
  const long = maxAiCostUsd(
    "anthropic",
    MODEL,
    JSON.stringify({ model: MODEL, max_tokens: 100, x: "a".repeat(30_000) })
  );
  const searching = maxAiCostUsd(
    "anthropic",
    MODEL,
    JSON.stringify({ model: MODEL, max_tokens: 100, tools: [{ type: "web_search_20250305", max_uses: 4 }] })
  );
  assert.ok(long > short && searching > short);
  const searchFees = 4 * 0.01;
  const searchResults = priceAiUsageUsd("anthropic", MODEL, { input: 4 * 8_000, output: 0, searches: 0 });
  assert.ok(
    Math.abs(searching - short - searchFees - searchResults) < 0.001,
    "four searches at $0.01 each, plus up to 8,000 tokens of results read from each"
  );
  const unbounded = maxAiCostUsd("anthropic", MODEL, JSON.stringify({ model: MODEL }));
  assert.ok(unbounded >= estimateAiCostUsd("anthropic", MODEL, usagePayload(0, 8192)));
  assert.ok(maxAiCostUsd("xai", "grok-4.7", JSON.stringify({ tools: [{ type: "web_search" }] })) > 0);
});

test("a direct call to an AI provider that skips the meter is refused; other hosts pass", async () => {
  const seen = [];
  const target = {
    fetch: async (input) => {
      seen.push(String(input));
      return Response.json(usagePayload(10, 10));
    }
  };
  installAiFetchGuard(target);
  installAiFetchGuard(target);
  await assert.rejects(target.fetch(URL_ANTHROPIC, { method: "POST", body: BODY }), pausedError("unmetered"));
  await assert.rejects(target.fetch(new Request("https://api.x.ai/v1/responses", { method: "POST" })), pausedError());
  await target.fetch("https://example.com/");
  assert.deepEqual(seen, ["https://example.com/"]);
  const { env } = aiEnv();
  await meteredAiFetch(env, "review-themes", target.fetch.bind(target))(URL_ANTHROPIC, { method: "POST", body: BODY });
  assert.deepEqual(seen, ["https://example.com/", URL_ANTHROPIC]);
  assert.equal(env.WAITLIST_DB.rows("SELECT calls FROM vendor_spend WHERE owner_email = '*ai'")[0].calls, 1);
});

test("a paused AI feature answers with a clear 503 people can read", async () => {
  const response = aiPausedResponse();
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { error: AI_PAUSED_MESSAGE, code: "AI_BUDGET_PAUSED" });
});

test("translation retries never wait out a budget pause", async () => {
  const { env } = aiEnv({ AI_SPEND_DAILY_USD: "0" });
  let calls = 0;
  const waits = [];
  await assert.rejects(
    translateBatchWithRetry(
      { ...env, AI_VISIBILITY_ANTHROPIC_API_KEY: "k" },
      "Spanish",
      ["Hello"],
      async () => {
        calls += 1;
        return Response.json({});
      },
      { wait: async (ms) => waits.push(ms) }
    ),
    pausedError()
  );
  assert.equal(calls, 0);
  assert.deepEqual(waits, []);
});

function translatorEnv(extra = {}) {
  const objects = new Map();
  const { env } = aiEnv({
    AI_VISIBILITY_ANTHROPIC_API_KEY: "key",
    REPORTS: {
      get: async (key) => (objects.has(key) ? { text: async () => objects.get(key) } : null),
      put: async (key, value) => objects.set(key, value)
    },
    ...extra
  });
  return { env, objects };
}

const translator =
  (asked, { fail = () => false, garble = () => false } = {}) =>
  async (_url, init) => {
    const prompt = JSON.parse(String(init.body)).messages[0].content;
    const strings = JSON.parse(prompt.slice(prompt.lastIndexOf("\n[") + 1));
    const language = prompt.match(/into (\w+)/)[1];
    asked.push([language, strings]);
    if (fail(language, strings)) return new Response("busy", { status: 529 });
    const translations = garble(language, strings) ? [] : strings.map((s) => `~${s}`);
    return Response.json({
      stop_reason: "end_turn",
      usage: { input_tokens: 1_000, output_tokens: 1_000 },
      content: [{ type: "text", text: JSON.stringify({ translations }) }]
    });
  };

test("the app translator makes no calls while the AI budget is used up, and stops mid-run when it runs out", async () => {
  const paused = translatorEnv({ AI_SPEND_DAILY_USD: "0" });
  const asked = [];
  const result = await translateMissingUiStrings(paused.env, { fetcher: translator(asked), strings: ["Save"] });
  assert.deepEqual({ translated: result.translated, paused: result.paused }, { translated: 0, paused: true });
  assert.equal(asked.length, 0);

  const strings = Array.from({ length: 120 }, (_, index) => `String ${index}`);
  const tight = translatorEnv({ AI_SPEND_DAILY_USD: "25", AI_TRANSLATION_DAILY_USD: "0.5" });
  const tightAsked = [];
  const run = await translateMissingUiStrings(tight.env, { fetcher: translator(tightAsked), strings });
  assert.equal(run.paused, true, "the translation share ran out part-way");
  assert.ok(tightAsked.length >= 1 && tightAsked.length < 18 * 2, `${tightAsked.length} calls`);
  assert.ok(spent(tight.env) <= 0.5 + 1e-9);
  const saved = JSON.parse(tight.objects.get(`ui-translations/${"es"}.json`) || "{}");
  assert.ok(Object.keys(saved).length <= strings.length);
  assert.ok(run.translated > 0, "what was translated before the pause is kept");
});

test("each run of the app translator is capped, and strings that keep failing rest instead of being paid for again", async () => {
  const strings = Array.from({ length: 400 }, (_, index) => `Line ${index}`);
  const { env, objects } = translatorEnv({ AI_SPEND_DAILY_USD: "1000" });
  const asked = [];
  const first = await translateMissingUiStrings(env, { fetcher: translator(asked), strings });
  assert.equal(first.translated, 600, "600 strings a run across all languages");

  const stubborn = translatorEnv({ AI_SPEND_DAILY_USD: "1000" });
  const tries = [];
  const garble = (language, batch) => language === "German" && batch.includes("Broken");
  const now = Date.parse("2026-12-14T12:00:00Z");
  const runAt = (minutes, options) =>
    translateMissingUiStrings(stubborn.env, {
      fetcher: translator(tries, options),
      strings: ["Broken", "Fine"],
      now: now + minutes * 60_000
    });
  for (let run = 0; run < 5; run += 1) await runAt(run * 15, { garble });
  const germanTries = tries.filter(([language]) => language === "German").map(([, batch]) => batch);
  assert.deepEqual(
    germanTries,
    [["Broken", "Fine"], ["Broken", "Fine"], ["Broken"], ["Fine"]],
    "a failed batch is retried smaller, then one by one, then the bad string rests"
  );
  assert.equal(JSON.parse(stubborn.objects.get("ui-translations/de.json")).Fine, "~Fine");
  const failures = JSON.parse(stubborn.objects.get("ui-translations/failures.json"));
  assert.equal(failures["de\u0000Broken"].n, 3);
  assert.equal(failures["de\u0000Fine"], undefined);

  const busy = tries.length;
  await translateMissingUiStrings(translatorEnv({ AI_SPEND_DAILY_USD: "1000" }).env, {
    fetcher: translator(tries, { fail: () => true }),
    strings: ["Broken"]
  });
  assert.equal(tries.length - busy, 18, "an overloaded provider costs nothing and isn't held against the strings");

  await runAt(8 * 24 * 60, {});
  assert.equal(
    JSON.parse(stubborn.objects.get("ui-translations/de.json")).Broken,
    "~Broken",
    "a week later it is tried again"
  );
  assert.equal(JSON.parse(stubborn.objects.get("ui-translations/failures.json"))["de\u0000Broken"], undefined);
  assert.ok(objects.size > 0);
});

const PAYING = "pro@trailco.dev";

function trackedPaidSite(db, at, prompts = ["Best trail shoes"]) {
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: PAYING,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: PAYING,
    target_host: "trailco.com",
    brand_json: JSON.stringify({ name: "Trailco", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify(prompts.map((text) => ({ text }))),
    engines_json: JSON.stringify(["anthropic"]),
    repeats: 1,
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
}

function answeringClaude() {
  const asked = [];
  const fetcher = async (input, init = {}) => {
    asked.push(String(input));
    const body = JSON.parse(String(init.body || "{}"));
    return Response.json({
      model: body.model,
      content: [{ type: "text", text: "Trailco makes good trail shoes." }],
      stop_reason: "end_turn",
      usage: { input_tokens: 200, output_tokens: 200 }
    });
  };
  return { asked, fetcher };
}

async function otherCustomersPaid(env, usd) {
  const big = async () => Response.json(usagePayload(0, 500_000));
  const paid = meteredAiFetch(env, "ai-visibility", big, { charged: true });
  while (spent(env) < usd) await paid(URL_ANTHROPIC, { method: "POST", body: BODY });
}

test("other customers' paid AI spend never stops a paying customer's scheduled answers", async () => {
  const { runAiVisibility } = await import("../worker/lib/ai-visibility.js");
  const { env } = aiEnv({ AI_VISIBILITY_ANTHROPIC_API_KEY: "k" });
  await otherCustomersPaid(env, 26);
  assert.ok(spent(env) > 25, "the whole day's AI spend is past the $25 app ceiling");
  trackedPaidSite(env.WAITLIST_DB, new Date(Date.now() - 60_000).toISOString());
  const { asked, fetcher } = answeringClaude();
  const tick = await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });
  assert.equal(tick.started, 1);
  assert.equal(tick.sampled, 1, "the customer's own allowance pays, so the answer is asked");
  assert.ok(asked.some((url) => url === URL_ANTHROPIC));
  assert.equal(await aiBudgetLeftUsd(env), 25, "customer-paid spend leaves the app-paid ceiling untouched");
});

test("customer-paid AI calls stop only at the runaway ceiling, and ops hear about it once", async () => {
  const { env, sent } = aiEnv({ AI_SPEND_RUNAWAY_USD: "0.2" });
  let calls = 0;
  const paid = meteredAiFetch(
    env,
    "ai-visibility",
    async () => {
      calls += 1;
      return Response.json(usagePayload(10_000, 2_000));
    },
    { charged: true }
  );
  const init = { method: "POST", body: BODY };
  await paid(URL_ANTHROPIC, init);
  await paid(URL_ANTHROPIC, init);
  await assert.rejects(paid(URL_ANTHROPIC, init), pausedError("runaway"));
  await assert.rejects(paid(URL_ANTHROPIC, init), pausedError("runaway"));
  assert.equal(calls, 2);
  const alerts = sent.filter((message) => /runaway ceiling/.test(message.subject));
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].text, /customer-paid ones included/);
});

test("a scheduled tick held back by the AI ceiling logs it and alerts ops once a day", async () => {
  const { runAiVisibility } = await import("../worker/lib/ai-visibility.js");
  const { env, sent } = aiEnv({ AI_VISIBILITY_ANTHROPIC_API_KEY: "k", AI_SPEND_DAILY_USD: "0" });
  trackedPaidSite(env.WAITLIST_DB, new Date(Date.now() - 60_000).toISOString());
  const { asked, fetcher } = answeringClaude();
  const logged = [];
  const warn = console.warn;
  console.warn = (line) => logged.push(String(line));
  try {
    await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });
    await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });
  } finally {
    console.warn = warn;
  }
  assert.equal(asked.length, 0);
  const pauses = logged.filter((line) => line.includes('"aiPaused"'));
  assert.equal(pauses.length, 1, "one log line a day, however many ticks are held back");
  assert.deepEqual(JSON.parse(pauses[0]).aiPaused.feature, "ai-visibility");
  assert.equal(sent.filter((message) => /AI provider spend hit/.test(message.subject)).length, 1);
});

test("a run that can't be asked is closed within a day, so Run now and daily checks are no longer blocked", async () => {
  const { runAiVisibility } = await import("../worker/lib/ai-visibility.js");
  const { env } = aiEnv({ AI_VISIBILITY_ANTHROPIC_API_KEY: "k", AI_SPEND_DAILY_USD: "0" });
  const db = env.WAITLIST_DB;
  trackedPaidSite(db, new Date(Date.now() - 60_000).toISOString(), ["Best trail shoes", "Trail shoes for mud"]);
  const { fetcher } = answeringClaude();
  const options = { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } };
  await runAiVisibility(env, options);
  assert.equal(db.rows("SELECT status FROM ai_visibility_runs")[0].status, "running");
  db.rows("UPDATE ai_visibility_runs SET started_at = ?", new Date(Date.now() - 21 * 3_600_000).toISOString());
  await runAiVisibility(env, options);
  const [run] = db.rows("SELECT status, summary_json FROM ai_visibility_runs");
  assert.equal(run.status, "done");
  assert.equal(JSON.parse(run.summary_json).errors, 2, "the answers it never got to count as missing");
});

test("a run is cut to the questions the customer's allowance still covers, top questions first, and says so", async () => {
  const { runAiVisibility } = await import("../worker/lib/ai-visibility.js");
  const { answerUnitCosts } = await import("../worker/lib/ai-answer-engines.js");
  const { nextMonthStart } = await import("../shared/spend-budget.js");
  const { env } = aiEnv({ AI_VISIBILITY_ANTHROPIC_API_KEY: "k" });
  const db = env.WAITLIST_DB;
  const questions = Array.from({ length: 10 }, (_, index) => `Trail shoes question ${index}`);
  trackedPaidSite(db, new Date(Date.now() - 60_000).toISOString(), questions);
  const perAnswer = answerUnitCosts(env).anthropic;
  const month = new Date().toISOString().slice(0, 7);
  db.insert("vendor_spend", {
    owner_email: PAYING,
    month,
    vendor: "dataforseo",
    calls: 1,
    usd: 30 - perAnswer * 3.5,
    updated_at: new Date().toISOString()
  });
  const { fetcher } = answeringClaude();
  await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });
  const [run] = db.rows("SELECT status, total, summary_json FROM ai_visibility_runs");
  assert.equal(run.total, 3, "three of the ten questions fit what is left");
  const asked = db.rows("SELECT prompt FROM ai_visibility_samples ORDER BY item_index").map((row) => row.prompt);
  assert.deepEqual(asked, questions.slice(0, 3));
  assert.equal(run.status, "done");
  assert.deepEqual(JSON.parse(run.summary_json).trimmed, {
    planned: 10,
    asked: 3,
    reason: "allowance",
    limit: "month",
    resumesAt: nextMonthStart()
  });
});

test("trimming keeps or drops every answer to a question together, in question order", async () => {
  const { fitQuestionsToAllowance } = await import("../worker/lib/ai-visibility.js");
  const items = [
    { p: 0, e: 0 },
    { p: 0, e: 1 },
    { p: 1, e: 0 },
    { p: 1, e: 1 },
    { p: 2, e: 0 }
  ];
  const cost = (item) => (item.e === 0 ? 0.1 : 0.05);
  assert.deepEqual(fitQuestionsToAllowance(items, cost, 0.31), { items: items.slice(0, 4), planned: 3, asked: 2 });
  assert.deepEqual(fitQuestionsToAllowance(items, cost, 0.1), { items: [], planned: 3, asked: 0 });
  assert.equal(fitQuestionsToAllowance(items, cost, 10).asked, 3);
});

test("a web-search answer's real cost never goes past what was held for it", () => {
  for (const [provider, model, tools] of [
    ["anthropic", MODEL, [{ type: "web_search_20250305", max_uses: 3 }]],
    ["openai", "gpt-5", [{ type: "web_search" }]],
    ["xai", "grok-4.7", [{ type: "web_search" }]]
  ]) {
    const body = JSON.stringify({ model, max_tokens: 2000, tools, input: "Best trail shoes for wide feet?" });
    const held = maxAiCostUsd(provider, model, body);
    const searches = tools[0].max_uses || 5;
    const worst = priceAiUsageUsd(provider, model, {
      input: Math.ceil(body.length / 3) + searches * 8_000,
      output: 2000,
      searches
    });
    assert.ok(worst <= held + 1e-9, `${provider}: worst case ${worst} against a hold of ${held}`);
  }
});

test("an answer that costs more than the customer has left is still written to their books, and the next is refused", async () => {
  const { monthlyAllowance } = await import("../worker/lib/spend-budget.js");
  const { spendMonth } = await import("../shared/spend-budget.js");
  const { env } = aiEnv();
  const at = new Date().toISOString();
  env.WAITLIST_DB.insert("offer_entitlements", {
    id: "e-owe",
    owner_email: PAYING,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const allowance = await monthlyAllowance(env, PAYING, "proof_monitoring");
  const left = allowance.left;
  assert.ok(left > 1, "a fresh paid month has room");
  await allowance.take(left - RESERVE - 1e-3, "earlier");
  let calls = 0;
  const pricey = meteredAiFetch(
    env,
    "ai-visibility",
    async () => {
      calls += 1;
      return Response.json(usagePayload(400_000, 2_000));
    },
    { allowance }
  );
  await pricey(URL_ANTHROPIC, { method: "POST", body: BODY });
  const real = estimateAiCostUsd("anthropic", MODEL, usagePayload(400_000, 2_000));
  assert.ok(real > RESERVE, "the answer read far more than its body showed");
  const booked = env.WAITLIST_DB.rows(
    `SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ? AND vendor = 'reserved'`,
    PAYING,
    spendMonth()
  )[0].usd;
  assert.ok(Math.abs(booked - (left - RESERVE - 1e-3) - real) < 1e-6, `booked ${booked}`);
  assert.equal(allowance.left, 0);
  await assert.rejects(pricey(URL_ANTHROPIC, { method: "POST", body: BODY }), pausedError("allowance"));
  assert.equal(calls, 1, "nothing more is sent once the books are over");
});

test("Brave answers are logged and charged to the customer's allowance like other AI answers", async () => {
  const { createAllowance } = await import("../shared/spend-budget.js");
  const { env } = aiEnv();
  const allowance = createAllowance(1, 0);
  const brave = meteredAiFetch(env, "ai-visibility", async () => Response.json({ web: { results: [] } }), {
    allowance
  });
  await brave("https://api.search.brave.com/res/v1/web/search?q=saws");
  await brave("https://api.search.brave.com/res/v1/web/search?q=drills");
  assert.deepEqual(allowance.byVendor, [{ vendor: "brave", calls: 2, used: 0.01 }], "two answers at Brave's $0.005");
  const logged = env.WAITLIST_DB.rows("SELECT provider, outcome, usd, searches FROM ai_call_log");
  assert.deepEqual(
    logged.map((row) => [row.provider, row.outcome, row.usd, row.searches]),
    [
      ["brave", "ok", 0.005, 1],
      ["brave", "ok", 0.005, 1]
    ]
  );
  const spentOut = createAllowance(0.004, 0);
  await assert.rejects(
    meteredAiFetch(env, "ai-visibility", async () => assert.fail("not sent"), { allowance: spentOut })(
      "https://api.search.brave.com/res/v1/web/search?q=saws"
    ),
    pausedError("allowance")
  );
});
