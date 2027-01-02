import { expect, test } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

/** @param {import("@playwright/test").Locator} locator */
const box = (locator) =>
  locator.evaluate((node) => {
    const { top, height } = node.getBoundingClientRect();
    return { top: top + window.scrollY, height };
  });

for (const [name, host] of [
  ["short", "acme.example"],
  ["long", "a-rather-long-shop-name.example"]
]) {
  test(`AI visibility's header buttons and first card load where they are drawn for a ${name} site name`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    await trackedSite(page, request, testInfo, `aiv-header-${name}`, { host });
    for (const width of isMobile ? [320, 390] : [600, 720, 721, 768, 861, 900, 1024, 1100, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/beta/ai-visibility?look=new");
      await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible();
      await page.waitForLoadState("networkidle");
      const drawn = {
        actions: await box(page.locator(".aiv-head-actions")),
        card: await box(page.locator(".nl-cols .nl-card").first())
      };
      await page.goto("/robots.txt");
      await page.evaluate(() => {
        for (const key of Object.keys(localStorage))
          if (/^seofixkit_aiv_shape:.*:(heights|lede)$/.test(key)) localStorage.removeItem(key);
      });
      let release = () => {};
      const held = new Promise((resolve) => (release = () => resolve(undefined)));
      await page.route("**/api/ai-visibility", async (route) => {
        await held;
        await route.fallback();
      });
      await page.goto("/beta/ai-visibility?look=new");
      const loading = page.getByRole("status", { name: "Loading AI visibility" });
      await expect(loading.locator(".aiv-nl-loading-card").first()).toBeVisible();
      const actions = await box(page.locator(".aiv-head-actions"));
      const card = await box(loading.locator(".aiv-nl-loading-card").first());
      expect.soft(Math.abs(actions.top - drawn.actions.top), `buttons at ${width}`).toBeLessThanOrEqual(2);
      expect.soft(Math.abs(card.top - drawn.card.top), `first card at ${width}`).toBeLessThanOrEqual(2);
      release();
      await page.unrouteAll({ behavior: "wait" });
    }
  });
}
