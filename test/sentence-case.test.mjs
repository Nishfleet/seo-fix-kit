import assert from "node:assert/strict";
import test from "node:test";
import { WEBHOOK_EVENT_DETAILS } from "../shared/webhook-events.js";
import { sentenceCase } from "../src/lib/sentence-case.js";

test("sentence case keeps the first word, acronyms and product names", () => {
  assert.equal(sentenceCase("Audit Finished"), "Audit finished");
  assert.equal(sentenceCase("AI Visibility Dropped in an Area"), "AI visibility dropped in an area");
  assert.equal(sentenceCase("Low-Star Review"), "Low-star review");
  assert.equal(sentenceCase("Business Profile Status Changed"), "Business Profile status changed");
  assert.equal(sentenceCase(""), "");
});

test("every webhook event name reads in sentence case", () => {
  for (const [label] of Object.values(WEBHOOK_EVENT_DETAILS)) {
    const words = sentenceCase(label).split(" ").slice(1);
    for (const word of words) {
      if (["AI", "Business", "Profile"].includes(word)) continue;
      assert.match(word, /^[a-z0-9]/, `${label} -> ${sentenceCase(label)}`);
    }
  }
});
