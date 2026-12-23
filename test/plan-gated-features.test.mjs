import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { uptimeDetail } from "../src/lib/labels.js";
import { app } from "../worker/index.js";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { CALLRAIL_PLAN_ERROR, syncDueCallRail } from "../worker/lib/callrail.js";
import { runMetaTemplates } from "../worker/lib/meta-templates.js";
import { PLAN_REASON, runOutreachMail, saveMailConnection } from "../worker/lib/outreach-mail.js";
import { SCHEDULE_PLAN_PAUSED, runDueAuditSchedules } from "../worker/routes/audits.js";
import { LARGE_CRAWL_PLAN_ENDED, runDueLargeRenderedCrawlWorkers } from "../worker/routes/large-crawls.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@site.example";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

const subscribe = (db, offer = "proof_monitoring") =>
  db.insert("offer_entitlements", {
    id: `ent-${offer}`,
    owner_email: OWNER,
    offer_key: offer,
    provider: "dodo",
    status: "active",
    created_at: iso(Date.now() - 40 * DAY),
    updated_at: iso(Date.now() - 40 * DAY)
  });

const schedule = (db, index, nextRunAt) =>
  db.insert("audit_schedules", {
    id: `s${index}`,
    owner_email: OWNER,
    access_mode: "invite",
    target_url: `https://site${index}.example/`,
    target_host: `site${index}.example`,
    status: "active",
    next_run_at: nextRunAt,
    created_at: iso(Date.now() - (100 - index) * DAY),
    updated_at: iso(Date.now() - DAY)
  });

test("downtime alerts are offered with Pro or Agency, not a one-time Fix Pack", () => {
  assert.match(uptimeDetail({}, false), /Pro or Agency Workspace/);
  assert.doesNotMatch(uptimeDetail({}, false), /Fix Pack/);
});

test("follow-ups stop sending when the owner's subscription has ended", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const now = Date.parse("2026-12-10T10:00:00.000Z");
  await saveMailConnection(env, OWNER, "google", { refreshToken: "r", email: OWNER, canRead: true });
  db.insert("outreach_messages", {
    id: "m1",
    owner_email: OWNER,
    site_domain: "site.example",
    prospect_domain: "blog.net",
    to_email: "ed@blog.net",
    subject: "Hi",
    body: "Bump",
    step: 1,
    provider: "google",
    thread_id: "t1",
    status: "scheduled",
    send_at: iso(now - 1000),
    created_at: iso(now - 3 * DAY)
  });
  const sent = [];
  const fetcher = async (url) => {
    sent.push(String(url));
    return Response.json({ access_token: "token", id: "x", threadId: "t1", messages: [] });
  };
  const result = await runOutreachMail(env, { fetcher, now });
  assert.equal(result.sent, 0);
  assert.ok(!sent.some((url) => url.includes("/messages/send")));
  assert.deepEqual(db.rows("SELECT status, error FROM outreach_messages"), [
    { status: "scheduled", error: PLAN_REASON }
  ]);
});

