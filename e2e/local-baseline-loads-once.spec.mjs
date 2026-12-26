import { expect, test } from "./fixtures.mjs";
import { busyReport, openInsight, reportMenu } from "./support/report-session.mjs";

const DEPTH = {
  status: "ready",
  previousAt: "2026-12-01",
  changes: [],
  googleUpdated: [],
  statuses: [],
  sameAddress: [],
  reviewTrend: null,
  performance: null,
  voice: null,
  compare: null,
  askMaps: null,
  aiAnswers: null
};

test("the local baseline is asked for once, however often Insights is opened again, and a save shows at once", async ({
  page,
  request
}, testInfo) => {
  let asked = 0;
  await page.route(/\/api\/reports\/[^/]+\/local-baseline$/, async (route) => {
    const saving = route.request().method() === "POST";
    if (!saving) asked += 1;
    await route.fulfill({
      json: {
        ok: true,
        canSave: true,
        baseline: saving ? {} : null,
        comparison: saving ? { savedAt: "2026-12-26", week: 0, due: false, dueOn: "2027-03-20", rows: [] } : null
      }
    });
  });
  await page.route(/\/api\/reports\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const report = body.report || body;
    report.localDepth = DEPTH;
    await route.fulfill({ response, json: body });
  });
  const id = await busyReport(page, request, testInfo, "baseline-once");
  await reportMenu(page, "Insights");
  const panel = (await openInsight(page, "Google profile and reviews")).locator(".local-baseline");
  await expect(panel.getByRole("button", { name: "Save baseline" })).toBeVisible();

  await page.goBack();
  await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
  await expect(panel).toBeHidden();
  await page.goForward();
  await expect(panel.getByRole("button", { name: "Save baseline" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked, "asked once for this report").toBe(1);

  await panel.getByRole("button", { name: "Save baseline" }).click();
  await expect(panel.getByRole("button", { name: "Save a new baseline" })).toBeVisible();
  expect(page.url()).toContain(id);
});
