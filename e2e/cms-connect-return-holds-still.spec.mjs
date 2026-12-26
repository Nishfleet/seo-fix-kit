import { expect, test } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

/** @description Signs in with a paid WordPress report and answers WordPress's approval page as an approving editor.
 * @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label @returns {Promise<string>} the report id */
async function reportReadyToConnect(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  const site = `https://${email
    .split("@")[0]
    .replace(/[^a-z0-9-]/g, "-")
    .slice(-50)}.wp.example`;
  const id = await seed(request, {
    ownerEmail: email,
    reportUrl: `${site}/`,
    pages: [{ url: `${site}/`, static: { generator: "WordPress 6.5.2" } }]
  });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", site);
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    return route.fulfill({
      status: 302,
      headers: { location: new URL(success.pathname + success.search, page.url()).href }
    });
  });
  return id;
}

test("returning from the WordPress connect holds the board still and focuses the connected note", async ({
  page,
  request
}, testInfo) => {
  const id = await reportReadyToConnect(page, request, testInfo, "cms-return-still");
  await watchLayoutShifts(page);
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  const releaseSiteTools = await holdRequests(page, /\/wordpress-site\?/);
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await page.waitForURL(/[?&]cms=wordpress/);
  await expect(page.locator(".team-repair-panel")).toBeVisible();
  await startCounting(page);
  releaseSiteTools();

  const note = panel.getByRole("status").filter({ hasText: "Access approved." });
  await expect(note).toBeFocused();
  await expect(panel.locator(".cms-edge").filter({ hasText: "Broken addresses and site schema" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await settle(page);
  expect(await shiftSinceStart(page)).toBeLessThan(0.01);
  await expect(note).toBeFocused();
  await expect(note).toBeInViewport();
});

test("once the WordPress return shows its note, ?cms= leaves the address, so a reload doesn't show the return again", async ({
  page,
  request
}, testInfo) => {
  const id = await reportReadyToConnect(page, request, testInfo, "cms-return-clears");
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await page.waitForURL(/[?&]cms=wordpress/);
  await expect(panel.getByRole("status").filter({ hasText: "Access approved." })).toBeFocused();
  await expect(page).not.toHaveURL(/[?&]cms=/);
  await expect(page).toHaveURL(/#repair$/);

  await page.reload();
  await expect(panel.getByText(/Connected to WordPress/)).toBeVisible();
  await expect(panel.getByText("Access approved.")).toHaveCount(0);
});
