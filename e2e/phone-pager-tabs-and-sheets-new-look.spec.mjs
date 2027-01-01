import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.skip(({ isMobile }) => !isMobile, "phone layouts");

test("the Sites pager keeps its count and buttons on one row", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "sites-pager");
  await signIn(page, request, email);
  for (let index = 0; index < 28; index += 1)
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: `site${index}.example` } });
  await page.goto("/beta/sites?look=new");
  const foot = page.locator(".nl-list-foot");
  await expect(foot.getByText("of 28 sites")).toBeVisible();
  const middle = async (locator) => {
    const box = await locator.boundingBox();
    return box.y + box.height / 2;
  };
  const count = await middle(foot.locator(".rl-range"));
  const next = await middle(foot.getByRole("button", { name: "Next" }));
  expect(Math.abs(count - next)).toBeLessThan(4);
});

for (const path of ["/beta/developers/docs", "/beta/settings/privacy"]) {
  test(`a direct link to the last tab at ${path} shows the whole tab`, async ({ page, request }, testInfo) => {
    await signIn(page, request, uniqueEmail(testInfo, "last-tab"));
    await page.goto(`${path}?look=new`);
    const strip = page.getByRole("tablist").first();
    await expect(strip.getByRole("tab").last()).toHaveAttribute("aria-selected", "true");
    await expect(strip).toHaveAttribute("data-more", "start");
    expect(await strip.evaluate((node) => node.scrollWidth - node.clientWidth - node.scrollLeft)).toBeLessThan(1);
  });
}

test("Tab past Sign out closes the More sheet and returns to More", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "more-tab"));
  await page.goto("/beta?look=new");
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await sheet.getByRole("button", { name: "Sign out" }).focus();
  await page.keyboard.press("Tab");
  await expect(sheet).toHaveCount(0);
  await expect(more).toBeFocused();
});

test("Tab past the Help sheet's last control closes it and returns to More", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "help-tab"));
  await page.goto("/beta?look=new");
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.click();
  await page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Help" }).click();
  const help = page.getByRole("dialog", { name: "Help" });
  await help.getByRole("button", { name: "Contact us" }).focus();
  await page.keyboard.press("Tab");
  await expect(help).toHaveCount(0);
  await expect(more).toBeFocused();
});
