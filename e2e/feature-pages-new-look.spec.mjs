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
        const phone = image.currentSrc.endsWith("-phone.webp");
        const sized = phone ? image.parentElement.querySelector('source[srcset$="-phone.webp"]') : image;
        return {
          phone,
          natural: [image.naturalWidth, image.naturalHeight],
          set: [Number(sized.getAttribute("width")), Number(sized.getAttribute("height"))],
          ratio: box.width / box.height,
          scale: box.width / (phone ? 390 : image.naturalWidth),
          fits: box.right <= document.documentElement.clientWidth
        };
      });
      expect(loaded.phone, `${path} serves the crop made for this width`).toBe(page.viewportSize().width <= 900);
      expect(loaded.natural, path).toEqual(loaded.set);
      expect(Math.abs(loaded.ratio - loaded.set[0] / loaded.set[1]), `${path} keeps its shape`).toBeLessThan(0.02);
      expect(loaded.scale, `${path} text stays readable`).toBeGreaterThan(0.75);
      expect(loaded.fits, path).toBe(true);
    }
    await page.goto("/features?look=new");
    const cards = page.locator("main .feature-list > li");
    await expect(cards).toHaveCount(FEATURES.length);
    for (const href of FEATURES) await expect(page.locator(`main .feature-list a[href$="${href}"]`)).toHaveCount(1);
    for (const image of await cards.locator("img").all()) {
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveAttribute("src", /-card\.webp$/);
      await expect
        .poll(() => image.evaluate((node) => (node.complete ? node.naturalWidth : 0)), "the card crop loads")
        .toBeGreaterThan(0);
    }
  });

  test("give a 2x screen two image pixels for every screen pixel of each screenshot", async ({ browser, isMobile }) => {
    test.slow();
    for (const width of isMobile ? [320, 390] : [820, 1024, 1440]) {
      const context = await browser.newContext({ deviceScaleFactor: 2, viewport: { width, height: 900 } });
      const page = await context.newPage();
      for (const path of ["/features", ...FEATURES]) {
        await page.goto(`${path}?look=new`);
        const images = page.locator("main :is(.feature-shot, .feature-list) img");
        for (const image of await images.all()) {
          await image.scrollIntoViewIfNeeded();
          const density = await image.evaluate(async (node) => {
            if (!node.complete) await new Promise((resolve) => node.addEventListener("load", resolve, { once: true }));
            const file = await window.createImageBitmap(await (await fetch(node.currentSrc)).blob());
            const style = getComputedStyle(node);
            const inner = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            return file.width / inner;
          });
          expect(density, `${path} at ${width}px`).toBeGreaterThanOrEqual(1.99);
        }
      }
      await context.close();
    }
  });

  test("mark each job page as current in the Product menu", async ({ page, isMobile }) => {
    for (const path of FEATURES) {
      await page.goto(`${path}?look=new`);
      if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
      await page.getByRole("button", { name: "Product" }).click();
      const current = page.locator('.site-nav-menu a[aria-current="page"]');
      await expect(current, path).toBeVisible();
      await expect(current, path).toHaveAttribute("href", new RegExp(`${path}$`));
    }
  });
});
