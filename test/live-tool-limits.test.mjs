import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_TOOL_LIMITS, isToolExample, liveToolQuotaChecks, runLiveTool } from "../worker/routes/live-tools.js";
import { tryAgainIn } from "../worker/lib/quota-rules.js";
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
  assert.match(body.error, /^That site has already had many live checks this hour\. Try again in /);
  assert.ok(body.resetAt);
});

test("a live-check limit says when it resets, relative to now, instead of a fixed hour", async () => {
  const now = new Date("2026-12-24T07:45:00Z");
  const [hour, day, siteHour, siteDay] = await liveToolQuotaChecks("net", "shop.example", now);
  assert.equal(hour.error, "You’ve used this hour’s free live checks. Try again in about 15 minutes.");
  assert.equal(day.error, "You’ve used today’s free live checks. Try again in about 16 hours.");
  assert.equal(siteHour.error, "That site has already had many live checks this hour. Try again in about 15 minutes.");
  assert.equal(siteDay.error, "That site has had its live checks for today. Try again in about 16 hours.");
  assert.equal(tryAgainIn(new Date("2026-12-24T08:00:00Z"), new Date("2026-12-24T07:59:30Z")), "in a minute");
  assert.equal(tryAgainIn(new Date("2026-12-24T08:00:00Z"), new Date("2026-12-24T07:54:00Z")), "in 6 minutes");
  assert.equal(tryAgainIn(new Date("2026-12-25T00:00:00Z"), new Date("2026-12-24T23:00:00Z")), "in about an hour");
});

test("only a tool's own Example address skips the per-site buckets", async () => {
  assert.equal(isToolExample("redirect-checker", "http://seofixkit.com/"), true);
  assert.equal(isToolExample("indexability-checker", "https://seofixkit.com/pricing"), true);
  assert.equal(isToolExample("redirect-checker", "https://seofixkit.com/pricing"), false);
  assert.equal(isToolExample("meta-tags", "https://seofixkit.com/"), false);
  const example = await liveToolQuotaChecks("net", "seofixkit.com", new Date(), { example: true });
  assert.deepEqual(
    example.map((check) => check.bucket.split(":")[1]),
    ["ip-hour", "ip-day"]
  );
});
