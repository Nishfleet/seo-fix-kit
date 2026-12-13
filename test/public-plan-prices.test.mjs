import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { OFFER_CATALOG, OFFER_KEYS, PLAN_LIST_PRICES, planListPriceLabel } from "../shared/offers.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { listPriceMinor } from "../worker/lib/attribution.js";
import { listedPriceLabel } from "../worker/routes/company-pages.js";
import { pricingHtml } from "../worker/routes/pages.js";
import { ORIGIN, renderPublic, renderSitemapPages, visibleText } from "./support/public-site.mjs";

const PLANS = [
  { key: OFFER_KEYS.MONITORING, name: "Pro" },
  { key: OFFER_KEYS.AGENCY_WORKSPACE, name: "Agency Workspace" }
];
const ENV = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};
const monthly = (key) => ({
  price: {
    type: "recurring_price",
    price: PLAN_LIST_PRICES[key].amountMinor,
    currency: PLAN_LIST_PRICES[key].currency,
    payment_frequency_interval: "Month"
  }
});

const pricingPageLabels = () => {
  const products = Object.fromEntries(PLANS.map(({ key }) => [key, monthly(key)]));
  const html = pricingHtml(ORIGIN, publicPlans(ENV, { products }));
  return Object.fromEntries(
    PLANS.map(({ key, name }) => {
      const card = (html.match(/<article class="plan[^"]*">[\s\S]*?<\/article>/g) || []).find((item) =>
        item.includes(`<h2>${name}</h2>`)
      );
      const plan = publicPlans(ENV, { products }).plans.find((item) => item.key === key);
      assert.ok(card?.includes(plan.price), `${name} card shows ${plan.price}`);
      return [key, listedPriceLabel({ price: plan.price, cadence: plan.cadence })];
    })
  );
};

test("the fallback list prices are the prices the pricing page shows for the live Dodo products", () => {
  const labels = pricingPageLabels();
  assert.deepEqual(labels, {
    [OFFER_KEYS.MONITORING]: "$49.99/mo",
    [OFFER_KEYS.AGENCY_WORKSPACE]: "$149.99/mo"
  });
  for (const { key } of PLANS) {
    assert.equal(planListPriceLabel(key), labels[key]);
    assert.equal(OFFER_CATALOG.find((offer) => offer.key === key).priceRange, labels[key]);
  }
  const plan = readFileSync(new URL("../docs/launch-plan.md", import.meta.url), "utf8");
  assert.match(
    plan,
    /Pro \$49\.99\/mo, Agency Workspace \$149\.99\/mo/,
    "the owner's launch plan names the same prices"
  );
});

test("revenue estimates fall back to the same list prices", () => {
  assert.equal(listPriceMinor({}, OFFER_KEYS.MONITORING), 4999);
  assert.equal(listPriceMinor({}, OFFER_KEYS.AGENCY_WORKSPACE), 14999);
});

const PRICE_MENTION = /(Pro|Agency Workspace)\b[^.$]{0,40}?(\$\d[\d,]*(?:\.\d{2})?)(\/mo| a month| per month)/g;

test("every public page that names a plan price names the pricing page's price, with Dodo unreachable", async () => {
  const labels = pricingPageLabels();
  const allowed = { Pro: labels[OFFER_KEYS.MONITORING], "Agency Workspace": labels[OFFER_KEYS.AGENCY_WORKSPACE] };
  const pages = await renderSitemapPages(ENV);
  const seen = [];
  for (const [path, page] of pages) {
    for (const [, plan, amount] of visibleText(page.html).matchAll(PRICE_MENTION)) {
      seen.push(path);
      assert.equal(`${amount}/mo`, allowed[plan], `${path} prices ${plan} at ${amount}`);
    }
  }
  assert.ok(seen.includes("/agencies") && seen.includes("/press"), seen.join(", "));
});

test("the agencies and press pages show Dodo's price when Dodo answers", async () => {
  const original = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    if (url.endsWith("/products/pdt_pro")) return Response.json(monthly(OFFER_KEYS.MONITORING));
    if (url.endsWith("/products/pdt_agency")) return Response.json(monthly(OFFER_KEYS.AGENCY_WORKSPACE));
    return new Response("", { status: 404 });
  };
  try {
    const env = { ...ENV, DODO_SEOFIXKIT_API_KEY: "key", DODO_SEOFIXKIT_ENVIRONMENT: "test" };
    const press = visibleText((await renderPublic("/press", env)).html);
    assert.match(press, /Pro at \$49\.99\/mo and Agency Workspace at \$149\.99\/mo/);
    assert.match(visibleText((await renderPublic("/agencies", env)).html), /Agency Workspace is \$149\.99\/mo/);
    assert.ok(
      asked.some((url) => url.endsWith("/products/pdt_agency")),
      "the price came from Dodo"
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("no public page or agent file names Repair Sprint, which the pricing page doesn't sell", async () => {
  const pages = await renderSitemapPages(ENV);
  for (const path of ["/llms.txt", "/llms-full.txt"]) pages.set(path, await renderPublic(path, ENV));
  for (const [path, page] of pages) assert.doesNotMatch(page.html, /Repair Sprint/, path);
});
