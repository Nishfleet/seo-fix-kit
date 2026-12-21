import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { askEngine } from "../worker/lib/ai-answer-engines.js";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { autoTrackFollowUps } from "../worker/lib/ai-follow-ups.js";
import { followUpKey } from "../shared/ai-follow-ups.js";
import { createTestD1 } from "./support/d1.mjs";

const owner = "pro@trailco.dev";
const at = "2026-12-01T00:00:00.000Z";
const ctx = { waitUntil() {}, passThroughOnException() {} };

const perplexityPayload = (questions) => ({
  status: "completed",
  model: "perplexity/sonar",
  output: [
    { type: "search_results", results: [{ url: "https://trailco.com/shoes", title: "Trailco shoes" }] },
    { type: "message", content: [{ type: "output_text", text: "Trailco makes durable trail shoes." }] }
  ],
  related_questions: questions
});

const bravePayload = (questions) => ({
  type: "search",
  web: { results: [{ title: "<strong>Trailco</strong> shoes", url: "https://trailco.com/", description: "Durable." }] },
  faq: {
    type: "faq",
    results: questions.map((question) => ({ question, answer: "…", title: "Trail shoes", url: "https://x.com/" }))
  }
});

const aiModePayload = {
  tasks: [
    {
      status_code: 20000,
      result: [
        {
          items: [
            {
              type: "ai_overview",
              markdown: "Trailco shoes last longest.",
              references: [{ url: "https://trailco.com/", title: "Trailco" }]
            },
            {
              type: "people_also_ask",
              items: [
                { type: "people_also_ask_element", title: "How long do trail running shoes last?" },
                { type: "people_also_ask_element", title: "Are trail shoes good for walking?" }
              ]
            }
          ]
        }
      ]
    }
  ]
};

test("follow-up questions are read from the fields each provider returns", async () => {
  const env = {
    WAITLIST_DB: createTestD1(),
    AI_VISIBILITY_PERPLEXITY_API_KEY: "k",
    BRAVE_SEARCH_API_KEY: "k",
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p"
  };
  const reply = (payload) => async () => Response.json(payload);
  const perplexity = await askEngine(
    env,
    { key: "perplexity", model: "sonar" },
    "best trail shoes",
    reply(perplexityPayload(["Which trail shoes last longest?", "Which trail shoes last longest", "ok", 42]))
  );
  assert.equal(perplexity.text, "Trailco makes durable trail shoes.");
  assert.deepEqual(perplexity.followUps, ["Which trail shoes last longest?"], "dupes, short text and non-text dropped");
  const brave = await askEngine(
    env,
    { key: "brave", model: "" },
    "best trail shoes",
    reply(bravePayload(["Are trail shoes waterproof?"]))
  );
  assert.deepEqual(brave.followUps, ["Are trail shoes waterproof?"]);
  const aiMode = await askEngine(env, { key: "google_ai_mode", model: "" }, "best trail shoes", reply(aiModePayload));
  assert.deepEqual(aiMode.followUps, ["How long do trail running shoes last?", "Are trail shoes good for walking?"]);
  const plain = await askEngine(env, { key: "perplexity", model: "sonar" }, "x", reply(perplexityPayload(undefined)));
  assert.equal("followUps" in plain, false, "no field, no follow-ups");
});

function seedKey(db) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  return secret;
}

