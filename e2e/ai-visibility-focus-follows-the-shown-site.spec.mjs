import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("focus follows the site AI visibility shows, and an added site is shown and announced", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "aiv-shown-site");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  const heading = page.getByRole("heading", { level: 1, name: "AI visibility" });
  const sites = page.getByRole("navigation", { name: "Tracked sites" });
  const first = sites.getByRole("button", { name: "first-shown.example" });
  const second = sites.getByRole("button", { name: "second-shown.example" });

  await page.getByLabel("Your site").fill("first-shown.example");
  await page.getByLabel(/Competitors/).fill("globex.com");
  await page.getByRole("button", { name: "Start tracking" }).press("Enter");
  await expect(heading, "the first site's view takes focus").toBeFocused();
  await expect(page.getByText(/against 1 competitor\./)).toBeVisible();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Track another site" }).click();
  const add = page.getByRole("dialog", { name: "Track another site" });
  await add.getByLabel("Your site").fill("second-shown.example");
  await add.getByRole("button", { name: "Start tracking" }).press("Enter");
  await expect(add).toBeHidden();
  await expect(page.getByText("second-shown.example added.")).toBeVisible();
  await expect(second).toHaveAttribute("aria-current", "page");
  await expect(second).toBeFocused();

  await page.goBack();
  await expect(first).toHaveAttribute("aria-current", "page");
  await expect(add, "Back doesn't reopen the drawer").toBeHidden();
  await expect(first, "Back focuses the site it shows").toBeFocused();
  await page.goForward();
  await expect(second, "Forward focuses the site it shows").toBeFocused();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Stop tracking this site" }).press("Enter");
  await page.getByRole("menuitem", { name: /^Stop tracking .+ and delete its history$/ }).press("Enter");
  await expect(sites).toBeHidden();
  await expect(heading, "removing a site focuses the view left").toBeFocused();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Stop tracking this site" }).press("Enter");
  await page.getByRole("menuitem", { name: /^Stop tracking .+ and delete its history$/ }).press("Enter");
  await expect(page.getByLabel("Your site")).toBeVisible();
  await expect(heading, "removing the last site focuses the first-use page").toBeFocused();
});
