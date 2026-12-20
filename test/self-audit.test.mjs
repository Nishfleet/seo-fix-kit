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
