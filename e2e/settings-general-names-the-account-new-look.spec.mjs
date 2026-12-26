import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests } from "./layout-shift.mjs";

test.use({ serviceWorkers: "block" });

test("General never says you sign in as nothing while the account is still loading", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "general-loading");
  await signIn(page, request, email, { look: "new" });
  await page.addInitScript(() => {
    sessionStorage.removeItem("seofixkit_beta_email");
    localStorage.removeItem("seofixkit_account_summary");
  });
  const releaseBilling = await holdRequests(page, "**/api/billing/summary");
  const releaseSession = await holdRequests(page, "**/api/beta/session");
  await page.goto("/beta/settings");
  const line = page.getByRole("region", { name: "Sign-in email" }).locator(".app-card-subtle");
  await expect(line).toContainText("You sign in as");
  await expect(line.getByRole("status", { name: "Loading your email" })).toBeVisible();
  await expect(line).not.toContainText("You sign in as .");
  releaseSession();
  releaseBilling();
  await expect(line).toHaveText(`You sign in as ${email}.`);
});
