import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { seedSite } from "./support/seed-site.mjs";

test("a site's tab is in the address, so reload, Back and a shared link open the same tab", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "site-tab-url");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "tabs.example", [60, 70]);

  await page.goto("/beta/sites/tabs.example#pages");
  await expect(page.getByRole("tab", { name: /Pages/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /Connections/ }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/tabs\.example#connections$/);
  await page.reload();
  await expect(page.getByRole("tab", { name: /Connections/ })).toHaveAttribute("aria-selected", "true");

  await page.goBack();
  await expect(page).toHaveURL(/#pages$/);
  await expect(page.getByRole("tab", { name: /Pages/ })).toHaveAttribute("aria-selected", "true");

  await page.getByRole("tab", { name: /Overview/ }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/tabs\.example$/);
  await page.getByRole("tab", { name: /Reports/ }).click();
  await expect(page).toHaveURL(/#reports$/);
  await page.goBack();
  await expect(page.getByRole("tab", { name: /Overview/ })).toHaveAttribute("aria-selected", "true");

  const shared = await page.context().newPage();
  await shared.goto("/beta/sites/tabs.example#connections");
  await expect(shared.getByRole("tab", { name: /Connections/ })).toHaveAttribute("aria-selected", "true");
});

test("the Reports list keeps its search after opening a report and coming Back", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "reports-search-url");
  await signIn(page, request, email, { look: "new" });
  for (const host of ["alpha.example", "beta.example", "gamma.example"]) {
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70, reportUrl: `https://${host}/` } });
  }

  await page.goto("/beta/reports");
  const rows = page.getByRole("table").first().locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await page.getByRole("searchbox", { name: "Search reports" }).fill("beta");
  await expect(rows).toHaveCount(1);
  await expect(page).toHaveURL(/[?&]q=beta/);

  await rows.first().getByRole("link", { name: "beta.example" }).click();
  await expect(page).toHaveURL(/\/beta\/reports\/[^?]+$/);
  await page.goBack();
  await expect(page.getByRole("searchbox", { name: "Search reports" })).toHaveValue("beta");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("beta.example");
});

test("the Sites list keeps its sort after opening a site and coming Back", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "sites-sort-url");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "low.example", [40]);
  await seedSite(request, email, "high.example", [90]);

  await page.goto("/beta/sites");
  const table = page.getByRole("table").first();
  const score = table.getByRole("columnheader", { name: /Score/ });
  await expect(score).toHaveAttribute("aria-sort", "ascending");
  await score.getByRole("button").click();
  await expect(score).toHaveAttribute("aria-sort", "descending");
  await expect(page).toHaveURL(/[?&]sort=score-desc/);

  await table.getByRole("link", { name: "high.example" }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/high\.example/);
  await page.goBack();
  await expect(score).toHaveAttribute("aria-sort", "descending");
  await expect(table.locator("tbody tr").first()).toContainText("high.example");
});

test("the Clients page keeps its tab across a reload", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "agency-tab-url");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });

  await page.goto("/beta/agency");
  const proposals = page.getByRole("tab", { name: /Proposals/ });
  await proposals.click();
  await expect(proposals).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/[?&]tab=proposals/);
  await page.reload();
  await expect(page.getByRole("tab", { name: /Proposals/ })).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(page.getByRole("tab", { name: /^Clients/ })).toHaveAttribute("aria-selected", "true");
});

test("opening a page from a row, Back and Forward put focus on the new page's heading, but the first load leaves focus alone", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "arrival-focus");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "focus.example", [70]);

  await page.goto("/beta/sites");
  const sitesHeading = page.getByRole("heading", { level: 1, name: "Sites" });
  await expect(sitesHeading).toBeVisible();
  await expect(sitesHeading).not.toBeFocused();

  await page.getByRole("table").first().getByRole("link", { name: "focus.example" }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/focus\.example/);
  const siteHeading = page.getByRole("heading", { level: 1 });
  await expect(siteHeading).toContainText("focus.example");
  await expect(siteHeading).toBeFocused();

  await page.goBack();
  await expect(sitesHeading).toBeFocused();
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("focus.example");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});
