import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { cleanupExpiredRows } from "../worker/lib/db.js";
import { reconcileReportRetention, reportRetentionDaysFor } from "../worker/lib/report-data.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const FREE = "free@example.com";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function plan(db, owner, status = "active", offer = "proof_monitoring") {
  db.insert("offer_entitlements", {
    id: `ent-${owner}-${offer}`,
    owner_email: owner,
    offer_key: offer,
    status,
    created_at: iso(Date.now()),
    updated_at: iso(Date.now())
  });
}

function report(db, id, owner, createdMs, expiresMs, findings = []) {
  db.insert("audit_reports", {
    id,
    url: "https://site.example/",
    origin: "https://site.example",
    score: 100 - findings.length * 10,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://site.example/", score: 100 - findings.length * 10, findings }),
    created_at: iso(createdMs),
    updated_at: iso(createdMs),
    owner_email: owner,
    owner_session_hash: "s",
    target_host: "site.example",
    expires_at: expiresMs === null ? null : iso(expiresMs)
  });
}

const expiry = (db, id) => db.rows("SELECT expires_at FROM audit_reports WHERE id = ?", id)[0]?.expires_at;

test("Pro and Agency keep reports 12 months; free and ended plans keep 30 days", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  plan(db, OWNER);
  plan(db, "agency@example.com", "active", "agency_workspace");
  plan(db, "paused@example.com", "paused");
  plan(db, "gone@example.com", "cancelled");
  assert.equal(await reportRetentionDaysFor(env, OWNER), 365);
  assert.equal(await reportRetentionDaysFor(env, "agency@example.com"), 365);
  assert.equal(await reportRetentionDaysFor(env, "paused@example.com"), 365);
  assert.equal(await reportRetentionDaysFor(env, "gone@example.com"), 30);
  assert.equal(await reportRetentionDaysFor(env, FREE), 30);
  assert.equal(await reportRetentionDaysFor(env, ""), 30);
});

test("the cleanup cron keeps a Pro owner's 40-day-old report, deletes a free one and caps an ended plan", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const now = Date.now();
  plan(db, OWNER);
  plan(db, "gone@example.com", "cancelled");

  report(db, "pro-old-report-1", OWNER, now - 40 * DAY, now - 10 * DAY);

  report(db, "pro-ancient-report", OWNER, now - 400 * DAY, now - 35 * DAY);
  report(db, "free-old-report-1", FREE, now - 40 * DAY, now - 10 * DAY);

  report(db, "gone-kept-report", "gone@example.com", now - 100 * DAY, now + 265 * DAY);

  report(db, "fixpack-report-1", FREE, now - 500 * DAY, null);

  await cleanupExpiredRows(env);

  const ids = db.rows("SELECT id FROM audit_reports ORDER BY id").map((row) => row.id);
  assert.deepEqual(ids, ["fixpack-report-1", "gone-kept-report", "pro-old-report-1"]);
  assert.equal(expiry(db, "pro-old-report-1"), iso(now - 40 * DAY + 365 * DAY));
  const capped = Date.parse(expiry(db, "gone-kept-report"));
  assert.ok(Math.abs(capped - (now + 30 * DAY)) < 60_000, "an ended plan's reports get 30 more days");
  assert.equal(expiry(db, "fixpack-report-1"), null);

  db.rows("UPDATE offer_entitlements SET status = 'active' WHERE owner_email = 'gone@example.com'");
  await reconcileReportRetention(env);
  assert.equal(expiry(db, "gone-kept-report"), iso(now - 100 * DAY + 365 * DAY));
});

