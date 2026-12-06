import assert from "node:assert/strict";
import test from "node:test";
import { autoEnableWeeklyCheck } from "../worker/lib/audit-schedules.js";
import { PAID_MONITOR_LIMIT } from "../shared/offers.js";
import { createTestD1 } from "./support/d1.mjs";

const now = "2026-12-06T00:00:00.000Z";
const job = (host) => ({
  owner_email: "owner@example.com",
  access_mode: "self-serve",
  target_url: `https://${host}/`,
  target_host: host,
  max_pages: 10
});
const hosts = Array.from({ length: PAID_MONITOR_LIMIT + 1 }, (_, index) => `site${index}.example`);

function setup({ paid = true } = {}) {
  const db = createTestD1();
  if (paid)
    db.insert("offer_entitlements", {
      id: "e1",
      owner_email: "owner@example.com",
      offer_key: "proof_monitoring",
      status: "active",
      limits_json: "{}",
      created_at: now,
      updated_at: now
    });
  for (const host of hosts)
    db.insert("site_claims", {
      id: `c-${host}`,
      owner_email: "owner@example.com",
      host,
      status: "verified",
      verified_at: now,
      verification_token: "t",
      created_at: now,
      updated_at: now
    });
  return { db, env: { WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" } };
}

test("each verified site gets weekly checks up to the plan's site limit, unverified extra sites don't", async () => {
  const { db, env } = setup();
  assert.ok(await autoEnableWeeklyCheck(env, job(hosts[0]), now));
  assert.equal(await autoEnableWeeklyCheck(env, job(hosts[0]), now), null, "no second schedule for a site");
  assert.equal(await autoEnableWeeklyCheck(env, job("competitor.example"), now), null, "quick checks stay manual");
  for (const host of hosts.slice(1, PAID_MONITOR_LIMIT)) assert.ok(await autoEnableWeeklyCheck(env, job(host), now));
  assert.equal(await autoEnableWeeklyCheck(env, job(hosts.at(-1)), now), null, "the plan's site limit holds");
  assert.equal(db.rows("SELECT id FROM audit_schedules").length, PAID_MONITOR_LIMIT);
});

test("without a plan nothing is turned on", async () => {
  const { db, env } = setup({ paid: false });
  assert.equal(await autoEnableWeeklyCheck(env, job(hosts[0]), now), null);
  assert.equal(db.rows("SELECT id FROM audit_schedules").length, 0);
});
