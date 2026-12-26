import assert from "node:assert/strict";
import test from "node:test";
import { buildGrowthPlaybook } from "../shared/playbook-files.js";

const report = {
  url: "https://plumber.example/",
  scannedAt: "2026-12-26T00:00:00Z",
  pages: [
    { url: "https://plumber.example/", static: { title: "Plumbers", h1s: ["Plumbers"], bodyText: "We fix drains." } }
  ],
  serviceCity: {
    status: "ready",
    missing: [
      {
        service: "Drain cleaning",
        city: "Leeds",
        questions: ["How much does it cost in Leeds?", "How long does it take?"]
      }
    ],
    pages: [
      {
        url: "https://plumber.example/boilers-york",
        service: "Boiler repair",
        city: "York",
        gaps: ["no review from a customer in York"]
      },
      { url: "https://plumber.example/boilers-hull", service: "Boiler repair", city: "Hull", gaps: ["no price range"] }
    ]
  }
};

test("the town page brief lists missing pairs, asks for a true local fact and flags pages with no local proof", () => {
  const text = JSON.stringify(buildGrowthPlaybook(report));
  assert.match(text, /Town pages that each say something true/);
  assert.match(text, /Drain cleaning in Leeds/);
  assert.match(text, /boilers-york/);
  assert.doesNotMatch(text, /boilers-hull/);
  assert.match(text, /don't publish a page for it/);
});

test("a report with no service-town data gets no town page brief", () => {
  assert.doesNotMatch(JSON.stringify(buildGrowthPlaybook({ ...report, serviceCity: null })), /say something true/);
});
