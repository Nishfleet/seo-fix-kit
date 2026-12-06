import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRankDropEmail, sendRankDropEmail } from "../worker/lib/rank-drop-email.js";
import { createTestD1 } from "./support/d1.mjs";

const drops = [
  { keyword: "best crm", from: 3, to: 9, url: "https://site.com/crm" },
  { keyword: "crm <pricing>", from: 5, to: 0, url: "" }
];

test("a rank drop email names each keyword, escapes HTML and links the report", () => {
  const one = buildRankDropEmail(
    { site: "site.com", drops: drops.slice(0, 1), threshold: 3, reportUrl: "https://seofixkit.com/beta/reports/r1" },
    { unsubscribeUrl: "https://seofixkit.com/email/unsubscribe/t" }
  );
  assert.equal(one.subject, '"best crm" fell from #3 to #9 on Google for site.com');
  const many = buildRankDropEmail(
    { site: "site.com", drops, threshold: 3, reportUrl: "https://seofixkit.com/beta/reports/r1" },
    { unsubscribeUrl: "https://seofixkit.com/email/unsubscribe/t" }
  );
  assert.equal(many.subject, "2 keywords fell on Google for site.com");
  assert.match(many.text, /- "crm <pricing>": #5 to out of the top results/);
  assert.match(many.html, /crm &lt;pricing&gt;/);
  assert.doesNotMatch(many.html, /<pricing>/);
  assert.match(many.text, /See what changed: https:\/\/seofixkit\.com\/beta\/reports\/r1/);
  assert.equal(many.tag, "rank-drop");
});

test("the owner gets one email, and none once they stop audit emails", async () => {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => (sent.push(message), { messageId: "m1" }) }
  };
  const alert = { site: "site.com", drops, threshold: 3, reportUrl: "https://seofixkit.com/beta/reports/r1" };
  assert.equal(await sendRankDropEmail(env, "owner@site.com", alert), "sent");
  assert.equal(sent.length, 1);
  assert.equal(await sendRankDropEmail(env, "owner@site.com", { ...alert, drops: [] }), "skipped");
  await env.WAITLIST_DB.prepare(`UPDATE email_preferences SET audit_emails = 'off' WHERE owner_email = ?`)
    .bind("owner@site.com")
    .run();
  assert.equal(await sendRankDropEmail(env, "owner@site.com", alert), "skipped");
  assert.equal(sent.length, 1);
  assert.equal(await sendRankDropEmail({ WAITLIST_DB: env.WAITLIST_DB }, "owner@site.com", alert), "skipped");
});
