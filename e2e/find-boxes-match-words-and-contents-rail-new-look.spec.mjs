import { expect, test } from "./fixtures.mjs";

const openList = async (page, path) => {
  await page.goto(`${path}?look=new`);
  const toggle = page.locator("details.api-jump > summary");
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.locator("main .list-filter")).toHaveClass(/is-wired/);
  return page.locator("main .list-filter input");
};

const shown = (page) =>
  page
    .locator("main [data-filter-item]")
    .evaluateAll((items) => items.flatMap((item) => (item.hidden ? [] : [item.textContent])));

const FINDS = [
  ["/tools", "x card", ["Open Graph generator"], ["Robots.txt generator"]],
  ["/tools", "og", ["Open Graph generator"], ["Disavow file generator", "Google SERP preview"]],
  ["/tools", "json ld", ["Schema markup generator"], ["Disavow file generator"]],
  ["/tools", "serp snippet", ["Google SERP preview"], ["Word counter"]],
  ["/integrations", "ads", ["Google Ads", "Microsoft Advertising"], ["CallRail", "HighLevel"]],
  ["/glossary", "soft 404s", ["Soft 404"], ["LCP"]],
  ["/glossary", "h1s", ["H1 heading"], ["Hreflang"]],
  ["/checks", "404s", ["soft 404"], ["Missing H1"]]
];

for (const [path, query, wanted, unwanted] of FINDS) {
  test(`typing "${query}" in the find box on ${path} shows what it names`, async ({ page }) => {
    const input = await openList(page, path);
    await input.pressSequentially(query);
    const text = (await shown(page)).join("\n");
    for (const name of wanted) expect(text).toContain(name);
    for (const name of unwanted) expect(text).not.toContain(name);
  });
}

test("the help centre search finds the billing article for cancellation and invoicing", async ({ page }) => {
  await page.goto("/docs?look=new");
  const input = page.getByRole("searchbox", { name: "Search the help centre" });
  const billing = page.locator('[data-help-card][data-slug="billing"]');
  for (const term of ["cancella", "cancellation", "invoicing"]) {
    await input.fill("zzqq");
    await expect(billing).toBeHidden();
    await input.fill(term);
    await expect(billing, term).toBeVisible();
  }
});

for (const height of [900, 700]) {
  test(`the last endpoint group opens wholly inside the sidebar on a ${height}px high screen`, async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the sidebar sits beside the page on wide screens only");
    await page.setViewportSize({ width: 1440, height });
    await openList(page, "/docs/api");
    const sidebar = page.locator("main .side-api");
    await page.mouse.wheel(0, 2000);
    await sidebar.evaluate((nav) => (nav.scrollTop = nav.scrollHeight));
    const group = sidebar.locator("details[data-filter-group]").last();
    await group.locator("summary").click();
    await expect
      .poll(() =>
        group.evaluate((node) => {
          const frame = node.closest(".side-api").getBoundingClientRect();
          return Math.round(node.getBoundingClientRect().bottom - Math.min(frame.bottom, window.innerHeight));
        })
      )
      .toBeLessThanOrEqual(0);
  });
}

for (const path of ["/seo-myths", "/shopify-seo-audit"]) {
  test(`${path} keeps a contents list beside its long text on a wide screen`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${path}?look=new`);
    const contents = page.locator("main nav.legal-toc");
    await expect(contents).toBeVisible();
    const text = await page.locator("main .legal-body").boundingBox();
    const list = await contents.boundingBox();
    expect(list.x).toBeGreaterThan(text.x + text.width);
    const link = contents.locator("a").last();
    const target = page.locator(await link.getAttribute("href"));
    await link.click();
    await expect(target).toBeInViewport();
    await expect(contents).toBeInViewport();
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(contents).toBeHidden();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
