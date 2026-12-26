import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests } from "./layout-shift.mjs";

test("while a client link is being created, its button says so, then reads Create link again", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the button is the same on every screen, so one project is enough");
  const email = uniqueEmail(testInfo, "share-create-busy");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const send = page
    .locator(".share-nl")
    .locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  await expect(send.getByText("No client links yet.")).toBeVisible();
  const release = await holdRequests(page, (url) => url.pathname === `/api/reports/${id}/share`);
  await send.getByRole("button", { name: "Create link" }).click();
  const busy = send.getByRole("button", { name: "Creating link…" });
  await expect(busy).toBeVisible();
  await expect(busy).toHaveAttribute("aria-busy", "true");
  release();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Client link created.");
  await expect(send.getByRole("button", { name: "Create link" })).toBeVisible();
});
