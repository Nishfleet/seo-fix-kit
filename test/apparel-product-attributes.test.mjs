import assert from "node:assert/strict";
import test from "node:test";
import { looksLikeApparel, storeMarkupFacts, storeMarkupFindings } from "../shared/store-markup.js";

const TITLE = "Clothing products leave out size, colour or who they're for";
const offers = {
  "@type": "Offer",
  price: "20",
  priceCurrency: "USD",
  shippingDetails: {},
  hasMerchantReturnPolicy: {}
};
const page = (path, nodes) => ({
  url: `https://shop.example${path}`,
  finalUrl: `https://shop.example${path}`,
  status: 200,
  rendered: { bodyText: "$20" },
  storeFacts: storeMarkupFacts(nodes.map((node) => JSON.stringify(node)))
});
const findingFor = (pages) => storeMarkupFindings({ pages }).find((item) => item.title === TITLE);

test("clothes and shoes are told apart from other products", () => {
  assert.equal(looksLikeApparel({ name: "Linen shirt" }), true);
  assert.equal(looksLikeApparel({ name: "Trail running shoes" }), true);
  assert.equal(looksLikeApparel({ name: "Oak table", category: "Apparel & Accessories > Clothing" }), true);
  assert.equal(looksLikeApparel({ name: "Oak table", category: "Furniture" }), false);
});

test("a clothing page without size, colour or audience is flagged with what's missing", () => {
  const found = findingFor([
    page("/linen-shirt", [{ "@type": "Product", name: "Linen shirt", color: "White", offers }]),
    page("/oak-table", [{ "@type": "Product", name: "Oak table", offers }])
  ]);
  assert.ok(found);
  assert.match(found.evidence, /size missing on 1 clothing page/);
  assert.match(found.evidence, /audience with suggestedGender missing on 1 clothing page/);
  assert.doesNotMatch(found.evidence, /color missing/);
  assert.doesNotMatch(found.evidence, /oak-table/);
});

test("a complete product, or a group that varies by size and colour, passes", () => {
  const audience = { "@type": "PeopleAudience", suggestedGender: "female", suggestedAge: { minValue: 13 } };
  assert.equal(
    findingFor([
      page("/dress", [{ "@type": "Product", name: "Wrap dress", color: "Red", size: "M", audience, offers }])
    ]),
    undefined
  );
  const group = {
    "@type": "ProductGroup",
    name: "Hoodie",
    productGroupID: "h1",
    variesBy: ["https://schema.org/size", "https://schema.org/color"],
    audience,
    hasVariant: [{ "@type": "Product", name: "Hoodie M red", audience, offers }]
  };
  assert.equal(findingFor([page("/hoodie", [group])]), undefined);
});
