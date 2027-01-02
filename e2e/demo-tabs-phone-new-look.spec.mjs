import { expect, test } from "./fixtures.mjs";

const selectedTabInView = (page) =>
  page.evaluate(() => {
    const strip = document.querySelector(".demo-tablist").getBoundingClientRect();
    const tab = document.querySelector('.demo-tablist [aria-selected="true"]').getBoundingClientRect();
    return {
      inView: tab.left >= strip.left - 0.5 && tab.right <= strip.right + 0.5,
      pageScrollX: window.scrollX
    };
  });

for (const width of [320, 390]) {
  for (const section of ["rerun", "prompt"]) {
    test(`at ${width}px a link to the sample report's #${section} tab scrolls the tab strip, not the page, to show that tab`, async ({
      browser,
      baseURL
    }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
      const context = await browser.newContext({
        baseURL,
        hasTouch: true,
        isMobile: true,
        viewport: { width, height: 844 }
      });
      await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
      const page = await context.newPage();
      await page.goto(`/demo#${section}`);
      await expect(page.locator(`#tab-${section}`)).toHaveAttribute("aria-selected", "true");
      expect(await selectedTabInView(page)).toEqual({ inView: true, pageScrollX: 0 });
      await page.evaluate(() => {
        document.querySelector(".demo-tablist").scrollLeft = 0;
        window.location.hash = "#problems";
      });
      await expect(page.locator("#tab-problems")).toHaveAttribute("aria-selected", "true");
      await page.evaluate((id) => {
        window.location.hash = `#${id}`;
      }, section);
      await expect(page.locator(`#tab-${section}`)).toHaveAttribute("aria-selected", "true");
      expect(await selectedTabInView(page)).toEqual({ inView: true, pageScrollX: 0 });
      await context.close();
    });
  }
}

for (const width of [320, 390]) {
  test(`at ${width}px every sample report tab label stays on one line`, async ({ browser, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    const context = await browser.newContext({ baseURL, viewport: { width, height: 844 } });
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    const page = await context.newPage();
    await page.goto("/demo");
    await expect(page.locator("#tab-problems")).toHaveAttribute("aria-selected", "true");
    const lines = await page.locator(".demo-tablist a").evaluateAll((tabs) =>
      tabs.map((tab) => {
        const text = document.createRange();
        text.selectNodeContents(tab);
        return new Set([...text.getClientRects()].map((box) => Math.round(box.top))).size;
      })
    );
    expect(lines).toEqual([1, 1, 1, 1, 1]);
    await context.close();
  });
}
