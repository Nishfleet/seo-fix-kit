import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { processAuditJob } from "../worker/routes/audits.js";
import { checkQuotaSet } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const TEASER = { SEOFIXKIT_TEASER_REPORTS: "true" };
const REPORT = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));

function signIn(db, email = OWNER) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  return token;
}

const call = (db, path, session, env = {}, init = {}) =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: {
        ...(session ? { cookie: `sfk_beta_session=${session}` } : {}),
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(init.headers || {})
      }
    }),
    { WAITLIST_DB: db, ...env },
    ctx
  );

function seedReport(db, id = "acme-report-0002") {
  db.insert("audit_reports", {
    id,
    url: REPORT.url,
    origin: REPORT.origin,
    score: REPORT.score,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: new URL(REPORT.url).hostname,
    expires_at: iso(-29)
  });
}

function seedOrder(db, fields) {
  db.insert("fix_requests", {
    id: `fr-${randomBytes(4).toString("hex")}`,
    report_id: "acme-report-0002",
    owner_email: OWNER,
    target_url: REPORT.url,
    target_host: "acme-widgets.example",
    status: "delivered",
    paid_at: iso(3),
    created_at: iso(3),
    updated_at: iso(0),
    ...fields
  });
}

test("a chargeback on a delivered Fix Pack locks the report again; a dispute that ends our way does not", async () => {
  for (const [disputeEvent, unlocked] of [
    ["dispute.lost", false],
    ["dispute.opened", false],
    ["dispute.won", true],
    ["dispute.cancelled", true],
    ["dispute.expired", true]
  ]) {
    const db = createTestD1();
    seedReport(db);
    const session = signIn(db);
    seedOrder(db, { dispute_event: disputeEvent, disputed_at: iso(1) });
    const report = await (await call(db, "/api/reports/acme-report-0002", session, TEASER)).json();
    assert.equal(report.teaser !== true, unlocked, `${disputeEvent}: report unlocked`);
    const zip = await call(db, "/api/reports/acme-report-0002/fix-kit.zip", session, TEASER);
    assert.equal(zip.status, unlocked ? 200 : 402, `${disputeEvent}: fix files`);
    const paidOwner = db.rows("SELECT owner_email FROM paid_owners");
    assert.equal(paidOwner.length, unlocked ? 1 : 0, `${disputeEvent}: paid perks`);
  }
});

test("a Pro subscriber can connect Google and Bing, as the plan promises", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const env = {
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64")
  };
  assert.equal((await (await call(db, "/api/google", session, env)).json()).eligible, false, "no plan, no access");
  db.insert("offer_entitlements", {
    id: "ent-pro",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: iso(0),
    updated_at: iso(0)
  });
  assert.equal((await (await call(db, "/api/google", session, env)).json()).eligible, true, "Google");
  assert.equal((await (await call(db, "/api/bing-webmaster", session, env)).json()).eligible, true, "Bing");
});

function seedRunningJob(db, id, { webhook = true } = {}) {
  db.insert("audit_jobs", {
    id,
    owner_email: OWNER,
    owner_session_hash: "s",
    access_mode: "self-serve",
    target_url: REPORT.url,
    target_host: "acme-widgets.example",
    status: "queued",
    max_pages: 1,
    created_at: iso(0),
    updated_at: iso(0),
    expires_at: iso(-30)
  });
  if (!webhook) return;
  db.insert("api_webhooks", {
    id: "wh-1",
    owner_email: OWNER,
    url: "https://hooks.example.com/seo",
    events_json: JSON.stringify(["audit.completed", "audit.failed"]),
    status: "active",
    created_at: iso(0),
    updated_at: iso(0)
  });
}

