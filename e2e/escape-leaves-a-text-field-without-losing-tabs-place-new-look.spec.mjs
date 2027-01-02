import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @returns {Promise<string>} the focused control, by tag, name and
 *   words */
const focusedAt = (page) =>
  page.evaluate(() => {
    const at = /** @type {HTMLElement} */ (document.activeElement);
    const words = at.getAttribute("aria-label") || at.getAttribute("placeholder") || at.textContent || "";
    return `${at.tagName} ${at.className} ${words.trim().slice(0, 40)}`;
  });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").Locator} field
 * @param {string} typed @returns {Promise<void>} leaves the focus in the field, holding that */
async function typeInto(page, field, typed) {
  await field.fill("");
  await field.focus();
  await page.keyboard.type("typed");
  if (!typed) for (let left = 5; left; left -= 1) await page.keyboard.press("Backspace");
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").Locator} field
 * @param {"Tab" | "Shift+Tab"} key @param {string} [typed] */
async function carriesOn(page, field, key, typed = "typed") {
  await typeInto(page, field, typed);
  await page.keyboard.press(key);
  const plain = await focusedAt(page);
  await typeInto(page, field, typed);
  await page.keyboard.press("Escape");
  await expect(field).not.toBeFocused();
  await page.keyboard.press(key);
  expect(await focusedAt(page), `${key} after Escape goes where it goes from the field`).toBe(plain);
}

test("Tab after Escape carries on from the text field that was typed in", async ({ page, request }, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "escape-tab");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}#repair`);
  await page.waitForLoadState("networkidle");
  const row = page.locator(".issue-board-row").first();
  await row.locator("summary").first().click();
  const fields = [row.getByRole("textbox", { name: "Add a comment" }), row.getByRole("textbox", { name: "Note" })];
  for (const field of fields) {
    await expect(field).toBeVisible();
    await carriesOn(page, field, "Tab");
    await carriesOn(page, field, "Shift+Tab");
    await carriesOn(page, field, "Tab");
    await carriesOn(page, field, "Shift+Tab");
    await carriesOn(page, field, "Tab", "");
  }

  await page.goto("/beta/reports");
  await page.waitForLoadState("networkidle");
  const search = page.getByRole("searchbox", { name: "Search reports" });
  await expect(search).toBeVisible();
  await carriesOn(page, search, "Tab", "");
  await carriesOn(page, search, "Shift+Tab");
});
