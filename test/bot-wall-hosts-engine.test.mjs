import assert from "node:assert/strict";
import http from "node:http";
import { after, test } from "node:test";
import {
  createAuditEngine,
  extractStaticFacts,
  isBotWall,
  isChallenged,
  rawHtmlUnavailable
} from "../shared/audit-engine.js";
import { structuredDataProblems } from "../shared/site-audit-rules.js";
import { complianceFacts } from "../shared/compliance-rules.js";
import { firewallBlocked } from "../shared/robots-access.js";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { inspectUrl } from "../worker/routes/live-tools.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const head =
  '<meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1">';
const awsSdk = '<script src="https://3a1b2c.edge.sdk.awswaf.com/3a1b2c/9f8e7d/challenge.js" defer></script>';
const htmlPage = (title, extra = "", body = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}${extra}</head><body><h1>${title}</h1>${body}<p>${words}</p></body></html>`;
const s3Error =
  '<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>AccessDenied</Code><Message>Access Denied</Message><RequestId>8GZ1</RequestId></Error>';
const sgCaptcha = (path) =>
  `<html><head><meta http-equiv="refresh" content="0;/.well-known/sgcaptcha/?r=${encodeURIComponent(path)}"></head><body></body></html>`;
const anubis =
  '<!doctype html><html><head><title>Making sure you&#39;re not a bot!</title><script id="anubis_challenge" type="application/json">{}</script></head><body><h1>Making sure you&#39;re not a bot!</h1><p>Loading...</p></body></html>';

const servers = [];
const serve = async (handler) => {
  const server = http.createServer((request, response) =>
    handler(request, response, new URL(request.url, "http://x").pathname)
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
};
after(() => servers.forEach((server) => server.close()));

const send = (response, status, headers, body) => {
  response.writeHead(status, headers);
  response.end(body);
};

const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async () => {
      let body = "";
      let finalUrl = "";
      return {
        async goto(url) {
          const response = await fetch(url, { headers: { "x-browser": "1" } });
          body = await response.text();
          finalUrl = response.url;
          const rewritten = body.match(/history\.replaceState\(null,"","([^"]+)"\)/)?.[1];
          if (rewritten) finalUrl = new URL(rewritten, finalUrl).href;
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

const audit = async (handler) => {
  const site = await serve(handler);
  const report = await engine.auditUrl(`${site}/`, { maxPages: 3, skipCompetitors: true });
  const findings = report.findings || report.issues || [];
  const titles = findings.map((item) => item.title).join("\n");
  return { report, titles, findings };
};

test("bot markers in page scripts, inline JSON or S3 error XML are not walls", () => {
  assert.ok(!isBotWall({ status: 200, body: `<html><head>${awsSdk}</head><body><div id="root"></div></body></html>` }));
  assert.ok(
    !isBotWall({
      status: 200,
      body: '<html><body><div id="root"></div><script id="__NEXT_DATA__">{"errors":{"403":"Access denied"}}</script></body></html>'
    })
  );
  assert.ok(!isChallenged({ status: 403, headers: { "content-type": "application/xml" }, body: s3Error }));
  assert.ok(!isChallenged({ status: 403, headers: { server: "AmazonS3" }, challengeBody: true }));
  assert.ok(isChallenged({ status: 202, headers: { "sg-captcha": "challenge" } }));
  assert.ok(isBotWall({ status: 200, body: anubis }));
});

test("a site with the AWS WAF script tag still gets its sitemap, soft 404 and slash findings", async () => {
  const { titles } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (path === "/sitemap.xml") return send(response, 200, { "content-type": "text/html" }, htmlPage("Acme", awsSdk));
    return send(
      response,
      200,
      { "content-type": "text/html; charset=utf-8" },
      `<html><head><title>Acme</title>${awsSdk}</head><body><p>Shop ${path}</p><a href="/a">A</a></body></html>`
    );
  });
  assert.match(titles, /Sitemap not found/);
  assert.match(titles, /soft 404/);
  assert.match(titles, /trailing slash/);
  assert.doesNotMatch(titles, /Plain requests can't read this page/);
});

test("S3's 403 for a missing file stays a broken link and a missing sitemap", async () => {
  const { titles, findings } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (path === "/" || path === "/a")
      return send(
        response,
        200,
        { "content-type": "text/html", server: "AmazonS3" },
        htmlPage(`Acme ${path}`, "", '<a href="/a">A</a> <a href="/old-page">Old</a>')
      );
    return send(response, 403, { "content-type": "application/xml", server: "AmazonS3" }, s3Error);
  });
  assert.match(JSON.stringify(findings.filter((item) => /^Broken/.test(item.title))), /old-page/);
  assert.match(titles, /Sitemap not found/);
  assert.doesNotMatch(titles, /bot challenge/i);
});

test("SiteGround's captcha answer is a wall, and an HTML /llms.txt is not a published llms.txt", async () => {
  const { report, titles } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (!request.headers["x-browser"])
      return send(response, 202, { "content-type": "text/html", "sg-captcha": "challenge" }, sgCaptcha(path));
    return send(
      response,
      200,
      { "content-type": "text/html; charset=utf-8" },
      htmlPage(`Acme ${path}`, "", '<a href="/a">A</a>')
    );
  });
  assert.match(titles, /Plain requests can't read this page/);
  assert.doesNotMatch(titles, /Sitemap can't be read|Meta refresh|trailing slash/);
  assert.equal(report.llmsTxt.ok, false);
  assert.equal(report.llmsTxt.html, true);
});

test("a review rating outside its scale is flagged", () => {
  const [problem] = structuredDataProblems([
    JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Saw",
      review: {
        "@type": "Review",
        author: { "@type": "Person", name: "Ann" },
        reviewRating: { "@type": "Rating", ratingValue: 9 }
      }
    })
  ]).filter((item) => item.type === "Review");
  assert.match(problem.invalid.join(" "), /reviewRating ratingValue 9 outside its 1-5 scale \(add bestRating 10\)/);
});

test("the free tools name SiteGround and Anubis walls instead of judging them", async () => {
  const tool = FREE_TOOLS.find((item) => item.slug === "indexability-checker");
  for (const answer of [
    () =>
      new Response(sgCaptcha("/"), {
        status: 202,
        headers: { "content-type": "text/html", "sg-captcha": "challenge" }
      }),
    () => new Response(anubis, { status: 200, headers: { "content-type": "text/html" } })
  ]) {
    const fetcher = async (input) => {
      const url = String(input);
      if (url.startsWith("https://cloudflare-dns.com/"))
        return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      return answer();
    };
    const out = JSON.stringify(
      tool.generate({}, undefined, await inspectUrl({}, "https://shop.example/", "indexability-checker", fetcher))
    );
    assert.match(out, /bot check answered, not the page/);
    assert.doesNotMatch(out, /Not indexable/);
  }
});

const incapsulaChallenge =
  '<html><head><META NAME="robots" CONTENT="noindex,nofollow"><script src="/_Incapsula_Resource?SWJIYLWA=5074a744e2e3d891814e9a2dace20bd4"></script><body></body></html>';
const sucuriChallenge =
  "<html><title>You are being redirected...</title><noscript>Javascript is required.</noscript><script>var sucuri_cloudproxy_js='';location.reload();</script></html>";
const s3WebsiteError =
  "<html><head><title>403 Forbidden</title></head><body><h1>403 Forbidden</h1><ul><li>Code: AccessDenied</li><li>Message: Access Denied</li><li>RequestId: 8GZ1</li></ul></body></html>";

test("Imperva's and Sucuri's empty challenge pages are walls; a site's own 403 page is not", () => {
  assert.ok(isBotWall({ status: 200, body: incapsulaChallenge }));
  assert.ok(isBotWall({ status: 200, body: sucuriChallenge }));
  assert.ok(!isBotWall({ status: 200, body: `<html><head>${awsSdk}</head><body><div id="root"></div></body></html>` }));
  assert.ok(!isChallenged({ status: 403, headers: {}, body: s3WebsiteError }));
  assert.ok(
    !isChallenged({
      status: 403,
      headers: {},
      body: `<html><head>${awsSdk}</head><body><h1>Members only</h1><p>Sign in to see this page.</p></body></html>`
    })
  );
});

test("rawHtmlUnavailable names the wall's vendor", () => {
  assert.equal(
    rawHtmlUnavailable({ status: 200, body: incapsulaChallenge }, { wordCount: 0 }, { status: 200, title: "Acme" }),
    "the plain request got an Imperva bot check instead of the page"
  );
});

test("percent and written-scale ratings are accepted, and a written scale is still checked", () => {
  const invalid = (ratingValue) =>
    structuredDataProblems([
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Review",
        itemReviewed: { "@type": "Product", name: "Saw" },
        author: { "@type": "Person", name: "Ann" },
        reviewRating: { "@type": "Rating", ratingValue }
      })
    ]).flatMap((item) => item.invalid || []);
  assert.deepEqual(invalid("60%"), []);
  assert.deepEqual(invalid("6 / 10"), []);
  assert.deepEqual(invalid("12 / 10"), ["reviewRating ratingValue 12 / 10 outside its own scale"]);
});

test("a Markdown llms.txt served as text/html counts, and a custom crawl user agent gets its own fix", async () => {
  const { report, findings } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (path === "/llms.txt") return send(response, 200, { "content-type": "text/html" }, "# Acme\n\n> Hand tools.\n");
    if (!request.headers["x-browser"]) return send(response, 200, { "content-type": "text/html" }, incapsulaChallenge);
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.equal(report.llmsTxt.ok, true);
  assert.match(JSON.stringify(findings), /an Imperva bot check/);
  const site = await serve((request, response, path) => {
    if (!request.headers["x-browser"]) return send(response, 200, { "content-type": "text/html" }, incapsulaChallenge);
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  const custom = await engine.auditUrl(`${site}/`, {
    maxPages: 1,
    skipCompetitors: true,
    crawlSettings: { userAgent: "googlebot-desktop" }
  });
  const walled = (custom.findings || []).find((item) => /^Plain requests can't read this page/.test(item.title));
  assert.match(walled.fix, /send audits as Googlebot desktop/);
});

const cfBeacon =
  '<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon=\'{"token":"0"}\'></script>';

test("AWS WAF's 202 challenge and 403 challenges are named in Plain requests can't read this page", () => {
  const rendered = { status: 200, title: "Acme" };
  assert.equal(
    rawHtmlUnavailable(
      {
        status: 202,
        headers: { "x-amzn-waf-action": "challenge" },
        body: "<html><body><noscript>Enable JavaScript</noscript></body></html>"
      },
      { wordCount: 2 },
      rendered
    ),
    "the plain request got an AWS WAF bot check (HTTP 202) instead of the page"
  );
  assert.equal(
    rawHtmlUnavailable(
      { status: 403, headers: { "cf-mitigated": "challenge" }, body: "<title>Just a moment...</title>" },
      { wordCount: 0 },
      rendered
    ),
    "the plain request got a Cloudflare bot check (HTTP 403) instead of the page"
  );
});

test("a Cloudflare analytics beacon doesn't make every wall a Cloudflare one", () => {
  for (const [body, headers, vendor] of [
    [anubis.replace("</head>", `${cfBeacon}</head>`), {}, "Anubis"],
    [sucuriChallenge.replace("</html>", `${cfBeacon}</html>`), {}, "Sucuri"],
    [sgCaptcha("/").replace("</head>", `${cfBeacon}</head>`), { "sg-captcha": "challenge" }, "SiteGround"]
  ])
    assert.match(
      rawHtmlUnavailable({ status: 200, headers, body }, { wordCount: 0 }, { status: 200, title: "Acme" }) ||
        rawHtmlUnavailable({ status: 202, headers, body }, { wordCount: 0 }, { status: 200, title: "Acme" }),
      new RegExp(`an? ${vendor} bot check`)
    );
});

test("a wall shown only to AI crawlers counts as turning them away", () => {
  const baseline = { status: 200 };
  assert.ok(firewallBlocked(baseline, { status: 200, headers: {}, body: sucuriChallenge }));
  assert.ok(firewallBlocked(baseline, { status: 202, headers: { "sg-captcha": "challenge" }, body: sgCaptcha("/") }));
  assert.ok(!firewallBlocked(baseline, { status: 200, headers: {}, body: htmlPage("Acme", awsSdk) }));
});

test("an HTML catch-all at /llms.txt that opens with a comment is still HTML", async () => {
  const { report } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    return send(
      response,
      200,
      { "content-type": "text/html; charset=utf-8" },
      `<!-- Built ${path} -->\n${htmlPage(`Acme ${path}`).replace("<!doctype html>", "")}`
    );
  });
  assert.equal(report.llmsTxt.ok, false);
  assert.equal(report.llmsTxt.html, true);
});

test("the review-skew check reads percent, fraction and comma ratings on a 5-star scale", () => {
  const facts = complianceFacts(
    `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Saw",
      aggregateRating: { "@type": "AggregateRating", ratingValue: "4,5", reviewCount: 3 },
      review: [
        { "@type": "Review", reviewRating: { "@type": "Rating", ratingValue: "9/10" } },
        { "@type": "Review", reviewRating: { "@type": "Rating", ratingValue: "40%" } },
        { "@type": "Review", reviewRating: { "@type": "Rating", ratingValue: "5/5 stars" } }
      ]
    })}</script>`
  );
  assert.equal(facts.aggregate.value, 4.5);
  assert.deepEqual(facts.reviewRatings, [4.5, 2]);
});

test("a wall every plain request gets is not reported as turning AI crawlers away", async () => {
  const { report, titles } = await audit((request, response, path) => {
    if (!request.headers["x-browser"]) return send(response, 200, { "content-type": "text/html" }, sucuriChallenge);
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.match(JSON.stringify(report.findings || report.issues || []), /a Sucuri bot check/);
  assert.doesNotMatch(titles, /firewall turns AI crawlers away/);
});

test("a Markdown llms.txt that opens with a tag still counts", async () => {
  const { report } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (path === "/llms.txt")
      return send(
        response,
        200,
        { "content-type": "text/plain" },
        '<meta name="robots" content="noindex">\n# Acme\n\n> Hand tools.\n\n<body> tags are fine inside prose.\n'
      );
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.equal(report.llmsTxt.ok, true);
  assert.notEqual(report.llmsTxt.html, true);
});

const cfChallenge =
  '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><div id="cf-chl-widget"></div><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>';
const cfBlock =
  "<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head><body><h1>Sorry, you have been blocked</h1><p>You are unable to access this site.</p></body></html>";
const aiAgent = (request) =>
  /OAI-SearchBot|ChatGPT-User|PerplexityBot|Claude-SearchBot/.test(request.headers["user-agent"] || "");

test("a harder wall for AI crawlers than the one plain requests get is still reported", async () => {
  const { titles } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (aiAgent(request)) return send(response, 403, { "content-type": "text/html" }, cfBlock);
    if (!request.headers["x-browser"])
      return send(response, 403, { "content-type": "text/html", "cf-mitigated": "challenge" }, cfChallenge);
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.match(titles, /firewall turns AI crawlers away/);
  const same = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (!request.headers["x-browser"])
      return send(response, 403, { "content-type": "text/html", "cf-mitigated": "challenge" }, cfChallenge);
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.doesNotMatch(same.titles, /firewall turns AI crawlers away/);
});

test("pay-per-crawl 402s and dropped connections for AI crawlers count as turned away", async () => {
  const { titles, findings } = await audit((request, response, path) => {
    if (aiAgent(request)) return send(response, 402, { "content-type": "text/plain" }, "Payment required");
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.match(titles, /firewall turns AI crawlers away/);
  assert.match(JSON.stringify(findings), /OAI-SearchBot got 402/);
  assert.ok(firewallBlocked({ status: 200 }, { status: null, error: "socket hang up" }));
  assert.ok(!firewallBlocked({ status: 200 }, { status: null }));
});

test("HTML stubs served as text/html at /llms.txt are not a published llms.txt", async () => {
  for (const stub of [
    '<meta http-equiv="refresh" content="0;url=/">',
    '<script>location.replace("/")</script>',
    "<head><title>Acme</title></head>",
    '<div id="root"></div><script type="module" src="/a.js"></script>'
  ]) {
    const { report } = await audit((request, response, path) => {
      if (path === "/llms.txt") return send(response, 200, { "content-type": "text/html; charset=utf-8" }, stub);
      return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
    });
    assert.equal(report.llmsTxt.ok, false, stub);
  }
});

test("a link that redirects into a robots.txt-blocked path is not audited and is reported", async () => {
  const { report } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /members/\n");
    if (path === "/pricing") return send(response, 301, { location: "/members/pricing" }, "");
    return send(
      response,
      200,
      { "content-type": "text/html; charset=utf-8" },
      htmlPage(`Acme ${path}`, "", '<a href="/pricing">Pricing</a>')
    );
  });
  assert.ok(!report.pages.some((page) => /members/.test(page.url)));
  assert.match(JSON.stringify(report.warnings), /redirects to a page robots\.txt disallows/);
});

test("slow AI probes and failed plain requests are not reported as dropped connections", () => {
  assert.ok(!firewallBlocked({ status: 200 }, { status: null, error: "The operation was aborted due to timeout" }));
  assert.ok(!firewallBlocked({ status: 200, plainFailed: true }, { status: null, error: "socket hang up" }));
  assert.ok(
    firewallBlocked(
      { status: 200, url: "https://www.shop.example/" },
      { status: 200, url: "https://elsewhere.example/" }
    )
  );
  assert.ok(
    !firewallBlocked({ status: 200, url: "https://www.shop.example/" }, { status: 200, url: "https://shop.example/" })
  );
});

test("a 402 proof names pay per crawl and the price, and the fix says how to allow AI search", async () => {
  const { findings } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (aiAgent(request)) return send(response, 402, { "content-type": "text/plain", "crawler-price": "USD 0.01" }, "");
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  const finding = findings.find((item) => /firewall turns AI crawlers away/.test(item.title));
  assert.match(finding.proof || finding.evidence || "", /402, a pay-per-crawl charge of USD 0\.01/);
  assert.match(finding.fix || "", /pay-per-crawl settings/);
});

test("a home page that redirects into a robots.txt-blocked path gets the robots finding", async () => {
  const { report } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /members/\n");
    if (path === "/") return send(response, 301, { location: "/members/home" }, "");
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.ok(report.crawlerAccess?.blockedSearch?.length);
});

test("a home page that moves to another host is judged by that host's robots.txt", async () => {
  const run = async (oldRules, newRules) => {
    const target = await serve((request, response, path) => {
      if (path === "/robots.txt") return send(response, 200, { "content-type": "text/plain" }, newRules);
      return send(
        response,
        200,
        { "content-type": "text/html; charset=utf-8" },
        htmlPage(`Acme ${path}`, "", '<a href="/a">A</a>')
      );
    });
    return audit((request, response, path) => {
      if (path === "/robots.txt") return send(response, 200, { "content-type": "text/plain" }, oldRules);
      return send(response, 301, { location: `${target}${path}` }, "");
    });
  };
  const blockedOld = await run("User-agent: *\nDisallow: /\n", "User-agent: *\nAllow: /\n");
  assert.doesNotMatch(blockedOld.titles, /Robots\.txt blocks search engines/);
  const blockedNew = await run("User-agent: *\nAllow: /\n", "User-agent: *\nDisallow: /\n");
  assert.match(blockedNew.titles, /Robots\.txt blocks search engines/);
});

test("a redirect into a robots.txt-blocked path is not rendered, and a blocked home gets the robots finding", async () => {
  const hits = [];
  const { titles } = await audit((request, response, path) => {
    if (path === "/members/pricing") hits.push(request.headers["x-browser"] ? "browser" : "plain");
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /members/\n");
    if (path === "/") return send(response, 301, { location: "/members/home" }, "");
    if (path === "/members/home")
      return send(
        response,
        200,
        { "content-type": "text/html; charset=utf-8" },
        htmlPage("Acme", "", '<a href="/pricing">P</a>')
      );
    if (path === "/pricing") return send(response, 301, { location: "/members/pricing" }, "");
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.match(titles, /Robots\.txt blocks search engines/);
  assert.ok(!hits.includes("browser"), JSON.stringify(hits));
});

test("AI probes that follow a home page's normal cross-host redirect are not reported when our plain request failed", async () => {
  const target = await serve((request, response, path) => {
    if (!request.headers["x-browser"] && !aiAgent(request) && path === "/") return request.socket.destroy();
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  const { titles } = await audit((request, response, path) =>
    send(response, 301, { location: `${target.replace("127.0.0.1", "localhost")}${path}` }, "")
  );
  assert.doesNotMatch(titles, /firewall turns AI crawlers away/);
});

test("a link that only gains a trailing slash on its way into a blocked folder doesn't break the audit", async () => {
  const hits = [];
  const { report } = await audit((request, response, path) => {
    if (path.startsWith("/account") && request.headers["x-browser"]) hits.push(path);
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /account/\n");
    if (path === "/account") return send(response, 301, { location: "/account/" }, "");
    return send(
      response,
      200,
      { "content-type": "text/html; charset=utf-8" },
      htmlPage(`Acme ${path}`, "", '<a href="/account">Account</a> <a href="/a">A</a>')
    );
  });
  assert.ok(!report.pages.some((page) => /\/account/.test(page.url)));
  assert.match(JSON.stringify(report), /Some links redirect to pages robots\.txt blocks/);
  assert.ok(!hits.includes("/account/"), JSON.stringify(hits));
});

test("a consent bounce through another host keeps the site's own robots.txt", async () => {
  let site = "";
  const consent = await serve((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /\n");
    return send(response, 302, { location: `${site}/?c=1` }, "");
  });
  const consentHost = consent.replace("127.0.0.1", "localhost");
  const { report, titles } = await audit((request, response, path) => {
    if (!site) site = `http://${request.headers.host}`;
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /b\n");
    if (path === "/" && !request.url.includes("c=1")) return send(response, 302, { location: `${consentHost}/` }, "");
    return send(
      response,
      200,
      { "content-type": "text/html; charset=utf-8" },
      htmlPage(`Acme ${path}`, "", '<a href="/a">A</a> <a href="/b">B</a>')
    );
  });
  assert.doesNotMatch(titles, /Robots\.txt blocks search engines/);
  assert.ok(!report.pages.some((page) => /\/b$/.test(page.url)));
});

