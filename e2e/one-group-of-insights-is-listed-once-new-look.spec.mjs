import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test("Insights with only one group of tools lists each tool once, with no overview repeating the rows", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "insights-one-group");
  await reportMenu(page, "Insights");
  const panel = page.locator("#report-panel-insights");
  await expect(panel.locator(".nl-insight:not([hidden]) > summary").first()).toBeVisible();
  await expect(panel.locator(".nl-insights-group:not([hidden])"), "a locked report has one group").toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Insights overview" })).toHaveCount(0);
});
