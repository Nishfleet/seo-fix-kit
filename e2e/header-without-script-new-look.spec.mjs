import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

for (const width of [390, 1440]) {
  test(`without JavaScript the header stays one row at ${width}px and every nav link can be reached`, async ({
    browser,
    baseURL
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width, height: 844 } });
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    const page = await context.newPage();
    await page.goto("/pricing");
    const header = await page.locator(".site-header").boundingBox();
    expect(header.height).toBeLessThanOrEqual(66);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const items = page.locator(".site-nav > a:not(.nav-cta), .site-nav-trigger");
    const count = await items.count();
    expect(count).toBeGreaterThanOrEqual(5);
    for (let index = 0; index < count; index += 1) {
      const item = items.nth(index);
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport();
    }
    const trigger = page.locator(".site-nav-trigger").first();
    await trigger.focus();
    const menu = page.locator(".site-nav-group").first().locator(".site-nav-menu");
    await expect(menu).toBeVisible();
    const firstLink = menu.locator("a").first();
    const box = await firstLink.boundingBox();
    if (width < 961) expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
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
}
