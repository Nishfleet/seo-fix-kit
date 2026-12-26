import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} card */
const backgroundOf = (card) => card.evaluate((element) => getComputedStyle(element).backgroundColor);
const CLEAR = "rgba(0, 0, 0, 0)";

test("a settings tab with one block leaves it plain, and a tab with several still marks the first", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "settings-well"), { look: "new" });
  const cards = page.locator("#settings-panel > .app-card:not(.nl-skel-section)");

  for (const tab of ["notifications", "privacy"]) {
    await page.goto(`/beta/settings/${tab}?look=new`);
    await expect(cards.first().locator("h2").first()).toBeVisible();
    await expect(cards).toHaveCount(1);
    expect(await backgroundOf(cards.first()), `${tab}: its only block is not set in a well`).toBe(CLEAR);
  }

  await page.goto("/beta/settings/general?look=new");
  await expect(cards.nth(1)).toBeVisible();
  expect(await backgroundOf(cards.first()), "general: the first of several blocks sits in the well").not.toBe(CLEAR);
});

for (const tab of ["notifications", "privacy"]) {
  test(`the ${tab} tab loads as many placeholder cards as it then shows`, async ({ page, request }, testInfo) => {
    await signIn(page, request, uniqueEmail(testInfo, `skeleton-${tab}`), { look: "new" });
    await page.goto("/beta?look=new");
    await page.addInitScript(() => {
      window.__skeletonCards = 0;
      const watch = () => {
        const shown = document.querySelectorAll(".settings-panel > .nl-skel-section").length;
        window.__skeletonCards = Math.max(window.__skeletonCards, shown);
        window.requestAnimationFrame(watch);
      };
      window.requestAnimationFrame(watch);
    });
    await page.route("**/api/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
    await page.goto(`/beta/settings/${tab}?look=new`);
    const cards = page.locator("#settings-panel > .app-card:not(.nl-skel-section)");
    await expect(cards.first().locator("h2").first()).toBeVisible();
    await expect(page.locator(".nl-skel-section")).toHaveCount(0);
    const loaded = await cards.count();
    const most = await page.evaluate(() => window.__skeletonCards);
    expect(most, "a placeholder card was drawn while it loaded").toBeGreaterThan(0);
    expect(most, "no more placeholder cards than the loaded tab shows").toBeLessThanOrEqual(loaded);
  });
}

test("the armed Remove on a teammate stays short and names the teammate in its description", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "team-armed");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  const mate = uniqueEmail(testInfo, "long-teammate-address");
  const added = await page.request.post("/api/team/members", { data: { email: mate, role: "editor" } });
  expect(added.ok()).toBe(true);
  await page.goto("/beta/settings/team?look=new");
  const item = page.locator(".settings-list li").filter({ hasText: mate });
  await item.getByRole("button", { name: "Remove", exact: true }).click();
  const confirm = item.getByRole("button", { name: "Confirm remove", exact: true });
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveAccessibleDescription(`Removes ${mate} from the workspace`);
  const box = await confirm.boundingBox();
  expect(box.width, "the armed label does not grow to the address").toBeLessThan(140);
  expect(box.height, "it stays on one line").toBeLessThan(48);
});

test("an empty team list draws a teammate row", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "team-empty");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/settings/team?look=new");
  const empty = page.locator(".app-empty-state").filter({ hasText: "No teammates yet." });
  await expect(empty).toBeVisible();
  await expect(empty.locator(".app-empty-art"), "a teammate row with its role, not an icon").toHaveAttribute(
    "data-kind",
    "team"
  );
});
