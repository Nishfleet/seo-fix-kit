import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/**
 * Signs an agency account in and stores a report for it.
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label
 * @returns {Promise<string>} the report id
 */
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

/** @param {import("@playwright/test").Page} page */
async function expectOnlyTheShareView(page) {
  await expect(page.getByRole("heading", { level: 1, name: "Share and white-label", exact: true })).toBeVisible();
  await expect(page.locator("h1:visible"), "the page has one main heading").toHaveCount(1);
  await expect(page.locator(".report-header"), "the report's own header stays behind").toHaveCount(0);
  await expect(page.locator(".rnl-bands"), "the report's summary cards stay behind").toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Client summary" }).first()).toBeVisible();
}

test("the client-approval Review link opens the Share view alone, on its client summary", async ({
  page,
  request
}, testInfo) => {
  const id = await agencyReport(page, request, testInfo, "review-cold");
  await page.goto(`/beta/reports/${id}?look=new#client-summary`);
  await expectOnlyTheShareView(page);
});

test("following a Review link from the open report swaps it for the Share view and its client summary", async ({
  page,
  request
}, testInfo) => {
  const id = await agencyReport(page, request, testInfo, "review-in-page");
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".report-header")).toBeVisible();
  await page.evaluate(() => {
    window.location.hash = "client-summary";
  });
  await expectOnlyTheShareView(page);
});
