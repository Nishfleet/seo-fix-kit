import assert from "node:assert/strict";
import test from "node:test";
import { pricingHtml } from "../worker/routes/pages.js";
import { loadPublicPlans, pricesUpdatedOn, publicPlans } from "../worker/lib/plan-pricing.js";

const ORIGIN = "https://seofixkit.com";
const ENV = {
  DODO_SEOFIXKIT_API_KEY: "key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};
const UPDATED = { pdt_fix: "2026-11-02T10:00:00Z", pdt_pro: "2026-12-13T09:30:00Z", pdt_agency: "not a date" };

test("the newest Dodo edit date of the shown plans is the pricing page's 'last updated' day", () => {
  assert.equal(
    pricesUpdatedOn({ a: { updatedAt: UPDATED.pdt_fix }, b: { updatedAt: UPDATED.pdt_pro }, c: {} }),
    "2026-12-13"
  );
  assert.equal(pricesUpdatedOn({ a: { updatedAt: "not a date" }, b: null }), "");
});

test("the pricing page says when plans were last updated, in both looks, from what Dodo returns", async () => {
  const fetchImpl = async (url) => {
    const id = String(url).split("/").pop();
    return Response.json({ price: { price: 9900, currency: "USD", type: "one_time_price" }, updated_at: UPDATED[id] });
  };
  const pricing = await loadPublicPlans(ENV, { fetchImpl, cache: null });
  assert.equal(pricing.pricesUpdatedOn, "2026-12-13");
  for (const newLook of [false, true])
    assert.match(pricingHtml(ORIGIN, pricing, [], { newLook }), /Plans last updated on 13 December 2026\./);
});

test("with no date from Dodo the page claims none", () => {
  const html = pricingHtml(ORIGIN, publicPlans(ENV));
  assert.doesNotMatch(html, /last updated/);
});
