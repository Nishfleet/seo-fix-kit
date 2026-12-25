import assert from "node:assert/strict";
import test from "node:test";
import { browsersLeftForFree, freeCheckCapacity, freeCheckCaps } from "../worker/lib/free-check-capacity.js";
import { BROWSER_SPEND_OWNER, buildFreeChecksPausedEmail, buildRunawayEmail } from "../worker/lib/spend-budget.js";
import {
  PUBLIC_CHECK_LIMITS,
  freeCheckOverallChecks,
  publicCheckQuotaChecks,
  runPageCheck
} from "../worker/routes/public-check.js";
import { createTestD1 } from "./support/d1.mjs";

const roomy = async () => ({ ok: true });

function report(url, scannedAt = new Date().toISOString()) {
  return {
    url,
    scannedAt,
    score: 80,
    findings: [],
    summary: { critical: 0, warnings: 0, notices: 0 },
    pages: [{ finalUrl: url, rendered: { finalUrl: url, wordCount: 300, h1s: ["Hi"], title: "Hi" } }]
  };
}

function checker(env, { capacity = roomy, deadlineMs, onAudit } = {}) {
  const audits = [];
  const run = async (url, { from = "203.0.113.9", quotaChecks, teaser = false } = {}) => {
    const response = await runPageCheck(
      new Request("https://seofixkit.com/api/public-check", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": from },
        body: JSON.stringify({ url })
      }),
      env,
      {
        teaser,
        quotaChecks,
        capacity,
        deadlineMs,
        audit: async (target, _env, options) => {
          audits.push({ target, options });
          return onAudit ? onAudit(target, options) : report(target);
        }
      }
    );
    return { status: response.status, body: await response.json() };
  };
  return { run, audits };
}

const counts = (db, prefix) =>
  db.sqlite
    .prepare(`SELECT bucket, count FROM audit_usage WHERE bucket LIKE ? ORDER BY bucket`)
    .all(`${prefix}%`)
    .map((row) => [row.bucket.split(":")[1], row.count]);

test("the overall free-check caps default to 200 an hour and 1,500 a day and read their env vars", () => {
  assert.deepEqual(freeCheckCaps({}), { hourly: 200, daily: 1500 });
  assert.deepEqual(freeCheckCaps({ PUBLIC_CHECK_HOURLY_CAP: "50", PUBLIC_CHECK_DAILY_CAP: "400" }), {
    hourly: 50,
    daily: 400
  });
  assert.deepEqual(freeCheckCaps({ PUBLIC_CHECK_HOURLY_CAP: "0", PUBLIC_CHECK_DAILY_CAP: "lots" }), {
    hourly: 200,
    daily: 1500
  });
  const [hour, day] = freeCheckOverallChecks({ PUBLIC_CHECK_DAILY_CAP: "9" }, new Date("2026-12-23T10:15:00Z"));
  assert.equal(hour.bucket, "check:all-hour:2026-12-23T10");
  assert.equal(day.bucket, "check:all-day:2026-12-23");
  assert.equal(day.limit, 9);
});

test("free checks pause with a clear message once the overall daily cap is used, and ops hear once", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, PUBLIC_CHECK_DAILY_CAP: "2" };
  const { run, audits } = checker(env);
  assert.equal((await run("https://93.184.216.1/", { from: "198.51.100.1" })).status, 200);
  assert.equal((await run("https://93.184.216.2/", { from: "198.51.100.2" })).status, 200);
  for (const from of ["198.51.100.3", "198.51.100.4"]) {
    const paused = await run("https://93.184.216.3/", { from });
    assert.equal(paused.status, 503);
    assert.equal(paused.body.code, "CHECKS_PAUSED");
    assert.equal(paused.body.title, "Free checks are paused for now");
    assert.match(paused.body.error, /today’s overall limit/);
    assert.match(paused.body.nextStep, /didn’t use up any of your checks/);
    assert.equal(paused.body.retryable, false);
    assert.ok(paused.body.resetAt);
  }
  assert.equal(audits.length, 2);
  assert.deepEqual(
    counts(db, "check:ip-hour")
      .map(([, count]) => count)
      .sort(),
    [0, 0, 1, 1],
    "a paused check gives the visitor's own count back"
  );
  const alerts = db.sqlite.prepare(`SELECT vendor FROM vendor_spend WHERE owner_email = '*free-check-pause'`).all();
  assert.deepEqual(
    alerts.map((row) => row.vendor),
    ["day"],
    "the alert is marked once a day"
  );
});

