import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { claimAndSend } from "../worker/lib/lifecycle-emails.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const TOKEN = "c".repeat(48);
const NOW = new Date("2026-12-21T12:00:00Z");
const ctx = { waitUntil() {}, passThroughOnException() {} };

function world({ audit = "on", marketing = "on" } = {}) {
  const db = createTestD1();
  const sent = [];
  db.insert("email_preferences", {
    owner_email: "owner@acme.dev",
    audit_emails: audit,
    marketing_emails: marketing,
    unsubscribe_token: TOKEN,
    created_at: NOW.toISOString(),
    updated_at: NOW.toISOString()
  });
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const switches = () =>
    db.rows("SELECT audit_emails, marketing_emails FROM email_preferences WHERE owner_email = 'owner@acme.dev'")[0];
  const call = (path, method = "GET") =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        ...(method === "POST"
          ? {
              headers: { "content-type": "application/x-www-form-urlencoded" },
              body: "List-Unsubscribe=One-Click"
            }
          : {})
      }),
      env,
      ctx
    );
  return { db, env, sent, switches, call };
}

const email = (kind, extra = {}) => ({
  ownerEmail: "owner@acme.dev",
  kind,
  now: NOW,
  appOrigin: ORIGIN,
  build: (unsubscribeUrl) => ({
    subject: kind,
    html: `<p>${kind}</p>${unsubscribeUrl ? `<a href="${unsubscribeUrl}">Stop</a>` : ""}`,
    text: kind,
    tag: kind
  }),
  ...extra
});

test("one-click unsubscribe on a marketing email turns off marketing only, and site alerts stay on", async () => {
  const { sent, switches, call, env } = world();
  assert.equal((await claimAndSend(env, email("win-back"))).status, "sent");
  const link = sent[0].headers["List-Unsubscribe"].slice(1, -1);
  assert.equal(link, `${ORIGIN}/email/unsubscribe/${TOKEN}/marketing`);
  assert.equal(sent[0].headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");

  const preview = await call(new URL(link).pathname);
  assert.match(await preview.text(), /Site alerts \(a site going down/);
  assert.deepEqual({ ...switches() }, { audit_emails: "on", marketing_emails: "on" }, "a GET changes nothing");

  const confirmed = await call(new URL(link).pathname, "POST");
  assert.equal(confirmed.status, 200);
  assert.match(
    await confirmed.text(),
    /won’t get tips and offers anymore\. Site alerts and audit results still arrive/
  );
  assert.deepEqual({ ...switches() }, { audit_emails: "on", marketing_emails: "off" });

  assert.equal((await claimAndSend(env, email("roadmap-shipped:1"))).status, "skipped");
  assert.equal(sent.length, 1);
});

test("owner one-click POST to the alerts unsubscribe link turns site alerts off and leaves marketing alone", async () => {
  const { switches, call } = world();
  const response = await call(`/email/unsubscribe/${TOKEN}`, "POST");
  assert.equal(response.status, 200);
  assert.match(await response.text(), /won’t get site alerts or audit results by email anymore/);
  assert.deepEqual({ ...switches() }, { audit_emails: "off", marketing_emails: "on" });
  assert.equal((await call(`/email/unsubscribe/${"d".repeat(48)}/marketing`, "POST")).status, 404);
});

test("billing notices reach owners who turned everything off, with no unsubscribe header but a manage link", async () => {
  const { sent, env } = world({ audit: "off", marketing: "off" });
  for (const kind of ["payment-failed:e1", "trial-ending:t1", "renewal-notice:r1:2027"])
    assert.equal((await claimAndSend(env, email(kind, { marketing: false }))).status, "sent", kind);
  assert.equal(sent.length, 3);
  for (const message of sent) {
    assert.equal(message.headers["List-Unsubscribe"], undefined, message.subject);
    assert.match(message.text, new RegExp(`Manage email preferences: ${ORIGIN}/beta/settings/notifications`));
    assert.match(message.html, /\/beta\/settings\/notifications/);
  }
});

test("owners unsubscribed under the old single switch stay off both marketing and site alerts", () => {
  const db = createTestD1();
  for (const [owner, audit] of [
    ["left@acme.dev", "off"],
    ["stayed@acme.dev", "on"]
  ])
    db.insert("email_preferences", {
      owner_email: owner,
      audit_emails: audit,
      marketing_emails: "on",
      unsubscribe_token: owner.slice(0, 4).padEnd(48, "0"),
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString()
    });
  const migration = readFileSync(new URL("../migrations/0270_marketing_email_preference.sql", import.meta.url), "utf8");
  db.sqlite.exec(migration.replace(/^ALTER TABLE.*$/m, ""));
  assert.deepEqual(
    db
      .rows("SELECT owner_email, audit_emails, marketing_emails FROM email_preferences ORDER BY owner_email")
      .map((row) => ({ ...row })),
    [
      { owner_email: "left@acme.dev", audit_emails: "off", marketing_emails: "off" },
      { owner_email: "stayed@acme.dev", audit_emails: "on", marketing_emails: "on" }
    ]
  );
});
