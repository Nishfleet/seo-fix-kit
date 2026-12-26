import { secureHeaders, withScriptNonce } from "../worker/lib/http.js";
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { processAuditJob, runAuditSchedule } from "../worker/routes/audits.js";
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
      assert.equal(options.keywordRows, undefined);
      assert.ok(Array.isArray((await options.lateOptions).keywordRows));
      options.onProgress(7, 10);
      options.onFindings({ pages: 7, critical: 2, warning: 1, notice: 4 });
      await new Promise((resolve) => setImmediate(resolve));
      seen = await (await call(db, `/api/audit/jobs/${jobId}`, session)).json();
      return structuredClone(REPORT);
    }
  });
  assert.equal(seen.job.status, "running");
  assert.equal(seen.job.pagesDone, 7);
  assert.deepEqual([seen.job.criticalSoFar, seen.job.warningsSoFar], [2, 1]);
  const { auditProgressMessage } = await import("../src/lib/requests.js");
  assert.equal(
    auditProgressMessage({ status: "running", pagesDone: 7, maxPages: 30 }),
    "Checked 7 of up to 30 pages in a real browser…"
  );
  assert.equal(
    auditProgressMessage({ status: "running", pagesDone: 7, maxPages: 30, criticalSoFar: 2, warningsSoFar: 1 }),
    "Checked 7 of up to 30 pages in a real browser. Found so far: 2 critical issues and 1 warning…"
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
  assert.ok(sent[0].message.busySince, "the retry remembers when the browsers first got busy");
  const waiting = db.rows("SELECT busy_retries, busy_since FROM audit_jobs WHERE id = ?", jobId)[0];
  assert.equal(waiting.busy_retries, 1, "the job counts its busy retries for the progress line");
  assert.equal(waiting.busy_since, sent[0].message.busySince);
  const { auditJobResponse } = await import("../worker/lib/serializers.js");
  const shown = auditJobResponse(db.rows("SELECT * FROM audit_jobs WHERE id = ?", jobId)[0]);
  assert.deepEqual([shown.status, shown.busyRetries], ["queued", 1]);

  const longCrawl = "4d5e6f7a-8b9c-4d0e-9f1a-3b4c5d6e7f8a";
  seedRunningJob(db, longCrawl, { webhook: false });
  db.rows(
    "UPDATE audit_jobs SET created_at = ? WHERE id = ? RETURNING id",
    new Date(Date.now() - 5 * 3_600_000).toISOString(),
    longCrawl
  );
  const busy = async (context) =>
    processAuditJob({ WAITLIST_DB: db, AUDIT_QUEUE: queue }, longCrawl, {
      ...context,
      privateAddressResolver: async () => false,
      runAudit: async () => {
        throw Object.assign(new Error("Audit capacity is busy right now."), { code: "BROWSER_BUSY" });
      }
    });
  await busy({});
  assert.equal(
    db.rows("SELECT status FROM audit_jobs WHERE id = ?", longCrawl)[0].status,
    "queued",
    "a crawl that started hours ago still waits out a short busy spell"
  );
  db.rows("UPDATE audit_jobs SET status = 'queued' WHERE id = ? RETURNING id", longCrawl);
  await busy({ busySince: new Date(Date.now() - 3 * 3_600_000).toISOString() });
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", longCrawl)[0].status, "failed");
});

