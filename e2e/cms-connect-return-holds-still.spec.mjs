import { expect, test } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

test("returning from the WordPress connect holds the board still and focuses the connected note", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "cms-return-still");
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

  const note = panel.getByRole("status").filter({ hasText: "WordPress is connected." });
  await expect(note).toBeFocused();
  await expect(panel.locator(".cms-edge").filter({ hasText: "Broken addresses and site schema" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await settle(page);
  expect(await shiftSinceStart(page)).toBeLessThan(0.01);
  await expect(note).toBeFocused();
  await expect(note).toBeInViewport();
});
