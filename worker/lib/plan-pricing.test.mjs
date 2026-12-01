import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { EARLY_BIRD } from "../../shared/early-bird.js";
import { dodoProductPrice, fixPackScheduledPrice, loadPublicPlans, publicPlans } from "./plan-pricing.js";

const IDS = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};
const DAY = 86_400_000;
const oneTime = (price) => ({ price: { type: "one_time_price", price, currency: "USD" } });
const monthly = (price) => ({
  price: {
    type: "recurring_price",
    price,
    currency: "USD",
    payment_frequency_interval: "Month",
    payment_frequency_count: 1
  }
});

test("each paid plan is listed only when its Dodo product ID is set", () => {
  const keys = (env) => publicPlans(env).plans.map((plan) => plan.key);
  assert.deepEqual(keys({}), ["free"]);
  assert.deepEqual(keys(IDS), ["free", "fix_pack", "proof_monitoring", "agency_workspace"]);
  fc.assert(
    fc.property(fc.subarray(Object.keys(IDS)), (set) => {
      const env = Object.fromEntries(set.map((name) => [name, IDS[name]]));
      assert.equal(keys(env).length, 1 + set.length);
    })
  );
});

test("Dodo product prices are shown as charged, with the billing cadence", () => {
  assert.deepEqual(dodoProductPrice(oneTime(9900)), {
    amountMinor: 9900,
    currency: "USD",
    price: "$99",
    cadence: "One-time"
  });
  assert.equal(dodoProductPrice(monthly(4950)).price, "$49.50");
  assert.equal(dodoProductPrice(monthly(4900)).cadence, "Per month");
  assert.equal(
    dodoProductPrice({ price: { ...monthly(99000).price, payment_frequency_interval: "Year" } }).cadence,
    "Per year"
  );
  assert.equal(
    dodoProductPrice({ price: { ...monthly(9900).price, payment_frequency_count: 3 } }).cadence,
    "Every 3 months"
  );
  assert.equal(dodoProductPrice({ price: { type: "one_time_price", price: 500, currency: "JPY" } }).price, "¥500");
  for (const bad of [
    null,
    {},
    { price: { type: "one_time_price", price: 0, currency: "USD" } },
    { price: { type: "one_time_price", price: 9900, currency: "" } },
    { price: { type: "one_time_price", price: 99.5, currency: "USD" } },
    { price: { type: "usage_based_price", price: 9900, currency: "USD" } },
    { price: { type: "one_time_price", price: 9900, currency: "USD", pay_what_you_want: true } },
    { price: { ...monthly(4900).price, payment_frequency_interval: "Fortnight" } }
  ])
    assert.equal(dodoProductPrice(bad), null, JSON.stringify(bad));
});

test("a subscription plan Dodo can't price says the price is shown at checkout, never a made-up number", () => {
  const plans = publicPlans(IDS, { products: {} }).plans;
  for (const key of ["proof_monitoring", "agency_workspace"]) {
    const plan = plans.find((row) => row.key === key);
    assert.equal(plan.price, "");
    assert.equal(plan.cadence, "Price shown at checkout");
  }
});

test("the Fix Pack price moves from early bird to regular on day 30 with no code change", () => {
  const launch = "2026-12-10";
  const launchMs = Date.parse(`${launch}T00:00:00Z`);
  fc.assert(
    fc.property(fc.integer({ min: -400 * DAY, max: 400 * DAY }), (offset) => {
      const now = new Date(launchMs + offset);
      const fixPack = publicPlans({ ...IDS, SEOFIXKIT_LAUNCH_DATE: launch }, { now }).plans[1];
      const ended = offset >= EARLY_BIRD.days * DAY;
      assert.equal(fixPack.price, `$${ended ? EARLY_BIRD.regularPrice : EARLY_BIRD.price}`);
      assert.equal(Boolean(fixPack.earlyBird), offset >= 0 && !ended);
      if (fixPack.earlyBird) assert.equal(fixPack.price, fixPack.earlyBird.price);
    })
  );
  assert.equal(fixPackScheduledPrice("", new Date()).price, "$99", "no launch date yet: today's price");
});

test("the Dodo price wins over the schedule, and no saving is claimed against a price Dodo isn't charging", () => {
  const env = { ...IDS, SEOFIXKIT_LAUNCH_DATE: "2026-12-10" };
  const now = new Date("2026-12-20T00:00:00Z");
  const raised = publicPlans(env, { now, products: { fix_pack: oneTime(29900) } }).plans[1];
  assert.equal(raised.price, "$299");
  assert.equal(raised.earlyBird, null);
  const early = publicPlans(env, { now, products: { fix_pack: oneTime(9900) } }).plans[1];
  assert.equal(early.price, "$99");
  assert.equal(early.earlyBird.regularPrice, "$299");
});

test("teaser mode drops every 'free during the beta' promise", () => {
  const teaser = JSON.stringify(publicPlans({ ...IDS, SEOFIXKIT_TEASER_REPORTS: "true" }));
  assert.doesNotMatch(teaser, /during the beta/i);
  assert.match(JSON.stringify(publicPlans(IDS)), /Free during the beta/, "true while reports are not locked");
});

test("Dodo products are fetched once per product, cached, and a failure falls back without throwing", async () => {
  const env = { ...IDS, DODO_SEOFIXKIT_API_KEY: "key", DODO_SEOFIXKIT_ENVIRONMENT: "test" };
  const store = new Map();
  const cache = {
    match: async (url) => store.get(url)?.clone(),
    put: async (url, response) => void store.set(url, response)
  };
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    assert.equal(init.headers.authorization, "Bearer key");
    if (url.endsWith("/pdt_agency")) return new Response("{}", { status: 500 });
    return Response.json(url.endsWith("/pdt_fix") ? { ...oneTime(9900), name: "x" } : monthly(4900));
  };
  const first = await loadPublicPlans(env, { fetchImpl, cache, now: new Date("2026-12-01") });
  assert.deepEqual(
    first.plans.map((plan) => plan.price),
    ["Free", "$99", "$49", ""]
  );
  assert.deepEqual(calls.sort(), [
    "https://test.dodopayments.com/products/pdt_agency",
    "https://test.dodopayments.com/products/pdt_fix",
    "https://test.dodopayments.com/products/pdt_pro"
  ]);
  calls.length = 0;
  await loadPublicPlans(env, { fetchImpl, cache });
  assert.deepEqual(calls, ["https://test.dodopayments.com/products/pdt_agency"], "only the failed product is retried");
  const offline = await loadPublicPlans(env, {
    cache: undefined,
    fetchImpl: async () => {
      throw new Error("down");
    }
  });
  assert.equal(offline.plans[1].price, "$99", "the Fix Pack falls back to the scheduled price");
});