test("an audit that waited 10 minutes on busy browsers runs from raw HTML instead of waiting longer", async () => {
  const db = createTestD1();
  const sent = [];
  const reports = new Map();
  const env = {
    WAITLIST_DB: db,
    AUDIT_QUEUE: { send: async (message, options) => sent.push({ message, options }) },
    REPORTS: {
      async get(key) {
        return reports.has(key) ? { text: async () => reports.get(key) } : null;
      },
      async put(key, value) {
        reports.set(key, value);
      },
      async delete(key) {
        reports.delete(key);
      }
    }
  };
  const run = async (jobId, busyMinutesAgo, result) => {
    const seen = [];
    await processAuditJob(env, jobId, {
      busySince: busyMinutesAgo === null ? undefined : new Date(Date.now() - busyMinutesAgo * 60_000).toISOString(),
      privateAddressResolver: async () => false,
      runAudit: async (_url, _env, options) => {
        seen.push(options.rawHtmlOnly === true);
        if (result === "busy" && !options.rawHtmlOnly)
          throw Object.assign(new Error("Audit capacity is busy right now."), { code: "BROWSER_BUSY" });
        return result === "checkpoint" ? { checkpoint: { pages: [] } } : structuredClone(REPORT);
      }
    });
    return seen;
  };
  const early = "5e6f7a8b-9c0d-4e1f-8a2b-4c5d6e7f8a9b";
  seedRunningJob(db, early, { webhook: false });
  assert.deepEqual(await run(early, 5, "busy"), [false], "5 busy minutes: still waits for a browser");
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", early)[0].status, "queued");

  const late = "6f7a8b9c-0d1e-4f2a-9b3c-5d6e7f8a9b0c";
  seedRunningJob(db, late, { webhook: false });
  assert.deepEqual(await run(late, 11, "busy"), [true], "past 10 busy minutes: raw HTML, no browser");
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", late)[0].status, "completed");

  const chunked = "7a8b9c0d-1e2f-4a3b-8c4d-6e7f8a9b0c1d";
  seedRunningJob(db, chunked, { webhook: false });
  assert.deepEqual(await run(chunked, 11, "checkpoint"), [true]);
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", chunked)[0].status, "queued");
  assert.deepEqual(await run(chunked, null, "busy"), [true], "the rest of a raw crawl stays raw");
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", chunked)[0].status, "completed");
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

test("a client share link stops showing the full report once the Fix Pack is refunded", async () => {
  const db = createTestD1();
  seedReport(db);
  const shareId = "5d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  db.insert("report_share_links", {
    id: shareId,
    report_id: "acme-report-0002",
    owner_email: OWNER,
    status: "active",
    created_at: iso(1),
    updated_at: iso(1)
  });
  seedOrder(db, { status: "delivered" });
  const paid = await call(db, `/r/${shareId}`, "", TEASER);
  assert.equal(paid.status, 200);
  db.sqlite.prepare("UPDATE fix_requests SET status = 'refunded', refunded_at = ?").run(iso(0));
  const lapsed = await call(db, `/r/${shareId}`, "", TEASER);
  assert.equal(lapsed.status, 403);
  assert.doesNotMatch(await lapsed.text(), new RegExp(REPORT.repairPlan?.[0]?.title || "never-matches-anything"));
  const pdf = await call(db, `/r/${shareId}.pdf`, "", TEASER);
  assert.equal(pdf.status, 403);
});

test("a weekly check with extraction rules does not stack a new audit every cron tick", async () => {
  const db = createTestD1();
  const rules = JSON.stringify([{ name: ".price", type: "css", selector: ".price", attribute: "" }]);
  db.insert("audit_jobs", {
    id: "old-job",
    owner_email: OWNER,
    owner_session_hash: "s",
    access_mode: "self-serve",
    target_url: REPORT.url,
    target_host: "acme-widgets.example",
    status: "completed",
    max_pages: 10,
    extraction_rules_json: rules,
    created_at: iso(3),
    updated_at: iso(3),
    expires_at: iso(-30)
  });
  db.insert("audit_schedules", {
    id: "sched-1",
    owner_email: OWNER,
    owner_session_hash: "s",
    access_mode: "self-serve",
    target_url: REPORT.url,
    target_host: "acme-widgets.example",
    max_pages: 10,
    interval_days: 7,
    status: "active",
    next_run_at: iso(1),
    created_at: iso(10),
    updated_at: iso(10)
  });
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    AUDIT_QUEUE: {
      async send(message) {
        sent.push(message);
      }
    }
  };
  for (let tick = 0; tick < 4; tick += 1) {
    await runAuditSchedule(env, db.rows("SELECT * FROM audit_schedules WHERE id = 'sched-1'")[0]);
  }
  assert.equal(db.rows("SELECT id FROM audit_jobs WHERE schedule_id = 'sched-1'").length, 1);
  assert.equal(sent.length, 1);
  assert.ok(db.rows("SELECT next_run_at FROM audit_schedules")[0].next_run_at > new Date().toISOString());
});

test("a failed private audit shows a plain-English reason, not a browser error code", async () => {
  const db = createTestD1();
  const jobId = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
  seedRunningJob(db, jobId, { webhook: false });
  await processAuditJob({ WAITLIST_DB: db }, jobId, {
    privateAddressResolver: async () => false,
    runAudit: async () => {
      throw new Error("net::ERR_NAME_NOT_RESOLVED at https://acme-widgtes.example/");
    }
  });
  const [job] = db.rows("SELECT status, error FROM audit_jobs WHERE id = ?", jobId);
  assert.equal(job.status, "failed");
  assert.doesNotMatch(job.error, /net::/);
  assert.match(job.error, /does not resolve/);
});