test("a step that fails after the report is saved never turns a finished audit into a failed one", async () => {
  const db = createTestD1();
  const jobId = "8b5c1f8e-3f0a-4c1e-9b8a-1d2e3f4a5b6c";
  seedRunningJob(db, jobId);
  db.beforeStatement = (sql) => {
    if (/INSERT INTO api_webhook_events/.test(sql)) throw new Error("D1_ERROR: string or blob too big");
  };
  await processAuditJob({ WAITLIST_DB: db }, jobId, {
    runAudit: async () => structuredClone(REPORT),
    privateAddressResolver: async () => false
  });
  db.beforeStatement = null;
  const [job] = db.rows("SELECT status, report_id, error FROM audit_jobs WHERE id = ?", jobId);
  assert.equal(job.status, "completed");
  assert.ok(job.report_id);
  assert.equal(job.error, null);
});

test("a full report in a webhook is delivered whole but logged as a small stub", async () => {
  const db = createTestD1();
  const jobId = "9c6d2a9f-4a1b-4d2f-8c9b-2e3f4a5b6c7d";
  seedRunningJob(db, jobId);
  const big = structuredClone(REPORT);
  big.findings = Array.from({ length: 400 }, (_, index) => ({
    ...REPORT.findings[0],
    id: `f-${index}`,
    evidence: "x".repeat(400)
  }));
  const delivered = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://cloudflare-dns.com/")) {
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    }
    delivered.push(String(init?.body || ""));
    return new Response("ok");
  };
  try {
    await processAuditJob({ WAITLIST_DB: db, SEOFIXKIT_API_WEBHOOK_SECRET: "seed" }, jobId, {
      runAudit: async () => big,
      privateAddressResolver: async () => false
    });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", jobId)[0].status, "completed");
  assert.ok(
    delivered.some((body) => body.length > 100_000),
    "the customer still gets the whole payload"
  );
  const [logged] = db.rows("SELECT payload_json FROM api_webhook_events WHERE event_type = 'audit.completed'");
  assert.ok(logged.payload_json.length < 1000);
  assert.equal(JSON.parse(logged.payload_json).truncated, true);
});

test("a request a later limit rejects gives back what the earlier limits counted", async () => {
  const db = createTestD1();
  const windowStart = "2026-12-02T00";
  const resetAt = new Date(Date.now() + 3_600_000);
  const checks = [
    { bucket: "a", limit: 5, windowStart, resetAt, error: "a" },
    { bucket: "b", limit: 1, windowStart, resetAt, error: "b" }
  ];
  assert.equal((await checkQuotaSet({ WAITLIST_DB: db }, checks)).ok, true);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await checkQuotaSet({ WAITLIST_DB: db }, checks);
    assert.equal(result.ok, false);
    assert.equal(result.error, "b");
  }
  const counts = Object.fromEntries(
    db.rows("SELECT bucket, count FROM audit_usage").map((row) => [row.bucket, row.count])
  );
  assert.deepEqual(counts, { a: 1, b: 1 });
});

test("asking again for an audit that is already queued does not spend a Lite audit", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const queue = { async send() {} };
  const audit = () =>
    call(
      db,
      "/api/audit",
      session,
      { AUDIT_QUEUE: queue },
      { method: "POST", body: JSON.stringify({ url: "lite.example.com" }) }
    );
  const first = await audit();
  assert.equal(first.status, 202);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const again = await audit();
    assert.equal(again.status, 202, "a double click is not a new audit");
    assert.equal((await again.json()).deduped, true);
  }
  const [lite] = db.rows("SELECT count FROM audit_usage WHERE bucket LIKE 'audit:lite-day:%'");
  assert.equal(lite.count, 1);
});

