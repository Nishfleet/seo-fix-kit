import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { brandKey } from "../shared/aeo-signals.js";

const ld = (value) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const org = (name) => ({ "@context": "https://schema.org", "@type": "Organization", name, url: "/" });
let names = {};
let pages = null;
let server;
let origin;

const sitePages = () =>
  pages ||
  Object.fromEntries(
    Object.entries(names).map(([path, name]) => [
      path,
      { title: path === "/" ? "Home" : "About us", json: [org(name)] }
    ])
  );

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    const site = sitePages();
    if (!(path in site)) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    const links = Object.keys(site)
      .map((href) => `<a href="${href}">${href}</a>`)
      .join(" ");
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html lang="en"><head><title>${site[path].title}</title>
<meta name="description" content="A small site used to test how the brand name is read from structured data.">${site[path].json.map(ld).join("")}</head>
<body><h1>${path}</h1><p>${"Plain words about hand tools and how to use them. ".repeat(30)}</p>
${links}</body></html>`);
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
  pages = null;
  names = { "/": "Acme Tools", "/about": "Zenith Corp" };
  const check = await entityCheck();
  assert.equal(check.status, "needs_review");
  assert.deepEqual(check.conflicts.map((conflict) => conflict.name).sort(), ["Acme Tools", "Zenith Corp"]);
});

test("one schema brand name on every page passes", async () => {
  pages = null;
  names = { "/": "Acme Tools", "/about": "Acme Tools Ltd" };
  const check = await entityCheck();
  assert.equal(check.status, "passed");
  assert.equal(check.brand, "Acme Tools");
});

test("& and 'and' are the same brand", () => {
  assert.equal(brandKey("Marks & Spencer"), brandKey("Marks and Spencer"));
  assert.equal(brandKey("Marks & Spencer"), brandKey("marksandspencer"));
});

const product = (name, brand) => ({
  "@context": "https://schema.org",
  "@type": "Product",
  name,
  brand: { "@type": "Brand", name: brand },
  offers: { "@type": "Offer", price: "99", seller: { "@type": "Organization", name: `${brand} Store` } }
});

test("brands of products a store sells are not the store's own name", async () => {
  pages = {
    "/": { title: "Home", json: [org("Acme Tools")] },
    "/drill": { title: "Drill", json: [org("Acme Tools"), product("Drill", "Bosch")] },
    "/saw": { title: "Saw", json: [org("Acme Tools"), product("Saw", "Makita")] },
    "/list": {
      title: "Best sellers",
      json: [
        {
          "@context": "https://schema.org",
          "@type": "ItemList",
          itemListElement: [{ "@type": "ListItem", position: 1, item: { "@type": "Organization", name: "DeWalt" } }]
        }
      ]
    }
  };
  const check = await entityCheck();
  assert.equal(check.status, "passed");
  assert.equal(check.brand, "Acme Tools");
});

test("names in an @graph still count", async () => {
  const graph = (name) => ({ "@context": "https://schema.org", "@graph": [{ "@type": "Organization", name }] });
  pages = {
    "/": { title: "Home", json: [graph("Acme Tools")] },
    "/about": { title: "About us", json: [graph("Zenith Corp")] }
  };
  const check = await entityCheck();
  assert.equal(check.status, "needs_review");
  assert.deepEqual(check.conflicts.map((conflict) => conflict.name).sort(), ["Acme Tools", "Zenith Corp"]);
});

test("one title name that differs from the domain is not a conflict", async () => {
  pages = {
    "/": { title: "Acme Tools", json: [] },
    "/a": { title: "Drills | Acme Tools", json: [] },
    "/b": { title: "Saws | Acme Tools", json: [] }
  };
  const check = await entityCheck();
  assert.equal(check.status, "passed");
});

test("two title names without schema are a conflict", async () => {
  pages = {
    "/": { title: "Acme Tools", json: [] },
    "/a": { title: "Drills | Acme Tools", json: [] },
    "/b": { title: "Saws | Acme Tools", json: [] },
    "/c": { title: "Nails | Zenith Corp", json: [] },
    "/d": { title: "Glue | Zenith Corp", json: [] }
  };
  const check = await entityCheck();
  assert.equal(check.status, "needs_review");
  assert.deepEqual(check.conflicts.map((conflict) => conflict.name).sort(), ["Acme Tools", "Zenith Corp"]);
});

test("a declared alternateName used in titles is the site's own name", async () => {
  const markup = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Marks and Spencer",
    alternateName: "M&S",
    url: "/"
  };
  pages = {
    "/": { title: "Marks and Spencer", json: [markup] },
    "/a": { title: "Shirts | M&S", json: [] },
    "/b": { title: "Shoes | M&S", json: [] },
    "/c": { title: "Food | M&S", json: [] }
  };
  const check = await entityCheck();
  assert.equal(check.status, "passed");
  delete pages["/c"];
  pages["/d"] = { title: "Wine | Zenith Corp", json: [] };
  pages["/e"] = { title: "Beer | Zenith Corp", json: [] };
  const mixed = await entityCheck();
  assert.equal(mixed.status, "needs_review");
  assert.deepEqual(
    mixed.conflicts.map((conflict) => conflict.name),
    ["Zenith Corp"]
  );
});

test("an Organization named with the WebSite's declared short name is the same brand", async () => {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", name: "M&S", url: "/" },
      { "@type": "WebSite", name: "Marks and Spencer", alternateName: "M&S", url: "/" }
    ]
  };
  pages = {
    "/": { title: "Marks and Spencer", json: [graph] },
    "/a": { title: "Shirts | Marks and Spencer", json: [graph] },
    "/b": { title: "Shoes | Marks and Spencer", json: [graph] }
  };
  const check = await entityCheck();
  assert.equal(check.status, "passed");
  assert.equal(check.brand, "Marks and Spencer");
});
