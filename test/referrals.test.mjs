import assert from "node:assert/strict";
import test from "node:test";
import {
  checkoutDiscountCodes,
  dueReferralRewards,
  referralCodeFor,
  referralsOn,
  referrerOf
} from "../worker/lib/referrals.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = new Date("2026-12-20T12:00:00Z");

test("a referred buyer gets one welcome discount on a Fix Pack, and their payment earns the referrer one reward", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_REFERRALS: "true",
    DODO_SEOFIXKIT_API_KEY: "k",
    DODO_SEOFIXKIT_ENVIRONMENT: "test",
    DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
    DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro"
  };
  assert.equal(referralsOn({ ...env, SEOFIXKIT_REFERRALS: "" }), false);
  assert.deepEqual(await checkoutDiscountCodes({ ...env, SEOFIXKIT_REFERRALS: "" }, "b@acme.dev", "pdt_fix"), []);

  const created = [];
  let next = 0;
  const fetchImpl = async (url, options) => {
    created.push({ url: String(url), body: JSON.parse(options.body) });
    next += 1;
    return Response.json({ discount_id: `d${next}`, code: `CODE${next}` });
  };

  const code = await referralCodeFor(env, "a@acme.dev");
  assert.match(code, /^[A-Z2-9]{8}$/);
  assert.equal(await referralCodeFor(env, "A@acme.dev"), code, "one code per owner");
  db.insert("waitlist_leads", {
    email: "b@acme.dev",
    utm_source: code.toLowerCase(),
    created_at: "2026-12-19T00:00:00Z",
    updated_at: "2026-12-19T00:00:00Z"
  });
  assert.equal(await referrerOf(env, "b@acme.dev"), "a@acme.dev");

  assert.deepEqual(await checkoutDiscountCodes(env, "b@acme.dev", "pdt_pro", { fetchImpl, now: NOW }), []);
  assert.deepEqual(await checkoutDiscountCodes(env, "b@acme.dev", "pdt_fix", { fetchImpl, now: NOW }), ["CODE1"]);
  assert.deepEqual(await checkoutDiscountCodes(env, "b@acme.dev", "pdt_fix", { fetchImpl, now: NOW }), ["CODE1"]);
  assert.equal(created.length, 1, "the welcome discount is created once");
  assert.equal(created[0].url, "https://test.dodopayments.com/discounts");
  assert.deepEqual(
    {
      amount: created[0].body.amount,
      type: created[0].body.type,
      usage_limit: created[0].body.usage_limit,
      restricted_to: created[0].body.restricted_to
    },
    { amount: 2000, type: "percentage", usage_limit: 1, restricted_to: ["pdt_fix"] }
  );
  assert.deepEqual(await checkoutDiscountCodes(env, "a@acme.dev", "pdt_fix", { fetchImpl, now: NOW }), []);

  db.insert("fix_requests", {
    id: "f1",
    report_id: "r1",
    owner_email: "b@acme.dev",
    target_url: "https://acme.dev/",
    target_host: "acme.dev",
    status: "paid",
    is_test: 0,
    paid_at: "2026-12-20T12:30:00Z",
    created_at: "2026-12-20T12:00:00Z",
    updated_at: "2026-12-20T12:30:00Z"
  });
  const later = new Date("2026-12-20T13:00:00Z");
  assert.deepEqual(await dueReferralRewards(env, later, { fetchImpl }), [
    { owner_email: "a@acme.dev", referred_email: "b@acme.dev" }
  ]);
  assert.deepEqual(await dueReferralRewards(env, later, { fetchImpl }), [], "one reward per referred buyer");
  assert.deepEqual(created[1].body.restricted_to, ["pdt_fix", "pdt_pro"]);
  assert.ok(db.rows("SELECT used_at FROM referral_discounts WHERE kind = 'welcome'")[0].used_at, "welcome marked used");
  assert.deepEqual(await checkoutDiscountCodes(env, "a@acme.dev", "pdt_pro", { fetchImpl, now: later }), ["CODE2"]);
  assert.deepEqual(await checkoutDiscountCodes(env, "b@acme.dev", "pdt_fix", { fetchImpl, now: later }), []);
});
