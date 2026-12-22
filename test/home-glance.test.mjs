import assert from "node:assert/strict";
import test from "node:test";
import { homeGlance } from "../worker/lib/home-glance.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";

function seedSite(db, id, status = "active") {
  db.insert("ai_visibility_sites", {
    id,
    owner_email: OWNER,
    target_host: `${id}.example`,
    brand_json: "{}",
    status,
    next_run_at: "2026-12-30T00:00:00.000Z",
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z"
  });
}

function seedRun(db, { id, site, startedAt, kind = "full", answers }) {
  db.insert("ai_visibility_runs", {
    id,
    site_id: site,
    owner_email: OWNER,
    status: "done",
    plan_json: "{}",
    total: answers.length,
    started_at: startedAt,
    kind
  });
  answers.forEach((answer, index) =>
    db.insert("ai_visibility_samples", {
      run_id: id,
      item_index: index,
      site_id: site,
      provider: "openai",
      prompt: `question ${index}`,
      mentioned: answer === "named" ? 1 : 0,
      error: answer === "error" ? "timeout" : null,
      analysis_json: answer === "coding" ? '{"coding":true}' : "{}",
      created_at: startedAt
    })
  );
}

test("AI visibility counts named answers in each site's latest full check, against the one before", async () => {
  const db = createTestD1();
  seedSite(db, "shop");
  seedSite(db, "paused", "paused");
  seedRun(db, { id: "old", site: "shop", startedAt: "2026-12-01T00:00:00Z", answers: ["named", "none", "none"] });
  seedRun(db, {
    id: "new",
    site: "shop",
    startedAt: "2026-12-15T00:00:00Z",
    answers: ["named", "named", "none", "error", "coding"]
  });
  seedRun(db, { id: "daily", site: "shop", startedAt: "2026-12-20T00:00:00Z", kind: "daily", answers: ["none"] });
  seedRun(db, { id: "off", site: "paused", startedAt: "2026-12-16T00:00:00Z", answers: ["named"] });
  const { ai, clicks } = await homeGlance({ WAITLIST_DB: db }, OWNER);
  assert.deepEqual(ai, { named: 2, answers: 3, namedBefore: 1, answersBefore: 3 });
  assert.equal(clicks, null);
});

test("Google clicks cover the last 28 days of data, against the 28 days before", async () => {
  const db = createTestD1();
  const day = (offset) => new Date(Date.UTC(2026, 11, 20) - offset * 86_400_000).toISOString().slice(0, 10);
  for (let offset = 0; offset < 56; offset += 1)
    db.insert("search_history", {
      owner_email: OWNER,
      site: "sc-domain:shop.example",
      day: day(offset),
      clicks: offset < 28 ? 10 : 5,
      impressions: 100,
      updated_at: "2026-12-20T00:00:00Z"
    });
  const { ai, clicks } = await homeGlance({ WAITLIST_DB: db }, OWNER);
  assert.equal(ai, null);
  assert.deepEqual(clicks, { clicks: 280, clicksBefore: 140, days: 28, through: "2026-12-20", host: "shop.example" });
});

test("an account with neither shows nothing", async () => {
  assert.deepEqual(await homeGlance({ WAITLIST_DB: createTestD1() }, OWNER), { ai: null, clicks: null });
});
