import { expect, test } from "./fixtures.mjs";

const open = async (page, path, width, height = 900) => {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await page.waitForFunction(() => document.documentElement.dataset.look === "new");
};

const linesOf = (locator) =>
  locator.evaluate((node) =>
    Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))
  );

test.beforeEach(async ({ context, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
});

for (const width of [1180, 1280, 1440]) {
  test(`at ${width}px the home form and steps fill the column beside the crawl map, which ends on the first screen`, async ({
    page
  }) => {
    await open(page, "/", width);
    await expect(page.locator(".nh .crawl-demo-row").first()).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const box = (selector) => document.querySelector(`.nh ${selector}`).getBoundingClientRect();
          const steps = box(".home-steps");
          const map = box(".crawl-demo");
          return {
            beside: steps.right < map.left && steps.top < map.bottom,
            endsTogether: Math.abs(steps.bottom - map.bottom) <= 48,
            codeOnScreen: box(".crawl-demo-rerun").bottom <= window.innerHeight
          };
        })
      )
      .toEqual({ beside: true, endsTogether: true, codeOnScreen: true });
    expect(await linesOf(page.locator(".nh h1"))).toBeLessThanOrEqual(3);
    for (const line of await page.locator(".nh .crawl-demo-fix ins").all()) expect(await linesOf(line)).toBe(1);
  });
}

test("below 1180px the home steps follow the crawl map in one row", async ({ page }) => {
  await open(page, "/", 1024, 768);
  await expect(page.locator(".nh .crawl-demo-row").first()).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const map = document.querySelector(".nh .crawl-demo").getBoundingClientRect();
        const items = [...document.querySelectorAll(".nh .home-steps li")].map((item) => item.getBoundingClientRect());
        return {
          under: items[0].top > map.bottom,
          rows: new Set(items.map((item) => Math.round(item.top))).size
        };
      })
    )
    .toEqual({ under: true, rows: 1 });
});

const LIVE_TOOLS = [
  "redirect-checker",
  "http-header-checker",
  "indexability-checker",
  "ai-crawler-checker",
  "structured-data-validator",
  "core-web-vitals"
];

for (const [width, height] of [
  [1440, 900],
  [1280, 720],
  [1024, 768]
]) {
  test(`at ${width}x${height} every checker shows its address field on the first screen, with the example after the tool`, async ({
    page
  }) => {
    for (const tool of LIVE_TOOLS) {
      await open(page, `/tools/${tool}`, width, height);
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const box = (selector) => document.querySelector(`main ${selector}`).getBoundingClientRect();
              const art = box(".hero-art");
              const how = box('[aria-labelledby="how-title"] h2');
              return {
                fieldOnScreen: box("#tool-url").bottom <= window.innerHeight,
                artAfterTool: art.top >= box(".tool-workspace").bottom,
                artBesideSteps: art.left > how.right
              };
            }),
          { message: tool }
        )
        .toEqual({ fieldOnScreen: true, artAfterTool: true, artBesideSteps: true });
    }
  });
}

for (const width of [320, 390]) {
  test(`at ${width}px the menu's current page highlight has room around its text`, async ({ page }) => {
    for (const path of ["/pricing", "/tools", "/methodology"]) {
      await open(page, path, width, 800);
      await page.locator(".site-menu-button").click();
      const current = page.locator("#site-nav a[aria-current=page]").first();
      if (!(await current.isVisible()))
        await page.locator("#site-nav .site-nav-group:has(a[aria-current=page]) > .site-nav-trigger").click();
      await expect
        .poll(() => current.evaluate((node) => getComputedStyle(node).boxShadow), { message: path })
        .toMatch(/-10px 0px 0px 0px.* 10px 0px 0px 0px/);
      expect((await current.boundingBox()).x, path).toBeGreaterThanOrEqual(10);
    }
  });
}

test("a reading page's headline is never larger than a marketing page's", async ({ page }) => {
  const sizeOf = async (path, width) => {
    await open(page, path, width, 800);
    return page.locator("main h1").evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  };
  for (const width of [320, 390]) {
    const marketing = await sizeOf("/about", width);
    for (const path of ["/docs", "/docs/api", "/blog/soft-404-errors", "/glossary/canonical-tag", "/privacy"])
      await expect.poll(() => sizeOf(path, width), { message: `${path} at ${width}px` }).toBeLessThan(marketing);
  }
});

test("the API's common errors set field names, values and codes as code", async ({ page }) => {
  await open(page, "/docs/api", 1440);
  const codes = page.locator("main .api-errors code");
  for (const name of ["field", "teaser: true", "SITE_NOT_FOUND", "resetAt", "reset_at"])
    await expect(codes.getByText(name, { exact: true }).first()).toBeAttached();
});

test("breadcrumbs use one separator and end on the current page as plain text", async ({ page }) => {
  for (const path of ["/docs/first-audit", "/issues/broken-links"]) {
    await open(page, path, 1440);
    await expect(page.locator("main .hero-crumb")).toContainText("›");
    await expect(page.locator("main .hero-crumb")).not.toContainText("·");
  }
  for (const path of [
    "/glossary/canonical-tag",
    "/integrations/microsoft-clarity",
    "/templates/technical-seo-checklist"
  ]) {
    await open(page, path, 1440);
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs).toContainText("›");
    await expect(crumbs.locator("[aria-current=page]")).toHaveCount(1);
    await expect(crumbs.locator("a[aria-current]")).toHaveCount(0);
    await expect(crumbs.getByRole("link")).toHaveCount(1);
  }
});

for (const width of [1024, 1100, 1180, 1440]) {
  test(`at ${width}px the agencies headline keeps to three lines beside the form`, async ({ page }) => {
    await open(page, "/agencies", width, 768);
    await expect.poll(() => linesOf(page.locator("main h1"))).toBeLessThanOrEqual(3);
    const title = await page.locator("main h1").boundingBox();
    expect((await page.locator("#free-fix").boundingBox()).x).toBeGreaterThan(title.x + title.width);
  });
}
