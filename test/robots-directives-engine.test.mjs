import assert from "node:assert/strict";
import http from "node:http";
import { gzipSync } from "node:zlib";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { hasNoindex } from "../shared/robots-directives.js";
import { accessibilityFinding } from "../shared/site-audit-rules.js";
import { headerCheck } from "../shared/free-tools/live.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const head =
  '<meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1">';
const htmlPage = (extra = "", body = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Acme Tools page</title>${head}${extra}</head><body><h1>Acme Tools</h1>${body}<p>${words}</p></body></html>`;

let server;
let origin;
const BIG = 30_000;
const routes = {
  "/": {
    body: () =>
      htmlPage("", ["maxnone", "xbing", "xother", "hdr"].map((path) => `<a href="/${path}">${path}</a>`).join(" "))
  },
  "/maxnone": { body: () => htmlPage('<meta name="robots" content="max-image-preview:none, max-snippet:50">') },
  "/xbing": { headers: { "x-robots-tag": "bingbot: noindex" }, body: () => htmlPage() },
  "/xother": { headers: { "x-robots-tag": "otherbot: noindex, nofollow" }, body: () => htmlPage() },
  "/hdr": { headers: () => ({ link: `<${origin}/hdr>; rel="alternate"; hreflang="al"` }), body: () => htmlPage() }
};

const bigSitemap = () =>
  gzipSync(
    `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml">${Array.from(
      { length: BIG },
      (_, index) =>
        `<url><loc>${origin}/p/${index}</loc><image:image><image:loc>${origin}/img/${index}-a-fairly-long-image-name-for-size.jpg</image:loc></image:image></url>`
    ).join(
      ""
    )}<url><loc>${origin}/</loc><xhtml:link rel="alternate" hreflang="sp-mx" href="${origin}/"/><xhtml:link rel="alternate" hreflang="en" href="${origin}/"/></url></urlset>`
  );

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (path === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end(`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml.gz\n`);
      return;
    }
    if (path === "/sitemap.xml.gz") {
      response.writeHead(200, { "content-type": "application/gzip" });
      response.end(bigSitemap());
      return;
    }
    const route = routes[path];
    if (!route) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    const headers = typeof route.headers === "function" ? route.headers() : route.headers || {};
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers });
    response.end(route.body());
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

test("robots directives ignore snippet settings and other bots' rules", () => {
  assert.equal(hasNoindex("max-image-preview:none, max-snippet:50"), false);
  assert.equal(hasNoindex("bingbot: noindex"), false);
  assert.equal(hasNoindex("otherbot: noindex, nofollow"), false);
  assert.equal(hasNoindex("unavailable_after: 2026-01-01"), false);
  assert.equal(hasNoindex("googlebot: noindex"), true);
  assert.equal(hasNoindex("NONE"), true);
  assert.equal(hasNoindex("max-snippet:-1, noindex"), true);
  assert.equal(hasNoindex("index, follow, noindex"), true);
});

test("the free header tool doesn't call a snippet setting a noindex", () => {
  const notes = (value) =>
    JSON.stringify(
      headerCheck({}, null, {
        finalUrl: "https://a.com/",
        status: 200,
        headers: { "x-robots-tag": value, "content-type": "text/html" }
      })
    );
  assert.doesNotMatch(notes("max-image-preview:none"), /drop this URL/);
  assert.match(notes("none"), /drop this URL/);
});

test("accessibility counts read as plain English", () => {
  const text = JSON.stringify(
    accessibilityFinding(
      {
        smallTargets: { count: 3, examples: ["a.more"] },
        unlabeledControls: { count: 1, examples: ["input#q"] }
      },
      "home"
    )
  );
  assert.match(text, /3 tap targets smaller than 24 by 24 pixels/);
  assert.match(text, /1 form field without a label/);
  assert.doesNotMatch(text, /pixelss|labels \(/);
});

test("a real audit keeps snippet settings and other bots' rules indexable, reads big sitemaps and checks every hreflang source", async () => {
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 6, skipCompetitors: true });
  const findings = report.findings || report.issues || [];
  const titled = (title) =>
    findings.filter((item) => item.title === title || String(item.title).startsWith(`${title} on `));
  const pageOf = (path) => (report.pages || []).find((page) => new URL(page.url || page.finalUrl).pathname === path);
  for (const path of ["/maxnone", "/xbing", "/xother"]) {
    assert.ok(pageOf(path), path);
    assert.equal(pageOf(path).indexability?.indexable, true, path);
  }
  assert.equal(titled("Noindex found").length, 0, JSON.stringify(titled("Noindex found").map((item) => item.title)));
  assert.equal(titled("Sitemap is over the size limit").length, 0);
  const sitemap = report.crawlInventory.sitemaps.find((item) => item.url === `${origin}/sitemap.xml.gz`);
  assert.equal(sitemap.urlCount, BIG + 1);
  assert.match(JSON.stringify(titled("Invalid hreflang code in the sitemap")), /sp-mx/);
  assert.match(JSON.stringify(titled("Invalid hreflang code in the HTTP header")), /\\"al\\"/);
});
