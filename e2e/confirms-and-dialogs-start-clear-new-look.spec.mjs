import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const LONG_HOST = "a-very-long-shop-name.outdoor-equipment-collective.example";

/** @description How far a button's box reaches up into the words drawn above it in the same block, in px.
 * @param {import("@playwright/test").Locator} button @param {import("@playwright/test").Locator} above */
async function reachInto(button, above) {
  const words = await above.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return Math.max(...[...range.getClientRects()].map((rect) => rect.bottom));
  });
  return words - (await button.boundingBox()).y;
}

test("on a phone, Remove site and Revoke key never cover the line above them", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the 40px targets are a phone's");
  const email = uniqueEmail(testInfo, "confirm-reach");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: LONG_HOST } });

  await page.goto(`/beta/sites/${LONG_HOST}#settings`);
  const remove = page.locator(".site-remove");
  await remove.getByRole("button", { name: "Remove", exact: true }).click();
  const confirm = remove.getByRole("button", { name: /^Remove a-very-long-shop-name/ });
  await expect(confirm).toBeVisible();
  expect(await reachInto(confirm, remove.locator("p").first())).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
    0
  );
  const box = await confirm.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);

  await page.goto("/beta/developers/keys");
  const create = page.getByRole("button", { name: "Create API key", exact: true });
  await create.click();
  await create.click();
  await expect(page.locator(".secret-box")).toBeVisible();
  const row = page.getByRole("table", { name: "API keys" }).getByRole("row").nth(1);
  const usage = row.locator('[data-label="This month"]');
  const revoke = row.getByRole("button", { name: "Revoke", exact: true });
  await expect(revoke).toBeVisible();
  expect(await reachInto(revoke, usage)).toBeLessThanOrEqual(0);
  await revoke.click();
  expect(await reachInto(row.getByRole("button", { name: "Revoke key" }), usage)).toBeLessThanOrEqual(0);
});

test("the delete account dialog opens on its email field, not on the download link", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "delete-focus"), { look: "new" });
  await page.goto("/beta/settings/privacy");
  const opener = page.getByRole("button", { name: "Delete account" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  await expect(dialog.getByLabel("Type your email to confirm")).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await opener.click();
  await expect(dialog.getByLabel("Type your email to confirm")).toBeFocused();
});
