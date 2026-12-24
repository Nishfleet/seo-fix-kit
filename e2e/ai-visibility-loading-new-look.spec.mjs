import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look AI visibility loads with cards and question rows in place, not three bars", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "ai-cold"), { look: "new" });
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
