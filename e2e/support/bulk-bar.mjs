/**
 * Finds one of the bulk bar's actions. The phone bar lists them as buttons once its Actions toggle is open; wider bars
 * keep them in the More actions menu, which this opens when it is closed.
 * @param {import("@playwright/test").Locator} bar
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} name
 * @returns {Promise<import("@playwright/test").Locator>}
 */
export async function bulkAction(bar, testInfo, name) {
  if (testInfo.project.name === "mobile") return bar.getByRole("button", { name, exact: true });
  const menu = bar.getByRole("menu");
  if (!(await menu.isVisible())) await bar.getByRole("button", { name: "More actions" }).click();
  return menu.getByRole("menuitem", { name, exact: true });
}
