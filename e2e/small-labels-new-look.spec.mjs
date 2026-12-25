import { expect, test } from "./fixtures.mjs";

const smallest = (page, selector) =>
  page.evaluate(
    (css) =>
      Math.min(...[...document.querySelectorAll(css)].map((node) => parseFloat(getComputedStyle(node).fontSize))),
    selector
  );

const lowestContrast = (page, selector) =>
  page.locator(selector).evaluateAll((nodes) => {
    const parse = (colour) => (colour.match(/[\d.]+/g) || []).map(Number);
    const light = (rgb) =>
      rgb
        .map((value) => value / 255)
        .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const backdrop = (node) => {
      const layers = [];
      for (let at = node; at; at = at.parentElement) {
        const colour = parse(getComputedStyle(at).backgroundColor);
        if (colour.length === 3 || colour[3] === 1) {
          let rgb = colour.slice(0, 3);
          for (const layer of layers.reverse())
            rgb = rgb.map((value, index) => value * (1 - layer[3]) + layer[index] * layer[3]);
          return rgb;
        }
        if (colour[3] > 0) layers.push(colour);
      }
      return layers
        .reverse()
        .reduce(
          (rgb, layer) => rgb.map((value, index) => value * (1 - layer[3]) + layer[index] * layer[3]),
          [255, 255, 255]
        );
    };
    return Math.min(
      ...nodes.map((node) => {
        const [text, back] = [light(parse(getComputedStyle(node).color).slice(0, 3)), light(backdrop(node))];
        return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
      })
    );
  });

test("grey labels on a tool's green result and on the status banner reach 4.5:1 contrast", async ({ page }) => {
  await page.goto("/tools/robots-txt-tester?look=new");
  await page.getByRole("button", { name: "Example" }).first().click();
  await expect(page.locator("main .verdict dt").first()).toBeVisible();
  expect(await lowestContrast(page, "main .verdict dt")).toBeGreaterThanOrEqual(4.5);
  await page.goto("/status?look=new");
  await expect(page.locator("main .status-head time")).toBeVisible();
  expect(await lowestContrast(page, "main .status-head time")).toBeGreaterThanOrEqual(4.5);
});

for (const width of [390, 1440]) {
  test.describe(`labels in the new look at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("tool note tags, code file names and search preview captions are at least 13px", async ({
      page
    }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
      await page.goto("/tools/serp-preview?look=new");
      await expect(page.locator(".serp figcaption").first()).toBeVisible();
      expect(await smallest(page, ".serp figcaption")).toBeGreaterThanOrEqual(13);
      await page.goto("/tools/robots-txt?look=new");
      await expect(page.locator(".note-tag").first()).toBeVisible();
      expect(await smallest(page, ".note-tag")).toBeGreaterThanOrEqual(13);
      await expect(page.locator(".tool-code-bar > span:first-child").first()).toBeVisible();
      expect(await smallest(page, ".tool-code-bar > span:first-child")).toBeGreaterThanOrEqual(13);
    });

    test("the API reference's method badges, copy buttons and endpoint counts are at least 13px", async ({
      page
    }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
      await page.goto("/docs/api?look=new");
      await expect(page.locator("main .api-method").first()).toBeAttached();
      for (const selector of ["main .api-method", "main .code-copy", "main .side-count"])
        expect(await smallest(page, selector), selector).toBeGreaterThanOrEqual(13);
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
