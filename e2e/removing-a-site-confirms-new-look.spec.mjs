import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("removing a site confirms in a toast and puts focus on the Sites heading", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "site-remove");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "goner.example" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "keeper.example" } });
  await page.goto("/beta/sites/goner.example?look=new#settings");
  const remove = page.locator(".site-remove");
  await remove.getByRole("button", { name: "Remove", exact: true }).click();
  await remove.getByRole("button", { name: "Remove goner.example and stop its tracking" }).click();

  await expect(page).toHaveURL(/\/beta\/sites(\?|$)/);
  const heading = page.getByRole("heading", { level: 1, name: "Sites" });
  await expect(heading).toBeFocused();
  await expect(page.getByRole("region", { name: /Notifications/ })).toContainText("goner.example removed.");
  await expect(page.getByRole("link", { name: /keeper\.example/ }).first()).toBeVisible();
});

test("the client options menu rows are one control high", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "menu-rows");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/agency?look=new");
  await page.locator('summary[aria-label="More client options"]').click();
  const rows = page.locator(".agency-menu-list .agency-menu-item");
  await expect(rows.first()).toBeVisible();
  const want = testInfo.project.name.includes("mobile") ? 40 : 32;
  for (const height of await rows.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height)))
    expect(height).toBeGreaterThanOrEqual(want);
});
