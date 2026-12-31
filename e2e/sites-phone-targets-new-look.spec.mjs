import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} locator */
const height = (locator) => locator.evaluate((node) => node.getBoundingClientRect().height);

test("on a phone the Sites summary and a site's problem rows are at least 40px high", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "touch targets are a phone rule");
  const email = uniqueEmail(testInfo, "sites-targets");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
  });
  await page.goto("/beta/sites");
  const accounts = page.locator(".sites-accounts > summary");
  await expect(accounts).toBeVisible();
  expect(await height(accounts)).toBeGreaterThanOrEqual(40);

  await page.goto("/beta/sites/orbitbikes.example");
  const rows = page.locator(".nl-site-fixes a");
  await expect(rows.first()).toBeVisible();
  for (const row of await rows.all()) expect(await height(row)).toBeGreaterThanOrEqual(40);
});
