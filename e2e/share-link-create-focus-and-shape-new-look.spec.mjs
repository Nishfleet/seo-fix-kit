import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle } from "./layout-shift.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test("each Create link moves focus to the new link's Copy, and the panel's latest result replaces its last toast", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "share-create-twice");
  await reportMenu(page, "Share and white-label");
  const create = page.getByRole("button", { name: "Create link" });
  const rows = page.locator(".share-nl .client-share-row");
  const notices = page.getByRole("region", { name: "Notifications" });

  await create.click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByRole("button", { name: "Copy link" })).toBeFocused();

  await page.getByRole("textbox", { name: "Client name" }).first().fill("A second client");
  await create.click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first().getByRole("button", { name: "Copy link" }), "the second new link's Copy").toBeFocused();

  await rows.nth(1).getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Revoke link" }).click();
  await expect(rows).toHaveCount(1);
  await expect(notices.locator(".toast")).toHaveCount(1);
  await expect(notices).toContainText("Client link revoked.");
});

test("the Share view's loading shape is no taller than the view that replaces it", async ({
  page,
  request,
  browser
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-shape-height");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70 } })).json();
  const context = await browser.newContext({ ...testInfo.project.use, serviceWorkers: "block" });
  await context.addCookies(await page.context().cookies());
  const fresh = await context.newPage();
  await fresh.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  const release = await holdRequests(fresh, /\/assets\/ReportView-[\w-]+\.js$/);
  await fresh.goto(`/beta/reports/${id}#share`);
  const shape = fresh.getByRole("status", { name: "Loading Share and white-label" }).locator(".nl-skel-share");
  await expect(shape).toBeVisible();
  await settle(fresh);
  const shapeHeight = await shape.evaluate((node) => node.getBoundingClientRect().height);
  release();
  await expect(fresh.getByRole("heading", { name: "More ways to share" })).toBeVisible();
  await settle(fresh);
  const viewHeight = await fresh.locator(".share-nl").evaluate((node) => node.getBoundingClientRect().height);
  expect(shapeHeight, `loading ${shapeHeight}px, drawn ${viewHeight}px`).toBeLessThanOrEqual(viewHeight + 2);
  await context.close();
});
