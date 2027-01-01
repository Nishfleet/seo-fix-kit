import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWidgetLeadEmail } from "../worker/routes/audit-widget.js";
import { scoreCardHtml, scorePageHtml } from "../worker/routes/badges.js";

const ORIGIN = "https://seofixkit.com";
const points = [
  { score: 80, total_findings: 2, created_at: "2026-10-01T00:00:00Z" },
  { score: 81, total_findings: 1, created_at: "2026-10-08T00:00:00Z" }
];

test("a public score page and its share card count a one-point rise as 1 point", () => {
  const page = scorePageHtml(ORIGIN, { id: "abc", host: "shop.example", points });
  assert.match(page, /scored 81\/100 in its latest SEO Fix Kit check on 8 Oct 2026, up 1 point since/);
  assert.ok(page.includes("went up 1 point to 81/100") || page.includes("went%20up%201%20point%20to%2081"));
  assert.doesNotMatch(page, /1(%20| |\+)points/);
  assert.match(scoreCardHtml({ host: "shop.example", points }), />\+1 point</);
});

test("a widget lead email counts one problem as 1 problem", () => {
  const email = buildWidgetLeadEmail({
    origin: ORIGIN,
    lead: { email: "lead@example.com", url: "https://shop.example/", score: 99, problems: 1, checkFailed: false },
    problems: []
  });
  assert.match(email.text, /Score: 99\/100, 1 problem\.\n/);
  assert.match(email.html, /It has 1 problem\./);
});
