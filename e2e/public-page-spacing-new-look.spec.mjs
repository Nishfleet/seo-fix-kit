import { expect, test } from "./fixtures.mjs";

test.describe("public page spacing in the new look", () => {
  test.use({ allowFailedRequests: true });
  test.beforeEach(async ({ context, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  });

  const left = (page, selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((node) => node.getBoundingClientRect().left);

  for (const [width, expected] of [
    [820, 41],
    [1024, 51],
    [1280, 72],
    [1440, 152]
  ]) {
    test(`at ${width}px the side margin grows with the window and the header, heading and footer line up`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["/pricing", "/security", "/issues/broken-links"]) {
        await page.goto(path);
        const brand = await left(page, ".site-header .brand");
        expect(Math.abs(brand - expected), path).toBeLessThanOrEqual(1);
        expect(Math.abs((await left(page, "main h1")) - brand), path).toBeLessThanOrEqual(1);
        expect(Math.abs((await left(page, ".site-foot .brand")) - brand), path).toBeLessThanOrEqual(1);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, path).toBeLessThanOrEqual(0);
      }
    });
  }

  test("the security page lists its sections beside the text on a wide screen, and each entry jumps to its section", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/security");
    const toc = page.locator("main nav.legal-toc[aria-label='On this page']");
    await expect(toc).toBeVisible();
    const headings = page.locator("main .legal-body h2");
    const links = toc.locator("a");
    await expect(links).toHaveCount(await headings.count());
    expect(await links.count()).toBeGreaterThanOrEqual(6);
    const column = await page.locator("main .legal-body").boundingBox();
    const side = await toc.boundingBox();
    expect(side.x).toBeGreaterThan(column.x + column.width);
    const last = links.last();
    const target = (await last.getAttribute("href")).slice(1);
    await last.click();
    await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(toc).toBeHidden();
  });

  for (const width of [390, 1440]) {
    test(`at ${width}px an issue page's first heading under the hero adds no gap on top of the section's own padding`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/issues/broken-links");
      const gap = await page.locator("main .issue-body").evaluate((section) => {
        const heading = section.querySelector(":scope > h2");
        const padding = parseFloat(getComputedStyle(section).paddingTop);
        return heading.getBoundingClientRect().top - section.getBoundingClientRect().top - padding;
      });
      expect(gap).toBeLessThanOrEqual(1);
    });
  }

  test("inside a severity group the sample report's rows leave the severity to the heading on screen and to screen readers", async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/demo");
    const group = page.locator("main .demo-group[data-severity='warning']");
    await expect(group.locator("h3")).toContainText("Warning");
    const badge = group.locator(".demo-issue > summary .demo-sev").first();
    await expect(badge).toHaveText(/warning/i);
    const box = await badge.boundingBox();
    expect(box.width).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(1);
    await expect(group.locator(".demo-issue-title").first()).toBeVisible();
  });
});
