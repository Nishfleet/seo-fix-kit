import { expect, test } from "./fixtures.mjs";

const PAGES = [
  "/privacy",
  "/terms",
  "/dpa",
  "/security",
  "/accessibility",
  "/methodology",
  "/seo-myths",
  "/shopify-seo-audit",
  "/blog/soft-404-errors",
  "/docs/first-audit",
  "/docs/api-keys",
  "/docs/monitoring-and-alerts"
];
const WIDTHS = [320, 390, 820, 1024, 1440];

const short = (page, least) =>
  page.evaluate((min) => {
    for (const details of document.querySelectorAll("details.toc-jump, details.help-jump")) details.open = true;
    const links = [
      ...document.querySelectorAll('nav[aria-label="On this page"] a, details.help-jump a[href^="#"]')
    ].filter((link) => link.getClientRects().length);
    return {
      seen: links.length,
      small: links
        .filter((link) => link.getBoundingClientRect().height < min - 0.5)
        .map((link) => `${link.textContent.trim()}: ${link.getBoundingClientRect().height}`)
    };
  }, least);

for (const [pointer, touch, least] of [
  ["a mouse", false, 24],
  ["a finger", true, 44]
])
  test(`On this page links are at least ${least}px tall for ${pointer}`, async ({ browser, baseURL }) => {
    test.slow();
    const context = await browser.newContext({ baseURL, hasTouch: touch, viewport: { width: 1024, height: 768 } });
    const page = await context.newPage();
    const seenOn = new Set();
    const wrong = [];
    for (const path of PAGES) {
      await page.goto(`${path}?look=new`);
      expect(await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches)).toBe(touch);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 768 });
        const { seen, small } = await short(page, least);
        if (seen) seenOn.add(path);
        if (small.length) wrong.push(`${path} at ${width}: ${small.join("; ")}`);
      }
    }
    await context.close();
    expect(wrong).toEqual([]);
    expect([...seenOn]).toEqual(expect.arrayContaining(["/privacy", "/terms", "/dpa", "/security", "/seo-myths"]));
  });
