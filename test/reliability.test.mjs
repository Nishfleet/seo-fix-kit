import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendDailyOpsDigest, sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { statusHtml } from "../worker/routes/status.js";
import {
  heartbeatProblems,
  recordHeartbeats,
  reliabilityAlerts,
  scheduledJobsSummary,
  sliCounts,
  syntheticFailureStreaks
} from "../worker/lib/reliability.js";
import { pushAlertRequest, pushAlertTargets } from "../worker/lib/push-alerts.js";
import { meteredAiFetch, timedBrowser } from "../worker/lib/spend-budget.js";
import { itemCounts, runScheduledTasks } from "../worker/lib/scheduled.js";
import {
  parseGoogleIncidents,
  parseRssIncidents,
  parseStatuspage,
  pollUpstreamStatus,
  readUpstreamStatus
} from "../worker/lib/upstream-status.js";
import { SLOS, budgetRemaining, burnRate, burningWindow, sloSummaryLine } from "../shared/slo.js";
import { estimateAiCostUsd } from "../shared/ai-pricing.js";
import { dodoWebhookSelfTest } from "../shared/dodo.js";
import { checkCronFreshness, plannedChecks, runChecks, syntheticFailures } from "../server/smoke-production.mjs";
import { LANE_NAMES } from "../shared/cron-lanes.js";
import { createTestD1 } from "./support/d1.mjs";

const TOKEN = "ops-test-token-0123456789";
const MINUTE = 60_000;
const iso = (ms) => new Date(ms).toISOString();

