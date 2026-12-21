import assert from "node:assert/strict";
import test from "node:test";
import {
  MANAGED_PRODUCTS,
  ensureDodoProducts,
  resetDodoProductCache,
  withDodoProducts
} from "../worker/lib/dodo-products.js";
import { createTestD1 } from "./support/d1.mjs";

const live = { DODO_SEOFIXKIT_API_KEY: "k", DODO_SEOFIXKIT_ENVIRONMENT: "live", DODO_SEOFIXKIT_BRAND_ID: "brnd_1" };

function dodo(existing = []) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
    if (init.method === "POST") return Response.json({ product_id: `pdt_new${calls.length}` });
    return Response.json({ items: existing });
  };
  return { calls, fetchImpl };
}

test("yearly plans and the rank add-on are found or created once, stored in D1 and read before the env vars", async () => {
  resetDodoProductCache();
  const db = createTestD1();
  const env = { ...live, WAITLIST_DB: db, DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID: "pdt_env_rank" };
  const { calls, fetchImpl } = dodo([
    { product_id: "pdt_other_brand", name: "SEO Fix Kit Pro (yearly)", is_recurring: true, brand_id: "brnd_2" },
    { product_id: "pdt_old_pro_year", name: "SEO Fix Kit Pro (yearly)", is_recurring: true, brand_id: "brnd_1" }
  ]);
  const first = await ensureDodoProducts(env, { fetchImpl });
  assert.deepEqual(first, {
    created: ["DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID"],
    found: ["DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID"]
  });
  const post = calls.find((call) => call.method === "POST");
  assert.match(post.url, /^https:\/\/live\.dodopayments\.com\/products$/);
  assert.equal(post.body.price.price, 249_000);
  assert.equal(post.body.price.payment_frequency_interval, "Year");
  assert.equal(post.body.tax_category, "saas");
  assert.equal(post.body.brand_id, "brnd_1", "made under the SEO Fix Kit brand");

  const again = await ensureDodoProducts(env, { fetchImpl });
  assert.deepEqual(again, { created: [], found: [] }, "a second run calls nothing");
  assert.equal(calls.length, 2);

  const merged = await withDodoProducts(env);
  assert.equal(merged.DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID, "pdt_old_pro_year");
  assert.equal(merged.DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID, "pdt_new2");
  assert.equal(merged.DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID, "pdt_env_rank", "an env id is left alone");
  assert.equal(merged.WAITLIST_DB, db);
});

test("nothing is created without a Dodo key, and prices match the published plans", async () => {
  resetDodoProductCache();
  const { calls, fetchImpl } = dodo();
  assert.deepEqual(await ensureDodoProducts({ WAITLIST_DB: createTestD1() }, { fetchImpl }), {
    created: [],
    found: []
  });
  assert.equal(calls.length, 0);
  assert.deepEqual(
    MANAGED_PRODUCTS.map((product) => [product.cents, product.interval]),
    [
      [99_000, "Year"],
      [249_000, "Year"],
      [1_500, "Month"]
    ]
  );
});
