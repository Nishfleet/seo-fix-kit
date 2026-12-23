import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/**
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} host
 * @param {number[]} scores one report per score, a week apart, the last one yesterday
 */
async function seedSite(request, email, host, scores = []) {
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  for (const [index, score] of scores.entries()) {
    const daysAgo = (scores.length - 1 - index) * 7 + 1;
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo, reportUrl: `https://${host}/` }
    });
  }
}

test("Home's since the last check agrees with the site rows and never claims more weeks than the data", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-moves");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "falls.example", [80, 70]);
  await seedSite(request, email, "rises.example", [60, 66]);

  await page.goto("/beta");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "falls.example fell 10 points since the last check."
  );
  const since = page.locator(".nl-card", { has: page.getByRole("heading", { name: "Since the last check" }) });
  await expect(since).not.toContainText("Nothing changed");
  await expect(since.locator(".nl-home-tally")).toHaveText("1 site fell, 1 site rose");
  await expect(since.locator(".nl-home-change-title")).toHaveText(["falls.example", "rises.example"]);
  const average = page.locator(".nl-figure", { hasText: "Average score" });
  await expect(average).toContainText(/since \d{1,2} [A-Z][a-z]{2}/);
  await expect(page.locator("main")).not.toContainText("over 12 weeks");
});

test("Sites over the plan's weekly check limit name the site the worker skips, and the list shows its sort", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "over-limit");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "low.example", [70, 40]);
  await seedSite(request, email, "high.example", [70, 90]);
  for (const host of ["c.example", "d.example", "e.example", "f.example"]) await seedSite(request, email, host);

  await page.goto("/beta/sites");
  const over = page.locator(".nl-sites-over");
  await expect(over).toContainText("6 of 5 weekly checks used");
  await expect(over).toContainText("The site added last isn’t checked each week:");
  const paused = page.getByRole("row").filter({ hasText: "Paused, over plan limit" });
  await expect(paused).toHaveCount(1);
  const pausedHost = (await paused.getByRole("link").first().textContent()).trim();
  await expect(over).toContainText(`${pausedHost}.`);

  const score = page.getByRole("columnheader", { name: /Score/ });
  await expect(score).toHaveAttribute("aria-sort", "ascending");
  const firstSite = page.getByRole("row").nth(1).getByRole("link").first();
  await expect(firstSite).toHaveText("low.example");
  await score.getByRole("button").click();
  await expect(score).toHaveAttribute("aria-sort", "descending");
  await expect(firstSite).toHaveText("high.example");
});

test("A site with no audit says when its first check runs and shows 0 reports", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "no-audit");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "fresh.example");

  await page.goto("/beta/sites/fresh.example");
  await expect(page.getByText(/^No audit yet · first weekly check on \d{1,2} [A-Z][a-z]{2}$/)).toBeVisible();
  await expect(page.getByText(/Checked weekly/)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /Reports/ })).toHaveText("Reports0");
  const crumb = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Sites" });
  const title = page.getByRole("heading", { level: 1 });
  const crumbColour = await crumb.evaluate((node) => getComputedStyle(node).color);
  expect(crumbColour).not.toBe(await title.evaluate((node) => getComputedStyle(node).color));
  expect(crumbColour).not.toBe("rgb(0, 122, 80)");
});
