import { expect, test } from "./fixtures.mjs";
import { trackedSite, unnamedSite } from "./support/ai-visibility-site.mjs";

const height = (locator) => locator.evaluate((node) => node.getBoundingClientRect().height);

for (const [name, track] of [
  ["a brand named", trackedSite],
  ["no brand named", unnamedSite]
]) {
  test(`on a phone the AI visibility card with ${name} loads at its own height`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(!isMobile, "wide screens hold one stored height");
    await track(page, request, testInfo, "aiv-phone-height");
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/beta/ai-visibility?look=new");
      await page.waitForLoadState("networkidle");
      const drawn = await height(page.locator(".aiv-nl .nl-cols-main .nl-card"));

      await page.goto("/robots.txt");
      await page.evaluate(() => {
        for (const key of Object.keys(localStorage))
          if (/^seofixkit_aiv_shape:.*:(named|heights)$/.test(key)) localStorage.removeItem(key);
      });
      let release = () => {};
      const held = new Promise((resolve) => (release = () => resolve(undefined)));
      await page.route("**/api/ai-visibility", async (route) => {
        await held;
        await route.continue();
      });
      await page.goto("/beta/ai-visibility?look=new");
      const stand = page.locator(".aiv-nl-loading-card").first();
      await expect(stand).toBeVisible();
      expect.soft(Math.abs((await height(stand)) - drawn), `placeholder at ${width}`).toBeLessThanOrEqual(2);
      release();
      await page.unrouteAll({ behavior: "wait" });
    }
  });
}
