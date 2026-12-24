import { expect, finishSignIn, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function offerPlans(page) {
  await page.route("**/api/billing/summary", async (route) => {
    const response = await route.fetch();
    const billing = await response.json();
    await route.fulfill({
      response,
      json: {
        ...billing,
        provider: { ...billing.provider, annualReady: { proof_monitoring: true, agency_workspace: true } },
        monitoring: { ...billing.monitoring, checkoutReady: true, hasEligibleSite: true },
        offers: [
          ...(billing.offers || []).filter((offer) => offer.key !== "agency_workspace"),
          {
            key: "agency_workspace",
            checkoutLive: true,
            entitlementStatus: "none",
            description: "Branded client reports and room for 25 client sites."
          }
        ]
      }
    });
  });
}

test("a plan chosen on the pricing page is still chosen on billing after signing in", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "plan-buyer");
  await offerPlans(page);
  const checkouts = [];
  await page.route("**/api/beta/agency-checkout", (route) => {
    checkouts.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, message: "Checkout is on its way." } });
  });

  await page.goto("/beta/billing?plan=agency_workspace&interval=year");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();

  const link = await signInLinkFor(request, email);
  const sent = new URL(link, "https://seofixkit.invalid");
  expect(sent.pathname).toBe("/beta/billing");
  expect(sent.searchParams.get("plan")).toBe("agency_workspace");
  expect(sent.searchParams.get("interval")).toBe("year");
  await finishSignIn(page, request, email, { link });

  await expect(page).toHaveURL(/\/beta\/billing\?plan=agency_workspace&interval=year$/);
  const agency = page.locator('section[aria-labelledby="agency-title"]');
  const pro = page.locator('section[aria-labelledby="plan-title"]');
  await expect(agency).toHaveClass(/\bis-chosen-plan\b/);
  await expect(pro).not.toHaveClass(/\bis-chosen-plan\b/);
  await expect(agency.getByRole("checkbox", { name: /Pay yearly/ })).toBeChecked();

  await agency.getByRole("button", { name: "Start Agency Workspace" }).click();
  await expect(agency.getByText("Checkout is on its way.")).toBeVisible();
  expect(checkouts).toEqual([{ interval: "year" }]);
});

test("billing opened from the Pro button highlights Pro and keeps monthly billing", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "pro-buyer");
  await offerPlans(page);
  await page.goto("/beta/billing?plan=proof_monitoring&interval=month");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await finishSignIn(page, request, email);

  await expect(page).toHaveURL(/\/beta\/billing\?plan=proof_monitoring&interval=month$/);
  const pro = page.locator('section[aria-labelledby="plan-title"]');
  await expect(pro).toHaveClass(/\bis-chosen-plan\b/);
  await expect(page.locator('section[aria-labelledby="agency-title"]')).not.toHaveClass(/\bis-chosen-plan\b/);
  await expect(pro.getByRole("checkbox", { name: /Pay yearly/ })).not.toBeChecked();
});
