import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { SCHEDULE_PLAN_PAUSED, runDueAuditSchedules } from "../worker/routes/audits.js";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { trustedAccessMode } from "../worker/lib/founder-access.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@site.example";
const FOUNDER_EMAIL_HASHES = createHash("sha256").update(OWNER).digest("hex");
const iso = (ms) => new Date(ms).toISOString();

function scheduleStoredAsFounder(db) {
  db.insert("audit_schedules", {
    id: "s1",
    owner_email: OWNER,
    access_mode: "founder-override",
    target_url: "https://site.example/",
    target_host: "site.example",
    status: "active",
    next_run_at: iso(Date.now() - 1000),
    created_at: iso(Date.now() - 86_400_000),
    updated_at: iso(Date.now() - 86_400_000)
  });
}

test("a weekly check stored with founder access runs under the owner's real plan unless the owner is a founder", async () => {
  const customer = createTestD1();
  scheduleStoredAsFounder(customer);
  await runDueAuditSchedules({ WAITLIST_DB: customer, SEOFIXKIT_TEASER_REPORTS: "true" });
  assert.equal(customer.rows("SELECT last_error FROM audit_schedules")[0].last_error, SCHEDULE_PLAN_PAUSED);

  const founder = createTestD1();
  scheduleStoredAsFounder(founder);
  await runDueAuditSchedules({
    WAITLIST_DB: founder,
    SEOFIXKIT_TEASER_REPORTS: "true",
    FOUNDER_EMAIL_HASHES
  });
  assert.notEqual(founder.rows("SELECT last_error FROM audit_schedules")[0].last_error, SCHEDULE_PLAN_PAUSED);
});

function aiSiteStoredAsFounder(db) {
  const now = Date.now();
  db.insert("ai_visibility_sites", {
    id: "v1",
    owner_email: OWNER,
    access_mode: "founder-override",
    target_host: "site.example",
    brand_json: JSON.stringify({ name: "Site" }),
    prompts_json: JSON.stringify([{ text: "best site?" }]),
    status: "active",
    next_run_at: iso(now - 1000),
    created_at: iso(now - 86_400_000),
    updated_at: iso(now - 86_400_000)
  });
}

test("an AI visibility site stored with founder access runs only when the owner is a founder", async () => {
  const runs = async (extra) => {
    const db = createTestD1();
    aiSiteStoredAsFounder(db);
    await runAiVisibility(
      { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k", ...extra },
      { fetcher: async () => Response.json({}) }
    );
    return db.rows("SELECT COUNT(*) AS n FROM ai_visibility_runs")[0].n;
  };
  assert.equal(await runs({}), 0);
  assert.equal(await runs({ FOUNDER_EMAIL_HASHES }), 1);
});

test("a stored founder mode is kept only for a founder owner", async () => {
  assert.equal(await trustedAccessMode({}, OWNER, "founder-override"), "self-serve");
  assert.equal(await trustedAccessMode({ FOUNDER_EMAIL_HASHES }, OWNER, "founder-override"), "founder-override");
  assert.equal(await trustedAccessMode({}, OWNER, "invite"), "invite");
});
