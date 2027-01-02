import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const openList = async (page, path) => {
  await page.goto(`${path}?look=new`);
  await expect(page.locator("main .list-filter")).toHaveClass(/is-wired/);
  const toggle = page.locator("details.api-jump > summary");
  if (await toggle.isVisible()) await toggle.click();
  return page.locator("main .list-filter input");
};

const names = (page) =>
  page
    .locator("main [data-filter-item]:not([hidden]) a")
    .evaluateAll((all) =>
      all.filter((link) => link.getClientRects().length).map((link) => link.getAttribute("href").split("/").pop())
    );

test("a phrase no entry answers in full shows the closest matches, labelled, on every list", async ({ page }) => {
  for (const [path, query, wanted] of [
    ["/tools", "sitemap compressor", "sitemap-generator"],
    ["/integrations", "slack gremlin", "slack"],
    ["/glossary", "canonical gremlin", "canonical-tag"],
    ["/checks", "sitemap compressor", ""],
    ["/docs/api", "webhook gremlin", ""]
  ]) {
    const input = await openList(page, path);
    await input.fill(query);
    const panel = page.locator("main .list-filter-empty");
    await expect(panel, path).toContainText("Closest matches. None has every word.");
    await expect(page.locator("main .list-filter [role='status']"), path).toHaveText(/^\d closest match(es)?$/);
    const shown = await names(page);
    expect(shown.length, path).toBeGreaterThan(0);
    expect(shown.length, path).toBeLessThanOrEqual(6);
    if (wanted) expect(shown, path).toContain(wanted);
    await input.fill("zzqq vvxx");
    await expect(panel, path).toContainText("Nothing matches. Try another word");
    expect(await names(page), path).toEqual([]);
  }
});

test("everyday phrases surface the obvious entry on screen", async ({ page }) => {
  for (const [path, query, wanted] of [
    ["/integrations", "send alerts", "slack"],
    ["/integrations", "post to slack", "slack"],
    ["/tools", "is my page on google", "indexability-checker"],
    ["/tools", "check broken links", "redirect-checker"]
  ]) {
    const input = await openList(page, path);
    await input.fill(query);
    expect((await names(page)).slice(0, 3), `${path} ${query}`).toContain(wanted);
  }
  await page.goto("/docs?look=new");
  const search = page.getByRole("searchbox", { name: "Search the help centre" });
  await search.fill("invite a colleague");
  await expect(page.locator("[data-help-card]:visible").first()).toHaveAttribute("data-slug", "teammates");
  await search.fill("stop emails");
  await expect(page.locator("[data-help-card]:visible").first()).toHaveAttribute("data-slug", "monitoring-and-alerts");
});

test("the help centre labels partly matching articles as closest matches", async ({ page }) => {
  await page.goto("/docs?look=new");
  const search = page.getByRole("searchbox", { name: "Search the help centre" });
  const panel = page.locator(".help-search .filter-empty");
  await search.fill("refund gremlin");
  await expect(panel).toContainText("Closest matches. None has every word.");
  await expect(page.locator("[data-help-card]:visible").first()).toHaveAttribute("data-slug", "refunds");
  await expect(page.locator(".help-category:not([hidden]) summary").first()).toHaveText(/closest match/);
  await search.fill("zzqq vvxx");
  await expect(panel).toContainText("Nothing matches. Try another word");
  await expect(page.locator("[data-help-card]:visible")).toHaveCount(0);
  await page.goto("/docs?look=new&q=refund+gremlin");
  await expect(panel).toContainText("Closest matches.");
  await expect(page.locator("[data-help-card]:visible").first()).toHaveAttribute("data-slug", "refunds");
});

for (const width of [390, 1440])
  test(`going back to the help centre restores the search and its results at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      window.addEventListener("pageshow", (event) => {
        window.cameFromCache = event.persisted;
      });
    });
    await page.goto("/docs?look=new");
    const search = page.getByRole("searchbox", { name: "Search the help centre" });
    const cards = page.locator("[data-help-card]:visible");
    const all = await page.locator("[data-help-card]").count();
    await search.pressSequentially("refund");
    await expect.poll(() => cards.count()).toBeLessThan(all);
    const slugs = () => cards.evaluateAll((found) => found.map((card) => card.dataset.slug).sort());
    await expect.poll(slugs).toContain("billing");
    const filtered = await slugs();
    await cards.first().locator("a").click();
    await expect(page).toHaveURL(/\/docs\/[\w-]+/);
    await page.goBack();
    await expect(search).toHaveValue("refund");
    await expect.poll(slugs).toEqual(filtered);
    expect(await page.evaluate(() => window.cameFromCache)).toBe(false);
    await search.fill("");
    await expect(page).not.toHaveURL(/[?&]q=/);
  });

test("the Help panel lists closest matches under their own label", async ({ page, request, isMobile }, testInfo) => {
  test.skip(isMobile, "the phone opens Help from More");
  await signIn(page, request, uniqueEmail(testInfo, "help-near"), { look: "new" });
  await page.goto("/beta");
  await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
  const panel = page.getByRole("dialog", { name: "Help" });
  await panel.getByRole("searchbox", { name: "Search help" }).fill("webhook gremlin");
  await expect(panel.getByRole("status")).toHaveText("Closest matches");
  await expect(panel.locator('a[href="/docs/webhooks"]')).toBeVisible();
});
