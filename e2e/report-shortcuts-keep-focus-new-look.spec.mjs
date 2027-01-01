import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look a report shortcut leaves focus on the tab it opens, ringed", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "report shortcuts need a keyboard");
  const email = uniqueEmail(testInfo, "shortcut-focus");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  const toFix = page.getByRole("tab", { name: /^To fix/ });
  const pages = page.getByRole("tab", { name: /^Pages/ });
  const go = async (/** @type {string} */ key) => {
    await page.keyboard.press("g");
    await page.keyboard.press(key);
  };
  const expectRinged = async (/** @type {import("@playwright/test").Locator} */ tab) => {
    await expect(tab).toBeFocused();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(tab).toHaveAttribute("data-shortcut-focus", "");
  };

  await page.locator(".finding-row-button").first().focus();
  await go("p");
  await expectRinged(pages);

  await page.getByRole("button", { name: "Next", exact: true }).focus();
  await go("f");
  await expectRinged(toFix);

  await page.locator(".finding-row-button").first().focus();
  await go("f");
  await expectRinged(toFix);

  for (const [view, heading] of [
    ["i", "Insights"],
    ["b", "Repair board"]
  ]) {
    await go(view);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeFocused();
    await go("p");
    await expectRinged(pages);
  }
});
