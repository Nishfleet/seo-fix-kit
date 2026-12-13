import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { servedErrorPage } from "../shared/error-pages.js";
import { navFindings } from "../shared/nav-rules.js";
import { speedFindings } from "../shared/speed-rules.js";
import { addAgentJobRepairs } from "../shared/agent-jobs.js";
import { ownRobotsTxt } from "../shared/ai-access-policy.js";
import { robotsAccess } from "../shared/robots-access.js";
import { buildPublicCheckResponse, errorPageResponse, shownProjection } from "../worker/routes/public-check.js";

const CLOUDFLARE_1014 = `<!DOCTYPE html><html lang="en-US"><head><title>CNAME Cross-User Banned | tinystudio.in | Cloudflare</title><meta name="robots" content="noindex, nofollow"></head><body><div id="cf-error-details"><h1><span class="cf-error-type">Error</span><span class="cf-error-code">1014</span><small class="heading-ray-id">Ray ID: 8f1 &bull; 2026-12-12 10:00:00 UTC</small></h1><h2 class="cf-subheadline">CNAME Cross-User Banned</h2><h2>What happened?</h2><p>You've requested a page on a website that is part of the Cloudflare network. The host is configured as a CNAME across accounts on Cloudflare, which is prohibited by security policy.</p><p>Cloudflare Ray ID: <strong>8f1</strong> &bull; Performance &amp; security by <a href="https://www.cloudflare.com/5xx-error-landing">Cloudflare</a></p></div></body></html>`;

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const normalPage = (path) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Acme Tools ${path}</title><meta name="description" content="Hand tools for small workshops."></head><body><nav><a href="/">Home</a><a href="/pricing">Pricing</a><a href="/docs">Docs</a></nav><h1>Acme Tools</h1><p>${words}</p></body></html>`;

const pageFrom = (html, url, status = 200, headers = {}) => {
  const facts = extractStaticFacts(html, url);
  return { url, finalUrl: url, status, headers, isHtml: true, static: facts, rendered: { ...facts, status } };
};

test("a Cloudflare error page is reported as an error, not graded as the site", () => {
  for (const status of [403, 200]) {
    const served = servedErrorPage(pageFrom(CLOUDFLARE_1014, "https://tinystudio.in/", status));
    assert.equal(served?.kind, "cdn-error", `status ${status}`);
    assert.equal(served.code, "1014");
    assert.match(served.message, /Cloudflare error 1014 \(CNAME Cross-User Banned\) page, not your site/);
  }
});

test("bot checks, HTTP errors, parked domains and default server pages are caught", () => {
  const challenge = servedErrorPage(
    pageFrom(
      "<html><head><title>Just a moment...</title></head><body><p>Checking your browser before accessing the site.</p></body></html>",
      "https://a.example/",
      403,
      { "cf-mitigated": "challenge" }
    )
  );
  assert.equal(challenge?.kind, "challenge");
  assert.equal(challenge.vendor, "Cloudflare");

  const missing = servedErrorPage(
    pageFrom(
      "<html><head><title>Page not found</title></head><body><h1>Page not found</h1><p>Sorry.</p></body></html>",
      "https://a.example/gone",
      404
    )
  );
  assert.equal(missing?.kind, "http-error");
  assert.match(missing.message, /HTTP 404 \(page not found\)/);
  const branded404 = `<html><head><title>Not found | Acme</title></head><body><h1>We couldn't find that page</h1><p>${words}</p></body></html>`;
  assert.equal(servedErrorPage(pageFrom(branded404, "https://a.example/gone", 404))?.kind, "http-error");

  const down = servedErrorPage(pageFrom("<html><body><h1>Oops</h1></body></html>", "https://a.example/", 502));
  assert.match(down?.message || "", /HTTP 502, a server error/);

  const parked = servedErrorPage(
    pageFrom(
      "<html><head><title>example.shop</title></head><body><h1>example.shop</h1><p>This domain is for sale. Make an offer today.</p></body></html>",
      "https://example.shop/"
    )
  );
  assert.equal(parked?.kind, "parked");

  const nginx = servedErrorPage(
    pageFrom(
      "<html><head><title>Welcome to nginx!</title></head><body><h1>Welcome to nginx!</h1></body></html>",
      "https://b.example/"
    )
  );
  assert.equal(nginx?.kind, "server-default");
});

test("real pages are never mistaken for error pages", () => {
  assert.equal(servedErrorPage(pageFrom(normalPage("/"), "https://a.example/")), null);
  const article = `<html><head><title>How we fixed access denied errors</title></head><body><h1>Access denied errors, explained</h1><p>${words} Error 1014 is one of many Cloudflare errors. Some sites say this domain is for sale. ${words}</p></body></html>`;
  assert.equal(servedErrorPage(pageFrom(article, "https://a.example/blog/errors")), null);
  const response = errorPageResponse(
    { url: "https://tinystudio.in/" },
    servedErrorPage(pageFrom(CLOUDFLARE_1014, "https://tinystudio.in/", 403))
  );
  assert.equal(response.ok, false);
  assert.equal(response.code, "CDN_ERROR");
  assert.equal(response.served.kind, "cdn-error");
  assert.ok(response.nextStep && response.retryable);
});

