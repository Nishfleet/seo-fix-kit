import assert from "node:assert/strict";
import test from "node:test";
import { createTestD1 } from "./support/d1.mjs";
import { WatchdogState, nextStep, probeSite, sendAlert } from "../watchdog/index.js";

const SITE = "https://seofixkit.com";
const MIN = 60_000;
const fresh = { fails: 0, down: false, since: 0, lastAlertAt: 0, announced: "" };

/** @description A fake site: /api/health answers `health`, /api/health/synthetic answers `probes`, and ntfy posts are kept. */
function fakeSite({ health = 200, probes = { status: 200, body: { ok: true, lastRunMinutesAgo: 3 } } } = {}) {
  const pushes = [];
  const fetcher = async (url, init = {}) => {
    if (String(url).startsWith("https://ntfy.example/")) {
      pushes.push({ title: init.headers?.title, body: init.body });
      return new Response("ok");
    }
    if (url === `${SITE}/api/health`) {
      if (health === "throw") throw new Error("connection refused");
      return Response.json({ ok: health === 200 }, { status: health });
    }
    if (url === `${SITE}/api/health/synthetic`) return Response.json(probes.body ?? {}, { status: probes.status });
    return new Response("?", { status: 404 });
  };
  return { fetcher, pushes };
}

const memoryStorage = () => {
  const map = new Map();
  return { get: async (key) => map.get(key), put: async (key, value) => void map.set(key, structuredClone(value)) };
};

test("one failed check is a blip; the second in a row alerts once, reminds after 6 hours, and says when it's back", () => {
  const down = { ok: false, problems: ["/api/health answered 502"] };
  let step = nextStep(fresh, down, 0, SITE);
  assert.equal(step.alert, null);
  step = nextStep(step.state, down, 5 * MIN, SITE);
  assert.equal(step.alert?.kind, "down");
  assert.match(step.alert.text, /502/);
  for (let t = 10; t < 360; t += 5) {
    step = nextStep(step.state, down, t * MIN, SITE);
    assert.equal(step.alert, null, `quiet at ${t} min`);
  }
  step = nextStep(step.state, down, 365 * MIN, SITE);
  assert.equal(step.alert?.kind, "still-down");
  step = nextStep(step.state, { ok: true, problems: [] }, 370 * MIN, SITE);
  assert.equal(step.alert?.kind, "up");
  assert.match(step.alert.text, /about 365 minutes/);
  assert.equal(nextStep(step.state, { ok: true, problems: [] }, 375 * MIN, SITE).alert, null);
});

