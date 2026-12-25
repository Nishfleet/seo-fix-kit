import { expect, test } from "./fixtures.mjs";

const RESTYLE_BUDGET = 1500;

test.skip(({ isMobile }) => isMobile, "the screen is set here, so one project is enough");

const settle = (page) =>
  page.evaluate(() => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done))));

test("typing in the API reference filter on a phone restyles the endpoint list, not the whole page", async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 }
  });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/docs/api");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  const readsState = await page.evaluate(() => {
    const found = [];
    const insideHas = (selector) => {
      const parts = [];
      for (let at = selector.indexOf(":has("); at !== -1; at = selector.indexOf(":has(", at + 1)) {
        let depth = 0;
        let end = at + 4;
        do {
          if (selector[end] === "(") depth += 1;
          if (selector[end] === ")") depth -= 1;
          end += 1;
        } while (depth > 0 && end < selector.length);
        parts.push(selector.slice(at + 5, end - 1));
      }
      return parts;
    };
    const walk = (rules) => {
      for (const rule of rules) {
        if (rule.selectorText && insideHas(rule.selectorText).some((part) => /\[(hidden|open)\]/.test(part)))
          found.push(rule.selectorText);
        if (rule.cssRules) walk(rule.cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return found;
  });
  expect(readsState, "a hidden or open attribute inside :has() restyles the whole page on every change").toEqual([]);
  await page.locator("details.api-jump > summary").tap();
  const input = page.getByRole("searchbox", { name: "Find an endpoint" });
  await input.fill("g");
  await settle(page);
  await page.evaluate(() => {
    window.filterChanges = [];
    new window.MutationObserver((records) =>
      window.filterChanges.push(...records.map((record) => record.type))
    ).observe(document.querySelector("main"), {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true
    });
  });
  await browser.startTracing(page, { categories: ["devtools.timeline"] });
  await input.press("e");
  await input.press("t");
  await settle(page);
  const trace = JSON.parse((await browser.stopTracing()).toString());
  await expect(page.locator(".side-api [role='status']")).toHaveText(/^\d+ match(es)?$/);
  const typingStart = Math.min(
    ...trace.traceEvents
      .filter((event) => event.name === "EventDispatch" && event.args?.data?.type === "keydown")
      .map((event) => event.ts)
  );
  expect(Number.isFinite(typingStart)).toBe(true);
  const restyled = trace.traceEvents
    .filter((event) => event.name === "UpdateLayoutTree" && event.ts >= typingStart)
    .reduce((sum, event) => sum + (event.args?.elementCount || 0), 0);
  expect(restyled).toBeGreaterThan(0);
  expect(restyled).toBeLessThan(RESTYLE_BUDGET);
  const kinds = await page.evaluate(() => window.filterChanges);
  expect(
    kinds.filter((kind) => kind === "childList"),
    "the filter swaps no nodes as you type"
  ).toEqual([]);
  await context.close();
});