test("the check reads SEO Fix Kit's own robots.txt, which blocks AI training crawlers", () => {
  const access = robotsAccess(
    { ok: true, status: 200, url: "https://seofixkit.com/robots.txt", body: ownRobotsTxt("https://seofixkit.com") },
    "https://seofixkit.com/"
  );
  const blocked = access.ai.filter((bot) => !bot.allowed).map((bot) => bot.agent);
  assert.deepEqual(blocked.sort(), [
    "Amazonbot",
    "Applebot-Extended",
    "CCBot",
    "ClaudeBot",
    "GPTBot",
    "Google-Extended",
    "Meta-ExternalAgent"
  ]);
  assert.ok(access.ai.find((bot) => bot.agent === "OAI-SearchBot").allowed);
});

let server;
let origin;

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    response.writeHead(200, { "content-type": path === "/robots.txt" ? "text/plain" : "text/html; charset=utf-8" });
    response.end(path === "/robots.txt" ? "User-agent: *\nAllow: /\n" : normalPage(path));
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

test("checking the app's own site uses the robots.txt it really serves", async () => {
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 1, skipCompetitors: true, appOrigin: origin });
  const gptbot = report.crawlerAccess.ai.find((bot) => bot.agent === "GPTBot");
  assert.equal(gptbot.allowed, false);
  assert.match(gptbot.rule, /Disallow: \//);
});

test("checking /pricing alone doesn't say pricing is missing from the menu", () => {
  const link = (href) => ({ href: `https://a.example${href}`, nav: true });
  const page = (path, links = []) => ({
    url: `https://a.example${path}`,
    status: 200,
    isHtml: true,
    static: { wordCount: 300, links: links },
    rendered: { finalUrl: `https://a.example${path}`, status: 200, internalLinks: links, title: path }
  });
  const menu = ["/", "/pricing", "/docs", "/blog"].map(link);
  const pricingOnly = navFindings({ pages: [page("/pricing", menu)] });
  assert.equal(pricingOnly.filter((item) => /Pricing page is missing/.test(item.title)).length, 0);

  const homeMenu = ["/docs", "/blog", "/about"].map(link);
  const withHome = navFindings({ pages: [page("/", homeMenu), page("/pricing", homeMenu)] });
  assert.equal(withHome.filter((item) => /Pricing page is missing/.test(item.title)).length, 1);
});

test("a homepage that redirects / to /en/ still gets the pricing-in-menu check", () => {
  const link = (href) => ({ href: `https://a.example${href}`, nav: true });
  const page = (path, links = [], landed = path) => ({
    url: `https://a.example${path}`,
    finalUrl: `https://a.example${landed}`,
    status: 200,
    isHtml: true,
    static: { wordCount: 300, links },
    rendered: { finalUrl: `https://a.example${landed}`, status: 200, internalLinks: links, title: landed }
  });
  const menu = ["/en/docs", "/en/blog", "/en/about"].map(link);
  const missing = (pages) => navFindings({ pages }).filter((item) => /Pricing page is missing/.test(item.title));
  const redirected = missing([page("/", menu, "/en/"), page("/en/pricing", menu)]);
  assert.equal(redirected.length, 1);
  assert.match(redirected[0].evidence, /^\/en\/pricing exists/);
  assert.equal(missing([page("/ai", menu), page("/pricing", menu)]).length, 0, "a short path is not a homepage");
  assert.equal(
    missing([page("/", [...menu, link("/en/pricing")], "/en/"), page("/en/pricing", menu)]).length,
    0,
    "pricing already in the menu"
  );
  assert.equal(missing([page("/en/docs", menu), page("/en/pricing", menu)]).length, 0, "not the homepage");
});

