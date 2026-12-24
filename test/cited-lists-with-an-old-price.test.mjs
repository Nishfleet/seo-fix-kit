import assert from "node:assert/strict";
import test from "node:test";
import { listPageMentions, priceAmounts } from "../shared/ai-visibility-depth.js";
import { aiVisibilityRecommendations } from "../shared/ai-visibility.js";

const LIST = `<html><body><h1>Best SEO audit tools</h1>
<h2>1. Rival</h2><p>Rival costs $99/mo and is good.</p>
<h2>2. Fixkit</h2><p>Fixkit starts at $29/mo for one site.</p>
<h2>3. Other</h2><p>Other is $15.</p></body></html>`;

test("price amounts are read the way pages write them", () => {
  assert.deepEqual(priceAmounts("From $49/mo, or €1,299 a year, plus £9.50"), [49, 1299, 9.5]);
  assert.deepEqual(priceAmounts("no prices here, 2026"), []);
});

test("a list that gives the brand a price its own facts don't list is flagged", () => {
  const competitors = [{ name: "Rival" }, { name: "Other" }];
  const stale = listPageMentions(LIST, ["Fixkit"], competitors, { currentPrices: [99, 249] });
  assert.deepEqual(stale.oldPrice, { stated: [29], current: [99, 249] });
  const fine = listPageMentions(LIST, ["Fixkit"], competitors, { currentPrices: [29] });
  assert.equal(fine.oldPrice, undefined);
  const unknown = listPageMentions(LIST, ["Fixkit"], competitors);
  assert.equal(unknown.oldPrice, undefined);
});

test("the plan asks for the old price to be fixed, with the list's link", () => {
  const summary = {
    answers: 4,
    mentionRate: 50,
    citationRate: 25,
    byProvider: {},
    prompts: [],
    topSources: [],
    listPages: [
      {
        url: "https://lists.example/best",
        title: "Best SEO audit tools",
        includesYou: true,
        oldPrice: { stated: [29], current: [99, 249] }
      }
    ]
  };
  const items = aiVisibilityRecommendations(summary, {
    brand: { name: "Fixkit", host: "fixkit.example", aliases: [] },
    competitors: []
  });
  const item = items.find((row) => row.kind === "list_price");
  assert.equal(item.url, "https://lists.example/best");
  assert.match(item.detail, /gives 29 next to Fixkit, but your own facts list 99, 249/);
});
