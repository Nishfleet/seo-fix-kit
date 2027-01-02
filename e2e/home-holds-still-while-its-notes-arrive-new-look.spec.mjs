import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";

test.use({ serviceWorkers: "block" });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email an account with nothing left to set up, so no checklist stands under the card */
async function setUpDone(page, request, email) {
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "fernway.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, reportUrl: "https://fernway.example/", busy: true }
  });
  const scheduled = await page.request.post("/api/audit/schedules", { data: { url: "https://fernway.example/" } });
  expect(scheduled.ok()).toBe(true);
}

/** @param {import("@playwright/test").Page} page */
const boxes = async (page) => ({
  card: await page.locator(".nl-home-focal").boundingBox(),
  main: await page.locator(".nl-home .nl-cols-main").boundingBox()
});

test("Home's main card is drawn at its own height, and holds it when the notes arrive under it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-notes-steady");
  await setUpDone(page, request, email);
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await watchLayoutShifts(page);
  const releaseQuestion = await holdRequests(page, /\/api\/account\/heard-about/);

  await page.goto("/beta?look=new");
  await expect(page.locator(".nl-home-fixes li").first()).toBeVisible();
  await expect(page.locator(".home-setup")).toHaveCount(0);
  await settle(page);
  const before = await boxes(page);
  await startCounting(page);

  await page.waitForTimeout(500);
  await expect(page.locator(".passkey-line"), "the passkey note waits for the question above it").toHaveCount(0);
  releaseQuestion();
  await expect(page.getByRole("form", { name: "How did you hear about us?" })).toBeVisible();
  await expect(page.locator(".passkey-line")).toBeVisible();
  await settle(page);

  expect(await boxes(page)).toEqual(before);
  expect(await shiftSinceStart(page)).toBe(0);
});
