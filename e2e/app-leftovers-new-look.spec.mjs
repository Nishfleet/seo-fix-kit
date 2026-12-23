import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/**
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} host
 * @param {number[]} scores one report per score, a week apart, the last one yesterday
 * @param {object} [last] extra fields for the newest report
 */
async function seedSite(request, email, host, scores = [], last = {}) {
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  for (const [index, score] of scores.entries()) {
    const daysAgo = (scores.length - 1 - index) * 7 + 1;
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        score,
        daysAgo,
        reportUrl: `https://${host}/`,
        ...(index === scores.length - 1 ? last : {})
      }
    });
  }
}

test("Sites draws a trend only from three checks, and the pager button that can't move looks switched off", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "sites-trend");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await seedSite(request, email, "three.example", [60, 64, 66]);
  await seedSite(request, email, "two.example", [60, 62]);
  for (let index = 0; index < 24; index += 1) {
    await request.post("/__e2e/site", {
      data: { ownerEmail: email, host: `shop-${String(index).padStart(2, "0")}.example` }
    });
  }

  await page.goto("/beta/sites");
  const rows = page.locator(".nl-sites-table tbody tr");
  await expect(rows).toHaveCount(25);
  if (!isMobile) {
    const trend = (host) => rows.filter({ hasText: host }).locator("td").nth(3);
    await expect(trend("three.example").locator("svg.nl-trend")).toHaveCount(1);
    await expect(trend("two.example").locator("svg")).toHaveCount(0);
    await expect(trend("two.example")).toHaveText("–");
  }

  const previous = page.getByRole("button", { name: "Previous" });
  const next = page.getByRole("button", { name: "Next" });
  const frame = (button) => button.evaluate((node) => getComputedStyle(node).borderTopColor);
  const transparent = "rgba(0, 0, 0, 0)";
  await expect(previous).toBeDisabled();
  expect(await frame(previous)).toBe(transparent);
  expect(await frame(next)).not.toBe(transparent);
  await next.click();
  await expect(page.getByText("26 – 26 of 26 sites")).toBeVisible();
  await expect(next).toBeDisabled();
  expect(await frame(next)).toBe(transparent);
  expect(await frame(previous)).not.toBe(transparent);
});

test("a site's Pages tab sorts by its column heads like Sites", async ({ page, request, isMobile }, testInfo) => {
  const email = uniqueEmail(testInfo, "site-pages-sort");
  await signIn(page, request, email, { look: "new" });
  const page_ = (path, score, critical, warnings, wordCount) => ({
    url: `https://pages.example${path}`,
    path,
    score,
    critical,
    warnings,
    notices: 0,
    h1: `Heading ${path}`,
    wordCount
  });
  await seedSite(request, email, "pages.example", [70], {
    pageSummaries: [page_("/about", 90, 0, 1, 300), page_("/pricing", 40, 1, 3, 900), page_("/blog", 75, 0, 2, 1500)]
  });

  await page.goto("/beta/sites/pages.example");
  await page.getByRole("tab", { name: /Pages/ }).click();
  const table = page.getByRole("table", { name: "Pages in the latest audit" });
  const firstPage = table.locator("tbody tr").first().locator("td").first();
  const problems = table.getByRole("columnheader", { name: /Problems/ });
  const score = table.getByRole("columnheader", { name: /Score/ });
  await expect(score).toHaveAttribute("aria-sort", "ascending");
  await expect(problems).toHaveAttribute("aria-sort", "none");
  await expect(firstPage).toHaveText("/pricing");
  await score.getByRole("button").click();
  await expect(score).toHaveAttribute("aria-sort", "descending");
  await expect(firstPage).toHaveText("/about");
  await problems.getByRole("button").click();
  await expect(problems).toHaveAttribute("aria-sort", "descending");
  await expect(firstPage).toHaveText("/pricing");

  await table.getByRole("columnheader", { name: /Page/ }).getByRole("button").click();
  await expect(table.locator("tbody tr td:first-child")).toHaveText(["/about", "/blog", "/pricing"]);
  if (!isMobile) {
    await table.getByRole("columnheader", { name: /Words/ }).getByRole("button").click();
    await expect(firstPage).toHaveText("/blog");
  }
});

test("Home's how-did-you-hear note offers Save only once something is picked, and Skip ends it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-heard-note");
  await signIn(page, request, email, { look: "new" });

  const question = page.getByRole("form", { name: "How did you hear about us?" });
  await expect(question).toBeVisible();
  const save = question.getByRole("button", { name: "Save" });
  await expect(save).toBeHidden();
  await expect(question.getByRole("button", { name: "Skip" })).toBeVisible();
  await question.getByLabel("How did you hear about us?").selectOption({ index: 1 });
  await expect(save).toBeVisible();
  await expect(save).toBeEnabled();
  await question.getByRole("button", { name: "Skip" }).click();
  await expect(question).toHaveCount(0);
});

test("Billing says no paid data is used yet instead of an empty meter", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "billing-no-spend");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });

  await page.goto("/beta/settings/billing");
  const paid = page.locator("section", { has: page.getByRole("heading", { name: "Paid data" }) });
  await expect(paid).toContainText(
    /No paid data used yet this month\. Your limit is \$[\d,]+, and it resets on the 1st\./
  );
  await expect(paid).not.toContainText("$0.00");
  await expect(paid.getByRole("progressbar")).toHaveCount(0);
});

test("Home lists sites lowest score first like Sites, and hides the range tabs until the checks span a month", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-order");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "dropped.example", [78, 80, 60]);
  await seedSite(request, email, "steady.example", [49, 50, 52]);

  await page.goto("/beta");
  const names = page.locator(".nl-home-focal .nl-band-name");
  await expect(names).toHaveCount(2);
  await expect(names.first()).toHaveText("steady.example");
  await expect(names.last()).toHaveText("dropped.example");
  await expect(page.locator(".nl-chart")).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Range" })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "12 weeks" })).toHaveCount(0);

  await page.goto("/beta/sites");
  const first = page.locator(".nl-sites-table tbody tr").first().getByRole("link").first();
  await expect(first).toHaveText("steady.example");
});
