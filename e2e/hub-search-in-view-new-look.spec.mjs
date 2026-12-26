import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const openAt = async (browser, baseURL, width, height, path) => {
  const context = await browser.newContext({ baseURL, viewport: { width, height } });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto(path);
  return { context, page };
};

const HUBS = [
  ["/tools", "robots"],
  ["/integrations", "shopify"],
  ["/checks", "canonical"],
  ["/glossary", "canonical"]
];

for (const [width, height] of [
  [320, 700],
  [390, 800],
  [1440, 900]
]) {
  test(`typing in a hub search at ${width}px shows the first match and the count without scrolling by hand`, async ({
    browser,
    baseURL
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    for (const [path, query] of HUBS) {
      const { context, page } = await openAt(browser, baseURL, width, height, path);
      const field = page.locator("main .list-filter input");
      await field.pressSequentially(query);
      await expect(page.locator("main [data-filter-item]:visible").first(), path).toBeInViewport({ ratio: 1 });
      await expect(field, path).toBeInViewport({ ratio: 1 });
      await expect(field, path).toBeFocused();
      const count = page.locator("main .list-filter [role='status']");
      await expect(count, path).toHaveText(/^\d+ match(es)?$/);
      await expect(count, path).not.toHaveClass(/sr-only/);
      await expect(count, path).toBeInViewport({ ratio: 1 });
      await context.close();
    }
  });
}

test("a hub search that finds nothing says so in view, and Escape brings the page back", async ({
  browser,
  baseURL
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  for (const [path] of HUBS) {
    const { context, page } = await openAt(browser, baseURL, 390, 800, path);
    const field = page.locator("main .list-filter input");
    await field.pressSequentially("zzqqxx");
    await expect(page.locator("main .list-filter-empty"), path).toBeInViewport({ ratio: 1 });
    const scrolled = await page.evaluate(() => window.scrollY);
    await field.press("Escape");
    await expect(field, path).toHaveValue("");
    await expect(field, path).toBeFocused();
    await expect(page.locator("main"), path).not.toHaveClass(/is-filtering/);
    if (path !== "/checks") await expect(page.locator("main .hero-art"), path).toBeVisible();
    else await expect(page.locator("main .check-totals")).toBeVisible();
    expect(await page.evaluate(() => window.scrollY), path).toBeLessThanOrEqual(scrolled);
    await context.close();
  }
});
