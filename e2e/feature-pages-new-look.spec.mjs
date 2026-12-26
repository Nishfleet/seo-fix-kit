import { expect, test } from "./fixtures.mjs";

const FEATURES = [
  "/features/ai-answer-tracking",
  "/features/fix-pack",
  "/features/autopilot",
  "/features/link-outreach"
];
const PAGES = ["/features", ...FEATURES, "/vs/peec-ai", "/vs/otterly-ai"];

test.describe("feature and AI tracker comparison pages in the new look", () => {
  test.beforeEach(async ({ page, isMobile }) => {
    await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  });

  test("fit the screen and open with one primary action", async ({ page }) => {
    for (const path of PAGES) {
      await page.goto(`${path}?look=new`);
      await expect(page.locator("html"), path).toHaveAttribute("data-look-final", "");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
      const primaries = await page.locator("main a.btn-primary, main button.btn-primary").evaluateAll((nodes) =>
        nodes.filter((node) => {
          const box = node.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && box.top < window.innerHeight && box.bottom > 0;
        })
      );
      expect(primaries.length, `${path} has one primary action in the first screen`).toBe(1);
    }
  });

  test("show each product screenshot loaded at the size its markup sets", async ({ page }) => {
    for (const path of FEATURES) {
      await page.goto(`${path}?look=new`);
      const shot = page.locator("main .feature-shot img");
      await expect(shot, path).toHaveCount(1);
      await expect(shot, path).toHaveAttribute("width", /^\d+$/);
      await expect(shot, path).toHaveAttribute("height", /^\d+$/);
      await expect(shot, path).toBeVisible();
      const loaded = await shot.evaluate(async (image) => {
        if (!image.complete) await new Promise((resolve) => image.addEventListener("load", resolve, { once: true }));
        const box = image.getBoundingClientRect();
        return {
          natural: [image.naturalWidth, image.naturalHeight],
          set: [Number(image.getAttribute("width")), Number(image.getAttribute("height"))],
          ratio: box.width / box.height,
          fits: box.right <= document.documentElement.clientWidth
        };
      });
      expect(loaded.natural, path).toEqual(loaded.set);
      expect(Math.abs(loaded.ratio - loaded.set[0] / loaded.set[1]), `${path} keeps its shape`).toBeLessThan(0.02);
      expect(loaded.fits, path).toBe(true);
    }
    await page.goto("/features?look=new");
    const cards = page.locator("main .feature-list > li");
    await expect(cards).toHaveCount(FEATURES.length);
    for (const href of FEATURES) await expect(page.locator(`main .feature-list a[href$="${href}"]`)).toHaveCount(1);
  });
});
