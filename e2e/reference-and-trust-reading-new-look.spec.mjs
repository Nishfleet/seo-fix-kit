import { expect, test } from "./fixtures.mjs";

const DESK = (width, height = 900) => ({ viewport: { width, height } });
const TOUCH = (width, height = 844) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const INK = "rgb(26, 43, 66)";

for (const width of [1200, 1440]) {
  test(`at ${width}px the API reference wraps long code lines inside the code column instead of cutting them off`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, DESK(width));
    await page.goto("/docs/api#createAudit");
    const cut = await page
      .locator("main pre.api-code")
      .evaluateAll(
        (blocks) =>
          blocks.filter((block) => block.getClientRects().length && block.scrollWidth > block.clientWidth + 1).length
      );
    expect(cut).toBe(0);
    await expect(page.locator("#createAudit .api-examples pre.api-code").first()).toContainText('"max_pages"');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await context.close();
  });
}

test("at 1440px the API reference gives the code column the larger share, at least 520px, and lines the page up with the header", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/docs/api#createAudit");
  const box = await page.evaluate(() => {
    const width = (selector) => document.querySelector(selector).getBoundingClientRect().width;
    return {
      nav: width("main .side-api"),
      text: width("#createAudit > p"),
      code: width("#createAudit > .api-examples")
    };
  });
  expect(box.nav).toBeLessThanOrEqual(300);
  expect(box.code).toBeGreaterThanOrEqual(520);
  expect(box.code).toBeGreaterThan(box.text);
  const edges = await page.evaluate(() => ({
    header: document.querySelector(".site-header .brand").getBoundingClientRect().left,
    page: document.querySelector("main h1").getBoundingClientRect().left
  }));
  expect(Math.abs(edges.header - edges.page)).toBeLessThanOrEqual(1);
  await context.close();
});

for (const path of ["/press", "/integrations/microsoft-clarity"]) {
  test(`on ${path} a list on a tinted band is one white card with hairlines between its rows`, async ({
    browser,
    baseURL
  }) => {
    const { context, page } = await newLook(browser, baseURL, DESK(1440));
    await page.goto(path);
    const list = page.locator("main [data-band] .check-list").first();
    await expect(list).toBeVisible();
    const look = await list.evaluate((node) => {
      const rows = [...node.children];
      return {
        card: getComputedStyle(node).backgroundColor,
        rows: [...new Set(rows.map((row) => getComputedStyle(row).backgroundColor))],
        lines: rows.slice(1).map((row) => {
          const style = getComputedStyle(row);
          return style.borderTopWidth !== "0px" && style.borderTopColor !== "rgba(0, 0, 0, 0)";
        }),
        overhang: Math.max(...rows.map((row) => row.getBoundingClientRect().right)) - node.getBoundingClientRect().right
      };
    });
    expect(look.card).toBe("rgb(255, 255, 255)");
    expect(look.rows).toEqual(["rgba(0, 0, 0, 0)"]);
    expect(look.lines.length).toBeGreaterThan(0);
    expect(look.lines.every(Boolean)).toBe(true);
    expect(look.overhang).toBeLessThanOrEqual(0);
    await context.close();
  });
}

test("security FAQ answers and panel paragraphs on security and methodology read at 17px in the page's ink", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  for (const [path, selector, least] of [
    ["/security", "main .faq details > p", 10],
    ["/security", "main .panel > p", 1],
    ["/methodology", "main .panel > p", 4]
  ]) {
    await page.goto(path);
    const styles = await page
      .locator(selector)
      .evaluateAll((nodes) =>
        nodes.map((node) => `${getComputedStyle(node).fontSize} ${getComputedStyle(node).color}`)
      );
    expect(styles.length, `${path} ${selector}`).toBeGreaterThanOrEqual(least);
    expect([...new Set(styles)], `${path} ${selector}`).toEqual([`17px ${INK}`]);
  }
  await context.close();
});

test("at 1440px a help article lists its own headings in a sticky On this page column, and its related articles share the article's column", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/docs/first-audit");
  const toc = page.getByRole("navigation", { name: "On this page" });
  await expect(toc).toBeVisible();
  const headings = await page.locator("main .side-body > .band > h2").allTextContents();
  expect(headings).toContain("Related help articles");
  expect(await toc.locator("a").allTextContents()).toEqual(headings);
  const box = await page.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
    return { article: rect("main .help-article"), related: rect("main .related-list"), toc: rect("main .legal-toc") };
  });
  expect(Math.round(box.related.left)).toBe(Math.round(box.article.left));
  expect(Math.round(box.related.right)).toBe(Math.round(box.article.right));
  expect(box.toc.left).toBeGreaterThan(box.article.right + 32);
  await page.locator("main .related-list").scrollIntoViewIfNeeded();
  const top = await toc.evaluate((node) => node.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(200);
  await toc.getByRole("link", { name: headings[0] }).click();
  await expect(page.locator("main h2", { hasText: headings[0] })).toBeInViewport();
  await context.close();
});

test("on a phone a help article keeps one column with no On this page list", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, TOUCH(390));
  await page.goto("/docs/first-audit");
  await expect(page.locator("main .legal-toc")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});

test("the press kit shows the website's colours beside the logo's, each labelled with its hex value", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  await page.goto("/press");
  const colours = page.locator("main #colours");
  await expect(colours.getByRole("heading", { name: "Colours" })).toBeVisible();
  const groups = await colours.locator(".press-colours > div").evaluateAll((nodes) =>
    nodes.map((node) => ({
      title: node.querySelector("h3").textContent,
      rows: [...node.querySelectorAll("li")].map((row) => row.textContent)
    }))
  );
  expect(groups.map((group) => group.title)).toEqual(["Logo", "Website and app"]);
  expect(groups[0].rows).toEqual(["Green#0f7a56", "Mint#d3ebdf", "Ink#0b1210"]);
  expect(groups[1].rows).toContain("Buttons#00704a");
  expect(groups[1].rows).toContain("Text#1a2b42");
  const swatches = await colours
    .locator(".swatch-list i")
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
  expect(swatches.every((width) => width >= 24)).toBe(true);
  await context.close();
});

const LONG_DATE =
  /^\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/;

test("public pages write their dates one way, as in 4 December 2026", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK(1440));
  for (const [path, selector] of [
    ["/blog/soft-404-errors", "main .byline time"],
    ["/privacy", "main .byline time"],
    ["/terms", "main .byline time"],
    ["/support", "main .byline time"],
    ["/docs/first-audit", "main .help-meta time"]
  ]) {
    await page.goto(path);
    const date = page.locator(selector).first();
    await expect(date, path).toBeVisible();
    expect((await date.textContent())?.trim(), path).toMatch(LONG_DATE);
    expect(await date.getAttribute("datetime"), path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }
  await context.close();
});
