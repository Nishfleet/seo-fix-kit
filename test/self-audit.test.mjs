import assert from "node:assert/strict";
import test from "node:test";
import { runSelfAudit } from "../worker/lib/self-audit.js";
import { createTestD1 } from "./support/d1.mjs";

function world({ founder = true } = {}) {
  const db = createTestD1();
  const sent = [];
  if (founder)
    db.insert("beta_sessions", {
      token_hash: "h",
      owner_email: "Founder@Example.com",
      created_at: "2026-12-19T00:00:00.000Z",
      expires_at: "2027-01-19T00:00:00.000Z",
      last_seen_at: "2026-12-20T00:00:00.000Z",
      access_mode: "founder-override"
    });
  const env = { WAITLIST_DB: db, AUDIT_QUEUE: { send: async (message) => sent.push(message) } };
  return { db, env, sent };
}

test("the app audits its own site once a day in the founder's account, through the normal queue", async () => {
  const { db, env, sent } = world();
  const now = Date.parse("2026-12-20T16:00:00Z");
  const first = await runSelfAudit(env, { now });
  assert.equal(first.started, true);
  const job = await db.prepare("SELECT * FROM audit_jobs WHERE id = ?").bind(first.jobId).first();
  assert.equal(job.owner_email, "founder@example.com");
  assert.equal(job.target_url, "https://seofixkit.com/");
  assert.equal(job.access_mode, "founder-override");
  assert.equal(job.status, "queued");
  assert.equal(job.max_pages, 25);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jobId || sent[0].id, first.jobId);

  const again = await runSelfAudit(env, { now: now + 3_600_000 });
  assert.equal(again.skipped, "recent");
  assert.equal(sent.length, 1, "no second audit the same day");
});

test("the self-audit waits for a founder account and can be turned off", async () => {
  assert.deepEqual(await runSelfAudit(world({ founder: false }).env), { skipped: "no-founder" });
  const { env, sent } = world();
  assert.deepEqual(await runSelfAudit({ ...env, SEOFIXKIT_SELF_AUDIT: "off" }), { skipped: "off" });
  assert.equal(sent.length, 0);
});

test("without a founder session, the last admin or the verified owner of the app's domain is the founder", async () => {
  const { founderEmail } = await import("../worker/lib/own-brand-visibility.js");
  const { serviceStatus } = await import("../worker/routes/status.js");
  const claim = world({ founder: false });
  claim.db.insert("site_claims", {
    id: "c1",
    owner_email: "Owner@Example.com",
    host: "www.seofixkit.com",
    verification_token: "t",
    status: "verified",
    created_at: "2026-06-01T00:00:00.000Z",
    updated_at: "2026-06-01T00:00:00.000Z",
    verified_at: "2026-06-01T00:00:00.000Z"
  });
  claim.db.insert("site_claims", {
    id: "c2",
    owner_email: "stranger@example.com",
    host: "seofixkit.com",
    verification_token: "t",
    status: "pending",
    created_at: "2026-05-01T00:00:00.000Z",
    updated_at: "2026-05-01T00:00:00.000Z"
  });
  assert.equal(await founderEmail(claim.env), "owner@example.com", "only a verified claim counts");

  claim.db.insert("admin_sessions", {
    token_hash: "a",
    actor_email: "Admin@Example.com",
    created_at: "2026-12-01T00:00:00.000Z",
    expires_at: "2027-01-01T00:00:00.000Z",
    last_seen_at: "2026-12-10T00:00:00.000Z"
  });
  assert.equal(await founderEmail(claim.env), "admin@example.com", "an admin wins over a domain claim");

  const started = await runSelfAudit(claim.env, { now: Date.parse("2026-12-20T16:00:00Z") });
  assert.equal(started.started, true);
  const status = await serviceStatus(claim.env);
  assert.equal(status.ownSiteAudit.status, "queued", "the status API shows the last self-audit, without the email");
  assert.ok(!JSON.stringify(status.ownSiteAudit).includes("@"));
});

test("the self-audit waits 20 minutes after a deploy, so a cold start never reads as slow pages", async () => {
  const { env, sent } = world();
  const now = Date.parse("2026-12-22T18:00:00Z");
  const fresh = { ...env, VERSION_METADATA: { id: "v2", tag: "", timestamp: "2026-12-22T17:56:00.000Z" } };
  assert.deepEqual(await runSelfAudit(fresh, { now }), { skipped: "fresh-deploy" });
  assert.equal(sent.length, 0);
  const settled = await runSelfAudit(fresh, { now: now + 30 * 60_000 });
  assert.equal(settled.started, true);
  assert.equal(sent.length, 1);
});

test("a missing or unreadable deploy time never blocks the self-audit", async () => {
  const { env } = world();
  const now = Date.parse("2026-12-22T18:00:00Z");
  assert.equal((await runSelfAudit({ ...env, VERSION_METADATA: { timestamp: "not a date" } }, { now })).started, true);
});
