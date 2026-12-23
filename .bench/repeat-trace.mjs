import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = "http://127.0.0.1:4321";
const RTT = Number(process.env.RTT || 330);
const post = (route, body) => fetch(`${BASE}${route}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
async function signInLink(email) {
  for (let i = 0; i < 40; i++) {
    const messages = await (await fetch(`${BASE}/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
    const link = messages.at(-1)?.text.match(/https?:\/\/\S+\/beta\?access=[A-Za-z0-9_-]+/)?.[0];
    if (link) return new URL(link);
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("no link");
}
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
await page.goto(`${BASE}/beta`, { waitUntil: "networkidle" });
const email = `speed-${Date.now()}@acme-widgets.example`;
await page.getByLabel("Email").fill(email);
await page.waitForTimeout(3100);
await page.getByRole("button", { name: "Email me a sign-in link" }).click();
const link = await signInLink(email);
await page.goto(`${BASE}${link.pathname}${link.search}`, { waitUntil: "networkidle" });
await page.getByRole("heading", { level: 1, name: "Home" }).waitFor();
await post("/__e2e/site", { ownerEmail: email });
await post("/__e2e/reports", { ownerEmail: email, score: 61, daysAgo: 7 });
await post("/__e2e/reports", { ownerEmail: email, score: 72 });
await page.goto(`${BASE}/beta`, { waitUntil: "networkidle" });
const ready = () =>
  page.waitForFunction(
    () => !document.querySelector('[aria-busy="true"], [aria-label^="Loading"]') && /acme-widgets\.example/.test(document.querySelector("main, #root")?.innerText || ""),
    null,
    { polling: 16, timeout: 30000 }
  );
async function timed(target, { clearCache, newTab }) {
  const p = newTab ? await context.newPage() : target;
  const cdp = await context.newCDPSession(p);
  await cdp.send("Network.enable");
  if (clearCache) 
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: RTT, downloadThroughput: 2.5e6, uploadThroughput: 1e6 });
  const start = Date.now();
  await p.goto(`${BASE}/beta`, { waitUntil: "commit" });
  await (async () => { const t = page; return p.waitForFunction(
    () => !document.querySelector('[aria-busy="true"], [aria-label^="Loading"]') && /acme-widgets\.example/.test(document.querySelector("main, #root")?.innerText || ""),
    null, { polling: 16, timeout: 30000 }); })();
  const ms = Date.now() - start;
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  if (newTab) await p.close();
  return ms;
}

const p2 = await context.newPage();
const cdp = await context.newCDPSession(p2);
await cdp.send("Network.enable");

await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: RTT, downloadThroughput: 2.5e6, uploadThroughput: 1e6 });
await p2.goto(BASE + "/beta"); await p2.waitForTimeout(500); const s0 = Date.now();
await p2.goto(BASE + "/beta", { waitUntil: "commit" }); for (const t of [420, 500, 580]) { await p2.waitForTimeout(t - (Date.now() - s0)); console.log(t, JSON.stringify(await p2.evaluate(() => ({ busy: [...document.querySelectorAll('[aria-busy="true"], [aria-label^="Loading"]')].map((e) => e.outerHTML.slice(0, 120)), host: /acme-widgets/.test(document.querySelector("main, #root")?.innerText || "") })))); }
await p2.waitForFunction(() => !document.querySelector('[aria-busy="true"], [aria-label^="Loading"]') && /acme-widgets\.example/.test(document.querySelector("main, #root")?.innerText || ""), null, { polling: 16 });
const shown = Date.now() - s0;
const t = await p2.evaluate(() => ({ ttfb: Math.round(performance.getEntriesByType("navigation")[0].responseStart), dcl: Math.round(performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd), now: Math.round(performance.now()), res: performance.getEntriesByType("resource").map((e) => [e.name.slice(22, 55), Math.round(e.startTime), Math.round(e.responseEnd)]) }));
console.log("shown", shown, JSON.stringify(t));
await browser.close();
