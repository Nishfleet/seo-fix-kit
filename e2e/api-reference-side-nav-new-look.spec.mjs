import { expect, test } from "./fixtures.mjs";
import { swipeMovesPage, wheelMovesPage } from "./support/scroll-over.mjs";

const openEndpointList = async (nav) => {
  const toggle = nav.locator("details.api-jump > summary");
  if (await toggle.isVisible()) await toggle.click();
};

const shownTexts = (nav, selector) =>
  nav
    .locator(selector)
    .evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).map((node) => node.textContent));

test.describe("API reference endpoint list with the preview script blocked", () => {
  test.use({ allowFailedRequests: true });

  test("shows every endpoint from the server and its links still open their endpoints", async ({ page }) => {
    await page.route("**/new-look-site.js", (route) => route.abort());
    await page.goto("/docs/api?look=new");
    await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
    const nav = page.getByRole("navigation", { name: "API sections" });
    await expect(nav).toBeVisible();
    const operations = await page.locator("main article.api-op").count();
    expect(operations).toBeGreaterThan(100);
    await expect(nav.locator("details[data-filter-group] li[data-filter-item] a")).toHaveCount(operations);
    await expect(nav.locator("details[data-filter-group]")).toHaveCount(
      await page.locator("main section[id^='tag-']").count()
    );
    await expect(nav.locator(".list-filter")).toBeHidden();
    await expect(page.locator("html")).not.toHaveClass(/nl-ready/);

    await openEndpointList(nav);
    const sites = nav.locator("details[data-group='tag-sites']");
    await sites.locator("summary").click();
    await expect(sites.locator("a").first()).toBeVisible();
    const target = await sites.locator("a").first().getAttribute("href");
    await sites.locator("a").first().click();
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    await expect(page.locator(`${target} > details.api-more`)).toHaveAttribute("open", "");
  });
});

test.describe("API reference endpoint list in the new look", () => {
  test("typing in the endpoint filter keeps only matching endpoints and opens their groups", async ({ page }) => {
    await page.goto("/docs/api?look=new");
    const nav = page.getByRole("navigation", { name: "API sections" });
    const filter = nav.locator(".list-filter");
    await expect(filter).toHaveClass(/is-wired/);
    await openEndpointList(nav);
    await filter.getByRole("searchbox", { name: "Find an endpoint" }).fill("/v1/audits/{audit_id}/issues");
    await expect
      .poll(() => shownTexts(nav, "li[data-filter-item]"))
      .toEqual([expect.stringContaining("List an audit")]);
    await expect.poll(async () => (await shownTexts(nav, "details[data-filter-group]")).length).toBe(1);
    await expect(filter.getByRole("status")).toHaveText("1 match");

    await filter.getByRole("searchbox").fill("chart note");
    await expect.poll(async () => (await shownTexts(nav, "li[data-filter-item]")).length).toBeGreaterThan(0);
    await expect(nav.locator("details[data-group='tag-sites']")).toHaveAttribute("open", "");

    await filter.getByRole("searchbox").fill("zzzz nothing");
    await expect.poll(() => shownTexts(nav, "li[data-filter-item]")).toEqual([]);
    await expect(filter.getByText(/Nothing matches\. Try another word/)).toBeVisible();
  });

  test("an address that names an endpoint opens that endpoint's details", async ({ page }) => {
    await page.goto("/docs/api?look=new#getAudit");
    const endpoint = page.locator("#getAudit");
    await expect(endpoint.locator("> details.api-more")).toHaveAttribute("open", "");
    await expect(endpoint.locator("h3")).toBeInViewport();
    await expect(page.locator("#listAudits > details.api-more")).not.toHaveAttribute("open", "");

    await page.evaluate(() => (window.location.hash = "#createAudit"));
    await expect(page.locator("#createAudit > details.api-more")).toHaveAttribute("open", "");
    await expect(page.locator("#createAudit h3")).toBeInViewport();
  });

  test("the request language tabs inside a folded endpoint still follow the arrow keys", async ({ page }) => {
    await page.goto("/docs/api?look=new");
    const endpoint = page.locator("article.api-op").first();
    const examples = endpoint.locator("> details.api-examples");
    await expect(examples).toBeAttached();
    if (!(await examples.evaluate((node) => node.open))) await examples.locator("> summary").click();
    const tabs = endpoint.getByRole("tablist", { name: "Request language" });
    const curl = tabs.getByRole("tab", { name: "curl" });
    await expect(curl).toHaveAttribute("aria-selected", "true");
    await curl.focus();
    await page.keyboard.press("ArrowRight");
    const javascript = tabs.getByRole("tab", { name: "JavaScript" });
    await expect(javascript).toBeFocused();
    await expect(javascript).toHaveAttribute("aria-selected", "true");
    await expect(endpoint.getByRole("tabpanel")).toContainText("await fetch(");
    await page.keyboard.press("End");
    await expect(tabs.getByRole("tab", { name: "Python" })).toBeFocused();
    await expect(endpoint.getByRole("tabpanel")).toContainText("import requests");
  });
});

