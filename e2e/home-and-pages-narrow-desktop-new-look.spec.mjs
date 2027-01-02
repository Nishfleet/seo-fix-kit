import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ reducedMotion: "reduce" });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function checkedThrice(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "fernway-supply.example" } });
  for (const [score, daysAgo] of [
    [40, 30],
    [48, 20],
    [55, 0]
  ])
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo, reportUrl: "https://fernway-supply.example/" }
    });
}

for (const width of [1101, 1180, 1240, 1280]) {
  test(`Home at ${width}px keeps its site rows inside the main card and the host whole`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "a desktop width");
    await checkedThrice(page, request, testInfo, `home-${width}`);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/beta?look=new");
    const card = page.locator(".nl-home-focal");
    const host = card.locator(".nl-host-cell").first();
    await expect(host).toHaveText("fernway-supply.example");
    expect(await host.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    const spill = await card.evaluate((node) => {
      const edge = node.getBoundingClientRect().right;
      return Math.max(0, ...[...node.querySelectorAll("*")].map((child) => child.getBoundingClientRect().right - edge));
    });
    expect(spill).toBeLessThanOrEqual(0.5);
  });
}

for (const width of [900, 1440]) {
  test(`the site Pages table at ${width}px loads into the same place and columns`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "desktop widths");
    await checkedThrice(page, request, testInfo, `pages-shape-${width}`);
    await page.setViewportSize({ width, height: 900 });
    let release = () => {};
    const held = new Promise((resolve) => (release = () => resolve(undefined)));
    await page.route(/\/api\/reports\/[^/?]+$/, async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto("/beta/sites/fernway-supply.example?look=new#pages");
    const shape = () =>
      page.locator(".nl-site-pages").evaluate((table) => ({
        top: Math.round(table.getBoundingClientRect().top),
        columns: [...table.querySelectorAll("th")]
          .filter((cell) => cell.getClientRects().length)
          .map((cell) => Math.round(cell.getBoundingClientRect().left))
      }));
    await expect(page.getByRole("status", { name: "Loading pages" })).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    const loading = await shape();
    release();
    await expect(page.getByRole("status", { name: "Loading pages" })).toHaveCount(0);
    await expect(page.getByRole("table", { name: "Pages in the latest audit" })).toBeVisible();
    const loaded = await shape();
    expect(loaded.columns.length).toBe(loading.columns.length);
    for (const [index, left] of loaded.columns.entries())
      expect(Math.abs(left - loading.columns[index])).toBeLessThanOrEqual(2);
    expect(Math.abs(loaded.top - loading.top)).toBeLessThanOrEqual(2);
  });
}
