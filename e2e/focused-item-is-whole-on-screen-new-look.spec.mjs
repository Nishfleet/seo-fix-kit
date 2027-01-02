import { expect, test } from "./fixtures.mjs";

test.use({ trace: "off" });

/** @param {import("@playwright/test").Page} page @returns how much of the focused element is past the screen's edge or
 *   under the faded edge of the sideways strip it is in */
const cutOff = (page) =>
  page.evaluate(
    () =>
      new Promise((report) =>
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => {
            const element = document.activeElement;
            const box = element.getBoundingClientRect();
            let left = 0;
            let right = window.innerWidth;
            for (let node = element.parentElement; node !== document.body; node = node.parentElement) {
              const style = window.getComputedStyle(node);
              if (!/auto|scroll/.test(style.overflowX) || node.scrollWidth <= node.clientWidth) continue;
              const strip = node.getBoundingClientRect();
              const more = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
              const fade = /calc\(100% - ([\d.]+)px\)/.exec(style.maskImage)?.[1];
              left = Math.max(left, strip.left);
              right = Math.min(right, strip.right - (more ? Number(fade || 0) : 0));
            }
            const cut = [left - box.left, box.right - right, -box.top, box.bottom - window.innerHeight];
            const worst = Math.round(Math.max(...cut));
            report(worst > 1 ? `"${(element.textContent || element.name).trim().slice(0, 30)}" by ${worst}px` : "");
          })
        )
      )
  );

for (const [path, width, height] of [
  ["/docs", 390, 844],
  ["/integrations", 390, 844],
  ["/best-seo-tools-for-agencies", 320, 640]
]) {
  test(`every item tabbed to along the sideways strip on ${path} is whole on screen`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the size is set here, so one project covers it");
    await page.setViewportSize({ width, height });
    await page.goto(`${path}?look=new`);
    await page.waitForLoadState("networkidle");
    const items = await page.evaluate(() => {
      const strip = [...document.querySelectorAll("main *")].find(
        (node) =>
          /auto|scroll/.test(window.getComputedStyle(node).overflowX) &&
          node.scrollWidth > node.clientWidth &&
          node.querySelectorAll("a, button").length > 3
      );
      const all = strip.querySelectorAll("a, button");
      all[0].focus();
      return all.length;
    });
    const wrong = [];
    for (let step = 1; step < items; step += 1) {
      await page.keyboard.press("Tab");
      wrong.push(await cutOff(page));
    }
    expect(wrong.filter(Boolean)).toEqual([]);
  });
}

for (const path of ["/tools/llms-txt", "/tools/robots-txt"]) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844]
  ]) {
    test(`a text box on ${path} tabbed to near the fold at ${width}x${height} is whole on screen`, async ({
      page,
      isMobile
    }) => {
      test.skip(isMobile, "the sizes are set here, so one project covers them");
      await page.setViewportSize({ width, height });
      await page.goto(`${path}?look=new`);
      await page.waitForLoadState("networkidle");
      const boxes = page.locator("main textarea:visible");
      await expect(boxes.first()).toBeVisible();
      for (const box of await boxes.all()) {
        await box.focus();
        await page.keyboard.press("Shift+Tab");
        await box.evaluate((element) =>
          window.scrollBy({
            top: element.getBoundingClientRect().top - window.innerHeight + 40,
            behavior: "instant"
          })
        );
        await page.keyboard.press("Tab");
        await expect(box).toBeFocused();
        expect.soft(await cutOff(page)).toBe("");
      }
    });
  }
}
