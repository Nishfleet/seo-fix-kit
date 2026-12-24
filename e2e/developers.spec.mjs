import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("an owner creates an API key from its own tab and finds webhooks and docs one click away @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "developers");
  await signIn(page, request, email);

  await page.goto("/beta/developers");
  await expect(page.getByRole("tab", { name: "API keys" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Quick start" })).toBeVisible();
  await expect(page.getByLabel("Access")).toHaveCount(0);
  await page.getByRole("button", { name: "Create API key" }).click();
  await page.getByLabel("Access").selectOption("read_only");
  await page.getByRole("button", { name: "Create API key" }).click();
  await expect(page.getByText("Copy this read-only key now. You will not be able to see it again.")).toBeVisible();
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
