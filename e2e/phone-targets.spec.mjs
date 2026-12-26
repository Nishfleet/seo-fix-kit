import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} control @returns {Promise<boolean>} whether a press 19px above, below,
 * left and right of its middle still reaches it */
const takes40px = async (control) => {
  await control.evaluate((element) => element.scrollIntoView({ block: "center" }));
  return control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    return [
      [x, y - 19],
      [x, y + 19],
      [x - 19, y],
      [x + 19, y]
    ].every(([left, top]) => element.contains(document.elementFromPoint(left, top)));
  });
};

test("on a phone small controls take a press across 40px", async ({ page, request, isMobile }, testInfo) => {
  test.skip(!isMobile, "40px is the phone target");
  await signIn(page, request, uniqueEmail(testInfo, "phone-targets"), { look: "new" });
  await page.goto("/beta/settings/security?look=new");
  await expect(page.getByRole("heading", { name: "Account activity" })).toBeVisible();
  expect(await takes40px(page.locator(".settings-panel .settings-hint > summary").first()), "?").toBe(true);
  expect(await takes40px(page.getByRole("button", { name: "Sign out here" })), "Sign out here").toBe(true);
  await page.goto("/beta/settings/notifications?look=new");
  expect(await takes40px(page.getByRole("switch").first()), "switch").toBe(true);
  await page.goto("/beta/settings/general?look=new");
  expect(
    await takes40px(page.getByRole("radiogroup", { name: "Appearance" }).getByRole("radio").nth(1)),
    "segment"
  ).toBe(true);
});

test("on a phone the problem drawer's controls and the report's filters take a press across 40px", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "40px is the phone target");
  await busyReport(page, request, testInfo, "phone-targets-report");
  expect(await takes40px(page.locator(".rnl-pill-summary").first()), "filter pill").toBe(true);
  await page.locator(".finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  await expect(drawer).toBeVisible();
  await drawer.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  for (const name of ["Close", "Next problem"])
    expect(await takes40px(drawer.getByRole("button", { name, exact: true })), name).toBe(true);
});

test("inline actions in a sentence or a fold keep a 24px target on a desktop", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones have the 40px target");
  const id = await busyReport(page, request, testInfo, "desktop-targets");
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const options = page.locator(".share-nl-options > summary");
  await expect(options).toBeVisible();
  expect((await options.boundingBox()).height).toBeGreaterThanOrEqual(24);
});
