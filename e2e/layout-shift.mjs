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

/** @description Waits for every running, time-driven animation on the page to reach its own end. Each wait is capped at
 * the animation's remaining time (at most four seconds) plus one, so an animation the browser stops ticking (a starved renderer, a scroll
 * or paused timeline) can't hang the test; any that overrun are logged by name and target so the cause is visible.
 * @param {import("@playwright/test").Page} page */
export const settle = async (page) => {
  const overran = await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.timeline === document.timeline && animation.playState === "running")
        .map((animation) => {
          const timing = animation.effect?.getComputedTiming();
          const remaining = Number(timing?.endTime) - Number(animation.currentTime ?? 0);
          if (!Number.isFinite(remaining)) return null;
          const name =
            /** @type {any} */ (animation).animationName ||
            /** @type {any} */ (animation).transitionProperty ||
            "script";
          const target = /** @type {any} */ (animation.effect)?.target;
          const label = `${name} on ${target?.tagName?.toLowerCase() ?? "?"}.${String(target?.className ?? "")}`;
          const finished = animation.finished.then(
            () => null,
            () => null
          );
          const overrun = new Promise((resolve) =>
            setTimeout(() => resolve(label), Math.min(Math.max(remaining, 0), 4000) + 1000)
          );
          return Promise.race([finished, overrun]);
        })
    ).then((labels) => labels.filter(Boolean))
  );
  if (overran.length) console.warn(`settle: animations still running past their end: ${overran.join(", ")}`);
};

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
