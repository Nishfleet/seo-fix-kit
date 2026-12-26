import assert from "node:assert/strict";
import test from "node:test";
import { proposalHtml } from "../shared/agency-kit.js";
import { defaultBranding } from "../shared/white-label-report.js";

const proposal = { title: "Repair plan", clientName: "Orbit Bikes", priceCents: 100000, items: [] };
const origin = "https://app.example";

test("a proposal with no branding of its own draws the app's green tile in the new look", () => {
  const html = proposalHtml({ proposal, origin, branding: defaultBranding() });
  assert.match(html, /<span class="brand-logo" data-stock>/);
  assert.match(html, /<img class="nl-only" src="https:\/\/app\.example\/brand\/app-icon\.svg"/);
  assert.match(html, /:has\(\.brand-logo\[data-stock\]\)[^}]*--brand: #0f7a56/);
});

test("an agency's own logo or colour keeps its branding on a proposal", () => {
  for (const branding of [
    { brandColor: "#5b3cc4" },
    { logoUrl: "https://cdn.example/brand/mark.svg" },
    { logoUrl: "/brand/mark.svg", brandColor: "#c23a2f" },
    { logoUrl: "" }
  ]) {
    const html = proposalHtml({ proposal, origin, branding: { agencyName: "North Studio", ...branding } });
    assert.doesNotMatch(html, /<span class="brand-logo" data-stock>/, JSON.stringify(branding));
    assert.doesNotMatch(html, /app-icon\.svg/, JSON.stringify(branding));
  }
});
