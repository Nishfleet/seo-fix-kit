import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { auditUrl } from "../server/audit/engine.js";

const PAGES = 12;
let server;
let origin;

function page(index) {
  const links = Array.from({ length: PAGES }, (_, other) => `<a href="/p${other}">Page ${other}</a>`).join(" ");
  return `<!doctype html><html lang="en"><head><title>Page ${index} of the resumable crawl test</title>
<meta name="description" content="Page ${index} describes one part of a small site used to test resumable crawls."></head>
<body><h1>Page ${index}</h1><p>${"Plain words about this page. ".repeat(40)}</p>${links}</body></html>`;
}

before(async () => {
  server = http.createServer((request, response) => {
    const match = /^\/p?(\d*)$/.exec(request.url || "");
    if (!match) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(page(Number(match[1] || 0)));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

test("a deep crawl cut into short runs resumes from its checkpoint and finds every page", async () => {
  const options = { maxPages: 50, pageSpeed: false, renderedCrawlTarget: 0 };
  const whole = await auditUrl(`${origin}/`, options);
  let crawlResume = null;
  let runs = 0;
  let report;
  for (;;) {
    runs += 1;
    assert.ok(runs < 40, "the crawl keeps making progress");
    const result = await auditUrl(`${origin}/`, { ...options, crawlResume, crawlStopAt: Date.now() });
    if (!result.checkpoint) {
      report = result;
      break;
    }
    crawlResume = JSON.parse(JSON.stringify(result.checkpoint));
    assert.ok(crawlResume.pages.length >= runs, "each run keeps every page found so far");
  }
  assert.ok(runs > 2, "the crawl really was split");
  const urls = (r) => r.pages.map((p) => p.url).sort();
  assert.equal(report.pages.length, PAGES + 1, "the home page and every linked page");
  assert.deepEqual(urls(report), urls(whole));
  assert.equal(report.score, whole.score);
});
