import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test("reaching a toast with its shortcut after a mouse click shows a visible focus ring", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "toast-shortcut-ring");
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  const rows = board.locator(".issue-board-row");
  await expect(rows).toHaveCount(12);
  await rows.nth(0).getByRole("checkbox").click();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByLabel("Status").selectOption("in_progress");
  const undo = page.getByRole("region", { name: "Notifications" }).getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();

  await board.locator(".issue-board-select-all").click();
  await page.keyboard.press("Alt+T");
  await expect(undo).toBeFocused();
  const outline = await undo.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(outline.style, "the focused toast button draws a ring").not.toBe("none");
  expect(outline.width).toBeGreaterThanOrEqual(2);

  await undo.click();
  await page.keyboard.press("Alt+T");
  await expect(undo).toHaveCount(0);
});
