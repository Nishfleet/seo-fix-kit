import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuditEngine } from "../../shared/audit-engine.js";
import {
  LARGE_RENDERED_CRAWL_MAX_RETRIES,
  createLargeRenderedCrawlJob,
  largeRenderedCrawlProofFromPage
} from "../../shared/large-rendered-crawl.js";
import { createTestD1 } from "../../test/support/d1.mjs";
import { insertLargeRenderedCrawl, runDueLargeRenderedCrawlWorkers } from "./large-crawls.js";

const ORIGIN = "https://public.example";
const OWNER = "owner@example.com";
const NOW = "2026-12-01T00:00:00.000Z";
const noSleep = async () => {};

function random(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function randomSite(rand, size) {
  const kinds = new Map();
  for (let index = 1; index <= size; index += 1) {
    const roll = rand();
    kinds.set(`/p${index}`, roll < 0.08 ? "missing" : roll < 0.12 ? "fetch-error" : roll < 0.16 ? "pdf" : "html");
  }
  return kinds;
}

function fakeEngine(site, rand, stats) {
  const delay = () => new Promise((resolve) => setTimeout(resolve, Math.floor(rand() * 4)));
  return createAuditEngine({
    pagespeedDisabled: true,
    launchBrowser: async () => {
      stats.launches += 1;
      if (stats.busy) throw new Error("No browser available");
      return {
        async newPage() {
          let path = "/";
          stats.openTabs += 1;
          stats.maxOpenTabs = Math.max(stats.maxOpenTabs, stats.openTabs);
          return {
            async goto(url) {
              path = new URL(url).pathname;
              stats.renders.push(path);
              await delay();
              return { status: () => 200 };
            },
            async evaluate(fn) {
              if (typeof fn === "function" && fn.length > 0) return true;
              const n = Number(path.slice(2)) || 0;
              return {
                source: "rendered-dom",
                finalUrl: `${ORIGIN}${path}`,
                title: n % 5 ? `Page ${path}` : "",
                description: n % 3 ? `About ${path}` : "",
                canonical: `${ORIGIN}${path}`,
                robots: n % 7 ? "" : "noindex",
                h1s: n % 4 ? [`Page ${path}`] : [],
                headings: [],
                links: [],
                internalLinks: [{ href: `${ORIGIN}/p${n + 1}`, text: "next" }],
                externalLinks: [],
                images: [],
                imagesMissingAlt: [],
                scripts: [],
                stylesheets: [],
                openGraph: {},
                twitter: {},
                schemaTypes: n % 2 ? ["WebPage"] : [],
                schemaErrors: [],
                wordCount: n * 10,
                bodyText: "words"
              };
            },
            async close() {
              stats.openTabs -= 1;
            }
          };
        },
        async close() {
          stats.closed += 1;
        }
      };
    },
    fetchImpl: async (url) => {
      const path = new URL(url).pathname;
      await delay();
      const kind = path === "/" ? "html" : site.get(path);
      if (kind === "fetch-error") throw new Error("connection reset");
      if (kind === "pdf") return new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } });
      if (kind !== "html") return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
      return new Response(`<!doctype html><html><head><title>Page ${path}</title></head><body></body></html>`, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });
}

function newStats() {
  return { launches: 0, closed: 0, openTabs: 0, maxOpenTabs: 0, renders: [], busy: false };
}

function proofFacts(page) {
  const facts = largeRenderedCrawlProofFromPage({}, {}, {}, page, NOW);
  for (const key of ["id", "renderedAt", "createdAt"]) delete facts[key];
  return facts;
}

test("one shared render session returns the same page proof as a full one-page audit, URL by URL", async () => {
  for (let seed = 1; seed <= 15; seed += 1) {
    const rand = random(seed);
    const site = randomSite(rand, 5 + Math.floor(rand() * 30));
    const urls = [...site.keys()].map((path) => `${ORIGIN}${path}${rand() < 0.2 ? "#frag" : ""}`);
    const serialStats = newStats();
    const serialEngine = fakeEngine(site, rand, serialStats);
    const serial = [];
    for (const url of urls) {
      try {
        const report = await serialEngine.auditUrl(url, {
          maxPages: 1,
          pageSpeed: false,
          crawlInventoryMaxUrls: 1,
          renderedCrawlTarget: 0
        });
        if (!report.pages?.[0]) throw new Error("No rendered page proof was returned.");
        serial.push(proofFacts(report.pages[0]));
      } catch {
        serial.push("failed");
      }
    }
    const stats = newStats();
    const session = await fakeEngine(site, rand, stats).openRenderSession({ tabs: 1 + Math.floor(rand() * 8) });
    const parallel = await Promise.all(urls.map((url) => session.renderPage(url).then(proofFacts, () => "failed")));
    await session.close();
    assert.deepEqual(parallel, serial, `seed ${seed}`);
    assert.equal(serialStats.launches, urls.length, `seed ${seed}: the old path launched a browser per URL`);
    assert.deepEqual([stats.launches, stats.closed, stats.openTabs], [1, 1, 0], `seed ${seed}: one browser`);
    assert.ok(stats.maxOpenTabs <= session.concurrency, `seed ${seed}: ${stats.maxOpenTabs} tabs`);
  }
});

