import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

for (const [look, how] of [
  ["new", "click"],
  ["new", "keyboard"],
  ["old", "click"],
  ["old", "keyboard"]
]) {
  test(`in the ${look} look saving a goal by ${how} with an unreadable date moves focus to the date`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `goal-date-${look}-${how}`);
    await signIn(page, request, email, { look });
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "proof_monitoring" } });
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
    await page.goto(`/beta/reports/${id}?look=${look}#insights`);
    const by = page.getByLabel(/^By/);
    await page.getByLabel("Target").fill("100");
    const save = page.getByRole("button", { name: "Save goal" });
    await by.fill("soonish");
    if (how === "click") await save.click();
    else {
      await save.focus();
      await page.keyboard.press("Enter");
    }
    await expect(by).toHaveAttribute("aria-invalid", "true");
    await expect(by).toBeFocused();
  });
}
