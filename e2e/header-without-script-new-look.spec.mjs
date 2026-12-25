import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const openPage = async (browser, baseURL, width) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width, height: 844 } });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/pricing");
  return { context, page };
};

for (const width of [320, 390]) {
  test(`without JavaScript the phone header at ${width}px keeps Check a page in view, puts Menu at the right edge like the scripted header, and opens a menu that reaches every nav link`, async ({
    browser,
    baseURL
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    const { context, page } = await openPage(browser, baseURL, width);
    const header = await page.locator(".site-header").boundingBox();
    expect(header.height).toBeLessThanOrEqual(66);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    for (const selector of [".site-header .brand", ".site-header .header-cta", ".site-menu-summary"]) {
      const box = await page.locator(selector).boundingBox();
      expect(box, selector).not.toBeNull();
      expect(box.x, selector).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, selector).toBeLessThanOrEqual(width);
      expect(box.y + box.height, selector).toBeLessThanOrEqual(header.y + header.height);
    }
    await expect(page.locator(".site-header .header-cta")).toHaveText("Check a page");
    const cta = await page.locator(".site-header .header-cta").boundingBox();
    const summary = await page.locator(".site-menu-summary").boundingBox();
    expect(summary.x).toBeGreaterThanOrEqual(cta.x + cta.width);
    expect(width - (summary.x + summary.width)).toBeLessThanOrEqual(24);
    await expect(page.locator(".site-nav")).toBeHidden();
    await page.locator(".site-menu-summary").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".site-nav")).toBeVisible();
    const links = page.locator(".site-nav a:not(.nav-cta)");
    const count = await links.count();
    expect(count).toBeGreaterThanOrEqual(10);
    for (let index = 0; index < count; index += 1) {
      const link = links.nth(index);
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeInViewport();
      const box = await link.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    const afterOpen = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(afterOpen).toBeLessThanOrEqual(0);
    await context.close();
  });
}

test("without JavaScript the wide header stays one row and every nav link can be reached", async ({
  browser,
  baseURL
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  const { context, page } = await openPage(browser, baseURL, 1440);
  const header = await page.locator(".site-header").boundingBox();
  expect(header.height).toBeLessThanOrEqual(66);
  await expect(page.locator(".site-menu-summary")).toBeHidden();
  const items = page.locator(".site-nav > a:not(.nav-cta, .nav-signup), .site-nav-trigger");
  const count = await items.count();
  expect(count).toBeGreaterThanOrEqual(5);
  for (let index = 0; index < count; index += 1) await expect(items.nth(index)).toBeInViewport();
  const trigger = page.locator(".site-nav-trigger").first();
  await trigger.focus();
  const menu = page.locator(".site-nav-group").first().locator(".site-nav-menu");
  await expect(menu).toBeVisible();
  const firstLink = menu.locator("a").first();
  const box = await firstLink.boundingBox();
  await expect
    .poll(() =>
      page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.closest(".site-nav-menu a")?.getAttribute("href") || "",
        [box.x + box.width / 2, box.y + box.height / 2]
      )
    )
    .toBe(await firstLink.getAttribute("href"));
  await expect(menu).toHaveCSS("opacity", "1");
  await context.close();
});

test("with JavaScript the phone header has one Menu button and no script-free menu", async ({
  browser,
  baseURL
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/pricing");
  await expect(page.locator(".site-menu-button")).toBeVisible();
  await expect(page.locator(".site-menu-summary")).toBeHidden();
  await page.locator(".site-menu-button").click();
  await expect(page.locator(".site-nav")).toBeVisible();
  await context.close();
});
