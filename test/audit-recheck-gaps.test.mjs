import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { after, before, test } from "node:test";
import puppeteer from "@cloudflare/puppeteer";
import { createAuditEngine, extractStaticFacts, sectionSpread } from "../shared/audit-engine.js";
import { imagesAddedByScript } from "../shared/sitemap-rules.js";
import { aiCrawlerCheck } from "../shared/free-tools/live.js";
import { inspectUrl } from "../worker/routes/live-tools.js";
import { busyRetryMessage, auditProgressMessage } from "../src/lib/requests.js";
import { auditJobDetail } from "../src/lib/labels.js";

const CHROME = process.env.CHROME_PATH || "/opt/pw-browsers/chromium";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const words = "Plain words about garden sheds and how to build one on a weekend. ".repeat(30);
const page = (body, head = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shed page</title><meta name="description" content="Garden sheds built to last."><meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body><h1>Sheds</h1>${body}<p>${words}</p></body></html>`;

let server;
let origin;
let routes = {};

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    const route = routes[path];
    if (path.endsWith(".png")) {
      response.writeHead(200, { "content-type": "image/png" });
      response.end(PNG);
      return;
    }
    if (!route) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    const [type, body] = typeof route === "function" ? route() : ["text/html; charset=utf-8", route];
    response.writeHead(200, { "content-type": type });
    response.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const fakeBrowser = async () => ({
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
});

async function realBrowser() {
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--remote-debugging-port=0", "about:blank"], {
    stdio: ["ignore", "ignore", "pipe"]
  });
  const endpoint = await new Promise((resolve, reject) => {
    chrome.on("error", reject);
    chrome.stderr.on("data", (chunk) => {
      const match = /ws:\/\/\S+/.exec(String(chunk));
      if (match) resolve(match[0]);
    });
  });
  const browser = await puppeteer.connect({ browserWSEndpoint: endpoint });
  const close = browser.close.bind(browser);
  browser.close = async () => {
    await close().catch(() => {});
    chrome.kill();
  };
  return browser;
}

const engineWith = (launchBrowser) =>
  createAuditEngine({
    launchBrowser,
    pagespeedDisabled: true,
    allowLocalAudits: true,
    renderEveryPageUpTo: 50,
    axeSource: ""
  });

const titled = (report, title) =>
  (report.findings || report.issues || []).filter(
    (item) => item.title === title || String(item.title).startsWith(`${title} on `)
  );

test("a crawl over its page cap spreads its picks across sections instead of filling up on the first big one", async () => {
  const posts = Array.from({ length: 300 }, (_, index) => `/blog/post-${index}`);
  const products = Array.from({ length: 40 }, (_, index) => `/products/item-${index}`);
  const guides = Array.from({ length: 40 }, (_, index) => `/guides/guide-${index}`);
  const list = (paths) => paths.map((path) => `<a href="${path}">${path}</a>`).join(" ");
  routes = {
    "/": page(list(["/blog", "/products", "/guides", "/about"])),
    "/blog": page(list(posts)),
    "/products": page(list(products)),
    "/guides": page(list(guides)),
    "/about": page("<p>About us</p>")
  };
  for (const path of [...posts, ...products, ...guides]) routes[path] = page(`<a href="/">Home</a>`);
  const report = await engineWith(fakeBrowser).auditUrl(`${origin}/`, { maxPages: 120, skipCompetitors: true });
  const crawled = (report.pages || report.pageSummaries || []).map((item) => new URL(item.url).pathname);
  assert.equal(crawled.length, 120);
  assert.equal(new Set(crawled).size, 120, "no page is crawled twice");
  const count = (prefix) => crawled.filter((path) => path.startsWith(prefix)).length;
  assert.ok(count("/products/") >= 25, `products got ${count("/products/")} pages`);
  assert.ok(count("/guides/") >= 25, `guides got ${count("/guides/")} pages`);
  assert.ok(count("/blog/") >= 25, `the blog still gets its share: ${count("/blog/")}`);
  for (const path of ["/", "/blog", "/products", "/guides", "/about"]) assert.ok(crawled.includes(path), path);
});

test("the section spread never swaps out a seed, a page being loaded, or into a section that already has more", () => {
  const queue = ["https://a.test/", "https://a.test/blog/1", "https://a.test/blog/2", "https://a.test/blog/3"];
  const spread = sectionSpread([], queue, 1);
  const crawl = (replaceable = () => true) => ({ head: 1, queue, replaceable });
  assert.equal(spread.swapIn("https://a.test/blog/4", crawl()), -1, "same section never swaps itself");
  assert.equal(
    spread.swapIn(
      "https://a.test/shop/1",
      crawl(() => false)
    ),
    -1,
    "a page being loaded stays"
  );
  const index = spread.swapIn("https://a.test/shop/1", crawl());
  assert.equal(index, 3, "the newest waiting page of the biggest section gives way");
  queue[index] = "https://a.test/shop/1";
  assert.equal(spread.counts.get("blog"), 2);
  assert.equal(spread.counts.get("shop"), 1);
  assert.equal(spread.swapIn("https://a.test/shop/2", crawl()), -1, "1 + 1 is not less than 2: the spread is even");
});

test("images that only appear once JavaScript runs, with no image sitemap, are flagged from a real browser render", async (t) => {
  const gallery = page(
    `<div id="g"></div><img src="/img/static.png" width="800" height="400" alt="Static"><img src="/img/pixel.png" width="1" height="1" alt=""><script>document.getElementById("g").innerHTML = '<img src="/img/slide-1.png" width="600" height="400" alt="Slide"><img src="/img/slide-2.png" width="600" height="400" alt="Slide"><img src="/img/icon.png" width="24" height="24" alt="">';</script>`
  );
  const sitemap = (images) => () => [
    "application/xml",
    `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"><url><loc>${origin}/</loc></url><url><loc>${origin}/gallery</loc>${images ? `<image:image><image:loc>${origin}/img/slide-1.png</image:loc></image:image>` : ""}</url></urlset>`
  ];
  const site = (images) => {
    routes = {
      "/": page('<a href="/gallery">Gallery</a>'),
      "/gallery": gallery,
      "/robots.txt": () => ["text/plain", `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`],
      "/sitemap.xml": sitemap(images)
    };
  };
  let browser;
  try {
    browser = await realBrowser();
    await browser.close();
  } catch (error) {
    t.skip(`no local Chromium: ${error.message}`);
    return;
  }
  site(false);
  const engine = engineWith(realBrowser);
  const flagged = await engine.auditUrl(`${origin}/`, { maxPages: 5, skipCompetitors: true });
  const found = titled(flagged, "Images are not in an image sitemap");
  assert.equal(found.length, 1, JSON.stringify((flagged.findings || []).map((item) => item.title)));
  const evidence = JSON.stringify(found[0]);
  assert.match(evidence, /2 images added by JavaScript on \/gallery/);
  assert.doesNotMatch(evidence, /on \/,|on \/ and/);

  site(true);
  const listed = await engine.auditUrl(`${origin}/`, { maxPages: 5, skipCompetitors: true });
  assert.equal(titled(listed, "Images are not in an image sitemap").length, 0, "a sitemap with image entries is fine");
});

