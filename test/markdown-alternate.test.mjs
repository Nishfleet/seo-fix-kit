import assert from "node:assert/strict";
import http from "node:http";
import { after, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { markdownAlternateUrl, summariseAgentProbes } from "../shared/agent-readiness.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(600);
const page = (extra = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Workshop</title><meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1">${extra}</head><body><h1>Workshop</h1><p>${words}</p></body></html>`;

const servers = [];
after(() => servers.forEach((server) => server.close()));
async function serve(handler) {
  const server = http.createServer((request, response) => handler(request, response, new URL(request.url, "http://x")));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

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

async function markdownFinding(handler) {
  const site = await serve(handler);
  const report = await engine.auditUrl(`${site}/`, { maxPages: 1, skipCompetitors: true });
  return (report.findings || report.issues || []).find(
    (item) => (item.issueId || item.id) === "agent-readiness-markdown"
  );
}

const html = (response, body) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(body);
};

test("the page's Markdown link is read from the head or a Link header", () => {
  assert.equal(
    markdownAlternateUrl({ headLink: "https://a.example/?markdown=1", base: "https://a.example/" }),
    "https://a.example/?markdown=1"
  );
  assert.equal(
    markdownAlternateUrl({
      linkHeader: '</llms.txt>; rel="describedby", </index.md>; rel="alternate"; type="text/markdown"',
      base: "https://a.example/"
    }),
    "https://a.example/index.md"
  );
  assert.equal(
    markdownAlternateUrl({ linkHeader: '</fr/>; rel="alternate"; hreflang="fr"', base: "https://a.example/" }),
    ""
  );
});

test("Markdown served at the page's own Markdown link counts, and says how it was found", () => {
  const markdownReply = { ok: true, status: 200, contentType: "text/markdown; charset=utf-8", body: "# Workshop" };
  const htmlReply = { ok: true, status: 200, contentType: "text/html", body: "<p>x</p>" };
  const viaLink = summariseAgentProbes({
    markdown: htmlReply,
    markdownAlternate: { ...markdownReply, url: "https://a.example/?markdown=1" }
  }).markdown;
  assert.deepEqual(
    [viaLink.served, viaLink.via, viaLink.alternateUrl],
    [true, "alternate", "https://a.example/?markdown=1"]
  );
  assert.ok(viaLink.tokens > 0);
  assert.deepEqual(
    [
      summariseAgentProbes({ markdown: markdownReply }).markdown.via,
      summariseAgentProbes({ markdown: htmlReply }).markdown.served
    ],
    ["accept", false]
  );
  assert.equal(
    summariseAgentProbes({ homeUrl: "https://a.example/", markdown: htmlReply }).markdown.url,
    "https://a.example/",
    "the probe summary names the page it asked for Markdown, so the repair links that page"
  );
});

test("an audit passes a site whose page links a working Markdown copy, as the WordPress plugin now does", async () => {
  const finding = await markdownFinding((request, response, url) => {
    if (url.searchParams.get("markdown") === "1") {
      response.writeHead(200, { "content-type": "text/markdown; charset=utf-8" });
      return response.end(`# Workshop\n\n${words}`);
    }
    return html(response, page('<link rel="alternate" type="text/markdown" href="/?markdown=1">'));
  });
  assert.equal(finding, undefined);
});

test("an audit still flags a Markdown link that returns HTML, and names it in the proof", async () => {
  const finding = await markdownFinding((request, response) =>
    html(response, page('<link rel="alternate" type="text/markdown" href="/page.md">'))
  );
  assert.ok(finding);
  assert.match(
    finding.evidence,
    /The page's Markdown link, http:\/\/127\.0\.0\.1:\d+\/page\.md, didn't return Markdown either \(status 200\)/
  );
});

test("an audit still passes Markdown served on request at the same address", async () => {
  const finding = await markdownFinding((request, response) => {
    if (/text\/markdown/.test(request.headers.accept || "")) {
      response.writeHead(200, { "content-type": "text/markdown", vary: "Accept" });
      return response.end(`# Workshop\n\n${words}`);
    }
    return html(response, page());
  });
  assert.equal(finding, undefined);
});
