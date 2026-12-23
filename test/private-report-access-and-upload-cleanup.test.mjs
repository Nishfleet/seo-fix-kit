import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { ownerReportRow, reportR2Key, saveAuditReportWithContext } from "../worker/lib/report-data.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";
const REPORT_ID = "acme-report-0042";
const REPORT = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

/** @description Seeds one saved report row, with any column overridden. */
function seedReport(db, fields = {}) {
  db.seed("audit_reports", {
    id: REPORT_ID,
    url: REPORT.url,
    origin: REPORT.origin,
    score: 50,
    report_json: JSON.stringify({ url: REPORT.url }),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    created_at: daysAgo(40),
    updated_at: daysAgo(40),
    expires_at: null,
    ...fields
  });
}

/** @description Records every write statement the test database runs. */
function recordWrites(db) {
  const writes = [];
  db.beforeStatement = (sql) => {
    if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) writes.push(sql.trim().split(/\s+/).slice(0, 3).join(" "));
  };
  return writes;
}

/** @description An in-memory R2 bucket that tracks puts and deletes. */
function memoryR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value) {
      objects.set(key, String(value));
    },
    async get(key) {
      return objects.has(key) ? { text: async () => objects.get(key) } : null;
    },
    async delete(key) {
      objects.delete(key);
    }
  };
}

test("a report row with no owner is not found for a signed-in user", async () => {
  const db = createTestD1();
  seedReport(db, { owner_email: null });
  assert.equal(await ownerReportRow({ WAITLIST_DB: db }, REPORT_ID, { ownerEmail: OWNER }), null);
});

test("the owner of a report can still read it", async () => {
  const db = createTestD1();
  seedReport(db);
  const row = await ownerReportRow({ WAITLIST_DB: db }, REPORT_ID, { ownerEmail: OWNER });
  assert.equal(row.id, REPORT_ID);
});

test("another user's report is not written to before the ownership check", async () => {
  const db = createTestD1();
  const expiredAt = daysAgo(10);
  seedReport(db, { expires_at: expiredAt });
  db.seed("offer_entitlements", {
    id: "ent-owner",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: daysAgo(40),
    updated_at: daysAgo(40)
  });
  const writes = recordWrites(db);
  assert.equal(await ownerReportRow({ WAITLIST_DB: db }, REPORT_ID, { ownerEmail: OTHER }), null);
  assert.deepEqual(writes, []);
  assert.equal(db.rows("SELECT expires_at FROM audit_reports WHERE id = ?", REPORT_ID)[0].expires_at, expiredAt);

  const kept = await ownerReportRow({ WAITLIST_DB: db }, REPORT_ID, { ownerEmail: OWNER });
  assert.ok(kept.expires_at > new Date().toISOString(), "the owner's paid plan still extends an expired report");
  assert.deepEqual(writes, ["UPDATE audit_reports SET"]);
});

test("a failed report insert removes the file it uploaded", async () => {
  const db = createTestD1();
  const reports = memoryR2();
  db.beforeStatement = (sql) => {
    if (/INSERT INTO audit_reports/.test(sql)) throw new Error("D1_ERROR: database is locked");
  };
  const access = { ownerEmail: OWNER, sessionHash: "s", accessMode: "self-serve" };
  await assert.rejects(
    saveAuditReportWithContext(REPORT, { WAITLIST_DB: db, REPORTS: reports }, access, "https://seofixkit.com"),
    /database is locked/
  );
  assert.deepEqual([...reports.objects.keys()], []);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM audit_reports")[0].n, 0);
});

test("a saved report keeps the file it uploaded", async () => {
  const db = createTestD1();
  const reports = memoryR2();
  const access = { ownerEmail: OWNER, sessionHash: "s", accessMode: "self-serve" };
  const saved = await saveAuditReportWithContext(
    REPORT,
    { WAITLIST_DB: db, REPORTS: reports },
    access,
    "https://seofixkit.com"
  );
  assert.deepEqual([...reports.objects.keys()], [reportR2Key(saved.id)]);
});
