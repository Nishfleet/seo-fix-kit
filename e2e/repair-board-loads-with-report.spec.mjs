import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

test("the Repair board asks for its queue as soon as the report arrives, without waiting for the report page to draw", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "board-early");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  const queueAsked = page.waitForRequest(`**/api/reports/${id}/repair-queue`);
  await page.route(/\/assets\/ReportView-[\w-]+\.js$/, async (route) => {
    await queueAsked;
    await route.continue();
  });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const row = page
    .locator("#report-panel-repair .issue-board-row")
    .filter({ has: page.locator("h3", { hasText: "Product schema has no price" }) })
    .filter({ has: page.locator("small", { hasText: "/products/oak-shelf-1" }) });
  await expect(row.locator(".issue-board-meta .status-pill")).toHaveText("Open");
});
