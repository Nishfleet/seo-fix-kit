import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts, isBotWall, isChallenged } from "../shared/audit-engine.js";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { inspectUrl } from "../worker/routes/live-tools.js";
import { renderOutput } from "../shared/free-tools/render.js";
import { readFile } from "node:fs/promises";

const words = "Plain words about hand tools and how to use them in a small workshop. ".repeat(30);
const head =
  '<meta name="description" content="Hand tools for small workshops, tested and explained."><meta name="viewport" content="width=device-width, initial-scale=1">';
const jsd = '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>';
const htmlPage = (title, extra = "", body = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}${extra}</head><body><h1>${title}</h1>${body}<p>${words}</p>${jsd}</body></html>`;

const servers = [];
const serve = async (handler, host = "127.0.0.1") => {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, host, resolve));
  servers.push(server);
  return `http://${host}:${server.address().port}`;
};

let site;
let other;
before(async () => {
  other = await serve((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (path === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("User-agent: *\nDisallow: /de\n");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(htmlPage("Acme Deutsch", `<link rel="alternate" hreflang="en" href="${site}/">`));
  }, "localhost");
  site = await serve((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (path === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("User-agent: *\nAllow: /\n");
      return;
    }
    if (path === "/members") {
      response.writeHead(403, {
        "content-type": "text/html",
        "set-cookie": "visid_incap_1=abc; path=/",
        "x-iinfo": "1"
      });
      response.end("<html><body><h1>Forbidden</h1></body></html>");
      return;
    }
    if (path === "/blocked") {
      response.writeHead(403, { "content-type": "text/html", server: "cloudflare" });
      response.end(
        "<html><title>Attention Required! | Cloudflare</title><body>Sorry, you have been blocked</body></html>"
      );
      return;
    }
    if (path === "/") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(
        htmlPage(
          "Acme Tools home",
          `<link rel="alternate" hreflang="en" href="${site}/"><link rel="alternate" hreflang="de" href="${other}/de">`,
          '<a href="/members">Members</a> <a href="/blocked">Blocked</a>'
        )
      );
      return;
    }
    response.writeHead(404, { "content-type": "text/html" });
    response.end(`<html><body>Not here${jsd}</body></html>`);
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

test("Cloudflare's JavaScript detection snippet and vendor cookies alone are not a wall", () => {
  assert.ok(!isBotWall({ status: 200, body: `<html><body>Short ${jsd}</body></html>` }));
  assert.ok(
    isBotWall({ status: 200, body: '<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script>' })
  );
  assert.ok(!isChallenged({ status: 403, headers: { "x-iinfo": "1", "set-cookie": "visid_incap_1=a" } }));
  assert.ok(isChallenged({ status: 403, headers: { "x-iinfo": "1" }, challengeBody: true }));
});

test("a real audit keeps origin 403s and soft 404s, reads block pages, and checks off-host robots.txt", async () => {
  const report = await engine.auditUrl(`${site}/`, { maxPages: 3, skipCompetitors: true });
  const findings = report.findings || report.issues || [];
  const titled = (title) =>
    findings.filter((item) => item.title === title || String(item.title).startsWith(`${title} on `));
  const broken = JSON.stringify([
    ...titled("Broken internal links"),
    ...titled("Broken link repeated across the site")
  ]);
  assert.match(broken, /\/members/);
  assert.doesNotMatch(broken, /\/blocked/);
  assert.equal(titled("Sitemap not found").length, 1);
  assert.match(
    JSON.stringify(titled("Hreflang points to pages that cannot be indexed")),
    /\/de \(Blocked for Googlebot by robots.txt\)/
  );
});

test("the free tools say a bot check answered instead of judging the page", async () => {
  const fetcher = async (input) => {
    const url = String(input);
    if (url.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
    return new Response("<html><title>Just a moment...</title><body></body></html>", {
      status: 403,
      headers: { "content-type": "text/html", "cf-mitigated": "challenge" }
    });
  };
  const tool = FREE_TOOLS.find((item) => item.slug === "indexability-checker");
  const out = tool.generate(
    {},
    undefined,
    await inspectUrl({}, "https://shop.example/", "indexability-checker", fetcher)
  );
  assert.match(JSON.stringify(out), /bot check answered, not the page/);
  assert.doesNotMatch(JSON.stringify(out), /Not indexable/);
  assert.match(
    renderOutput(out),
    /<a href="\/bot#cloudflare">Cloudflare&#39;s bot check answered, not the page\. Let us through<\/a>/
  );
});

test("the free AI crawler checker asks as four AI search bots and names the firewall that turns them away", async () => {
  const asked = [];
  const page = `<html><head><title>Shop</title></head><body><main>${"word ".repeat(200)}</main></body></html>`;
  const fetcher = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /", { status: 200 });
    const agent = new Headers(init.headers).get("user-agent") || "";
    asked.push(agent);
    if (/PerplexityBot|Claude-SearchBot/.test(agent))
      return new Response("<html><title>Just a moment...</title><body></body></html>", {
        status: 403,
        headers: { "content-type": "text/html", "cf-mitigated": "challenge" }
      });
    return new Response(page, { status: 200, headers: { "content-type": "text/html" } });
  };
  const tool = FREE_TOOLS.find((item) => item.slug === "ai-crawler-checker");
  const out = tool.generate(
    {},
    undefined,
    await inspectUrl({}, "https://shop.example/", "ai-crawler-checker", fetcher)
  );
  assert.equal(asked.length, 5, "one plain request and one per AI search bot");
  const text = JSON.stringify(out);
  assert.match(text, /PerplexityBot \(Cloudflare\), Claude-SearchBot \(Cloudflare\)/);
  assert.match(text, /A firewall turns away 2 AI search crawlers/);
  assert.match(text, /OAI-SearchBot \(ChatGPT search\)","value":"Allowed\. Firewall: let in/);
  assert.match(text, /PerplexityBot \(Perplexity search\)","value":"Allowed\. Firewall: blocked \(Cloudflare\)/);
  assert.equal(out.preview.ok, false);

  asked.length = 0;
  const walledEverywhere = async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://cloudflare-dns.com/") || url.endsWith("/robots.txt")) return fetcher(input, init);
    asked.push(url);
    return new Response("<html><title>Just a moment...</title><body></body></html>", {
      status: 403,
      headers: { "content-type": "text/html", "cf-mitigated": "challenge" }
    });
  };
  const walled = tool.generate(
    {},
    undefined,
    await inspectUrl({}, "https://shop.example/", "ai-crawler-checker", walledEverywhere)
  );
  assert.equal(asked.length, 5, "the AI bots are asked too, to spot a stricter AI-only block");
  assert.doesNotMatch(JSON.stringify(walled), /AI search crawler|different block/);
  assert.match(renderOutput(walled), /href="\/bot#cloudflare"/);
});

test("a walled site whose bot check varies between requests is not reported as blocking AI bots harder", async () => {
  const challenge = { status: 403, title: "Just a moment...", mitigated: "challenge" };
  const block = { status: 403, title: "Attention Required! | Cloudflare", mitigated: "block" };
  const run = async (secondBrowserAnswer) => {
    let browserAsks = 0;
    const fetcher = async (input, init = {}) => {
      const url = String(input);
      if (url.startsWith("https://cloudflare-dns.com/"))
        return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /", { status: 200 });
      const agent = new Headers(init.headers).get("user-agent") || "";
      const wall = /SEOFixKitTools/.test(agent) ? (browserAsks++ ? secondBrowserAnswer : challenge) : block;
      return new Response(`<html><title>${wall.title}</title><body></body></html>`, {
        status: wall.status,
        headers: { "content-type": "text/html", "cf-mitigated": wall.mitigated }
      });
    };
    const data = await inspectUrl({}, "https://shop.example/", "ai-crawler-checker", fetcher);
    return { data, browserAsks };
  };
  const varied = await run(block);
  assert.equal(varied.browserAsks, 2, "one more browser request before calling the AI block stricter");
  assert.doesNotMatch(JSON.stringify(varied.data), /different block|turns away/);
  assert.ok(Object.values(varied.data.aiFirewall).every((line) => /the same bot check as browsers/.test(line)));
  const steady = await run(challenge);
  assert.match(JSON.stringify(steady.data), /AI crawlers get a different block/);
});

test("our user agents link to a /bot page that lists them with a Cloudflare skip rule", async () => {
  const { app } = await import("../worker/index.js");
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), {}, ctx);
  const bot = await get("/bot");
  assert.equal(bot.status, 301);
  assert.equal(new URL(bot.headers.get("location"), "https://seofixkit.com").pathname, "/docs/crawler");
  const page = await (await get("/docs/crawler")).text();
  for (const token of ["SEOFixKit", "SEOFixKitTools", "SEOFixKitBot", "SEOFixKitVerifier", "SEOFixKitUptime"])
    assert.ok(page.includes(`<code>${token}</code>`), token);
  assert.ok(page.includes("(http.user_agent contains &quot;SEOFixKit&quot;)"));
  const ownAgents = [
    "shared/audit/fetchers.js",
    "shared/audit/performance.js",
    "worker/lib/uptime.js",
    "worker/lib/expiry.js",
    "worker/lib/key-page-watch.js",
    "worker/routes/agency-leads.js",
    "worker/routes/content-score.js",
    "worker/routes/site-migration.js"
  ];
  const files = [...ownAgents, "shared/link-check.js", "worker/routes/live-tools.js"];
  const sources = await Promise.all(files.map((file) => readFile(new URL(`../${file}`, import.meta.url), "utf8")));
  const linksIn = (text) => [...text.matchAll(/SEOFixKit[\w-]*\/[\w.${}]+[^"`]*?\(\+([^;) ]+)/g)].map((m) => m[1]);
  assert.deepEqual(
    ownAgents.filter((file) => !linksIn(sources[files.indexOf(file)]).length),
    [],
    "every file that writes its own crawler user agent names the /bot page in it"
  );
  const links = sources.flatMap(linksIn);
  assert.deepEqual([...new Set(links)], ["https://seofixkit.com/bot"]);
});
