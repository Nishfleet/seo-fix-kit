import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

for (const look of ["new", "old"]) {
  test(`the SEO checklist says to reload when its script cannot load, in the ${look} look`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/?look=${look}`);
    await page.route(/checklist-client/, (route) => route.abort());
    await page.goto("/tools/seo-checklist");
    const message = page.getByRole("alert").filter({ hasText: "Reload the page" });
    await expect(message).toBeVisible();
    await page.locator('[data-checklist] input[type="checkbox"]').last().check();
    await expect(message).toBeInViewport();
  });
}

test("the SEO checklist shows no load message when its script loads", async ({ page }) => {
  await page.goto("/tools/seo-checklist");
  await page.locator('[data-checklist] input[type="checkbox"]').first().check();
  await expect(page.locator("[data-done]")).toHaveText("1");
  await expect(page.locator(".checklist-progress [role=alert]")).toBeHidden();
});
