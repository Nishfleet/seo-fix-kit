import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBuyerPrompts, topicInSentence } from "../shared/ai-visibility.js";

test("a topic keeps a brand's casing and only sentence-case topics drop the capital", () => {
  assert.equal(topicInSentence("Fernway Supply 1"), "Fernway Supply 1");
  assert.equal(topicInSentence("Durable widgets for small workshops"), "durable widgets for small workshops");
  assert.equal(topicInSentence("SEO tools for agencies"), "SEO tools for agencies");
  assert.equal(topicInSentence("iPhone cases"), "iPhone cases");
  assert.equal(topicInSentence("Widgets"), "widgets");
});

test("questions built from page titles keep a brand name as the site wrote it", () => {
  const prompts = buildBuyerPrompts({
    brand: { name: "Orbit Bikes", host: "orbitbikes.example" },
    report: {
      pageSummaries: [{ title: "Fernway Supply racks | Shop" }, { title: "Gravel bikes for long rides | Shop" }]
    }
  }).map((prompt) => prompt.text);
  assert.ok(prompts.includes("Who makes the best Fernway Supply racks?"));
  assert.ok(prompts.includes("Which companies offer gravel bikes for long rides?"));
  assert.ok(!prompts.some((text) => text.includes("fernway Supply")));
});

test("a focus topic keeps every suggested question on that one topic", () => {
  const report = {
    keywordRankAudit: {
      rows: [
        { query: "best standing desk for small rooms", impressions: 900 },
        { query: "office chair lumbar support", impressions: 800 },
        { query: "standing desks under 300", impressions: 500 }
      ]
    },
    pageSummaries: [{ title: "Standing desks for home offices | Orbit" }, { title: "Ergonomic office chairs | Orbit" }]
  };
  const brand = { name: "Orbit", host: "orbit.example" };
  const focused = buildBuyerPrompts({ brand, report, focus: "Standing desks", competitors: [{ name: "Rival" }] });
  const texts = focused.map((prompt) => prompt.text);
  assert.equal(focused[0].source, "focus");
  assert.ok(texts.includes("Who makes the best standing desks?"));
  assert.ok(texts.some((text) => /standing desk for small rooms/.test(text)));
  assert.ok(texts.some((text) => /standing desks for home offices/i.test(text)));
  assert.ok(!texts.some((text) => /chair/i.test(text)), "questions off the topic are left out");

  const whole = buildBuyerPrompts({ brand, report }).map((prompt) => prompt.text);
  assert.ok(
    whole.some((text) => /chair/i.test(text)),
    "without a focus the whole site is covered"
  );
});
