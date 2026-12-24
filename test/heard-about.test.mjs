import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { exportAccountData } from "../worker/lib/account-export.js";
import { cleanHeardAbout, heardAboutByPlan } from "../shared/heard-about.js";
import { revenueAndProductMetrics } from "../worker/routes/admin-metrics.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const OWNER = "owner@example.com";
const now = () => new Date().toISOString();

function signedIn(db, email = OWNER) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  return token;
}

const call = (env, token, init = {}) =>
  app.fetch(
    new Request("https://seofixkit.com/api/account/heard-about", {
      ...init,
      headers: {
        cookie: `sfk_beta_session=${token}`,
        origin: "https://seofixkit.com",
        "content-type": "application/json",
        ...(init.headers || {})
      }
    }),
    env,
    ctx
  );

test("answers are checked: a listed source, other with text, or skipped", () => {
  assert.deepEqual(cleanHeardAbout({ source: "google", other: "ignored", on: "checkout" }), {
    source: "google",
    other: "",
    on: "checkout"
  });
  assert.deepEqual(cleanHeardAbout({ source: "other", other: "  a   podcast  " }), {
    source: "other",
    other: "a podcast",
    on: "signup"
  });
  assert.equal(cleanHeardAbout({ source: "other", other: "x".repeat(500) }).other.length, 120);
  assert.equal(cleanHeardAbout({ source: "skipped" }).source, "skipped");
  assert.equal(cleanHeardAbout({ source: "tv" }), null);
  assert.equal(cleanHeardAbout(null), null);
});

test("the question is asked once, the answer is stored on the account and is in the data export", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const token = signedIn(db);
  const anonymous = await app.fetch(new Request("https://seofixkit.com/api/account/heard-about"), env, ctx);
  assert.equal(anonymous.status, 401);

  const first = await (await call(env, token)).json();
  assert.equal(first.ask, true);
  assert.equal(first.choices.length, 6);
  assert.ok(first.choices.some((choice) => /ChatGPT, Claude, Perplexity/.test(choice.label)));

  const bad = await call(env, token, { method: "POST", body: JSON.stringify({ source: "billboard" }) });
  assert.equal(bad.status, 400);

  const saved = await call(env, token, {
    method: "POST",
    body: JSON.stringify({ source: "other", other: "A newsletter", on: "checkout" })
  });
  assert.equal(saved.status, 200);
  const after = await (await call(env, token)).json();
  assert.equal(after.ask, false);
  assert.deepEqual(after.answer, { source: "other", other: "A newsletter", on: "checkout" });

  const exported = await exportAccountData(env, OWNER);
  const rows = exported.tables?.heard_about || exported.data?.heard_about || exported.heard_about;
  assert.ok(JSON.stringify(exported).includes("A newsletter"), "export holds the answer");
  assert.ok(rows === undefined || rows.length === 1);
});

test("a skip counts as answered so it is not asked again", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const token = signedIn(db);
  await call(env, token, { method: "POST", body: JSON.stringify({ source: "skipped", on: "signup" }) });
  assert.equal((await (await call(env, token)).json()).ask, false);
});

test("revenue metrics break answers down by plan, with paying accounts and what other said", () => {
  const paid = { steps: [{ at: 0, total: 9900, offers: { proof_monitoring: 9900 } }] };
  const agency = { steps: [{ at: 0, total: 29900, offers: { agency_workspace: 29900 } }] };
  const timeline = new Map([
    ["a@x.com", paid],
    ["b@x.com", agency]
  ]);
  const result = heardAboutByPlan({
    answers: [
      { owner: "a@x.com", source: "ai_assistant" },
      { owner: "b@x.com", source: "ai_assistant" },
      { owner: "c@x.com", source: "google" },
      { owner: "d@x.com", source: "other", other: "podcast" },
      { owner: "e@x.com", source: "skipped" }
    ],
    timeline,
    now: Date.now()
  });
  assert.equal(result.answered, 4);
  assert.equal(result.skipped, 1);
  const ai = result.rows[0];
  assert.equal(ai.key, "ai_assistant");
  assert.deepEqual(ai.plans, { free: 0, proof_monitoring: 1, agency_workspace: 1 });
  assert.equal(ai.paying, 2);
  assert.equal(ai.sharePct, 50);
  assert.equal(result.rows.find((row) => row.key === "google").plans.free, 1);
  assert.deepEqual(result.rows.find((row) => row.key === "other").others, ["podcast"]);
  assert.ok(!result.rows.some((row) => row.key === "skipped"));
});

test("each answer shows the link tags its accounts first arrived with, so our own tagged links can be told apart", async () => {
  const db = createTestD1();
  const at = now();
  const lead = (email, utm_source, utm_campaign) =>
    db.insert("waitlist_leads", { email, source: "beta", utm_source, utm_campaign, created_at: at, updated_at: at });
  const answer = (owner_email, source) =>
    db.insert("heard_about", {
      owner_email,
      source,
      other_text: "",
      asked_on: "signup",
      created_at: at,
      updated_at: at
    });
  lead("a@x.com", "futurepedia", "directory-dec26");
  lead("b@x.com", "futurepedia", "directory-dec26");
  lead("c@x.com", "weekly-email", "");
  lead("d@x.com", "", "");
  answer("a@x.com", "ai_assistant");
  answer("b@x.com", "ai_assistant");
  answer("c@x.com", "ai_assistant");
  answer("d@x.com", "google");
  answer("e@x.com", "google");

  const { heardAbout } = await revenueAndProductMetrics({ WAITLIST_DB: db });
  const ai = heardAbout.rows.find((row) => row.key === "ai_assistant");
  assert.equal(ai.tagged, 3);
  assert.deepEqual(ai.tags, [
    { tag: "futurepedia / directory-dec26", count: 2 },
    { tag: "weekly-email", count: 1 }
  ]);
  const google = heardAbout.rows.find((row) => row.key === "google");
  assert.equal(google.total, 2, "an answer without a lead row still counts");
  assert.equal(google.tagged, 0);
  assert.deepEqual(google.tags, []);
  assert.ok(!("tagCounts" in google), "the working map stays out of the response");
});
