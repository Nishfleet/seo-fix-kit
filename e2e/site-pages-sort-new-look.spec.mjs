import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { seedSite } from "./support/seed-site.mjs";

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
