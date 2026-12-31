import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test("reopening the Repair board after Show more lands on its heading at the top, not on the row Show more focused", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-reopen-focus");
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  const rows = board.locator(".issue-board-row");
  await board.getByRole("button", { name: "Show 12 more" }).click();
  await expect(rows.nth(12).locator("summary"), "Show more still focuses the first new row").toBeFocused();

  const crumb = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "orbitbikes.example" });
  const heading = page.getByRole("heading", { level: 1, name: "Repair board", exact: true });
  for (let visit = 0; visit < 2; visit += 1) {
    await crumb.click();
    await expect(page.getByRole("tab", { name: /To fix/, selected: true })).toBeVisible();
    await reportMenu(page, "Repair board");
    await expect(heading).toBeFocused();
    await expect(rows, "the rows Show more drew are kept").toHaveCount(24);
    expect(await page.evaluate(() => window.scrollY), "the board opens at its top").toBeLessThan(120);
  }

  await page.reload();
  await expect(rows, "a reload after reopening draws them too").toHaveCount(24);

  await crumb.click();
  await expect(page.getByRole("tab", { name: /To fix/, selected: true })).toBeVisible();
  await page.goForward();
  await expect(heading).toBeVisible();
  await expect(
    rows.nth(12).locator("summary"),
    "history forward into the board leaves the rows alone"
  ).not.toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(120);
});
