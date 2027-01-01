import { expect, test } from "./fixtures.mjs";
import { openView, trackedSite } from "./support/ai-visibility-site.mjs";

test("Escape closes the open export menu before the drawer around it", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "esc-export-menu");
  const drawer = await openView(page, "Sources AI cites");
  const summary = drawer.locator(".table-export-menu summary").first();
  const menu = drawer.locator(".table-export-menu details").first();
  const csv = menu.getByRole("button", { name: "Download CSV" });

  await summary.click();
  await expect(csv).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open");
  await expect(summary).toBeFocused();
  await expect(drawer).toBeVisible();
  await expect(drawer).not.toHaveAttribute("data-closing");

  await summary.press("ArrowDown");
  await expect(csv).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(summary).toBeFocused();
  await expect(drawer).toBeVisible();

  await summary.click();
  await expect(csv).toBeVisible();
  await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open");
  await expect(summary).toBeFocused();
  await expect(drawer).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("an export menu closes when focus leaves it, so Escape then closes the drawer", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "esc-menu-left");
  const drawer = await openView(page, "Sources AI cites");
  const menu = drawer.locator(".table-export-menu details").first();

  await menu.locator("summary").click();
  await menu.getByRole("button", { name: "Copy for Sheets" }).focus();
  await page.keyboard.press("Tab");
  await expect(menu).not.toHaveAttribute("open");
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});
