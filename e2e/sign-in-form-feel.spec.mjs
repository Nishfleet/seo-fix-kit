import { REPEAT_SUBMIT_MS } from "../src/lib/submit-guard.js";
import { expect, test, uniqueEmail } from "./fixtures.mjs";

test("sign-in names an empty or malformed email under the field, not in a browser bubble", async ({ page }) => {
  await page.goto("/beta");
  const email = page.getByLabel("Email");
  const send = page.getByRole("button", { name: "Email me a sign-in link" });
  await send.click();
  await expect(page.locator("#beta-email-error")).toHaveText("Enter your email.");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAttribute("aria-describedby", "beta-email-error");
  await expect(email).toBeFocused();
  expect(await email.evaluate((input) => input.validationMessage === "" || input.form?.noValidate)).toBe(true);

  await email.fill("someone@");
  await expect(page.locator("#beta-email-error")).toHaveText("Enter a full email address, like you@company.com.");
  await page.waitForTimeout(REPEAT_SUBMIT_MS + 50);
  await send.click();
  await expect(page.getByRole("alert")).toContainText("Enter a full email address");
  await expect(email).toBeFocused();
  await email.fill("someone@example.com");
  await expect(page.locator("#beta-email-error")).toHaveCount(0);
  await expect(email).not.toHaveAttribute("aria-invalid", "true");
});

test("after the link is sent, focus moves to the Check your inbox heading", async ({ page }, testInfo) => {
  await page.goto("/beta");
  await page.getByLabel("Email").fill(uniqueEmail(testInfo, "focus-sent"));
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const heading = page.getByRole("heading", { level: 1, name: "Check your inbox" });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
});

test("every link and text button on sign-in is at least 40px tall", async ({ page }) => {
  await page.goto("/beta");
  await page.getByRole("button", { name: "Have a code?" }).click();
  const targets = page.locator(
    ".signin-brand a, .signin-alt .text-button, .signin-code-choices .text-button, .signin-legal a"
  );
  await expect(targets.first()).toBeVisible();
  for (const target of await targets.all()) {
    const box = await target.boundingBox();
    expect(box?.height ?? 0, await target.innerText()).toBeGreaterThanOrEqual(40);
  }
});
