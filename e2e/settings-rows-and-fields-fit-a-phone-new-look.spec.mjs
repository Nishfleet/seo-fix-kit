import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true, viewport: { width: 320, height: 800 } });

test("a long teammate email wraps and Remove stays on the screen", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "long-mate");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/settings/team?look=new");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const form = page.locator("form.settings-form");
  await form.getByLabel("Email").fill(`alexandriamontgomeryfitzgeraldthethird.${testInfo.project.name}@example.com`);
  await form.getByRole("button", { name: "Send invite" }).click();
  const row = page.locator(".settings-list li").filter({ hasText: "alexandria" });
  await expect(row.getByRole("button", { name: "Remove" })).toBeInViewport({ ratio: 1 });
});

test("the sign-in and recovery email fields line up with their labels", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "email-width"), { look: "new" });
  for (const path of ["/beta/settings?look=new", "/beta/settings/security?look=new"]) {
    await page.goto(path);
    const form = page.locator("form.settings-email-form:not(.nl-ghost *)");
    await expect(form).toBeVisible();
    const label = await form.locator("label").first().boundingBox();
    const field = await form.locator("input").first().boundingBox();
    const whole = await form.boundingBox();
    expect(Math.abs(field.x - label.x)).toBeLessThan(1);
    expect(whole.width - field.width).toBeLessThan(2);
  }
});
