import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CHECKPOINT_FORMAT,
  checkpointJson,
  createLinkPool,
  decodeCheckpoint,
  encodeCheckpoint,
  sharePageFacts
} from "../shared/crawl-checkpoint.js";
import { serveStore, storeEngine } from "./support/large-store-site.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PAGES = 300;
let store;
let origin;
/** @description A clock that moves one millisecond per thousand requests the store answers, so chunk boundaries follow the
 * crawl, and no page or response ever looks slow however many requests run beside it (one step per request made a busy
 * CI runner report slow pages in one crawl and not the other). */
const TICK = 0.001;
let engine;
const options = { maxPages: PAGES, pageSpeed: false, renderedCrawlTarget: 0 };

before(async () => {
  store = await serveStore(PAGES);
  origin = store.origin;
  engine = storeEngine(store, { now: () => store.served() * TICK, sleep: async () => {} });
});

after(() => store?.close());

test("a 1,000-page Deep crawl finishes inside a Worker's 128 MB", () => {
  const run = spawnSync(
    process.execPath,
    [
      "--max-old-space-size=128",
      "--import",
      "./test/cloudflare-workers-hooks.mjs",
      "test/support/large-store-crawl.mjs",
      "1000"
    ],
    { cwd: ROOT, encoding: "utf8", timeout: 240_000 }
  );
  assert.equal(run.status, 0, `the crawl ran out of memory or failed: ${(run.stderr || "").slice(-600)}`);
  assert.equal(JSON.parse(run.stdout.trim().split("\n").at(-1)).pages, 1000);
});

test("a long Deep crawl's saved progress stays small and gives back the same report", async () => {
  const whole = await engine.auditUrl(`${origin}/`, options);
  let crawlResume = null;
  let largest = { bytes: 0, pages: 0 };
  let report;
  for (let run = 1; ; run += 1) {
    assert.ok(run < 200, "the crawl keeps making progress");
    const result = await engine.auditUrl(`${origin}/`, {
      ...options,
      crawlResume,
      crawlStopAt: (store.served() + 60) * TICK
    });
    if (!result.checkpoint) {
      report = result;
      break;
    }
    assert.equal(result.checkpoint.format, CHECKPOINT_FORMAT);
    const text = checkpointJson(result.checkpoint);
    if (text.length > largest.bytes) largest = { bytes: text.length, pages: result.checkpoint.pages.length };
    crawlResume = JSON.parse(text);
  }
  assert.ok(largest.pages >= PAGES / 2, `a checkpoint held at least half the site (largest held ${largest.pages})`);
  const perPage = largest.bytes / largest.pages;
  assert.ok(
    perPage < 30 * 1024,
    `saved progress is ${Math.round(perPage / 1024)} KB a page, under 30 KB (96 KB before)`
  );
  const urls = (r) => r.pages.map((p) => p.url).sort();
  assert.equal(report.pages.length, PAGES);
  assert.deepEqual(urls(report), urls(whole));
  assert.deepEqual(
    report.findings.map((finding) => finding.title).sort(),
    whole.findings.map((finding) => finding.title).sort()
  );
  assert.equal(report.score, whole.score);
});

test("a crawl keeps one frozen copy of each link, so the header and footer don't repeat on every page", async () => {
  const report = await engine.auditUrl(`${origin}/`, options);
  const [first, second] = report.pages.filter((item) => item.static?.links?.length);
  const header = first.static.links.find((link) => link.text === "Section 1");
  assert.equal(
    header,
    second.static.links.find((link) => link.text === "Section 1"),
    "the same object on both pages"
  );
  assert.ok(Object.isFrozen(header), "a shared link can't be changed by one page");
});

test("decoding saved progress gives back the pages exactly, and older saved progress still resumes", () => {
  const nav = { href: "https://example.com/a", rawHref: "/a", text: "A", rel: "", position: "header" };
  const own = { href: "https://example.com/b", rawHref: "/b", text: "B", rel: "nofollow", position: "main" };
  const pages = [
    {
      url: "https://example.com/",
      static: { title: "Home", links: [nav, own], internalLinks: [nav, own], hygiene: { ids: ["x"] } },
      rendered: { title: "Home", links: [nav, own], internalLinks: [nav], hygiene: { ids: ["x"] }, extra: 1 }
    },
    { url: "https://example.com/b", static: { links: [nav] }, rendered: { finalUrl: "https://example.com/b" } },
    { url: "https://example.com/c", robotsStopped: true, rendered: { internalLinks: [] } }
  ];
  const checkpoint = { pages: structuredClone(pages), queue: ["https://example.com/d"], head: 3, visited: ["a"] };
  const encoded = JSON.parse(JSON.stringify(encodeCheckpoint(checkpoint)));
  assert.equal(encoded.links.length, 2, "each distinct link is written once");
  assert.deepEqual(encoded.pages[0].rendered.$same.sort(), ["hygiene", "links", "title"]);
  const decoded = decodeCheckpoint(encoded);
  assert.deepEqual(decoded, { ...checkpoint, pages });
  assert.equal(decoded.pages[0].static.links[0], decoded.pages[1].static.links[0]);
  assert.notEqual(decoded.pages[0].rendered.hygiene, decoded.pages[0].static.hygiene, "objects are copies, not shared");

  const legacy = decodeCheckpoint(JSON.parse(JSON.stringify(checkpoint)));
  assert.deepEqual(legacy, { ...checkpoint, pages });
  assert.equal(legacy.pages[0].static.links[0], legacy.pages[1].static.links[0], "older progress shares links too");
});

test("sharing a page's facts reuses equal strings and link lists and leaves different ones alone", () => {
  const pool = createLinkPool();
  const link = { href: "https://example.com/a", text: "A" };
  const shared = sharePageFacts(
    {
      static: { bodyText: "same words", links: [link], title: "Static title" },
      rendered: { bodyText: "same words", links: [{ ...link }], title: "Rendered title" }
    },
    pool
  );
  assert.equal(shared.rendered.links, shared.static.links);
  assert.equal(shared.rendered.title, "Rendered title");
  assert.equal(pool.size, 1);
});

test("saved progress over the size limit fails with a clear message instead of running out of memory", () => {
  assert.throws(
    () => checkpointJson({ pages: ["x".repeat(2048)] }, { maxBytes: 1024 }),
    /This crawl's saved progress is .* MB, over the .* MB a crawl can carry between runs/
  );
  assert.equal(checkpointJson({ pages: [] }), '{"pages":[]}');
});
