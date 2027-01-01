import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("a menu opened straight after closing a problem stays open when the closed drawer hands focus back", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "drawer-late-focus");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  const dialog = page.getByRole("dialog", { name: "Missing meta description" });
  await page.getByRole("button", { name: /Missing meta description/ }).click();
  await expect(dialog).toBeVisible();

  await page.evaluate(() => {
    const held = [];
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (task) => (held.push(task), 0);
    window.releaseFrames = () => {
      window.requestAnimationFrame = frame;
      for (const task of held.splice(0)) frame(task);
    };
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const critical = page.getByRole("button", { name: /^Critical/ });
  await page.locator("summary", { hasText: "Severity" }).click();
  await expect(critical).toBeVisible();
  await page.evaluate(
    () =>
      new Promise((done) => {
        window.releaseFrames();
        window.requestAnimationFrame(() => window.requestAnimationFrame(done));
      })
  );
  await expect(critical).toBeVisible();
});
