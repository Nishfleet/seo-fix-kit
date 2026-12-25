import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { settle, shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";

test("Share header offers no copy before a link exists, then copies the newest client link once one does", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-header-copy");
  await page.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => window.__copied.push(text) }
    });
  });
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const head = page.locator(".rr5-view-head");
  const send = page
    .locator(".share-nl")
    .locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  await expect(send.getByText("No client links yet.")).toBeVisible();
  await expect(head.getByRole("link", { name: "Download PDF" })).toBeVisible();
  await expect(head.getByRole("button"), "nothing to copy while there are no client links").toHaveCount(0);

  await send.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Client link created.");
  const shareUrl = await send.locator(".client-share-row code").first().textContent();
  const copy = head.getByRole("button", { name: "Copy client link" });
  await expect(copy).toBeVisible();
  await copy.click();
  await expect.poll(() => page.evaluate(() => window.__copied)).toEqual([shareUrl]);
});

test("Share header with a client link already made adds Copy client link as it loads without moving Download PDF", async ({
  page,
  request,
  browser
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-header-cold");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70 } })).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.locator(".client-share-row")).toHaveCount(1);

  const context = await browser.newContext({ ...testInfo.project.use, serviceWorkers: "block" });
  await context.addCookies(await page.context().cookies());
  const fresh = await context.newPage();
  await fresh.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await watchLayoutShifts(fresh);
  await fresh.goto(`/beta/reports/${id}#share`);
  const head = fresh.locator(".rr5-view-head");
  await expect(head.getByRole("button", { name: "Copy client link" })).toBeVisible();
  await expect(head.getByRole("link", { name: "Download PDF" })).toBeVisible();
  await expect(fresh.locator(".client-share-row")).toHaveCount(1);
  await expect(fresh.getByRole("heading", { name: "More ways to share" })).toBeVisible();
  await settle(fresh);
  expect(await shiftSinceStart(fresh), "nothing moves while the Share view and its header load").toBe(0);
  await context.close();
});
