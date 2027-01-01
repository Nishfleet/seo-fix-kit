import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ showTour: true });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo */
async function openFirstReport(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "tour-aside");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}`);
  await expect(page.locator(".coach-card")).toBeVisible();
}

/** @param {import("@playwright/test").Page} page the tour is not drawn while something is open over the report */
async function tourStandsAside(page) {
  await expect(page.locator(".coach-card")).toBeHidden();
  await expect(page.locator(".coach-spot")).toBeHidden();
}

test("the report menu opened during the first-report tour is not under it", async ({ page, request }, testInfo) => {
  await openFirstReport(page, request, testInfo);
  const summary = page.locator(".report-header-actions .report-menu > summary");
  await summary.click();
  await expect(page.locator(".report-header-actions .report-menu-panel")).toBeVisible();
  await tourStandsAside(page);
  await page.keyboard.press("Escape");
  await expect(page.locator(".coach-card"), "the tour comes back once the menu closes").toBeVisible();
});

test("the command menu opened during the first-report tour is not under it", async ({ page, request }, testInfo) => {
  await openFirstReport(page, request, testInfo);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator("dialog[open]")).toBeVisible();
  await tourStandsAside(page);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator(".coach-card")).toBeVisible();
});

test("the More sheet and the account menu opened during the first-report tour are not under it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await openFirstReport(page, request, testInfo);
  const opener = isMobile
    ? page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" })
    : page.locator(".nl-account-button");
  await opener.click();
  await expect(page.locator(isMobile ? ".app-more-sheet" : ".nl-account-menu")).toBeVisible();
  await tourStandsAside(page);
});
