import assert from "node:assert/strict";
import dns from "node:dns";
import { writeFile } from "node:fs/promises";
import http from "node:http";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { createAuditEngine } from "../shared/audit-engine.js";

const ENABLED = process.env.AUDIT_BENCH === "1";
const BENCH_PAGES = Number(process.env.AUDIT_BENCH_PAGES) || 30;
const RIVALS = ["rival-one.local", "rival-two.local"];
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const SECTIONS = ["services", "pricing", "about", "blog", "contact", "faq", "team", "careers"];
const PARAGRAPH =
  "Our crew installs, services and inspects heat pumps across the valley, with fixed prices quoted before any work starts and a two year guarantee on parts and labour. ";

function latencyFor(path) {
  let hash = 7;
  for (const char of path) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return 150 + (hash % 151);
}

function sitePaths(brand, size) {
  const children = Array.from({ length: size }, (_, index) =>
    index % 2 ? `/blog/post-${index}` : `/services/service-${index}`
  );
  return { brand, nav: SECTIONS.map((section) => `/${section}`), children };
}

function pageHtml(site, path) {
  const index = [...site.nav, ...site.children].indexOf(path);
  const jsRendered = index % 5 === 0;
  const polling = path === "/contact" || path === "/pricing";
  const title =
    path === "/careers" ? `About ${site.brand}` : `${path === "/" ? "Home" : path.slice(1)} | ${site.brand}`;
  const description =
    path === "/team" ? "" : `<meta name="description" content="${site.brand} ${path} heat pump service details." />`;
  const nav = site.nav.map((href) => `<a href="${href}">${href.slice(1)}</a>`).join(" ");
  const own = path === "/" ? site.children.slice(0, 6) : site.children.filter((_, i) => (i + index) % 4 === 0);
  const body = [
    `<h1>${site.brand} ${path === "/" ? "heat pumps" : path.slice(1)}</h1>`,
    jsRendered ? '<div id="app"></div>' : `<p>${PARAGRAPH.repeat(4)}</p><h2>Why choose us</h2><p>${PARAGRAPH}</p>`,
    `<img src="/img/hero-${index}.png" width="800" height="400"${index % 3 ? ` alt="${site.brand} van"` : ""} />`,
    '<img src="/img/logo.png" alt="logo" width="40" height="40" />',
    path === "/faq" ? '<p style="color:#bbb;background:#fff">Small print about warranty terms.</p>' : "",
    path === "/blog/post-3" ? '<a href="/old-page">Old pricing page</a>' : "",
    `<ul>${own.map((href) => `<li><a href="${href}">${href}</a></li>`).join("")}</ul>`
  ].join("");
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${title}</title>${description}`,
    `<link rel="canonical" href="${site.origin}${path}" />`,
    `<meta property="og:image" content="${site.origin}/img/og.png" />`,
    '<link rel="stylesheet" href="/assets/site.css" />',
    `<script type="application/ld+json">{"@context":"https://schema.org","@type":"LocalBusiness","name":"${site.brand}"}</script>`,
    `<script defer src="/assets/app.js"></script>${polling ? '<script defer src="/assets/chat.js"></script>' : ""}`,
    `</head><body><header><nav>${nav}</nav></header><main>${body}</main>`,
    '<footer><a href="/legal/privacy">Privacy</a> <a href="/legal/old-terms">Terms</a></footer></body></html>'
  ].join("");
}

const APP_JS = `const app = document.getElementById("app");
if (app) fetch("/api/content?path=" + encodeURIComponent(location.pathname)).then((r) => r.json()).then((data) => {
  app.innerHTML = "<h2>" + data.heading + "</h2>" + data.paragraphs.map((p) => "<p>" + p + "</p>").join("") + data.links.map((href) => '<a href="' + href + '">' + href + "</a>").join(" ");
});`;
const CHAT_JS = `setInterval(() => fetch("/api/ping").catch(() => {}), 400);`;

function startSite(brand, size) {
  const site = sitePaths(brand, size);
  const pages = new Set(["/", ...site.nav, ...site.children, "/legal/privacy"]);
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://fixture");
    const path = url.pathname;
    const send = (status, type, body, headers = {}) => {
      response.writeHead(status, { "content-type": type, ...headers });
      response.end(request.method === "HEAD" ? undefined : body);
    };
    setTimeout(() => {
      if (pages.has(path)) return send(200, "text/html; charset=utf-8", pageHtml(site, path));
      if (path === "/legal/old-terms") return send(301, "text/html", "", { location: "/legal/privacy" });
      if (path === "/robots.txt")
        return send(200, "text/plain", `User-agent: *\nDisallow: /admin\nSitemap: ${site.origin}/sitemap.xml\n`);
      if (path === "/sitemap.xml")
        return send(
          200,
          "application/xml",
          `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...pages]
            .map((page) => `<url><loc>${site.origin}${page}</loc></url>`)
            .join("")}</urlset>`
        );
      if (path === "/assets/site.css") return send(200, "text/css", "body{font-family:sans-serif;color:#222}");
      if (path === "/assets/app.js") return send(200, "text/javascript", APP_JS);
      if (path === "/assets/chat.js") return send(200, "text/javascript", CHAT_JS);
      if (path.startsWith("/img/")) return send(200, "image/png", PNG);
      if (path === "/api/ping") return send(204, "text/plain", "");
      if (path === "/api/content") {
        const page = url.searchParams.get("path") || "/";
        return send(
          200,
          "application/json",
          JSON.stringify({
            heading: `${site.brand} on ${page}`,
            paragraphs: [PARAGRAPH.repeat(3), PARAGRAPH],
            links: site.children.filter((_, i) => i % 7 === page.length % 7)
          })
        );
      }
      send(404, "text/html", "<!doctype html><title>Not found</title><h1>Not found</h1>");
    }, latencyFor(path));
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      site.port = server.address().port;
      resolve({ site, server });
    })
  );
}

const running = [];

before(async () => {
  if (!ENABLED) return;
  const lookup = dns.lookup;
  dns.lookup = (hostname, options, callback) => {
    if (typeof options === "function") [callback, options] = [options, {}];
    if (!String(hostname).endsWith(".local")) return lookup(hostname, options, callback);
    return options?.all ? callback(null, [{ address: "127.0.0.1", family: 4 }]) : callback(null, "127.0.0.1", 4);
  };
  const launch = chromium.launch.bind(chromium);
  chromium.launch = (options = {}) =>
    launch({ ...options, args: [...(options.args || []), "--host-resolver-rules=MAP *.local 127.0.0.1"] });
  for (const [brand, host, size] of [
    ["Valley Heat", "127.0.0.1", BENCH_PAGES - 4],
    ["Rival One", RIVALS[0], 6],
    ["Rival Two", RIVALS[1], 6]
  ]) {
    const started = await startSite(brand, size);
    started.site.origin = `http://${host}:${started.site.port}`;
    running.push(started);
  }
});

