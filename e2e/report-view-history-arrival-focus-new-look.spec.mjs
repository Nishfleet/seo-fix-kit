import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test("going back or forward into a report view puts focus on the view's heading", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "view-history-focus");
  await reportMenu(page, "Repair board");
  const heading = page.getByRole("heading", { level: 1, name: "Repair board", exact: true });
  await expect(heading).toBeFocused();

  await page.goBack();
  await expect(page.locator(".report-header")).toBeVisible();
  await page.locator("body").evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
  await page.goForward();
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  expect(await page.evaluate(() => window.scrollY), "the view opens at its top").toBeLessThan(120);
});
