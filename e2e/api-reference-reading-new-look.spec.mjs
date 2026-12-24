import { expect, test } from "./fixtures.mjs";

const openReference = async (page, hash = "") => {
  await page.goto("/?look=new");
  await page.goto(`/docs/api${hash}`);
  await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
  await expect(page.locator("main .side-api .list-filter")).toHaveClass(/is-wired/);
};

test.describe("API reference on a wide screen in the new look", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("scrolling the whole reference keeps the endpoint list still and marks the group being read", async ({
    page
  }) => {
    await openReference(page);
    await page.evaluate(() => {
      window.shifts = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.shifts.push(entry.value);
      }).observe({ type: "layout-shift", buffered: true });
    });
    const nav = page.locator("main .side-api");
    const navHeight = await nav.evaluate((node) => node.scrollHeight);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y <= height; y += 700) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.evaluate(
        () => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done)))
      );
    }
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.evaluate(
      () => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done)))
    );
    const total = await page.evaluate(() => window.shifts.reduce((sum, value) => sum + value, 0));
    expect(total).toBeLessThan(0.01);
    await expect(nav.locator("details[data-filter-group][open]")).toHaveCount(0);
    expect(await nav.evaluate((node) => node.scrollHeight)).toBe(navHeight);
    await expect(nav.locator("details[data-current]")).toHaveCount(1);
    await expect(nav.locator("details[data-current]")).toHaveAttribute(
      "data-group",
      (await page.locator("main section[id^='tag-']").last().getAttribute("id")) ?? ""
    );
  });

  test("a group opened by hand in the endpoint list stays open while you scroll past it", async ({ page }) => {
    await openReference(page);
    const nav = page.locator("main .side-api");
    const sites = nav.locator("details[data-group='tag-sites']");
    await sites.locator("> summary").click();
    await expect(sites).toHaveAttribute("open", "");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await expect(nav.locator("details[data-current]")).toHaveAttribute("data-group", /^(?!tag-sites$)/);
    await expect(sites).toHaveAttribute("open", "");
  });

  test("response examples start folded while request examples show beside each endpoint", async ({ page }) => {
    await openReference(page);
    const responses = page.locator("main article.api-op details.api-response");
    expect(await responses.count()).toBeGreaterThan(100);
    await expect(page.locator("main article.api-op details.api-response[open]")).toHaveCount(0);
    const first = page.locator("main article.api-op").first();
    await expect(first.locator("pre.api-code").first()).toBeVisible();
    await expect(first.locator("details.api-response pre.api-code")).toBeHidden();
    await expect(first.locator("details.api-response pre.api-code")).toContainText('"ok"');
    await first.locator("details.api-response > summary").click();
    await expect(first.locator("details.api-response pre.api-code")).toBeVisible();
  });

  test("an endpoint link from the endpoint list or the address lands on that endpoint", async ({ page }) => {
    await openReference(page);
    const nav = page.locator("main .side-api");
    const shopping = nav.locator("details[data-filter-group]").last();
    await shopping.locator("> summary").click();
    const link = shopping.locator("a").last();
    const target = await link.getAttribute("href");
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    await expect(page.locator(`${target} h3`)).toBeInViewport();

    await openReference(page, "#createAudit");
    await expect(page.locator("#createAudit h3")).toBeInViewport();
  });
});

test.describe("API reference on a phone in the new look", () => {
  test.use({ viewport: { width: 320, height: 800 }, hasTouch: true, isMobile: true });

  test("method labels and code read at a legible size without widening the page", async ({ page }) => {
    await openReference(page);
    await page.evaluate(() => document.querySelectorAll("main details").forEach((node) => (node.open = true)));
    const sizes = await page.evaluate(() => ({
      badge: Math.min(
        ...[...document.querySelectorAll("main .side-api li a > span, main .api-method")].map((node) =>
          parseFloat(getComputedStyle(node).fontSize)
        )
      ),
      code: Math.min(
        ...[...document.querySelectorAll("main pre.api-code code")].map((node) =>
          parseFloat(getComputedStyle(node).fontSize)
        )
      ),
      overflow: document.documentElement.scrollWidth - window.innerWidth
    }));
    expect(sizes.badge).toBeGreaterThanOrEqual(12);
    expect(sizes.code).toBeGreaterThanOrEqual(12.5);
    expect(sizes.overflow).toBeLessThanOrEqual(0);
  });
});
