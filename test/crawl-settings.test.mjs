import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import {
  CRAWL_USER_AGENTS,
  crawlScope,
  parseCrawlSettings,
  patternMatcher,
  profiledFetch
} from "../shared/crawl-settings.js";

const PATHS = ["/", "/blog/a", "/blog/b", "/tag/x", "/tag/y", "/shop?sort=price", "/shop?sort=name", "/about"];
let server;
let origin;
const seen = [];

function html(path) {
  const links = PATHS.map((other) => `<a href="${other}">${other}</a>`).join(" ");
  return `<!doctype html><html lang="en"><head><title>Crawl settings test page ${path}</title>
<meta name="description" content="A page on a small site used to test include, exclude and URL list crawls."></head>
<body><h1>${path}</h1><p>${"Plain words about this page. ".repeat(40)}</p>${links}</body></html>`;
}

before(async () => {
  server = http.createServer((request, response) => {
    seen.push({ url: request.url, agent: request.headers["user-agent"], auth: request.headers.authorization || "" });
    if (request.headers.authorization !== `Basic ${btoa("stage:secret")}`) {
      response.writeHead(401, { "www-authenticate": 'Basic realm="staging"', "content-type": "text/plain" });
      response.end("login");
      return;
    }
    const url = new URL(request.url, "http://x");
    const known = [...PATHS, "/shop"].find((path) => path === url.pathname + url.search || path === url.pathname);
    if (!known) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html(known));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

function fakeBrowser(profile) {
  return {
    async newPage() {
      let body = "";
      let finalUrl = "";
      return {
        async goto(url) {
          const headers = { "user-agent": profile?.userAgent || "fake" };
          if (profile?.auth && new URL(url).origin === profile.auth.origin)
            headers.authorization = `Basic ${btoa(`${profile.auth.username}:${profile.auth.password}`)}`;
          const response = await fetch(url, { headers });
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
    async close() {}
  };
}

let lastProfile = null;
const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async (profile) => {
      lastProfile = profile || lastProfile;
      return fakeBrowser(lastProfile).newPage();
    },
    close: async () => {}
  }),
  pagespeedDisabled: true,
  allowLocalAudits: true,
  clock: { now: () => Date.UTC(2026, 0, 1), sleep: async () => {} }
});

const auth = () => ({ username: "stage", password: "secret", origin });
const crawledPaths = (report) =>
  report.pages.map((page) => new URL(page.url).pathname + new URL(page.url).search).sort();

test("include, exclude and parameter settings decide which pages a real crawl visits", async () => {
  const { settings } = parseCrawlSettings(
    { exclude: "/tag/*", stripParams: "all", userAgent: "googlebot-smartphone" },
    `${origin}/`
  );
  seen.length = 0;
  const report = await engine.auditUrl(`${origin}/`, {
    maxPages: 20,
    skipSiteProbes: true,
    skipCompetitors: true,
    crawlSettings: settings,
    crawlAuth: auth()
  });
  const paths = crawledPaths(report);
  assert.ok(paths.includes("/blog/a") && paths.includes("/about") && paths.includes("/shop"));
  assert.ok(!paths.some((path) => path.startsWith("/tag/")), paths.join());
  assert.ok(!paths.some((path) => path.includes("?")), paths.join());
  assert.ok(report.crawlSettings.summary.some((line) => /Googlebot smartphone/.test(line)));
  const pageRequests = seen.filter((request) => request.url.startsWith("/blog/"));
  assert.ok(pageRequests.length > 0);
  for (const request of pageRequests) {
    assert.equal(request.agent, CRAWL_USER_AGENTS["googlebot-smartphone"].value);
    assert.equal(request.auth, `Basic ${btoa("stage:secret")}`);
  }
});

test("a URL list audits exactly those pages unless asked to follow links", async () => {
  const { settings } = parseCrawlSettings({ urlList: [`${origin}/about`, `${origin}/blog/b`] }, `${origin}/`);
  const report = await engine.auditUrl(`${origin}/`, {
    maxPages: 20,
    skipSiteProbes: true,
    skipCompetitors: true,
    crawlSettings: settings,
    crawlAuth: auth()
  });
  assert.deepEqual(crawledPaths(report), ["/", "/about", "/blog/b"]);
});

test("crawl settings input is validated and scope rules hold for random paths", () => {
  assert.equal(parseCrawlSettings({ urlList: "https://other.example/x" }, "https://site.example/").ok, false);
  assert.equal(parseCrawlSettings({ username: "a:b", password: "x" }, "https://site.example/").ok, false);
  assert.equal(parseCrawlSettings({ exclude: Array(21).fill("/x") }, "https://site.example/").ok, false);
  const parsed = parseCrawlSettings({ urlList: "https://site.example/a\n/b" }, "https://site.example/");
  assert.deepEqual(parsed.settings.urlList, ["https://site.example/a", "https://site.example/b"]);
  assert.equal(parsed.settings.followLinks, false);
  assert.ok(patternMatcher("/blog/*")("/blog/post"));
  assert.ok(!patternMatcher("/blog/*")("/news/blog/post"));
  assert.ok(patternMatcher("(")("/a(b"));
  const scope = crawlScope(
    { ...parsed.settings, include: ["/blog/*"], exclude: ["/blog/private*"] },
    "https://site.example/"
  );
  const words = ["blog", "private", "tag", "a", "b"];
  for (let seed = 0; seed < 300; seed += 1) {
    const path = `/${words[seed % 5]}/${words[(seed * 7) % 5]}${seed % 3 ? "" : "?q=1"}`;
    const allowed = scope.allows(`https://site.example${path}`);
    if (path.startsWith("/blog/private")) assert.equal(allowed, false, path);
    else assert.equal(allowed, path.startsWith("/blog/"), path);
  }
  assert.ok(scope.allows("https://site.example/"));
});

test("staging credentials only ever go to the audited origin", async () => {
  const calls = [];
  const fetcher = profiledFetch(async (url, init) => calls.push({ url, headers: init.headers }) && new Response(""), {
    userAgent: "Agent",
    auth: { username: "u", password: "p", origin: "https://site.example" }
  });
  await fetcher("https://site.example/a", { headers: { "user-agent": "SEOFixKit/1" } });
  await fetcher("https://cdn.example/a", {});
  await fetcher("https://site.example.evil.com/", {});
  await fetcher("https://site.example/b", { headers: { "user-agent": "Mozilla/5.0 parity probe" } });
  await fetcher("http://site.example/c", {});
  assert.equal(calls[0].headers.get("authorization"), `Basic ${btoa("u:p")}`);
  assert.equal(calls[0].headers.get("user-agent"), "Agent");
  assert.equal(calls[1].headers.get("authorization"), null);
  assert.equal(calls[2].headers.get("authorization"), null);
  assert.equal(calls[3].headers.get("user-agent"), "Mozilla/5.0 parity probe");
  assert.equal(
    calls[4].headers.get("authorization"),
    `Basic ${btoa("u:p")}`,
    "an http to https redirect keeps the login"
  );
});