test("the site counts as down when health fails or the main Worker's own checks stop, not before those checks exist", async () => {
  assert.deepEqual((await probeSite(SITE, fakeSite().fetcher)).problems, []);
  assert.match((await probeSite(SITE, fakeSite({ health: 500 }).fetcher)).problems[0], /answered 500/);
  assert.match((await probeSite(SITE, fakeSite({ health: "throw" }).fetcher)).problems[0], /did not answer/);
  const stale = fakeSite({ probes: { status: 200, body: { ok: true, lastRunMinutesAgo: 70 } } });
  assert.match((await probeSite(SITE, stale.fetcher)).problems[0], /last ran 70 minutes ago/);
  const unreadable = fakeSite({ probes: { status: 503, body: { ok: false, lastRunMinutesAgo: null } } });
  assert.match((await probeSite(SITE, unreadable.fetcher)).problems[0], /can't read its own checks/);
  assert.equal((await probeSite(SITE, fakeSite({ probes: { status: 404 } }).fetcher)).ok, true);
  const never = fakeSite({ probes: { status: 200, body: { ok: true, lastRunMinutesAgo: null } } });
  assert.equal((await probeSite(SITE, never.fetcher, false)).ok, true, "fresh deploy: they haven't run yet");
  assert.equal((await probeSite(SITE, never.fetcher, true)).ok, false, "they ran before and stopped");
});

test("an alert that nothing carried says so, and email to the support inbox carries it with no secret set", async () => {
  const failing = {
    WATCHDOG_EMAIL_TO: "support@seofixkit.com",
    EMAIL: { send: async () => Promise.reject(new Error("E_SENDER_NOT_VERIFIED")) }
  };
  const lost = await sendAlert(failing, { kind: "down", text: "down" }, fakeSite().fetcher);
  assert.equal(lost.delivered, false);
  assert.match(lost.errors.join("; "), /WATCHDOG_NTFY_URL.*E_SENDER_NOT_VERIFIED/);
  const sent = [];
  const working = {
    WATCHDOG_EMAIL_TO: "support@seofixkit.com",
    WATCHDOG_EMAIL_FROM: "support@seofixkit.com",
    EMAIL: { send: async (m) => void sent.push(m) }
  };
  const result = await sendAlert(working, { kind: "down", text: "down" }, fakeSite().fetcher);
  assert.equal(result.delivered, true);
  assert.equal(sent[0].to, "support@seofixkit.com");
  assert.match(sent[0].subject, /Site is down/);
});

test("the watchdog announces itself once per alert target, alerts once per outage, and lists every alert for the admin page", async () => {
  const db = createTestD1();
  const sent = [];
  const env = {
    WATCHDOG_SITE: SITE,
    WATCHDOG_EMAIL_TO: "support@seofixkit.com",
    WATCHDOG_EMAIL_FROM: "support@seofixkit.com",
    EMAIL: { send: async (m) => void sent.push(m) },
    WAITLIST_DB: db
  };
  const watchdog = new WatchdogState({ storage: memoryStorage() }, env);
  const up = fakeSite();
  await watchdog.run({ now: 0, fetcher: up.fetcher });
  await watchdog.run({ now: 5 * MIN, fetcher: up.fetcher });
  assert.deepEqual(
    sent.map((m) => m.subject),
    ["SEO Fix Kit watchdog: Watchdog is on"]
  );
  const outage = fakeSite({ health: 502 });
  for (let t = 10; t <= 40; t += 5) await watchdog.run({ now: t * MIN, fetcher: outage.fetcher });
  await watchdog.run({ now: 45 * MIN, fetcher: up.fetcher });
  assert.deepEqual(
    sent.map((m) => m.subject.replace("SEO Fix Kit watchdog: ", "")),
    ["Watchdog is on", "Site is down", "Site is back"]
  );
  env.WATCHDOG_NTFY_URL = "https://ntfy.example/topic";
  await watchdog.run({ now: 50 * MIN, fetcher: up.fetcher });
  assert.deepEqual(
    up.pushes.map((p) => p.title),
    ["SEO Fix Kit: Watchdog is on"],
    "a new target proves itself"
  );
  const rows = await db
    .prepare(
      "SELECT digest_key, status FROM ops_digest_runs WHERE digest_key LIKE 'alert:watchdog-%' ORDER BY created_at"
    )
    .all();
  assert.deepEqual(
    rows.results.map((r) => `${r.digest_key.split(":")[1]} ${r.status}`),
    ["watchdog-on sent", "watchdog-down sent", "watchdog-up sent", "watchdog-on sent"]
  );
});

test("when no alert target works, the watchdog keeps trying and the admin page shows it has no alert target", async () => {
  const db = createTestD1();
  const env = {
    WATCHDOG_EMAIL_TO: "support@seofixkit.com",
    EMAIL: { send: async () => Promise.reject(new Error("not verified")) },
    WAITLIST_DB: db
  };
  const watchdog = new WatchdogState({ storage: memoryStorage() }, env);
  const outage = fakeSite({ health: 502 });
  for (let t = 0; t <= 15; t += 5) await watchdog.run({ now: t * MIN, fetcher: outage.fetcher });
  const rows = (await db.prepare("SELECT digest_key, status, error FROM ops_digest_runs ORDER BY created_at").all())
    .results;
  assert.equal(rows[0].digest_key.split(":")[1], "watchdog-on");
  assert.match(rows[0].error, /^Watchdog has no alert target that worked: .*not verified/);
  assert.ok(
    rows.filter((r) => r.digest_key.includes("watchdog-down")).length >= 2,
    "an undelivered down alert is retried"
  );
  assert.ok(rows.every((r) => r.status === "error"));
});
