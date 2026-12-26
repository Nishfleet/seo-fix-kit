import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test("changing a Repair board filter brings up Save view without moving the board under the filters", async ({
  page,
  request
}, testInfo) => {
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 390, height: 844 });
  await busyReport(page, request, testInfo, "board-filter-still");
  await reportMenu(page, "Repair board");
  const summary = page.locator(".team-board-summary");
  await expect(summary).toBeVisible();
  await expect(page.locator(".repair-filters .table-export-menu, .repair-filters [aria-busy]").first()).toBeVisible();
  const top = () => summary.evaluate((node) => Math.round(node.getBoundingClientRect().top + window.scrollY));
  const before = await top();

  await page.getByLabel("Assigned to").selectOption("me");
  await expect(page.getByRole("button", { name: "Save view" })).toBeVisible();
  expect(await top(), "the board summary stays where it was").toBe(before);

  await page.getByLabel("Assigned to").selectOption("");
  await expect(page.getByRole("button", { name: "Save view" })).toHaveCount(0);
  expect(await top(), "and stays there when the filter is cleared").toBe(before);
});
