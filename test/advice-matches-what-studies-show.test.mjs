import assert from "node:assert/strict";
import test from "node:test";
import { placementCost } from "../shared/cited-source-value.js";

test("a paid placement says labelled sponsored posts seldom get named first", () => {
  const cost = placementCost({ domain: "blog.example", sellsPosts: ["sponsored-post page"], price: 150 });
  assert.equal(cost.tier, "paid");
  assert.match(cost.basis, /price stated on their page\. A post labelled as sponsored is seldom the brand/);
});
