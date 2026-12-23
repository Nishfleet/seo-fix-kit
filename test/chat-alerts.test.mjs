import assert from "node:assert/strict";
import test from "node:test";
import { alertParts, chatConnectedMessage, chatMessage, chatWebhookKind } from "../worker/lib/slack.js";

const report = {
  id: "r1",
  url: "https://shop.example/",
  score: 72,
  summary: { critical: 2, warnings: 1 },
  report_delta: { status: "ready", summary: { newIssuesCount: 3, fixedIssuesCount: 1, scoreDelta: -4 } }
};

test("chat webhook URLs are told apart by host and path", () => {
  assert.equal(chatWebhookKind("https://hooks.slack.com/services/T/B/x"), "slack");
  assert.equal(chatWebhookKind("https://discord.com/api/webhooks/1/abc"), "discord");
  assert.equal(chatWebhookKind("https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t"), "googlechat");
  assert.equal(
    chatWebhookKind("https://prod-01.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?sig=x"),
    "teams"
  );
  assert.equal(
    chatWebhookKind(
      "https://default1.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke"
    ),
    "teams"
  );
  assert.equal(chatWebhookKind("https://discord.com.evil.example/api/webhooks/1"), "");
  assert.equal(chatWebhookKind("http://hooks.slack.com/services/x"), "");
  assert.equal(chatWebhookKind("https://example.com/workflows/x"), "");
});

test("each chat gets an audit alert in its own format with a link to the report", () => {
  const discord = chatMessage("discord", "audit.completed", { report });
  assert.equal(discord.embeds[0].title, "New SEO problems on shop.example");
  assert.equal(discord.embeds[0].url, "https://seofixkit.com/beta/reports/r1");
  assert.match(discord.embeds[0].description, /\*\*Score 72\*\*/);
  assert.deepEqual(discord.allowed_mentions, { parse: [] });

  const google = chatMessage("googlechat", "audit.completed", { report });
  assert.match(google.text, /^\*New SEO problems on shop\.example\*\n\*Score 72\*/);
  assert.match(google.text, /<https:\/\/seofixkit\.com\/beta\/reports\/r1\|Open the report>$/);

  const teams = chatMessage("teams", "audit.failed", { audit: { url: "https://shop.example/", error: "a < b" } });
  const card = teams.attachments[0].content;
  assert.equal(teams.attachments[0].contentType, "application/vnd.microsoft.card.adaptive");
  assert.equal(card.body[0].text, "Audit failed for shop.example");
  assert.equal(card.body[1].text, "a < b");
  assert.equal(card.actions[0].type, "Action.OpenUrl");

  assert.ok(chatMessage("slack", "audit.completed", { report }).blocks);
  assert.match(chatConnectedMessage("discord").embeds[0].title, /connected/);
});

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
