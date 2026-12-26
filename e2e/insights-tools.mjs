export async function openTool(page, label) {
  if (!(await page.locator("html[data-look='new']").count())) return;
  const fold = page
    .locator("main details")
    .filter({ has: page.locator(":scope > summary", { hasText: label }) })
    .first();
  await fold.waitFor();
  if ((await fold.getAttribute("open")) === null) await fold.locator(":scope > summary").click();
}
