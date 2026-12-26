import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("Back to a scrolled Reports list lands where the reader left it", async ({ page, request }, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "back-scroll");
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
  await link.evaluate((element) => element.click());
  await expect(page).toHaveURL(/\/beta\/reports\/.+/);
  await expect(page.locator(".report-header")).toBeVisible();
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(500);
});
