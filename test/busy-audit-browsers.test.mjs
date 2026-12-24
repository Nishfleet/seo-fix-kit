import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine } from "../shared/audit-engine.js";
import { busyRetryMessage, auditProgressMessage } from "../src/lib/requests.js";
import { auditJobDetail } from "../src/lib/labels.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const words = "Plain words about garden sheds and how to build one on a weekend. ".repeat(30);
const page = (body, head = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shed page</title><meta name="description" content="Garden sheds built to last."><meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body><h1>Sheds</h1>${body}<p>${words}</p></body></html>`;

let server;
let origin;
let routes = {};

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    const route = routes[path];
    if (path.endsWith(".png")) {
      response.writeHead(200, { "content-type": "image/png" });
      response.end(PNG);
      return;
    }
    if (!route) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    const [type, body] = typeof route === "function" ? route() : ["text/html; charset=utf-8", route];
    response.writeHead(200, { "content-type": type });
    response.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const engineWith = (launchBrowser) =>
  createAuditEngine({
    launchBrowser,
    pagespeedDisabled: true,
    allowLocalAudits: true,
    renderEveryPageUpTo: 50,
    axeSource: ""
  });

test("a queued audit waiting out busy browsers says it is retrying, and counts its attempts", async () => {
  const job = { status: "queued", busyRetries: 3, pagesDone: 0, maxPages: 50 };
  assert.equal(
    auditProgressMessage(job),
    "Our audit browsers are busy. Retrying every minute (attempt 3). After 10 minutes we check the raw HTML instead."
  );
  assert.equal(
    busyRetryMessage({ ...job, pagesDone: 12 }),
    "Our audit browsers are busy. Retrying every minute (attempt 3). After 10 minutes we check the raw HTML instead. 12 of up to 50 pages are already checked."
  );
  assert.equal(
    auditJobDetail(job),
    "Browsers busy. Retrying every minute (attempt 3), then raw HTML after 10 minutes…"
  );
  assert.equal(auditProgressMessage({ status: "queued" }), "Audit queued. Waiting to start…");
  assert.equal(auditJobDetail({ status: "queued" }), "Waiting to start…");
});

test("a raw-HTML audit never launches a browser, still crawls, and says what it left out", async () => {
  routes = {
    "/": page('<a href="/about">About</a> <a href="/contact">Contact</a>'),
    "/about": page("<p>About</p>"),
    "/contact": page("<p>Contact</p>")
  };
  let launches = 0;
  const engine = engineWith(async () => {
    launches += 1;
    throw Object.assign(new Error("code: 429: Too many requests"), { status: 429 });
  });
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 5, skipCompetitors: true, rawHtmlOnly: true });
  assert.equal(launches, 0);
  const crawled = (report.pages || []).map((item) => new URL(item.url).pathname).sort();
  assert.deepEqual(crawled, ["/", "/about", "/contact"]);
  assert.ok(
    report.warnings.some((warning) => /browsers were busy, so this audit read the raw HTML/.test(warning.title))
  );
  assert.ok(report.findings.length > 0, "the raw HTML checks still run");
  await assert.rejects(
    engine.auditUrl(`${origin}/`, { maxPages: 5, skipCompetitors: true }),
    (error) => error.code === "BROWSER_BUSY",
    "without the flag the same busy browser still means wait"
  );
});
