import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { after, before, test } from "node:test";
import fc from "fast-check";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { classifyBrowserLaunchError, pageSpeedFailureReason, retryOnceOnTransient } from "../shared/failure-modes.js";
import {
  enqueueAuditJob,
  processAuditJob,
  resumeStaleQueuedAuditJobs,
  sendWithBackoff
} from "../worker/routes/audits.js";
import { sweepInterruptedFixApplications } from "../worker/routes/cms-fixes.js";
import { runIsolatedSteps } from "../worker/lib/server-errors.js";
import { freshState } from "../worker/lib/uptime.js";
import { deleteInBatches } from "../worker/lib/db.js";
import { runMetaTemplates } from "../worker/lib/meta-templates.js";
import { ownerReportRow } from "../worker/lib/report-data.js";
import { CRON_LANES, runScheduledTasks, scheduledLanes, scheduledTasks } from "../worker/lib/scheduled.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const MINUTE = 60_000;
const ago = (minutes) => new Date(Date.now() - minutes * MINUTE).toISOString();
const jobId = (index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const REPORT = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));

function seedJob(db, id, fields = {}) {
  db.seed("audit_jobs", {
    id,
    owner_email: OWNER,
    owner_session_hash: "s",
    access_mode: "self-serve",
    target_url: REPORT.url,
    target_host: "acme-widgets.example",
    status: "queued",
    max_pages: 1,
    created_at: ago(0),
    updated_at: ago(0),
    expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    ...fields
  });
}

test("browser launch errors: only 429 and capacity errors count as busy", () => {
  for (const message of [
    "Unable to create new browser: code: 429: message: Too many requests",
    "Too many concurrent browser sessions",
    "Rate limited, try again",
    "No browser available"
  ]) {
    assert.equal(classifyBrowserLaunchError(new Error(message)), "busy", message);
  }
  assert.equal(classifyBrowserLaunchError(Object.assign(new Error("nope"), { status: 429 })), "busy");
  for (const message of [
    "Browser time limit exceeded for today",
    "Account daily limit reached (429)",
    "BROWSER binding is not configured",
    "Unauthorized",
    "Cannot read properties of undefined (reading 'launch')",
    ""
  ]) {
    assert.equal(classifyBrowserLaunchError(new Error(message)), "fatal", message);
  }
  fc.assert(
    fc.property(fc.string(), (text) => {
      const kind = classifyBrowserLaunchError(new Error(`${text} for today 429`));
      assert.equal(kind, "fatal", "an account-level limit is never retried as busy");
    })
  );
});

test("property: a queue send is retried with growing waits and gives up after the last one", async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 0, max: 6 }), async (failures) => {
      let calls = 0;
      const waits = [];
      const result = await sendWithBackoff(
        async () => {
          calls += 1;
          if (calls <= failures) throw new Error("queue down");
        },
        { sleep: async (ms) => void waits.push(ms) }
      );
      assert.equal(result.ok, failures <= 2);
      assert.equal(calls, Math.min(failures + 1, 3));
      assert.deepEqual(
        waits,
        [...waits].sort((a, b) => a - b)
      );
    })
  );
});

test("a failed queue send leaves the job queued, never runs it inline, and stops the rest of the tick", async () => {
  const db = createTestD1();
  seedJob(db, jobId(1));
  seedJob(db, jobId(2));
  let sends = 0;
  const env = {
    WAITLIST_DB: db,
    AUDIT_QUEUE: {
      async send() {
        sends += 1;
        throw new Error("Queue send failed: 503");
      }
    }
  };
  const tick = { queueDown: false };
  const noSleep = async () => {};
  assert.equal(await enqueueAuditJob(env, null, jobId(1), "https://seofixkit.com", { tick, sleep: noSleep }), false);
  assert.equal(sends, 3, "retried before giving up");
  assert.equal(tick.queueDown, true);
  assert.equal(await enqueueAuditJob(env, null, jobId(2), "https://seofixkit.com", { tick, sleep: noSleep }), false);
  assert.equal(sends, 3, "the tick stops sending once the queue is down");
  assert.deepEqual(
    db.rows("SELECT status, started_at FROM audit_jobs ORDER BY id").map((row) => row.status),
    ["queued", "queued"]
  );
  assert.match(db.rows("SELECT path FROM server_errors")[0].path, /^audit-queue:/);
});

