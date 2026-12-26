import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

test("a refusal for the whole form, such as webhooks being off, uses the same red as a field's error", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "webhook-off-red");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/developers/webhooks");
  const url = page.getByLabel("Chat webhook or endpoint URL");
  const add = page.locator("form.developer-webhook-form").getByRole("button", { name: "Add", exact: true });
  await url.fill("");
  await add.click();
  const fieldRed = await page.locator("#webhook-url-error").evaluate((element) => getComputedStyle(element).color);

  await url.fill("https://hooks.acme-widgets.example/seo");
  await add.click();
  const refusal = page.locator(".form-message.error").first();
  await expect(refusal).toBeVisible();
  expect(await refusal.evaluate((element) => getComputedStyle(element).color)).toBe(fieldRed);
});
