import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { contentUsageOf, robotsAccess } from "../shared/robots-access.js";

let robots = "";
let server;
let origin;

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (path === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end(robots);
      return;
    }
    if (path !== "/") {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html lang="en"><head><title>Acme Tools</title>
<meta name="description" content="A small site used to test how robots.txt training groups are read."></head>
<body><h1>Acme Tools</h1><p>${"Plain words about hand tools and how to use them. ".repeat(30)}</p></body></html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async () => {
      let body = "";
      let finalUrl = "";
      return {
        async goto(url) {
          const response = await fetch(url);
          body = await response.text();
          finalUrl = response.url;
          return { status: () => response.status };
        },
        async evaluate(fn, ...args) {
          if (args.length) return true;
          return { source: "rendered-dom", ...extractStaticFacts(body, finalUrl) };
        },
        async close() {}
      };
    },
    close: async () => {}
  }),
  pagespeedDisabled: true,
  allowLocalAudits: true,
  clock: { now: () => Date.UTC(2026, 0, 1), sleep: async () => {} }
});

const tokenRobots = "User-agent: *\nAllow: /\n\nUser-agent: __usage_ai-training\nDisallow: /\n";

test("ClaudeBot follows a __usage_ai-training group when robots.txt doesn't name it", () => {
  const access = robotsAccess({ ok: true, url: "https://a.com/robots.txt", body: tokenRobots }, "https://a.com/");
  const bot = (agent) => access.ai.find((row) => row.agent === agent);
  assert.equal(bot("ClaudeBot").allowed, false);
  assert.match(bot("ClaudeBot").rule, /__usage_ai-training/);
  assert.equal(bot("GPTBot").allowed, true);
  assert.equal(bot("Claude-SearchBot").allowed, true);
  assert.equal(contentUsageOf({ ok: true, url: "https://a.com/robots.txt", body: tokenRobots }).noTraining, true);
  const named = `${tokenRobots}\nUser-agent: ClaudeBot\nAllow: /\n`;
  assert.equal(
    robotsAccess({ ok: true, url: "https://a.com/robots.txt", body: named }, "https://a.com/").ai.find(
      (row) => row.agent === "ClaudeBot"
    ).allowed,
    true
  );
});

test("a real audit reads the training group and says only Anthropic honours it", async () => {
  robots = tokenRobots;
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 1, skipCompetitors: true });
  const finding = (report.findings || report.issues || []).find(
    (item) => item.title === "Your no-AI-training signal is overridden by robots.txt"
  );
  assert.ok(finding, "training signal finding");
  assert.match(finding.why, /only Anthropic honours it/);
  assert.doesNotMatch(finding.evidence, /ClaudeBot/);
  assert.match(finding.evidence, /GPTBot/);
});
