import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { expect, test } from "./fixtures.mjs";

const cut = (page) =>
  page.locator("main .tool-code").evaluateAll((blocks) =>
    blocks.flatMap((block) => {
      const frame = block.getBoundingClientRect();
      return [...block.querySelectorAll(".tool-code-bar button")]
        .filter((button) => {
          const box = button.getBoundingClientRect();
          return (
            box.left < frame.left ||
            box.right > frame.right - 1 ||
            box.right > document.documentElement.clientWidth ||
            button.scrollWidth > button.clientWidth
          );
        })
        .map((button) => button.textContent);
    })
  );

const uneven = (page) =>
  page.locator("main .tool-code-actions").evaluateAll((groups) =>
    groups.flatMap((group) => {
      const boxes = [...group.querySelectorAll("button")].map((button) => button.getBoundingClientRect());
      const sides = new Set(boxes.map((box) => `${Math.round(box.left)} ${Math.round(box.right)}`));
      return sides.size > 1 ? [...sides] : [];
    })
  );

for (const tool of FREE_TOOLS.filter(({ generate }) => generate)) {
  test(`every code header button on /tools/${tool.slug} is whole and evenly sized at 320px`, async ({
    page,
    isMobile
  }) => {
    test.skip(isMobile, "the width is set here");
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(`/tools/${tool.slug}?look=new`);
    await expect.poll(() => cut(page)).toEqual([]);
    const example = page.locator("main [data-tool-example]");
    if (await example.count()) await example.click();
    await expect.poll(() => cut(page)).toEqual([]);
    await page.locator("main .tool-code-bar button").evaluateAll((buttons) => {
      for (const button of buttons) button.textContent = button.matches("[data-copy]") ? "Couldn't copy" : "Downloaded";
    });
    await expect.poll(() => cut(page)).toEqual([]);
    await expect.poll(() => uneven(page)).toEqual([]);
  });
}
