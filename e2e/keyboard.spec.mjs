import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "keyboard shortcuts are for desktop");

async function signInOwner(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "keys");
  await signIn(page, request, email);
  return email;
}

test("Cmd+K jumps to a report, ? shows the shortcuts, and j, k and g move around a report", async ({
  page,
  request
}, testInfo) => {
  const email = await signInOwner(page, request, testInfo);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto("/beta");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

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
  const reportOption = page.getByRole("option").filter({ hasText: "Report" }).first();
  await expect(reportOption).toBeVisible();
  await reportOption.click();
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
  await expect(page.getByRole("searchbox", { name: "Search problems" })).toBeFocused();
  await page.keyboard.type("gr");
  await expect(page.getByRole("searchbox", { name: "Search problems" })).toHaveValue("gr");
  await page.keyboard.press("Escape");

  await page.keyboard.press("g");
  await page.keyboard.press("b");
  if ((await page.locator("html").getAttribute("data-look")) === "new")
    await expect(page.getByRole("heading", { level: 1, name: "Repair board" })).toBeVisible();
  else await expect(page.getByRole("tab", { name: "Repair board" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("g");
  await page.keyboard.press("r");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
});