test("server response time names the page that was checked", () => {
  const page = (path) => ({
    url: `https://a.example${path}`,
    finalUrl: `https://a.example${path}`,
    renderMode: "rendered",
    rendered: { navigationTiming: { startTimeMs: 0, responseStartMs: 991, protocol: "h2" } }
  });
  const evidence = (path) => speedFindings({ pages: [page(path)] }).find((item) => /TTFB/.test(item.title))?.evidence;
  assert.match(evidence("/pricing"), /^The page \/pricing's first byte arrived after 991 ms\.$/);
  assert.match(evidence("/"), /^The homepage's first byte/);
});

test("the AI agent finding reads as plain English", () => {
  const added = [];
  addAgentJobRepairs(
    {
      status: "needs_review",
      jobs: [
        {
          job: "contact",
          ready: false,
          label: "Contact you",
          passed: 1,
          total: 2,
          pages: [],
          steps: [
            { key: "found", label: "Contact form found", passed: true },
            { key: "named", label: "Every field has a name", passed: false }
          ]
        }
      ]
    },
    (item) => added.push(item)
  );
  assert.equal(added.length, 1);
  assert.match(added[0].why, /now send messages to businesses for people\./);
  assert.doesNotMatch(added[0].why, /do a message/);
});

test("'fix the top N problems' counts only problems the check shows", () => {
  const findings = [
    { severity: "warning", title: "Missing meta description on home" },
    { severity: "good", title: "Rendered H1 found" }
  ];
  const report = {
    score: 80,
    findings,
    repairPlan: [
      { title: "Missing meta description on home" },
      { title: "Slow server response (TTFB)" },
      { title: "No llms.txt file" }
    ]
  };
  const projected = shownProjection(report, [findings[0]]);
  assert.equal(projected?.fixes, 1);
  assert.equal(shownProjection(report, []), null);
});

test("'fix the top 3 problems' projects the first three problems shown, not three others", () => {
  const findings = [
    { severity: "notice", title: "Apple touch icon missing on home" },
    { severity: "warning", title: "Missing meta description on home" },
    { severity: "notice", title: "No llms.txt file" },
    { severity: "warning", title: "Missing Open Graph tags on home" },
    { severity: "warning", title: "Slow server response (TTFB)" }
  ];
  const report = {
    score: 83,
    findings,
    repairPlan: [findings[1], findings[3], findings[4], findings[0], findings[2]].map(({ title }) => ({ title }))
  };
  const projected = shownProjection(report, findings);
  assert.deepEqual(projected, { fixes: 3, from: 83, to: 90 }, "1 + 5 + 1 points from the first three shown");
});

test("the free check shows the worst problems first, even when the engine lists a site-level critical last", async () => {
  const blocked = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    response.writeHead(200, { "content-type": path === "/robots.txt" ? "text/plain" : "text/html; charset=utf-8" });
    response.end(
      path === "/robots.txt"
        ? "User-agent: Googlebot\nDisallow: /\n"
        : `<!doctype html><html><head><title>Hi</title></head><body><nav><a href="/docs">Docs</a><a href="/pricing">Pricing</a></nav><h1>Acme</h1><p>${words}</p></body></html>`
    );
  });
  await new Promise((resolve) => blocked.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${blocked.address().port}/`;
    const report = await engine.auditUrl(url, { maxPages: 1, skipCompetitors: true });
    const problems = report.findings.filter((finding) => finding.severity !== "good");
    const critical = problems.findIndex((finding) => finding.severity === "critical");
    assert.ok(critical >= 5, `the engine lists the critical at ${critical}, after five others`);

    const response = buildPublicCheckResponse(report);
    assert.equal(response.findings.length, 5);
    assert.equal(response.findings[0].severity, "critical");
    assert.match(response.findings[0].title, /robots\.txt blocks/i);
    const ranks = response.findings.map((finding) => ["critical", "warning", "notice"].indexOf(finding.severity));
    assert.deepEqual(
      ranks,
      [...ranks].sort((a, b) => a - b)
    );
    for (let index = 1; index < response.findings.length; index += 1) {
      const [prev, next] = [response.findings[index - 1], response.findings[index]];
      if (prev.severity === next.severity) assert.ok(prev.scoreGain >= next.scoreGain, "bigger gains first");
    }
    assert.deepEqual(response.projectedScore, shownProjection(report, response.findings));
    assert.ok(response.projectedScore.to > response.score);
  } finally {
    blocked.close();
  }
});

test("a real page served with HTTP 404 is graded, with the 404 shown as a critical problem", async () => {
  const spa = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    const robots = path === "/robots.txt";
    response.writeHead(robots ? 200 : 404, { "content-type": robots ? "text/plain" : "text/html; charset=utf-8" });
    response.end(robots ? "User-agent: *\nAllow: /\n" : normalPage(path));
  });
  await new Promise((resolve) => spa.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${spa.address().port}/pricing`;
    const report = await engine.auditUrl(url, { maxPages: 1, skipCompetitors: true });
    assert.equal(servedErrorPage(report.pages[0]), null, "not 'no page to check'");
    const response = buildPublicCheckResponse(report);
    const notFound = response.findings.find((finding) => /answers with HTTP 404/.test(finding.title));
    assert.equal(notFound?.title, "Page shows content but answers with HTTP 404 on /pricing");
    assert.equal(notFound.severity, "critical");
    assert.match(notFound.fix, /rewrite/);
  } finally {
    spa.close();
  }
});