const openReference = async (page, width, height) => {
  await page.setViewportSize({ width, height });
  await page.goto("/docs/api?look=new");
  await expect(page.locator("main .side-api .list-filter")).toHaveClass(/is-wired/);
};

test.describe("API reference sidebar and the page around it", () => {
  test.beforeEach(({ isMobile }) => test.skip(isMobile, "the widths are set here"));

  for (const [width, height] of [
    [1440, 900],
    [1024, 768]
  ]) {
    test(`the page scrolls with the wheel over the endpoint sidebar, ${width}px wide`, async ({ page }) => {
      await openReference(page, width, height);
      await wheelMovesPage(page, "main .side-api");
      await wheelMovesPage(page, "main .side-api .api-groups");
      await page.getByRole("searchbox", { name: "Find an endpoint" }).fill("chart note");
      await wheelMovesPage(page, "main .side-api .api-groups");
    });

    test(`opening a sidebar group shows its first endpoints, ${width}px wide`, async ({ page }) => {
      for (const slug of ["tag-audits", "tag-sites", "tag-links"]) {
        await openReference(page, width, height);
        const group = page.locator(`main .side-api details[data-group='${slug}']`);
        await group.locator("> summary").click();
        await expect(group.locator("li a").first()).toBeInViewport({ ratio: 1 });
        await expect(group.locator("li a").nth(1)).toBeInViewport({ ratio: 1 });
        await expect(group.locator("> summary")).toBeInViewport({ ratio: 1 });
      }
    });
  }

  test("the page scrolls with the wheel over a short open endpoint menu", async ({ page }) => {
    await openReference(page, 820, 900);
    await page.locator("main .side-api .api-jump > summary").click();
    await page.getByRole("searchbox", { name: "Find an endpoint" }).fill("chart note");
    await wheelMovesPage(page, "main .side-api .api-jump");
  });

  for (const width of [820, 960]) {
    test(`the open endpoint menu has one right edge, ${width}px wide`, async ({ page }) => {
      await openReference(page, width, 900);
      await page.locator("main .side-api .api-jump > summary").click();
      const edges = await page
        .locator("main .side-api")
        .evaluate((nav) =>
          [".list-filter input", "a[href='#start']", "a[href='#errors']", ".api-groups summary"].map((selector) =>
            Math.round(nav.querySelector(selector).getBoundingClientRect().right)
          )
        );
      expect(new Set(edges).size, String(edges)).toBe(1);
    });
  }

  test("rows fade out under Common errors once the endpoint list has scrolled", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/docs/api?look=new#checkAmazonSearch");
    await expect(page.locator("main .side-api a[href='#checkAmazonSearch']")).toHaveAttribute("aria-current", "true");
    const list = page.locator("main .side-api .api-groups");
    await list.evaluate((box) => {
      for (const group of [...box.querySelectorAll("details")].slice(6)) group.open = true;
    });
    const edge = async (row) => {
      await list.evaluate((box, index) => {
        const summary = box.querySelectorAll("summary")[index];
        const from = summary.getBoundingClientRect().top - box.getBoundingClientRect().top;
        box.scrollTop += from + summary.offsetHeight / 2;
      }, row);
      await expect(list).toHaveAttribute("data-more", /top/);
      const box = await list.boundingBox();
      return page.screenshot({ clip: { x: box.x, y: box.y + 1, width: box.width - 20, height: 6 } });
    };
    const first = await edge(2);
    expect((await edge(5)).equals(first)).toBe(true);
  });
});

