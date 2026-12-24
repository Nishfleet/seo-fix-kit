import assert from "node:assert/strict";
import test from "node:test";
import { brandNameRisk } from "../shared/brand-name-risk.js";
import { brandFromHost } from "../shared/ai-visibility.js";

test("a brand named after an everyday word or a short token is warned about", () => {
  for (const host of ["seo.com", "best-shoes.com", "the-coffee-shop.co.uk"])
    assert.match(brandNameRisk({ name: brandFromHost(host), aliases: [] }), /everyday word/, host);
  assert.match(brandNameRisk({ name: brandFromHost("abc.io"), aliases: [] }), /is short enough to stand for other/);
  assert.doesNotMatch(brandNameRisk({ name: brandFromHost("abc.io"), aliases: [] }), /everyday word/);
});

test("a made-up or distinctive brand name gets no warning", () => {
  for (const name of ["Orbitbikes", "Trailco", "Lumen Clinic Partners", "Acme Widgets Ltd", "Zalando"])
    assert.equal(brandNameRisk({ name, aliases: [] }), "", name);
  assert.equal(brandNameRisk({ name: "", aliases: [] }), "");
  assert.equal(brandNameRisk(null), "");
});

test("the warning asks for other names until some are added, then says the brand name still counts most", () => {
  const bare = brandNameRisk({ name: "Seo", aliases: [] });
  const named = brandNameRisk({ name: "Seo", aliases: ["Seo.com", " "] });
  assert.match(bare, /add the other names/);
  assert.match(named, /Your other names help/);
});