function seeded(next) {
  let state = next;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

test("burn rate and error budget stay consistent for any counts", () => {
  const random = seeded(42);
  for (let run = 0; run < 500; run += 1) {
    const total = Math.floor(random() * 1000);
    const good = Math.floor(random() * (total + 1));
    for (const slo of SLOS) {
      const rate = burnRate({ good, total }, slo.target);
      assert.ok(rate >= 0);
      assert.ok(Math.abs(budgetRemaining({ good, total }, slo.target) - (1 - rate)) < 1e-9);
      if (good === total) assert.equal(rate, 0);
      const counts = { fast: { long: { good, total }, short: { good, total } } };
      const burn = burningWindow(slo, counts);
      if (total - good < 2) assert.equal(burn, null);
      if (burn) assert.ok(burn.longRate >= 14.4 && burn.bad >= 2);
    }
  }
  const allBad = { long: { good: 0, total: 4 }, short: { good: 0, total: 1 } };
  assert.equal(burningWindow(SLOS[0], { fast: allBad }).window, "fast");
  assert.match(sloSummaryLine(SLOS[0], { good: 995, total: 1000 }), /99\.50% over 28 days \(target 99\.5%\)/);
  assert.match(sloSummaryLine(SLOS[1], { good: 0, total: 0 }), /no data/);
});

test("the audit SLI counts finished-in-30-minutes as good and late or stuck jobs as bad", async () => {
  const db = createTestD1();
  const now = Date.parse("2026-12-05T12:00:00Z");
  const job = (id, created, status, completed) =>
    db
      .prepare(
        `INSERT INTO audit_jobs (id, owner_email, target_url, target_host, status, created_at, updated_at, completed_at)
          VALUES (?, 'o@example.com', 'https://a.test', 'a.test', ?, ?, ?, ?)`
      )
      .bind(id, status, iso(created), iso(created), completed ? iso(completed) : null)
      .run();
  await job("fast", now - 90 * MINUTE, "completed", now - 80 * MINUTE);
  await job("failed-fast", now - 70 * MINUTE, "failed", now - 69 * MINUTE);
  await job("late", now - 100 * MINUTE, "completed", now - 40 * MINUTE);
  await job("stuck", now - 50 * MINUTE, "queued", null);
  await job("too-new", now - 10 * MINUTE, "queued", null);
  const counts = await sliCounts({ WAITLIST_DB: db }, "audits", now);
  assert.deepEqual(counts.period, { good: 2, total: 4 });
  assert.deepEqual(counts.fast.long, { good: 2, total: 3 });
});

test("the ops report endpoint needs the shared token and feeds the two-in-a-row alert", async () => {
  const db = createTestD1();
  const sent = [];
  const pushed = [];
  const env = {
    WAITLIST_DB: db,
    SYNTHETIC_CHECK_TOKEN: TOKEN,
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    ALERT_NTFY_URL: "https://ntfy.sh/sfk-test-topic",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const post = (token, payload) =>
    app.fetch(
      new Request("https://seofixkit.com/api/ops/report", {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { "x-ops-token": token } : {}) },
        body: JSON.stringify(payload)
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  assert.equal((await post("", { checks: [] })).status, 404);
  assert.equal((await post("wrong-token-wrong-token", { checks: [] })).status, 404);
  assert.equal((await post(TOKEN, { checks: [{ name: "Bad Name!", ok: true }] })).status, 400);
  const failing = { checks: [{ name: "mcp", ok: false, durationMs: 120, detail: "HTTP 500" }] };
  assert.equal((await post(TOKEN, failing)).status, 200);

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    pushed.push({ url: String(url), body: init.body });
    return new Response("ok");
  };
  try {
    await sendUrgentOpsAlerts(env);
    assert.equal(sent.filter((message) => /Synthetic check mcp/.test(message.subject)).length, 0);
    await post(TOKEN, failing);
    await sendUrgentOpsAlerts(env);
    await sendUrgentOpsAlerts(env);
  } finally {
    globalThis.fetch = realFetch;
  }
  const alerts = sent.filter((message) => /Synthetic check mcp failed twice in a row: HTTP 500/.test(message.subject));
  assert.equal(alerts.length, 1);
  assert.equal(pushed.filter((item) => /Synthetic check mcp/.test(item.body)).length, 1);
  assert.equal(pushed[0].url, "https://ntfy.sh/sfk-test-topic");

  assert.equal((await post(TOKEN, { heartbeat: { name: "d1-export", ok: false, error: "job failure" } })).status, 200);
  const beat = db.rows("SELECT name, last_error_at, error FROM ops_heartbeats");
  assert.equal(beat[0].name, "gh:d1-export");
  assert.equal(beat[0].error, "job failure");
});

test("push alerts are off by default and only take https ntfy or Slack webhook URLs", () => {
  assert.deepEqual(pushAlertTargets({}), []);
  assert.deepEqual(
    pushAlertTargets({ ALERT_NTFY_URL: "http://ntfy.sh/x", SLACK_ALERT_WEBHOOK_URL: "https://x.test" }),
    []
  );
  const targets = pushAlertTargets({
    ALERT_NTFY_URL: "https://ntfy.sh/topic",
    SLACK_ALERT_WEBHOOK_URL: "https://hooks.slack.com/services/T/B/C"
  });
  assert.deepEqual(
    targets.map((target) => target.kind),
    ["ntfy", "slack"]
  );
  assert.match(JSON.parse(pushAlertRequest(targets[1], "a <b> & c").body).text, /a &lt;b&gt; &amp; c/);
});

test("synthetic streaks need the latest two results of one check to fail", () => {
  const rows = [
    { check_name: "public-check", ok: 0, created_at: "2026-12-05T10:00:00Z" },
    { check_name: "public-check", ok: 1, created_at: "2026-12-05T10:15:00Z" },
    { check_name: "public-check", ok: 0, created_at: "2026-12-05T10:30:00Z" },
    { check_name: "mcp", ok: 0, created_at: "2026-12-05T10:15:00Z", detail: "x" },
    { check_name: "mcp", ok: 0, created_at: "2026-12-05T10:30:00Z", detail: "y" }
  ];
  assert.deepEqual(syntheticFailureStreaks(rows), [{ name: "mcp", detail: "y" }]);
});

test("heartbeats flag a stopped cron, a job failing for 2 hours and a failing or stale backup", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const problems = heartbeatProblems(
    [
      {
        name: "cron:sendLifecycleEmails",
        last_ok_at: iso(now - 3 * 60 * MINUTE),
        last_error_at: iso(now - 2 * 60 * MINUTE),
        error: "boom",
        updated_at: iso(now - 2 * 60 * MINUTE)
      },
      { name: "gh:d1-export", last_ok_at: iso(now - 9 * 24 * 60 * MINUTE), last_error_at: "", error: "" }
    ],
    now
  );
  assert.deepEqual(
    problems.map((problem) => problem.key),
    ["cron-stopped", "job-stalled-sendLifecycleEmails", "backup-stale"]
  );
  assert.deepEqual(
    heartbeatProblems(
      [{ name: "cron:x", last_ok_at: iso(now - MINUTE), last_error_at: "", error: "", updated_at: iso(now - MINUTE) }],
      now
    ),
    []
  );
});

test("each scheduled run writes a heartbeat per task", async () => {
  const db = createTestD1();
  await assert.rejects(
    runScheduledTasks({ WAITLIST_DB: db }, [
      ["good", async () => {}],
      [
        "bad",
        async () => {
          throw new Error("nope");
        }
      ]
    ]),
    /bad/
  );
  const rows = db.rows("SELECT name, last_ok_at != '' AS ok, error FROM ops_heartbeats ORDER BY name");
  assert.deepEqual(rows, [
    { name: "cron:bad", ok: 0, error: "nope" },
    { name: "cron:good", ok: 1, error: "" }
  ]);
  await recordHeartbeats({ WAITLIST_DB: db }, [{ name: "cron:bad", ok: true }]);
  assert.equal(db.rows("SELECT error FROM ops_heartbeats WHERE name = 'cron:bad'")[0].error, "nope");
});

test("AI calls are metered into vendor_spend at their real cost once the answer comes back", async () => {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    AI_SPEND_DAILY_USD: "10",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const payload = { usage: { input_tokens: 10_000, output_tokens: 2_000 }, content: [] };
  const fetcher = meteredAiFetch(env, "post-stack", async () => Response.json(payload));
  const init = { method: "POST", body: JSON.stringify({ model: "claude-opus-5-5" }) };
  const response = await fetcher("https://api.anthropic.com/v1/messages", init);
  assert.deepEqual(await response.json(), payload);
  await fetcher("https://api.anthropic.com/v1/messages", init);
  await fetcher("https://api.anthropic.com/v1/messages", init);
  const rows = db.rows("SELECT owner_email, vendor, calls, usd FROM vendor_spend");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].owner_email, "*ai");
  assert.equal(rows[0].vendor, "anthropic:post-stack");
  assert.equal(rows[0].calls, 3);
  assert.ok(Math.abs(rows[0].usd - 3 * 0.08) < 1e-9);
  assert.equal(sent.length, 0, "well under the ceiling, so no alert");
  await meteredAiFetch(env, "x", async () => Response.json(payload))("https://example.com/v1", init);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM vendor_spend")[0].n, 1, "other hosts are not metered");
});