test("the queued sweeper resends at most 20 a tick, skips fresh markers, fails jobs past the max age, and never runs inline", async () => {
  const db = createTestD1();
  for (let index = 0; index < 30; index += 1) seedJob(db, jobId(index), { created_at: ago(30), updated_at: ago(30) });
  seedJob(db, jobId(40), { created_at: ago(30), updated_at: ago(30), enqueued_at: ago(1) });
  seedJob(db, jobId(41), { created_at: ago(13 * 60), updated_at: ago(13 * 60) });
  assert.equal(await resumeStaleQueuedAuditJobs({ WAITLIST_DB: db }), 0, "no queue, no inline run");
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM audit_jobs WHERE status = 'running'")[0].n, 0);
  assert.match(db.rows("SELECT error FROM audit_jobs WHERE id = ?", jobId(41))[0].error, /queue was unavailable/);

  const sent = [];
  const env = { WAITLIST_DB: db, AUDIT_QUEUE: { send: async (message) => void sent.push(message) } };
  assert.equal(await resumeStaleQueuedAuditJobs(env), 20);
  assert.ok(!sent.some((message) => message.jobId === jobId(40)), "a job enqueued a minute ago is left alone");
  assert.ok(sent.every((message) => message.enqueuedAt));
  const again = sent.length;
  await resumeStaleQueuedAuditJobs(env);
  assert.equal(sent.length - again, 10, "the next tick sends only the ones not just re-sent");
});

test("a duplicate queue message for a busy owner does not re-queue itself", async () => {
  const db = createTestD1();
  seedJob(db, jobId(50), { status: "running", started_at: ago(1) });
  seedJob(db, jobId(51), { status: "running", started_at: ago(1) });
  seedJob(db, jobId(52), { enqueued_at: "2026-12-06T00:00:02.000Z" });
  const sent = [];
  const env = { WAITLIST_DB: db, AUDIT_QUEUE: { send: async (message) => void sent.push(message) } };
  await processAuditJob(env, jobId(52), { enqueuedAt: "2026-12-06T00:00:01.000Z" });
  assert.equal(sent.length, 0, "an older copy is dropped");
  await processAuditJob(env, jobId(52), { enqueuedAt: "2026-12-06T00:00:02.000Z" });
  assert.equal(sent.length, 1, "the current copy waits and retries");
});

test("property: every isolated step runs even when others throw, and each failure is logged", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(fc.boolean(), { minLength: 1, maxLength: 10 }), async (throws) => {
      const db = createTestD1();
      const ran = [];
      const failed = await runIsolatedSteps(
        { WAITLIST_DB: db },
        "post-audit:job",
        throws.map((fails, index) => [
          `step${index}`,
          async () => {
            ran.push(index);
            if (fails) throw new Error(`step ${index} broke`);
          }
        ])
      );
      assert.deepEqual(
        ran,
        throws.map((_, index) => index)
      );
      assert.deepEqual(
        failed,
        throws.flatMap((fails, index) => (fails ? [`step${index}`] : []))
      );
      assert.equal(db.rows("SELECT COUNT(*) AS n FROM server_errors")[0].n, failed.length);
    }),
    { numRuns: 30 }
  );
});

test("a D1 error on the schedule update still lets Fix Pack delivery and the webhook run", async () => {
  const db = createTestD1();
  const id = "8b5c1f8e-3f0a-4c1e-9b8a-1d2e3f4a5b6d";
  db.seed("audit_schedules", {
    id: "sched-1",
    owner_email: OWNER,
    target_url: REPORT.url,
    target_host: "acme-widgets.example",
    status: "active",
    created_at: ago(0),
    updated_at: ago(0),
    next_run_at: ago(0)
  });
  seedJob(db, id, { schedule_id: "sched-1" });
  const seen = [];
  db.beforeStatement = (sql) => {
    seen.push(sql);
    if (/UPDATE audit_schedules\s+SET last_report_id/.test(sql)) throw new Error("D1_ERROR: Network connection lost.");
  };
  await processAuditJob({ WAITLIST_DB: db }, id, {
    runAudit: async () => structuredClone(REPORT),
    privateAddressResolver: async () => false
  });
  db.beforeStatement = null;
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", id)[0].status, "completed");
  const failedAt = seen.findIndex((sql) => /SET last_report_id/.test(sql));
  assert.ok(failedAt > 0);
  assert.ok(
    seen.slice(failedAt).some((sql) => /FROM fix_requests WHERE owner_email = \? AND target_host/.test(sql)),
    "Fix Pack auto-delivery still ran"
  );
  assert.ok(
    seen.slice(failedAt).some((sql) => /FROM api_webhooks/.test(sql)),
    "audit.completed still ran"
  );
  assert.match(db.rows("SELECT path FROM server_errors")[0].path, /post-audit:.*:scheduleUpdate/);
});

