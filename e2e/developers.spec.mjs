import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("an owner creates an API key from its own tab and finds webhooks and docs one click away", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "developers");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/developers");
  await expect(page.getByRole("tab", { name: "API keys" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Quick start" })).toBeVisible();
  await expect(page.getByLabel("Access")).toHaveCount(0);
  await page.getByRole("button", { name: "Create API key" }).click();
  await page.getByLabel("Access").selectOption("read_only");
  await page.getByRole("button", { name: "Create API key" }).click();
  await expect(page.getByText("Copy this key now.")).toBeVisible();
  const keys = page.getByRole("table", { name: "API keys" });
  await expect(keys.getByText("Read only")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Quick start" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Webhooks and chat" }).click();
  await expect(page).toHaveURL(/\/beta\/developers\/webhooks$/);
  await expect(page.getByLabel("Chat webhook or endpoint URL")).toBeVisible();

  await page.getByRole("tab", { name: "Docs" }).click();
  await expect(page.getByRole("heading", { name: "Quick start" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Docs" })).toHaveAttribute("aria-selected", "true");
});
