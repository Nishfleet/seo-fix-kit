import assert from "node:assert/strict";
import test from "node:test";
import { storeLegalFacts, storeMarkupFacts, storeMarkupFindings } from "../shared/store-markup.js";
import { articleFor, lowerFirst } from "../shared/acquisition-pages.js";
import { INTEGRATIONS } from "../shared/integrations-catalog.js";
import { TRACKERS } from "../shared/trackers.js";
import { pricingRow } from "../worker/routes/agent-desk.js";

const page = (path, extra) => ({
  url: `https://site.example${path}`,
  finalUrl: `https://site.example${path}`,
  isHtml: true,
  rendered: { bodyText: "", title: "Site" },
  ...extra
});
const lamp = (price = "40") =>
  storeMarkupFacts([
    JSON.stringify({
      "@type": "Product",
      name: "Lamp",
      offers: { "@type": "Offer", price, priceCurrency: "EUR", availability: "https://schema.org/InStock" }
    })
  ]);

test("a review site mention in a footer is not a review widget, and non-stores get no review rule", () => {
  const footer = storeLegalFacts({
    html: '<footer><a href="https://www.trustpilot.com/review/site.example">See our reviews on Trustpilot</a></footer>',
    bodyText: "See our reviews on Trustpilot",
    lang: "en"
  });
  assert.equal(footer?.reviewWidgets, undefined);
  const widget = storeLegalFacts({
    html: '<script src="https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js"></script>',
    lang: "en"
  });
  assert.deepEqual(widget.reviewWidgets, ["Trustpilot"]);
  const saas = storeMarkupFindings({
    pages: [page("/", { storeLegal: widget }), page("/download", { storeLegal: { lang: "en", epubLinks: 1 } })],
    priceHistory: [],
    now: Date.now()
  }).map((item) => item.title);
  assert.ok(!saas.includes("Reviews don't say how they are verified"));
  assert.ok(!saas.includes("E-book has no accessibility information"));
  const shop = storeMarkupFindings({
    pages: [page("/lamp", { storeFacts: lamp(), storeLegal: widget })],
    priceHistory: [],
    now: Date.now()
  }).map((item) => item.title);
  assert.ok(shop.includes("Reviews don't say how they are verified"));
});

test("the was price is the struck price nearest the product, not a related item's", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  const legal = storeLegalFacts({
    html: "<p><s>€50,00</s> €40,00</p><aside><s>€199,00</s> €149,00</aside>",
    bodyText: "€50,00 €40,00 Lowest price in the last 30 days: €45,00",
    lang: "de-DE"
  });
  const findings = storeMarkupFindings({
    pages: [page("/lamp", { storeFacts: lamp(), storeLegal: legal })],
    priceHistory: [{ url: "https://site.example/lamp", price: 45, at: "2026-11-20T00:00:00Z" }],
    now
  });
  const inflated = findings.find((item) => item.title === "Struck-through prices are higher than your recent prices");
  assert.match(inflated.evidence, /was EUR 50 shown, EUR 45 seen in the last 30 days/);
});

test("generated headings keep names and acronyms intact", () => {
  assert.equal(lowerFirst("Open Graph generator"), "Open Graph generator");
  assert.equal(lowerFirst("H1 heading"), "H1 heading");
  assert.equal(lowerFirst("Missing title"), "missing title");
  assert.equal(articleFor("SE Ranking"), "an");
  assert.equal(articleFor("URL"), "a");
  assert.equal(articleFor("Ahrefs"), "an");
  assert.equal(articleFor("Semrush"), "a");
});

test("every task tracker we can push to is listed as a live integration", () => {
  const live = new Set(INTEGRATIONS.filter((item) => item.status === "live").map((item) => item.slug));
  for (const provider of Object.keys(TRACKERS)) {
    assert.ok(live.has(provider), `${provider} is missing from the integrations catalogue`);
  }
});

test("our own agent desk quotes real plan prices and the early-bird deal", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const row = await pricingRow(
    { SEOFIXKIT_LAUNCH_DATE: today, DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "prod_fix" },
    "https://seofixkit.com",
    { cache: null }
  );
  assert.match(row.text, /early-bird price until .+, then \$\d+ \(save \d+%\)/);
});
