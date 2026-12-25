import assert from "node:assert/strict";
import test from "node:test";
import { storeLegalFacts, storeMarkupFacts, storeMarkupFindings } from "../shared/store-markup.js";

const TITLE = "Furniture and shoes have no 3D model to show in Google";
const offers = {
  "@type": "Offer",
  price: "200",
  priceCurrency: "USD",
  shippingDetails: {},
  hasMerchantReturnPolicy: {}
};
const page = (path, name, html = "<p>Buy now</p>") => ({
  url: `https://shop.example${path}`,
  finalUrl: `https://shop.example${path}`,
  status: 200,
  rendered: { bodyText: "$200" },
  storeFacts: storeMarkupFacts([JSON.stringify({ "@type": "Product", name, offers })]),
  storeLegal: storeLegalFacts({ html, bodyText: "$200", lang: "en-US" })
});
const titles = (pages) => storeMarkupFindings({ pages }).map((item) => item.title);

test("a furniture or shoe store with no 3D model anywhere gets the notice", () => {
  assert.ok(
    titles([page("/sofa", "Velvet sofa"), page("/chair", "Oak chair"), page("/boots", "Chelsea boots")]).includes(TITLE)
  );
});

test("one model on the site, too few products, or other goods: no notice", () => {
  const withModel = page("/sofa", "Velvet sofa", '<model-viewer src="/m/sofa.glb"></model-viewer>');
  assert.equal(storeLegalFacts({ html: '<a href="/m/sofa.usdz">AR</a>', lang: "en" }).model3d, true);
  assert.ok(!titles([withModel, page("/chair", "Oak chair"), page("/boots", "Chelsea boots")]).includes(TITLE));
  assert.ok(!titles([page("/sofa", "Velvet sofa"), page("/chair", "Oak chair")]).includes(TITLE));
  assert.ok(!titles([page("/a", "Face cream"), page("/b", "Night serum"), page("/c", "Lip balm")]).includes(TITLE));
});
