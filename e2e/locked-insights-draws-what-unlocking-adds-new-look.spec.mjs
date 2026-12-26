import { expect, test } from "./fixtures.mjs";
import { holdRequests, settle } from "./layout-shift.mjs";
import { busyReport, reportMenu, seed, signIn } from "./support/report-session.mjs";

test("locked Insights draws what the Fix Pack adds, with a way to get it, above the tools", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "insights-locked");
  await reportMenu(page, "Insights");
  const panel = page.locator("#report-panel-insights");
  const card = panel.locator(".app-empty-state").filter({ hasText: "See what your fixes change" });
  await expect(card.locator(".app-empty-art")).toBeVisible();
  const first = panel.locator(".nl-insight:not([hidden])").first();
  await expect(first).toBeVisible();
  expect((await card.boundingBox()).y).toBeLessThan((await first.boundingBox()).y);
  await card.getByRole("link", { name: "See the Fix Pack" }).click();
  await expect(page.locator("#fix-pack")).toBeFocused();
  await expect(page.locator("#fix-pack")).toBeInViewport();
});

test("Insights on an unlocked report has no Fix Pack card", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "insights-unlocked");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  const panel = page.locator("#report-panel-insights");
  await expect(panel.locator(".nl-insight:not([hidden])").first()).toBeVisible();
  await expect(panel.getByText("See what your fixes change")).toHaveCount(0);
});

test("Insights opened cold draws the Fix Pack card with the tools, not above them later", async ({
  page,
  request
}, testInfo) => {
  const id = await busyReport(page, request, testInfo, "insights-cold");
  await page.goto("/beta");
  const release = await holdRequests(page, /\/api\/reports\/[^/]+\/fix-kit$/);
  await page.goto(`/beta/reports/${id}?look=new#insights`);
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  await settle(page);
  await expect(page.locator("#report-panel-insights .nl-insight")).toHaveCount(0);
  release();
  await expect(page.getByText("See what your fixes change")).toBeVisible();
});
