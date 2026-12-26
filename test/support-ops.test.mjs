import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { supportStats } from "../worker/routes/support.js";
import { buildOpsDigestEmail } from "../shared/fulfillment.js";
import { median, percent, supportStatsLine } from "../shared/support-metrics.js";
import { SUPPORT_REPLY_PROMISE } from "../shared/support-promise.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const HOUR = 3_600_000;
const hoursAgo = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
const ADMIN = { authorization: "Bearer admin-token" };

function world() {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    ADMIN_EXPORT_TOKEN: "admin-token",
    SEOFIXKIT_ADMIN_EMAIL: "founder@acme.dev",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const call = (path, { method = "GET", body, headers = {}, form } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: {
          origin: "https://seofixkit.com",
          "cf-connecting-ip": "203.0.113.7",
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : form,
        redirect: "manual"
      }),
      env,
      ctx
    );
  return { db, env, sent, call };
}

function signIn(db, email) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: hoursAgo(0),
    expires_at: new Date(Date.now() + 24 * HOUR).toISOString(),
    last_seen_at: hoursAgo(0),
    access_mode: "self-serve"
  });
  return { cookie: `sfk_beta_session=${token}` };
}

test("one reply-time promise is used by the chat, /support, /pricing and /security", async () => {
  const { call } = world();
  const answers = await (await call("/api/support/answers")).json();
  assert.equal(answers.replyPromise, SUPPORT_REPLY_PROMISE.general);
  assert.ok(answers.answers.every((entry) => /^[a-z-]+$/.test(entry.id)));
  for (const path of ["/support", "/pricing"]) {
    assert.ok((await (await call(path)).text()).includes(SUPPORT_REPLY_PROMISE.general), path);
  }
  assert.ok((await (await call("/security")).text()).includes(SUPPORT_REPLY_PROMISE.security));
  assert.doesNotMatch(readFileSync(new URL("../public/chat.js", import.meta.url), "utf8"), /business day|working day/);
});

test("deflection counts chats that saw an instant answer and sent no message", async () => {
  const { db, env, call } = world();
  const [kept, sentOne] = [randomUUID(), randomUUID()];
  for (const session of [kept, sentOne]) {
    const response = await call("/api/support/answers/shown", {
      method: "POST",
      body: { session, ids: ["pricing", "refunds", "not-an-answer"] }
    });
    assert.equal(response.status, 200);
  }
  await call("/api/support/answers/shown", { method: "POST", body: { session: kept, ids: ["pricing"] } });
  await call("/api/support/answers/shown", { method: "POST", body: { session: "nope", ids: ["pricing"] } });
  assert.equal(db.rows("SELECT * FROM support_answer_views").length, 4);
  const posted = await call("/api/support/messages", {
    method: "POST",
    body: { email: "visitor@acme.dev", message: "Still stuck", timeToSubmitMs: 9000, chatSession: sentOne }
  });
  assert.equal(posted.status, 200);
  const stats = await supportStats(env);
  assert.deepEqual(stats.deflection, { sessions: 2, deflected: 1, pct: 50 });
});

test("a ticket is replied to, closed, rated in one tap and reopened when it isn't solved", async () => {
  const { db, env, sent, call } = world();
  db.insert("support_messages", {
    id: "t1",
    email: "visitor@acme.dev",
    message: "How do I verify my site?",
    page_path: "/docs",
    created_at: hoursAgo(30)
  });
  assert.equal((await call("/admin/support")).status, 401);
  const listed = await (await call("/admin/support", { headers: ADMIN })).json();
  assert.equal(listed.tickets[0].status, "open");
  assert.equal(listed.tickets[0].ageHours, 30);
  assert.equal(listed.stats.waitingOverDay, 1);

  await sendUrgentOpsAlerts(env);
  await sendUrgentOpsAlerts(env);
  assert.equal(sent.filter((message) => message.subject.includes("support message")).length, 1);

  const patch = (action) => call("/admin/support/t1", { method: "PATCH", headers: ADMIN, body: { action } });
  assert.equal((await patch("replied")).status, 200);
  assert.equal((await patch("close")).status, 200);
  assert.equal((await patch("bogus")).status, 400);
  const row = db.rows("SELECT status, replied_at, closed_at, csat_token FROM support_messages")[0];
  assert.equal(row.status, "closed");
  assert.match(row.csat_token, /^[a-f0-9]{48}$/);

  sent.length = 0;
  await sendLifecycleEmails(env);
  await sendLifecycleEmails(env);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "visitor@acme.dev");
  assert.equal(sent[0].subject, "Did this solve it?");
  assert.ok(sent[0].text.includes(`/support/csat/${row.csat_token}?answer=yes`));
  assert.match(sent[0].html, /Yes, it’s solved/);

  const page = await (await call(`/support/csat/${row.csat_token}?answer=no`)).text();
  assert.match(page, /<form class="csat-actions"/);
  assert.match(page, /btn-primary" type="submit" name="answer" value="no"/);
  assert.equal((await call(`/support/csat/${"0".repeat(48)}`)).status, 404);

  const answer = (value) => {
    const form = new FormData();
    form.set("answer", value);
    return call(`/support/csat/${row.csat_token}`, { method: "POST", form });
  };
  assert.match(await (await answer("no")).text(), /pick it back up/);
  assert.equal(db.rows("SELECT status FROM support_messages")[0].status, "open");
  await answer("yes");
  const stats = await supportStats(env);
  assert.deepEqual(stats.csat, { yes: 1, answered: 1, pct: 100 });
  assert.equal(stats.waitingOverDay, 0);
  assert.equal(stats.replied, 1);

  const feedback = await (await call("/admin/feedback", { headers: ADMIN })).json();
  assert.equal(feedback.csat.pct, 100);
});

