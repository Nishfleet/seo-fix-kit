import assert from "node:assert/strict";
import test from "node:test";
import { teaserStakes } from "../src/lib/teaser-stakes.js";

test("the unlock pitch leads with the site's critical problems, then what is at stake", () => {
  const stakes = teaserStakes({
    report: { projectedScore: { from: 58, to: 81, fixes: 5 } },
    locked: {
      total: 23,
      critical: 3,
      pages: 14,
      clicksAtStake: 1240,
      areas: [
        { area: "Content", warning: 9, notice: 4 },
        { area: "Indexing", critical: 3, warning: 2 },
        { area: "Speed", notice: 5 }
      ]
    }
  });
  assert.deepEqual(stakes.lead, { count: 3, kind: "critical" });
  assert.deepEqual(stakes.score, { from: 58, to: 81, fixes: 5 });
  assert.equal(stakes.clicks, 1240);
  assert.equal(stakes.pages, 14);
  assert.deepEqual(stakes.topArea, { area: "Indexing", count: 5, critical: 3 });
});

test("without critical problems the pitch counts every problem and skips stakes it can't back", () => {
  const stakes = teaserStakes({
    report: { projectedScore: { from: 90, to: 90, fixes: 0 } },
    locked: { total: 4, critical: 0, areas: [{ area: "Content", notice: 4 }] }
  });
  assert.deepEqual(stakes.lead, { count: 4, kind: "problem" });
  assert.equal(stakes.score, null, "no score gain is claimed when fixing changes nothing");
  assert.equal(stakes.clicks, 0);
  assert.equal(stakes.topArea, null, "one area is not called the biggest");
});

test("an empty teaser yields no stakes", () => {
  const stakes = teaserStakes();
  assert.equal(stakes.total, 0);
  assert.equal(stakes.score, null);
  assert.equal(stakes.topArea, null);
});
