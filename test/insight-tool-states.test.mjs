import assert from "node:assert/strict";
import { test } from "node:test";
import { insightToolState } from "../src/pages/report/insight-tool-states.js";

test("an Insights tool that needs Search Console says so in a warning tone and never reads as ready", () => {
  const inventory = insightToolState("content-inventory", false, {}, { inventory: { available: true, rows: [] } });
  assert.deepEqual(inventory, { text: "Connect Search Console", tone: "warning" });
  const proof = insightToolState("proof", false, {}, { proof: { connected: false, impact: [] } });
  assert.deepEqual(proof, { text: "Connect Search Console", tone: "warning" });
  const consent = insightToolState("consent-gap", false, { consentGap: { status: "needs-google" } }, {});
  assert.equal(consent.tone, "warning");
});

test("an Insights tool that holds something says what, in the good tone", () => {
  const graded = insightToolState("content-inventory", false, {}, { inventory: { rows: [{}, {}, {}] } });
  assert.deepEqual(graded, { text: "3 pages graded", tone: "good" });
  const measured = insightToolState("proof", false, {}, { proof: { connected: true, impact: [{}] } });
  assert.deepEqual(measured, { text: "1 fix measured", tone: "good" });
  const scored = insightToolState("content-score", true, {}, { contentScore: { scores: [{}, {}] } });
  assert.deepEqual(scored, { text: "2 pages scored", tone: "good" });
});

test("an Insights tool to set up with nothing more to say waits, in the neutral tone, rather than reading as set up", () => {
  assert.deepEqual(insightToolState("migration", true, {}, {}), { text: "Not set up", tone: "neutral" });
  assert.deepEqual(insightToolState("content-policy", true, {}, { rules: "" }), {
    text: "No rules yet",
    tone: "neutral"
  });
  assert.deepEqual(insightToolState("proof", false, {}, { proof: { locked: true } }), {
    text: "No fixes measured yet",
    tone: "neutral"
  });
});
