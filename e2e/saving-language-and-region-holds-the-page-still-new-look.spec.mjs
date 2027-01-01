import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("the first save of Language and region leaves the page where it is", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "regional-still"), { look: "new" });
  await page.goto("/beta/settings");
  const save = page.getByRole("button", { name: "Save language and region" });
  const hint = page.getByText("Filled in from this browser. Save to use it.");
  await expect(hint).toBeVisible();
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const before = await height();
  await save.click();
  await expect(page.getByText("Saved. Scheduled emails now follow this time zone.")).toBeVisible();
  await expect(hint).toBeHidden();
  expect(await height()).toBe(before);
});
