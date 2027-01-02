import { expect, test } from "./fixtures.mjs";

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
