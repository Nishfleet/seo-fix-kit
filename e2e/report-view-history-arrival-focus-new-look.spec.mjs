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

for (const [hash, name] of [
  ["repair", "Repair board"],
  ["share", "Share"],
  ["insights", "Insights"]
]) {
  test(`going Back to ${name} from another page puts focus on its heading once the report has loaded`, async ({
    page,
    request
  }, testInfo) => {
    const id = await busyReport(page, request, testInfo, `view-back-focus-${hash}`);
    await page.goto(`/beta/reports/${id}#${hash}`);
    const heading = page.locator(`#report-view-${hash}`);
    await expect(heading).toBeVisible();
    await page.evaluate(() => {
      const link = /** @type {HTMLElement} */ (
        [...document.querySelectorAll('a[href="/beta"], a[href="/beta/sites"]')].find((a) => a.getClientRects().length)
      );
      link.click();
    });
    await expect(heading).toBeHidden();
    await page.goBack();
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
  });
}
