import assert from "node:assert/strict";
import test from "node:test";
import { accountHealth } from "../worker/lib/attribution.js";
import { buildOpsDigestEmail } from "../shared/fulfillment.js";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 24 * 60 * 60 * 1000;

test("account health counts activation, subscriber retention and the heaviest accounts", async () => {
  const db = createTestD1();
  const now = Date.parse("2026-12-20T12:00:00Z");
  const ago = (days) => new Date(now - days * DAY).toISOString();
  db.insert("waitlist_leads", { email: "ran@acme.dev", created_at: ago(5), updated_at: ago(5) });
  db.insert("waitlist_leads", { email: "idle@acme.dev", created_at: ago(6), updated_at: ago(6) });
  db.insert("waitlist_leads", { email: "old@acme.dev", created_at: ago(60), updated_at: ago(60) });
  const job = (id, owner, days, pages) =>
    db.insert("audit_jobs", {
      id,
      owner_email: owner,
      target_url: "https://busy.dev/",
      target_host: "busy.dev",
      progress_pages: pages,
      created_at: ago(days),
      updated_at: ago(days)
    });
  job("j1", "ran@acme.dev", 4, 12);
  job("j2", "pro@acme.dev", 3, 40);
  job("j3", "pro@acme.dev", 2, 40);
  const plan = (id, owner) =>
    db.insert("offer_entitlements", {
      id,
      owner_email: owner,
      offer_key: "proof_monitoring",
      provider: "dodo",
      status: "active",
      created_at: ago(40),
      updated_at: ago(40)
    });
  plan("e1", "pro@acme.dev");
  plan("e2", "gone-quiet@acme.dev");

  const health = await accountHealth({ WAITLIST_DB: db }, now);
  assert.deepEqual(health.activation, { cohort: 2, activated: 1, pct: 50 });
  assert.deepEqual(health.retention, { subscribers: 2, retained: 1, pct: 50 });
  assert.deepEqual(health.heaviest[0], { owner: "pro@acme.dev", audits: 2, pages: 80, aiAnswers: 0 });

  const digest = buildOpsDigestEmail({
    appOrigin: "https://seofixkit.com",
    snapshot: { openPaid: 0, overdue: 0, health }
  });
  assert.match(digest.text, /Activation: 1 of 2 sign-ins/);
  assert.match(digest.html, /Account health/);
});

test("an AI engine whose every call failed in 24 hours is flagged in the digest as a likely retired model", async () => {
  const { aiEngineHealth } = await import("../worker/lib/attribution.js");
  const db = createTestD1();
  const sample = (index, provider, model, error = null) =>
    db.insert("ai_visibility_samples", {
      run_id: "run1",
      item_index: index,
      site_id: "s1",
      provider,
      model,
      prompt: "best saw",
      error,
      created_at: "2026-12-20T11:00:00Z"
    });
  sample(1, "openai", "gpt-x");
  sample(2, "openai", "gpt-x", "rate limited");
  sample(3, "anthropic", "claude-old", "model not found");
  sample(4, "anthropic", "claude-old", "model not found");
  const engines = await aiEngineHealth({ WAITLIST_DB: db }, "2026-12-19T12:00:00Z");
  assert.deepEqual(
    engines.map((engine) => [engine.provider, engine.answered, engine.failed, engine.failing]),
    [
      ["anthropic", 0, 2, true],
      ["openai", 1, 1, false]
    ]
  );
  const digest = buildOpsDigestEmail({
    appOrigin: "https://seofixkit.com",
    snapshot: { openPaid: 0, overdue: 0, aiEngines: engines }
  });
  assert.match(digest.subject, /1 AI engine failing/);
  assert.match(digest.text, /FAILING: anthropic claude-old: 0 answered, 2 failed\. .*model not found/);
});
