import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { LARGE_CRAWL_PLANS, largeCrawlPlanFor } from "../shared/crawl-depth.js";
import { LARGE_CRAWL_ISSUES } from "../shared/large-crawl-issues.js";
import { createLargeRenderedCrawlJob, discoveredLargeCrawlRows } from "../shared/large-rendered-crawl.js";
import { app } from "../worker/index.js";
import {
  insertLargeRenderedCrawl,
  largeCrawlBillingStatus,
  largeCrawlFrontierChunks,
  largeCrawlQuotaStatus,
  runDueLargeRenderedCrawlWorkers,
  storeLargeCrawlFrontierChunk
} from "../worker/routes/large-crawls.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const now = () => new Date().toISOString();

function entitle(db, offerKey, owner = OWNER) {
  db.insert("offer_entitlements", {
    id: `ent_${offerKey}_${owner}`,
    owner_email: owner,
    offer_key: offerKey,
    status: "active",
    source: "dodo",
    created_at: now(),
    updated_at: now()
  });
}

function signIn(db) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  return token;
}

test("large crawls follow the plan: none without one, 10k on Pro, 50k on Agency, and a kill switch", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const access = { ownerEmail: OWNER, accessMode: "self-serve" };
  const none = await largeCrawlBillingStatus(env, access);
  assert.equal(none.ok, false);
  assert.equal(none.code, "LARGE_CRAWL_PLAN_REQUIRED");
  entitle(db, "proof_monitoring");
  const pro = await largeCrawlBillingStatus(env, access);
  assert.equal(pro.pagesPerCrawl, 10000);
  assert.equal(pro.crawlsPerMonth, LARGE_CRAWL_PLANS.pro.crawlsPerMonth);
  entitle(db, "agency_workspace");
  assert.equal((await largeCrawlBillingStatus(env, access)).pagesPerCrawl, 50000);
  assert.equal((await largeCrawlBillingStatus({ ...env, SEOFIXKIT_LARGE_CRAWL_ENABLED: "false" }, access)).ok, false);
  assert.equal(largeCrawlPlanFor([{ offer_key: "agency_workspace", status: "cancelled" }]), null);
});

test("the monthly large-crawl allowance stops the next crawl once it is used", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const billing = { crawlsPerMonth: 2, planLabel: "Pro" };
  for (const [index, host] of ["a.example", "b.example"].entries()) {
    const ok = await largeCrawlQuotaStatus(
      null,
      env,
      { ownerEmail: OWNER, sessionHash: `s${index}` },
      `https://${host}/`,
      billing
    );
    assert.equal(ok.ok, true, host);
  }
  const blocked = await largeCrawlQuotaStatus(
    null,
    env,
    { ownerEmail: OWNER, sessionHash: "s9" },
    "https://c.example/",
    billing
  );
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /2 large crawls a month/);
});

test("link discovery adds only new same-site pages, never assets, and never past the cap", () => {
  const pages = [
    {
      depth: 0,
      links: [
        { href: "https://shop.example/a" },
        { href: "https://shop.example/a#top" },
        { href: "https://shop.example/logo.png" },
        { href: "https://other.example/x" },
        { href: "https://shop.example/b" },
        { href: "https://shop.example/c" }
      ]
    }
  ];
  const { rows, batch } = discoveredLargeCrawlRows({
    jobId: "job",
    targetUrl: "https://shop.example/",
    pages,
    known: new Set(["https://shop.example/b"]),
    remaining: 1,
    batchIndex: 3
  });
  assert.deepEqual(
    rows.map((row) => row.url),
    ["https://shop.example/a"]
  );
  assert.equal(rows[0].depth, 1);
  assert.equal(batch.batchIndex, 3);
  assert.equal(batch.plannedUrlCount, 1);
  assert.equal(
    discoveredLargeCrawlRows({ jobId: "j", targetUrl: "https://shop.example/", pages, remaining: 0 }).batch,
    null
  );
});

const SITE_PAGES = 120;
function fakePage(url) {
  const index = Number(new URL(url).pathname.slice(2) || 0);
  if (index === 7) return { url, finalUrl: url, status: 404, rendered: { internalLinks: [] } };
  const links = [1, 2, 3].map((step) => ({ href: `https://big.example/p${(index * 3 + step) % SITE_PAGES}` }));
  return {
    url,
    finalUrl: url,
    status: 200,
    rendered: {
      title: index % 10 === 0 ? "Same title" : `Page ${index}`,
      description: index === 5 ? "" : `About page ${index}`,
      h1s: [`Page ${index}`],
      robots: index === 9 ? "noindex" : "",
      canonical: url,
      schemaTypes: ["WebPage"],
      wordCount: index === 11 ? 40 : 600,
      internalLinks: links
    }
  };
}

