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

test("the first view opened from a scrolled report starts at its top, not at the report's scroll offset", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-first-open");
  const views = page.getByRole("tab", { name: /To fix/, selected: true });
  await expect(views).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 40));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(40);
  await reportMenu(page, "Repair board");
  await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY), "the board opens at its top").toBe(0);
});

test("Back from a view leaves the report where it was left, even when its tabs are below the fold", async ({
  page,
  request
}, testInfo) => {
  const { width } = page.viewportSize() || { width: 390 };
  await page.setViewportSize({ width, height: 420 });
  await busyReport(page, request, testInfo, "board-back-place");
  const heading = page.getByRole("heading", { level: 1, name: "Repair board", exact: true });
  const menu = page.locator(".report-header .report-menu-button");
  await expect(menu).toBeInViewport();
  await reportMenu(page, "Repair board");
  await expect(heading).toBeFocused();
  await page.goBack();
  await expect(menu).toBeFocused();
  expect(await page.evaluate(() => window.scrollY), "the report comes back at its top").toBe(0);
});
