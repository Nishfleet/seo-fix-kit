import { expect, test } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

test("in the new look AI visibility loads with cards and question rows in place, not three bars", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "ai-cold");
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/ai-visibility", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta/ai-visibility");
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await expect(loading).toBeVisible();
  await expect(loading.locator(".aiv-nl-loading-card")).toHaveCount(2);
  await expect(loading.locator(".aiv-nl-loading-row")).toHaveCount(5);
  release();
  await expect(loading).toHaveCount(0);
});
