import { expect, test } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} control @param {number} side
 * @returns {Promise<boolean>} whether presses across that height, around its middle, still reach it */
const takesHeight = async (control, side) => {
  await control.evaluate((element) => element.scrollIntoView({ block: "center" }));
  return control.evaluate((element, reach) => {
    const box = element.getBoundingClientRect();
    const x = box.left + Math.min(box.width, 60) / 2;
    const y = box.top + box.height / 2;
    return [y - reach, y + reach].every((top) => element.contains(document.elementFromPoint(x, top)));
  }, side / 2 - 1.5);
};

test("the Fix Pack fold and the problem drawer's guide link take a press at full target height", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "fold-targets");
  const side = isMobile ? 40 : 24;
  expect(await takesHeight(page.locator(".paid-panel-more > summary"), side), "What you get").toBe(true);
  await page.locator(".finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  await expect(drawer).toBeVisible();
  await drawer.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  await drawer.locator(".finding-more > summary").click();
  expect(await takesHeight(drawer.locator(".finding-links .source-link"), side), "guide link").toBe(true);
});
