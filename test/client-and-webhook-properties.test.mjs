import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { OPENAPI } from "../shared/openapi.js";
import { WEBHOOK_EVENTS } from "../shared/webhook-events.js";
import { chatConnectedMessage, chatMessage, slackMessage } from "../worker/lib/slack.js";
import { deliverApiWebhook } from "../worker/lib/webhooks.js";

const origin = "https://seofixkit.com";
const kinds = ["slack", "discord", "googlechat", "teams"];
const comment = (body) => ({ site: { host: "example.com" }, issue_title: "Missing title", report_id: "r1", body });

test("a test event sent again to a chat app still says it is a test, not a crawl", () => {
  fc.assert(
    fc.property(fc.constantFrom(...kinds), fc.uuid(), (kind, webhookId) => {
      const sent = chatMessage(kind, "webhook.test", { webhook_id: webhookId }, origin);
      assert.deepEqual(sent, chatConnectedMessage(kind, origin));
    })
  );
});

test("a Slack alert never has a section longer than Slack accepts", () => {
  const long = fc
    .tuple(fc.constantFrom("a", "&", "<", "é", "😀", "https://example.com/p "), fc.integer({ min: 0, max: 4000 }))
    .map(([unit, times]) => unit.repeat(times));
  fc.assert(
    fc.property(long, long, (title, body) => {
      const data = { ...comment(body), issue_title: title, critical: [{ title, after: body }], critical_count: 1 };
      for (const event of ["portal.comment", "page.critical_change"]) {
        for (const block of slackMessage(event, data, origin).blocks)
          if (block.type === "section") assert.ok(block.text.text.length <= 3000);
      }
    }),
    { numRuns: 60 }
  );
});

test("words a client types can't become a mention or a disguised link in chat", () => {
  const word = fc.stringMatching(/^[a-z]{1,12}$/);
  fc.assert(
    fc.property(word, word, (label, name) => {
      const typed = `<users/all> <https://${name}.example|${label}> [${label}](https://${name}.example)`;
      const google = chatMessage("googlechat", "portal.comment", comment(typed), origin);
      assert.ok(!google.text.includes("<users/"));
      assert.ok(!google.text.includes(`<https://${name}.example`));
      assert.ok(google.text.includes(`<${origin}/beta/reports/r1#repair|Reply>`));
      const discord = chatMessage("discord", "portal.comment", comment(typed), origin);
      assert.ok(!discord.embeds[0].description.includes("]("));
      const teams = chatMessage("teams", "portal.comment", comment(typed), origin);
      assert.ok(!teams.attachments[0].content.body[1].text.includes("]("));
    })
  );
});

test("the API reference names exactly the answers a webhook delivery retries", async () => {
  const documented = OPENAPI.webhooks?.[WEBHOOK_EVENTS[0]] || OPENAPI.paths?.[WEBHOOK_EVENTS[0]];
  const words = documented.post.responses["2XX"].description;
  assert.match(words, /408, 429 and 5xx/);
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 300, max: 599 }), async (status) => {
      let calls = 0;
      await deliverApiWebhook(
        { SEOFIXKIT_API_WEBHOOK_SECRET: "test-seed" },
        { id: "w1", url: "https://hooks.example.com/in" },
        "audit.completed",
        "{}",
        {
          maxAttempts: 2,
          sleep: async () => {},
          resolvesToPrivateAddress: () => false,
          fetcher: async () => {
            calls += 1;
            return new Response(null, { status });
          }
        }
      );
      assert.equal(calls === 2, status === 408 || status === 429 || status >= 500);
    }),
    { numRuns: 60 }
  );
});
