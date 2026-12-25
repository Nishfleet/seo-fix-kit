import { expect, test } from "./fixtures.mjs";

/** @description The test alert answers 503 when nothing carried it, which the browser logs as a failed load. */
test.use({ allowFailedRequests: true });

test("an admin sends a test alert and sees why it reached no one when nothing is set up", async ({ page }) => {
  await page.goto("/beta/admin");
  await page.getByLabel("Admin token").fill("e2e-admin-token");
  await page.getByRole("button", { name: "Load ops" }).click();
  const panel = page.getByRole("region", { name: "Ops alerts" });
  await expect(panel.getByRole("heading", { name: "Where alerts go" })).toBeVisible();
  await expect(panel).toContainText("Push: none set");
  await panel.getByRole("button", { name: "Send test alert" }).click();
  await expect(panel).toContainText("Not delivered: no push target is set");
  await expect(panel).toContainText("Failed");
});
