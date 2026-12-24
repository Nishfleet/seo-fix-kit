import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { runScheduledTasks, scheduledLanes } from "../worker/lib/scheduled.js";
import { inProcessFetcher, runSyntheticProbes } from "../worker/lib/synthetic-probes.js";
import { isInProcessProbe, markInProcessProbe } from "../worker/lib/in-process-probe.js";
import { inProcessChecks, SYNTHETIC_STALE_MINUTES } from "../shared/synthetic-checks.js";
import { checkSyntheticFreshness, plannedChecks } from "../server/smoke-production.mjs";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const ASSETS = {
  fetch: async () => new Response("<!doctype html><title>x</title>", { headers: { "content-type": "text/html" } })
};
const rows = (db) => db.rows("SELECT check_name, ok, detail FROM synthetic_checks ORDER BY id");

/** @description Answers the DNS-over-HTTPS lookups the free check makes with one public address, and refuses
 * anything else, so no test reaches the network. */
async function withPublicDns(run) {
  const real = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://cloudflare-dns.com/dns-query")) {
      return Response.json({ Status: 0, Answer: [{ type: url.includes("type=AAAA") ? 28 : 1, data: "104.21.0.1" }] });
    }
    return new Response("offline", { status: 503 });
  };
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

test("the monitoring lane runs the probes first, so the urgent alert sees each fresh run", () => {
  const monitoring = scheduledLanes({}).monitoring.map(([name]) => name);
  assert.equal(monitoring[0], "runSyntheticProbes");
  assert.ok(!scheduledLanes({}).audits.some(([name]) => name === "runSyntheticProbes"));
});

test("the cron probes call the Worker in-process with no ops token and two failing runs in a row alert", async () => {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    ASSETS,
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const outcome = await withPublicDns(() => runSyntheticProbes(env, { timeoutMs: 10_000 }));
  assert.equal(outcome.recorded, 2);
  const first = rows(db);
  assert.deepEqual(
    first.map((row) => [row.check_name, row.ok]),
    [
      ["public-check", 0],
      ["mcp", 1]
    ]
  );
  assert.match(first[1].detail, /auth challenge \+ \d+ tools/);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM audit_usage WHERE bucket LIKE 'check:%'")[0].n, 0);

  await withPublicDns(async () => {
    await sendUrgentOpsAlerts(env);
    assert.equal(sent.filter((message) => /Synthetic check public-check/.test(message.subject)).length, 0);
    await runSyntheticProbes(env, { timeoutMs: 10_000 });
    await sendUrgentOpsAlerts(env);
  });
  assert.equal(
    sent.filter((message) => /Synthetic check public-check failed twice in a row/.test(message.subject)).length,
    1
  );
  assert.equal(sent.filter((message) => /Synthetic check mcp/.test(message.subject)).length, 0);
});

test("only a request the probes built skips the free check's rate limits, never a forged header", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ASSETS };
  const check = (headers = {}) =>
    new Request("https://seofixkit.com/api/public-check", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ url: "https://seofixkit.com/fixture/rendered-page" })
    });
  const buckets = () => db.rows("SELECT COUNT(*) AS n FROM audit_usage WHERE bucket LIKE 'check:%'")[0].n;
  await withPublicDns(async () => {
    await app.fetch(markInProcessProbe(check()), env, ctx);
    assert.equal(buckets(), 0);
    await app.fetch(check({ "x-ops-token": "" }), env, ctx);
    assert.ok(buckets() > 0);
  });
  assert.equal(isInProcessProbe(check()), false);
  assert.equal(isInProcessProbe(markInProcessProbe(check())), true);
});

test("a hung probe is recorded as failed, a cut probe is not recorded, and nothing throws", async () => {
  const db = createTestD1();
  const hang = async () => new Promise(() => {});
  const timedOut = await runSyntheticProbes({ WAITLIST_DB: db }, { handler: hang, timeoutMs: 20 });
  assert.deepEqual(timedOut.failed, ["public-check", "mcp"]);
  assert.match(rows(db)[0].detail, /public-check timed out/);

  const cutDb = createTestD1();
  let clock = 0;
  const slow = async () => {
    clock += 1_000;
    return new Response("nope", { status: 500 });
  };
  const cut = await runSyntheticProbes(
    { WAITLIST_DB: cutDb },
    { handler: slow, clock: () => clock, budgetMs: 500, timeoutMs: 1_000 }
  );
  assert.deepEqual(cut.cut, ["mcp"]);
  assert.deepEqual(
    rows(cutDb).map((row) => row.check_name),
    ["public-check"]
  );
});

