import assert from "node:assert/strict";
import test from "node:test";
import { recordStatusCheck, statusFeed, statusHistory, summarizeStatusChecks } from "../worker/routes/status.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-04T12:07:00Z");

test("15-minute checks become 90 daily bars, an uptime share and merged incidents", () => {
  const rows = [
    { checked_at: "2026-12-03T10:00:00.000Z", ok: 1, down: "" },
    { checked_at: "2026-12-03T10:15:00.000Z", ok: 0, down: "Sign-in emails" },
    { checked_at: "2026-12-03T10:30:00.000Z", ok: 0, down: "Sign-in emails, Fix Pack checkout" },
    { checked_at: "2026-12-03T10:45:00.000Z", ok: 1, down: "" }
  ];
  const history = summarizeStatusChecks(rows, NOW);
  assert.equal(history.days.length, 90);
  assert.equal(history.days.at(-2).checks, 4);
  assert.equal(history.uptime, 50);
  assert.deepEqual(history.incidents, [
    {
      start: "2026-12-03T10:15:00.000Z",
      end: "2026-12-03T10:45:00.000Z",
      parts: ["Sign-in emails", "Fix Pack checkout"]
    }
  ]);
  assert.match(
    statusFeed("https://seofixkit.com", history),
    /<title>Sign-in emails, Fix Pack checkout not working<\/title>/
  );
});

test("the scheduled check writes one row per 15-minute slot and prunes after 90 days", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  await db
    .prepare(`INSERT INTO status_checks (checked_at, ok, down) VALUES (?, 1, '')`)
    .bind("2026-08-01T00:00:00.000Z")
    .run();
  await recordStatusCheck(env, NOW);
  await recordStatusCheck(env, NOW + 60_000);
  const { results } = await db.prepare(`SELECT checked_at, ok FROM status_checks`).all();
  assert.deepEqual(
    results.map((row) => row.checked_at),
    ["2026-12-04T12:00:00.000Z"]
  );
  const history = await statusHistory(env, NOW);
  assert.equal(history.days.at(-1).checks, 1);
});
