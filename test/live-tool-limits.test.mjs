import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_TOOL_LIMITS, liveToolQuotaChecks, runLiveTool } from "../worker/routes/live-tools.js";
import { createTestD1 } from "./support/d1.mjs";

test("live checks are capped per target host at 20 an hour and 60 a day, keyed without the raw host", async () => {
  assert.deepEqual(LIVE_TOOL_LIMITS, { ipHour: 40, ipDay: 150, targetHour: 20, targetDay: 60 });
  const checks = await liveToolQuotaChecks("net", "Target.Example.", new Date("2026-12-23T10:00:00Z"));
  const same = await liveToolQuotaChecks("other", "target.example", new Date("2026-12-23T10:00:00Z"));
  const names = checks.map((check) => check.bucket.split(":")[1]);
  assert.deepEqual(names, ["ip-hour", "ip-day", "target-hour", "target-day"]);
  assert.equal(checks[2].bucket, same[2].bucket, "every visitor shares the target's hourly bucket");
  assert.equal(checks[3].bucket, same[3].bucket);
  assert.equal(checks[2].limit, 20);
  assert.equal(checks[3].limit, 60);
  for (const check of checks) assert.equal(check.bucket.toLowerCase().includes("target.example"), false);
});

test("a target host that has had its live checks this hour is refused before any fetch", async () => {
  const db = createTestD1();
  const [, , hour] = await liveToolQuotaChecks("x", "93.184.216.34");
  db.sqlite
    .prepare(`INSERT INTO audit_usage (bucket, count, window_start, updated_at) VALUES (?, ?, ?, ?)`)
    .run(hour.bucket, 20, hour.windowStart, new Date().toISOString());
  const response = await runLiveTool(
    new Request("https://seofixkit.com/api/tools/live", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.9" },
      body: JSON.stringify({ url: "https://93.184.216.34/", tool: "redirect-checker" })
    }),
    { WAITLIST_DB: db }
  );
  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.error, "That site has already had many live checks this hour. Try again in an hour.");
  assert.ok(body.resetAt);
});
