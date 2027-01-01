import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

for (const look of ["new", "current"])
  test(`in the ${look} look an archived client's portal logins are listed and removable in its panel`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `archived-logins-${look}`);
    await signIn(page, request, email, look === "new" ? { look } : {});
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 80, daysAgo: 1, reportUrl: "https://oldco.example/" }
    });
    const added = await page.request.post("/api/agency/clients/oldco.example/portal-users", {
      data: { email: "ana@oldco.example" }
    });
    expect(added.ok()).toBe(true);
    const archived = await page.request.patch("/api/agency/clients/oldco.example", { data: { archived: true } });
    expect(archived.ok()).toBe(true);

    await page.goto("/beta/agency");
    await page.getByRole("button", { name: look === "new" ? "See archived clients" : "1 archived. See them" }).click();
    await page
      .getByRole("button", { name: /oldco\.example/ })
      .first()
      .click();
    const panel = page.getByRole("dialog", { name: "oldco.example" });
    await panel.getByText("Portal logins").click();
    const logins = panel.getByRole("list", { name: "Portal logins" }).getByRole("listitem");
    await expect(logins).toContainText(["ana@oldco.example"]);
    await expect(panel.getByRole("button", { name: "Add login" })).toHaveCount(0);

    await logins.first().getByRole("button", { name: "Remove", exact: true }).click();
    await logins.first().getByRole("button", { name: "Confirm remove" }).click();
    await expect(logins).toHaveCount(0);
    await expect(panel.getByText("No portal logins. Restore the client to add one.")).toBeFocused();
  });
