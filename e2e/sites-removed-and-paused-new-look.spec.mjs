import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/**
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} host
 */
async function seedSite(request, email, host) {
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${host}/`, daysAgo: 1 } });
}

test("a removed audited site leaves Sites for good, keeps its report and is confirmed once", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "remove-audited");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "goner.example");
  await seedSite(request, email, "keeper.example");

  await page.goto("/beta/sites/goner.example#settings");
  const remove = page.locator(".site-remove");
  await remove.getByRole("button", { name: "Remove", exact: true }).click();
  await remove.getByRole("button", { name: "Remove goner.example and stop its tracking" }).click();

  await expect(page.getByRole("region", { name: /Notifications/ })).toContainText("goner.example removed.");
  await expect(page.getByRole("link", { name: /keeper\.example/ }).first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText("is removed");
  await expect(page.locator("main")).not.toContainText("goner.example");

  await page.reload();
  await expect(page.getByRole("link", { name: /keeper\.example/ }).first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText("goner.example");

  await page.goto("/beta/reports");
  await expect(page.locator("main")).toContainText("goner.example");
});

test("a site paused over the plan's limit shows no next check date on its Settings tab or on Home", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "paused-dates");
  await signIn(page, request, email, { look: "new" });
  for (const name of ["a", "b", "c", "d", "e", "f"]) await seedSite(request, email, `${name}.example`);
  const account = await (await page.request.get("/api/account/summary")).json();
  const paused = account.schedules.find((schedule) => schedule.overLimit).targetHost;

  await page.goto(`/beta/sites/${paused}#settings`);
  const weekly = page.getByRole("region", { name: "Weekly checks" });
  await expect(weekly).toContainText("Weekly check paused: over your plan’s limit.");
  await expect(weekly).not.toContainText("Next check");
  await expect(weekly).not.toContainText("Checked weekly");

  await page.goto("/beta");
  await expect(page.locator(".nl-home-next")).toContainText("for 5 sites · 1 site paused, over your plan’s limit");
  await expect(page.locator(".nl-home-next")).not.toContainText("all sites");
});

test.use({ serviceWorkers: "block" });

test("Site Settings holds its place while the client email controls load", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "settings-still");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "still.example" } });
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  let asked = false;
  await page.route(/\/ClientReportRecipients[^/]*\.js$/, async (route) => {
    asked = true;
    await held;
    await route.continue();
  });

  await page.goto("/beta/sites/still.example#settings");
  const remove = page.getByRole("heading", { name: "Remove this site" });
  await expect(remove).toBeVisible();
  await expect.poll(() => asked).toBe(true);
  const before = (await remove.boundingBox()).y;
  const loaded = page.waitForResponse(/\/ClientReportRecipients[^/]*\.js$/);
  release();
  await loaded;
  await expect(async () => {
    await page.getByRole("button", { name: "Email each report to a client" }).click({ timeout: 1000 });
    await expect(page.getByLabel("Client emails (up to 5)")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await remove.boundingBox()).y).toBe(before);
});

test("Home's next check counts the sites that have not been audited yet", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "next-check-count");
  await signIn(page, request, email, { look: "new" });
  for (const name of ["a", "b"]) await seedSite(request, email, `${name}.example`);
  for (const name of ["c", "d", "e", "f"])
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: `${name}.example` } });

  await page.goto("/beta");
  await expect(page.locator(".nl-home-next")).toContainText("for 5 sites · 1 site paused, over your plan’s limit");
});
