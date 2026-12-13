import assert from "node:assert/strict";
import test from "node:test";
import { proofCaseHtml } from "../worker/routes/pages.js";

const SPEED = {
  ready: true,
  views: 177,
  lcp: { p75: 1200, rating: "good" },
  inp: { p75: 90, rating: "good" },
  cls: { p75: 0.02, rating: "good" }
};

test("the case study names one before and after score", () => {
  const html = proofCaseHtml("https://seofixkit.com", SPEED);
  assert.match(html, /85 to 100 in two fixes/);
  assert.doesNotMatch(html, /\b94\b/);
});

test("our own speed section does not print how few visits it was measured on", () => {
  const html = proofCaseHtml("https://seofixkit.com", SPEED);
  assert.match(html, /75th percentile of real visits to seofixkit\.com/);
  assert.doesNotMatch(html, /177 visits/);
});
