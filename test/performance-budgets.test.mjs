import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import fc from "fast-check";
import worker, { app } from "../worker/index.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import {
  LATENCY_EDGES_MS,
  budgetReport,
  bucketIndex,
  latencyOverBudget,
  ownSiteSpeed,
  p95FromBuckets,
  recordLatency,
  routeKey,
  shouldSample,
  speedDigestLines
} from "../worker/lib/performance.js";
import { OWN_SITE_RUM } from "../shared/real-visitors.js";
import { buildOpsDigestEmail } from "../shared/fulfillment.js";
import { createTestD1 } from "./support/d1.mjs";

test("every duration lands in exactly one bucket whose range contains it", () => {
  fc.assert(
    fc.property(fc.double({ min: 0, max: 120_000, noNaN: true }), (ms) => {
      const index = bucketIndex(ms);
      const upper = LATENCY_EDGES_MS[index] ?? Infinity;
      const lower = index === 0 ? 0 : LATENCY_EDGES_MS[index - 1];
      assert.ok(ms >= lower && ms < upper, `${ms} in [${lower}, ${upper})`);
    })
  );
});

test("p95 from buckets never understates the true p95 and is never more than one bucket above it", () => {
  fc.assert(
    fc.property(fc.array(fc.integer({ min: 0, max: 29_999 }), { minLength: 1, maxLength: 300 }), (samples) => {
      const counts = Array(LATENCY_EDGES_MS.length + 1).fill(0);
      for (const ms of samples) counts[bucketIndex(ms)] += 1;
      const sorted = [...samples].sort((a, b) => a - b);
      const truth = sorted[Math.ceil(sorted.length * 0.95) - 1];
      const estimate = p95FromBuckets(counts);
      assert.ok(estimate > truth, `${estimate} > ${truth}`);
      assert.equal(estimate, LATENCY_EDGES_MS[bucketIndex(truth)]);
    })
  );
  assert.equal(p95FromBuckets([0, 0]), null);
});

test("budgeted routes are always sampled and other routes only sometimes", () => {
  for (const route of ["POST /api/public-check", "GET /api/reports/:id", "GET /v1/audits/:id", "POST /mcp"])
    assert.equal(shouldSample(route, 0.99), true, route);
  assert.equal(shouldSample("GET /api/sites", 0.99), false);
  assert.equal(shouldSample("GET /api/sites", 0.01), true);
  assert.equal(routeKey("GET", "*"), "GET other");
});

test("latency rows upsert one row per route and hour, and an over-budget p95 raises one alert line", async () => {
  const db = createTestD1();
  const now = new Date();
  for (let index = 0; index < 25; index += 1) await recordLatency(db, "GET /api/reports/:id", 2600, now);
  await recordLatency(db, "POST /api/public-check", 900, now);
  const rows = db.rows("SELECT route, count FROM api_latency ORDER BY route");
  assert.deepEqual(rows, [
    { route: "GET /api/reports/:id", count: 25 },
    { route: "POST /api/public-check", count: 1 }
  ]);
  const env = { WAITLIST_DB: db };
  const line = await latencyOverBudget(env);
  assert.match(line, /\/api\/reports\/:id 3000 ms \(budget 1500 ms, 25 requests\)/);
  assert.doesNotMatch(line, /public-check/);
  const report = budgetReport(db.rows("SELECT * FROM api_latency"));
  assert.equal(report.find((entry) => entry.label === "/mcp").p95Ms, null);

  const sent = [];
  await sendUrgentOpsAlerts({
    WAITLIST_DB: db,
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (message) => sent.push(message) }
  });
  assert.ok(db.rows("SELECT digest_key FROM ops_digest_runs WHERE digest_key LIKE 'alert:latency-budget:%'").length);
});

test("a failing database never breaks latency recording or the digest", async () => {
  const broken = {
    prepare() {
      throw new Error("boom");
    }
  };
  await recordLatency(broken, "GET /api/sites", 10);
  assert.equal(await latencyOverBudget({ WAITLIST_DB: broken }), "");
  assert.deepEqual(await ownSiteSpeed({ WAITLIST_DB: broken }), { ready: false, views: 0 });
});

