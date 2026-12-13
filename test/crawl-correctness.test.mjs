import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import fc from "fast-check";
import { auditUrl } from "../server/audit/engine.js";
import { decodeHtmlBytes } from "../shared/audit-engine.js";

const page = (name, links = ["/old", "/p1", "/gone", "/down"]) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Page ${name} title for the crawl correctness site</title>
<meta name="description" content="Page ${name} has unique words so duplicate checks stay quiet in this test."></head>
<body><main><h1>Heading ${name}</h1><p>${`Unique words for page ${name} go here now. `.repeat(40)}</p>
${links.map((href) => `<a href="${href}">${href}</a>`).join(" ")}</main></body></html>`;

let server;
let origin;

before(async () => {
  server = http.createServer((request, response) => {
    const url = request.url || "/";
    if (url === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      return response.end("User-agent: *\nAllow: /\n");
    }
    if (url === "/old") {
      response.writeHead(301, { location: "/p1" });
      return response.end();
    }
    if (url === "/down" || url === "/broken-home") {
      response.writeHead(url === "/down" ? 503 : 500, { "content-type": "text/html" });
      return response.end(page("down", ["/p1"]));
    }
    if (url === "/latin") {
      response.writeHead(200, { "content-type": "text/html" });
      return response.end(Buffer.from(page("Café").replace('charset="utf-8"', 'charset="iso-8859-1"'), "latin1"));
    }
    if (/^\/(p\d+)?$/.test(url)) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return response.end(page(url.slice(1) || "home"));
    }
    response.writeHead(404, { "content-type": "text/html" });
    return response.end("<html><head><title>Not found</title></head><body><h1>Page not found</h1></body></html>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const audit = (path, maxPages = 10) =>
  auditUrl(`${origin}${path}`, { maxPages, pageSpeed: false, renderedCrawlTarget: 0 });

test("a redirect to a page already in the crawl is not audited twice, and error pages are not audited as content", async () => {
  const report = await audit("/");
  const finals = report.pages.map((p) => new URL(p.rendered?.finalUrl || p.url).pathname);
  assert.deepEqual(finals.slice().sort(), ["/", "/p1"]);
  assert.equal(new Set(finals).size, finals.length, "no page appears twice");
  assert.ok(report.pages.every((p) => p.status < 400));
  assert.ok(report.findings.some((f) => /Broken internal links/.test(f.title) && /gone/.test(f.evidence)));
  assert.ok(!report.findings.some((f) => /on \/gone|on \/down/.test(f.title)));
});

test("a start page that answers with an error is flagged as critical", async () => {
  const report = await audit("/broken-home", 1);
  const finding = report.findings.find((f) => f.title === "The site answered HTTP 500");
  assert.equal(finding?.severity, "critical");
  assert.equal(report.score, 0);
});

test("HTML in a declared legacy charset is decoded with that charset", async () => {
  const report = await audit("/latin", 1);
  assert.match(report.pages[0].rendered?.title || report.pages[0].title || "", /Café/);
});

test("decoding honours the declared charset and never throws on unknown labels", () => {
  fc.assert(
    fc.property(
      fc.string({ maxLength: 60 }),
      fc.constantFrom("utf-8", "iso-8859-1", "windows-1252", "nonsense-label", ""),
      (text, charset) => {
        const bytes = new Uint8Array(Buffer.from(text, "utf8"));
        const decoded = decodeHtmlBytes(bytes, charset ? `text/html; charset=${charset}` : "text/html");
        assert.equal(typeof decoded, "string");
        if (!charset || charset === "utf-8" || charset === "nonsense-label")
          assert.equal(decoded, text.replace(/^\uFEFF/, ""));
      }
    )
  );
});
