import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
const workspace = async (page, request, testInfo, label) => {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const report = await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 60, reportUrl: "https://client.example/", busy: true }
  });
  return { email, id: (await report.json()).id };
};

test("closing a panel opened from a link puts focus on the page heading", async ({ page, request }, testInfo) => {
  const { id } = await workspace(page, request, testInfo, "cold-drawer-focus");
  await page.goto(`/beta/reports/${id}?look=new#client-summary`);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator("main h1")).toBeFocused();
});

test("the widget preview has its own row, clear of the words above it", async ({ page, request }, testInfo) => {
  await workspace(page, request, testInfo, "widget-preview-row");
  await page.goto("/beta/agency?look=new&tab=widget");
  const preview = page.locator(".agency-nl-setting-control > .audit-widget-preview");
  const pick = page.getByText("Pick the areas you sell.");
  await expect(pick).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(async () => {
    const box = await preview.boundingBox();
    const words = await pick.boundingBox();
    expect(box && words && (box.y >= words.y + words.height + 8 || box.x >= words.x + words.width)).toBe(true);
  }).toPass();
});
