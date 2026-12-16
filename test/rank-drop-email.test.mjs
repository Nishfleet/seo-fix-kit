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

test("one rank email carries falls, top-N exits, rises and page switches; wins alone read as a win", () => {
  const options = { unsubscribeUrl: "https://seofixkit.com/email/unsubscribe/t" };
  const base = { site: "site.com", threshold: 3, reportUrl: "https://seofixkit.com/beta/reports/r1" };
  const win = buildRankDropEmail(
    {
      ...base,
      drops: [],
      moves: {
        gained: [{ keyword: "crm", from: 14, to: 8 }],
        entered: [{ keyword: "crm", from: 14, to: 8, band: 10 }],
        left: [],
        pageChanged: []
      }
    },
    options
  );
  assert.equal(win.subject, '"crm" entered the top 10 on Google for site.com');
  assert.match(win.html, /Rank win/);
  assert.equal((win.text.match(/"crm"/g) || []).length, 2, "an entry is not listed again as a rise");
  assert.equal(win.tag, "rank-alert");
  const mixed = buildRankDropEmail(
    {
      ...base,
      drops: drops.slice(0, 1),
      moves: {
        gained: [],
        entered: [],
        left: [
          { keyword: "best crm", from: 3, to: 9, band: 3 },
          { keyword: "crm app", from: 2, to: 4, band: 3 }
        ],
        pageChanged: [{ keyword: "crm", from: 5, to: 5, from_url: "https://site.com/a", url: "https://site.com/b" }]
      }
    },
    options
  );
  assert.equal(mixed.subject, "3 keyword changes on Google for site.com");
  assert.match(mixed.text, /Moved down\n- "best crm": #3 to #9[^\n]*\n- "crm app" left the top 3: #2 to #4/);
  assert.match(
    mixed.text,
    /Ranking page changed\n- "crm" \(#5\) now ranks https:\/\/site\.com\/b instead of https:\/\/site\.com\/a/
  );
});

test("rank drops from any check name the Google updates that overlap the last week", async () => {
  const { rankDropUpdates } = await import("../worker/lib/rank-alerts.js");
  const updates = await rankDropUpdates({}, new Date("2026-12-10T12:00:00Z"));
  assert.equal(updates[0]?.name, "December 2026 spam update");
  const email = buildRankDropEmail(
    { site: "site.com", drops, threshold: 3, reportUrl: "https://seofixkit.com/beta", googleUpdates: updates },
    { unsubscribeUrl: "https://seofixkit.com/u" }
  );
  assert.match(email.text, /Google's December 2026 spam update has been rolling out since 2026-12-08/);
  assert.match(email.html, /December 2026 spam update/);
  assert.equal(email.text.match(/Tell Google about this update/g)?.length, 1);
  assert.match(
    email.text,
    /search\.google\.com\/search-console\), press Submit feedback and include #DecemberSpamUpdate2026/
  );
  const quiet = buildRankDropEmail(
    { site: "site.com", drops, threshold: 3, reportUrl: "https://seofixkit.com/beta", googleUpdates: [] },
    { unsubscribeUrl: "https://seofixkit.com/u" }
  );
  assert.doesNotMatch(quiet.text, /Google's|Tell Google/);
  assert.deepEqual(await rankDropUpdates({}, new Date("2027-01-15T12:00:00Z")), []);
});

test("only Google rank drops carry Google update context", async () => {
  const { deliverRankAlerts } = await import("../worker/lib/rank-alerts.js");
  const db = createTestD1();
  db.insert("api_webhooks", {
    id: "w1",
    owner_email: "owner@example.com",
    url: "https://hooks.example.com/in",
    events_json: '["rank.dropped"]',
    created_at: "2026-12-07T00:00:00.000Z",
    updated_at: "2026-12-07T00:00:00.000Z"
  });
  const now = new Date("2026-12-10T12:00:00Z");
  for (const engine of ["bing", "yahoo", "google"])
    await deliverRankAlerts({ WAITLIST_DB: db }, "owner@example.com", {
      drops,
      threshold: 3,
      email: { site: "site.com" },
      payload: { site: "site.com", engine, source: "daily" },
      now
    });
  const sent = db
    .rows("SELECT payload_json FROM api_webhook_events WHERE event_type = 'rank.dropped'")
    .map((row) => JSON.parse(row.payload_json).data);
  assert.deepEqual(
    sent.map((data) => [data.engine, data.google_update?.name || null, data.google_updates.length]),
    [
      ["bing", null, 0],
      ["yahoo", null, 0],
      ["google", "December 2026 spam update", 1]
    ]
  );
});

test("chat rank alerts name the search engine that moved", async () => {
  const { chatMessage } = await import("../worker/lib/slack.js");
  const message = (engine) =>
    JSON.stringify(chatMessage("slack", "rank.dropped", { url: "https://site.com/", engine, drops, left: [] }));
  assert.match(message("bing"), /dropped on Bing for site\.com/);
  assert.match(message(undefined), /dropped on Google for site\.com/);
  const entered = [{ keyword: "blue widgets", from: 14, to: 8, band: 10 }];
  const improved = (kind, engine) =>
    JSON.stringify(chatMessage(kind, "rank.improved", { url: "https://site.com/", engine, entered, gained: [] }));
  for (const kind of ["slack", "discord", "teams", "googlechat"]) {
    assert.match(improved(kind, "yahoo"), /moved up on Yahoo for site\.com/);
    assert.match(improved(kind, "bing"), /moved up on Bing for site\.com/);
    assert.match(improved(kind, "google"), /moved up on Google for site\.com/);
  }
});

test("each Google update gets the hashtag Search Console feedback uses", async () => {
  const { updateFeedbackTag, updateFeedbackLine } = await import("../shared/google-updates.js");
  assert.equal(updateFeedbackTag("November 2026 core update"), "#NovemberCoreUpdate2026");
  assert.equal(updateFeedbackTag("September 2023 helpful content update"), "#SeptemberHelpfulContentUpdate2023");
  assert.equal(updateFeedbackTag("core update"), "");
  assert.equal(updateFeedbackLine(null), "");
  assert.ok(
    updateFeedbackLine({ name: "November 2026 core update" }).endsWith(
      "Google's guide: https://developers.google.com/search/docs/ranking/submit-feedback"
    ),
    "the line links Google's own feedback page"
  );
  const { trafficAlertCauseLines } = await import("../shared/traffic-alerts.js");
  const lines = trafficAlertCauseLines({
    drop: 0.4,
    impressionsDrop: 0.4,
    googleUpdate: { name: "November 2026 core update", start: "2026-11-10", end: "2026-11-24" },
    googleUpdates: [{ name: "November 2026 core update", start: "2026-11-10", end: "2026-11-24" }]
  });
  assert.match(lines[1], /^Tell Google about this update: .*#NovemberCoreUpdate2026/);
  assert.ok(!trafficAlertCauseLines({ drop: 0.4, impressionsDrop: 0.4 }).some((line) => /Tell Google/.test(line)));
});