test("a failed write fails only the probe job: the lane's other jobs still run and it is on the heartbeat", async () => {
  const db = createTestD1();
  const broken = {
    ...db,
    prepare: (sql) => db.prepare(sql),
    batch: async (statements) => {
      if (
        statements.some((statement) => /synthetic_checks/.test(String(statement?.sql || statement?.inner?.sql || "")))
      ) {
        throw new Error("D1 write refused");
      }
      return db.batch(statements);
    }
  };
  const ran = [];
  await assert.rejects(
    runScheduledTasks({ WAITLIST_DB: broken }, [
      [
        "runSyntheticProbes",
        (scheduledEnv) => runSyntheticProbes(scheduledEnv, { handler: async () => Response.json({}) })
      ],
      ["after", async () => ran.push("after")]
    ]),
    /runSyntheticProbes/
  );
  assert.deepEqual(ran, ["after"]);
  const beat = db.rows("SELECT error FROM ops_heartbeats WHERE name = 'cron:runSyntheticProbes'");
  assert.match(beat[0].error, /D1 write refused/);
});

test("probes are off by switch and during maintenance, and the canary and Dodo probes need their settings", async () => {
  const db = createTestD1();
  assert.deepEqual(await runSyntheticProbes({ WAITLIST_DB: db, SEOFIXKIT_SYNTHETIC_PROBES: "off" }), {
    skipped: "off"
  });
  assert.deepEqual(await runSyntheticProbes({ WAITLIST_DB: db, MAINTENANCE_MODE: "true" }), { skipped: "maintenance" });
  const at = (minute) => new Date(Date.UTC(2026, 11, 23, 10, minute));
  const names = (settings, minute) => inProcessChecks(settings, at(minute)).map(([name]) => name);
  assert.deepEqual(names({}, 1), ["public-check", "mcp"]);
  assert.deepEqual(names({ CANARY_EMAIL: "c@example.com" }, 1), ["public-check", "mcp", "sign-in"]);
  assert.deepEqual(names({ CANARY_EMAIL: "c@example.com" }, 16), ["public-check", "mcp"]);
  assert.deepEqual(names({ DODO_TEST_API_KEY: "k", DODO_TEST_PRODUCT_ID: "p" }, 16), [
    "public-check",
    "mcp",
    "dodo-checkout"
  ]);
});

test("the in-process fetcher sends other hosts to the network, unmarked", async () => {
  const seen = [];
  const handler = async (request) => {
    seen.push(isInProcessProbe(request));
    return new Response("in-process");
  };
  const fetcher = inProcessFetcher({}, handler, []);
  assert.equal(await (await fetcher("https://seofixkit.com/api/health")).text(), "in-process");
  assert.deepEqual(seen, [true]);
  await withPublicDns(async () => {
    const response = await fetcher("https://test.dodopayments.com/checkouts", { method: "POST" });
    assert.equal(response.status, 503);
  });
  assert.deepEqual(seen, [true]);
});

test("/api/health/synthetic says how old the last in-process run is, and the watchdog fails when it is stale", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const health = async (target = env) => {
    const response = await app.fetch(new Request("https://seofixkit.com/api/health/synthetic"), target, ctx);
    return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
  };
  const empty = await health();
  assert.deepEqual(empty.body, { ok: true, lastRunMinutesAgo: null });
  assert.match(empty.cache, /no-store/);
  assert.equal((await health({})).status, 503);

  const stamp = (minutes, name = "mcp") =>
    db
      .prepare(`INSERT INTO synthetic_checks (check_name, ok, duration_ms, detail, created_at) VALUES (?, 1, 0, '', ?)`)
      .bind(name, new Date(Date.now() - minutes * 60_000).toISOString())
      .run();
  await stamp(1, "live-lag");
  assert.equal((await health()).body.lastRunMinutesAgo, null);
  await stamp(SYNTHETIC_STALE_MINUTES + 5);
  assert.equal((await health()).body.lastRunMinutesAgo, SYNTHETIC_STALE_MINUTES + 5);

  const fetcher = (input) => app.fetch(new Request(String(input)), env, ctx);
  await assert.rejects(
    checkSyntheticFreshness({ base: "https://seofixkit.com", fetcher }),
    /last synthetic run was \d+ min ago/
  );
  await stamp(3);
  assert.match(
    await checkSyntheticFreshness({ base: "https://seofixkit.com", fetcher }),
    /last in-process run 3 min ago/
  );
  const none = (input) => app.fetch(new Request(String(input)), { WAITLIST_DB: createTestD1() }, ctx);
  await assert.rejects(checkSyntheticFreshness({ base: "https://seofixkit.com", fetcher: none }), /no synthetic run/);
});

test("the outside watchdog needs no secret: the real edge, the in-process and cron-lane freshness, and live-lag", () => {
  assert.deepEqual(
    plannedChecks("synthetic", {}).map(([name]) => name),
    ["site", "check-page", "synthetic-freshness", "cron-freshness"]
  );
  assert.deepEqual(
    plannedChecks("synthetic", { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "o/r", OPS_TOKEN: "x" }).map(([name]) => name),
    ["site", "check-page", "synthetic-freshness", "cron-freshness", "live-lag"]
  );
});
