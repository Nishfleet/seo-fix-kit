import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { compareModelsAdmin, compareSummary } from "../worker/routes/answer-model-compare.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const PATH = "/admin/ai-visibility/compare-models";
const ADMIN = { authorization: "Bearer admin-token" };

function world() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ADMIN_EXPORT_TOKEN: "admin-token", AI_VISIBILITY_ANTHROPIC_API_KEY: "test-key" };
  return { db, env };
}

const post = (body, headers = ADMIN) =>
  new Request(`https://seofixkit.com${PATH}`, {
    method: "POST",
    headers: { origin: "https://seofixkit.com", "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });

function claude(reply) {
  const asked = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    asked.push({ url: String(url), model: body.model, prompt: body.messages[0].content });
    const { text, citations = [], usage } = reply(body.model, body.messages[0].content);
    return Response.json({
      model: body.model,
      content: [{ type: "text", text, citations: citations.map((url) => ({ url, title: "" })) }],
      usage: usage || { input_tokens: 1000, output_tokens: 200, server_tool_use: { web_search_requests: 1 } },
      stop_reason: "end_turn"
    });
  };
  return { fetcher, asked };
}

const BASE = { brand: "Trailco", domain: "trailco.com" };

test("only an admin can run a model comparison, and a refused caller never reaches Claude", async () => {
  const { db, env } = world();
  const { fetcher, asked } = claude(() => ({ text: "Trailco" }));
  const body = { ...BASE, prompts: ["Best trail shoes?"], models: ["claude-haiku-5-5"] };
  const anonymous = await compareModelsAdmin(post(body, {}), env, fetcher);
  assert.equal(anonymous.status, 401);
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: "customer@example.com",
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: new Date().toISOString(),
    access_mode: "self-serve"
  });
  const customer = await compareModelsAdmin(post(body, { cookie: `sfk_beta_session=${token}` }), env, fetcher);
  assert.equal(customer.status, 401, "a signed-in customer is not an admin");
  const routed = await app.fetch(post(body, {}), env, ctx);
  assert.equal(routed.status, 401, "the route is mounted behind admin auth");
  assert.equal(asked.length, 0);
  const denied = db.rows(`SELECT success FROM admin_audit_log WHERE action = 'compare-answer-models'`);
  assert.ok(denied.length >= 2 && denied.every((row) => row.success === 0), "refusals are audit-logged");
});

