import assert from "node:assert/strict";
import test from "node:test";
import { SCHEDULE_PLAN_PAUSED, runDueAuditSchedules } from "../worker/routes/audits.js";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@site.example";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

const subscribe = (db, offer = "proof_monitoring") =>
  db.insert("offer_entitlements", {
    id: `ent-${offer}`,
    owner_email: OWNER,
    offer_key: offer,
    provider: "dodo",
    status: "active",
    created_at: iso(Date.now() - 40 * DAY),
    updated_at: iso(Date.now() - 40 * DAY)
  });

const schedule = (db, index, nextRunAt) =>
  db.insert("audit_schedules", {
    id: `s${index}`,
    owner_email: OWNER,
    access_mode: "invite",
    target_url: `https://site${index}.example/`,
    target_host: `site${index}.example`,
    status: "active",
    next_run_at: nextRunAt,
    created_at: iso(Date.now() - (100 - index) * DAY),
    updated_at: iso(Date.now() - DAY)
  });

test("weekly checks pause when the owner has no plan, and resume within the limit", async () => {
  const db = createTestD1();
  schedule(db, 1, iso(Date.now() - 1000));
  await runDueAuditSchedules({ WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" });
  const [row] = db.rows("SELECT last_error, next_run_at, last_job_id FROM audit_schedules");
  assert.equal(row.last_error, SCHEDULE_PLAN_PAUSED);
  assert.equal(row.last_job_id, null);
  assert.ok(Date.parse(row.next_run_at) > Date.now());
});

test("after a downgrade, schedules past the plan's limit stop running", async () => {
  const db = createTestD1();
  subscribe(db);
  for (let index = 1; index <= 5; index += 1) schedule(db, index, iso(Date.now() + 3 * DAY));
  schedule(db, 6, iso(Date.now() - 1000));
  await runDueAuditSchedules({ WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" });
  assert.equal(db.rows("SELECT last_error FROM audit_schedules WHERE id = 's6'")[0].last_error, SCHEDULE_PLAN_PAUSED);
});

test("AI visibility only runs the sites the current plan covers", async () => {
  const db = createTestD1();
  subscribe(db);
  const now = Date.now();
  for (let index = 1; index <= 4; index += 1)
    db.insert("ai_visibility_sites", {
      id: `v${index}`,
      owner_email: OWNER,
      target_host: `site${index}.example`,
      brand_json: JSON.stringify({ name: `Site ${index}` }),
      prompts_json: JSON.stringify([{ text: "best site?" }]),
      status: "active",
      next_run_at: index === 4 ? iso(now - 1000) : iso(now + 3 * DAY),
      created_at: iso(now - (10 - index) * DAY),
      updated_at: iso(now - DAY)
    });
  const result = await runAiVisibility(
    { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" },
    { fetcher: async () => Response.json({}) }
  );
  assert.equal(result.started, 0);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM ai_visibility_runs")[0].n, 0);
  assert.ok(Date.parse(db.rows("SELECT next_run_at FROM ai_visibility_sites WHERE id = 'v4'")[0].next_run_at) > now);
});
