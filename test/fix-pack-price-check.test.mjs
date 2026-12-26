import assert from "node:assert/strict";
import test from "node:test";
import { fixPackPriceAlerts } from "../worker/routes/admin.js";
import { advertisedEarlyBird, fixPackPriceCheck } from "../worker/lib/plan-pricing.js";

const LAUNCH = "2026-12-14";
const DURING = new Date("2026-12-23T12:00:00Z");
const LAST_DAYS = new Date("2027-01-11T12:00:00Z");
const AFTER = new Date("2027-01-14T12:00:00Z");

const env = {
  SEOFIXKIT_LAUNCH_DATE: LAUNCH,
  DODO_SEOFIXKIT_API_KEY: "dodo-test-key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix_pack"
};

const dodoPrice = (dollars) => async () =>
  Response.json({ price: { type: "one_time_price", price: dollars * 100, currency: "USD" } });
const dodoDown = async () => new Response("down", { status: 503 });

test("the Fix Pack price check agrees when Dodo charges what the site advertises that day", async () => {
  assert.equal((await fixPackPriceCheck(env, { now: DURING, fetchImpl: dodoPrice(99), cache: null })).status, "ok");
  assert.equal((await fixPackPriceCheck(env, { now: AFTER, fetchImpl: dodoPrice(299), cache: null })).status, "ok");
});

test("the Fix Pack price check flags Dodo charging a different price from the advertised one", async () => {
  const early = await fixPackPriceCheck(env, { now: DURING, fetchImpl: dodoPrice(299), cache: null });
  assert.equal(early.status, "mismatch");
  const late = await fixPackPriceCheck(env, { now: AFTER, fetchImpl: dodoPrice(99), cache: null });
  assert.equal(late.status, "mismatch");
  assert.deepEqual([late.listed.price, late.scheduled.price], ["$99", "$299"]);
});

test("the Fix Pack price check stays quiet when it can't know the price", async () => {
  assert.equal((await fixPackPriceCheck(env, { now: DURING, fetchImpl: dodoDown, cache: null })).status, "unknown");
  const unset = { ...env, SEOFIXKIT_LAUNCH_DATE: "" };
  assert.equal((await fixPackPriceCheck(unset, { now: DURING, fetchImpl: dodoPrice(299) })).status, "not_configured");
  assert.deepEqual(await fixPackPriceAlerts(env, { now: DURING, fetchImpl: dodoDown, cache: null }), []);
});

test("the ops alerts name a price mismatch, and remind the founder in the early-bird's last three days", async () => {
  const mismatch = await fixPackPriceAlerts(env, { now: AFTER, fetchImpl: dodoPrice(99), cache: null });
  assert.deepEqual(
    mismatch.map((alert) => alert.key),
    ["fix-pack-price"]
  );
  assert.match(mismatch[0].line, /Dodo charges \$99 for a Fix Pack, but the site advertises \$299 today/);

  assert.deepEqual(await fixPackPriceAlerts(env, { now: DURING, fetchImpl: dodoPrice(99), cache: null }), []);
  const ending = await fixPackPriceAlerts(env, { now: LAST_DAYS, fetchImpl: dodoPrice(99), cache: null });
  assert.deepEqual(
    ending.map((alert) => alert.key),
    ["early-bird-ending"]
  );
  assert.match(ending[0].line, /On 2027-01-13 \(UTC\), change the Fix Pack price in Dodo to \$299/);
});

test("reports show the early-bird badge only while Dodo still charges the early-bird price", async () => {
  const shown = await advertisedEarlyBird(env, { now: DURING, fetchImpl: dodoPrice(99), cache: null });
  assert.equal(shown?.price, "$99");
  assert.equal(await advertisedEarlyBird(env, { now: DURING, fetchImpl: dodoPrice(299), cache: null }), null);
  assert.equal(await advertisedEarlyBird(env, { now: AFTER, fetchImpl: dodoPrice(99), cache: null }), null);
});

const dodoProductAndCheckout = (productDollars, checkoutMinor) => async (url) =>
  String(url).endsWith("/checkouts/preview")
    ? Response.json({ currency: "USD", current_breakup: { subtotal: checkoutMinor, total_amount: checkoutMinor } })
    : Response.json({ price: { type: "one_time_price", price: productDollars * 100, currency: "USD" } });

test("the ops alerts flag a US checkout that charges more than the advertised price even when the product price matches", async () => {
  const alerts = await fixPackPriceAlerts(env, {
    now: DURING,
    fetchImpl: dodoProductAndCheckout(99, 9999),
    cache: null
  });
  assert.deepEqual(
    alerts.map((alert) => alert.key),
    ["fix-pack-checkout-price"]
  );
  assert.match(alerts[0].line, /\$99\.99/);
  assert.match(alerts[0].line, /\$99 today/);
});

test("the ops alerts stay quiet when a US checkout comes to the advertised price", async () => {
  assert.deepEqual(
    await fixPackPriceAlerts(env, { now: DURING, fetchImpl: dodoProductAndCheckout(99, 9900), cache: null }),
    []
  );
});

test("the ops alerts check the checkout total even when the product price can't be read", async () => {
  const productDown = async (url) =>
    String(url).endsWith("/checkouts/preview")
      ? Response.json({ currency: "USD", current_breakup: { total_amount: 9999 } })
      : new Response("down", { status: 503 });
  const alerts = await fixPackPriceAlerts(env, { now: DURING, fetchImpl: productDown, cache: null });
  assert.deepEqual(
    alerts.map((alert) => alert.key),
    ["fix-pack-checkout-price"]
  );
});
