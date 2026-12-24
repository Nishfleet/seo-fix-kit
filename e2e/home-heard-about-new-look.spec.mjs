import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { signInByEmail } from "./support/sign-in-by-email.mjs";

test("Home's how-did-you-hear note offers Save only once something is picked, and Skip ends it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-heard-note");
  await signIn(page, request, email, { look: "new" });

  const question = page.getByRole("form", { name: "How did you hear about us?" });
  await expect(question).toBeVisible();
  const save = question.getByRole("button", { name: "Save" });
  await expect(save).toBeHidden();
  await expect(question.getByRole("button", { name: "Skip" })).toBeVisible();
  await question.getByLabel("How did you hear about us?").selectOption({ index: 1 });
  await expect(save).toBeVisible();
  await expect(save).toBeEnabled();
  await question.getByRole("button", { name: "Skip" }).click();
  await expect(question).toHaveCount(0);
});

test("in the new look the referral picker grows to fit a long choice", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await signInByEmail(page, request, testInfo, "heard-wide");
  const picker = page.locator("form.heard-about select");
  await expect(picker).toBeVisible();
  const before = await picker.evaluate((element) => element.getBoundingClientRect().width);
  await picker.selectOption("ai_assistant");
  const after = await picker.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    row: element.parentElement.getBoundingClientRect().width
  }));
  expect(after.width).toBeLessThanOrEqual(after.row);
  if (!isMobile) expect(after.width).toBeGreaterThan(before + 40);
});