test("closing a message nobody replied to sends no CSAT email", async () => {
  const { db, env, sent, call } = world();
  db.insert("support_messages", { id: "spam", email: "x@acme.dev", message: "buy links", created_at: hoursAgo(1) });
  await call("/admin/support/spam", { method: "PATCH", headers: ADMIN, body: { action: "close" } });
  await sendLifecycleEmails(env);
  assert.equal(sent.length, 0);
});

test("the roadmap lists items by stage, takes one vote per account and emails voters when an item ships", async () => {
  const { db, env, sent, call } = world();
  const create = async (title) =>
    (await (await call("/admin/roadmap", { method: "POST", headers: ADMIN, body: { title, summary: "Why" } })).json())
      .id;
  assert.equal((await call("/admin/roadmap", { method: "POST", body: { title: "x" } })).status, 401);
  const bulk = await create("Bulk redirects");
  const other = await create("Slack alerts");
  assert.equal((await call("/admin/roadmap", { method: "POST", headers: ADMIN, body: { title: "" } })).status, 400);

  const anonymous = await call("/roadmap");
  assert.equal(anonymous.status, 200);
  assert.match(anonymous.headers.get("cache-control"), /no-store/);
  const html = await anonymous.text();
  assert.match(html, /Bulk redirects/);
  assert.match(html, /Sign in to vote/);
  assert.doesNotMatch(html, /<button class="roadmap-vote/);

  const signedOut = await call(`/roadmap/${bulk}/vote`, { method: "POST" });
  assert.equal(signedOut.status, 303);
  assert.equal(signedOut.headers.get("location"), "https://seofixkit.com/beta");

  const alice = signIn(db, "alice@acme.dev");
  const bob = signIn(db, "bob@acme.dev");
  await call(`/roadmap/${bulk}/vote`, { method: "POST", headers: alice });
  await call(`/roadmap/${bulk}/vote`, { method: "POST", headers: bob });
  await call(`/roadmap/${other}/vote`, { method: "POST", headers: bob });
  await call(`/roadmap/${other}/vote`, { method: "POST", headers: bob });
  assert.equal(db.rows("SELECT * FROM roadmap_votes WHERE item_id = ?", bulk).length, 2);
  assert.equal(db.rows("SELECT * FROM roadmap_votes WHERE item_id = ?", other).length, 0, "a second tap removes it");
  const mine = await (await call("/roadmap", { headers: alice })).text();
  assert.match(mine, /aria-pressed="true">Voted · 2 votes/);

  const moved = await call(`/admin/roadmap/${bulk}`, {
    method: "PATCH",
    headers: ADMIN,
    body: { status: "shipped", changelogDate: "2026-12-05" }
  });
  assert.equal(moved.status, 200);
  await call(`/roadmap/${bulk}/vote`, { method: "POST", headers: alice });
  assert.equal(db.rows("SELECT * FROM roadmap_votes WHERE item_id = ?", bulk).length, 2, "shipped items are closed");
  assert.match(await (await call("/roadmap")).text(), /href="https:\/\/seofixkit\.com\/changelog#2026-12-05"/);

  await sendLifecycleEmails(env);
  await sendLifecycleEmails(env);
  const shipped = sent.filter((message) => message.subject === "Shipped: Bulk redirects");
  assert.deepEqual(shipped.map((message) => message.to).sort(), ["alice@acme.dev", "bob@acme.dev"]);
  assert.match(
    shipped[0].text,
    /seofixkit\.com\/changelog\?utm_source=email&utm_medium=email&utm_campaign=roadmap-shipped#2026-12-05/
  );

  const admin = await (await call("/admin/roadmap", { headers: ADMIN })).json();
  assert.equal(admin.items.find((item) => item.id === bulk).votes, 2);
  assert.equal((await call(`/admin/roadmap/${other}`, { method: "DELETE", headers: ADMIN })).status, 200);
  assert.equal((await call(`/admin/roadmap/${other}`, { method: "DELETE", headers: ADMIN })).status, 404);
});

test("the digest carries one support line, and the metrics stay within their bounds", () => {
  const stats = {
    waitingOverDay: 2,
    medianFirstReplyHours: 3.5,
    replied: 4,
    csat: { yes: 3, answered: 4, pct: 75 },
    deflection: { sessions: 10, deflected: 4, pct: 40 }
  };
  const email = buildOpsDigestEmail({
    appOrigin: "https://seofixkit.com",
    snapshot: { openPaid: 0, overdue: 0, support: stats }
  });
  assert.match(
    email.text,
    /Support: median first reply 3\.5h, CSAT 75% of 4, deflection 40% of 10 chats \(30 days\); 2 waiting over 24h/
  );
  assert.match(supportStatsLine({ ...stats, medianFirstReplyHours: null }), /no replies yet/);

  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 100;
  for (let run = 0; run < 200; run += 1) {
    const values = Array.from({ length: 1 + (run % 9) }, random);
    const middle = median(values);
    assert.ok(middle >= Math.min(...values) && middle <= Math.max(...values));
    assert.equal(median([...values].reverse()), middle);
    const whole = Math.floor(random());
    const part = Math.min(whole, Math.floor(random()));
    const pct = percent(part, whole);
    assert.ok(whole === 0 ? pct === null : pct >= 0 && pct <= 100);
  }
  assert.equal(median([]), null);
});

test("a signed-in chat message needs no email and is answered at the account's address", async () => {
  const { db, call } = world();
  const missing = await call("/api/support/messages", {
    method: "POST",
    body: { message: "Where is my report?", timeToSubmitMs: 9000 }
  });
  assert.equal(missing.status, 400);
  const posted = await call("/api/support/messages", {
    method: "POST",
    headers: signIn(db, "member@acme.dev"),
    body: { message: "Where is my report?", timeToSubmitMs: 9000 }
  });
  assert.equal(posted.status, 200);
  const [row] = db.rows("SELECT * FROM support_messages");
  assert.equal(row.email, "member@acme.dev");
});

test("opening a CSAT link from the email preselects the answer and records nothing until a person taps it", async () => {
  const { db, call } = world();
  const token = "a".repeat(48);
  db.insert("support_messages", {
    id: "t2",
    email: "visitor@acme.dev",
    message: "Is my sitemap read?",
    page_path: "/docs",
    created_at: hoursAgo(30),
    replied_at: hoursAgo(2),
    status: "closed",
    csat_token: token
  });
  for (const answer of ["yes", "no"]) {
    const response = await call(`/support/csat/${token}?answer=${answer}`);
    assert.equal(response.status, 200);
    const page = await response.text();
    assert.match(page, new RegExp(`btn-primary" type="submit" name="answer" value="${answer}"`));
    assert.match(page, /Tap your answer below to send it/);
    assert.doesNotMatch(page, /\.click\(\)/);
    assert.doesNotMatch(page, /csat-form button/);
  }
  const [row] = db.rows("SELECT csat_answer, csat_answered_at, status FROM support_messages WHERE id = 't2'");
  assert.deepEqual({ ...row }, { csat_answer: null, csat_answered_at: null, status: "closed" });

  const form = new FormData();
  form.set("answer", "yes");
  assert.match(await (await call(`/support/csat/${token}`, { method: "POST", form })).text(), /Glad that/);
  assert.equal(db.rows("SELECT csat_answer FROM support_messages WHERE id = 't2'")[0].csat_answer, "yes");
});

test("a paying customer's message alerts after a few hours, because paid plans are promised a same-day reply", async () => {
  const { db, env, sent } = world();
  const message = (id, owner, hours) =>
    db.insert("support_messages", {
      id,
      email: owner,
      message: "Checkout question",
      page_path: "/beta/billing",
      owner_email: owner,
      created_at: hoursAgo(hours)
    });
  db.insert("offer_entitlements", {
    id: "ent-pro",
    owner_email: "payer@acme.dev",
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: hoursAgo(100),
    updated_at: hoursAgo(100)
  });
  message("paid-fresh", "payer@acme.dev", 1);
  message("free-late", "free@acme.dev", SUPPORT_REPLY_PROMISE.paidFirstReplyHours + 1);
  assert.equal((await supportStats(env)).paidWaiting, 0, "a free account's message waits for the 24-hour line");

  message("paid-late", "payer@acme.dev", SUPPORT_REPLY_PROMISE.paidFirstReplyHours + 1);
  assert.equal((await supportStats(env)).paidWaiting, 1);
  await sendUrgentOpsAlerts(env);
  assert.ok(
    sent.some((mail) => /paying customers have waited more than 4 hours/.test(mail.text || mail.subject || ""))
  );

  db.prepare("UPDATE support_messages SET replied_at = ? WHERE id = 'paid-late'").bind(hoursAgo(0)).run();
  assert.equal((await supportStats(env)).paidWaiting, 0);
});
