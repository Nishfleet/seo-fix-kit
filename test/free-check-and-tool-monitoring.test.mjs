import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { serviceStatus, statusHtml } from "../worker/routes/status.js";
import {
  outcomeBucket,
  recordToolOutcome,
  toolOutcomeAlerts,
  toolOutcomeSummary
} from "../worker/lib/tool-outcomes.js";
import { runPageCheck } from "../worker/routes/public-check.js";
import { createTestD1 } from "./support/d1.mjs";

const REPORT = JSON.parse(readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));

const MINUTE = 60_000;

const quiet = async (run) => {
  const lines = [];
  const { log, error } = console;
  console.log = (line) => lines.push({ level: "log", line });
  console.error = (line) => lines.push({ level: "error", line });
  try {
    await run();
  } finally {
    Object.assign(console, { log, error });
  }
  return lines;
};

async function record(db, tool, outcome, times = 1, at = Date.now()) {
  await quiet(async () => {
    for (let index = 0; index < times; index += 1)
      await recordToolOutcome({ WAITLIST_DB: db }, { tool, outcome, ms: 120, host: "shop.example", now: at });
  });
}

const workingEnv = (db) => ({
  WAITLIST_DB: db,
  BROWSER: {},
  AUDIT_QUEUE: {},
  REPORTS: {},
  SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
  EMAIL: { send: async () => ({}) }
});

const part = (status, key) => status.components.find((component) => component.key === key);

async function synthetic(db, name, results) {
  for (const [index, ok] of results.entries())
    await db
      .prepare(`INSERT INTO synthetic_checks (check_name, ok, duration_ms, detail, created_at) VALUES (?, ?, 0, '', ?)`)
      .bind(name, ok ? 1 : 0, new Date(Date.now() - (results.length - index) * 15 * MINUTE).toISOString())
      .run();
}

test("each run logs one structured line with a hashed host and adds to its 10-minute counter", async () => {
  const db = createTestD1();
  const at = Date.parse("2026-12-23T10:47:12Z");
  const lines = await quiet(async () => {
    await recordToolOutcome(
      { WAITLIST_DB: db },
      { tool: "redirect-checker", outcome: "ok", ms: 80, host: "shop.example", now: at }
    );
    await recordToolOutcome(
      { WAITLIST_DB: db },
      { tool: "redirect-checker", outcome: "ok", ms: 40, host: "shop.example", now: at }
    );
    await recordToolOutcome({ WAITLIST_DB: db }, { tool: "redirect-checker", outcome: "timeout", ms: 12000, now: at });
    await recordToolOutcome({ WAITLIST_DB: db }, { tool: "Bad Tool!", outcome: "ok", now: at });
    await recordToolOutcome({ WAITLIST_DB: db }, { tool: "redirect-checker", outcome: "exploded", now: at });
  });
  assert.equal(outcomeBucket(at), "2026-12-23T10:40");
  assert.deepEqual(db.rows("SELECT bucket, tool, outcome, count, total_ms FROM tool_outcomes ORDER BY outcome"), [
    { bucket: "2026-12-23T10:40", tool: "redirect-checker", outcome: "ok", count: 2, total_ms: 120 },
    { bucket: "2026-12-23T10:40", tool: "redirect-checker", outcome: "timeout", count: 1, total_ms: 12000 }
  ]);
  assert.deepEqual(
    lines.map((entry) => entry.level),
    ["log", "log", "error"]
  );
  const first = JSON.parse(lines[0].line);
  assert.deepEqual(Object.keys(first), ["event", "tool", "outcome", "durationMs", "hostHash"]);
  assert.equal(first.event, "tool_outcome");
  assert.match(first.hostHash, /^[0-9a-f]{16}$/);
  assert.doesNotMatch(lines[0].line, /shop\.example/);
});

test("a broken database never breaks the check that is being counted", async () => {
  const lines = await quiet(() =>
    recordToolOutcome(
      { WAITLIST_DB: { prepare: () => ({ bind: () => ({ run: async () => Promise.reject(new Error("D1 down")) }) }) } },
      { tool: "page-check", outcome: "ok" }
    )
  );
  assert.ok(lines.some((entry) => entry.level === "error" && /not recorded/.test(entry.line)));
});

test("ops are alerted when most of a tool's checks failed in the last hour, but not for bad input or few failures", async () => {
  const db = createTestD1();
  await record(db, "redirect-checker", "private", 6);
  await record(db, "redirect-checker", "ok", 2);
  await record(db, "indexability-checker", "unreachable", 4);
  await record(db, "http-header-checker", "site", 9);
  await record(db, "http-header-checker", "invalid", 9);
  await record(db, "core-web-vitals", "timeout", 9, Date.now() - 3 * 60 * MINUTE);
  assert.deepEqual(await toolOutcomeAlerts({ WAITLIST_DB: db }), [
    {
      key: "tool-failures-redirect-checker",
      line: "Free tool redirect-checker: 6 of 8 checks failed in the last hour (private 6)."
    }
  ]);
  const summary = await toolOutcomeSummary({ WAITLIST_DB: db });
  assert.deepEqual(summary[0], { tool: "http-header-checker", ok: 0, failed: 0, other: 18, failures: "" });
  assert.deepEqual(
    summary.find((row) => row.tool === "core-web-vitals"),
    { tool: "core-web-vitals", ok: 0, failed: 9, other: 0, failures: "timeout 9" }
  );
});

