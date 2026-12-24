import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("Billing says no paid data is used yet instead of an empty meter", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "billing-no-spend");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });

  await page.goto("/beta/settings/billing");
  const paid = page.locator("section", { has: page.getByRole("heading", { name: "Paid data" }) });
  await expect(paid).toContainText(
    /No paid data used yet this month\. Your limit is \$[\d,]+, and it resets on the 1st\./
  );
  await expect(paid).not.toContainText("$0.00");
  await expect(paid.getByRole("progressbar")).toHaveCount(0);
});

test("in the new look Billing names the report tab Fix packs are bought from as it is labelled", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "billing-tab-name");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta/settings/billing");
  const main = page.locator("#app-main");
  await expect(main).toContainText("bought from its To fix tab");
  await expect(main).not.toContainText("Problems tab");
});
