import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

async function linkIn(request, email, path) {
  let link = "";
  await expect
    .poll(async () => {
      const messages = await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
      link =
        String(messages.at(-1)?.text || "").match(new RegExp(`https?://[^\\s]+${path}\\?token=[a-f0-9]{64}`))?.[0] ||
        "";
      return link;
    })
    .not.toBe("");
  return new URL(link).pathname + new URL(link).search;
}

test("an owner names a recovery contact who accepts, a recovery starts, and the owner cancels it from Settings", async ({
  page,
  request
}, testInfo) => {
  const owner = uniqueEmail(testInfo, "recovery-owner");
  const contact = uniqueEmail(testInfo, "recovery-backup");
  await signIn(page, request, owner);
  await page.goto("/beta/settings/security");
  const card = page.getByRole("region", { name: "Recovery contact" });
  await card.getByLabel("Their email").fill(contact);
  await card.getByRole("button", { name: "Send invite" }).click();
  await expect(card.getByText(`We emailed ${contact}.`)).toBeVisible();
  await expect(card.getByText(/waiting for them to accept/)).toBeVisible();

  const visitor = await page.context().browser().newPage();
  await visitor.goto(await linkIn(request, contact, "/account/recovery/accept"));
  await visitor.getByRole("button", { name: "Accept" }).click();
  await expect(visitor.getByRole("heading", { name: "You’re their recovery contact" })).toBeVisible();

  await visitor.goto("/account/recovery");
  await visitor.getByLabel("The account’s email").fill(owner);
  await visitor.getByLabel("Your email").fill(contact);
  await visitor.getByRole("button", { name: "Email me a link" }).click();
  await expect(visitor.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await visitor.goto(await linkIn(request, contact, "/account/recovery/continue"));
  await visitor.getByRole("button", { name: "Start the recovery" }).click();
  await expect(visitor.getByRole("heading", { name: "The recovery has started" })).toBeVisible();
  await visitor.close();

  await page.reload();
  await expect(card.getByText(`${contact} started recovering this account.`, { exact: false })).toBeVisible();
  await card.getByRole("button", { name: "Cancel the recovery" }).click();
  await expect(card.getByText("Recovery cancelled. That person is no longer your recovery contact.")).toBeVisible();
  await expect(card.getByRole("group", { name: "Your recovery contact" })).toHaveCount(0);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
});
