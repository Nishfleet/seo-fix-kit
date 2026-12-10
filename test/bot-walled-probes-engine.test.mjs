import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts, isBotWall, isChallenged } from "../shared/audit-engine.js";
import { headerCheck, indexabilityCheck } from "../shared/free-tools/live.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const head =
  '<meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1">';
const htmlPage = (title, extra = "", body = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}${extra}</head><body><h1>${title}</h1>${body}<p>${words}</p></body></html>`;
const challenge =
  '<!doctype html><html><head><title>Just a moment...</title></head><body><div id="cf-chl-widget"></div></body></html>';

const servers = [];
const serve = async (handler) => {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
};

let walled;
let open;
before(async () => {
  walled = await serve((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (request.headers["x-real-browser"] && ["/", "/a"].includes(path)) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(htmlPage(path === "/" ? "Acme Tools home" : "Acme saws", "", '<a href="/a">Saws</a>'));
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", server: "cloudflare" });
    response.end(challenge);
  });
  open = await serve((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (path === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end(`User-agent: *\nDisallow: /it\nSitemap: ${open}/sitemap.xml\n`);
      return;
    }
    if (path === "/sitemap.xml") {
      response.writeHead(200, { "content-type": "application/xml" });
      response.end(
        `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${open}/</loc></url></urlset>`
      );
      return;
    }
    if (path === "/aws") {
      response.writeHead(405, { "content-type": "text/html", "x-amzn-waf-action": "captcha" });
      response.end("<html><body>captcha</body></html>");
      return;
    }
    if (path === "/imp") {
      response.writeHead(403, { "content-type": "text/html", "x-iinfo": "12-345 NNNN CT(0 0 0)" });
      response.end("<html><body>Incapsula incident ID: 1</body></html>");
      return;
    }
    const pages = {
      "/": () =>
        htmlPage("Acme Tools home", "", '<a href="/aws">AWS</a> <a href="/imp">Imperva</a> <a href="/en">English</a>'),
      "/en": () =>
        htmlPage(
          "Acme English",
          `<link rel="alternate" hreflang="en" href="${open}/en"><link rel="alternate" hreflang="it" href="${open}/it">`
        ),
      "/it": () =>
        htmlPage(
          "Acme italiano",
          `<link rel="alternate" hreflang="it" href="${open}/it"><link rel="alternate" hreflang="en" href="${open}/">`
        )
    };
    if (!pages[path]) {
      response.writeHead(404, { "content-type": "text/html" });
      response.end("<html><body>Not found</body></html>");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(pages[path]());
  });
});

after(() => servers.forEach((server) => server.close()));

const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async () => {
      let body = "";
      let finalUrl = "";
      return {
        async goto(url) {
          const response = await fetch(url, { headers: { "x-real-browser": "1" } });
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

const titles = (report) => (report.findings || report.issues || []).map((item) => String(item.title));
const has = (report, title) => titles(report).some((item) => item === title || item.startsWith(`${title} on `));

test("AWS WAF, Imperva, PerimeterX and Cloudflare block pages are bot walls", () => {
  assert.ok(isChallenged({ status: 405, headers: { "x-amzn-waf-action": "captcha" } }));
  assert.ok(isChallenged({ status: 202, headers: { "x-amzn-waf-action": "challenge" } }));
  assert.ok(!isChallenged({ status: 202, headers: {} }));
  assert.ok(isChallenged({ status: 403, headers: { "x-iinfo": "1" }, body: "Incapsula incident ID: 1" }));
  assert.ok(isChallenged({ status: 403, headers: { "set-cookie": "_pxhd=abc; path=/" }, challengeBody: true }));
  assert.ok(isChallenged({ status: 403, headers: { server: "cloudflare" }, body: "Sorry, you have been blocked" }));
  assert.ok(!isChallenged({ status: 403, headers: { server: "cloudflare" }, body: "Members only" }));
  assert.ok(isBotWall({ status: 200, body: challenge }));
  assert.ok(!isBotWall({ status: 200, body: htmlPage("Access denied policy", "", "") }));
});

test("the free tools flag joined X-Robots-Tag values that may hide a noindex", () => {
  const data = {
    status: 200,
    finalUrl: "https://a.example/",
    headers: { "x-robots-tag": "bingbot: noarchive, noindex" },
    page: { canonical: "https://a.example/", title: "A" },
    robotsTxt: ""
  };
  const verdict = indexabilityCheck({}, {}, data);
  assert.equal(verdict.preview.headline, "Probably indexable, check the header");
  assert.ok(verdict.notes.some((note) => /every crawler/.test(note.text || note.message || JSON.stringify(note))));
  assert.ok(headerCheck({}, {}, data).notes.some((note) => /every crawler/.test(JSON.stringify(note))));
});

test("site probes behind a bot wall raise no sitemap, soft 404 or slash findings", async () => {
  const report = await engine.auditUrl(`${walled}/`, { maxPages: 4, skipCompetitors: true });
  assert.ok(!has(report, "Sitemap not found"));
  assert.ok(!has(report, "Unknown URLs return 200 instead of 404 (soft 404)"));
  assert.ok(!has(report, "URLs work with and without a trailing slash"));
});

test("AWS and Imperva walls aren't broken links, and robots-blocked hreflang targets are reported", async () => {
  const report = await engine.auditUrl(`${open}/`, { maxPages: 4, skipCompetitors: true });
  const findings = report.findings || report.issues || [];
  assert.doesNotMatch(JSON.stringify(findings.filter((item) => /Broken/.test(item.title))), /\/aws|\/imp/);
  const hreflang = JSON.stringify(
    findings.filter((item) => /^Hreflang points to pages that cannot be indexed/.test(item.title))
  );
  assert.match(hreflang, /\/it \(Blocked for Googlebot by robots.txt\)/);
});
