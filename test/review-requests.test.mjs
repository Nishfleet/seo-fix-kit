import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import {
  cleanRequestSettings,
  normalizePhone,
  parseCustomers,
  reviewEmail,
  reviewSms
} from "../shared/review-request-send.js";
import { reviewFocus, reviewRequestKit } from "../shared/review-requests.js";
import { saveMailConnection } from "../worker/lib/outreach-mail.js";
import {
  cancelQueuedRequests,
  optOutReviewRequests,
  queueReviewRequests,
  recordReviewClick,
  reviewRequestForToken,
  reviewRequestState,
  runReviewRequests,
  saveSmsConnection
} from "../worker/lib/review-request-send.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@bean.example";
const LINK = "https://search.google.com/local/writereview?placeid=ChIJabcdefghij";
const DAY = 86_400_000;
const kit = {
  link: LINK,
  businessName: "Bean Cafe",
  templates: {}
};

test("customer lists, templates and the review policy", () => {
  const { customers, skipped } = parseCustomers(
    'Name,Email,Phone\n"Sam Lee",sam@x.example,+44 7700 900123\nAda;ada@y.example\nsam@x.example\nno contact here\nBo, 0044 7700 900456'
  );
  assert.deepEqual(customers, [
    { name: "Sam Lee", email: "sam@x.example", phone: "+447700900123" },
    { name: "Ada", email: "ada@y.example", phone: "" },
    { name: "Bo", email: "", phone: "+447700900456" }
  ]);
  assert.equal(skipped, 1);
  assert.equal(normalizePhone("07700 900123"), "");
  const email = reviewEmail({
    subject: "How was it?",
    body: `Hi {first name},\n\nTell us: ${LINK}`,
    name: "Sam Lee",
    reviewLink: LINK,
    tracked: "https://seofixkit.com/rv/abc",
    unsubscribe: "https://seofixkit.com/email/review-unsubscribe/abc"
  });
  assert.match(email.body, /^Hi Sam,/);
  assert.match(email.body, /https:\/\/seofixkit\.com\/rv\/abc\b/);
  assert.ok(!email.body.includes(LINK));
  assert.match(email.body, /review-unsubscribe/);
  const reminder = reviewEmail({
    subject: "How was it?",
    body: "",
    name: "",
    reviewLink: LINK,
    tracked: "T",
    unsubscribe: "U",
    reminder: true
  });
  assert.equal(reminder.subject, "Reminder: How was it?");
  assert.match(reminder.body, /^Hi there,/);
  assert.match(
    reviewSms({ sms: `Review us: ${LINK}`, name: "", reviewLink: LINK, tracked: "T" }),
    /^Review us: T Reply STOP/
  );
  assert.match(cleanRequestSettings({ body: "Leave us a 5-star review!" }).error, /honest review/);
  assert.match(cleanRequestSettings({ remindDays: 2 }).error, /reminder/);
});

