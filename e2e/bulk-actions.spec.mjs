import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} bar @param {import("@playwright/test").TestInfo} testInfo */
async function openBulkActions(bar, testInfo) {
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
}

async function signInOwner(page, request, testInfo, email = uniqueEmail(testInfo, "bulk")) {
  await signIn(page, request, email);
  return email;
}

test("select repair board items, then assign, date and set status for all of them at once", async ({
  browser,
  page,
  request
}, testInfo) => {
  const email = await signInOwner(page, request, testInfo);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  const mate = `mate-${Date.now()}@example.com`;
  expect((await page.request.post("/api/team/members", { data: { email: mate, name: "Mia Mate" } })).ok()).toBe(true);
  const mateContext = await browser.newContext();
  const matePage = await mateContext.newPage();
  await signInOwner(matePage, request, testInfo, mate);
  await matePage.getByRole("button", { name: "Join" }).click();
  await expect(matePage.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await mateContext.close();

  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board" }).click();
  const rows = page.locator(".issue-board-row");
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThan(1);

  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  await expect(bar).toBeVisible();

  await openBulkActions(bar, testInfo);
  await bar.getByLabel("Assign").selectOption({ label: "Mia Mate" });
  await expect(page.getByText("Assigned 2 problems.")).toBeVisible();
  await expect(bar).toBeHidden();
  await expect(rows.nth(0)).toContainText("Mia Mate");
  await expect(rows.nth(1)).toContainText("Mia Mate");

  await page.getByLabel("Select all").check();
  const all = page.getByRole("toolbar", { name: `${count} problems selected` });
  await openBulkActions(all, testInfo);
  await all.getByLabel("Due date").fill("2030-01-15");
  await all.getByRole("button", { name: "Set due" }).click();
  await expect(page.getByText(`Set the due date on ${count} problems.`)).toBeVisible();
  await expect(rows.first().locator(".due-chip")).toContainText("Due");

  await rows.nth(0).getByRole("checkbox").check();
  const one = page.getByRole("toolbar", { name: "1 problem selected" });
  await testInfo.attach("bulk-bar", { body: await page.screenshot(), contentType: "image/png" });
  await openBulkActions(one, testInfo);
  await one.getByLabel("Status").selectOption("in_progress");
  await expect(page.getByText("Updated 1 problem.")).toBeVisible();
  await expect(rows.nth(0).locator(".status-pill").last()).toHaveText(/in progress/i);
});
