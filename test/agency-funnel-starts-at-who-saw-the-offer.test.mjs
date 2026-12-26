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

test("a message logged with today's date is accepted at any hour, and a day that hasn't begun anywhere is refused", async () => {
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
  const twoDaysOn = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
  const ahead = await call(db, "POST", "/admin/agency-outreach", {
    agencySite: "ahead.example",
    channel: "form",
    sentAt: twoDaysOn
  });
  assert.equal(ahead.status, 400);
});

test("an agency that passes is counted once, with why and what it uses instead", async () => {
  const db = createTestD1();
  const log = async (agencySite, sentAt) =>
    (await call(db, "POST", "/admin/agency-outreach", { agencySite, channel: "email", sentAt })).body.outreach.id;
  const first = await log("alpha.example", ago(5));
  const again = await log("alpha.example", ago(2));
  const beta = await log("beta.example", ago(3));
  const gamma = await log("gamma.example", ago(3));
  const old = await log("old.example", ago(60));

  assert.equal((await call(db, "PATCH", `/admin/agency-outreach/${first}`, { outcome: "passed" })).status, 400);
  assert.equal((await call(db, "PATCH", `/admin/agency-outreach/${first}`, { outcome: "maybe" })).status, 400);
  assert.equal((await call(db, "PATCH", "/admin/agency-outreach/nope", { outcome: "replied" })).status, 404);
  const pass = (id, passReason, usesInstead) =>
    call(db, "PATCH", `/admin/agency-outreach/${id}`, { outcome: "passed", passReason, usesInstead });
  const saved = await pass(first, "has_tool", "  Rank Math Pro ");
  assert.equal(saved.status, 200);
  assert.equal(saved.body.outreach.passReasonLabel, "Already uses a tool for this");
  assert.equal(saved.body.outreach.usesInstead, "Rank Math Pro");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await pass(again, "has_tool", "rank math pro");
  await pass(beta, "has_tool", "Yoast");
  await pass(gamma, "price", "");
  await pass(old, "price", "Ahrefs");

  const list = await call(db, "GET", "/admin/agency-outreach");
  const { funnel } = list.body;
  assert.equal(funnel.contacted, 3);
  assert.equal(funnel.passed, 3, "alpha passed twice but counts once; the old message is outside the window");
  assert.deepEqual(funnel.passReasons, [
    { label: "Already uses a tool for this", count: 2 },
    { label: "Price", count: 1 }
  ]);
  assert.deepEqual(funnel.usesInstead, [
    { label: "rank math pro", count: 1 },
    { label: "Yoast", count: 1 }
  ]);
  assert.equal(list.body.passReasons.price, "Price");

  const cleared = await call(db, "PATCH", `/admin/agency-outreach/${beta}`, { outcome: "", usesInstead: "Yoast" });
  assert.equal(cleared.body.outreach.outcome, "");
  assert.equal(cleared.body.outreach.usesInstead, "", "no answer keeps no reason");
  assert.equal((await call(db, "GET", "/admin/agency-outreach")).body.funnel.passed, 2);
});

test("today picked just after midnight east of UTC is logged as now, not refused", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24T20:00:00.000Z") });
  const db = createTestD1();
  const ist = await call(db, "POST", "/admin/agency-outreach", {
    agencySite: "early.example",
    channel: "email",
    sentAt: "2026-12-25"
  });
  assert.equal(ist.status, 200, "01:30 on the 25th in India is 20:00 on the 24th in UTC");
  assert.equal(ist.body.outreach.sentAt, "2026-12-24T20:00:00.000Z");
  const later = await call(db, "POST", "/admin/agency-outreach", {
    agencySite: "late.example",
    channel: "email",
    sentAt: "2026-12-26"
  });
  assert.equal(later.status, 400);
});

test("marking a message that was removed at the same moment says it isn't logged", async () => {
  const db = createTestD1();
  const id = (await call(db, "POST", "/admin/agency-outreach", { agencySite: "gone.example", channel: "email" })).body
    .outreach.id;
  const readBack = "SELECT * FROM agency_outreach WHERE id = ?";
  const racing = new Proxy(db, {
    get(target, key) {
      if (key === "prepare")
        return (sql) => (sql === readBack ? { bind: () => ({ first: async () => null }) } : target.prepare(sql));
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
  const marked = await call(racing, "PATCH", `/admin/agency-outreach/${id}`, { outcome: "replied" });
  assert.equal(marked.status, 404);
  assert.equal(marked.body.error, "No logged message with that ID.");
});