async function seedCrawl(db, { jobId, urls, maxConcurrency = 4 }) {
  let counter = 0;
  const created = createLargeRenderedCrawlJob({
    ownerEmail: OWNER,
    targetUrl: `${ORIGIN}/`,
    targetPages: urls.length + 1,
    batchSize: 1000,
    maxConcurrency,
    crawlDelayMs: 250,
    seedUrls: [],
    inventoryUrls: urls,
    now: NOW,
    idFactory: (prefix) => `${prefix}-${jobId}-${++counter}`
  });
  created.job.id = jobId;
  for (const batch of created.batches) batch.crawlJobId = jobId;
  for (const row of created.frontierRows) row.crawlJobId = jobId;
  await insertLargeRenderedCrawl({ WAITLIST_DB: db }, created);
}

function crawlState(db) {
  return {
    proofs: db
      .rows(
        `SELECT crawl_job_id, url, final_url, status_code, title, description, h1s_json, canonical, robots, schema_types_json, issue_facts_json
         FROM large_crawl_url_proofs ORDER BY crawl_job_id, url`
      )
      .map((row) => ({ ...row })),
    frontier: db
      .rows(`SELECT crawl_job_id, url, status, retry_count FROM large_crawl_frontier ORDER BY crawl_job_id, url`)
      .map((row) => ({ ...row })),
    deadLetters: db
      .rows(`SELECT crawl_job_id, url, retry_count FROM large_crawl_dead_letters ORDER BY crawl_job_id, url`)
      .map((row) => ({ ...row })),
    jobs: db
      .rows(`SELECT id, status, rendered_url_count, failed_url_count FROM large_crawl_jobs ORDER BY id`)
      .map((row) => ({ ...row }))
  };
}

async function crawlToQuiet(site, jobs, config, rand) {
  const db = createTestD1();
  for (const job of jobs) await seedCrawl(db, { ...job, maxConcurrency: config.concurrency });
  const stats = newStats();
  const engine = fakeEngine(site, rand, stats);
  let ticks = 0;
  for (let previous = ""; ticks < 60; ticks += 1) {
    const launchesBefore = stats.launches;
    await runDueLargeRenderedCrawlWorkers(
      {
        WAITLIST_DB: db,
        BROWSER: {},
        SEOFIXKIT_LARGE_CRAWL_WORKER_URLS: String(config.chunk),
        SEOFIXKIT_LARGE_CRAWL_WORKER_PAGES: String(config.pages),
        SEOFIXKIT_LARGE_CRAWL_WORKER_BATCHES: String(config.jobs)
      },
      { openRenderSession: (settings) => engine.openRenderSession(settings), sleep: noSleep }
    );
    assert.ok(stats.launches - launchesBefore <= config.jobs, "at most one browser per job per tick");
    const state = JSON.stringify(crawlState(db));
    console.log(
      ticks,
      JSON.stringify(
        db.rows("SELECT status, retry_count, rendered_url_count, failed_url_count FROM large_crawl_batches")
      ),
      JSON.stringify(
        db.rows("SELECT status,last_error FROM large_crawl_worker_heartbeats ORDER BY created_at DESC LIMIT 2")
      )
    );
    if (state === previous) break;
    previous = state;
  }
  assert.equal(stats.launches, stats.closed, "every browser is closed");
  assert.equal(stats.openTabs, 0, "no tab left open");
  assert.ok(stats.maxOpenTabs <= config.concurrency * config.jobs, `${stats.maxOpenTabs} tabs open at once`);
  return { state: crawlState(db), stats, ticks };
}