test("requests send from the mailbox, remind once if the link wasn't opened, and respect opt-outs", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const sent = [];
  const fetcher = async (url, init = {}) => {
    const text = String(url);
    if (text.endsWith("/token")) return Response.json({ access_token: "token" });
    if (text.endsWith("/messages/send")) {
      sent.push(JSON.parse(init.body).raw);
      return Response.json({ id: `m${sent.length}`, threadId: `t${sent.length}` });
    }
    if (text.startsWith("https://api.twilio.com/")) {
      sent.push(String(init.body || "twilio-check"));
      return Response.json({ sid: "SM1" });
    }
    return new Response("{}", { status: 404 });
  };
  const now = Date.parse("2026-12-06T10:00:00Z");
  const input = { channel: "email", customers: "Sam Lee, sam@x.example\nAda, ada@y.example", remindDays: 3 };
  await assert.rejects(queueReviewRequests(env, OWNER, "bean.example", kit, input, { now }), /Connect Gmail/);
  await assert.rejects(
    queueReviewRequests(env, OWNER, "bean.example", null, input, { now }),
    /Add a review site first/
  );
  await saveMailConnection(env, OWNER, "google", { refreshToken: "refresh", email: "me@bean.example" });
  const queued = await queueReviewRequests(env, OWNER, "www.bean.example", kit, input, { now });
  assert.deepEqual(queued, { queued: 2, optedOut: 0, recent: 0, skipped: 0 });
  const again = await queueReviewRequests(env, OWNER, "bean.example", kit, input, { now });
  assert.equal(again.recent, 2);

  assert.deepEqual(await runReviewRequests(env, { now, fetcher }), { sent: 0, reminded: 0, failed: 0, held: 0 });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z"
  });
  assert.equal((await runReviewRequests(env, { now, fetcher })).sent, 2);
  const mail = Buffer.from(sent[0].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  assert.match(mail, /To: sam@x\.example/);
  const text = Buffer.from(mail.split("\r\n\r\n")[1].replace(/\s/g, ""), "base64").toString("utf8");
  assert.match(text, /^Hi Sam,/);
  assert.match(text, /\/rv\/[0-9a-f]{32}/);
  assert.match(text, /review-unsubscribe/);

  const rows = db.rows("SELECT * FROM review_requests ORDER BY contact");
  const ada = rows.find((row) => row.contact === "ada@y.example");
  const sam = rows.find((row) => row.contact === "sam@x.example");
  assert.equal(await recordReviewClick(env, sam.token, now + DAY), LINK);
  assert.equal(await recordReviewClick(env, "nope", now), null);

  assert.equal((await runReviewRequests(env, { now: now + DAY, fetcher })).reminded, 0);
  const reminders = await runReviewRequests(env, { now: now + 3 * DAY + 1000, fetcher });
  assert.equal(reminders.reminded, 1);
  assert.equal((await runReviewRequests(env, { now: now + 6 * DAY, fetcher })).reminded, 0);
  assert.equal(sent.length, 3);

  await optOutReviewRequests(env, await reviewRequestForToken(env, ada.token), now + 4 * DAY);
  const later = await queueReviewRequests(
    env,
    OWNER,
    "bean.example",
    kit,
    { channel: "email", customers: "Ada, ada@y.example\nKim, kim@z.example" },
    { now: now + 100 * DAY }
  );
  assert.deepEqual([later.queued, later.optedOut], [1, 1]);
  assert.equal(await cancelQueuedRequests(env, OWNER, "bean.example"), 1);

  const state = await reviewRequestState(env, OWNER, "bean.example", kit);
  assert.equal(state.mailbox.email, "me@bean.example");
  assert.deepEqual(state.totals, { sent: 2, queued: 0, reminded: 1, clicked: 1, failed: 0, optedOut: 1 });
  assert.equal(state.settings.remindDays, 3);

  await assert.rejects(
    saveSmsConnection(env, OWNER, { accountSid: "AC1", authToken: "x", from: "+1" }, fetcher),
    /Account SID/
  );
  const sms = await saveSmsConnection(
    env,
    OWNER,
    { accountSid: `AC${"a".repeat(32)}`, authToken: "b".repeat(32), from: "+1 415 555 0100" },
    fetcher
  );
  assert.equal(sms.from, "+14155550100");
  const texts = await queueReviewRequests(
    env,
    OWNER,
    "bean.example",
    kit,
    { channel: "sms", customers: "Lee, +1 415 555 0199" },
    { now: now + 100 * DAY }
  );
  assert.equal(texts.queued, 1);
  await runReviewRequests(env, { now: now + 100 * DAY, fetcher });
  const body = new URLSearchParams(sent.at(-1));
  assert.equal(body.get("To"), "+14155550199");
  assert.match(body.get("Body"), /\/rv\/[0-9a-f]{32} Reply STOP/);
});

