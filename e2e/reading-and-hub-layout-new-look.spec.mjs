import { expect, test } from "./fixtures.mjs";

const TOUCH = (width, height = 844) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });
const DESK = (width, height = 900) => ({ viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

test("at 1440px a blog post lists its own headings in a sticky On this page column, and its closing box is no wider than the article", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/blog/robots-txt-mistakes");
  const toc = page.getByRole("navigation", { name: "On this page" });
  await expect(toc).toBeVisible();
  const headings = await page.locator("main .legal-body .band > h2").allTextContents();
  expect(headings.length).toBeGreaterThanOrEqual(3);
  expect(await toc.locator("a").allTextContents()).toEqual(headings);
  const box = await page.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    return {
      article: rect("main .legal-body").toJSON(),
      toc: rect("main .legal-toc").toJSON(),
      end: rect("main > .site-cta").toJSON()
    };
  });
  expect(box.toc.left).toBeGreaterThan(box.article.right + 32);
  expect(box.end.width).toBeLessThanOrEqual(box.article.width + 1);
  expect(Math.round(box.end.left)).toBe(Math.round(box.article.left));
  await page.locator("main .legal-body .band > h2").last().scrollIntoViewIfNeeded();
  const top = await toc.evaluate((node) => node.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(200);
  await toc.getByRole("link", { name: headings[1] }).click();
  await expect(page).toHaveURL(/#section-2$/);
  await context.close();
});

test("on a phone a blog post keeps one column with no contents list beside it", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  await page.goto("/blog/soft-404-errors");
  await expect(page.locator("main .legal-toc")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await context.close();
});

test("from 1200px the API reference's Start here sets the SDK install snippet in the code column beside its text, and stacks below that", async ({
  browser,
  baseURL
}) => {
  const measure = (page) =>
    page.evaluate(() => {
      const start = document.querySelector("#start");
      const text = start.querySelector(":scope > p").getBoundingClientRect();
      const code = start.querySelector(":scope > .code-wrap").getBoundingClientRect();
      const pre = start.querySelector(":scope > .code-wrap pre");
      return {
        beside: code.left >= text.right + 16 && code.top < text.bottom,
        stacked: Math.round(code.left) === Math.round(text.left) && code.top >= text.bottom,
        whole: pre.scrollWidth <= pre.clientWidth
      };
    });
  for (const [width, layout] of [
    [1440, "beside"],
    [1280, "beside"],
    [1024, "stacked"]
  ]) {
    const { context, page } = await newLook(browser, baseURL, DESK(width));
    await page.goto("/docs/api");
    const shape = await measure(page);
    expect(shape[layout], `${width}px`).toBe(true);
    expect(shape.whole, `${width}px`).toBe(true);
    await context.close();
  }
});

test("the home hero picture paints at full strength as soon as it appears, with no fade-in", async ({
  browser,
  baseURL
}) => {
  for (const viewport of [TOUCH(390), DESK(1024)]) {
    const { context, page } = await newLook(browser, baseURL, { ...viewport, reducedMotion: "no-preference" });
    await page.goto("/");
    await page.waitForFunction(() => document.querySelector(".nh .home-hero-map .crawl-demo-card"));
    const map = await page.locator(".nh .home-hero-map").evaluate((node) => ({
      opacity: getComputedStyle(node).opacity,
      fades: node.getAnimations().length
    }));
    expect(map).toEqual({ opacity: "1", fades: 0 });
    await context.close();
  }
});

test("on a phone the home crawl map's fix code wraps whole at 13px instead of being cut at the card's edge", async ({
  browser,
  baseURL
}) => {
  for (const width of [320, 390]) {
    const { context, page } = await newLook(browser, baseURL, TOUCH(width));
    await page.goto("/");
    const pre = page.locator(".nh .crawl-demo-fix pre");
    await pre.scrollIntoViewIfNeeded();
    const code = await pre.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return {
        size: parseFloat(getComputedStyle(node).fontSize),
        cut: node.scrollWidth > node.clientWidth,
        inside: [...node.querySelectorAll("ins")].every((line) =>
          [...line.getClientRects()].every((rect) => rect.right <= box.right + 0.5)
        ),
        signs: [...node.querySelectorAll("ins")].map((line) => line.textContent.trim().charAt(0))
      };
    });
    expect(code, `${width}px`).toEqual({ size: 13, cut: false, inside: true, signs: ["+", "+"] });
    await context.close();
  }
});

