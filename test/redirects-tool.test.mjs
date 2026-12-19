import assert from "node:assert/strict";
import test from "node:test";

import { siteRedirects, traceSummary } from "../shared/redirect-paths.js";
import { traceRedirects } from "../worker/routes/redirects.js";

function web(routes) {
  const seen = [];
  const fetcher = async (input) => {
    const url = String(input);
    if (url.startsWith("https://cloudflare-dns.com/"))
      return Response.json({
        Answer: url.includes("type=A&") || url.endsWith("type=A") ? [{ type: 1, data: "93.184.215.14" }] : []
      });
    seen.push(url);
    const route = routes[url];
    if (!route) return new Response("missing", { status: 404 });
    if (route.to) return new Response(null, { status: route.status, headers: { location: route.to } });
    return new Response("<html></html>", { status: route.status || 200, headers: { "content-type": "text/html" } });
  };
  return { fetcher, seen };
}

test("a trace follows each hop, names the chain and the temporary hop, and ends on the final page", async () => {
  const { fetcher } = web({
    "http://shop.example/old": { status: 301, to: "https://shop.example/old" },
    "https://shop.example/old": { status: 302, to: "https://shop.example/new" },
    "https://shop.example/new": { status: 200 }
  });
  const trace = await traceRedirects("http://shop.example/old", fetcher);
  assert.equal(trace.finalUrl, "https://shop.example/new");
  assert.equal(trace.status, 200);
  assert.deepEqual(
    trace.hops.map((hop) => [hop.status, hop.permanent]),
    [
      [301, true],
      [302, false]
    ]
  );
  assert.deepEqual(trace.problems.map((problem) => problem.kind).sort(), ["chain", "temporary"]);
  assert.equal(trace.ok, false);
});

test("a loop stops at the repeat and is named once, not as a chain", async () => {
  const { fetcher, seen } = web({
    "https://loop.example/a": { status: 301, to: "https://loop.example/b" },
    "https://loop.example/b": { status: 301, to: "https://loop.example/a" }
  });
  const trace = await traceRedirects("https://loop.example/a", fetcher);
  assert.equal(trace.loop, true);
  assert.deepEqual(
    trace.problems.map((problem) => problem.kind),
    ["loop"]
  );
  assert.equal(seen.length, 2);
});

test("a direct page has no hops and no problems; a redirect into a 404 is a broken target", async () => {
  const { fetcher } = web({
    "https://ok.example/": { status: 200 },
    "https://ok.example/gone": { status: 301, to: "https://ok.example/missing" }
  });
  const direct = await traceRedirects("https://ok.example/", fetcher);
  assert.equal(direct.hopCount, 0);
  assert.equal(direct.ok, true);
  const broken = await traceRedirects("https://ok.example/gone", fetcher);
  assert.equal(broken.status, 404);
  assert.deepEqual(
    broken.problems.map((problem) => problem.kind),
    ["broken_target"]
  );
});

test("a private address is never fetched", async () => {
  const { fetcher, seen } = web({});
  const trace = await traceRedirects("http://127.0.0.1/admin", fetcher);
  assert.equal(seen.length, 0);
  assert.ok(trace.error);
});

test("traceSummary flags HTTPS to HTTP and an inner page sent to the homepage", () => {
  const summary = traceSummary({
    url: "https://a.example/blog/post",
    finalUrl: "http://a.example/",
    status: 200,
    hops: [{ from: "https://a.example/blog/post", to: "http://a.example/", status: 301 }]
  });
  assert.deepEqual(summary.problems.map((problem) => problem.kind).sort(), ["https_to_http", "to_homepage"]);
});

test("siteRedirects lists redirected pages, chains, 302s, links through redirects and the migration map", () => {
  const report = {
    url: "https://site.example/",
    createdAt: "2026-12-18T00:00:00Z",
    pages: [
      {
        url: "https://site.example/old",
        status: 200,
        redirected: true,
        redirectChain: [
          { from: "https://site.example/old", to: "https://site.example/older", status: 301 },
          { from: "https://site.example/older", to: "https://site.example/new", status: 302 }
        ],
        linkChecks: []
      },
      {
        url: "https://site.example/",
        status: 200,
        linkChecks: [
          {
            kind: "internal",
            url: "https://site.example/about-us",
            redirected: true,
            finalUrl: "https://site.example/",
            status: 200
          },
          { kind: "external", url: "https://other.example/", redirected: true, finalUrl: "https://other.example/x" }
        ]
      },
      {
        url: "https://site.example/blog",
        status: 200,
        linkChecks: [
          {
            kind: "internal",
            url: "https://site.example/about-us",
            redirected: true,
            finalUrl: "https://site.example/"
          }
        ]
      }
    ]
  };
  const list = siteRedirects(report, {
    migrationRows: [
      { from: "/a", to: "/b", confidence: "high" },
      { from: "/c", to: "/c", confidence: "keep" },
      { from: "/d", to: "", confidence: "none" }
    ]
  });
  assert.equal(list.pages.length, 1);
  assert.equal(list.chains.length, 1);
  assert.equal(list.temporary.length, 1);
  assert.equal(list.pages[0].to, "https://site.example/new");
  assert.equal(list.redirectedLinks.length, 1);
  assert.equal(list.redirectedLinks[0].linkCount, 2);
  assert.deepEqual(list.redirectedLinks[0].linkedFrom, ["https://site.example/", "https://site.example/blog"]);
  assert.equal(list.toHomepage.length, 1);
  assert.deepEqual(
    list.migration.map((row) => row.from),
    ["/a"]
  );
  assert.deepEqual(list.counts, { pages: 1, chains: 1, redirectedLinks: 1, migration: 1 });
});
