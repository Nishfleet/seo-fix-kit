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
  await expect(page.getByRole("heading", { level: 1 })).toContainText("falls.example fell at the last check.");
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
  await expect(page.getByText(/^No audit yet · first weekly check on \d{1,2} [A-Z][a-z]{2}( \d{4})?$/)).toBeVisible();
  await expect(page.getByText(/Checked weekly/)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /Reports/ })).toHaveText("Reports0");
  const crumb = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Sites" });
  const title = page.getByRole("heading", { level: 1 });
  const crumbColour = await crumb.evaluate((node) => getComputedStyle(node).color);
  expect(crumbColour).not.toBe(await title.evaluate((node) => getComputedStyle(node).color));
  expect(crumbColour).not.toBe("rgb(0, 122, 80)");
});

test("Home and the site page draw a score line only from three checks, and a first check reads – as on Sites", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "three-checks");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "two.example", [60, 64]);
  await seedSite(request, email, "first.example", [70]);

  await page.goto("/beta");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Two checks so far. The trend line shows from the third check.")).toBeVisible();
  await expect(page.locator(".nl-home-focal .nl-chart")).toHaveCount(0);
  const firstRow = page.locator(".nl-band-row", { hasText: "first.example" });
  await expect(firstRow.locator(".nl-home-rowmeta > span").nth(1)).toHaveText(/–$/);
  await expect(page.locator(".nl-home-fixes .nl-home-gain").first()).toBeVisible();
  const fixes = page.locator(".nl-home-fixes li");
  const gains = page.locator(".nl-home-fixes .nl-home-gain");
  await expect(gains).toHaveCount(await fixes.count());

  await page.goto("/beta/sites/two.example");
  await expect(page.getByText("Two checks so far. The trend line shows from the third check.")).toBeVisible();
  await expect(page.locator(".nl-site-overview .nl-chart")).toHaveCount(0);

  await page.getByRole("tab", { name: /Reports/ }).click();
  const table = page.getByRole("table", { name: "Reports for this site" });
  const date = table.getByRole("columnheader", { name: /Date/ });
  await expect(date).toHaveAttribute("aria-sort", "descending");
  const score = table.getByRole("columnheader", { name: /Score/ });
  await score.getByRole("button").click();
  await expect(score).toHaveAttribute("aria-sort", "ascending");
  await expect(table.locator("tbody tr").first().locator("td").nth(1)).toHaveText("60");
  await score.getByRole("button").click();
  await expect(table.locator("tbody tr").first().locator("td").nth(1)).toHaveText("64");
});

test("Sites names the paused hosts in name order, the same ones the rows mark paused", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "paused-order");
  await signIn(page, request, email, { look: "new" });
  for (const number of [1, 2, 3, 4, 5, 9, 10, 11]) await seedSite(request, email, `client${number}.example`);

  await page.goto("/beta/sites");
  const over = page.locator(".nl-sites-over");
  await expect(over).toContainText("The 3 sites added last aren’t checked each week:");
  const named = ((await over.innerText()).match(/checked each week: (.+?)\. Upgrade/) || [])[1] || "";
  const hosts = named.split(/, | and /);
  expect(hosts).toHaveLength(3);
  expect(hosts).toEqual([...hosts].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
  const paused = page.getByRole("row").filter({ hasText: "Paused, over plan limit" });
  await expect(paused).toHaveCount(3);
  const rows = (await paused.getByRole("link").allTextContents()).map((text) => text.trim()).filter(Boolean);
  expect([...new Set(rows)].sort()).toEqual([...hosts].sort());
});

test("on a phone, empty Sites keeps Add site as wide as its words, like the other empty states", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the button only stretched on a phone");
  const email = uniqueEmail(testInfo, "empty-sites-phone");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta/sites");
  const add = page.getByRole("button", { name: "Add site" });
  const field = page.getByLabel("Domain");
  await expect(add).toBeVisible();
  const [button, input] = [await add.boundingBox(), await field.boundingBox()];
  expect(button.width).toBeLessThan(input.width / 2);
  expect(Math.abs(button.x - input.x)).toBeLessThan(2);
});

test("Home tells a fall once: a short two-weight title, grey lines, and a chart with no grid or scale", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "fall-once");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "drop.example", [70, 72, 60]);

  await page.goto("/beta");
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toContainText("drop.example fell at the last check.");
  await expect(title).not.toContainText(/\d+ points?/);
  const weights = await title.evaluate((node) => [
    getComputedStyle(node).fontWeight,
    getComputedStyle(node.querySelector(".nl-title-rest") || node).fontWeight
  ]);
  expect(weights[0]).toBe("600");
  if (await title.locator(".nl-title-rest").count()) expect(weights[1]).toBe("400");

  const chart = page.locator(".nl-home-focal .nl-chart");
  await expect(chart).toBeVisible();
  await expect(chart.locator(".nl-chart-grid")).toHaveCount(0);
  await expect(chart.locator(".nl-chart-scaled")).toHaveCount(0);

  const since = page.locator(".nl-card", { has: page.getByRole("heading", { name: "Since the last check" }) });
  await expect(since.locator(".nl-home-changes")).toHaveCount(0);

  if (!isMobile) {
    const [stroke, grey] = await page.locator(".nl-home-focal .nl-band-row .nl-trend polyline").evaluate((line) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--ink-3)";
      line.closest(".nl-band-row").append(probe);
      const ink = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(line).stroke, ink];
    });
    expect(stroke, "a falling site's line is grey, as on Sites and Clients").toBe(grey);
  }
});

test("a figure whose count did not move since the last check reads Same as the last check, not 0", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "same-as-last");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "steady.example", [64, 64]);

  await page.goto("/beta");
  const toFix = page.locator(".nl-figure", { hasText: "To fix" });
  await expect(toFix.locator(".nl-figure-note")).toHaveText("Same as the last check");
  await expect(toFix.locator(".nl-figure-change")).toHaveCount(0);

  await page.goto("/beta/sites/steady.example");
  const score = page.locator(".nl-figure", { hasText: "Score" });
  await expect(score.locator(".nl-figure-note")).toHaveText("Same as the last check");
  await expect(score.locator(".nl-figure-change")).toHaveCount(0);
});