test("parallel scheduled crawling ends in the same proofs, retries and dead letters as one URL at a time", async () => {
  for (let seed = 1; seed <= 8; seed += 1) {
    const rand = random(seed * 97);
    const site = randomSite(rand, 10 + Math.floor(rand() * 60));
    const paths = [...site.keys()];
    const jobs = [
      { jobId: "job-a", urls: paths.map((path) => `${ORIGIN}${path}`) },
      { jobId: "job-b", urls: paths.filter(() => rand() < 0.5).map((path) => `${ORIGIN}${path}`) }
    ];
    const serial = await crawlToQuiet(site, jobs, { concurrency: 1, chunk: 1, pages: 25, jobs: 1 }, rand);
    const parallel = await crawlToQuiet(
      site,
      jobs,
      {
        concurrency: 2 + Math.floor(rand() * 7),
        chunk: 5 + Math.floor(rand() * 46),
        pages: 25 + Math.floor(rand() * 200),
        jobs: 2
      },
      rand
    );
    assert.deepEqual(parallel.state, serial.state, `seed ${seed}`);

    const { frontier, proofs, deadLetters } = parallel.state;
    const proved = new Set(proofs.map((row) => `${row.crawl_job_id} ${row.url}`));
    assert.equal(proved.size, proofs.length, `seed ${seed}: a URL was proved twice`);
    for (const row of frontier) {
      const key = `${row.crawl_job_id} ${row.url}`;
      const path = new URL(row.url).pathname;
      const fails = ["missing", "pdf"].includes(site.get(path));
      assert.equal(row.status, fails ? "failed" : "rendered", `seed ${seed}: ${key}`);
      assert.equal(proved.has(key), !fails, `seed ${seed}: proof for ${key}`);
      if (fails) assert.equal(row.retry_count, LARGE_RENDERED_CRAWL_MAX_RETRIES, `seed ${seed}: retries for ${key}`);
    }
    const dead = deadLetters.map((row) => `${row.crawl_job_id} ${row.url}`);
    assert.equal(new Set(dead).size, dead.length, `seed ${seed}: a URL was dead-lettered twice`);
    assert.ok(
      parallel.ticks < serial.ticks,
      `seed ${seed}: parallel took ${parallel.ticks} ticks, serial ${serial.ticks}`
    );
  }
});

test("a few broken URLs early in a batch no longer stall the rest of the batch", async () => {
  const site = new Map(Array.from({ length: 60 }, (_, index) => [`/p${index + 1}`, index < 3 ? "missing" : "html"]));
  const { state } = await crawlToQuiet(
    site,
    [{ jobId: "job-a", urls: [...site.keys()].map((path) => `${ORIGIN}${path}`) }],
    { concurrency: 4, chunk: 5, pages: 5, jobs: 1 },
    random(3)
  );
  const rendered = state.frontier.filter((row) => row.status === "rendered").length;
  assert.equal(rendered, 58, "every working URL (57 pages plus the homepage) gets proof");
});

test("a tick stops at its page cap and its time budget", async () => {
  const site = new Map(Array.from({ length: 300 }, (_, index) => [`/p${index + 1}`, "html"]));
  const urls = [...site.keys()].map((path) => `${ORIGIN}${path}`);
  const run = async (env, deps = {}) => {
    const db = createTestD1();
    await seedCrawl(db, { jobId: "job-a", urls });
    await seedCrawl(db, { jobId: "job-b", urls });
    const engine = fakeEngine(site, random(5), newStats());
    await runDueLargeRenderedCrawlWorkers(
      { WAITLIST_DB: db, BROWSER: {}, ...env },
      { openRenderSession: (settings) => engine.openRenderSession(settings), sleep: noSleep, ...deps }
    );
    return db.rows("SELECT COUNT(*) AS n FROM large_crawl_url_proofs")[0].n;
  };
  assert.equal(await run({ SEOFIXKIT_LARGE_CRAWL_WORKER_PAGES: "130" }), 130);
  let clock = 0;
  const now = () => (clock += 1000);
  assert.equal(
    await run({ SEOFIXKIT_LARGE_CRAWL_WORKER_BUDGET_MS: "2500" }, { now }),
    100,
    "two chunks fit the budget"
  );
});

test("a busy browser puts the claimed URLs back in the queue instead of failing them", async () => {
  const db = createTestD1();
  await seedCrawl(db, { jobId: "job-a", urls: [`${ORIGIN}/p1`, `${ORIGIN}/p2`] });
  const stats = newStats();
  stats.busy = true;
  const engine = fakeEngine(
    new Map([
      ["/p1", "html"],
      ["/p2", "html"]
    ]),
    random(1),
    stats
  );
  await runDueLargeRenderedCrawlWorkers(
    { WAITLIST_DB: db, BROWSER: {} },
    { openRenderSession: (settings) => engine.openRenderSession(settings), sleep: noSleep }
  );
  const frontier = db.rows("SELECT status, retry_count FROM large_crawl_frontier").map((row) => ({ ...row }));
  assert.ok(
    frontier.every((row) => row.status === "queued" && row.retry_count === 0),
    JSON.stringify(frontier)
  );
  const batches = db.rows("SELECT status, leased_at FROM large_crawl_batches").map((row) => ({ ...row }));
  assert.deepEqual(batches, [{ status: "queued", leased_at: null }]);
  const heartbeat = db.rows("SELECT status, last_error FROM large_crawl_worker_heartbeats")[0];
  assert.equal(heartbeat.status, "failed");
  assert.match(heartbeat.last_error, /busy/i);
});
