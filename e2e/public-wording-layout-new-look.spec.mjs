import { GLOSSARY } from "../shared/glossary.js";
import { HELP_PATHS } from "../shared/help-articles.js";
import { ISSUE_LIBRARY } from "../shared/issue-library.js";
import { INTEGRATIONS } from "../shared/integrations-catalog.js";
import { ROOT_PUBLIC_PATHS } from "../shared/root-sitemap.js";
import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

test.beforeEach(async ({ isMobile }) => {
  test.skip(isMobile, "each test sets its own width, so one project is enough");
});

const PAGES = [
  ...new Set([
    ...ROOT_PUBLIC_PATHS,
    ...HELP_PATHS,
    ...GLOSSARY.map((entry) => `/glossary/${entry.slug}`),
    ...ISSUE_LIBRARY.map((entry) => `/issues/${entry.slug}`),
    ...INTEGRATIONS.map((item) => `/integrations/${item.slug}`)
  ])
];
const WIDTHS = [320, 390, 820, 1024, 1440];
const SHARDS = 4;

const standaloneShortLinks = () =>
  [...document.querySelectorAll("main a")].flatMap((link) => {
    const label = link.textContent.trim();
    if (!label || label.length > 24 || getComputedStyle(link).display !== "inline") return [];
    let block = link.parentElement;
    while (getComputedStyle(block).display === "inline") block = block.parentElement;
    const before = document.createRange();
    before.setStart(block, 0);
    before.setEndBefore(link);
    const after = document.createRange();
    after.setStartAfter(link);
    after.setEnd(block, block.childNodes.length);
    const alone = /(^|[.·?!:])$/.test(before.toString().trim()) && /^([.·]|$)/.test(after.toString().trim());
    if (!alone) return [];
    const lines = new Set([...link.getClientRects()].map((box) => Math.round(box.top)));
    return [{ label, lines: lines.size }];
  });

for (let shard = 0; shard < SHARDS; shard += 1) {
  test(`a short link that stands on its own never breaks across two lines, pages ${shard + 1} of ${SHARDS}`, async ({
    page
  }) => {
    test.setTimeout(180_000);
    await page.context().addCookies([{ name: "sfk_look", value: "new", url: test.info().project.use.baseURL }]);
    const broken = [];
    for (const path of PAGES.filter((_, index) => index % SHARDS === shard)) {
      await page.setViewportSize({ width: WIDTHS[0], height: 900 });
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      if (!(await page.evaluate(standaloneShortLinks)).length) continue;
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        for (const link of await page.evaluate(standaloneShortLinks))
          if (link.lines > 1) broken.push(`${path} at ${width}: ${link.label}`);
      }
    }
    expect(broken).toEqual([]);
  });
}

test("on a wide screen the prompt library's rows run to the page's right edge", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/ai-prompts?look=new");
  await page.evaluate(() => document.fonts.ready);
  const gaps = () =>
    page.evaluate(() => {
      const edge = document.querySelector("main > .hero, main > .enter").getBoundingClientRect().right;
      return [...document.querySelectorAll("main .prompt-list")].map((list) => {
        const heading = list.parentElement.querySelector("h2").getBoundingClientRect();
        const box = list.getBoundingClientRect();
        return { short: Math.round(edge - box.right), beside: box.left >= heading.right };
      });
    });
  await expect.poll(async () => (await gaps()).every((gap) => gap.short <= 1 && gap.beside)).toBe(true);
  expect((await gaps()).length).toBeGreaterThan(3);
});

test("on a wide screen the prompt library's connect heading sits beside its instructions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/ai-prompts?look=new");
  await page.evaluate(() => document.fonts.ready);
  const places = () =>
    page.locator("main .prompt-connect").evaluate((section) => {
      const heading = section.querySelector("h2").getBoundingClientRect();
      const text = section.querySelector("p").getBoundingClientRect();
      return { level: Math.abs(Math.round(text.top - heading.top)) <= 12, beside: text.left >= heading.right };
    });
  await expect.poll(places).toEqual({ level: true, beside: true });
});
