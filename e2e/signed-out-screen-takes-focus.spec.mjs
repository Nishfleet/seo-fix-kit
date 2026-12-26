import { expect, signIn, signOutOfApp, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {boolean} isMobile
 * @returns {import("@playwright/test").Locator} Email on a computer, the heading on a phone, where focusing a field
 *   would raise the keyboard over the page */
const start = (page, isMobile) =>
  isMobile ? page.getByRole("heading", { level: 1, name: "Sign in to SEO Fix Kit" }) : page.getByLabel("Email");

test("a cold signed-out /beta puts focus on the start of the sign-in form", async ({ page, isMobile }) => {
  await page.goto("/beta");
  await expect(start(page, isMobile)).toBeFocused();
});

for (const look of ["new", "old"]) {
  test(`signing out lands on the sign-in screen with focus on the start of the form in the ${look} look`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(look === "old" && isMobile, "the old look's phone sign-out is the same screen");
    await signIn(page, request, uniqueEmail(testInfo, `sign-out-focus-${look}`), { look });
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await signOutOfApp(page, isMobile);
    await expect(start(page, isMobile)).toBeFocused();
  });
}
