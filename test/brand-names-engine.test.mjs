import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { brandKey } from "../shared/aeo-signals.js";

const org = (name) =>
  `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name, url: "/" })}</script>`;
let names = {};
let server;
let origin;

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (!(path in names)) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html lang="en"><head><title>${path === "/" ? "Home" : "About us"}</title>
<meta name="description" content="A small site used to test how the brand name is read from structured data.">${org(names[path])}</head>
<body><h1>${path}</h1><p>${"Plain words about hand tools and how to use them. ".repeat(30)}</p>
<a href="/">Home</a> <a href="/about">About</a></body></html>`);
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

const entityCheck = async () => {
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 5, skipSiteProbes: true, skipCompetitors: true });
  return report.aiAnswerReadiness.checks.entityConsistency;
};

test("a real crawl reads schema brand names and flags two different names", async () => {
  names = { "/": "Acme Tools", "/about": "Zenith Corp" };
  const check = await entityCheck();
  assert.equal(check.status, "needs_review");
  assert.deepEqual(check.conflicts.map((conflict) => conflict.name).sort(), ["Acme Tools", "Zenith Corp"]);
});

test("one schema brand name on every page passes", async () => {
  names = { "/": "Acme Tools", "/about": "Acme Tools Ltd" };
  const check = await entityCheck();
  assert.equal(check.status, "passed");
  assert.equal(check.brand, "Acme Tools");
});

test("& and 'and' are the same brand", () => {
  assert.equal(brandKey("Marks & Spencer"), brandKey("Marks and Spencer"));
  assert.equal(brandKey("Marks & Spencer"), brandKey("marksandspencer"));
});
