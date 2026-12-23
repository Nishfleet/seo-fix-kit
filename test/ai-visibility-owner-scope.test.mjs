import assert from "node:assert/strict";
import test from "node:test";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { createTestD1 } from "./support/d1.mjs";

const at = "2026-12-01T00:00:00.000Z";
const reply = { output: [{ type: "message", content: [{ type: "output_text", text: "Trailco is a good pick." }] }] };
const fetcher = async () => Response.json(reply);
const options = { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } };

function trackedSite(db, owner, id) {
  db.insert("offer_entitlements", {
    id: `e-${id}`,
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_sites", {
    id,
    owner_email: owner,
    target_host: `${id}.example`,
    brand_json: JSON.stringify({ name: "Trailco", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify([{ text: "Best trail shoes" }]),
    engines_json: JSON.stringify(["openai"]),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
}

function openRun(db, owner, siteId, startedAt) {
  db.insert("ai_visibility_runs", {
    id: `run-${siteId}`,
    site_id: siteId,
    owner_email: owner,
    status: "running",
    plan_json: JSON.stringify({ engines: [{ key: "openai", model: "gpt-5-mini" }], prompts: ["Best trail shoes"] }),
    total: 400,
    cursor: 0,
    started_at: startedAt
  });
}

const runsBy = (db, owner) =>
  db.rows(`SELECT status, cursor FROM ai_visibility_runs WHERE owner_email = ? ORDER BY started_at`, owner);

const env = (db) => ({ WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k", AI_ANSWER_SCRAPER: "false" });

test("a tick scoped to one owner starts and finishes only that owner's run", async () => {
  const db = createTestD1();
  trackedSite(db, "a@trailco.dev", "site-a");
  trackedSite(db, "b@trailco.dev", "site-b");

  const scoped = await runAiVisibility(env(db), { ...options, ownerEmail: "a@trailco.dev" });

  assert.equal(scoped.started, 1);
  assert.equal(scoped.finished, 1);
  assert.deepEqual(
    runsBy(db, "a@trailco.dev").map((run) => run.status),
    ["done"]
  );
  assert.deepEqual(runsBy(db, "b@trailco.dev"), [], "the other owner's site is not started");
  assert.equal(db.rows(`SELECT next_run_at FROM ai_visibility_sites WHERE id = 'site-b'`)[0].next_run_at, at);

  const unscoped = await runAiVisibility(env(db), options);
  assert.equal(unscoped.started, 1, "the cron tick still reaches every owner");
  assert.deepEqual(
    runsBy(db, "b@trailco.dev").map((run) => run.status),
    ["done"]
  );
});

test("older open runs from other owners cannot starve a scoped tick", async () => {
  const db = createTestD1();
  for (const n of [1, 2, 3, 4]) {
    trackedSite(db, `busy${n}@trailco.dev`, `busy-${n}`);
    openRun(db, `busy${n}@trailco.dev`, `busy-${n}`, `2026-11-0${n}T00:00:00.000Z`);
  }
  trackedSite(db, "a@trailco.dev", "site-a");

  const scoped = await runAiVisibility(env(db), { ...options, ownerEmail: "a@trailco.dev" });

  assert.equal(scoped.finished, 1);
  assert.deepEqual(
    runsBy(db, "a@trailco.dev").map((run) => run.status),
    ["done"]
  );
  for (const n of [1, 2, 3, 4])
    assert.deepEqual(runsBy(db, `busy${n}@trailco.dev`), [{ status: "running", cursor: 0 }]);
});

test("a scoped tick leaves the global clean-up to the cron", async () => {
  const db = createTestD1();
  trackedSite(db, "a@trailco.dev", "site-a");
  const old = "2020-01-01T00:00:00.000Z";
  db.insert("ai_visibility_runs", {
    id: "orphan",
    site_id: "deleted-site",
    owner_email: "gone@trailco.dev",
    status: "done",
    plan_json: "{}",
    total: 0,
    cursor: 0,
    started_at: old
  });

  await runAiVisibility(env(db), { ...options, ownerEmail: "a@trailco.dev" });
  assert.equal(db.rows(`SELECT id FROM ai_visibility_runs WHERE id = 'orphan'`).length, 1);

  await runAiVisibility(env(db), options);
  assert.equal(db.rows(`SELECT id FROM ai_visibility_runs WHERE id = 'orphan'`).length, 0);
});
