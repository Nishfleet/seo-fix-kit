import assert from "node:assert/strict";
import test from "node:test";
import { PAID_SPOT_NOTE, placementCost } from "../shared/cited-source-value.js";

test("a paid placement ends with the editorial-mention note, priced or not", () => {
  const priced = placementCost({ domain: "blog.example", sellsPosts: ["sponsored-post page"], price: 150 });
  assert.equal(priced.tier, "paid");
  assert.ok(priced.basis.endsWith(PAID_SPOT_NOTE));
  const estimated = placementCost({ domain: "blog.example", sellsPosts: ["sponsored-post page"] });
  assert.equal(estimated.tier, "paid");
  assert.ok(estimated.basis.endsWith(PAID_SPOT_NOTE));
});

test("a source that sells no posts carries no paid-placement note", () => {
  const cost = placementCost({ domain: "reddit.com", platform: "reddit" });
  assert.notEqual(cost.tier, "paid");
  assert.ok(!String(cost.basis || "").includes(PAID_SPOT_NOTE));
});
