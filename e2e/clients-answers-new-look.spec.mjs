import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label @returns {Promise<string>} the id of a
 *   report for the one client of a new agency workspace */
const workspace = async (page, request, testInfo, label) => {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const report = await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 60, reportUrl: "https://client.example/", busy: true }
  });
  return (await report.json()).id;
};

test("making a client form link keeps focus on the link that replaces the button", async ({
  page,
  request
}, testInfo) => {
  await workspace(page, request, testInfo, "intake-focus");
  await page.goto("/beta/agency?look=new");
  await page.getByRole("button", { name: "Add a client" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a client" });
  await dialog.getByRole("button", { name: "Get new client form link" }).press("Enter");
  await expect(dialog.getByRole("button", { name: "Copy new client form link" })).toBeFocused();

  await page.goto("/beta/agency?look=new&client=client.example");
  const panel = page.getByRole("dialog", { name: "client.example" });
  await panel.locator("summary").filter({ hasText: "More" }).click();
  await panel.getByRole("button", { name: "Get intake form link" }).press("Enter");
  await expect(panel.getByRole("button", { name: "Copy intake form link" })).toBeFocused();
  await panel.getByRole("button", { name: "Turn off link" }).click();
  await panel.getByRole("button", { name: "Turn this link off" }).press("Enter");
  await expect(panel.getByRole("button", { name: "Get intake form link" })).toBeFocused();
});
