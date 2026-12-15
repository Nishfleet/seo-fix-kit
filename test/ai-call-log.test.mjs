import assert from "node:assert/strict";
import test from "node:test";
import { estimateAiCostUsd, maxAiCostUsd } from "../shared/ai-pricing.js";
import { aiCallBreakdown, buildSpendCeilingEmail, meteredAiFetch } from "../worker/lib/spend-budget.js";
import { reliabilityDigest } from "../worker/lib/reliability.js";
import { buildReport, dayWindow, markdownTable, spendQueries, totalsByFeature } from "../server/ai-spend-report.js";
import { createTestD1 } from "./support/d1.mjs";

const URL_ANTHROPIC = "https://api.anthropic.com/v1/messages";
const URL_GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro:generateContent";
const BODY = JSON.stringify({ model: "claude-opus-5-5", max_tokens: 2000 });
const today = () => new Date().toISOString().slice(0, 10);
const quiet = () => {
  const info = console.info;
  console.info = () => {};
  return () => {
    console.info = info;
  };
};

const logRows = (env) => env.WAITLIST_DB.rows("SELECT * FROM ai_call_log ORDER BY id");
const counterUsd = (env) =>
  env.WAITLIST_DB.rows("SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = '*ai'")[0].usd;

test("every AI call leaves one log row with its feature, provider, the model that answered, tokens, cost and time", async (t) => {
  t.after(quiet());
  const env = { WAITLIST_DB: createTestD1() };
  const payload = {
    model: "claude-opus-5-5-20261101",
    usage: { input_tokens: 12_000, output_tokens: 3_000 },
    content: []
  };
  const fetcher = meteredAiFetch(env, "ui-translation", async () => Response.json(payload));
  await fetcher(URL_ANTHROPIC, { method: "POST", body: BODY });
  const [row] = logRows(env);
  assert.equal(row.feature, "ui-translation");
  assert.equal(row.provider, "anthropic");
  assert.equal(row.model, "claude-opus-5-5-20261101");
  assert.equal(row.outcome, "ok");
  assert.equal(row.status, 200);
  assert.equal(row.input_tokens, 12_000);
  assert.equal(row.output_tokens, 3_000);
  assert.equal(row.day, today());
  assert.match(row.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(Math.abs(row.usd - estimateAiCostUsd("anthropic", payload.model, payload)) < 1e-6);
  assert.ok(Math.abs(row.reserved_usd - maxAiCostUsd("anthropic", "claude-opus-5-5", BODY)) < 1e-6);
  assert.ok(Math.abs(counterUsd(env) - row.usd) < 1e-6, "the log adds up to the spend counter");
});

test("a refused, failed or dropped call is logged with what it cost, so the log always matches the counter", async (t) => {
  t.after(quiet());
  const env = { WAITLIST_DB: createTestD1() };
  const refused = meteredAiFetch(env, "post-stack", async () => new Response("overloaded", { status: 529 }));
  await refused(URL_ANTHROPIC, { method: "POST", body: BODY });
  const dropped = meteredAiFetch(env, "ad-copy", async () => {
    throw new Error("socket hang up");
  });
  await assert.rejects(dropped(URL_ANTHROPIC, { method: "POST", body: BODY }), /socket hang up/);
  const streamed = meteredAiFetch(env, "assistant", async () => new Response("data: {}\n\n", { status: 200 }));
  await streamed(URL_ANTHROPIC, { method: "POST", body: BODY });
  const rows = logRows(env);
  assert.deepEqual(
    rows.map((row) => [row.feature, row.outcome, row.status]),
    [
      ["post-stack", "http-error", 529],
      ["ad-copy", "threw", 0],
      ["assistant", "unread", 200]
    ]
  );
  assert.equal(rows[0].usd, 0, "a refused call costs nothing");
  assert.equal(rows[1].usd, rows[1].reserved_usd, "a dropped call keeps its reservation");
  const logged = rows.reduce((sum, row) => sum + row.usd, 0);
  assert.ok(Math.abs(counterUsd(env) - logged) < 1e-6);
});

test("the breakdown groups the day's calls by feature, provider and model, biggest first, with first and last times", async (t) => {
  t.after(quiet());
  const env = { WAITLIST_DB: createTestD1() };
  const claude = meteredAiFetch(env, "ui-translation", async () =>
    Response.json({ usage: { input_tokens: 40_000, output_tokens: 20_000 }, content: [] })
  );
  const gemini = meteredAiFetch(env, "ai-visibility", async () =>
    Response.json({ usageMetadata: { promptTokenCount: 1_000, candidatesTokenCount: 500 }, candidates: [] })
  );
  await claude(URL_ANTHROPIC, { method: "POST", body: BODY });
  await claude(URL_ANTHROPIC, { method: "POST", body: BODY });
  await gemini(URL_GEMINI, { method: "POST", body: JSON.stringify({ contents: [] }) });
  const parts = await aiCallBreakdown(env, today());
  assert.equal(parts.length, 2);
  assert.equal(parts[0].vendor, "anthropic:ui-translation on claude-opus-5-5");
  assert.equal(parts[0].calls, 2);
  assert.equal(parts[1].vendor, "gemini:ai-visibility on gemini-3-pro");
  assert.ok(parts[0].firstAt <= parts[0].lastAt);
  const email = buildSpendCeilingEmail({
    spent: "$25.01",
    limit: "$25",
    day: today(),
    kind: "ai",
    breakdown: parts
  });
  assert.match(
    email.text,
    /anthropic:ui-translation on claude-opus-5-5: \$\d+\.\d\d \(2 calls, \d\d:\d\d to \d\d:\d\d UTC\)/
  );
});

test("the daily digest names yesterday's AI spend by feature and model", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const now = Date.parse("2026-12-15T06:00:00Z");
  for (const [at, usd] of [
    ["2026-12-14T09:15:01.000Z", 3.5],
    ["2026-12-14T17:30:00.000Z", 4.25]
  ]) {
    env.WAITLIST_DB.insert("ai_call_log", {
      at,
      day: "2026-12-14",
      feature: "ui-translation",
      provider: "anthropic",
      model: "claude-opus-5-5",
      outcome: "ok",
      usd
    });
  }
  const digest = await reliabilityDigest(env, now);
  assert.ok(
    digest.spend.includes(
      "AI spend by feature, anthropic:ui-translation on claude-opus-5-5: $7.75 in 2 call(s), 09:15 to 17:30 UTC."
    ),
    digest.spend.join("\n")
  );
});

