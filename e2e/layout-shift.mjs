/** @file Layout shift, measured the way CLS counts it: a PerformanceObserver of type layout-shift, leaving out shifts within
 * half a second of input. Call `watchLayoutShifts` before the page loads, `startCounting` just before the change under
 * test, and `shiftSinceStart` after it; the sum is read two frames on, with pending records taken, so no shift is
 * still on its way. Pass `outside` to count only shifts that move something outside that selector.
 */

/** @param {import("@playwright/test").Page} page */
export async function watchLayoutShifts(page) {
  await page.addInitScript(() => {
    let shifts = [];
    const add = (entries) => {
      for (const entry of entries) {
        const shift = /** @type {any} */ (entry);
        if (!shift.hadRecentInput)
          shifts.push({ value: shift.value, nodes: shift.sources.map((source) => source.node) });
      }
    };
    const observer = new PerformanceObserver((list) => add(list.getEntries()));
    observer.observe({ type: "layout-shift", buffered: true });
    Object.defineProperty(window, "layoutShift", {
      value: {
        start: () => {
          add(observer.takeRecords());
          shifts = [];
        },
        total: (outside = "") => {
          add(observer.takeRecords());
          return shifts
            .filter(({ nodes }) => !outside || nodes.some((node) => !node?.closest || !node.closest(outside)))
            .reduce((sum, { value }) => sum + value, 0);
        }
      }
    });
  });
}

/** @param {import("@playwright/test").Page} page */
export const startCounting = (page) => page.evaluate(() => /** @type {any} */ (window).layoutShift.start());

/** @param {import("@playwright/test").Page} page
 * @param {{ outside?: string }} [options]
 * @returns {Promise<number>}
 */
export const shiftSinceStart = (page, { outside = "" } = {}) =>
  page.evaluate(
    (selector) =>
      new Promise((resolve) =>
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => resolve(/** @type {any} */ (window).layoutShift.total(selector)))
        )
      ),
    outside
  );

/** @description Waits for every finite, running, time-driven animation on the page to finish. Scroll-driven and paused animations never finish on their own, so they are left out. @param {import("@playwright/test").Page} page */
export const settle = (page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.timeline === document.timeline &&
            animation.playState === "running" &&
            animation.effect?.getComputedTiming().endTime !== Infinity
        )
        .map((animation) => animation.finished.catch(() => undefined))
    )
  );

/** @description Holds every request matching `url` until the returned function is called.
 * @param {import("@playwright/test").Page} page @param {string | RegExp} url
 */
export async function holdRequests(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}
