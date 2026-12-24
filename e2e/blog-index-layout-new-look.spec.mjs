import { expect, test } from "./fixtures.mjs";

const openBlog = async (browser, baseURL, width) => {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/blog");
  const boxes = await page
    .locator("main .post-row")
    .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().toJSON()));
  const band = await page
    .locator("main .post-row")
    .first()
    .evaluate((row) => row.parentElement.getBoundingClientRect().toJSON());
  return { context, page, boxes, band };
};

test("at 1440px the blog index features the latest post across the page and sets the rest out as a grid of cards", async ({
  browser,
  baseURL
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  const { context, page, boxes, band } = await openBlog(browser, baseURL, 1440);
  expect(boxes.length).toBeGreaterThanOrEqual(4);
  const [featured, ...rest] = boxes;
  expect(featured.width).toBeGreaterThanOrEqual(band.width - 1);
  expect(rest[0].y).toBeGreaterThanOrEqual(featured.y + featured.height);
  expect(rest[1].y).toBeCloseTo(rest[0].y, 0);
  expect(rest[1].x).toBeGreaterThan(rest[0].x + rest[0].width);
  expect(rest[rest.length - 1].x + rest[rest.length - 1].width).toBeGreaterThan(band.x + band.width * 0.6);
  const first = page.locator("main .post-row").first();
  await expect(first).toHaveCSS("border-top-width", "1px");
  const dates = await page.locator("main .post-row > time").evaluateAll((times) => times.map((time) => time.dateTime));
  expect(dates).toEqual([...dates].sort().reverse());
  const titleSizes = await page
    .locator("main .post-row > a")
    .evaluateAll((links) => links.map((link) => parseFloat(getComputedStyle(link).fontSize)));
  expect(titleSizes[0]).toBeGreaterThan(titleSizes[1]);
  const card = page.locator("main .post-row").nth(1);
  const cardBox = await card.boundingBox();
  await card.click({ position: { x: 16, y: cardBox.height - 16 } });
  await expect(page).toHaveURL(/\/blog\/[a-z0-9-]+$/);
  await context.close();
});

for (const width of [320, 390]) {
  test(`on a ${width}px phone the blog index stays one column with nothing off the side`, async ({
    browser,
    baseURL
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    const { context, page, boxes } = await openBlog(browser, baseURL, width);
    for (let index = 1; index < boxes.length; index += 1) {
      expect(boxes[index].y).toBeGreaterThanOrEqual(boxes[index - 1].y + boxes[index - 1].height - 1);
      expect(boxes[index].x).toBeCloseTo(boxes[0].x, 0);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await context.close();
  });
}