async function replayReceivedDodoWebhook(receivedSecondsAgo) {
  const db = createTestD1();
  const secret = `whsec_${randomBytes(24).toString("base64")}`;
  const body = JSON.stringify({ type: "payment.succeeded", data: { payment_id: "pay_1", metadata: {} } });
  const receivedAt = new Date(Date.now() - receivedSecondsAgo * 1000).toISOString();
  db.insert("dodo_webhook_events", {
    webhook_id: "wh_inflight",
    event_type: "payment.succeeded",
    payment_id: "pay_1",
    fix_request_id: "",
    status: "received",
    error: "",
    payload_hash: createHash("sha256").update(body).digest("hex"),
    payload_json: body,
    received_count: 1,
    first_received_at: receivedAt,
    last_received_at: receivedAt,
    processed_at: "",
    created_at: receivedAt,
    updated_at: receivedAt
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signature = `v1,${createHmac("sha256", key).update(`wh_inflight.${timestamp}.${body}`).digest("base64")}`;
  const response = await call(
    db,
    "/api/webhooks/dodo",
    "",
    { DODO_SEOFIXKIT_WEBHOOK_SECRET: secret },
    {
      method: "POST",
      body,
      headers: { "webhook-id": "wh_inflight", "webhook-timestamp": timestamp, "webhook-signature": signature }
    }
  );
  return { response, row: db.rows("SELECT received_count, status FROM dodo_webhook_events")[0] };
}

test("a Dodo webhook already being processed is not processed twice at once", async () => {
  const { response, row } = await replayReceivedDodoWebhook(0);
  assert.equal(response.status, 503, "Dodo retries later instead of a second copy running alongside the first");
  assert.equal(row.received_count, 1);
});

test("a Dodo webhook still within its five-minute processing lease is not run a second time", async () => {
  const { response, row } = await replayReceivedDodoWebhook(120);
  assert.equal(response.status, 503, "slow Dodo calls can keep the first copy running past a minute");
  assert.equal(row.received_count, 1);
});

test("a Dodo webhook whose processing lease ran out is picked up again", async () => {
  const { response, row } = await replayReceivedDodoWebhook(360);
  assert.notEqual(response.status, 503);
  assert.equal(row.received_count, 2);
});

test("one customer's audits never take more than two of the shared audit slots", async () => {
  const db = createTestD1();
  const ids = [
    "4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a",
    "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
    "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c"
  ];
  for (const id of ids) seedRunningJob(db, id, { webhook: false });
  const sent = [];
  const queue = {
    async send(message, options) {
      sent.push({ message, options });
    }
  };
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const runAudit = async () => {
    await gate;
    throw new Error("stop here");
  };
  const env = { WAITLIST_DB: db, AUDIT_QUEUE: queue };
  const context = { privateAddressResolver: async () => false, runAudit };
  const first = processAuditJob(env, ids[0], context);
  const second = processAuditJob(env, ids[1], context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await processAuditJob(env, ids[2], context);
  assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", ids[2])[0].status, "queued");
  assert.equal(sent.length, 1, "the third audit waits its turn in the queue");
  assert.equal(sent[0].message.jobId, ids[2]);
  release();
  await Promise.all([first, second]);
});

test("a Pro customer opens Dodo's billing page to cancel, change card or get invoices", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const env = { DODO_SEOFIXKIT_ENVIRONMENT: "test", DODO_SEOFIXKIT_API_KEY: "dodo_test_key" };
  const portal = () => call(db, "/api/billing/portal", session, env, { method: "POST", body: "{}" });
  const none = await portal();
  assert.equal(none.status, 404);
  assert.equal((await none.json()).code, "NO_BILLING_ACCOUNT");

  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    subscription_id: "sub_123",
    created_at: iso(5),
    updated_at: iso(5)
  });
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", auth: init.headers?.authorization });
    if (String(url).endsWith("/subscriptions/sub_123")) return Response.json({ customer: { customer_id: "cus_9" } });
    return Response.json({ link: "https://test.customer.dodopayments.com/session/abc" });
  };
  try {
    const opened = await portal();
    assert.equal(opened.status, 200);
    assert.equal((await opened.json()).url, "https://test.customer.dodopayments.com/session/abc");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls[1].method, "POST");
  assert.match(calls[1].url, /\/customers\/cus_9\/customer-portal\/session\?return_url=/);
  assert.ok(calls.every((call) => call.auth === "Bearer dodo_test_key"));
  const summary = await (await call(db, "/api/billing/summary", session, env)).json();
  assert.equal(summary.manageBilling, true);
});