test("AI cost estimates are never negative and grow with tokens", () => {
  const random = seeded(7);
  const cases = [
    ["anthropic", "claude-opus-5-5", (i, o) => ({ usage: { input_tokens: i, output_tokens: o } })],
    ["openai", "gpt-5-mini", (i, o) => ({ usage: { input_tokens: i, output_tokens: o }, output: [] })],
    [
      "gemini",
      "gemini-3.5-flash-lite",
      (i, o) => ({ usageMetadata: { promptTokenCount: i, candidatesTokenCount: o } })
    ],
    ["perplexity", "perplexity/sonar", (i, o) => ({ usage: { input_tokens: i, output_tokens: o } })]
  ];
  for (let run = 0; run < 200; run += 1) {
    const input = Math.floor(random() * 100_000);
    const output = Math.floor(random() * 10_000);
    for (const [provider, model, build] of cases) {
      const small = estimateAiCostUsd(provider, model, build(input, output));
      const large = estimateAiCostUsd(provider, model, build(input + 1000, output + 1000));
      assert.ok(small >= 0 && large > small, `${provider} ${input} ${output}`);
    }
  }
  assert.equal(estimateAiCostUsd("nobody", "x", {}), 0);
  const million = { usageMetadata: { promptTokenCount: 1_000_000, candidatesTokenCount: 0 } };
  assert.equal(estimateAiCostUsd("gemini", "gemini-3.5-flash-lite", million), 0.3);
  assert.equal(estimateAiCostUsd("gemini", "gemini-3.8-flash", million), 0.75);
});

