import { expect, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

/** @param {string} color */
const channels = (color) => (color.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
/** @param {number[]} rgb */
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((value) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** @param {string} one @param {string} two */
const contrast = (one, two) => {
  const [light, dark] = [luminance(channels(one)), luminance(channels(two))].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};

test("in dark, the disabled Sign in with code button is a quiet field with readable text, and turns green once the code is typed", async ({
  page
}, testInfo) => {
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(uniqueEmail(testInfo, "dark-code"));
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  const button = page.getByRole("button", { name: "Sign in with code" });
  await expect(button).toBeDisabled();
  const look = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, color: style.color, opacity: style.opacity };
  });
  expect(look.opacity).toBe("1");
  expect(contrast(look.color, look.background)).toBeGreaterThanOrEqual(4.5);
  expect(channels(look.background)[1]).toBeLessThan(60);
  await page.getByLabel("Or enter the code").fill("123456");
  await expect(button).toBeEnabled();
  const ready = await button.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(channels(ready)[1]).toBeGreaterThan(channels(ready)[0]);
});
