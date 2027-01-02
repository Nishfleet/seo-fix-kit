import { expect, test } from "./fixtures.mjs";

const PAGES = ["/pricing", "/support", "/methodology", "/accessibility", "/seo-myths", "/about", "/"];

for (const look of ["new", "old"]) {
  test(`a section resting just inside the window is drawn at full strength in the ${look} look`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    for (const path of PAGES) {
      await page.goto(`${path}?look=${look}`);
      await page.waitForLoadState("networkidle");
      const faded = await page.evaluate(async () => {
        const frames = () =>
          new Promise((resolve) =>
            window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve(null)))
          );
        const found = [];
        const blocks = [...document.querySelectorAll("main :is(section, .band, .grid, .panel, .reveal, h2)")];
        for (const block of blocks) {
          if (block.closest(".enter") || !block.getClientRects().length) continue;
          const top = block.getBoundingClientRect().top + window.scrollY;
          window.scrollTo({ top: top - window.innerHeight + 60, behavior: "instant" });
          await frames();
          for (let node = block; node; node = node.parentElement) {
            const scrolled = node
              .getAnimations()
              .some((animation) => !(animation.timeline instanceof window.DocumentTimeline));
            if (scrolled && Number(getComputedStyle(node).opacity) < 1) found.push(block.className || block.tagName);
          }
        }
        return found;
      });
      expect(faded, path).toEqual([]);
    }
  });
}
