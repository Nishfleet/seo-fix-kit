import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

async function sideBySide(confirm, cancel) {
  await expect(confirm).toBeVisible();
  const [first, second] = [await confirm.boundingBox(), await cancel.boundingBox()];
  expect(Math.abs(first.y + first.height / 2 - (second.y + second.height / 2)), "on one line").toBeLessThanOrEqual(1);
  expect(second.x - (first.x + first.width), "apart").toBeGreaterThanOrEqual(8);
}

test("removing a portal login asks with both buttons side by side", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "confirm-panel");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } });
  const added = await page.request.post("/api/agency/clients/client.example/portal-users", {
    data: { email: "owner@client.example" }
  });
  expect(added.ok()).toBe(true);
  await page.goto("/beta/agency?look=new&client=client.example");
  const panel = page.getByRole("dialog", { name: "client.example" });
  await panel.locator("summary").filter({ hasText: "Portal logins" }).click();
  await panel.getByRole("button", { name: "Remove", exact: true }).click();
  await sideBySide(
    panel.getByRole("button", { name: "Confirm remove" }),
    panel.getByRole("button", { name: "Cancel" })
  );
});

test("revoking a client link asks with both buttons side by side", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "confirm-share");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.getByRole("button", { name: "Create link" }).click();
  const row = page.locator(".client-share-row");
  await row.getByRole("button", { name: "Revoke" }).click();
  await sideBySide(row.getByRole("button", { name: "Revoke link" }), row.getByRole("button", { name: "Cancel" }));
});