test("a deep crawl that outlasts one run picks up where it stopped and never pays for data twice", async () => {
  const db = createTestD1();
  const jobId = "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d";
  seedRunningJob(db, jobId, { webhook: false });
  const objects = new Map();
  const r2 = {
    async put(key, value) {
      objects.set(key, String(value));
    },
    async get(key) {
      return objects.has(key) ? { text: async () => objects.get(key) } : null;
    },
    async delete(key) {
      objects.delete(key);
    }
  };
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    REPORTS: r2,
    AUDIT_QUEUE: {
      async send(message) {
        sent.push(message);
      }
    }
  };
  const resumes = [];
  const runAudit = async (url, _env, options) => {
    resumes.push(options.crawlResume);
    assert.ok(options.crawlStopAt > 0, "every run has a time budget");
    if (resumes.length < 3) return { checkpoint: { pages: [{ url }], head: resumes.length, queue: [url] } };
    return { ...structuredClone(REPORT), warnings: [] };
  };
  const checkpointKey = `audit-checkpoints/${jobId}.json`;
  for (let run = 0; run < 3; run += 1) {
    await processAuditJob(env, jobId, { runAudit, privateAddressResolver: async () => false });
    const [job] = db.rows("SELECT status FROM audit_jobs WHERE id = ?", jobId);
    assert.equal(job.status, run < 2 ? "queued" : "completed");
    if (run === 0) {
      const saved = JSON.parse(objects.get(checkpointKey));
      assert.ok(saved.inputs?.searchData, "Search Console, backlink and keyword data are kept for the next run");
      saved.inputs.searchData.warnings = ["reused"];
      objects.set(checkpointKey, JSON.stringify(saved));
    }
  }
  assert.equal(resumes[0], null);
  assert.equal(resumes[1].head, 1);
  assert.equal(resumes[2].head, 2);
  assert.equal(sent.length, 2, "each unfinished run puts the audit straight back in the queue");
  assert.equal(objects.has(checkpointKey), false, "the checkpoint is removed once the report is saved");
  assert.match(
    [...objects.values()].join("\n"),
    /reused/,
    "the last run used the data gathered by the first, not a second paid lookup"
  );
});