test("images in the HTML, small icons, hidden images and pages without a real render never count as added by script", () => {
  const image = (src, extra = {}) => ({ src, naturalWidth: 600, displayWidth: 600, ...extra });
  const facts = {
    static: { images: [{ src: "https://a.test/img/hero.png" }] },
    rendered: {
      images: [
        image("https://www.a.test/img/hero.png"),
        image("https://a.test/img/icon.png", { naturalWidth: 32, displayWidth: 32 }),
        image("https://a.test/img/hidden.png", { ariaHidden: true }),
        image("https://a.test/img/deco.png", { role: "presentation" }),
        image("data:image/png;base64,AAAA"),
        image("https://cdn.test/img/slide.png")
      ]
    }
  };
  assert.deepEqual(imagesAddedByScript(facts), ["https://cdn.test/img/slide.png"]);
  const same = { images: [image("https://cdn.test/img/slide.png")] };
  assert.deepEqual(imagesAddedByScript({ static: same, rendered: same }), []);
  assert.deepEqual(
    imagesAddedByScript({ static: { ...same, source: "raw-unavailable" }, rendered: { images: same.images } }),
    []
  );
});

test("behind a Cloudflare wall the AI crawler checker still shows each bot's result and the robots.txt rules", async () => {
  const challenge =
    '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>';
  const fetcher = async (input, init = {}) => {
    const url = String(input?.url || input);
    if (url.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    if (url.endsWith("/robots.txt"))
      return new Response("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n", { status: 200 });
    const agent = new Headers(init.headers || {}).get("user-agent") || "";
    if (/PerplexityBot/.test(agent))
      return new Response("<!doctype html><html><head><title>Shop</title></head><body><h1>Shop</h1></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" }
      });
    return new Response(challenge, {
      status: 403,
      headers: { "content-type": "text/html", "cf-mitigated": "challenge", server: "cloudflare" }
    });
  };
  const data = await inspectUrl({}, "https://shop.example/", "ai-crawler-checker", fetcher);
  assert.equal(data.botWall, true);
  assert.match(data.robotsTxt, /GPTBot/);
  assert.match(data.aiFirewall["OAI-SearchBot"], /the same bot check as browsers/);
  assert.match(data.aiFirewall.PerplexityBot, /let in/);
  const shown = aiCrawlerCheck({}, null, data);
  assert.equal(shown.notes[0].href, data.wallHref, "the wall note and its help link come first");
  assert.match(shown.notes[0].text, /bot check answered, not the page/);
  const rows = Object.fromEntries(shown.preview.details.map((row) => [row.label.split(" ")[0], row.value]));
  assert.match(rows["OAI-SearchBot"], /^Allowed\. Firewall: the same bot check as browsers/);
  assert.match(rows.PerplexityBot, /^Allowed\. Firewall: let in/);
  assert.match(rows.GPTBot, /^Blocked by Disallow: \//);
  assert.ok(
    !shown.notes.some((note) => /raw HTML has only/.test(note.text)),
    "the wall page's word count is not the page's"
  );
  assert.equal(shown.preview.ok, false);
  assert.equal(shown.preview.headline, "A bot check answers, not the page");
  assert.doesNotMatch(JSON.stringify(shown), /turns away/, "the same wall for everyone is not an AI-only block");

  const plainError = aiCrawlerCheck({}, null, { botWall: true, wallText: "A bot check answered", wallHref: "/bot#x" });
  assert.equal(plainError.preview, null, "an older answer without bot results still shows only the wall");
});

