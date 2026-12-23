import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures.mjs";

test("in the new look a sign-in link being checked says so, instead of a Sending link button", async ({ page }) => {
  await page.route("**/api/access/verify", () => {});
  await page.goto("/beta?look=new&access=slow-link-token");
  await expect(page.getByRole("heading", { level: 1, name: "Signing you in…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sending link…" })).toHaveCount(0);
});

test("in the new look a signed-out report link asks to sign in to open that report", async ({ page }) => {
  await page.goto("/beta/reports/abc123?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to open this report" })).toBeVisible();
});

test("signing in partway through connecting an app names the app, and says finish connecting without one", async ({
  page
}) => {
  await page.goto("/beta/connect-ai?app=Claude");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to connect Claude" })).toBeVisible();
  await expect(page.getByText("Then you choose whether to allow the connection.")).toBeVisible();
  await page.goto("/beta/connect-ai?app=the+Chrome+extension");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to connect the Chrome extension" })).toBeVisible();
  await page.goto("/beta/connect-ai");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to finish connecting" })).toBeVisible();
  await page.goto("/beta?app=Claude");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to SEO Fix Kit" })).toBeVisible();
});

test("in the new look the sign-in page reads clearly in dark mode", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to SEO Fix Kit" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .include(".signin-shell")
    .withRules(["color-contrast"])
    .analyze();
  expect(violations.flatMap((violation) => violation.nodes.map((node) => node.target.join(" ")))).toEqual([]);
});