test("the spend report takes only a real day, and its queries carry the day as a parameter", () => {
  for (const bad of ["", "2026-12-1", "2026-12-14' OR 1=1 --", "yesterday"]) {
    assert.throws(() => dayWindow(bad), /YYYY-MM-DD/);
  }
  const window = dayWindow("2026-12-14");
  assert.equal(window.next, "2026-12-15");
  assert.equal(window.to - window.from, 86_400_000);
  for (const query of spendQueries(window)) {
    assert.doesNotMatch(query.sql, /2026-12-1[45]/, "the day goes in as a bound parameter");
    assert.doesNotMatch(query.sql, /owner_email\s*(,|AS owner_email|FROM)/i, "no account emails are read");
  }
  assert.deepEqual(
    totalsByFeature([
      { vendor: "anthropic:ui-translation", usd: 18 },
      { vendor: "gemini:ai-visibility", usd: 2 },
      { vendor: "anthropic:ai-visibility", usd: 5.01 }
    ]),
    [
      { feature: "ui-translation", usd: 18 },
      { feature: "ai-visibility", usd: 7.01 }
    ]
  );
  assert.equal(markdownTable([{ a: "x|y" }]), "| a |\n| --- |\n| x\\|y |");
  assert.equal(markdownTable([{ a: "x\\|y" }]), "| a |\n| --- |\n| x\\\\\\|y |");
});

test("the spend report reads production with GET and SELECT only, and keeps secret values out", async (t) => {
  const seen = [];
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    seen.push({ url: String(url), method: init.method || "GET", body });
    if (String(url).includes("/d1/database/")) {
      const rows = /FROM vendor_spend/.test(body.sql)
        ? [
            {
              owner: "*ai",
              vendor: "anthropic:ui-translation",
              calls: 120,
              usd: 21.4,
              updated_at: "2026-12-14T18:30:00Z"
            }
          ]
        : [];
      return Response.json({ success: true, result: [{ results: rows }] });
    }
    if (String(url).endsWith("/settings")) {
      return Response.json({
        success: true,
        result: {
          bindings: [
            { type: "secret_text", name: "ANTHROPIC_API_KEY" },
            { type: "plain_text", name: "UI_TRANSLATION_MODEL", text: "claude-opus-5-5" },
            { type: "plain_text", name: "SEOFIXKIT_LAUNCH_DATE", text: "2026-12-14" }
          ]
        }
      });
    }
    return Response.json({ success: true, result: {} });
  };
  const report = await buildReport({ token: "t", account: "acct", database: "db" }, "2026-12-14");
  for (const call of seen) {
    if (call.url.includes("/d1/database/")) {
      assert.match(call.body.sql.trim(), /^SELECT/i);
    } else if (!call.url.includes("/telemetry/query")) {
      assert.equal(call.method, "GET", call.url);
    }
  }
  assert.match(report, /anthropic:ui-translation \| 120 \| 21\.4/);
  assert.match(report, /\| ui-translation \| 21\.4 \|/);
  assert.match(report, /ANTHROPIC_API_KEY \| secret, set/);
  assert.match(report, /UI_TRANSLATION_MODEL \| claude-opus-5-5/);
  assert.doesNotMatch(report, /SEOFIXKIT_LAUNCH_DATE/);
});
