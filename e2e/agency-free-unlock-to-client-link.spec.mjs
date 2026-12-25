import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("an agency whose client report an admin unlocks free sees every fix and sends the client a link @old-look", async ({
  page,
  request,
  browser
}, testInfo) => {
  const email = uniqueEmail(testInfo, "free-unlock");
  await page.setExtraHTTPHeaders({ "x-e2e-teaser": "true" });
  await signIn(page, request, email);
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } })
  ).json();

  await page.goto(`/beta/reports/${id}`);
  await expect(page.getByRole("button", { name: /^Unlock (all \d+ fixes|the fix)$/ })).toBeVisible();
  await expect(page.locator(".finding-row-title", { hasText: "Missing meta description" })).toHaveCount(0);

  const granted = await request.post("/admin/report-grants", {
    headers: { authorization: "Bearer e2e-admin-token", "x-e2e-teaser": "true" },
    data: { email, reportId: id, note: "free client fix" }
  });
  expect(granted.status()).toBe(200);

  await page.reload();
  await expect(page.locator(".finding-row-title", { hasText: "Missing meta description" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Download fix files/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Unlock (all \d+ fixes|the fix)$/ })).toHaveCount(0);

  await page.goto(`/beta/reports/${id}#share`);
  const panel = page.locator(".client-report-panel");
  await panel.getByLabel("Client name").fill("Fernway Outdoor");
  await panel.getByRole("button", { name: "Create link" }).click();
  const link = panel.locator("a[href*='/r/']").first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");

  const client = await browser.newContext();
  const clientPage = await client.newPage();
  await clientPage.goto(new URL(href, page.url()).href);
  await expect(clientPage.getByText("Prepared for Fernway Outdoor")).toBeVisible();
  await expect(clientPage.getByText("Missing meta description").filter({ visible: true }).first()).toBeVisible();
  await client.close();
});
