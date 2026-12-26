import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const openAt = async (browser, baseURL, width, path) => {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 844 } });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto(path);
  return { context, page };
};

const oneProject = (testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");

test("the header at 320px keeps Check a page beside the name and Menu without sideways scroll", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await openAt(browser, baseURL, 320, "/pricing");
  const cta = page.locator(".site-header .header-cta");
  await expect(cta).toBeVisible();
  await expect(cta).toHaveText("Check a page");
  const brand = await page.locator(".site-header .brand").boundingBox();
  const button = await cta.boundingBox();
  const menu = await page.locator(".site-header .site-menu-button").boundingBox();
  expect(button.x).toBeGreaterThanOrEqual(brand.x + brand.width);
  expect(menu.x).toBeGreaterThanOrEqual(button.x + button.width);
  expect(menu.x + menu.width).toBeLessThanOrEqual(320);
  expect(button.height).toBeLessThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});

for (const width of [320, 390]) {
  test(`a tool's Example and Clear stay on its heading row at ${width}px`, async ({ browser, baseURL }, testInfo) => {
    oneProject(testInfo);
    for (const slug of [
      "redirect-checker",
      "http-header-checker",
      "indexability-checker",
      "ai-crawler-checker",
      "structured-data-validator",
      "core-web-vitals",
      "meta-tags"
    ]) {
      const { context, page } = await openAt(browser, baseURL, width, `/tools/${slug}`);
      const head = page.locator(".tool-panel-head").first();
      const heading = await head.locator("h2").boundingBox();
      const panel = await head.boundingBox();
      for (const name of ["Example", "Clear"]) {
        const box = await head.getByRole("button", { name }).boundingBox();
        expect(box.y, `${slug} ${name}`).toBeLessThan(heading.y + heading.height);
        expect(box.y + box.height, `${slug} ${name}`).toBeGreaterThan(heading.y);
        expect(box.x, `${slug} ${name}`).toBeGreaterThanOrEqual(heading.x + heading.width);
        expect(box.x + box.width, `${slug} ${name}`).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
      }
      await context.close();
    }
  });
}

for (const width of [820, 1440]) {
  test(`the other comparisons wrap from one left edge under their label at ${width}px`, async ({
    browser,
    baseURL
  }, testInfo) => {
    oneProject(testInfo);
    const { context, page } = await openAt(browser, baseURL, width, "/vs/screaming-frog");
    const row = page.locator("main p.dot-links", { hasText: "Other comparisons:" });
    const label = await row.locator(".dot-label").boundingBox();
    const items = await row.locator(".dot-item").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return { left: box.left, top: box.top };
      })
    );
    expect(items[0].top).toBeGreaterThanOrEqual(label.y + label.height - 1);
    const starts = [...new Set(items.map((item) => Math.round(item.top)))].map((top) =>
      Math.round(Math.min(...items.filter((item) => Math.round(item.top) === top).map((item) => item.left)))
    );
    expect(new Set(starts).size).toBe(1);
    expect(Math.abs(starts[0] - label.x)).toBeLessThanOrEqual(1);
    await context.close();
  });
}

test("a template preview keeps each status on one line at 820px", async ({ browser, baseURL }, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await openAt(browser, baseURL, 820, "/templates/technical-seo-checklist");
  const lines = await page.locator("main .csv-table td", { hasText: "Not started" }).evaluateAll((cells) =>
    cells.map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return range.getClientRects().length;
    })
  );
  expect(lines.length).toBeGreaterThan(0);
  expect(Math.max(...lines)).toBe(1);
  await context.close();
});

test("the issue library offers the full check list under its lead, not in a section of its own", async ({
  browser,
  baseURL
}, testInfo) => {
  oneProject(testInfo);
  const { context, page } = await openAt(browser, baseURL, 1440, "/issues");
  const link = page.getByRole("main").getByRole("link", { name: /^See all \d+ checks/ });
  await expect(link).toHaveCount(1);
  await expect(page.locator("main > .hero").getByRole("link", { name: /^See all \d+ checks/ })).toBeVisible();
  await context.close();
});
