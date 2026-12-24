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

  for (const width of [390, 1440]) {
    test(`at ${width}px all text on the home page passes AA contrast in every step of the crawl card, from 30% of the way through the hero fade-in`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.locator(".nh .crawl-demo-row").first()).toBeVisible();
      await page.locator(".nh .crawl-demo-toggle").click();
      await expect(page.locator(".nh .crawl-demo-toggle")).toHaveAttribute("aria-pressed", "true");
      const failing = [];
      for (const stage of ["open", "shipped", "done"]) {
        await page.evaluate((step) => {
          document.querySelector(".nh .crawl-demo").dataset.stage = step;
          for (const animation of document.getAnimations()) {
            if (animation.timeline !== document.timeline) {
              animation.cancel();
              continue;
            }
            const timing = animation.effect.getComputedTiming();
            if (animation.animationName === "sfk-enter") {
              animation.pause();
              animation.currentTime = Number(timing.delay) + Number(timing.duration) * 0.3;
            } else {
              animation.finish();
            }
          }
        }, stage);
        const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
        failing.push(
          ...violations.flatMap((violation) => violation.nodes.map((node) => `${stage}: ${node.target.join(" ")}`))
        );
      }
      expect(failing).toEqual([]);
    });
  }
});
