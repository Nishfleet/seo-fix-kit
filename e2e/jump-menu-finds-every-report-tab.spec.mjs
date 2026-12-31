import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

for (const look of ["new", "old"]) {
  test(`in the ${look} look Ctrl+K on a report finds its tabs by their on-screen names`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "the jump menu opens from a keyboard here");
    const email = uniqueEmail(testInfo, `jump-tabs-${look}`);
    await signIn(page, request, email, { look });
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
    await page.goto(`/beta/reports/${id}?look=${look}`);
    await expect(page.getByRole("tab", { name: /^To fix/ })).toBeVisible();
    const jump = page.getByRole("combobox", { name: "Jump to a client, site, report or page" });
    const open = async (/** @type {string} */ name) => {
      await page.keyboard.press("ControlOrMeta+k");
      await jump.fill(name);
      return page.getByRole("option").filter({ hasText: "This report" }).filter({ hasText: name });
    };

    for (const name of [
      "To fix",
      "Fixed",
      "Pages",
      "History",
      "Repair board",
      "Insights",
      look === "new" ? "Share and white-label" : "Share"
    ]) {
      await expect((await open(name)).first()).toBeVisible();
      await page.keyboard.press("Escape");
    }

    await (await open("History")).first().click();
    await expect(page.getByRole("tab", { name: /^History/ })).toHaveAttribute("aria-selected", "true");
  });
}