test("a timed browser records its open seconds once when it closes", async () => {
  const db = createTestD1();
  let clock = 1_000;
  const browser = {
    closed: 0,
    async close() {
      this.closed += 1;
    }
  };
  timedBrowser({ WAITLIST_DB: db }, browser, () => clock);
  clock += 120_000;
  await browser.close();
  await browser.close();
  const rows = db.rows("SELECT owner_email, vendor, calls, usd FROM vendor_spend");
  assert.equal(rows[0].owner_email, "*browser");
  assert.equal(rows[0].calls, 1);
  assert.ok(Math.abs(rows[0].usd - 0.003) < 1e-9);
});

test("upstream feeds are parsed, stored and shown on /status only when not green", async () => {
  assert.deepEqual(parseStatuspage({ status: { indicator: "none", description: "All Systems Operational" } }, null), {
    indicator: "none",
    description: "All Systems Operational",
    incidents: []
  });
  const google = parseGoogleIncidents([
    { external_desc: "Old", end: "2026-01-01", severity: "high", affected_products: [{ title: "Vertex Gemini API" }] },
    { external_desc: "Unrelated", severity: "high", affected_products: [{ title: "Cloud Bigtable" }] },
    {
      external_desc: "Gemini errors",
      severity: "medium",
      uri: "incidents/abc",
      affected_products: [{ title: "Vertex Gemini API" }]
    }
  ]);
  assert.equal(google.indicator, "minor");
  assert.equal(google.incidents[0].url, "https://status.cloud.google.com/incidents/abc");

  const rss = parseRssIncidents(
    `<rss version="2.0"><item><title>Incident: A &amp;lt; B &amp; C</title><link>https://s.test/1</link><pubDate>${new Date(Date.parse("2026-12-05T11:00:00Z")).toUTCString()}</pubDate></item></rss>`,
    Date.parse("2026-12-05T12:00:00Z")
  );
  assert.equal(rss.incidents[0].name, "A &lt; B & C");
  assert.equal(parseRssIncidents("<html></html>").indicator, "unknown");

  const db = createTestD1();
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    if (url === "https://status.dodopayments.com/rss") {
      const item = (title, at) =>
        `<item><title>${title}</title><link>https://status.dodopayments.com/incidents/1</link><pubDate>${new Date(at).toUTCString()}</pubDate></item>`;
      return new Response(
        `<?xml version="1.0"?><rss version="2.0"><channel>${item("Incident: Checkout is offline", Date.parse("2026-12-05T11:00:00Z"))}${item("Incident: Old", Date.parse("2026-12-01T11:00:00Z"))}${item("Scheduled Maintenance: DB", Date.parse("2026-12-05T11:30:00Z"))}</channel></rss>`
      );
    }
    if (url.includes("status.openai.com/api/v2/status.json")) {
      return Response.json({ status: { indicator: "minor", description: "Partial System Degradation" } });
    }
    if (url.includes("status.openai.com/api/v2/incidents/unresolved.json")) return new Response("", { status: 404 });
    if (url.includes("status.openai.com/api/v2/summary.json")) {
      return Response.json({
        incidents: [{ name: "Elevated errors", impact: "minor", shortlink: "https://x.test/1" }]
      });
    }
    if (url.includes("incidents.json")) return Response.json([]);
    if (url.includes("githubstatus")) return new Response("no", { status: 503 });
    return Response.json({ status: { indicator: "none", description: "All Systems Operational" } });
  };
  const now = Date.parse("2026-12-05T12:00:00Z");
  await pollUpstreamStatus({ WAITLIST_DB: db }, { fetcher, now });
  const firstCalls = calls.length;
  await pollUpstreamStatus({ WAITLIST_DB: db }, { fetcher, now: now + 5 * MINUTE });
  assert.equal(calls.length, firstCalls);
  const upstream = await readUpstreamStatus({ WAITLIST_DB: db });
  assert.equal(upstream.find((row) => row.key === "github").indicator, "unknown");
  const html = statusHtml(
    "https://seofixkit.com",
    { ok: true, summary: "All systems working", checkedAt: iso(now), components: [] },
    null,
    upstream
  );
  assert.match(html, /Providers we depend on/);
  assert.match(html, /Dodo Payments: Checkout is offline/);
  assert.match(html, /OpenAI: Elevated errors/);
  assert.equal(upstream.find((row) => row.key === "dodo").incidents.length, 1);
  assert.doesNotMatch(html, /GitHub:/);
  assert.doesNotMatch(
    statusHtml("https://seofixkit.com", { ok: true, summary: "", checkedAt: iso(now), components: [] }),
    /Providers we depend on/
  );
});

