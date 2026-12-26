import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function scrolledReports(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  for (let index = 0; index < 25; index += 1)
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, daysAgo: index, reportUrl: `https://site${index}.example/` }
    });
  await page.goto("/beta/reports?look=new");
  const link = page.locator("main table tbody tr").nth(12).locator("a").first();
  await expect(link).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(500);
  return link;
}

test("Back to a scrolled Reports list lands where the reader left it, on the row they opened", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  const link = await scrolledReports(page, request, testInfo, "back-scroll");
  await link.evaluate((element) => element.focus({ preventScroll: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/beta\/reports\/.+/);
  await expect(page.locator(".report-header")).toBeVisible();
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(500);
  await expect(link).toBeFocused();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => window.scrollY), "Tab goes on from the row").toBeGreaterThan(300);
});

test("Back to a list left by the app nav focuses a control in view, so Tab stays where the reader was", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  await scrolledReports(page, request, testInfo, "back-nav");
  await page
    .locator('a[href="/beta/sites"]')
    .filter({ visible: true })
    .first()
    .evaluate((element) => element.click());
  await expect(page).toHaveURL(/\/beta\/sites/);
  await expect(page.getByRole("heading", { level: 1, name: "Sites" })).toBeVisible();
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(500);
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest("main") !== null)).toBe(true);
  await expect(page.locator(":focus")).toBeInViewport();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => window.scrollY), "Tab goes on from there").toBeGreaterThan(300);
});
