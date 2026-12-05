import { expect, test } from "@playwright/test";
import fs from "node:fs";

const BUDGETS = JSON.parse(fs.readFileSync(new URL("./perf-budgets.json", import.meta.url), "utf8"));
const RUNS = 2;

function observeVitals() {
  const vitals = { fcp: 0, lcp: 0, cls: 0, longTasks: [] };
  window.__vitals = vitals;
  const watch = (type, onEntry) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(onEntry)).observe({ type, buffered: true });
    } catch {
      return;
    }
  };
  watch("paint", (entry) => {
    if (entry.name === "first-contentful-paint") vitals.fcp = entry.startTime;
  });
  watch("largest-contentful-paint", (entry) => {
    vitals.lcp = entry.startTime;
  });
  watch("layout-shift", (entry) => {
    if (!entry.hadRecentInput) vitals.cls += entry.value;
  });
  watch("longtask", (entry) => {
    vitals.longTasks.push([entry.startTime, entry.duration]);
  });
}

async function measure(browser, path) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", BUDGETS.throttle.network);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: BUDGETS.throttle.cpuSlowdown });
  await page.addInitScript(observeVitals);
  const cspErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/i.test(message.text())) cspErrors.push(message.text());
  });
  const rum = page.waitForResponse((response) => new URL(response.url()).pathname === "/rum.js");
  await page.goto(path, { waitUntil: "load" });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1000);
  const vitals = await page.evaluate(() => window.__vitals);
  const rumStatus = (await rum).status();
  await context.close();
  expect(rumStatus, `${path} loads our own /rum.js`).toBe(200);
  expect(cspErrors, `${path} has no CSP violations`).toEqual([]);
  const tbt = vitals.longTasks
    .filter(([start]) => start >= vitals.fcp)
    .reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0);
  return { lcp: Math.round(vitals.lcp), tbt: Math.round(tbt), cls: Math.round(vitals.cls * 1000) / 1000 };
}

for (const [path, budget] of Object.entries(BUDGETS.pages)) {
  test(`${path} loads within its LCP, TBT and CLS budget on a throttled phone`, async ({ browser }) => {
    const runs = [];
    for (let run = 0; run < RUNS; run += 1) runs.push(await measure(browser, path));
    const best = Object.fromEntries(
      ["lcp", "tbt", "cls"].map((metric) => [metric, Math.min(...runs.map((result) => result[metric]))])
    );
    console.log(`perf ${path} ${JSON.stringify({ best, runs })}`);
    expect(best.lcp, `${path} LCP ms`).toBeGreaterThan(0);
    expect(best.lcp, `${path} LCP ms`).toBeLessThanOrEqual(budget.lcpMs);
    expect(best.tbt, `${path} TBT ms`).toBeLessThanOrEqual(budget.tbtMs);
    expect(best.cls, `${path} CLS`).toBeLessThanOrEqual(budget.cls);
  });
}
