import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function thirtyReports(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  for (let index = 0; index < 30; index += 1) {
    const seeded = await request.post("/__e2e/reports", {
      data: { ownerEmail: email, daysAgo: index, reportUrl: "https://paged.example/" }
    });
    expect(seeded.ok()).toBe(true);
  }
}

test("page 2 of the Reports list shows its rows when opened from its address", async ({ page, request }, testInfo) => {
  test.slow();
  await thirtyReports(page, request, testInfo, "paged-reports");
  await page.goto("/beta/reports?look=new&page=2");
  await expect(page.locator(".rl-range")).toContainText("26 – 30 of 30 reports");
  await expect(page.locator("main table tbody tr")).toHaveCount(5);
  await page.reload();
  await expect(page.locator("main table tbody tr")).toHaveCount(5);
});

test("page 2 of one site’s reports shows its rows when opened from its address", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  await thirtyReports(page, request, testInfo, "paged-site-reports");
  const rows = page.getByRole("table", { name: "Reports for this site" }).locator("tbody tr");
  await page.goto("/beta/sites/paged.example?look=new&page=2#reports");
  await expect(rows).toHaveCount(5);
  await page.goto("/beta/sites/paged.example?look=new&page=9#reports");
  await expect(rows, "a page past the end shows the last page").toHaveCount(5);
});
