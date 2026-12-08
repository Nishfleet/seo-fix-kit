import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { structuredDataProblems } from "../shared/site-audit-rules.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const head =
  '<meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1">';
const htmlPage = (title, extra = "", body = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}${extra}</head><body><h1>${title}</h1>${body}<p>${words}</p></body></html>`;
const canonical = (path) => `<link rel="canonical" href="${origin}${path}">`;

let server;
let origin;
const routes = {
  "/": () =>
    htmlPage(
      "Acme Tools home",
      "",
      ["c4", "js", "js2", "meta2", "refresh", "cblock", "cnoidx", "goods"]
        .map((path) => `<a href="/${path}">${path}</a>`)
        .join(" ")
    ),
  "/c4": () => htmlPage("Acme catalogue four"),
  "/t1": () => htmlPage("Acme target one"),
  "/t9": () => htmlPage("Acme target nine"),
  "/js": () => htmlPage("Acme old page", '<script>location.replace("/t1")</script>'),
  "/js2": () => htmlPage("Acme old page two", '<script>location.replace("/c4")</script>'),
  "/meta2": () => htmlPage("Acme moved", '<meta http-equiv="refresh" content="0; url=/c4">'),
  "/refresh": () => htmlPage("Acme refresh"),
  "/cblock": () => htmlPage("Acme blocked canonical", canonical("/private/x")),
  "/cnoidx": () => htmlPage("Acme noindex canonical", canonical("/nx")),
  "/nx": () => htmlPage("Acme hidden", '<meta name="robots" content="noindex">'),
  "/goods": () =>
    htmlPage(
      "Acme goods",
      `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Product",
        name: "Saw",
        offers: { "@type": "Offer", price: "$1,299.00", priceCurrency: "$", availability: "In stock" }
      })}</script>`
    )
};

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (path === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("User-agent: *\nDisallow: /private/\n");
      return;
    }
    if (!routes[path]) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      ...(path === "/refresh" ? { refresh: "0; url=/t9" } : {})
    });
    response.end(routes[path]());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const clientTarget = (body, response) =>
  response.headers.get("refresh")?.match(/url=(\S+)/i)?.[1] ||
  body.match(/http-equiv="refresh" content="0; url=([^"]+)"/i)?.[1] ||
  body.match(/location\.replace\("([^"]+)"\)/)?.[1] ||
  "";

const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async () => {
      let body = "";
      let finalUrl = "";
      return {
        async goto(url) {
          let response = await fetch(url);
          body = await response.text();
          finalUrl = response.url;
          const target = clientTarget(body, response);
          if (target) {
            response = await fetch(new URL(target, finalUrl));
            body = await response.text();
            finalUrl = response.url;
          }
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

test("structured data values are checked for Google's formats", () => {
  const problems = structuredDataProblems([
    JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Saw",
      offers: { "@type": "Offer", price: "$1,299.00", priceCurrency: "$", availability: "In stock" }
    }),
    JSON.stringify({ "@type": "Article", headline: "A", datePublished: "December 5th, 2026" }),
    JSON.stringify({ "@type": "Event", name: "Fair", startDate: "Friday 7pm", location: "Hall" }),
    JSON.stringify({
      "@type": "Product",
      name: "Plane",
      offers: {
        "@type": "Offer",
        price: "19.99",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        priceValidUntil: "2026-12-31"
      }
    }),
    JSON.stringify({ "@type": "BlogPosting", headline: "B", datePublished: "2026-12-05T09:00:00+01:00" })
  ]);
  const text = JSON.stringify(problems);
  for (const fragment of [
    'price \\"$1,299.00\\"',
    'priceCurrency \\"$\\"',
    'availability \\"In stock\\"',
    "December 5th",
    "Friday 7pm"
  ])
    assert.ok(text.includes(fragment), fragment);
  assert.ok(!text.includes("19.99"));
  assert.ok(!text.includes("2026-12-05T09"));
});

test("a real audit reports client-side redirects, unindexable canonical targets and bad offer values", async () => {
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 12, skipCompetitors: true });
  const findings = report.findings || report.issues || [];
  const titled = (title) =>
    findings.filter((item) => item.title === title || String(item.title).startsWith(`${title} on `));
  const redirects = titled("Pages redirect in the browser instead of on the server");
  assert.equal(redirects.length, 1);
  for (const fragment of [
    `${origin}/js → ${origin}/t1 (JavaScript)`,
    `${origin}/js2 → ${origin}/c4`,
    `${origin}/meta2 → ${origin}/c4 (meta refresh)`,
    `${origin}/refresh → ${origin}/t9 (Refresh header)`
  ])
    assert.ok(redirects[0].evidence.includes(fragment), fragment);
  assert.equal(titled("URL redirects before rendering").length, 0);
  assert.equal(titled("Title changed by JavaScript").length, 0);
  const js = (report.pages || []).find((page) => page.url === `${origin}/js`);
  assert.equal(js?.indexability?.indexable, false);

  const targets = JSON.stringify(titled("Canonical points to a page that cannot be indexed"));
  assert.match(targets, /\/private\/x \(Blocked for Googlebot by robots.txt\)/);
  assert.match(targets, /\/nx \(Robots meta tag or header says noindex\)/);

  assert.match(JSON.stringify(titled("Structured data has values Google rejects")), /priceCurrency/);
});
