import { expect, test } from "@playwright/test";

test("Create a free account lands on a page that says it creates one, and plain Sign in still says sign in", async ({
  page
}) => {
  await page.goto("/demo#rerun");
  await page.getByRole("main").getByRole("link", { name: "Create a free account" }).first().click();
  await expect(page).toHaveURL(/\/beta\?new=1$/);
  await expect(page.getByRole("heading", { level: 1, name: "Create your free account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a link" })).toBeVisible();
  await expect(page.getByText("If you already have an account, the link signs you in.")).toBeVisible();

  await page.goto("/beta");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to SEO Fix Kit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
});
