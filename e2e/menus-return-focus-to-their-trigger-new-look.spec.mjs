import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test.skip(({ isMobile }) => isMobile, "the filter pills and the bulk More menu are the wider screens' controls");

test("picking a filter or sort option by keyboard closes its menu and returns focus to the pill", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "pill-pick-focus");
  const severity = page.locator(".rnl-pill-summary", { hasText: "Severity" });
  await severity.focus();
  await page.keyboard.press("Enter");
  const options = page.getByRole("group", { name: "Severity" });
  await expect(options).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(options.getByRole("button", { name: /^Critical/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/[?&]severity=critical/);
  await expect(options).toBeHidden();
  await expect(page.locator(".rnl-pill-summary", { hasText: "Severity" })).toBeFocused();

  const sort = page.locator(".rnl-pill-summary", { hasText: "Sort" });
  await sort.click();
  await page.getByRole("group", { name: "Sort" }).getByRole("button", { pressed: false }).first().click();
  await expect(page).toHaveURL(/[?&]sort=/);
  await expect(
    page.locator(".rnl-pill-summary", { hasText: "Sort" }),
    "a mouse pick lands on the pill too"
  ).toBeFocused();
});

test("the bulk More menu opens on its first item that can be picked and hangs clear of the bar", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "more-first-enabled");
  await reportMenu(page, "Repair board");
  const rows = page.locator(".team-repair-panel .issue-board-row");
  await rows.nth(0).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  const more = bar.getByRole("button", { name: "More actions" });
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = bar.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Clear due" })).toHaveAttribute("aria-disabled", "true");
  const focused = menu.locator(":focus");
  await expect(focused).toHaveCount(1);
  await expect(focused, "the disabled Clear due is skipped").not.toHaveAttribute("aria-disabled", "true");

  const [barBox, menuBox] = await Promise.all([bar.boundingBox(), menu.boundingBox()]);
  expect(menuBox.y + menuBox.height, "the menu ends above the bar's top edge").toBeLessThanOrEqual(barBox.y);

  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
});
