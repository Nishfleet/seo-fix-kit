import AxeBuilder from "@axe-core/playwright";
import { proofCaseHtml } from "../worker/routes/pages.js";
import { summarizeOwnHistory } from "../worker/lib/own-score-history.js";
import { expect, test } from "./fixtures.mjs";

const TOUCH = (width, height = 900) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });
const DESK = (width, height = 900) => ({ viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

test("every comparison's Which to pick fold shows a plus when closed and a minus when open", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/vs");
  const summaries = page.locator("main details.compare-pick > summary");
  expect(await summaries.count()).toBeGreaterThanOrEqual(10);
  const sign = (node) => getComputedStyle(node, "::after").content;
  expect(
    new Set(await summaries.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node, "::after").content)))
  ).toEqual(new Set(['"+"']));
  const first = summaries.first();
  const row = await first.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const parent = node.parentElement.getBoundingClientRect();
    return { display: getComputedStyle(node).display, right: Math.round(parent.right - box.right) };
  });
  expect(row).toEqual({ display: "flex", right: 0 });
  await first.click();
  expect(await first.evaluate(sign)).toBe('"−"');
  await context.close();

  const touch = await newLook(browser, baseURL, TOUCH(390));
  await touch.page.goto("/vs");
  const height = await touch.page
    .locator("main details.compare-pick > summary")
    .first()
    .evaluate((node) => node.getBoundingClientRect().height);
  expect(height).toBeGreaterThanOrEqual(44);
  await touch.context.close();
});

const HISTORY = summarizeOwnHistory([
  { day: "2026-11-02", score: 81, findings: 9 },
  { day: "2026-11-12", score: 84, findings: 7 },
  { day: "2026-11-24", score: 72, findings: 14 },
  { day: "2026-12-10", score: 92, findings: 3 },
  { day: "2026-12-23", score: 95, findings: 2 }
]);

async function proofWithHistory(page) {
  await page.route("**/proof", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const section = proofCaseHtml("", null, [], { newLook: true }, HISTORY).match(
      /<section class="receipt own-history"[\s\S]*?<\/section>/
    )[0];
    const anchor = html.indexOf("<section>\n        <h2>How to read this page</h2>");
    expect(anchor).toBeGreaterThan(0);
    await route.fulfill({ response, body: html.slice(0, anchor) + section + html.slice(anchor) });
  });
  await page.goto("/proof");
}

test("the case study's own daily audits get a section heading like the page's others and prose at reading width", async ({
  browser,
  baseURL
}) => {
  for (const options of [DESK(1440), TOUCH(390)]) {
    const { context, page } = await newLook(browser, baseURL, options);
    await proofWithHistory(page);
    const region = page.getByRole("region", { name: "Our own site, audited every day", exact: true });
    await expect(region).toBeVisible();
    const style = (node) => {
      const css = getComputedStyle(node);
      return {
        size: css.fontSize,
        weight: css.fontWeight,
        tracking: css.letterSpacing,
        transform: css.textTransform,
        color: css.color
      };
    };
    const heading = await region.getByRole("heading", { level: 2 }).evaluate(style);
    const sibling = await page.getByRole("heading", { level: 2, name: "How to read this page" }).evaluate(style);
    expect(heading).toEqual(sibling);
    expect(parseFloat(heading.size)).toBeGreaterThanOrEqual(20);
    const prose = await region.locator(":scope > p").boundingBox();
    expect(prose.width).toBeLessThanOrEqual(680);
    await context.close();
  }
});

test("no issue library section ends on a lone card next to an empty cell", async ({ browser, baseURL }) => {
  for (const width of [1024, 1440]) {
    const { context, page } = await newLook(browser, baseURL, DESK(width));
    await page.goto("/issues");
    const lone = await page.locator("main ul.issue-cards").evaluateAll((lists) =>
      lists.flatMap((list) => {
        const rows = new Map();
        for (const item of list.children) {
          const box = item.getBoundingClientRect();
          const y = Math.round(box.top);
          rows.set(y, [...(rows.get(y) || []), box.width]);
        }
        const width = list.getBoundingClientRect().width;
        return [...rows.values()]
          .filter((row) => row.length === 1 && row[0] < width - 2)
          .map(() => `${list.closest("section").id}: ${list.children.length} cards`);
      })
    );
    expect(lone).toEqual([]);
    await context.close();
  }
});

async function cardsOpenTheirPage(page, path, selector) {
  await page.goto(path);
  const cards = page.locator(selector);
  expect(await cards.count()).toBeGreaterThan(0);
  const card = cards.first();
  await expect(card.locator("a")).toHaveCount(1);
  const href = await card.locator("a").getAttribute("href");
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  await page.mouse.click(box.x + box.width - 6, box.y + box.height - 6);
  await expect(page).toHaveURL(href);
}

