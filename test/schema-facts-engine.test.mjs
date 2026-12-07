import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";

const jsonLd = (value) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const PAGES = {
  "/": jsonLd({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: "Acme Tools", url: "/" },
      { "@type": "Organization", name: "Acme Tools", url: "/", logo: "/logo.png" }
    ]
  }),
  "/about": jsonLd({ "@context": "https://schema.org", "@type": "Organisation", name: "Acme Tools" })
};
let server;
let origin;

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (!(path in PAGES)) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html lang="en"><head><title>${path === "/" ? "Home" : "About"} | Acme Tools</title>
<meta property="og:site_name" content="Acme Tools">
<meta name="description" content="Acme Tools sells hand tools and explains how to use them well.">${PAGES[path]}</head>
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

test("sitewide structured-data checks see the JSON-LD of a real crawl", async () => {
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 5, skipSiteProbes: true, skipCompetitors: true });
  const titles = report.findings.map((finding) => finding.title);
  const evidence = report.findings.map((finding) => finding.evidence || "").join("\n");
  assert.doesNotMatch(evidence, /has no WebSite markup|has no Organization markup/);
  assert.ok(!titles.includes("Google can't confirm your site name"), titles.join(" | "));
  const vocab = report.findings.find(
    (finding) => finding.title === "Structured data uses names Schema.org doesn't recognise"
  );
  assert.ok(vocab, titles.join(" | "));
  assert.match(vocab.evidence, /Organisation/);
});