test("property: the fix-application sweeper fails only 'applying' rows older than 15 minutes and keeps their changes", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(
        fc.record({
          status: fc.constantFrom("applying", "applied", "failed", "rolled_back"),
          age: fc.integer({ min: 0, max: 120 })
        }),
        { maxLength: 12 }
      ),
      async (rows) => {
        const db = createTestD1();
        const now = Date.now();
        rows.forEach((row, index) =>
          db.insert("fix_applications", {
            id: `app-${index}`,
            owner_email: OWNER,
            report_id: "r",
            connection_id: "c",
            provider: "wordpress",
            site_host: "example.com",
            status: row.status,
            changes_json: `[{"op":${index}}]`,
            created_at: new Date(now - row.age * MINUTE).toISOString(),
            updated_at: new Date(now - row.age * MINUTE).toISOString()
          })
        );
        await sweepInterruptedFixApplications({ WAITLIST_DB: db }, { now });
        const after = db.rows("SELECT id, status, error, changes_json FROM fix_applications ORDER BY rowid");
        rows.forEach((row, index) => {
          const stuck = row.status === "applying" && row.age > 15;
          assert.equal(after[index].status, stuck ? "partially_applied" : row.status);
          if (stuck) assert.match(after[index].error, /interrupted/);
          assert.equal(after[index].changes_json, `[{"op":${index}}]`);
        });
      }
    ),
    { numRuns: 30 }
  );
});

test("stale uptime state keeps the alert flag and only resets the fail counters", () => {
  const now = new Date().toISOString();
  const stored = {
    id: "s",
    uptime_checked_at: ago(8 * 60),
    uptime_status: "down",
    uptime_fail_count: 7,
    uptime_first_fail_at: ago(9 * 60),
    uptime_down_since: ago(9 * 60),
    uptime_alerted: "down"
  };
  const state = freshState(stored, now);
  assert.equal(state.uptime_alerted, "down", "no second down email, and recovery still sends back-up");
  assert.equal(state.uptime_status, "down");
  assert.equal(state.uptime_down_since, stored.uptime_down_since);
  assert.equal(state.uptime_fail_count, 0);
  assert.equal(state.uptime_first_fail_at, null);
  assert.equal(
    freshState({ ...stored, uptime_checked_at: ago(90) }, now).uptime_fail_count,
    7,
    "a 90 min gap is not stale"
  );
});

test("two overlapping meta-template runs claim a site once", async () => {
  const db = createTestD1();
  db.seed("meta_template_sets", {
    owner_email: OWNER,
    site_host: "acme-widgets.example",
    report_id: "r",
    templates_json: "[]",
    auto_apply: 1,
    connection_id: "conn-1",
    created_at: ago(0),
    updated_at: ago(0)
  });
  const deps = { unlocked: async () => true, apply: async () => assert.fail("no report, nothing to apply") };
  const [first, second] = await Promise.all([
    runMetaTemplates({ WAITLIST_DB: db }, deps),
    runMetaTemplates({ WAITLIST_DB: db }, deps)
  ]);
  assert.equal(first.length + second.length, 1);
});

test("cleanup deletes in limited batches and stops after the per-table cap", async () => {
  const db = createTestD1();
  for (let index = 0; index < 25; index += 1) {
    db.insert("server_errors", { created_at: ago(20_000), method: "GET", path: "/", message: "x" });
  }
  db.insert("server_errors", { created_at: ago(1), method: "GET", path: "/", message: "fresh" });
  const env = { WAITLIST_DB: db };
  const cutoff = ago(7 * 24 * 60);
  assert.equal(
    await deleteInBatches(env, "server_errors", "created_at < ?", [cutoff], { batchRows: 4, maxBatches: 3 }),
    12
  );
  assert.equal(
    await deleteInBatches(env, "server_errors", "created_at < ?", [cutoff], { batchRows: 10, maxBatches: 5 }),
    13
  );
  assert.deepEqual(
    db.rows("SELECT message FROM server_errors").map((row) => row.message),
    ["fresh"]
  );
});

