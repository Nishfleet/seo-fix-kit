import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { auditUrl } from "../server/audit/engine.js";

const page = (name) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Page ${name} title for the robots permission site</title>
<meta name="description" content="Page ${name} has unique words so duplicate checks stay quiet in this test."></head>
<body><main><h1>Heading ${name}</h1><p>${`Unique words for page ${name} go here now. `.repeat(40)}</p>
<a href="/p1">p1</a> <a href="/p2">p2</a></main></body></html>`;

let server;
let origin;
let robotsAnswer = { status: 200, body: "User-agent: *\nAllow: /\n" };

before(async () => {
  server = http.createServer((request, response) => {
    const url = request.url || "/";
    if (url === "/robots.txt") {
      if (robotsAnswer.drop) return request.socket.destroy();
      response.writeHead(robotsAnswer.status, { "content-type": "text/plain" });
      return response.end(robotsAnswer.body);
    }
    if (/^\/(p\d+)?$/.test(url)) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return response.end(page(url.slice(1) || "home"));
    }
    response.writeHead(404, { "content-type": "text/html" });
    return response.end("<html><head><title>Not found</title></head><body><h1>Page not found</h1></body></html>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const audit = (answer, options = {}) => {
  robotsAnswer = answer;
  return auditUrl(`${origin}/`, { maxPages: 10, pageSpeed: false, renderedCrawlTarget: 0, ...options });
};
const crawledPaths = (report) => report.pages.map((p) => new URL(p.rendered?.finalUrl || p.url).pathname).sort();
const stoppedWarning = (report) =>
  report.warnings.find((w) => w.title === "robots.txt could not be read, so this audit stopped at the start page");

test("robots.txt answering 503 stops the crawl after the start page", async () => {
  const report = await audit({ status: 503, body: "Service unavailable" });
  assert.deepEqual(crawledPaths(report), ["/"]);
  assert.match(stoppedWarning(report)?.body || "", /HTTP 503.*RFC 9309.*only the page you entered/);
  assert.ok(!report.warnings.some((w) => w.title === "robots.txt kept some pages out of this audit"));
});

test("robots.txt answering 429 stops the crawl after the start page, as Google does", async () => {
  const report = await audit({ status: 429, body: "Too many requests" });
  assert.deepEqual(crawledPaths(report), ["/"]);
  assert.match(stoppedWarning(report)?.body || "", /HTTP 429/);
});

test("robots.txt that never answers stops the crawl after the start page", async () => {
  const report = await audit({ drop: true });
  assert.deepEqual(crawledPaths(report), ["/"]);
  assert.match(stoppedWarning(report)?.body || "", /no response/);
});

test("robots.txt answering 404 still crawls the whole site", async () => {
  const report = await audit({ status: 404, body: "Not found" });
  assert.deepEqual(crawledPaths(report), ["/", "/p1", "/p2"]);
  assert.equal(stoppedWarning(report), undefined);
});

test("a Googlebot crawl obeys the Googlebot group of robots.txt", async () => {
  const body = "User-agent: Googlebot\nDisallow: /p1\n\nUser-agent: *\nAllow: /\n";
  const report = await audit({ status: 200, body }, { crawlSettings: { userAgent: "googlebot-smartphone" } });
  assert.deepEqual(crawledPaths(report), ["/", "/p2"]);
  const skipped = report.warnings.find((w) => w.title === "robots.txt kept some pages out of this audit");
  assert.match(skipped?.detail || "", /User-agent: Googlebot/);
});

test("the default crawler ignores a robots.txt group written only for Googlebot", async () => {
  const body = "User-agent: Googlebot\nDisallow: /p1\n\nUser-agent: *\nAllow: /\n";
  const report = await audit({ status: 200, body });
  assert.deepEqual(crawledPaths(report), ["/", "/p1", "/p2"]);
});
