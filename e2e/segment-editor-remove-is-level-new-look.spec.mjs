import { expect, test } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

test.use({ allowFailedRequests: true });

/** @param {import("@playwright/test").Locator} row @returns {Promise<number>} how far Remove sits from its row's inputs */
const offset = (row) =>
  row.evaluate((node) => {
    const middle = (element) => {
      const { top, height } = element.getBoundingClientRect();
      return top + height / 2;
    };
    return Math.max(
      ...[...node.querySelectorAll("input")].map((input) =>
        Math.abs(middle(input) - middle(node.querySelector("button")))
      )
    );
  });

test("the segment editor's Remove button sits level with its inputs, with and without an error", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "Remove wraps onto its own line on a phone");
  await busyReport(page, request, testInfo, "segment-level");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  await page.getByRole("button", { name: /Group pages into your own segments/ }).click();
  const editor = page.locator(".segment-editor");
  const rows = editor.locator(".segment-editor-row");
  await expect(editor.getByRole("textbox", { name: "Name" }).first()).toBeFocused();
  expect.soft(await offset(rows.nth(1)), "clean row").toBeLessThanOrEqual(1);

  await editor.getByRole("textbox", { name: "Pattern" }).nth(1).fill("");
  await editor.getByRole("button", { name: "Save segments" }).click();
  await expect(editor.getByRole("textbox", { name: "Pattern" }).nth(1)).toHaveAttribute("aria-invalid", "true");
  expect.soft(await offset(rows.nth(1)), "error row").toBeLessThanOrEqual(1);
});

test("on a phone the segment editor's Pattern fields are as wide as its Name fields", async ({
  page,
  request
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await busyReport(page, request, testInfo, "segment-widths");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  await page.getByRole("button", { name: /Group pages into your own segments/ }).click();
  const fields = page.locator(".segment-editor input");
  await expect(fields.first()).toBeFocused();
  const widths = await fields.evaluateAll((inputs) =>
    inputs.map((input) => Math.round(input.getBoundingClientRect().width))
  );
  expect(widths.length).toBeGreaterThan(1);
  expect(new Set(widths).size, `one width, got ${widths.join(", ")}`).toBe(1);
});
