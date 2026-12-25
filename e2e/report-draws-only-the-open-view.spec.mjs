import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests } from "./layout-shift.mjs";

test("the report asks for the other views' data only once the open view has drawn, and keeps a view after you leave", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "open-view");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://orbitbikes.example/" } })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  /** @type {string[]} */
  const asked = [];
  page.on("request", (sent) => {
    const { pathname } = new URL(sent.url());
    if (pathname.startsWith(`/api/reports/${id}/`)) asked.push(pathname.slice(`/api/reports/${id}/`.length));
  });
  const release = await holdRequests(page, `**/api/reports/${id}/fix-kit`);
  await page.goto(`/beta/reports/${id}`);
  await expect.poll(() => asked).toContain("fix-kit");
  for (let turn = 0; turn < 3; turn += 1)
    await page.evaluate(() => new Promise((resolve) => window.requestIdleCallback(resolve)));
  expect(asked, "nothing for the History or Share views while the open view waits to draw").not.toContain("compare");
  expect(asked).not.toContain("client-summary");
  release();
  await expect(page.locator("#report-panel-problems > *").first()).toBeVisible();
  await expect.poll(() => asked, "once the page is idle, the other views' data is fetched ahead").toContain("compare");
  await expect.poll(() => asked).toContain("client-summary");
  await page.waitForLoadState("networkidle");

  const warmed = asked.length;
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.locator("#report-panel-history > *").first()).toBeVisible();
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Share and white-label", exact: true }).click();
  await expect(page.getByRole("button", { name: "Create link" })).toBeVisible();
  expect(asked.slice(warmed), "opening them asks for nothing they already have").not.toContain("compare");

  const history = page.locator("#report-panel-history");
  await expect(history).toBeHidden();
  await expect(history.locator("> *").first(), "History stays drawn while Share is open").toBeAttached();
});