test.describe("API reference sidebar under a finger", () => {
  test.use({ hasTouch: true });

  test("the page scrolls with a swipe over the endpoint sidebar", async ({ page, isMobile }) => {
    test.skip(isMobile, "the width is set here");
    await openReference(page, 1024, 768);
    await swipeMovesPage(page, "main .side-api .api-groups");
  });
});

for (const width of [820, 390]) {
  test(`the endpoint menu opens on the group of the endpoint on screen, ${width}px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/docs/api?look=new#listAiVisibilitySites");
    const nav = page.getByRole("navigation", { name: "API sections" });
    const current = nav.locator(".api-groups a[href='#listAiVisibilitySites']");
    await expect(current).toHaveAttribute("aria-current", /./);
    await openEndpointList(nav);
    await expect(current).toBeInViewport();
    await expect(nav.getByRole("searchbox", { name: "Find an endpoint" })).toBeInViewport({ ratio: 1 });
  });
}

for (const [width, height, endpoint] of [
  [320, 640, "listAiVisibilitySites"],
  [390, 844, "compareAudits"],
  [820, 1180, "listAiVisibilitySites"],
  [844, 390, "listAiVisibilitySites"],
  [667, 320, "compareAudits"]
]) {
  test(`the open endpoint menu keeps its search and fixed links above the current endpoint, ${width}px by ${height}px`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`/docs/api?look=new#${endpoint}`);
    const nav = page.getByRole("navigation", { name: "API sections" });
    const current = nav.locator(`.api-groups a[href='#${endpoint}']`);
    await expect(current).toHaveAttribute("aria-current", /./);
    await openEndpointList(nav);
    await expect(current).toBeInViewport({ ratio: 1 });
    await expect(nav.getByRole("searchbox", { name: "Find an endpoint" })).toBeInViewport({ ratio: 1 });
    await expect(nav.getByRole("link", { name: "Start here" })).toBeInViewport({ ratio: 1 });
    await expect(nav.getByRole("link", { name: "Common errors" })).toBeInViewport({ ratio: 1 });
    const groupName = nav.locator(".api-groups details[data-current] > summary");
    await expect(groupName).toBeInViewport({ ratio: 1 });
    expect(await nav.locator(".api-jump").evaluate((menu) => menu.scrollTop)).toBe(0);
    const covered = await nav.evaluate((menu) => {
      const end = menu.querySelector(".list-filter").getBoundingClientRect().bottom;
      return [...menu.querySelectorAll("a[href='#start'], a[href='#errors']")].filter(
        (link) => link.getBoundingClientRect().top < end - 1
      ).length;
    });
    expect(covered, "fixed links under the search box").toBe(0);
  });
}

for (const width of [761, 820, 899]) {
  test(`every row of the endpoint menu reaches the same right edge, ${width}px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/docs/api?look=new#listAiVisibilitySites");
    const nav = page.getByRole("navigation", { name: "API sections" });
    await openEndpointList(nav);
    const row = nav.locator(".api-groups li[data-filter-item]:visible").first();
    const group = nav.locator(".api-groups details[open] > summary").first();
    await expect(row).toBeVisible();
    const [a, b] = await Promise.all([row.boundingBox(), group.boundingBox()]);
    expect(Math.abs(a.x + a.width - (b.x + b.width))).toBeLessThanOrEqual(1);
  });
}

test("the compare endpoint marks its parameter name apart from the sentence", async ({ page }) => {
  await page.goto("/docs/api?look=new");
  for (const sentence of ["Without with, lists", "With with, also returns"]) {
    const paragraph = page.locator("#compareAudits p", { hasText: sentence });
    await expect(paragraph.locator("code", { hasText: /^with$/ })).toHaveCount(1);
  }
});
