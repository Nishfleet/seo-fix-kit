import { expect, test } from "./fixtures.mjs";

const smallest = (page, selector) =>
  page.evaluate(
    (css) =>
      Math.min(...[...document.querySelectorAll(css)].map((node) => parseFloat(getComputedStyle(node).fontSize))),
    selector
  );

for (const width of [390, 1440]) {
  test.describe(`labels in the new look at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("tool note tags and search preview captions are at least 12px", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
      await page.goto("/tools/serp-preview?look=new");
      await expect(page.locator(".serp figcaption").first()).toBeVisible();
      expect(await smallest(page, ".serp figcaption")).toBeGreaterThanOrEqual(12);
      await page.goto("/tools/robots-txt?look=new");
      await expect(page.locator(".note-tag").first()).toBeVisible();
      expect(await smallest(page, ".note-tag")).toBeGreaterThanOrEqual(12);
    });

    test("the home report preview table is at least 12px", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
      await page.goto("/?look=new");
      await expect(page.locator(".nh .rw-table").first()).toBeAttached();
      expect(await smallest(page, ".nh .rw-table :is(th, td, .rw-n span)")).toBeGreaterThanOrEqual(12);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  });
}
