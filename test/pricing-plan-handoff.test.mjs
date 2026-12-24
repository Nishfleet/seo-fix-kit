import assert from "node:assert/strict";
import test from "node:test";
import { pricingHtml } from "../worker/routes/pages.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { chosenPlan } from "../shared/public-check/check-handoff.js";

const ORIGIN = "https://seofixkit.com";
const ENV = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID: "pdt_pro_year",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID: "pdt_agency_year"
};

const price = (amount, interval) => ({
  price: {
    type: "recurring_price",
    price: amount,
    currency: "USD",
    payment_frequency_interval: interval,
    payment_frequency_count: 1
  }
});

const PRODUCTS = {
  proof_monitoring: price(2900, "Month"),
  "proof_monitoring:year": price(29000, "Year"),
  agency_workspace: price(9900, "Month"),
  "agency_workspace:year": price(99000, "Year")
};

function card(html, name) {
  const cards = html.match(/<article class="plan[^"]*">[\s\S]*?<\/article>/g) || [];
  return cards.find((item) => item.includes(`<h2>${name}</h2>`)) || "";
}

const links = (html) =>
  [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, text]) => ({
    href: href.replaceAll("&amp;", "&"),
    text
  }));

test("each plan button on the pricing page opens billing with that plan and monthly billing chosen", () => {
  const html = pricingHtml(ORIGIN, publicPlans(ENV, { products: PRODUCTS }));
  const pro = links(card(html, "Pro")).find((link) => /Choose Pro|free trial/.test(link.text));
  const agency = links(card(html, "Agency Workspace")).find((link) => link.text === "Choose Agency Workspace");
  assert.equal(pro.href, `${ORIGIN}/beta/billing?plan=proof_monitoring&interval=month`);
  assert.equal(agency.href, `${ORIGIN}/beta/billing?plan=agency_workspace&interval=month`);
  assert.deepEqual(chosenPlan(new URL(agency.href).search), { plan: "agency_workspace", interval: "month" });
});

test("the yearly price line on the pricing page opens billing with yearly billing chosen, in the same words", () => {
  const html = pricingHtml(ORIGIN, publicPlans(ENV, { products: PRODUCTS }));
  const yearly = links(card(html, "Agency Workspace")).find((link) => link.text.startsWith("Or "));
  assert.equal(yearly.href, `${ORIGIN}/beta/billing?plan=agency_workspace&interval=year`);
  assert.match(
    card(html, "Agency Workspace"),
    /<p class="plan-annual"><a [^>]+>Or \$990 a year \(\$82\.50 a month\), 17% less than monthly\.<\/a><\/p>/
  );
  const proYearly = links(card(html, "Pro")).find((link) => link.text.startsWith("Or "));
  assert.equal(proYearly.href, `${ORIGIN}/beta/billing?plan=proof_monitoring&interval=year`);
  assert.equal(links(card(html, "Fix Pack")).filter((link) => /interval=/.test(link.href)).length, 0);
});

test("the billing page reads only a known plan and interval from its address", () => {
  assert.deepEqual(chosenPlan("?plan=proof_monitoring&interval=year"), { plan: "proof_monitoring", interval: "year" });
  assert.deepEqual(chosenPlan("?plan=agency_workspace"), { plan: "agency_workspace", interval: "month" });
  assert.equal(chosenPlan("?plan=fix_pack&interval=year"), null);
  assert.equal(chosenPlan("?checkout=return"), null);
  assert.equal(chosenPlan(""), null);
});
