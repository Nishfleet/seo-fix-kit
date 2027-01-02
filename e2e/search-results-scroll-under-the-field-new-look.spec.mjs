import { expect, test } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

test("arrowing through Search keeps the chosen result and the field in view", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "search-arrows");
  const { width } = page.viewportSize() || { width: 390 };
  await page.setViewportSize({ width, height: 520 });
  await page.keyboard.press("Control+k");
  const field = page.getByRole("combobox");
  await expect(field).toBeFocused();
  const chosen = page.getByRole("option", { selected: true });
  await expect(page.getByRole("option").nth(5)).toBeAttached();
  await page.keyboard.press("ArrowUp");
  await expect(chosen, "the last result, reached from the first").toBeInViewport({ ratio: 1 });
  await expect(field).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("listbox"), "the results are no tab stop of their own").toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("ArrowDown");
  await expect(chosen, "the first result again").toBeInViewport({ ratio: 1 });
  await expect(field).toBeInViewport({ ratio: 1 });
});