test("a queued audit waiting out busy browsers says it is retrying, and counts its attempts", async () => {
  const job = { status: "queued", busyRetries: 3, pagesDone: 0, maxPages: 50 };
  assert.equal(
    auditProgressMessage(job),
    "Our audit browsers are busy. Retrying every minute (attempt 3). After 10 minutes we check the raw HTML instead."
  );
  assert.equal(
    busyRetryMessage({ ...job, pagesDone: 12 }),
    "Our audit browsers are busy. Retrying every minute (attempt 3). After 10 minutes we check the raw HTML instead. 12 of up to 50 pages are already checked."
  );
  assert.equal(
    auditJobDetail(job),
    "Browsers busy. Retrying every minute (attempt 3), then raw HTML after 10 minutes…"
  );
  assert.equal(auditProgressMessage({ status: "queued" }), "Audit queued. Waiting to start…");
  assert.equal(auditJobDetail({ status: "queued" }), "Waiting to start…");
});

test("a raw-HTML audit never launches a browser, still crawls, and says what it left out", async () => {
  routes = {
    "/": page('<a href="/about">About</a> <a href="/contact">Contact</a>'),
    "/about": page("<p>About</p>"),
    "/contact": page("<p>Contact</p>")
  };
  let launches = 0;
  const engine = engineWith(async () => {
    launches += 1;
    throw Object.assign(new Error("code: 429: Too many requests"), { status: 429 });
  });
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 5, skipCompetitors: true, rawHtmlOnly: true });
  assert.equal(launches, 0);
  const crawled = (report.pages || []).map((item) => new URL(item.url).pathname).sort();
  assert.deepEqual(crawled, ["/", "/about", "/contact"]);
  assert.ok(
    report.warnings.some((warning) => /browsers were busy, so this audit read the raw HTML/.test(warning.title))
  );
  assert.ok(report.findings.length > 0, "the raw HTML checks still run");
  await assert.rejects(
    engine.auditUrl(`${origin}/`, { maxPages: 5, skipCompetitors: true }),
    (error) => error.code === "BROWSER_BUSY",
    "without the flag the same busy browser still means wait"
  );
});
