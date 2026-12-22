import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "keyboard shortcuts are for desktop");

async function signIn(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "keys");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

test("Cmd+K jumps to a report, ? shows the shortcuts, and j, k and g move around a report", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto("/beta");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  const jump = page.getByRole("combobox", { name: "Jump to a client, site, report or page" });
  await expect(jump).toBeFocused();
  await jump.fill("billing");
  await expect(page.getByRole("option").first()).toContainText("Settings");
  await page.keyboard.press("Escape");
  await expect(jump).toBeHidden();

  await page
    .getByRole("button", { name: /^Search/ })
    .first()
    .click();
  await jump.fill("acme");
  await expect(page.getByRole("option").first()).toContainText("Report");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/beta/reports/${id}`));
  await expect(page.locator(".finding-row").first()).toBeVisible();

  await page.locator("body").press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await expect(page.getByText("Next problem")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeHidden();

  await page.keyboard.press("j");
  await expect(page.locator(".finding-row").nth(0).getByRole("button")).toBeFocused();
  await page.keyboard.press("j");
  await expect(page.locator(".finding-row").nth(1).getByRole("button")).toBeFocused();
  await page.keyboard.press("k");
  await expect(page.locator(".finding-row").nth(0).getByRole("button")).toBeFocused();

  await page.keyboard.press("/");
  await expect(page.getByPlaceholder("Search problems, pages or fixes")).toBeFocused();
  await page.keyboard.type("gr");
  await expect(page.getByPlaceholder("Search problems, pages or fixes")).toHaveValue("gr");
  await page.keyboard.press("Escape");

  await page.keyboard.press("g");
  await page.keyboard.press("r");
  await expect(page.getByRole("tab", { name: "Repair board" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("g");
  await page.keyboard.press("l");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
});