test("the daily digest carries SLO, upstream and spend lines", async () => {
  const db = createTestD1();
  const sent = [];
  await db
    .prepare(
      `INSERT INTO upstream_status (provider, indicator, description, incidents_json, checked_at, changed_at)
        VALUES ('cloudflare', 'minor', 'Minor Service Outage', '[]', ?, ?)`
    )
    .bind(iso(Date.now()), iso(Date.now()))
    .run();
  await sendDailyOpsDigest({
    WAITLIST_DB: db,
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (message) => sent.push(message) }
  });
  const text = JSON.stringify(sent[0]);
  assert.match(text, /Service levels/);
  assert.match(text, /Free page check succeeds: no data/);
  assert.match(text, /Cloudflare \(the whole site\): Minor Service Outage/);
  assert.match(text, /AI providers/);
});

test("the Dodo webhook self-test signs and verifies without exposing the secret", async () => {
  assert.equal(await dodoWebhookSelfTest(""), false);
  assert.equal(await dodoWebhookSelfTest("whsec_" + Buffer.from("secret-key-for-tests").toString("base64")), true);
});

test("the production smoke script checks health fields, the /check page and the MCP challenge", async () => {
  const healthy = {
    "/api/health": () =>
      Response.json({ ok: true, browserRun: true, waitlistDb: true, emailNotifications: true, version: "1" }),
    "/api/deep-health": () =>
      Response.json({
        ok: true,
        bindings: { waitlistDb: true, assets: true },
        billing: { checkoutReady: true, webhookReady: true, webhookSelfTest: true },
        schema: { criticalOk: true }
      }),
    "/check": () => new Response("<h1>Check any page the way a browser sees it.</h1>"),
    "/mcp": () => new Response("", { status: 401, headers: { "www-authenticate": 'Bearer resource_metadata="x"' } }),
    "/.well-known/mcp/server-card.json": () => Response.json({ tools: [{ name: "page_check" }] }),
    "/admin/summary": () => Response.json({ error: "Unauthorized" }, { status: 401 })
  };
  const fetcherFor = (routes) => async (url) => routes[new URL(url).pathname]();
  const ok = await runChecks({ base: "https://seofixkit.com", mode: "deploy", fetcher: fetcherFor(healthy) });
  assert.deepEqual(
    ok.map((result) => [result.name, result.ok]),
    [
      ["health", true],
      ["check-page", true],
      ["mcp", true],
      ["admin", true]
    ]
  );
  const broken = {
    ...healthy,
    "/api/health": () => Response.json({ ok: true, browserRun: false, waitlistDb: true, emailNotifications: true })
  };
  const bad = await runChecks({ base: "https://seofixkit.com", mode: "deploy", fetcher: fetcherFor(broken) });
  assert.equal(bad[0].ok, false);
  assert.match(bad[0].detail, /browserRun/);

  const at = (minute) => new Date(Date.UTC(2026, 11, 5, 10, minute));
  assert.deepEqual(
    plannedChecks("synthetic", {}, at(0)).map(([name]) => name),
    ["cron-freshness", "mcp"]
  );
  assert.deepEqual(
    plannedChecks("synthetic", { OPS_TOKEN: "t", CANARY_EMAIL: "c@example.com" }, at(5)).map(([name]) => name),
    ["cron-freshness", "public-check", "mcp", "sign-in"]
  );
  assert.deepEqual(
    plannedChecks("synthetic", { OPS_TOKEN: "t", CANARY_EMAIL: "c@example.com" }, at(30)).map(([name]) => name),
    ["cron-freshness", "public-check", "mcp"]
  );
});

