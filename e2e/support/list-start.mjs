import { expect } from "../fixtures.mjs";

const TOP_BAR = 60;

/** @param {import("@playwright/test").Page} page @returns the top of the paged list on screen */
export const listStart = (page) => page.getByRole("group", { name: "Current page", exact: true });

/** @param {import("@playwright/test").Page} page the list starts below the top bar, high on the screen, and whatever
 *   holds focus is on screen too
 * @param {string} [rows] what a row of the list is */
export async function expectAtListStart(page, rows = "tbody tr") {
  const height = page.viewportSize().height;
  const top = () => listStart(page).evaluate((node) => node.getBoundingClientRect().top);
  await expect.poll(top, "the list starts below the top bar").toBeGreaterThanOrEqual(TOP_BAR);
  expect(await top(), "the list starts high on the screen").toBeLessThan(height / 2);
  await expect(listStart(page).locator(rows).filter({ visible: true }).first()).toBeInViewport();
  await expect(page.locator(":focus")).toBeInViewport();
}
