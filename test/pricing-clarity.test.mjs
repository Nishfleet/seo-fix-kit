import assert from "node:assert/strict";
import test from "node:test";
import { pricingHtml } from "../worker/routes/pages.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";

const ORIGIN = "https://seofixkit.com";
const ENV = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};

function card(html, name) {
  const cards = html.match(/<article class="plan[^"]*">[\s\S]*?<\/article>/g) || [];
  return cards.find((item) => item.includes(`<h2>${name}</h2>`)) || "";
}

test("Pro is the recommended plan and the free audit is where you start", () => {
  const pricing = publicPlans(ENV);
  const html = pricingHtml(ORIGIN, pricing);
  const pro = card(html, "Pro");
  const free = card(html, "Free audit");
  assert.match(pro, /class="plan featured"/);
  assert.match(pro, /<p class="plan-badge">Recommended<\/p>/);
  assert.match(pro, /btn btn-primary/);
  assert.match(free, /<p class="plan-badge">Start here<\/p>/);
  assert.doesNotMatch(free, /class="plan featured"/);
  assert.equal(pricing.plans.filter((plan) => plan.featured).length, 1);
});

test("the Fix Pack reads as one payment with no subscription, and a line helps people choose", () => {
  const html = pricingHtml(ORIGIN, publicPlans(ENV));
  assert.match(card(html, "Fix Pack"), /One payment, no subscription/);
  assert.match(html, /Fixing one site once\? A Fix Pack unlocks that report for good/);
});

test("the plan table no longer contradicts itself", () => {
  const html = pricingHtml(ORIGIN, publicPlans(ENV));
  assert.doesNotMatch(html, /Client sites/);
  assert.match(html, /Sites you can add/);
  assert.doesNotMatch(html, /Guided repair pass and a rerun/);
  assert.match(html, /Pages per standard audit/);
  assert.match(html, /Score trend for each site over 12 months, even after full reports expire/);
  assert.doesNotMatch(html, /before 5 December 2026/);
});
