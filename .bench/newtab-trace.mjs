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
  if (clearCache) await cdp.send("Network.clearBrowserCache");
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
const median = (a) => a[0];
const out = { first: [], repeat: [], newTab: [] };
for (let i = 0; i < 1; i++) {
  await timed(page,{clearCache:false});

  const p2 = await context.newPage(); const cdp=await context.newCDPSession(p2); await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:RTT,downloadThroughput:2.5e6,uploadThroughput:1e6}); const s=Date.now(); await p2.goto(BASE+"/beta",{waitUntil:"commit"}); await p2.waitForTimeout(650); console.log("at650", JSON.stringify(await p2.evaluate(()=>({t:document.body.innerText.slice(0,300), ls:(JSON.parse(localStorage.seofixkit_account_summary||"{}").data?.recentReports||[]).length, at:JSON.parse(localStorage.seofixkit_account_summary||"{}").savedAt, now:Date.now(), h:document.querySelector("#root")?.innerHTML.slice(0,200)})))); await p2.waitForFunction(() => /acme-widgets\.example/.test(document.querySelector("main, #root")?.innerText || ""),null,{polling:16}); const shown=Date.now()-s; console.log("shown",shown, JSON.stringify(await p2.evaluate(()=>({busy:[...document.querySelectorAll("[aria-busy=true],[aria-label^=Loading]")].map(e=>e.outerHTML.slice(0,80)),res:performance.getEntriesByType("resource").map(e=>[e.name.slice(22,60),Math.round(e.startTime),Math.round(e.responseEnd)])}))));
}
console.log(JSON.stringify({ rtt: RTT, first: median(out.first), repeat: median(out.repeat), newTab: median(out.newTab), raw: out }));
await browser.close();