test("on a phone the help center's section links sit in one row that scrolls sideways and fades at its edge", async ({
  browser,
  baseURL
}) => {
  for (const width of [320, 390]) {
    const { context, page } = await newLook(browser, baseURL, TOUCH(width));
    await page.goto("/docs");
    const row = page.locator("main .help-sections ul");
    await expect(row).toBeVisible();
    const shape = await row.evaluate((node) => ({
      rows: new Set([...node.children].map((item) => Math.round(item.getBoundingClientRect().top))).size,
      height: node.getBoundingClientRect().height,
      scrolls: node.scrollWidth > node.clientWidth,
      fade: getComputedStyle(node).maskImage !== "none",
      page: document.documentElement.scrollWidth
    }));
    expect(shape.rows, `${width}px`).toBe(1);
    expect(shape.height, `${width}px`).toBeLessThan(64);
    expect(shape.scrolls && shape.fade, `${width}px`).toBe(true);
    expect(shape.page, `${width}px`).toBeLessThanOrEqual(width);
    const last = row.locator("li").last().locator("a");
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await context.close();
  }
});

test("from 761px to 1023px the blog index lists the posts after the featured one as wide cards, guide list beside the title", async ({
  browser,
  baseURL
}) => {
  for (const width of [820, 1000]) {
    const { context, page } = await newLook(browser, baseURL, DESK(width));
    await page.goto("/blog");
    const featured = await page.locator("main .post-grid > .post-row").first().boundingBox();
    const cards = page.locator("main .post-grid > .post-row:not(:first-child)");
    expect(await cards.count()).toBeGreaterThan(1);
    for (const card of await cards.all()) {
      const [box, cover, title] = await Promise.all([
        card.boundingBox(),
        card.locator(".post-cover").boundingBox(),
        card.locator(":scope > a").boundingBox()
      ]);
      expect(Math.abs(box.width - featured.width), `${width}px`).toBeLessThanOrEqual(2);
      expect(title.x, `${width}px`).toBeGreaterThan(cover.x + cover.width);
      expect(title.width, `${width}px`).toBeGreaterThan(300);
    }
    await context.close();
  }
});

test("security and methodology set running text at the legal pages' reading size, in the page's ink", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  const running = "main :is(.legal-body, .band) > p:not([class]), main :is(.legal-body, .band) > :is(ul, ol) > li";
  const styles = async (path) => {
    await page.goto(path);
    return page
      .locator(running)
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.getClientRects().length && !node.closest(".hero, .site-end, .faq"))
          .map((node) => `${getComputedStyle(node).fontSize} ${getComputedStyle(node).color}`)
      );
  };
  const privacy = new Set(await styles("/privacy"));
  expect(privacy.size).toBe(1);
  for (const path of ["/security", "/methodology"]) {
    const found = await styles(path);
    expect(found.length, path).toBeGreaterThan(5);
    expect(new Set(found), path).toEqual(privacy);
  }
  await context.close();
});

test("at 1440px no comparison list ends on one card stretched across the row", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  for (const path of ["/vs"]) {
    await page.goto(path);
    const lists = await page.locator("main .compare-blocks").evaluateAll((nodes) =>
      nodes.map((list) => {
        const rows = new Map();
        for (const card of list.children) {
          const box = card.getBoundingClientRect();
          rows.set(Math.round(box.top), [...(rows.get(Math.round(box.top)) || []), box.width]);
        }
        return [...rows.values()];
      })
    );
    expect(lists.length, path).toBeGreaterThan(0);
    for (const rows of lists) {
      if (rows.flat().length < 2) continue;
      const narrowest = Math.min(...rows.flat());
      expect(rows.at(-1).length, `${path}: ${rows.map((row) => row.length).join("+")}`).toBeGreaterThanOrEqual(2);
      expect(Math.max(...rows.at(-1)), path).toBeLessThanOrEqual(narrowest * 1.6);
    }
  }
  await context.close();
});

test("the tools hub opens on one action, Find a tool, and offers the page check once, at the end", async ({
  browser,
  baseURL
}) => {
  for (const viewport of [DESK(1440), TOUCH(390)]) {
    const { context, page } = await newLook(browser, baseURL, viewport);
    await page.goto("/tools");
    const filter = page.locator("main .list-filter input");
    await expect(filter).toBeVisible();
    const first = await page.locator("main :is(input, textarea, select):visible").first().getAttribute("placeholder");
    expect(first).toBe("Find a tool");
    const checks = page.locator("main form[action$='/check']");
    await expect(checks).toHaveCount(1);
    await expect(checks.locator("xpath=ancestor::section[contains(@class, 'site-cta')]")).toHaveCount(1);
    await filter.fill("robots");
    const rows = page.locator("main .tools-category .row-list > li[data-filter-item]:visible");
    await expect(rows.filter({ hasText: "Robots.txt generator" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Word counter" })).toHaveCount(0);
    await context.close();
  }
});

test("the tools hub's closing page check takes a bare domain to the page check", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/tools");
  const field = page.locator("main .site-cta input[name='url']");
  await field.fill("example.com");
  await field.press("Enter");
  await expect(page).toHaveURL(/\/check\?url=example\.com$/);
  await context.close();
});