test("a Pro crawl started from one URL discovers the site by links, finishes, and sums every issue", async () => {
  const db = createTestD1();
  entitle(db, "proof_monitoring");
  const session = signIn(db);
  const env = { WAITLIST_DB: db, BROWSER: {} };
  const created = createLargeRenderedCrawlJob({
    ownerEmail: OWNER,
    targetUrl: "https://big.example/p0",
    targetPages: 100,
    inventoryUrls: []
  });
  created.job.frontierIngestionStatus = "complete";
  created.job.frontierStoredCount = created.frontierRows.length;
  await insertLargeRenderedCrawl(env, created);
  const renderSession = { concurrency: 4, renderPage: async (url) => fakePage(url), close: async () => {} };
  for (let tick = 0; tick < 10; tick += 1) {
    await runDueLargeRenderedCrawlWorkers(env, { openRenderSession: async () => renderSession, sleep: async () => {} });
  }
  const job = db.sqlite.prepare("SELECT * FROM large_crawl_jobs").get();
  assert.equal(job.frontier_url_count, 100, "discovery stops at the crawl's page cap");
  assert.equal(job.rendered_url_count, 100);
  assert.equal(job.status, "completed");
  assert.equal(job.merge_status, "merged");

  const response = await app.fetch(
    new Request(`https://seofixkit.com/api/large-crawls/${job.id}`, {
      headers: { cookie: `sfk_beta_session=${session}` }
    }),
    env,
    ctx
  );
  const { largeCrawl } = await response.json();
  const counts = Object.fromEntries(largeCrawl.siteSummary.issues.map((issue) => [issue.id, issue.count]));
  assert.equal(largeCrawl.siteSummary.pagesChecked, 100);
  assert.equal(counts["error-status"], 1);
  assert.equal(counts.noindex, 1);
  assert.equal(counts["missing-description"], 1);
  assert.equal(counts["thin-content"], 1);
  assert.ok(counts["duplicate-title"] >= 2);
  for (const issue of largeCrawl.siteSummary.issues)
    assert.ok(LARGE_CRAWL_ISSUES.some((known) => known.id === issue.id));

  const csv = await app.fetch(
    new Request(`https://seofixkit.com/api/large-crawls/${job.id}/issues/error-status.csv`, {
      headers: { cookie: `sfk_beta_session=${session}` }
    }),
    env,
    ctx
  );
  assert.equal(csv.status, 200);
  assert.deepEqual([...new Uint8Array(await csv.clone().arrayBuffer()).slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const lines = (await csv.text()).trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^https:\/\/big\.example\/p7,/);

  const list = await (
    await app.fetch(
      new Request("https://seofixkit.com/api/large-crawls", { headers: { cookie: `sfk_beta_session=${session}` } }),
      env,
      ctx
    )
  ).json();
  assert.equal(list.allowance.pagesPerCrawl, 10000);

  const key = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: "tok_large",
    owner_email: OWNER,
    token_hash: createHash("sha256").update(key).digest("hex"),
    token_prefix: key.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const api = (path, method = "GET") =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, { method, headers: { authorization: `Bearer ${key}` } }),
      env,
      ctx
    );
  const viaApi = await (await api(`/v1/large-crawls/${job.id}`)).json();
  assert.equal(viaApi.large_crawl.status, "completed");
  assert.equal(viaApi.large_crawl.report_id, undefined);
  assert.equal(viaApi.large_crawl.site_summary.pages_checked, 100);
  const errorIssue = viaApi.large_crawl.site_summary.issues.find((issue) => issue.id === "error-status");
  assert.equal(errorIssue.csv_url, `/v1/large-crawls/${job.id}/issues/error-status.csv`);
  const apiCsv = await api(errorIssue.csv_url);
  assert.equal(apiCsv.status, 200);
  assert.match(await apiCsv.text(), /big\.example\/p7/);
  const merged = await api(`/v1/large-crawls/${job.id}/merge`, "POST");
  assert.equal(merged.status, 200);
  const mergedBody = await merged.json();
  assert.equal(mergedBody.status, "completed");
  assert.equal(mergedBody.large_crawl.site_summary.pages_checked, 100);
});

