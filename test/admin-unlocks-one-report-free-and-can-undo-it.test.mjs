import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { hasActiveReportGrant } from "../worker/lib/paid-features.js";
import { saveAuditReportWithContext } from "../worker/lib/report-data.js";
import { createTestD1 } from "./support/d1.mjs";

const AGENCY = "agency@example.com";
const ADMIN = "admin-secret-for-tests";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function report(db, id, host, createdMs, expiresMs) {
  const finding = { id: "missing-title", severity: "warning", title: "Missing title", pageUrl: `https://${host}/` };
  db.insert("audit_reports", {
    id,
    url: `https://${host}/`,
    origin: `https://${host}`,
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: `https://${host}/`, score: 80, findings: [finding] }),
    created_at: iso(createdMs),
    updated_at: iso(createdMs),
    owner_email: AGENCY,
    owner_session_hash: "s",
    target_host: host,
    expires_at: expiresMs === null ? null : iso(expiresMs)
  });
}

function world() {
  const db = createTestD1();
  const now = Date.now();
  report(db, "client-old-report", "client.example", now - 3 * DAY, now + 27 * DAY);
  report(db, "client-new-report", "www.client.example", now - DAY, now + 29 * DAY);
  report(db, "other-client-report", "other.example", now - DAY, now + 29 * DAY);
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: AGENCY,
    created_at: iso(now),
    expires_at: iso(now + DAY),
    last_seen_at: iso(now),
    access_mode: "self-serve"
  });
  const env = { WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true", ADMIN_EXPORT_TOKEN: ADMIN };
  const call = (path, { method = "GET", body, admin = false } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(admin ? { authorization: `Bearer ${ADMIN}` } : { cookie: `sfk_beta_session=${token}` })
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const fixKit = async (id) => (await (await call(`/api/reports/${id}/fix-kit`)).json()).unlocked;
  return { db, call, fixKit };
}

test("an admin unlocks the newest report for a client site free, and only that report", async () => {
  const { db, call, fixKit } = world();
  assert.equal(await fixKit("client-new-report"), false);
  assert.equal((await call("/api/reports/client-new-report/compare")).status, 402);

  const granted = await call("/admin/report-grants", {
    method: "POST",
    admin: true,
    body: { email: "Agency@Example.com", site: "https://client.example/pricing", note: "first 10 agencies" }
  });
  assert.equal(granted.status, 200);
  const { grant } = await granted.json();
  assert.equal(grant.email, AGENCY);
  assert.equal(grant.reportId, "client-new-report");
  assert.equal(grant.grantedBy, "bearer-admin");
  assert.equal(grant.note, "first 10 agencies");

  assert.equal(await fixKit("client-new-report"), true);
  assert.equal((await call("/api/reports/client-new-report/compare")).status, 200);
  assert.equal(await fixKit("client-old-report"), false, "an older report of the same site stays locked");
  assert.equal(await fixKit("other-client-report"), false, "another client stays locked");

  assert.equal(db.rows("SELECT expires_at FROM audit_reports WHERE id = 'client-new-report'")[0].expires_at, null);
  assert.deepEqual(db.rows("SELECT * FROM fix_requests"), [], "no order is created");
  assert.deepEqual(db.rows("SELECT * FROM offer_entitlements"), [], "no plan or trial starts");
  assert.deepEqual(db.rows("SELECT * FROM paid_owners"), [], "the account doesn't become a paying owner");
  assert.ok(
    db.rows("SELECT action FROM admin_audit_log WHERE action = 'grant-report' AND success = 1").length === 1,
    "the grant is in the admin log"
  );
});

test("undoing a grant locks the report again and gives back its old expiry", async () => {
  const { db, call, fixKit } = world();
  const before = db.rows("SELECT expires_at FROM audit_reports WHERE id = 'client-new-report'")[0].expires_at;
  const { grant } = await (
    await call("/admin/report-grants", {
      method: "POST",
      admin: true,
      body: { email: AGENCY, reportId: "client-new-report" }
    })
  ).json();

  const undone = await call(`/admin/report-grants/${grant.id}`, { method: "DELETE", admin: true });
  assert.equal(undone.status, 200);
  const body = await undone.json();
  assert.ok(body.grant.revokedAt);
  assert.equal(body.grant.revokedBy, "bearer-admin");
  assert.equal(await fixKit("client-new-report"), false);
  assert.equal(db.rows("SELECT expires_at FROM audit_reports WHERE id = 'client-new-report'")[0].expires_at, before);

  assert.equal((await call(`/admin/report-grants/${grant.id}`, { method: "DELETE", admin: true })).status, 404);
  const listed = await (await call("/admin/report-grants", { admin: true })).json();
  assert.equal(listed.grants.length, 1, "the undone grant stays on record");
  assert.equal(listed.grants[0].revokedBy, "bearer-admin");

  const again = await call("/admin/report-grants", {
    method: "POST",
    admin: true,
    body: { email: AGENCY, reportId: "client-new-report" }
  });
  assert.equal(again.status, 200, "the same report can be granted again after an undo");
});

test("a grant is refused without an admin, for a report the account doesn't own, and twice for one report", async () => {
  const { call } = world();
  const body = { email: AGENCY, site: "client.example" };
  assert.equal((await call("/admin/report-grants", { method: "POST", body })).status, 401);
  assert.equal((await call("/admin/report-grants")).status, 401);
  const stranger = await call("/admin/report-grants", {
    method: "POST",
    admin: true,
    body: { email: "someone@example.com", reportId: "client-new-report" }
  });
  assert.equal(stranger.status, 404);
  const noSite = await call("/admin/report-grants", {
    method: "POST",
    admin: true,
    body: { email: AGENCY, site: "never-checked.example" }
  });
  assert.equal(noSite.status, 404);
  assert.equal((await call("/admin/report-grants", { method: "POST", admin: true, body })).status, 200);
  const twice = await call("/admin/report-grants", { method: "POST", admin: true, body });
  assert.equal(twice.status, 409);
  assert.equal((await twice.json()).code, "ALREADY_GRANTED");
});

test("undoing a grant keeps a report the agency has since paid a Fix Pack for", async () => {
  const { db, call } = world();
  const { grant } = await (
    await call("/admin/report-grants", {
      method: "POST",
      admin: true,
      body: { email: AGENCY, reportId: "client-new-report" }
    })
  ).json();
  db.insert("fix_requests", {
    id: "fr-paid-later",
    report_id: "client-new-report",
    owner_email: AGENCY,
    target_url: "https://client.example/",
    target_host: "client.example",
    status: "paid",
    paid_at: iso(Date.now()),
    created_at: iso(Date.now()),
    updated_at: iso(Date.now())
  });
  assert.equal((await call(`/admin/report-grants/${grant.id}`, { method: "DELETE", admin: true })).status, 200);
  assert.equal(db.rows("SELECT expires_at FROM audit_reports WHERE id = 'client-new-report'")[0].expires_at, null);
});

test("a grant also unlocks the agency's reruns of that site for 60 days, and undo locks them too", async () => {
  const { call, db, fixKit } = world();
  const { grant } = await (
    await call("/admin/report-grants", { method: "POST", admin: true, body: { email: AGENCY, site: "client.example" } })
  ).json();
  const granted = Date.parse(grant.grantedAt);
  report(db, "client-rerun-day-10", "client.example", granted + 10 * DAY, granted + 40 * DAY);
  report(db, "client-rerun-day-59", "www.client.example", granted + 59 * DAY, granted + 89 * DAY);
  report(db, "client-rerun-day-61", "client.example", granted + 61 * DAY, granted + 91 * DAY);
  report(db, "other-rerun-day-10", "other.example", granted + 10 * DAY, granted + 40 * DAY);
  db.insert("audit_reports", {
    ...db.rows("SELECT * FROM audit_reports WHERE id = 'client-rerun-day-10'")[0],
    id: "someone-else-rerun",
    owner_email: "someone@example.com"
  });

  assert.equal(await fixKit("client-rerun-day-10"), true);
  assert.equal(await fixKit("client-rerun-day-59"), true);
  assert.equal(await fixKit("client-rerun-day-61"), false, "a rerun after 60 days stays locked");
  assert.equal(await fixKit("other-rerun-day-10"), false, "a rerun of another site stays locked");
  assert.equal(await fixKit("client-old-report"), false, "a report from before the grant stays locked");
  assert.equal(
    await hasActiveReportGrant({ WAITLIST_DB: db }, AGENCY, "someone-else-rerun"),
    false,
    "another account's report of the same site isn't covered by the agency's grant"
  );
  assert.deepEqual(db.rows("SELECT * FROM fix_requests"), [], "reruns create no order either");

  assert.equal((await call(`/admin/report-grants/${grant.id}`, { method: "DELETE", admin: true })).status, 200);
  assert.equal(await fixKit("client-new-report"), false);
  assert.equal(await fixKit("client-rerun-day-10"), false);
  assert.equal(await fixKit("client-rerun-day-59"), false);
});

test("a rerun saved while a free unlock covers it is kept like the original, and undo gives it the usual expiry", async () => {
  const { call, db } = world();
  const { grant } = await (
    await call("/admin/report-grants", { method: "POST", admin: true, body: { email: AGENCY, site: "client.example" } })
  ).json();
  const env = { WAITLIST_DB: db };
  const access = { ownerEmail: AGENCY, sessionHash: "s", accessMode: "self-serve" };
  const rerun = (url) =>
    saveAuditReportWithContext(
      { url, origin: new URL(url).origin, score: 90, summary: {}, findings: [], pages: [] },
      env,
      access,
      "https://seofixkit.com"
    );
  const expiryOf = (id) => db.rows("SELECT expires_at FROM audit_reports WHERE id = ?", id)[0].expires_at;

  const covered = await rerun("https://www.client.example/");
  assert.equal(expiryOf(covered.id), null, "the rerun is kept for good, like the unlocked original");
  assert.equal(covered.retention.expiresAt, "", "the saved rerun says it is kept");
  const shown = await (await call(`/api/reports/${covered.id}`)).json();
  assert.deepEqual(
    [shown.retention.expiresAt, shown.retention.preserved],
    ["", true],
    'the report page shows no "Kept until" date'
  );

  const otherSite = await rerun("https://other.example/");
  assert.ok(expiryOf(otherSite.id), "a report of another site keeps its normal expiry");

  assert.equal((await call(`/admin/report-grants/${grant.id}`, { method: "DELETE", admin: true })).status, 200);
  const restored = expiryOf(covered.id);
  assert.ok(restored, "undo gives the rerun an expiry again");
  const days = (Date.parse(restored) - Date.now()) / DAY;
  assert.ok(days > 29 && days <= 30, `the rerun expires 30 days after it was made (${days.toFixed(2)})`);
  assert.equal(
    expiryOf("client-new-report"),
    grant && db.rows("SELECT previous_expires_at FROM report_grants")[0].previous_expires_at
  );

  const afterUndo = await rerun("https://client.example/");
  assert.ok(expiryOf(afterUndo.id), "a rerun after the undo keeps its normal expiry");
});
