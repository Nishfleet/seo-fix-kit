import { expect, test } from "./fixtures.mjs";
import { signIn, seed, busyReport } from "./support/report-session.mjs";
import { expectAtListStart } from "./support/list-start.mjs";

test("the Pages tab leaves top-folder segments to the header's sections, with plain hyphens and link-styled connections", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-pages");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-band-name").first()).toBeVisible();
  await page.getByRole("tab", { name: /^Pages/ }).click();
  await expect(page.getByRole("table", { name: "Score and problems by page segment" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Group pages into your own segments" })).toBeVisible();
  await expect(page.locator(".rnl-map")).toHaveCount(1);
  if (!isMobile) await expect(page.getByRole("region", { name: "Every page, by section" })).toBeHidden();
  if (isMobile) await expect(page.locator(".page-summary-card strong").first()).toHaveText(/^\d+$/);
  const link = page.getByRole("link", { name: "Open this site’s connections →" });
  const colors = await link.evaluate((anchor) => [
    getComputedStyle(anchor).color,
    getComputedStyle(/** @type {HTMLElement} */ (anchor.parentElement)).color
  ]);
  expect(colors[0]).not.toBe(colors[1]);
});

test("the report Pages tab sorts by Score and Problems, says its order and shows 25 a page", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "r5-pages");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  const table = page.getByRole("table", { name: "Crawled pages" });
  await expect(page.getByText("Lowest score first.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How each part of the site is doing" })).toHaveCount(0);
  await expect(page.locator(".page-table-footer")).toContainText(/1–25 of [\d,]+ pages/);
  if (isMobile) {
    await expect(page.locator(".page-summary-card")).toHaveCount(25);
    return;
  }
  await expect(table.locator(".page-table-row:not(.page-table-head)")).toHaveCount(25);
  const score = table.getByRole("columnheader", { name: /Score/ });
  const problems = table.getByRole("columnheader", { name: /Problems/ });
  await expect(score).toHaveAttribute("aria-sort", "ascending");
  await problems.getByRole("button").click();
  await expect(problems).toHaveAttribute("aria-sort", "descending");
  await expect(score).toHaveAttribute("aria-sort", "none");
  const counts = await table
    .locator(".page-table-row:not(.page-table-head)")
    .evaluateAll((rows) => rows.map((row) => Number(row.children[2]?.textContent)));
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  await score.getByRole("button").click();
  await expect(score).toHaveAttribute("aria-sort", "ascending");
  await score.getByRole("button").click();
  await expect(score).toHaveAttribute("aria-sort", "descending");
});

test("the Pages tab's segments action reads as a link with an arrow", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "r6-segments");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  const start = page.getByRole("button", { name: /Group pages into your own segments/ });
  await expect(start).toBeVisible();
  await expect(start).toHaveText("Group pages into your own segments →");
  const accent = await page
    .locator(".report-connections-link a")
    .evaluate((element) => getComputedStyle(element).color);
  await expect(start).toHaveCSS("color", accent);
  await expect(start).toHaveCSS("font-weight", "500");
});

test("the report Pages tab keeps its page and sort in the URL, so reload and Back show the same rows", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "pages-url");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  const footer = page.locator(".page-table-footer");
  await expect(footer).toContainText(/1–25 of/);
  await footer.getByRole("button", { name: "Next" }).click();
  await expect(footer).toContainText(/26–50 of/);
  await expect(page).toHaveURL(/[?&]pp=2.*#pages$/);
  await expectAtListStart(page, "[role=row]:not(.page-table-head), article");
  await page.reload();
  await expect(footer).toContainText(/26–50 of/);
  await page.goBack();
  await expect(footer).toContainText(/1–25 of/);
  if (isMobile) return;
  const table = page.getByRole("table", { name: "Crawled pages" });
  const problems = table.getByRole("columnheader", { name: /Problems/ });
  await problems.getByRole("button").click();
  await expect(page).toHaveURL(/[?&]sort=problems-desc/);
  await page.reload();
  await expect(problems).toHaveAttribute("aria-sort", "descending");
});
