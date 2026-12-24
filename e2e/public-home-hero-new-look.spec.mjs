import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures.mjs";

test.describe("the public home hero in the new look", () => {
  test.beforeEach(async ({ context, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  });

  for (const width of [390, 1440]) {
    test(`at ${width}px the crawl card's page counts pass AA contrast from halfway through the card's fade-in`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.locator(".nh .crawl-demo-row").first()).toBeVisible();
      await page.locator(".nh .home-hero-map").evaluate((map) => {
        for (const animation of map.getAnimations()) {
          const timing = animation.effect.getComputedTiming();
          animation.pause();
          animation.currentTime = Number(timing.delay) + Number(timing.duration) / 2;
        }
      });
      const { violations } = await new AxeBuilder({ page })
        .include(".nh .crawl-demo")
        .withRules(["color-contrast"])
        .analyze();
      expect(violations.flatMap((violation) => violation.nodes.map((node) => node.target.join(" ")))).toEqual([]);
    });
  }
});