test("a hosted agent desk goes dark once its owner has no subscription", async () => {
  const db = createTestD1();
  db.insert("agent_desks", {
    target_host: "cafe.example",
    owner_email: OWNER,
    enabled: 1,
    index_json: JSON.stringify({ pages: [] }),
    indexed_at: iso(Date.now()),
    created_at: iso(Date.now()),
    updated_at: iso(Date.now())
  });
  const response = await app.fetch(
    new Request("https://seofixkit.com/agent-desk/cafe.example/ask?query=menu", {
      headers: { "cf-connecting-ip": "203.0.113.7" }
    }),
    { WAITLIST_DB: db },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(response.status, 404);
});

test("CallRail sync pauses without a paid plan", async () => {
  const db = createTestD1();
  db.insert("callrail_connections", {
    owner_email: OWNER,
    config_sealed: "{}",
    created_at: iso(Date.now())
  });
  let calls = 0;
  const results = await syncDueCallRail(
    { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") },
    {
      fetcher: async () => {
        calls += 1;
        return Response.json({});
      }
    }
  );
  assert.equal(calls, 0);
  assert.deepEqual(results, [{ ok: false, skipped: "plan" }]);
  assert.equal(db.rows("SELECT last_error FROM callrail_connections")[0].last_error, CALLRAIL_PLAN_ERROR);
});

test("weekly checks pause when the owner has no plan, and resume within the limit", async () => {
  const db = createTestD1();
  schedule(db, 1, iso(Date.now() - 1000));
  await runDueAuditSchedules({ WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" });
  const [row] = db.rows("SELECT last_error, next_run_at, last_job_id FROM audit_schedules");
  assert.equal(row.last_error, SCHEDULE_PLAN_PAUSED);
  assert.equal(row.last_job_id, null);
  assert.ok(Date.parse(row.next_run_at) > Date.now());
});

test("after a downgrade, schedules past the plan's limit stop running", async () => {
  const db = createTestD1();
  subscribe(db);
  for (let index = 1; index <= 5; index += 1) schedule(db, index, iso(Date.now() + 3 * DAY));
  schedule(db, 6, iso(Date.now() - 1000));
  await runDueAuditSchedules({ WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" });
  assert.equal(db.rows("SELECT last_error FROM audit_schedules WHERE id = 's6'")[0].last_error, SCHEDULE_PLAN_PAUSED);
});

test("AI visibility only runs the sites the current plan covers", async () => {
  const db = createTestD1();
  subscribe(db);
  const now = Date.now();
  for (let index = 1; index <= 4; index += 1)
    db.insert("ai_visibility_sites", {
      id: `v${index}`,
      owner_email: OWNER,
      target_host: `site${index}.example`,
      brand_json: JSON.stringify({ name: `Site ${index}` }),
      prompts_json: JSON.stringify([{ text: "best site?" }]),
      status: "active",
      next_run_at: index === 4 ? iso(now - 1000) : iso(now + 3 * DAY),
      created_at: iso(now - (10 - index) * DAY),
      updated_at: iso(now - DAY)
    });
  const result = await runAiVisibility(
    { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" },
    { fetcher: async () => Response.json({}) }
  );
  assert.equal(result.started, 0);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM ai_visibility_runs")[0].n, 0);
  assert.ok(Date.parse(db.rows("SELECT next_run_at FROM ai_visibility_sites WHERE id = 'v4'")[0].next_run_at) > now);
});

test("weekly templates stop once the newest report is no longer covered", async () => {
  const db = createTestD1();
  const now = Date.now();
  for (const [id, days] of [
    ["paid-report", 60],
    ["new-report", 1]
  ])
    db.insert("audit_reports", {
      id,
      url: "https://site.example/",
      origin: "https://site.example",
      score: 70,
      summary_json: "{}",
      report_json: JSON.stringify({ pages: [] }),
      created_at: iso(now - days * DAY),
      updated_at: iso(now - days * DAY),
      owner_email: OWNER,
      owner_session_hash: "s",
      target_host: "site.example"
    });
  db.insert("meta_template_sets", {
    owner_email: OWNER,
    site_host: "site.example",
    report_id: "paid-report",
    auto_apply: 1,
    connection_id: "c1",
    created_at: iso(now - 60 * DAY),
    updated_at: iso(now - 60 * DAY)
  });
  let applied = 0;
  const [outcome] = await runMetaTemplates(
    { WAITLIST_DB: db },
    {
      now,
      unlocked: async (_env, _access, reportId) => reportId === "paid-report",
      apply: async () => {
        applied += 1;
        return { result: { ok: true } };
      }
    }
  );
  assert.equal(outcome.status, "skipped");
  assert.equal(applied, 0);
});

test("a large crawl stops rendering when its plan has ended", async () => {
  const db = createTestD1();
  const stamp = iso(Date.now() - DAY);
  db.insert("large_crawl_jobs", {
    id: "lc1",
    owner_email: OWNER,
    target_url: "https://site.example/",
    target_host: "site.example",
    status: "running",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("large_crawl_batches", {
    id: "b1",
    crawl_job_id: "lc1",
    batch_index: 0,
    start_index: 0,
    end_index: 999,
    status: "queued",
    created_at: stamp,
    updated_at: stamp
  });
  let opened = 0;
  await runDueLargeRenderedCrawlWorkers(
    { WAITLIST_DB: db, BROWSER: {} },
    {
      openRenderSession: async () => {
        opened += 1;
        return { renderPage: async () => ({}), close: async () => {} };
      },
      sleep: async () => {}
    }
  );
  assert.equal(opened, 0);
  assert.deepEqual(db.rows("SELECT status, error FROM large_crawl_jobs"), [
    { status: "failed", error: LARGE_CRAWL_PLAN_ENDED }
  ]);
});