test("every cron lane is a configured trigger, and each scheduled job runs in exactly one lane", async () => {
  const config = fs.readFileSync(new URL("../cloudflare.config.ts", import.meta.url), "utf8");
  const triggers = [...config.matchAll(/triggers\.scheduled\(\{ schedule: "([^"]+)" \}\)/g)].map((match) => match[1]);
  assert.deepEqual(triggers.sort(), Object.keys(CRON_LANES).sort());
  const lanes = scheduledLanes({}, { data: [["extra", () => {}]] });
  const names = Object.values(lanes)
    .flat()
    .map(([name]) => name);
  assert.equal(new Set(names).size, names.length, "no job runs twice per 15 minutes");
  assert.deepEqual(new Set(Object.values(CRON_LANES)), new Set(Object.keys(lanes)));
  assert.equal(scheduledTasks({}, "unknown").length, names.length - 1, "an unknown trigger runs every job");
  const ran = [];
  let now = 0;
  await runScheduledTasks(
    { WAITLIST_DB: createTestD1() },
    [
      ["first", () => void ((now += 10), ran.push("first"))],
      ["second", () => void ran.push("second")]
    ],
    { budgetMs: 5, clock: () => now }
  );
  assert.deepEqual(ran, ["first"], "a lane that used its budget leaves the rest for the next tick");
});

test("a missing report blob is a 409 with a reason, and a flaky R2 read is retried then becomes a 503", async () => {
  const db = createTestD1();
  db.seed("audit_reports", {
    id: "acme-report-0009",
    url: REPORT.url,
    origin: REPORT.origin,
    score: 50,
    report_json: "r2:reports/acme-report-0009.json",
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    created_at: ago(0),
    updated_at: ago(0),
    expires_at: null
  });
  const access = { ownerEmail: OWNER };
  const missing = { WAITLIST_DB: db, REPORTS: { get: async () => null } };
  await assert.rejects(ownerReportRow(missing, "acme-report-0009", access), (error) => {
    assert.equal(error.httpStatus, 409);
    assert.equal(error.code, "REPORT_DATA_UNAVAILABLE");
    return true;
  });
  assert.match(db.rows("SELECT path FROM server_errors")[0].path, /report-blob-missing:acme-report-0009/);
  let reads = 0;
  const flakyOnce = {
    WAITLIST_DB: db,
    REPORTS: {
      get: async () => {
        reads += 1;
        if (reads === 1) throw new Error("R2 503");
        return { text: async () => JSON.stringify({ url: REPORT.url }) };
      }
    }
  };
  assert.ok((await ownerReportRow(flakyOnce, "acme-report-0009", access)).report_json);
  const down = { WAITLIST_DB: db, REPORTS: { get: async () => Promise.reject(new Error("R2 503")) } };
  await assert.rejects(ownerReportRow(down, "acme-report-0009", access), (error) => error.httpStatus === 503);
});

test("PageSpeed retries once on 429 or 5xx and explains the failure in plain words", async () => {
  for (const [first, second, calls] of [
    [429, 200, 2],
    [503, 200, 2],
    [404, 200, 1],
    [200, 200, 1]
  ]) {
    const statuses = [first, second];
    let made = 0;
    const result = await retryOnceOnTransient(async () => ({ status: statuses[made++] }), { sleep: async () => {} });
    assert.equal(made, calls, `${first}`);
    assert.equal(result.status, statuses[calls - 1]);
  }
  assert.doesNotMatch(pageSpeedFailureReason(429), /HTTP/);
  assert.match(pageSpeedFailureReason(429), /too busy/);
  assert.match(pageSpeedFailureReason(502), /Google's side/);
});

let server;
let origin;
const PAGES = 10;

function sitePage(index) {
  const links = Array.from({ length: PAGES }, (_, other) => `<a href="/p${other}">Page ${other}</a>`).join(" ");
  return `<!doctype html><html lang="en"><head><title>Page ${index} of the crash test site</title></head>
<body><h1>Page ${index}</h1><p>${"Plain words about this page. ".repeat(30)}</p>${links}</body></html>`;
}

before(async () => {
  server = http.createServer((request, response) => {
    const match = /^\/p?(\d*)$/.exec(request.url || "");
    response.writeHead(match ? 200 : 404, { "content-type": match ? "text/html; charset=utf-8" : "text/plain" });
    response.end(match ? sitePage(Number(match[1] || 0)) : "missing");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

function crashingBrowser(rendersBeforeCrash) {
  let renders = 0;
  let connected = true;
  return {
    isConnected: () => connected,
    async newPage() {
      if (!connected) throw new Error("Protocol error: Target closed.");
      let html = "";
      let finalUrl = "";
      return {
        async goto(url) {
          renders += 1;
          if (renders > rendersBeforeCrash) {
            connected = false;
            throw new Error("Protocol error (Page.navigate): Target closed.");
          }
          const response = await fetch(url);
          html = await response.text();
          finalUrl = response.url;
          return { status: () => response.status };
        },
        async evaluate(fn, ...args) {
          if (args.length) return true;
          return { source: "rendered-dom", ...extractStaticFacts(html, finalUrl) };
        },
        async close() {}
      };
    },
    async close() {}
  };
}

const engineFor = (launchBrowser) =>
  createAuditEngine({
    launchBrowser,
    pagespeedDisabled: true,
    allowLocalAudits: true,
    clock: { now: () => Date.UTC(2026, 0, 1), sleep: async () => {} }
  });
const crawlOptions = { maxPages: 20, pageSpeed: false, renderAllPages: true, skipCompetitors: true };

test("a browser that dies mid-crawl is relaunched once and the crawl still covers every page", async () => {
  let launches = 0;
  const report = await engineFor(async () => crashingBrowser(++launches === 1 ? 3 : 1000)).auditUrl(
    `${origin}/`,
    crawlOptions
  );
  assert.equal(launches, 2);
  assert.equal(report.pages.length, PAGES + 1);
  assert.equal(report.partial, undefined);
});

test("a browser that dies and cannot be relaunched gives a partial report that says how many pages are missing", async () => {
  let launches = 0;
  const report = await engineFor(async () => {
    launches += 1;
    if (launches > 1) throw new Error("Too many concurrent browsers");
    return crashingBrowser(3);
  }).auditUrl(`${origin}/`, crawlOptions);
  assert.ok(report.pages.length < PAGES + 1);
  assert.equal(report.partial?.reason, "browser-lost");
  const warning = report.warnings.find((item) => /could not be loaded/.test(item.title));
  assert.ok(warning, "the report says pages are missing");
  assert.match(warning.body, /stopped responding/);
});

test("a launch error that is not about capacity fails at once with a clear message, even on a site that answers", async () => {
  const reachable = `${origin}/`;
  await assert.rejects(
    engineFor(async () => {
      throw new Error("BROWSER binding is not configured");
    }).auditUrl(reachable, crawlOptions),
    (error) =>
      error.code === "BROWSER_LAUNCH_FAILED" &&
      error.message === "The check couldn’t run right now. Try again in a minute." &&
      /BROWSER binding/.test(error.cause?.message)
  );
  await assert.rejects(
    engineFor(async () => {
      throw new Error("code: 429: Too many requests");
    }).auditUrl(reachable, crawlOptions),
    (error) => error.code === "BROWSER_BUSY"
  );
});

test("AI visibility runs last in the data lane and is handed the lane's deadline", async () => {
  const data = scheduledLanes({}, { data: [["extra", () => {}]] }).data.map(([name]) => name);
  assert.equal(data.at(-1), "runAiVisibility", "a slow AI vendor can't push rank checks or exports out of the tick");
  assert.ok(data.indexOf("queueDailyRankChecks") < data.indexOf("runAiVisibility"));
  assert.ok(data.indexOf("runBigQueryExports") < data.indexOf("runAiVisibility"));
  const seen = [];
  await runScheduledTasks({ WAITLIST_DB: createTestD1() }, [["task", (_env, lane) => void seen.push(lane?.stopAt)]], {
    budgetMs: 60_000,
    clock: () => 1_000
  });
  assert.deepEqual(seen, [61_000]);
});
