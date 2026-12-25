import { NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page */
async function openRepairBoard(page) {
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toBeVisible();
}

/** The old look applies fixes on the report itself; the new look keeps them on the Repair board.
 * @param {import("@playwright/test").Page} page
 * @param {string} look
 */
async function expectFixFiles(page, look) {
  if (look === "old") await expect(page.getByRole("region", { name: "Fix files" })).toBeVisible();
  else await expect(page.getByRole("link", { name: "Download fix files" }).first()).toBeVisible();
}

for (const look of ["old", "new"]) {
  test(`an owner with a Fix Pack connects WordPress, previews, applies and undoes a fix (${look} look)${look === "old" ? " @old-look" : ""}`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `cms-${look}`);
    const site = `https://${email
      .split("@")[0]
      .replace(/[^a-z0-9-]/g, "-")
      .slice(-50)}.wp.example`;
    await signIn(page, request, email);
    const { id } = await (
      await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `${site}/` } })
    ).json();
    await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });

    await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
      const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
      success.searchParams.set("site_url", site);
      success.searchParams.set("user_login", "editor");
      success.searchParams.set("password", "abcd efgh ijkl");
      const local = new URL(success.pathname + success.search, page.url());
      return route.fulfill({ status: 302, headers: { location: local.href } });
    });

    await page.goto(`/beta/reports/${id}?look=${look}`);
    if (look === "new") await openRepairBoard(page);
    const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
    if (look === "old") await expect(panel.getByRole("heading", { name: "Apply the fixes in your CMS" })).toBeVisible();
    await panel.getByRole("button", { name: "Connect WordPress" }).click();
    await expect(panel.getByText("WordPress is connected.")).toBeVisible();
    await expect(panel.getByText(/Connected to WordPress/)).toBeVisible();

    await panel.getByRole("button", { name: /^Preview \d+ fix/ }).click();
    const aboutField = panel.getByRole("textbox", { name: "New meta description for /about" });
    await expect(aboutField).toBeVisible();
    await panel.screenshot({ path: testInfo.outputPath("cms-preview.png") });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    if (isMobile) return;
    await expect(panel.getByText("Old about text")).toBeVisible();
    await aboutField.fill("Acme makes hand-finished widgets in small batches.");

    await panel.getByRole("button", { name: /^Apply \d+ change/ }).click();
    await expect(panel.getByText(/^Applied/)).toBeVisible();
    await panel.getByRole("button", { name: "Check it worked" }).click();
    await expect(panel.getByText(/fields show on the live page/)).toBeVisible();
    await panel.screenshot({ path: testInfo.outputPath("cms-applied.png") });

    await panel.getByRole("button", { name: "Undo" }).click();
    await expect(panel.getByText(/^Undone/)).toBeVisible();
  });
}

test("an account whose fix files are unlocked without a Fix Pack order can connect WordPress, and isn't offered a Fix Pack", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "cms-unlocked");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client-one.wp.example/" } })
  ).json();
  for (const look of NEW_LOOK_ON ? ["new"] : ["old", "new"]) {
    await page.goto(`/beta/reports/${id}?look=${look}`);
    await expect(page.locator("#fix-pack"), `${look} look offers no Fix Pack`).toHaveCount(0);
    if (look === "new") {
      await expect(page.locator(".report-header").getByRole("link", { name: "Download fix files" })).toBeVisible();
      await expect(
        page.locator(".cms-fix-panel, .assistant-panel").locator("visible=true"),
        "the report itself stays the problem list"
      ).toHaveCount(0);
      await openRepairBoard(page);
    }
    const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
    await expect(panel.getByRole("button", { name: "Connect WordPress" }), `${look} look`).toBeVisible();
    await expect(
      panel.locator("details.cms-other-cms"),
      `${look} look folds the other CMSs when the platform is unknown`
    ).not.toHaveAttribute("open", "");
    await expect(panel.getByRole("button", { name: "Connect Ghost" })).toBeHidden();
    await expectFixFiles(page, look);
  }
});

test("a report unlocked free says so, offers WordPress and the fix files, and no Fix Pack", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "cms-granted");
  await signIn(page, request, email);
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client-two.wp.example/" } })
  ).json();
  await request.post("/__e2e/report-grant", {
    data: { ownerEmail: email, reportId: id, targetHost: "client-two.wp.example" }
  });
  for (const look of NEW_LOOK_ON ? ["new"] : ["old", "new"]) {
    await page.goto(`/beta/reports/${id}?look=${look}`);
    await expect(
      page.getByText("This report is unlocked free for client-two.wp.example."),
      `${look} look`
    ).toBeVisible();
    await expect(page.locator("#fix-pack"), `${look} look offers no Fix Pack`).toHaveCount(0);
    if (look === "new") {
      await page.getByRole("button", { name: "Open the Repair board" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toBeVisible();
    }
    const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
    await expect(panel.getByRole("button", { name: "Connect WordPress" }), `${look} look`).toBeVisible();
    await expectFixFiles(page, look);
  }
});
