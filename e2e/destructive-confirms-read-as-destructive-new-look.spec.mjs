import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} locator */
const colour = (locator) => locator.evaluate((node) => window.getComputedStyle(node).color);

/** @param {import("@playwright/test").Locator} scope @param {string} opener @param {string | RegExp} confirm */
async function armsInRed(scope, opener, confirm) {
  await scope.getByRole("button", { name: opener, exact: true }).first().click();
  const armed = scope.getByRole("button", { name: confirm });
  await expect(armed).toBeVisible();
  const red = await armed.evaluate((node) => {
    const probe = node.ownerDocument.createElement("span");
    probe.style.color = "var(--bad)";
    node.parentElement.append(probe);
    const value = window.getComputedStyle(probe).color;
    probe.remove();
    return value;
  });
  await expect.poll(() => colour(armed), `${confirm} is in the error colour`).toBe(red);
  const cancel = scope.getByRole("button", { name: "Cancel", exact: true });
  expect(await colour(cancel), `Cancel beside ${confirm} is not`).not.toBe(red);
  await cancel.click();
}

for (const scheme of /** @type {const} */ (["light", "dark"])) {
  test(`in ${scheme} mode, every armed destructive confirm reads as destructive`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    await page.emulateMedia({ colorScheme: scheme });
    const email = uniqueEmail(testInfo, `danger-${scheme}`);
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: "goner.example" } });
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } });
    await request.post("/__e2e/webhook", { data: { ownerEmail: email } });
    expect(
      (
        await page.request.post("/api/team/members", {
          data: { email: uniqueEmail(testInfo, "mate"), role: "editor" }
        })
      ).ok()
    ).toBe(true);
    expect(
      (
        await page.request.post("/api/agency/clients/client.example/portal-users", {
          data: { email: "owner@client.example" }
        })
      ).ok()
    ).toBe(true);

    await page.goto("/beta/sites/goner.example?look=new#settings");
    await armsInRed(page.locator(".site-remove"), "Remove", "Remove goner.example and stop its tracking");

    await page.goto("/beta/developers/keys");
    const create = page.getByRole("button", { name: "Create API key", exact: true });
    await create.click();
    await create.click();
    await expect(page.locator(".secret-box")).toBeVisible();
    await armsInRed(page.getByRole("table", { name: "API keys" }), "Revoke", "Revoke key");

    await page.goto("/beta/developers/webhooks");
    await armsInRed(page.locator("main"), "Remove", "Remove endpoint");

    await page.goto("/beta/settings/team");
    await armsInRed(page.getByRole("region", { name: "Teammates" }), "Remove", "Confirm remove");

    await page.goto("/beta/settings/security");
    await armsInRed(page.locator("main"), "Sign out here", "Confirm sign out");

    await page.goto("/beta/agency?client=client.example");
    const panel = page.getByRole("dialog", { name: "client.example" });
    await panel.locator("summary").filter({ hasText: "Portal logins" }).click();
    await armsInRed(panel, "Remove", "Confirm remove");

    await page.goto("/beta/agency");
    await page.locator('summary[aria-label="More client options"]').click();
    await page.getByRole("button", { name: /^Client emails and/ }).click();
    const intake = page.getByRole("region", { name: "New client form" });
    await intake.getByRole("button", { name: "Get new client form link" }).click();
    await armsInRed(intake, "New link", "Turn off the old link and make a new one");
    await armsInRed(intake, "Turn off link", "Turn this link off");
  });
}