test("public legal pages match the product and security.txt never goes stale", async () => {
  const get = async (path) =>
    (await app.fetch(new Request(`${ORIGIN}${path}`), { WAITLIST_DB: createTestD1() }, ctx)).text();
  const privacy = await get("/privacy");
  assert.ok(privacy.includes("Limited Use"), "Google OAuth verification needs the Limited Use statement");
  for (const processor of ["OpenAI", "Anthropic", "Gemini", "Perplexity", "Dodo Payments", "Cloudflare"])
    assert.ok(privacy.includes(processor), processor);
  assert.match(await get("/terms"), /renew automatically/);
  assert.doesNotMatch(await get("/support"), /do not log in to your CMS/);
  const dpa = await get("/dpa");
  assert.match(dpa, /Subprocessors/);
  const { AI_ANSWER_PROVIDERS } = await import("../shared/subprocessors.js");
  const listed = new Set(AI_ANSWER_PROVIDERS.flatMap((row) => row.hosts));
  const aiHost =
    /api\.(?:openai\.com|anthropic\.com|perplexity\.ai|x\.ai|meta\.ai|search\.brave\.com|dataforseo\.com|mistral\.ai|cohere\.(?:ai|com)|deepseek\.com|groq\.com|together\.xyz)|generativelanguage\.googleapis\.com/g;
  const walk = (dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".js") ? [`${dir}/${entry.name}`] : []
      );
  for (const file of walk("worker"))
    for (const host of fs.readFileSync(file, "utf8").match(aiHost) || [])
      assert.ok(listed.has(host), `${file} calls ${host}, which /dpa doesn't list as a subprocessor`);
  for (const { name } of AI_ANSWER_PROVIDERS) {
    assert.ok(dpa.includes(name), `/dpa lists ${name}`);
    assert.ok(privacy.includes(name), `/privacy lists ${name}`);
  }
  assert.match(dpa, /writing the AI drafts you ask for/, "AI drafts are disclosed");
  const { AI_GOOGLE_DATA_USES } = await import("../shared/subprocessors.js");
  const disclosed = new Set(AI_GOOGLE_DATA_USES.flatMap((row) => row.modules));
  const googleImport = /from "(?:\.\/|\.\.\/lib\/)google(?:-ads)?\.js"|import \* as googleApi/;
  const aiCall = /callModel|api\.anthropic\.com|draftReviewReplies|writeAdCopy/;
  for (const file of walk("worker")) {
    const source = fs.readFileSync(file, "utf8");
    if (googleImport.test(source) && aiCall.test(source))
      assert.ok(
        disclosed.has(file),
        `${file} sends Google data to an AI provider, so AI_GOOGLE_DATA_USES must list it`
      );
  }
  const methodology = await get("/methodology");
  const security = await get("/security");
  for (const [name, page] of [
    ["/methodology", methodology],
    ["/privacy", privacy],
    ["/security", security]
  ])
    assert.doesNotMatch(
      page,
      /never sent to an AI provider|send it to AI providers on our own/,
      `${name} keeps no false Google AI claim`
    );
  assert.match(
    methodology,
    /only for the review reply drafts, .*title and description fixes.* and report translations you turn on or ask for/
  );
  assert.doesNotMatch(privacy, /Otherwise it reaches an AI only/);
  for (const { data } of AI_GOOGLE_DATA_USES) assert.ok(privacy.includes(data), `/privacy names ${data}`);
  for (const use of ["review themes", "answers to questions about your report", "schema copied from a page you name"])
    assert.ok(dpa.includes(use), `/dpa lists ${use}`);
  assert.match(privacy, /we leave out the reviewer/);
  const { reviewReplyPrompt } = await import("../worker/lib/review-replies.js");
  assert.doesNotMatch(
    reviewReplyPrompt("Acme", [{ id: "r1", stars: 5, reviewer: "Jane Q. Reviewer", comment: "Great" }]),
    /Jane/,
    "reviewers' names never reach the AI provider"
  );
  assert.doesNotMatch(await get("/llms.txt"), /private-beta|checkout is not live/);
  const expires = Date.parse((await get("/.well-known/security.txt")).match(/Expires: (\S+)/)[1]);
  assert.ok(expires > Date.now() + 90 * DAY && expires < Date.now() + 366 * DAY);
});

test("launch traffic keeps its first channel through sign-in and shows up next to sales", async () => {
  const { salesBySource } = await import("../worker/lib/attribution.js");
  const db = createTestD1();
  const join = (body, referer = `${ORIGIN}/pricing`) =>
    call(db, "/api/waitlist", null, {}, { method: "POST", body: JSON.stringify(body), headers: { referer } });

  let response = await join({
    email: "ph@acme.dev",
    ref: "producthunt",
    firstReferrer: "https://www.producthunt.com/posts/x"
  });
  assert.equal(response.status, 200);
  response = await join({ email: "ph@acme.dev" });
  assert.equal(response.status, 200);
  await join({ email: "hn@acme.dev", firstReferrer: "https://news.ycombinator.com/item?id=1" });
  await join({ email: "direct@acme.dev" }, `${ORIGIN}/`);

  const lead = await db
    .prepare("SELECT utm_source, referrer FROM waitlist_leads WHERE email = ?")
    .bind("ph@acme.dev")
    .first();
  assert.deepEqual({ ...lead }, { utm_source: "producthunt", referrer: "https://www.producthunt.com/posts/x" });

  db.insert("fix_requests", {
    id: "fr-1",
    report_id: "r-1",
    owner_email: "ph@acme.dev",
    target_url: "https://acme.dev/",
    target_host: "acme.dev",
    status: "paid",
    is_test: 0,
    payment_amount: 9900,
    payment_currency: "USD",
    paid_at: iso(0),
    created_at: iso(0),
    updated_at: iso(0)
  });
  const sources = await salesBySource({ WAITLIST_DB: db }, iso(7));
  const by = Object.fromEntries(sources.map((row) => [row.source, row]));
  assert.deepEqual(by.producthunt, {
    source: "producthunt",
    signIns: 1,
    buyers: 1,
    fixPackRevenueMinor: { USD: 9900 }
  });
  assert.equal(by["news.ycombinator.com"].signIns, 1);
  assert.equal(by.direct.signIns, 1);
  assert.equal(sources[0].source, "producthunt", "paying channels sort first");
});