const cronHealth = (env) =>
  app.fetch(new Request("https://seofixkit.com/api/health/cron"), env, { waitUntil() {}, passThroughOnException() {} });

test("a lane run stamps its start and finish, and each job's beat as that job ends", async () => {
  const db = createTestD1();
  let now = Date.parse("2026-12-05T12:00:00Z");
  const seen = [];
  await runScheduledTasks(
    { WAITLIST_DB: db },
    [
      ["first", () => void (now += MINUTE)],
      [
        "second",
        () => {
          seen.push(db.rows("SELECT name, state FROM ops_heartbeats ORDER BY name"));
          now += MINUTE;
        }
      ]
    ],
    { clock: () => now, lane: "audits" }
  );
  assert.deepEqual(seen[0], [
    { name: "cron:first", state: "ok" },
    { name: "lane:audits", state: "running" }
  ]);
  const lane = db.rows(
    "SELECT state, last_ok_at, updated_at, processed, failed FROM ops_heartbeats WHERE name = 'lane:audits'"
  );
  assert.deepEqual(lane, [{ state: "ok", last_ok_at: iso(now), updated_at: iso(now), processed: 2, failed: 0 }]);
});

test("a job whose items fail above the limit is degraded, not ok, and alerts after 2 hours", async () => {
  const db = createTestD1();
  const start = Date.parse("2026-12-05T09:00:00Z");
  let now = start;
  const run = (result) =>
    runScheduledTasks({ WAITLIST_DB: db }, [["runUptimeChecks", () => result]], { clock: () => now });
  await run(itemCounts(["up", "up", "up", "up", "up", "error"]));
  const row = () =>
    db.rows("SELECT state, processed, failed, error FROM ops_heartbeats WHERE name = 'cron:runUptimeChecks'")[0];
  assert.deepEqual(row(), { state: "ok", processed: 6, failed: 1, error: "" }, "1 of 6 is under the limit");
  now += 15 * MINUTE;
  await run(itemCounts(["error", "error", "up"]));
  assert.deepEqual(row(), { state: "degraded", processed: 3, failed: 2, error: "2 of 3 items failed" });
  now = start + 3 * 60 * MINUTE;
  await run({ processed: 4, failed: 4 });
  const keys = heartbeatProblems(db.rows("SELECT * FROM ops_heartbeats"), now).map((problem) => problem.line);
  assert.deepEqual(keys, [
    "Scheduled job runUptimeChecks has had too many failed items for over 2 hours: 4 of 4 items failed."
  ]);
});

