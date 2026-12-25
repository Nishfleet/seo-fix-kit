import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

for (const look of ["old", "new"]) {
  test(`in the ${look} look Sites lists a site you audited but haven't verified yet, matching Home`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `audited-site-${look}`);
    await signIn(page, request, email);
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } });

    await page.goto(`/beta/sites?look=${look}`);
    const row = page.getByRole("link", { name: /fernway\.example/ }).first();
    await expect(row).toBeVisible();
    await expect(
      page
        .getByText(/^Audited, not verified yet/)
        .filter({ visible: true })
        .first()
    ).toBeVisible();
    await expect(page.getByText("No sites yet")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("sites.png"), fullPage: true });

    await row.click();
    await expect(page).toHaveURL(/\/beta\/sites\/fernway\.example/);
    await page.screenshot({ path: testInfo.outputPath("site.png"), fullPage: true });
  });
}
