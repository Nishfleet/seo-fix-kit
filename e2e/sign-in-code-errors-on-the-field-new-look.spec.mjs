import { expect, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").TestInfo} testInfo */
async function openCodeForm(page, testInfo) {
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(uniqueEmail(testInfo, "code-field"));
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  return page.getByLabel("Or enter the code");
}

/** @param {import("@playwright/test").Locator} locator */
const styleOf = (locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    const probe = document.createElement("span");
    probe.style.color = "var(--bad)";
    element.after(probe);
    const red = getComputedStyle(probe).color;
    probe.remove();
    return { color: style.color, red, marginTop: style.marginTop };
  });

test("a wrong sign-in code is named on the code field, in the field-error red, not in a loose line under the button", async ({
  page
}, testInfo) => {
  const field = await openCodeForm(page, testInfo);
  await field.fill("000000");
  await page.getByRole("button", { name: "Sign in with code" }).click();
  const error = page.locator("#signin-code-error");
  await expect(error).toContainText(/code/i);
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAttribute("aria-describedby", /signin-code-error/);
  await expect(field, "the field takes focus to be fixed").toBeFocused();
  await expect(page.locator(".signin-code-form .form-message.error"), "no loose alert under the button").toHaveCount(0);
  const { color, red } = await styleOf(error);
  expect(color, "the message uses the field-error red").toBe(red);

  await field.fill("123456");
  await expect(field, "typing a full code clears the error").not.toHaveAttribute("aria-invalid", "true");
});

test("an empty sign-in code is named in the field-error red with room between it and the button", async ({
  page
}, testInfo) => {
  await openCodeForm(page, testInfo);
  const button = page.getByRole("button", { name: "Sign in with code" });
  await button.click();
  const error = page.locator("#signin-code-error");
  await expect(error).toHaveText("Code is required.");
  const { color, red } = await styleOf(error);
  expect(color, "the message uses the field-error red").toBe(red);
  const gap = await page.evaluate(() => {
    const message = /** @type {HTMLElement} */ (document.querySelector("#signin-code-error")).getBoundingClientRect();
    const submit = /** @type {HTMLElement} */ (
      document.querySelector(".signin-code-form .signin-submit")
    ).getBoundingClientRect();
    return submit.top - message.bottom;
  });
  expect(gap, "space between the message and the button").toBeGreaterThanOrEqual(8);
});
