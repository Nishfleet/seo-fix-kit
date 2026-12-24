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