test("a home page that only rewrites its address in the browser is judged by the address it was fetched at", async () => {
  const { titles } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /*?\n");
    return send(
      response,
      200,
      { "content-type": "text/html; charset=utf-8" },
      htmlPage(`Acme ${path}`, path === "/" ? '<script>history.replaceState(null,"","/?lang=en")</script>' : "")
    );
  });
  assert.doesNotMatch(titles, /Robots\.txt blocks search engines/);
});

test("a home page that moves host and answers slowly is still judged by the new host's robots.txt", async () => {
  const target = await serve(async (request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (path === "/" && !request.headers["x-browser"]) await new Promise((resolve) => setTimeout(resolve, 6_000));
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  const { titles } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /\n");
    return send(response, 301, { location: `${target.replace("127.0.0.1", "localhost")}${path}` }, "");
  });
  assert.doesNotMatch(titles, /Robots\.txt blocks search engines/);
});

test("a slow bot check on another host never becomes the site whose robots.txt is read", async () => {
  const wall = await serve(async (request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /\n");
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    return send(
      response,
      403,
      { "content-type": "text/html", server: "cloudflare", "cf-mitigated": "challenge" },
      '<!doctype html><html><head><title>Just a moment...</title></head><body><div id="challenge-error-text">Enable JavaScript and cookies to continue</div></body></html>'
    );
  });
  const { titles } = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (path === "/" && !request.headers["x-browser"])
      return send(response, 302, { location: `${wall.replace("127.0.0.1", "localhost")}/challenge` }, "");
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  assert.doesNotMatch(titles, /Robots\.txt blocks search engines/);
});

test("a slow first redirect or slow middle hop still leads to the final host's robots.txt", async () => {
  const target = await serve(async (request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    return send(response, 200, { "content-type": "text/html; charset=utf-8" }, htmlPage(`Acme ${path}`));
  });
  const middle = await serve(async (request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /\n");
    if (path === "/" && !request.headers["x-browser"]) await new Promise((resolve) => setTimeout(resolve, 6_000));
    return send(response, 301, { location: `${target}${path}` }, "");
  });
  const viaMiddle = await audit((request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    return send(response, 301, { location: `${middle.replace("127.0.0.1", "localhost")}${path}` }, "");
  });
  assert.doesNotMatch(viaMiddle.titles, /Robots\.txt blocks search engines/);
  const slowFirst = await audit(async (request, response, path) => {
    if (path === "/robots.txt")
      return send(response, 200, { "content-type": "text/plain" }, "User-agent: *\nDisallow: /\n");
    if (path === "/" && !request.headers["x-browser"]) await new Promise((resolve) => setTimeout(resolve, 6_000));
    return send(response, 301, { location: `${target.replace("127.0.0.1", "localhost")}${path}` }, "");
  });
  assert.doesNotMatch(slowFirst.titles, /Robots\.txt blocks search engines/);
});
