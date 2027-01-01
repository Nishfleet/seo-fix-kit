import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { OWN_SITE_RUM } from "../shared/real-visitors.js";
import { extraScripts } from "../src/lib/after-load.js";

const ORIGIN = "https://seofixkit.com";
const PUBLIC = (name) => readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8");

async function openPage(browser, { beaconInHtml = false, path = "/privacy" } = {}) {
  const db = createTestD1();
  let html = await (await worker.fetch(new Request(`${ORIGIN}${path}`), { WAITLIST_DB: db })).text();
  if (beaconInHtml) {
    html = html.replace(
      "</body>",
      `<script defer src="https://static.cloudflareinsights.com/beacon.min.js/v1" data-cf-beacon='{"token":"x"}'></script></body>`
    );
  }
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const add = window.addEventListener;
    window.addEventListener = function (type, ...rest) {
      if (type === "pagehide" && document.currentScript?.getAttribute("src") === "/rum.js") window.rumListening = true;
      return add.call(this, type, ...rest);
    };
  });
  const seen = [];
  let loadedAt = 0;
  page.on("load", () => (loadedAt = seen.length));
  page.on("request", (request) => seen.push(request.url()));
  await page.route("https://static.cloudflareinsights.com/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "" })
  );
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === path) return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/site.js" || url.pathname === "/chat.js") {
      return route.fulfill({ contentType: "text/javascript", body: PUBLIC(url.pathname.slice(1)) });
    }
    if (url.pathname === "/rum.js") {
      const response = await worker.fetch(new Request(url), { WAITLIST_DB: db });
      return route.fulfill({ contentType: "text/javascript", body: await response.text() });
    }
    if (url.pathname === "/api/rum") return route.fulfill({ status: 204, body: "" });
    return route.fulfill({ status: 200, body: "" });
  });
  await page.goto(`${ORIGIN}${path}`, { waitUntil: "load" });
  await page.waitForSelector("#sfk-chat .sfk-chat-toggle", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector('script[src="/rum.js"]'));
  await page.waitForFunction(() => window.rumListening === true);
  return { page, seen, loadedAt: () => loadedAt };
}

test("chat, our speed script and the analytics beacon load only after the page has loaded", async () => {
  const browser = await chromium.launch();
  try {
    const { page, seen, loadedAt } = await openPage(browser);
    const before = seen.slice(0, loadedAt());
    assert.ok(!before.some((url) => /\/(chat|rum)\.js$|cloudflareinsights/.test(url)), before.join("\n"));
    assert.ok(seen.some((url) => url.endsWith("/chat.js")));
    assert.equal(await page.getAttribute('script[src="/rum.js"]', "data-key"), OWN_SITE_RUM.key);
    const beacons = await page.$$eval("script[data-cf-beacon]", (nodes) => nodes.map((node) => node.dataset.cfBeacon));
    assert.equal(beacons.length, 1);
    assert.match(beacons[0], /"token":"[0-9a-f]{32}"/);
    const report = page.waitForRequest((request) => request.url().endsWith("/api/rum"));
    await page.evaluate(() => window.dispatchEvent(new window.PageTransitionEvent("pagehide")));
    assert.equal(JSON.parse((await report).postData() || "{}").k, OWN_SITE_RUM.key);
  } finally {
    await browser.close();
  }
});

test("a beacon Cloudflare already put in the page is not loaded a second time", async () => {
  const browser = await chromium.launch();
  try {
    const { page } = await openPage(browser, { beaconInHtml: true });
    assert.equal(await page.locator("script[data-cf-beacon]").count(), 1);
  } finally {
    await browser.close();
  }
});

test("the app adds the beacon only on our own host and only when Cloudflare has not", () => {
  const sources = (host, has) => extraScripts(host, has).map(({ src }) => src);
  assert.deepEqual(sources("localhost", false), ["/scroll-boxes.js", "/chat.js", "/rum.js"]);
  assert.deepEqual(sources("seofixkit.com", true), ["/scroll-boxes.js", "/chat.js", "/rum.js"]);
  assert.equal(sources("seofixkit.com", false).length, 4);
  assert.deepEqual(
    extraScripts("seofixkit.com", true, "/beta/brief/abc").map(({ src }) => src),
    ["/scroll-boxes.js", "/rum.js"],
    "the client-facing shared brief page has no support chat"
  );
});
