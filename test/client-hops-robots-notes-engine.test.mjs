import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { headerNoindex, robotsTxtBlocks } from "../extension/checks.js";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { hasNoindex, robotsSetting } from "../shared/robots-directives.js";
import { describeSchemaProblem, robotsMetaNotes, structuredDataProblems } from "../shared/site-audit-rules.js";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const head =
  '<meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1">';
const htmlPage = (title, extra = "", body = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}${extra}</head><body><h1>${title}</h1>${body}<p>${words}</p></body></html>`;
const jsTo = (target) => `<script>location.replace("${target}")</script>`;

let server;
let origin;
let foreign;
let foreignOrigin;
const routes = {
  "/": () =>
    htmlPage(
      "Acme Tools home",
      "",
      ["p?id=2", "q1", "slash", "p?id=1", "moved", "story", "guarded", "en"]
        .map((path) => `<a href="/${path}">${path}</a>`)
        .join(" ")
    ),
  "/q1": (query) => (query ? htmlPage("Acme new view") : htmlPage("Acme old view", jsTo("/q1?view=new"))),
  "/slash": () => htmlPage("Acme slash old", jsTo("/slash/")),
  "/slash/": () => htmlPage("Acme slash new"),
  "/p": (query) => (query === "?id=1" ? htmlPage("Acme product one", jsTo("/p?id=2")) : htmlPage("Acme product two")),
  "/landing": () => htmlPage("Acme landing", jsTo("/final")),
  "/final": () => htmlPage("Acme final"),
  "/en": () =>
    htmlPage(
      "Acme English",
      `<link rel="alternate" hreflang="en" href="${origin}/en"><link rel="alternate" hreflang="fr" href="${foreignOrigin}/fr">`
    ),
  "/story": () =>
    htmlPage(
      "Acme story",
      `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Article",
        headline: "Story",
        author: { "@type": "Person", name: "Ann" },
        datePublished: "December 5th, 2026"
      })}</script>`
    )
};

before(async () => {
  server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://x");
    if (url.pathname === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("User-agent: *\nAllow: /\n");
      return;
    }
    if (url.pathname === "/guarded") {
      response.writeHead(403, { "content-type": "text/html", "cf-mitigated": "challenge" });
      response.end("<html><title>Just a moment...</title></html>");
      return;
    }
    if (url.pathname === "/moved") {
      response.writeHead(301, { location: "/landing" });
      response.end();
      return;
    }
    const route = routes[url.pathname];
    if (!route) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(route(url.search));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  foreign = http.createServer((request, response) => {
    if (request.url === "/fr") {
      response.writeHead(301, { location: "/fr-fr" });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(
      htmlPage(
        "Acme en français",
        `<link rel="alternate" hreflang="fr" href="${foreignOrigin}/fr-fr"><link rel="alternate" hreflang="en" href="${origin}/en">`
      )
    );
  });
  await new Promise((resolve) => foreign.listen(0, "localhost", resolve));
  foreignOrigin = `http://localhost:${foreign.address().port}`;
});

after(() => {
  server?.close();
  foreign?.close();
});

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
          const target = body.match(/location\.replace\("([^"]+)"\)/)?.[1];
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

test("the extension reads header noindex and robots.txt blocks for Googlebot", () => {
  assert.equal(headerNoindex("noindex"), true);
  assert.equal(headerNoindex("otherbot: noindex"), false);
  assert.equal(headerNoindex("googlebot: none"), true);
  assert.equal(headerNoindex("max-snippet: 0, nofollow"), false);
  const txt = "User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nDisallow: /private/\nAllow: /private/open$\n";
  assert.equal(robotsTxtBlocks(txt, "https://a.example/shop"), null);
  assert.equal(robotsTxtBlocks(txt, "https://a.example/private/x"), "/private/");
  assert.equal(robotsTxtBlocks(txt, "https://a.example/private/open"), null);
  assert.equal(robotsTxtBlocks("User-agent: *\nDisallow: /*.pdf$", "https://a.example/a.pdf"), "/*.pdf$");
  assert.equal(robotsTxtBlocks(null, "https://a.example/"), null);
});

test("separate header lines, comma dates and Bing AI settings parse correctly", () => {
  assert.equal(hasNoindex("bingbot: noarchive\nnoindex"), true);
  assert.equal(hasNoindex("bingbot: noarchive, noindex"), false);
  assert.equal(hasNoindex("ai-grounding: disallow, noindex"), true);
  assert.equal(
    robotsSetting("unavailable_after: Wed, 21 Sep 2022 15:00:00 PST, noindex", "unavailable_after"),
    "Wed, 21 Sep 2022 15:00:00 PST"
  );
});

test("robots notes respect crawler prefixes and read comma dates", () => {
  const titles = (input) => robotsMetaNotes({ now: Date.UTC(2026, 0, 1), ...input }).map((note) => note.title);
  assert.ok(!titles({ header: "otherbot: noarchive, nocache" }).some((title) => /Copilot/.test(title)));
  assert.ok(titles({ header: "bingbot: noarchive" }).some((title) => /Copilot/.test(title)));
  assert.ok(!titles({ header: "otherbot: noimageindex" }).some((title) => /noimageindex/.test(title)));
  assert.ok(
    titles({ robots: "unavailable_after: Wed, 21 Sep 2022 15:00:00 PST" }).includes(
      "The page's unavailable_after date has passed"
    )
  );
});

test("schema problems describe invalid values as well as missing ones", () => {
  const [problem] = structuredDataProblems([
    JSON.stringify({ "@type": "Product", name: "Saw", offers: { "@type": "Offer", price: "$5", priceCurrency: "USD" } })
  ]);
  const text = describeSchemaProblem(problem);
  assert.match(text, /^Offer has price "\$5"/);
  assert.doesNotMatch(text, /missing\s+\(|missing $/);
});

test("a real audit records query-only, trailing-slash and post-301 client hops, and trusts malformed dates as present", async () => {
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 12, skipCompetitors: true });
  const findings = report.findings || report.issues || [];
  const titled = (title) =>
    findings.filter((item) => item.title === title || String(item.title).startsWith(`${title} on `));
  const [hops] = titled("Pages redirect in the browser instead of on the server");
  assert.ok(hops, "client redirect finding");
  for (const fragment of [
    `${origin}/q1 → ${origin}/q1?view=new`,
    `${origin}/slash → ${origin}/slash/`,
    `${origin}/p?id=1 → ${origin}/p?id=2`,
    `${origin}/landing → ${origin}/final`
  ])
    assert.ok(hops.evidence.includes(fragment), fragment);
  assert.equal(titled("Title changed by JavaScript").length, 0);
  assert.doesNotMatch(JSON.stringify(findings), /no datePublished or dateModified/);
  assert.equal(titled("A bot challenge stopped some of our link checks").length, 1);
  assert.doesNotMatch(JSON.stringify(titled("Broken internal links")), /guarded/);
  assert.doesNotMatch(JSON.stringify(titled("Hreflang annotations are missing return links")), /\/fr /);
  assert.match(JSON.stringify(titled("Hreflang points to pages that cannot be indexed")), /\/fr \(Redirects to/);
});