test("opening an expired report of a Pro owner restores it instead of deleting it", async () => {
  const db = createTestD1();
  const now = Date.now();
  plan(db, OWNER);
  report(db, "pro-open-report-1", OWNER, now - 31 * DAY, now - DAY);
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(now),
    expires_at: iso(now + DAY),
    last_seen_at: iso(now),
    access_mode: "self-serve"
  });
  const response = await app.fetch(
    new Request("https://seofixkit.com/api/reports/pro-open-report-1", {
      headers: { cookie: `sfk_beta_session=${token}` }
    }),
    { WAITLIST_DB: db },
    ctx
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  const kept = iso(now - 31 * DAY + 365 * DAY);
  assert.equal(expiry(db, "pro-open-report-1"), kept);
  assert.deepEqual(body.retention, { expiresAt: kept, preserved: false });
});

test("compare any two kept reports of a site, newer against older", async () => {
  const db = createTestD1();
  const now = Date.now();
  plan(db, OWNER);
  const finding = (id) => ({ id, severity: "warning", title: `Problem ${id}`, pageUrl: "https://site.example/" });
  report(db, "cmp-first-report", OWNER, now - 200 * DAY, now + 165 * DAY, [finding("a"), finding("b")]);
  report(db, "cmp-second-report", OWNER, now - 100 * DAY, now + 265 * DAY, [finding("b")]);
  report(db, "cmp-third-report", OWNER, now - DAY, now + 364 * DAY, [finding("b"), finding("c")]);
  report(db, "cmp-other-report", FREE, now - DAY, now + 29 * DAY);
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(now),
    expires_at: iso(now + DAY),
    last_seen_at: iso(now),
    access_mode: "self-serve"
  });
  const get = async (path) => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, { headers: { cookie: `sfk_beta_session=${token}` } }),
      { WAITLIST_DB: db },
      ctx
    );
    return { status: response.status, body: await response.json() };
  };

  const list = await get("/api/reports/cmp-first-report/compare");
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.body.options.map((option) => option.id),
    ["cmp-third-report", "cmp-second-report"]
  );

  const compared = await get("/api/reports/cmp-first-report/compare?with=cmp-third-report");
  assert.equal(compared.status, 200);
  assert.equal(compared.body.newer.id, "cmp-third-report");
  assert.equal(compared.body.older.id, "cmp-first-report");
  assert.equal(compared.body.delta.status, "ready");
  assert.equal(compared.body.delta.summary.fixedIssuesCount, 1);
  assert.equal(compared.body.delta.summary.newIssuesCount, 1);

  assert.equal((await get("/api/reports/cmp-first-report/compare?with=cmp-other-report")).status, 404);
});

test("compare never shows a locked report's issues through a paid one", async () => {
  const db = createTestD1();
  const now = Date.now();
  const buyer = "buyer@example.com";
  const finding = (id) => ({ id, severity: "warning", title: `Problem ${id}`, pageUrl: "https://site.example/" });
  report(db, "cmp-paid-report", buyer, now - DAY, now + 29 * DAY, [finding("a")]);
  report(db, "cmp-locked-report", buyer, now - 2 * DAY, now + 28 * DAY, [finding("a"), finding("b")]);
  db.insert("fix_requests", {
    id: "fr-cmp",
    report_id: "cmp-paid-report",
    owner_email: buyer,
    target_url: "https://site.example/",
    target_host: "site.example",
    status: "paid",
    paid_at: iso(now - DAY),
    created_at: iso(now - DAY),
    updated_at: iso(now - DAY)
  });
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: buyer,
    created_at: iso(now),
    expires_at: iso(now + DAY),
    last_seen_at: iso(now),
    access_mode: "self-serve"
  });
  const get = (path) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, { headers: { cookie: `sfk_beta_session=${token}` } }),
      { WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" },
      ctx
    );
  assert.equal((await get("/api/reports/cmp-paid-report/compare")).status, 200);
  assert.equal((await get("/api/reports/cmp-locked-report/compare?with=cmp-paid-report")).status, 402);
  const sideways = await get("/api/reports/cmp-paid-report/compare?with=cmp-locked-report");
  assert.equal(sideways.status, 402);
  assert.equal((await sideways.json()).code, "PLAN_REQUIRED");
});
