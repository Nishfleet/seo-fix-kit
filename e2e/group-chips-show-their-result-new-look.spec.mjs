import { expect, test } from "./fixtures.mjs";

const VIEWPORTS = [
  [320, 640],
  [390, 844],
  [820, 900],
  [1024, 768],
  [1440, 900]
];

const PAGES = [
  {
    path: "/integrations",
    chips: "main .group-chips button",
    result: "main .growth-section:not(.is-off) [data-filter-item]:visible"
  },
  { path: "/demo", chips: "main .demo-filter button", result: "main #problems .demo-issue:visible" }
];

for (const [width, height] of VIEWPORTS) {
  for (const { path, chips, result } of PAGES) {
    test(`pressing any chip on ${path} brings its result into view, ${width}px wide`, async ({ page, isMobile }) => {
      test.skip(isMobile, "the widths are set here, phones included");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      await page.goto(`${path}?look=new`);
      const buttons = page.locator(chips);
      await expect(buttons.first()).toBeVisible();
      const count = await buttons.count();
      expect(count).toBeGreaterThan(2);
      for (const at of [...Array(count).keys()].slice(1).concat(0)) {
        const chip = buttons.nth(at);
        const label = await chip.textContent();
        await chip.click();
        await expect(chip, label).toHaveAttribute("aria-pressed", "true");
        const landed = await page.evaluate(() => window.scrollY);
        await expect(chip, label).toBeInViewport();
        await expect(page.locator(result).first(), label).toBeInViewport({ ratio: 0.5 });
        expect(await page.evaluate(() => window.scrollY), label).toBe(landed);
      }
    });
  }
}
