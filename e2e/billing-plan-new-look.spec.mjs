import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look Billing keeps each plan action in its own block with room under every button", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "billing-blocks"), { look: "new" });
  await page.route("**/api/billing/summary", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.monitoring = {
      ...body.monitoring,
      checkoutReady: true,
      hasEligibleSite: true,
      status: "none",
      trial: { days: 7, price: "$99.00", cadence: "month" },
      message: "Weekly monitoring comes with Pro and Agency Workspace."
    };
    body.provider = { ...body.provider, annualReady: { proof_monitoring: true, agency_workspace: true } };
    body.offers = [
      ...(body.offers || []).filter((offer) => offer.key !== "agency_workspace"),
      { key: "agency_workspace", checkoutLive: true, entitlementStatus: "none", description: "White-label reports." }
    ];
    await route.fulfill({ response, json: body });
  });
  await page.goto("/beta/settings/billing");
  const trial = page.getByRole("button", { name: "Start 7-day free trial" });
  const agency = page.getByRole("button", { name: "Start Agency Workspace" });
  await expect(trial).toBeVisible();
  await expect(agency).toBeVisible();

  const notes = page.locator(".settings-panel .app-footnote");
  await expect(notes).toHaveCount(3);
  for (const note of await notes.all()) await expect(note).toHaveCSS("border-top-width", "0px");

  const below = async (button, next) => {
    const a = await button.boundingBox();
    const b = await next.boundingBox();
    return Math.round(b.y - (a.y + a.height));
  };
  expect(await below(agency, page.getByText("You see the price on the Dodo checkout"))).toBeGreaterThanOrEqual(8);
  expect(
    await below(page.getByRole("list", { name: "How the free trial works" }), notes.first())
  ).toBeGreaterThanOrEqual(8);
  const checkout = page.locator(".settings-panel > .app-card").first().locator("> div:not([class])");
  await expect(checkout).toHaveCSS("border-top-width", "1px");
  await expect(checkout).toContainText("Start 7-day free trial");
  await expect(checkout).not.toContainText("Compare plans");
});
