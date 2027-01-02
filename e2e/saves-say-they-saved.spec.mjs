import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo */
async function agencyOwner(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "saved");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
}

test("saving the sender settings for client emails says they were saved", async ({ page, request }, testInfo) => {
  await agencyOwner(page, request, testInfo);
  await page.goto("/beta/agency?look=new&tab=settings");
  await page.getByLabel("Sender name").fill("Northlight Digital");
  await page.getByLabel("Sender name").press("Enter");
  await expect(page.getByRole("region", { name: /Notifications/ })).toContainText("Client emails saved.");
});
