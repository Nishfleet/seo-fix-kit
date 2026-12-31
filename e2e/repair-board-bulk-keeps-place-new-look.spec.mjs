import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} status */
async function setLastTwoRows(page, request, testInfo, status) {
  await busyReport(page, request, testInfo, `board-bulk-place-${status}`);
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  const rows = board.locator(".issue-board-row");
  await expect(rows).toHaveCount(12);
  await rows.nth(10).getByRole("checkbox").check();
  await rows.nth(11).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByLabel("Status").focus();
  const before = await page.evaluate(() => window.scrollY);
  expect(before, "the last rows are a scroll away from the top").toBeGreaterThan(200);
  await bar.getByLabel("Status").selectOption(status);
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("2 problems");
  return { board, rows, before };
}

test("a bulk status change on the Repair board keeps the page where it was, with focus on the first changed row", async ({
  page,
  request
}, testInfo) => {
  const { rows, before } = await setLastTwoRows(page, request, testInfo, "in_progress");
  await expect(rows.nth(10).locator(".issue-board-meta .status-pill")).toHaveText(/in progress/i);
  await expect(rows.nth(10).getByRole("checkbox")).toBeFocused();
  await expect(rows.nth(10).getByRole("checkbox")).toBeInViewport();
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(4);
});

test("a bulk action that takes the rows off the Repair board keeps the page where it was, with focus on a row beside them", async ({
  page,
  request
}, testInfo) => {
  const { board, before } = await setLastTwoRows(page, request, testInfo, "ignored");
  await expect(board.locator(".team-board-count")).toContainText("of 98 page fixes");
  const focused = board.locator(".issue-board-check:focus");
  await expect(focused, "focus stays on a row, not the page body").toBeInViewport();
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(4);
});

test("moving focus into the bulk bar, opening its actions and closing them again keeps the board where it was", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-bulk-focus-place");
  await reportMenu(page, "Repair board");
  const rows = page.locator(".team-repair-panel .issue-board-row");
  await expect(rows).toHaveCount(12);
  await rows.nth(6).getByRole("checkbox").scrollIntoViewIfNeeded();
  await rows.nth(5).getByRole("checkbox").check();
  await rows.nth(6).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  await expect(bar).toBeInViewport();
  const before = await page.evaluate(() => window.scrollY);
  const moved = async () => Math.abs((await page.evaluate(() => window.scrollY)) - before);

  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).focus();
  else await bar.getByRole("button", { name: "More actions" }).focus();
  expect(await moved(), "focus arriving in the bar").toBeLessThan(4);
  await page.keyboard.press("Enter");
  expect(await moved(), "opening the actions").toBeLessThan(4);
  await page.keyboard.press("Escape");
  expect(await moved(), "closing the actions").toBeLessThan(4);
});
