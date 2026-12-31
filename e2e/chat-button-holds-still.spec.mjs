import { NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { expect, test } from "./fixtures.mjs";
import { settle, shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";

test("the Chat button first appears in its corner, styled, even when its stylesheet arrives late", async ({ page }) => {
  await page.route("**/chat.css", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await watchLayoutShifts(page);
  await page.addInitScript(() => {
    window.__chatSpots = [];
    const watch = () => {
      const toggle = document.querySelector("#sfk-chat .sfk-chat-toggle");
      if (toggle && toggle.getClientRects().length) {
        const box = toggle.getBoundingClientRect();
        window.__chatSpots.push(`${Math.round(box.right)},${Math.round(box.bottom)}`);
      }
      window.requestAnimationFrame(watch);
    };
    window.requestAnimationFrame(watch);
  });
  await page.goto("/");
  if (NEW_LOOK_ON && (page.viewportSize()?.width ?? 0) < 1260) {
    await expect(page.locator("#sfk-chat .sfk-chat-toggle")).toBeHidden();
    return;
  }
  const toggle = page.locator("#sfk-chat .sfk-chat-toggle");
  await expect(toggle).toBeVisible();
  await expect(page.locator("#sfk-chat")).toHaveCSS("position", "fixed");
  await settle(page);
  const spots = await page.evaluate(() => [...new Set(window.__chatSpots)]);
  expect(spots, "where the Chat button was drawn, frame by frame").toHaveLength(1);
  expect(await shiftSinceStart(page), "nothing moves as the Chat button arrives").toBeLessThan(0.001);
});
