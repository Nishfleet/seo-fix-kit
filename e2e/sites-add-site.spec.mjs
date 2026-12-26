import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

for (const look of ["new", "old"]) {
  test(`in the ${look} look, adding a site opens its setup steps with focus on its heading`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `add-site-${look}`);
    await signIn(page, request, email, { look });
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
    await page.goto("/beta/sites");
    await page.getByRole("button", { name: "Add a site", exact: true }).click();
    const host = `fernway-${look}.example`;
    await page.getByLabel("Domain").fill(host);
    await page.getByRole("button", { name: "Add site", exact: true }).click();

    await expect(page).toHaveURL((url) => url.pathname === `/beta/sites/${host}`);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveAccessibleName(host);
    await expect(heading).toBeFocused();
    await expect(page.getByRole("heading", { name: "Verify that you own it" })).toBeVisible();
    await expect(page.getByText("Easiest: paste a tag into your homepage")).toBeVisible();
    await expect(page.getByRole("region", { name: "Notifications" })).toContainText(`${host} added.`);
    await expect(page.locator("main")).not.toContainText("below");
  });

  test(`in the ${look} look, the Sites page shows one way to add a site at a time`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `add-site-once-${look}`);
    await signIn(page, request, email, { look });
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
    await page.goto("/beta/sites");
    await expect(page.getByText("orbitbikes.example").first()).toBeVisible();

    const open = page.getByRole("button", { name: "Add a site", exact: true });
    const form = page.getByRole("heading", { name: "Add a site" });
    await expect(open).toBeVisible();
    await expect(form).toHaveCount(0);

    await open.click();
    await expect(form).toBeVisible();
    await expect(open, "the header button gives way to the form it opened").toHaveCount(0);
    await expect(page.getByLabel("Domain")).toBeFocused();

    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(form).toHaveCount(0);
    await expect(open).toBeVisible();
    await expect(open).toBeFocused();
  });
}

test("with no sites yet, the Sites page shows only the Add a site form", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "add-site-first");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta/sites");
  await expect(page.getByRole("heading", { name: "Add a site" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a site", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
});