after(() => Promise.all(running.map(({ server }) => new Promise((resolve) => server.close(resolve)))));

test(`a ${BENCH_PAGES}-page audit with two competitors, timed end to end`, { skip: !ENABLED }, async (t) => {
  const { auditUrl } = await import("../server/audit/engine.js");
  const [target, ...rivals] = running.map(({ site }) => site.origin);
  const lookupMs = Number(process.env.AUDIT_BENCH_LOOKUP_MS) || 0;
  const pageSpeedMs = Number(process.env.AUDIT_BENCH_PAGESPEED_MS) || 0;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const previews = [];
  const started = performance.now();
  const lookups = wait(lookupMs).then(() => ({}));
  if (lookupMs && process.env.AUDIT_BENCH_SERIAL === "1") await lookups;
  const report = await auditUrl(`${target}/`, {
    maxPages: BENCH_PAGES,
    lateOptions: lookups,
    pageSpeed: pageSpeedMs > 0,
    pageSpeedFetcher: () => wait(pageSpeedMs).then(() => ({ lighthouseResult: { categories: {}, audits: {} } })),
    competitorUrls: rivals.map((origin) => `${origin}/`),
    onFindings: (preview) => previews.push({ at: (performance.now() - started) / 1000, ...preview })
  });
  const seconds = (performance.now() - started) / 1000;
  t.diagnostic(`audit wall time ${seconds.toFixed(2)}s`);
  const finalCounts = { critical: 0, warning: 0, notice: 0 };
  for (const finding of report.findings) {
    if (finding.type === "issue" && finding.pageUrl && finding.severity in finalCounts)
      finalCounts[finding.severity] += 1;
  }
  t.diagnostic(`first findings ${JSON.stringify(previews[0])}, last ${JSON.stringify(previews.at(-1))}`);
  t.diagnostic(`final page issues ${JSON.stringify(finalCounts)}`);
  t.diagnostic(`rendered ${report.renderCoverage?.rendered ?? report.pages.length} of ${report.pages.length} pages`);
  assert.equal(report.pages.length, BENCH_PAGES);
  assert.equal(report.competitorBenchmark?.competitors?.length ?? 0, 2);
  if (process.env.AUDIT_BENCH_OUT) {
    const findings = report.findings
      .map(({ id, type, severity, title, evidence, url }) => ({ id, type, severity, title, evidence, url }))
      .map((finding) =>
        JSON.stringify(finding)
          .replace(/\d+ms/g, "<ms>")
          .replace(/:\d{4,5}\b/g, ":<port>")
      );
    const pages = report.pages.map((page) => page.url.replace(/:\d{4,5}\b/, ":<port>"));
    await writeFile(
      process.env.AUDIT_BENCH_OUT,
      JSON.stringify(
        { seconds, score: report.score, plan: report.repairPlan.map((item) => item.title), pages, findings },
        null,
        2
      )
    );
  }
});

