import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts, sectionSpread } from "../shared/audit-engine.js";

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

const engineWith = (launchBrowser) =>
  createAuditEngine({
    launchBrowser,
    pagespeedDisabled: true,
    allowLocalAudits: true,
    renderEveryPageUpTo: 50,
    axeSource: ""
  });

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