test("a big frontier lands through the queue in chunks, batches stay unclaimable until every URL is stored", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const urls = Array.from({ length: 2500 }, (_, index) => `https://big.example/page-${index}-${"x".repeat(40)}`);
  const created = createLargeRenderedCrawlJob({
    ownerEmail: OWNER,
    targetUrl: "https://big.example/",
    targetPages: 2500,
    inventoryUrls: urls
  });
  const firstBatch = created.batches[0];
  const firstRows = created.frontierRows.filter((row) => row.batchId === firstBatch.id);
  const laterRows = created.frontierRows.filter((row) => row.batchId !== firstBatch.id);
  await insertLargeRenderedCrawl(env, {
    ...created,
    job: { ...created.job, frontierIngestionStatus: "ingesting", frontierStoredCount: firstRows.length },
    batches: created.batches.map((batch, index) => (index ? { ...batch, status: "waiting" } : batch)),
    frontierRows: firstRows
  });
  const chunks = largeCrawlFrontierChunks(laterRows);
  assert.ok(chunks.length > 1, "rows are split into queue-sized messages");
  for (const chunk of chunks) assert.ok(JSON.stringify(chunk).length < 100_000);
  const message = (rows) => ({ kind: "large-crawl-frontier", jobId: created.job.id, rows, finalStatus: "complete" });
  const state = () =>
    db.sqlite.prepare("SELECT frontier_stored_count, frontier_ingestion_status FROM large_crawl_jobs").get();
  const waiting = () =>
    db.sqlite.prepare("SELECT COUNT(*) AS n FROM large_crawl_batches WHERE status = 'waiting'").get().n;

  await storeLargeCrawlFrontierChunk(env, message(chunks[0]));
  await storeLargeCrawlFrontierChunk(env, message(chunks[0]));
  assert.equal(state().frontier_ingestion_status, "ingesting");
  assert.equal(state().frontier_stored_count, firstRows.length + chunks[0].length, "a retried message counts once");
  assert.ok(waiting() > 0);

  for (const chunk of chunks.slice(1)) await storeLargeCrawlFrontierChunk(env, message(chunk));
  assert.deepEqual({ ...state() }, { frontier_stored_count: 2500, frontier_ingestion_status: "complete" });
  assert.equal(waiting(), 0, "batches open for rendering once the frontier is whole");
});

test("a null seed URL is skipped instead of failing the crawl", () => {
  const created = createLargeRenderedCrawlJob({
    ownerEmail: OWNER,
    targetUrl: "https://big.example/",
    targetPages: 100,
    seedUrls: [null, "https://big.example/seeded"],
    inventoryUrls: []
  });
  assert.ok(created.frontierRows.some((row) => row.url === "https://big.example/seeded"));
});

test("null entries in a batch proof are skipped and the real pages are still saved", async () => {
  const db = createTestD1();
  entitle(db, "proof_monitoring");
  const session = signIn(db);
  const env = { WAITLIST_DB: db, BROWSER: {}, SEOFIXKIT_LARGE_CRAWL_WORKER_TOKEN: "worker-token" };
  const created = createLargeRenderedCrawlJob({
    ownerEmail: OWNER,
    targetUrl: "https://big.example/p1",
    targetPages: 100,
    inventoryUrls: []
  });
  created.job.frontierIngestionStatus = "complete";
  created.job.frontierStoredCount = created.frontierRows.length;
  await insertLargeRenderedCrawl(env, created);
  const job = db.sqlite.prepare("SELECT * FROM large_crawl_jobs").get();
  const batch = db.sqlite.prepare("SELECT * FROM large_crawl_batches ORDER BY batch_index LIMIT 1").get();
  db.sqlite
    .prepare("UPDATE large_crawl_batches SET status = 'running', leased_at = ? WHERE id = ?")
    .run(now(), batch.id);
  db.sqlite.prepare("UPDATE large_crawl_frontier SET status = 'rendering' WHERE batch_id = ?").run(batch.id);
  const frontier = db.sqlite.prepare("SELECT * FROM large_crawl_frontier WHERE batch_id = ? LIMIT 1").get(batch.id);
  const response = await app.fetch(
    new Request(`https://seofixkit.com/api/large-crawls/${job.id}/batches/${batch.id}/proof`, {
      method: "POST",
      headers: {
        cookie: `sfk_beta_session=${session}`,
        "content-type": "application/json",
        "x-seofixkit-worker-token": "worker-token"
      },
      body: JSON.stringify({
        pages: [null, 5, { ...fakePage(frontier.url), frontierId: frontier.id }],
        failures: [null]
      })
    }),
    env,
    ctx
  );
  assert.equal(response.status, 200);
  const saved = db.sqlite.prepare("SELECT status FROM large_crawl_frontier WHERE id = ?").get(frontier.id);
  assert.equal(saved.status, "rendered");
});
