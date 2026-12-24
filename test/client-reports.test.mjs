import assert from "node:assert/strict";
import test from "node:test";
import {
  CLIENT_RECIPIENT_LIMIT,
  activeRecipients,
  buildClientReportEmail,
  clientRecipients,
  mergeRecipients,
  parseClientEmails,
  sendClientReports
} from "../worker/lib/client-reports.js";
import { confirmClientUnsubscribe, showClientUnsubscribe } from "../worker/routes/email-preferences.js";
import { createHash, randomBytes } from "node:crypto";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = "2026-12-05T12:00:00.000Z";
const branding = {
  agencyName: "Bright Agency",
  logoUrl: "https://bright.example/logo.png",
  brandColor: "#123456",
  footerText: "Bright Agency, Leeds"
};
const report = {
  id: "rep-1",
  url: "https://client.example/",
  score: 81,
  findings: [{ severity: "critical" }, { severity: "warning" }, { severity: "good" }],
  reportDelta: { status: "ready", summary: { scoreDelta: 6, fixedIssuesCount: 3 } }
};

test("client addresses are checked, de-duplicated and capped, and keep their unsubscribe tokens", () => {
  assert.deepEqual(parseClientEmails("A@Client.example, a@client.example; b@client.example"), {
    ok: true,
    emails: ["a@client.example", "b@client.example"]
  });
  assert.equal(parseClientEmails("not-an-email").ok, false);
  const many = Array.from({ length: CLIENT_RECIPIENT_LIMIT + 1 }, (_, index) => `c${index}@client.example`);
  assert.equal(parseClientEmails(many).ok, false);
  assert.deepEqual(parseClientEmails(""), { ok: true, emails: [] });

  const first = mergeRecipients([], ["a@client.example", "b@client.example"]);
  const second = mergeRecipients(first, ["b@client.example", "c@client.example"]);
  assert.equal(second[0].token, first[1].token, "a kept address keeps its link");
  assert.notEqual(second[1].token, first[0].token);
  assert.equal(new Set(second.map((item) => item.token)).size, 2);
  assert.deepEqual(clientRecipients({ client_emails_json: "not json" }), []);
});