function world(prompts) {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_sites", {
    id: "7d3c2a1e-0b4f-4c5d-8e9f-a1b2c3d4e5f6",
    owner_email: owner,
    target_host: "trailco.com",
    brand_json: JSON.stringify({ name: "Trailco", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify(prompts.map((text) => ({ text, source: "owner" }))),
    engines_json: JSON.stringify(["perplexity", "brave"]),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  const env = { WAITLIST_DB: db, AI_VISIBILITY_PERPLEXITY_API_KEY: "k", BRAVE_SEARCH_API_KEY: "k" };
  const secret = seedKey(db);
  const call = (path, { method = "GET", body } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: { authorization: `Bearer ${secret}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, env, call, siteId: "7d3c2a1e-0b4f-4c5d-8e9f-a1b2c3d4e5f6" };
}

test("a check saves each follow-up once per site, counting answers and engines, and the owner tracks one", async () => {
  const { db, env, call, siteId } = world(["Best trail shoes", "Trail shoes for wide feet"]);
  const fetcher = async (url) => {
    const host = new URL(String(url)).hostname;
    if (host === "api.perplexity.ai")
      return Response.json(perplexityPayload(["Which trail shoes last longest?", "Do trail shoes need breaking in?"]));
    if (host === "api.search.brave.com") return Response.json(bravePayload(["which trail shoes LAST longest"]));
    return new Response("no", { status: 404 });
  };
  const result = await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });
  assert.equal(result.finished, 1);
  const rows = db.rows(`SELECT * FROM ai_follow_up_questions ORDER BY answers DESC, question_key`);
  assert.deepEqual(
    rows.map((row) => [row.question_key, row.answers, row.engines.split(",").filter(Boolean).sort()]),
    [
      ["which trail shoes last longest", 4, ["brave", "perplexity"]],
      ["do trail shoes need breaking in", 2, ["perplexity"]]
    ],
    "2 questions x 2 engines: the same question in other words counts as one, once per answer"
  );
  assert.equal(rows[0].first_seen_at, rows[0].last_seen_at);
  const sample = db.rows(`SELECT analysis_json FROM ai_visibility_samples WHERE provider = 'brave' LIMIT 1`)[0];
  assert.deepEqual(JSON.parse(sample.analysis_json).followUps, ["which trail shoes LAST longest"]);

  const listed = await (await call(`/v1/ai-visibility/sites/${siteId}/follow-ups`)).json();
  assert.equal(listed.questions.length, 2);
  assert.deepEqual([...listed.questions[0].engines].sort(), ["brave", "perplexity"]);
  assert.ok(["Best trail shoes", "Trail shoes for wide feet"].includes(listed.questions[0].prompt));
  assert.equal(listed.questions[0].tracked, false);
  assert.equal(listed.room, 23);
  assert.equal(listed.autoTrackLimit, 2, "Pro adds up to 2 a check");

  const tracked = await call(`/v1/ai-visibility/sites/${siteId}/follow-ups/track`, {
    method: "POST",
    body: { question: "which trail shoes last longest" }
  });
  assert.equal(tracked.status, 200);
  assert.deepEqual(await tracked.json(), { ok: true, tracked: true, room: 22 });
  const prompts = JSON.parse(db.rows(`SELECT prompts_json FROM ai_visibility_sites`)[0].prompts_json);
  assert.equal(prompts.at(-1).source, "follow_up");
  assert.equal(followUpKey(prompts.at(-1).text), "which trail shoes last longest");
  const again = await call(`/api/ai-visibility/sites/${siteId}/follow-ups/track`, {
    method: "POST",
    body: { question: "Which trail shoes last longest?" }
  });
  assert.equal(again.status, 401, "the app route needs a signed-in session");
  const twice = await call(`/v1/ai-visibility/sites/${siteId}/follow-ups/track`, {
    method: "POST",
    body: { question: "Which trail shoes last longest?" }
  });
  assert.equal((await twice.json()).already, true);
  assert.equal(JSON.parse(db.rows(`SELECT prompts_json FROM ai_visibility_sites`)[0].prompts_json).length, 3);
  const unknown = await call(`/v1/ai-visibility/sites/${siteId}/follow-ups/track`, {
    method: "POST",
    body: { question: "Something no engine suggested" }
  });
  assert.equal(unknown.status, 404);
  const after = await (await call(`/v1/ai-visibility/sites/${siteId}/follow-ups`)).json();
  assert.equal(after.questions[0].tracked, true);
  assert.equal(after.questions[0].trackedBy, "owner");
});

test("tracking stops at the site's question limit", async () => {
  const full = Array.from({ length: 25 }, (_, index) => `buyer question number ${index}`);
  const { db, call, siteId } = world(full);
  db.insert("ai_follow_up_questions", {
    site_id: siteId,
    owner_email: owner,
    question_key: followUpKey("Are trail shoes waterproof?"),
    text: "Are trail shoes waterproof?",
    answers: 3,
    engines: ",brave,",
    first_seen_at: at,
    last_seen_at: at
  });
  const refused = await call(`/v1/ai-visibility/sites/${siteId}/follow-ups/track`, {
    method: "POST",
    body: { question: "Are trail shoes waterproof?" }
  });
  assert.equal(refused.status, 400);
  const body = await refused.json();
  assert.equal(body.code, "PROMPT_LIMIT");
  assert.equal(body.room, 0);
  assert.equal(JSON.parse(db.rows(`SELECT prompts_json FROM ai_visibility_sites`)[0].prompts_json).length, 25);
});

test("auto-track adds the most suggested follow-ups, capped by plan and by room", async () => {
  const { db, call, env, siteId } = world(["Best trail shoes"]);
  const seed = (text, answers) =>
    db.insert("ai_follow_up_questions", {
      site_id: siteId,
      owner_email: owner,
      question_key: followUpKey(text),
      text,
      answers,
      engines: ",perplexity,",
      first_seen_at: at,
      last_seen_at: at
    });
  seed("Which trail shoes last longest?", 5);
  seed("Are trail shoes waterproof?", 4);
  seed("Do trail shoes need breaking in?", 3);
  seed("Are trail shoes good for walking?", 1);
  assert.deepEqual(await autoTrackFollowUps(env, siteId, { tier: "proof_monitoring" }, at), [], "off by default");
  const patched = await call(`/v1/ai-visibility/sites/${siteId}`, {
    method: "PATCH",
    body: { followUpAutoTrack: true }
  });
  assert.equal(patched.status, 200);
  assert.equal((await patched.json()).site.followUpAutoTrack, true);
  assert.deepEqual(await autoTrackFollowUps(env, siteId, { tier: "proof_monitoring" }, at), [
    "Which trail shoes last longest?",
    "Are trail shoes waterproof?"
  ]);
  assert.deepEqual(
    db
      .rows(`SELECT text FROM ai_follow_up_questions WHERE tracked_by = 'auto' ORDER BY answers DESC`)
      .map((r) => r.text),
    ["Which trail shoes last longest?", "Are trail shoes waterproof?"]
  );
  const filler = Array.from({ length: 23 }, (_, index) => ({ text: `filler question number ${index}` }));
  const prompts = JSON.parse(db.rows(`SELECT prompts_json FROM ai_visibility_sites`)[0].prompts_json);
  db.rows(`UPDATE ai_visibility_sites SET prompts_json = ?`, JSON.stringify([...prompts.slice(0, 2), ...filler]));
  assert.deepEqual(await autoTrackFollowUps(env, siteId, { tier: "agency_workspace" }, at), [], "no room left");
  db.rows(
    `UPDATE ai_visibility_sites SET prompts_json = ?`,
    JSON.stringify([...prompts.slice(0, 2), ...filler.slice(1)])
  );
  assert.deepEqual(await autoTrackFollowUps(env, siteId, { tier: "agency_workspace" }, at), [
    "Do trail shoes need breaking in?"
  ]);
  assert.deepEqual(await autoTrackFollowUps(env, siteId, { tier: "" }, at), [], "no plan, no auto-track");
});
