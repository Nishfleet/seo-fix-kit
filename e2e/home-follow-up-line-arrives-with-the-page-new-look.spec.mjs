import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

for (const look of ["new", "current"])
  test(`in the ${look} look Home's proposal follow-up line is there as soon as Home is`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `follow-up-${look}`);
    await signIn(page, request, email, look === "new" ? { look } : {});
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
    const line = page.getByRole("region", { name: "Proposals to follow up" });
    const home = page.locator(look === "new" ? ".nl-home-focal" : "#home-sites-title");

    await page.goto("/beta");
    await expect(home).toBeVisible();
    await expect(line).toHaveCount(0);

    const made = await page.request.post(`/api/reports/${id}/proposals`, {
      data: { title: "Repair plan", clientName: "Orbit Bikes", price: 900, currency: "USD", billing: "once" }
    });
    expect(made.ok()).toBe(true);
    await request.post("/__e2e/proposal-due", { data: { ownerEmail: email } });

    await page.route("**/api/agency/proposals", () => {});
    await page.goto("/beta");
    await expect(home).toBeVisible();
    expect(await line.isVisible()).toBe(true);
    await expect(line).toContainText("Your proposal for Orbit Bikes passed its next-step date with no answer.");

    if (look !== "new") return;

    await page.unroute("**/api/agency/proposals");
    await line.getByRole("link", { name: "Follow up" }).click();
    await page.getByLabel("More for Repair plan").click();
    await page.getByRole("button", { name: /said yes/i }).click();
    await expect(page.getByText("Client said yes").filter({ visible: true }).first()).toBeVisible();
    await page.goBack();
    await expect(home).toBeVisible();
    await expect(line).toHaveCount(0);
  });