test("the client email is branded, names the change and never mentions SEO Fix Kit", () => {
  const message = buildClientReportEmail({
    report,
    branding,
    clientName: "Sam",
    shareUrl: "https://reports.bright.example/r/s1",
    pdfUrl: "https://reports.bright.example/r/s1.pdf",
    unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/t"
  });
  assert.equal(message.subject, "client.example SEO report: score 81 (up 6)");
  assert.match(message.text, /^Hi Sam,/);
  assert.match(message.text, /^Hi Sam,\n\n\S/, "plain-text paragraphs are separated by a blank line");
  assert.doesNotMatch(message.text, /\.\n[A-Z0-9]/);
  assert.match(message.text, /3 problems fixed since the last report/);
  assert.match(message.text, /2 problems still open/);
  assert.match(message.html, /Sent by Bright Agency/);
  assert.doesNotMatch(message.html + message.text, /SEO Fix Kit/i);
  assert.match(message.text, /The site scores 81 out of 100 \(up 6\)\./);
  assert.match(message.html, />SEO score<\/td><td[^>]*>81\/100 \(up 6\)</);
  assert.doesNotMatch(message.html, /out of 100/, "the HTML states the score once, in the score row");
  for (const look of ["", "new"])
    assert.doesNotMatch(buildClientReportEmail({ report, branding, look }).html, /out of 100/, look);
  for (const look of ["", "new"]) {
    const english = buildClientReportEmail({ report, branding, clientName: "Sam", look });
    assert.match(english.text, /Here is this week's SEO report for client\.example\./);
    assert.match(
      english.html,
      />Here is this week(?:'|&#39;)s SEO report for <span[^>]*>client\.example<\/span>\.</,
      `the HTML opens like the plain text (${look || "old"} look)`
    );
    const german = buildClientReportEmail({ report, branding, clientName: "Sam", language: "de", look });
    assert.match(german.text, /Hier ist der wöchentliche SEO-Bericht für client\.example\./);
    assert.match(german.html, /Hier ist der wöchentliche SEO-Bericht für <span[^>]*>client\.example<\/span>\./, look);
    assert.doesNotMatch(german.html, /von 100|Here is/, look);
  }
});

test("a client report says which data is missing while a connection is broken", () => {
  const message = buildClientReportEmail({
    report,
    branding,
    clientName: "Sam",
    shareUrl: "https://reports.bright.example/r/s1",
    pdfUrl: "https://reports.bright.example/r/s1.pdf",
    unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/t",
    missingData: ["Google Search Console, Google Analytics"]
  });
  assert.match(message.text, /doesn't include data from Google Search Console, Google Analytics/);
  assert.match(message.text, /Bright Agency has been told/);
  assert.doesNotMatch(message.html + message.text, /SEO Fix Kit/i);
  const german = buildClientReportEmail({
    report,
    branding,
    clientName: "Sam",
    shareUrl: "https://reports.bright.example/r/s1",
    pdfUrl: "https://reports.bright.example/r/s1.pdf",
    unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/t",
    missingData: ["Bing Webmaster Tools"],
    language: "de",
    intervalDays: 30
  });
  assert.match(german.text, /enthält keine Daten aus Bing Webmaster Tools/);
  assert.match(german.text, /letzten 30 Tage/);
  assert.doesNotMatch(german.text, /wöchentliche|doesn't include/);
});

test("a client report names the period of a 14-day schedule instead of saying this week", () => {
  const message = buildClientReportEmail({
    report,
    branding,
    clientName: "Sam",
    shareUrl: "https://reports.bright.example/r/s1",
    pdfUrl: "https://reports.bright.example/r/s1.pdf",
    unsubscribeUrl: "https://seofixkit.com/email/client-unsubscribe/t",
    intervalDays: 14
  });
  assert.match(message.text, /covering the last 14 days/);
  assert.doesNotMatch(message.text, /this week/);
  assert.match(
    message.html,
    />Here is the latest SEO report for <span[^>]*>client.example<\/span>, covering the last 14 days\.</
  );
});

async function setup({ agency }) {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "reports@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  if (agency) {
    db.insert("offer_entitlements", {
      id: "e1",
      owner_email: "owner@agency.example",
      offer_key: "agency_workspace",
      provider: "dodo",
      status: "active",
      created_at: NOW,
      updated_at: NOW
    });
  }
  const recipients = mergeRecipients([], ["sam@client.example", "kim@client.example"]);
  const schedule = {
    id: "11111111-1111-4111-8111-111111111111",
    owner_email: "owner@agency.example",
    target_url: "https://client.example/",
    target_host: "client.example",
    interval_days: 7,
    status: "active",
    next_run_at: NOW,
    client_emails_json: JSON.stringify(recipients),
    client_name: "Sam",
    created_at: NOW,
    updated_at: NOW
  };
  db.insert("audit_schedules", schedule);
  for (const item of recipients)
    db.insert("client_report_tokens", {
      token: item.token,
      schedule_id: schedule.id,
      owner_email: schedule.owner_email,
      email: item.email,
      created_at: NOW
    });
  return { db, env, sent, schedule, recipients };
}

test("an agency's scheduled report goes to each client with a branded 30-day share link", async () => {
  const { db, env, sent, schedule } = await setup({ agency: true });
  const result = await sendClientReports(env, {
    schedule,
    report,
    appOrigin: "https://seofixkit.com",
    now: NOW,
    branding,
    shareOrigin: "https://reports.bright.example"
  });
  assert.equal(result.sent, 2);
  assert.deepEqual(
    sent.map((message) => message.to),
    ["sam@client.example", "kim@client.example"]
  );
  const share = await db.prepare("SELECT * FROM report_share_links WHERE id = ?").bind(result.shareId).first();
  assert.equal(share.report_id, "rep-1");
  assert.equal(share.expires_at, "2027-01-04T12:00:00.000Z");
  for (const message of sent) {
    assert.equal(message.replyTo, "owner@agency.example");
    assert.match(message.html, new RegExp(`https://reports\\.bright\\.example/r/${result.shareId}`));
    assert.match(message.html, /bright\.example\/logo\.png/);
    assert.match(message.text, /--\nBright Agency, Leeds$/);
    assert.match(message.headers["List-Unsubscribe"], /client-unsubscribe\//);
  }
  assert.notEqual(sent[0].headers["List-Unsubscribe"], sent[1].headers["List-Unsubscribe"]);
});

test("without Agency Workspace nothing is sent", async () => {
  const { env, sent, schedule } = await setup({ agency: false });
  const result = await sendClientReports(env, {
    schedule,
    report,
    appOrigin: "https://seofixkit.com",
    now: NOW,
    branding
  });
  assert.deepEqual(result, { sent: 0, reason: "not-agency" });
  assert.equal(sent.length, 0);
});

test("a client unsubscribes from their own link without touching the other client", async () => {
  const { db, env, recipients } = await setup({ agency: true });
  const url = `https://seofixkit.com/email/client-unsubscribe/${recipients[0].token}`;
  const page = await showClientUnsubscribe(new Request(url), env);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /client\.example/);
  const done = await confirmClientUnsubscribe(
    new Request(url, { method: "POST", body: "List-Unsubscribe=One-Click" }),
    env
  );
  assert.equal(done.status, 200);
  const row = await db.prepare("SELECT client_emails_json FROM audit_schedules").first();
  assert.deepEqual(
    activeRecipients(row).map((item) => item.email),
    ["kim@client.example"]
  );
  assert.ok(clientRecipients(row).find((item) => item.email === "sam@client.example").unsubscribedAt);
  const again = await confirmClientUnsubscribe(new Request(url, { method: "POST" }), env);
  assert.equal(again.status, 404);
  const bad = await showClientUnsubscribe(new Request("https://seofixkit.com/email/client-unsubscribe/x'--"), env);
  assert.equal(bad.status, 404);
});

test("an unsubscribed client stays off even when the agency saves the address again", async () => {
  const { db, env, sent, recipients, schedule } = await setup({ agency: true });
  const url = `https://seofixkit.com/email/client-unsubscribe/${recipients[0].token}`;
  await confirmClientUnsubscribe(new Request(url, { method: "POST" }), env);

  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: "owner@agency.example",
    created_at: NOW,
    expires_at: "2099-01-01T00:00:00.000Z",
    last_seen_at: NOW,
    access_mode: "self-serve"
  });
  const save = async (clientEmails) => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com/api/audit/schedules/${schedule.id}/clients`, {
        method: "PUT",
        headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
        body: JSON.stringify({ clientEmails, clientName: "Sam" })
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).schedule;
  };
  const resaved = await save(["kim@client.example", "sam@client.example", "lee@client.example"]);
  assert.deepEqual(resaved.clientEmails, ["kim@client.example", "lee@client.example"]);
  assert.deepEqual(resaved.unsubscribedEmails, ["sam@client.example"]);
  const tokens = () => db.rows("SELECT email FROM client_report_tokens ORDER BY email").map((row) => row.email);
  assert.deepEqual(tokens(), ["kim@client.example", "lee@client.example"]);
  const trimmed = await save(["kim@client.example"]);
  assert.deepEqual(tokens(), ["kim@client.example"]);
  assert.equal(await showClientUnsubscribe(new Request(url), env).then((page) => page.status), 404);
  assert.deepEqual(trimmed.clientEmails, ["kim@client.example"]);
  assert.deepEqual(trimmed.unsubscribedEmails, ["sam@client.example"]);

  const stored = await db.prepare("SELECT * FROM audit_schedules").first();
  const sneaky = { ...stored, client_emails_json: JSON.stringify(mergeRecipients([], ["sam@client.example"])) };
  const blocked = await sendClientReports(env, {
    schedule: sneaky,
    report,
    appOrigin: "https://seofixkit.com",
    now: NOW,
    branding
  });
  assert.deepEqual(blocked, { sent: 0, reason: "no-recipients" });
  await sendClientReports(env, { schedule: stored, report, appOrigin: "https://seofixkit.com", now: NOW, branding });
  assert.deepEqual(
    sent.map((message) => message.to),
    ["kim@client.example"]
  );
});

test("local clients see Maps share, Business Profile actions and reviews in the report and the email", async () => {
  const { buildWhiteLabelReportHtml } = await import("../shared/white-label-report.js");
  const local = {
    ...report,
    localDepth: {
      status: "ready",
      voice: {
        share: 37,
        keywords: [
          {
            keyword: "plumber leeds",
            share: 37,
            topCompetitor: { name: "Rapid Pipes", share: 51 },
            cells: [
              { row: 0, col: 0, rank: 2 },
              { row: 0, col: 1, rank: 8 },
              { row: 1, col: 0, rank: 0 }
            ]
          }
        ]
      },
      compare: { keywords: [{ keyword: "plumber leeds", shareBefore: 29, shareNow: 37 }] },
      performance: {
        days: 28,
        current: { views: 2100, calls: 41, websiteClicks: 66, directions: 12, messages: 0, bookings: 0 },
        change: { views: 10, calls: -5, websiteClicks: 20, directions: null },
        searchTerms: [{ term: "emergency plumber" }]
      },
      reviewTrend: { yours: { count: 84, perMonth: 3.5 }, rivals: [{ name: "Rapid Pipes", count: 140, perMonth: 6 }] }
    },
    localSeoPack: { status: "ready", reviews: { yours: 84, yourRating: 4.7, leaderMost: 140 } }
  };
  const html = buildWhiteLabelReportHtml({ report: local, branding, share: {}, origin: "https://seofixkit.com" });
  assert.match(html, /Local results/);
  assert.match(html, /In the Google Maps top 3 at 37% of points checked/);
  assert.match(html, /29% to 37%/);
  assert.match(html, /Rapid Pipes \(51%\)/);
  assert.match(html, /<svg role="img" aria-label="Map rank grid/);
  assert.match(html, /Calls \(-5%\)/);
  assert.match(html, /emergency plumber/);
  assert.doesNotMatch(
    buildWhiteLabelReportHtml({ report, branding, share: {}, origin: "https://seofixkit.com" }),
    /Local results/
  );
  const email = buildClientReportEmail({
    report: local,
    branding,
    clientName: "Sam",
    shareUrl: "https://r.example/s",
    pdfUrl: "https://r.example/s.pdf",
    unsubscribeUrl: "https://r.example/u"
  });
  assert.match(email.text, /Google Maps: in the top 3 at 37% of the points checked\./);
  assert.match(email.text, /41 calls, 66 website clicks and 12 direction requests/);
  const german = buildClientReportEmail({
    report: local,
    branding,
    clientName: "Sam",
    shareUrl: "https://r.example/s",
    pdfUrl: "https://r.example/s.pdf",
    unsubscribeUrl: "https://r.example/u",
    language: "de"
  });
  assert.match(german.text, /Top 3 an 37 %/);
});

test("recent review topics reach the client report, the email and the report insights", async () => {
  const { buildWhiteLabelReportHtml } = await import("../shared/white-label-report.js");
  const { reportInsights } = await import("../worker/lib/agency-insights.js");
  const topic = (theme, label, mentions, praise, complaints, rivals, quotes = {}) => ({
    theme,
    label,
    you: { mentions, share: mentions * 5, praise, complaints, praiseQuote: "", complaintQuote: "", ...quotes },
    rivals
  });
  const themes = {
    checkedAt: new Date(Date.now() - 86_400_000).toISOString(),
    you: { name: "Pipes", own: true, reviews: 20 },
    rivals: [{ name: "Rapid Pipes", own: false, reviews: 30 }],
    rows: [
      topic(
        "speed",
        "Speed and wait time",
        5,
        5,
        20,
        { praise: 10, complaints: 5 },
        { complaintQuote: "Waited <3> hours" }
      ),
      topic("staff", "Staff and friendliness", 8, 40, 0, { praise: 30, complaints: 2 }, { praiseQuote: "Lovely team" }),
      topic("price", "Price and value", 0, 0, 0, { praise: 0, complaints: 0 })
    ]
  };
  const html = buildWhiteLabelReportHtml({
    report,
    branding,
    share: {},
    origin: "https://seofixkit.com",
    reviewThemes: themes
  });
  assert.match(html, /Local results/);
  assert.match(html, /What reviewers say/);
  assert.match(html, /last 20 Google reviews with text, compared with the average for 1 map-pack rival/);
  assert.match(html, /<td>Staff and friendliness<\/td><td>40%<\/td><td>0%<\/td><td>30%<\/td><td>2%<\/td>/);
  assert.doesNotMatch(html, /Price and value/, "topics nobody mentioned are left out");
  assert.match(html, /Waited &lt;3&gt; hours/);
  assert.match(html, /Lovely team/);
  const old = { ...themes, checkedAt: new Date(Date.now() - 60 * 86_400_000).toISOString() };
  assert.doesNotMatch(
    buildWhiteLabelReportHtml({ report, branding, share: {}, origin: "https://seofixkit.com", reviewThemes: old }),
    /What reviewers say/
  );
  const args = {
    report,
    branding,
    clientName: "Sam",
    shareUrl: "https://r.example/s",
    pdfUrl: "https://r.example/s.pdf",
    unsubscribeUrl: "https://r.example/u"
  };
  assert.match(
    buildClientReportEmail({ ...args, reviewThemes: themes }).text,
    /Reviews: the most common complaint is about speed and wait time, in 20% of recent reviews\./
  );
  const happy = { ...themes, rows: themes.rows.map((row) => ({ ...row, you: { ...row.you, complaints: 0 } })) };
  assert.match(
    buildClientReportEmail({ ...args, reviewThemes: happy, language: "de" }).text,
    /Am häufigsten gelobt wird „Personal und Freundlichkeit“, in 40 % der neuesten Bewertungen\./
  );
  assert.doesNotMatch(buildClientReportEmail({ ...args, reviewThemes: old }).text, /Reviews:/);

  const db = createTestD1();
  db.insert("review_themes", {
    owner_email: "agency@example.com",
    site: "example.com",
    checked_at: themes.checkedAt,
    result_json: JSON.stringify(themes)
  });
  const insights = await reportInsights({ WAITLIST_DB: db }, "agency@example.com", { url: "https://www.example.com/" });
  assert.equal(insights.reviewThemes.you.reviews, 20);
});

const minutesAfter = (minutes) => new Date(Date.parse(NOW) + minutes * 60_000).toISOString();
const providerError = (code) => Object.assign(new Error(`${code}: provider refused`), { code });
const sendRows = (db) =>
  db.rows("SELECT email, status, attempts, share_id, owner_email FROM client_report_sends ORDER BY email");

test("two overlapping sends of one report email each client once and share one link", async () => {
  const { db, env, sent, schedule } = await setup({ agency: true });
  const send = () =>
    sendClientReports(env, { schedule, report, appOrigin: "https://seofixkit.com", now: NOW, branding });
  const [first, second] = await Promise.all([send(), send()]);
  assert.equal(first.sent + second.sent, 2);
  assert.deepEqual(sent.map((message) => message.to).sort(), ["kim@client.example", "sam@client.example"]);
  assert.equal(db.rows("SELECT id FROM report_share_links").length, 1);
  assert.deepEqual(await send(), { sent: 0, reason: "already-sent" });
  assert.deepEqual(await send(), { sent: 0, reason: "already-sent" }, "an automatic send never resends a sent row");
  assert.equal(sent.length, 2);
  assert.deepEqual(
    sendRows(db).map((row) => [row.email, row.status, row.owner_email]),
    [
      ["kim@client.example", "sent", "owner@agency.example"],
      ["sam@client.example", "sent", "owner@agency.example"]
    ]
  );
});

test("a resend by hand reuses the report's link, and a double press inside ten minutes sends nothing", async () => {
  const { db, env, sent, schedule } = await setup({ agency: true });
  const send = (now) =>
    sendClientReports(env, { schedule, report, appOrigin: "https://seofixkit.com", now, branding, resend: true });
  const first = await send(NOW);
  assert.equal(first.sent, 2);
  assert.deepEqual(await send(minutesAfter(1)), { sent: 0, reason: "already-sent" });
  assert.deepEqual(await send(minutesAfter(9)), { sent: 0, reason: "already-sent" });
  const later = await send(minutesAfter(11));
  assert.equal(later.sent, 2);
  assert.equal(later.shareId, first.shareId);
  assert.equal(sent.length, 4);
  assert.equal(db.rows("SELECT id FROM report_share_links").length, 1);
  assert.deepEqual(
    sendRows(db).map((row) => [row.status, row.attempts, row.share_id]),
    [
      ["sent", 1, first.shareId],
      ["sent", 1, first.shareId]
    ],
    "a resend is a fresh delivery with its own attempts"
  );
});

test("a report that fails before any email goes out tells the agency, and the next run sends it", async () => {
  const { db, env, sent, schedule } = await setup({ agency: true });
  let broken = true;
  const flaky = {
    ...env,
    WAITLIST_DB: new Proxy(db, {
      get(target, key) {
        if (key !== "prepare") return Reflect.get(target, key);
        return (sql) => {
          if (broken && sql.includes("INSERT INTO report_share_links")) throw new Error("D1 overloaded");
          return target.prepare(sql);
        };
      }
    })
  };
  const failed = await sendClientReports(flaky, {
    schedule,
    report,
    appOrigin: "https://seofixkit.com",
    now: NOW,
    branding
  });
  assert.equal(failed.reason, "error");
  assert.deepEqual(failed.failed, ["sam@client.example", "kim@client.example"]);
  assert.deepEqual(
    failed.deliveries.map((item) => item.status),
    ["retry", "retry"]
  );
  assert.deepEqual(
    sent.map((message) => message.to),
    ["owner@agency.example"]
  );
  assert.match(sent[0].subject, /didn’t reach 2 people/);
  assert.match(sent[0].text, /went wrong while we prepared/);
  assert.match(sent[0].text, /beta\/reports\/rep-1/);
  broken = false;
  sent.length = 0;
  assert.deepEqual(
    await sendClientReports(flaky, { schedule, report, appOrigin: "https://seofixkit.com", now: NOW, branding }),
    { sent: 0, reason: "already-sent" },
    "the retry waits for its backoff"
  );
  const retried = await sendClientReports(flaky, {
    schedule,
    report,
    appOrigin: "https://seofixkit.com",
    now: minutesAfter(16),
    branding
  });
  assert.equal(retried.sent, 2);
  assert.deepEqual(sent.map((message) => message.to).sort(), ["kim@client.example", "sam@client.example"]);
});

test("one client's failed email is retried on the next send while the client who got it isn't emailed again", async () => {
  const { env, sent, schedule } = await setup({ agency: true });
  const original = env.EMAIL.send;
  env.EMAIL.send = async (message) => {
    if (message.to === "kim@client.example") throw new Error("mailbox busy");
    return original(message);
  };
  const first = await sendClientReports(env, {
    schedule,
    report,
    appOrigin: "https://seofixkit.com",
    now: NOW,
    branding
  });
  assert.equal(first.sent, 1);
  assert.deepEqual(first.failed, ["kim@client.example"]);
  assert.deepEqual(
    sent.map((message) => message.to),
    ["sam@client.example"],
    "a failure that will be retried doesn't email the agency yet"
  );
  env.EMAIL.send = original;
  sent.length = 0;
  const second = await sendClientReports(env, {
    schedule,
    report,
    appOrigin: "https://seofixkit.com",
    now: minutesAfter(16),
    branding
  });
  assert.equal(second.sent, 1);
  assert.equal(second.shareId, first.shareId);
  assert.deepEqual(
    sent.map((message) => message.to),
    ["kim@client.example"]
  );
});

async function retryWorld() {
  const world = await setup({ agency: true });
  world.db.seed("audit_reports", {
    id: report.id,
    owner_email: world.schedule.owner_email,
    url: report.url,
    target_host: "client.example",
    report_json: JSON.stringify(report),
    created_at: NOW
  });
  return world;
}

test("a client email that failed with a retryable error is sent by the retry task once its backoff is over", async () => {
  const { db, env, sent, schedule } = await retryWorld();
  const { retryClientReportSends } = await import("../worker/lib/client-send.js");
  const original = env.EMAIL.send;
  env.EMAIL.send = async (message) => {
    if (message.to === "kim@client.example") throw providerError("E_DAILY_LIMIT_EXCEEDED");
    return original(message);
  };
  const first = await sendClientReports(env, {
    schedule,
    report,
    appOrigin: "https://seofixkit.com",
    now: NOW,
    branding
  });
  assert.equal(first.sent, 1);
  assert.deepEqual(
    sendRows(db).map((row) => [row.email, row.status, row.attempts]),
    [
      ["kim@client.example", "retry", 1],
      ["sam@client.example", "sent", 1]
    ]
  );
  env.EMAIL.send = original;
  sent.length = 0;
  assert.deepEqual(await retryClientReportSends(env, { now: new Date(minutesAfter(5)) }), { checked: 0, sent: 0 });
  assert.equal(sent.length, 0, "nothing is retried before the backoff");
  assert.deepEqual(await retryClientReportSends(env, { now: new Date(minutesAfter(16)) }), { checked: 1, sent: 1 });
  assert.deepEqual(
    sent.map((message) => message.to),
    ["kim@client.example"],
    "only the failed client is emailed, with the same link"
  );
  assert.match(sent[0].text, new RegExp(`/r/${first.shareId}`));
  assert.deepEqual(
    sendRows(db).map((row) => [row.email, row.status, row.attempts, row.share_id]),
    [
      ["kim@client.example", "sent", 2, first.shareId],
      ["sam@client.example", "sent", 1, first.shareId]
    ]
  );
  assert.deepEqual(await retryClientReportSends(env, { now: new Date(minutesAfter(120)) }), { checked: 0, sent: 0 });
  assert.equal(sent.length, 1);
});

test("a permanent refusal is not retried and tells the agency, and a retry for a removed client is dropped", async () => {
  const { db, env, sent, schedule } = await retryWorld();
  const { retryClientReportSends } = await import("../worker/lib/client-send.js");
  const original = env.EMAIL.send;
  env.EMAIL.send = async (message) => {
    if (message.to === "kim@client.example") throw providerError("E_RECIPIENT_SUPPRESSED");
    if (message.to === "sam@client.example") throw providerError("E_DAILY_LIMIT_EXCEEDED");
    return original(message);
  };
  const first = await sendClientReports(env, {
    schedule,
    report,
    appOrigin: "https://seofixkit.com",
    now: NOW,
    branding
  });
  assert.equal(first.sent, 0);
  assert.deepEqual(
    sendRows(db).map((row) => [row.email, row.status]),
    [
      ["kim@client.example", "failed"],
      ["sam@client.example", "retry"]
    ]
  );
  assert.deepEqual(
    sent.map((message) => [message.to, message.subject]),
    [["owner@agency.example", "Your report for Sam didn’t reach kim@client.example"]]
  );
  env.EMAIL.send = original;
  sent.length = 0;
  const onlyKim = JSON.parse(schedule.client_emails_json).filter((item) => item.email === "kim@client.example");
  db.rows("UPDATE audit_schedules SET client_emails_json = ?", JSON.stringify(onlyKim));
  assert.deepEqual(await retryClientReportSends(env, { now: new Date(minutesAfter(16)) }), { checked: 1, sent: 0 });
  assert.equal(sent.length, 0, "the permanent failure isn't retried and the removed client isn't emailed");
  assert.deepEqual(
    sendRows(db).map((row) => [row.email, row.status]),
    [
      ["kim@client.example", "failed"],
      ["sam@client.example", "skipped"]
    ]
  );
  assert.deepEqual(await retryClientReportSends(env, { now: new Date(minutesAfter(24 * 60)) }), {
    checked: 0,
    sent: 0
  });
});
