import test from "node:test";
import assert from "node:assert/strict";
import { storeMarkupFindings, smallProductImages } from "../shared/store-markup.js";
import { imageProbeTargets } from "../shared/vertical-rules.js";

test("product images under 500 x 500 are flagged for Google Shopping, and only on stores", () => {
  const page = {
    url: "https://shop.example/p/mug",
    storeFacts: {
      products: [{ name: "Mug", image: "/img/mug.jpg", hasOffer: true }],
      groups: [],
      org: {}
    }
  };
  const targets = imageProbeTargets([page]);
  assert.deepEqual(
    targets.map((target) => [target.url, target.kind]),
    [["https://shop.example/img/mug.jpg", "product"]]
  );
  const probes = [{ ...targets[0], ok: true, meta: { width: 400, height: 400 } }];
  assert.equal(smallProductImages(probes).length, 1);
  assert.equal(smallProductImages([{ ...probes[0], meta: { width: 1500, height: 1500 } }]).length, 0);
  const before = storeMarkupFindings({ pages: [page], imageProbes: probes, now: Date.UTC(2026, 11, 5) });
  const flagged = before.find((item) => /500 x 500/.test(item.title));
  assert.equal(flagged.severity, "notice");
  assert.match(flagged.evidence, /400 x 400/);
  const after = storeMarkupFindings({ pages: [page], imageProbes: probes, now: Date.UTC(2027, 1, 1) });
  assert.equal(after.find((item) => /500 x 500/.test(item.title)).severity, "warning");
  const notStore = { ...page, storeFacts: { ...page.storeFacts, products: [{ name: "Mug", image: "/x.jpg" }] } };
  assert.ok(
    !storeMarkupFindings({ pages: [notStore], imageProbes: probes }).some((item) => /500 x 500/.test(item.title))
  );
});
