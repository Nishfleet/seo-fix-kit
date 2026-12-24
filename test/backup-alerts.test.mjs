import assert from "node:assert/strict";
import test from "node:test";
import { heartbeatProblems, latestR2Backup, reliabilityAlerts, r2BackupProblems } from "../worker/lib/reliability.js";
import { createTestD1 } from "./support/d1.mjs";

const HOUR = 60 * 60_000;
const NOW = Date.parse("2026-12-20T12:00:00Z");
const iso = (ms) => new Date(ms).toISOString();

/** @param {Array<Array<{ key: string, uploaded: Date }>>} pages */
function bucket(pages) {
  const calls = [];
  return {
    calls,
    async list(options) {
      calls.push(options);
      const index = options.cursor ? Number(options.cursor) : 0;
      const truncated = index < pages.length - 1;
      return { objects: pages[index] || [], truncated, ...(truncated ? { cursor: String(index + 1) } : {}) };
    }
  };
}

const backupKeys = async (env) =>
  (await reliabilityAlerts({ WAITLIST_DB: createTestD1(), ...env }, NOW))
    .map((condition) => condition.key)
    .filter((key) => key.startsWith("backup"));

test("an empty backup bucket raises backup-r2-missing", async () => {
  assert.deepEqual(await backupKeys({ BACKUP_BUCKET: bucket([[]]) }), ["backup-r2-missing"]);
});

test("a bucket that can't be listed raises backup-r2-unreadable", async () => {
  const BACKUP_BUCKET = {
    list: async () => {
      throw new Error("R2 down");
    }
  };
  assert.deepEqual(await backupKeys({ BACKUP_BUCKET }), ["backup-r2-unreadable"]);
});

test("an R2 backup older than 36 hours is stale and a newer one is fine", async () => {
  const at = (hoursAgo) => [[{ key: "d1/a.sql", uploaded: new Date(NOW - hoursAgo * HOUR) }]];
  assert.deepEqual(await backupKeys({ BACKUP_BUCKET: bucket(at(37)) }), ["backup-r2-stale"]);
  assert.deepEqual(await backupKeys({ BACKUP_BUCKET: bucket(at(35)) }), []);
  assert.deepEqual(await backupKeys({}), [], "no bucket bound (tests, previews) is not an alert");
});

test("the newest R2 backup is found past the first page of keys", async () => {
  const old = Array.from({ length: 3 }, (_, index) => ({
    key: `d1/${index}`,
    uploaded: new Date(NOW - 90 * 24 * HOUR)
  }));
  const store = bucket([old, [{ key: "d1/new", uploaded: new Date(NOW - HOUR) }]]);
  assert.deepEqual(await latestR2Backup({ BACKUP_BUCKET: store }), { state: "ok", at: iso(NOW - HOUR) });
  assert.deepEqual(
    store.calls.map((call) => call.cursor),
    [undefined, "1"]
  );
  assert.deepEqual(r2BackupProblems({ state: "ok", at: iso(NOW - HOUR) }, NOW), []);
});

test("the D1 export heartbeat alerts when it never succeeded, failed or went stale, and is quiet without a row", () => {
  const keys = (row) =>
    heartbeatProblems(row ? [{ name: "gh:d1-export", error: "", ...row }] : [], NOW).map((p) => p.key);
  assert.deepEqual(keys(null), []);
  assert.deepEqual(keys({ last_ok_at: "", last_error_at: "" }), ["backup-missing"]);
  assert.deepEqual(keys({ last_ok_at: "", last_error_at: iso(NOW - HOUR) }), ["backup-failing"]);
  assert.deepEqual(keys({ last_ok_at: iso(NOW - 9 * 24 * HOUR), last_error_at: "" }), ["backup-stale"]);
  assert.deepEqual(keys({ last_ok_at: iso(NOW - 2 * 24 * HOUR), last_error_at: "" }), []);
});