test("the tracked link redirects only to Google, and the opt-out page asks before it stops emails", async () => {
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const token = "a".repeat(32);
  db.insert("review_requests", {
    id: "rr-1",
    owner_email: OWNER,
    site: "bean.example",
    name: "Sam",
    contact: "sam@x.example",
    channel: "email",
    token,
    target: LINK,
    status: "sent",
    reminded: 0,
    send_at: "2026-12-01T00:00:00Z",
    sent_at: "2026-12-01T00:00:00Z",
    remind_at: "2026-12-04T00:00:00Z",
    created_at: "2026-12-01T00:00:00Z"
  });
  const go = (path, method = "GET") => app.fetch(new Request(`https://seofixkit.com${path}`, { method }), env, ctx);
  const redirect = await go(`/rv/${token}`);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get("location"), LINK);
  assert.ok(db.rows("SELECT clicked_at FROM review_requests")[0].clicked_at);
  assert.equal((await go(`/rv/${"b".repeat(32)}`)).status, 404);
  const page = await go(`/email/review-unsubscribe/${token}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Stop these emails/);
  assert.equal(db.rows("SELECT * FROM review_request_optouts").length, 0);
  assert.equal((await go(`/email/review-unsubscribe/${token}`, "POST")).status, 200);
  assert.equal(db.rows("SELECT * FROM review_request_optouts").length, 1);
  assert.equal(db.rows("SELECT status FROM review_requests")[0].status, "opted_out");
});

test("review requests can send customers to a linked Facebook, Trustpilot or Tripadvisor page", async () => {
  const { retargetText, reviewTarget, sourceReviewLink } = await import("../shared/review-requests.js");
  assert.equal(
    sourceReviewLink("trustpilot", { url: "https://www.trustpilot.com/review/bean.example" }),
    "https://www.trustpilot.com/evaluate/bean.example"
  );
  assert.equal(sourceReviewLink("facebook", { externalId: "5512345" }), "https://www.facebook.com/5512345/reviews");
  assert.equal(
    sourceReviewLink("tripadvisor", { externalId: "1234567" }),
    "https://www.tripadvisor.com/UserReviewEdit-d1234567"
  );
  assert.equal(sourceReviewLink("facebook", { externalId: "../evil" }), "");
  assert.equal(
    reviewTarget("https://www.trustpilot.com/evaluate/bean.example"),
    "https://www.trustpilot.com/evaluate/bean.example"
  );
  assert.equal(reviewTarget(LINK), LINK);
  assert.equal(reviewTarget("https://evil.example/www.trustpilot.com/evaluate/x.com"), "");
  assert.equal(reviewTarget("https://www.facebook.com/5512345/reviews/../../login"), "");
  assert.equal(
    retargetText(`Review us on Google: ${LINK}`, [LINK], "https://t.example", "Trustpilot"),
    "Review us on Trustpilot: https://t.example"
  );

  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const now = Date.parse("2026-12-06T10:00:00Z");
  db.insert("review_sources", {
    owner_email: OWNER,
    site: "bean.example",
    source: "trustpilot",
    external_id: "bu-1",
    url: "https://www.trustpilot.com/review/bean.example",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const state = await reviewRequestState(env, OWNER, "bean.example", null);
  assert.deepEqual(
    state.destinations.map((row) => row.id),
    ["trustpilot"]
  );
  assert.match(state.settings.body, /on Trustpilot\?/);
  await saveMailConnection(env, OWNER, "google", { refreshToken: "refresh", email: "me@bean.example" });
  const input = { channel: "email", customers: "Sam, sam@x.example", destination: "facebook" };
  await assert.rejects(queueReviewRequests(env, OWNER, "bean.example", kit, input, { now }), /isn't linked/);
  const queued = await queueReviewRequests(
    env,
    OWNER,
    "bean.example",
    kit,
    { ...input, destination: "trustpilot", body: `Hi {first name}, review us on Google: ${LINK}` },
    { now }
  );
  assert.equal(queued.queued, 1);
  const [row] = db.rows("SELECT * FROM review_requests");
  assert.equal(row.target, "https://www.trustpilot.com/evaluate/bean.example");
  const [settings] = db.rows("SELECT * FROM review_request_settings");
  assert.equal(
    settings.body,
    "Hi {first name}, review us on Trustpilot: https://www.trustpilot.com/evaluate/bean.example"
  );
  assert.equal(await recordReviewClick(env, row.token, now), row.target);
});

const location = (title, placeId, total, dates) => ({
  title,
  websiteUri: `https://chain.example/locations/${placeId}`,
  metadata: { placeId },
  reviews: { totalReviewCount: total, reviews: dates.map((createTime) => ({ createTime })) }
});

