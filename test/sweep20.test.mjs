import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { alertParts } from "../worker/lib/slack.js";
import { OPENAPI } from "../shared/openapi.js";
import { WEBHOOK_EVENTS } from "../shared/webhook-events.js";
import { HELP_ARTICLES } from "../shared/help-articles.js";

test("chat apps get a critical change message for page.critical_change", () => {
  const parts = alertParts(
    "page.critical_change",
    {
      url: "https://www.example.com/pricing",
      report_id: "r1",
      critical: [{ title: "Page set to noindex", after: "noindex" }],
      critical_count: 2
    },
    "https://seofixkit.com"
  );
  assert.equal(parts.header, "2 critical SEO changes on example.com");
  assert.match(parts.body, /Page set to noindex: noindex/);
  assert.equal(parts.action.url, "https://seofixkit.com/beta/reports/r1");
});

test("every webhook event is documented in OpenAPI, the agent text and skill.md", () => {
  assert.deepEqual(OPENAPI.components.schemas.WebhookEvent.enum, [...WEBHOOK_EVENTS]);
  const skill = readFileSync(new URL("../public/.well-known/skill.md", import.meta.url), "utf8");
  for (const event of WEBHOOK_EVENTS) assert.ok(skill.includes(`\`${event}\``), event);
});

test("paid research and post stacks have help articles", () => {
  const slugs = new Set(HELP_ARTICLES.map((article) => article.slug));
  assert.ok(slugs.has("keyword-research"));
  assert.ok(slugs.has("post-stack"));
});