test("free checks pause once today's browser spend reaches its ceiling, and paid checks keep running", async () => {
  const db = createTestD1();
  const day = new Date().toISOString().slice(0, 10);
  db.sqlite
    .prepare(
      `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at) VALUES (?, ?, 'browser-rendering', 1, ?, ?)`
    )
    .run(BROWSER_SPEND_OWNER, day, 2.5, new Date().toISOString());
  const env = { WAITLIST_DB: db };
  const busyBrowser = async () => assert.fail("the spend breaker answers before asking for a browser");
  const { run, audits } = checker(env, { capacity: (e) => freeCheckCapacity(e, { limits: busyBrowser }) });
  const paused = await run("https://93.184.216.10/");
  assert.equal(paused.status, 503);
  assert.equal(paused.body.code, "CHECKS_PAUSED");
  assert.match(paused.body.error, /today’s share of our check browsers/);
  assert.equal(audits.length, 0);
  assert.ok(
    counts(db, "check:").every(([, count]) => count === 0),
    "every count is given back"
  );
  const alerts = db.sqlite.prepare(`SELECT vendor FROM vendor_spend WHERE owner_email = '*free-check-pause'`).all();
  assert.deepEqual(
    alerts.map((row) => row.vendor),
    ["spend"]
  );

  const paid = await run("https://93.184.216.10/", { quotaChecks: async () => [] });
  assert.equal(paid.status, 200, "a check with its own limits (paid API, synthetic probe) is not paused");
  assert.equal(audits.length, 1);

  const raised = await freeCheckCapacity(
    { WAITLIST_DB: db, FREE_CHECK_BROWSER_DAILY_USD: "5" },
    { limits: async () => null }
  );
  assert.deepEqual(raised, { ok: true }, "FREE_CHECK_BROWSER_DAILY_USD moves the ceiling");
});

test("free checks give way when the browsers paid audits need are short", async () => {
  assert.equal(browsersLeftForFree(null), Infinity, "an unknown browser state lets the check try");
  assert.equal(
    browsersLeftForFree({ maxConcurrentSessions: 10, activeSessions: [{ id: "a" }], allowedBrowserAcquisitions: 9 }),
    7
  );
  assert.equal(
    browsersLeftForFree({ maxConcurrentSessions: 10, activeSessions: Array(8).fill({ id: "a" }) }),
    0,
    "two browsers stay free for paid audits"
  );
  assert.equal(
    browsersLeftForFree({ maxConcurrentSessions: 10, activeSessions: [], allowedBrowserAcquisitions: 1 }),
    -1,
    "the per-minute launch allowance counts too"
  );

  const db = createTestD1();
  const nearlyFull = async () => ({
    maxConcurrentSessions: 3,
    activeSessions: [{ id: "paid-audit" }],
    allowedBrowserAcquisitions: 3
  });
  const { run, audits } = checker(
    { WAITLIST_DB: db },
    { capacity: (env) => freeCheckCapacity(env, { limits: nearlyFull }) }
  );
  const busy = await run("https://93.184.216.11/");
  assert.equal(busy.status, 503);
  assert.equal(busy.body.code, "BROWSER_BUSY", "the page keeps retrying on its own, as for any busy browser");
  assert.equal(busy.body.retryAfterSeconds, 15);
  assert.equal(audits.length, 0);
  assert.ok(counts(db, "check:").every(([, count]) => count === 0));

  const broken = checker(
    { WAITLIST_DB: db },
    {
      capacity: (env) =>
        freeCheckCapacity(env, {
          limits: async () => {
            throw new Error("limits endpoint down");
          }
        })
    }
  );
  assert.equal((await broken.run("https://93.184.216.11/")).status, 200, "a failed limits lookup does not block");
});

