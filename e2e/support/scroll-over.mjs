import { expect } from "@playwright/test";

const top = (page) => page.evaluate(() => window.scrollY);

const over = async (page, selector) => {
  const box = await page.locator(selector).boundingBox();
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + Math.min(box.height, 300) / 2) };
};

const restSidebarAtItsEnd = (page, selector) =>
  page.locator(selector).evaluate((box) => (box.scrollTop = box.scrollHeight));

export const wheelMovesPage = async (page, selector) => {
  await restSidebarAtItsEnd(page, selector);
  const from = await top(page);
  const { x, y } = await over(page, selector);
  await page.mouse.move(x, y);
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, 200);
      return top(page);
    }, selector)
    .toBeGreaterThan(from);
};

export const swipeMovesPage = async (page, selector) => {
  await restSidebarAtItsEnd(page, selector);
  const from = await top(page);
  const { x, y } = await over(page, selector);
  const session = await page.context().newCDPSession(page);
  const touch = (type, at) => session.send("Input.dispatchTouchEvent", { type, touchPoints: at });
  await expect
    .poll(async () => {
      await touch("touchStart", [{ x, y: y + 60 }]);
      for (let step = 1; step <= 6; step++) await touch("touchMove", [{ x, y: y + 60 - step * 20 }]);
      await touch("touchEnd", []);
      return top(page);
    }, selector)
    .toBeGreaterThan(from);
};