test("a network blip neither signs the browser out nor abandons an audit in progress", async () => {
  const { fetchSession, pollAuditJob } = await import("../src/lib/requests.js");
  const store = new Map([["seofixkit_beta_unlocked", "1"]]);
  globalThis.sessionStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key)
  };
  const realFetch = globalThis.fetch;
  const answers = [];
  globalThis.fetch = async () => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  try {
    answers.push(new TypeError("Failed to fetch"));
    await assert.rejects(fetchSession());
    answers.push(Response.json({ error: "busy" }, { status: 503 }));
    await assert.rejects(fetchSession());
    assert.equal(store.get("seofixkit_beta_unlocked"), "1", "a failed check keeps the signed-in marker");
    answers.push(Response.json({ error: "expired" }, { status: 401 }));
    assert.equal(await fetchSession(), null, "only a real 401 signs out");

    answers.push(
      new TypeError("Failed to fetch"),
      Response.json({ error: "busy" }, { status: 502 }),
      Response.json({ ok: true, job: { status: "running" } }),
      Response.json({ ok: true, job: { status: "completed", reportId: "r1" } })
    );
    const job = await pollAuditJob("job-1", () => {}, { wait: async () => {} });
    assert.equal(job.status, "completed");

    answers.push(...Array.from({ length: 4 }, () => new TypeError("Failed to fetch")));
    await assert.rejects(
      pollAuditJob("job-1", () => {}, { wait: async () => {} }),
      "a lasting outage still surfaces"
    );
    answers.push(Response.json({ error: "Not found" }, { status: 404 }));
    await assert.rejects(
      pollAuditJob("job-1", () => {}, { wait: async () => {} }),
      "a real error is not retried"
    );
    assert.equal(answers.length, 0);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.sessionStorage;
  }
});

test("a running audit reports how many pages it has checked", async () => {
  const db = createTestD1();
  const jobId = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  seedRunningJob(db, jobId, { webhook: false });
  const session = signIn(db);
  let seen;
  await processAuditJob({ WAITLIST_DB: db }, jobId, {
    privateAddressResolver: async () => false,
    runAudit: async (_url, _env, options) => {
      options.onProgress(7, 10);
      await new Promise((resolve) => setImmediate(resolve));
      seen = await (await call(db, `/api/audit/jobs/${jobId}`, session)).json();
      return structuredClone(REPORT);
    }
  });
  assert.equal(seen.job.status, "running");
  assert.equal(seen.job.pagesDone, 7);
  const { auditProgressMessage } = await import("../src/lib/requests.js");
  assert.equal(
    auditProgressMessage({ status: "running", pagesDone: 7, maxPages: 30 }),
    "Checked 7 of up to 30 pages in a real browser…"
  );
});

test("a busy browser puts the audit back in the queue with a delay instead of waiting for the next cron", async () => {
  const db = createTestD1();
  const jobId = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
  seedRunningJob(db, jobId, { webhook: false });
  const sent = [];
  const queue = {
    async send(message, options) {
      sent.push({ message, options });
    }
  };
  await processAuditJob({ WAITLIST_DB: db, AUDIT_QUEUE: queue }, jobId, {
    privateAddressResolver: async () => false,
    runAudit: async () => {
      throw Object.assign(new Error("Audit capacity is busy right now."), { code: "BROWSER_BUSY" });
    }
  });
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", jobId)[0].status, "queued");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message.jobId, jobId);
  assert.ok(sent[0].options.delaySeconds > 0);
});

test("requests ride out a D1 overload instead of failing the user", async () => {
  const { default: worker } = await import("../worker/index.js");
  const db = createTestD1();
  const session = signIn(db);
  let overloads = 1;
  db.beforeStatement = (sql) => {
    if (/FROM beta_sessions/.test(sql) && overloads > 0) {
      overloads -= 1;
      throw new Error("D1_ERROR: D1 DB is overloaded. Requests queued for too long.");
    }
  };
  const response = await worker.fetch(
    new Request(`${ORIGIN}/api/beta/session`, { headers: { cookie: `sfk_beta_session=${session}` } }),
    { WAITLIST_DB: db },
    ctx
  );
  assert.equal(response.status, 200);
  assert.equal(overloads, 0);
});

test("audits stuck in the queue page the founder", async () => {
  const { sendUrgentOpsAlerts } = await import("../worker/routes/admin.js");
  const db = createTestD1();
  seedRunningJob(db, "3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f", { webhook: false });
  db.rows("UPDATE audit_jobs SET created_at = ? RETURNING id", new Date(Date.now() - 45 * 60_000).toISOString());
  const sent = [];
  await sendUrgentOpsAlerts({
    WAITLIST_DB: db,
    EMAIL: {
      async send(message) {
        sent.push(message);
      }
    },
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com"
  });
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent[0]), /waited more than 30 minutes to start/);
});
