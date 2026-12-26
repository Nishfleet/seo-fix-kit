import { expect, test } from "./fixtures.mjs";
import { busyReport, seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} control @param {number} side
 * @returns {Promise<boolean>} whether presses across that height, around its middle, still reach it */
const takesHeight = async (control, side) => {
  await control.evaluate((element) => element.scrollIntoView({ block: "center" }));
  return control.evaluate(
    (element, reach) => {
      const box = element.getBoundingClientRect();
      const x = box.left + Math.min(box.width, 60) / 2;
      const y = box.top + box.height / 2;
      return [y - reach, y + reach].every((top) => element.contains(document.elementFromPoint(x, top)));
    },
    side / 2 - 1.5
  );
};

test("the Fix Pack fold and the problem drawer's guide link take a press at full target height", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "fold-targets");
  const side = isMobile ? 40 : 24;
  expect(await takesHeight(page.locator(".paid-panel-more > summary"), side), "What you get").toBe(true);
  await page.locator(".finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  await expect(drawer).toBeVisible();
  await drawer.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  await drawer.locator(".finding-more > summary").click();
  expect(await takesHeight(drawer.locator(".finding-links .source-link"), side), "guide link").toBe(true);
});

test("an open Repair board row has no misused role, and the posting accounts fold takes a full-size press", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const id = await busyReport(page, request, testInfo, "board-row-roles");
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  await page.locator(".issue-board-summary").first().click();
  const comment = page.getByRole("textbox", { name: "Add a comment" });
  await expect(comment).toBeVisible();
  expect(await comment.getAttribute("role")).toBeNull();
  expect(await comment.getAttribute("aria-expanded")).toBeNull();
  await page.locator(".issue-board-summary").nth(1).click();
  await expect(page.getByRole("group", { name: "Comments" })).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Comments" })).toHaveCount(0);
  await page.goto(`/beta/reports/${id}?look=new#insight-post-stack`);
  const accounts = page.locator(".post-stack-accounts > summary");
  await expect(accounts).toBeVisible();
  expect(await takesHeight(accounts, isMobile ? 40 : 24), "posting accounts").toBe(true);
});

test("on a phone the Branding drawer's colour wells are 40px high", async ({ page, request, isMobile }, testInfo) => {
  test.skip(!isMobile, "40px is the phone target");
  const email = await signIn(page, request, testInfo, "colour-wells");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.getByRole("button", { name: /^Branding/ }).click();
  const well = page.locator('dialog[open] input[type="color"]').first();
  await expect(well).toBeVisible();
  expect((await well.boundingBox()).height).toBeGreaterThanOrEqual(40);
});
