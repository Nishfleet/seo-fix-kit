import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { settle, shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";

test("in the new look Billing draws its Paid data card with the rest of the page, so the cards below never move down", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "paid-data-still");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await watchLayoutShifts(page);
  await page.addInitScript(() => {
    window.__framesWithFixPacks = [];
    const watch = () => {
      if (document.querySelector('[aria-labelledby="requests-title"]'))
        window.__framesWithFixPacks.push(Boolean(document.querySelector('[aria-labelledby="paid-data-title"]')));
      window.requestAnimationFrame(watch);
    };
    window.requestAnimationFrame(watch);
  });
  await page.goto("/beta/settings/billing?look=new");
  await expect(page.getByRole("heading", { name: "Paid data" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Payment history" })).toBeVisible();
  await settle(page);
  const frames = await page.evaluate(() => window.__framesWithFixPacks);
  expect(frames.length).toBeGreaterThan(0);
  expect(
    frames.filter((paidDataShown) => !paidDataShown).length,
    "frames that drew the Fix packs card before the Paid data card above it"
  ).toBe(0);
  expect(await shiftSinceStart(page), "nothing on the page moves while Billing loads").toBe(0);
});
