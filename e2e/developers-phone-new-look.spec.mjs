import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look Developers on a phone fades its tab row and uses the app's checkboxes for webhook sites", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the tab row only scrolls on a phone");
  const email = uniqueEmail(testInfo, "dev-phone");
  await signIn(page, request, email, { look: "new" });
  for (const host of ["one-dev.example", "two-dev.example"])
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await page.goto("/beta/developers/webhooks");
  const tabs = page.getByRole("tablist", { name: "Developers" });
  await expect(tabs).toBeVisible();
  await expect
    .poll(() => tabs.evaluate((node) => (node.dataset.more || "") + "|" + getComputedStyle(node).maskImage))
    .toMatch(/end\|linear-gradient/);

  const box = page.getByRole("group", { name: "Only for these sites" }).getByRole("checkbox").first();
  await expect(box).toBeVisible();
  const look = await box.evaluate((node) => {
    const style = getComputedStyle(node);
    return { width: style.width, height: style.height, accent: style.accentColor !== "auto" };
  });
  expect(look).toEqual({ width: "16px", height: "16px", accent: true });
});
