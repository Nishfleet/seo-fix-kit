import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("the report asks for a view's data only once the view opens, and keeps the view after you leave", async ({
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
  await page.goto(`/beta/reports/${id}`);
  await expect(page.locator("#report-panel-problems")).toBeVisible();
  await expect(page.locator("#report-panel-problems > *").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked, "nothing for the History or Share views yet").not.toContain("compare");
  expect(asked).not.toContain("client-summary");

  await page.goto(`/beta/reports/${id}#history`);
  await expect.poll(() => asked).toContain("compare");
  await page.goto(`/beta/reports/${id}#share`);
  await expect.poll(() => asked).toContain("client-summary");
  await expect(page.getByRole("button", { name: "Create link" })).toBeVisible();

  const history = page.locator("#report-panel-history");
  await expect(history).toBeHidden();
  await expect(history.locator("> *").first(), "History stays drawn while Share is open").toBeAttached();
});