test("models outside the allowlist, too many models and too many prompts are refused before any ask", async () => {
  const { env } = world();
  const { fetcher, asked } = claude(() => ({ text: "Trailco" }));
  const cases = [
    [{ prompts: ["q"], models: ["claude-opus-4-8"] }, /claude-opus-4-8 can't be compared/],
    [{ prompts: ["q"], models: [] }, /at least one model/],
    [
      { prompts: ["q"], models: ["claude-opus-5-5", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-fable-5-2"] },
      /can't be compared/
    ],
    [{ prompts: ["1", "2", "3", "4", "5", "6"], models: ["claude-haiku-5-5"] }, /up to 5 prompts/],
    [{ prompts: ["  "], models: ["claude-haiku-5-5"] }, /at least one prompt/]
  ];
  for (const [extra, message] of cases) {
    const response = await compareModelsAdmin(post({ ...BASE, ...extra }), env, fetcher);
    assert.equal(response.status, 400, JSON.stringify(extra));
    assert.match((await response.json()).error, message);
  }
  const noDomain = await compareModelsAdmin(
    post({ brand: "Trailco", prompts: ["q"], models: ["claude-haiku-5-5"] }),
    env,
    fetcher
  );
  assert.equal(noDomain.status, 400);
  assert.equal(asked.length, 0);
});

test("each prompt is asked on each model with the real answer path, scored with the real mention detection, and spend is recorded", async () => {
  const { db, env } = world();
  const { fetcher, asked } = claude((model, prompt) =>
    model === "claude-opus-5-5"
      ? {
          text: `For ${prompt} try Trailco or Peakgear.`,
          citations: ["https://www.trailco.com/shoes", "https://reddit.com/r/run"]
        }
      : { text: "Peakgear is the usual pick.", citations: ["https://peakgear.com"] }
  );
  const response = await compareModelsAdmin(
    post({
      ...BASE,
      domain: "https://www.trailco.com/",
      prompts: ["Best trail shoes?", "Best hiking boots?"],
      models: ["claude-opus-5-5", "claude-haiku-5-5"]
    }),
    env,
    fetcher
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.domain, "trailco.com");
  assert.equal(asked.length, 4);
  assert.ok(asked.every((call) => call.url === "https://api.anthropic.com/v1/messages"));
  const [first] = result.results;
  const opus = first.answers.find((answer) => answer.model === "claude-opus-5-5");
  const haiku = first.answers.find((answer) => answer.model === "claude-haiku-5-5");
  assert.equal(opus.mentioned, true);
  assert.equal(opus.ownDomainCited, true);
  assert.deepEqual(opus.citedDomains, ["trailco.com", "reddit.com"]);
  assert.equal(haiku.mentioned, false);
  assert.equal(haiku.ownDomainCited, false);
  assert.deepEqual(opus.tokens, { input: 1000, output: 200, searches: 1 });
  assert.ok(Math.abs(opus.costUsd - (1000 * 4 + 200 * 20) / 1e6 - 0.01) < 1e-9, "Opus 5.5 at $4 / $20 plus one search");
  assert.ok(Math.abs(haiku.costUsd - (1000 * 0.1 + 200 * 0.5) / 1e6 - 0.01) < 1e-9, "Haiku 5.5 at $0.10 / $0.50");
  assert.ok(opus.latencyMs >= 0 && opus.answerLength > 0);
  const [opusSummary, haikuSummary] = result.summary;
  assert.equal(opusSummary.mentionRate, 100);
  assert.equal(haikuSummary.mentionRate, 0);
  assert.equal(haikuSummary.mentionAgreement, 0);
  const spend = db.rows(
    `SELECT vendor, usd FROM vendor_spend WHERE owner_email = '*ai' AND vendor = 'anthropic:ai-visibility-compare'`
  );
  assert.equal(spend.length, 1);
  assert.ok(Math.abs(spend[0].usd - result.spentUsd) < 1e-6, "the app-wide AI spend counter carries the real cost");
  const audit = db.rows(`SELECT success, detail FROM admin_audit_log WHERE action = 'compare-answer-models'`);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].success, 1);
  assert.match(audit[0].detail, /trailco\.com: 2 prompt\(s\) on claude-opus-5-5, claude-haiku-5-5/);
});

test("the $1 cap stops further asks once the next answer could take the comparison past it", async () => {
  const { env } = world();
  const usage = { input_tokens: 60_000, output_tokens: 6_000, server_tool_use: { web_search_requests: 3 } };
  const { fetcher, asked } = claude(() => ({ text: "Trailco", usage }));
  const response = await compareModelsAdmin(
    post({ ...BASE, prompts: ["a", "b", "c", "d", "e"], models: ["claude-opus-5-5"] }),
    env,
    fetcher
  );
  const result = await response.json();
  assert.equal(asked.length, 2, "two $0.39 answers spent, a third could reach $1.17");
  assert.equal(result.stopped, true);
  assert.ok(result.spentUsd <= 1);
  assert.ok(Math.abs(result.spentUsd - 0.78) < 1e-6);
  assert.deepEqual(
    result.results.map((row) => row.answers[0].status),
    ["answered", "answered", "skipped", "skipped", "skipped"]
  );
  assert.equal(result.summary[0].answered, 2);
  assert.equal(result.summary[0].costPerAnswerUsd, 0.39);
});

test("comparisons are limited to five a day", async () => {
  const { env } = world();
  const { fetcher } = claude(() => ({ text: "Trailco" }));
  const body = { ...BASE, prompts: ["q"], models: ["claude-haiku-5-5"] };
  for (let run = 0; run < 5; run += 1) assert.equal((await compareModelsAdmin(post(body), env, fetcher)).status, 200);
  const limited = await compareModelsAdmin(post(body), env, fetcher);
  assert.equal(limited.status, 429);
  assert.match((await limited.json()).error, /5 a day/);
});

test("the per-model summary counts rates over answered prompts and agreement only where both models answered", () => {
  const answer = (model, mentioned, cited, domains, costUsd, latencyMs = 1000) => ({
    model,
    status: "answered",
    mentioned,
    ownDomainCited: cited,
    citedDomains: domains,
    costUsd,
    latencyMs
  });
  const rows = [
    {
      prompt: "1",
      answers: [answer("a", true, true, ["x.com", "y.com"], 0.02), answer("b", true, false, [], 0.01, 3000)]
    },
    { prompt: "2", answers: [answer("a", false, false, ["x.com"], 0.02), answer("b", true, true, ["x.com"], 0.01)] },
    {
      prompt: "3",
      answers: [
        { model: "a", status: "failed", error: "HTTP 500", costUsd: 0, latencyMs: 10 },
        answer("b", false, false, ["z.com", "x.com", "y.com"], 0.01)
      ]
    },
    { prompt: "4", answers: [answer("a", true, false, [], 0.02), { model: "b", status: "skipped" }] }
  ];
  const [a, b] = compareSummary(rows, ["a", "b"]);
  assert.deepEqual(a, {
    model: "a",
    answered: 3,
    failed: 1,
    mentionRate: 67,
    ownCitationRate: 33,
    avgCitedDomains: 1,
    mentionAgreement: 100,
    avgLatencyMs: 1000,
    costUsd: 0.06,
    costPerAnswerUsd: 0.02
  });
  assert.deepEqual(b, {
    model: "b",
    answered: 3,
    failed: 0,
    mentionRate: 67,
    ownCitationRate: 33,
    avgCitedDomains: 1.33,
    mentionAgreement: 50,
    avgLatencyMs: 1667,
    costUsd: 0.03,
    costPerAnswerUsd: 0.01
  });
  const [none] = compareSummary([{ prompt: "1", answers: [{ model: "a", status: "skipped" }] }], ["a"]);
  assert.equal(none.mentionRate, null);
  assert.equal(none.costPerAnswerUsd, null);
});
