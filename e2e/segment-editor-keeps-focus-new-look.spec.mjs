import { expect, test } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

test.use({ allowFailedRequests: true });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} tag */
async function openPages(page, request, testInfo, tag) {
  await busyReport(page, request, testInfo, tag);
  await page.getByRole("tab", { name: /^Pages/ }).click();
  return page.getByRole("button", { name: /Group pages into your own segments/ });
}

test("the segment editor takes focus on its first Name field and hands it back to the button that opened it", async ({
  page,
  request
}, testInfo) => {
  const start = await openPages(page, request, testInfo, "segment-focus");
  const firstName = page.locator(".segment-editor").getByRole("textbox", { name: "Name" }).first();
  await start.press("Enter");
  await expect(firstName).toBeFocused();
  await expect(firstName).toBeInViewport();

  await page.locator(".segment-editor").getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(start).toBeFocused();

  await start.press("Enter");
  await page.getByRole("button", { name: "Save segments" }).press("Enter");
  const edit = page.getByRole("button", { name: "Edit segments" });
  await expect(edit).toBeFocused();

  await edit.press("Enter");
  await expect(firstName).toBeFocused();
  await page.locator(".segment-editor").getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(edit).toBeFocused();

  await page.getByRole("button", { name: "Use top folders instead" }).press("Enter");
  await expect(start).toBeFocused();
});

test("a segment the server refuses is named under its empty field, which takes focus", async ({
  page,
  request
}, testInfo) => {
  const start = await openPages(page, request, testInfo, "segment-refusal");
  await start.click();
  const editor = page.locator(".segment-editor");
  const pattern = editor.getByRole("textbox", { name: "Pattern" }).nth(1);
  await pattern.fill("");
  await editor.getByRole("button", { name: "Save segments" }).click();
  await expect(pattern).toBeFocused();
  await expect(pattern).toHaveAttribute("aria-invalid", "true");
  await expect(pattern).toHaveAccessibleDescription("Give every segment a name and a URL pattern such as /blog/.");
  await expect(editor.getByRole("alert")).toHaveCount(0);

  await pattern.fill("/blog/");
  await expect(pattern).not.toHaveAttribute("aria-invalid", "true");
});
