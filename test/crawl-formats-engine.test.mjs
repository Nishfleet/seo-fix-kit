import assert from "node:assert/strict";
import http from "node:http";
import { gzipSync } from "node:zlib";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts, hreflangSlip } from "../shared/audit-engine.js";
import { coverageFindings } from "../shared/coverage-rules.js";
import { parseSitemap } from "../shared/crawl-inventory.js";
import { hreflang } from "../shared/free-tools/generators.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const htmlPage = (head, body = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Acme Tools page</title>${head}</head><body><h1>Acme Tools</h1>${body}<p>${words}</p></body></html>`;
const description = '<meta name="description" content="Hand tools for small workshops, tested and explained.">';
const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1">';

let server;
let origin;
const pages = {
  "/": () =>
    htmlPage(
      description + viewport,
      ["caps", "two", "none", "mc", "hl"].map((path) => `<a href="/${path}">${path}</a>`).join(" ")
    ),
  "/caps": () => htmlPage(`${description}${viewport}<META NAME="ROBOTS" CONTENT="NOINDEX, FOLLOW">`),
  "/two": () =>
    htmlPage(
      `${description}${viewport}<meta name="robots" content="index, follow"><meta name="robots" content="noindex">`
    ),
  "/none": () => htmlPage(`${description}${viewport}<meta name="robots" content="none">`),
  "/mc": () =>
    htmlPage(
      '<meta NAME="Description" content="Hand tools for small workshops, tested and explained."><meta NAME="Viewport" content="width=device-width, initial-scale=1">'
    ),
  "/hl": () =>
    htmlPage(
      `${description}${viewport}${["en", "sp-mx", "en-usa", "al", "en-gb", "zh-hant", "x-default"]
        .map((code) => `<link rel="alternate" hreflang="${code}" href="${origin}/hl?${code}">`)
        .join("")}`
    )
};

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (path === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end(
        `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap_index.xml\nSitemap: ${origin}/atom.xml\nSitemap: ${origin}/feed/\n`
      );
      return;
    }
    if (path === "/sitemap_index.xml") {
      response.writeHead(200, { "content-type": "application/xml" });
      response.end(
        `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${origin}/sitemap-1.xml.gz</loc></sitemap></sitemapindex>`
      );
      return;
    }
    if (path === "/sitemap-1.xml.gz") {
      response.writeHead(200, { "content-type": "application/x-gzip" });
      response.end(
        gzipSync(
          `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[
            "/",
            "/caps",
            "/two",
            "/none"
          ]
            .map((url) => `<url><loc>${origin}${url}</loc></url>`)
            .join("")}</urlset>`
        )
      );
      return;
    }
    if (path === "/atom.xml") {
      response.writeHead(200, { "content-type": "application/atom+xml" });
      response.end(
        `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Acme</title><link rel="self" href="${origin}/atom.xml"/><entry><title>HL</title><link href="${origin}/hl"/><updated>2026-12-01T00:00:00Z</updated></entry></feed>`
      );
      return;
    }
    if (path === "/feed/") {
      response.writeHead(200, { "content-type": "application/rss+xml" });
      response.end(
        `<?xml version="1.0"?><rss version="2.0"><channel><title>Acme</title><link>${origin}/</link><item><title>MC</title><link>${origin}/mc</link><pubDate>Mon, 01 Dec 2026 00:00:00 GMT</pubDate></item></channel></rss>`
      );
      return;
    }
    if (!pages[path]) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(pages[path]());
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

test("RSS and Atom feeds parse as sitemaps", () => {
  const rss = parseSitemap(
    '<rss version="2.0"><channel><link>https://a.com/</link><item><link>https://a.com/p</link><pubDate>Mon, 01 Dec 2026 00:00:00 GMT</pubDate></item></channel></rss>'
  );
  assert.equal(rss.type, "rss");
  assert.deepEqual(
    rss.urls.map((url) => url.loc),
    ["https://a.com/p"]
  );
  const atom = parseSitemap(
    '<feed xmlns="http://www.w3.org/2005/Atom"><link rel="self" href="https://a.com/atom.xml"/><entry><link rel="alternate" href="https://a.com/q"/><updated>2026-12-01</updated></entry></feed>'
  );
  assert.equal(atom.type, "atom");
  assert.equal(atom.urls[0].loc, "https://a.com/q");
  assert.equal(atom.urls[0].lastmod, "2026-12-01");
});

