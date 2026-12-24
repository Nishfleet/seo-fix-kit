import assert from "node:assert/strict";
import test from "node:test";
import { priceNumber, shownPrices, storeMarkupFacts, storeMarkupFindings } from "../shared/store-markup.js";

const TITLE = "Product markup price doesn't match the price shown";
const product = (price, currency = "USD", offers = null) =>
  storeMarkupFacts([
    JSON.stringify({
      "@type": "Product",
      name: "Oak table",
      offers: offers || {
        "@type": "Offer",
        price,
        priceCurrency: currency,
        availability: "https://schema.org/InStock",
        shippingDetails: {},
        hasMerchantReturnPolicy: {}
      }
    })
  ]);
const page = (path, bodyText, storeFacts) => ({
  url: `https://shop.example${path}`,
  finalUrl: `https://shop.example${path}`,
  status: 200,
  rendered: { bodyText },
  storeFacts
});
const titles = (pages) => storeMarkupFindings({ pages }).map((item) => item.title);

test("prices are read the way each locale writes them", () => {
  assert.equal(priceNumber("1,299.00"), 1299);
  assert.equal(priceNumber("1.299,00"), 1299);
  assert.equal(priceNumber("12,99"), 12.99);
  assert.equal(priceNumber("29"), 29);
  assert.deepEqual(shownPrices("Was $1,299.00 now $999 · 4 in stock", "USD"), [1299, 999]);
  assert.deepEqual(shownPrices("Preis 49,90 € inkl. MwSt.", "EUR"), [49.9]);
  assert.deepEqual(shownPrices("£12 delivery", "EUR"), []);
});

test("a product page whose markup price isn't on the page is flagged, with both prices", () => {
  const findings = storeMarkupFindings({
    pages: [page("/oak-table", "Oak table. Now $79.00, or $26.33 a month", product("99.00"))]
  });
  const found = findings.find((item) => item.title === TITLE);
  assert.ok(found);
  assert.match(found.evidence, /markup USD 99, page shows 79 and 26\.33/);
});

test("matching prices, a price in a sale range, variants and pages without a shown price are left alone", () => {
  assert.ok(!titles([page("/a", "Oak table $99.00", product("99.00"))]).includes(TITLE));
  assert.ok(!titles([page("/b", "Tisch 1.299,00 €", product("1299", "EUR"))]).includes(TITLE));
  assert.ok(!titles([page("/c", "Oak table, add to cart", product("99.00"))]).includes(TITLE));
  const range = { "@type": "AggregateOffer", lowPrice: "50", highPrice: "90", priceCurrency: "USD", offerCount: 3 };
  assert.ok(!titles([page("/d", "From $60", product("", "USD", range))]).includes(TITLE));
  assert.ok(titles([page("/e", "Oak table $89.00", product("99.00"))]).includes(TITLE));
});
