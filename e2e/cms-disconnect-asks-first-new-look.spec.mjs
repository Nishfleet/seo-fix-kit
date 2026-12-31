import { expect, test } from "./fixtures.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

test("disconnecting WordPress asks first, then hands focus to the connect form with no stale connected note", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "cms-disconnect");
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
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await expect(panel.getByText(/Connected to WordPress/)).toBeVisible();
  await expect(panel.getByText(/WordPress is connected/)).toHaveCount(0);

  const disconnect = panel.getByRole("button", { name: "Disconnect", exact: true });
  const box = await disconnect.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(24);
  await disconnect.click();
  const confirm = panel.getByRole("button", { name: "Disconnect WordPress" });
  await expect(confirm).toBeFocused();
  await expect(panel.getByText(/Connected to WordPress/)).toBeVisible();
  await confirm.click();

  const connect = panel.getByRole("button", { name: "Connect WordPress" });
  await expect(connect).toBeFocused();
  await expect(connect).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("WordPress disconnected.")).toBeVisible();
  await expect(panel.getByText(/Connected to WordPress/)).toHaveCount(0);
  await expect(panel.getByText("Access approved.", { exact: false })).toHaveCount(0);
});

test("the AI-written fixes block counts the title and description problems the board lists instead of claiming every page is fine", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "ai-fixes-board-count");
  const reportUrl = "https://orbitbikes.example/";
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: reportUrl } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const block = page.locator(".ai-fixes-panel");
  await expect(block.getByText("76 pages need a better title or description.", { exact: false })).toBeVisible();
  await expect(block.getByText("Nothing to write")).toHaveCount(0);
  await expect(block).not.toContainText(/\b0 (pages|images)\b/);
  const heading = await block.locator(".section-heading").boundingBox();
  const note = await block.getByText("AI-written fixes are switching on soon.").boundingBox();
  expect(note.y - (heading.y + heading.height)).toBeGreaterThanOrEqual(8);
});
