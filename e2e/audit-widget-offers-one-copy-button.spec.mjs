import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("the audit widget offers one button that copies its embed code", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "one-copy");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.goto("/beta/developers/widget?look=new");
  const card = page.locator(".audit-widget-card");
  await card.getByRole("button", { name: "Get the widget" }).click();
  await expect(card.locator(".code-block pre")).toContainText("<iframe");
  await expect(card.getByRole("button", { name: /^Copy/ })).toHaveText(["Copy embed code"]);
});