test("one network can check a site 5 times a day while other visitors can still check it", async () => {
  assert.deepEqual(PUBLIC_CHECK_LIMITS, { ipHour: 6, ipDay: 15, ipTargetDay: 5, targetHour: 20, targetDay: 60 });
  const db = createTestD1();
  const { run } = checker({ WAITLIST_DB: db });
  const pages = [1, 2, 3, 4, 5, 6].map((n) => `https://93.184.216.20/page-${n}`);
  for (const page of pages.slice(0, 5)) assert.equal((await run(page)).status, 200, page);
  const sixth = await run(pages[5]);
  assert.equal(sixth.status, 429);
  assert.match(
    sixth.body.error,
    /^You’ve checked that site several times today\. Try again in (a minute|\d+ minutes|about \d+ minutes|about an hour|about \d+ hours), or check another site\.$/
  );
  assert.equal((await run(pages[5], { from: "198.51.100.77" })).status, 200, "another visitor is not refused");
});

test("a site's own ceiling is shared by every visitor and is higher than one visitor's share", async () => {
  const checks = await publicCheckQuotaChecks("net", "site.example", new Date("2026-12-23T10:00:00Z"));
  const byName = Object.fromEntries(checks.map((check) => [check.bucket.split(":")[1], check]));
  assert.equal(byName["target-hour"].limit, 20);
  assert.equal(byName["target-day"].limit, 60);
  assert.equal(byName["ip-target-day"].limit, 5);
  assert.match(byName["ip-target-day"].bucket, /^check:ip-target-day:2026-12-23:net:[0-9a-f]{32}$/);
  assert.equal(byName["target-day"].bucket.includes("net"), false);
});

test("a check that runs past its deadline ends the render, answers a timeout and gives the checks back", async () => {
  const db = createTestD1();
  let aborted = false;
  const { run, audits } = checker(
    { WAITLIST_DB: db },
    {
      deadlineMs: 30,
      onAudit: (_target, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("Target closed"));
          });
        })
    }
  );
  const late = await run("https://93.184.216.40/");
  assert.equal(late.status, 504);
  assert.equal(late.body.code, "TIMEOUT");
  assert.equal(late.body.retryable, true);
  assert.match(late.body.nextStep, /try again/i);
  assert.equal(late.body.checkedUrl, "https://93.184.216.40/");
  assert.equal(aborted, true, "the audit's signal was aborted so the browser closes");
  assert.equal(audits.length, 1);
  assert.ok(
    counts(db, "check:").every(([, count]) => count === 0),
    "every count is given back"
  );
});

test("the free-check pause alert names the limit and the setting that moves it", () => {
  const spend = buildFreeChecksPausedEmail({ reason: "spend", day: "2026-12-23", spent: "$2.10", limit: "$2" });
  assert.match(spend.text, /\$2\.10 today, the free-check ceiling of \$2/);
  assert.match(spend.text, /FREE_CHECK_BROWSER_DAILY_USD/);
  assert.match(spend.text, /Paid audits and API checks keep running/);
  assert.match(
    buildFreeChecksPausedEmail({ reason: "hour", day: "2026-12-23", limit: 200 }).text,
    /PUBLIC_CHECK_HOURLY_CAP/
  );
  assert.match(
    buildFreeChecksPausedEmail({ reason: "day", day: "2026-12-23", limit: 1500 }).text,
    /PUBLIC_CHECK_DAILY_CAP/
  );
});

test("ops alert emails only use email colours the layout defines", () => {
  const emails = [
    buildFreeChecksPausedEmail({ reason: "spend", day: "2026-12-23", spent: "$2.10", limit: "$2" }),
    buildRunawayEmail({ spent: "$40", threshold: "$50", percent: 80, day: "2026-12-23" })
  ];
  for (const email of emails) assert.doesNotMatch(email.html, /color:(?!#|rgb)[a-z]/i);
});
