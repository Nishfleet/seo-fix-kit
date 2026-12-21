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

test("the status page lists only the integrations that are set up, and flags an AI engine or webhooks that stopped working", async () => {
  const { integrationStatus, statusHtml } = await import("../worker/routes/status.js");
  const db = createTestD1();
  const now = Date.parse("2026-12-05T12:00:00.000Z");
  const recent = new Date(now - 60 * 60_000).toISOString();
  assert.deepEqual(
    (await integrationStatus({ WAITLIST_DB: db }, now)).map((item) => item.key),
    ["webhooks"]
  );
  assert.ok(
    !(
      await integrationStatus({ WAITLIST_DB: db, GOOGLE_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64url") }, now)
    ).some((item) => item.key === "wordpress"),
    "WordPress fixes need the fix-apply key, not just the Google token key"
  );
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64url"),
    FIX_APPLY_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64url"),
    GITHUB_APP_SLUG: "seofixkit",
    GITHUB_APP_CLIENT_ID: "id",
    GITHUB_APP_CLIENT_SECRET: "secret",
    GITHUB_APP_PRIVATE_KEY: "key",
    AI_VISIBILITY_OPENAI_API_KEY: "sk",
    AI_VISIBILITY_ANTHROPIC_API_KEY: "sk"
  };
  for (const [provider, error] of [
    ["openai", "429"],
    ["openai", "429"],
    ["anthropic", ""]
  ]) {
    await db
      .prepare(
        `INSERT INTO ai_visibility_samples (run_id, item_index, site_id, provider, prompt, error, created_at) VALUES ('r', ?, 's', ?, 'q', ?, ?)`
      )
      .bind(Math.random(), provider, error || null, recent)
      .run();
  }
  for (let index = 0; index < 10; index += 1) {
    await db
      .prepare(
        `INSERT INTO api_webhook_events (id, webhook_id, owner_email, event_type, status, created_at) VALUES (?, 'w', 'a@b.co', 'audit.completed', 'failed', ?)`
      )
      .bind(`e${index}`, recent)
      .run();
  }
  const integrations = await integrationStatus(env, now);
  assert.deepEqual(
    integrations.map((item) => item.key),
    ["google", "bing", "github", "wordpress", "ai-engines", "webhooks"]
  );
  const ai = integrations.find((item) => item.key === "ai-engines");
  assert.equal(ai.status, "down");
  assert.match(ai.detail, /^ChatGPT \(last error: 429\) answered none/);
  assert.equal(integrations.find((item) => item.key === "webhooks").status, "down");
  const html = statusHtml("https://seofixkit.com", {
    ok: true,
    summary: "All systems working",
    checkedAt: new Date(now).toISOString(),
    components: [],
    integrations
  });
  assert.match(html, /2 integrations delayed/);
  assert.match(html, /GitHub pull requests/);
});

test("the status page says how many days of checks it has and only quotes a recent last audit", async () => {
  const { statusHtml } = await import("../worker/routes/status.js");
  const now = Date.now();
  const day = (ago) => new Date(now - ago * 86_400_000).toISOString();
  const rows = Array.from({ length: 8 }, (_, ago) => ({ checked_at: day(ago), ok: 1, down: "" }));
  const history = summarizeStatusChecks(rows, now);
  assert.equal(history.daysCovered, 8);
  assert.equal(history.since, day(7).slice(0, 10));
  const base = { ok: true, summary: "All systems working", checkedAt: day(0), components: [] };
  const recent = statusHtml("https://seofixkit.com", { ...base, lastAuditCompletedAt: day(1) }, history);
  assert.match(recent, /Since \d{1,2} \w+ \d{4} \(8 days of checks\): 100% of checks passed/);
  assert.doesNotMatch(recent, /Last 90 days/);
  assert.equal(recent.match(/class="status-day /g).length, 8, "only the days with checks are drawn");
  assert.doesNotMatch(recent, /no data/);
  assert.match(recent, /No incidents since/);
  assert.match(recent, /The last site audit finished 24 hours ago\./);
  const stale = statusHtml("https://seofixkit.com", { ...base, lastAuditCompletedAt: day(174) }, history);
  assert.doesNotMatch(stale, /last site audit finished/);
  const full = summarizeStatusChecks(
    Array.from({ length: 90 }, (_, ago) => ({ checked_at: day(ago), ok: 1, down: "" })),
    now
  );
  const fullHtml = statusHtml("https://seofixkit.com", base, full);
  assert.match(fullHtml, /Last 90 days: 100% of checks passed/);
  assert.equal(fullHtml.match(/class="status-day /g).length, 90);
});