test("ASVS V3.4.3: every HTML page runs inline scripts only with its own nonce, never 'unsafe-inline'", async () => {
  const db = createTestD1();
  for (const path of ["/pricing", "/tools/meta-tags", "/proof", "/status"]) {
    const first = await call(db, path);
    const second = await call(db, path);
    const policy = first.headers.get("content-security-policy");
    const scriptSrc = policy.split(";").find((part) => part.trim().startsWith("script-src"));
    assert.doesNotMatch(scriptSrc, /unsafe-inline/, path);
    assert.match(policy, /object-src 'none'/, path);
    const nonce = /'nonce-([^']+)'/.exec(scriptSrc)[1];
    assert.notEqual(nonce, /'nonce-([^']+)'/.exec(second.headers.get("content-security-policy"))[1], path);
    const html = await first.text();
    assert.doesNotMatch(html, /__SFK_NONCE__/, path);
    for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
      const runsInline = !/\bsrc=/.test(tag) && !/application\/ld\+json/.test(tag);
      assert.equal(tag.includes(`nonce="${nonce}"`), runsInline, `${path}: ${tag}`);
    }
  }
});

test("ASVS V3.4.3: a script tag that reaches a page from outside our templates never gets the page nonce", async () => {
  const injected = new Response(
    `<p>hi</p><script nonce="__SFK_NONCE__">ours()</script><script>evil()</script><script src="https://evil.example/x.js"></script>`,
    { headers: secureHeaders({ "content-type": "text/html; charset=utf-8" }) }
  );
  const html = await (await withScriptNonce(injected)).text();
  const tags = [...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => tag);
  assert.match(tags[0], /nonce="[A-Za-z0-9+/=]{20,}"/);
  assert.equal(tags[1], "<script>");
  assert.doesNotMatch(tags[2], /nonce/);
});

