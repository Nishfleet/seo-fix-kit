import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { after, before, test } from "node:test";
import puppeteer from "@cloudflare/puppeteer";
import { createAuditEngine } from "../shared/audit-engine.js";
import { imagesAddedByScript } from "../shared/sitemap-rules.js";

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
