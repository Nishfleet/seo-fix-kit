import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { ownRobotsTxt } from "../shared/ai-access-policy.js";
import { contentSignalGroups, robotsAccess } from "../shared/robots-access.js";
import { readFileSync } from "node:fs";

let site;
let other;
let origin;
let otherOrigin;
let externalLinks = [];

before(async () => {
  other = http.createServer((request, response) => {
    response.writeHead(request.url.startsWith("/gone") ? 404 : 200, { "content-type": "text/plain" });
    response.end("ok");
  });
  await new Promise((resolve) => other.listen(0, "127.0.0.1", resolve));
  otherOrigin = `http://127.0.0.1:${other.address().port}`;
  site = http.createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    const links = externalLinks.map((href) => `<a href="${href}">${href}</a>`).join(" ");
    response.end(`<!doctype html><html lang="en"><head><title>External link guard test page</title>
<meta name="description" content="A page that links to other sites, used to test how unreachable links are reported."></head>
<body><h1>Links</h1><p>${"Plain words about this page. ".repeat(40)}</p>${links}</body></html>`);
  });
  await new Promise((resolve) => site.listen(0, "localhost", resolve));
  origin = `http://localhost:${site.address().port}`;
});

after(() => {
  site?.close();
  other?.close();
});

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

const audit = () => engine.auditUrl(`${origin}/`, { maxPages: 1, skipSiteProbes: true, skipCompetitors: true });
const titles = (report) => report.findings.map((finding) => finding.title);
const refused = (count) => Array.from({ length: count }, (_, index) => `http://127.0.0.1:1/dead-${index}`);

test("when nearly every external link gets no answer, the audit blames its network, not the site", async () => {
  externalLinks = [...refused(9), `${otherOrigin}/fine`, `${otherOrigin}/gone`];
  const report = await audit();
  assert.ok(titles(report).some((title) => /False positive guarded: external links/.test(title)));
  const broken = report.findings.find((finding) => /Broken external links/.test(finding.title));
  assert.ok(broken, titles(report).join("\n"));
  assert.match(broken.evidence, /\/gone/);
  assert.doesNotMatch(broken.evidence, /dead-/);
});

test("a few unreachable external links among working ones are still reported as broken", async () => {
  externalLinks = [...refused(2), ...Array.from({ length: 6 }, (_, index) => `${otherOrigin}/fine-${index}`)];
  const report = await audit();
  assert.ok(!titles(report).some((title) => /False positive guarded: external links/.test(title)));
  const broken = report.findings.find((finding) => /Broken external links/.test(finding.title));
  assert.ok(broken, titles(report).join("\n"));
  assert.match(broken.evidence, /dead-/);
});

test("our own robots.txt lets AI search and answer bots in, keeps training bots out, and matches the served file", () => {
  const robots = ownRobotsTxt("https://seofixkit.com");
  assert.match(robots, /Content-Signal: search=yes, ai-input=yes, ai-train=no/);
  const access = robotsAccess(
    { ok: true, body: robots, url: "https://seofixkit.com/robots.txt" },
    "https://seofixkit.com/"
  );
  assert.deepEqual(access.blockedAnswerBots, []);
  assert.ok(contentSignalGroups(robots).every((group) => group.signal));
  for (const bot of ["GPTBot", "ClaudeBot", "CCBot", "Google-Extended"])
    assert.match(robots, new RegExp(`User-agent: ${bot}\\n(User-agent: .*\\n)*(Content-Signal: .*\\n)?Disallow: /`));
  for (const bot of ["PerplexityBot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot"])
    assert.match(robots, new RegExp(`User-agent: ${bot}\\n(User-agent: .*\\n)*(Content-Signal: .*\\n)?Allow: /`));
  assert.equal(readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8"), robots);
});
