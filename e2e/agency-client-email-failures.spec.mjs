import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("the agency page says when client emails didn't send, and stays quiet when none failed", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "client-email-failures");
  await signIn(page, request, email);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client01.example/" } });

  const clients = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/agency/clients");
  await page.goto("/beta/agency");
  const real = await (await clients).json();
  expect(real.clientEmailFailures, "the clients list reports failed client emails").toMatchObject({ count: 0 });
  await expect(page.locator(".agency-nl-row, .agency-client-row").first()).toBeVisible();
  await expect(page.getByText(/didn’t send/)).toHaveCount(0);

  await page.route("**/api/agency/clients", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: {
        ...body,
        clientEmailFailures: { count: 3, reports: 2, signIns: 1, invites: 0, lastAt: new Date().toISOString() }
      }
    });
  });
  await page.reload();
  const banner = page.locator(".agency-attention p", { hasText: "didn’t send" });
  await expect(banner).toHaveText(
    "3 client emails didn’t send in the last 7 days (2 reports and 1 sign-in link). Check those clients’ addresses, then send them again."
  );
  await page.screenshot({ path: testInfo.outputPath("client-email-failures.png") });
});
