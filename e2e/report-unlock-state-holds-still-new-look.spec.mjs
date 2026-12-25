import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";

test.use({ reducedMotion: "reduce" });

/** @description Notes whether anything matching `selector` is drawn in any frame from the first paint on.
 * @param {import("@playwright/test").Page} page @param {string} selector */
const watchForDrawing = (page, selector) =>
  page.addInitScript((query) => {
    const watch = { drawn: false };
    Object.defineProperty(window, "drawnOnce", { value: watch });
    const frame = () => {
      if ([...document.querySelectorAll(query)].some((node) => node.getBoundingClientRect().width > 0))
        watch.drawn = true;
      window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  }, selector);

/** @description Signs in to the new look and seeds one report, unlocked by an agency plan when `unlocked` is set.
 * @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {{ label: string, unlocked: boolean }} options */
async function seedReport(page, request, testInfo, { label, unlocked }) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  if (unlocked) await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${label}.example/` } })
  ).json();
  return id;
}

/** @description Opens `path` cold with the fix kit held back, waits until the report has had its chance to draw, then
 * lets the fix kit through and waits for `ready`, counting layout shift from the moment the fix kit is let through.
 * @param {import("@playwright/test").Page} page @param {string} path
 * @param {import("@playwright/test").Locator} ready */
async function coldLoadWithFixKitHeld(page, path, ready) {
  await watchLayoutShifts(page);
  await page.goto("/beta");
  const release = await holdRequests(page, /\/api\/reports\/[^/]+\/fix-kit$/);
  const reportLoaded = page.waitForResponse(/\/api\/reports\/[^/?]+(\?.*)?$/);
  const viewLoaded = page.waitForResponse(/\/assets\/ReportView-[^/]+\.js$/);
  await page.goto(path);
  await Promise.all([reportLoaded, viewLoaded]);
  await expect(page.locator(".audit-stage > *").first()).toBeVisible();
  await settle(page);
  await startCounting(page);
  release();
  await expect(ready).toBeVisible();
  await settle(page);
}

test("in the new look a plan-unlocked report never shows the Fix Pack offer while it learns it is unlocked, and nothing moves once it knows", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  const id = await seedReport(page, request, testInfo, { label: "unlocked-still", unlocked: true });
  await watchForDrawing(page, "#fix-pack, #fix-pack-buy");
  await coldLoadWithFixKitHeld(
    page,
    `/beta/reports/${id}`,
    page.locator(".report-header").getByRole("link", { name: "Download fix files" })
  );
  await expect(page.locator("#fix-pack")).toHaveCount(0);
  expect(
    await page.evaluate(() => /** @type {any} */ (window).drawnOnce.drawn),
    "the $99 offer is never drawn for a report that is already unlocked"
  ).toBe(false);
  expect(await shiftSinceStart(page), "nothing moves when the report learns it is unlocked").toBe(0);
});

test("in the new look a locked report shows its Fix Pack offer without anything moving when the fix kit answers", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  const id = await seedReport(page, request, testInfo, { label: "locked-still", unlocked: false });
  await coldLoadWithFixKitHeld(page, `/beta/reports/${id}`, page.locator("#fix-pack-buy"));
  await expect(page.locator(".report-header").getByRole("button", { name: "Get the fix files" })).toBeVisible();
  expect(await shiftSinceStart(page), "nothing moves when the report learns it is locked").toBe(0);
});

test("in the new look the Repair board of a plan-unlocked report draws Download fix files without pushing the board down", async ({
  page,
  request
}, testInfo) => {
  const id = await seedReport(page, request, testInfo, { label: "board-still", unlocked: true });
  await coldLoadWithFixKitHeld(
    page,
    `/beta/reports/${id}#repair`,
    page.locator(".rr5-view-actions").getByRole("link", { name: "Download fix files" })
  );
  expect(await shiftSinceStart(page), "the board stays put when Download fix files arrives").toBe(0);
});
