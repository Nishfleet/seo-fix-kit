import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const AGENCY = "agency@example.com";
const ADMIN = "admin-secret-for-tests";
const ctx = { waitUntil() {}, passThroughOnException() {} };

function world({ failing = false, email = true } = {}) {
  const db = createTestD1();
  const now = new Date().toISOString();
  db.insert("audit_reports", {
    id: "client-report",
    url: "https://www.client.example/",
    origin: "https://www.client.example",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://www.client.example/", score: 70, findings: [] }),
    created_at: now,
    updated_at: now,
    owner_email: AGENCY,
    owner_session_hash: "s",
    target_host: "www.client.example",
    expires_at: now
  });
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    ADMIN_EXPORT_TOKEN: ADMIN,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    ...(email && {
      EMAIL: {
        async send(message) {
          if (failing) throw new Error("mailbox unavailable");
          sent.push(message);
          return { messageId: `message-${sent.length}` };
        }
      }
    })
  };
  const admin = (path, method = "GET", body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: { "content-type": "application/json", authorization: `Bearer ${ADMIN}` },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const unlock = async () =>
    (await (await admin("/admin/report-grants", "POST", { email: AGENCY, site: "client.example" })).json()).grant;
  return { sent, admin, unlock };
}

test("an agency gets one email when its report is unlocked free, with the link and the WordPress step", async () => {
  const { sent, admin, unlock } = world();
  const grant = await unlock();

  assert.equal(sent.length, 1);
  const [message] = sent;
  assert.equal(message.to, AGENCY);
  assert.equal(message.subject, "Your report for client.example is unlocked");
  assert.match(
    message.text,
    /https:\/\/seofixkit\.com\/beta\/reports\/client-report\?utm_source=email&utm_medium=email&utm_campaign=report-unlocked/
  );
  assert.match(message.text, /connect WordPress/);
  assert.match(
    message.html,
    /href="https:\/\/seofixkit\.com\/beta\/reports\/client-report\?utm_source=email&amp;utm_medium=email&amp;utm_campaign=report-unlocked"/
  );
  assert.ok(grant.emailSentAt, "the admin sees when the email went out");
  assert.equal(grant.emailError, null);

  const listed = (await (await admin("/admin/report-grants")).json()).grants;
  assert.equal(listed[0].emailSentAt, grant.emailSentAt);

  assert.equal((await admin("/admin/report-grants", "POST", { email: AGENCY, site: "client.example" })).status, 409);
  assert.equal(sent.length, 1, "a refused second unlock sends nothing");
  assert.equal((await admin(`/admin/report-grants/${grant.id}`, "DELETE")).status, 200);
  assert.equal(sent.length, 1, "undo sends nothing");
});

test("the admin sees why the unlock email didn't go out, and the unlock still stands", async () => {
  const failing = world({ failing: true });
  const grant = await failing.unlock();
  assert.equal(grant.revokedAt, null);
  assert.equal(grant.emailSentAt, null);
  assert.match(grant.emailError, /mailbox unavailable/);

  const unset = world({ email: false });
  const quiet = await unset.unlock();
  assert.equal(quiet.emailSentAt, null);
  assert.equal(quiet.emailError, "Email isn't set up.");
});
