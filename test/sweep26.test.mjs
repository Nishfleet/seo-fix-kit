import assert from "node:assert/strict";
import test from "node:test";
import { runMetaTemplates } from "../worker/lib/meta-templates.js";
import { LARGE_CRAWL_PLAN_ENDED, runDueLargeRenderedCrawlWorkers } from "../worker/routes/large-crawls.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@site.example";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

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
