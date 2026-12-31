import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} locator */
const box = async (locator) => {
  await expect(locator).toBeVisible();
  return locator.boundingBox();
};

/** @param {import("@playwright/test").Locator} field @param {import("@playwright/test").Locator} error
 * @param {import("@playwright/test").Locator} button */
async function errorSitsUnder(field, error, button) {
  const [input, message, action] = [await box(field), await box(error), await box(button)];
  const gap = message.y - (input.y + input.height);
  expect(gap, "space between the field and its error").toBeGreaterThanOrEqual(0);
  expect(gap, "space between the field and its error").toBeLessThanOrEqual(8);
  expect(Math.abs(message.x - input.x), "the error starts where the field does").toBeLessThanOrEqual(1);
  const stacked = action.y >= message.y + message.height;
  if (!stacked) expect(Math.abs(action.y - input.y), "the button stays level with the field").toBeLessThanOrEqual(1);
  expect(Math.abs(action.height - input.height), "the button keeps its height").toBeLessThanOrEqual(2);
}

for (const width of [390, 1280]) {
  test(`at ${width}px the audit form, Add a site and the settings forms show an error under its field`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `field-error-${width}`);
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    await page.setViewportSize({ width, height: 844 });

    await page.goto("/beta?look=new");
    const run = page.getByRole("button", { name: "Run an audit", exact: true });
    await run.click();
    await errorSitsUnder(page.locator("#audit-url"), page.locator("#audit-url-error"), run);

    await page.goto("/beta/sites?look=new");
    const add = page.getByRole("button", { name: "Add site", exact: true });
    await add.click();
    await errorSitsUnder(page.locator("#site-host"), page.locator("#site-host-error"), add);

    await page.goto("/beta/settings/general?look=new");
    const change = page.locator("form:has(#new-sign-in-email)").getByRole("button", { name: "Continue" });
    await change.click();
    await errorSitsUnder(page.locator("#new-sign-in-email"), page.locator("#new-sign-in-email-error"), change);

    await page.goto("/beta/settings/security?look=new");
    const invite = page.locator("form:has(#recovery-contact-email)").getByRole("button", { name: "Continue" });
    await invite.click();
    await errorSitsUnder(
      page.locator("#recovery-contact-email"),
      page.locator("#recovery-contact-email-error"),
      invite
    );

    await page.goto("/beta/developers/webhooks?look=new");
    const hook = page.locator("form:has(#webhook-url)").getByRole("button", { name: "Add", exact: true });
    await expect(hook).toBeEnabled();
    await hook.click();
    await errorSitsUnder(page.locator("#webhook-url"), page.locator("#webhook-url-error"), hook);
  });
}
