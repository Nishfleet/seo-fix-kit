import { expect, test } from "./fixtures.mjs";

const phone = (width, height = 700) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

const linesOf = (locator) =>
  locator.evaluate((node) => {
    const lines = new Map();
    const walker = document.createTreeWalker(node, window.NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode())
      for (const word of text.textContent.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const top = Math.round(range.getBoundingClientRect().top);
        lines.set(top, [...(lines.get(top) || []), word[0]]);
      }
    return [...lines.values()];
  });

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

test("the folded endpoint list keeps all four borders below the sidebar's width", async ({ browser, baseURL }) => {
  for (const width of [320, 390, 820, 1000]) {
    const { context, page } = await newLook(browser, baseURL, phone(width));
    await page.goto("/docs/api");
    const widths = await page.locator("details.api-jump").evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth];
    });
    expect(widths, `${width}px`).toEqual(["1px", "1px", "1px", "1px"]);
    await context.close();
  }
});

test("on a 320px phone the home headline takes five lines at most and both scores share one line", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, phone(320));
  await page.goto("/");
  const lines = await page
    .locator("main h1")
    .evaluate((node) =>
      Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))
    );
  expect(lines).toBeLessThanOrEqual(5);
  const before = await page.locator(".crawl-demo-delta").boundingBox();
  const after = await page.locator(".crawl-demo-score strong").boundingBox();
  expect(before.x + before.width).toBeLessThanOrEqual(after.x);
  expect(before.y).toBeLessThan(after.y + after.height);
  expect(before.y + before.height).toBeGreaterThan(after.y);
  await context.close();
});

test("a live tool's lead is read where it is seen, before the form or after it", async ({ browser, baseURL }) => {
  for (const width of [320, 390, 820, 1440]) {
    const { context, page } = await newLook(browser, baseURL, phone(width, 900));
    for (const slug of ["redirect-checker", "indexability-checker", "core-web-vitals"]) {
      await page.goto(`/tools/${slug}`);
      const where = `${slug} at ${width}px`;
      await expect(page.locator("main .lead").filter({ visible: true }), where).toHaveCount(1);
      const order = await page.evaluate(() => {
        const lead = [...document.querySelectorAll("main .lead")].find((node) => node.getClientRects().length);
        const form = document.querySelector("main .tool-workspace");
        return {
          read: Boolean(lead.compareDocumentPosition(form) & window.Node.DOCUMENT_POSITION_FOLLOWING),
          seen: lead.getBoundingClientRect().top < form.getBoundingClientRect().top
        };
      });
      expect(order.read, where).toBe(order.seen);
      expect(order.seen, where).toBe(width > 360);
    }
    await context.close();
  }
});

test("on a 320px phone the latest post's read time stays on one line", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, phone(320));
  await page.goto("/blog");
  const read = page.locator("main .post-row .post-read").first();
  expect(await linesOf(read)).toHaveLength(1);
  await context.close();
});

test("integration filter chips start on the search box's edge, and all of them show on a 320px phone", async ({
  browser,
  baseURL
}) => {
  for (const width of [320, 390]) {
    const { context, page } = await newLook(browser, baseURL, phone(width));
    await page.goto("/integrations");
    const chips = page.locator("main .group-chips > button");
    const search = await page.getByRole("searchbox", { name: "Find a tool you use" }).boundingBox();
    await expect(chips.first()).toBeVisible();
    expect(Math.abs((await chips.first().boundingBox()).x - search.x), `${width}px`).toBeLessThanOrEqual(1);
    if (width === 320)
      for (const chip of await chips.all()) {
        const box = await chip.boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(search.x + search.width + 1);
      }
    await context.close();
  }
});

test("the technical checklist template says its interactive list is the shorter one", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, phone(390));
  await page.goto("/templates/technical-seo-checklist");
  const links = page.locator("main a[href$='/tools/seo-checklist']");
  await expect(links).toHaveText(["Try the shorter interactive checklist", "Try the shorter interactive checklist"]);
  await context.close();
});

test("on a 320px phone a wrapped plan button keeps two words or more on each line", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, phone(320));
  await page.goto("/pricing");
  for (const button of await page.locator("main .plan > a.btn").all())
    for (const line of await linesOf(button)) expect(line.length).toBeGreaterThanOrEqual(2);
  expect(await linesOf(page.locator(".site-header .header-cta"))).toHaveLength(1);
  await context.close();
});