test("API responses carry Server-Timing with total and D1 time, and budgeted routes are recorded", async () => {
  const db = createTestD1();
  const waits = [];
  const response = await worker.fetch(
    new Request("https://seofixkit.com/api/reports/no-such-report", { headers: { cookie: "sfk_beta_session=x" } }),
    { WAITLIST_DB: db },
    { waitUntil: (promise) => waits.push(promise), passThroughOnException() {} }
  );
  const timing = response.headers.get("server-timing") || "";
  assert.match(timing, /^total;dur=\d+(\.\d)?, db;dur=\d+(\.\d)?;desc="D1"$/);
  await Promise.all(waits);
  assert.deepEqual(db.rows("SELECT route, count FROM api_latency"), [{ route: "GET /api/reports/:id", count: 1 }]);

  const page = await app.fetch(new Request("https://seofixkit.com/privacy"), {});
  assert.equal(page.headers.get("server-timing"), null);
});

test("our own pages load the speed script under the page CSP, and it reports to our own key", async () => {
  const db = createTestD1();
  const page = await app.fetch(new Request("https://seofixkit.com/pricing"), { WAITLIST_DB: db });
  const html = await page.text();
  assert.match(html, new RegExp(`<script src="/site.js" data-rum="${OWN_SITE_RUM.key}" defer>`));
  assert.doesNotMatch(html, /src="\/(rum|chat)\.js"/);
  const csp = page.headers.get("content-security-policy");
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /connect-src 'self'/);
  assert.doesNotMatch(readFileSync(new URL("../index.html", import.meta.url), "utf8"), /src="\/(rum|chat)\.js"/);

  const unsubscribe = await app.fetch(new Request("https://seofixkit.com/email/unsubscribe/abc"), { WAITLIST_DB: db });
  assert.doesNotMatch(await unsubscribe.text(), /rum\.js|data-rum/);

  const [row] = db.rows("SELECT owner_email, target_host, token_hash FROM rum_keys");
  assert.deepEqual(row, {
    owner_email: OWN_SITE_RUM.owner,
    target_host: OWN_SITE_RUM.host,
    token_hash: createHash("sha256").update(OWN_SITE_RUM.key).digest("hex")
  });

  for (let index = 0; index < 25; index += 1) {
    const beacon = await app.fetch(
      new Request("https://seofixkit.com/api/rum", {
        method: "POST",
        headers: { origin: "https://seofixkit.com", "content-type": "text/plain" },
        body: JSON.stringify({
          k: OWN_SITE_RUM.key,
          p: "/pricing",
          d: index % 2 ? "phone" : "desktop",
          lcp: 1200,
          inp: 80,
          cls: 0.02
        })
      }),
      { WAITLIST_DB: db }
    );
    assert.equal(beacon.status, 204);
  }
  const speed = await ownSiteSpeed({ WAITLIST_DB: db });
  assert.equal(speed.ready, true);
  assert.equal(speed.views, 25);
  assert.equal(speed.lcp.p75, 1200);
  assert.equal(speed.cls.p75, 0.02);

  const proof = await (await app.fetch(new Request("https://seofixkit.com/proof"), { WAITLIST_DB: db })).text();
  assert.match(proof, /Our own speed, measured on real visits/);
  assert.match(proof, /Largest Contentful Paint<\/dt><dd>1.2 s \(good\)/);

  const lines = await speedDigestLines({ WAITLIST_DB: db });
  assert.match(lines[0], /LCP 1.2 s, INP 75 ms, CLS 0.02 \(25 views\)/);
  assert.match(lines[1], /\/api\/public-check no traffic/);
  const email = buildOpsDigestEmail({
    appOrigin: "https://seofixkit.com",
    snapshot: { openPaid: 0, overdue: 0, speed: lines }
  });
  assert.match(email.text, /Speed:\nseofixkit.com real visitors/);
  assert.match(email.html, /LCP 1.2 s/);
});
