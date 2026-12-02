import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app as workerApp } from "../worker/index.js";
import { processAuditJob, runAuditSchedule } from "../worker/routes/audits.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";

async function signedIn(accessMode) {
  const db = createTestD1();
  const now = new Date().toISOString();
  const token = randomUUID();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    invite_id: null,
    access_mode: accessMode
  });
  const env = { WAITLIST_DB: db, AUDIT_QUEUE: { send: async () => {} } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const audit = (body) =>
    workerApp.fetch(
      new Request(`${ORIGIN}/api/audit`, {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7", "x-beta-session": token },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  return { db, env, audit };
}

test("an audit stores its extraction rules on the job, and a bad rule is refused before anything queues", async () => {
  const { db, audit } = await signedIn("founder-override");
  const bad = await audit({ url: "https://shop.example/", maxPages: 5, extractionRules: "Price | /(/" });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /not a valid regex/);
  assert.equal(db.rows("SELECT id FROM audit_jobs").length, 0);

  const ok = await audit({ url: "https://shop.example/", maxPages: 5, extractionRules: "Price | .price" });
  assert.equal(ok.status, 202);
  const [job] = db.rows("SELECT extraction_rules_json FROM audit_jobs");
  assert.deepEqual(JSON.parse(job.extraction_rules_json), [
    { name: "Price", type: "css", selector: ".price", attribute: "" }
  ]);
});

test("a one-page run with extraction rules is a full audit, not a free Lite check", async () => {
  const { audit } = await signedIn("invite");
  const response = await audit({ url: "https://unverified.example/", maxPages: 1, extractionRules: "h1" });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "SITE_VERIFICATION_REQUIRED");
});

test("the job runner hands the stored rules to the audit, and weekly checks keep using them", async () => {
  const { db, env } = await signedIn("founder-override");
  const rules = [{ name: "GA", type: "regex", pattern: "G-\\w+", flags: "" }];
  const now = new Date().toISOString();
  db.insert("audit_jobs", {
    id: "11111111-1111-4111-8111-111111111111",
    owner_email: OWNER,
    access_mode: "founder-override",
    target_url: "https://shop.example/",
    target_host: "shop.example",
    extraction_rules_json: JSON.stringify(rules),
    max_pages: 2,
    status: "queued",
    created_at: now,
    updated_at: now
  });
  const seen = [];
  await processAuditJob(env, "11111111-1111-4111-8111-111111111111", {
    appOrigin: ORIGIN,
    privateAddressResolver: async () => false,
    async runAudit(url, _env, options) {
      seen.push(options.extractionRules);
      return {
        url,
        origin: new URL(url).origin,
        score: 90,
        summary: { totalFindings: 0, pagesScanned: 1 },
        pages: [{ url, status: 200 }],
        findings: [],
        warnings: []
      };
    }
  });
  assert.deepEqual(seen, [rules]);

  const [schedule] = db.rows("SELECT * FROM audit_schedules WHERE target_url = 'https://shop.example/'");
  assert.ok(schedule, "a finished audit turns on the weekly check");
  await runAuditSchedule(env, schedule);
  const [scheduled] = db.rows("SELECT extraction_rules_json FROM audit_jobs WHERE schedule_id = ?", schedule.id);
  assert.deepEqual(JSON.parse(scheduled.extraction_rules_json), rules);
});
