import { test, expect } from "./fixtures.mjs";

const USE_CASES = [
  "/shopify-seo-audit",
  "/small-business-seo-audit",
  "/wordpress-seo-audit",
  "/webflow-seo-audit",
  "/rendered-vs-static-seo-audit",
  "/ai-answer-readiness",
  "/best-seo-tools-for-agencies"
];

const open = async (page, path, width) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${path}?look=new`);
  await page.evaluate(() => document.fonts.ready);
};

const boxes = (locator) =>
  locator.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { top, bottom, left, right, width } = node.getBoundingClientRect();
      return { top, bottom, left, right, width };
    })
  );

test.describe("public pages keep one layout across widths", () => {
  test("the stacked home crawl map's squares fill their row", async ({ page }) => {
    for (const width of [820, 1024, 1179]) {
      await open(page, "/", width);
      const row = page.locator(".nh .crawl-demo-row").first();
      await expect
        .poll(
          () =>
            row.evaluate(
              (node) => node.getBoundingClientRect().right - node.querySelector("canvas").getBoundingClientRect().right
            ),
          { message: `unused space at ${width}` }
        )
        .toBeLessThan(1);
    }
  });

  test("a template page's two buttons share a row on a desktop width and keep the item count whole", async ({
    page
  }) => {
    await open(page, "/templates/technical-seo-checklist", 1024);
    const buttons = page.locator("main .growth-actions .btn");
    await expect
      .poll(async () => {
        const [first, second] = await boxes(buttons);
        return Math.abs(second.top - first.top) < 1 && second.left > first.right;
      })
      .toBe(true);
    await page.setViewportSize({ width: 320, height: 900 });
    await expect
      .poll(() => page.locator("main .growth-actions .keep-whole").evaluate((node) => node.getClientRects().length))
      .toBe(1);
  });

  test("a template page shows one label above the headline", async ({ page }) => {
    await open(page, "/templates/technical-seo-checklist", 1024);
    const labels = page.locator("main > .hero :is(.eyebrow, .growth-crumbs):visible");
    await expect(labels).toHaveCount(1);
    await expect(labels).toHaveText("Templates › Free CSV template");
  });

  test("use-case pages share one headline size and keep long headlines short", async ({ page }) => {
    for (const [width, size, lines] of [
      [1440, 56, 3],
      [320, 30, 4]
    ]) {
      for (const path of USE_CASES) {
        await open(page, path, width);
        const heading = page.locator("main h1");
        await expect.poll(() => heading.evaluate((node) => getComputedStyle(node).fontSize), path).toBe(`${size}px`);
        const count = await heading.evaluate((node) =>
          Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))
        );
        expect(count, `${path} at ${width}`).toBeLessThanOrEqual(lines);
      }
    }
  });

  test("the integration diagram's connector reaches both of its nodes", async ({ page }) => {
    for (const path of ["/integrations", "/integrations/microsoft-clarity"]) {
      for (const width of [320, 390, 1440]) {
        await open(page, path, width);
        const parts = page.locator(".art-connect > :is(.art-tile, .art-wire, .art-tiles)");
        await expect
          .poll(
            async () => {
              const [from, wire, to] = await boxes(parts);
              const stacked = wire.top >= from.bottom - 1;
              const gaps = stacked
                ? [wire.top - from.bottom, to.top - wire.bottom]
                : [wire.left - from.right, to.left - wire.right];
              return Math.max(...gaps.map(Math.abs));
            },
            { message: `${path} at ${width}` }
          )
          .toBeLessThan(1);
      }
    }
  });

  test("the agency list's disclosure starts on the edge of the cards below it", async ({ page }) => {
    for (const width of [1024, 1440]) {
      await open(page, "/best-seo-tools-for-agencies", width);
      await expect
        .poll(
          async () => {
            const [note] = await boxes(page.locator("#disclosure"));
            const [cards] = await boxes(page.locator("main .tool-summary"));
            return Math.max(Math.abs(note.left - cards.left), note.right - cards.right);
          },
          { message: `at ${width}` }
        )
        .toBeLessThan(1);
    }
  });
});