const ORIGIN = "https://public.example";

function random(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function randomSite(rand, size) {
  const links = new Map();
  for (let index = 0; index < size; index += 1) {
    const path = index === 0 ? "/" : `/p${index}`;
    const pick = () => {
      const target = Math.floor(rand() * size);
      return target === 0 ? "/" : `/p${target}${rand() < 0.2 ? "#part" : ""}`;
    };
    const rendered = Array.from({ length: Math.floor(rand() * 6) }, pick);
    links.set(path, { rendered, raw: [...rendered.filter(() => rand() < 0.7), ...(rand() < 0.5 ? [pick()] : [])] });
  }
  return links;
}

function serialCrawlOrder(site, maxPages) {
  const order = [];
  const queue = ["/"];
  const visited = new Set();
  while (queue.length && order.length < maxPages) {
    const next = queue.shift();
    if (visited.has(next)) continue;
    visited.add(next);
    order.push(next);
    for (const raw of site.get(next).rendered) {
      const href = raw.replace(/#.*$/, "");
      if (!visited.has(href) && !queue.includes(href) && queue.length + order.length < maxPages) queue.push(href);
    }
  }
  return order;
}

function siteEngine(site, rand, stats, engineOptions = {}) {
  const yieldRandomly = async () => {
    for (let turns = Math.floor(rand() * 6); turns > 0; turns -= 1) await new Promise(setImmediate);
  };
  const pathOf = (url) => new URL(url).pathname;
  return createAuditEngine({
    pagespeedDisabled: true,
    ...engineOptions,
    launchBrowser: async () => {
      stats.launches += 1;
      await yieldRandomly();
      return {
        async newPage() {
          let path = "/";
          stats.openTabs += 1;
          stats.maxOpenTabs = Math.max(stats.maxOpenTabs, stats.openTabs);
          return {
            async goto(url) {
              path = pathOf(url);
              if (new URL(url).origin === ORIGIN) stats.renders.push(path);
              await yieldRandomly();
              return { status: () => 200 };
            },
            async evaluate(fn) {
              await yieldRandomly();
              if (typeof fn === "function" && fn.length > 0) return true;
              const links = (site.get(path)?.rendered || []).map((href) => ({ href: `${ORIGIN}${href}`, text: href }));
              return {
                source: "rendered-dom",
                finalUrl: `${ORIGIN}${path}`,
                title: `Page ${path}`,
                h1s: [`Page ${path}`],
                headings: [],
                links: [],
                internalLinks: links,
                externalLinks: [],
                images: [],
                imagesMissingAlt: [],
                scripts: [],
                stylesheets: [],
                openGraph: {},
                twitter: {},
                schemaTypes: [],
                schemaErrors: [],
                wordCount: 10,
                bodyText: "Some words."
              };
            },
            async close() {
              stats.openTabs -= 1;
            }
          };
        },
        async close() {
          stats.closed += 1;
        }
      };
    },
    fetchImpl: async (url) => {
      const path = pathOf(url);
      await yieldRandomly();
      if (!site.has(path) || new URL(url).origin !== ORIGIN)
        return new Response("", { status: 404, headers: { "content-type": "text/plain" } });
      const anchors = site
        .get(path)
        .raw.map((href) => `<a href="${href}">${href}</a>`)
        .join("");
      return new Response(`<!doctype html><title>Page ${path}</title><body>${anchors}</body>`, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });
}

test("first findings, PageSpeed on likely top pages and the data lookups all arrive during the crawl", async () => {
  const sections = ["services", "pricing", "blog", "about"];
  const site = new Map([["/", { rendered: sections.map((name) => `/${name}`), raw: [] }]]);
  for (const name of sections) site.set(`/${name}`, { rendered: [`/${name}/deep`], raw: [] });
  for (const name of sections) site.set(`/${name}/deep`, { rendered: [], raw: [] });
  const stats = { launches: 0, closed: 0, openTabs: 0, maxOpenTabs: 0, renders: [] };
  const pageSpeedStarts = new Map();
  const previews = [];
  let lookupsDone = false;
  const webRisk = { checked: true, url: `${ORIGIN}/`, threats: ["MALWARE"] };
  const report = await siteEngine(site, random(3), stats, { pagespeedDisabled: false }).auditUrl(`${ORIGIN}/`, {
    maxPages: site.size,
    pageSpeed: true,
    pageSpeedFetcher: async (url) => {
      const path = new URL(url).pathname;
      assert.ok(!pageSpeedStarts.has(path), `${path} PageSpeed ran twice`);
      pageSpeedStarts.set(path, stats.renders.length);
      return { lighthouseResult: { categories: { performance: { score: 0.9 } }, audits: {} } };
    },
    crawlInventoryMaxUrls: 1,
    renderedCrawlTarget: 0,
    onFindings: (found) => previews.push(found),
    lateOptions: new Promise((resolve) => setTimeout(resolve, 20)).then(() => {
      lookupsDone = true;
      return { webRisk };
    })
  });
  assert.ok(lookupsDone);
  assert.equal(previews[0].pages, 1, "the first findings arrive with the homepage");
  assert.ok(previews[0].critical + previews[0].warning > 0);
  assert.ok(report.findings.some((finding) => finding.title === "Google lists this site as unsafe"));
  for (const name of sections) {
    assert.ok(pageSpeedStarts.get(`/${name}`) < site.size, `/${name} PageSpeed waited for the whole crawl`);
  }
  const measured = report.pagePerformance.map((result) => new URL(result.url).pathname);
  assert.ok(measured.includes("/services") && measured.includes("/pricing"));
});

test("a crawl that loads ahead from raw and rendered links returns the serial crawl's pages in order", async () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const rand = random(seed);
    const site = randomSite(rand, 3 + Math.floor(rand() * 30));
    const maxPages = 1 + Math.floor(rand() * 25);
    const stats = { launches: 0, closed: 0, openTabs: 0, maxOpenTabs: 0, renders: [] };
    const report = await siteEngine(site, rand, stats).auditUrl(`${ORIGIN}/`, {
      maxPages,
      pageSpeed: false,
      crawlInventoryMaxUrls: 1,
      renderedCrawlTarget: 0,
      competitorUrls: seed % 4 ? [] : ["https://rival.example/"]
    });
    const expected = serialCrawlOrder(site, maxPages);
    assert.deepEqual(
      report.pages.map((page) => new URL(page.url).pathname),
      expected,
      `seed ${seed}: crawl order`
    );
    assert.equal(new Set(stats.renders).size, stats.renders.length, `seed ${seed}: a page rendered twice`);
    for (const path of expected) assert.ok(stats.renders.includes(path), `seed ${seed}: ${path} not rendered`);
    assert.ok(
      stats.renders.length <= 2 * maxPages,
      `seed ${seed}: ${stats.renders.length} renders for ${expected.length} pages, max ${maxPages}`
    );
    assert.ok(stats.maxOpenTabs <= 16, `seed ${seed}: ${stats.maxOpenTabs} tabs open at once`);
    for (let turn = 0; stats.openTabs && turn < 1000; turn += 1) await new Promise(setImmediate);
    assert.equal(stats.openTabs, 0, `seed ${seed}: a tab was left open`);
    assert.deepEqual([stats.launches, stats.closed], [1, 1], `seed ${seed}: one browser, closed once`);
  }
});

function templateSite() {
  const paths = [
    "/",
    "/app",
    "/private/admin",
    ...Array.from({ length: 8 }, (_, index) => `/blog/post-${index}`),
    ...Array.from({ length: 6 }, (_, index) => `/shop/item-${index}`)
  ];
  const words = "Heat pump installs and servicing across the valley with fixed quotes. ".repeat(12);
  const html = (path) => {
    const links = path === "/" ? paths.filter((href) => href !== "/") : ["/"];
    const body =
      path === "/app"
        ? '<div id="root"></div><script src="/app.js"></script>'
        : `<h1>Page ${path}</h1><p>${words}</p>${links.map((href) => `<a href="${href}">${href}</a>`).join(" ")}`;
    return `<!doctype html><html><head><title>Page ${path}</title></head><body>${body}</body></html>`;
  };
  return { paths, words, html };
}

function templateEngine(site, stats) {
  const pathOf = (url) => new URL(url).pathname;
  return createAuditEngine({
    pagespeedDisabled: true,
    launchBrowser: async () => ({
      async newPage() {
        let path = "/";
        return {
          async goto(url) {
            path = pathOf(url);
            stats.renders.push(path);
            stats.requests.push({ path, at: Date.now() });
            return { status: () => 200 };
          },
          async evaluate(fn) {
            if (typeof fn === "function" && fn.length > 0) return true;
            const extra = path.startsWith("/shop/") ? " Live stock and prices loaded by JavaScript.".repeat(40) : "";
            const text = `Page ${path} ${site.words}${extra}`;
            const links = (path === "/" ? site.paths.filter((href) => href !== "/") : ["/"]).map((href) => ({
              href: `${ORIGIN}${href}`,
              text: href
            }));
            return {
              source: "rendered-dom",
              finalUrl: `${ORIGIN}${path}`,
              title: `Page ${path}`,
              h1s: [`Page ${path}`],
              headings: [{ level: "h1", text: `Page ${path}` }],
              links,
              internalLinks: links,
              externalLinks: [],
              images: [],
              imagesMissingAlt: [],
              scripts: [],
              stylesheets: [],
              openGraph: {},
              twitter: {},
              schemaTypes: [],
              schemaErrors: [],
              wordCount: text.split(/\s+/).filter(Boolean).length,
              bodyText: text
            };
          },
          async close() {}
        };
      },
      async close() {}
    }),
    fetchImpl: async (url, init = {}) => {
      const path = pathOf(url);
      if (path === "/robots.txt")
        return new Response(
          `User-agent: *\nDisallow: /private/\n${stats.crawlDelay ? `Crawl-delay: ${stats.crawlDelay}\n` : ""}`,
          {
            headers: { "content-type": "text/plain" }
          }
        );
      if (!site.paths.includes(path))
        return new Response("", { status: 404, headers: { "content-type": "text/plain" } });
      stats.requests.push({ path, at: Date.now(), method: init.method || "GET", ua: init.headers?.["user-agent"] });
      return new Response(site.html(path), { headers: { "content-type": "text/html; charset=utf-8" } });
    }
  });
}

test("the raw pass renders samples, JS-built pages and templates JS changes, and obeys robots.txt", async () => {
  const site = templateSite();
  const stats = { renders: [], requests: [] };
  const report = await templateEngine(site, stats).auditUrl(`${ORIGIN}/`, {
    maxPages: 50,
    pageSpeed: false,
    crawlInventoryMaxUrls: 1,
    renderedCrawlTarget: 0
  });
  const crawled = report.pages.map((page) => new URL(page.url).pathname);
  assert.ok(!crawled.includes("/private/admin"), "robots.txt Disallow is skipped");
  assert.ok(!stats.requests.some((request) => request.path.startsWith("/private/")), "no request to a disallowed URL");
  assert.match(report.warnings.map((warning) => warning.body).join(" "), /1 linked page is disallowed/);
  assert.equal(crawled.length, site.paths.length - 1);
  const mode = Object.fromEntries(report.pages.map((page) => [new URL(page.url).pathname, page.renderMode]));
  assert.equal(mode["/"], "rendered");
  assert.equal(mode["/app"], "rendered", "an empty app shell is rendered");
  const blog = crawled.filter((path) => path.startsWith("/blog/"));
  assert.equal(blog.filter((path) => mode[path] === "rendered").length, 3, "three blog samples are rendered");
  for (const path of blog.filter((path) => mode[path] === "raw")) {
    const page = report.pages.find((item) => new URL(item.url).pathname === path);
    assert.equal(page.rendered, page.static, `${path} uses its raw HTML facts`);
    assert.equal(page.renderTemplate, "/blog/*");
  }
  for (const path of crawled.filter((path) => path.startsWith("/shop/")))
    assert.equal(mode[path], "rendered", `${path}: a template JS changes is rendered in full`);
  assert.equal(new Set(stats.renders).size, stats.renders.length, "no page rendered twice");
  assert.deepEqual(report.renderCoverage, {
    pages: crawled.length,
    rendered: crawled.length - 5,
    raw: 5,
    rawTemplates: [{ template: "/blog/*", pages: 5 }]
  });
  const summary = report.pageSummaries.find((page) => page.path.includes("/blog/") && !page.rendered);
  assert.equal(summary.loadSettled, null, "a raw page is never reported as timed out");
  assert.match(report.repairBrief, /checked from raw HTML only: 5/);
});

test("Crawl-delay in robots.txt spaces out page requests", async () => {
  const site = templateSite();
  site.paths = ["/", "/a", "/b", "/c"];
  const stats = { renders: [], requests: [], crawlDelay: 0.15 };
  const report = await templateEngine(site, stats).auditUrl(`${ORIGIN}/`, {
    maxPages: 4,
    pageSpeed: false,
    crawlInventoryMaxUrls: 1,
    renderedCrawlTarget: 0,
    skipSiteProbes: true
  });
  assert.equal(report.pages.length, 4);
  const starts = stats.requests
    .filter((request) => request.path !== "/")
    .map((request) => request.at)
    .sort((a, b) => a - b);
  const span = starts.at(-1) - starts[0];
  assert.ok(span >= (starts.length - 1) * 150 - 100, `${starts.length} requests spread over only ${span}ms`);
});
