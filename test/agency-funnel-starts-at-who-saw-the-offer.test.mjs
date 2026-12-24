import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const env = (db) => ({ WAITLIST_DB: db, ADMIN_EXPORT_TOKEN: "admin-token" });

const call = async (db, method, path, body) => {
  const response = await app.fetch(
    new Request(`https://seofixkit.com${path}`, {
      method,
      headers: {
        authorization: "Bearer admin-token",
        origin: "https://seofixkit.com",
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.9"
      },
      body: body ? JSON.stringify(body) : undefined
    }),
    env(db),
    ctx
  );
  return { status: response.status, body: await response.json() };
};

const ask = (db, email, message, at = ago(1)) =>
  db.seed("support_messages", {
    id: `m-${email}`,
    email,
    owner_email: email,
    message,
    page_path: "/agencies",
    created_at: at
  });

test("a message sent from Gmail is logged and counts as an agency that saw the offer", async () => {
  const db = createTestD1();
  const logged = await call(db, "POST", "/admin/agency-outreach", {
    agencySite: "https://www.Hog-The-Web.example/contact",
    contact: "info@hog-the-web.example",
    channel: "email",
    sentAt: ago(2)
  });
  assert.equal(logged.status, 200);
  assert.equal(logged.body.outreach.agencySite, "hog-the-web.example");
  assert.equal(logged.body.outreach.channelLabel, "Email");
  await call(db, "POST", "/admin/agency-outreach", { agencySite: "seo-impact.example", channel: "form" });

  const list = await call(db, "GET", "/admin/agency-outreach");
  assert.equal(list.body.outreach.length, 2);
  assert.equal(list.body.funnel.contacted, 2);
  assert.equal(list.body.funnel.contactedAsked, 0);
  assert.equal(list.body.funnel.askedOfContacted, 0);
});

test("an agency counts as asking only when its request names its site or comes from its domain, after the message", async () => {
  const db = createTestD1();
  await call(db, "POST", "/admin/agency-outreach", {
    agencySite: "hog-the-web.example",
    channel: "email",
    sentAt: ago(3)
  });
  await call(db, "POST", "/admin/agency-outreach", { agencySite: "dev-wp.example", channel: "email", sentAt: ago(3) });
  await call(db, "POST", "/admin/agency-outreach", { agencySite: "early.example", channel: "email", sentAt: ago(1) });
  ask(
    db,
    "levi@gmail.example",
    "Free fix request\nAgency site: https://hog-the-web.example\nClient site: dentist.example"
  );
  ask(db, "will@dev-wp.example", "Free fix request\nAgency site: https://devwp.example\nClient site: plumber.example");
  ask(db, "x@early.example", "Free fix request\nAgency site: early.example", ago(2));

  const { funnel } = (await call(db, "GET", "/admin/agency-outreach")).body;
  assert.equal(funnel.contacted, 3);
  assert.equal(funnel.contactedAsked, 2, "the request made before the message doesn't count");
  assert.equal(funnel.askedOfContacted, 66.7);
  assert.equal(funnel.steps.requested, 3);
  const summary = (await call(db, "GET", "/admin/funnel?windowDays=7")).body;
  assert.equal(summary.agencies.contacted, 3);
});

test("the same message can't be logged twice, a future date is refused, and a removed one stops counting", async () => {
  const db = createTestD1();
  const sentAt = ago(1);
  const first = await call(db, "POST", "/admin/agency-outreach", { agencySite: "a.example", channel: "email", sentAt });
  assert.equal(
    (await call(db, "POST", "/admin/agency-outreach", { agencySite: "a.example", channel: "email", sentAt })).status,
    409
  );
  assert.equal(
    (await call(db, "POST", "/admin/agency-outreach", { agencySite: "a.example", channel: "email", sentAt: ago(-2) }))
      .status,
    400
  );
  assert.equal(
    (await call(db, "POST", "/admin/agency-outreach", { agencySite: "a.example", channel: "fax" })).status,
    400
  );
  assert.equal((await call(db, "POST", "/admin/agency-outreach", { agencySite: "", channel: "email" })).status, 400);
  assert.equal((await call(db, "DELETE", `/admin/agency-outreach/${first.body.outreach.id}`)).status, 200);
  assert.equal((await call(db, "GET", "/admin/agency-outreach")).body.funnel.contacted, 0);
});

test("only admins can read or log agency outreach", async () => {
  const db = createTestD1();
  const response = await app.fetch(
    new Request("https://seofixkit.com/admin/agency-outreach", { headers: { origin: "https://seofixkit.com" } }),
    env(db),
    ctx
  );
  assert.ok([401, 403].includes(response.status));
});

test("a message logged with today's date is accepted at any hour, and a later day is refused", async () => {
  const db = createTestD1();
  const today = new Date().toISOString().slice(0, 10);
  const logged = await call(db, "POST", "/admin/agency-outreach", {
    agencySite: "today.example",
    channel: "email",
    sentAt: today
  });
  assert.equal(logged.status, 200);
  assert.equal(logged.body.outreach.sentAt.slice(0, 10), today);
  assert.ok(Date.parse(logged.body.outreach.sentAt) <= Date.now());
  const yesterday = new Date(Date.now() - DAY).toISOString().slice(0, 10);
  const back = await call(db, "POST", "/admin/agency-outreach", {
    agencySite: "back.example",
    channel: "form",
    sentAt: yesterday
  });
  assert.equal(back.body.outreach.sentAt, `${yesterday}T12:00:00.000Z`);
  const tomorrow = new Date(Date.now() + DAY).toISOString().slice(0, 10);
  const ahead = await call(db, "POST", "/admin/agency-outreach", {
    agencySite: "ahead.example",
    channel: "form",
    sentAt: tomorrow
  });
  assert.equal(ahead.status, 400);
});