test("a job cut off by the lane budget records cut short, and the lane records the cut", async () => {
  const db = createTestD1();
  let now = Date.parse("2026-12-05T12:00:00Z");
  await runScheduledTasks(
    { WAITLIST_DB: db },
    [
      ["slow", () => void (now += 13 * MINUTE)],
      ["starved", () => assert.fail("must not run")]
    ],
    { clock: () => now, lane: "data" }
  );
  assert.deepEqual(db.rows("SELECT name, state, last_ok_at, last_error_at FROM ops_heartbeats ORDER BY name"), [
    { name: "cron:slow", state: "ok", last_ok_at: iso(now), last_error_at: "" },
    { name: "cron:starved", state: "cut_short", last_ok_at: "", last_error_at: "" },
    { name: "lane:data", state: "cut_short", last_ok_at: iso(now), last_error_at: "" }
  ]);
  const problems = heartbeatProblems(db.rows("SELECT * FROM ops_heartbeats"), now).map((problem) => problem.key);
  assert.deepEqual(problems, ["job-stalled-starved"]);
});

test("a stale cron lane alerts and shows in the admin scheduled jobs summary", async () => {
  const db = createTestD1();
  const now = Date.parse("2026-12-05T12:00:00Z");
  await recordHeartbeats({ WAITLIST_DB: db }, [{ name: "lane:audits", ok: true }], now - 5 * MINUTE);
  await recordHeartbeats({ WAITLIST_DB: db }, [{ name: "lane:data", ok: true }], now - 50 * MINUTE);
  await recordHeartbeats({ WAITLIST_DB: db }, [{ name: "cron:runAiVisibility", ok: false, error: "quota" }], now);
  const summary = await scheduledJobsSummary({ WAITLIST_DB: db }, now);
  assert.deepEqual(
    summary.lanes.filter((lane) => lane.lane === "audits" || lane.lane === "data"),
    [
      { lane: "audits", startedMinutesAgo: 5, finishedMinutesAgo: 5, staleReason: "" },
      {
        lane: "data",
        startedMinutesAgo: 50,
        finishedMinutesAgo: 50,
        staleReason: "cron lane data last started 50 min ago (limit 45)"
      }
    ]
  );
  assert.equal(summary.lanes.find((lane) => lane.lane === "crawls").staleReason, "cron lane crawls has never started");
  assert.deepEqual(
    summary.jobs.map((job) => [job.name, job.state, job.error]),
    [["runAiVisibility", "failed", "quota"]]
  );
  assert.ok(summary.problems.includes("Scheduled work is stale: cron lane data last started 50 min ago (limit 45)."));
  assert.ok(
    !summary.problems.some((line) => /crawls/.test(line)),
    "inside the Worker a lane with no row is not reported; the outside check covers it"
  );
});

test("the cron health endpoint is public, gives only lane names and ages, and fails closed without a database", async () => {
  const db = createTestD1();
  await recordHeartbeats({ WAITLIST_DB: db }, [{ name: "lane:audits", ok: true, error: "secret detail" }]);
  await recordHeartbeats({ WAITLIST_DB: db }, [{ name: "cron:x", ok: false, error: "secret detail" }]);
  const response = await cronHealth({ WAITLIST_DB: db });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  const payload = await response.json();
  assert.deepEqual(Object.keys(payload).sort(), ["lanes", "ok"]);
  assert.deepEqual(
    payload.lanes.map((lane) => Object.keys(lane).sort()),
    LANE_NAMES.map(() => ["finishedMinutesAgo", "lane", "startedMinutesAgo"])
  );
  assert.doesNotMatch(JSON.stringify(payload), /secret detail|cron:x/);
  assert.equal((await cronHealth({})).status, 503);
});