test("ASVS V3.4.3: every inline script in our own templates carries the nonce placeholder", () => {
  const routes = fs.readdirSync("worker/routes", { recursive: true }).filter((name) => name.endsWith(".js"));
  const files = ["index.html", ...routes.map((name) => `worker/routes/${name}`)];
  files.push("shared/white-label-report.js", "shared/public-check/client.js");
  for (const file of files.filter((name) => fs.existsSync(name))) {
    for (const [tag] of fs.readFileSync(file, "utf8").matchAll(/<script\b[^>]*>/gi)) {
      if (/\bsrc=|ld\+json|application\/json|\\b|\[\^/.test(tag)) continue;
      assert.ok(tag.includes('nonce="__SFK_NONCE__"'), `${file}: ${tag}`);
    }
  }
});

test("ASVS V3.3.1: over HTTPS the session cookie is __Host- prefixed, and the old name still signs in", async () => {
  const db = createTestD1();
  const token = signIn(db);
  const legacy = await call(db, "/api/beta/session", token);
  assert.equal(legacy.status, 200);
  const prefixed = await app.fetch(
    new Request(`${ORIGIN}/api/beta/session`, { headers: { cookie: `__Host-sfk_session=${token}` } }),
    { WAITLIST_DB: db },
    ctx
  );
  assert.equal(prefixed.status, 200);
});

test("open checkouts get one reminder, new subscribers one welcome, and the waitlist one launch email only when switched on", async () => {
  const { sendLifecycleEmails } = await import("../worker/lib/lifecycle-emails.js");
  const db = createTestD1();
  const sent = [];
  const hoursAgo = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    SEOFIXKIT_LAUNCH_DATE: "2026-01-01",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const fix = (id, owner, status, createdHoursAgo, paid = null) =>
    db.insert("fix_requests", {
      id,
      report_id: `report-${id}`,
      owner_email: owner,
      target_url: "https://acme.dev/",
      target_host: "acme.dev",
      status,
      is_test: 0,
      checkout_created_at: hoursAgo(createdHoursAgo),
      paid_at: paid,
      created_at: hoursAgo(createdHoursAgo),
      updated_at: hoursAgo(createdHoursAgo)
    });
  fix("open", "left@acme.dev", "checkout_created", 3);
  fix("fresh", "fresh@acme.dev", "checkout_created", 0.5);
  fix("stale", "stale@acme.dev", "checkout_created", 72);
  fix("paid", "paid@acme.dev", "paid", 3, hoursAgo(2));
  db.insert("plan_checkout_sessions", {
    owner_email: "agency@acme.dev",
    offer_key: "agency_workspace",
    checkout_created_at: hoursAgo(5),
    updated_at: hoursAgo(5)
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: "pro@acme.dev",
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo-webhook",
    provider: "dodo",
    created_at: hoursAgo(1),
    updated_at: hoursAgo(1)
  });
  db.insert("waitlist_leads", {
    email: "early@acme.dev",
    source: "locked-homepage",
    created_at: "2025-12-01T00:00:00Z",
    updated_at: "2025-12-01T00:00:00Z"
  });

  await sendLifecycleEmails(env);
  const to = (subject) =>
    sent
      .filter((m) => subject.test(m.subject))
      .map((m) => m.to)
      .sort();
  assert.deepEqual(to(/fixes are one step away/), ["left@acme.dev"], "only the open checkout from 2-48 hours ago");
  assert.deepEqual(to(/Agency Workspace checkout/), ["agency@acme.dev"]);
  assert.deepEqual(to(/Welcome to Pro/), ["pro@acme.dev"]);
  assert.deepEqual(to(/is live/), [], "the launch email stays off until switched on");
  assert.match(sent.find((m) => m.to === "left@acme.dev").text, /\/beta\/reports\/report-open/);

  const before = sent.length;
  await sendLifecycleEmails(env);
  assert.equal(sent.length, before, "nothing is sent twice");

  await sendLifecycleEmails({ ...env, SEOFIXKIT_LAUNCH_EMAIL: "true" });
  assert.deepEqual(to(/is live/), ["early@acme.dev"]);
  assert.match(sent.at(-1).text, /Stop these emails: https:\/\/seofixkit\.com\/email\/unsubscribe\//);
});

test("a customer whose score rose gets one feedback ask, and a quote is only usable with their permission", async () => {
  const { sendFeedbackAsks } = await import("../worker/routes/feedback.js");
  const db = createTestD1();
  const sent = [];
  const env = {
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    ADMIN_EXPORT_TOKEN: "admin-token",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const report = (id, owner, score, daysAgo) =>
    db.insert("audit_reports", {
      id,
      url: "https://acme.dev/",
      origin: "https://acme.dev",
      score,
      summary_json: "{}",
      report_json: "{}",
      created_at: iso(daysAgo),
      updated_at: iso(daysAgo),
      owner_email: owner,
      owner_session_hash: "s",
      target_host: "acme.dev",
      expires_at: iso(-29)
    });
  report("a1", "up@acme.dev", 61, 10);
  report("a2", "up@acme.dev", 84, 1);
  report("b1", "flat@acme.dev", 70, 10);
  report("b2", "flat@acme.dev", 72, 1);

  await sendFeedbackAsks({ ...env, WAITLIST_DB: db });
  await sendFeedbackAsks({ ...env, WAITLIST_DB: db });
  assert.deepEqual(
    sent.map((m) => m.to),
    ["up@acme.dev"],
    "only a real gain earns an ask, and only once"
  );
  assert.match(sent[0].subject, /went from 61 to 84/);
  const path = sent[0].text.match(/\/feedback\/[a-f0-9]{48}/)[0];

  const form = await call(db, path, null, env);
  assert.equal(form.status, 200);
  assert.match(await form.text(), /How likely are you to recommend/);

  for (const blank of [{}, { score: "" }, { score: "  " }]) {
    const unscored = await call(db, path, null, env, {
      method: "POST",
      body: new URLSearchParams(blank),
      headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }
    });
    assert.match(await unscored.text(), /How likely are you to recommend/, "a post with no score asks again");
  }

  const answer = await call(db, path, null, env, {
    method: "POST",
    body: new URLSearchParams({
      score: "9",
      quote: "Found the canonical bug Ahrefs missed.",
      publish: "yes",
      name: "Priya"
    }),
    headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }
  });
  assert.equal(answer.status, 200);
  assert.match(await answer.text(), /Thank you/);

  const admin = { authorization: "Bearer admin-token" };
  const list = await (await call(db, "/admin/feedback", null, env, { headers: admin })).json();
  assert.equal(list.answered, 1);
  assert.equal(list.nps, 100);
  const token = path.split("/").pop();
  const approve = await call(db, `/admin/feedback/${token}/approve`, null, env, { method: "POST", headers: admin });
  assert.equal(approve.status, 200);
});

test("a noindexed sign-in page is guarded, not reported as a critical noindex", async () => {
  const { isPrivateSignInPage } = await import("../shared/nav-rules.js");
  const noindex = { reasons: [{ code: "noindex", label: "X-Robots-Tag header says noindex" }] };
  const page = (url, title, indexability = noindex) => ({ url, rendered: { title }, indexability });
  assert.equal(isPrivateSignInPage(page("https://acme.dev/beta/billing", "Sign in · Acme")), true);
  assert.equal(isPrivateSignInPage(page("https://acme.dev/welcome", "Log in to Acme")), true);
  assert.equal(isPrivateSignInPage(page("https://acme.dev/login", "Acme")), true);
  assert.equal(isPrivateSignInPage(page("https://acme.dev/pricing", "Pricing - Acme")), false);
  assert.equal(isPrivateSignInPage(page("https://acme.dev/login", "Sign in", { reasons: [] })), false);
});

test("every prompt built from a report that carries Search Console data is listed as a Google-data AI use", async () => {
  const { searchOpportunityRepairs } = await import("../shared/search-opportunities.js");
  const { AI_GOOGLE_DATA_USES } = await import("../shared/subprocessors.js");
  const disclosed = new Set(AI_GOOGLE_DATA_USES.flatMap((row) => row.modules));
  const gsc = "gsc-only-query-7731";
  const url = "https://acme.example/widgets";
  const report = {
    url: "https://acme.example/",
    score: 70,
    summary: { critical: 1, warnings: 0, notices: 0, pagesScanned: 1 },
    pages: [{ url, finalUrl: url, ok: true, static: { title: "Widgets", description: "", h1s: ["Widgets"] } }],
    searchOpportunities: { goldenPages: { pages: [{ pageUrl: url, queries: [{ query: gsc, clicks: 3 }] }] } },
    findings: [
      {
        title: "Answer the top search query",
        severity: "critical",
        evidence: `The top search query "${gsc}" gets impressions but no answer block.`,
        why: "People search for this.",
        fix: "Add an answer."
      }
    ],
    repairPlan: [
      { title: "Answer the top search query", severity: "critical", scoreGain: 4 },
      ...searchOpportunityRepairs({
        status: "ready",
        index: { notIndexed: [], inspected: 0 },
        vanishedPages: [],
        sitemaps: [],
        ctrLeaks: [],
        cannibalization: [],
        strikingDistance: [],
        breakouts: [],
        fanOut: [],
        questions: [],
        unseenCrawledPages: [],
        comparisons: [{ query: gsc, impressions: 900, position: 7, url, action: "create", suggestedPath: "/vs" }]
      })
    ],
    paidAds: { keywordPlan: { bidGaps: [], alreadyWinning: [] } }
  };
  const { metaFacts } = await import("../shared/ai-page-fixes.js");
  const { assistantPrompt } = await import("../shared/report-assistant.js");
  const { translationStrings } = await import("../shared/report-language.js");
  const { summaryFacts } = await import("../shared/agency-kit.js");
  const { adCopyFacts } = await import("../shared/ad-copy.js");
  const prompts = [
    ["worker/lib/ai-page-fixes.js", metaFacts(report, [url])],
    ["worker/lib/report-assistant.js", assistantPrompt(report, "What first?")],
    ["worker/routes/report-translation.js", translationStrings(report)],
    ["worker/routes/agency/client-summaries.js", summaryFacts(report)],
    ["worker/lib/ad-copy.js", adCopyFacts(report, { landingUrl: url })]
  ];
  assert.ok(JSON.stringify(prompts[0][1]).includes(gsc), "the fixture really reaches an AI prompt");
  assert.ok(JSON.stringify(prompts[2][1]).includes(gsc), "search-opportunity fix text reaches the translator");
  for (const [module, prompt] of prompts)
    if (JSON.stringify(prompt).includes(gsc))
      assert.ok(
        disclosed.has(module),
        `${module} sends Search Console data to an AI provider, so AI_GOOGLE_DATA_USES must list it`
      );
});
