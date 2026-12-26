import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { openView, trackedSite } from "./support/ai-visibility-site.mjs";
import { busyReport } from "./support/report-session.mjs";

test("Back closes an open problem drawer, stays on the report and returns focus to its row", async ({
  page,
  request
}, testInfo) => {
  const id = await busyReport(page, request, testInfo, "drawer-back");
  await page.goto("/beta/reports?look=new");
  await page.locator(`a[href*="${id}"]`).first().click();
  await page.waitForURL(/\/beta\/reports\/.+/);
  const address = page.url();
  const row = page.locator(".finding-row-button").first();
  const drawer = page.locator("dialog.problem-panel");

  await row.click();
  await expect(drawer).toBeVisible();
  await page.goBack();
  await expect(drawer).toHaveCount(0);
  expect(page.url()).toBe(address);
  await expect(row).toBeFocused();

  await row.click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(row).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/\/beta\/reports(\?.*)?$/);
});

test("Back closes a drawer inside a report view and leaves the view open with focus on its row", async ({
  page,
  request
}, testInfo) => {
  const id = await busyReport(page, request, testInfo, "drawer-back-view");
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const row = page.locator(".share-nl-row").first();
  const drawer = page.locator("dialog.share-nl-panel");

  for (const close of [() => page.goBack(), () => page.keyboard.press("Escape")]) {
    await row.click();
    await expect(drawer).toBeVisible();
    await close();
    await expect(drawer).toHaveCount(0);
    expect(new URL(page.url()).hash).toBe("#share");
    await expect(row).toBeFocused();
  }
});

test("Back closes a drawer the address opened, after its view changed, without reopening it", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "drawer-back-ai");
  const insights = await openView(page, "Competitors");
  await page.goBack();
  await expect(insights).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("view")).toBeNull();
  await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible();

  await page.goto("/beta/ai-visibility?look=new&view=changes");
  const linked = page.getByRole("dialog", { name: "Did a change move AI answers?" });
  await expect(linked).toBeVisible();
  await linked.getByRole("button", { name: "Close" }).click();
  await expect(linked).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBeNull();
});

test("an open problem drawer is in the address: reload keeps it and Back closes it", async ({
  page,
  request
}, testInfo) => {
  const id = await busyReport(page, request, testInfo, "drawer-address");
  await page.goto(`/beta/reports/${id}?look=new`);
  const drawer = page.locator("dialog.problem-panel");
  await page.locator(".finding-row-button").first().click();
  await expect(drawer).toBeVisible();
  const title = await drawer.getByRole("heading", { level: 2 }).textContent();
  expect(new URL(page.url()).searchParams.get("problem")).toBeTruthy();
  await drawer.getByRole("button", { name: "Next problem" }).click();
  await expect(drawer.getByRole("heading", { level: 2 })).not.toHaveText(title);
  const second = await drawer.getByRole("heading", { level: 2 }).textContent();
  await page.reload();
  await expect(drawer.getByRole("heading", { level: 2 })).toHaveText(second);
  await page.goBack();
  await expect(drawer).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(`/beta/reports/${id}`);
  expect(new URL(page.url()).searchParams.get("problem")).toBeNull();
});

test("an open client panel is in the address: reload keeps it and Back closes it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "panel-address");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://alpha.example/" } });
  await page.goto("/beta/agency?look=new");
  const table = page.getByRole("table", { name: "Clients, needing attention first" });
  await table.getByRole("row").nth(1).getByRole("button").first().click();
  const drawer = page.locator("dialog.agency-nl-panel");
  await expect(drawer).toBeVisible();
  expect(new URL(page.url()).searchParams.get("client")).toBe("alpha.example");
  await page.reload();
  await expect(drawer).toBeVisible();
  await page.goBack();
  await expect(drawer).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/beta/agency");
  expect(new URL(page.url()).searchParams.get("client")).toBeNull();
});