test("the synthetic run fails when a cron lane is stale or missing, and passes when all are fresh", async () => {
  const lanesAt = (ages) => async () =>
    Response.json({
      ok: true,
      lanes: Object.entries(ages).map(([lane, minutes]) => ({
        lane,
        startedMinutesAgo: minutes,
        finishedMinutesAgo: minutes
      }))
    });
  const fresh = Object.fromEntries(LANE_NAMES.map((lane) => [lane, 3]));
  assert.match(await checkCronFreshness({ base: "https://x.test", fetcher: lanesAt(fresh) }), /5 lanes fresh/);
  await assert.rejects(
    checkCronFreshness({ base: "https://x.test", fetcher: lanesAt({ ...fresh, messaging: 46 }) }),
    /messaging last started 46 min ago/
  );
  const { data, ...withoutData } = fresh;
  assert.equal(data, 3);
  await assert.rejects(
    checkCronFreshness({ base: "https://x.test", fetcher: lanesAt(withoutData) }),
    /data has never started/
  );
  await assert.rejects(
    checkCronFreshness({
      base: "https://x.test",
      fetcher: async () => Response.json({ ok: false, lanes: [] }, { status: 503 })
    }),
    /HTTP 503/
  );
});

test("the synthetic run exits red when a check fails twice or its results are refused, even after reporting", async () => {
  const at = new Date(Date.UTC(2026, 11, 5, 10, 30));
  const stale = async () => Response.json({ ok: true, lanes: [] });
  const mcpOk = (url) =>
    new URL(url).pathname === "/mcp"
      ? new Response("", { status: 401, headers: { "www-authenticate": "Bearer x" } })
      : Response.json({ tools: [{ name: "t" }] });
  const base = "https://x.test";
  const failedOnce = [
    { name: "cron-freshness", ok: false },
    { name: "mcp", ok: true }
  ];
  const twice = await syntheticFailures({
    base,
    env: { OPS_TOKEN: "t" },
    results: failedOnce,
    reported: true,
    now: at,
    fetcher: async (url) => (new URL(url).pathname === "/api/health/cron" ? stale() : mcpOk(url))
  });
  assert.equal(twice.length, 1);
  assert.match(twice[0], /^cron-freshness failed twice: cron lane audits has never started/);
  const fresh = async () =>
    Response.json({
      ok: true,
      lanes: LANE_NAMES.map((lane) => ({ lane, startedMinutesAgo: 1, finishedMinutesAgo: 1 }))
    });
  assert.deepEqual(
    await syntheticFailures({
      base,
      env: { OPS_TOKEN: "t" },
      results: failedOnce,
      reported: true,
      now: at,
      fetcher: fresh
    }),
    [],
    "a blip that passes on the second try stays green"
  );
  assert.deepEqual(
    await syntheticFailures({
      base,
      env: { OPS_TOKEN: "t" },
      results: [{ name: "mcp", ok: true }],
      reported: false,
      now: at
    }),
    ["the Worker refused the results (POST /api/ops/report)"]
  );
});

test("an AI visibility check still running after 24 hours raises an ops alert, a younger one does not", async () => {
  const db = createTestD1();
  const now = Date.parse("2026-12-20T12:00:00Z");
  const run = (id, hoursAgo) =>
    db.insert("ai_visibility_runs", {
      id,
      site_id: "s1",
      owner_email: "pro@trailco.dev",
      status: "running",
      plan_json: "{}",
      total: 4,
      cursor: 0,
      started_at: iso(now - hoursAgo * 60 * MINUTE)
    });
  run("young", 23);
  assert.deepEqual(
    (await reliabilityAlerts({ WAITLIST_DB: db }, now)).filter((alert) => alert.key === "ai-visibility-stuck"),
    []
  );
  run("stuck", 25);
  const [alert] = (await reliabilityAlerts({ WAITLIST_DB: db }, now)).filter(
    (item) => item.key === "ai-visibility-stuck"
  );
  assert.match(alert.line, /^1 AI visibility check\(s\) have been running for more than 24 hours/);
});
