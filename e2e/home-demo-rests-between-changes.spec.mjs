import { expect, test } from "./fixtures.mjs";

const watch = () => {
  const seen = { frames: 0, repeats: 0, changes: 0 };
  const next = window.requestAnimationFrame;
  window.requestAnimationFrame = (run) => {
    seen.frames += 1;
    return next(run);
  };
  const shown = new Map();
  const counters = () => document.querySelectorAll(".crawl-demo strong");
  for (const node of counters()) shown.set(node, node.textContent);
  new window.MutationObserver((records) => {
    for (const { target } of records) {
      if (!shown.has(target)) continue;
      if (shown.get(target) === target.textContent) seen.repeats += 1;
      else seen.changes += 1;
      shown.set(target, target.textContent);
    }
  }).observe(document.querySelector(".crawl-demo"), { childList: true, characterData: true, subtree: true });
  window.seen = seen;
};

test("the home demo only works while something on it changes", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one project is enough");
  await page.goto("/?look=new");
  await page.locator("main .crawl-demo-toggle").waitFor();
  const demo = page.locator(".crawl-demo");
  await demo.scrollIntoViewIfNeeded();
  await expect(demo).not.toHaveAttribute("data-stage", "done");
  await page.evaluate(watch);
  await page.clock.runFor(9400);
  const seen = await page.evaluate(() => window.seen);
  expect(seen.changes).toBeGreaterThan(0);
  expect(seen.repeats).toBe(0);
  expect(seen.frames).toBeLessThan(250);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await demo.evaluate(
    (node) =>
      new Promise((resolve) => {
        const seenAway = new window.IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting) resolve(seenAway.disconnect());
        });
        seenAway.observe(node);
      })
  );
  await page.clock.runFor(500);
  const frames = await page.evaluate(() => window.seen.frames);
  await page.clock.runFor(9400);
  expect(await page.evaluate(() => window.seen.frames)).toBeLessThanOrEqual(frames + 2);
});
