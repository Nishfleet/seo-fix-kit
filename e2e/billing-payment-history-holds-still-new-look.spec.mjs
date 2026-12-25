import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { settle, shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";

test("in the new look Billing draws its Payment history card at its final height, even when plan payments answer last", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "payment-history-still");
  await signIn(page, request, email, { look: "new" });
  await watchLayoutShifts(page);
  await page.route("**/api/billing/subscription-payments", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.addInitScript(() => {
    window.__historyHeights = [];
    const watch = () => {
      const card = document.querySelector('[aria-labelledby="payments-title"]');
      if (card) window.__historyHeights.push(Math.round(card.getBoundingClientRect().height));
      window.requestAnimationFrame(watch);
    };
    window.requestAnimationFrame(watch);
  });
  await page.goto("/beta/settings/billing?look=new");
  await expect(page.getByRole("heading", { name: "Payment history" })).toBeVisible();
  await expect(page.getByText("No payments yet.")).toBeVisible();
  await settle(page);
  const heights = await page.evaluate(() => [...new Set(window.__historyHeights)]);
  expect(heights, "Payment history card heights from its first frame on").toHaveLength(1);
  expect(await shiftSinceStart(page), "nothing on the page moves while Billing loads").toBe(0);
});
