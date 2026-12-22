import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("Settings in the new look: appearance sits in General, and deleting the account asks in a dialog", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "settings-new");
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/settings/appearance");
  await expect(page.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Appearance and language" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeVisible();

  await page.getByRole("tab", { name: "Security" }).click();
  await expect(page.getByText("This device", { exact: true })).toBeVisible();
  if (testInfo.project.name === "desktop") await expect(page.getByText("Active now")).toBeVisible();

  await page.getByRole("tab", { name: "Privacy and data" }).click();
  await expect(page.getByRole("switch", { name: "Share search terms anonymously" })).toBeVisible();
  await page.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "Delete account" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Type your email to confirm").fill("someone-else@example.com");
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.goto("/beta/developers/integrations");
  await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Set up" }).first()).toBeVisible();
});