test("a whole issue or help card, not just its title, opens its page", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await cardsOpenTheirPage(page, "/issues", "main .issue-cards > li");
  await cardsOpenTheirPage(page, "/issues/internal-links", "main .issue-cards > li");
  await cardsOpenTheirPage(page, "/docs/first-audit", "main .help-cards.related-list > li");

  await page.goto("/issues");
  const card = page.locator("main .issue-cards > li").first();
  const rest = await card.evaluate((node) => getComputedStyle(node).borderTopColor);
  await card.hover();
  await expect.poll(() => card.evaluate((node) => getComputedStyle(node).borderTopColor)).not.toBe(rest);
  await context.close();
});

test("the free tools' Example and Clear buttons show a border and a fill at rest, like the secondary buttons", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  await page.goto("/tools/utm-builder");
  for (const name of ["Example", "Clear"]) {
    const look = await page.getByRole("button", { name, exact: true }).evaluate((node) => {
      const css = getComputedStyle(node);
      return { fill: css.backgroundColor, border: css.borderTopColor, width: css.borderTopWidth };
    });
    expect(look).toEqual({ fill: "rgb(255, 255, 255)", border: "rgb(219, 226, 235)", width: "1px" });
  }
  await context.close();
});

test("the agency tools summary's scroll box has a name of its own, apart from its section's", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/best-seo-tools-for-agencies");
  await expect(page.getByRole("region", { name: "At a glance", exact: true })).toHaveAttribute("id", "at-a-glance");
  await expect(page.getByRole("region", { name: "At a glance table, scrolls sideways", exact: true })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withRules(["landmark-unique"]).analyze();
  expect(violations.map((violation) => violation.nodes.map((node) => node.target))).toEqual([]);
  await context.close();
});

test("template cards read at the 15px card text with 13px tags", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/templates");
  const sizes = (selector) =>
    page.locator(selector).evaluateAll((nodes) => [...new Set(nodes.map((node) => getComputedStyle(node).fontSize))]);
  expect(await sizes("main .growth-card p")).toEqual(["15px"]);
  expect(await sizes("main .growth-card .growth-tag")).toEqual(["13px"]);
  await context.close();
});

test("the support headline is 40px wherever the two columns show", async ({ browser, baseURL }) => {
  for (const width of [1100, 1179, 1440]) {
    const { context, page } = await newLook(browser, baseURL, DESK(width));
    await page.goto("/support");
    const h1 = await page.locator("main h1").evaluate((node) => getComputedStyle(node).fontSize);
    expect(`${width}: ${h1}`).toBe(`${width}: 40px`);
    await context.close();
  }
});

for (const motion of ["reduce", "no-preference"]) {
  test(`on a phone the home crawl map shows three sections and folds the rest behind See all sections (motion ${motion})`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, { ...TOUCH(390, 844), reducedMotion: motion });
    await page.goto("/?look=new");
    const demo = page.locator(".nh .crawl-demo");
    await expect(demo.locator(".crawl-demo-row").first()).toBeVisible();
    const rows = demo.locator(".crawl-demo-row");
    await expect(rows).toHaveCount(7);
    expect(await rows.evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).length)).toBe(3);
    await expect(demo.locator(".crawl-demo-legend")).toBeHidden();
    await expect(demo.locator(".crawl-demo-fix")).toBeVisible();
    const card = await demo.locator(".crawl-demo-card").boundingBox();
    expect(card.height).toBeLessThan(600);
    const more = page.getByRole("button", { name: "See all sections of the crawl map" });
    await expect(more).toHaveAttribute("aria-expanded", "false");
    expect((await more.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await more.click();
    await expect(page.getByRole("button", { name: "Show fewer sections of the crawl map" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    expect(await rows.evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).length)).toBe(7);
    await expect(demo.locator(".crawl-demo-legend")).toBeVisible();
    const drawn = await rows
      .last()
      .locator("canvas")
      .evaluate((node) => node.width > 0 && node.height > 0);
    expect(drawn).toBe(true);
    await context.close();
  });
}

test("on a wide screen the home crawl map shows every section and no See all sections button", async ({
  browser,
  baseURL
}) => {
  for (const motion of ["reduce", "no-preference"]) {
    const { context, page } = await newLook(browser, baseURL, { ...DESK(1440), reducedMotion: motion });
    await page.goto("/?look=new");
    const rows = page.locator(".nh .crawl-demo-row");
    await expect(rows.first()).toBeVisible();
    expect(await rows.evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).length)).toBe(7);
    await expect(page.locator(".nh .crawl-demo-legend")).toBeVisible();
    await expect(page.locator(".nh .crawl-demo-more")).toBeHidden();
    await expect(page.locator(".nh .crawl-demo > figcaption")).toBeVisible({ visible: motion !== "reduce" });
    await context.close();
  }
});
