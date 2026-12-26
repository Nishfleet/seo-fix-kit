import { expect, test } from "./fixtures.mjs";
import { signIn, seed, reportMenu, openInsight } from "./support/report-session.mjs";

test("the migration picker shows the app's short date", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-insights");
  await seed(request, { ownerEmail: email, daysAgo: 3, reportUrl: "https://staging.orbitbikes.example/" });
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  await openInsight(page, "Site migration");
  const picker = page.getByLabel("New or staging site");
  await expect(picker).toBeVisible();
  const option = await picker.locator('option:not([value=""])').first().innerText();
  expect(option).toMatch(/, \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)( \d{4})?$/);
});

test("Site migration only offers reports of the same site and never preselects another client", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r6-migration");
  await seed(request, { ownerEmail: email, reportUrl: "https://lumenclinic.example/" });
  const id = await seed(request, { ownerEmail: email, daysAgo: 1, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  await openInsight(page, "Site migration");
  const picker = page.getByLabel("New or staging site");
  await expect(picker).toBeVisible();
  await expect(picker.locator("option", { hasText: "lumenclinic" })).toHaveCount(0);
  await expect(picker).toHaveValue("");
  await expect(page.getByRole("button", { name: "Build the redirect map" })).toBeDisabled();

  const staging = await seed(request, { ownerEmail: email, reportUrl: "https://staging.orbitbikes.example/" });
  await page.reload();
  await reportMenu(page, "Insights");
  await expect(picker).toHaveValue(staging);
  await expect(picker.locator("option", { hasText: "lumenclinic" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Build the redirect map" })).toBeEnabled();
});