test("hreflang codes are checked against the ISO lists", () => {
  assert.match(hreflangSlip("sp-mx"), /ISO 639-1/);
  assert.match(hreflangSlip("en-usa"), /three-letter/);
  assert.match(hreflangSlip("al"), /ISO 639-1/);
  assert.match(hreflangSlip("en-xx"), /ISO 3166-1/);
  for (const ok of ["en", "en-gb", "zh-hant", "zh-hant-tw", "es-419", "fil", "ta-in", "se"])
    assert.equal(hreflangSlip(ok), "", ok);
  const notes = hreflang({ entries: "sp-MX | https://a.com/mx\nen-GB | https://a.com/uk" }).notes;
  assert.ok(notes.some((note) => /sp-MX/.test(note.text || note.message || JSON.stringify(note))));
  assert.ok(!notes.some((note) => note.text.startsWith('"en-GB"')));
});

test("the older language check skips Malay, Galician and Nynorsk", () => {
  const indonesian = "yang dan di untuk dengan dari ini itu tidak dalam akan ada pada kedai kami ".repeat(20);
  const portuguese = "o a de que e do da em para com não uma os as dos das no na loja ".repeat(15);
  const swedish = "och att det som en är på för med av till inte den har jag om butik ".repeat(15);
  const page = (path, lang, bodyText) => ({
    url: `https://shop.example${path}`,
    finalUrl: `https://shop.example${path}`,
    renderMode: "rendered",
    isHtml: true,
    rendered: { scripts: [], accessibility: {}, lang, bodyText }
  });
  const mismatch = (list) =>
    coverageFindings({ pages: list }).find((item) => item.title === "Page language doesn't match the lang attribute");
  assert.equal(
    mismatch([page("/", "ms", indonesian), page("/gl", "gl", portuguese), page("/nn", "nn", swedish)]),
    undefined
  );
  assert.ok(mismatch([page("/", "de", swedish)]));
});

test("a real audit reads gzipped, Atom and RSS sitemaps, any-case meta names and every robots tag", async () => {
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 8, skipCompetitors: true });
  const findings = report.findings || report.issues || [];
  const titled = (title) =>
    findings.filter((item) => item.title === title || String(item.title).startsWith(`${title} on `));
  assert.equal(titled("Sitemap can't be read").length, 0, JSON.stringify(titled("Sitemap can't be read")));
  const sitemaps = report.crawlInventory.sitemaps;
  const typeOf = (path) => sitemaps.find((item) => item.url === `${origin}${path}`);
  assert.equal(typeOf("/sitemap-1.xml.gz").urlCount, 4);
  assert.equal(typeOf("/atom.xml").type, "atom");
  assert.equal(typeOf("/feed/").type, "rss");
  assert.equal(report.crawlInventory.summary.urlsDiscovered, 6);
  const pageOf = (path) => (report.pages || []).find((page) => new URL(page.url || page.finalUrl).pathname === path);
  for (const path of ["/caps", "/two", "/none"]) {
    assert.ok(pageOf(path), path);
    assert.equal(pageOf(path).indexability?.indexable, false, path);
  }
  const noindex = titled("Noindex found").map((item) => item.title);
  for (const path of ["/caps", "/two", "/none"]) assert.ok(noindex.includes(`Noindex found on ${path}`), path);
  const mc = (title) => titled(title).some((item) => item.title.endsWith(" on /mc"));
  assert.equal(mc("Missing meta description"), false);
  assert.equal(mc("Viewport meta tag missing"), false);
  const invalid = titled("Invalid hreflang code")
    .map((item) => item.evidence)
    .join(" ");
  for (const code of ["sp-mx", "en-usa", "al"]) assert.ok(invalid.includes(`"${code}"`), code);
  assert.ok(!invalid.includes('"en-gb"'));
});