test("the status page says page checks aren't working when most free checks in the last hour failed on our side", async () => {
  const db = createTestD1();
  const env = workingEnv(db);
  assert.equal(part(await serviceStatus(env), "audits").status, "operational");
  await record(db, "page-check", "site", 10);
  await record(db, "page-check", "failed", 3);
  await record(db, "page-check", "ok", 4);
  assert.equal(part(await serviceStatus(env), "audits").status, "operational");
  await record(db, "page-check", "busy", 2);
  const status = await serviceStatus(env);
  assert.equal(part(status, "audits").status, "down");
  assert.match(part(status, "audits").detail, /Most free page checks in the last hour failed on our side/);
  assert.equal(status.ok, false);
  assert.match(statusHtml("https://seofixkit.com", status), /Page checks and site audits[\s\S]*?Not working/);
});

test("the free tools part goes down when most live checks failed, whatever the bindings say", async () => {
  const db = createTestD1();
  const env = workingEnv(db);
  assert.equal(part(await serviceStatus(env), "tools").status, "operational");
  await record(db, "redirect-checker", "private", 3);
  await record(db, "ai-crawler-checker", "unreachable", 3);
  await record(db, "indexability-checker", "ok", 5);
  await record(db, "page-check", "failed", 20, Date.now() - 2 * 60 * MINUTE);
  const status = await serviceStatus(env);
  assert.equal(part(status, "tools").name, "Free SEO tools");
  assert.equal(part(status, "tools").status, "down");
  assert.equal(part(status, "audits").status, "operational");
});

test("a part whose synthetic check failed twice in a row is down, and one recovered run brings it back", async () => {
  const db = createTestD1();
  const env = workingEnv(db);
  await synthetic(db, "public-check", [true, false, false]);
  await synthetic(db, "sign-in", [false, true]);
  await synthetic(db, "mcp", [true]);
  const status = await serviceStatus(env);
  assert.equal(part(status, "audits").status, "down");
  assert.match(part(status, "audits").detail, /free page check failed our last two checks/);
  assert.equal(part(status, "sign-in").status, "operational");
  assert.equal(part(status, "website").status, "operational");
  await synthetic(db, "public-check", [true]);
  assert.equal(part(await serviceStatus(env), "audits").status, "operational");
});

test("synthetic failures older than an hour don't hold a part down", async () => {
  const db = createTestD1();
  for (const minutes of [90, 75])
    await db
      .prepare(`INSERT INTO synthetic_checks (check_name, ok, duration_ms, detail, created_at) VALUES (?, 0, 0, '', ?)`)
      .bind("sign-in", new Date(Date.now() - minutes * MINUTE).toISOString())
      .run();
  assert.equal(part(await serviceStatus(workingEnv(db)), "sign-in").status, "operational");
});

test("a free page check is counted by what happened: bad input, a site fault, our failure or a result", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
  const check = (url, audit) =>
    runPageCheck(
      new Request("https://seofixkit.com/api/public-check", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.8" },
        body: JSON.stringify({ url })
      }),
      env,
      { teaser: false, quotaChecks: async () => [], audit }
    );
  try {
    await quiet(async () => {
      assert.equal((await check("not a url")).status, 400);
      const crashed = await check("https://shop.example/", async () => {
        throw new TypeError("Cannot read properties of undefined (reading 'acquire')");
      });
      assert.equal(crashed.status, 503);
      assert.equal((await crashed.json()).code, "CHECK_FAILED");
      const gone = await check("https://shop.example/", async () => {
        throw new Error("net::ERR_CONNECTION_REFUSED");
      });
      assert.equal(gone.status, 422);
      assert.equal((await gone.json()).code, "CONNECTION_REFUSED");
      assert.equal((await check("https://shop.example/", async () => REPORT)).status, 200);
    });
  } finally {
    globalThis.fetch = real;
  }
  const counted = Object.fromEntries(
    db.rows("SELECT outcome, count FROM tool_outcomes WHERE tool = 'page-check'").map((row) => [row.outcome, row.count])
  );
  assert.deepEqual(counted, { invalid: 1, failed: 1, site: 1, ok: 1 });
});

test("a free page check that runs past its deadline, finds no free browser or is paused is counted as such", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
  const check = (options) =>
    runPageCheck(
      new Request("https://seofixkit.com/api/public-check", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" },
        body: JSON.stringify({ url: "https://shop.example/" })
      }),
      env,
      { teaser: false, ...options }
    );
  try {
    await quiet(async () => {
      const slow = await check({ quotaChecks: async () => [], deadlineMs: 20, audit: () => new Promise(() => {}) });
      assert.equal(slow.status, 504);
      assert.equal((await slow.json()).code, "TIMEOUT");
      assert.equal((await check({ capacity: async () => ({ ok: false, reason: "busy" }) })).status, 503);
      assert.equal((await check({ capacity: async () => ({ ok: false, reason: "spend" }) })).status, 503);
    });
  } finally {
    globalThis.fetch = real;
  }
  const counted = Object.fromEntries(
    db.rows("SELECT outcome, count FROM tool_outcomes WHERE tool = 'page-check'").map((row) => [row.outcome, row.count])
  );
  assert.deepEqual(counted, { timeout: 1, busy: 1, paused: 1 });
});

test("the status page joins the AI engines it checks with 'and'", async () => {
  const env = {
    ...workingEnv(createTestD1()),
    AI_VISIBILITY_OPENAI_API_KEY: "k",
    AI_VISIBILITY_PERPLEXITY_API_KEY: "k"
  };
  const { integrations } = await serviceStatus(env);
  const engines = integrations.find((entry) => entry.key === "ai-engines");
  assert.equal(engines.detail, "Weekly checks of ChatGPT and Perplexity.");
});
