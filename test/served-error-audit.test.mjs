import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { servedErrorPage } from "../shared/error-pages.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const realPage = (path, links = ["/", "/tools", "/blocked"]) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Acme Tools ${path}</title><meta name="description" content="Hand tools for small workshops."></head><body><nav>${links.map((href) => `<a href="${href}">${href}</a>`).join("")}</nav><h1>Acme Tools ${path}</h1><p>${words}</p></body></html>`;
const PARKED =
  "<html><head><title>acme.example</title></head><body><h1>acme.example</h1><p>This domain is for sale. Make an offer today.</p></body></html>";
const CHALLENGE =
  "<html><head><title>Just a moment...</title></head><body><p>Checking your browser before accessing the site.</p></body></html>";

let parked;
let mixed;
const serve = (route) =>
  http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    const [status, type, body, headers = {}] = route(path);
    response.writeHead(status, { "content-type": type, ...headers });
    response.end(body);
  });

before(async () => {
  parked = serve((path) =>
    path === "/robots.txt" ? [200, "text/plain", "User-agent: *\nAllow: /\n"] : [200, "text/html", PARKED]
  );
  mixed = serve((path) => {
    if (path === "/robots.txt") return [200, "text/plain", "User-agent: *\nAllow: /\n"];
    if (path === "/blocked") return [403, "text/html", CHALLENGE, { "cf-mitigated": "challenge" }];
    if (path === "/tools") return [200, "text/html", CHALLENGE, { "cf-mitigated": "challenge" }];
    return [200, "text/html", realPage(path)];
  });
  await Promise.all([parked, mixed].map((server) => new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))));
});
after(() => {
  parked?.close();
  mixed?.close();
});

const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async () => {
      let body = "";
      let finalUrl = "";
      let headers = {};
      return {
        async goto(url) {
          const response = await fetch(url);
          body = await response.text();
          finalUrl = response.url;
          headers = Object.fromEntries(response.headers);
          return { status: () => response.status, headers: () => headers };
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

const at = (server, path = "/") => `http://127.0.0.1:${server.address().port}${path}`;

test("a full audit of a parked domain reports one critical finding instead of grading the parked page", async () => {
  const report = await engine.auditUrl(at(parked), { maxPages: 10, skipCompetitors: true });
  assert.equal(servedErrorPage(report.pages[0])?.kind, "parked");
  assert.equal(report.servedError.kind, "parked");
  assert.equal(report.servedError.code, "PARKED");
  assert.deepEqual(
    report.findings.map((finding) => [finding.severity, finding.title]),
    [["critical", "That domain is parked"]]
  );
  assert.match(report.findings[0].evidence, /parked domain page/);
  assert.equal(report.score, 0);
  assert.equal(report.projectedScore, null);
  assert.equal(report.pages.length, 1);
  assert.deepEqual(
    report.repairPlan.map((item) => item.title),
    ["That domain is parked"]
  );
  assert.deepEqual(
    { critical: report.summary.critical, warnings: report.summary.warnings, notices: report.summary.notices },
    { critical: 1, warnings: 0, notices: 0 }
  );
  assert.match(report.warnings[0].title, /error page, not your site/);
});

test("inner pages that serve a bot check are left out of the audit with a warning", async () => {
  const report = await engine.auditUrl(at(mixed), { maxPages: 5, skipCompetitors: true });
  assert.equal(report.servedError, undefined);
  const audited = report.pages.map((page) => new URL(page.url).pathname);
  assert.ok(audited.includes("/"));
  assert.ok(!audited.includes("/tools"), `audited ${audited.join(", ")}`);
  const warning = report.warnings.find((item) => /showed an error page/.test(item.title));
  assert.ok(warning, JSON.stringify(report.warnings.map((item) => item.title)));
  assert.match(warning.title, /^1 page showed an error page$/);
});
