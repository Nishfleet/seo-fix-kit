import { expect, test } from "./fixtures.mjs";

const openList = async (page, path) => {
  await page.goto(`${path}?look=new`);
  const toggle = page.locator("details.api-jump > summary");
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.locator("main .list-filter")).toHaveClass(/is-wired/);
  return page.locator("main .list-filter input");
};

const links = (page) =>
  page.locator("main [data-filter-item]:not([hidden]) a").evaluateAll((all) =>
    all
      .filter((link) => link.getClientRects().length)
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map((link) => link.getAttribute("href").split("/").pop())
  );

const every = (page) =>
  page
    .locator("main [data-filter-item] a")
    .evaluateAll((all) => all.map((link) => link.getAttribute("href").split("/").pop()));

test("find boxes put the name match first on screen and restore page order when cleared", async ({ page }) => {
  for (const [path, query, first] of [
    ["/tools", "sitemap", "sitemap-generator"],
    ["/integrations", "claude", "mcp"],
    ["/integrations", "chatgpt", "openai-ads"],
    ["/docs/api", "run audit", "#createAudit"],
    ["/glossary", "structured data", "structured-data"]
  ]) {
    const input = await openList(page, path);
    const before = await every(page);
    await input.fill(query);
    expect((await links(page))[0], `${path} ${query}`).toBe(first);
    await input.fill("");
    expect(await every(page), `${path} cleared`).toEqual(before);
    expect(await page.locator("main [style*='order']:not([style*='order: 0'])").count(), path).toBe(0);
  }
});

test("a status badge is not searched while another entry holds the word", async ({ page }) => {
  const input = await openList(page, "/integrations");
  await input.fill("reviews");
  const shown = await links(page);
  expect(shown[0]).toBe("google-business-profile");
  expect(shown).not.toContain("zapier");
});

test("a find box with no full match lists the closest entries and a way onward", async ({ page }) => {
  const input = await openList(page, "/tools");
  await input.fill("sitemap compressor");
  const empty = page.locator("main .list-filter-empty");
  await expect(
    page.locator("main [data-filter-item]").getByRole("link", { name: /XML sitemap generator/ })
  ).toBeVisible();
  await expect(empty.getByRole("link", { name: "check your page for free" })).toBeVisible();
  await input.fill("zzqq");
  await expect(empty).toContainText("Nothing matches.");
  await expect(page.locator("main [data-filter-item]:not([hidden])")).toHaveCount(0);
  await expect(empty.getByRole("link", { name: "check your page for free" })).toBeVisible();
  for (const path of ["/checks", "/integrations", "/glossary", "/docs/api"]) {
    await (await openList(page, path)).fill("zzqq");
    await expect(page.locator("main .list-filter-empty a").first(), path).toBeVisible();
  }
});

test("the help centre answers a typed question and lists the closest articles when it cannot", async ({ page }) => {
  await page.goto("/docs?look=new");
  const input = page.getByRole("searchbox", { name: "Search the help centre" });
  await input.fill("email didn’t arrive");
  await expect(page.locator('[data-help-card][data-slug="sign-in"]')).toBeVisible();
  await input.fill("what is a fix pack");
  await expect(page.locator("[data-help-card]:visible").first()).toHaveAttribute("data-slug", "plans");
  await input.fill("refund zzqq");
  await expect(page.locator(".help-search .filter-empty")).toContainText("Closest matches.");
  await expect(page.locator('[data-help-card][data-slug="refunds"]')).toBeVisible();
});
