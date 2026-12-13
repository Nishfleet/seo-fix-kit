import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import fc from "fast-check";
import { auditUrl } from "../server/audit/engine.js";
import { buildCrawlInventory, parseSitemap } from "../shared/crawl-inventory.js";
import { canonicalHeader } from "../shared/site-signal-rules.js";
import { headTagProblems } from "../shared/site-audit-rules.js";
import { sitemapFetchFindings } from "../shared/sitemap-rules.js";

const page = (name, head = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Page ${name} title for the header canonical site</title>${head}
<meta name="description" content="Page ${name} has unique words so duplicate checks stay quiet in this test."></head>
<body><main><h1>Heading ${name}</h1><p>${`Unique words for page ${name} go here now. `.repeat(40)}</p>
<a href="/p1">One</a> <a href="/p2">Two</a> <a href="/">Home</a></main></body></html>`;

const xml = (body) => `<?xml version="1.0" encoding="UTF-8"?>${body}`;
const urlset = (origin, paths) =>
  xml(`<urlset>${paths.map((path) => `<url><loc>${origin}${path}</loc></url>`).join("")}</urlset>`);
const index = (origin, paths) =>
  xml(`<sitemapindex>${paths.map((path) => `<sitemap><loc>${origin}${path}</loc></sitemap>`).join("")}</sitemapindex>`);

let server;
let origin;
let robotsBody = "";
let indexServed = true;

before(async () => {
  server = http.createServer((request, response) => {
    const url = request.url || "/";
    const send = (status, type, body, headers = {}) => {
      response.writeHead(status, { "content-type": type, ...headers });
      response.end(body);
    };
    if (url === "/robots.txt") return send(200, "text/plain", robotsBody);

    if (url === "/sitemap.xml") return send(200, "text/html", page("shell"));
    if (url === "/sitemap_index.xml" && indexServed)
      return send(200, "application/xml", index(origin, ["/pages.xml", "/posts.xml", "/nested.xml"]));
    if (url === "/pages.xml") return send(200, "application/xml", urlset(origin, ["/", "/p1", "/p2"]));
    if (url === "/nested.xml") return send(200, "application/xml", index(origin, ["/deep.xml"]));
    if (url === "/deep.xml") return send(200, "application/xml", urlset(origin, ["/deep-1", "/deep-2", "/deep-3"]));
    if (url === "/")
      return send(200, "text/html; charset=utf-8", page("home"), { link: `<${origin}/>; rel="canonical"` });
    if (url === "/p1")
      return send(200, "text/html; charset=utf-8", page("one", `<link rel="canonical" href="${origin}/p1">`), {
        link: `<${origin}/elsewhere>; rel="canonical"`
      });
    if (url === "/p2")
      return send(200, "text/html; charset=utf-8", page("two", `<link rel="canonical" href="${origin}/p2">`), {
        link: `<https://cdn.example/font.woff2>; rel=preload; as=font, <${origin}/p2>; rel="canonical"`
      });
    return send(404, "text/html", "<html><head><title>Not found</title></head><body><h1>Not found</h1></body></html>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const audit = () => auditUrl(`${origin}/`, { maxPages: 3, pageSpeed: false, renderedCrawlTarget: 0 });
test("a canonical in the HTTP Link header counts, and conflicts or doubles with the HTML tag are flagged", async () => {
  robotsBody = `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap_index.xml\n`;
  const report = await audit();
  const home = report.pages.find((p) => new URL(p.finalUrl || p.url).pathname === "/");
  assert.equal(home.rendered.canonical, `${origin}/`, "header canonical becomes the page canonical");
  assert.ok(!report.findings.some((f) => f.title.startsWith("Missing canonical URL")), "no false missing canonical");

  const conflict = report.findings.find(
    (f) => f.title.startsWith("Duplicate head tags") && /HTTP Link header/.test(f.evidence)
  );
  assert.equal(conflict?.severity, "critical");
  assert.match(conflict.evidence, /elsewhere/);

  const both = report.findings.find((f) => f.title.startsWith("Canonical set in both HTML and HTTP header"));
  assert.equal(both?.severity, "notice");
  assert.match(both.evidence, /\/p2/);

  const unreadable = report.findings.find((f) => f.title === "Sitemap can't be read");
  assert.equal(unreadable?.severity, "warning");
  assert.match(unreadable.evidence, /\/posts\.xml \(listed in \/sitemap_index\.xml\) returned HTTP 404/);
  assert.doesNotMatch(unreadable.evidence, /\/sitemap\.xml /);
  const nested = report.findings.find((f) => f.title === "Sitemap index lists another sitemap index");
  assert.match(nested?.why || "", /3 URLs/);
  assert.match(nested.evidence, /\/nested\.xml \(listed in \/sitemap_index\.xml, 1 sitemaps\)/);
  assert.ok(!report.findings.some((f) => f.title === "Sitemap not found"));
});

test("/sitemap.xml that returns an HTML page is not a sitemap", async () => {
  robotsBody = "User-agent: *\nAllow: /\n";
  indexServed = false;
  const report = await audit().finally(() => {
    indexServed = true;
  });
  const missing = report.findings.find((f) => f.title === "Sitemap not found");
  assert.match(missing?.evidence || "", /HTML page, not XML/);
  assert.match(missing.evidence, /Also tried \/sitemap_index\.xml/);
  assert.ok(!report.findings.some((f) => f.title === "Robots.txt does not list your sitemap"));
  assert.ok(
    !report.findings.some((f) => f.title === "Sitemap can't be read"),
    "the default path alone is covered by Sitemap not found"
  );
});

test("an HTML /sitemap.xml doesn't hide a real /sitemap_index.xml", async () => {
  robotsBody = "User-agent: *\nAllow: /\n";
  const report = await audit();
  assert.ok(!report.findings.some((f) => f.title === "Sitemap not found"));
  assert.match(report.sitemapUrl || "", /\/sitemap_index\.xml$/);
});

test("inventory: URLs below a nested index aren't counted as submitted; a robots-named 404 is critical when nothing works", async () => {
  const site = "https://shop.example";
  const bodies = {
    "/top.xml": index(site, ["/inner.xml", "/a.xml"]),
    "/inner.xml": index(site, ["/b.xml"]),
    "/a.xml": urlset(site, ["/a"]),
    "/b.xml": urlset(site, ["/b1", "/b2"])
  };
  const fetcher = async (url) => {
    const body = bodies[new URL(url).pathname];
    return new Response(body || "", { status: body ? 200 : 404, headers: { "content-type": "application/xml" } });
  };
  const inventory = await buildCrawlInventory(`${site}/`, {
    fetcher,
    includeUrls: true,
    robots: { body: `Sitemap: ${site}/top.xml` }
  });
  assert.deepEqual(
    inventory.urls.map((u) => u.url),
    [`${site}/a`]
  );
  const inner = inventory.sitemaps.find((s) => s.url.endsWith("/inner.xml"));
  assert.equal(inner.nestedIndex, true);
  assert.equal(inner.ignoredUrlCount, 2);
  assert.equal(inventory.sitemaps.find((s) => s.url.endsWith("/b.xml")).ignoredVia, inner.url);

  assert.deepEqual(
    sitemapFetchFindings(inventory).map((f) => f.title),
    ["Sitemap index lists another sitemap index"]
  );

  const dead = await buildCrawlInventory(`${site}/`, { fetcher, robots: { body: `Sitemap: ${site}/gone.xml` } });
  const [finding] = sitemapFetchFindings(dead);
  assert.equal(finding.severity, "critical");
  assert.match(finding.evidence, /\/gone\.xml \(named in robots\.txt\) returned HTTP 404/);
});

test("plain-text sitemaps parse; refused fetches aren't blamed on the site", () => {
  assert.deepEqual(
    parseSitemap("https://a.example/\nhttps://a.example/b\n\nnot a url").urls.map((u) => u.loc),
    ["https://a.example/", "https://a.example/b"]
  );
  const inventory = {
    summary: { urlsDiscovered: 0 },
    sitemaps: [{ url: "https://a.example/s.xml", source: "robots", status: 403 }]
  };
  assert.deepEqual(sitemapFetchFindings(inventory), []);
});

test("property: header canonicals are absolute URLs, never throw, and agreeing HTML+header is not a conflict", () => {
  fc.assert(
    fc.property(fc.string(), fc.webUrl(), (raw, url) => {
      for (const href of canonicalHeader(raw, "https://a.example/")) assert.doesNotThrow(() => new URL(href));
      const [parsed] = canonicalHeader(`<${url}>; rel="canonical"`, "https://a.example/");
      const tags = headTagProblems({ canonicals: [parsed] }, [parsed]);
      assert.equal(tags.conflictingCanonicals, false);
      assert.equal(tags.headerAndHtmlAgree, true);
      assert.deepEqual(tags.duplicates, []);
    })
  );
  assert.deepEqual(
    canonicalHeader('</a>; rel="alternate"; hreflang="de", </b>; rel=canonical', "https://x.example/p"),
    ["https://x.example/b"]
  );
});
