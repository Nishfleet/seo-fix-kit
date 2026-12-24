import { expect, goToSection, signIn, test, uniqueEmail } from "./fixtures.mjs";

const HOLD_MS = 3_000;

test("in the new look Home, Sites and Reports show Updating… while figures already on screen refetch", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "updating");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "updating.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 72, reportUrl: "https://updating.example/" }
  });
  await page.goto("/beta");
  await expect(page.locator(".nl-band-row").first()).toBeVisible();
  await goToSection(page, "Reports", isMobile);
  await expect(page.getByRole("table").first()).toContainText("updating.example");
  await goToSection(page, "Sites", isMobile);
  await expect(page.getByRole("table").first()).toContainText("updating.example");

  await page.route(/\/api\/(account\/summary|reports)(\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    await route.continue();
  });
  for (const [section, where] of [
    ["Reports", page.locator(".rl-head .nl-refreshing")],
    ["Home", page.locator(".nl-home-head .nl-refreshing")],
    ["Sites", page.locator(".nl-sites .nl-lede")]
  ]) {
    await page.clock.fastForward(60_000);
    await goToSection(page, section, isMobile);
    await expect(where, section).toContainText(/updating…/i);
    await expect(page.getByText("updating.example").first(), section).toBeVisible();
    await expect(where, section).not.toContainText(/updating…/i, { timeout: HOLD_MS + 5_000 });
  }
});
