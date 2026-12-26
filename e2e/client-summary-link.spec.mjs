import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

async function agencyReport(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 52, reportUrl: "https://fernway.example/" }
    })
  ).json();
  return id;
}

test("the approval email's Review link opens the report on its client summary @old-look", async ({
  page,
  request
}, testInfo) => {
  const id = await agencyReport(page, request, testInfo, "summary-link");
  await page.goto(`/beta/reports/${id}#client-summary`);
  const summary = page.locator("#client-summary");
  await expect(summary.getByRole("heading", { name: "Client summary" })).toBeVisible();
  await expect(summary).toBeInViewport();
  await expect(summary).toBeFocused();
  await expect(page.getByRole("tab", { name: /Share/ })).toHaveAttribute("aria-selected", "true");
});

test("in the new look the Review link opens the client summary panel", async ({ page, request }, testInfo) => {
  const id = await agencyReport(page, request, testInfo, "summary-link-new");
  await page.goto(`/beta/reports/${id}?look=new#client-summary`);
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Client summary" }).first()).toBeVisible();
  await expect(page.locator("#client-summary")).toBeInViewport();
});
