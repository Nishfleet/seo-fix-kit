import assert from "node:assert/strict";
import test from "node:test";
import {
  CLIENT_RECIPIENT_LIMIT,
  buildClientReportEmail,
  clientRecipients,
  mergeRecipients,
  parseClientEmails,
  sendClientReports
} from "../worker/lib/client-reports.js";
import { confirmClientUnsubscribe, showClientUnsubscribe } from "../worker/routes/email-preferences.js";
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
  assert.match(message.text, /3 problems fixed since the last report/);
  assert.match(message.text, /2 items still open/);
  assert.match(message.html, /Sent by Bright Agency/);
  assert.doesNotMatch(message.html + message.text, /SEO Fix Kit/i);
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
    clientRecipients(row).map((item) => item.email),
    ["kim@client.example"]
  );
  const again = await confirmClientUnsubscribe(new Request(url, { method: "POST" }), env);
  assert.equal(again.status, 404);
  const bad = await showClientUnsubscribe(new Request("https://seofixkit.com/email/client-unsubscribe/x'--"), env);
  assert.equal(bad.status, 404);
});
