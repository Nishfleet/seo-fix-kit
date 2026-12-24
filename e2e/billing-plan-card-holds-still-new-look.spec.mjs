import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look the billing plan card draws once with its question and never grows after it shows", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "plan-card"));
  await page.addInitScript(() => {
    window.__planHeights = [];
    const watch = () => {
      const card = document.querySelector('[aria-labelledby="plan-title"]');
      if (card) window.__planHeights.push(Math.round(card.getBoundingClientRect().height));
      window.requestAnimationFrame(watch);
    };
    window.requestAnimationFrame(watch);
  });
  await page.goto("/beta/settings/billing?look=new");
  const card = page.locator('[aria-labelledby="plan-title"]');
  await expect(card.getByRole("combobox", { name: "How did you hear about us?" })).toBeVisible();
  await page.waitForTimeout(800);
  const heights = await page.evaluate(() => window.__planHeights);
  expect(heights.length).toBeGreaterThan(0);
  expect(new Set(heights).size, `plan card heights while loading: ${[...new Set(heights)].join(", ")}`).toBe(1);
});