test("review requests go to the location trailing the fastest local rival most, picked per month", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const locations = [
    location("Downtown", "ChIJdowntown123", 120, [
      "2026-09-05",
      "2026-10-02",
      "2026-10-20",
      "2026-11-11",
      "2026-11-28",
      "2026-11-29"
    ]),
    location("Uptown", "ChIJuptown12345", 40, ["2026-11-03", "2026-12-15"])
  ];
  const trend = { rivals: [{ name: "Rival Pizza", perMonth: 6 }] };
  const focus = reviewFocus({ locations, host: "chain.example", trend, now });
  assert.equal(focus.name, "Uptown");
  assert.equal(focus.month, "2026-12");
  assert.equal(focus.benchmarkFrom, "rival");
  assert.match(focus.reason, /Rival Pizza, your fastest local rival, gets about 6/);
  assert.match(focus.link, /ChIJuptown12345/);
  const kit = reviewRequestKit({ locations, host: "chain.example", trend, now });
  assert.equal(kit.businessName, "Uptown");
  assert.match(kit.templates.emailBody, /ChIJuptown12345/);
  const single = reviewRequestKit({ listing: locations[0], locations: [locations[0]], host: "chain.example", now });
  assert.equal(single.focus, undefined);
  const noRival = reviewFocus({ locations, host: "chain.example", now });
  assert.equal(noRival.benchmarkFrom, "locations");
  assert.equal(noRival.name, "Uptown");
});

test("a text message that only uses the word stop in passing still says how to opt out", () => {
  const text = reviewSms({
    sms: `Thanks for stopping by! Stop in again soon and tell us how we did: ${LINK}`,
    name: "",
    reviewLink: LINK,
    tracked: "T"
  });
  assert.match(text, /Reply STOP to opt out\.$/);
  assert.equal(
    reviewSms({ sms: `Review us: ${LINK} Reply STOP to unsubscribe.`, name: "", reviewLink: LINK, tracked: "T" }),
    "Review us: T Reply STOP to unsubscribe."
  );
  assert.equal(
    reviewSms({ sms: `Review us: ${LINK}. Text stop to end.`, name: "", reviewLink: LINK, tracked: "T" }),
    "Review us: T. Text stop to end."
  );
});

test("the review link placeholder is filled whatever its case, and never left in the message", () => {
  const base = {
    subject: "S",
    name: "Sam",
    reviewLink: LINK,
    tracked: "https://seofixkit.com/rv/abc",
    unsubscribe: "U"
  };
  for (const body of ["Review us: {Review Link}", "Review us: {REVIEW LINK}", "Review us: {review_link}"]) {
    const email = reviewEmail({ ...base, body });
    assert.match(email.body, /^Review us: https:\/\/seofixkit\.com\/rv\/abc\n/);
    assert.ok(!/\{review[ _]link\}/i.test(email.body));
  }
  const both = reviewEmail({ ...base, body: `Review us: {review link}\n\nOr paste ${LINK}` });
  assert.ok(!both.body.includes("{review link}"));
  assert.ok(!both.body.includes(LINK));
  const sms = reviewSms({ sms: "Review us: {Review Link}", name: "", reviewLink: LINK, tracked: "T" });
  assert.equal(sms, "Review us: T Reply STOP to opt out.");
});

test("a customer name with dollar signs is written as typed", () => {
  const email = reviewEmail({
    subject: "S",
    body: "Hi {first name}, thanks!",
    name: "Ca$$h Lee",
    reviewLink: LINK,
    tracked: "T",
    unsubscribe: "U"
  });
  assert.match(email.body, /^Hi Ca\$\$h, thanks!/);
  const odd = reviewSms({ sms: "Hi {first name}: {review link}", name: "$'x", reviewLink: LINK, tracked: "T" });
  assert.equal(odd, "Hi $'x: T Reply STOP to opt out.");
});
